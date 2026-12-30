import type { HomePlan } from '@elise/contracts';
import { describe, expect, it, vi } from 'vitest';
import { assignSensorToPlan } from './sensor-assignment';

const square = {
  points: [
    { x: 0, y: 0 },
    { x: 100, y: 0 },
    { x: 100, y: 100 },
  ],
};

async function assign(
  contactRole: 'MAIN_ENTRANCE' | 'WINDOW' | undefined,
  placements: unknown[] = [],
  target?: { type: 'ROOM'; id: string },
) {
  const data = {
    schemaVersion: 4,
    revision: 1,
    configured: true,
    levels: [
      {
        id: 'ground',
        name: 'Rez-de-chaussée',
        floor: 0,
        width: 1000,
        height: 1000,
        order: 0,
        rooms: [{ id: 'hall', name: 'Entrée', kind: 'ENTRANCE', geometry: square }],
        openings: [
          {
            id: 'front-door',
            kind: 'DOOR',
            roomIds: ['hall'],
            x: 0,
            y: 0,
            width: 90,
            isMainEntrance: true,
          },
        ],
        items: [],
        stairs: [],
      },
    ],
    placements,
    connections: [],
  };
  const updateMany = vi
    .fn<(args: { data: { data: HomePlan } }) => Promise<{ count: number }>>()
    .mockResolvedValue({ count: 1 });
  const tx = {
    homePlan: {
      findUnique: vi.fn().mockResolvedValue({ id: 'plan-1', revision: 1, data }),
      updateMany,
    },
  };
  await assignSensorToPlan(tx as never, {
    homeId: 'home-1',
    equipmentId: 'device-1',
    standalone: false,
    sensors: [{ id: 'sensor-1', capability: 'contact' }],
    input: {
      roomId: 'hall',
      ...(contactRole ? { contactRole } : {}),
      ...(target ? { target } : {}),
    },
    resolve: () => ({ x: 1, y: 1 }),
  });
  return updateMany.mock.calls[0]?.[0].data.data.placements[0];
}

describe('contact sensor of the main entrance', () => {
  it('is placed on the entrance door the home coverage looks for', async () => {
    expect(await assign('MAIN_ENTRANCE')).toMatchObject({
      targetType: 'OPENING',
      targetId: 'front-door',
      openingId: 'front-door',
    });
  });

  it('is placed on the door too when the screen names the entrance room', async () => {
    expect(await assign('MAIN_ENTRANCE', [], { type: 'ROOM', id: 'hall' })).toMatchObject({
      targetType: 'OPENING',
      targetId: 'front-door',
    });
  });

  it('leaves the entrance door once it watches something else', async () => {
    const onDoor = await assign('MAIN_ENTRANCE');
    expect(await assign('WINDOW', [onDoor])).toMatchObject({ targetType: 'ROOM' });
    expect(await assign(undefined, [onDoor])).toMatchObject({ targetId: 'front-door' });
  });
});
