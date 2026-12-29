import type { NightWindow } from '@elise/contracts';
import type { SensorCoverageState } from '@elise/shared';

export interface TimedValue {
  occurredAt: Date;
  value: number;
}

export function elapsedMinutes(since: Date | null, now: Date): number {
  if (!since) return 0;
  return Math.max(0, (now.getTime() - since.getTime()) / 60_000);
}

export function isStale(lastSeenAt: Date | null, now: Date, minutes: number): boolean {
  return !lastSeenAt || elapsedMinutes(lastSeenAt, now) >= minutes;
}

export function isUnavailableLongEnough(
  available: boolean,
  unavailableSince: Date | null,
  now: Date,
  minutes: number,
): boolean {
  return (
    !available && unavailableSince !== null && elapsedMinutes(unavailableSince, now) >= minutes
  );
}

export function clearanceConfirmed(
  conditionClearedAt: Date | null,
  now: Date,
  minutes = 2,
): boolean {
  return conditionClearedAt !== null && elapsedMinutes(conditionClearedAt, now) >= minutes;
}

export { sensorCoverageState } from '@elise/shared';
export type { SensorCoverageState } from '@elise/shared';

/**
 * `rest` holds the hours during which the resident is expected to lie still, in the timezone of
 * the home: they do not count towards the threshold. It is null when the last movement was seen
 * outside the bedroom: someone who left their bed and no longer moves is reported at any hour.
 */
export function shouldOpenInactivityAlert(
  lastActivity: Date | null,
  now: Date,
  minutes: number,
  coverage: SensorCoverageState,
  rest: (NightWindow & { timezone: string }) | null = null,
): boolean {
  if (coverage !== 'READY' || lastActivity === null) return false;
  const elapsed = elapsedMinutes(lastActivity, now);
  if (elapsed < minutes) return false;
  // Whatever the hours given at setup, a full day more than the threshold always alerts.
  if (!rest || elapsed >= minutes + 1_440) return true;
  let awake = 0;
  for (let ago = 0; ago < elapsed; ago += 1) {
    const minute = localMinute(new Date(now.getTime() - ago * 60_000), rest.timezone);
    if (isInMinuteWindow(minute, rest.startMinute, rest.endMinute)) continue;
    awake += 1;
    if (awake >= minutes) return true;
  }
  return false;
}

export function isDoorOpenTooLong(
  payload: unknown,
  occurredAt: Date | null,
  now: Date,
  minutes: number,
): boolean {
  const open = (payload as { open?: unknown } | null)?.open === true;
  return open && elapsedMinutes(occurredAt, now) >= minutes;
}

/**
 * Home Assistant only passes a new value on when it differs from the previous one, and battery
 * sensors measure about once an hour: a steady cold room stays silent for a while. Sensors that
 * no longer answer are left out before this rule.
 */
const TEMPERATURE_FRESH_MINUTES = 180;

export function persistentTemperatureViolation(
  values: TimedValue[],
  now: Date,
  threshold: number,
  minutes: number,
  direction: 'low' | 'high',
): { active: boolean; since: Date | null; latest: number | null } {
  let since: Date | null = null;
  let latest: number | null = null;
  let outsideReadings = 0;
  let latestAt: Date | null = null;
  for (const reading of [...values].sort(
    (left, right) => left.occurredAt.getTime() - right.occurredAt.getTime(),
  )) {
    latest = reading.value;
    latestAt = reading.occurredAt;
    const outside = direction === 'low' ? reading.value < threshold : reading.value > threshold;
    since = outside ? (since ?? reading.occurredAt) : null;
    outsideReadings = outside ? outsideReadings + 1 : 0;
  }
  return {
    active:
      since !== null &&
      outsideReadings >= 2 &&
      latestAt !== null &&
      elapsedMinutes(since, latestAt) >= minutes &&
      elapsedMinutes(latestAt, now) <= Math.max(TEMPERATURE_FRESH_MINUTES, minutes * 2),
    since,
    latest,
  };
}

function localDateKey(date: Date, timezone: string): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const value = (part: string) => parts.find((item) => item.type === part)?.value ?? '';
  return `${value('year')}-${value('month')}-${value('day')}`;
}

function previousDateKey(key: string): string {
  const day = new Date(`${key}T12:00:00.000Z`);
  day.setUTCDate(day.getUTCDate() - 1);
  return day.toISOString().slice(0, 10);
}

/** Movements this close belong to the same time out of bed: a slow trip to the bathroom is one. */
const NIGHT_TRIP_GAP_MINUTES = 10;
/** Someone who keeps walking around counts again after this long. */
const NIGHT_TRIP_REPEAT_MINUTES = 30;

/** Times out of bed since the current night began; an evening that runs late is not one. */
export function countCurrentNightActivity(
  occurredAt: Date[],
  now: Date,
  timezone: string,
  startMinute: number,
  endMinute: number,
): number {
  const nowMinute = localMinute(now, timezone);
  if (!isInMinuteWindow(nowMinute, startMinute, endMinute)) return 0;
  const overnight = startMinute > endMinute;
  const anchor = (date: Date) => {
    const key = localDateKey(date, timezone);
    return overnight && localMinute(date, timezone) < endMinute ? previousDateKey(key) : key;
  };
  const currentAnchor = anchor(now);
  const relevant = occurredAt
    .filter(
      (date) =>
        date.getTime() <= now.getTime() &&
        isInMinuteWindow(localMinute(date, timezone), startMinute, endMinute) &&
        anchor(date) === currentAnchor,
    )
    .sort((left, right) => left.getTime() - right.getTime());
  const first = relevant[0];
  if (!first) return 0;
  let previous: Date | null = null;
  for (const date of occurredAt)
    if (date.getTime() < first.getTime() && (!previous || date.getTime() > previous.getTime()))
      previous = date;
  let episodes = 0;
  let countedAt = first;
  for (const date of relevant) {
    const newTrip = previous === null || elapsedMinutes(previous, date) >= NIGHT_TRIP_GAP_MINUTES;
    if (newTrip || elapsedMinutes(countedAt, date) >= NIGHT_TRIP_REPEAT_MINUTES) {
      episodes += 1;
      countedAt = date;
    }
    previous = date;
  }
  return episodes;
}

const clocks = new Map<string, Intl.DateTimeFormat>();

function clockOf(timezone: string): Intl.DateTimeFormat {
  const known = clocks.get(timezone);
  if (known) return known;
  const clock = new Intl.DateTimeFormat('en-GB', {
    timeZone: timezone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
  clocks.set(timezone, clock);
  return clock;
}

export function localMinute(date: Date, timezone: string): number {
  const parts = clockOf(timezone).formatToParts(date);
  const hour = Number(parts.find((part) => part.type === 'hour')?.value ?? 0) % 24;
  const minute = Number(parts.find((part) => part.type === 'minute')?.value ?? 0);
  return hour * 60 + minute;
}

export function isInMinuteWindow(minute: number, startMinute: number, endMinute: number): boolean {
  return startMinute <= endMinute
    ? minute >= startMinute && minute < endMinute
    : minute >= startMinute || minute < endMinute;
}

export function countNightActivity(
  occurredAt: Date[],
  timezone: string,
  startMinute: number,
  endMinute: number,
): number {
  return occurredAt.filter((date) =>
    isInMinuteWindow(localMinute(date, timezone), startMinute, endMinute),
  ).length;
}

export function numericPayload(payload: unknown): number | null {
  const value = (payload as { value?: unknown } | null)?.value;
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() && Number.isFinite(Number(value))) {
    return Number(value);
  }
  return null;
}

const SECONDARY_OFFLINE_CAPABILITIES = new Set([
  'battery',
  'voltage',
  'current',
  'energy',
  'signal_strength',
]);

/** Picks, for each device, the one measurement that reports the device as offline. */
export function offlineReporterByDevice(
  sensors: Array<{ id: string; deviceId: string | null; capability: string }>,
): Map<string, string> {
  const reporters = new Map<string, { id: string; secondary: boolean }>();
  for (const sensor of sensors) {
    if (!sensor.deviceId) continue;
    const secondary = SECONDARY_OFFLINE_CAPABILITIES.has(sensor.capability);
    const current = reporters.get(sensor.deviceId);
    if (
      !current ||
      (current.secondary && !secondary) ||
      (current.secondary === secondary && sensor.id < current.id)
    )
      reporters.set(sensor.deviceId, { id: sensor.id, secondary });
  }
  return new Map([...reporters].map(([deviceId, { id }]) => [deviceId, id]));
}

/** Zigbee2MQTT `battery_low` reaches Élise as `{ value: 0 | 100, low: boolean }`. */
export function isBatteryLowFlag(payload: unknown): boolean {
  return (
    typeof payload === 'object' &&
    payload !== null &&
    typeof (payload as { low?: unknown }).low === 'boolean'
  );
}

export function devicesWithBatteryPercentage(
  sensors: Array<{ deviceId: string | null; capability: string; payload: unknown }>,
): Set<string> {
  return new Set(
    sensors
      .filter(
        (sensor) =>
          sensor.deviceId &&
          sensor.capability === 'battery' &&
          numericPayload(sensor.payload) !== null &&
          !isBatteryLowFlag(sensor.payload),
      )
      .map((sensor) => sensor.deviceId!),
  );
}
