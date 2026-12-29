import type * as Database from './db.js';
import type * as Evaluators from './evaluators.js';
import type { PoolClient } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

/** Same database and same rules as outbox.integration.spec.ts. */
const databaseUrl = process.env.ELISE_TEST_DATABASE_URL;

describe.skipIf(!databaseUrl)('alert rules against PostgreSQL', () => {
  let evaluators: typeof Evaluators;
  let pool: (typeof Database)['pool'];
  let turn: PoolClient;

  beforeAll(async () => {
    if (!new URL(databaseUrl!).pathname.endsWith('_test'))
      throw new Error('ELISE_TEST_DATABASE_URL must name a database that ends with _test');
    process.env.DATABASE_URL = databaseUrl;
    ({ pool } = await import('./db.js'));
    evaluators = await import('./evaluators.js');
    turn = await pool.connect();
    await turn.query(`SELECT pg_advisory_lock(hashtext('elise-integration-tests'))`);
  }, 60_000);
  afterAll(async () => {
    turn.release(true);
    await pool.end();
  });

  beforeEach(async () => {
    await pool.query(`TRUNCATE "Organization", "User" CASCADE`);
    await pool.query(
      `INSERT INTO "Organization" (id, name, "updatedAt") VALUES ('org', 'Famille', NOW())`,
    );
    await pool.query(
      `INSERT INTO "Home" (id, "organizationId", name, "updatedAt") VALUES ('home', 'org', 'Maison', NOW())`,
    );
    await pool.query(
      `INSERT INTO "Resident" (id, "homeId", "displayName", "updatedAt")
       VALUES ('resident', 'home', 'Jeanne', NOW())`,
    );
    await pool.query(
      `INSERT INTO "Room" (id, "homeId", name, kind, "updatedAt")
       VALUES ('bedroom', 'home', 'Chambre', 'BEDROOM', NOW()), ('bathroom', 'home', 'Salle de bain', 'BATHROOM', NOW())`,
    );
  });

  it('tells the family once that the API stopped, then that it is back', async () => {
    const { createApiWatchdog } = await import('./api-watchdog.js');
    const box = { answers: false, now: Date.now() };
    const check = createApiWatchdog({
      answers: () => Promise.resolve(box.answers),
      now: () => box.now,
    });
    const alerts = () =>
      pool
        .query<{ status: string; severity: string }>(
          `SELECT status, severity FROM "Alert" WHERE "ruleKey" = 'system:api'`,
        )
        .then(({ rows }) => rows);
    await check();
    expect(await alerts()).toEqual([]);
    box.now += 5 * 60_000;
    await check();
    await check();
    expect(await alerts()).toEqual([{ status: 'OPEN', severity: 'URGENT' }]);
    const pushes = await pool.query(`SELECT id FROM "OutboxMessage" WHERE topic = 'push'`);
    expect(pushes.rowCount).toBe(1);

    box.answers = true;
    await check();
    await pool.query(
      `UPDATE "Alert" SET "conditionClearedAt" = "conditionClearedAt" - INTERVAL '3 minutes'`,
    );
    await check();
    expect(await alerts()).toEqual([{ status: 'RESOLVED', severity: 'URGENT' }]);
  });

  const sensor = (id: string, capability: string, roomId: string) =>
    pool.query(
      `INSERT INTO "Sensor" (id, "homeId", "roomId", "entityId", capability, status, available, "analysisEnabled", "updatedAt")
       VALUES ($1, 'home', $2, $1, $3, 'ONLINE', true, true, NOW())`,
      [id, roomId, capability],
    );
  const observe = (sensorId: string, capability: string, payload: object, minutesAgo: number) =>
    pool.query(
      `INSERT INTO "ObservationEvent" (id, "sourceEventId", "homeId", "sensorId", capability, quality, payload, "occurredAt", "receivedAt")
       VALUES (gen_random_uuid(), gen_random_uuid(), 'home', $1, $2, 'good', $3::jsonb,
         NOW() - $4 * INTERVAL '1 minute', NOW())`,
      [sensorId, capability, JSON.stringify(payload), minutesAgo],
    );
  /** A timezone where it is between two and three in the morning, whatever the hour of the test. */
  const nightTimezone = () => {
    const ahead = (2 - new Date().getUTCHours() + 24) % 24;
    const offset = ahead > 14 ? ahead - 24 : ahead;
    // POSIX names count westwards: Etc/GMT-3 is three hours ahead of UTC.
    return offset === 0 ? 'UTC' : `Etc/GMT${offset > 0 ? '-' : '+'}${Math.abs(offset)}`;
  };
  const openAlerts = async () => {
    const result = await pool.query<{ ruleKey: string }>(
      `SELECT "ruleKey" FROM "Alert" WHERE status = 'OPEN' ORDER BY "ruleKey"`,
    );
    return result.rows.map((alert) => alert.ruleKey);
  };

  it('plans no dose before the treatment was entered', async () => {
    await pool.query(
      `INSERT INTO "Medication" (id, "homeId", "residentId", name, dosage, "updatedAt")
       VALUES ('medication', 'home', 'resident', 'Exemple', '1 comprimé', NOW())`,
    );
    // One time two hours ago, one in two hours.
    for (const [id, offset] of [
      ['past', -120],
      ['next', 120],
    ] as const)
      await pool.query(
        `INSERT INTO "MedicationSchedule" (id, "medicationId", "minuteOfDay", "daysOfWeek", "updatedAt")
         SELECT $1, 'medication', (EXTRACT(HOUR FROM local) * 60 + EXTRACT(MINUTE FROM local))::int, '{0,1,2,3,4,5,6}', NOW()
         FROM (SELECT (NOW() + $2 * INTERVAL '1 minute') AT TIME ZONE 'Europe/Paris' AS local) clock`,
        [id, offset],
      );

    await evaluators.evaluateMedicationDoses();

    const doses = await pool.query<{ early: number; planned: number }>(
      `SELECT COUNT(*) FILTER (WHERE "scheduledFor" < NOW())::int AS early,
         COUNT(*) FILTER (WHERE "scheduledFor" > NOW())::int AS planned FROM "MedicationDose"`,
    );
    expect(doses.rows[0]).toMatchObject({ early: 0 });
    expect(doses.rows[0]!.planned).toBeGreaterThan(0);
    expect(await openAlerts()).toEqual([]);
  });

  it('still evaluates the other sensors when one of them cannot be read', async () => {
    await sensor('a-broken', 'battery', 'bedroom');
    await sensor('b-door', 'contact', 'bathroom');
    await pool.query(
      `ALTER TABLE "Alert" ADD CONSTRAINT refuse_test CHECK ("ruleKey" <> 'low-battery:a-broken')`,
    );
    try {
      await observe('a-broken', 'battery', { value: 3 }, 5);
      await observe('b-door', 'contact', { open: true }, 30);
      await expect(evaluators.evaluateSensorRules()).rejects.toThrow(/refuse_test/);
      expect(await openAlerts()).toEqual(['door-open:b-door']);
    } finally {
      await pool.query(`ALTER TABLE "Alert" DROP CONSTRAINT refuse_test`);
    }
  });

  describe('a home where nothing has moved for four hours, during the usual night', () => {
    beforeEach(async () => {
      await pool.query(`UPDATE "Home" SET timezone = $1`, [nightTimezone()]);
      await pool.query(
        `INSERT INTO "ConfigurationRevision" (id, "homeId", version, settings) VALUES ('config', 'home', 1, $1::jsonb)`,
        [
          JSON.stringify({
            alertRules: {
              inactivity: { enabled: true, minutes: 180 },
              doorOpen: { enabled: true, minutes: 5 },
              lowTemperature: { enabled: true, celsius: 17, minutes: 15 },
              highTemperature: { enabled: true, celsius: 30, minutes: 15 },
              nightActivity: {
                enabled: true,
                startMinute: 1_260,
                endMinute: 420,
                minimumEvents: 3,
              },
              sensorOffline: { enabled: true, minutes: 120 },
              lowBattery: { enabled: true, percent: 15 },
              behavioral: { enabled: false },
            },
          }),
        ],
      );
      await sensor('bedroom-motion', 'motion', 'bedroom');
      await sensor('bathroom-motion', 'motion', 'bathroom');
    });

    it('stays quiet when the resident was last seen in the bedroom', async () => {
      await observe('bathroom-motion', 'motion', { active: true }, 250);
      await observe('bedroom-motion', 'motion', { active: true }, 240);
      await evaluators.evaluateInactivity();
      expect(await openAlerts()).toEqual([]);
    });

    it('alerts when the resident left the bedroom and no longer moves', async () => {
      await observe('bedroom-motion', 'motion', { active: true }, 250);
      await observe('bathroom-motion', 'motion', { active: true }, 240);
      await evaluators.evaluateInactivity();
      expect(await openAlerts()).toEqual(['inactivity']);
    });
  });
});
