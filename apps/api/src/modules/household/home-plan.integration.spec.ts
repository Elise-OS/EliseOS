import type { HomePlan } from '@elise/contracts';
import type { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { openIntegrationDatabase } from '../../platform/integration-database';
import { HomePlanService } from './home-plan.service';

/** Runs against a migrated PostgreSQL: see integration-database.ts. */
const databaseUrl = process.env.ELISE_TEST_DATABASE_URL;

const room = (id: string, name: string, x: number) => ({
  id,
  name,
  kind: 'BEDROOM',
  geometry: {
    points: [
      { x, y: 0 },
      { x: x + 300, y: 0 },
      { x: x + 300, y: 300 },
      { x, y: 300 },
    ],
    color: '#E8F0F3',
  },
});

const plan = (revision: number, rooms: Array<ReturnType<typeof room>>) =>
  ({
    schemaVersion: 2,
    revision,
    configured: false,
    levels: [
      {
        id: 'ground',
        name: 'Rez-de-chaussée',
        floor: 0,
        order: 0,
        width: 1_200,
        height: 800,
        scaleCmPerUnit: 1,
        rooms,
        openings: [],
        stairs: [],
        items: [],
      },
    ],
    placements: [],
    connections: [],
  }) as unknown as HomePlan;

describe.skipIf(!databaseUrl)('home plan against PostgreSQL', () => {
  let prisma: PrismaClient;
  let release: (() => Promise<void>) | undefined;
  let plans: HomePlanService;

  beforeAll(async () => {
    ({ prisma, release } = await openIntegrationDatabase(databaseUrl!));
    plans = new HomePlanService(prisma as never);
  }, 60_000);
  afterAll(() => release?.());
  beforeEach(async () => {
    await prisma.$executeRaw`TRUNCATE "Organization", "User" CASCADE`;
    await prisma.organization.create({
      data: {
        id: 'org',
        name: 'Famille',
        homes: { create: { id: 'home', name: 'Maison' } },
        memberships: {
          create: {
            systemRole: 'OWNER',
            user: { create: { id: 'owner', displayName: 'Hélène', passwordHash: 'unused' } },
          },
        },
      },
    });
    await plans.save('owner', plan(0, [room('a', 'Chambre', 0), room('b', 'Bureau', 300)]));
  });

  const names = async () =>
    (await prisma.room.findMany({ orderBy: { id: 'asc' } })).map(({ id, name }) => [id, name]);

  it('swaps the names of two rooms', async () => {
    await plans.save('owner', plan(1, [room('a', 'Bureau', 0), room('b', 'Chambre', 300)]));

    expect(await names()).toEqual([
      ['a', 'Bureau'],
      ['b', 'Chambre'],
    ]);
  });

  it('gives the name of a deleted room to a new one in the same save', async () => {
    await plans.save('owner', plan(1, [room('b', 'Bureau', 300), room('c', 'Chambre', 0)]));

    expect(await names()).toEqual([
      ['b', 'Bureau'],
      ['c', 'Chambre'],
    ]);
  });
});
