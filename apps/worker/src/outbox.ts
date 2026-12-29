import { captureAlertSnapshot, recordMainEntranceOpening } from './camera.js';
import { createHmac } from 'node:crypto';
import { ai, pool, type OutboxRow } from './db.js';

/**
 * Each lane has its own loop, so a slow message only delays messages of its own lane: an SOS
 * push never waits for a 30-second door recording, an unreachable webhook or the AI service.
 */
export type OutboxLane = 'push' | 'relay' | 'background';
export const OUTBOX_LANES: OutboxLane[] = ['push', 'relay', 'background'];

const LANE_FILTER: Record<OutboxLane, string> = {
  push: `topic = 'push'`,
  relay: `topic IN ('webhook', 'push.receipt')`,
  background: `topic NOT IN ('push', 'webhook', 'push.receipt')`,
};
const LANE_ORDER: Record<OutboxLane, string> = {
  push: `"createdAt"`,
  relay: `CASE WHEN topic = 'webhook' THEN 0 ELSE 1 END, "createdAt"`,
  background: `CASE WHEN topic = 'camera.recording' THEN 0 WHEN topic = 'camera.snapshot' THEN 1 ELSE 2 END, "createdAt"`,
};

const NETWORK_TIMEOUT_MS = 10_000;
const HOUR = 3_600;

/** Seconds before the next try. A family alert is retried every minute at most. */
export function retryDelaySeconds(topic: string, previousAttempts: number): number {
  const longest = topic === 'push' ? 60 : topic === 'webhook' ? 300 : HOUR;
  return Math.min(longest, 2 ** Math.min(previousAttempts + 1, 12));
}

/** A failing message older than this is given up instead of being retried for ever. */
export function maximumAgeSeconds(topic: string): number {
  // A picture taken long after the event would show something else.
  if (topic === 'camera.recording') return 120;
  if (topic === 'camera.snapshot') return 300;
  return 24 * HOUR;
}

/** Puts back the messages a crash, an update or a power cut interrupted half-way. */
export async function requeueInterrupted(workerStartedAt: Date): Promise<void> {
  await pool.query(
    `UPDATE "OutboxMessage" SET status = 'PENDING', "updatedAt" = NOW()
     WHERE status = 'PROCESSING'
       AND ("updatedAt" < $1::timestamptz AT TIME ZONE 'UTC' OR "updatedAt" < NOW() - INTERVAL '10 minutes')`,
    [workerStartedAt.toISOString()],
  );
}

export async function claim(lane: OutboxLane): Promise<OutboxRow | null> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await client.query<OutboxRow>(
      `SELECT id, "homeId", topic, payload, attempts,
              EXTRACT(EPOCH FROM (NOW() - "createdAt"))::float8 AS "ageSeconds"
       FROM "OutboxMessage"
       WHERE status IN ('PENDING', 'FAILED') AND "availableAt" <= NOW() AND ${LANE_FILTER[lane]}
       ORDER BY ${LANE_ORDER[lane]}
       LIMIT 1 FOR UPDATE SKIP LOCKED`,
    );
    const row = result.rows[0];
    if (!row) {
      await client.query('COMMIT');
      return null;
    }
    await client.query(
      `UPDATE "OutboxMessage" SET status = 'PROCESSING', attempts = attempts + 1, "updatedAt" = NOW() WHERE id = $1`,
      [row.id],
    );
    await client.query('COMMIT');
    return row;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

export async function handleAi(row: OutboxRow): Promise<void> {
  const activeModel = await pool.query<{ algorithm: string }>(
    `SELECT algorithm FROM "ModelArtifact" WHERE "homeId" = $1 AND active = true
     ORDER BY "createdAt" DESC LIMIT 1`,
    [row.homeId],
  );
  if (activeModel.rows[0]?.algorithm === 'isolation-forest-session-v2') return;
  const score = await ai.score(row.payload);
  await pool.query(
    `INSERT INTO "AnomalyEvaluation" (id, "homeId", "modelVersion", score, confidence, factors, "evaluatedAt")
     VALUES (concat('eval_', gen_random_uuid()), $1, $2, $3, $4, $5::jsonb, NOW())`,
    [row.homeId, score.model_version, score.score, score.confidence, JSON.stringify(score.factors)],
  );
  // The raw-event model remains in shadow mode until session-based features have
  // completed their comparison period. Core deliberately creates no alert here.
}

export async function handleWebhook(row: OutboxRow): Promise<void> {
  const url = process.env.WEBHOOK_URL;
  const secret = process.env.WEBHOOK_SECRET;
  if (!url || !secret) return;
  const alertId = typeof row.payload.alertId === 'string' ? row.payload.alertId : null;
  const event = typeof row.payload.event === 'string' ? row.payload.event : null;
  if (!alertId || !event) return;
  const result = await pool.query<{
    id: string;
    type: string;
    severity: string;
    status: string;
    title: string;
    explanation: string;
    confidence: number | null;
    openedAt: Date;
    resolvedAt: Date | null;
  }>(
    `SELECT id, type, severity, status, title, explanation, confidence, "openedAt", "resolvedAt"
     FROM "Alert" WHERE id = $1 AND "homeId" = $2`,
    [alertId, row.homeId],
  );
  const alert = result.rows[0];
  if (!alert) return;
  const body = JSON.stringify({
    schemaVersion: '1.0',
    deliveryId: row.id,
    occurredAt: new Date().toISOString(),
    event,
    alert: {
      ...alert,
      openedAt: alert.openedAt.toISOString(),
      resolvedAt: alert.resolvedAt?.toISOString() ?? null,
    },
  });
  const signature = createHmac('sha256', secret).update(body).digest('hex');
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-elise-signature': `sha256=${signature}` },
    body,
    signal: AbortSignal.timeout(NETWORK_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`Webhook returned ${response.status}`);
}

export interface PushSubscriptionRow {
  id: string;
  expoPushToken: string;
}

export interface ExpoTicket {
  status: 'ok' | 'error';
  id?: string;
  message?: string;
  details?: { error?: string };
}

/** Alerts about something that happened: closing by themselves does not make them irrelevant. */
const MOMENTARY_EMERGENCIES = new Set([
  'SOS',
  'FALL_DETECTION',
  'SMOKE',
  'CARBON_MONOXIDE',
  'WATER_LEAK',
]);

export async function handlePush(row: OutboxRow): Promise<void> {
  const alertId = typeof row.payload.alertId === 'string' ? row.payload.alertId : null;
  const requestedUserId = typeof row.payload.userId === 'string' ? row.payload.userId : null;
  const excludedUserId =
    typeof row.payload.excludeUserId === 'string' ? row.payload.excludeUserId : null;
  const liaisonId = typeof row.payload.liaisonId === 'string' ? row.payload.liaisonId : null;
  let title =
    typeof row.payload.title === 'string' ? row.payload.title : 'Nouvelle information Élise';
  let body =
    typeof row.payload.body === 'string'
      ? row.payload.body
      : 'Ouvrez Élise pour consulter la situation.';
  let severity: string | null = null;
  let preferenceColumn: string | null = null;
  if (alertId) {
    const alert = await pool.query<{
      severity: string;
      status: string;
      type: string;
      title: string;
      closedByPerson: boolean;
    }>(
      `SELECT severity, status, type, title,
              EXISTS (SELECT 1 FROM "AlertTransition" t
                      WHERE t."alertId" = a.id AND t."userId" IS NOT NULL) AS "closedByPerson"
       FROM "Alert" a WHERE id = $1 AND "homeId" = $2`,
      [alertId, row.homeId],
    );
    if (!alert.rows[0]) return;
    const closed = !['OPEN', 'ACKNOWLEDGED'].includes(alert.rows[0].status);
    // An SOS or a fall closes by itself after two minutes. If the Internet was down meanwhile,
    // the family must still hear about it, unless somebody already took care of it.
    const missedEmergency =
      closed && MOMENTARY_EMERGENCIES.has(alert.rows[0].type) && !alert.rows[0].closedByPerson;
    if (row.payload.event === 'alert.opened' && closed && !missedEmergency) return;
    preferenceColumn =
      {
        FALL_DETECTION: 'fallDetection',
        SMOKE: 'smoke',
        WATER_LEAK: 'waterLeak',
      }[alert.rows[0].type] ?? null;
    // Alert types without a user preference (SOS, CO, inactivity…) are always pushed.
    severity = alert.rows[0].severity;
    title = alert.rows[0].title
      ? `Élise · ${alert.rows[0].title}`
      : severity === 'URGENT'
        ? 'Élise · Attention requise'
        : 'Élise · Nouvelle information';
    body = missedEmergency
      ? 'Une situation a été détectée au domicile pendant une coupure. Ouvrez Élise pour les détails.'
      : 'Une situation a été détectée au domicile. Ouvrez Élise pour les détails.';
  } else if (row.payload.kind === 'weekly_digest') {
    // The weekly digest is part of the notebook: same preference as its messages.
    preferenceColumn = 'liaisonMessages';
  } else if (liaisonId) {
    const preference = row.payload.preference;
    if (preference !== 'liaisonMessages' && preference !== 'liaisonMoods') return;
    preferenceColumn = preference;
    title =
      preference === 'liaisonMoods'
        ? 'Élise · Nouvelle humeur dans le carnet'
        : 'Élise · Nouveau message dans le carnet';
    body = 'Ouvrez Élise pour consulter le carnet de liaison.';
  }

  const bypassPreferences = row.payload.kind === 'test';
  const preferenceFilter =
    preferenceColumn && !bypassPreferences
      ? `AND COALESCE(np."${preferenceColumn}", true) = true`
      : '';
  const subscriptions = await pool.query<PushSubscriptionRow>(
    `SELECT DISTINCT ps.id, ps."expoPushToken"
     FROM "PushSubscription" ps
     JOIN "User" u ON u.id = ps."userId"
     JOIN "Session" se ON se.id = ps."sessionId" AND se."userId" = u.id
     JOIN "Membership" m ON m."userId" = u.id
     JOIN "Home" h ON h."organizationId" = m."organizationId"
     LEFT JOIN "NotificationPreference" np ON np."userId" = u.id
     WHERE h.id = $1 AND ps.enabled = true AND m."disabledAt" IS NULL
       AND se."expiresAt" > NOW()
       AND ($2::text IS NULL OR ps."userId" = $2)
       AND ($3::text IS NULL OR ps."userId" <> $3)
       ${preferenceFilter}`,
    [row.homeId, requestedUserId, excludedUserId],
  );
  if (subscriptions.rows.length === 0) return;

  const response = await fetch('https://exp.host/--/api/v2/push/send', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'application/json',
      ...(process.env.EXPO_ACCESS_TOKEN
        ? { authorization: `Bearer ${process.env.EXPO_ACCESS_TOKEN}` }
        : {}),
    },
    body: JSON.stringify(
      subscriptions.rows.map((subscription) => ({
        to: subscription.expoPushToken,
        sound: 'default',
        title,
        body,
        priority: severity === 'URGENT' ? 'high' : 'default',
        // Lets urgent alerts break through iOS Focus modes.
        ...(severity === 'URGENT' ? { interruptionLevel: 'time-sensitive' } : {}),
        data: {
          kind: alertId ? 'alert' : (row.payload.kind ?? 'system'),
          ...(alertId ? { alertId } : {}),
          ...(liaisonId ? { liaisonId } : {}),
          ...(typeof row.payload.weekStart === 'string'
            ? { weekStart: row.payload.weekStart }
            : {}),
          severity,
        },
      })),
    ),
    signal: AbortSignal.timeout(NETWORK_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`Expo Push returned ${response.status}`);
  const result = (await response.json()) as { data?: ExpoTicket[] };
  const tickets = result.data ?? [];
  for (const [index, subscription] of subscriptions.rows.entries()) {
    const ticket = tickets[index];
    const delivery = await pool.query<{ id: string }>(
      `INSERT INTO "NotificationDelivery"
       (id, "alertId", "pushSubscriptionId", channel, endpoint, status, attempts, "lastAttemptAt", "deliveredAt", error, "providerTicketId", "createdAt")
       VALUES (concat('delivery_', gen_random_uuid()), $1, $2, 'expo_push', $3, $4, 1, NOW(), NULL, $5, $6, NOW())
       RETURNING id`,
      [
        alertId,
        subscription.id,
        subscription.expoPushToken,
        ticket?.status === 'ok' ? 'TICKETED' : 'FAILED',
        ticket?.message ?? null,
        ticket?.id ?? null,
      ],
    );
    if (ticket?.id && delivery.rows[0]) {
      await pool.query(
        `INSERT INTO "OutboxMessage"
         (id, "homeId", topic, payload, status, attempts, "availableAt", "createdAt", "updatedAt")
         VALUES (concat('outbox_', gen_random_uuid()), $1, 'push.receipt',
           jsonb_build_object('deliveryId', $2::text, 'ticketId', $3::text, 'subscriptionId', $4::text),
           'PENDING', 0, NOW() + INTERVAL '15 minutes', NOW(), NOW())`,
        [row.homeId, delivery.rows[0].id, ticket.id, subscription.id],
      );
    }
    if (ticket?.details?.error === 'DeviceNotRegistered') {
      await pool.query(
        `UPDATE "PushSubscription" SET enabled = false, "updatedAt" = NOW() WHERE id = $1`,
        [subscription.id],
      );
    }
  }
}

export async function handlePushReceipt(row: OutboxRow): Promise<void> {
  const ticketId = typeof row.payload.ticketId === 'string' ? row.payload.ticketId : '';
  const deliveryId = typeof row.payload.deliveryId === 'string' ? row.payload.deliveryId : '';
  const subscriptionId =
    typeof row.payload.subscriptionId === 'string' ? row.payload.subscriptionId : '';
  if (!ticketId || !deliveryId) return;
  const response = await fetch('https://exp.host/--/api/v2/push/getReceipts', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'application/json',
      ...(process.env.EXPO_ACCESS_TOKEN
        ? { authorization: `Bearer ${process.env.EXPO_ACCESS_TOKEN}` }
        : {}),
    },
    body: JSON.stringify({ ids: [ticketId] }),
    signal: AbortSignal.timeout(NETWORK_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`Expo Push receipts returned ${response.status}`);
  const result = (await response.json()) as {
    data?: Record<
      string,
      { status: 'ok' | 'error'; message?: string; details?: { error?: string } }
    >;
  };
  const receipt = result.data?.[ticketId];
  if (!receipt) throw new Error('Expo Push receipt is not available yet');
  await pool.query(
    `UPDATE "NotificationDelivery"
     SET status = $2, "deliveredAt" = $3, error = $4, attempts = attempts + 1, "lastAttemptAt" = NOW()
     WHERE id = $1`,
    [
      deliveryId,
      receipt.status === 'ok' ? 'DELIVERED' : 'FAILED',
      receipt.status === 'ok' ? new Date() : null,
      receipt.message ?? null,
    ],
  );
  if (receipt.details?.error === 'DeviceNotRegistered' && subscriptionId) {
    await pool.query(
      `UPDATE "PushSubscription" SET enabled = false, "updatedAt" = NOW() WHERE id = $1`,
      [subscriptionId],
    );
  }
}

export async function complete(row: OutboxRow): Promise<void> {
  await pool.query(
    `UPDATE "OutboxMessage" SET status = 'COMPLETED', "processedAt" = NOW(), "updatedAt" = NOW() WHERE id = $1`,
    [row.id],
  );
}

/** Closes a message that can no longer be useful, keeping the reason for the support page. */
async function giveUp(row: OutboxRow, reason: string): Promise<void> {
  await pool.query(
    `UPDATE "OutboxMessage" SET status = 'COMPLETED', "lastError" = $2, "processedAt" = NOW(), "updatedAt" = NOW() WHERE id = $1`,
    [row.id, `Abandonné : ${reason}`],
  );
}

export async function fail(row: OutboxRow, error: unknown): Promise<void> {
  const reason = error instanceof Error ? error.message : String(error);
  if (row.ageSeconds > maximumAgeSeconds(row.topic)) {
    await giveUp(row, reason);
    return;
  }
  await pool.query(
    `UPDATE "OutboxMessage" SET status = 'FAILED', "lastError" = $2, "availableAt" = NOW() + ($3 || ' seconds')::interval, "updatedAt" = NOW() WHERE id = $1`,
    [row.id, reason, retryDelaySeconds(row.topic, row.attempts)],
  );
}

async function dispatch(row: OutboxRow): Promise<void> {
  if (row.topic === 'ai.score') await handleAi(row);
  if (row.topic === 'webhook') await handleWebhook(row);
  if (row.topic === 'push') await handlePush(row);
  if (row.topic === 'push.receipt') await handlePushReceipt(row);
  if (row.topic === 'camera.snapshot') {
    const alertId = typeof row.payload.alertId === 'string' ? row.payload.alertId : '';
    if (alertId) await captureAlertSnapshot(row.homeId, alertId);
  }
  if (row.topic === 'camera.recording') {
    await recordMainEntranceOpening(row.homeId, { ...row.payload, outboxId: row.id });
  }
}

/** Processes one queued message of a lane. Returns false when there is none. */
export async function processNextMessage(lane: OutboxLane): Promise<boolean> {
  const row = await claim(lane);
  if (!row) return false;
  if (row.topic.startsWith('camera.') && row.ageSeconds > maximumAgeSeconds(row.topic)) {
    await giveUp(row, 'demande trop ancienne');
    return true;
  }
  try {
    await dispatch(row);
    await complete(row);
  } catch (error) {
    await fail(row, error);
  }
  return true;
}
