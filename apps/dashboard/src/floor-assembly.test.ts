import { planBounds, planRoomsOverlap } from '@elise/contracts';
import type { FloorLayout, Opening, PlanRoom } from '@elise/contracts';
import { describe, expect, it } from 'vitest';
import { assembleFloorForOverview, freeRoomShift, roomLabelBox } from './floor-assembly';

type Point = { x: number; y: number };

const box = (x: number, y: number, width: number, height: number): Point[] => [
  { x, y },
  { x: x + width, y },
  { x: x + width, y: y + height },
  { x, y: y + height },
];
const lShape = (x: number, y: number, width: number, height: number): Point[] => [
  { x, y },
  { x: x + width, y },
  { x: x + width, y: y + height / 2 },
  { x: x + width / 2, y: y + height / 2 },
  { x: x + width / 2, y: y + height },
  { x, y: y + height },
];
const room = (id: string, points: Point[], kind: PlanRoom['kind'] = 'OTHER'): PlanRoom => ({
  id,
  name: id,
  kind,
  geometry: { color: '#E8F0F3', points },
});
const door = (host: string, guest: string, x: number, y: number): Opening => ({
  id: `${host}-${guest}`,
  kind: 'DOOR',
  roomIds: [host, guest],
  hostRoomId: host,
  logical: true,
  x,
  y,
  width: 90,
  rotation: 0,
});
const floor = (rooms: PlanRoom[], openings: Opening[] = []): FloorLayout => ({
  id: 'ground',
  name: 'RDC',
  floor: 0,
  order: 0,
  width: 1_200,
  height: 800,
  scaleCmPerUnit: null,
  rooms,
  openings,
  stairs: [],
  items: [],
});
const shape = (result: FloorLayout, id: string) =>
  result.rooms.find((item) => item.id === id)!.geometry.points;
const overlaps = (result: FloorLayout) =>
  result.rooms.flatMap((first, index) =>
    result.rooms
      .slice(index + 1)
      .filter((second) => planRoomsOverlap(first.geometry.points, second.geometry.points))
      .map((second) => `${first.id} / ${second.id}`),
  );
/** Both rooms share a stretch of wall. */
const touch = (result: FloorLayout, first: string, second: string) => {
  const a = planBounds(shape(result, first));
  const b = planBounds(shape(result, second));
  const width = Math.min(a.maxX, b.maxX) - Math.max(a.minX, b.minX);
  const height = Math.min(a.maxY, b.maxY) - Math.max(a.minY, b.minY);
  return (width === 0 && height >= 20) || (height === 0 && width >= 20);
};

describe('floor assembly', () => {
  it('puts two rooms linked on the same wall next to each other, not on top', () => {
    // Both rooms are drawn to the right of the living room, one further than the other.
    const result = assembleFloorForOverview(
      floor(
        [
          room('living', box(100, 100, 300, 200)),
          room('kitchen', box(500, 100, 200, 200)),
          room('bedroom', box(800, 120, 200, 200)),
        ],
        [door('living', 'kitchen', 400, 150), door('living', 'bedroom', 400, 250)],
      ),
    );
    expect(overlaps(result)).toEqual([]);
    expect(touch(result, 'living', 'kitchen')).toBe(true);
    expect(touch(result, 'living', 'bedroom')).toBe(true);
  });

  it('leaves the end of a hallway free for the room linked there', () => {
    const result = assembleFloorForOverview(
      floor(
        [
          room('hall', box(120, 460, 520, 110), 'HALLWAY'),
          room('bath', box(460, 660, 170, 170)),
          room('toilet', box(700, 640, 130, 130)),
          room('study', box(760, 420, 220, 170)),
        ],
        [
          door('hall', 'bath', 540, 570),
          door('hall', 'toilet', 600, 570),
          door('hall', 'study', 640, 500),
        ],
      ),
    );
    expect(overlaps(result)).toEqual([]);
    for (const id of ['bath', 'toilet', 'study']) expect(touch(result, 'hall', id), id).toBe(true);
  });

  it('closes a loop of linked rooms without covering any', () => {
    const result = assembleFloorForOverview(
      floor(
        [
          room('a', box(100, 100, 300, 200)),
          room('b', box(500, 100, 300, 200)),
          room('c', box(500, 400, 300, 200)),
          room('d', box(100, 400, 300, 200)),
        ],
        [
          door('a', 'b', 400, 200),
          door('b', 'c', 650, 300),
          door('c', 'd', 500, 500),
          door('d', 'a', 250, 400),
        ],
      ),
    );
    expect(overlaps(result)).toEqual([]);
    for (const [first, second] of ['ab', 'bc', 'cd', 'da'])
      expect(touch(result, first!, second!), `${first}${second}`).toBe(true);
  });

  it('keeps rooms already drawn wall to wall exactly as they are', () => {
    const rooms = [
      room('hall', box(100, 300, 600, 100), 'HALLWAY'),
      room('a', box(100, 100, 300, 200)),
      room('b', box(400, 100, 300, 200)),
      room('c', box(100, 400, 600, 200)),
    ];
    const result = assembleFloorForOverview(
      floor(rooms, [door('a', 'hall', 200, 300), door('b', 'hall', 500, 300)]),
    );
    for (const { id, geometry } of rooms)
      expect(shape(result, id)).toEqual(
        geometry.points.map(({ x, y }) => ({ x: x - 30, y: y - 30 })),
      );
  });

  it('follows the drawing when a room was moved after its door was placed', () => {
    const result = assembleFloorForOverview(
      floor(
        [room('living', box(500, 100, 300, 200)), room('kitchen', box(100, 100, 200, 200))],
        [door('living', 'kitchen', 800, 200)],
      ),
    );
    expect(planBounds(shape(result, 'kitchen')).maxX).toBe(
      planBounds(shape(result, 'living')).minX,
    );
  });

  it('separates rooms saved on top of each other by an earlier version', () => {
    const result = assembleFloorForOverview(
      floor(
        [
          room('a', box(100, 100, 300, 200)),
          room('b', box(200, 100, 300, 200)),
          room('c', box(100, 100, 300, 200)),
        ],
        [door('a', 'b', 400, 200)],
      ),
    );
    expect(overlaps(result)).toEqual([]);
    expect(touch(result, 'a', 'b')).toBe(true);
  });

  it('keeps the stair icon off the room that now stands beside', () => {
    const source = floor(
      [room('a', box(100, 100, 300, 200)), room('b', box(600, 100, 300, 200))],
      [door('a', 'b', 400, 200)],
    );
    source.stairs = [
      {
        id: 'stair',
        fromFloorId: 'ground',
        toFloorId: 'first',
        fromRoomId: 'a',
        toRoomId: 'landing',
        x: 442,
        y: 200,
        width: 100,
        height: 180,
        rotation: 0,
      },
    ];
    const result = assembleFloorForOverview(source);
    const { x, y } = result.stairs[0]!;
    for (const id of ['a', 'b'])
      expect(planRoomsOverlap(box(x - 18, y - 18, 36, 36), shape(result, id))).toBe(false);
  });

  it('never lets two rooms overlap, whatever the drawing and the links', () => {
    let seed = 7;
    const random = () => {
      seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
      return seed / 2_147_483_648;
    };
    const between = (min: number, max: number) =>
      Math.round((min + random() * (max - min)) / 10) * 10;

    let links = 0;
    let joined = 0;
    for (let round = 0; round < 80; round += 1) {
      const rooms: PlanRoom[] = [];
      const count = 2 + Math.floor(random() * 8);
      while (rooms.length < count) {
        const draw = random() < 0.2 ? lShape : box;
        const points = draw(
          between(0, 1_600),
          between(0, 1_000),
          between(120, 420),
          between(120, 420),
        );
        // One plan in four comes from a version that let rooms cover each other.
        const covers = rooms.some(({ geometry }) => planRoomsOverlap(points, geometry.points));
        if (covers && round % 4 !== 0) continue;
        rooms.push(room(`r${rooms.length}`, points, random() < 0.15 ? 'HALLWAY' : 'OTHER'));
      }
      const openings = rooms.slice(1).flatMap((guest, index) => {
        if (random() < 0.12) return [];
        const host = rooms[Math.floor(random() * (index + 1))]!;
        const corner = host.geometry.points[Math.floor(random() * 4)]!;
        return [door(host.id, guest.id, corner.x, corner.y)];
      });
      if (rooms.length > 3) openings.push(door('r0', `r${rooms.length - 1}`, 0, 0));

      const result = assembleFloorForOverview(floor(rooms, openings));
      expect(overlaps(result), `plan ${round}`).toEqual([]);
      const all = planBounds(result.rooms.flatMap(({ geometry }) => geometry.points));
      expect(all.minX).toBeCloseTo(70);
      expect(all.minY).toBeCloseTo(70);
      expect(result.width).toBeGreaterThanOrEqual(all.maxX);
      expect(result.height).toBeGreaterThanOrEqual(all.maxY);
      for (const { roomIds } of openings) {
        links += 1;
        joined += Number(touch(result, roomIds[0]!, roomIds[1]!));
      }
    }
    // Random drawings can ask for the impossible, but nearly every link ends wall to wall.
    expect(joined / links).toBeGreaterThan(0.9);
  }, 20_000);
});

describe('freeing a room from its neighbours', () => {
  it('leaves a free room alone, even against a wall', () => {
    expect(freeRoomShift(box(300, 0, 200, 200), [box(0, 0, 300, 200)])).toEqual({ x: 0, y: 0 });
  });

  it('takes the shortest way out and stops at the wall', () => {
    expect(freeRoomShift(box(260, 0, 200, 200), [box(0, 0, 300, 200)])).toEqual({ x: 40, y: 0 });
    expect(freeRoomShift(box(50, 170, 200, 200), [box(0, 0, 300, 200)])).toEqual({ x: 0, y: 30 });
  });

  it('never pushes a room out of the plan or onto another one', () => {
    const others = [box(100, 0, 300, 200), box(400, 0, 200, 200)];
    const dropped = box(110, 0, 200, 150);
    const { x, y } = freeRoomShift(dropped, others);
    const moved = dropped.map((point) => ({ x: point.x + x, y: point.y + y }));
    expect(Math.min(...moved.map((point) => point.x))).toBeGreaterThanOrEqual(0);
    expect(others.some((other) => planRoomsOverlap(moved, other))).toBe(false);
  });
});

describe('room labels', () => {
  it('writes the name in the largest part of an L-shaped room', () => {
    expect(roomLabelBox(box(0, 0, 200, 100))).toEqual({ x: 0, y: 0, width: 200, height: 100 });
    expect(roomLabelBox(lShape(0, 0, 400, 200))).toEqual({ x: 0, y: 0, width: 400, height: 100 });
  });
});
