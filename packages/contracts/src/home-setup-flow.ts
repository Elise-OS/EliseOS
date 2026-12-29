import {
  askedRoomIds,
  homeSetupFromPlan,
  nextRoomToLink,
  settleEntrance,
  uniqueRoomName,
  USUAL_ROOM_KINDS,
  type HomeSetup,
  type HomeSetupStep,
} from './home-setup.js';
import type { HomePlan } from './index.js';
import { retireFurniture } from './retire-furniture.js';

/** The words and the identifiers a new home needs: they belong to the app that asks. */
export interface HomeSetupWords {
  floor: (floor: number) => string;
  roomKind: (kind: string) => string;
  newId: () => string;
}

const emptyUnderstanding: HomePlan['understanding'] = {
  levels: [],
  isolatedRoomIds: [],
  adjacentWithoutPassage: [],
  nearAdjacencyIds: [],
  floorsWithoutStairs: [],
  incompleteStairIds: [],
};

/** A plan saved by any earlier version, with everything this one expects to find. */
export function normalizeHomePlan(source: HomePlan): HomePlan {
  const value = retireFurniture(source);
  return {
    ...value,
    schemaVersion: 4,
    setupDraft: value.setupDraft ?? null,
    levels: (value.levels ?? []).map((level) => ({
      ...level,
      rooms: level.rooms ?? [],
      openings: level.openings ?? [],
      stairs: level.stairs ?? [],
      items: [],
    })),
    placements: (value.placements ?? []).map((placement) => ({
      ...placement,
      targetType: placement.targetType ?? 'ROOM',
      targetId: placement.targetId ?? placement.roomId,
      capabilityBindings: placement.capabilityBindings ?? [],
      equipmentRefKind:
        placement.equipmentRefKind ?? (placement.kind === 'CAMERA' ? 'CAMERA' : undefined),
    })),
    connections: value.connections ?? [],
    adjacencies: value.adjacencies ?? [],
    understanding: { ...emptyUnderstanding, ...(value.understanding ?? {}) },
  };
}

/** A home nobody has described yet: a ground floor, and nothing on it. */
export const emptyHomePlan = (words: Pick<HomeSetupWords, 'floor'>): HomePlan => ({
  schemaVersion: 4,
  revision: 0,
  configured: false,
  setupDraft: { stage: 'ROOMS', requestedRooms: [], tutorialCompleted: false },
  levels: [
    {
      id: 'floor-0',
      name: words.floor(0),
      floor: 0,
      order: 0,
      width: 1_200,
      height: 800,
      scaleCmPerUnit: null,
      rooms: [],
      openings: [],
      stairs: [],
      items: [],
    },
  ],
  placements: [],
  connections: [],
  adjacencies: [],
  understanding: emptyUnderstanding,
});

/** A new home needs its rooms, whoever starts it: the tour, the installation or an empty plan. */
export const shouldRunHomeSetup = ({
  plan,
  installationStatus,
  preview = false,
}: {
  plan: HomePlan;
  installationStatus: string | undefined;
  preview?: boolean;
}): boolean =>
  !plan.configured &&
  (preview ||
    installationStatus === 'DRAFT' ||
    plan.levels.every(({ rooms }) => rooms.length === 0));

/** A home always has a ground floor to put its first room on. */
export const startFloors = (setup: HomeSetup, words: Pick<HomeSetupWords, 'floor'>): HomeSetup =>
  setup.floors.length
    ? setup
    : { ...setup, floors: [{ id: 'floor-0', name: words.floor(0), floor: 0 }] };

/** One more room of that kind on that floor. A second bedroom is « Chambre 2 ». */
export function addSetupRoom(
  setup: HomeSetup,
  room: { kind: string; floorId: string; label?: string | undefined },
  words: Omit<HomeSetupWords, 'floor'>,
): HomeSetup {
  return {
    ...setup,
    rooms: [
      ...setup.rooms,
      {
        id: `room-${words.newId()}`,
        name: uniqueRoomName(setup, room.label ?? words.roomKind(room.kind)),
        kind: room.kind,
        floorId: room.floorId,
      },
    ],
  };
}

/** What the setup starts from: the usual rooms are already chosen, only the rest is to be said. */
export function startHomeSetup(plan: HomePlan, words: HomeSetupWords): HomeSetup {
  const setup = startFloors(homeSetupFromPlan(plan), words);
  const named = {
    ...setup,
    floors: setup.floors.map((item) => ({ ...item, name: words.floor(item.floor) })),
  };
  if (named.rooms.length) return named;
  const ground = named.floors.find(({ floor }) => floor === 0) ?? named.floors[0]!;
  return USUAL_ROOM_KINDS.reduce(
    (current, kind) => addSetupRoom(current, { kind, floorId: ground.id }, words),
    named,
  );
}

export type HomeSetupScreen =
  | { step: 'ROOMS' | 'ENTRANCE' | 'REVIEW' }
  /** `correcting`: opened from the summary, which comes back right after. */
  | { step: 'LINKS'; roomId: string; correcting?: boolean };

/** The room to ask about next, or the summary once every room has been reached. */
export function nextSetupScreen(setup: HomeSetup, asked: readonly string[]): HomeSetupScreen {
  const roomId = nextRoomToLink(setup, asked);
  return roomId ? { step: 'LINKS', roomId } : { step: 'REVIEW' };
}

/** Where the setup opens again: every answer already given is kept. */
export function openingSetupScreen(setup: HomeSetup, step: HomeSetupStep): HomeSetupScreen {
  if (step === 'ROOMS') return { step };
  if (step === 'REVIEW' || step === 'RECOMMENDATIONS') return { step: 'REVIEW' };
  const settled = settleEntrance(setup);
  if (!settled.entranceRoomId && settled.rooms.length > 1) return { step: 'ENTRANCE' };
  return nextSetupScreen(settled, askedRoomIds(settled));
}

/** After the rooms: the front door when nothing tells where it is, else where one can walk. */
export function afterRoomsScreen(setup: HomeSetup): {
  setup: HomeSetup;
  screen: HomeSetupScreen;
  asked: string[];
} {
  const next = settleEntrance(setup);
  if (next.rooms.length === 1)
    return {
      setup: { ...next, entranceRoomId: next.rooms[0]!.id },
      screen: { step: 'REVIEW' },
      asked: [],
    };
  if (!next.entranceRoomId) return { setup: next, screen: { step: 'ENTRANCE' }, asked: [] };
  const asked = askedRoomIds(next);
  return { setup: next, screen: nextSetupScreen(next, asked), asked };
}
