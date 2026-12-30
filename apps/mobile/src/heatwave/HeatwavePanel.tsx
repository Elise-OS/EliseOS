import {
  HEATWAVE_REGISTRY_URL,
  type HeatwaveLevel,
  type HeatwaveSettings,
  type HeatwaveStatus,
  type HeatwaveTimelineState,
} from '@elise/contracts';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Bell,
  CirclePause,
  Clock3,
  CloudSun,
  ExternalLink,
  GlassWater,
  Hand,
  House,
  Landmark,
  Lightbulb,
  PowerOff,
  RotateCcw,
  ShieldCheck,
  SlidersHorizontal,
  Sun,
  ThermometerSnowflake,
  ThermometerSun,
  Tv,
  type LucideIcon,
} from 'lucide-react-native';
import { useState, type ReactNode } from 'react';
import { ActivityIndicator, Linking, Pressable, StyleSheet, View } from 'react-native';
import { MobileApiError, mobileApi } from '../api';
import type { SavedServer } from '../discovery/types';
import { t } from '../i18n';
import { PrimaryButton, SecondaryButton } from '../sensors/ui';
import { colors, radius } from '../theme';
import {
  celsius,
  heatwaveChips,
  heatwaveReason,
  heatwaveSince,
  heatwaveStateTitle,
  heatwaveStatusLabel,
  heatwaveSteps,
  heatwaveThresholds,
  heatwaveTone,
  heatwaveToday,
  type HeatwaveChipKey,
  type HeatwaveStepKey,
  type HeatwaveThresholdKey,
  type HeatwaveTone,
} from './heatwave-view';
import { HeatwaveSheet, heatwaveQueryKey } from './HeatwaveSheet';
import {
  Card,
  CardTitle,
  EmptyText,
  Row,
  StateText,
  TextAction,
  toneColor,
  type Tone,
} from '../ui/panel';
import { Text } from '../ui/Text';

/** How hot it is, said with the three colours of the rest of the app. */
const levelTone: Record<HeatwaveLevel, Tone> = { comfortable: 'ok', warm: 'warn', hot: 'alert' };
const stateTone = (status: HeatwaveStatus): Tone =>
  heatwaveTone(status) === 'active' ? 'warn' : 'neutral';
const stepIcons: Record<HeatwaveStepKey, LucideIcon> = {
  detect: ThermometerSun,
  tv: Tv,
  family: Bell,
  stop: PowerOff,
};
const chipIcons: Record<HeatwaveChipKey, LucideIcon> = {
  banner: Tv,
  reminders: GlassWater,
  tips: Lightbulb,
  family: Bell,
  indoor: House,
  forecast: CloudSun,
  manual: Hand,
  rearm: RotateCcw,
};
const thresholdIcons: Record<HeatwaveThresholdKey, LucideIcon> = {
  indoor: House,
  forecast: CloudSun,
  stop: ThermometerSnowflake,
  reminders: GlassWater,
  tips: Lightbulb,
  alert: Bell,
};
const verdictIcons: Record<HeatwaveTone, LucideIcon> = {
  active: Sun,
  paused: CirclePause,
  idle: ThermometerSun,
};

function Degrees({ value }: { value: number }) {
  return (
    <Text style={styles.figure}>
      {celsius(value)}
      <Text style={styles.figureUnit}>{' °C'}</Text>
    </Text>
  );
}

function Level({ level }: { level: HeatwaveLevel | null }) {
  if (!level) return null;
  return <StateText label={t(`heatwave.level.${level}`)} tone={levelTone[level]} />;
}

function Tile({
  icon: Icon,
  title,
  aside,
  wide = false,
  children,
}: {
  icon: LucideIcon;
  title: string;
  aside?: ReactNode;
  wide?: boolean;
  children: ReactNode;
}) {
  return (
    <Card style={[styles.tile, wide && styles.tileWide]}>
      <View style={styles.tileHeader}>
        <Icon size={20} strokeWidth={1.8} color={colors.ink2} />
        <Text style={styles.tileTitle} numberOfLines={2}>
          {title}
        </Text>
        {aside}
      </View>
      {children}
    </Card>
  );
}

const timelineLabel = (state: HeatwaveTimelineState) =>
  ({
    shown: t('heatwave.today.shown'),
    past: t('heatwave.today.past'),
    next: t('heatwave.today.next'),
    later: t('heatwave.today.later'),
  })[state];

/** Reminders of the day from the first to the last hour: dots on a line, purely informative. */
function Timeline({
  settings,
  timeline,
}: {
  settings: HeatwaveSettings;
  timeline: ReturnType<typeof heatwaveToday>['reminders']['timeline'];
}) {
  const start = settings.reminders.startHour * 60;
  const span = Math.max(60, settings.reminders.endHour * 60 - start);
  const hour = (minute: number) => t('heatwave.today.hour', { hour: Math.floor(minute / 60) });
  const position = (minute: number) => `${((minute - start) / span) * 100}%` as const;
  // Every hour is written under its dot while they fit; otherwise only the first and last.
  const hours = timeline.length <= 7;
  const reached = timeline.filter(({ state }) => state === 'shown' || state === 'past').at(-1);
  const hasNext = timeline.some(({ state }) => state === 'next');
  return (
    <View
      accessible
      accessibilityLabel={[
        t('heatwave.today.timeline', {
          start: settings.reminders.startHour,
          end: settings.reminders.endHour,
        }),
        ...timeline.map(({ minute, state }) => `${hour(minute)} · ${timelineLabel(state)}`),
      ].join('. ')}
      style={[styles.timeline, hasNext && styles.timelineWithTag]}
    >
      <View style={[styles.timelineTrack, hours && styles.timelineTrackHours]}>
        <View style={styles.timelineLine} />
        {reached ? (
          <View style={[styles.timelineProgress, { width: position(reached.minute) }]} />
        ) : null}
        {timeline.map(({ minute, state }) => (
          <View key={minute} style={[styles.timelineSlot, { left: position(minute) }]}>
            {state === 'next' ? (
              <Text style={styles.timelineTag}>{t('heatwave.today.next')}</Text>
            ) : null}
            <View style={styles.timelineDotBox}>
              <View
                style={[
                  styles.timelineDot,
                  state === 'shown' && styles.timelineShown,
                  state === 'past' && styles.timelinePast,
                  state === 'next' && styles.timelineNext,
                ]}
              />
            </View>
            {hours ? (
              <Text
                style={[
                  styles.timelineHour,
                  state === 'shown' && styles.timelineHourShown,
                  state === 'next' && styles.timelineHourNext,
                ]}
              >
                {hour(minute)}
              </Text>
            ) : null}
          </View>
        ))}
      </View>
      <View style={[styles.timelineLabels, hours && styles.timelineLabelsEnd]}>
        {!hours ? <Text style={styles.timelineHour}>{hour(start)}</Text> : null}
        <View style={styles.legend}>
          <View style={[styles.legendDot, styles.timelineShown]} />
          <Text style={styles.legendText}>{t('heatwave.today.shown')}</Text>
          <View style={[styles.legendDot, styles.legendNext]} />
          <Text style={styles.legendText}>{t('heatwave.today.next')}</Text>
        </View>
        {!hours ? (
          <Text style={styles.timelineHour}>{hour(settings.reminders.endHour * 60)}</Text>
        ) : null}
      </View>
    </View>
  );
}

function useHeatwave(server: SavedServer, token: string) {
  return useQuery({
    queryKey: heatwaveQueryKey(server),
    queryFn: () => mobileApi.heatwave(server, token),
    refetchInterval: 60_000,
  });
}

const unsupported = (error: unknown) => error instanceof MobileApiError && error.status === 404;

/**
 * Entry row of the « Canicule » tab in the list of the settings, with the live state of the mode.
 * Hidden on a box too old to know the heatwave mode.
 */
export function HeatwaveSettingsRow({
  server,
  token,
  onPress,
}: {
  server: SavedServer;
  token: string;
  onPress: () => void;
}) {
  const status = useHeatwave(server, token);
  if (unsupported(status.error)) return null;
  const data = status.data;
  const body = data ? heatwaveReason(data) : t('heatwave.card.settingsIntro');
  const title = t('heatwave.card.settingsTitle');
  return (
    <Row
      icon={ThermometerSun}
      title={title}
      detail={body}
      accessibilityLabel={[title, data ? heatwaveStatusLabel(data) : '', body]
        .filter(Boolean)
        .join('. ')}
      onPress={onPress}
    >
      {data ? <StateText label={heatwaveStatusLabel(data)} tone={stateTone(data)} /> : null}
    </Row>
  );
}

/**
 * « Canicule » tab of the settings: the state of the mode with its
 * reason in plain words and what Élise does, today's figures and the reminders of the day, the
 * saved thresholds, how the mode works in four steps, the town hall register and a
 * medical notice. Every member reads it; owners and administrators turn the mode on or
 * off and open the settings sheet.
 */
export function HeatwavePanel({ server, token }: { server: SavedServer; token: string }) {
  const queryClient = useQueryClient();
  const queryKey = heatwaveQueryKey(server);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const status = useHeatwave(server, token);
  const data = status.data;

  const run = async (work: () => Promise<HeatwaveStatus>) => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      queryClient.setQueryData(queryKey, await work());
    } catch {
      setError(t('heatwave.card.actionError'));
    } finally {
      setBusy(false);
    }
  };

  if (unsupported(status.error))
    return (
      <Card>
        <EmptyText
          title={t('heatwave.panel.unsupportedTitle')}
          detail={t('heatwave.panel.unsupported')}
        />
      </Card>
    );
  if (!data)
    return (
      <Card style={styles.loading}>
        {status.isPending ? (
          <>
            <ActivityIndicator color={colors.navy} />
            <Text style={styles.muted}>{t('heatwave.card.loading')}</Text>
          </>
        ) : (
          <>
            <Text style={styles.error}>{t('heatwave.card.error')}</Text>
            <SecondaryButton
              label={t('heatwave.card.retry')}
              onPress={() => void status.refetch()}
            />
          </>
        )}
      </Card>
    );

  const today = heatwaveToday(data);
  const since = heatwaveSince(data);
  const VerdictIcon = verdictIcons[heatwaveTone(data)];
  const gauge = today.indoor.gauge;
  return (
    <View style={styles.stack}>
      <Card style={styles.verdict}>
        <View accessibilityLiveRegion="polite" style={styles.verdictCopy}>
          <View style={styles.verdictHead}>
            <StateText label={heatwaveStatusLabel(data)} tone={stateTone(data)} />
            <VerdictIcon
              size={26}
              strokeWidth={1.8}
              color={data.active ? colors.warn : colors.ink2}
            />
          </View>
          <Text style={styles.verdictTitle} accessibilityRole="header">
            {heatwaveStateTitle(data)}
          </Text>
          <Text style={styles.verdictReason}>{heatwaveReason(data)}</Text>
          {since ? (
            <View style={styles.fact}>
              <Clock3 size={18} strokeWidth={1.8} color={colors.ink3} />
              <Text style={styles.factText}>{since}</Text>
            </View>
          ) : null}
          <View style={styles.facts} accessibilityLabel={t('heatwave.panel.nowTitle')}>
            {heatwaveChips(data).map((chip) => {
              const Icon = chipIcons[chip.key];
              return (
                <View key={chip.key} style={styles.fact}>
                  <Icon size={18} strokeWidth={1.8} color={colors.ink3} />
                  <Text style={styles.factText}>{chip.text}</Text>
                </View>
              );
            })}
          </View>
        </View>
        {data.canToggle || data.canManage ? (
          <View style={styles.actions}>
            {data.canToggle ? (
              data.active ? (
                <SecondaryButton
                  label={t('heatwave.card.deactivate')}
                  icon={<PowerOff size={18} color={colors.ink} />}
                  disabled={busy}
                  onPress={() => void run(() => mobileApi.setHeatwaveManual(server, token, false))}
                />
              ) : (
                <PrimaryButton
                  label={t('heatwave.card.activate')}
                  icon={<Sun size={18} color={colors.onDark} />}
                  busy={busy}
                  onPress={() => void run(() => mobileApi.setHeatwaveManual(server, token, true))}
                />
              )
            ) : null}
            {data.canManage ? (
              <SecondaryButton
                label={t('heatwave.panel.edit')}
                icon={<SlidersHorizontal size={18} color={colors.ink} />}
                disabled={busy}
                onPress={() => setSettingsOpen(true)}
              />
            ) : null}
          </View>
        ) : null}
      </Card>
      {error ? (
        <Text style={styles.error} accessibilityRole="alert">
          {error}
        </Text>
      ) : null}

      <Text style={styles.heading} accessibilityRole="header">
        {t('heatwave.card.todayTitle')}
      </Text>
      <View style={styles.tiles}>
        <Tile icon={House} title={t('heatwave.today.indoorTitle')}>
          {today.indoor.value !== null ? <Degrees value={today.indoor.value} /> : null}
          <Level level={today.indoor.level} />
          <Text style={styles.muted}>{today.indoor.caption}</Text>
          {gauge ? (
            <View
              accessible
              accessibilityLabel={t('heatwave.today.gauge', {
                min: gauge.min,
                max: gauge.max,
                trigger: celsius(data.settings.indoorTrigger.celsius),
                alert: celsius(
                  data.settings.alert.enabled
                    ? data.settings.alert.celsius
                    : data.settings.indoorTrigger.celsius + 3,
                ),
              })}
              style={styles.gauge}
            >
              <View
                style={[
                  styles.gaugeFill,
                  {
                    width: `${gauge.value * 100}%`,
                    backgroundColor: toneColor(levelTone[today.indoor.level ?? 'comfortable']),
                  },
                ]}
              />
              <View style={[styles.gaugeMark, { left: `${gauge.trigger * 100}%` }]} />
              <View
                style={[styles.gaugeMark, styles.gaugeAlert, { left: `${gauge.alert * 100}%` }]}
              />
            </View>
          ) : null}
        </Tile>
        <Tile icon={CloudSun} title={today.forecast.title}>
          {today.forecast.value !== null ? <Degrees value={today.forecast.value} /> : null}
          <Level level={today.forecast.level} />
          <Text style={styles.muted}>{today.forecast.caption}</Text>
        </Tile>
        <Tile
          icon={GlassWater}
          title={t('heatwave.today.remindersTitle')}
          wide
          aside={
            today.reminders.next ? <Text style={styles.next}>{today.reminders.next}</Text> : null
          }
        >
          <View style={styles.reminderRow}>
            {today.reminders.figure !== null ? (
              <Text style={styles.figure}>{today.reminders.figure}</Text>
            ) : null}
            <Text style={[styles.muted, styles.flex]}>{today.reminders.caption}</Text>
          </View>
          {today.reminders.enabled ? (
            <Timeline settings={data.settings} timeline={today.reminders.timeline} />
          ) : null}
        </Tile>
      </View>

      <Card rows>
        <CardTitle
          title={t('heatwave.panel.settingsTitle')}
          detail={t('heatwave.panel.settingsIntro')}
          action={
            data.canManage ? (
              <TextAction
                label={t('heatwave.panel.editShort')}
                accessibilityLabel={t('heatwave.panel.edit')}
                onPress={() => setSettingsOpen(true)}
              />
            ) : undefined
          }
        />
        {heatwaveThresholds(data.settings).map((row, index) => (
          <View key={row.key} accessible accessibilityLabel={`${row.label} : ${row.value}`}>
            <Row
              first={index === 0}
              icon={thresholdIcons[row.key]}
              title={row.label}
              detail={row.value}
            />
          </View>
        ))}
        {!data.canManage ? <Text style={styles.note}>{t('heatwave.card.readOnly')}</Text> : null}
      </Card>

      <Card>
        <CardTitle title={t('heatwave.how.title')} detail={t('heatwave.panel.howIntro')} />
        {heatwaveSteps(data).map((step, index, steps) => {
          const Icon = stepIcons[step.key];
          const last = index === steps.length - 1;
          return (
            <View key={step.key} style={styles.step}>
              <View style={styles.stepRail}>
                <View style={styles.stepIcon}>
                  <Icon size={20} strokeWidth={1.8} color={colors.ink} />
                </View>
                {!last ? <View style={styles.stepLine} /> : null}
              </View>
              <View style={[styles.stepCopy, last && styles.stepLast]}>
                <Text style={styles.stepTitle}>
                  <Text style={styles.stepNumber}>{`${index + 1}. `}</Text>
                  {step.title}
                </Text>
                <Text style={styles.stepText}>{step.text}</Text>
              </View>
            </View>
          );
        })}
      </Card>

      <Card style={styles.registry}>
        <View style={styles.registryHead}>
          <Landmark size={22} strokeWidth={1.8} color={colors.ink2} />
          <Text style={styles.registryTitle}>{t('heatwave.registry.title')}</Text>
        </View>
        {data.registry.due ? (
          <StateText label={t('heatwave.callout.registryDue')} tone="warn" />
        ) : null}
        <Text style={styles.stepText}>{t('heatwave.registry.text')}</Text>
        <Pressable
          accessibilityRole="link"
          onPress={() => void Linking.openURL(HEATWAVE_REGISTRY_URL)}
          style={styles.link}
        >
          <Text style={styles.linkText}>{t('heatwave.registry.link')}</Text>
          <ExternalLink size={16} color={colors.blue} />
        </Pressable>
        {data.registry.due && data.canToggle ? (
          <SecondaryButton
            label={t('heatwave.registry.done')}
            disabled={busy}
            onPress={() =>
              void run(() =>
                mobileApi.acknowledgeHeatwaveRegistry(server, token, data.registry.year),
              )
            }
          />
        ) : null}
      </Card>

      <View style={styles.medical}>
        <ShieldCheck size={18} strokeWidth={1.8} color={colors.ink3} />
        <Text style={[styles.muted, styles.flex]}>{t('heatwave.notMedical')}</Text>
      </View>

      {settingsOpen ? (
        <HeatwaveSheet
          server={server}
          token={token}
          settings={data.settings}
          onClose={() => setSettingsOpen(false)}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  stack: { gap: 16 },
  flex: { flex: 1, minWidth: 0 },
  loading: { alignItems: 'center', gap: 12, paddingVertical: 24 },
  muted: { color: colors.ink3, fontSize: 14, lineHeight: 20 },
  error: { color: colors.alert, fontSize: 14, lineHeight: 20 },
  note: { paddingBottom: 12, color: colors.ink3, fontSize: 14, lineHeight: 20 },

  // The state of the mode.
  verdict: { gap: 18 },
  verdictCopy: { gap: 6 },
  verdictHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  verdictTitle: { color: colors.ink, fontSize: 22, lineHeight: 28, fontWeight: '600' },
  verdictReason: { color: colors.ink2, fontSize: 16, lineHeight: 23 },
  facts: { marginTop: 6, gap: 8 },
  fact: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  factText: { flex: 1, color: colors.ink2, fontSize: 15, lineHeight: 21 },
  actions: { gap: 10 },

  // Today.
  heading: { marginTop: 8, color: colors.ink, fontSize: 20, lineHeight: 26, fontWeight: '600' },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  tile: { flexGrow: 1, flexBasis: 140, gap: 4, padding: 16 },
  tileWide: { flexBasis: '100%' },
  tileHeader: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  tileTitle: { flex: 1, color: colors.ink2, fontSize: 15, lineHeight: 21, fontWeight: '600' },
  figure: { color: colors.ink, fontSize: 32, lineHeight: 40, fontWeight: '600' },
  figureUnit: { color: colors.ink3, fontSize: 16, fontWeight: '500' },
  gauge: { height: 6, marginTop: 10, borderRadius: radius.pill, backgroundColor: colors.fill2 },
  gaugeFill: { position: 'absolute', top: 0, bottom: 0, left: 0, borderRadius: radius.pill },
  gaugeMark: {
    position: 'absolute',
    top: -4,
    width: 2,
    height: 14,
    marginLeft: -1,
    borderRadius: 1,
    backgroundColor: colors.amber,
  },
  gaugeAlert: { backgroundColor: colors.alert },
  next: { color: colors.ink, fontSize: 14, lineHeight: 20, fontWeight: '600' },
  reminderRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },

  // Timeline of the reminders.
  timeline: { marginTop: 8 },
  timelineWithTag: { marginTop: 26 },
  timelineTrack: { height: 28, marginHorizontal: 12 },
  timelineTrackHours: { height: 48 },
  timelineLine: {
    position: 'absolute',
    top: 13,
    left: 0,
    right: 0,
    height: 2,
    borderRadius: 1,
    backgroundColor: colors.line,
  },
  timelineProgress: {
    position: 'absolute',
    top: 13,
    left: 0,
    height: 2,
    borderRadius: 1,
    backgroundColor: colors.navy,
  },
  timelineSlot: { position: 'absolute', top: 0, width: 48, marginLeft: -24, alignItems: 'center' },
  timelineDotBox: { height: 28, alignItems: 'center', justifyContent: 'center' },
  timelineDot: {
    width: 12,
    height: 12,
    borderRadius: 6,
    borderWidth: 2,
    borderColor: colors.lineStrong,
    backgroundColor: colors.surface,
  },
  timelineShown: { borderColor: colors.navy, backgroundColor: colors.navy },
  timelinePast: { borderColor: colors.lineStrong, backgroundColor: colors.lineStrong },
  timelineNext: {
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 3,
    borderColor: colors.navy,
  },
  timelineTag: {
    position: 'absolute',
    top: -20,
    color: colors.ink,
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '600',
  },
  timelineHour: { color: colors.ink3, fontSize: 13, lineHeight: 18 },
  timelineHourShown: { color: colors.ink2 },
  timelineHourNext: { color: colors.ink, fontWeight: '600' },
  timelineLabels: {
    marginTop: 6,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  timelineLabelsEnd: { justifyContent: 'flex-end' },
  legend: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  legendDot: { width: 10, height: 10, marginLeft: 6, borderRadius: 5, borderWidth: 2 },
  legendNext: { borderColor: colors.navy, backgroundColor: colors.surface },
  legendText: { color: colors.ink3, fontSize: 13, lineHeight: 18 },

  // How it works.
  step: { flexDirection: 'row', gap: 14 },
  stepRail: { alignItems: 'center' },
  stepIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.fill2,
  },
  stepLine: { flex: 1, width: 1, marginVertical: 6, backgroundColor: colors.line },
  stepCopy: { flex: 1, minWidth: 0, paddingTop: 8, paddingBottom: 18, gap: 3 },
  stepLast: { paddingBottom: 0 },
  stepTitle: { color: colors.ink, fontSize: 16, lineHeight: 22, fontWeight: '600' },
  stepNumber: { color: colors.ink3 },
  stepText: { color: colors.ink2, fontSize: 15, lineHeight: 22 },

  // Town hall register.
  registry: { gap: 8 },
  registryHead: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  registryTitle: { flex: 1, color: colors.ink, fontSize: 18, lineHeight: 24, fontWeight: '600' },
  link: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44 },
  linkText: {
    flexShrink: 1,
    color: colors.blue,
    fontSize: 15,
    lineHeight: 21,
    fontWeight: '600',
  },
  medical: { flexDirection: 'row', gap: 10, paddingHorizontal: 2 },
});
