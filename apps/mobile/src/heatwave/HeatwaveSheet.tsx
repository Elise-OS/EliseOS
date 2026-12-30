import { HEATWAVE_COOL_MARGIN, type HeatwaveSettings } from '@elise/contracts';
import { useQueryClient } from '@tanstack/react-query';
import {
  Bell,
  CloudSun,
  GlassWater,
  House,
  Lightbulb,
  Minus,
  Plus,
  type LucideIcon,
} from 'lucide-react-native';
import { useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { mobileApi } from '../api';
import type { SavedServer } from '../discovery/types';
import { t } from '../i18n';
import { PrimaryButton, SetupNotice, SetupPage, SetupSheet, useSheetControls } from '../sensors/ui';
import {
  celsius,
  duration,
  heatwaveSummary,
  settingsValid,
  stepValue,
  withEndHour,
  withStartHour,
} from './heatwave-view';
import { colors, radius } from '../theme';
import { Chips, IconButton, Toggle } from '../ui/panel';
import { Text } from '../ui/Text';

const EVERY = { 1: '1', 2: '2', 3: '3' } as const;

/** Same cache entry as the « Canicule » card of the Settings tab, so both always agree. */
export const heatwaveQueryKey = (server: SavedServer) => ['elise', server.id, 'heatwave'];

/**
 * Settings sheet of the heatwave mode, opened from the « Canicule » card of the Settings tab
 * (owners and administrators only).
 */
export function HeatwaveSheet(props: {
  server: SavedServer;
  token: string;
  settings: HeatwaveSettings;
  onClose: () => void;
}) {
  return (
    <SetupSheet onClose={props.onClose}>
      <HeatwaveSettingsPage {...props} />
    </SetupSheet>
  );
}

function HeatwaveSettingsPage({
  server,
  token,
  settings,
  onClose,
}: Parameters<typeof HeatwaveSheet>[0]) {
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState<HeatwaveSettings>(() => structuredClone(settings));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useSheetControls({ busy, onClose });

  const save = async () => {
    if (busy || !settingsValid(draft)) return;
    setBusy(true);
    setError('');
    try {
      queryClient.setQueryData(
        heatwaveQueryKey(server),
        await mobileApi.updateHeatwaveSettings(server, token, draft),
      );
      onClose();
    } catch {
      setError(t('heatwave.settings.error'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <SetupPage
      pageKey="heatwave-settings"
      eyebrow={t('heatwave.card.settingsTitle')}
      title={t('heatwave.settings.title')}
      subtitle={t('heatwave.settings.intro')}
      footer={
        <PrimaryButton
          label={busy ? t('heatwave.settings.saving') : t('heatwave.settings.save')}
          busy={busy}
          disabled={!settingsValid(draft)}
          onPress={() => void save()}
        />
      }
    >
      <HeatwaveSettingsForm settings={draft} onChange={setDraft} />
      {error ? <SetupNotice tone="danger">{error}</SetupNotice> : null}
    </SetupPage>
  );
}

function HeatwaveSettingsForm({
  settings,
  onChange,
}: {
  settings: HeatwaveSettings;
  onChange: (settings: HeatwaveSettings) => void;
}) {
  const set = <K extends keyof HeatwaveSettings>(key: K, value: Partial<HeatwaveSettings[K]>) =>
    onChange({ ...settings, [key]: { ...settings[key], ...value } });
  const { indoorTrigger, forecastTrigger, reminders, tips, alert } = settings;
  const degrees = (value: number) => `${celsius(value)}\u00a0°C`;
  const hour = (value: number) => t('heatwave.settings.hour', { hour: value });
  return (
    <View style={styles.stack}>
      <Text style={styles.group} accessibilityRole="header">
        {t('heatwave.settings.triggersHeading')}
      </Text>
      <SettingSection
        icon={House}
        title={t('heatwave.settings.indoorTitle')}
        hint={t('heatwave.settings.indoorHint')}
        enabled={indoorTrigger.enabled}
        onToggle={(enabled) => set('indoorTrigger', { enabled })}
      >
        <Stepper
          label={t('heatwave.settings.threshold')}
          value={degrees(indoorTrigger.celsius)}
          disabled={!indoorTrigger.enabled}
          canLess={indoorTrigger.celsius > 24}
          canMore={indoorTrigger.celsius < 40}
          onStep={(delta) =>
            set('indoorTrigger', {
              celsius: stepValue(indoorTrigger.celsius, delta * 0.5, 24, 40, 0.5),
            })
          }
        />
        <Stepper
          label={t('heatwave.settings.during')}
          value={duration(indoorTrigger.minutes)}
          disabled={!indoorTrigger.enabled}
          canLess={indoorTrigger.minutes > 10}
          canMore={indoorTrigger.minutes < 240}
          onStep={(delta) =>
            set('indoorTrigger', {
              minutes: stepValue(indoorTrigger.minutes, delta * 10, 10, 240, 10),
            })
          }
        />
      </SettingSection>
      <SettingSection
        icon={CloudSun}
        title={t('heatwave.settings.forecastTitle')}
        hint={t('heatwave.settings.forecastHint')}
        enabled={forecastTrigger.enabled}
        onToggle={(enabled) => set('forecastTrigger', { enabled })}
      >
        <Stepper
          label={t('heatwave.settings.forecastThreshold')}
          value={degrees(forecastTrigger.celsius)}
          disabled={!forecastTrigger.enabled}
          canLess={forecastTrigger.celsius > 25}
          canMore={forecastTrigger.celsius < 45}
          onStep={(delta) =>
            set('forecastTrigger', {
              celsius: stepValue(forecastTrigger.celsius, delta, 25, 45, 1),
            })
          }
        />
      </SettingSection>
      <Text style={styles.note}>
        {t('heatwave.settings.offNote', {
          celsius: celsius(indoorTrigger.celsius - HEATWAVE_COOL_MARGIN),
        })}
      </Text>

      <Text style={styles.group} accessibilityRole="header">
        {t('heatwave.settings.tvHeading')}
      </Text>
      <SettingSection
        icon={GlassWater}
        title={t('heatwave.settings.remindersTitle')}
        hint={t('heatwave.settings.remindersHint')}
        enabled={reminders.enabled}
        onToggle={(enabled) => set('reminders', { enabled })}
      >
        <Text style={styles.controlLabel}>{t('heatwave.settings.frequency')}</Text>
        <Chips
          label={t('heatwave.settings.frequency')}
          disabled={!reminders.enabled}
          value={EVERY[reminders.everyHours]}
          options={([1, 2, 3] as const).map((count) => ({
            value: EVERY[count],
            label: t('heatwave.settings.everyHours', { count }),
          }))}
          onChange={(every) => set('reminders', { everyHours: Number(every) as 1 | 2 | 3 })}
        />
        <Stepper
          label={t('heatwave.settings.from')}
          value={hour(reminders.startHour)}
          disabled={!reminders.enabled}
          canLess={reminders.startHour > 0}
          canMore={reminders.startHour < 22}
          onStep={(delta) => onChange(withStartHour(settings, reminders.startHour + delta))}
        />
        <Stepper
          label={t('heatwave.settings.to')}
          value={hour(reminders.endHour)}
          disabled={!reminders.enabled}
          canLess={reminders.endHour > reminders.startHour + 1}
          canMore={reminders.endHour < 23}
          onStep={(delta) => onChange(withEndHour(settings, reminders.endHour + delta))}
        />
      </SettingSection>
      <SettingSection
        icon={Lightbulb}
        title={t('heatwave.settings.tipsTitle')}
        hint={t('heatwave.settings.tipsHint')}
        enabled={tips.enabled}
        onToggle={(enabled) => set('tips', { enabled })}
      />

      <Text style={styles.group} accessibilityRole="header">
        {t('heatwave.settings.familyHeading')}
      </Text>
      <SettingSection
        icon={Bell}
        title={t('heatwave.settings.alertTitle')}
        hint={t('heatwave.settings.alertHint')}
        enabled={alert.enabled}
        onToggle={(enabled) => set('alert', { enabled })}
      >
        <Stepper
          label={t('heatwave.settings.threshold')}
          value={degrees(alert.celsius)}
          disabled={!alert.enabled}
          canLess={alert.celsius > 26}
          canMore={alert.celsius < 40}
          onStep={(delta) =>
            set('alert', { celsius: stepValue(alert.celsius, delta * 0.5, 26, 40, 0.5) })
          }
        />
        <Stepper
          label={t('heatwave.settings.during')}
          value={duration(alert.minutes)}
          disabled={!alert.enabled}
          canLess={alert.minutes > 15}
          canMore={alert.minutes < 360}
          onStep={(delta) =>
            set('alert', { minutes: stepValue(alert.minutes, delta * 15, 15, 360, 15) })
          }
        />
      </SettingSection>

      <View style={styles.summary} accessibilityLiveRegion="polite">
        <Text style={styles.summaryTitle}>{t('heatwave.settings.summaryTitle')}</Text>
        {heatwaveSummary(settings).map((sentence) => (
          <Text key={sentence} style={styles.summaryText}>
            {sentence}
          </Text>
        ))}
      </View>
      <Text style={styles.disclaimer}>{t('heatwave.notMedical')}</Text>
    </View>
  );
}

function SettingSection({
  icon: Icon,
  title,
  hint,
  enabled,
  onToggle,
  children,
}: {
  icon: LucideIcon;
  title: string;
  hint: string;
  enabled: boolean;
  onToggle: (enabled: boolean) => void;
  children?: ReactNode;
}) {
  return (
    <View style={styles.section}>
      <View style={styles.sectionHeader}>
        <Icon size={22} strokeWidth={1.8} color={enabled ? colors.ink2 : colors.ink4} />
        <View style={styles.flex}>
          <Text style={styles.sectionTitle}>{title}</Text>
          <Text style={styles.sectionHint}>{hint}</Text>
        </View>
        <Toggle value={enabled} onChange={onToggle} label={title} />
      </View>
      {children ? (
        <View style={[styles.controls, !enabled && styles.controlsOff]}>{children}</View>
      ) : null}
    </View>
  );
}

function Stepper({
  label,
  value,
  disabled,
  canLess,
  canMore,
  onStep,
}: {
  label: string;
  value: string;
  disabled: boolean;
  canLess: boolean;
  canMore: boolean;
  onStep: (delta: -1 | 1) => void;
}) {
  return (
    <View style={styles.stepper}>
      <Text style={styles.controlLabel}>{label}</Text>
      <View style={styles.stepControl}>
        <IconButton
          filled
          icon={Minus}
          label={t('heatwave.settings.less', { label })}
          disabled={disabled || !canLess}
          onPress={() => onStep(-1)}
        />
        <Text style={styles.stepValue} accessibilityLiveRegion="polite">
          {value}
        </Text>
        <IconButton
          filled
          icon={Plus}
          label={t('heatwave.settings.more', { label })}
          disabled={disabled || !canMore}
          onPress={() => onStep(1)}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  stack: { gap: 8 },
  disclaimer: { marginTop: 8, color: colors.ink3, fontSize: 14, lineHeight: 20 },
  group: { marginTop: 14, color: colors.ink, fontSize: 18, lineHeight: 24, fontWeight: '600' },
  note: { color: colors.ink3, fontSize: 14, lineHeight: 20 },
  section: { paddingVertical: 14, gap: 12, borderBottomWidth: 1, borderBottomColor: colors.line },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  sectionTitle: { color: colors.ink, fontSize: 16, lineHeight: 22, fontWeight: '600' },
  sectionHint: { marginTop: 1, color: colors.ink3, fontSize: 14, lineHeight: 20 },
  controls: { gap: 10 },
  controlsOff: { opacity: 0.45 },
  controlLabel: { flexShrink: 1, color: colors.ink2, fontSize: 15, lineHeight: 21 },
  stepper: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  stepControl: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  stepValue: {
    minWidth: 78,
    textAlign: 'center',
    color: colors.ink,
    fontSize: 16,
    fontWeight: '600',
  },
  summary: {
    marginTop: 12,
    gap: 6,
    padding: 16,
    borderRadius: radius.card,
    backgroundColor: colors.fill,
  },
  summaryTitle: { color: colors.ink, fontSize: 16, lineHeight: 22, fontWeight: '600' },
  summaryText: { color: colors.ink2, fontSize: 15, lineHeight: 22 },
});
