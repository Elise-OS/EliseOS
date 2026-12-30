import { tvChannelByUrl, type ScreenCommand, type ScreenSnapshot } from '@elise/contracts';
import { useQuery } from '@tanstack/react-query';
import {
  CalendarDays,
  Camera,
  Globe,
  House,
  Image as ImageIcon,
  Mic,
  Minus,
  Monitor,
  MonitorCheck,
  Pause,
  Play,
  Plus,
  Power,
  Radio,
  Square,
  Tv,
  Users,
  Volume1,
  Wifi,
  type LucideIcon,
} from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { mobileApi, type ScreenTvStatus } from '../api';
import type { SavedServer } from '../discovery/types';
import { MobileScreenTabs } from './MobileScreenTabs';
import { TvChannelLogo } from './TvChannelLogo';
import { dateLocale } from '../i18n';
import { t } from '../i18n';
import { preloadMobileJitsi } from './jitsi-preload';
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
  Toggle,
  type Tone,
} from '../ui/panel';
import { Text } from '../ui/Text';

export function MobileScreenPanel({
  server,
  token,
  snapshot,
  onChanged,
}: {
  server: SavedServer;
  token: string;
  snapshot?: ScreenSnapshot;
  onChanged: () => void;
}) {
  const [statusOpen, setStatusOpen] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (snapshot?.jitsiUrl) void preloadMobileJitsi(snapshot.jitsiUrl);
  }, [snapshot?.jitsiUrl]);
  const tvStatusQuery = useQuery<ScreenTvStatus>({
    queryKey: ['elise', server.id, 'screen-tv'],
    queryFn: () => mobileApi.screenTvStatus(server, token),
    enabled: Boolean(snapshot?.grant.control),
    refetchInterval: 5_000,
  });
  const playback = snapshot?.state.playback;
  const currentMedia = playback?.mediaId
    ? (snapshot?.state.media.find((item) => item.id === playback.mediaId) ?? null)
    : null;
  const currentContent = snapshot?.state.call
    ? t('mobileScreenPanel.callInProgress')
    : playback?.asleep
      ? t('mobileScreenPanel.tvResting')
      : (currentMedia?.title ?? t('mobileScreenPanel.homeScreen'));
  const currentTvChannel =
    currentMedia?.kind === 'tv' ? tvChannelByUrl(currentMedia.url) : undefined;
  const playbackLabel = !snapshot
    ? t('mobileScreenPanel.loading')
    : !snapshot.online
      ? t('mobileScreenPanel.screenOffline')
      : snapshot.state.call
        ? t('mobileScreenPanel.onACall')
        : playback?.asleep
          ? t('mobileScreenPanel.resting')
          : playback?.paused
            ? t('mobileScreenPanel.paused')
            : currentMedia
              ? t('mobileScreenPanel.nowPlaying')
              : t('mobileScreenPanel.waiting');

  const tvStatus = tvStatusQuery.data;
  const nowSeconds = Date.now() / 1000;
  const displayFresh =
    typeof tvStatus?.display?.updatedAt === 'number' &&
    nowSeconds - tvStatus.display.updatedAt < 60;
  const videoOutputReady =
    displayFresh && Boolean(tvStatus?.display?.selected && tvStatus.display.mode);
  const connectedOutputs = tvStatus?.display?.connected ?? [];
  const videoOutputLabel = !tvStatus
    ? tvStatusQuery.isPending
      ? t('mobileScreenPanel.loading')
      : t('mobileScreenPanel.hdmiStatusUnavailable')
    : !tvStatus.installed
      ? t('mobileScreenPanel.videoAgentMissing')
      : !displayFresh
        ? t('mobileScreenPanel.hdmiStatusUnavailable')
        : videoOutputReady
          ? t('mobileScreenPanel.output', {
              selected: tvStatus.display?.selected,
              mode: tvStatus.display?.mode,
            })
          : connectedOutputs.length > 0
            ? t('mobileScreenPanel.detectedWithNoActiveMode', {
                connectedOutputs: connectedOutputs.join(', '),
              })
            : t('mobileScreenPanel.noVideoOutputDetected');
  const cecFresh =
    typeof tvStatus?.cec?.updatedAt === 'number' && nowSeconds - tvStatus.cec.updatedAt < 45;
  const cecReady =
    cecFresh &&
    tvStatus?.cec?.tvAcknowledged === true &&
    (playback?.asleep
      ? tvStatus.cec.asleepRequested === true
      : tvStatus.cec.activeSourceSent === true);
  const cecLabel = !tvStatus
    ? tvStatusQuery.isPending
      ? t('mobileScreenPanel.loading')
      : t('mobileScreenPanel.cecStatusUnavailable')
    : cecReady
      ? t('mobileScreenPanel.cecWorking')
      : t('mobileScreenPanel.cecToCheck');
  const selectedNetworkTv = tvStatus?.networkTv?.id ? tvStatus.networkTv : undefined;
  const networkStatusFresh =
    typeof tvStatus?.networkTvStatus?.updatedAt === 'number' &&
    nowSeconds - tvStatus.networkTvStatus.updatedAt < 30;
  const networkReachable = networkStatusFresh && tvStatus?.networkTvStatus?.reachable === true;
  const networkControlReady = Boolean(
    selectedNetworkTv && (networkReachable || tvStatus?.homeAssistantTv?.available === true),
  );
  const networkStatusLabel = !tvStatus
    ? tvStatusQuery.isPending
      ? t('mobileScreenPanel.loading')
      : t('mobileScreenPanel.networkStatusUnavailable')
    : !selectedNetworkTv
      ? t('mobileScreenPanel.networkTvNotPaired')
      : networkReachable
        ? t('mobileScreenPanel.networkReachable', { value: selectedNetworkTv.name ?? 'TV' })
        : tvStatus.homeAssistantTv?.available
          ? t('mobileScreenPanel.networkAvailableThroughHomeAssistant', {
              value: selectedNetworkTv.name ?? 'TV',
            })
          : t('mobileScreenPanel.networkOnStandby', { value: selectedNetworkTv.name ?? 'TV' });
  const tvReclaimReady = Boolean(cecReady || networkControlReady);
  const statusTone: Tone =
    snapshot?.online && videoOutputReady ? 'ok' : snapshot?.online ? 'warn' : 'alert';
  const statusLabel = !snapshot
    ? t('mobileScreenPanel.screenStatusUnavailable')
    : !snapshot.online
      ? t('mobileScreenPanel.screenOffline')
      : videoOutputReady
        ? t('mobileScreenPanel.tvConnected')
        : t('mobileScreenPanel.tvToCheck');

  const run = async (command: ScreenCommand) => {
    if (!snapshot?.grant.control || !snapshot.online || busy) return;
    setBusy(true);
    setError('');
    try {
      await mobileApi.screenCommand(server, token, command);
      onChanged();
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : t('mobileScreenPanel.theCommandWasNotSent'),
      );
    } finally {
      setBusy(false);
    }
  };

  const setCallConsent = async (consent: boolean) => {
    if (!snapshot?.grant.administer || busy) return;
    setBusy(true);
    setError('');
    try {
      await mobileApi.updateScreenSettings(server, token, { ...snapshot.state.settings, consent });
      onChanged();
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : t('mobileScreenPanel.theCommandWasNotSent'),
      );
    } finally {
      setBusy(false);
    }
  };

  const reclaimTv = async () => {
    if (!snapshot?.grant.control || busy) return;
    setBusy(true);
    setError('');
    try {
      await mobileApi.screenTvReclaim(server, token);
      await new Promise<void>((resolve) => setTimeout(resolve, 2500));
      await tvStatusQuery.refetch();
      onChanged();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('mobileScreenPanel.couldNotTakeOverThe'));
    } finally {
      setBusy(false);
    }
  };

  const stopped = playback?.paused || playback?.asleep;
  const CurrentIcon = !currentMedia
    ? House
    : currentMedia.kind === 'photo'
      ? ImageIcon
      : currentMedia.kind === 'stream'
        ? Radio
        : currentMedia.kind === 'tv'
          ? Tv
          : Play;
  const equipment: { icon: LucideIcon; text: string; ready: boolean }[] = [
    {
      icon: Camera,
      text: snapshot?.capabilities.camera
        ? t('mobileScreenPanel.equipment.cameraReady')
        : t('mobileScreenPanel.equipment.cameraNotReady'),
      ready: Boolean(snapshot?.capabilities.camera),
    },
    {
      icon: Mic,
      text: snapshot?.capabilities.microphone
        ? t('mobileScreenPanel.equipment.microphoneReady')
        : t('mobileScreenPanel.equipment.microphoneNotReady'),
      ready: Boolean(snapshot?.capabilities.microphone),
    },
    {
      icon: Globe,
      text: snapshot?.online
        ? t('mobileScreenPanel.equipment.kioskBrowserReady')
        : t('mobileScreenPanel.equipment.kioskBrowserNotReady'),
      ready: Boolean(snapshot?.online),
    },
    { icon: Tv, text: videoOutputLabel, ready: videoOutputReady },
    {
      icon: MonitorCheck,
      text: tvReclaimReady
        ? t('mobileScreenPanel.equipment.tvTakeoverReady')
        : t('mobileScreenPanel.equipment.tvTakeoverNotReady'),
      ready: tvReclaimReady,
    },
    { icon: Power, text: cecLabel, ready: cecReady },
    { icon: Wifi, text: networkStatusLabel, ready: networkControlReady },
  ];

  return (
    <View style={s.page}>
      <PageTitle
        over={t('mobileScreenPanel.householdScreen')}
        title={t('mobileScreenPanel.tvDisplay')}
        actions={
          <IconButton
            icon={Monitor}
            mark={statusTone}
            label={`${statusLabel}. ${t('mobileScreenPanel.showTheDetailedTvStatus')}`}
            onPress={() => setStatusOpen(true)}
          />
        }
      />

      <Card>
        <CardTitle
          title={t('mobileScreenPanel.onTheTvNow')}
          /* The name of the TV driven over the network, only when one is set up. */
          detail={[
            snapshot?.state.tvControl?.name,
            snapshot?.online ? t('mobileScreenPanel.online') : t('mobileScreenPanel.offline'),
          ]
            .filter(Boolean)
            .join(' · ')}
          action={
            <StateText
              label={
                snapshot?.paired ? t('mobileScreenPanel.paired') : t('mobileScreenPanel.toPrepare')
              }
              tone={snapshot?.paired ? 'ok' : 'neutral'}
            />
          }
        />
        <View style={s.playback}>
          {currentTvChannel ? (
            <TvChannelLogo channel={currentTvChannel} />
          ) : (
            <View style={s.playbackIcon}>
              <CurrentIcon size={24} strokeWidth={1.8} color={colors.ink2} />
            </View>
          )}
          <View style={s.flex}>
            <Text style={s.detail}>
              {currentMedia ? playbackLabel : t('mobileScreenPanel.onScreen')}
            </Text>
            <Text style={s.contentTitle}>{currentContent}</Text>
          </View>
        </View>
        {snapshot?.grant.control ? (
          <>
            {currentMedia ? (
              <View style={s.commands}>
                <View style={s.flex}>
                  <SecondaryButton
                    label={stopped ? t('mobileScreenPanel.resume') : t('mobileScreenPanel.pause')}
                    icon={
                      stopped ? (
                        <Play size={20} strokeWidth={1.8} color={colors.ink} />
                      ) : (
                        <Pause size={20} strokeWidth={1.8} color={colors.ink} />
                      )
                    }
                    disabled={busy || !snapshot.online || Boolean(snapshot.state.call)}
                    onPress={() => void run({ action: stopped ? 'resume' : 'pause' })}
                  />
                </View>
                <View style={s.flex}>
                  <SecondaryButton
                    label={t('mobileScreenPanel.stop')}
                    icon={<Square size={18} strokeWidth={1.8} color={colors.ink} />}
                    disabled={busy || !snapshot.online}
                    onPress={() => void run({ action: 'stop' })}
                  />
                </View>
              </View>
            ) : null}
            <View style={s.volume}>
              <View style={s.volumeIcon}>
                <Volume1 size={22} strokeWidth={1.8} color={colors.ink2} />
              </View>
              <Text style={s.volumeLabel}>{t('mobileScreenPanel.volume')}</Text>
              <IconButton
                filled
                icon={Minus}
                label={t('mobileScreenPanel.volumeDown')}
                disabled={busy}
                onPress={() =>
                  void run({ action: 'volume', volume: Math.max(0, (playback?.volume ?? 0) - 5) })
                }
              />
              <Text style={s.volumeValue}>{playback?.volume ?? 0}%</Text>
              <IconButton
                filled
                icon={Plus}
                label={t('mobileScreenPanel.volumeUp')}
                disabled={busy}
                onPress={() =>
                  void run({ action: 'volume', volume: Math.min(100, (playback?.volume ?? 0) + 5) })
                }
              />
            </View>
          </>
        ) : (
          <Text style={s.detail}>{t('mobileScreenPanel.tvControlsAreNotEnabled')}</Text>
        )}
      </Card>

      <MobileScreenTabs server={server} token={token} snapshot={snapshot} onChanged={onChanged} />

      {snapshot && (snapshot.visit || snapshot.agenda.length > 0) ? (
        <Card rows={snapshot.agenda.length > 0}>
          <CardTitle
            title={
              snapshot.visit
                ? t('mobileScreenPanel.nextAppointment')
                : t('mobileScreenPanel.upcomingSchedule')
            }
            detail={
              snapshot.visit
                ? t('mobileScreenPanel.visitFrom', { visitorName: snapshot.visit.visitorName })
                : undefined
            }
          />
          {snapshot.visit ? (
            <Text style={s.visitTime}>
              {new Date(snapshot.visit.startsAt).toLocaleString(dateLocale(), {
                timeZone: snapshot.timezone,
                weekday: 'long',
                day: 'numeric',
                month: 'long',
                hour: '2-digit',
                minute: '2-digit',
              })}
            </Text>
          ) : null}
          {snapshot.agenda.slice(0, 3).map((item, index) => (
            <Row
              key={item.id}
              first={index === 0}
              icon={item.type === 'visit' ? Users : CalendarDays}
              title={item.title}
              detail={new Date(item.startsAt).toLocaleDateString(dateLocale(), {
                timeZone: snapshot.timezone,
                day: 'numeric',
                month: 'short',
              })}
            />
          ))}
        </Card>
      ) : null}

      {error ? (
        <Text accessibilityRole="alert" style={s.error}>
          {error}
        </Text>
      ) : null}
      <BottomSheet
        visible={statusOpen}
        title={t('mobileScreenPanel.tvStatus')}
        detail={statusLabel}
        closeLabel={t('mobileScreenPanel.closeTheTvStatus')}
        onClose={() => setStatusOpen(false)}
        footer={
          snapshot?.grant.control ? (
            <PrimaryButton
              label={
                busy ? t('mobileScreenPanel.takingOver') : t('mobileScreenPanel.takeOverTheTv')
              }
              icon={<Power size={20} strokeWidth={1.8} color={colors.onDark} />}
              busy={busy}
              onPress={() => void reclaimTv()}
            />
          ) : undefined
        }
      >
        <View>
          {equipment.map(({ icon: Icon, text, ready }, index) => (
            <View key={index} style={[s.equipment, index > 0 && s.line]}>
              <Icon size={20} strokeWidth={1.8} color={ready ? colors.ink2 : colors.ink4} />
              <Text style={s.equipmentText}>{text}</Text>
              <View style={[s.dot, { backgroundColor: ready ? colors.okMid : colors.amber }]} />
            </View>
          ))}
        </View>
        {snapshot?.grant.administer ? (
          <View style={s.consent}>
            <View style={s.flex}>
              <Text style={s.contentTitle}>{t('mobileScreenPanel.allowVideoCalls')}</Text>
              <Text style={s.detail}>
                {snapshot.state.settings.consent
                  ? t('mobileScreenPanel.videoCallsAllowedHint')
                  : t('mobileScreenPanel.videoCallsBlockedHint')}
              </Text>
            </View>
            <Toggle
              label={t('mobileScreenPanel.allowVideoCalls')}
              value={snapshot.state.settings.consent}
              disabled={busy}
              onChange={(value) => void setCallConsent(value)}
            />
          </View>
        ) : null}
        {error ? (
          <Text accessibilityRole="alert" style={s.error}>
            {error}
          </Text>
        ) : null}
      </BottomSheet>
    </View>
  );
}

const s = StyleSheet.create({
  page: { gap: 16 },
  flex: { flex: 1 },
  detail: { color: colors.ink3, fontSize: 14, lineHeight: 20 },
  playback: {
    paddingTop: 6,
    paddingBottom: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  playbackIcon: {
    width: 52,
    height: 52,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.fill,
  },
  contentTitle: { color: colors.ink, fontSize: 17, lineHeight: 23, fontWeight: '600' },
  commands: { paddingBottom: 14, flexDirection: 'row', gap: 10 },
  volume: {
    paddingTop: 14,
    borderTopWidth: 1,
    borderTopColor: colors.line,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  volumeIcon: { flexShrink: 0 },
  volumeLabel: { flex: 1, color: colors.ink, fontSize: 16, fontWeight: '600' },
  volumeValue: {
    minWidth: 40,
    color: colors.ink,
    textAlign: 'center',
    fontSize: 16,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  visitTime: { paddingBottom: 6, color: colors.ink, fontSize: 16, lineHeight: 22 },
  error: { color: colors.alert, fontSize: 15, lineHeight: 21 },
  equipment: {
    minHeight: 48,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  line: { borderTopWidth: 1, borderTopColor: colors.line },
  equipmentText: { flex: 1, color: colors.ink, fontSize: 15, lineHeight: 21 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  consent: {
    paddingTop: 16,
    borderTopWidth: 1,
    borderTopColor: colors.line,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
});
