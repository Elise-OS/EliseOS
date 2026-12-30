import type { ActivityEvent, ActivitySequence, HomeSummary } from '@elise/contracts';
import {
  Activity,
  BatteryCharging,
  BatteryMedium,
  CircleDot,
  DoorOpen,
  Droplets,
  Footprints,
  Lightbulb,
  Thermometer,
  UserRound,
  Zap,
  type LucideIcon,
} from 'lucide-react-native';
import { t } from '../i18n';
import { dateLocale } from '../locale';
import { caregiverPresenceCopy } from './presence-copy';

const CAPABILITIES: Record<string, { label: () => string; icon: LucideIcon }> = {
  motion: { label: () => t('dashboardApp.capability.motion'), icon: Footprints },
  occupancy: { label: () => t('dashboardApp.capability.occupancy'), icon: UserRound },
  person_presence: { label: () => t('dashboardApp.capability.personPresence'), icon: UserRound },
  contact: { label: () => t('dashboardApp.capability.contact'), icon: DoorOpen },
  button: { label: () => t('dashboardApp.capability.button'), icon: CircleDot },
  temperature: { label: () => t('dashboardApp.capability.temperature'), icon: Thermometer },
  humidity: { label: () => t('dashboardApp.capability.humidity'), icon: Droplets },
  power: { label: () => t('dashboardApp.capability.power'), icon: Zap },
  energy: { label: () => t('dashboardApp.capability.energy'), icon: BatteryCharging },
  battery: { label: () => t('dashboardApp.capability.battery'), icon: BatteryMedium },
  light: { label: () => t('sensorCategories.light.label'), icon: Lightbulb },
};
const capabilityLabel = (capability: string) => CAPABILITIES[capability]?.label() ?? capability;
export const capabilityIcon = (capability: string): LucideIcon =>
  CAPABILITIES[capability]?.icon ?? Activity;

/** A calendar day (`2026-12-30`) in words, ready to start a line. */
export const dayLabel = (day: string, options: Intl.DateTimeFormatOptions) => {
  const words = new Date(`${day}T12:00:00Z`).toLocaleDateString(dateLocale(), {
    timeZone: 'UTC',
    ...options,
  });
  return words.charAt(0).toUpperCase() + words.slice(1);
};

export const clockTime = (value: string, timeZone: string) =>
  new Date(value).toLocaleTimeString(dateLocale(), {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
  });

export function durationText(seconds: number) {
  const minutes = Math.max(0, Math.round(seconds / 60));
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const remainder = minutes % 60;
  return remainder
    ? t('common.durationHoursMinutes', { hours, minutes: remainder })
    : t('common.durationHours', { hours });
}

/** A difference with its sign, or « same » when there is none. */
export const differenceText = (value: number, unit = '') =>
  value === 0
    ? t('dashboardApp.same')
    : `${value > 0 ? '+' : '−'}${Math.abs(value)}${unit ? ` ${unit}` : ''}`;

export function sequenceSentence(sequence: ActivitySequence) {
  const passage = sequence.passages[0];
  if (passage && passage.fromLevelName !== passage.toLevelName)
    return t('dashboardApp.movementBetweenAnd', {
      fromLevelName: passage.fromLevelName,
      toLevelName: passage.toLevelName,
    });
  if (sequence.roomNames.length > 1) {
    const first = sequence.roomNames[0] ?? t('dashboardApp.theHome');
    const last = sequence.roomNames.at(-1) ?? first;
    return first === last
      ? t('dashboardApp.roundTripBackTo', { first })
      : t('dashboardApp.movementFromTo', { first, last });
  }
  return t('dashboardApp.activityObservedIn', {
    room: sequence.roomNames[0] ?? t('dashboardApp.theHome'),
  });
}

const asRecord = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};

export function eventDescription(event: ActivityEvent) {
  const payload = asRecord(event.payload);
  const context = asRecord(payload.context);
  const raw = payload.open ?? payload.active ?? payload.value ?? payload.state;
  if (
    event.capability === 'contact' ||
    event.capability === 'dry_contact' ||
    (event.capability === 'occupancy' && context.role === 'BED')
  ) {
    const open =
      raw === true || raw === 'open' || raw === 'contact_open' || raw === 'on' || raw === 1;
    if (context.role === 'BED')
      return open === (context.bedOccupiedWhen === 'OPEN' || event.capability === 'occupancy')
        ? t('dashboardApp.bedOccupied')
        : t('dashboardApp.bedEmpty');
    if (event.capability === 'dry_contact')
      return open ? t('dashboardApp.contactOpen') : t('dashboardApp.contactClosed');
    return open ? t('dashboardApp.openingDetected') : t('dashboardApp.closingDetected');
  }
  if (event.capability === 'motion') return t('dashboardApp.movementDetected');
  if (event.capability === 'occupancy' || event.capability === 'person_presence')
    return t('dashboardApp.presenceDetected');
  if (event.capability === 'button') return t('dashboardApp.callButtonPressed');
  // These sensors report both states: a dry floor must not read as a detection.
  if (event.capability === 'water_leak')
    return raw === false ? t('dashboardApp.noWaterDetected') : t('dashboardApp.waterLeakDetected');
  if (event.capability === 'smoke')
    return raw === false ? t('dashboardApp.noSmokeDetected') : t('dashboardApp.smokeDetected');
  if (event.capability === 'carbon_monoxide')
    return raw === false ? t('dashboardApp.noCoDetected') : t('dashboardApp.coDetected');
  const value =
    typeof raw === 'string' || typeof raw === 'number' || typeof raw === 'boolean'
      ? String(raw)
      : '';
  return value
    ? `${capabilityLabel(event.capability)} · ${value}${event.unit ? ` ${event.unit}` : ''}`
    : capabilityLabel(event.capability);
}

export function presenceSentence(data: HomeSummary) {
  const roomId =
    data.latestPresence?.roomId ?? data.presence.confirmedRoomId ?? data.presence.roomId;
  const room = data.rooms.find(({ id }) => id === roomId);
  return room
    ? t('dashboardApp.presenceObservedIn', { name: room.name })
    : caregiverPresenceCopy(data.presence).detail;
}
