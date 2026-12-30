import {
  homePlanSchema,
  isBedOccupancySensorModel,
  type HomePlan,
  type SensorOnboardingCompletion,
} from '@elise/contracts';
import { ConflictException, UnprocessableEntityException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';

type Assignment = {
  homeId: string;
  equipmentId: string;
  standalone: boolean;
  model?: string | null;
  sensors: Array<{ id: string; capability: string }>;
  input: SensorOnboardingCompletion;
  resolve: (
    plan: HomePlan,
    roomId: string,
    target: NonNullable<SensorOnboardingCompletion['target']>,
    capabilities: string[],
  ) => { x: number; y: number };
};

/** Called inside the same transaction as the device update. Revision checks
 * protect against an editor saving over a concurrent installation. */
export async function assignSensorToPlan(tx: Prisma.TransactionClient, assignment: Assignment) {
  const { homeId, equipmentId, standalone, model, sensors, input, resolve } = assignment;
  const record = await tx.homePlan.findUnique({ where: { homeId } });
  if (!record) {
    if (input.target)
      throw new UnprocessableEntityException('Le logement n’a pas encore de pièces.');
    return;
  }
  const plan = homePlanSchema.parse(record.data);
  const sensorIds = new Set(sensors.map(({ id }) => id));
  const belongs = (placement: HomePlan['placements'][number]) =>
    placement.kind === 'SENSOR' &&
    ((placement.equipmentRefKind === 'DEVICE' &&
      !standalone &&
      placement.equipmentId === equipmentId) ||
      (placement.equipmentRefKind !== 'DEVICE' && sensorIds.has(placement.equipmentId)));
  const previous = plan.placements.find(belongs);
  plan.placements = plan.placements.filter((placement) => !belongs(placement));
  if (input.roomId) {
    const floor = plan.levels.find(({ rooms }) => rooms.some(({ id }) => id === input.roomId));
    if (!floor)
      throw new UnprocessableEntityException('La pièce n’existe pas dans le logement enregistré.');
    // The main entrance contact belongs on the entrance door itself: that is what the home
    // coverage looks for, a placement on the whole room would leave the home incomplete.
    const entrance = floor.openings.find(
      ({ isMainEntrance, roomIds }) => isMainEntrance && roomIds.includes(input.roomId!),
    );
    const onEntrance =
      entrance &&
      input.contactRole === 'MAIN_ENTRANCE' &&
      sensors.some(({ capability }) => capability === 'contact');
    const leftEntrance =
      entrance &&
      previous?.targetId === entrance.id &&
      input.contactRole !== undefined &&
      input.contactRole !== 'MAIN_ENTRANCE';
    // A rename/reassignment within the same room must not erase an opening binding.
    // Naming the entrance room itself as the target still means its door.
    const target =
      onEntrance && (!input.target || input.target.type === 'ROOM')
        ? { type: 'OPENING' as const, id: entrance.id }
        : (input.target ??
          (previous?.roomId === input.roomId && previous.targetId && !leftEntrance
            ? { type: previous.targetType, id: previous.targetId }
            : { type: 'ROOM' as const, id: input.roomId }));
    const at = resolve(
      plan,
      input.roomId,
      target,
      sensors.map(({ capability }) => capability),
    );
    plan.placements.push({
      id: previous?.id ?? `placement-sensor-${equipmentId}`,
      kind: 'SENSOR',
      equipmentId,
      equipmentRefKind: standalone ? 'SENSOR_ENTITY' : 'DEVICE',
      roomId: input.roomId,
      floorId: floor.id,
      targetType: target.type,
      targetId: target.id,
      openingId: target.type === 'OPENING' ? target.id : null,
      placementNote:
        input.placementNote === undefined ? previous?.placementNote : input.placementNote,
      capabilityBindings: sensors.map((sensor) => {
        const previousBinding = previous?.capabilityBindings.find(
          ({ sensorId }) => sensorId === sensor.id,
        );
        const canUseContactRole =
          ['contact', 'dry_contact'].includes(sensor.capability) ||
          (sensor.capability === 'occupancy' &&
            input.contactRole === 'BED' &&
            isBedOccupancySensorModel(model));
        const role =
          canUseContactRole && input.contactRole
            ? input.contactRole
            : (previousBinding?.role ??
              (sensor.capability === 'button'
                ? (input.buttonRole ?? 'ASSISTANCE')
                : sensor.capability.toUpperCase()));
        return {
          sensorId: sensor.id,
          capability: sensor.capability,
          role,
          ...(role === 'BED'
            ? {
                bedOccupiedWhen:
                  input.bedOccupiedWhen ??
                  previousBinding?.bedOccupiedWhen ??
                  (sensor.capability === 'occupancy' ? 'OPEN' : 'CLOSED'),
              }
            : {}),
        };
      }),
      ...at,
      rotation: previous?.rotation ?? 0,
    });
  }
  plan.revision = record.revision + 1;
  const result = await tx.homePlan.updateMany({
    where: { id: record.id, revision: record.revision },
    data: { data: plan, revision: plan.revision },
  });
  if (result.count !== 1)
    throw new ConflictException('Le logement a déjà été modifié. Réessayez l’association.');
}
