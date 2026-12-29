import type * as Database from './db.js';
import type * as Outbox from './outbox.js';
import type { PoolClient } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Runs the real SQL against a migrated PostgreSQL. CI provides one; locally:
 * ELISE_TEST_DATABASE_URL=postgresql://… pnpm --filter @elise/worker test
 * The database is emptied before each test, so its name must end with « _test ».
 */
const databaseUrl = process.env.ELISE_TEST_DATABASE_URL;

describe.skipIf(!databaseUrl)('outbox against PostgreSQL', () => {
  let outbox: typeof Outbox;
  let pool: (typeof Database)['pool'];
  let turn: PoolClient;

  beforeAll(async () => {
    if (!new URL(databaseUrl!).pathname.endsWith('_test'))
      throw new Error('ELISE_TEST_DATABASE_URL must name a database that ends with _test');
    process.env.DATABASE_URL = databaseUrl;
    ({ pool } = await import('./db.js'));
    outbox = await import('./outbox.js');
    // The integration files share one database: they take turns.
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
      `INSERT INTO "User" (id, username, "displayName", "passwordHash", "updatedAt")
       VALUES ('user', 'user', 'Proche', 'x', NOW())`,
    );
    await pool.query(
      `INSERT INTO "Membership" (id, "organizationId", "userId", "systemRole") VALUES ('member', 'org', 'user', 'OWNER')`,
    );
    await pool.query(
      `INSERT INTO "Home" (id, "organizationId", name, "updatedAt") VALUES ('home', 'org', 'Maison', NOW())`,
    );
    await pool.query(
      `INSERT INTO "Session" (id, "userId", "tokenHash", "expiresAt") VALUES ('session', 'user', 'x', NOW() + INTERVAL '1 day')`,
    );
    await pool.query(
      `INSERT INTO "PushSubscription" (id, "userId", "sessionId", "expoPushToken", platform, "updatedAt")
       VALUES ('phone', 'user', 'session', 'ExponentPushToken[test]', 'IOS', NOW())`,
    );
    await pool.query(
      `INSERT INTO "Alert" (id, "homeId", type, severity, title, explanation, "updatedAt")
       VALUES ('alert', 'home', 'SOS', 'URGENT', 'Appel', 'Appel', NOW())`,
    );
    vi.unstubAllGlobals();
  });

  const queue = (id: string, topic: string, status = 'PENDING', secondsAgo = 1) =>
    pool.query(
      `INSERT INTO "OutboxMessage" (id, "homeId", topic, payload, status, "createdAt", "updatedAt")
       VALUES ($1, 'home', $2, '{"event":"alert.opened","alertId":"alert"}', $3::"OutboxStatus",
               NOW() - $4 * INTERVAL '1 second', NOW() - $4 * INTERVAL '1 second')`,
      [id, topic, status, secondsAgo],
    );
  const statusOf = async (id: string) => {
    const result = await pool.query<{ status: string; lastError: string | null }>(
      `SELECT status, "lastError" FROM "OutboxMessage" WHERE id = $1`,
      [id],
    );
    return result.rows[0];
  };

  it('sends an SOS although older camera, webhook and AI messages are waiting', async () => {
    const request = vi.fn(() =>
      Promise.resolve(new Response(JSON.stringify({ data: [{ status: 'ok', id: 'ticket' }] }))),
    );
    vi.stubGlobal('fetch', request);
    await queue('ai', 'ai.score', 'PENDING', 90);
    await queue('camera', 'camera.recording', 'PENDING', 80);
    await queue('webhook', 'webhook', 'PENDING', 70);
    await queue('sos', 'push');
    expect(await outbox.processNextMessage('push')).toBe(true);
    expect(request).toHaveBeenCalledOnce();
    expect(await statusOf('sos')).toMatchObject({ status: 'COMPLETED' });
    expect(await outbox.processNextMessage('push')).toBe(false);
    expect((await outbox.claim('relay'))?.id).toBe('webhook');
    expect((await outbox.claim('background'))?.id).toBe('camera');
    expect((await outbox.claim('background'))?.id).toBe('ai');
  });

  it('puts back a message that a power cut interrupted, not one being sent now', async () => {
    const startedAt = new Date(Date.now() - 30_000);
    await queue('interrupted', 'push', 'PROCESSING', 60);
    await queue('current', 'push', 'PROCESSING', 5);
    await outbox.requeueInterrupted(startedAt);
    expect(await statusOf('interrupted')).toMatchObject({ status: 'PENDING' });
    expect(await statusOf('current')).toMatchObject({ status: 'PROCESSING' });
  });

  it('retries after a network error, then gives up once the message is too old', async () => {
    vi.stubGlobal('fetch', () => Promise.reject(new Error('offline')));
    await queue('recent', 'push');
    await outbox.processNextMessage('push');
    expect(await statusOf('recent')).toEqual({ status: 'FAILED', lastError: 'offline' });
    await pool.query(`DELETE FROM "OutboxMessage"`);
    await queue('old', 'push', 'PENDING', 2 * 86_400);
    await outbox.processNextMessage('push');
    expect(await statusOf('old')).toEqual({
      status: 'COMPLETED',
      lastError: 'Abandonné : offline',
    });
  });

  it('distinguishes an alert closed by a relative from one that closed by itself', async () => {
    const request = vi.fn(() =>
      Promise.resolve(new Response(JSON.stringify({ data: [{ status: 'ok' }] }))),
    );
    vi.stubGlobal('fetch', request);
    await pool.query(`UPDATE "Alert" SET status = 'RESOLVED'`);
    await queue('automatic', 'push');
    await outbox.processNextMessage('push');
    expect(request).toHaveBeenCalledOnce();
    await pool.query(
      `INSERT INTO "AlertTransition" (id, "alertId", "userId", "from", "to")
       VALUES ('transition', 'alert', 'user', 'OPEN', 'RESOLVED')`,
    );
    await queue('handled', 'push');
    await outbox.processNextMessage('push');
    expect(request).toHaveBeenCalledOnce();
  });
});
