import { afterEach, describe, expect, it, vi } from 'vitest';
import { isMobileApiAuthError, isMobileApiNetworkError, mobileApi } from './api';
import { createDemoServer, DEMO_TOKEN } from './demo/mock-api';
import type { SavedServer } from './discovery/types';

const demo = createDemoServer();
const box: SavedServer = {
  ...demo,
  id: 'box',
  instanceId: 'box',
  url: 'http://192.168.1.20:8090',
  urls: ['http://192.168.1.20:8090'],
  localUrl: null,
  remoteUrl: null,
};
const answers = (body: unknown) =>
  vi.stubGlobal(
    'fetch',
    vi.fn(() =>
      Promise.resolve({ ok: true, status: 200, text: () => Promise.resolve(JSON.stringify(body)) }),
    ),
  );

const reads = {
  me: (server: SavedServer) => mobileApi.me(server, DEMO_TOKEN),
  homeSummary: (server: SavedServer) => mobileApi.homeSummary(server, DEMO_TOKEN),
  homePlan: (server: SavedServer) => mobileApi.homePlan(server, DEMO_TOKEN),
  screen: (server: SavedServer) => mobileApi.screen(server, DEMO_TOKEN),
  summary: (server: SavedServer) => mobileApi.summary(server, DEMO_TOKEN, '7d'),
  schedule: (server: SavedServer) => mobileApi.schedule(server, DEMO_TOKEN),
  activity: (server: SavedServer) => mobileApi.activity(server, DEMO_TOKEN),
  alerts: (server: SavedServer) => mobileApi.alerts(server, DEMO_TOKEN),
  journal: (server: SavedServer) => mobileApi.journal(server, DEMO_TOKEN),
  cameras: (server: SavedServer) => mobileApi.cameras(server, DEMO_TOKEN),
  sensorDevices: (server: SavedServer) => mobileApi.sensorDevices(server, DEMO_TOKEN),
  sensorProtocols: (server: SavedServer) => mobileApi.sensorProtocols(server, DEMO_TOKEN),
};

afterEach(() => vi.unstubAllGlobals());

describe.each(Object.entries(reads))('answer of %s', (name, read) => {
  it('refuses what the screens cannot show, without signing anyone out', async () => {
    const lists = ['schedule', 'cameras', 'sensorDevices', 'sensorProtocols'];
    for (const body of [{}, null, 'ok', { items: [null] }, ...(lists.includes(name) ? [] : [[]])]) {
      answers(body);
      const error = await read(box).then(
        () => null,
        (cause: unknown) => cause,
      );
      expect(error).toMatchObject({ code: 'INVALID' });
      expect(isMobileApiAuthError(error)).toBe(false);
      expect(isMobileApiNetworkError(error)).toBe(false);
    }
  });

  it('accepts what a home answers', async () => {
    const body = await read(demo);
    answers(body);
    await expect(read(box)).resolves.toEqual(JSON.parse(JSON.stringify(body)));
  });
});

describe('home data with a missing part', () => {
  it.each(['rooms', 'roomSummaries', 'cards', 'presence'])('refuses no %s', async (field) => {
    const body = { ...(await reads.homeSummary(demo)), [field]: undefined };
    answers(body);
    await expect(reads.homeSummary(box)).rejects.toMatchObject({ code: 'INVALID' });
  });

  it.each(['state', 'grant'])('refuses a TV screen without %s', async (field) => {
    const body = { ...(await reads.screen(demo)), [field]: undefined };
    answers(body);
    await expect(reads.screen(box)).rejects.toMatchObject({ code: 'INVALID' });
  });
});
