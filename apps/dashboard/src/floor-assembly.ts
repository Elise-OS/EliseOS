import { planBounds, planRoomsOverlap } from '@elise/contracts';
import type { FloorLayout, PlanRoom } from '@elise/contracts';

type Point = { x: number; y: number };
type Shape = Point[];
type Axis = 'x' | 'y';
/** The wall of a room another one is set against: `x`/`1` is the right wall, `y`/`-1` the top one. */
type Side = { axis: Axis; sign: 1 | -1 };

/** A group of rooms that keeps its drawn shape while the floor is put together. */
type Block = { rooms: { id: string; shape: Shape }[]; hallway: boolean };
type Link = { from: string; to: string; explicit: boolean; gap: number; side: Side };

const SIDES: Side[] = [
  { axis: 'x', sign: 1 },
  { axis: 'x', sign: -1 },
  { axis: 'y', sign: 1 },
  { axis: 'y', sign: -1 },
];
const TOUCHING = 2;
const ALMOST_TOUCHING = 30;
/** Enough shared wall for a door to make sense between two rooms. */
const DOOR_WALL = 80;
const PADDING = 70;
const STAIR_ICON = 18;
/** The price of setting a room against another wall than the one it was drawn along. */
const DETOUR = 220;
/** How many other orders are tried when a room cannot stay where it was drawn. */
const TRIES = 14;

const across = (axis: Axis): Axis => (axis === 'x' ? 'y' : 'x');
const shifted = (shape: Shape, { x, y }: Point): Shape =>
  shape.map((point) => ({ x: point.x + x, y: point.y + y }));
const edges = (shape: Shape) =>
  shape.map((start, index) => [start, shape[(index + 1) % shape.length]!] as const);
const span = (shape: Shape, axis: Axis) => {
  let min = Infinity;
  let max = -Infinity;
  for (const point of shape) {
    if (point[axis] < min) min = point[axis];
    if (point[axis] > max) max = point[axis];
  }
  return { min, max };
};
/** Most rooms are plain rectangles, which spares the detailed search along their outline. */
const isPlainBox = (shape: Shape) =>
  shape.length === 4 &&
  shape.every((point, index) => {
    const next = shape[(index + 1) % 4]!;
    const after = shape[(index + 2) % 4]!;
    return point.x === next.x ? next.y === after.y : point.y === next.y && next.x === after.x;
  });

/** The longest stretch of straight wall two rooms share, when their walls are at most `reach` apart. */
function sharedWall(first: Shape, second: Shape, reach = TOUCHING) {
  let longest = 0;
  for (const [a, b] of edges(first))
    for (const [c, d] of edges(second))
      for (const axis of ['x', 'y'] as const) {
        const along = across(axis);
        if (Math.abs(a[axis] - b[axis]) > 1 || Math.abs(c[axis] - d[axis]) > 1) continue;
        if (Math.abs(a[axis] - c[axis]) > reach) continue;
        const start = Math.max(Math.min(a[along], b[along]), Math.min(c[along], d[along]));
        const end = Math.min(Math.max(a[along], b[along]), Math.max(c[along], d[along]));
        longest = Math.max(longest, end - start);
      }
  return longest;
}

/** How far apart two rooms are drawn on one side of the first. Negative when it reaches past it. */
function gapOn(side: Side, first: Shape, second: Shape) {
  const from = span(first, side.axis);
  const to = span(second, side.axis);
  return side.sign > 0 ? to.min - from.max : from.min - to.max;
}

const drawnSide = (first: Shape, second: Shape) =>
  SIDES.map((side) => ({ side, gap: gapOn(side, first, second) })).sort(
    (left, right) => right.gap - left.gap,
  )[0]!;

/** The wall the door is drawn on, as long as the other room really is drawn on that side. */
function doorSide(host: Shape, guest: Shape, door: Point): Side {
  const box = planBounds(host);
  const middle = { x: (box.minX + box.maxX) / 2, y: (box.minY + box.maxY) / 2 };
  const nearest = edges(host)
    .map(([a, b]) => {
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const length = dx * dx + dy * dy || 1;
      const ratio = Math.max(0, Math.min(1, ((door.x - a.x) * dx + (door.y - a.y) * dy) / length));
      const at = { x: a.x + ratio * dx, y: a.y + ratio * dy };
      return { at, a, b, distance: Math.hypot(door.x - at.x, door.y - at.y) };
    })
    .sort((left, right) => left.distance - right.distance)[0]!;
  const axis: Axis =
    Math.abs(nearest.a.x - nearest.b.x) < Math.abs(nearest.a.y - nearest.b.y) ? 'x' : 'y';
  const side: Side = { axis, sign: nearest.at[axis] >= middle[axis] ? 1 : -1 };
  return gapOn(side, host, guest) >= -TOUCHING ? side : drawnSide(host, guest).side;
}

/** Where a room starts or ends along one line across it. */
function reachAt(shape: Shape, axis: Axis, level: number, sign: 1 | -1) {
  const along = across(axis);
  let reach = -Infinity;
  for (const [a, b] of edges(shape)) {
    if (a[along] > level === b[along] > level) continue;
    const at = ((level - a[along]) / (b[along] - a[along])) * (b[axis] - a[axis]) + a[axis];
    reach = Math.max(reach, at * sign);
  }
  return reach;
}

/**
 * Slides `moving` towards `fixed` from outside and returns the move that brings it wall to wall.
 * Coming from outside, it can never end up inside. Null when it would pass beside the room.
 */
function slideAgainst(fixed: Shape, moving: Shape, { axis, sign }: Side, drift: number) {
  const along = across(axis);
  const still = span(fixed, along);
  const other = span(moving, along);
  const start = Math.max(still.min, other.min + drift);
  const end = Math.min(still.max, other.max + drift);
  if (end - start <= 1) return null;
  if (isPlainBox(fixed) && isPlainBox(moving)) {
    const [from, to] = [span(fixed, axis), span(moving, axis)];
    return sign === 1 ? from.max - to.min : to.max - from.min;
  }
  const levels = [
    ...fixed.map((point) => point[along]),
    ...moving.map((point) => point[along] + drift),
  ].flatMap((level) => [level - 0.01, level + 0.01]);
  let move = -Infinity;
  for (const level of levels) {
    if (level <= start || level >= end) continue;
    const front = reachAt(fixed, axis, level, sign);
    const back = reachAt(moving, axis, level - drift, sign === 1 ? -1 : 1);
    if (Number.isFinite(front) && Number.isFinite(back)) move = Math.max(move, front + back);
  }
  return Number.isFinite(move) ? Math.round(move * 100) / 100 : null;
}

type Placed = { id: string; shape: Shape };

/** A gap too thin to be meant: better set the room flush with its neighbour. */
function leavesSliver(shape: Shape, move: Point, placed: Placed[]) {
  const moved = shifted(shape, move);
  return placed.some((other) =>
    SIDES.some((side) => {
      const gap = gapOn(side, other.shape, moved);
      if (gap <= TOUCHING || gap >= 40) return false;
      const along = across(side.axis);
      const [own, wall] = [span(moved, along), span(other.shape, along)];
      return Math.min(own.max, wall.max) - Math.max(own.min, wall.min) > TOUCHING;
    }),
  );
}

/** The free position closest to the drawing for a block linked to a room already in place. */
function placeBlock(block: Block, link: Link, links: Link[], placed: Placed[], origin: Point) {
  const inside = link.to;
  const guest = block.rooms.find(({ id }) => id === inside)!.shape;
  const host = placed.find(({ id }) => id === link.from)!.shape;
  const alsoLinked = links.filter(
    ({ from, to, explicit }) =>
      explicit &&
      !(from === link.from && to === link.to) &&
      block.rooms.some(({ id }) => id === to) &&
      placed.some(({ id }) => id === from),
  );
  const isFree = (move: Point) =>
    block.rooms.every(({ shape }) => {
      const moved = shifted(shape, move);
      return placed.every((other) => !planRoomsOverlap(moved, other.shape));
    });

  const candidates: { move: Point; cost: number }[] = [];
  for (const side of SIDES) {
    const along = across(side.axis);
    const detour =
      side.axis !== link.side.axis ? DETOUR : side.sign !== link.side.sign ? 2 * DETOUR : 0;
    const wall = span(host, along);
    const own = span(guest, along);
    const share = Math.min(DOOR_WALL, wall.max - wall.min, own.max - own.min);
    const drawn = Math.max(
      wall.min + share - own.max,
      Math.min(wall.max - share - own.min, origin[along]),
    );
    const drifts = new Set([drawn]);
    for (const other of placed)
      for (const point of other.shape)
        for (const { shape } of block.rooms) {
          const range = span(shape, along);
          drifts.add(point[along] - range.min);
          drifts.add(point[along] - range.max);
        }
    for (const drift of drifts) {
      const contact = slideAgainst(host, guest, side, drift);
      if (contact === null) continue;
      const distances = new Set([contact]);
      for (const other of placed)
        for (const { shape } of block.rooms) {
          const distance = slideAgainst(other.shape, shape, side, drift);
          if (distance !== null && distance > contact) distances.add(distance);
        }
      for (const distance of distances) {
        const gap = distance - contact;
        const move =
          side.axis === 'x'
            ? { x: distance * side.sign, y: drift }
            : { x: drift, y: distance * side.sign };
        const wallCost = gap > TOUCHING || sharedWall(host, shifted(guest, move)) < 20 ? 400 : 0;
        candidates.push({
          move,
          cost: Math.abs(drift - drawn) + 1.2 * gap + detour + wallCost,
        });
      }
    }
  }
  candidates.sort((left, right) => left.cost - right.cost);

  // Rooms linked in a loop should meet all their neighbours when there is a way to do it.
  let best: { move: Point; cost: number } | null = null;
  for (const { move, cost } of candidates) {
    if (best && cost >= best.cost) break;
    if (!isFree(move)) continue;
    const missed = alsoLinked.filter(({ from, to }) => {
      const other = placed.find(({ id }) => id === from)!.shape;
      const own = block.rooms.find(({ id }) => id === to)!.shape;
      return sharedWall(other, shifted(own, move)) < 20;
    }).length;
    const total = cost + 260 * missed + (leavesSliver(guest, move, placed) ? 45 : 0);
    if (!best || total < best.cost) best = { move, cost: total };
  }
  if (best) return best;

  const right = Math.max(...placed.map(({ shape }) => span(shape, 'x').max));
  const left = Math.min(...block.rooms.map(({ shape }) => span(shape, 'x').min));
  return { move: { x: right - left, y: origin.y }, cost: 1000 };
}

type Growth = {
  moves: Map<string, Point>;
  components: string[][];
  /** How far the result is from the drawing, and the links that had to leave their drawn wall. */
  cost: number;
  strayed: Link[];
};

/**
 * Puts the blocks together one after the other, and returns how far each room moved. The links in
 * `first` are settled before the others, starting with the last one added.
 */
function growFrom(blocks: Block[], links: Link[], first: Link[] = []): Growth {
  const moves = new Map<string, Point>();
  const components: string[][] = [];
  const waiting = new Set(blocks);
  const both = links.flatMap((link, index): (Link & { rank: number; index: number })[] => {
    const rank = first.indexOf(link);
    const { axis, sign } = link.side;
    const opposite: Side = { axis, sign: sign === 1 ? -1 : 1 };
    return [
      { ...link, rank, index },
      { ...link, rank, index, from: link.to, to: link.from, side: opposite },
    ];
  });
  let total = 0;
  const strayed: Link[] = [];
  const degree = (block: Block) =>
    both.filter(({ from }) => block.rooms.some(({ id }) => id === from)).length;

  while (waiting.size) {
    const root = [...waiting].sort(
      (left, right) => Number(right.hallway) - Number(left.hallway) || degree(right) - degree(left),
    )[0]!;
    const placed: Placed[] = root.rooms.map(({ id, shape }) => ({ id, shape }));
    for (const { id } of root.rooms) moves.set(id, { x: 0, y: 0 });
    waiting.delete(root);

    for (;;) {
      const next = both
        .filter(({ from, to }) => {
          if (!placed.some(({ id }) => id === from)) return false;
          return [...waiting].some(({ rooms }) => rooms.some(({ id }) => id === to));
        })
        .sort(
          (left, right) =>
            right.rank - left.rank ||
            Number(right.explicit) - Number(left.explicit) ||
            left.gap - right.gap,
        )[0];
      if (!next) break;
      const block = [...waiting].find(({ rooms }) => rooms.some(({ id }) => id === next.to))!;
      const { move, cost } = placeBlock(block, next, both, placed, moves.get(next.from)!);
      total += cost;
      if (cost >= DETOUR) strayed.push(links[next.index]!);
      for (const { id, shape } of block.rooms) {
        moves.set(id, move);
        placed.push({ id, shape: shifted(shape, move) });
      }
      waiting.delete(block);
    }
    components.push(placed.map(({ id }) => id));
  }
  return { moves, components, cost: total, strayed };
}

/**
 * The room settled last sometimes finds its wall already taken. Settling it earlier often leaves
 * room for everyone, so a few orders are tried. The one that joins the most rooms is kept, and the
 * closest to the drawing among equals.
 */
function growBest(blocks: Block[], links: Link[]): Growth {
  const shapes = new Map(blocks.flatMap(({ rooms }) => rooms.map(({ id, shape }) => [id, shape])));
  const attempt = (first: Link[]) => {
    const growth = growFrom(blocks, links, first);
    const apart = links.filter(({ from, to, explicit }) => {
      if (!explicit) return false;
      const [a, b] = [from, to].map((id) => shifted(shapes.get(id)!, growth.moves.get(id)!));
      return sharedWall(a!, b!) < 20;
    });
    const settleFirst = [...apart, ...growth.strayed.filter((link) => !apart.includes(link))];
    return { first, growth, settleFirst, score: 2000 * apart.length + growth.cost };
  };
  let best = attempt([]);
  // The most promising order is always the next one to be improved.
  const open = [best];
  const tried = new Set<string>();
  while (best.settleFirst.length && tried.size < TRIES) {
    open.sort((left, right) => left.score - right.score);
    const current = open.shift();
    if (!current) break;
    for (const link of current.settleFirst) {
      const first = [...current.first.filter((other) => other !== link), link];
      const order = first.map((other) => links.indexOf(other)).join();
      if (tried.has(order) || tried.size >= TRIES) continue;
      tried.add(order);
      const next = attempt(first);
      open.push(next);
      if (next.score < best.score) best = next;
    }
  }
  return best.growth;
}

const boxShape = ({ minX, maxX, minY, maxY }: ReturnType<typeof planBounds>, margin = 0): Shape => [
  { x: minX - margin, y: minY - margin },
  { x: maxX + margin, y: minY - margin },
  { x: maxX + margin, y: maxY + margin },
  { x: minX - margin, y: maxY + margin },
];

/** Rooms drawn wall to wall stay exactly as they are, as long as none covers another. */
function drawnBlocks(rooms: PlanRoom[]): Block[] {
  const blocks: Block[] = rooms.map((room) => ({
    rooms: [{ id: room.id, shape: room.geometry.points }],
    hallway: room.kind === 'HALLWAY',
  }));
  const walls = rooms
    .flatMap((first, index) =>
      rooms.slice(index + 1).map((second) => ({
        first: first.id,
        second: second.id,
        wall: sharedWall(first.geometry.points, second.geometry.points),
      })),
    )
    .filter(({ wall }) => wall >= 20)
    .sort((left, right) => right.wall - left.wall);
  for (const { first, second } of walls) {
    const one = blocks.find((block) => block.rooms.some(({ id }) => id === first))!;
    const two = blocks.find((block) => block.rooms.some(({ id }) => id === second))!;
    if (one === two) continue;
    if (one.rooms.some((a) => two.rooms.some((b) => planRoomsOverlap(a.shape, b.shape)))) continue;
    one.rooms.push(...two.rooms);
    one.hallway ||= two.hallway;
    blocks.splice(blocks.indexOf(two), 1);
  }
  return blocks;
}

/**
 * A compact projection for the dashboard: linked rooms are drawn wall to wall, and no room ever
 * covers another. The coordinates saved by the editor remain untouched.
 */
export function assembleFloorForOverview(source: FloorLayout): FloorLayout {
  const floor = structuredClone(source);
  if (!floor.rooms.length) return floor;
  const shapes = new Map(floor.rooms.map((room) => [room.id, room.geometry.points]));

  const links: Link[] = [];
  for (const { kind, roomIds, hostRoomId, logical, x, y } of floor.openings) {
    if ((kind !== 'DOOR' && kind !== 'PASSAGE') || roomIds.length !== 2) continue;
    const from = hostRoomId && roomIds.includes(hostRoomId) ? hostRoomId : roomIds[0]!;
    const to = roomIds.find((id) => id !== from);
    const host = shapes.get(from);
    const guest = to === undefined ? undefined : shapes.get(to);
    if (!host || !guest) continue;
    const { gap, side } = drawnSide(host, guest);
    links.push({
      from,
      to: to!,
      explicit: true,
      gap,
      side: logical && hostRoomId ? doorSide(host, guest, { x, y }) : side,
    });
  }
  floor.rooms.forEach((first, index) => {
    for (const second of floor.rooms.slice(index + 1)) {
      const [a, b] = [first.geometry.points, second.geometry.points];
      if (sharedWall(a, b, ALMOST_TOUCHING) >= 20)
        links.push({ from: first.id, to: second.id, explicit: false, ...drawnSide(a, b) });
    }
  });

  const { moves, components } = growBest(drawnBlocks(floor.rooms), links);
  const roomMove = (id: string) => moves.get(id) ?? { x: 0, y: 0 };

  // Rooms without any link keep their own place around the others, clearly apart from them.
  if (components.length > 1) {
    const frames = components.map((ids, index) => {
      const drawn = planBounds(ids.flatMap((id) => shapes.get(id)!));
      const built = planBounds(ids.flatMap((id) => shifted(shapes.get(id)!, roomMove(id))));
      const centre = {
        x: (drawn.minX + drawn.maxX - built.minX - built.maxX) / 2,
        y: (drawn.minY + drawn.maxY - built.minY - built.maxY) / 2,
      };
      const id = String(index);
      return { id, ids, centre, shape: shifted(boxShape(built, PADDING / 2), centre) };
    });
    const largest = frames.reduce((best, frame) =>
      frame.ids.length > best.ids.length ? frame : best,
    );
    const { moves: frameMoves } = growFrom(
      [largest, ...frames.filter((frame) => frame !== largest)].map((frame) => ({
        rooms: [frame],
        hallway: frame === largest,
      })),
      frames.flatMap((first, index) =>
        frames.slice(index + 1).map((second) => ({
          from: first.id,
          to: second.id,
          explicit: false,
          ...drawnSide(first.shape, second.shape),
        })),
      ),
    );
    for (const { id, ids, centre } of frames) {
      const move = frameMoves.get(id)!;
      for (const roomId of ids) {
        const own = roomMove(roomId);
        moves.set(roomId, { x: own.x + centre.x + move.x, y: own.y + centre.y + move.y });
      }
    }
  }

  const all = planBounds(floor.rooms.flatMap(({ id }) => shifted(shapes.get(id)!, roomMove(id))));
  const finalMove = (id: string) => {
    const { x, y } = roomMove(id);
    return { x: x - all.minX + PADDING, y: y - all.minY + PADDING };
  };
  for (const room of floor.rooms)
    room.geometry.points = shifted(room.geometry.points, finalMove(room.id));
  for (const opening of floor.openings) {
    const move = finalMove(opening.hostRoomId ?? opening.roomIds[0]!);
    opening.x += move.x;
    opening.y += move.y;
  }
  floor.stairs = floor.stairs.map((stair) => {
    const roomId = stair.fromFloorId === floor.id ? stair.fromRoomId : stair.toRoomId;
    const move = finalMove(roomId);
    return { ...stair, x: stair.x + move.x, y: stair.y + move.y };
  });
  settleStairs(floor);
  floor.width = Math.max(400, all.maxX - all.minX + 2 * PADDING);
  floor.height = Math.max(300, all.maxY - all.minY + 2 * PADDING);
  return floor;
}

/** The stair icon stays beside its room, never on top of the neighbour now standing there. */
function settleStairs(floor: FloorLayout) {
  const iconAt = ({ x, y }: Point) =>
    boxShape({ minX: x, maxX: x, minY: y, maxY: y }, STAIR_ICON + 4);
  for (const [index, stair] of floor.stairs.entries()) {
    const roomId = stair.fromFloorId === floor.id ? stair.fromRoomId : stair.toRoomId;
    const room = floor.rooms.find(({ id }) => id === roomId);
    if (!room) continue;
    const taken = floor.stairs.slice(0, index);
    const isClear = (at: Point, shapes: Shape[]) =>
      shapes.every((shape) => !planRoomsOverlap(iconAt(at), shape)) &&
      taken.every(({ x, y }) => Math.hypot(at.x - x, at.y - y) >= 2 * STAIR_ICON);
    const others = floor.rooms.filter(({ id }) => id !== roomId);
    const shapes = others.map(({ geometry }) => geometry.points);
    if (isClear(stair, shapes)) continue;

    const box = planBounds(room.geometry.points);
    const middle = { x: (box.minX + box.maxX) / 2, y: (box.minY + box.maxY) / 2 };
    const outside = [
      { x: box.maxX + 42, y: middle.y },
      { x: middle.x, y: box.maxY + 42 },
      { x: box.minX - 42, y: middle.y },
      { x: middle.x, y: box.minY - 42 },
    ].find((at) => isClear(at, [...shapes, room.geometry.points]));
    const inset = STAIR_ICON + 8;
    const corner = room.geometry.points
      .map(({ x, y }) => ({
        x: x + (x > middle.x ? -inset : inset),
        y: y + (y > middle.y ? -inset : inset),
      }))
      .sort((left, right) => left.y - right.y || right.x - left.x)
      .find((at) => isClear(at, shapes));
    Object.assign(stair, outside ?? corner ?? {});
  }
}

/** The smallest move that frees a room from its neighbours. It ends against one of their walls. */
export function freeRoomShift(shape: Shape, others: Shape[]): Point {
  if (others.every((other) => !planRoomsOverlap(shape, other))) return { x: 0, y: 0 };
  const box = planBounds(shape);
  const alignments = (axis: Axis, min: number, max: number) => [
    ...new Set([0, ...others.flat().flatMap((point) => [point[axis] - min, point[axis] - max])]),
  ];
  const free = alignments('x', box.minX, box.maxX)
    .flatMap((x) => alignments('y', box.minY, box.maxY).map((y) => ({ x, y })))
    .filter(({ x, y }) => box.minX + x >= 0 && box.minY + y >= 0)
    .sort((left, right) => Math.hypot(left.x, left.y) - Math.hypot(right.x, right.y))
    .find((move) => {
      const moved = shifted(shape, move);
      return others.every((other) => !planRoomsOverlap(moved, other));
    });
  return free ?? { x: Math.max(...others.flat().map(({ x }) => x)) - box.minX, y: 0 };
}

export type LabelBox = { x: number; y: number; width: number; height: number };

/** The largest clear rectangle of a room, so that its name never sits across a wall. */
export function roomLabelBox(shape: Shape): LabelBox {
  const box = planBounds(shape);
  const whole = {
    x: box.minX,
    y: box.minY,
    width: box.maxX - box.minX,
    height: box.maxY - box.minY,
  };
  const straight = edges(shape).every(
    ([a, b]) => Math.abs(a.x - b.x) < 1 || Math.abs(a.y - b.y) < 1,
  );
  if (!straight || shape.length <= 4) return whole;
  const xs = [...new Set(shape.map(({ x }) => x))].sort((a, b) => a - b);
  const ys = [...new Set(shape.map(({ y }) => y))].sort((a, b) => a - b);
  let best: LabelBox | null = null;
  const area = ({ width, height }: LabelBox) => width * height;
  for (const [left, x] of xs.entries())
    for (const right of xs.slice(left + 1))
      for (const [top, y] of ys.entries())
        for (const bottom of ys.slice(top + 1)) {
          const label = { x, y, width: right - x, height: bottom - y };
          // At equal size, a wide space suits a name better than a tall one.
          if (
            best &&
            (area(label) < area(best) || (area(label) === area(best) && label.width <= best.width))
          )
            continue;
          if (isWithin(boxShape({ minX: x, maxX: right, minY: y, maxY: bottom }), shape))
            best = label;
        }
  return best ?? whole;
}

/** Every cell of the rectangle, cut along the walls of the room, belongs to the room. */
function isWithin(rectangle: Shape, room: Shape) {
  const { minX, maxX, minY, maxY } = planBounds(rectangle);
  const cuts = (values: number[], min: number, max: number) =>
    [...new Set([min, ...values.filter((value) => value > min && value < max), max])].sort(
      (a, b) => a - b,
    );
  const xs = cuts(
    room.map(({ x }) => x),
    minX,
    maxX,
  );
  const ys = cuts(
    room.map(({ y }) => y),
    minY,
    maxY,
  );
  return ys.slice(1).every((y, row) =>
    xs.slice(1).every((x, column) => {
      const at = { x: (x + xs[column]!) / 2, y: (y + ys[row]!) / 2 };
      return (
        edges(room).filter(
          ([a, b]) =>
            a.y > at.y !== b.y > at.y && at.x < ((b.x - a.x) * (at.y - a.y)) / (b.y - a.y) + a.x,
        ).length %
          2 ===
        1
      );
    }),
  );
}
