import type { HomeSummary } from '@elise/contracts';
import { useQuery } from '@tanstack/react-query';
import { ChevronDown, ChevronUp, Menu } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { mobileApi } from '../api';
import type { SavedServer } from '../discovery/types';
import { t } from '../i18n';
import { colors } from '../theme';
import {
  Card,
  CardTitle,
  Chips,
  EmptyText,
  IconButton,
  PageTitle,
  StateText,
  TextAction,
  Toggle,
  toneColor,
} from '../ui/panel';
import { Text } from '../ui/Text';
import {
  capabilityIcon,
  clockTime,
  dayLabel,
  differenceText,
  durationText,
  eventDescription,
  presenceSentence,
  sequenceSentence,
} from './activity-view';
import { relativeTime } from './formatters';
import { dateKeyInZone, shiftDate } from './homeDates';
import { TabScreen } from './TabScreen';

const PAGE = 8;

/** The moments of a day, and how it compares with another one. */
export function ActivityTab({
  server,
  token,
  timeZone,
  homeSummary,
  onRefresh,
  onOpenRoom,
  onOpenJournal,
  onOpenPages,
}: {
  server: SavedServer;
  token: string;
  timeZone: string;
  homeSummary?: HomeSummary | undefined;
  onRefresh: () => void | Promise<unknown>;
  onOpenRoom: (roomId: string) => void;
  onOpenJournal: () => void;
  onOpenPages: () => void;
}) {
  const today = dateKeyInZone(new Date(), timeZone);
  const [day, setDay] = useState(today);
  const [compare, setCompare] = useState(false);
  const [otherDay, setOtherDay] = useState('');
  const [expanded, setExpanded] = useState<string | null>(null);
  const [shown, setShown] = useState(PAGE);
  const daySummary = useQuery({
    queryKey: ['elise', server.id, 'activity-summary-day', day],
    queryFn: () => mobileApi.activitySummary(server, token, day),
  });
  const otherSummary = useQuery({
    queryKey: ['elise', server.id, 'activity-summary-day', otherDay],
    queryFn: () => mobileApi.activitySummary(server, token, otherDay),
    enabled: compare && Boolean(otherDay) && otherDay !== day,
  });
  const summary = daySummary.data;
  const other = otherSummary.data;
  const sequences = [...(summary?.sequences ?? [])].sort(
    (left, right) => Date.parse(right.startedAt) - Date.parse(left.startedAt),
  );
  const roomCount = (list: typeof sequences) => new Set(list.flatMap((one) => one.roomNames)).size;
  const minutes = (seconds: number) => Math.round(seconds / 60);
  const days = Array.from({ length: 7 }, (_, index) => shiftDate(today, -index));
  const shortDay = (value: string) =>
    value === today
      ? t('dashboardApp.today')
      : dayLabel(value, { weekday: 'short', day: 'numeric' });
  const liveAt =
    day === today
      ? (homeSummary?.latestPresence?.occurredAt ??
        homeSummary?.presence.lastEvidenceAt ??
        homeSummary?.presence.lastConfirmedAt ??
        homeSummary?.presence.detectedAt ??
        null)
      : null;
  const reliable = summary?.lastReliableActivity;

  useEffect(() => {
    setShown(PAGE);
    setExpanded(null);
  }, [day]);

  return (
    <TabScreen onRefresh={onRefresh}>
      <PageTitle
        title={t('dashboardApp.activity')}
        actions={
          <IconButton
            icon={Menu}
            label={t('dashboardApp.openTheOtherPages')}
            onPress={onOpenPages}
          />
        }
        detail={
          reliable
            ? t('dashboardApp.theLatestReliableActivityWas', {
                roomName: reliable.roomName,
                dashboardClock: clockTime(reliable.occurredAt, timeZone),
              })
            : t('dashboardApp.noReliableActivityCanSummarise')
        }
      />
      <Card style={styles.card}>
        <CardTitle
          title={t('dashboardApp.dailyMoments')}
          detail={dayLabel(day, { weekday: 'long', day: 'numeric', month: 'long' })}
        />
        <Chips
          scroll
          label={t('dashboardApp.dailyMoments')}
          options={days.map((value) => ({ value, label: shortDay(value) }))}
          value={day}
          onChange={(value) => {
            setDay(value);
            if (value === otherDay) setOtherDay('');
          }}
        />
        <View style={styles.stats}>
          <Stat value={String(sequences.length)} label={t('dashboardApp.momentsDetected')} />
          <Stat
            value={durationText(summary?.observedSeconds ?? 0)}
            label={t('dashboardApp.ofActivity')}
          />
          <Stat value={String(roomCount(sequences))} label={t('dashboardApp.roomsUsed')} />
        </View>
        <View style={styles.compare}>
          <Text style={styles.compareLabel}>{t('dashboardApp.compareWithAnotherDay')}</Text>
          <Toggle
            label={t('dashboardApp.compareWithAnotherDay')}
            value={compare}
            onChange={(on) => {
              setCompare(on);
              if (!on) setOtherDay('');
            }}
          />
        </View>
        {compare ? (
          <>
            <Chips
              scroll
              label={t('dashboardApp.compareWith')}
              options={days
                .filter((value) => value !== day)
                .map((value) => ({ value, label: shortDay(value) }))}
              value={otherDay}
              onChange={setOtherDay}
            />
            {otherDay ? (
              other ? (
                <View style={styles.stats}>
                  <Stat
                    value={differenceText(sequences.length - other.sequences.length)}
                    label={t('dashboardApp.momentsDetected')}
                  />
                  <Stat
                    value={differenceText(
                      minutes(summary?.observedSeconds ?? 0) - minutes(other.observedSeconds),
                      'min',
                    )}
                    label={t('dashboardApp.ofActivity')}
                  />
                  <Stat
                    value={differenceText(roomCount(sequences) - roomCount(other.sequences))}
                    label={t('dashboardApp.roomsUsed')}
                  />
                </View>
              ) : (
                <Text style={styles.note}>
                  {otherSummary.isPending
                    ? t('dashboardApp.comparing')
                    : t('dashboardApp.comparisonUnavailableForThisDay')}
                </Text>
              )
            ) : null}
          </>
        ) : null}
      </Card>
      <Card rows>
        <CardTitle title={t('dashboardApp.observedMoments')} />
        {liveAt && homeSummary ? (
          <View style={styles.moment}>
            <Text style={styles.time}>{clockTime(liveAt, timeZone)}</Text>
            <View style={styles.copy}>
              <Text style={styles.title}>{presenceSentence(homeSummary)}</Text>
              <StateText tone="ok" label={t('dashboardApp.rightNow')} />
            </View>
          </View>
        ) : null}
        {daySummary.isPending ? (
          <Text style={styles.note}>{t('dashboardApp.loadingMoments')}</Text>
        ) : null}
        {sequences.slice(0, shown).map((sequence, index) => {
          const open = expanded === sequence.id;
          const Chevron = open ? ChevronUp : ChevronDown;
          return (
            <View key={sequence.id} style={(index > 0 || liveAt) && styles.line}>
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ expanded: open }}
                style={({ pressed }) => [styles.moment, pressed && styles.pressed]}
                onPress={() => setExpanded(open ? null : sequence.id)}
              >
                <Text style={styles.time}>{clockTime(sequence.startedAt, timeZone)}</Text>
                <View style={styles.copy}>
                  <Text style={styles.title}>{sequenceSentence(sequence)}</Text>
                  <Text style={styles.note}>
                    {`${t('dashboardApp.eventsCount', { count: sequence.totalEventCount })} · ${
                      sequence.durationSeconds
                        ? t('dashboardApp.activityFor', {
                            dashboardDuration: durationText(sequence.durationSeconds),
                          })
                        : relativeTime(sequence.startedAt)
                    }`}
                  </Text>
                </View>
                <Chevron size={18} color={colors.ink4} />
              </Pressable>
              {open ? (
                <View style={styles.events}>
                  {sequence.hiddenEventCount > 0 ? (
                    <Text style={styles.note}>
                      {t('dashboardApp.repeatedEventsWereGrouped', {
                        hiddenEventCount: sequence.hiddenEventCount,
                      })}
                    </Text>
                  ) : null}
                  {sequence.events.map((event) => {
                    const Icon = capabilityIcon(event.capability);
                    return (
                      <Pressable
                        key={event.id}
                        accessibilityRole="button"
                        style={({ pressed }) => [styles.event, pressed && styles.pressed]}
                        onPress={() => onOpenRoom(event.roomId)}
                      >
                        <Icon size={20} strokeWidth={1.8} color={colors.ink2} />
                        <View style={styles.copy}>
                          <Text style={styles.eventTitle}>{eventDescription(event)}</Text>
                          <Text style={styles.note}>
                            {[
                              clockTime(event.occurredAt, timeZone),
                              event.roomName,
                              event.sensorName ?? t('dashboardApp.homeSensor'),
                            ].join(' · ')}
                          </Text>
                          {event.quality === 'good' ? null : (
                            <Text style={[styles.note, { color: toneColor('warn') }]}>
                              {t('dashboardApp.toConfirm')}
                            </Text>
                          )}
                        </View>
                      </Pressable>
                    );
                  })}
                </View>
              ) : null}
            </View>
          );
        })}
        {!daySummary.isPending && !sequences.length && !liveAt ? (
          <EmptyText title={t('dashboardApp.noReliableMomentMatchesThis')} />
        ) : null}
        {shown < sequences.length ? (
          <View style={styles.more}>
            <TextAction
              label={t('dashboardApp.showEarlierMoments')}
              onPress={() => setShown((value) => value + PAGE)}
            />
          </View>
        ) : summary?.hasMoreSequences ? (
          <View style={styles.more}>
            <Text style={styles.note}>{t('dashboardApp.olderEventsRemainAvailableIn')}</Text>
            <TextAction label={t('dashboardApp.openTheLog')} onPress={onOpenJournal} />
          </View>
        ) : null}
      </Card>
    </TabScreen>
  );
}

function Stat({ value, label }: { value: string; label: string }) {
  return (
    <View style={styles.stat}>
      <Text style={[styles.statValue, value.length > 6 && styles.statWord]}>{value}</Text>
      <Text style={styles.note}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { gap: 14 },
  stats: { flexDirection: 'row', gap: 12 },
  stat: { flex: 1, gap: 2 },
  statValue: { color: colors.ink, fontSize: 22, lineHeight: 28, fontWeight: '600' },
  statWord: { fontSize: 17 },
  compare: {
    minHeight: 52,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: colors.line,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  compareLabel: { flex: 1, color: colors.ink, fontSize: 16, lineHeight: 22 },
  line: { borderTopWidth: 1, borderTopColor: colors.line },
  moment: { minHeight: 60, paddingVertical: 12, flexDirection: 'row', gap: 14 },
  pressed: { opacity: 0.55 },
  time: {
    width: 46,
    color: colors.ink3,
    fontSize: 15,
    lineHeight: 22,
    fontVariant: ['tabular-nums'],
  },
  copy: { flex: 1, minWidth: 0, gap: 1 },
  title: { color: colors.ink, fontSize: 16, lineHeight: 22, fontWeight: '600' },
  note: { color: colors.ink3, fontSize: 14, lineHeight: 20 },
  events: { paddingLeft: 60, paddingBottom: 8 },
  event: { minHeight: 48, paddingVertical: 8, flexDirection: 'row', gap: 12 },
  eventTitle: { color: colors.ink, fontSize: 15, lineHeight: 21 },
  more: { paddingVertical: 12, gap: 4, borderTopWidth: 1, borderTopColor: colors.line },
});
