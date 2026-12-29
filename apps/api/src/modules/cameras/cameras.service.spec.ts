import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { encryptCameraSecret } from './camera-crypto';
import { CamerasService } from './cameras.service';

const camera = {
  id: 'camera-1',
  homeId: 'home-1',
  roomId: 'room-1',
  deviceId: 'device-1',
  name: 'Salon',
  provider: 'reolink',
  streamKey: 'camera_stream_1',
  streamEntityId: 'camera.salon',
  personEntityId: 'binary_sensor.salon_person',
  privacyEntityId: 'switch.salon_privacy',
  streamUrlEncrypted: 'unused',
  status: 'ONLINE',
  compatibility: 'VALIDATED',
  liveEnabled: true,
  talkEnabled: true,
  ptzEnabled: true,
  privacySupported: true,
  snapshotEnabled: true,
  privacyMode: false,
  consentedAt: new Date(),
  consentedById: 'user-1',
  lastSeenAt: new Date(),
  lastPersonSeenAt: null,
  createdAt: new Date(),
  updatedAt: new Date(),
};

describe('camera background checks', () => {
  it('survives a database that does not answer: the rejection would stop the whole API', async () => {
    const mediaRoot = await mkdtemp(join(tmpdir(), 'elise-camera-'));
    vi.stubEnv('CAMERA_MEDIA_ROOT', mediaRoot);
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    const unhandled = vi.fn();
    process.on('unhandledRejection', unhandled);
    const findMany = vi.fn().mockRejectedValue(new Error('Timed out fetching a new connection'));
    const prisma = { camera: { findMany }, cameraSnapshot: { findMany } };
    const service = new CamerasService(prisma as never, {} as never);
    try {
      await service.onModuleInit();
      vi.advanceTimersByTime(15 * 60_000);
      vi.useRealTimers();
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(findMany.mock.calls.length).toBeGreaterThan(15);
      expect(unhandled).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
      vi.unstubAllEnvs();
      service.onModuleDestroy();
      process.off('unhandledRejection', unhandled);
      await rm(mediaRoot, { recursive: true, force: true });
    }
  });
});

describe('camera media authorization', () => {
  it('issues a scoped short-lived ticket for an authenticated caregiver', async () => {
    process.env.CAMERA_TICKET_KEY = 'camera-ticket-test-secret';
    const prisma = {
      home: { findFirst: vi.fn().mockResolvedValue({ id: 'home-1' }) },
      camera: {
        findFirst: vi.fn().mockResolvedValue(camera),
        findUnique: vi.fn().mockResolvedValue(camera),
      },
      auditLog: { create: vi.fn().mockResolvedValue({}) },
    };
    const service = new CamerasService(prisma as never, {} as never);
    const session = await service.liveSession('user-1', camera.id, true);
    const url = new URL(session.mediaUrl, 'https://elise.test');
    expect(session.talkEnabled).toBe(true);
    await expect(
      service.authorizeMedia(url.searchParams.get('ticket')!, camera.streamKey, true),
    ).resolves.toBe(true);
    await expect(
      service.authorizeMedia(url.searchParams.get('ticket')!, camera.streamKey, false),
    ).resolves.toBe(false);
    await expect(
      service.authorizeMedia(url.searchParams.get('ticket')!, 'another-camera', true),
    ).resolves.toBe(false);
    expect(prisma.auditLog.create).toHaveBeenCalledOnce();
    const auditInput: unknown = prisma.auditLog.create.mock.calls[0]?.[0];
    expect(JSON.stringify(auditInput)).toContain('CAMERA_TALK_STARTED');
  });

  it('refuses a live session while privacy mode is active', async () => {
    const prisma = {
      home: { findFirst: vi.fn().mockResolvedValue({ id: 'home-1' }) },
      camera: { findFirst: vi.fn().mockResolvedValue({ ...camera, privacyMode: true }) },
    };
    const service = new CamerasService(prisma as never, {} as never);
    await expect(service.liveSession('user-1', camera.id, false)).rejects.toThrow(
      'Le mode intimité est actif.',
    );
  });

  it('revokes an existing media ticket as soon as privacy mode is active', async () => {
    process.env.CAMERA_TICKET_KEY = 'camera-ticket-test-secret';
    const prisma = {
      home: { findFirst: vi.fn().mockResolvedValue({ id: 'home-1' }) },
      camera: {
        findFirst: vi.fn().mockResolvedValue(camera),
        findUnique: vi.fn().mockResolvedValue({ ...camera, privacyMode: true }),
      },
      auditLog: { create: vi.fn().mockResolvedValue({}) },
    };
    const service = new CamerasService(prisma as never, {} as never);
    const session = await service.liveSession('user-1', camera.id, false);
    const url = new URL(session.mediaUrl, 'https://elise.test');

    await expect(
      service.authorizeMedia(url.searchParams.get('ticket')!, camera.streamKey, false),
    ).resolves.toBe(false);
  });
});

/**
 * The video service as shipped: it applies every change, then answers 400 because it cannot save
 * its read-only configuration.
 */
function fakeGo2rtc(initial: Record<string, { watched?: boolean }> = {}) {
  const state = {
    streams: new Map(Object.entries(initial)),
    restarts: 0,
    down: false,
    refuse: false,
  };
  const answer = (status: number, body: unknown = '') =>
    new Response(typeof body === 'string' ? body : JSON.stringify(body), { status });
  vi.stubGlobal(
    'fetch',
    vi.fn((input: string, init: RequestInit = {}) => {
      if (state.down) return Promise.reject(new TypeError('fetch failed'));
      const url = new URL(input);
      const method = init.method ?? 'GET';
      if (url.pathname === '/api/restart') {
        state.restarts += 1;
        state.streams.clear();
        return Promise.resolve(answer(200));
      }
      if (url.pathname === '/api/frame.jpeg')
        return Promise.resolve(answer(state.streams.has(url.searchParams.get('src')!) ? 200 : 404));
      if (method === 'PUT' && !state.refuse) state.streams.set(url.searchParams.get('name')!, {});
      if (method === 'DELETE') state.streams.delete(url.searchParams.get('src')!);
      if (method !== 'GET') return Promise.resolve(answer(400, 'read-only file system'));
      return Promise.resolve(
        answer(
          200,
          Object.fromEntries(
            [...state.streams].map(([name, { watched }]) => [
              name,
              { producers: [], consumers: watched ? [{}] : null },
            ]),
          ),
        ),
      );
    }),
  );
  return state;
}

function streamFixture(overrides: Array<Partial<typeof camera>> = [{}]) {
  process.env.CAMERA_ENCRYPTION_KEY = 'camera-encryption-test-secret';
  const rows = overrides.map((override) => ({
    ...camera,
    streamUrlEncrypted: encryptCameraSecret('rtsp://192.168.0.30:554/main'),
    ...override,
  }));
  const row = (id: string) => rows.find((item) => item.id === id)!;
  const prisma = {
    home: { findFirst: vi.fn().mockResolvedValue({ id: 'home-1' }) },
    room: { findFirst: vi.fn().mockResolvedValue({ id: 'room-1', kind: 'LIVING_ROOM' }) },
    camera: {
      findMany: vi.fn(() => Promise.resolve(rows)),
      findFirst: vi.fn(({ where }: { where: { id: string } }) => Promise.resolve(row(where.id))),
      findUniqueOrThrow: vi.fn(({ where }: { where: { id: string } }) =>
        Promise.resolve(row(where.id)),
      ),
      update: vi.fn(({ where, data }: { where: { id: string }; data: object }) =>
        Promise.resolve(Object.assign(row(where.id), data)),
      ),
      create: vi.fn(({ data }: { data: object }) => {
        const created = { ...camera, ...data, id: 'camera-new' };
        rows.push(created);
        return Promise.resolve(created);
      }),
    },
    auditLog: { create: vi.fn().mockResolvedValue({}) },
  };
  const mqtt = { executeHomeAssistantCommand: vi.fn() };
  const discovery = { discover: vi.fn(), verifyTarget: vi.fn().mockResolvedValue(undefined) };
  return {
    rows,
    prisma,
    mqtt,
    service: new CamerasService(prisma as never, mqtt as never, discovery as never),
  };
}

describe('camera streams', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('registers again the cameras the video service lost when it restarted', async () => {
    const go2rtc = fakeGo2rtc();
    const { service, rows } = streamFixture([{ status: 'OFFLINE' }]);
    await service.refreshCameraHealth();
    expect(go2rtc.streams.has(camera.streamKey)).toBe(true);
    expect(rows[0]!.status).toBe('ONLINE');
  });

  it('marks a camera degraded when the video service really refuses its stream', async () => {
    const go2rtc = fakeGo2rtc();
    go2rtc.refuse = true;
    const { service, rows } = streamFixture();
    await service.refreshCameraHealth();
    expect(rows[0]!.status).toBe('DEGRADED');
  });

  it('closes the stream of a camera turned private while the video service was down', async () => {
    const go2rtc = fakeGo2rtc({ [camera.streamKey]: {} });
    const { service } = streamFixture([{ privacyMode: true }]);
    await service.refreshCameraHealth();
    expect(go2rtc.streams.size).toBe(0);
    expect(go2rtc.restarts).toBe(0);
  });

  it('cuts the video someone is watching when privacy starts, and keeps the other cameras', async () => {
    const go2rtc = fakeGo2rtc({ [camera.streamKey]: { watched: true }, other: {} });
    const { service, rows, mqtt } = streamFixture([{}, { id: 'camera-2', streamKey: 'other' }]);
    await service.setPrivacy('user-1', camera.id, { enabled: true });
    expect(go2rtc.restarts).toBe(1);
    expect(rows[0]!.privacyMode).toBe(true);
    expect(mqtt.executeHomeAssistantCommand).toHaveBeenCalledWith(
      expect.objectContaining({ service: 'turn_on' }),
    );
    await vi.waitFor(() => expect([...go2rtc.streams.keys()]).toEqual(['other']));
  });

  it('still closes the shutter of the camera when the video service does not answer', async () => {
    const go2rtc = fakeGo2rtc();
    go2rtc.down = true;
    const { service, rows, mqtt, prisma } = streamFixture();
    await service.setPrivacy('user-1', camera.id, { enabled: true });
    expect(rows[0]!.privacyMode).toBe(true);
    expect(mqtt.executeHomeAssistantCommand).toHaveBeenCalledOnce();
    expect(prisma.auditLog.create).toHaveBeenCalledOnce();
  });
});
