import type { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { IngestionService } from '../sensing/ingestion.service';
import { openIntegrationDatabase } from '../../platform/integration-database';
import { EquipmentService } from './equipment.service';

/** Runs against a migrated PostgreSQL: see integration-database.ts. */
const databaseUrl = process.env.ELISE_TEST_DATABASE_URL;

describe.skipIf(!databaseUrl)('Home Assistant inventory against PostgreSQL', () => {
  let prisma: PrismaClient;
  let release: (() => Promise<void>) | undefined;
  let equipment: EquipmentService;

  beforeAll(async () => {
    ({ prisma, release } = await openIntegrationDatabase(databaseUrl!));
    equipment = new EquipmentService(prisma as never, new IngestionService(prisma as never));
  }, 60_000);
  afterAll(() => release?.());
  beforeEach(async () => {
    await prisma.$executeRaw`TRUNCATE "Organization", "User" CASCADE`;
    await prisma.organization.create({
      data: { id: 'org', name: 'Famille', homes: { create: { id: 'home', name: 'Maison' } } },
    });
  });

  const inventory = (names: string[], generatedAt = new Date().toISOString()) => ({
    schemaVersion: '1.0',
    homeId: 'home',
    generatedAt,
    full: true,
    devices: names.map((name) => ({ deviceId: name, name, manufacturer: 'SONOFF' })),
    entities: names.map((name) => ({
      entityId: `sensor.${name}`,
      deviceId: name,
      name,
      domain: 'sensor',
      integration: 'mqtt',
      protocol: 'zigbee',
      available: true,
      state: 21.5,
      actions: [
        { id: 'set', label: 'Régler', domain: 'number', service: 'set_value', fields: ['value'] },
      ],
      capability: name === 'unknown' ? null : 'temperature',
      compatibility: name === 'unknown' ? 'UNSUPPORTED' : 'RECOGNIZED',
    })),
  });
  const written = async () =>
    Object.fromEntries(
      (await prisma.sensor.findMany({ orderBy: { entityId: 'asc' } })).map((sensor) => [
        sensor.entityId,
        sensor.updatedAt.getTime(),
      ]),
    );

  it('only writes the equipment that changed', async () => {
    await equipment.ingestInventory(inventory(['bedroom', 'kitchen']));
    const before = await written();
    const entities = await prisma.deviceEntity.findMany({ orderBy: { entityId: 'asc' } });

    const later = new Date(Date.now() + 60_000).toISOString();
    await equipment.ingestInventory(inventory(['bedroom', 'kitchen', 'office'], later));

    expect(await written()).toMatchObject(before);
    expect(await prisma.deviceEntity.findMany({ orderBy: { entityId: 'asc' }, take: 2 })).toEqual(
      entities,
    );
    expect(await prisma.sensor.count({ where: { removedAt: null } })).toBe(3);
    expect(await prisma.device.count({ where: { lastSeenAt: new Date(later) } })).toBe(3);
  });

  it('brings back a sensor that was offline and retires the one that left', async () => {
    await equipment.ingestInventory(inventory(['bedroom', 'kitchen']));
    await equipment.bridgeStatus({ status: 'offline', homeId: 'home' });
    expect(await prisma.sensor.count({ where: { available: false } })).toBe(2);

    await equipment.ingestInventory(inventory(['bedroom']));

    expect(
      await prisma.sensor.findMany({
        orderBy: { entityId: 'asc' },
        select: { entityId: true, available: true, status: true, unavailableSince: true },
      }),
    ).toMatchObject([
      { entityId: 'sensor.bedroom', available: true, status: 'ONLINE', unavailableSince: null },
      { entityId: 'sensor.kitchen', available: false, status: 'OFFLINE' },
    ]);
    expect(await prisma.sensor.count({ where: { removedAt: { not: null } } })).toBe(1);
  });

  it('remembers what an administrator confirmed by hand', async () => {
    await equipment.ingestInventory(inventory(['unknown']));
    await prisma.sensor.updateMany({
      data: {
        capability: 'occupancy',
        compatibility: 'PARTIAL',
        classificationSource: 'USER',
        classificationConfidence: 1,
        classificationReason: 'Type confirmé par un administrateur',
      },
    });

    await equipment.ingestInventory(inventory(['unknown']));

    expect(await prisma.sensor.findFirst()).toMatchObject({
      capability: 'occupancy',
      compatibility: 'PARTIAL',
      classificationConfidence: 1,
    });
  });
});
