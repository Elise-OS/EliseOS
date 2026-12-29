import {
  homeSetupFromPlan,
  retireFurniture,
  uniqueRoomName,
  USUAL_ROOM_KINDS,
  type EquipmentCoverage,
  type HomePlan,
  type HomeSetup,
  type SensorDevice,
} from '@elise/contracts';
import { createId } from '../lib/createId';
import { floorLabel, roomKindLabel } from './home-text';

export const emptyCoverage: EquipmentCoverage = {
  recommendations: [],
  profiles: [],
  summary: {
    main: [],
    optional: [],
    totals: { required: 0, covered: 0, toAdd: 0, optional: 0 },
    warnings: [],
  },
};

const emptyUnderstanding: HomePlan['understanding'] = {
  levels: [],
  isolatedRoomIds: [],
  adjacentWithoutPassage: [],
  nearAdjacencyIds: [],
  floorsWithoutStairs: [],
  incompleteStairIds: [],
};

/** A plan saved by any earlier version, with everything this one expects to find. */
export function normalizePlan(source: HomePlan): HomePlan {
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

/** The home of the guided tour: it starts empty and is never saved. */
export const previewSetupPlan = (): HomePlan => ({
  schemaVersion: 4,
  revision: 0,
  configured: false,
  setupDraft: { stage: 'ROOMS', requestedRooms: [], tutorialCompleted: false },
  levels: [
    {
      id: 'floor-0',
      name: floorLabel(0),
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
  preview,
}: {
  plan: HomePlan;
  installationStatus: string | undefined;
  preview: boolean;
}) =>
  !plan.configured &&
  (preview ||
    installationStatus === 'DRAFT' ||
    plan.levels.every(({ rooms }) => rooms.length === 0));

/** A home always has a ground floor to put its first room on. */
export const startFloors = (setup: HomeSetup): HomeSetup =>
  setup.floors.length
    ? setup
    : { ...setup, floors: [{ id: 'floor-0', name: floorLabel(0), floor: 0 }] };

/** What the setup starts from: the usual rooms are already chosen, only the rest is to be said. */
export function startHomeSetup(plan: HomePlan): HomeSetup {
  const setup = startFloors(homeSetupFromPlan(plan));
  const named = {
    ...setup,
    floors: setup.floors.map((item) => ({ ...item, name: floorLabel(item.floor) })),
  };
  if (named.rooms.length) return named;
  const ground = named.floors.find(({ floor }) => floor === 0) ?? named.floors[0]!;
  return USUAL_ROOM_KINDS.reduce((current, kind) => addKind(current, kind, ground.id), named);
}

export function addKind(
  setup: HomeSetup,
  kind: string,
  floorId: string,
  label = roomKindLabel(kind),
): HomeSetup {
  return {
    ...setup,
    rooms: [
      ...setup.rooms,
      { id: `room-${createId()}`, name: uniqueRoomName(setup, label), kind, floorId },
    ],
  };
}

/** Sensors were once placed one measure at a time: a device is now placed as a whole. */
export function migratePlanDevices(plan: HomePlan, devices: SensorDevice[]): HomePlan {
  const deviceOf = new Map(
    devices.flatMap((device) =>
      device.capabilities.map(({ sensorId }) => [sensorId, device] as const),
    ),
  );
  const placements = plan.placements.map((placement): HomePlan['placements'][number] => {
    if (placement.kind !== 'SENSOR' || placement.equipmentRefKind) return placement;
    const device = deviceOf.get(placement.equipmentId);
    if (!device) return { ...placement, equipmentRefKind: 'SENSOR_ENTITY' };
    return {
      ...placement,
      equipmentId: device.id,
      equipmentRefKind: 'DEVICE',
      capabilityBindings: device.capabilities.map(({ sensorId, capability }) => ({
        sensorId,
        capability,
        role: capability === 'button' ? 'UNASSIGNED' : capability.toUpperCase(),
      })),
    };
  });
  return {
    ...plan,
    placements: placements.filter(
      (placement, index) =>
        placement.equipmentRefKind !== 'DEVICE' ||
        placements.findIndex(
          (other) =>
            other.equipmentRefKind === 'DEVICE' && other.equipmentId === placement.equipmentId,
        ) === index,
    ),
  };
}
