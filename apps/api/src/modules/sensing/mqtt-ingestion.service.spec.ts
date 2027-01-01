import { EventEmitter } from 'node:events';
import { connectEliseMqtt } from '@elise/mqtt';
import { MQTT_TOPICS } from '@elise/contracts';
import { Prisma } from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';
import { MqttIngestionService } from './mqtt-ingestion.service';

vi.mock('@elise/mqtt', () => ({ connectEliseMqtt: vi.fn() }));

function connectedService(ingest = vi.fn().mockResolvedValue({ accepted: true })) {
  const client = new EventEmitter();
  Object.assign(client, { subscribe: vi.fn(), publish: vi.fn(), end: vi.fn() });
  vi.mocked(connectEliseMqtt).mockReturnValue(client as never);
  const service = new MqttIngestionService({ ingest } as never, {} as never);
  service.onModuleInit();
  return { client, service, ingest };
}

describe('MqttIngestionService Zigbee pairing', () => {
  it('uses the supported permit-join payload and caps it at 254 seconds', () => {
    const publish = vi.fn();
    const service = new MqttIngestionService({} as never, {} as never);
    (service as unknown as { client: { publish: typeof publish } }).client = { publish };

    service.setZigbeePairing(true, 300);
    service.setZigbeePairing(false, 0);

    expect(publish).toHaveBeenNthCalledWith(
      1,
      'zigbee2mqtt/bridge/request/permit_join',
      JSON.stringify({ time: 254 }),
      { qos: 1 },
    );
    expect(publish).toHaveBeenNthCalledWith(
      2,
      'zigbee2mqtt/bridge/request/permit_join',
      JSON.stringify({ time: 0 }),
      { qos: 1 },
    );
  });

  it('reopens a search in progress when Zigbee2MQTT restarts with joining closed', () => {
    vi.useFakeTimers();
    try {
      const client = new EventEmitter();
      const publish = vi.fn();
      Object.assign(client, { subscribe: vi.fn(), publish, end: vi.fn() });
      vi.mocked(connectEliseMqtt).mockReturnValue(client as never);
      const equipment = { reconcileZigbeeDevices: vi.fn().mockResolvedValue(undefined) };
      const service = new MqttIngestionService({} as never, equipment as never);
      service.onModuleInit();
      const state = (value: string) =>
        client.emit(
          'message',
          'zigbee2mqtt/bridge/state',
          Buffer.from(JSON.stringify({ state: value })),
        );

      state('online');
      service.setZigbeePairing(true, 240);
      vi.advanceTimersByTime(60_000);
      publish.mockClear();
      state('offline');
      state('online');

      expect(publish).toHaveBeenCalledWith(
        'zigbee2mqtt/bridge/request/permit_join',
        JSON.stringify({ time: 180 }),
        { qos: 1 },
      );

      service.setZigbeePairing(false, 0);
      publish.mockClear();
      state('offline');
      state('online');
      expect(publish).not.toHaveBeenCalledWith(
        'zigbee2mqtt/bridge/request/permit_join',
        expect.anything(),
        expect.anything(),
      );
      service.onModuleDestroy();
    } finally {
      vi.useRealTimers();
    }
  });

  it('removes a device from the Zigbee network without blocking future pairing', () => {
    const publish = vi.fn();
    const service = new MqttIngestionService({} as never, {} as never);
    (service as unknown as { client: { publish: typeof publish } }).client = { publish };

    service.removeZigbeeDevice('0x00124b0023456789');

    expect(publish).toHaveBeenCalledWith(
      'zigbee2mqtt/bridge/request/device/remove',
      JSON.stringify({ id: '0x00124b0023456789', force: true, block: false }),
      { qos: 1 },
    );
  });

  it('waits for Zigbee2MQTT to confirm removal of an abandoned sensor', async () => {
    const { client, service } = connectedService();
    const removal = service.removeZigbeeDeviceConfirmed('0x00124b0023456789');
    const publish = (client as unknown as { publish: ReturnType<typeof vi.fn> }).publish;
    const request = JSON.parse(publish.mock.lastCall?.[1] as string) as {
      transaction: string;
      id: string;
    };
    expect(request.id).toBe('0x00124b0023456789');
    client.emit(
      'message',
      'zigbee2mqtt/bridge/response/device/remove',
      Buffer.from(
        JSON.stringify({
          status: 'ok',
          data: { id: request.id },
          transaction: request.transaction,
        }),
      ),
    );

    await expect(removal).resolves.toBeUndefined();
    service.onModuleDestroy();
  });

  it('keeps a provisional sensor when Zigbee2MQTT refuses removal', async () => {
    const { client, service } = connectedService();
    const removal = service.removeZigbeeDeviceConfirmed('0x00124b0023456789');
    const publish = (client as unknown as { publish: ReturnType<typeof vi.fn> }).publish;
    const request = JSON.parse(publish.mock.lastCall?.[1] as string) as {
      transaction: string;
    };
    client.emit(
      'message',
      'zigbee2mqtt/bridge/response/device/remove',
      Buffer.from(
        JSON.stringify({
          status: 'error',
          error: 'Removal failed',
          transaction: request.transaction,
        }),
      ),
    );

    await expect(removal).rejects.toThrow('Removal failed');
    service.onModuleDestroy();
  });

  it('does not claim membership before Zigbee2MQTT inventory is received', () => {
    const service = new MqttIngestionService({} as never, {} as never);

    expect(service.isZigbeeDeviceJoined('0x00124b0023456789')).toBeNull();
  });

  it('records explicit Zigbee joins only after the session starts', () => {
    const { client, service } = connectedService();
    const startedAt = new Date(Date.now() - 1_000);
    client.emit(
      'message',
      'zigbee2mqtt/bridge/event',
      Buffer.from(
        JSON.stringify({
          type: 'device_joined',
          data: { ieee_address: '0x00124B0023456789' },
        }),
      ),
    );

    expect(service.zigbeeDevicesJoinedSince(startedAt)).toEqual(['0x00124b0023456789']);
    expect(service.zigbeeDevicesJoinedSince(new Date(Date.now() + 1_000))).toEqual([]);
    service.onModuleDestroy();
  });

  it('records a failed interview and clears it after a successful retry', () => {
    const { client, service } = connectedService();
    const startedAt = new Date(Date.now() - 1_000);
    const event = (status: 'failed' | 'successful') =>
      client.emit(
        'message',
        'zigbee2mqtt/bridge/event',
        Buffer.from(
          JSON.stringify({
            type: 'device_interview',
            data: { ieee_address: '0x00124B0023456789', status },
          }),
        ),
      );

    event('failed');
    expect(service.zigbeeInterviewFailedSince(startedAt)).toBe(true);
    event('successful');
    expect(service.zigbeeInterviewFailedSince(startedAt)).toBe(false);
    service.onModuleDestroy();
  });

  const zigbeeEvent = (client: EventEmitter, type: string, data: Record<string, unknown> = {}) =>
    client.emit(
      'message',
      'zigbee2mqtt/bridge/event',
      Buffer.from(JSON.stringify({ type, data: { ieee_address: '0x00124B0023456789', ...data } })),
    );

  it('treats a half-paired device interviewed again during a search as a new join', () => {
    const { client, service } = connectedService();
    const startedAt = new Date(Date.now() - 1_000);
    // Outside a search, an interview is not somebody adding a sensor.
    zigbeeEvent(client, 'device_interview', { status: 'started' });
    expect(service.zigbeeDevicesJoinedSince(startedAt)).toEqual([]);

    service.setZigbeePairing(true, 240);
    zigbeeEvent(client, 'device_interview', { status: 'started' });
    expect(service.zigbeeDevicesJoinedSince(startedAt)).toEqual(['0x00124b0023456789']);
    service.onModuleDestroy();
  });

  it('remembers a finished interview and whether the model is known', () => {
    const { client, service } = connectedService();
    const startedAt = new Date(Date.now() - 1_000);
    zigbeeEvent(client, 'device_interview', { status: 'successful', supported: false });
    expect(service.zigbeeInterviewsSince(startedAt)).toMatchObject([
      { identifier: '0x00124b0023456789', supported: false },
    ]);
    // A new join starts over.
    zigbeeEvent(client, 'device_joined');
    expect(service.zigbeeInterviewsSince(startedAt)).toEqual([]);
    zigbeeEvent(client, 'device_interview', { status: 'successful' });
    expect(service.zigbeeInterviewsSince(startedAt)).toMatchObject([{ supported: true }]);
    expect(service.zigbeeInterviewsSince(new Date(Date.now() + 1_000))).toEqual([]);
    service.onModuleDestroy();
  });

  it('notes a known device that comes back during a search, and only then', () => {
    const { client, service } = connectedService();
    const startedAt = new Date(Date.now() - 1_000);
    zigbeeEvent(client, 'device_announce');
    expect(service.zigbeeDevicesAnnouncedSince(startedAt)).toEqual([]);

    service.setZigbeePairing(true, 240);
    zigbeeEvent(client, 'device_announce');
    expect(service.zigbeeDevicesAnnouncedSince(startedAt)).toMatchObject([
      { identifier: '0x00124b0023456789' },
    ]);
    // A device that really joined is already followed as such.
    zigbeeEvent(client, 'device_joined');
    expect(service.zigbeeDevicesAnnouncedSince(startedAt)).toEqual([]);
    service.onModuleDestroy();
  });

  it('serializes MQTT event ingestion so reports cannot exhaust the database pool', async () => {
    let finishFirst!: (value: { accepted: boolean }) => void;
    const first = new Promise<{ accepted: boolean }>((resolve) => {
      finishFirst = resolve;
    });
    const ingest = vi.fn().mockReturnValueOnce(first).mockResolvedValue({ accepted: true });
    const { client, service } = connectedService(ingest);
    client.emit('message', MQTT_TOPICS.events, Buffer.from('{"eventId":"one"}'));
    client.emit('message', MQTT_TOPICS.events, Buffer.from('{"eventId":"two"}'));
    await Promise.resolve();

    expect(ingest).toHaveBeenCalledTimes(1);
    finishFirst({ accepted: true });
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(ingest).toHaveBeenCalledTimes(2);
    expect(ingest).toHaveBeenNthCalledWith(2, { eventId: 'two' });
    service.onModuleDestroy();
  });

  it('stores an SOS received while the database restarts', async () => {
    const ingest = vi
      .fn()
      .mockRejectedValueOnce(new Prisma.PrismaClientInitializationError('unreachable', 'test'))
      .mockResolvedValue({ accepted: true });
    const { client } = connectedService(ingest);

    client.emit('message', MQTT_TOPICS.events, Buffer.from('{"eventId":"sos"}'));

    await vi.waitFor(() => expect(ingest).toHaveBeenCalledTimes(2), 5_000);
    expect(ingest).toHaveBeenLastCalledWith({ eventId: 'sos' });
  });

  it('does not insist on an event that the database will never accept', async () => {
    const ingest = vi
      .fn()
      .mockRejectedValueOnce(new Error('invalid event'))
      .mockResolvedValue({ accepted: true });
    const { client } = connectedService(ingest);

    client.emit('message', MQTT_TOPICS.events, Buffer.from('{"eventId":"bad"}'));
    client.emit('message', MQTT_TOPICS.events, Buffer.from('{"eventId":"next"}'));

    await vi.waitFor(() => expect(ingest).toHaveBeenLastCalledWith({ eventId: 'next' }));
    expect(ingest).toHaveBeenCalledTimes(2);
  });

  it('stores one inventory at a time and skips the ones already outdated', async () => {
    const client = new EventEmitter();
    Object.assign(client, { subscribe: vi.fn(), publish: vi.fn(), end: vi.fn() });
    vi.mocked(connectEliseMqtt).mockReturnValue(client as never);
    let release = () => undefined as void;
    const ingestInventory = vi
      .fn()
      .mockImplementationOnce(() => new Promise<void>((resolve) => (release = resolve)))
      .mockResolvedValue(undefined);
    new MqttIngestionService({} as never, { ingestInventory } as never).onModuleInit();

    for (const revision of [1, 2, 3, 4])
      client.emit('message', MQTT_TOPICS.inventory, Buffer.from(JSON.stringify({ revision })));
    expect(ingestInventory).toHaveBeenCalledTimes(1);
    release();

    await vi.waitFor(() => expect(ingestInventory).toHaveBeenCalledTimes(2));
    expect(ingestInventory).toHaveBeenLastCalledWith({ revision: 4 }, undefined);
  });
});
