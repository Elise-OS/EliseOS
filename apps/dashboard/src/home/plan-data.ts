import {
  addSetupRoom,
  emptyHomePlan,
  type EquipmentCoverage,
  type HomePlan,
  type HomeSetup,
  type HomeSetupWords,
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

/** What the shared setup needs from this app: its words, and a way to name new rooms. */
export const homeSetupWords: HomeSetupWords = {
  floor: floorLabel,
  roomKind: roomKindLabel,
  newId: createId,
};

/** The home of the guided tour: it starts empty and is never saved. */
export const previewSetupPlan = (): HomePlan => emptyHomePlan(homeSetupWords);

export const addKind = (setup: HomeSetup, kind: string, floorId: string, label?: string) =>
  addSetupRoom(setup, { kind, floorId, label }, homeSetupWords);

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
