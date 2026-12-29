import type { FloorLayout, HomePlan, Opening, PlanRoom, Stair } from './index.js';
import { planBounds, planRoomsOverlap, type PlanPoint } from './plan-geometry.js';

/**
 * A home described without drawing it: its rooms, and which ones open onto each other.
 *
 * The saved plan keeps the shape it always had (rooms with a geometry, openings, stairs), because
 * presence tracking, sensors and alerts read it. These helpers translate it both ways, so a home
 * set up on the phone, on the web or drawn with an earlier version is the same home.
 */
export interface HomeSetupFloor {
  id: string;
  name: string;
  floor: number;
}

export interface HomeSetupRoom {
  id: string;
  name: string;
  kind: string;
  floorId: string;
}

export type RoomLink = [string, string];

export interface HomeSetup {
  floors: HomeSetupFloor[];
  rooms: HomeSetupRoom[];
  links: RoomLink[];
  /** The room of the front door. */
  entranceRoomId: string | null;
}

export type HomeSetupStep = 'ROOMS' | 'LINKS' | 'REVIEW' | 'RECOMMENDATIONS';

/** Room kinds offered when describing a home, most common first. */
export const HOME_ROOM_KINDS = [
  'ENTRANCE',
  'LIVING_ROOM',
  'KITCHEN',
  'BEDROOM',
  'BATHROOM',
  'TOILET',
  'HALLWAY',
  'DINING_ROOM',
  'OFFICE',
  'LAUNDRY',
  'GARAGE',
  'TERRACE',
  'GARDEN',
] as const;

export type HomeRoomKind = (typeof HOME_ROOM_KINDS)[number];

/** Rooms almost every home has, already chosen when the setup starts. */
export const USUAL_ROOM_KINDS: readonly HomeRoomKind[] = [
  'ENTRANCE',
  'LIVING_ROOM',
  'KITCHEN',
  'BEDROOM',
  'BATHROOM',
  'TOILET',
];

const ROOM_COLOR = '#E8F0F3';
const ROOM_WIDTH = 320;
const ROOM_HEIGHT = 230;
const COLUMN_STEP = 360;
const ROW_STEP = 270;
const MARGIN = 60;
const MAX_SIZE = 10_000;
const FLOOR_WIDTH = 1_200;
const FLOOR_HEIGHT = 800;

const pairKey = (first: string, second: string) =>
  first < second ? `${first}\n${second}` : `${second}\n${first}`;

const normalizedName = (name: string) => name.trim().toLocaleLowerCase('fr');

/** True when the opening lets a person walk from one room of the home to another. */
const isRoomPassage = (opening: Opening) =>
  (opening.kind === 'DOOR' || opening.kind === 'PASSAGE') && opening.roomIds.length === 2;

/** The screen on which a home still being set up opens again, on any device. */
export function homeSetupStep(plan: HomePlan): HomeSetupStep {
  const { rooms } = homeSetupFromPlan(plan);
  const stage = plan.setupDraft?.stage ?? 'ROOMS';
  if (!rooms.length || stage === 'DETAILS' || stage === 'ROOMS') return 'ROOMS';
  if (stage === 'REVIEW' || stage === 'RECOMMENDATIONS') return stage;
  return 'LINKS';
}

export function homeSetupFromPlan(plan: HomePlan): HomeSetup {
  const floors: HomeSetupFloor[] = [...plan.levels]
    .sort((left, right) => left.floor - right.floor || left.order - right.order)
    .map(({ id, name, floor }) => ({ id, name, floor }));
  const rooms: HomeSetupRoom[] = plan.levels.flatMap((level) =>
    level.rooms.map(({ id, name, kind }) => ({ id, name, kind, floorId: level.id })),
  );

  // Rooms listed with an earlier version but never drawn: nothing to type again.
  for (const requested of plan.setupDraft?.requestedRooms ?? []) {
    if (
      rooms.some(
        ({ id, name }) =>
          id === requested.id || normalizedName(name) === normalizedName(requested.name),
      )
    )
      continue;
    const floor = floors.find((item) => item.floor === requested.floor) ?? floors[0];
    if (!floor) continue;
    rooms.push({
      id: requested.id,
      name: requested.name,
      kind: requested.kind,
      floorId: floor.id,
    });
  }

  const known = new Set(rooms.map(({ id }) => id));
  const links = new Map<string, RoomLink>();
  const addLink = (first: string | undefined, second: string | undefined) => {
    if (!first || !second || first === second || !known.has(first) || !known.has(second)) return;
    const key = pairKey(first, second);
    if (!links.has(key)) links.set(key, [first, second]);
  };
  for (const level of plan.levels) {
    for (const opening of level.openings)
      if (isRoomPassage(opening)) addLink(opening.roomIds[0], opening.roomIds[1]);
    for (const stair of level.stairs) addLink(stair.fromRoomId, stair.toRoomId);
  }

  const mainEntrance = plan.levels
    .flatMap(({ openings }) => openings)
    .find(({ isMainEntrance }) => isMainEntrance)?.roomIds[0];
  const entranceRoomId =
    mainEntrance && known.has(mainEntrance)
      ? mainEntrance
      : plan.configured
        ? null
        : (rooms.find(({ kind }) => kind === 'ENTRANCE')?.id ?? null);

  return { floors, rooms, links: [...links.values()], entranceRoomId };
}

/** Rooms that can be reached directly from this one, in the order of the home. */
export function linkedRooms(setup: HomeSetup, roomId: string): HomeSetupRoom[] {
  const linked = new Set(
    setup.links.flatMap(([first, second]) =>
      first === roomId ? [second] : second === roomId ? [first] : [],
    ),
  );
  return setup.rooms.filter(({ id }) => linked.has(id));
}

export function areRoomsLinked(setup: HomeSetup, first: string, second: string): boolean {
  const key = pairKey(first, second);
  return setup.links.some(([a, b]) => pairKey(a, b) === key);
}

/** A link goes both ways: ticking the kitchen from the living room ticks the living room too. */
export function toggleRoomLink(setup: HomeSetup, first: string, second: string): HomeSetup {
  if (first === second) return setup;
  const key = pairKey(first, second);
  const links = setup.links.filter(([a, b]) => pairKey(a, b) !== key);
  if (links.length === setup.links.length) links.push([first, second]);
  return { ...setup, links };
}

/** Every room that can be reached from the front door, nearest first. */
export function reachedRoomIds(setup: HomeSetup): string[] {
  const start = setup.entranceRoomId ?? setup.rooms[0]?.id;
  if (!start || !setup.rooms.some(({ id }) => id === start)) return [];
  const reached = [start];
  for (let index = 0; index < reached.length; index += 1)
    for (const { id } of linkedRooms(setup, reached[index]!))
      if (!reached.includes(id)) reached.push(id);
  return reached;
}

/** Rooms nobody can walk to: their link was forgotten. */
export function unreachedRooms(setup: HomeSetup): HomeSetupRoom[] {
  const reached = new Set(reachedRoomIds(setup));
  return setup.rooms.filter(({ id }) => !reached.has(id));
}

/**
 * The next room to ask « where can you go from here? » about: it walks through the home from the
 * front door and stops as soon as every room can be reached.
 */
export function nextRoomToLink(setup: HomeSetup, askedRoomIds: readonly string[]): string | null {
  const missing = unreachedRooms(setup);
  if (!missing.length) return null;
  const asked = new Set(askedRoomIds);
  return (
    reachedRoomIds(setup).find((id) => !asked.has(id)) ??
    missing.find(({ id }) => !asked.has(id))?.id ??
    null
  );
}

/**
 * Rooms already asked about when the setup opens again, here or on another device: the walk goes
 * room after room, so everything before the last room that led somewhere was answered.
 */
export function askedRoomIds(setup: HomeSetup): string[] {
  const reached = reachedRoomIds(setup);
  const rank = new Map(reached.map((id, index) => [id, index]));
  let last = -1;
  for (const [index, id] of reached.entries())
    if (linkedRooms(setup, id).some((room) => (rank.get(room.id) ?? -1) > index)) last = index;
  return reached.slice(0, last + 1);
}

/** Rooms one can tick from this one: its own floor first, then the nearest floors. */
export function linkCandidates(
  setup: HomeSetup,
  roomId: string,
): { floor: HomeSetupFloor; rooms: HomeSetupRoom[] }[] {
  const own = setup.floors.find(
    ({ id }) => id === setup.rooms.find((room) => room.id === roomId)?.floorId,
  );
  if (!own) return [];
  return [...setup.floors]
    .sort(
      (left, right) =>
        Math.abs(left.floor - own.floor) - Math.abs(right.floor - own.floor) ||
        left.floor - right.floor,
    )
    .map((floor) => ({
      floor,
      rooms: setup.rooms.filter(({ id, floorId }) => floorId === floor.id && id !== roomId),
    }))
    .filter(({ rooms }) => rooms.length > 0);
}

/** The front door is in the entrance, unless the person said otherwise. */
export function settleEntrance(setup: HomeSetup): HomeSetup {
  if (setup.rooms.some(({ id }) => id === setup.entranceRoomId)) return setup;
  return {
    ...setup,
    entranceRoomId: setup.rooms.find(({ kind }) => kind === 'ENTRANCE')?.id ?? null,
  };
}

const LOWEST_FLOOR = -10;
const HIGHEST_FLOOR = 20;

/** The number of the next floor up or down, or null when a home cannot have one more. */
export function nextFloorNumber(
  setup: Pick<HomeSetup, 'floors'>,
  direction: 'UP' | 'DOWN',
): number | null {
  const numbers = setup.floors.map(({ floor }) => floor);
  const next = direction === 'UP' ? Math.max(-1, ...numbers) + 1 : Math.min(1, ...numbers) - 1;
  return next < LOWEST_FLOOR || next > HIGHEST_FLOOR || setup.floors.length >= 30 ? null : next;
}

export function addSetupFloor(setup: HomeSetup, floor: number, name: string): HomeSetup {
  const base = floor < 0 ? `basement-${-floor}` : `floor-${floor}`;
  let id = base;
  for (let index = 2; setup.floors.some((item) => item.id === id); index += 1)
    id = `${base}-${index}`;
  return {
    ...setup,
    floors: [...setup.floors, { id, name, floor }].sort((left, right) => left.floor - right.floor),
  };
}

/** « Chambre », then « Chambre 2 »: a name is unique in the home. */
export function uniqueRoomName(setup: Pick<HomeSetup, 'rooms'>, label: string): string {
  const base = label.trim();
  const taken = new Set(setup.rooms.map(({ name }) => normalizedName(name)));
  if (!taken.has(normalizedName(base))) return base;
  let index = 2;
  while (taken.has(normalizedName(`${base} ${index}`))) index += 1;
  return `${base} ${index}`;
}

export function isRoomNameTaken(
  setup: Pick<HomeSetup, 'rooms'>,
  name: string,
  exceptRoomId?: string,
): boolean {
  const wanted = normalizedName(name);
  return setup.rooms.some(
    (room) => room.id !== exceptRoomId && normalizedName(room.name) === wanted,
  );
}

/** A room and everything that mentions it. */
export function removeSetupRoom(setup: HomeSetup, roomId: string): HomeSetup {
  return {
    ...setup,
    rooms: setup.rooms.filter(({ id }) => id !== roomId),
    links: setup.links.filter((link) => !link.includes(roomId)),
    entranceRoomId: setup.entranceRoomId === roomId ? null : setup.entranceRoomId,
  };
}

/** Sensors installed in a room: they must be moved before the room can go. */
export function roomSensorPlacements(plan: HomePlan, roomId: string) {
  return plan.placements.filter(
    (placement) => placement.kind === 'SENSOR' && placement.roomId === roomId,
  );
}

const boxAt = (x: number, y: number): PlanPoint[] => [
  { x, y },
  { x: x + ROOM_WIDTH, y },
  { x: x + ROOM_WIDTH, y: y + ROOM_HEIGHT },
  { x, y: y + ROOM_HEIGHT },
];

/** The first free place of a level. Nobody sees it: rooms only must not lie on each other. */
function freeRoomPoints(rooms: PlanRoom[]): PlanPoint[] {
  const taken = rooms.map(({ geometry }) => geometry.points);
  const rows = Math.floor((MAX_SIZE - MARGIN - ROOM_HEIGHT) / ROW_STEP) + 1;
  const columns = Math.floor((MAX_SIZE - MARGIN - ROOM_WIDTH) / COLUMN_STEP) + 1;
  for (let group = 0; group * 3 < columns; group += 1)
    for (let row = 0; row < rows; row += 1)
      for (let column = group * 3; column < Math.min(columns, group * 3 + 3); column += 1) {
        const points = boxAt(MARGIN + column * COLUMN_STEP, MARGIN + row * ROW_STEP);
        if (!taken.some((other) => planRoomsOverlap(points, other))) return points;
      }
  return boxAt(MARGIN, MARGIN);
}

const middleOf = (points: PlanPoint[]): PlanPoint => {
  const { minX, maxX, minY, maxY } = planBounds(points);
  return { x: (minX + maxX) / 2, y: (minY + maxY) / 2 };
};

/** The middle of the first wall, where a door leading outside can stand. */
const wallOf = (points: PlanPoint[]) => {
  const start = points[0]!;
  const end = points[1]!;
  return {
    x: (start.x + end.x) / 2,
    y: (start.y + end.y) / 2,
    rotation: (Math.atan2(end.y - start.y, end.x - start.x) * 180) / Math.PI,
  };
};

/** Writes the described home into the saved plan. Everything it does not mention is kept. */
export function applyHomeSetup(plan: HomePlan, setup: HomeSetup): HomePlan {
  const usedFloors = setup.floors.filter(({ id }) =>
    setup.rooms.some(({ floorId }) => floorId === id),
  );
  const floors = [...(usedFloors.length ? usedFloors : setup.floors.slice(0, 1))].sort(
    (left, right) => left.floor - right.floor,
  );
  const savedRooms = new Map(
    plan.levels.flatMap((level) =>
      level.rooms.map((room) => [room.id, { room, floorId: level.id }] as const),
    ),
  );
  const floorOf = new Map(setup.rooms.map(({ id, floorId }) => [id, floorId]));
  const moved = new Set<string>();

  const levels: FloorLayout[] = floors.map(({ id, name, floor }, order) => {
    const saved = plan.levels.find((level) => level.id === id);
    const wanted = setup.rooms.filter(({ floorId }) => floorId === id);
    // Rooms already on this level keep their place; the others go around them.
    const placed: PlanRoom[] = wanted.flatMap(({ id: roomId }) => {
      const entry = savedRooms.get(roomId);
      return entry?.floorId === id ? [entry.room] : [];
    });
    const rooms = wanted.map((room): PlanRoom => {
      const entry = savedRooms.get(room.id);
      if (entry?.floorId === id) return { ...entry.room, name: room.name.trim(), kind: room.kind };
      const next: PlanRoom = {
        ...entry?.room,
        id: room.id,
        name: room.name.trim(),
        kind: room.kind,
        geometry: {
          points: freeRoomPoints(placed),
          color: entry?.room.geometry.color ?? ROOM_COLOR,
        },
      };
      placed.push(next);
      if (entry) moved.add(room.id);
      return next;
    });
    const points = rooms.flatMap(({ geometry }) => geometry.points);
    const reach = (axis: 'x' | 'y', size: number) =>
      Math.min(MAX_SIZE, Math.max(size, ...points.map((point) => point[axis] + MARGIN)));
    return {
      id,
      name: name.trim(),
      floor,
      order,
      width: reach('x', saved?.width ?? FLOOR_WIDTH),
      height: reach('y', saved?.height ?? FLOOR_HEIGHT),
      scaleCmPerUnit: saved?.scaleCmPerUnit ?? null,
      rooms,
      openings: [],
      stairs: [],
      items: plan.levels.flatMap(({ items }) =>
        items.filter(({ roomId }) => floorOf.get(roomId) === id),
      ),
    };
  });
  const levelById = new Map(levels.map((level) => [level.id, level]));
  const roomById = new Map(levels.flatMap(({ rooms }) => rooms.map((room) => [room.id, room])));
  const pointsOf = (roomId: string) => roomById.get(roomId)!.geometry.points;

  const usedIds = new Set(
    plan.levels.flatMap(({ openings, stairs }) => [...openings, ...stairs].map(({ id }) => id)),
  );
  const newId = (prefix: string) => {
    let index = 1;
    while (usedIds.has(`${prefix}-${index}`)) index += 1;
    usedIds.add(`${prefix}-${index}`);
    return `${prefix}-${index}`;
  };

  const wantedLinks = new Map(
    setup.links
      .filter(([first, second]) => first !== second && roomById.has(first) && roomById.has(second))
      .map((link) => [pairKey(...link), link]),
  );
  const drawnLinks = new Set<string>();

  let frontDoor: Opening | undefined;
  let frontDoorStays = false;
  for (const opening of plan.levels.flatMap(({ openings }) => openings)) {
    if (opening.isMainEntrance) {
      frontDoor = opening;
      if (opening.roomIds[0] !== setup.entranceRoomId || moved.has(setup.entranceRoomId)) continue;
      frontDoorStays = true;
    }
    const ownFloors = new Set(opening.roomIds.map((id) => floorOf.get(id)));
    const [floorId] = ownFloors;
    const level = floorId ? levelById.get(floorId) : undefined;
    if (!level || ownFloors.size !== 1) continue;
    if (isRoomPassage(opening)) {
      const key = pairKey(opening.roomIds[0]!, opening.roomIds[1]!);
      if (!wantedLinks.has(key)) continue;
      drawnLinks.add(key);
      // The wall both rooms shared is gone when one of them changed level.
      level.openings.push(
        opening.roomIds.some((id) => moved.has(id)) ? { ...opening, logical: true } : opening,
      );
    } else {
      const roomId = opening.roomIds.find((id) => moved.has(id));
      level.openings.push(roomId ? { ...opening, ...wallOf(pointsOf(roomId)) } : opening);
    }
  }

  for (const stair of plan.levels.flatMap(({ stairs }) => stairs)) {
    const key = pairKey(stair.fromRoomId, stair.toRoomId);
    const fromFloorId = floorOf.get(stair.fromRoomId);
    const toFloorId = floorOf.get(stair.toRoomId);
    if (!wantedLinks.has(key) || !fromFloorId || !toFloorId || fromFloorId === toFloorId) continue;
    drawnLinks.add(key);
    levelById.get(fromFloorId)?.stairs.push({ ...stair, fromFloorId, toFloorId });
  }

  for (const [key, [first, second]] of wantedLinks) {
    if (drawnLinks.has(key)) continue;
    const from = levelById.get(floorOf.get(first)!)!;
    const to = levelById.get(floorOf.get(second)!)!;
    const at = middleOf(pointsOf(first));
    if (from.id === to.id)
      from.openings.push({
        id: newId('link'),
        kind: 'PASSAGE',
        logical: true,
        roomIds: [first, second],
        x: at.x,
        y: at.y,
        width: 90,
        rotation: 0,
      });
    else {
      const [lower, upper] = from.floor <= to.floor ? [first, second] : [second, first];
      const [lowerFloor, upperFloor] = from.floor <= to.floor ? [from, to] : [to, from];
      const start = middleOf(pointsOf(lower));
      lowerFloor.stairs.push({
        id: newId('stair'),
        fromFloorId: lowerFloor.id,
        toFloorId: upperFloor.id,
        fromRoomId: lower,
        toRoomId: upper,
        x: start.x,
        y: start.y,
        width: 100,
        height: 180,
        rotation: 0,
      } satisfies Stair);
    }
  }

  const entranceFloor = levelById.get(floorOf.get(setup.entranceRoomId ?? '') ?? '');
  if (setup.entranceRoomId && entranceFloor && !frontDoorStays)
    entranceFloor.openings.push({
      id: frontDoor?.id ?? newId('entrance'),
      kind: 'DOOR',
      roomIds: [setup.entranceRoomId],
      width: frontDoor?.width ?? 90,
      isMainEntrance: true,
      ...wallOf(pointsOf(setup.entranceRoomId)),
    });

  const openings = new Map(
    levels.flatMap((level) => level.openings.map((item) => [item.id, item] as const)),
  );
  const stairs = new Map(
    levels.flatMap((level) => level.stairs.map((item) => [item.id, item] as const)),
  );
  const placements = plan.placements.flatMap((placement): HomePlan['placements'] => {
    const opening = openings.get(
      placement.targetType === 'OPENING' ? (placement.targetId ?? '') : '',
    );
    // The sensor of the front door follows the front door.
    const roomId =
      opening && !opening.roomIds.includes(placement.roomId)
        ? opening.roomIds[0]!
        : placement.roomId;
    const room = roomById.get(roomId);
    const floorId = floorOf.get(roomId);
    if (!room || !floorId) return placement.kind === 'CAMERA' ? [] : [placement];
    const targetStays =
      placement.targetType === 'OPENING'
        ? Boolean(opening)
        : placement.targetType === 'STAIR'
          ? stairs.has(placement.targetId ?? '')
          : placement.targetType === 'ITEM'
            ? levelById.get(floorId)!.items.some(({ id }) => id === placement.targetId)
            : true;
    const stays = roomId === placement.roomId && !moved.has(roomId);
    return [
      {
        ...placement,
        roomId,
        // A sensor on a stair keeps the level the stair starts from.
        floorId: placement.targetType === 'STAIR' && targetStays ? placement.floorId : floorId,
        ...(targetStays ? {} : { targetType: 'ROOM' as const, targetId: roomId, openingId: null }),
        ...(targetStays && placement.targetType === 'ROOM' ? { targetId: roomId } : {}),
        ...(stays ? {} : middleOf(room.geometry.points)),
      },
    ];
  });
  for (const placement of placements) {
    if (placement.targetType !== 'STAIR') continue;
    const owner = levels.find((level) => level.stairs.some(({ id }) => id === placement.targetId));
    if (owner) placement.floorId = owner.id;
  }

  return { ...plan, levels, placements };
}

/** The same plan, opening on the given step wherever the setup continues. */
export function atHomeSetupStep(plan: HomePlan, step: HomeSetupStep): HomePlan {
  return {
    ...plan,
    setupDraft: { stage: step, requestedRooms: [], tutorialCompleted: false },
  };
}
