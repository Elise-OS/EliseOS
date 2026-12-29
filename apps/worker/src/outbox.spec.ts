import { beforeEach, describe, expect, it, vi } from 'vitest';

const query = vi.fn();
const clientQuery = vi.fn();
vi.mock('./db.js', () => ({
  ai: { score: vi.fn() },
  pool: { query, connect: () => Promise.resolve({ query: clientQuery, release: vi.fn() }) },
}));
const recordMainEntranceOpening = vi.fn();
vi.mock('./camera.js', () => ({ captureAlertSnapshot: vi.fn(), recordMainEntranceOpening }));

const {
  claim,
  fail,
  handlePush,
  maximumAgeSeconds,
  processNextMessage,
  requeueInterrupted,
  retryDelaySeconds,
} = await import('./outbox.js');

const row = (overrides: Partial<Parameters<typeof fail>[0]> = {}) => ({
  id: 'outbox_1',
  homeId: 'home',
  topic: 'push',
  payload: { event: 'alert.opened', alertId: 'alert_1' },
  attempts: 0,
  ageSeconds: 1,
  ...overrides,
});
const claimedSql = async (lane: Parameters<typeof claim>[0]) => {
  clientQuery.mockResolvedValue({ rows: [] });
  await claim(lane);
  return clientQuery.mock.calls.map(([sql]) => String(sql)).find((sql) => sql.includes('SELECT'))!;
};

beforeEach(() => {
  vi.clearAllMocks();
  query.mockResolvedValue({ rows: [], rowCount: 0 });
  vi.unstubAllGlobals();
});

describe('outbox lanes', () => {
  it('keeps family notifications apart from recordings, webhooks and the AI service', async () => {
    expect(await claimedSql('push')).toContain(`AND topic = 'push'`);
    clientQuery.mockClear();
    expect(await claimedSql('relay')).toContain(`AND topic IN ('webhook', 'push.receipt')`);
    clientQuery.mockClear();
    // Every other topic, known or not, belongs to exactly one lane.
    expect(await claimedSql('background')).toContain(
      `AND topic NOT IN ('push', 'webhook', 'push.receipt')`,
    );
  });
});

describe('retries', () => {
  it('tries a family notification again every minute at most', () => {
    expect(retryDelaySeconds('push', 0)).toBe(2);
    expect(retryDelaySeconds('push', 5)).toBe(60);
    expect(retryDelaySeconds('push', 500)).toBe(60);
    expect(retryDelaySeconds('webhook', 500)).toBe(300);
    expect(retryDelaySeconds('ai.score', 500)).toBe(3_600);
  });

  it('gives up a failing message once it is too old to be useful', async () => {
    await fail(row({ ageSeconds: maximumAgeSeconds('push') - 1 }), new Error('offline'));
    expect(query.mock.calls[0]![0]).toContain(`status = 'FAILED'`);
    query.mockClear();
    await fail(row({ ageSeconds: maximumAgeSeconds('push') + 1 }), new Error('offline'));
    expect(query.mock.calls[0]![0]).toContain(`status = 'COMPLETED'`);
    expect(query.mock.calls[0]![1]).toEqual(['outbox_1', 'Abandonné : offline']);
  });

  it('never films the entrance long after the door was opened', async () => {
    clientQuery.mockResolvedValue({ rows: [row({ topic: 'camera.recording', ageSeconds: 600 })] });
    expect(await processNextMessage('background')).toBe(true);
    expect(recordMainEntranceOpening).not.toHaveBeenCalled();
    expect(query.mock.calls[0]![0]).toContain(`status = 'COMPLETED'`);
  });

  it('puts back the messages interrupted before this worker started', async () => {
    await requeueInterrupted(new Date('2026-12-29T10:00:00.000Z'));
    expect(query).toHaveBeenCalledWith(
      expect.stringMatching(/SET status = 'PENDING'[\s\S]+status = 'PROCESSING'/),
      ['2026-12-29T10:00:00.000Z'],
    );
  });
});

describe('handlePush', () => {
  const send = async (alert: Record<string, unknown>) => {
    const request = vi.fn<(url: string, init: { body: string; signal: AbortSignal }) => unknown>(
      () =>
        Promise.resolve({ ok: true, json: () => Promise.resolve({ data: [{ status: 'ok' }] }) }),
    );
    vi.stubGlobal('fetch', request);
    query.mockImplementation((sql: string) => {
      const rows = sql.includes('FROM "Alert"')
        ? [{ severity: 'URGENT', title: 'Appel à l’aide', ...alert }]
        : sql.includes('FROM "PushSubscription"')
          ? [{ id: 'subscription', expoPushToken: 'ExponentPushToken[x]' }]
          : [{ id: 'delivery' }];
      return Promise.resolve({ rows });
    });
    await handlePush(row());
    return request;
  };

  it('sends an open alert with a time limit', async () => {
    const request = await send({ type: 'SOS', status: 'OPEN', closedByPerson: false });
    expect(request).toHaveBeenCalledOnce();
    expect(request.mock.calls[0]![1].signal).toBeInstanceOf(AbortSignal);
  });

  it('still tells the family about an SOS that closed by itself during an Internet cut', async () => {
    const request = await send({ type: 'SOS', status: 'RESOLVED', closedByPerson: false });
    expect(request).toHaveBeenCalledOnce();
    expect(request.mock.calls[0]![1].body).toContain('pendant une coupure');
  });

  it('stays quiet when somebody already handled it, or when the situation is simply over', async () => {
    const handled = await send({ type: 'SOS', status: 'RESOLVED', closedByPerson: true });
    expect(handled).not.toHaveBeenCalled();
    const over = await send({ type: 'TEMPERATURE', status: 'RESOLVED', closedByPerson: false });
    expect(over).not.toHaveBeenCalled();
  });
});
