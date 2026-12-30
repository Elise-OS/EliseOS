import {
  boxHealthReportSchema,
  type BoxHealthCheck,
  type BoxHealthCheckLevel,
  type BoxHealthReport,
} from '@elise/contracts';
import {
  Activity,
  Archive,
  BatteryLow,
  Bell,
  Boxes,
  ChevronDown,
  ChevronUp,
  Clock,
  CircleDashed,
  CircleQuestionMark,
  CloudOff,
  Cpu,
  Database,
  DatabaseBackup,
  Eye,
  FileWarning,
  Gauge,
  Globe,
  HardDrive,
  House,
  HousePlug,
  Inbox,
  KeyRound,
  MemoryStick,
  OctagonAlert,
  Radar,
  Radio,
  RefreshCw,
  Send,
  ShieldCheck,
  Thermometer,
  TriangleAlert,
  Unplug,
  Waypoints,
  Wrench,
  type LucideIcon,
} from 'lucide-react-native';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  ActivityIndicator,
  Animated,
  AppState,
  Easing,
  Platform,
  Pressable,
  StyleSheet,
  View,
} from 'react-native';
import { mobileApi } from '../api';
import type { SavedServer } from '../discovery/types';
import { dateLocale, t } from '../i18n';
import { PrimaryButton, SecondaryButton } from '../sensors/ui';
import { colors } from '../theme';
import {
  BACKUP_POLL_MS,
  REFRESH_MS,
  actionDestination,
  backupProgress,
  backupRunningOnBox,
  bannerOf,
  checkKey,
  groupKey,
  groupTone,
  isUsableSentence,
  orderedGroups,
  readCheck,
  readReport,
  sentenceKeys,
  technicalLines,
  toneOf,
  watchBackup,
  type BackupWatch,
  type BoxHealthBanner,
  type BoxHealthDestination,
  type BoxHealthTone,
} from './box-health-view';
import { Card, StateText, toneColor, type Tone } from '../ui/panel';
import { Text } from '../ui/Text';

type BoxHealthLevel = BoxHealthCheckLevel;

/** Green, amber or red; a box that cannot be read stays neutral. */
const TONE: Record<BoxHealthTone, Tone> = { ok: 'ok', warning: 'warn', critical: 'alert' };
const bannerTone = (banner: BoxHealthBanner): Tone =>
  banner === 'unavailable' ? 'neutral' : banner === 'unchecked' ? 'warn' : TONE[banner];

const bannerIcon: Record<BoxHealthBanner, LucideIcon> = {
  ok: ShieldCheck,
  warning: TriangleAlert,
  unchecked: CircleQuestionMark,
  critical: OctagonAlert,
  unavailable: CloudOff,
};

const groupIcon: Record<string, LucideIcon> = {
  surveillance: Eye,
  home: House,
  notifications: Bell,
  box: Cpu,
  data: Database,
  access: KeyRound,
};

const checkIcon: Record<string, LucideIcon> = {
  worker: Activity,
  zigbee: Radio,
  sensors: Radar,
  notifications: Send,
  outbox: Inbox,
  disk: HardDrive,
  swap: MemoryStick,
  temperature: Thermometer,
  throttling: Gauge,
  containers: Boxes,
  'disk-errors': FileWarning,
  backup: DatabaseBackup,
  database: Archive,
  'remote-access': Globe,
  'home-assistant': HousePlug,
  'sensors-offline': Unplug,
  'sensors-battery': BatteryLow,
  coverage: Waypoints,
  'last-event': Clock,
};

const iconFor = (check: BoxHealthCheck) =>
  checkIcon[checkKey(check.id) ?? check.id] ?? (check.level === 'unknown' ? CircleDashed : Wrench);

/** A familiar sentence for a point; when a value it needs is missing, a plainer one. */
export function checkSentence(check: BoxHealthCheck, now = Date.now()) {
  const reading = readCheck(check, now);
  const values: Record<string, unknown> = { ...reading.values };
  if (reading.duration)
    values.duration = t(`boxHealth.duration.${reading.duration.unit}`, {
      count: reading.duration.count,
    });
  if (reading.size)
    values.size = t(`boxHealth.size.${reading.size.unit}`, {
      value: new Intl.NumberFormat(dateLocale(), { maximumFractionDigits: 1 }).format(
        reading.size.value,
      ),
    });
  for (const path of sentenceKeys(check, reading)) {
    const text = t(`boxHealth.${path}` as never, values as never) as unknown as string;
    if (isUsableSentence(text, `boxHealth.${path}`)) return text;
  }
  return t(`boxHealth.generic.${reading.level}`);
}

const checkLabel = (check: BoxHealthCheck) => {
  const key = checkKey(check.id);
  return key ? t(`boxHealth.checks.${key}.label`) : check.id;
};

const levelLabel = (level: BoxHealthLevel) => t(`boxHealth.level.${level}`);

function checkedAtText(checkedAt: string | undefined) {
  if (!checkedAt) return null;
  const date = new Date(checkedAt);
  if (Number.isNaN(date.getTime())) return null;
  const locale = dateLocale();
  const time = date.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
  if (date.toDateString() === new Date().toDateString()) return t('boxHealth.checkedAt', { time });
  return t('boxHealth.checkedOn', {
    date: date.toLocaleDateString(locale, { day: 'numeric', month: 'long' }),
    time,
  });
}

function useReduceMotion() {
  const [reduce, setReduce] = useState(false);
  useEffect(() => {
    let active = true;
    void AccessibilityInfo.isReduceMotionEnabled()
      .then((value) => active && setReduce(value))
      .catch(() => undefined);
    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduce);
    return () => {
      active = false;
      subscription.remove();
    };
  }, []);
  return reduce;
}

export type BoxHealthPlace = Exclude<BoxHealthDestination, 'backup'>;

export function MobileBoxHealthPanel({
  server,
  token,
  refreshSignal = 0,
  onRefreshingChange,
  places = [],
  onOpenPlace,
}: {
  server: SavedServer;
  token: string;
  /** Bumped by the screen's pull-to-refresh; each change checks the box again. */
  refreshSignal?: number;
  onRefreshingChange?: (refreshing: boolean) => void;
  /** Places of the app the action buttons can lead to; other buttons are hidden. */
  places?: BoxHealthPlace[];
  onOpenPlace?: (place: BoxHealthPlace) => void;
}) {
  const [rawReport, setRawReport] = useState<BoxHealthReport | null>(null);
  const [failed, setFailed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [checking, setChecking] = useState(false);
  const [backupBusy, setBackupBusy] = useState(false);
  const [backupWatch, setBackupWatch] = useState<BackupWatch | null>(null);
  const [notice, setNotice] = useState<{ text: string; tone: BoxHealthTone } | null>(null);
  const [technicalOpen, setTechnicalOpen] = useState(false);
  const latest = useRef(0);
  const refreshingChange = useRef(onRefreshingChange);
  refreshingChange.current = onRefreshingChange;
  const report = useMemo(() => (rawReport ? readReport(rawReport) : null), [rawReport]);
  // A backup started elsewhere (other device, schedule) shows the same way as one started here.
  const running = backupBusy || backupWatch !== null || backupRunningOnBox(rawReport);

  const load = useCallback(
    async (mode: 'initial' | 'manual' | 'pull' | 'silent') => {
      const call = ++latest.current;
      if (mode === 'manual') setChecking(true);
      if (mode === 'pull') refreshingChange.current?.(true);
      try {
        const parsed = boxHealthReportSchema.safeParse(await mobileApi.getBoxHealth(server, token));
        if (call !== latest.current) return;
        // An answer the screen cannot read is not a good answer.
        if (!parsed.success) throw new Error('invalid-report');
        setRawReport(parsed.data);
        setFailed(false);
      } catch {
        if (call !== latest.current) return;
        // Never keep old figures on screen once the box stops answering: they could reassure wrongly.
        setRawReport(null);
        setFailed(true);
      } finally {
        if (call === latest.current) {
          setLoading(false);
          setChecking(false);
        }
        if (mode === 'pull') refreshingChange.current?.(false);
      }
    },
    [server, token],
  );

  useEffect(() => {
    setLoading(true);
    void load('initial');
  }, [load]);

  const firstSignal = useRef(refreshSignal);
  useEffect(() => {
    if (refreshSignal === firstSignal.current) return;
    void load('pull');
  }, [refreshSignal, load]);

  // Asked again every minute while the app is in front of someone, every 5 s during a backup.
  useEffect(() => {
    const delay = running ? BACKUP_POLL_MS : REFRESH_MS;
    let lastAsked = Date.now();
    const ask = () => {
      lastAsked = Date.now();
      void load('silent');
    };
    const timer = setInterval(() => {
      if (AppState.currentState === 'active') ask();
    }, delay);
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active' && Date.now() - lastAsked >= delay) ask();
    });
    return () => {
      clearInterval(timer);
      subscription.remove();
    };
  }, [running, load]);

  // The person hears when the backup they started is over (or taking longer than expected).
  useEffect(() => {
    if (!backupWatch || backupBusy) return;
    const progress = backupProgress(backupWatch, rawReport);
    if (progress === 'running') return;
    setBackupWatch(null);
    setNotice(
      progress === 'done'
        ? { text: t('boxHealth.backupDone'), tone: 'ok' }
        : progress === 'failed'
          ? { text: t('boxHealth.backupEndedFailed'), tone: 'warning' }
          : { text: t('boxHealth.backupTimeout'), tone: 'warning' },
    );
  }, [rawReport, backupWatch, backupBusy]);

  const startBackup = async () => {
    if (running) return;
    setBackupBusy(true);
    setNotice(null);
    const watch = watchBackup(rawReport);
    try {
      await mobileApi.runBoxHealthBackup(server, token);
      setBackupWatch(watch);
    } catch {
      setNotice({ text: t('boxHealth.backupFailed'), tone: 'warning' });
    } finally {
      setBackupBusy(false);
    }
  };

  const available = useMemo(() => new Set<BoxHealthDestination>([...places, 'backup']), [places]);
  const onAction = (destination: BoxHealthDestination) => {
    if (destination === 'backup') void startBackup();
    else onOpenPlace?.(destination);
  };

  if (loading && !report && !failed) return <BoxHealthSkeleton />;

  const banner = bannerOf(report, failed);
  const groups = report ? orderedGroups(report) : [];

  return (
    <View style={styles.root}>
      <VerdictBanner
        banner={banner}
        checkedAt={report?.checkedAt}
        checking={checking}
        onRetry={() => void load('manual')}
      />

      {report ? (
        <View style={styles.toolbar}>
          <PrimaryButton
            label={checking ? t('boxHealth.checking') : t('boxHealth.checkNow')}
            busy={checking}
            onPress={() => void load('manual')}
            icon={<RefreshCw size={18} color={colors.onDark} />}
          />
          <SecondaryButton
            label={
              backupBusy
                ? t('boxHealth.backupStarting')
                : running
                  ? t('boxHealth.backupRunning')
                  : t('boxHealth.backupNow')
            }
            busy={running}
            onPress={() => void startBackup()}
            icon={<DatabaseBackup size={18} color={colors.ink} />}
          />
        </View>
      ) : null}

      {backupWatch ? (
        <Card style={styles.notice}>
          <ActivityIndicator color={colors.navy} />
          <View style={styles.flex} accessibilityLiveRegion="polite">
            <Text style={styles.rowSentence}>{t('boxHealth.backupRunning')}</Text>
            <Text style={styles.muted}>{t('boxHealth.backupRunningHint')}</Text>
          </View>
        </Card>
      ) : notice ? (
        <Card>
          <View accessibilityLiveRegion="polite">
            <StateText label={notice.text} tone={TONE[notice.tone]} />
          </View>
        </Card>
      ) : null}

      {groups.map((group) => {
        const tone = groupTone(group.checks);
        const key = groupKey(group.id);
        const Icon = (key && groupIcon[key]) || Wrench;
        return (
          <Card key={group.id} rows>
            <View style={styles.groupHead} accessibilityRole="header">
              <Icon size={22} strokeWidth={1.8} color={colors.ink} />
              <View style={styles.groupCopy}>
                <Text style={styles.groupTitle}>
                  {key ? t(`boxHealth.groups.${key}`) : t('boxHealth.groups.other')}
                </Text>
                <StateText label={t(`boxHealth.groupSummary.${tone}`)} tone={TONE[tone]} />
              </View>
            </View>
            {group.checks.map((check, index) => (
              <CheckRow
                key={`${check.id}-${index}`}
                check={check}
                destination={actionDestination(check, available)}
                actionBusy={check.action === 'run-backup' && running}
                onAction={onAction}
              />
            ))}
          </Card>
        );
      })}

      {report ? (
        <TechnicalDetails
          report={rawReport ?? report}
          open={technicalOpen}
          onToggle={() => setTechnicalOpen((open) => !open)}
        />
      ) : null}
    </View>
  );
}

function VerdictBanner({
  banner,
  checkedAt,
  checking,
  onRetry,
}: {
  banner: BoxHealthBanner;
  checkedAt: string | undefined;
  checking: boolean;
  onRetry: () => void;
}) {
  const Icon = bannerIcon[banner];
  const title = t(`boxHealth.banner.${banner}.title`);
  const body = t(`boxHealth.banner.${banner}.body`);
  const time = banner === 'unavailable' ? null : checkedAtText(checkedAt);
  return (
    <Card style={styles.banner}>
      <View
        style={styles.bannerCopy}
        accessible
        accessibilityRole="summary"
        accessibilityLiveRegion="polite"
        accessibilityLabel={[title, body, time].filter(Boolean).join('. ')}
      >
        <Icon size={32} strokeWidth={1.8} color={toneColor(bannerTone(banner))} />
        <View>
          <Text style={styles.bannerTitle}>{title}</Text>
          {time ? <Text style={styles.muted}>{time}</Text> : null}
        </View>
        <Text style={styles.bannerBody}>{body}</Text>
      </View>
      {banner === 'unavailable' ? (
        <PrimaryButton
          label={t('boxHealth.retry')}
          busy={checking}
          onPress={onRetry}
          icon={<RefreshCw size={18} color={colors.onDark} />}
        />
      ) : null}
    </Card>
  );
}

function CheckRow({
  check,
  destination,
  actionBusy,
  onAction,
}: {
  check: BoxHealthCheck;
  destination: BoxHealthDestination | null;
  actionBusy: boolean;
  onAction: (destination: BoxHealthDestination) => void;
}) {
  // A point that could not be read stays neutral: it is neither good news nor a problem.
  const tone: Tone = check.level === 'unknown' ? 'neutral' : TONE[toneOf(check.level)];
  const Icon = iconFor(check);
  const sentence = checkSentence(check);
  const label = checkLabel(check);
  const level = levelLabel(check.level);
  return (
    <View style={styles.row}>
      <View
        style={styles.rowMain}
        accessible
        accessibilityLabel={`${label}. ${level}. ${sentence}`}
      >
        <Icon size={22} strokeWidth={1.8} color={tone === 'ok' ? colors.ink2 : toneColor(tone)} />
        <View style={styles.flex}>
          <Text style={styles.muted}>{label}</Text>
          <Text style={styles.rowSentence}>{sentence}</Text>
          {check.level !== 'ok' ? <StateText label={level} tone={tone} /> : null}
        </View>
      </View>
      {destination && check.action ? (
        <View style={styles.rowAction}>
          <SecondaryButton
            label={t(`boxHealth.actions.${check.action}`)}
            busy={actionBusy}
            onPress={() => onAction(destination)}
          />
        </View>
      ) : null}
    </View>
  );
}

function TechnicalDetails({
  report,
  open,
  onToggle,
}: {
  report: BoxHealthReport;
  open: boolean;
  onToggle: () => void;
}) {
  const checks = report.groups.flatMap((group) => group.checks);
  return (
    <Card style={styles.technical}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel={open ? t('boxHealth.technical.hide') : t('boxHealth.technical.show')}
        onPress={onToggle}
        style={({ pressed }) => [styles.technicalHeader, pressed && styles.pressed]}
      >
        <View style={styles.flex}>
          <Text style={styles.groupTitle}>{t('boxHealth.technical.title')}</Text>
          <Text style={styles.muted}>{t('boxHealth.technical.hint')}</Text>
        </View>
        {open ? (
          <ChevronUp size={20} color={colors.ink3} />
        ) : (
          <ChevronDown size={20} color={colors.ink3} />
        )}
      </Pressable>
      {open ? (
        <View style={styles.technicalBody}>
          {checks.map((check, index) => (
            <View key={`${check.id}-${index}`} style={styles.technicalBlock}>
              <Text selectable style={styles.technicalId}>
                {`${check.id} · ${check.level}${check.action ? ` · ${check.action}` : ''}`}
              </Text>
              {check.detail ? (
                <Text selectable style={styles.muted}>
                  {check.detail}
                </Text>
              ) : null}
              {technicalLines(check.params).map((line, row) => (
                <Text key={row} selectable style={styles.mono}>
                  {line}
                </Text>
              ))}
            </View>
          ))}
          <Text selectable style={[styles.mono, styles.technicalStamp]}>
            {`checkedAt ${report.checkedAt}`}
          </Text>
        </View>
      ) : null}
    </Card>
  );
}

function BoxHealthSkeleton() {
  const reduceMotion = useReduceMotion();
  const pulse = useRef(new Animated.Value(0.55)).current;
  useEffect(() => {
    if (reduceMotion) {
      pulse.setValue(0.7);
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, {
          toValue: 1,
          duration: 700,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
        Animated.timing(pulse, {
          toValue: 0.55,
          duration: 700,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [pulse, reduceMotion]);
  return (
    <Animated.View
      style={[styles.root, { opacity: pulse }]}
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={t('boxHealth.loading')}
    >
      <Card style={styles.banner}>
        <View style={[styles.skeletonLine, { width: '55%', height: 22 }]} />
        <View style={[styles.skeletonLine, { width: '90%' }]} />
      </Card>
      {[0, 1].map((card) => (
        <Card key={card} rows>
          <View style={[styles.skeletonLine, { width: '40%', height: 18, marginBottom: 14 }]} />
          {[0, 1, 2].map((row) => (
            <View key={row} style={styles.row}>
              <View style={[styles.skeletonLine, { width: '30%' }]} />
              <View style={[styles.skeletonLine, { width: '80%' }]} />
            </View>
          ))}
        </Card>
      ))}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  root: { gap: 16 },
  flex: { flex: 1, minWidth: 0, gap: 2 },
  pressed: { opacity: 0.55 },
  muted: { color: colors.ink3, fontSize: 14, lineHeight: 20 },
  banner: { gap: 16 },
  bannerCopy: { gap: 10 },
  bannerTitle: { color: colors.ink, fontSize: 22, lineHeight: 28, fontWeight: '600' },
  bannerBody: { color: colors.ink2, fontSize: 16, lineHeight: 23 },
  toolbar: { gap: 10 },
  notice: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  groupHead: { flexDirection: 'row', alignItems: 'flex-start', gap: 14, paddingBottom: 14 },
  groupCopy: { flex: 1, minWidth: 0, gap: 2 },
  groupTitle: { color: colors.ink, fontSize: 18, lineHeight: 24, fontWeight: '600' },
  row: { paddingVertical: 14, gap: 12, borderTopWidth: 1, borderTopColor: colors.line },
  rowMain: { flexDirection: 'row', alignItems: 'flex-start', gap: 14 },
  rowSentence: { color: colors.ink, fontSize: 16, lineHeight: 22 },
  rowAction: { marginLeft: 36, alignSelf: 'flex-start' },
  technical: { paddingVertical: 4 },
  technicalHeader: { minHeight: 64, flexDirection: 'row', alignItems: 'center', gap: 12 },
  technicalBody: { paddingBottom: 12, gap: 6 },
  technicalBlock: {
    paddingVertical: 10,
    borderTopWidth: 1,
    borderTopColor: colors.line,
    gap: 3,
  },
  technicalId: { color: colors.ink, fontSize: 14, lineHeight: 20, fontWeight: '600' },
  technicalStamp: { marginTop: 8, color: colors.ink3 },
  mono: {
    color: colors.ink2,
    fontSize: 13,
    lineHeight: 18,
    fontFamily: Platform.select({ ios: 'Menlo', default: 'monospace' }),
  },
  skeletonLine: { height: 14, borderRadius: 6, backgroundColor: colors.fill2 },
});
