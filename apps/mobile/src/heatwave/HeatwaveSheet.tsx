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
import { Pressable, StyleSheet, Switch, View } from 'react-native';
import { mobileApi } from '../api';
import type { SavedServer } from '../discovery/types';
import { t } from '../i18n';
import {
  PrimaryButton,
  SetupNotice,
  SetupPage,
  SetupSheet,
  ss,
  useSheetControls,
} from '../sensors/ui';
import {
  celsius,
  duration,
  heatwaveSummary,
  settingsValid,
  stepValue,
  withEndHour,
  withStartHour,
} from './heatwave-view';
import { colors } from '../theme';
import { Text } from '../ui/Text';

/** Same cache entry as the « Canicule » card of the Settings tab, so both always agree. */
export const heatwaveQueryKey = (server: SavedServer) => ['elise', server.id, 'heatwave'];

const AMBER = colors.warn;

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
        <View
          style={styles.segments}
          accessibilityRole="radiogroup"
          accessibilityLabel={t('heatwave.settings.frequency')}
        >
          {([1, 2, 3] as const).map((every) => {
            const selected = reminders.everyHours === every;
            return (
              <Pressable
                key={every}
                accessibilityRole="radio"
                accessibilityState={{ checked: selected, disabled: !reminders.enabled }}
                disabled={!reminders.enabled}
                onPress={() => set('reminders', { everyHours: every })}
                style={[styles.segment, selected && styles.segmentSelected]}
              >
                <Text style={[styles.segmentText, selected && styles.segmentTextSelected]}>
                  {t('heatwave.settings.everyHours', { count: every })}
                </Text>
              </Pressable>
            );
          })}
        </View>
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
    <View style={[styles.section, !enabled && styles.sectionOff]}>
      <View style={styles.sectionHeader}>
        <View style={[styles.sectionIcon, !enabled && styles.sectionIconOff]}>
          <Icon size={20} color={enabled ? AMBER : ss.ink3} />
        </View>
        <View style={styles.flex}>
          <Text style={styles.sectionTitle}>{title}</Text>
          <Text style={styles.sectionHint}>{hint}</Text>
        </View>
        <Switch
          value={enabled}
          onValueChange={onToggle}
          accessibilityLabel={title}
          trackColor={{ false: ss.fill2, true: ss.success }}
          thumbColor={colors.surface}
          ios_backgroundColor={ss.fill2}
        />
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
  const button = (delta: -1 | 1, allowed: boolean) => {
    const off = disabled || !allowed;
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={
          delta < 0
            ? t('heatwave.settings.less', { label })
            : t('heatwave.settings.more', { label })
        }
        accessibilityState={{ disabled: off }}
        disabled={off}
        hitSlop={4}
        onPress={() => onStep(delta)}
        style={({ pressed }) => [
          styles.stepButton,
          off && styles.stepOff,
          pressed && styles.pressed,
        ]}
      >
        {delta < 0 ? <Minus size={18} color={ss.ink} /> : <Plus size={18} color={ss.ink} />}
      </Pressable>
    );
  };
  return (
    <View style={styles.stepper}>
      <Text style={styles.controlLabel}>{label}</Text>
      <View style={styles.stepControl}>
        {button(-1, canLess)}
        <Text style={styles.stepValue} accessibilityLiveRegion="polite">
          {value}
        </Text>
        {button(1, canMore)}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  stack: { gap: 14 },
  loading: { alignItems: 'center', gap: 10, paddingVertical: 32 },
  muted: { color: ss.ink3, fontSize: 14, lineHeight: 20 },
  pressed: { opacity: 0.75 },
  hero: {
    flexDirection: 'row',
    gap: 14,
    alignItems: 'flex-start',
    padding: 16,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: ss.line,
    backgroundColor: ss.fill,
  },
  heroActive: { borderColor: colors.warnLine, backgroundColor: colors.fill },
  heroIcon: {
    width: 46,
    height: 46,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: ss.accentSoft,
  },
  heroIconActive: { backgroundColor: ss.warningSoft },
  heroLabel: { color: ss.ink, fontSize: 18, fontWeight: '600' },
  heroText: { marginTop: 3, color: ss.ink2, fontSize: 15, lineHeight: 21 },
  facts: { borderRadius: 18, borderWidth: 1, borderColor: ss.line, backgroundColor: ss.bg },
  fact: { flexDirection: 'row', gap: 12, padding: 14, alignItems: 'flex-start' },
  factDivider: { borderTopWidth: 1, borderTopColor: ss.line },
  factIcon: {
    width: 34,
    height: 34,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: ss.accentSoft,
  },
  factLabel: { color: ss.ink3, fontSize: 13, fontWeight: '600' },
  factValue: { marginTop: 2, color: ss.ink, fontSize: 16, fontWeight: '600' },
  registry: {
    gap: 8,
    padding: 16,
    borderRadius: 18,
    backgroundColor: ss.warningSoft,
  },
  registryHeader: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  registryTitle: { flex: 1, color: colors.warn, fontSize: 16, fontWeight: '600' },
  registryText: { color: colors.warn, fontSize: 14, lineHeight: 20 },
  linkRow: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 40 },
  link: { color: ss.accent, fontSize: 15, fontWeight: '600' },
  disclaimer: { color: ss.ink3, fontSize: 13, lineHeight: 19 },
  group: { marginTop: 6, color: ss.ink3, fontSize: 13, fontWeight: '600' },
  note: { color: ss.ink2, fontSize: 13, lineHeight: 19 },
  section: {
    gap: 12,
    padding: 14,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: ss.line,
    backgroundColor: ss.bg,
  },
  sectionOff: { backgroundColor: ss.fill },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  sectionIcon: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: ss.warningSoft,
  },
  sectionIconOff: { backgroundColor: ss.fill2 },
  sectionTitle: { color: ss.ink, fontSize: 16, fontWeight: '600' },
  sectionHint: { marginTop: 2, color: ss.ink2, fontSize: 13, lineHeight: 18 },
  controls: { gap: 10 },
  controlsOff: { opacity: 0.45 },
  controlLabel: { color: ss.ink2, fontSize: 14, fontWeight: '600' },
  stepper: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  stepControl: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  stepButton: {
    width: 44,
    height: 44,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: ss.fill,
    borderWidth: 1,
    borderColor: ss.line,
  },
  stepOff: { opacity: 0.4 },
  stepValue: { minWidth: 78, textAlign: 'center', color: ss.ink, fontSize: 16, fontWeight: '600' },
  segments: { flexDirection: 'row', gap: 6 },
  segment: {
    flex: 1,
    minHeight: 44,
    paddingHorizontal: 6,
    borderRadius: 13,
    borderWidth: 1,
    borderColor: ss.line,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: ss.fill,
  },
  segmentSelected: { borderColor: ss.accent, backgroundColor: ss.accentSoft },
  segmentText: { color: ss.ink2, fontSize: 14, fontWeight: '600', textAlign: 'center' },
  segmentTextSelected: { color: ss.ink },
  summary: { gap: 6, padding: 14, borderRadius: 18, backgroundColor: ss.accentSoft },
  summaryTitle: { color: colors.blue, fontSize: 15, fontWeight: '600' },
  summaryText: { color: colors.blue, fontSize: 14, lineHeight: 20 },
});
