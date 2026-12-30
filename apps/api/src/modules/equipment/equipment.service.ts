import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import {
  capabilitySchema,
  equipmentActionSchema,
  equipmentActionRequestSchema,
  equipmentDiscoverySnapshotSchema,
  homeAssistantInventorySchema,
  homeAssistantStateSchema,
  mappingTransformSchema,
  type Capability,
  type HomeAssistantInventory,
} from '@elise/contracts';
import { Prisma } from '@prisma/client';
import { isDeepStrictEqual } from 'node:util';
import { PrismaService } from '../../platform/prisma.service';
import { rolesFor } from '../auth/access-policy';
import { IngestionService } from '../sensing/ingestion.service';

const ADMIN_ROLES = rolesFor('configuration:manage');
// `light` covers any Home Assistant light (Zigbee strip, bulb or night light) for the night path.
const SENSOR_ENTITY_DOMAINS = new Set(['binary_sensor', 'event', 'sensor', 'switch', 'light']);
const INTERNAL_HOME_ASSISTANT_INTEGRATIONS = new Set([
  'analytics',
  'backup',
  'recorder',
  'sun',
  'systemmonitor',
  'time_date',
  'uptime',
  'version',
]);

/** A first inventory writes every row: a slow box may need far more than the default 5 seconds. */
const INVENTORY_TRANSACTION = { maxWait: 15_000, timeout: 60_000 };

/** Whether the stored row already holds these values (JSON keys may come back in any order). */
function isUnchanged(row: Record<string, unknown>, data: Record<string, unknown>): boolean {
  return Object.entries(data).every(([key, value]) => isDeepStrictEqual(row[key], value));
}

/** A button nobody has pressed yet reads `unknown` in Home Assistant: it is there, just quiet. */
function isReachableState(entityId: string, state: unknown) {
  return state !== 'unavailable' && (state !== 'unknown' || entityId.startsWith('event.'));
}

function isBridgeControlEntity(entity: HomeAssistantInventory['entities'][number]) {
  const normalized = `${entity.entityId} ${entity.name}`.toLowerCase().replaceAll('_', ' ');
  return normalized.includes('permit join');
}

export function sensorInventoryOnly(inventory: HomeAssistantInventory): HomeAssistantInventory {
  const entities = inventory.entities.filter(
    (entity) =>
      SENSOR_ENTITY_DOMAINS.has(entity.domain) &&
      !INTERNAL_HOME_ASSISTANT_INTEGRATIONS.has(entity.integration ?? '') &&
      !isBridgeControlEntity(entity),
  );
  const referencedDeviceIds = new Set(
    entities.flatMap((entity) => (entity.deviceId ? [entity.deviceId] : [])),
  );
  return {
    ...inventory,
    entities,
    devices: inventory.devices.filter((device) => referencedDeviceIds.has(device.deviceId)),
  };
}

export function activeZigbeeInventoryOnly(
  inventory: HomeAssistantInventory,
  joinedIdentifiers: ReadonlySet<string>,
): HomeAssistantInventory {
  const identifier = (value: string) => value.toLowerCase().match(/0x[0-9a-f]{16}/)?.[0];
  const deviceIdentifiers = new Map<string, string>();
  for (const entity of inventory.entities) {
    const ieee = identifier(entity.entityId);
    if (entity.deviceId && ieee) deviceIdentifiers.set(entity.deviceId, ieee);
  }
  const absentDeviceIds = new Set(
    inventory.devices
      .filter((device) => {
        const ieee =
          (device.networkIdentifier && identifier(device.networkIdentifier)) ||
          deviceIdentifiers.get(device.deviceId);
        return ieee && !joinedIdentifiers.has(ieee);
      })
      .map((device) => device.deviceId),
  );
  return {
    ...inventory,
    devices: inventory.devices.filter((device) => !absentDeviceIds.has(device.deviceId)),
    entities: inventory.entities.filter((entity) => {
      if (entity.deviceId && absentDeviceIds.has(entity.deviceId)) return false;
      const ieee = identifier(entity.entityId);
      return !ieee || joinedIdentifiers.has(ieee);
    }),
  };
}

export function markUnjoinedZigbeeInventoryUnavailable(
  inventory: HomeAssistantInventory,
  joinedIdentifiers: ReadonlySet<string>,
): HomeAssistantInventory {
  const identifier = (value: string) => value.toLowerCase().match(/0x[0-9a-f]{16}/)?.[0];
  const joined = new Set([...joinedIdentifiers].map((value) => value.toLowerCase()));
  const deviceIdentifiers = new Map<string, string>();
  for (const device of inventory.devices) {
    const ieee = device.networkIdentifier ? identifier(device.networkIdentifier) : undefined;
    if (ieee) deviceIdentifiers.set(device.deviceId, ieee);
  }
  for (const entity of inventory.entities) {
    if (
      entity.deviceId &&
      entity.protocol === 'zigbee' &&
      ['mqtt', 'zigbee2mqtt'].includes(entity.integration ?? '')
    ) {
      const ieee = identifier(entity.entityId);
      if (ieee && !deviceIdentifiers.has(entity.deviceId))
        deviceIdentifiers.set(entity.deviceId, ieee);
    }
  }

  return {
    ...inventory,
    entities: inventory.entities.map((entity) => {
      const ieee =
        (entity.deviceId ? deviceIdentifiers.get(entity.deviceId) : undefined) ??
        (entity.protocol === 'zigbee' && ['mqtt', 'zigbee2mqtt'].includes(entity.integration ?? '')
          ? identifier(entity.entityId)
          : undefined);
      return ieee && !joined.has(ieee) ? { ...entity, available: false } : entity;
    }),
  };
}

@Injectable()
export class EquipmentService {
  public constructor(
    private readonly prisma: PrismaService,
    private readonly ingestion: IngestionService,
  ) {}

  public async ingestInventory(
    payload: unknown,
    joinedZigbeeIdentifiers?: ReadonlySet<string>,
  ): Promise<void> {
    const received = homeAssistantInventorySchema.parse(payload);
    const fullInventory = joinedZigbeeIdentifiers
      ? markUnjoinedZigbeeInventoryUnavailable(received, joinedZigbeeIdentifiers)
      : received;
    const inventory = sensorInventoryOnly(fullInventory);
    const home = await this.prisma.home.findUnique({
      where: { id: fullInventory.homeId },
      select: { id: true },
    });
    if (!home) return;

    // Rows that did not change are left alone: rewriting everything kept the whole equipment
    // locked for seconds, and an SOS arriving at that moment had to wait.
    await this.prisma.$transaction(async (tx) => {
      const homeId = fullInventory.homeId;
      const generatedAt = new Date(fullInventory.generatedAt);
      const seenEntityIds = inventory.entities.map(({ entityId }) => entityId);
      const allEntityIds = fullInventory.entities.map(({ entityId }) => entityId);
      const connections = this.deviceConnections(fullInventory, inventory);
      const previousDevices = new Map(
        (await tx.device.findMany({ where: { homeId } })).map((device) => [
          device.sourceDeviceId,
          device,
        ]),
      );
      const previousEntities = new Map(
        (await tx.deviceEntity.findMany({ where: { homeId } })).map((entity) => [
          entity.entityId,
          entity,
        ]),
      );
      const previousSensors = new Map(
        (await tx.sensor.findMany({ where: { homeId } })).map((sensor) => [
          sensor.entityId,
          sensor,
        ]),
      );

      const deviceIds = new Map<string, string>();
      for (const source of fullInventory.devices) {
        const connection = connections.get(source.deviceId);
        const networkIdentifier = source.networkIdentifier ?? connection?.zigbeeIdentifier;
        const data = {
          name: source.name,
          networkIdentifier: networkIdentifier?.toLowerCase() ?? null,
          manufacturer: source.manufacturer ?? null,
          model: source.model ?? null,
          ...(connection?.protocol ? { protocol: connection.protocol } : {}),
          ...(connection?.integration ? { integration: connection.integration } : {}),
        };
        const previous = previousDevices.get(source.deviceId);
        const device =
          previous && isUnchanged(previous, data)
            ? previous
            : await tx.device.upsert({
                where: { homeId_sourceDeviceId: { homeId, sourceDeviceId: source.deviceId } },
                update: data,
                create: {
                  ...data,
                  homeId,
                  sourceDeviceId: source.deviceId,
                  lastSeenAt: generatedAt,
                },
              });
        deviceIds.set(source.deviceId, device.id);
      }

      for (const entity of fullInventory.entities) {
        const data = {
          deviceId: entity.deviceId ? (deviceIds.get(entity.deviceId) ?? null) : null,
          name: entity.name,
          domain: entity.domain,
          deviceClass: entity.deviceClass ?? null,
          integration: entity.integration ?? null,
          protocol: entity.protocol ?? null,
          available: entity.available,
          removedAt: null,
        };
        const json = {
          state: entity.state ?? null,
          actions: entity.actions,
          lightFeatures: entity.lightFeatures ?? null,
        };
        const previous = previousEntities.get(entity.entityId);
        if (previous && isUnchanged(previous, { ...data, ...json })) continue;
        const written = {
          ...data,
          state: json.state ?? Prisma.JsonNull,
          actions: json.actions,
          lightFeatures: json.lightFeatures ?? Prisma.JsonNull,
          lastSeenAt: generatedAt,
        };
        await tx.deviceEntity.upsert({
          where: { homeId_entityId: { homeId, entityId: entity.entityId } },
          update: written,
          create: { ...written, homeId, entityId: entity.entityId },
        });
      }

      const availabilityObservedAt = new Date();
      const reachableDeviceIds = new Set<string>();
      for (const entity of inventory.entities) {
        const previous = previousSensors.get(entity.entityId);
        const deviceId = entity.deviceId ? (deviceIds.get(entity.deviceId) ?? null) : null;
        if (entity.available && deviceId) reachableDeviceIds.add(deviceId);
        // What an administrator confirmed by hand is not forgotten at the next inventory.
        const confirmedByHand = previous?.classificationSource === 'USER';
        // A button has nothing to report until it is pressed: showing up is its first sign of
        // life, without which the pairing assistant would wait for a press it never asks for.
        const buttonShowedUp =
          entity.entityId.startsWith('event.') &&
          entity.available &&
          (!previous?.lastSeenAt || previous.removedAt || previous.available === false);
        const data = {
          deviceId,
          sourceName: entity.name,
          domain: entity.domain,
          deviceClass: entity.deviceClass ?? null,
          unit: entity.unit ?? null,
          ...(confirmedByHand
            ? {}
            : {
                capability: entity.capability ?? 'unknown',
                compatibility: entity.compatibility,
                classificationConfidence: entity.capability ? 1 : 0,
                classificationReason: entity.capability
                  ? `Reconnu grâce au type ${entity.deviceClass ?? entity.domain}`
                  : 'Métadonnées insuffisantes : confirmation nécessaire',
              }),
          available: entity.available,
          unavailableSince: entity.available
            ? null
            : previous?.available === false
              ? (previous.unavailableSince ?? availabilityObservedAt)
              : availabilityObservedAt,
          status: !entity.available
            ? ('OFFLINE' as const)
            : previous?.status === 'DEGRADED'
              ? ('DEGRADED' as const)
              : ('ONLINE' as const),
          removedAt: null,
          ...(buttonShowedUp ? { lastSeenAt: generatedAt } : {}),
        };
        if (previous && isUnchanged(previous, data)) continue;
        await tx.sensor.upsert({
          where: { homeId_entityId: { homeId, entityId: entity.entityId } },
          update: data,
          create: {
            ...data,
            homeId,
            entityId: entity.entityId,
            capability: entity.capability ?? 'unknown',
            analysisEnabled: Boolean(entity.capability),
          },
        });
      }

      if (reachableDeviceIds.size > 0)
        await tx.device.updateMany({
          where: {
            id: { in: [...reachableDeviceIds] },
            enabled: true,
            roomId: { not: null },
            placementConfirmedAt: { not: null },
            installationStatus: 'ATTENTION',
          },
          data: { installationStatus: 'OPERATIONAL' },
        });
      if (inventory.full) {
        await tx.sensor.updateMany({
          where: { homeId, entityId: { notIn: seenEntityIds }, removedAt: null },
          data: { available: false, status: 'OFFLINE', removedAt: new Date() },
        });
        await tx.deviceEntity.updateMany({
          where: { homeId, entityId: { notIn: allEntityIds }, removedAt: null },
          data: { available: false, removedAt: new Date() },
        });
      }

      const synchronized = {
        bridgeConnected: true,
        homeAssistantSeenAt: new Date(),
        inventorySeenAt: generatedAt,
        entityCount: fullInventory.entities.length,
        deviceCount: fullInventory.devices.length,
      };
      await tx.equipmentSyncState.upsert({
        where: { homeId },
        update: { ...synchronized, lastError: null },
        create: { ...synchronized, homeId },
      });
      if (deviceIds.size > 0)
        await tx.device.updateMany({
          where: { id: { in: [...deviceIds.values()] } },
          data: { lastSeenAt: generatedAt },
        });
    }, INVENTORY_TRANSACTION);
  }

  /** How each device is reached, from its entities: the last one that says so wins. */
  private deviceConnections(
    fullInventory: HomeAssistantInventory,
    sensorInventory: HomeAssistantInventory,
  ) {
    const connections = new Map<
      string,
      { zigbeeIdentifier?: string; protocol?: string; integration?: string }
    >();
    for (const entity of fullInventory.entities) {
      const zigbeeIdentifier = entity.entityId.toLowerCase().match(/0x[0-9a-f]{16}/)?.[0];
      if (
        entity.deviceId &&
        zigbeeIdentifier &&
        entity.protocol === 'zigbee' &&
        ['mqtt', 'zigbee2mqtt'].includes(entity.integration ?? '')
      )
        connections.set(entity.deviceId, {
          zigbeeIdentifier,
          protocol: 'zigbee',
          integration: 'zigbee2mqtt',
        });
    }
    for (const { deviceId, protocol, integration } of sensorInventory.entities) {
      if (!deviceId || (!protocol && !integration)) continue;
      connections.set(deviceId, {
        ...connections.get(deviceId),
        ...(protocol ? { protocol } : {}),
        ...(integration ? { integration } : {}),
      });
    }
    return connections;
  }

  public async ingestMappedState(payload: unknown): Promise<void> {
    const state = homeAssistantStateSchema.parse(payload);
    await this.prisma.deviceEntity.updateMany({
      where: { homeId: state.homeId, entityId: state.entityId, removedAt: null },
      data: {
        state: state.state ?? Prisma.JsonNull,
        available: isReachableState(state.entityId, state.state),
        lastSeenAt: new Date(state.occurredAt),
      },
    });
    const sensor = await this.prisma.sensor.findUnique({
      where: { homeId_entityId: { homeId: state.homeId, entityId: state.entityId } },
      include: { mapping: true, device: true },
    });
    if (!sensor || sensor.removedAt) return;
    const available = isReachableState(state.entityId, state.state);
    const observedAt = new Date(state.occurredAt);
    await this.prisma.sensor.updateMany({
      where: { homeId: state.homeId, entityId: state.entityId, removedAt: null },
      data: {
        available,
        unavailableSince: available
          ? null
          : sensor.available === false
            ? (sensor.unavailableSince ?? observedAt)
            : observedAt,
        status: available ? 'ONLINE' : 'OFFLINE',
        ...(available ? { lastSeenAt: observedAt } : {}),
      },
    });
    if (!available || !sensor.mapping?.enabled) return;
    const transformed = this.transform(
      sensor.mapping.capability as Capability,
      sensor.mapping.transform,
      state.state,
    );
    if (!transformed) return;
    await this.ingestion.ingest({
      schemaVersion: '1.0',
      eventId: state.eventId,
      occurredAt: state.occurredAt,
      receivedAt: new Date().toISOString(),
      homeId: state.homeId,
      source: {
        platform: 'home-assistant',
        entityId: state.entityId,
        deviceId: sensor.device?.sourceDeviceId,
        name: sensor.sourceName,
        manufacturer: sensor.device?.manufacturer,
        model: sensor.device?.model,
      },
      capability: sensor.mapping.capability,
      quality: state.state === 'unknown' || state.state === 'unavailable' ? 'degraded' : 'good',
      payload: transformed,
    });
  }

  public async ingestDiscoverySnapshot(payload: unknown): Promise<void> {
    const snapshot = equipmentDiscoverySnapshotSchema.parse(payload);
    const home = await this.prisma.home.findUnique({
      where: { id: snapshot.homeId },
      select: { id: true },
    });
    if (!home) return;
    const seen: string[] = [];
    await this.prisma.$transaction(async (tx) => {
      for (const discovery of snapshot.discoveries) {
        seen.push(discovery.discoveryKey);
        const existing = await tx.equipmentDiscovery.findUnique({
          where: {
            homeId_discoveryKey: {
              homeId: snapshot.homeId,
              discoveryKey: discovery.discoveryKey,
            },
          },
          select: { status: true },
        });
        await tx.equipmentDiscovery.upsert({
          where: {
            homeId_discoveryKey: {
              homeId: snapshot.homeId,
              discoveryKey: discovery.discoveryKey,
            },
          },
          update: {
            flowId: discovery.flowId,
            handler: discovery.handler,
            source: discovery.source,
            title: discovery.title,
            step: JSON.parse(JSON.stringify(discovery.step)) as Prisma.InputJsonValue,
            status: existing?.status === 'IGNORED' ? 'IGNORED' : 'DISCOVERED',
            lastError: null,
            lastSeenAt: new Date(snapshot.generatedAt),
          },
          create: {
            homeId: snapshot.homeId,
            discoveryKey: discovery.discoveryKey,
            flowId: discovery.flowId,
            handler: discovery.handler,
            source: discovery.source,
            title: discovery.title,
            step: JSON.parse(JSON.stringify(discovery.step)) as Prisma.InputJsonValue,
            lastSeenAt: new Date(snapshot.generatedAt),
          },
        });
      }
      if (snapshot.full) {
        await tx.equipmentDiscovery.updateMany({
          where: {
            homeId: snapshot.homeId,
            discoveryKey: { notIn: seen },
            status: { in: ['DISCOVERED', 'CONFIGURING'] },
          },
          data: { status: 'EXPIRED', flowId: null },
        });
      }
    });
  }

  public async items(userId: string) {
    const home = await this.homeFor(userId);
    const [devices, standalone, discoveries] = await Promise.all([
      this.prisma.device.findMany({
        where: { homeId: home.id },
        include: {
          room: true,
          entities: { where: { removedAt: null }, orderBy: { name: 'asc' } },
          sensors: { where: { removedAt: null }, select: { id: true } },
        },
        orderBy: { name: 'asc' },
      }),
      this.prisma.deviceEntity.findMany({
        where: { homeId: home.id, deviceId: null, removedAt: null },
        orderBy: { name: 'asc' },
      }),
      this.prisma.equipmentDiscovery.findMany({
        where: { homeId: home.id, status: { in: ['DISCOVERED', 'CONFIGURING', 'FAILED'] } },
        orderBy: { lastSeenAt: 'desc' },
      }),
    ]);
    const configured = devices
      .filter((device) => device.entities.length > 0 || device.sensors.length > 0)
      .map((device) => ({
        source: 'configured' as const,
        id: device.id,
        name: device.displayName ?? device.name,
        manufacturer: device.manufacturer,
        model: device.model,
        protocol: device.protocol ?? device.entities[0]?.protocol ?? null,
        integration: device.integration ?? device.entities[0]?.integration ?? null,
        room: device.room,
        status: this.equipmentStatus(device.entities, device.sensors.length > 0),
        entities: device.entities.map((entity) => this.entityView(entity)),
      }));
    const standaloneItems = standalone.map((entity) => ({
      source: 'configured' as const,
      id: `entity:${entity.id}`,
      name: entity.name,
      manufacturer: null,
      model: null,
      protocol: entity.protocol,
      integration: entity.integration,
      room: null,
      status: this.equipmentStatus([entity], false),
      entities: [this.entityView(entity)],
    }));
    const pending = discoveries.map((discovery) => ({
      source: 'discovered' as const,
      id: discovery.id,
      name: discovery.title,
      integration: discovery.handler,
      protocol: this.discoveryProtocol(discovery.handler, discovery.source),
      status: discovery.status,
      step: discovery.step,
      error: discovery.lastError,
    }));
    return [...pending, ...configured, ...standaloneItems];
  }

  public async discovery(userId: string, id: string) {
    const home = await this.homeFor(userId, true);
    const discovery = await this.prisma.equipmentDiscovery.findFirst({
      where: { id, homeId: home.id },
    });
    if (!discovery) throw new NotFoundException('Appareil découvert introuvable.');
    return discovery;
  }

  public async prepareDiscoveryCommand(userId: string, id: string, action: 'advance' | 'ignore') {
    const discovery = await this.discovery(userId, id);
    if (!discovery.flowId)
      throw new NotFoundException('Cette proposition a expiré. Relancez la recherche.');
    await this.prisma.equipmentDiscovery.update({
      where: { id },
      data: { status: action === 'ignore' ? 'IGNORED' : 'CONFIGURING', lastError: null },
    });
    return { flowId: discovery.flowId, title: discovery.title };
  }

  public async recordDiscoveryResult(id: string, result: Record<string, unknown>) {
    const status =
      result.status === 'completed'
        ? 'COMPLETED'
        : result.status === 'ignored'
          ? 'IGNORED'
          : 'CONFIGURING';
    return this.prisma.equipmentDiscovery.update({
      where: { id },
      data: {
        status,
        ...(result.step ? { step: result.step } : {}),
        lastError: typeof result.error === 'string' ? result.error : null,
      },
    });
  }

  public async prepareAction(userId: string, body: unknown) {
    const input = equipmentActionRequestSchema.parse(body);
    const home = await this.homeFor(userId, true);
    const entity = await this.prisma.deviceEntity.findFirst({
      where: { homeId: home.id, entityId: input.entityId, removedAt: null, available: true },
    });
    if (!entity) throw new NotFoundException('Entité Home Assistant indisponible.');
    const actions = equipmentActionSchema.array().safeParse(entity.actions);
    const action = actions.success
      ? actions.data.find((candidate) => candidate.id === input.actionId)
      : null;
    if (!action) {
      throw new ForbiddenException('Cette action n’est pas autorisée pour cet appareil.');
    }
    const data = Object.fromEntries(
      Object.entries(input.data).filter(([key]) => action.fields.includes(key)),
    );
    return {
      domain: action.domain,
      service: action.service,
      target: { entity_id: entity.entityId },
      data,
    };
  }

  public async status(userId: string) {
    const home = await this.homeFor(userId);
    const state = await this.prisma.equipmentSyncState.findUnique({ where: { homeId: home.id } });
    return {
      homeAssistant: {
        connected: state?.bridgeConnected ?? false,
        lastSeenAt: state?.homeAssistantSeenAt ?? null,
      },
      inventory: {
        lastSyncAt: state?.inventorySeenAt ?? null,
        lastRequestedAt: state?.lastSyncRequestedAt ?? null,
        entities: state?.entityCount ?? 0,
        devices: state?.deviceCount ?? 0,
      },
      pairing: {
        active: Boolean(
          state?.pairingActive && state.pairingExpiresAt && state.pairingExpiresAt > new Date(),
        ),
        expiresAt: state?.pairingExpiresAt ?? null,
      },
      lastError: state?.lastError ?? null,
    };
  }

  public async candidates(userId: string) {
    const home = await this.homeFor(userId);
    return this.prisma.sensor.findMany({
      where: { homeId: home.id, removedAt: null },
      orderBy: [{ available: 'desc' }, { sourceName: 'asc' }, { entityId: 'asc' }],
      include: { mapping: true, device: true, room: true },
    });
  }

  public async updateMapping(userId: string, entityId: string, body: unknown) {
    const parsed = {
      capability: capabilitySchema.parse((body as Record<string, unknown>)?.capability),
      transform: mappingTransformSchema.parse((body as Record<string, unknown>)?.transform),
      enabled: (body as Record<string, unknown>)?.enabled !== false,
    };
    const home = await this.homeFor(userId, true);
    const sensor = await this.prisma.sensor.findUnique({
      where: { homeId_entityId: { homeId: home.id, entityId } },
    });
    if (!sensor) throw new NotFoundException('Entité Home Assistant introuvable.');
    const mapping = await this.prisma.sensorMapping.upsert({
      where: { sensorId: sensor.id },
      update: parsed,
      create: { sensorId: sensor.id, ...parsed },
    });
    await this.prisma.sensor.update({
      where: { id: sensor.id },
      data: {
        capability: parsed.capability,
        compatibility: 'PARTIAL',
        analysisEnabled: parsed.enabled,
        classificationSource: 'USER',
        classificationConfidence: 1,
        classificationReason: 'Type confirmé par un administrateur',
        classificationConfirmedAt: new Date(),
      },
    });
    return mapping;
  }

  public async markSyncRequested(userId: string): Promise<string> {
    const home = await this.homeFor(userId, true);
    await this.prisma.equipmentSyncState.upsert({
      where: { homeId: home.id },
      update: { lastSyncRequestedAt: new Date() },
      create: { homeId: home.id, lastSyncRequestedAt: new Date() },
    });
    return home.id;
  }

  public async setPairing(
    userId: string,
    active: boolean,
    durationSeconds = 180,
  ): Promise<{ homeId: string; expiresAt: Date | null }> {
    const home = await this.homeFor(userId, true);
    const expiresAt = active
      ? new Date(Date.now() + Math.min(Math.max(durationSeconds, 60), 254) * 1_000)
      : null;
    await this.prisma.equipmentSyncState.upsert({
      where: { homeId: home.id },
      update: { pairingActive: active, pairingExpiresAt: expiresAt },
      create: { homeId: home.id, pairingActive: active, pairingExpiresAt: expiresAt },
    });
    return { homeId: home.id, expiresAt };
  }

  public async bridgeStatus(payload: unknown): Promise<void> {
    const status = payload as { status?: string; homeId?: string };
    const home = status.homeId
      ? await this.prisma.home.findUnique({ where: { id: status.homeId }, select: { id: true } })
      : await this.prisma.home.findFirst({ orderBy: { createdAt: 'asc' }, select: { id: true } });
    if (!home) return;
    await this.prisma.$transaction(async (tx) => {
      await tx.equipmentSyncState.upsert({
        where: { homeId: home.id },
        update: { bridgeConnected: status.status === 'online', homeAssistantSeenAt: new Date() },
        create: {
          homeId: home.id,
          bridgeConnected: status.status === 'online',
          homeAssistantSeenAt: new Date(),
        },
      });
      if (status.status !== 'online') {
        await tx.$executeRaw`
          UPDATE "Sensor"
          SET available = false,
              status = 'OFFLINE',
              "unavailableSince" = COALESCE("unavailableSince", NOW()),
              "updatedAt" = NOW()
          WHERE "homeId" = ${home.id} AND "removedAt" IS NULL
        `;
      }
    });
  }

  public async markZigbeeDeviceOffline(networkIdentifier: string): Promise<void> {
    const normalizedIdentifier = networkIdentifier.toLowerCase();
    await this.prisma.$transaction(async (tx) => {
      const devices = await tx.device.findMany({
        where: {
          OR: [
            {
              protocol: 'zigbee',
              integration: { in: ['zigbee2mqtt', 'mqtt'] },
              networkIdentifier: { equals: normalizedIdentifier, mode: 'insensitive' },
            },
            {
              protocol: 'zigbee',
              integration: { in: ['zigbee2mqtt', 'mqtt'] },
              sensors: {
                some: {
                  entityId: { contains: normalizedIdentifier, mode: 'insensitive' },
                  removedAt: null,
                },
              },
            },
          ],
        },
        select: { id: true },
      });
      const deviceIds = devices.map((device) => device.id);
      if (deviceIds.length === 0) return;
      await tx.device.updateMany({
        where: { id: { in: deviceIds } },
        data: {
          networkIdentifier: normalizedIdentifier,
          protocol: 'zigbee',
          integration: 'zigbee2mqtt',
        },
      });
      await tx.$executeRaw`
        UPDATE "Sensor"
        SET available = false,
            status = 'OFFLINE',
            "unavailableSince" = COALESCE("unavailableSince", NOW()),
            "updatedAt" = NOW()
        WHERE "deviceId" IN (${Prisma.join(deviceIds)}) AND "removedAt" IS NULL
      `;
    });
  }

  public async reconcileZigbeeDevices(joinedIdentifiers: string[]): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const joined = new Set(joinedIdentifiers.map((identifier) => identifier.toLowerCase()));
      const zigbeeDevices = await tx.device.findMany({
        where: {
          protocol: 'zigbee',
          integration: { in: ['zigbee2mqtt', 'mqtt'] },
          networkIdentifier: { not: null },
        },
        select: { id: true, networkIdentifier: true },
      });
      const missingDeviceIds = zigbeeDevices
        .filter(({ networkIdentifier }) => !joined.has(networkIdentifier!.toLowerCase()))
        .map(({ id }) => id);
      if (missingDeviceIds.length === 0) return;
      await tx.$executeRaw`
        UPDATE "Sensor" AS sensor
        SET available = false,
            status = 'OFFLINE',
            "unavailableSince" = COALESCE(sensor."unavailableSince", NOW()),
            "updatedAt" = NOW()
        FROM "Device" AS device
        WHERE sensor."deviceId" = device.id
          AND sensor."removedAt" IS NULL
          AND device.id IN (${Prisma.join(missingDeviceIds)})
      `;
    });
  }

  private transform(
    capability: Capability,
    transform: string,
    state: string | number | boolean | null,
  ) {
    if (state === null || state === 'unknown' || state === 'unavailable') return null;
    if (transform === 'NUMERIC') {
      const value = Number(state);
      return Number.isFinite(value) ? { value } : null;
    }
    if (transform === 'EVENT_ACTION') return { action: String(state) };
    const normalized = String(state).toLowerCase();
    const positive = ['on', 'open', 'contact_open', 'true', '1', 'active', 'detected'].includes(
      normalized,
    );
    if (transform === 'OPEN_CLOSED' || capability === 'contact') return { open: positive };
    return { active: positive };
  }

  private entityView(entity: {
    id: string;
    entityId: string;
    name: string;
    domain: string;
    deviceClass: string | null;
    available: boolean;
    state: Prisma.JsonValue | null;
    actions: Prisma.JsonValue;
  }) {
    return {
      id: entity.id,
      entityId: entity.entityId,
      name: entity.name,
      domain: entity.domain,
      deviceClass: entity.deviceClass,
      available: entity.available,
      state: entity.state,
      actions: Array.isArray(entity.actions) ? entity.actions : [],
    };
  }

  private equipmentStatus(
    entities: Array<{ available: boolean; actions: Prisma.JsonValue }>,
    hasSensor: boolean,
  ): 'OPERATIONAL' | 'OFFLINE' | 'ATTENTION' | 'UNSUPPORTED' {
    if (entities.length > 0 && entities.every(({ available }) => !available)) return 'OFFLINE';
    if (!hasSensor && !entities.some(({ actions }) => Array.isArray(actions) && actions.length > 0))
      return 'UNSUPPORTED';
    return entities.some(({ available }) => available) || hasSensor ? 'OPERATIONAL' : 'ATTENTION';
  }

  private discoveryProtocol(handler: string, source: string) {
    if (handler === 'matter') return 'matter';
    if (handler === 'zha') return 'zigbee';
    if (['bluetooth', 'bthome'].includes(handler) || source === 'bluetooth') return 'bluetooth';
    return 'wifi';
  }

  private async homeFor(userId: string, admin = false) {
    const home = await this.prisma.home.findFirst({
      where: {
        organization: {
          memberships: {
            some: {
              userId,
              disabledAt: null,
              ...(admin ? { systemRole: { in: ADMIN_ROLES } } : {}),
            },
          },
        },
      },
      select: { id: true },
    });
    if (!home) throw new ForbiddenException('Accès au domicile refusé.');
    return home;
  }
}
