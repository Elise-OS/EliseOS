import type { HomePlan, SensorDevice } from '@elise/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Droplets,
  Flame,
  ShieldCheck,
  SlidersHorizontal,
  type LucideIcon,
} from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { Alert, Image, Platform, Pressable, StyleSheet, View } from 'react-native';
import { mobileApi, type AlertItem } from '../api';
import { activeServerUrl } from '../discovery/helpers';
import type { SavedServer } from '../discovery/types';
import { t } from '../i18n';
import { PrimaryButton, SecondaryButton, SetupNotice, SetupSegmented } from '../sensors/ui';
import { colors, radius } from '../theme';
import {
  BottomSheet,
  Card,
  CardTitle,
  Chips,
  EmptyText,
  PageTitle,
  Row,
  StateText,
  TextAction,
} from '../ui/panel';
import { Text, TextInput } from '../ui/Text';
import {
  alertExplanationText,
  alertStatusLabel,
  alertTitleText,
  alertTone,
  fullDate,
  isOngoing,
  numberFromPayload,
  safetyCoverage,
  safetyCoverageCopy,
  safetyCoverageTone,
  sensorEventText,
} from './alert-view';
import { relativeTime } from './formatters';
import { dateKeyInZone } from './homeDates';
import { TabScreen } from './TabScreen';

const PAGE = 8;
/** iOS does not open a second window while the first one is still sliding away. */
const SHEET_CLOSING_MS = Platform.OS === 'ios' ? 500 : 0;

type StatusFilter = 'ALL' | 'OPEN' | 'ACKNOWLEDGED' | 'RESOLVED';
type SeverityFilter = 'ALL' | AlertItem['severity'];
type NextStatus = 'ACKNOWLEDGED' | 'RESOLVED' | 'DISMISSED';

/** What the home noticed: its safety sensors, then the situations to look at. */
export function AlertsTab({
  server,
  token,
  items,
  onRefresh,
  onMore,
  hasMore,
  loadingMore,
  canManage,
  residentName,
  timezone,
  homePlan,
  sensorDevices,
  safetyLoading,
  onCall,
  onSettings,
}: {
  server: SavedServer;
  token: string;
  items: AlertItem[];
  onRefresh: () => void | Promise<unknown>;
  onMore: () => void;
  hasMore?: boolean;
  loadingMore: boolean;
  canManage: boolean;
  residentName: string;
  timezone: string;
  homePlan?: HomePlan;
  sensorDevices?: SensorDevice[];
  safetyLoading: boolean;
  onCall: () => Promise<void>;
  onSettings: () => void;
}) {
  const [filter, setFilter] = useState<StatusFilter>('ALL');
  const [showHistory, setShowHistory] = useState(false);
  const [severity, setSeverity] = useState<SeverityFilter>('ALL');
  const [room, setRoom] = useState('ALL');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [shown, setShown] = useState(PAGE);
  const [selected, setSelected] = useState<AlertItem | null>(null);
  const summary = useQuery({
    queryKey: ['elise', server.id, 'alert-summary'],
    queryFn: () => mobileApi.alertSummary(server, token),
  });
  const urgent = summary.data?.urgentCount ?? 0;
  const rooms = [
    ...new Map(items.flatMap((item) => (item.room ? [[item.room.id, item.room]] : []))).values(),
  ];
  const today = dateKeyInZone(new Date(), timezone);
  const matching = items.filter(
    (item) =>
      (filter === 'ALL' || (filter === 'RESOLVED' ? !isOngoing(item) : item.status === filter)) &&
      (severity === 'ALL' || item.severity === severity) &&
      (room === 'ALL' || item.room?.id === room),
  );
  const isCurrent = (item: AlertItem) =>
    isOngoing(item) || dateKeyInZone(new Date(item.openedAt), timezone) === today;
  const older = matching.filter((item) => !isCurrent(item));
  const filtered = showHistory ? older : matching.filter(isCurrent);
  const visible = filtered.slice(0, shown);
  const moreLoaded = filtered.length > visible.length;
  const extraFilters = Number(severity !== 'ALL') + Number(room !== 'ALL');
  const FilterChevron = filtersOpen ? ChevronUp : ChevronDown;

  useEffect(() => {
    setShown(PAGE);
  }, [filter, severity, room, showHistory]);

  const call = () => {
    setSelected(null);
    setTimeout(
      () =>
        void onCall().catch(() =>
          Alert.alert(t('dashboardApp.callUnavailable'), t('dashboardApp.theCallCannotBeStarted')),
        ),
      SHEET_CLOSING_MS,
    );
  };

  return (
    <TabScreen onRefresh={onRefresh}>
      <PageTitle
        title={t('dashboardApp.alerts')}
        actions={<TextAction label={t('dashboardApp.alertRules')} onPress={onSettings} />}
      />
      <Card rows>
        <CardTitle title={t('dashboardApp.homeSafetySensors')} />
        {(
          [
            ['fall_detection', ShieldCheck, t('dashboardApp.fallDetection')],
            ['smoke', Flame, t('dashboardApp.smokeDetection')],
            ['water_leak', Droplets, t('dashboardApp.waterLeakDetection')],
          ] as Array<['fall_detection' | 'smoke' | 'water_leak', LucideIcon, string]>
        ).map(([category, icon, title], index) => {
          const coverage =
            homePlan && sensorDevices ? safetyCoverage(homePlan, sensorDevices, category) : null;
          return (
            <Row
              key={category}
              first={index === 0}
              icon={icon}
              title={title}
              detail={safetyCoverageCopy(coverage, safetyLoading)}
              detailTone={safetyCoverageTone(coverage, safetyLoading)}
            />
          );
        })}
      </Card>
      <View style={styles.summary}>
        <StateText
          tone={summary.isError ? 'warn' : urgent ? 'alert' : 'ok'}
          label={
            summary.isError
              ? t('dashboardApp.urgentStatusUnavailable')
              : urgent
                ? t('dashboardApp.urgentAlertsOngoing', { count: urgent })
                : t('dashboardApp.noUrgentAlertsRightNow')
          }
        />
        <Text style={styles.note}>
          {showHistory
            ? t('dashboardApp.situationsInHistory', { count: visible.length })
            : t('dashboardApp.recentSituationsShown', { count: visible.length })}
        </Text>
      </View>
      <SetupSegmented<StatusFilter>
        label={t('dashboardApp.alerts')}
        value={filter}
        onChange={setFilter}
        options={[
          { value: 'ALL', label: showHistory ? t('dashboardApp.all') : t('dashboardApp.current') },
          { value: 'OPEN', label: t('dashboardApp.open') },
          { value: 'ACKNOWLEDGED', label: t('dashboardApp.acknowledged') },
          { value: 'RESOLVED', label: t('dashboardApp.resolved') },
        ]}
      />
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: filtersOpen }}
        style={({ pressed }) => [styles.filterToggle, pressed && styles.pressed]}
        onPress={() => setFiltersOpen((value) => !value)}
      >
        <SlidersHorizontal size={20} strokeWidth={1.8} color={colors.blue} />
        <Text style={styles.link}>
          {filtersOpen ? t('dashboardApp.hideFilters') : t('dashboardApp.filterAlerts')}
          {extraFilters ? ` (${extraFilters})` : ''}
        </Text>
        <FilterChevron size={18} color={colors.blue} />
      </Pressable>
      {filtersOpen ? (
        <Card style={styles.filters}>
          <CardTitle
            title={t('dashboardApp.refineAlerts')}
            detail={t('dashboardApp.results', { count: filtered.length })}
            action={
              extraFilters ? (
                <TextAction
                  label={t('dashboardApp.reset')}
                  onPress={() => {
                    setSeverity('ALL');
                    setRoom('ALL');
                  }}
                />
              ) : undefined
            }
          />
          <Text style={styles.label}>{t('dashboardApp.priority')}</Text>
          <Chips<SeverityFilter>
            label={t('dashboardApp.priority')}
            value={severity}
            onChange={setSeverity}
            options={[
              { value: 'ALL', label: t('dashboardApp.all') },
              { value: 'INFO', label: t('dashboardApp.information') },
              { value: 'ATTENTION', label: t('dashboardApp.needsAttention') },
              { value: 'URGENT', label: t('dashboardApp.urgent') },
            ]}
          />
          <Text style={[styles.label, styles.nextLabel]}>{t('dashboardApp.room')}</Text>
          <Chips
            scroll
            label={t('dashboardApp.room')}
            value={room}
            onChange={setRoom}
            options={[
              { value: 'ALL', label: t('dashboardApp.allRooms') },
              ...rooms.map(({ id, name }) => ({ value: id, label: name })),
            ]}
          />
        </Card>
      ) : null}
      <Card style={styles.list}>
        {visible.map((item, index) => {
          const tone = alertTone(item);
          return (
            <Pressable
              key={item.id}
              accessibilityRole="button"
              style={({ pressed }) => [
                styles.alert,
                index > 0 && styles.line,
                pressed && styles.pressed,
              ]}
              onPress={() => setSelected(item)}
            >
              <View style={styles.copy}>
                <View style={styles.meta}>
                  <StateText tone={tone} label={alertStatusLabel(item.status)} />
                  <Text style={styles.note}>{relativeTime(item.openedAt)}</Text>
                </View>
                <Text style={styles.title}>{alertTitleText(item)}</Text>
                <Text numberOfLines={2} style={styles.note}>
                  {alertExplanationText(item)}
                </Text>
              </View>
              <ChevronRight size={18} color={colors.ink4} />
            </Pressable>
          );
        })}
        {!visible.length ? (
          <EmptyText
            title={
              loadingMore
                ? showHistory
                  ? t('dashboardApp.loadingOlderSituations')
                  : t('dashboardApp.loadingSituations')
                : older.length && !showHistory
                  ? t('dashboardApp.noRecentOrOngoingAlerts')
                  : filter === 'RESOLVED'
                    ? t('dashboardApp.noAlertsInTheHistory')
                    : t('dashboardApp.noAlertsNeedYourAttention')
            }
          />
        ) : null}
        {moreLoaded || hasMore || older.length || showHistory ? (
          <View style={[styles.actions, visible.length > 0 && styles.line]}>
            {moreLoaded ? (
              <TextAction
                label={t('dashboardApp.show8MoreSituations')}
                onPress={() => setShown((count) => count + PAGE)}
              />
            ) : hasMore ? (
              <TextAction
                disabled={loadingMore}
                label={
                  loadingMore ? t('dashboardApp.loading') : t('dashboardApp.loadMoreSituations')
                }
                onPress={() => {
                  setShown(visible.length + PAGE);
                  onMore();
                }}
              />
            ) : null}
            {showHistory ? (
              <TextAction
                label={t('dashboardApp.backToCurrentSituations')}
                onPress={() => setShowHistory(false)}
              />
            ) : older.length ? (
              <TextAction
                label={`${t('dashboardApp.viewOlderSituations')} (${older.length})`}
                onPress={() => setShowHistory(true)}
              />
            ) : null}
          </View>
        ) : null}
      </Card>
      {selected ? (
        <AlertSheet
          key={selected.id}
          server={server}
          token={token}
          alert={selected}
          canManage={canManage}
          residentName={residentName}
          timezone={timezone}
          onCall={call}
          onClose={() => setSelected(null)}
        />
      ) : null}
    </TabScreen>
  );
}

/**
 * One alert: what was seen, then what to do about it. A question about an action takes the place
 * of the alert in the same sheet: two windows on top of each other do not show on an iPhone.
 */
function AlertSheet({
  server,
  token,
  alert,
  canManage,
  residentName,
  timezone,
  onCall,
  onClose,
}: {
  server: SavedServer;
  token: string;
  alert: AlertItem;
  canManage: boolean;
  residentName: string;
  timezone: string;
  onCall: () => void;
  onClose: () => void;
}) {
  const client = useQueryClient();
  const [step, setStep] = useState<'DETAIL' | 'CALL' | NextStatus>('DETAIL');
  const [reason, setReason] = useState('');
  const [snapshotVisible, setSnapshotVisible] = useState(false);
  const detail = useQuery({
    queryKey: ['elise', server.id, 'alert-detail', alert.id],
    queryFn: () => mobileApi.alertDetail(server, token, alert.id),
  });
  const transition = useMutation({
    mutationFn: ({ status, note }: { status: NextStatus; note?: string }) =>
      mobileApi.transitionAlert(server, token, alert.id, status, note),
    onSuccess: async () => {
      onClose();
      await client.invalidateQueries({ queryKey: ['elise', server.id] });
    },
  });
  const goTo = (next: typeof step) => {
    transition.reset();
    setStep(next);
  };
  const back = (
    <SecondaryButton
      label={t('dashboardApp.cancel')}
      disabled={transition.isPending}
      onPress={() => goTo('DETAIL')}
    />
  );
  const failure = transition.error ? (
    <SetupNotice tone="danger">{transition.error.message}</SetupNotice>
  ) : null;

  if (step === 'CALL')
    return (
      <BottomSheet
        title={t('dashboardApp.call2', { residentName })}
        onClose={onClose}
        footer={
          <>
            <PrimaryButton label={t('dashboardApp.startTheCall')} onPress={onCall} />
            {back}
          </>
        }
      >
        <Text style={styles.text}>{t('dashboardApp.theHomeScreenWillAnswer')}</Text>
      </BottomSheet>
    );
  if (step === 'ACKNOWLEDGED' || step === 'RESOLVED')
    return (
      <BottomSheet
        title={t('dashboardApp.confirmThisAction')}
        locked={transition.isPending}
        onClose={onClose}
        footer={
          <>
            <PrimaryButton
              label={
                step === 'ACKNOWLEDGED'
                  ? t('dashboardApp.acknowledge')
                  : t('dashboardApp.markAsResolved')
              }
              busy={transition.isPending}
              onPress={() => transition.mutate({ status: step })}
            />
            {back}
          </>
        }
      >
        <Text style={styles.text}>
          {step === 'ACKNOWLEDGED'
            ? t('dashboardApp.theAlertWillStayVisible')
            : t('dashboardApp.theAlertWillLeaveThe')}
        </Text>
        {failure}
      </BottomSheet>
    );
  if (step === 'DISMISSED')
    return (
      <BottomSheet
        title={t('dashboardApp.whyIsThisAlertFalse')}
        detail={t('dashboardApp.theAlertWillLeaveThe')}
        locked={transition.isPending}
        onClose={onClose}
        footer={
          <>
            <PrimaryButton
              label={t('dashboardApp.confirm')}
              busy={transition.isPending}
              disabled={!reason.trim()}
              onPress={() => transition.mutate({ status: 'DISMISSED', note: reason.trim() })}
            />
            {back}
          </>
        }
      >
        <TextInput
          accessibilityLabel={t('dashboardApp.whyIsThisAlertFalse')}
          value={reason}
          onChangeText={setReason}
          multiline
          maxLength={1000}
          placeholder={t('dashboardApp.describeWhatHappened')}
          placeholderTextColor={colors.ink4}
          selectionColor={colors.blue}
          style={styles.reason}
        />
        {failure}
      </BottomSheet>
    );

  const full = detail.data;
  const observations = full?.observations.filter((entry) => entry.quality !== 'INVALID') ?? [];
  const latest = observations[0];
  const measured = latest ? numberFromPayload(latest.payload) : null;
  const unit = full?.sensor?.unit ? ` ${full.sensor.unit}` : '';
  const timeline = [
    { id: 'opened', at: alert.openedAt, label: t('dashboardApp.situationDetected') },
    ...(full?.transitions ?? []).map((entry) => ({
      id: entry.id,
      at: entry.createdAt,
      label: `${alertStatusLabel(entry.to)}${entry.note ? ` · ${entry.note}` : ''}`,
    })),
    ...observations.slice(0, 3).map((entry) => {
      const value = numberFromPayload(entry.payload);
      return {
        id: entry.id,
        at: entry.occurredAt,
        label:
          value === null
            ? sensorEventText(entry.payload)
            : `${t('dashboardApp.reading')} ${value}${unit}`,
      };
    }),
  ].sort((left, right) => Date.parse(left.at) - Date.parse(right.at));
  const ongoing = isOngoing(alert);
  const next =
    canManage && alert.status === 'OPEN' ? 'ACKNOWLEDGED' : canManage ? 'RESOLVED' : null;
  const callLabel = t('dashboardApp.call', { residentName });

  return (
    <BottomSheet
      title={alertTitleText(alert)}
      detail={fullDate(alert.openedAt, timezone)}
      onClose={onClose}
      footer={
        ongoing ? (
          next ? (
            <>
              <PrimaryButton
                label={
                  next === 'ACKNOWLEDGED'
                    ? t('dashboardApp.acknowledge')
                    : t('dashboardApp.markAsResolved')
                }
                onPress={() => goTo(next)}
              />
              <SecondaryButton label={callLabel} onPress={() => goTo('CALL')} />
            </>
          ) : (
            <PrimaryButton label={callLabel} onPress={() => goTo('CALL')} />
          )
        ) : undefined
      }
    >
      <StateText tone={alertTone(alert)} label={alertStatusLabel(alert.status)} />
      <View style={styles.block}>
        <Text style={styles.blockTitle}>{t('dashboardApp.whatWasObserved')}</Text>
        <Text style={styles.text}>{alertExplanationText(alert)}</Text>
        {alert.room?.name ? (
          <Text style={styles.note}>
            {t('dashboardApp.room3')} {alert.room.name}
          </Text>
        ) : null}
        {alert.type === 'INACTIVITY' && alert.lastMovement ? (
          <Text style={styles.note}>
            {t('dashboardApp.lastReliableMovement')}{' '}
            {fullDate(alert.lastMovement.occurredAt, timezone)}
            {alert.lastMovement.roomName ? ` · ${alert.lastMovement.roomName}` : ''}
          </Text>
        ) : null}
        {detail.isPending ? (
          <Text style={styles.note}>{t('dashboardApp.loadingObservations')}</Text>
        ) : null}
        {full?.sensor ? (
          <Text style={styles.note}>
            {t('dashboardApp.sensor')} {full.sensor.sourceName ?? full.sensor.capability}
            {measured === null ? '' : ` · ${measured}${unit}`}
            {latest ? ` · ${relativeTime(latest.occurredAt)}` : ''}
          </Text>
        ) : null}
      </View>
      {alert.cameraSnapshots?.length ? (
        snapshotVisible ? (
          <View style={styles.block}>
            <Image
              accessibilityLabel={t('dashboardApp.showTheRoomSnapshot')}
              style={styles.snapshot}
              source={{
                uri: `${activeServerUrl(server)}/api/v1/alerts/${alert.id}/snapshot`,
                headers: { Authorization: `Bearer ${token}` },
              }}
            />
            <Text style={styles.note}>{t('dashboardApp.localImageDeletedAutomaticallyAfter')}</Text>
          </View>
        ) : (
          <SecondaryButton
            label={t('dashboardApp.showTheRoomSnapshot')}
            onPress={() => setSnapshotVisible(true)}
          />
        )
      ) : null}
      {timeline.length > 1 ? (
        <View style={styles.block}>
          <Text style={styles.blockTitle}>{t('dashboardApp.timeline')}</Text>
          {timeline.map((entry, index) => (
            <View key={entry.id} style={[styles.moment, index > 0 && styles.line]}>
              <Text style={styles.momentText}>{entry.label}</Text>
              <Text style={styles.note}>{fullDate(entry.at, timezone)}</Text>
            </View>
          ))}
        </View>
      ) : null}
      {ongoing && canManage ? (
        <View style={styles.block}>
          {next === 'ACKNOWLEDGED' ? (
            <Row first title={t('dashboardApp.markAsResolved')} onPress={() => goTo('RESOLVED')} />
          ) : null}
          <Row
            first={next !== 'ACKNOWLEDGED'}
            title={t('dashboardApp.reportAFalseAlarm')}
            onPress={() => goTo('DISMISSED')}
          />
        </View>
      ) : null}
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  summary: { gap: 4 },
  note: { color: colors.ink3, fontSize: 14, lineHeight: 20 },
  link: { color: colors.blue, fontSize: 15, lineHeight: 21, fontWeight: '600' },
  filterToggle: {
    minHeight: 44,
    marginVertical: -6,
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  pressed: { opacity: 0.55 },
  filters: { gap: 10 },
  label: { color: colors.ink, fontSize: 15, lineHeight: 20, fontWeight: '600' },
  nextLabel: { marginTop: 8 },
  list: { paddingVertical: 4 },
  alert: { paddingVertical: 14, flexDirection: 'row', alignItems: 'center', gap: 12 },
  line: { borderTopWidth: 1, borderTopColor: colors.line },
  copy: { flex: 1, minWidth: 0, gap: 2 },
  meta: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  title: { color: colors.ink, fontSize: 16, lineHeight: 22, fontWeight: '600' },
  actions: { paddingVertical: 12, gap: 8 },
  text: { color: colors.ink2, fontSize: 16, lineHeight: 23 },
  block: { gap: 4 },
  blockTitle: { color: colors.ink, fontSize: 17, lineHeight: 23, fontWeight: '600' },
  moment: { paddingVertical: 10, gap: 1 },
  momentText: { color: colors.ink, fontSize: 15, lineHeight: 21 },
  snapshot: {
    width: '100%',
    aspectRatio: 16 / 9,
    borderRadius: radius.control,
    backgroundColor: colors.fill2,
  },
  reason: {
    minHeight: 120,
    padding: 14,
    borderRadius: radius.control,
    borderWidth: 1,
    borderColor: colors.lineStrong,
    backgroundColor: colors.surface,
    color: colors.ink,
    fontSize: 16,
    lineHeight: 23,
    textAlignVertical: 'top',
  },
});
