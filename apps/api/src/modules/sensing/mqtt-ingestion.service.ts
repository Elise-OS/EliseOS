import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { MQTT_TOPICS } from '@elise/contracts';
import { connectEliseMqtt } from '@elise/mqtt';
import type { MqttClient } from 'mqtt';
import { randomUUID } from 'node:crypto';
import { setTimeout as wait } from 'node:timers/promises';
import { isTemporaryFailure } from '../../platform/database-errors';
import { IngestionService } from './ingestion.service';
import { EquipmentService } from '../equipment/equipment.service';

/** About a minute in all: the time PostgreSQL needs to restart, even after a power cut. */
const DATABASE_RETRY_DELAYS_MS = [500, 1_000, 2_000, 5_000, 10_000, 15_000, 30_000];

@Injectable()
export class MqttIngestionService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(MqttIngestionService.name);
  private client?: MqttClient;
  private zigbee = {
    online: false,
    pairingOpen: false,
    updatedAt: null as Date | null,
    pairingResponseAt: null as Date | null,
    pairingError: null as string | null,
  };
  private zigbeeInventoryReceived = false;
  private readonly joinedZigbeeDevices = new Set<string>();
  private readonly zigbeePairingJoins = new Map<string, Date>();
  private zigbeePairingUntil = 0;
  private readonly zigbeeInterviewFailures = new Map<string, Date>();
  private readonly zigbeeInterviewSuccesses = new Map<string, { at: Date; supported: boolean }>();
  /** Devices Zigbee2MQTT already knew, that showed up again during a search. */
  private readonly zigbeePairingAnnounces = new Map<string, Date>();
  private eventIngestion = Promise.resolve();
  private waitingInventory: { payload: unknown } | null = null;
  private storingInventory = false;
  private stopping = false;
  private rejoinedDeviceInventoryTimer: NodeJS.Timeout | undefined;
  private readonly pendingDiscoveryCommands = new Map<
    string,
    {
      resolve: (value: Record<string, unknown>) => void;
      reject: (error: Error) => void;
      timer: NodeJS.Timeout;
    }
  >();
  private readonly pendingZigbeeRemovals = new Map<
    string,
    { resolve: () => void; reject: (error: Error) => void; timer: NodeJS.Timeout }
  >();

  public constructor(
    private readonly ingestion: IngestionService,
    private readonly equipment: EquipmentService,
  ) {}

  public onModuleInit(): void {
    if (process.env.MQTT_DISABLED === 'true') return;
    const username = process.env.MQTT_USERNAME;
    const password = process.env.MQTT_PASSWORD;
    this.client = connectEliseMqtt({
      url: process.env.MQTT_URL ?? 'mqtt://localhost:1883',
      clientId: 'elise-core',
      ...(username ? { username } : {}),
      ...(password ? { password } : {}),
    });
    this.client.on('connect', () =>
      this.client?.subscribe(
        [
          MQTT_TOPICS.events,
          MQTT_TOPICS.entityStates,
          MQTT_TOPICS.inventory,
          MQTT_TOPICS.bridgeStatus,
          'zigbee2mqtt/bridge/state',
          'zigbee2mqtt/bridge/devices',
          'zigbee2mqtt/bridge/event',
          'zigbee2mqtt/bridge/response/permit_join',
          'zigbee2mqtt/bridge/response/device/remove',
          'elise/v1/discovery',
          'elise/v1/discovery/results/#',
        ],
        { qos: 1 },
      ),
    );
    this.client.on('message', (topic: string, payload: Buffer) => {
      let parsed: unknown;
      try {
        parsed = JSON.parse(payload.toString());
      } catch (error) {
        this.logger.warn(`Invalid MQTT JSON on ${topic}: ${String(error)}`);
        return;
      }
      if (topic === 'zigbee2mqtt/bridge/state') {
        const state = parsed as { state?: string };
        const wasOnline = this.zigbee.online;
        this.zigbee.online = state.state === 'online';
        this.zigbee.updatedAt = new Date();
        if (!this.zigbee.online) {
          void this.equipment
            .reconcileZigbeeDevices([])
            .catch((error: unknown) =>
              this.logger.error('Unable to mark Zigbee devices offline', error),
            );
        } else if (!wasOnline) {
          // Zigbee2MQTT always restarts with joining closed: reopen a search still in progress.
          const remainingSeconds = Math.floor((this.zigbeePairingUntil - Date.now()) / 1_000);
          if (remainingSeconds >= 10) this.setZigbeePairing(true, remainingSeconds);
          if (this.rejoinedDeviceInventoryTimer) clearTimeout(this.rejoinedDeviceInventoryTimer);
          this.rejoinedDeviceInventoryTimer = setTimeout(() => {
            this.rejoinedDeviceInventoryTimer = undefined;
            this.requestInventory('');
          }, 3_000);
        }
        return;
      }
      if (topic === 'elise/v1/discovery') {
        void this.equipment
          .ingestDiscoverySnapshot(parsed)
          .catch((error: unknown) =>
            this.logger.error('Unable to ingest Home Assistant discoveries', error),
          );
        return;
      }
      if (topic.startsWith('elise/v1/discovery/results/')) {
        const response = parsed as Record<string, unknown>;
        const commandId = typeof response.commandId === 'string' ? response.commandId : '';
        const pending = this.pendingDiscoveryCommands.get(commandId);
        if (pending) {
          clearTimeout(pending.timer);
          this.pendingDiscoveryCommands.delete(commandId);
          if (response.status === 'rejected') {
            pending.reject(
              new Error(
                typeof response.error === 'string' ? response.error : 'Configuration refusée.',
              ),
            );
          } else pending.resolve(response);
        }
        return;
      }
      if (topic === 'zigbee2mqtt/bridge/devices') {
        const devices = Array.isArray(parsed)
          ? (parsed as Array<{ ieee_address?: unknown; type?: unknown }>)
          : [];
        this.joinedZigbeeDevices.clear();
        for (const device of devices) {
          if (device.type === 'Coordinator' || typeof device.ieee_address !== 'string') continue;
          this.joinedZigbeeDevices.add(device.ieee_address.toLowerCase());
        }
        this.zigbeeInventoryReceived = true;
        void this.equipment
          .reconcileZigbeeDevices([...this.joinedZigbeeDevices])
          .catch((error: unknown) =>
            this.logger.error('Unable to reconcile Zigbee inventory', error),
          );
        return;
      }
      if (topic === 'zigbee2mqtt/bridge/event') {
        const event = parsed as {
          type?: unknown;
          data?: { ieee_address?: unknown; status?: unknown; supported?: unknown };
        };
        const searching = this.zigbeePairingUntil > Date.now();
        if (event.type === 'device_joined' && typeof event.data?.ieee_address === 'string') {
          const identifier = event.data.ieee_address.toLowerCase();
          this.zigbeePairingJoins.set(identifier, new Date());
          this.zigbeeInterviewFailures.delete(identifier);
          this.zigbeeInterviewSuccesses.delete(identifier);
        } else if (
          event.type === 'device_interview' &&
          event.data?.status === 'started' &&
          typeof event.data.ieee_address === 'string'
        ) {
          // A device left half-paired by an earlier attempt is interviewed again without a new
          // "device_joined": for the search in progress, it has just joined.
          const identifier = event.data.ieee_address.toLowerCase();
          if (searching && !this.zigbeePairingJoins.has(identifier))
            this.zigbeePairingJoins.set(identifier, new Date());
          this.zigbeeInterviewFailures.delete(identifier);
          this.zigbeeInterviewSuccesses.delete(identifier);
        } else if (
          event.type === 'device_interview' &&
          event.data?.status === 'failed' &&
          typeof event.data.ieee_address === 'string'
        ) {
          this.zigbeeInterviewFailures.set(event.data.ieee_address.toLowerCase(), new Date());
        } else if (
          event.type === 'device_interview' &&
          event.data?.status === 'successful' &&
          typeof event.data.ieee_address === 'string'
        ) {
          const identifier = event.data.ieee_address.toLowerCase();
          this.zigbeeInterviewFailures.delete(identifier);
          this.zigbeeInterviewSuccesses.set(identifier, {
            at: new Date(),
            supported: event.data.supported !== false,
          });
        } else if (event.type === 'device_leave' && typeof event.data?.ieee_address === 'string') {
          this.joinedZigbeeDevices.delete(event.data.ieee_address.toLowerCase());
          void this.equipment
            .markZigbeeDeviceOffline(event.data.ieee_address)
            .catch((error: unknown) =>
              this.logger.error('Unable to mark departed Zigbee device offline', error),
            );
        } else if (
          event.type === 'device_announce' &&
          typeof event.data?.ieee_address === 'string'
        ) {
          if (searching)
            this.zigbeePairingAnnounces.set(event.data.ieee_address.toLowerCase(), new Date());
          // A steady occupancy value may not emit a new HA state_changed event after rejoin.
          // Refresh the current HA inventory so its availability is restored.
          if (this.rejoinedDeviceInventoryTimer) clearTimeout(this.rejoinedDeviceInventoryTimer);
          this.rejoinedDeviceInventoryTimer = setTimeout(() => {
            this.rejoinedDeviceInventoryTimer = undefined;
            this.requestInventory('');
          }, 3_000);
        }
        return;
      }
      if (topic === 'zigbee2mqtt/bridge/response/permit_join') {
        const response = parsed as {
          status?: string;
          error?: string;
          data?: { time?: number | null };
        };
        this.zigbee.pairingResponseAt = new Date();
        this.zigbee.pairingError =
          response.status === 'error'
            ? (response.error ?? 'Le réseau Zigbee a refusé la demande.')
            : null;
        this.zigbee.pairingOpen =
          response.status === 'ok' &&
          typeof response.data?.time === 'number' &&
          response.data.time > 0;
        return;
      }
      if (topic === 'zigbee2mqtt/bridge/response/device/remove') {
        const response = parsed as { transaction?: unknown; status?: unknown; error?: unknown };
        const transaction = typeof response.transaction === 'string' ? response.transaction : '';
        const pending = this.pendingZigbeeRemovals.get(transaction);
        if (pending) {
          clearTimeout(pending.timer);
          this.pendingZigbeeRemovals.delete(transaction);
          if (response.status === 'ok') pending.resolve();
          else
            pending.reject(
              new Error(
                typeof response.error === 'string'
                  ? response.error
                  : 'Zigbee2MQTT a refusé le désappairage.',
              ),
            );
        }
        return;
      }
      if (
        this.zigbeeInventoryReceived &&
        (topic === MQTT_TOPICS.events || topic === MQTT_TOPICS.entityStates)
      ) {
        const message = parsed as {
          entityId?: unknown;
          source?: { entityId?: unknown };
        };
        const entityId =
          typeof message.source?.entityId === 'string'
            ? message.source.entityId
            : typeof message.entityId === 'string'
              ? message.entityId
              : '';
        const zigbeeIdentifier = entityId.toLowerCase().match(/0x[0-9a-f]{16}/)?.[0];
        if (zigbeeIdentifier && !this.joinedZigbeeDevices.has(zigbeeIdentifier)) {
          void this.equipment
            .markZigbeeDeviceOffline(zigbeeIdentifier)
            .catch((error: unknown) =>
              this.logger.error('Unable to reject stale Zigbee state', error),
            );
          return;
        }
      }
      if (topic === MQTT_TOPICS.events) {
        // A burst of sensor reports must not start more Prisma transactions than
        // the pool can serve. Keep event order and let a failed event release the queue.
        this.eventIngestion = this.eventIngestion
          .then(() => this.whenDatabaseAnswers(() => this.ingestion.ingest(parsed)))
          .then(() => undefined)
          .catch((error: unknown) => this.logger.error(`Rejected MQTT message on ${topic}`, error));
        return;
      }
      if (topic === MQTT_TOPICS.inventory) {
        void this.storeInventory(parsed);
        return;
      }
      const action =
        topic === MQTT_TOPICS.entityStates
          ? this.whenDatabaseAnswers(() => this.equipment.ingestMappedState(parsed))
          : this.equipment.bridgeStatus(parsed);
      void action
        .then(() => {
          if (
            topic === MQTT_TOPICS.bridgeStatus &&
            (parsed as { status?: string }).status === 'online'
          ) {
            this.requestInventory((parsed as { homeId?: string }).homeId ?? '');
          }
        })
        .catch((error: unknown) => this.logger.error(`Rejected MQTT message on ${topic}`, error));
    });
  }

  /**
   * Home Assistant publishes its whole inventory again for each entity of a sensor being paired.
   * They are stored one at a time, and only the latest of those that arrived meanwhile.
   */
  private async storeInventory(payload: unknown): Promise<void> {
    this.waitingInventory = { payload };
    if (this.storingInventory) return;
    this.storingInventory = true;
    try {
      while (this.waitingInventory) {
        const inventory = this.waitingInventory;
        this.waitingInventory = null;
        try {
          await this.whenDatabaseAnswers(() =>
            this.equipment.ingestInventory(
              inventory.payload,
              this.zigbeeInventoryReceived ? new Set(this.joinedZigbeeDevices) : undefined,
            ),
          );
          if (this.zigbeeInventoryReceived)
            await this.equipment.reconcileZigbeeDevices([...this.joinedZigbeeDevices]);
        } catch (error) {
          this.logger.error(`Rejected MQTT message on ${MQTT_TOPICS.inventory}`, error);
        }
      }
    } finally {
      this.storingInventory = false;
    }
  }

  /** An SOS pressed while PostgreSQL restarts is stored as soon as it answers, not lost. */
  private async whenDatabaseAnswers<T>(work: () => Promise<T>): Promise<T> {
    for (const delay of DATABASE_RETRY_DELAYS_MS) {
      try {
        return await work();
      } catch (error) {
        if (this.stopping || !isTemporaryFailure(error)) throw error;
        this.logger.warn(`The database did not answer, trying again in ${delay} ms`);
        await wait(delay, undefined, { ref: false });
      }
    }
    return work();
  }

  public requestInventory(homeId: string): void {
    this.client?.publish(MQTT_TOPICS.inventoryRequest, JSON.stringify({ homeId }), { qos: 1 });
  }

  public setZigbeePairing(active: boolean, durationSeconds: number): void {
    const supportedDuration = Math.min(Math.max(durationSeconds, 1), 254);
    this.zigbeePairingUntil = active ? Date.now() + supportedDuration * 1_000 : 0;
    this.zigbee.pairingError = null;
    this.zigbee.pairingResponseAt = null;
    this.client?.publish(
      'zigbee2mqtt/bridge/request/permit_join',
      JSON.stringify({ time: active ? supportedDuration : 0 }),
      { qos: 1 },
    );
  }

  public removeZigbeeDevice(identifier: string): void {
    this.client?.publish(
      'zigbee2mqtt/bridge/request/device/remove',
      JSON.stringify({ id: identifier, force: true, block: false }),
      { qos: 1 },
    );
  }

  public removeZigbeeDeviceConfirmed(identifier: string): Promise<void> {
    const normalized = identifier.toLowerCase();
    if (this.zigbeeInventoryReceived && !this.joinedZigbeeDevices.has(normalized))
      return Promise.resolve();
    const client = this.client;
    if (!client) return Promise.reject(new Error('Le réseau Zigbee ne répond pas.'));
    const transaction = randomUUID();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pendingZigbeeRemovals.delete(transaction);
        reject(new Error('Le désappairage Zigbee a dépassé le délai attendu.'));
      }, 20_000);
      this.pendingZigbeeRemovals.set(transaction, { resolve, reject, timer });
      client.publish(
        'zigbee2mqtt/bridge/request/device/remove',
        JSON.stringify({ id: identifier, force: true, block: false, transaction }),
        { qos: 1 },
        (error) => {
          if (!error) return;
          clearTimeout(timer);
          this.pendingZigbeeRemovals.delete(transaction);
          reject(error);
        },
      );
    });
  }

  public zigbeeStatus() {
    return {
      online: this.zigbee.online,
      pairingOpen: this.zigbee.pairingOpen,
      updatedAt: this.zigbee.updatedAt,
      pairingResponseAt: this.zigbee.pairingResponseAt,
      pairingError: this.zigbee.pairingError,
    };
  }

  public isZigbeeDeviceJoined(identifier: string): boolean | null {
    if (!this.zigbeeInventoryReceived) return null;
    return this.joinedZigbeeDevices.has(identifier.toLowerCase());
  }

  public zigbeeLatestJoinAt(): Date | null {
    let latest: Date | null = null;
    for (const joinedAt of this.zigbeePairingJoins.values())
      if (!latest || joinedAt > latest) latest = joinedAt;
    return latest;
  }

  public zigbeeDevicesJoinedSince(startedAt: Date): string[] {
    const cutoff = startedAt.getTime();
    for (const [identifier, joinedAt] of this.zigbeePairingJoins) {
      if (joinedAt.getTime() < cutoff) this.zigbeePairingJoins.delete(identifier);
    }
    return [...this.zigbeePairingJoins.keys()];
  }

  /** Devices fully described since `startedAt`, and whether Zigbee2MQTT knows their model. */
  public zigbeeInterviewsSince(
    startedAt: Date,
  ): Array<{ identifier: string; at: Date; supported: boolean }> {
    const cutoff = startedAt.getTime();
    for (const [identifier, { at }] of this.zigbeeInterviewSuccesses) {
      if (at.getTime() < cutoff) this.zigbeeInterviewSuccesses.delete(identifier);
    }
    return [...this.zigbeeInterviewSuccesses].map(([identifier, interview]) => ({
      identifier,
      ...interview,
    }));
  }

  /**
   * Devices that came back during the search without joining again: Zigbee2MQTT already had
   * them (an installation given up earlier, or an installed sensor that was reset).
   */
  public zigbeeDevicesAnnouncedSince(startedAt: Date): Array<{ identifier: string; at: Date }> {
    const cutoff = startedAt.getTime();
    for (const [identifier, at] of this.zigbeePairingAnnounces) {
      if (at.getTime() < cutoff) this.zigbeePairingAnnounces.delete(identifier);
    }
    return [...this.zigbeePairingAnnounces]
      .filter(([identifier]) => !this.zigbeePairingJoins.has(identifier))
      .map(([identifier, at]) => ({ identifier, at }));
  }

  public zigbeeInterviewFailedSince(startedAt: Date): boolean {
    return this.zigbeeInterviewFailedDevicesSince(startedAt).length > 0;
  }

  /** IEEE addresses of the devices whose interview failed since `startedAt`. */
  public zigbeeInterviewFailedDevicesSince(startedAt: Date): string[] {
    const cutoff = startedAt.getTime();
    for (const [identifier, failedAt] of this.zigbeeInterviewFailures) {
      if (failedAt.getTime() < cutoff) this.zigbeeInterviewFailures.delete(identifier);
    }
    return [...this.zigbeeInterviewFailures.keys()];
  }

  public executeHomeAssistantCommand(command: {
    domain: string;
    service: string;
    target: { entity_id: string | string[] };
    data?: Record<string, unknown>;
  }): void {
    const commandId = randomUUID();
    this.client?.publish(
      `${MQTT_TOPICS.commands}/${commandId}`,
      JSON.stringify({ commandId, ...command }),
      { qos: 1 },
    );
  }

  public executeDiscoveryCommand(command: {
    flowId: string;
    action: 'advance' | 'ignore';
    title?: string;
    userInput?: Record<string, unknown>;
  }): Promise<Record<string, unknown>> {
    const commandId = randomUUID();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pendingDiscoveryCommands.delete(commandId);
        reject(new Error('Home Assistant n’a pas répondu à temps.'));
      }, 20_000);
      this.pendingDiscoveryCommands.set(commandId, { resolve, reject, timer });
      this.client?.publish(
        `elise/v1/discovery/commands/${commandId}`,
        JSON.stringify({ commandId, ...command }),
        { qos: 1 },
      );
    });
  }

  public onModuleDestroy(): void {
    this.stopping = true;
    if (this.rejoinedDeviceInventoryTimer) clearTimeout(this.rejoinedDeviceInventoryTimer);
    for (const pending of this.pendingDiscoveryCommands.values()) {
      clearTimeout(pending.timer);
      pending.reject(new Error('Service arrêté.'));
    }
    this.pendingDiscoveryCommands.clear();
    for (const pending of this.pendingZigbeeRemovals.values()) {
      clearTimeout(pending.timer);
      pending.reject(new Error('Service arrêté.'));
    }
    this.pendingZigbeeRemovals.clear();
    this.client?.end();
  }
}
