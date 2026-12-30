import type { HomeSummary, ScheduleItem, ScreenSnapshot } from '@elise/contracts';
import { useQuery } from '@tanstack/react-query';
import { Bell, CalendarHeart, CirclePlay, Phone, TriangleAlert, Tv } from 'lucide-react-native';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { mobileApi, type ActivityItem, type Overview } from '../api';
import type { SavedServer } from '../discovery/types';
import { t, type Language } from '../i18n';
import { PrimaryButton, SecondaryButton } from '../sensors/ui';
import { colors } from '../theme';
import {
  BottomSheet,
  Card,
  CardTitle,
  IconButton,
  PageTitle,
  Row,
  StateText,
  TextAction,
} from '../ui/panel';
import { Text } from '../ui/Text';
import { capabilityIcon, clockTime, dayLabel } from './activity-view';
import { friendlyValue, relativeTime, roomOf } from './formatters';
import { dayNarrative, landmarks, presenceText, roomLabel, type Landmark } from './home-view';
import { dateKeyInZone, shiftDate } from './homeDates';
import { caregiverPresenceCopy } from './presence-copy';
import { TabScreen } from './TabScreen';

type Page = 'activity' | 'house' | 'alerts' | 'screen' | 'journal';

/** The first page: how the person is doing now, and what the day looked like. */
export function MobileWelcomePanel({
  server,
  token,
  userName,
  locale,
  overview,
  homeSummary,
  screen,
  schedule,
  activity,
  connectionAvailable,
  onStartCall,
  currentUserId,
  onRejoinCall,
  onEndOngoingCall,
  onRefresh,
  onNavigate,
}: {
  server: SavedServer;
  token: string;
  userName: string;
  locale: Language;
  overview?: Overview;
  homeSummary?: HomeSummary;
  screen?: ScreenSnapshot;
  schedule: ScheduleItem[];
  activity: ActivityItem[];
  connectionAvailable: boolean;
  onStartCall: () => Promise<void>;
  currentUserId?: string;
  onRejoinCall: () => void;
  onEndOngoingCall: () => Promise<void>;
  onRefresh: () => void | Promise<unknown>;
  onNavigate: (page: Page) => void;
}) {
  const [now, setNow] = useState(() => new Date());
  const [callSheet, setCallSheet] = useState<'CONFIRM' | 'ONGOING' | null>(null);
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 15_000);
    return () => clearInterval(timer);
  }, []);

  const timezone = homeSummary?.timezone ?? screen?.timezone ?? 'Europe/Paris';
  const time = (value: string) => clockTime(value, timezone);
  const today = dateKeyInZone(now, timezone);
  const previousDate = shiftDate(today, -1);
  const previousSummary = useQuery({
    queryKey: ['elise', server.id, 'activity-summary-day', previousDate],
    queryFn: () => mobileApi.activitySummary(server, token, previousDate),
    enabled: Boolean(homeSummary),
  });
  const todaySummary = useQuery({
    queryKey: ['elise', server.id, 'activity-summary-day', today],
    queryFn: () => mobileApi.activitySummary(server, token, today),
    enabled: Boolean(homeSummary),
  });

  const resident =
    homeSummary?.residentName || overview?.home?.resident || screen?.resident || 'Élise';
  const firstName = userName.trim().split(/\s+/)[0] || userName;
  const playing = playingOnTv(screen);
  const appointment = nextAppointment(schedule, now, timezone);
  const appointmentDay =
    appointment && dateKeyInZone(new Date(appointment.startsAt), timezone) === today
      ? t('mobileWelcomePanel.today')
      : t('mobileWelcomePanel.tomorrow');
  // locale: these are texts in the chosen language.
  const marks = useMemo(() => (homeSummary ? landmarks(homeSummary) : []), [homeSummary, locale]);
  const recentEvents = [...activity]
    .filter(({ capability }) => capability !== 'illuminance')
    .sort((a, b) => Date.parse(b.occurredAt) - Date.parse(a.occurredAt))
    .slice(0, 5);

  const canStartCall = Boolean(
    connectionAvailable &&
    screen?.grant.call &&
    screen.online &&
    !screen.state.call &&
    screen.state.settings.consent,
  );
  // A call already running keeps the button usable: it explains the call instead of greying out.
  const ongoingCall = connectionAvailable && screen?.grant.call ? screen.state.call : null;
  const latest = homeSummary?.latestPresence;
  const latestRoom = homeSummary?.rooms.find(({ id }) => id === latest?.roomId);

  return (
    <>
      <TabScreen onRefresh={onRefresh}>
        <View style={styles.head}>
          <PageTitle
            over={dayLabel(today, {
              weekday: 'long',
              day: 'numeric',
              month: 'long',
              year: 'numeric',
            })}
            title={`${t('mobileWelcomePanel.hello')} ${firstName},`}
            actions={
              <>
                <IconButton
                  icon={Bell}
                  label={
                    homeSummary?.alert
                      ? t('mobileWelcomePanel.alertsAnItemNeedsAttention')
                      : t('mobileWelcomePanel.alerts')
                  }
                  hint={t('mobileWelcomePanel.opensTheAlertsPage')}
                  mark={homeSummary?.alert ? 'warn' : undefined}
                  onPress={() => onNavigate('alerts')}
                />
                {screen?.grant.call ? (
                  <IconButton
                    icon={Phone}
                    label={t('mobileWelcomePanel.call', { resident })}
                    hint={t('mobileWelcomePanel.opensAConfirmationBeforeStarting')}
                    mark={ongoingCall ? 'ok' : undefined}
                    disabled={!canStartCall && !ongoingCall}
                    onPress={() => setCallSheet(ongoingCall ? 'ONGOING' : 'CONFIRM')}
                  />
                ) : null}
              </>
            }
          />
          <View style={styles.watch}>
            <Text style={styles.watchText}>
              {t('mobileWelcomePanel.eliseIsWatchingOver', { resident })}
            </Text>
            <StateText
              tone={connectionAvailable ? 'ok' : 'alert'}
              label={
                connectionAvailable
                  ? t('mobileWelcomePanel.online')
                  : t('mobileWelcomePanel.offline')
              }
            />
          </View>
        </View>

        {playing || appointment ? (
          <Card style={styles.lines}>
            {playing ? (
              <Row
                first
                icon={Tv}
                title={playing}
                detail={t('mobileWelcomePanel.nowPlayingOnTv')}
                trailing={<CirclePlay size={22} strokeWidth={1.8} color={colors.ink3} />}
              />
            ) : null}
            {appointment ? (
              <Row
                first={!playing}
                icon={CalendarHeart}
                title={appointment.title}
                detail={t('mobileWelcomePanel.appointment', { appointmentDay })}
                trailing={<Text style={styles.time}>{time(appointment.startsAt)}</Text>}
              />
            ) : null}
          </Card>
        ) : null}

        <Card rows={Boolean(homeSummary?.alert)}>
          <CardTitle
            title={t('mobileWelcomePanel.rightNow')}
            action={homeSummary ? <Text style={styles.time}>{time(homeSummary.to)}</Text> : null}
          />
          {homeSummary ? (
            <>
              <Text style={styles.presence}>{presenceText(homeSummary)}</Text>
              {latest && latestRoom ? (
                <Text style={styles.detail}>
                  {t('mobileWelcomePanel.lastDetectedInAt', {
                    roomLabel: roomLabel(latestRoom),
                    time: time(latest.occurredAt),
                  })}
                </Text>
              ) : null}
              {homeSummary.alert ? (
                <View style={styles.alert}>
                  <Row
                    icon={TriangleAlert}
                    title={homeSummary.alert.title}
                    accessibilityLabel={[homeSummary.alert.title, homeSummary.alert.roomName]
                      .filter(Boolean)
                      .join(' · ')}
                    onPress={() => onNavigate('alerts')}
                  >
                    <StateText
                      tone="warn"
                      label={homeSummary.alert.roomName || t('mobileWelcomePanel.alerts')}
                    />
                  </Row>
                </View>
              ) : null}
            </>
          ) : (
            <Text style={styles.text}>{t('mobileWelcomePanel.homeInformationIsUnavailable')}</Text>
          )}
          {homeSummary ? null : (
            <Text style={styles.detail}>{caregiverPresenceCopy(null).detail}</Text>
          )}
        </Card>

        <Card rows>
          <CardTitle title={t('mobileWelcomePanel.sDay', { split: resident.split(/\s+/)[0] })} />
          <Text style={[styles.text, styles.narrative]}>
            {homeSummary
              ? dayNarrative(homeSummary, todaySummary.data, previousSummary.data)
              : t('mobileWelcomePanel.theDaySSummaryIs')}
          </Text>
          <Row
            title={t('mobileWelcomePanel.viewAllActivity')}
            onPress={() => onNavigate('activity')}
          />
        </Card>

        <Card rows={marks.length > 0}>
          <CardTitle title={t('mobileWelcomePanel.dailyEssentials')} />
          {marks.length ? (
            <View style={styles.marks}>
              {marks.map((mark, index) => (
                <Mark
                  key={mark.id}
                  mark={mark}
                  line={index > 1}
                  onPress={() => onNavigate('house')}
                />
              ))}
            </View>
          ) : (
            <Text style={styles.text}>{t('mobileWelcomePanel.dailyEssentialsWillAppearHere')}</Text>
          )}
        </Card>

        <Card rows={recentEvents.length > 0}>
          <CardTitle
            title={t('mobileWelcomePanel.latestEvents')}
            action={
              <TextAction
                label={t('mobileWelcomePanel.viewAll')}
                onPress={() => onNavigate('activity')}
              />
            }
          />
          {recentEvents.map((item, index) => (
            <Row
              key={item.id}
              first={index === 0}
              icon={capabilityIcon(item.capability)}
              title={`${capabilityLabel(item.capability)} · ${roomOf(item)}`}
              detail={friendlyValue(item.payload) ?? relativeTime(item.occurredAt)}
              trailing={<Text style={styles.time}>{time(item.occurredAt)}</Text>}
            />
          ))}
          {recentEvents.length ? null : (
            <Text style={styles.text}>{t('mobileWelcomePanel.noRecentEvents')}</Text>
          )}
        </Card>
      </TabScreen>
      {callSheet === 'CONFIRM' ? (
        <CallConfirmSheet
          resident={resident}
          ready={canStartCall}
          onStart={onStartCall}
          onClose={() => setCallSheet(null)}
        />
      ) : null}
      {callSheet === 'ONGOING' ? (
        <OngoingCallSheet
          text={
            ongoingCall
              ? ongoingCall.userId === currentUserId
                ? t('mobileWelcomePanel.yourCallIsStillOpen', {
                    resident,
                    time: time(new Date(ongoingCall.createdAt).toISOString()),
                  })
                : t('mobileWelcomePanel.someoneIsCalling', {
                    name: ongoingCall.name,
                    resident,
                    time: time(new Date(ongoingCall.createdAt).toISOString()),
                  })
              : t('mobileWelcomePanel.theCallHasEnded')
          }
          mine={Boolean(ongoingCall && ongoingCall.userId === currentUserId)}
          onEnd={onEndOngoingCall}
          onRejoin={onRejoinCall}
          onClose={() => setCallSheet(null)}
        />
      ) : null}
    </>
  );
}

/** What the television shows now, if it plays something. */
function playingOnTv(screen: ScreenSnapshot | undefined) {
  const playback = screen?.state.playback;
  if (!screen?.online || screen.state.call || !playback?.mediaId) return null;
  if (playback.paused || playback.asleep) return null;
  const media = screen.state.media.find(({ id }) => id === playback.mediaId);
  if (!media) return null;
  return (
    media.title.trim() ||
    (media.kind === 'photo'
      ? t('mobileWelcomePanel.photoSlideshow')
      : t('mobileWelcomePanel.nowPlaying'))
  );
}

/** The next appointment of today or tomorrow. */
function nextAppointment(schedule: ScheduleItem[], now: Date, timezone: string) {
  const today = dateKeyInZone(now, timezone);
  const tomorrow = shiftDate(today, 1);
  return schedule
    .filter((item) => {
      if (item.type !== 'APPOINTMENT') return false;
      const startsAt = Date.parse(item.startsAt);
      if (!Number.isFinite(startsAt)) return false;
      const endsAt = item.endsAt ? Date.parse(item.endsAt) : startsAt;
      const day = dateKeyInZone(new Date(startsAt), timezone);
      return endsAt >= now.getTime() && (day === today || day === tomorrow);
    })
    .sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt))[0];
}

function Mark({ mark, line, onPress }: { mark: Landmark; line: boolean; onPress: () => void }) {
  const Icon = mark.icon;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${mark.title}. ${mark.value}. ${mark.detail}`}
      onPress={onPress}
      style={({ pressed }) => [styles.mark, line && styles.markLine, pressed && styles.pressed]}
    >
      <View style={styles.markHead}>
        <Icon size={22} strokeWidth={1.8} color={colors.ink2} />
        {mark.available === null ? null : (
          <View
            style={[
              styles.dot,
              { backgroundColor: mark.available ? colors.okMid : colors.lineStrong },
            ]}
          />
        )}
      </View>
      <Text style={styles.markTitle}>{mark.title}</Text>
      <Text style={[styles.markValue, mark.available === null && styles.markWaiting]}>
        {mark.value}
      </Text>
      <Text style={styles.markDetail}>{mark.detail}</Text>
    </Pressable>
  );
}

function CallConfirmSheet({
  resident,
  ready,
  onStart,
  onClose,
}: {
  resident: string;
  ready: boolean;
  onStart: () => Promise<void>;
  onClose: () => void;
}) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const start = async () => {
    if (!ready || pending) return;
    setPending(true);
    setError('');
    try {
      await onStart();
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('mobileWelcomePanel.theCallCouldNotBe'));
      setPending(false);
    }
  };
  return (
    <BottomSheet
      title={`${t('mobileWelcomePanel.call2')} ${resident} ?`}
      closeLabel={t('mobileWelcomePanel.closeCallConfirmation')}
      locked={pending}
      onClose={onClose}
      footer={
        <>
          <PrimaryButton
            label={pending ? t('mobileWelcomePanel.starting') : t('mobileWelcomePanel.confirm')}
            disabled={!ready || pending}
            onPress={() => void start()}
          />
          <SecondaryButton
            label={t('mobileWelcomePanel.cancel')}
            disabled={pending}
            onPress={onClose}
          />
        </>
      }
    >
      <Text style={styles.text}>{t('mobileWelcomePanel.theCallWillStartFrom', { resident })}</Text>
      <SheetError text={error} />
    </BottomSheet>
  );
}

/** A call is already running: rejoin it or end it when it is ours, else know who is calling. */
function OngoingCallSheet({
  text,
  mine,
  onEnd,
  onRejoin,
  onClose,
}: {
  text: string;
  mine: boolean;
  onEnd: () => Promise<void>;
  onRejoin: () => void;
  onClose: () => void;
}) {
  const [ending, setEnding] = useState(false);
  const [error, setError] = useState('');
  const end = async () => {
    if (ending) return;
    setEnding(true);
    setError('');
    try {
      await onEnd();
      onClose();
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : t('mobileWelcomePanel.theCallCouldNotBeEnded'),
      );
      setEnding(false);
    }
  };
  return (
    <BottomSheet
      title={t('mobileWelcomePanel.aCallIsInProgress')}
      closeLabel={t('mobileWelcomePanel.close')}
      locked={ending}
      onClose={onClose}
      footer={
        mine ? (
          <>
            <PrimaryButton
              label={t('mobileWelcomePanel.rejoin')}
              disabled={ending}
              onPress={() => {
                onClose();
                onRejoin();
              }}
            />
            <SecondaryButton
              label={
                ending ? t('mobileWelcomePanel.endingTheCall') : t('mobileWelcomePanel.endTheCall')
              }
              disabled={ending}
              onPress={() => void end()}
            />
          </>
        ) : (
          <PrimaryButton label={t('mobileWelcomePanel.close')} onPress={onClose} />
        )
      }
    >
      <Text style={styles.text}>{text}</Text>
      <SheetError text={error} />
    </BottomSheet>
  );
}

function SheetError({ text }: { text: string }) {
  if (!text) return null;
  return (
    <Text accessibilityRole="alert" style={styles.error}>
      {text}
    </Text>
  );
}

function capabilityLabel(capability: string) {
  return (
    (
      {
        motion: t('mobileWelcomePanel.motion'),
        occupancy: t('mobileWelcomePanel.presence'),
        person_presence: t('mobileWelcomePanel.presence'),
        contact: t('mobileWelcomePanel.opening'),
        temperature: t('mobileWelcomePanel.temperature'),
        humidity: t('mobileWelcomePanel.humidity'),
        power: t('mobileWelcomePanel.power'),
        energy: t('mobileWelcomePanel.energy'),
        button: t('mobileWelcomePanel.callButton'),
      } as Record<string, string>
    )[capability] ?? capability
  );
}

const styles = StyleSheet.create({
  head: { gap: 6 },
  watch: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  watchText: { flex: 1, color: colors.ink3, fontSize: 16, lineHeight: 23 },
  lines: { paddingVertical: 4 },
  time: { color: colors.ink3, fontSize: 15, lineHeight: 24, fontVariant: ['tabular-nums'] },
  presence: { color: colors.ink, fontSize: 24, lineHeight: 31, fontWeight: '600' },
  detail: { marginTop: 4, color: colors.ink3, fontSize: 15, lineHeight: 21 },
  text: { color: colors.ink2, fontSize: 16, lineHeight: 24 },
  narrative: { marginBottom: 12 },
  alert: { marginTop: 14 },
  marks: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 18 },
  mark: { flexBasis: '45%', flexGrow: 1, paddingTop: 12, paddingBottom: 14 },
  markLine: { borderTopWidth: 1, borderTopColor: colors.line },
  markHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  markTitle: { marginTop: 8, color: colors.ink3, fontSize: 14, lineHeight: 20 },
  markValue: { color: colors.ink, fontSize: 17, lineHeight: 23, fontWeight: '600' },
  markWaiting: { color: colors.ink3, fontWeight: '500' },
  markDetail: { color: colors.ink3, fontSize: 14, lineHeight: 19 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  pressed: { opacity: 0.55 },
  error: { color: colors.alert, fontSize: 15, lineHeight: 21 },
});
