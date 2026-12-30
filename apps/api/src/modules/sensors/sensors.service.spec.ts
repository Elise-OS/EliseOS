/* eslint-disable @typescript-eslint/no-unsafe-assignment -- Vitest asymmetric matchers use `any`. */
import { describe, expect, it, vi } from 'vitest';
import { SensorsService } from './sensors.service';

const membershipHome = { id: 'home-1' };

const detectedDevice = (now = new Date('2026-08-21T10:00:00.000Z')) => ({
  id: 'device-sonoff',
  homeId: 'home-1',
  name: 'SNZB-02P',
  displayName: null,
  manufacturer: 'SONOFF',
  model: 'SNZB-02P',
  protocol: 'zigbee',
  integration: 'zigbee2mqtt',
  installationStatus: 'NEEDS_PLACEMENT',
  enabled: true,
  placementConfirmedAt: null,
  room: null,
  sensors: [
    {
      id: 'sensor-temperature',
      entityId: 'sensor.sonoff_temperature',
      capability: 'temperature',
      sourceName: 'Temperature',
      status: 'ONLINE',
      available: true,
      unit: '°C',
      lastSeenAt: now,
      analysisEnabled: true,
      classificationSource: 'METADATA',
      classificationConfidence: 1,
      classificationReason: 'device class',
      classificationConfirmedAt: null,
      removedAt: null,
      events: [{ payload: { value: 21.7 } }],
    },
    {
      id: 'sensor-humidity',
      entityId: 'sensor.sonoff_humidity',
      capability: 'humidity',
      sourceName: 'Humidity',
      status: 'ONLINE',
      available: true,
      unit: '%',
      lastSeenAt: now,
      analysisEnabled: true,
      classificationSource: 'METADATA',
      classificationConfidence: 1,
      classificationReason: 'device class',
      classificationConfirmedAt: null,
      removedAt: null,
      events: [{ payload: { value: 48 } }],
    },
    {
      id: 'sensor-battery',
      entityId: 'sensor.sonoff_battery',
      capability: 'battery',
      sourceName: 'Battery',
      status: 'ONLINE',
      available: true,
      unit: '%',
      lastSeenAt: now,
      analysisEnabled: true,
      classificationSource: 'METADATA',
      classificationConfidence: 1,
      classificationReason: 'device class',
      classificationConfirmedAt: null,
      removedAt: null,
      events: [{ payload: { value: 96 } }],
    },
  ],
});

const latestReadings = (device: ReturnType<typeof detectedDevice>) =>
  device.sensors.flatMap((sensor) =>
    sensor.events[0]
      ? [{ sensorId: sensor.id, payload: sensor.events[0].payload, occurredAt: sensor.lastSeenAt }]
      : [],
  );

describe('SensorsService physical device views', () => {
  it('uses a friendly name for a presence sensor instead of a technical entity name', () => {
    const base = detectedDevice();
    const service = new SensorsService({} as never, {} as never);
    const result = (
      service as unknown as { deviceView(device: unknown): { name: string } }
    ).deviceView({
      ...base,
      name: 'Tvoc alert enable',
      model: 'Multi-function smart presence sensor R3',
      sensors: [{ ...base.sensors[0], capability: 'occupancy', sourceName: 'Occupancy' }],
    });

    expect(result.name).toBe('Capteur de présence');
  });

  it('presents the Third Reality Wireless motion sensor as movement', () => {
    const base = detectedDevice();
    const service = new SensorsService({} as never, {} as never);
    const result = (
      service as unknown as {
        deviceView(device: unknown): {
          name: string;
          capabilities: Array<{ capability: string; label: string; primary: boolean }>;
        };
      }
    ).deviceView({
      ...base,
      name: 'Occupancy',
      manufacturer: 'Third Reality',
      model: 'Wireless motion sensor',
      sensors: [
        { ...base.sensors[0], capability: 'occupancy', sourceName: 'Occupancy' },
        {
          ...base.sensors[1],
          capability: 'voltage',
          sourceName: 'Voltage',
          entityId: 'sensor.third_reality_voltage',
        },
      ],
    });

    expect(result.name).toBe('Détecteur de mouvement');
    expect(result.capabilities).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ capability: 'motion', label: 'Mouvement', primary: true }),
        expect.objectContaining({ capability: 'voltage', primary: false }),
      ]),
    );
  });

  it('unpairs a Zigbee sensor before removing it from Élise', async () => {
    const updateMany = vi.fn().mockResolvedValue({ count: 2 });
    const deleteDevice = vi.fn().mockResolvedValue(undefined);
    const removeZigbeeDeviceConfirmed = vi.fn().mockResolvedValue(undefined);
    const updatePlan = vi.fn().mockResolvedValue({ count: 1 });
    const placement = (id: string, equipmentId: string) => ({
      id,
      kind: 'SENSOR',
      equipmentId,
      equipmentRefKind: 'DEVICE',
      roomId: 'room-1',
      floorId: 'floor-1',
      x: 50,
      y: 50,
    });
    // The first attempt collides with the departure message of the same sensor.
    const deleteTurns = deleteDevice.mockRejectedValueOnce(
      Object.assign(new Error('deadlock detected'), { code: 'P2034' }),
    );
    const lock = vi.fn().mockResolvedValue([]);
    const prisma = {
      $queryRaw: lock,
      home: { findFirst: vi.fn().mockResolvedValue(membershipHome) },
      device: {
        findFirst: vi.fn().mockResolvedValue({
          ...detectedDevice(),
          networkIdentifier: '0x00124b0023456789',
        }),
        delete: deleteDevice,
      },
      sensor: { updateMany },
      deviceEntity: { updateMany: vi.fn().mockResolvedValue({ count: 2 }) },
      homePlan: {
        findUnique: vi.fn().mockResolvedValue({
          id: 'plan-1',
          revision: 1,
          data: {
            schemaVersion: 1,
            revision: 1,
            configured: true,
            levels: [
              {
                id: 'floor-1',
                name: 'Ground',
                floor: 0,
                order: 0,
                width: 500,
                height: 500,
                rooms: [],
                openings: [],
                stairs: [],
                items: [],
              },
            ],
            placements: [placement('sonoff', 'device-sonoff'), placement('other', 'other-device')],
            connections: [],
          },
        }),
        updateMany: updatePlan,
      },
      $transaction: vi.fn(async (callback: (tx: unknown) => Promise<unknown>) => callback(prisma)),
    };
    const mqtt = {
      zigbeeStatus: vi.fn().mockReturnValue({ online: true }),
      removeZigbeeDeviceConfirmed,
    };
    const service = new SensorsService(prisma as never, mqtt as never);

    const result = await service.remove('user-1', 'device-sonoff');

    expect(removeZigbeeDeviceConfirmed).toHaveBeenCalledWith('0x00124b0023456789');
    expect(updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { deviceId: 'device-sonoff', homeId: 'home-1' },
        data: expect.objectContaining({ removedAt: expect.any(Date), available: false }),
      }),
    );
    expect(deleteTurns).toHaveBeenCalledTimes(2);
    expect(deleteDevice).toHaveBeenLastCalledWith({ where: { id: 'device-sonoff' } });
    expect(removeZigbeeDeviceConfirmed).toHaveBeenCalledTimes(1);
    expect(lock.mock.invocationCallOrder[0]!).toBeLessThan(updateMany.mock.invocationCallOrder[0]!);
    expect(prisma.deviceEntity.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { deviceId: 'device-sonoff', homeId: 'home-1' } }),
    );
    expect(updatePlan).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          data: expect.objectContaining({
            placements: [expect.objectContaining({ equipmentId: 'other-device' })],
          }),
        }),
      }),
    );
    expect(result).toEqual({ removed: true, unpaired: true });
  });

  it('keeps a sensor in Élise if Zigbee refuses to remove it', async () => {
    const deleteDevice = vi.fn();
    const prisma = {
      home: { findFirst: vi.fn().mockResolvedValue(membershipHome) },
      device: {
        findFirst: vi.fn().mockResolvedValue({
          ...detectedDevice(),
          networkIdentifier: '0x00124b0023456789',
        }),
        delete: deleteDevice,
      },
      $transaction: vi.fn(),
    };
    const mqtt = {
      zigbeeStatus: vi.fn().mockReturnValue({ online: true }),
      removeZigbeeDeviceConfirmed: vi.fn().mockRejectedValue(new Error('Removal failed')),
    };

    await expect(
      new SensorsService(prisma as never, mqtt as never).remove('user-1', 'device-sonoff'),
    ).rejects.toThrow('Removal failed');
    expect(deleteDevice).not.toHaveBeenCalled();
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('chooses the available connection automatically without asking the user', async () => {
    const createdAt = new Date();
    const createdSession = {
      id: 'onboarding-auto',
      homeId: 'home-1',
      deviceId: null,
      requestedById: 'user-1',
      protocol: 'zigbee',
      status: 'WAITING_FOR_DEVICE',
      step: 'PAIRING',
      errorCode: null,
      errorMessage: null,
      expiresAt: new Date(Date.now() + 240_000),
      createdAt,
      updatedAt: createdAt,
    };
    const create = vi.fn().mockResolvedValue(createdSession);
    const prisma = {
      home: { findFirst: vi.fn().mockResolvedValue(membershipHome) },
      sensorOnboardingSession: {
        updateMany: vi.fn().mockResolvedValue({ count: 0 }),
        findMany: vi.fn().mockResolvedValue([]),
        create,
      },
      equipmentSyncState: { upsert: vi.fn().mockResolvedValue(undefined) },
    };
    const mqtt = {
      zigbeeStatus: vi.fn().mockReturnValue({
        online: true,
        pairingOpen: false,
        updatedAt: createdAt,
        pairingResponseAt: null,
        pairingError: null,
      }),
      setZigbeePairing: vi.fn(),
      zigbeeDevicesJoinedSince: vi.fn().mockReturnValue([]),
    };
    const service = new SensorsService(prisma as never, mqtt as never);

    const result = await service.createOnboarding('user-1', {});

    const createInput = create.mock.calls[0]?.[0] as {
      data: { protocol: string; step: string };
    };
    expect(createInput.data).toMatchObject({ protocol: 'zigbee', step: 'PAIRING' });
    expect(mqtt.setZigbeePairing).toHaveBeenCalledTimes(1);
    expect(mqtt.setZigbeePairing).toHaveBeenCalledWith(true, 240);
    expect(result.protocol).toBe('zigbee');
  });

  it('does not close a newer Zigbee search when an old session is cancelled again', async () => {
    const cancelledSession = {
      id: 'onboarding-old',
      homeId: 'home-1',
      deviceId: null,
      requestedById: 'user-1',
      protocol: 'zigbee',
      status: 'CANCELLED',
      step: 'PAIRING',
      errorCode: null,
      errorMessage: null,
      expiresAt: new Date(Date.now() - 60_000),
      createdAt: new Date(Date.now() - 300_000),
      updatedAt: new Date(Date.now() - 60_000),
    };
    const prisma = {
      home: { findFirst: vi.fn().mockResolvedValue(membershipHome) },
      sensorOnboardingSession: {
        findFirst: vi.fn().mockResolvedValue(cancelledSession),
        findMany: vi.fn().mockResolvedValue([]),
        update: vi.fn().mockResolvedValue(cancelledSession),
      },
      equipmentSyncState: { updateMany: vi.fn().mockResolvedValue({ count: 0 }) },
    };
    const mqtt = {
      setZigbeePairing: vi.fn(),
      zigbeeStatus: vi.fn().mockReturnValue({
        online: true,
        pairingOpen: true,
        updatedAt: new Date(),
        pairingResponseAt: new Date(),
        pairingError: null,
      }),
    };
    const service = new SensorsService(prisma as never, mqtt as never);

    await service.cancelOnboarding('user-1', cancelledSession.id);

    expect(mqtt.setZigbeePairing).not.toHaveBeenCalled();
  });

  it('unpairs and removes a provisional sensor when step 3 is cancelled', async () => {
    const createdAt = new Date('2026-09-13T15:00:00.000Z');
    const device = {
      ...detectedDevice(),
      id: 'device-provisional',
      roomId: null,
      createdAt: new Date(createdAt.getTime() + 5_000),
      networkIdentifier: '0xb40e060fffe70ddc',
    };
    const session = {
      id: 'onboarding-provisional',
      homeId: 'home-1',
      deviceId: device.id,
      requestedById: 'user-1',
      protocol: 'zigbee',
      status: 'DEVICE_FOUND',
      step: 'CLASSIFICATION',
      errorCode: null,
      errorMessage: null,
      expiresAt: new Date('2099-09-13T15:15:00.000Z'),
      createdAt,
      updatedAt: createdAt,
      device,
    };
    const removeDevice = vi.fn().mockResolvedValue(undefined);
    const prisma = {
      home: { findFirst: vi.fn().mockResolvedValue(membershipHome) },
      sensorOnboardingSession: {
        findFirst: vi.fn().mockResolvedValue(session),
        findMany: vi.fn().mockResolvedValue([{ ...session, status: 'CANCELLED' }]),
        count: vi.fn().mockResolvedValue(0),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
      sensor: { updateMany: vi.fn().mockResolvedValue({ count: 2 }) },
      deviceEntity: { updateMany: vi.fn().mockResolvedValue({ count: 2 }) },
      device: { delete: removeDevice },
      $transaction: vi.fn(async (actions: Promise<unknown>[]) => Promise.all(actions)),
    };
    const mqtt = {
      zigbeeStatus: vi.fn().mockReturnValue({ online: true, pairingOpen: false }),
      removeZigbeeDeviceConfirmed: vi.fn().mockResolvedValue(undefined),
    };

    await new SensorsService(prisma as never, mqtt as never).cancelOnboarding('user-1', session.id);

    expect(mqtt.removeZigbeeDeviceConfirmed).toHaveBeenCalledWith(device.networkIdentifier);
    expect(removeDevice).toHaveBeenCalledWith({ where: { id: device.id } });
    expect(prisma.sensor.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { deviceId: device.id } }),
    );
  });

  it('expires an abandoned step 3 and removes its provisional device', async () => {
    const device = {
      ...detectedDevice(),
      id: 'device-expired',
      roomId: null,
      networkIdentifier: '0xb40e060fffe848a9',
    };
    const expiredAt = new Date(Date.now() - 1_000);
    const session = {
      id: 'onboarding-expired',
      homeId: 'home-1',
      deviceId: device.id,
      protocol: 'zigbee',
      status: 'DEVICE_FOUND',
      expiresAt: expiredAt,
      createdAt: new Date(expiredAt.getTime() - 15 * 60_000),
      device,
    };
    const expire = vi.fn().mockResolvedValue({ count: 1 });
    const removeDevice = vi.fn().mockResolvedValue(undefined);
    const prisma = {
      sensorOnboardingSession: {
        findMany: vi.fn().mockResolvedValue([session]),
        updateMany: expire,
        count: vi.fn().mockResolvedValue(0),
      },
      equipmentSyncState: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
      sensor: { updateMany: vi.fn().mockResolvedValue({ count: 2 }) },
      deviceEntity: { updateMany: vi.fn().mockResolvedValue({ count: 2 }) },
      device: { delete: removeDevice },
      $transaction: vi.fn(async (actions: Promise<unknown>[]) => Promise.all(actions)),
    };
    const mqtt = {
      zigbeeStatus: vi.fn().mockReturnValue({ online: true }),
      setZigbeePairing: vi.fn(),
      removeZigbeeDeviceConfirmed: vi.fn().mockResolvedValue(undefined),
    };
    const service = new SensorsService(prisma as never, mqtt as never);

    await (
      service as unknown as { cleanupAbandonedOnboardings(): Promise<void> }
    ).cleanupAbandonedOnboardings();

    expect(expire).toHaveBeenCalledWith(
      expect.objectContaining({ data: { status: 'EXPIRED', errorCode: 'SESSION_EXPIRED' } }),
    );
    expect(mqtt.removeZigbeeDeviceConfirmed).toHaveBeenCalledWith(device.networkIdentifier);
    expect(removeDevice).toHaveBeenCalledWith({ where: { id: device.id } });
  });

  it('never lists an unconfirmed device before room assignment', async () => {
    const findDevices = vi.fn().mockResolvedValue([]);
    const findSensors = vi.fn().mockResolvedValue([]);
    const prisma = {
      home: { findFirst: vi.fn().mockResolvedValue(membershipHome) },
      device: { findMany: findDevices },
      sensor: { findMany: findSensors },
    };

    expect(await new SensorsService(prisma as never, {} as never).list('user-1')).toEqual([]);
    expect(findDevices).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ roomId: { not: null } }) }),
    );
    expect(findSensors).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ roomId: { not: null } }) }),
    );
  });

  it('attaches a re-paired sensor that existed before the current session', async () => {
    const sessionStartedAt = new Date('2026-08-21T10:00:00.000Z');
    const waitingSession = {
      id: 'onboarding-repair',
      homeId: 'home-1',
      deviceId: null,
      requestedById: 'user-1',
      protocol: 'zigbee',
      status: 'WAITING_FOR_DEVICE',
      step: 'PAIRING',
      errorCode: null,
      errorMessage: null,
      expiresAt: new Date('2099-08-21T10:04:00.000Z'),
      createdAt: sessionStartedAt,
      updatedAt: sessionStartedAt,
    };
    const device = {
      ...detectedDevice(new Date('2026-08-21T10:00:05.000Z')),
      createdAt: new Date('2026-08-20T10:00:00.000Z'),
      networkIdentifier: '0x00124b0023456789',
    };
    const foundSession = {
      ...waitingSession,
      deviceId: device.id,
      status: 'DEVICE_FOUND',
      step: 'CLASSIFICATION',
    };
    const findFirst = vi.fn().mockResolvedValueOnce(device).mockResolvedValueOnce(device);
    const prisma = {
      home: { findFirst: vi.fn().mockResolvedValue(membershipHome) },
      $queryRaw: vi.fn().mockResolvedValue(latestReadings(device)),
      device: { findFirst, findMany: vi.fn().mockResolvedValue([]) },
      sensorOnboardingSession: {
        findFirst: vi.fn().mockResolvedValue(waitingSession),
        update: vi.fn().mockResolvedValue(foundSession),
      },
      equipmentSyncState: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
    };
    const mqtt = {
      zigbeeStatus: vi.fn().mockReturnValue({ pairingError: null }),
      zigbeeDevicesJoinedSince: vi.fn().mockReturnValue(['0x00124b0023456789']),
      setZigbeePairing: vi.fn(),
    };
    const service = new SensorsService(prisma as never, mqtt as never);

    const result = await service.onboarding('user-1', waitingSession.id);

    const detectionQuery = findFirst.mock.calls[0]?.[0] as {
      where: { AND: unknown[]; NOT: unknown };
    };
    expect(detectionQuery.where.AND).toContainEqual({
      OR: [
        { createdAt: { gte: sessionStartedAt } },
        { networkIdentifier: { in: ['0x00124b0023456789'] } },
      ],
    });
    expect(detectionQuery.where.NOT).toBeDefined();
    expect(mqtt.zigbeeDevicesJoinedSince).toHaveBeenCalledWith(sessionStartedAt);
    expect(result.status).toBe('DEVICE_FOUND');
    expect(result.detectedDevice?.detectedType).toBe('TEMPERATURE_HUMIDITY');
  });

  it('does not mistake a reporting installed sensor for the new sensor', async () => {
    const startedAt = new Date('2026-08-21T10:00:00.000Z');
    const session = {
      id: 'onboarding-new',
      homeId: 'home-1',
      protocol: 'zigbee',
      status: 'WAITING_FOR_DEVICE',
      createdAt: startedAt,
      expiresAt: new Date('2099-08-21T10:04:00.000Z'),
    };
    const oldR3 = {
      ...detectedDevice(new Date('2026-08-21T10:00:05.000Z')),
      createdAt: new Date('2026-08-20T10:00:00.000Z'),
      updatedAt: new Date('2026-08-21T10:00:05.000Z'),
      networkIdentifier: '0x00124b0023456789',
    };
    const findFirst = vi.fn().mockImplementation(
      ({
        where,
      }: {
        where: {
          AND: Array<{
            OR: Array<{ createdAt?: { gte: Date }; networkIdentifier?: { in: string[] } }>;
          }>;
        };
      }) => {
        const evidence = where.AND[1]?.OR ?? [];
        return evidence.some(
          (condition) =>
            (condition.createdAt && oldR3.createdAt >= condition.createdAt.gte) ||
            (condition.networkIdentifier &&
              condition.networkIdentifier.in.includes(oldR3.networkIdentifier)),
        )
          ? oldR3
          : null;
      },
    );
    const prisma = {
      home: { findFirst: vi.fn().mockResolvedValue(membershipHome) },
      device: { findFirst },
      sensorOnboardingSession: { findFirst: vi.fn().mockResolvedValue(session) },
    };
    const mqtt = {
      zigbeeStatus: vi.fn().mockReturnValue({ pairingError: null, pairingOpen: true }),
      zigbeeDevicesJoinedSince: vi.fn().mockReturnValue([]),
      setZigbeePairing: vi.fn(),
    };
    const service = new SensorsService(prisma as never, mqtt as never);

    const result = await service.onboarding('user-1', session.id);

    expect(result.status).toBe('WAITING_FOR_DEVICE');
    expect(result.detectedDevice).toBeNull();
    const query = findFirst.mock.calls[0]?.[0] as {
      where: { AND: unknown[] };
    };
    expect(query.where.AND[1]).toEqual({
      OR: [{ createdAt: { gte: startedAt } }],
    });
    expect(mqtt.setZigbeePairing).not.toHaveBeenCalled();
  });

  it('reports that pairing is in progress as soon as Zigbee announces the sensor', async () => {
    const startedAt = new Date('2026-08-21T10:00:00.000Z');
    const session = {
      id: 'onboarding-announced',
      homeId: 'home-1',
      deviceId: null,
      protocol: 'zigbee',
      status: 'WAITING_FOR_DEVICE',
      createdAt: startedAt,
      expiresAt: new Date('2099-08-21T10:04:00.000Z'),
    };
    const prisma = {
      home: { findFirst: vi.fn().mockResolvedValue(membershipHome) },
      device: { findFirst: vi.fn().mockResolvedValue(null) },
      sensorOnboardingSession: { findFirst: vi.fn().mockResolvedValue(session) },
    };
    const mqtt = {
      zigbeeStatus: vi.fn().mockReturnValue({
        online: true,
        pairingOpen: true,
        updatedAt: new Date(),
        pairingError: null,
      }),
      zigbeeDevicesJoinedSince: vi.fn().mockReturnValue(['0x00124b0023456789']),
    };

    const result = await new SensorsService(prisma as never, mqtt as never).onboarding(
      'user-1',
      session.id,
    );

    expect(result.status).toBe('WAITING_FOR_DEVICE');
    expect(result.connection?.deviceDetected).toBe(true);
    expect(mqtt.zigbeeDevicesJoinedSince).toHaveBeenCalledWith(startedAt);
  });

  it('groups several measurements and exposes battery as secondary information', async () => {
    const now = new Date('2026-08-17T12:00:00.000Z');
    const latestQuery = vi.fn().mockResolvedValue([
      { sensorId: 'temperature', payload: { value: 21.5 }, occurredAt: now },
      { sensorId: 'battery', payload: { value: 82 }, occurredAt: now },
    ]);
    const prisma = {
      home: { findFirst: vi.fn().mockResolvedValue(membershipHome) },
      $queryRaw: latestQuery,
      device: {
        findMany: vi.fn().mockResolvedValue([
          {
            id: 'device-1',
            name: 'Air sensor',
            displayName: null,
            manufacturer: 'Vendor',
            model: 'A1',
            protocol: 'zigbee',
            integration: 'zigbee2mqtt',
            installationStatus: 'OPERATIONAL',
            enabled: true,
            placementConfirmedAt: now,
            room: { id: 'room-1', name: 'Salon', kind: 'LIVING_ROOM' },
            sensors: [
              {
                id: 'temperature',
                entityId: 'sensor.air_temperature',
                capability: 'temperature',
                sourceName: 'Temperature',
                status: 'ONLINE',
                available: true,
                unit: '°C',
                lastSeenAt: now,
                analysisEnabled: true,
                classificationSource: 'METADATA',
                classificationConfidence: 1,
                classificationReason: 'device class',
                classificationConfirmedAt: null,
                events: [{ payload: { value: 21.5 } }],
              },
              {
                id: 'battery',
                entityId: 'sensor.air_battery',
                capability: 'battery',
                sourceName: 'Battery',
                status: 'ONLINE',
                available: true,
                unit: '%',
                lastSeenAt: now,
                analysisEnabled: true,
                classificationSource: 'METADATA',
                classificationConfidence: 1,
                classificationReason: 'device class',
                classificationConfirmedAt: null,
                events: [{ payload: { value: 82 } }],
              },
              {
                id: 'tvoc-alert-enable',
                entityId: 'switch.air_tvoc_alert_enable',
                capability: 'switch',
                sourceName: 'TVOC alert enable',
                status: 'OFFLINE',
                unit: null,
                lastSeenAt: now,
                analysisEnabled: true,
                classificationSource: 'METADATA',
                classificationConfidence: 1,
                classificationReason: 'domain',
                classificationConfirmedAt: null,
                events: [],
              },
            ],
          },
        ]),
      },
      sensor: { findMany: vi.fn().mockResolvedValue([]) },
    };
    const service = new SensorsService(prisma as never, {} as never);

    const result = await service.list('user-1');

    expect(result).toHaveLength(1);
    expect(latestQuery).toHaveBeenCalledTimes(1);
    expect(result[0]).toMatchObject({ name: 'Air sensor', batteryPercent: 82 });
    expect(result[0]?.capabilities).toHaveLength(3);
    expect(
      result[0]?.capabilities.find((item: { capability: string }) => item.capability === 'battery')
        ?.primary,
    ).toBe(false);
    expect(
      result[0]?.capabilities.find(
        (item: { entityId: string }) => item.entityId === 'switch.air_tvoc_alert_enable',
      )?.primary,
    ).toBe(false);
  });

  it('shows the real battery percentage of a SNZB-04P that also reports battery_low', async () => {
    const now = new Date('2026-08-17T12:00:00.000Z');
    const latestQuery = vi.fn().mockResolvedValue([
      { sensorId: 'temperature', payload: { value: 21.5 }, occurredAt: now },
      { sensorId: 'battery-low', payload: { value: 100, low: false, unit: '%' }, occurredAt: now },
      { sensorId: 'battery', payload: { value: 82 }, occurredAt: now },
    ]);
    const prisma = {
      home: { findFirst: vi.fn().mockResolvedValue(membershipHome) },
      $queryRaw: latestQuery,
      device: {
        findMany: vi.fn().mockResolvedValue([
          {
            id: 'device-1',
            name: 'Air sensor',
            displayName: null,
            manufacturer: 'Vendor',
            model: 'A1',
            protocol: 'zigbee',
            integration: 'zigbee2mqtt',
            installationStatus: 'OPERATIONAL',
            enabled: true,
            placementConfirmedAt: now,
            room: { id: 'room-1', name: 'Salon', kind: 'LIVING_ROOM' },
            sensors: [
              {
                id: 'temperature',
                entityId: 'sensor.air_temperature',
                capability: 'temperature',
                sourceName: 'Temperature',
                status: 'ONLINE',
                available: true,
                unit: '°C',
                lastSeenAt: now,
                analysisEnabled: true,
                classificationSource: 'METADATA',
                classificationConfidence: 1,
                classificationReason: 'device class',
                classificationConfirmedAt: null,
                events: [{ payload: { value: 21.5 } }],
              },
              {
                id: 'battery-low',
                entityId: 'binary_sensor.air_battery_low',
                capability: 'battery',
                sourceName: 'Battery low',
                status: 'ONLINE',
                available: true,
                unit: '%',
                lastSeenAt: now,
                analysisEnabled: true,
                classificationSource: 'METADATA',
                classificationConfidence: 1,
                classificationReason: 'device class',
                classificationConfirmedAt: null,
                events: [{ payload: { value: 100, low: false, unit: '%' } }],
              },
              {
                id: 'battery',
                entityId: 'sensor.air_battery',
                capability: 'battery',
                sourceName: 'Battery',
                status: 'ONLINE',
                available: true,
                unit: '%',
                lastSeenAt: now,
                analysisEnabled: true,
                classificationSource: 'METADATA',
                classificationConfidence: 1,
                classificationReason: 'device class',
                classificationConfirmedAt: null,
                events: [{ payload: { value: 82 } }],
              },
              {
                id: 'tvoc-alert-enable',
                entityId: 'switch.air_tvoc_alert_enable',
                capability: 'switch',
                sourceName: 'TVOC alert enable',
                status: 'OFFLINE',
                unit: null,
                lastSeenAt: now,
                analysisEnabled: true,
                classificationSource: 'METADATA',
                classificationConfidence: 1,
                classificationReason: 'domain',
                classificationConfirmedAt: null,
                events: [],
              },
            ],
          },
        ]),
      },
      sensor: { findMany: vi.fn().mockResolvedValue([]) },
    };
    const service = new SensorsService(prisma as never, {} as never);

    const result = await service.list('user-1');

    expect(result).toHaveLength(1);
    expect(latestQuery).toHaveBeenCalledTimes(1);
    expect(result[0]).toMatchObject({ name: 'Air sensor', batteryPercent: 82 });
  });

  it('starts a short verification and asks the bridge for a fresh inventory', async () => {
    const now = Date.now();
    const create = vi
      .fn()
      .mockImplementation(({ data }: { data: { status: string; expiresAt: Date } }) => ({
        id: 'test-short',
        deviceId: 'device-sonoff',
        sensorId: null,
        status: data.status,
        startedAt: new Date(now),
        expiresAt: data.expiresAt,
        observedAt: null,
      }));
    const prisma = {
      home: { findFirst: vi.fn().mockResolvedValue(membershipHome) },
      device: { findFirst: vi.fn().mockResolvedValue({ id: 'device-sonoff' }) },
      sensorVerificationSession: { create },
    };
    const mqtt = { requestInventory: vi.fn() };
    const service = new SensorsService(prisma as never, mqtt as never);

    const result = await service.startVerification('user-1', 'device-sonoff');

    expect(result.status).toBe('PENDING');
    expect(Date.parse(result.expiresAt) - now).toBeGreaterThanOrEqual(19_000);
    expect(Date.parse(result.expiresAt) - now).toBeLessThanOrEqual(21_000);
    expect(mqtt.requestInventory).toHaveBeenCalledWith('home-1');
  });

  it('keeps waiting when no new event has been received since the test started', async () => {
    const session = {
      id: 'test-1',
      homeId: 'home-1',
      deviceId: 'device-1',
      sensorId: null,
      requestedById: 'user-1',
      status: 'PENDING',
      startedAt: new Date(),
      expiresAt: new Date(Date.now() + 60_000),
      observedAt: null,
      errorCode: null,
    };
    const prisma = {
      home: { findFirst: vi.fn().mockResolvedValue(membershipHome) },
      device: { findFirst: vi.fn().mockResolvedValue(null) },
      equipmentSyncState: { findUnique: vi.fn().mockResolvedValue(null) },
      observationEvent: { findFirst: vi.fn().mockResolvedValue(null) },
      sensorVerificationSession: {
        findFirst: vi.fn().mockResolvedValue(session),
        update: vi.fn().mockResolvedValue({
          ...session,
          status: 'WAITING_FOR_DEVICE',
          errorCode: null,
        }),
      },
    };
    const service = new SensorsService(prisma as never, {} as never);

    const result = await service.verification('user-1', 'test-1');

    expect(result.status).toBe('WAITING_FOR_DEVICE');
  });

  it('confirms an online Zigbee sensor from the live bridge inventory without waiting for motion', async () => {
    const session = {
      id: 'test-zigbee-online',
      homeId: 'home-1',
      deviceId: 'device-presence',
      sensorId: null,
      requestedById: 'user-1',
      status: 'PENDING',
      startedAt: new Date(),
      expiresAt: new Date(Date.now() + 20_000),
      observedAt: null,
      errorCode: null,
    };
    const update = vi
      .fn()
      .mockImplementation(
        ({ data }: { data: { status: string; observedAt: Date; errorCode: null } }) => ({
          ...session,
          ...data,
        }),
      );
    const prisma = {
      home: { findFirst: vi.fn().mockResolvedValue(membershipHome) },
      observationEvent: { findFirst: vi.fn().mockResolvedValue(null) },
      device: {
        findFirst: vi.fn().mockResolvedValue({
          id: 'device-presence',
          enabled: true,
          protocol: 'zigbee',
          networkIdentifier: '0x00124b0023456789',
          sensors: [{ available: true, status: 'ONLINE' }],
        }),
      },
      equipmentSyncState: {
        findUnique: vi.fn().mockResolvedValue({ inventorySeenAt: new Date(Date.now() + 1000) }),
      },
      sensorVerificationSession: {
        findFirst: vi.fn().mockResolvedValue(session),
        update,
      },
    };
    const mqtt = {
      zigbeeStatus: vi.fn().mockReturnValue({ online: true }),
      isZigbeeDeviceJoined: vi.fn().mockReturnValue(true),
    };
    const service = new SensorsService(prisma as never, mqtt as never);

    const result = await service.verification('user-1', session.id);

    expect(result.status).toBe('COMPLETED');
    expect(mqtt.isZigbeeDeviceJoined).toHaveBeenCalledWith('0x00124b0023456789');
  });

  it('does not accept an old cached inventory as proof of a current connection', async () => {
    const session = {
      id: 'test-stale',
      homeId: 'home-1',
      deviceId: 'device-presence',
      sensorId: null,
      status: 'PENDING',
      startedAt: new Date(),
      expiresAt: new Date(Date.now() + 20_000),
    };
    const prisma = {
      home: { findFirst: vi.fn().mockResolvedValue(membershipHome) },
      observationEvent: { findFirst: vi.fn().mockResolvedValue(null) },
      device: {
        findFirst: vi.fn().mockResolvedValue({
          enabled: true,
          protocol: 'zigbee',
          networkIdentifier: '0x00124b0023456789',
          sensors: [{ available: true, status: 'ONLINE' }],
        }),
      },
      equipmentSyncState: {
        findUnique: vi.fn().mockResolvedValue({ inventorySeenAt: new Date(Date.now() - 60_000) }),
      },
      sensorVerificationSession: {
        findFirst: vi.fn().mockResolvedValue(session),
        update: vi.fn().mockResolvedValue({ ...session, status: 'WAITING_FOR_DEVICE' }),
      },
    };
    const mqtt = {
      zigbeeStatus: vi.fn().mockReturnValue({ online: true }),
      isZigbeeDeviceJoined: vi.fn().mockReturnValue(true),
    };

    const result = await new SensorsService(prisma as never, mqtt as never).verification(
      'user-1',
      session.id,
    );

    expect(result.status).toBe('WAITING_FOR_DEVICE');
  });

  it('completes only after receiving a new event for the tested sensor', async () => {
    const observedAt = new Date();
    const session = {
      id: 'test-connected',
      homeId: 'home-1',
      deviceId: 'device-1',
      sensorId: null,
      requestedById: 'user-1',
      status: 'PENDING',
      startedAt: new Date(),
      expiresAt: new Date(Date.now() + 60_000),
      observedAt: null,
      errorCode: null,
    };
    const prisma = {
      home: { findFirst: vi.fn().mockResolvedValue(membershipHome) },
      observationEvent: { findFirst: vi.fn().mockResolvedValue({ occurredAt: observedAt }) },
      sensorVerificationSession: {
        findFirst: vi.fn().mockResolvedValue(session),
        update: vi.fn().mockResolvedValue({
          ...session,
          status: 'COMPLETED',
          observedAt,
        }),
      },
    };
    const service = new SensorsService(prisma as never, {} as never);

    const result = await service.verification('user-1', session.id);

    expect(result.status).toBe('COMPLETED');
    expect(result.observedAt).toBe(observedAt.toISOString());
  });

  it('expires a verification that received no response during its short verification window', async () => {
    const session = {
      id: 'test-expired',
      homeId: 'home-1',
      deviceId: null,
      sensorId: 'sensor-1',
      requestedById: 'user-1',
      status: 'WAITING_FOR_DEVICE',
      startedAt: new Date(Date.now() - 6 * 60_000),
      expiresAt: new Date(Date.now() - 60_000),
      observedAt: null,
      errorCode: null,
    };
    const update = vi
      .fn()
      .mockResolvedValue({ ...session, status: 'EXPIRED', errorCode: 'NO_NEW_SIGNAL' });
    const prisma = {
      home: { findFirst: vi.fn().mockResolvedValue(membershipHome) },
      observationEvent: { findFirst: vi.fn().mockResolvedValue(null) },
      sensorVerificationSession: {
        findFirst: vi.fn().mockResolvedValue({ ...session, status: 'PENDING' }),
        update,
      },
    };
    const service = new SensorsService(prisma as never, {} as never);
    const result = await service.verification('user-1', session.id);
    expect(result.status).toBe('EXPIRED');
    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ errorCode: 'NO_NEW_SIGNAL' }) }),
    );
  });

  it('presents a detected SONOFF as a temperature and humidity sensor with live values', async () => {
    const createdAt = new Date('2026-08-21T09:59:00.000Z');
    const session = {
      id: 'onboarding-1',
      homeId: 'home-1',
      deviceId: 'device-sonoff',
      requestedById: 'user-1',
      protocol: 'zigbee',
      status: 'DEVICE_FOUND',
      step: 'CLASSIFICATION',
      errorCode: null,
      errorMessage: null,
      expiresAt: new Date('2099-08-21T10:03:00.000Z'),
      createdAt,
      updatedAt: createdAt,
    };
    const prisma = {
      home: { findFirst: vi.fn().mockResolvedValue(membershipHome) },
      $queryRaw: vi.fn().mockResolvedValue(latestReadings(detectedDevice())),
      sensorOnboardingSession: { findFirst: vi.fn().mockResolvedValue(session) },
      device: {
        findFirst: vi.fn().mockResolvedValue(detectedDevice()),
        findMany: vi.fn().mockResolvedValue([]),
      },
      equipmentSyncState: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
    };
    const mqtt = {
      zigbeeStatus: vi.fn().mockReturnValue({ pairingError: null }),
      zigbeeDevicesJoinedSince: vi.fn().mockReturnValue([]),
      setZigbeePairing: vi.fn(),
    };
    const service = new SensorsService(prisma as never, mqtt as never);

    const result = await service.onboarding('user-1', 'onboarding-1');

    expect(result).toMatchObject({
      status: 'DEVICE_FOUND',
      detectedDevice: {
        manufacturer: 'SONOFF',
        model: 'SNZB-02P',
        detectedType: 'TEMPERATURE_HUMIDITY',
        batteryPercent: 96,
      },
    });
    expect(result.detectedDevice?.capabilities).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ capability: 'temperature', value: { value: 21.7 } }),
        expect.objectContaining({ capability: 'humidity', value: { value: 48 } }),
        expect.objectContaining({ capability: 'battery', primary: false }),
      ]),
    );
  });

  it('completes installation without cancelling its session and activates an assigned sensor', async () => {
    const now = new Date('2026-08-21T10:00:00.000Z');
    const device = detectedDevice(now);
    const session = {
      id: 'onboarding-1',
      homeId: 'home-1',
      deviceId: device.id,
      requestedById: 'user-1',
      protocol: 'zigbee',
      status: 'DEVICE_FOUND',
      step: 'CLASSIFICATION',
      errorCode: null,
      errorMessage: null,
      expiresAt: new Date('2099-08-21T10:03:00.000Z'),
      createdAt: now,
      updatedAt: now,
      device,
    };
    const transactionDeviceUpdate = vi.fn().mockResolvedValue(undefined);
    const transactionSensorUpdate = vi.fn().mockResolvedValue({ count: 3 });
    const transactionSessionUpdate = vi.fn().mockResolvedValue({ count: 1 });
    const prisma = {
      home: { findFirst: vi.fn().mockResolvedValue(membershipHome) },
      $queryRaw: vi.fn().mockResolvedValue(latestReadings(device)),
      sensorOnboardingSession: { findFirst: vi.fn().mockResolvedValue(session) },
      homePlan: { findUnique: vi.fn().mockResolvedValue(null) },
      device: {
        // The installed device itself; no other device is waiting in this search.
        findFirst: vi.fn(({ where }: { where: { id?: unknown } }) =>
          Promise.resolve(where.id === device.id ? device : null),
        ),
      },
      $transaction: vi.fn(async (callback: (tx: unknown) => Promise<void>) =>
        callback({
          device: { update: transactionDeviceUpdate },
          room: { findFirst: vi.fn().mockResolvedValue({ id: 'room-1' }) },
          sensor: { updateMany: transactionSensorUpdate },
          homePlan: { findUnique: vi.fn().mockResolvedValue(null) },
          sensorOnboardingSession: { updateMany: transactionSessionUpdate },
          equipmentSyncState: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
        }),
      ),
    };
    const mqtt = {
      setZigbeePairing: vi.fn(),
      zigbeeDevicesJoinedSince: vi.fn().mockReturnValue([]),
    };
    const service = new SensorsService(prisma as never, mqtt as never);

    await expect(
      service.completeOnboarding('user-1', session.id, {
        name: 'Température chambre',
        roomId: null,
      }),
    ).rejects.toThrow('Choisissez une pièce');
    expect(transactionDeviceUpdate).not.toHaveBeenCalled();

    const result = await service.completeOnboarding('user-1', session.id, {
      name: 'Température chambre',
      roomId: 'room-1',
    });

    expect(transactionSensorUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ data: { roomId: 'room-1' } }),
    );
    const sessionUpdate = transactionSessionUpdate.mock.calls[0]?.[0] as {
      data: { status: string; step: string };
    };
    expect(sessionUpdate.data).toMatchObject({ status: 'COMPLETED', step: 'COMPLETE' });
    expect(mqtt.setZigbeePairing).toHaveBeenCalledWith(false, 0);
    expect(result.sessionId).toBe(session.id);
    // Nothing else joined during this search: no follow-up installation.
    expect(result.nextSession).toBeNull();

    expect(transactionDeviceUpdate).toHaveBeenLastCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          roomId: 'room-1',
          installationStatus: 'OPERATIONAL',
          placementConfirmedAt: expect.any(Date),
        }),
      }),
    );
  });
});

describe('SensorsService pairing safeguards', () => {
  const zigbeeStatus = (online: boolean) => ({
    online,
    pairingOpen: false,
    updatedAt: new Date(),
    pairingResponseAt: null,
    pairingError: null,
  });
  const waitingSession = (overrides: Record<string, unknown> = {}) => ({
    id: 'onboarding-safe',
    homeId: 'home-1',
    deviceId: null,
    requestedById: 'user-1',
    protocol: 'zigbee',
    status: 'WAITING_FOR_DEVICE',
    step: 'PAIRING',
    errorCode: null,
    errorMessage: null,
    expiresAt: new Date(Date.now() + 240_000),
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  });

  it('never opens pairing for someone who is not an administrator', async () => {
    const prisma = { home: { findFirst: vi.fn().mockResolvedValue(null) } };
    const mqtt = { setZigbeePairing: vi.fn(), zigbeeStatus: vi.fn() };
    const service = new SensorsService(prisma as never, mqtt as never);

    await expect(service.createOnboarding('caregiver', {})).rejects.toMatchObject({
      response: { code: 'ADMIN_REQUIRED' },
    });
    expect(mqtt.setZigbeePairing).not.toHaveBeenCalled();
    const query = prisma.home.findFirst.mock.calls[0]?.[0] as {
      where: { organization: { memberships: { some: { systemRole: unknown; disabledAt: null } } } };
    };
    expect(query.where.organization.memberships.some.systemRole).toBeDefined();
    expect(query.where.organization.memberships.some.disabledAt).toBeNull();
  });

  it('refuses to search when the Zigbee coordinator is offline and says why', async () => {
    const prisma = { home: { findFirst: vi.fn().mockResolvedValue(membershipHome) } };
    const mqtt = {
      setZigbeePairing: vi.fn(),
      zigbeeStatus: vi.fn().mockReturnValue(zigbeeStatus(false)),
    };
    const service = new SensorsService(prisma as never, mqtt as never);

    await expect(service.createOnboarding('user-1', { protocol: 'zigbee' })).rejects.toMatchObject({
      response: { code: 'NO_PAIRING_MODULE' },
    });
    expect(mqtt.setZigbeePairing).not.toHaveBeenCalled();
  });

  it('keeps only the newest search when two start at the same time', async () => {
    const session = waitingSession();
    const updateMany = vi.fn().mockResolvedValue({ count: 0 });
    const prisma = {
      home: { findFirst: vi.fn().mockResolvedValue(membershipHome) },
      sensorOnboardingSession: {
        updateMany,
        findMany: vi.fn().mockResolvedValue([]),
        create: vi.fn().mockResolvedValue(session),
      },
      equipmentSyncState: { upsert: vi.fn().mockResolvedValue(undefined) },
    };
    const mqtt = {
      zigbeeStatus: vi.fn().mockReturnValue(zigbeeStatus(true)),
      setZigbeePairing: vi.fn(),
      zigbeeDevicesJoinedSince: vi.fn().mockReturnValue([]),
    };

    await new SensorsService(prisma as never, mqtt as never).createOnboarding('user-1', {});

    expect(updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          id: { not: session.id },
          createdAt: { lt: session.createdAt },
        }),
        data: expect.objectContaining({ status: 'CANCELLED' }),
      }),
    );
  });

  it('does not offer a device that only reports its battery or signal', async () => {
    const session = waitingSession();
    const findFirst = vi.fn().mockResolvedValue(null);
    const prisma = {
      home: { findFirst: vi.fn().mockResolvedValue(membershipHome) },
      device: { findFirst },
      sensorOnboardingSession: { findFirst: vi.fn().mockResolvedValue(session) },
    };
    const mqtt = {
      zigbeeStatus: vi.fn().mockReturnValue(zigbeeStatus(true)),
      zigbeeDevicesJoinedSince: vi.fn().mockReturnValue(['0x00124b0023456789']),
    };

    const result = await new SensorsService(prisma as never, mqtt as never).onboarding(
      'user-1',
      session.id,
    );

    const query = findFirst.mock.calls[0]?.[0] as {
      where: { sensors: { some: { capability: { notIn: string[] } } } };
    };
    expect(query.where.sensors.some.capability.notIn).toEqual(
      expect.arrayContaining(['battery', 'signal_strength', 'unknown']),
    );
    // The hub saw something join, so the app can say "found, but not usable yet".
    expect(result.status).toBe('WAITING_FOR_DEVICE');
    expect(result.connection?.deviceDetected).toBe(true);
  });

  it('tells the app that a device was seen when the search ends without a usable sensor', async () => {
    const session = waitingSession({
      status: 'EXPIRED',
      errorCode: 'SESSION_EXPIRED',
      expiresAt: new Date(Date.now() - 1_000),
    });
    const prisma = {
      home: { findFirst: vi.fn().mockResolvedValue(membershipHome) },
      sensorOnboardingSession: { findFirst: vi.fn().mockResolvedValue(session) },
    };
    const mqtt = {
      zigbeeStatus: vi.fn().mockReturnValue(zigbeeStatus(true)),
      zigbeeDevicesJoinedSince: vi.fn().mockReturnValue(['0x00124b0023456789']),
    };

    const result = await new SensorsService(prisma as never, mqtt as never).onboarding(
      'user-1',
      session.id,
    );

    expect(result.status).toBe('EXPIRED');
    expect(result.connection?.deviceDetected).toBe(true);
  });

  it('closes pairing when the search runs out of time', async () => {
    const session = waitingSession({ expiresAt: new Date(Date.now() - 1_000) });
    const prisma = {
      home: { findFirst: vi.fn().mockResolvedValue(membershipHome) },
      sensorOnboardingSession: {
        findFirst: vi.fn().mockResolvedValue(session),
        findMany: vi.fn().mockResolvedValue([]),
        update: vi.fn().mockResolvedValue({ ...session, status: 'EXPIRED' }),
      },
      equipmentSyncState: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
    };
    const mqtt = {
      setZigbeePairing: vi.fn(),
      zigbeeStatus: vi.fn().mockReturnValue(zigbeeStatus(true)),
      zigbeeDevicesJoinedSince: vi.fn().mockReturnValue([]),
    };

    const result = await new SensorsService(prisma as never, mqtt as never).onboarding(
      'user-1',
      session.id,
    );

    expect(result.status).toBe('EXPIRED');
    expect(mqtt.setZigbeePairing).toHaveBeenCalledWith(false, 0);
  });

  it('gives a sensor that joined just before the end time to finish its interview', async () => {
    const createdAt = new Date(Date.now() - 241_000);
    const joinedAt = new Date(Date.now() - 20_000);
    const session = waitingSession({ createdAt, expiresAt: new Date(Date.now() - 1_000) });
    const prisma = {
      home: { findFirst: vi.fn().mockResolvedValue(membershipHome) },
      sensorOnboardingSession: {
        findFirst: vi.fn().mockResolvedValue(session),
        findMany: vi.fn().mockResolvedValue([]),
        update: vi.fn(({ data }: { data: Record<string, unknown> }) => ({ ...session, ...data })),
      },
      device: { findFirst: vi.fn().mockResolvedValue(null) },
      equipmentSyncState: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
    };
    const mqtt = {
      setZigbeePairing: vi.fn(),
      zigbeeStatus: vi.fn().mockReturnValue(zigbeeStatus(true)),
      zigbeeDevicesJoinedSince: vi.fn().mockReturnValue(['0x00124b0001a00003']),
      zigbeeLatestJoinAt: vi.fn().mockReturnValue(joinedAt),
    };

    const result = await new SensorsService(prisma as never, mqtt as never).onboarding(
      'user-1',
      session.id,
    );

    expect(result.status).toBe('WAITING_FOR_DEVICE');
    expect(prisma.sensorOnboardingSession.update).toHaveBeenCalledWith({
      where: { id: session.id },
      data: { expiresAt: new Date(joinedAt.getTime() + 120_000) },
    });
    expect(mqtt.setZigbeePairing).not.toHaveBeenCalled();
  });

  it('closes pairing when the user cancels the search', async () => {
    const session = waitingSession();
    const prisma = {
      home: { findFirst: vi.fn().mockResolvedValue(membershipHome) },
      sensorOnboardingSession: {
        findFirst: vi.fn().mockResolvedValue(session),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        findMany: vi.fn().mockResolvedValue([]),
      },
      equipmentSyncState: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
    };
    const mqtt = {
      setZigbeePairing: vi.fn(),
      zigbeeStatus: vi.fn().mockReturnValue(zigbeeStatus(true)),
      zigbeeDevicesJoinedSince: vi.fn().mockReturnValue([]),
    };

    const result = await new SensorsService(prisma as never, mqtt as never).cancelOnboarding(
      'user-1',
      session.id,
    );

    expect(result.status).toBe('CANCELLED');
    expect(mqtt.setZigbeePairing).toHaveBeenCalledWith(false, 0);
  });

  it('closes pairing and reports a clear failure when Zigbee2MQTT rejects permit join', async () => {
    const session = waitingSession({ createdAt: new Date(Date.now() - 5_000) });
    const prisma = {
      home: { findFirst: vi.fn().mockResolvedValue(membershipHome) },
      sensorOnboardingSession: {
        findFirst: vi.fn().mockResolvedValue(session),
        update: vi.fn().mockResolvedValue({
          ...session,
          status: 'FAILED',
          errorCode: 'PAIRING_REJECTED',
          errorMessage: 'refused',
        }),
      },
      equipmentSyncState: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
    };
    const mqtt = {
      setZigbeePairing: vi.fn(),
      zigbeeStatus: vi.fn().mockReturnValue({
        ...zigbeeStatus(true),
        pairingResponseAt: new Date(),
        pairingError: 'refused',
      }),
      zigbeeDevicesJoinedSince: vi.fn().mockReturnValue([]),
    };

    const result = await new SensorsService(prisma as never, mqtt as never).onboarding(
      'user-1',
      session.id,
    );

    expect(result.status).toBe('FAILED');
    expect(mqtt.setZigbeePairing).toHaveBeenCalledWith(false, 0);
  });

  it('closes pairing immediately when the device interview fails', async () => {
    const session = waitingSession({ createdAt: new Date(Date.now() - 5_000) });
    const update = vi
      .fn()
      .mockImplementation(({ data }) => Promise.resolve({ ...session, ...data }));
    const prisma = {
      home: { findFirst: vi.fn().mockResolvedValue(membershipHome) },
      sensorOnboardingSession: { findFirst: vi.fn().mockResolvedValue(session), update },
      device: { findFirst: vi.fn().mockResolvedValue(null) },
      equipmentSyncState: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
    };
    const mqtt = {
      setZigbeePairing: vi.fn(),
      zigbeeStatus: vi.fn().mockReturnValue(zigbeeStatus(true)),
      zigbeeInterviewFailedSince: vi.fn().mockReturnValue(true),
      zigbeeDevicesJoinedSince: vi.fn().mockReturnValue([]),
    };

    const result = await new SensorsService(prisma as never, mqtt as never).onboarding(
      'user-1',
      session.id,
    );

    expect(result).toMatchObject({ status: 'FAILED', errorCode: 'INTERVIEW_FAILED' });
    expect(update).toHaveBeenCalledWith({
      where: { id: session.id },
      data: { status: 'FAILED', errorCode: 'INTERVIEW_FAILED', errorMessage: null },
    });
    expect(mqtt.setZigbeePairing).toHaveBeenCalledWith(false, 0);
  });
});

describe('SensorsService lights', () => {
  const service = (sensors: Array<{ capability: string; entityId: string }>) => {
    const prisma = {
      home: { findFirst: vi.fn().mockResolvedValue(membershipHome) },
      device: { findFirst: vi.fn().mockResolvedValue({ id: 'device-light', sensors }) },
    };
    const mqtt = { executeHomeAssistantCommand: vi.fn() };
    return { sensors: new SensorsService(prisma as never, mqtt as never), mqtt };
  };

  it('recognises any light as a lighting device', () => {
    const { sensors } = service([]);
    const detected = (sensors as unknown as { detectedType: (values: string[]) => string })
      .detectedType;
    expect(detected(['light'])).toBe('LIGHT');
    expect(detected(['light', 'signal_strength'])).toBe('LIGHT');
    expect(detected(['switch', 'power'])).toBe('SMART_PLUG');
  });

  it('drives a light as a light, with brightness and colour temperature', async () => {
    const { sensors, mqtt } = service([{ capability: 'light', entityId: 'light.ruban' }]);
    await sensors.command('user', 'device-light', {
      state: 'ON',
      confirmed: true,
      brightnessPercent: 20,
      colorTemperatureKelvin: 2200,
    });
    expect(mqtt.executeHomeAssistantCommand).toHaveBeenCalledWith({
      domain: 'light',
      service: 'turn_on',
      target: { entity_id: 'light.ruban' },
      data: { brightness_pct: 20, color_temp_kelvin: 2200 },
    });
  });

  it('keeps driving a plug as a switch', async () => {
    const { sensors, mqtt } = service([{ capability: 'switch', entityId: 'switch.prise' }]);
    await sensors.command('user', 'device-light', { state: 'OFF', confirmed: true });
    expect(mqtt.executeHomeAssistantCommand).toHaveBeenCalledWith({
      domain: 'switch',
      service: 'turn_off',
      target: { entity_id: 'switch.prise' },
    });
  });
});
