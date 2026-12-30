import { tvChannelLineup, youtubeVideoId } from '@elise/contracts';
import type {
  ScreenMedia,
  ScreenPodcastEpisode,
  ScreenPodcastSearchResult,
  ScreenScheduledContentInput,
  ScreenSettings,
  ScreenSnapshot,
  TvChannel,
  TvChannelId,
} from '@elise/contracts';
import * as ImageManipulator from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import {
  AlarmClock,
  CalendarDays,
  Check,
  ChevronDown,
  ChevronUp,
  CircleMinus,
  CirclePlay,
  Clock,
  Headphones,
  ImagePlus,
  Images,
  MessageSquareText,
  Minus,
  Play,
  Plus,
  Radio,
  Search,
  Trash2,
  Tv,
  X,
  type LucideIcon,
} from 'lucide-react-native';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  Image,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';
import { mobileApi, type ScreenRadioStation } from '../api';
import type { SavedServer } from '../discovery/types';
import { activeServerUrl } from '../discovery/helpers';
import { dateLocale } from '../locale';
import { t } from '../i18n';
import { MobileScreenPrograms } from './MobileScreenPrograms';
import { TvChannelLogo } from './TvChannelLogo';
import { PrimaryButton, SecondaryButton } from '../sensors/ui';
import { colors, radius } from '../theme';
import { PickerButton, useDateTimePicker } from '../ui/date-time';
import { fieldInput } from '../ui/Field';
import { Card, CardTitle, Chips, EmptyText, IconButton, TextAction } from '../ui/panel';
import { Text, TextInput } from '../ui/Text';

const messageEmojis = ['❤️', '😊', '🥰', '😘', '🌸', '☀️', '🎂', '👏', '💐', '👋', '✨', '☕'];
const favoriteMessages = () => [
  {
    emoji: '☀️',
    label: t('mobileScreenTabs.goodDay'),
    message: t('mobileScreenTabs.haveALovelyDayThinking'),
  },
  {
    emoji: '📅',
    label: t('mobileScreenTabs.appointment'),
    message: t('mobileScreenTabs.donTForgetYourAppointment'),
  },
  {
    emoji: '🏡',
    label: t('mobileScreenTabs.onOurWay'),
    message: t('mobileScreenTabs.weLlBeThereSoon'),
  },
];
const slideshowOptions = [5, 10, 15, 30, 60, 120];

type MainTab = 'album' | 'messages' | 'medias' | 'programs';
type MediaSource = 'tv' | 'radio' | 'podcasts' | 'youtube';
type ScheduleTarget = 'photo' | 'message';
type ScheduleMode = 'date' | 'time';

export function MobileScreenTabs({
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
  const [selectedTab, setSelectedTab] = useState<MainTab>('album');
  const [mediaSource, setMediaSource] = useState<MediaSource>('tv');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [photo, setPhoto] = useState<ImagePicker.ImagePickerAsset | undefined>(undefined);
  const [photoCaption, setPhotoCaption] = useState('');
  const [photoScheduleAt, setPhotoScheduleAt] = useState<Date | null>(null);
  const [messageScheduleAt, setMessageScheduleAt] = useState<Date | null>(null);
  const picker = useDateTimePicker();
  const [slideshowDraft, setSlideshowDraft] = useState<number | null>(null);
  const [messages, setMessages] = useState<string[]>(['']);
  const [messageIndex, setMessageIndex] = useState(0);
  const [messageInterval, setMessageInterval] = useState(20);
  const [messageDirty, setMessageDirty] = useState(false);
  const lastMessageSnapshot = useRef<string | undefined>(undefined);
  const [radioQuery, setRadioQuery] = useState('');
  const [radioResults, setRadioResults] = useState<ScreenRadioStation[]>([]);
  const [podcastQuery, setPodcastQuery] = useState('');
  const [podcastResults, setPodcastResults] = useState<ScreenPodcastSearchResult[]>([]);
  const [selectedPodcast, setSelectedPodcast] = useState<ScreenPodcastSearchResult | undefined>(
    undefined,
  );
  const [podcastEpisodes, setPodcastEpisodes] = useState<ScreenPodcastEpisode[]>([]);
  const [youtubeUrl, setYoutubeUrl] = useState('');
  const [youtubeTitle, setYoutubeTitle] = useState('');

  const canControl = Boolean(snapshot?.grant.control);
  const canMessage = Boolean(snapshot?.grant.message);
  const tabs = [
    {
      id: 'album' as const,
      title: t('mobileScreenTabs.albumTab'),
      icon: Images,
      allowed: canControl,
    },
    {
      id: 'messages' as const,
      title: t('mobileScreenTabs.messages'),
      icon: MessageSquareText,
      allowed: canMessage,
    },
    {
      id: 'medias' as const,
      title: t('mobileScreenTabs.media'),
      icon: CirclePlay,
      allowed: canControl,
    },
    {
      id: 'programs' as const,
      title: t('mobileScreenPrograms.tab'),
      icon: AlarmClock,
      allowed: canControl,
    },
  ].filter((tab) => tab.allowed);
  const activeTab = tabs.some((tab) => tab.id === selectedTab)
    ? selectedTab
    : (tabs[0]?.id ?? 'album');
  const screenState = snapshot?.state;
  const base = activeServerUrl(server).replace(/\/$/, '');
  const residentName =
    snapshot?.resident.trim().split(/\s+/)[0] || t('mobileScreenTabs.thePersonYouSupport');
  const scheduledValue = (target: ScheduleTarget) =>
    target === 'photo' ? photoScheduleAt : messageScheduleAt;
  const setScheduledValue = (target: ScheduleTarget, value: Date | null) => {
    if (target === 'photo') setPhotoScheduleAt(value);
    else setMessageScheduleAt(value);
  };
  const applyPickerValue = (target: ScheduleTarget, mode: ScheduleMode, selected: Date) => {
    const current = scheduledValue(target);
    const next = current ? new Date(current) : new Date(Date.now() + 60 * 60 * 1000);
    if (mode === 'date') {
      next.setFullYear(selected.getFullYear(), selected.getMonth(), selected.getDate());
    } else {
      next.setHours(selected.getHours(), selected.getMinutes(), 0, 0);
    }
    setScheduledValue(target, next);
  };
  const openSchedulePicker = (target: ScheduleTarget, mode: ScheduleMode) =>
    picker.ask({
      value: scheduledValue(target) ?? new Date(Date.now() + 60 * 60 * 1000),
      mode,
      onPick: (value) => applyPickerValue(target, mode, value),
    });

  const incomingMessages = screenState?.messages?.length
    ? screenState.messages
    : [screenState?.message ?? ''];
  const incomingMessageKey = JSON.stringify({
    messages: incomingMessages,
    interval: screenState?.messageIntervalSeconds ?? 20,
  });
  useEffect(() => {
    if (!screenState || messageDirty || lastMessageSnapshot.current === incomingMessageKey) return;
    setMessages([...incomingMessages]);
    setMessageInterval(screenState.messageIntervalSeconds ?? 20);
    setMessageIndex(0);
    lastMessageSnapshot.current = incomingMessageKey;
  }, [incomingMessageKey, messageDirty, screenState, incomingMessages]);

  const run = async (action: () => Promise<void>, refresh = false) => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await action();
      if (refresh) onChanged();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('mobileScreenTabs.thisActionCouldNotBe'));
    } finally {
      setBusy(false);
    }
  };

  const addTextToMessage = (value: string) => {
    setMessageDirty(true);
    setMessages((current) => current.map((text, index) => (index === messageIndex ? value : text)));
  };

  const saveMessages = () =>
    run(async () => {
      const savedMessages = messages.map((message) => message.trim());
      if (
        !savedMessages.length ||
        savedMessages.some((message) => !message) ||
        savedMessages.length > 20 ||
        !Number.isInteger(messageInterval) ||
        messageInterval < 5 ||
        messageInterval > 600
      ) {
        throw new Error(t('mobileScreenTabs.eachMessageMustContainText'));
      }
      if (messageScheduleAt && messageScheduleAt.getTime() <= Date.now())
        throw new Error(t('mobileScreenTabs.chooseAFutureTimeTo'));
      if (messageScheduleAt) {
        const scheduled: ScreenScheduledContentInput = {
          kind: 'message',
          scheduledAt: messageScheduleAt,
          messages: savedMessages,
          messageIntervalSeconds: messageInterval,
        };
        await mobileApi.scheduleScreenContent(server, token, scheduled);
        setMessageScheduleAt(null);
        setMessageDirty(false);
        return;
      }
      await mobileApi.updateScreenMessage(server, token, {
        messages: savedMessages,
        messageIntervalSeconds: messageInterval,
      });
      setMessages(savedMessages);
      setMessageDirty(false);
    }, true);

  const clearMessages = () =>
    run(async () => {
      await mobileApi.updateScreenMessage(server, token, { messages: [] });
      setMessages(['']);
      setMessageIndex(0);
      setMessageDirty(false);
    }, true);

  const pickPhoto = async () => {
    setError('');
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: false,
        quality: 0.9,
        selectionLimit: 1,
      });
      if (!result.canceled) setPhoto(result.assets[0]);
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : t('mobileScreenTabs.cannotOpenThePhotoLibrary'),
      );
    }
  };

  const uploadPhoto = () =>
    run(async () => {
      if (!photo) return;
      if (photoScheduleAt && photoScheduleAt.getTime() <= Date.now())
        throw new Error(t('mobileScreenTabs.chooseAFutureTimeTo2'));
      const acceptedTypes = new Set(['image/jpeg', 'image/png', 'image/webp']);
      let fileName = photo.fileName || `elise-photo-${Date.now()}.jpg`;
      const form = new FormData();
      let uploaded: ScreenSnapshot;
      if (Platform.OS === 'web' && photo.file && acceptedTypes.has(photo.mimeType ?? '')) {
        if (photo.file.size > 100 * 1024 * 1024)
          throw new Error(t('mobileScreenTabs.thePhotoMustBeUnder'));
        form.append('file', photo.file, fileName);
        uploaded = await mobileApi.uploadScreenPhoto(server, token, form);
      } else {
        const resize =
          Math.max(photo.width, photo.height) > 2560
            ? [
                {
                  resize: photo.width >= photo.height ? { width: 2560 } : { height: 2560 },
                },
              ]
            : [];
        const normalized = await ImageManipulator.manipulateAsync(photo.uri, resize, {
          compress: 0.86,
          format: ImageManipulator.SaveFormat.JPEG,
        });
        fileName = `elise-photo-${Date.now()}.jpg`;
        form.append('file', {
          uri: normalized.uri,
          name: fileName,
          type: 'image/jpeg',
        } as unknown as Blob);
        uploaded = await mobileApi.uploadScreenPhoto(server, token, form);
      }
      const media = uploaded.state.media[uploaded.state.media.length - 1];
      if (!media || media.kind !== 'photo')
        throw new Error(t('mobileScreenTabs.photoNotFoundAfterThe'));
      await mobileApi.createScreenMedia(server, token, {
        ...media,
        title: photoCaption.trim().slice(0, 120),
      });
      if (photoScheduleAt) {
        const scheduled: ScreenScheduledContentInput = {
          kind: 'photo',
          mediaId: media.id,
          scheduledAt: photoScheduleAt,
        };
        await mobileApi.scheduleScreenContent(server, token, scheduled);
      }
      setPhoto(undefined);
      setPhotoCaption('');
      setPhotoScheduleAt(null);
    }, true);

  const saveSlideshowSpeed = () =>
    run(async () => {
      if (!screenState || slideshowDraft === null) return;
      const settings: ScreenSettings = {
        ...screenState.settings,
        slideshowSeconds: slideshowDraft,
      };
      await mobileApi.updateScreenSettings(server, token, settings);
      setSlideshowDraft(null);
    }, true);

  const searchRadio = () => {
    const query = radioQuery.trim();
    if (query.length < 2) return;
    void run(async () => {
      setRadioResults(await mobileApi.searchScreenRadio(server, token, query));
    });
  };

  const searchPodcasts = () => {
    const query = podcastQuery.trim();
    if (query.length < 2) return;
    setSelectedPodcast(undefined);
    setPodcastEpisodes([]);
    void run(async () => {
      setPodcastResults(await mobileApi.searchScreenPodcasts(server, token, query));
    });
  };

  const togglePodcast = (podcast: ScreenPodcastSearchResult) => {
    if (selectedPodcast?.id === podcast.id) {
      setSelectedPodcast(undefined);
      setPodcastEpisodes([]);
      return;
    }
    if (busy) return;
    setSelectedPodcast(podcast);
    setPodcastEpisodes([]);
    void run(async () => {
      setPodcastEpisodes(await mobileApi.screenPodcastEpisodes(server, token, podcast.id));
    });
  };

  const playPodcastEpisode = (podcast: ScreenPodcastSearchResult, episode: ScreenPodcastEpisode) =>
    run(async () => {
      const followed = (screenState?.podcasts ?? []).some((item) => item.id === podcast.id);
      if (!followed) await mobileApi.followScreenPodcast(server, token, podcast.id);
      await mobileApi.playScreenPodcastEpisode(server, token, podcast.id, episode.id);
    }, true);

  const mediaIdForUrl = (kind: ScreenMedia['kind'], url: string) =>
    screenState?.media.find((item) => item.kind === kind && item.url === url)?.id ?? createUuid();

  // Channels of the TV language (French on servers that do not report it), plus the
  // caregiver's choices.
  const liveChannels = tvChannelLineup(
    snapshot?.language ?? 'fr',
    screenState?.tvChannels,
    snapshot?.timezone,
  );

  const playLiveChannel = (channel: TvChannel) =>
    run(async () => {
      if (!snapshot?.online || screenState?.call)
        throw new Error(t('mobileScreenTabs.theTvMustBeConnected'));
      const id = mediaIdForUrl('tv', channel.url);
      await mobileApi.createScreenMedia(server, token, {
        id,
        title: channel.name,
        kind: 'tv',
        url: channel.url,
      });
      await mobileApi.screenCommand(server, token, { action: 'play', mediaId: id });
    }, true);

  const playRadio = (station: ScreenRadioStation) =>
    run(async () => {
      if (!snapshot?.online || screenState?.call)
        throw new Error(t('mobileScreenTabs.theTvMustBeConnected2'));
      const existing = screenState?.media.find(
        (item) => item.kind === 'stream' && item.url === station.url,
      );
      const id = existing?.id ?? createUuid();
      await mobileApi.createScreenMedia(server, token, {
        id,
        title: station.name,
        kind: 'stream',
        url: station.url,
        ...(station.artworkUrl || existing?.artworkUrl
          ? { artworkUrl: station.artworkUrl ?? existing?.artworkUrl }
          : {}),
      });
      await mobileApi.screenCommand(server, token, { action: 'play', mediaId: id });
    }, true);

  const addYoutube = () => {
    const url = youtubeUrl.trim();
    const videoId = youtubeVideoId(url);
    if (!videoId) {
      setError(t('mobileScreenTabs.enterAValidYoutubeVideo'));
      return;
    }
    void run(async () => {
      const title = youtubeTitle.trim() || `YouTube · ${videoId}`;
      const id = mediaIdForUrl('youtube', url);
      await mobileApi.createScreenMedia(server, token, { id, title, kind: 'youtube', url });
      if (snapshot?.online && !screenState?.call)
        await mobileApi.screenCommand(server, token, { action: 'play', mediaId: id });
      setYoutubeUrl('');
      setYoutubeTitle('');
    }, true);
  };

  const playMedia = (media: ScreenMedia) =>
    run(async () => {
      if (!snapshot?.online || screenState?.call)
        throw new Error(t('mobileScreenTabs.theTvMustBeConnected3'));
      await mobileApi.screenCommand(server, token, { action: 'play', mediaId: media.id });
    }, true);

  const removeMedia = (media: ScreenMedia) =>
    run(() => mobileApi.removeScreenMedia(server, token, media.id).then(() => undefined), true);

  if (!tabs.length) return null;

  const photos = screenState?.media.filter((media) => media.kind === 'photo') ?? [];
  const savedRadio = screenState?.media.filter((media) => media.kind === 'stream') ?? [];
  const savedYoutube = screenState?.media.filter((media) => media.kind === 'youtube') ?? [];
  const currentMessage = messages[messageIndex] ?? '';
  const currentSpeed = slideshowDraft ?? screenState?.settings.slideshowSeconds ?? 15;
  const scheduledKind =
    activeTab === 'album' ? 'photo' : activeTab === 'messages' ? 'message' : null;
  const upcomingContent = scheduledKind
    ? (screenState?.scheduledContent ?? [])
        .filter((item) => item.kind === scheduledKind)
        .sort((left, right) => left.scheduledAt - right.scheduledAt)
    : [];
  const youtubeIsValid = Boolean(youtubeVideoId(youtubeUrl.trim()));

  const canPlay = !busy && Boolean(snapshot?.online);
  const followed = (podcast: ScreenPodcastSearchResult) =>
    (screenState?.podcasts ?? []).some((item) => item.id === podcast.id);
  const stepSlideshow = (step: 1 | -1) => {
    const index = slideshowOptions.indexOf(currentSpeed) + step;
    setSlideshowDraft(slideshowOptions[Math.min(slideshowOptions.length - 1, Math.max(0, index))]);
  };
  /** Play and remove, at the end of the line of something already saved. */
  const savedActions = (media: ScreenMedia, playLabel: string, removeLabel: string) => (
    <>
      <IconButton
        plain
        icon={Play}
        label={playLabel}
        disabled={!canPlay}
        onPress={() => void playMedia(media)}
      />
      <IconButton
        plain
        icon={Trash2}
        label={removeLabel}
        disabled={busy}
        onPress={() => void removeMedia(media)}
      />
    </>
  );
  const podcastLine = (
    podcast: ScreenPodcastSearchResult,
    detail: string,
    first: boolean,
    follow?: ReactNode,
  ) => {
    const open = selectedPodcast?.id === podcast.id;
    return (
      <MediaLine
        key={podcast.id}
        first={first}
        icon={Headphones}
        artworkUrl={podcast.artworkUrl}
        title={podcast.title}
        detail={detail}
        onPress={() => togglePodcast(podcast)}
      >
        <IconButton
          plain
          icon={open ? ChevronUp : ChevronDown}
          label={t(
            open ? 'mobileScreenTabs.hidePodcastEpisodes' : 'mobileScreenTabs.showPodcastEpisodes',
            { title: podcast.title },
          )}
          onPress={() => togglePodcast(podcast)}
        />
        {follow}
      </MediaLine>
    );
  };

  const narrow = useWindowDimensions().width < NARROW;

  return (
    <>
      <View style={[s.tabs, narrow && s.tabsNarrow]} accessibilityRole="tablist">
        {tabs.map((tab) => {
          const selected = activeTab === tab.id;
          return (
            <Pressable
              key={tab.id}
              accessibilityRole="tab"
              accessibilityLabel={tab.title}
              accessibilityState={{ selected }}
              style={({ pressed }) => [s.tab, selected && s.tabOn, pressed && s.dimmed]}
              onPress={() => setSelectedTab(tab.id)}
            >
              <tab.icon size={22} strokeWidth={1.8} color={selected ? colors.ink : colors.ink3} />
              <Text
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.8}
                style={[s.tabText, selected && s.tabTextOn]}
              >
                {tab.title}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {error ? (
        <Text accessibilityRole="alert" style={s.error}>
          {error}
        </Text>
      ) : null}

      {activeTab === 'album' ? (
        <>
          <Card style={s.card}>
            <CardTitle
              title={t('mobileScreenTabs.photoAlbum')}
              detail={t('mobileScreenTabs.eachPhotoIsShownIn')}
            />
            <Pressable
              accessibilityRole="button"
              disabled={busy}
              style={({ pressed }) => [s.pick, (pressed || busy) && s.dimmed]}
              onPress={() => void pickPhoto()}
            >
              <ImagePlus size={24} strokeWidth={1.8} color={colors.ink2} />
              <View style={s.flex}>
                <Text style={s.itemTitle}>
                  {photo?.fileName ?? t('mobileScreenTabs.chooseFromThePhotoLibrary')}
                </Text>
                <Text style={s.detail}>{t('mobileScreenTabs.jpgPngOrWebp100')}</Text>
              </View>
              <Plus size={22} strokeWidth={1.8} color={colors.ink2} />
            </Pressable>
            {photo ? (
              <>
                <View style={s.photoDraft}>
                  <Image source={{ uri: photo.uri }} style={s.photoPreview} />
                  <View style={s.flex}>
                    <TextInput
                      accessibilityLabel={t('mobileScreenTabs.captionUnderThePhotoOptional')}
                      value={photoCaption}
                      maxLength={120}
                      onChangeText={setPhotoCaption}
                      placeholder={t('mobileScreenTabs.captionUnderThePhotoOptional')}
                      placeholderTextColor={colors.ink4}
                      style={fieldInput}
                    />
                    <Text style={s.counter}>{photoCaption.length}/120</Text>
                  </View>
                  <IconButton
                    plain
                    icon={X}
                    label={t('mobileScreenTabs.removeTheSelectedPhoto')}
                    onPress={() => setPhoto(undefined)}
                  />
                </View>
                <EmojiLine
                  label={(emoji) => t('mobileScreenTabs.addToTheCaption', { emoji })}
                  onPick={(emoji) => setPhotoCaption((current) => withEmoji(current, emoji))}
                />
                <ScheduleControls
                  value={photoScheduleAt}
                  onDate={() => openSchedulePicker('photo', 'date')}
                  onTime={() => openSchedulePicker('photo', 'time')}
                  onClear={() => setPhotoScheduleAt(null)}
                  disabled={busy}
                />
              </>
            ) : null}
            <PrimaryButton
              label={
                busy
                  ? t('mobileScreenTabs.adding')
                  : photoScheduleAt
                    ? t('mobileScreenTabs.scheduleThePhoto')
                    : t('mobileScreenTabs.addToTheAlbum')
              }
              disabled={!photo || busy}
              onPress={() => void uploadPhoto()}
            />
          </Card>

          <Card>
            <View style={s.albumHead}>
              <View style={s.flex}>
                <CardTitle
                  title={t('mobileScreenTabs.sAlbum', { residentName })}
                  detail={t('mobileScreenTabs.photoCount', { count: photos.length })}
                />
              </View>
              <View style={s.pace}>
                <IconButton
                  filled
                  icon={Minus}
                  label={t('mobileScreenTabs.shortenTheTimePerPhoto')}
                  disabled={busy}
                  onPress={() => stepSlideshow(-1)}
                />
                <Text style={s.paceValue}>
                  {currentSpeed >= 60 ? `${currentSpeed / 60} min` : `${currentSpeed} s`}
                </Text>
                <IconButton
                  filled
                  icon={Plus}
                  label={t('mobileScreenTabs.lengthenTheTimePerPhoto')}
                  disabled={busy}
                  onPress={() => stepSlideshow(1)}
                />
              </View>
            </View>
            {slideshowDraft !== null &&
            slideshowDraft !== screenState?.settings.slideshowSeconds ? (
              <View style={s.paceSave}>
                <SecondaryButton
                  label={t('mobileScreenTabs.saveTheSlideshowPace')}
                  disabled={busy}
                  onPress={() => void saveSlideshowSpeed()}
                />
              </View>
            ) : null}
            {photos.length ? (
              <View style={s.photoGrid}>
                {photos.map((media) => (
                  <View key={media.id} style={s.photoCard}>
                    <ScreenMediaImage
                      url={media.url}
                      base={base}
                      token={token}
                      style={s.photo}
                      resizeMode="cover"
                    />
                    <View style={s.photoFoot}>
                      <Text numberOfLines={2} style={s.photoTitle}>
                        {media.title || t('mobileScreenTabs.albumPhoto')}
                      </Text>
                      <IconButton
                        plain
                        icon={Trash2}
                        label={
                          media.title
                            ? t('mobileScreenTabs.removePhotoFromAlbum', { title: media.title })
                            : t('mobileScreenTabs.removePhotoFromAlbumUntitled')
                        }
                        disabled={busy}
                        onPress={() => void removeMedia(media)}
                      />
                    </View>
                  </View>
                ))}
              </View>
            ) : (
              <EmptyText title={t('mobileScreenTabs.noPhotosAddedYet')} />
            )}
          </Card>
        </>
      ) : null}

      {activeTab === 'messages' ? (
        <Card style={s.card}>
          <CardTitle
            title={t('mobileScreenTabs.messageOnTheTv')}
            detail={t('mobileScreenTabs.messagesStayVisibleAndTake')}
          />
          <View style={s.group}>
            <Text style={s.label}>{t('mobileScreenTabs.favouriteMessages')}</Text>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              style={s.bleed}
              contentContainerStyle={s.bleedLine}
            >
              {favoriteMessages().map((favorite) => (
                <Pressable
                  key={favorite.label}
                  accessibilityRole="button"
                  style={({ pressed }) => [s.quick, pressed && s.dimmed]}
                  onPress={() => addTextToMessage(favorite.message)}
                >
                  <Text style={s.quickText}>
                    {favorite.emoji} {favorite.label}
                  </Text>
                </Pressable>
              ))}
            </ScrollView>
          </View>
          <View style={s.group}>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              style={s.bleed}
              contentContainerStyle={s.bleedLine}
            >
              {messages.map((message, index) => {
                const selected = index === messageIndex;
                return (
                  <Pressable
                    key={`message-${index}`}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    style={({ pressed }) => [
                      s.messageChip,
                      selected && s.messageChipOn,
                      pressed && s.dimmed,
                    ]}
                    onPress={() => setMessageIndex(index)}
                  >
                    <Text style={[s.quickText, selected && s.messageChipTextOn]}>
                      {t(
                        message.trim()
                          ? 'mobileScreenTabs.messageNumber'
                          : 'mobileScreenTabs.messageNumberEmpty',
                        { number: index + 1 },
                      )}
                    </Text>
                  </Pressable>
                );
              })}
              <Pressable
                accessibilityRole="button"
                disabled={messages.length >= 20}
                style={({ pressed }) => [s.messageChip, pressed && s.dimmed]}
                onPress={() => {
                  setMessages((current) => [...current, '']);
                  setMessageIndex(messages.length);
                  setMessageDirty(true);
                }}
              >
                <Plus size={18} strokeWidth={2} color={colors.ink2} />
                <Text style={s.quickText}>{t('mobileScreenTabs.add')}</Text>
              </Pressable>
            </ScrollView>
            <TextInput
              multiline
              accessibilityLabel={t('mobileScreenTabs.messageOnTheTv')}
              maxLength={1000}
              value={currentMessage}
              onChangeText={addTextToMessage}
              placeholder={t('mobileScreenTabs.haveALovelyDayThinking2', { residentName })}
              placeholderTextColor={colors.ink4}
              style={[fieldInput, s.messageInput]}
              textAlignVertical="top"
            />
            <Text style={s.counter}>
              {t('mobileScreenTabs.messageLimits', {
                length: currentMessage.length,
                count: messages.length,
              })}
            </Text>
            <EmojiLine
              label={(emoji) => t('mobileScreenTabs.add2', { emoji })}
              onPick={(emoji) => addTextToMessage(withEmoji(currentMessage, emoji))}
            />
          </View>
          <View style={s.duration}>
            <View style={s.flex}>
              <Text style={s.label}>{t('mobileScreenTabs.durationOfEachMessage')}</Text>
              <Text style={s.detail}>{t('mobileScreenTabs.messagesRotateInThisOrder')}</Text>
            </View>
            <TextInput
              accessibilityLabel={t('mobileScreenTabs.durationInSeconds')}
              keyboardType="number-pad"
              value={String(messageInterval)}
              onChangeText={(value) => {
                setMessageInterval(Number(value));
                setMessageDirty(true);
              }}
              style={[fieldInput, s.seconds]}
            />
            <Text style={s.detail}>s</Text>
          </View>
          <ScheduleControls
            value={messageScheduleAt}
            onDate={() => openSchedulePicker('message', 'date')}
            onTime={() => openSchedulePicker('message', 'time')}
            onClear={() => setMessageScheduleAt(null)}
            disabled={busy}
          />
          <View style={s.group}>
            <PrimaryButton
              label={
                busy
                  ? t('mobileScreenTabs.saving')
                  : messageScheduleAt
                    ? t('mobileScreenTabs.scheduleTheMessage')
                    : t('mobileScreenTabs.showOnTheTv')
              }
              disabled={busy || (!messageDirty && !messageScheduleAt)}
              onPress={() => void saveMessages()}
            />
            <View style={s.pair}>
              {messages.length > 1 ? (
                <View style={s.flex}>
                  <SecondaryButton
                    label={t('mobileScreenTabs.remove')}
                    icon={<CircleMinus size={20} strokeWidth={1.8} color={colors.ink} />}
                    disabled={busy}
                    onPress={() => {
                      setMessages((current) =>
                        current.filter((_, index) => index !== messageIndex),
                      );
                      setMessageIndex(Math.max(0, messageIndex - 1));
                      setMessageDirty(true);
                    }}
                  />
                </View>
              ) : null}
              <View style={s.flex}>
                <SecondaryButton
                  label={t('mobileScreenTabs.clear')}
                  icon={<Trash2 size={20} strokeWidth={1.8} color={colors.ink} />}
                  disabled={busy}
                  onPress={() => void clearMessages()}
                />
              </View>
            </View>
          </View>
        </Card>
      ) : null}

      {activeTab === 'programs' && snapshot ? (
        <MobileScreenPrograms
          server={server}
          token={token}
          snapshot={snapshot}
          busy={busy}
          liveChannels={liveChannels}
          mediaIdForUrl={mediaIdForUrl}
          run={run}
        />
      ) : null}

      {activeTab === 'medias' ? (
        <Card style={s.media}>
          <CardTitle
            title={t('mobileScreenTabs.media')}
            detail={t('mobileScreenTabs.chooseWhatWatchesOrListens', { residentName })}
          />
          <Chips
            scroll
            label={t('mobileScreenTabs.media')}
            options={[
              { value: 'youtube', label: 'YouTube', icon: Play },
              { value: 'tv', label: t('mobileScreenTabs.liveTv'), icon: Tv },
              { value: 'radio', label: t('mobileScreenTabs.radio'), icon: Radio },
              { value: 'podcasts', label: t('mobileScreenTabs.podcasts'), icon: Headphones },
            ]}
            value={mediaSource}
            onChange={setMediaSource}
          />

          {mediaSource === 'tv' ? (
            <View>
              {liveChannels.map((channel, index) => (
                <MediaLine
                  key={channel.id}
                  first={index === 0}
                  wideAction
                  picture={<TvChannelLogo channel={channel} />}
                  title={channel.name}
                  detail={[
                    t(`mobileScreenTabs.channelNote.${channel.id as TvChannelId}`),
                    channel.geoRestriction ? t('mobileScreenTabs.channelSpainOnly') : '',
                  ]
                    .filter(Boolean)
                    .join('\n')}
                >
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={t('mobileScreenTabs.playChannel', { title: channel.name })}
                    disabled={!canPlay}
                    style={({ pressed }) => [s.watch, (pressed || !canPlay) && s.dimmed]}
                    onPress={() => void playLiveChannel(channel)}
                  >
                    <Text style={s.watchText}>{t('mobileScreenTabs.watch')}</Text>
                  </Pressable>
                </MediaLine>
              ))}
              {screenState?.media
                .filter(
                  (media) =>
                    media.kind === 'tv' &&
                    !liveChannels.some((channel) => channel.url === media.url),
                )
                .map((media) => (
                  <MediaLine
                    key={media.id}
                    icon={Tv}
                    title={media.title || t('mobileScreenTabs.tvChannel')}
                    detail={t('mobileScreenTabs.savedChannel')}
                  >
                    {savedActions(
                      media,
                      media.title
                        ? t('mobileScreenTabs.playChannel', { title: media.title })
                        : t('mobileScreenTabs.playChannelUntitled'),
                      media.title
                        ? t('mobileScreenTabs.removeChannel', { title: media.title })
                        : t('mobileScreenTabs.removeChannelUntitled'),
                    )}
                  </MediaLine>
                ))}
              <Text style={[s.detail, s.foot]}>
                {t('mobileScreenTabs.liveViewingMayBeLimited')}
              </Text>
            </View>
          ) : null}

          {mediaSource === 'radio' ? (
            <View style={s.source}>
              <Text style={s.detail}>{t('mobileScreenTabs.searchForAStationThen')}</Text>
              <SearchField
                value={radioQuery}
                onChange={setRadioQuery}
                onSearch={searchRadio}
                placeholder={t('mobileScreenTabs.stationExamples')}
                maxLength={60}
                disabled={busy}
              />
              {savedRadio.length ? (
                <View>
                  <Text style={s.label}>{t('mobileScreenTabs.savedStations')}</Text>
                  {savedRadio.map((media, index) => (
                    <MediaLine
                      key={media.id}
                      first={index === 0}
                      icon={Radio}
                      artworkUrl={media.artworkUrl}
                      title={media.title}
                      detail={t('mobileScreenTabs.radio')}
                    >
                      {savedActions(
                        media,
                        t('mobileScreenTabs.playChannel', { title: media.title }),
                        t('mobileScreenTabs.remove2', { title: media.title }),
                      )}
                    </MediaLine>
                  ))}
                </View>
              ) : null}
              {radioResults.length ? (
                <View>
                  {radioResults.map((station, index) => (
                    <MediaLine
                      key={`${station.id}-${station.url}`}
                      first={index === 0 && !savedRadio.length}
                      icon={Radio}
                      artworkUrl={station.artworkUrl}
                      title={station.name}
                      detail={[
                        station.country || 'France',
                        station.bitrate ? `${station.bitrate} kb/s` : '',
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    >
                      <IconButton
                        plain
                        icon={Play}
                        label={t('mobileScreenTabs.playChannel', { title: station.name })}
                        disabled={!canPlay}
                        onPress={() => void playRadio(station)}
                      />
                    </MediaLine>
                  ))}
                </View>
              ) : !savedRadio.length ? (
                <EmptyText title={t('mobileScreenTabs.searchForAStationTo')} />
              ) : null}
            </View>
          ) : null}

          {mediaSource === 'podcasts' ? (
            <View style={s.source}>
              <Text style={s.detail}>{t('mobileScreenTabs.searchForAShowAnd')}</Text>
              <SearchField
                value={podcastQuery}
                onChange={setPodcastQuery}
                onSearch={searchPodcasts}
                placeholder={t('mobileScreenTabs.nameOfAShowOr')}
                disabled={busy}
              />
              {screenState?.podcasts?.length ? (
                <View>
                  <Text style={s.label}>{t('mobileScreenTabs.followedShows')}</Text>
                  {screenState.podcasts.map((podcast, index) =>
                    podcastLine(
                      podcast,
                      podcast.author || t('mobileScreenTabs.followedPodcast'),
                      index === 0,
                    ),
                  )}
                </View>
              ) : null}
              {podcastResults.length ? (
                <View>
                  {podcastResults.map((podcast, index) =>
                    podcastLine(
                      podcast,
                      `${podcast.author || 'Podcast'} · ${podcast.episodeCount} ${t('mobileScreenTabs.episodes')}`,
                      index === 0 && !screenState?.podcasts?.length,
                      <IconButton
                        plain
                        icon={followed(podcast) ? Check : Plus}
                        label={t('mobileScreenTabs.follow', { title: podcast.title })}
                        disabled={busy || followed(podcast)}
                        onPress={() =>
                          void run(
                            () =>
                              mobileApi
                                .followScreenPodcast(server, token, podcast.id)
                                .then(() => undefined),
                            true,
                          )
                        }
                      />,
                    ),
                  )}
                </View>
              ) : null}
              {selectedPodcast ? (
                <View>
                  <Text style={s.label}>
                    {t('mobileScreenTabs.episodes2')} · {selectedPodcast.title}
                  </Text>
                  {podcastEpisodes.length ? (
                    podcastEpisodes.map((episode, index) => (
                      <MediaLine
                        key={episode.id}
                        first={index === 0}
                        title={episode.title}
                        detail={[
                          episode.publishedAt
                            ? new Date(episode.publishedAt).toLocaleDateString(dateLocale())
                            : t('mobileScreenTabs.recentEpisode'),
                          episode.durationSeconds ? formatDuration(episode.durationSeconds) : '',
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      >
                        <IconButton
                          plain
                          icon={Play}
                          label={t('mobileScreenTabs.playChannel', { title: episode.title })}
                          disabled={!canPlay}
                          onPress={() => void playPodcastEpisode(selectedPodcast, episode)}
                        />
                      </MediaLine>
                    ))
                  ) : (
                    <EmptyText title={t('mobileScreenTabs.noEpisodesAvailableYet')} />
                  )}
                </View>
              ) : null}
            </View>
          ) : null}

          {mediaSource === 'youtube' ? (
            <View style={s.source}>
              <Text style={s.detail}>{t('mobileScreenTabs.addAYoutubeVideoLink')}</Text>
              <TextInput
                accessibilityLabel={t('mobileScreenTabs.optionalTitle')}
                value={youtubeTitle}
                onChangeText={setYoutubeTitle}
                maxLength={120}
                placeholder={t('mobileScreenTabs.optionalTitle')}
                placeholderTextColor={colors.ink4}
                style={fieldInput}
              />
              <TextInput
                accessibilityLabel="YouTube"
                value={youtubeUrl}
                onChangeText={setYoutubeUrl}
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="url"
                placeholder="https://youtu.be/…"
                placeholderTextColor={colors.ink4}
                style={fieldInput}
              />
              <PrimaryButton
                label={
                  snapshot?.online
                    ? t('mobileScreenTabs.addAndPlay')
                    : t('mobileScreenTabs.addToMyMedia')
                }
                disabled={busy || !youtubeIsValid}
                onPress={addYoutube}
              />
              {savedYoutube.length ? (
                <View>
                  <Text style={s.label}>{t('mobileScreenTabs.savedVideos')}</Text>
                  {savedYoutube.map((media, index) => (
                    <MediaLine
                      key={media.id}
                      first={index === 0}
                      icon={Play}
                      title={media.title}
                      detail="YouTube"
                    >
                      {savedActions(
                        media,
                        t('mobileScreenTabs.playChannel', { title: media.title }),
                        t('mobileScreenTabs.remove2', { title: media.title }),
                      )}
                    </MediaLine>
                  ))}
                </View>
              ) : null}
            </View>
          ) : null}
        </Card>
      ) : null}

      {upcomingContent.length ? (
        <Card rows>
          <CardTitle title={t('mobileScreenTabs.upcoming')} />
          {upcomingContent.map((item, index) => (
            <MediaLine
              key={item.id}
              first={index === 0}
              title={item.title}
              detail={[
                scheduleText(new Date(item.scheduledAt)),
                item.kind === 'message'
                  ? t('mobileScreenTabs.message')
                  : t('mobileScreenTabs.photo'),
              ].join(' · ')}
            >
              <IconButton
                plain
                icon={Trash2}
                label={t('mobileScreenTabs.cancelTheScheduleFor', { title: item.title })}
                disabled={busy}
                onPress={() =>
                  void run(
                    () =>
                      mobileApi
                        .cancelScheduledScreenContent(server, token, item.id)
                        .then(() => undefined),
                    true,
                  )
                }
              />
            </MediaLine>
          ))}
        </Card>
      ) : null}
      {picker.sheet}
    </>
  );
}

const withEmoji = (text: string, emoji: string) =>
  `${text}${text && !text.endsWith(' ') ? ' ' : ''}${emoji}`;

const scheduleText = (value: Date) =>
  value.toLocaleString(dateLocale(), {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });

/** Something to watch or listen to: its picture, its name, and what one can do with it. */
/** Below this width, labels need the room. */
const NARROW = 360;

function MediaLine({
  icon: Icon,
  picture,
  artworkUrl,
  title,
  detail,
  first = false,
  wideAction = false,
  onPress,
  children,
}: {
  icon?: LucideIcon;
  /** Replaces the icon and the artwork. */
  picture?: ReactNode;
  artworkUrl?: string | null | undefined;
  title: string;
  detail: string;
  first?: boolean;
  /** A labelled button: it goes under the text on a small phone. */
  wideAction?: boolean;
  onPress?: () => void;
  children?: ReactNode;
}) {
  const under = useWindowDimensions().width < NARROW && wideAction;
  const copy = (
    <>
      <Text numberOfLines={2} style={s.itemTitle}>
        {title}
      </Text>
      <Text style={s.detail}>{detail}</Text>
    </>
  );
  return (
    <View style={[s.line, !first && s.lineRule]}>
      {picture ??
        (artworkUrl ? (
          <Image source={{ uri: artworkUrl }} style={s.artwork} />
        ) : Icon ? (
          <View style={s.artwork}>
            <Icon size={22} strokeWidth={1.8} color={colors.ink2} />
          </View>
        ) : null)}
      {onPress ? (
        <Pressable style={s.flex} onPress={onPress}>
          {copy}
        </Pressable>
      ) : (
        <View style={s.flex}>
          {copy}
          {under ? <View style={s.under}>{children}</View> : null}
        </View>
      )}
      {under ? null : <View style={s.lineActions}>{children}</View>}
    </View>
  );
}

function SearchField({
  value,
  onChange,
  onSearch,
  placeholder,
  maxLength,
  disabled,
}: {
  value: string;
  onChange: (value: string) => void;
  onSearch: () => void;
  placeholder: string;
  maxLength?: number;
  disabled: boolean;
}) {
  const off = disabled || value.trim().length < 2;
  return (
    <View style={s.search}>
      <TextInput
        accessibilityLabel={t('mobileScreenTabs.search')}
        value={value}
        onChangeText={onChange}
        onSubmitEditing={onSearch}
        returnKeyType="search"
        maxLength={maxLength}
        placeholder={placeholder}
        placeholderTextColor={colors.ink4}
        style={[fieldInput, s.searchInput]}
      />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t('mobileScreenTabs.search')}
        accessibilityState={{ disabled: off }}
        disabled={off}
        style={({ pressed }) => [s.searchButton, (pressed || off) && s.dimmed]}
        onPress={onSearch}
      >
        <Search size={22} strokeWidth={2} color={colors.onDark} />
      </Pressable>
    </View>
  );
}

function EmojiLine({
  label,
  onPick,
}: {
  label: (emoji: string) => string;
  onPick: (emoji: string) => void;
}) {
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      style={s.bleed}
      contentContainerStyle={s.emojiLine}
    >
      {messageEmojis.map((emoji) => (
        <Pressable
          key={emoji}
          accessibilityRole="button"
          accessibilityLabel={label(emoji)}
          style={({ pressed }) => [s.emoji, pressed && s.dimmed]}
          onPress={() => onPick(emoji)}
        >
          <Text style={s.emojiText}>{emoji}</Text>
        </Pressable>
      ))}
    </ScrollView>
  );
}

function resolveScreenMediaUrl(url: string, base: string) {
  const uri = url.startsWith('http') ? url : `${base}${url.startsWith('/') ? '' : '/'}${url}`;
  return uri;
}

function isPrivateScreenMedia(uri: string, base: string) {
  try {
    const mediaUrl = new URL(uri);
    return (
      mediaUrl.origin === new URL(base).origin &&
      mediaUrl.pathname.startsWith('/api/v1/screen-media/')
    );
  } catch {
    return uri.startsWith('/api/v1/screen-media/');
  }
}

function ScreenMediaImage({
  url,
  base,
  token,
  style,
  resizeMode,
}: {
  url: string;
  base: string;
  token: string;
  style: React.ComponentProps<typeof Image>['style'];
  resizeMode: React.ComponentProps<typeof Image>['resizeMode'];
}) {
  const uri = resolveScreenMediaUrl(url, base);
  const isPrivate = isPrivateScreenMedia(uri, base);
  const [webSource, setWebSource] = useState<
    { uri: string; token: string; objectUrl: string } | undefined
  >(undefined);

  useEffect(() => {
    if (Platform.OS !== 'web' || !isPrivate) return;
    let cancelled = false;
    let objectUrl: string | undefined;
    const controller = new AbortController();
    void fetch(uri, {
      headers: { Authorization: `Bearer ${token}` },
      signal: controller.signal,
    })
      .then((response) => {
        if (!response.ok)
          throw new Error(t('mobileScreenTabs.photoUnavailable', { status: response.status }));
        return response.blob();
      })
      .then((blob) => {
        const nextObjectUrl = URL.createObjectURL(blob);
        if (cancelled) {
          URL.revokeObjectURL(nextObjectUrl);
          return;
        }
        objectUrl = nextObjectUrl;
        setWebSource({ uri, token, objectUrl: nextObjectUrl });
      })
      .catch(() => {
        // The card keeps its placeholder color while the protected image is unavailable.
      });
    return () => {
      cancelled = true;
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [isPrivate, token, uri]);

  const source =
    Platform.OS === 'web' && isPrivate
      ? webSource?.uri === uri && webSource.token === token
        ? { uri: webSource.objectUrl }
        : undefined
      : isPrivate
        ? { uri, headers: { Authorization: `Bearer ${token}` } }
        : { uri };
  return <Image source={source} style={style} resizeMode={resizeMode} />;
}

function ScheduleControls({
  value,
  onDate,
  onTime,
  onClear,
  disabled,
}: {
  value: Date | null;
  onDate: () => void;
  onTime: () => void;
  onClear: () => void;
  disabled: boolean;
}) {
  return (
    <View style={s.group}>
      <View style={s.scheduleHead}>
        <View style={s.flex}>
          <Text style={s.label}>{t('mobileScreenTabs.scheduledBroadcast')}</Text>
          <Text style={s.detail}>
            {value ? scheduleText(value) : t('mobileScreenTabs.chooseADateAndTime')}
          </Text>
        </View>
        {value ? (
          <TextAction
            label={t('mobileScreenTabs.remove')}
            accessibilityLabel={t('mobileScreenTabs.removeTheSchedule')}
            disabled={disabled}
            onPress={onClear}
          />
        ) : null}
      </View>
      <View style={s.pair}>
        <PickerButton
          label={t('mobileScreenTabs.chooseTheDate')}
          value={
            value?.toLocaleDateString(dateLocale(), { day: 'numeric', month: 'short' }) ??
            t('mobileScreenTabs.date')
          }
          icon={CalendarDays}
          disabled={disabled}
          onPress={onDate}
        />
        <PickerButton
          label={t('mobileScreenTabs.chooseTheTime')}
          value={
            value?.toLocaleTimeString(dateLocale(), { hour: '2-digit', minute: '2-digit' }) ??
            t('mobileScreenTabs.time')
          }
          icon={Clock}
          disabled={disabled}
          onPress={onTime}
        />
      </View>
    </View>
  );
}

function formatDuration(seconds: number) {
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  return hours ? `${hours} h ${minutes.toString().padStart(2, '0')}` : `${minutes} min`;
}

function createUuid() {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (character) => {
    const random = Math.floor(Math.random() * 16);
    return (character === 'x' ? random : (random % 4) + 8).toString(16);
  });
}

const s = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  dimmed: { opacity: 0.55 },
  tabs: {
    padding: 4,
    borderRadius: radius.card,
    flexDirection: 'row',
    backgroundColor: colors.fill2,
  },
  tabsNarrow: { marginHorizontal: -10 },
  tab: {
    minHeight: 60,
    minWidth: 0,
    flexGrow: 1,
    flexShrink: 1,
    paddingHorizontal: 2,
    borderRadius: radius.control,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  tabOn: { backgroundColor: colors.surface },
  tabText: {
    color: colors.ink3,
    textAlign: 'center',
    fontSize: 13,
    lineHeight: 17,
    fontWeight: '500',
  },
  tabTextOn: { color: colors.ink, fontWeight: '600' },
  error: { color: colors.alert, fontSize: 15, lineHeight: 21 },
  card: { gap: 20 },
  media: { gap: 14 },
  source: { gap: 14 },
  group: { gap: 10 },
  pair: { flexDirection: 'row', gap: 10 },
  label: { color: colors.ink, fontSize: 15, lineHeight: 20, fontWeight: '600' },
  detail: { color: colors.ink3, fontSize: 14, lineHeight: 20 },
  itemTitle: { color: colors.ink, fontSize: 16, lineHeight: 22, fontWeight: '600' },
  counter: { marginTop: 4, color: colors.ink3, textAlign: 'right', fontSize: 13 },
  pick: {
    minHeight: 68,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: radius.control,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: colors.lineStrong,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  photoDraft: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  photoPreview: {
    width: 72,
    height: 72,
    borderRadius: radius.control,
    backgroundColor: colors.fill2,
  },
  albumHead: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  pace: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  paceValue: {
    minWidth: 48,
    color: colors.ink,
    textAlign: 'center',
    fontSize: 15,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  paceSave: { paddingBottom: 14 },
  photoGrid: { paddingTop: 4, flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  photoCard: { width: '47%', flexGrow: 1, maxWidth: 260 },
  photo: {
    width: '100%',
    height: 112,
    borderRadius: radius.control,
    backgroundColor: colors.fill2,
  },
  photoFoot: { flexDirection: 'row', alignItems: 'center' },
  photoTitle: { flex: 1, color: colors.ink, fontSize: 14, lineHeight: 19, fontWeight: '500' },
  /* Runs to the edges of the card it is in. */
  bleed: { marginHorizontal: -18, flexGrow: 0 },
  bleedLine: { paddingHorizontal: 18, gap: 8 },
  quick: {
    minHeight: 44,
    paddingHorizontal: 14,
    borderRadius: radius.control,
    justifyContent: 'center',
    backgroundColor: colors.fill2,
  },
  quickText: { color: colors.ink2, fontSize: 15, lineHeight: 20, fontWeight: '500' },
  messageChip: {
    minHeight: 44,
    paddingHorizontal: 14,
    borderRadius: radius.control,
    borderWidth: 1,
    borderColor: colors.lineStrong,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  messageChipOn: { borderColor: colors.navy, backgroundColor: colors.navy },
  messageChipTextOn: { color: colors.onDark, fontWeight: '600' },
  messageInput: { minHeight: 116, paddingTop: 13, paddingBottom: 13, lineHeight: 23 },
  emojiLine: { paddingHorizontal: 12 },
  emoji: { width: 46, height: 46, alignItems: 'center', justifyContent: 'center' },
  emojiText: { fontSize: 25, lineHeight: 32 },
  duration: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  seconds: { width: 72, textAlign: 'center' },
  scheduleHead: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  line: { minHeight: 68, paddingVertical: 12, flexDirection: 'row', alignItems: 'center', gap: 12 },
  lineRule: { borderTopWidth: 1, borderTopColor: colors.line },
  lineActions: { flexDirection: 'row', alignItems: 'center', marginRight: -8 },
  under: { marginTop: 10, flexDirection: 'row' },
  artwork: {
    width: 48,
    height: 48,
    borderRadius: radius.m,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.fill,
  },
  watch: {
    minHeight: 44,
    marginRight: 8,
    paddingHorizontal: 14,
    borderRadius: radius.control,
    justifyContent: 'center',
    backgroundColor: colors.fill2,
  },
  watchText: { color: colors.ink, fontSize: 15, fontWeight: '600' },
  foot: { paddingTop: 12, borderTopWidth: 1, borderTopColor: colors.line },
  search: { flexDirection: 'row', gap: 8 },
  searchInput: { flex: 1, minWidth: 0 },
  searchButton: {
    width: 50,
    height: 50,
    borderRadius: radius.control,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.navy,
  },
});
