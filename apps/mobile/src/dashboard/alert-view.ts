import {
  configuredHomeDevicesForCategory,
  type HomePlan,
  type RoomSensorCategory,
  type SensorDevice,
} from '@elise/contracts';
import type { AlertItem } from '../api';
import { currentLanguage, t } from '../i18n';
import { dateLocale } from '../locale';
import type { Tone } from '../ui/panel';

type SafetyCategory = Extract<RoomSensorCategory, 'fall_detection' | 'smoke' | 'water_leak'>;
type SafetyCoverage = { devices: SensorDevice[]; attentionCount: number };

export const fullDate = (value: string, timeZone: string) =>
  new Intl.DateTimeFormat(dateLocale(), {
    timeZone,
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(value));

export const safetyCoverage = (
  plan: HomePlan,
  devices: SensorDevice[],
  category: SafetyCategory,
): SafetyCoverage => {
  const configured = configuredHomeDevicesForCategory(plan, devices, category);
  return {
    devices: configured,
    attentionCount: configured.filter(
      (device) =>
        !device.enabled ||
        device.installationStatus !== 'OPERATIONAL' ||
        device.capabilities.some(
          ({ capability, status }) => capability === category && status !== 'ONLINE',
        ),
    ).length,
  };
};

export const safetyCoverageCopy = (coverage: SafetyCoverage | null, loading: boolean) => {
  if (loading) return t('dashboardApp.loadingSensors');
  if (!coverage) return t('dashboardApp.homeDataUnavailable');
  const { devices, attentionCount } = coverage;
  if (!devices.length) return t('dashboardApp.noDetectorConfigured');
  const onlineCount = devices.length - attentionCount;
  if (!attentionCount) return t('dashboardApp.sensorsOnline', { count: devices.length });
  if (!onlineCount) return t('dashboardApp.sensorsToCheck', { count: devices.length });
  return t('dashboardApp.onlineToCheck', { onlineCount, attentionCount });
};

export const safetyCoverageTone = (coverage: SafetyCoverage | null, loading: boolean): Tone =>
  loading || !coverage?.devices.length ? 'neutral' : coverage.attentionCount ? 'warn' : 'ok';

export const alertTitleText = (item: AlertItem) => {
  const titles: Record<string, () => string> = {
    WATER_LEAK: () => t('dashboardApp.alertTitle.waterLeakDetected'),
    SMOKE: () => t('dashboardApp.alertTitle.smokeDetected'),
    CARBON_MONOXIDE: () => t('dashboardApp.alertTitle.carbonMonoxideDetected'),
    FALL_DETECTION: () => t('dashboardApp.alertTitle.possibleFallDetected'),
    SOS: () => t('dashboardApp.alertTitle.assistanceButtonPressed'),
  };
  const title = titles[item.type];
  if (title) return title();
  if (item.type === 'SENSOR_OFFLINE') {
    const sensorName = item.title.replace(/ ne répond plus$/i, '');
    // The server writes this title in French; other languages rebuild it from the sensor name.
    return currentLanguage() === 'fr'
      ? item.title
      : t('dashboardApp.sensorIsOffline', { sensorName });
  }
  return item.title;
};

export const alertExplanationText = (item: AlertItem) => {
  const explanations: Record<string, () => string> = {
    WATER_LEAK: () => t('dashboardApp.alertExplanation.waterLeak'),
    SMOKE: () => t('dashboardApp.alertExplanation.smoke'),
    CARBON_MONOXIDE: () => t('dashboardApp.alertExplanation.carbonMonoxide'),
    FALL_DETECTION: () => t('dashboardApp.alertExplanation.possibleFall'),
    SOS: () => t('dashboardApp.alertExplanation.assistanceButton'),
    SENSOR_OFFLINE: () => t('dashboardApp.alertExplanation.sensorOffline'),
  };
  return explanations[item.type]?.() ?? item.explanation;
};

export const sensorEventText = (payload: unknown) => {
  if (!payload || typeof payload !== 'object') return t('dashboardApp.sensorEvent');
  const value = payload as Record<string, unknown>;
  if (value.fallStatus === 'fall_alarm') return t('dashboardApp.fallReported');
  if (value.fallStatus === 'fall_warning') return t('dashboardApp.possibleFallReported');
  if (value.fallStatus === 'normal') return t('dashboardApp.detectorReturnedToNormal');
  if (typeof value.active === 'boolean')
    return value.active ? t('dashboardApp.detectionActive') : t('dashboardApp.returnedToNormal');
  if (typeof value.open === 'boolean')
    return value.open ? t('dashboardApp.openingDetected') : t('dashboardApp.closed');
  return t('dashboardApp.sensorEvent');
};

export function numberFromPayload(payload: unknown): number | null {
  if (!payload || typeof payload !== 'object' || !('value' in payload)) return null;
  const value = payload.value;
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() && Number.isFinite(Number(value)))
    return Number(value);
  return null;
}

/** The same word, whether the alert is in the list or in its own history. */
export function alertStatusLabel(status: AlertItem['status']) {
  return status === 'ACKNOWLEDGED'
    ? t('dashboardApp.acknowledged3')
    : status === 'RESOLVED'
      ? t('dashboardApp.resolved3')
      : status === 'DISMISSED'
        ? t('dashboardApp.dismissed2')
        : t('dashboardApp.open3');
}

export const isOngoing = ({ status }: Pick<AlertItem, 'status'>) =>
  status === 'OPEN' || status === 'ACKNOWLEDGED';

/** Only what still needs someone is coloured. */
export const alertTone = (item: Pick<AlertItem, 'severity' | 'status'>): Tone =>
  !isOngoing(item) || item.severity === 'INFO'
    ? 'neutral'
    : item.severity === 'URGENT'
      ? 'alert'
      : 'warn';
