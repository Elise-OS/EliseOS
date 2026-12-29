import { appointmentPictograms, tvChannelByUrl } from '@elise/contracts';
import { AUDIO_CHECK_MS, createAudioRecovery, isPlaybackFailure } from './audio-recovery';
import { residentMessageAt } from './resident-messages';
import { dateLocale } from './screen-locale';
import { ResidentVideo, type VideoStatus } from './ResidentVideo';
import { TvChannelLogo } from './TvChannelLogo';
import { subscribeScreenEvents } from './screen-events';
import { advanceScreenSchedule } from '@elise/contracts';
import {
  BellRing,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Cloud,
  CloudFog,
  CloudLightning,
  CloudRain,
  CloudSnow,
  CloudSun,
  Headphones,
  Image as ImageIcon,
  Radio,
  Sun,
  Stethoscope,
  UsersRound,
  type LucideIcon,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import type {
  AppointmentPictogram,
  ScreenSnapshot,
  ScreenJoin,
  ScreenMedia,
} from '@elise/contracts';
import { screenRequest } from './ScreenPanel';
import { JitsiCall } from './call/JitsiCall';
import { useCallSession } from './call/useCallSession';
import './screen.css';
import { t } from './i18n';
import { appointmentPictogramLabel } from './i18n/data';
import {
  HeatwaveBanner,
  HydrationReminderOverlay,
  useHeatwaveScreen,
} from './heatwave/HeatwaveScreen';
const key = 'elise-screen-token';
export function hasPhysicalMicrophone(devices: MediaDeviceInfo[]): boolean {
  return devices.some((device) => {
    if (device.kind !== 'audioinput' || /^(default|communications)$/i.test(device.deviceId))
      return false;
    const label = device.label.trim();
    if (!label || /monitor|loopback|stereo mix/i.test(label)) return false;
    return /usb|webcam|camera|microphone|\bmic\b/i.test(label);
  });
}
if ('serviceWorker' in navigator && window.isSecureContext)
  void navigator.serviceWorker.register('/screen-sw.js').catch(() => undefined);
const bootstrapToken = new URLSearchParams(location.hash.slice(1)).get('token');
if (bootstrapToken && /^[a-f0-9]{64}$/.test(bootstrapToken)) {
  localStorage.setItem(key, bootstrapToken);
  history.replaceState(null, '', location.pathname);
}
async function cachedMedia(media: ScreenMedia, token?: string) {
  const cache = await caches.open('elise-screen-media-v1');
  const url = token ? media.url.replace('/screen-media/', '/screen-device/media/') : media.url;
  const cacheKey = `${location.origin}/screen-cache/${token?.slice(0, 12) ?? 'session'}/${media.id}`;
  let response = await cache.match(cacheKey);
  if (!response) {
    response = await fetch(url, token ? { headers: { 'x-screen-token': token } } : undefined);
    if (!response.ok) throw new Error(t('residentScreen.contentUnavailable'));
    await cache.put(cacheKey, response.clone());
  }
  return URL.createObjectURL(await response.blob());
}
export interface TVNotification {
  type:
    | 'incoming_call'
    | 'medication_reminder'
    | 'family_message'
    | 'water_leak'
    | 'door_alert'
    | 'custom_notification';
  title: string;
  message?: string;
  icon?: ReactNode;
  image?: string;
  priority: 'normal' | 'high' | 'urgent';
  duration?: number;
}

export function TVNotificationOverlay({
  notification,
  onClose,
}: {
  notification: TVNotification | null;
  onClose?: () => void;
}) {
  useEffect(() => {
    if (!notification?.duration || !onClose) return;
    const timer = window.setTimeout(onClose, notification.duration);
    return () => window.clearTimeout(timer);
  }, [notification, onClose]);
  if (!notification) return null;
  return (
    <section
      className={`tv-notification tv-notification--${notification.priority}`}
      role="alert"
      aria-live="assertive"
    >
      {notification.image && <img src={notification.image} alt="" />}
      <div className="tv-notification-icon">{notification.icon ?? <BellRing />}</div>
      <h1>{notification.title}</h1>
      {notification.message && <p>{notification.message}</p>}
    </section>
  );
}

export function callerInitials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  return (
    words
      .slice(0, 2)
      .map((word) => word[0]?.toLocaleUpperCase(dateLocale()) ?? '')
      .join('') || 'É'
  );
}

export function startIncomingCallRingtone(): () => void {
  if (typeof window === 'undefined' || !window.AudioContext) return () => undefined;
  let context: AudioContext;
  try {
    context = new window.AudioContext();
  } catch {
    return () => undefined;
  }
  const master = context.createGain();
  const startAt = context.currentTime;
  // Keep the TV's general volume tuned for radio, but make the call alert itself
  // clearly audible from its first ring and let it strengthen gently.
  master.gain.setValueAtTime(0.58, startAt);
  master.gain.exponentialRampToValueAtTime(0.9, startAt + 5);
  master.connect(context.destination);
  let stopped = false;
  let timer: number | undefined;
  const ring = () => {
    if (stopped) return;
    const now = context.currentTime + 0.02;
    for (const delay of [0, 0.5]) {
      for (const frequency of [440, 480]) {
        const oscillator = context.createOscillator();
        const envelope = context.createGain();
        oscillator.type = 'triangle';
        oscillator.frequency.setValueAtTime(frequency, now + delay);
        envelope.gain.setValueAtTime(0.0001, now + delay);
        envelope.gain.exponentialRampToValueAtTime(0.25, now + delay + 0.055);
        envelope.gain.setValueAtTime(0.25, now + delay + 0.3);
        envelope.gain.exponentialRampToValueAtTime(0.0001, now + delay + 0.42);
        oscillator.connect(envelope);
        envelope.connect(master);
        oscillator.start(now + delay);
        oscillator.stop(now + delay + 0.44);
      }
    }
    timer = window.setTimeout(ring, 2400);
  };
  const begin = () => {
    if (!stopped) ring();
  };
  if (context.state === 'suspended')
    void context
      .resume()
      .then(begin)
      .catch(() => undefined);
  else begin();
  return () => {
    stopped = true;
    if (timer !== undefined) window.clearTimeout(timer);
    master.disconnect();
    void context.close().catch(() => undefined);
  };
}

export function IncomingCallOverlay({
  callId,
  callerName,
  automatic,
}: {
  callId: string;
  callerName: string;
  automatic: boolean;
}) {
  useEffect(() => startIncomingCallRingtone(), [callId]);
  return (
    <section
      className="incoming-call-screen"
      role="alert"
      aria-live="assertive"
      aria-label={t('residentScreen.isCallingYou', { callerName })}
    >
      <div className="incoming-call-screen__glow" aria-hidden="true" />
      <div className="incoming-call-screen__content">
        <p className="incoming-call-screen__eyebrow">{t('residentScreen.incomingCall')}</p>
        <div className="incoming-call-screen__identity" aria-hidden="true">
          <span>{callerInitials(callerName)}</span>
        </div>
        <h1>
          <strong>{callerName}</strong>
          <span>{t('residentScreen.isCallingYou2')}</span>
        </h1>
        <p className="incoming-call-screen__instruction">
          {automatic
            ? t('residentScreen.theCallWillStartIn')
            : t('residentScreen.pressTheButtonToAnswer')}
        </p>
        <div className="incoming-call-screen__sound" aria-hidden="true">
          <i />
          <i />
          <i />
          <i />
          <i />
        </div>
      </div>
    </section>
  );
}

function FamilyMessageBanner({ state, now }: { state: ScreenSnapshot['state']; now: number }) {
  const { text: message, index, count } = residentMessageAt(state, now);
  const bannerRef = useRef<HTMLElement>(null);
  const textRef = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    const banner = bannerRef.current;
    const text = textRef.current;
    if (!banner || !text || !message) return;
    const fit = () => {
      const bannerStyle = getComputedStyle(banner);
      const verticalPadding =
        Number.parseFloat(bannerStyle.paddingTop) + Number.parseFloat(bannerStyle.paddingBottom);
      const gap = Number.parseFloat(bannerStyle.rowGap || bannerStyle.gap) || 0;
      const meta = banner.querySelector<HTMLElement>('.tv-family-message-meta');
      const availableHeight = Math.max(
        24,
        banner.clientHeight - verticalPadding - (meta?.offsetHeight ?? 0) - gap - 4,
      );
      const maximum = Math.min(
        message.length <= 55 ? 62 : message.length <= 160 ? 50 : 40,
        banner.clientWidth * (message.length <= 55 ? 0.04 : 0.03),
      );
      // Start from the largest comfortable size and keep reducing it until the
      // complete message fits. Messages may contain up to 1,000 characters, so
      // the previous 14px floor could still leave the last lines outside the
      // fixed-height TV banner.
      let lower = 4;
      let upper = Math.max(lower, maximum);
      while (upper - lower > 0.5) {
        const candidate = (lower + upper) / 2;
        text.style.fontSize = `${candidate}px`;
        if (text.scrollHeight <= availableHeight + 1) lower = candidate;
        else upper = candidate;
      }
      text.style.fontSize = `${lower}px`;
    };
    fit();
    const fontReady = document.fonts?.ready.then(fit);
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(fit);
    observer?.observe(banner);
    window.addEventListener('resize', fit);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', fit);
      void fontReady;
    };
  }, [message]);
  if (!message) return null;
  return (
    <header ref={bannerRef} className="tv-family-message">
      <p ref={textRef}>{message}</p>
      <div className="tv-family-message-meta">
        {state.messageAuthor && <span>— {state.messageAuthor}</span>}
        {count > 1 && (
          <small>{t('residentScreen.messageCount', { index: index + 1, count })}</small>
        )}
      </div>
    </header>
  );
}

function ClockDate({ now, timezone }: { now: Date; timezone?: string }) {
  return (
    <section className="tv-card tv-clock" aria-label={t('residentScreen.timeAndDate')}>
      <strong>
        {now.toLocaleTimeString(dateLocale(), {
          hour: '2-digit',
          minute: '2-digit',
          timeZone: timezone,
        })}
      </strong>
      <span>
        {now.toLocaleDateString(dateLocale(), {
          weekday: 'long',
          day: 'numeric',
          month: 'long',
          year: 'numeric',
          timeZone: timezone,
        })}
      </span>
    </section>
  );
}

function weatherPresentation(code: number): { label: string; Icon: LucideIcon } {
  if (code === 0) return { label: t('residentScreen.sunny'), Icon: Sun };
  if (code <= 2) return { label: t('residentScreen.sunnySpells'), Icon: CloudSun };
  if (code === 3) return { label: t('residentScreen.cloudy'), Icon: Cloud };
  if (code === 45 || code === 48) return { label: t('residentScreen.fog'), Icon: CloudFog };
  if ([71, 73, 75, 77, 85, 86].includes(code))
    return { label: t('residentScreen.snow'), Icon: CloudSnow };
  if (code >= 95) return { label: t('residentScreen.thunderstorm'), Icon: CloudLightning };
  return { label: t('residentScreen.rain'), Icon: CloudRain };
}

function WeatherPanel({
  weather,
  citySet,
}: {
  weather: ScreenSnapshot['weather'];
  citySet: boolean;
}) {
  if (!weather) {
    return (
      <section
        className="tv-card tv-weather tv-weather--empty"
        aria-label={citySet ? t('residentScreen.weather') : t('residentScreen.weatherToSetUp')}
      >
        <CloudSun aria-hidden="true" />
        <div className="tv-weather-current">
          <strong>{t('residentScreen.weather')}</strong>
          <span>
            {citySet ? t('residentScreen.unavailable') : t('residentScreen.cityNotSetYet')}
          </span>
        </div>
      </section>
    );
  }
  const { label, Icon } = weatherPresentation(weather.weatherCode);
  const format = (value: number) =>
    new Intl.NumberFormat(dateLocale(), { maximumFractionDigits: 0 }).format(value);
  return (
    <section
      className="tv-card tv-weather"
      aria-label={t('residentScreen.weatherIn', { city: weather.city })}
    >
      <Icon aria-hidden="true" />
      <div className="tv-weather-current">
        <strong>{format(weather.temperature)}°C</strong>
        <b>{weather.city}</b>
        <span>{label}</span>
      </div>
      {(weather.minimum !== null || weather.maximum !== null) && (
        <div className="tv-weather-range">
          {weather.minimum !== null && <span>Min. {format(weather.minimum)}°</span>}
          {weather.maximum !== null && <span>Max. {format(weather.maximum)}°</span>}
        </div>
      )}
    </section>
  );
}

const eventIcons: Record<'visit' | 'appointment', LucideIcon> = {
  visit: UsersRound,
  appointment: Stethoscope,
};

function UpcomingEvents({
  agenda,
  timezone,
}: {
  agenda: ScreenSnapshot['agenda'];
  timezone?: string;
}) {
  return (
    <section className="tv-card tv-agenda" aria-label={t('residentScreen.todaySAppointments')}>
      <h2>
        <CalendarDays aria-hidden="true" /> {t('residentScreen.todaySAppointments')}
      </h2>
      {agenda.length ? (
        <ul>
          {agenda.map((item) => {
            const Icon = eventIcons[item.type];
            const date = new Date(item.startsAt);
            return (
              <li key={item.id}>
                {item.type === 'appointment' ? (
                  <span
                    className="tv-agenda-pictogram"
                    role="img"
                    aria-label={
                      (appointmentPictograms.some((option) => option.value === item.pictogram)
                        ? appointmentPictogramLabel(item.pictogram as AppointmentPictogram)
                        : null) ?? t('residentScreen.appointment')
                    }
                  >
                    {appointmentPictograms.find((option) => option.value === item.pictogram)
                      ?.emoji ?? '📅'}
                  </span>
                ) : (
                  <Icon aria-hidden="true" />
                )}
                <span>
                  <strong>{item.title}</strong>
                  <small>{t('residentScreen.today')}</small>
                </span>
                <time dateTime={item.startsAt}>
                  {date.toLocaleTimeString(dateLocale(), {
                    hour: '2-digit',
                    minute: '2-digit',
                    timeZone: timezone,
                  })}
                </time>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="tv-agenda-empty">{t('residentScreen.noAppointmentsToday')}</p>
      )}
    </section>
  );
}
export function ResidentScreen() {
  const [token] = useState(() => localStorage.getItem(key) ?? '');
  const [snapshot, setSnapshot] = useState<ScreenSnapshot>(() => {
    try {
      return JSON.parse(localStorage.getItem('elise-screen-state') ?? 'null') as ScreenSnapshot;
    } catch {
      return null as unknown as ScreenSnapshot;
    }
  });
  const [error, setError] = useState('');
  const [online, setOnline] = useState(false);
  const [now, setNow] = useState(new Date());
  const [source, setSource] = useState('');
  const [mediaStatus, setMediaStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [capabilities, setCapabilities] = useState<Record<string, boolean>>({
    camera: false,
    microphone: false,
  });
  const [photoIndex, setPhotoIndex] = useState(0);
  const [videoStatus, setVideoStatus] = useState<{ id: string; status: VideoStatus }>({
    id: '',
    status: 'loading',
  });
  const [radioStatus, setRadioStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const radioRef = useRef<HTMLAudioElement>(null);
  const fetching = useRef(false);
  const refresh = useCallback(async () => {
    if (fetching.current) return;
    fetching.current = true;
    try {
      const s = token
        ? await screenRequest<ScreenSnapshot>(
            'screen-device/heartbeat',
            capabilities,
            'POST',
            token,
          )
        : await screenRequest<ScreenSnapshot>('screen', undefined, 'GET');
      setSnapshot(s);
      setOnline(token ? true : s.online);
      localStorage.setItem(
        'elise-screen-state',
        JSON.stringify({ ...s, state: { ...s.state, call: null } }),
      );
    } catch {
      setOnline(false);
    } finally {
      fetching.current = false;
    }
  }, [token, capabilities]);
  useEffect(
    () =>
      subscribeScreenEvents(
        token ? 'screen-device/events' : 'screen/events',
        () => void refresh(),
        token || undefined,
      ),
    [token, refresh],
  );
  useEffect(() => {
    void refresh();
    const timer = setInterval(() => {
      setNow(new Date());
      void refresh();
    }, 2000);
    return () => clearInterval(timer);
  }, [refresh]);
  const latestCall = snapshot?.state.call ?? null;
  const fetchJoin = useCallback(
    (id: string) =>
      screenRequest<ScreenJoin>(`screen-device/calls/${id}/join`, undefined, 'POST', token),
    [token],
  );
  // While Élise is unreachable the call carries on: Jitsi shows its own reconnection.
  const {
    session: callSession,
    retryJoin,
    end: endCall,
  } = useCallSession({
    callId: latestCall?.id ?? null,
    active: !!token && !!latestCall?.acceptedAt,
    known: online,
    fetchJoin,
  });
  // Media stays paused while "Call ended" is still on screen.
  const inCall = (online && !!latestCall) || !!callSession;
  const callerName = useRef('');
  if (latestCall) callerName.current = latestCall.name;
  const button = useCallback(async () => {
    if (!token) return;
    if (!online) {
      setSnapshot((s) =>
        s
          ? {
              ...s,
              state: {
                ...s.state,
                call: null,
                playback: { ...s.state.playback, asleep: !s.state.playback.asleep },
              },
            }
          : s,
      );
      endCall();
      return;
    }
    await screenRequest('screen-device/button', undefined, 'POST', token);
    await refresh();
  }, [token, online, refresh, endCall]);
  useEffect(() => {
    const listener = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement) return;
      if (e.code === 'Space' || e.code === 'F13') {
        e.preventDefault();
        void button().catch((e) => setError(String(e)));
      }
    };
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  }, [button]);
  const call = online ? snapshot?.state.call : null;
  const heatwave = useHeatwaveScreen(token);
  // A kiosk stays open across deployments: fetch the new shell before reloading its assets.
  useEffect(() => {
    if (!token || !online || snapshot?.state.call) return;
    const current = document.querySelector<HTMLScriptElement>('script[type="module"][src]')?.src;
    if (!current || !new URL(current).pathname.startsWith('/assets/')) return;
    let disposed = false;
    const check = async () => {
      try {
        const response = await fetch('/resident-screen', { cache: 'no-store' });
        if (!response.ok) return;
        const page = new DOMParser().parseFromString(await response.text(), 'text/html');
        const source = page.querySelector('script[type="module"][src]')?.getAttribute('src');
        if (!disposed && source && new URL(source, location.origin).href !== current)
          location.reload();
      } catch {
        /* Retain the current screen during an Internet outage. */
      }
    };
    const timer = window.setInterval(() => void check(), 30000);
    return () => {
      disposed = true;
      window.clearInterval(timer);
    };
  }, [token, online, snapshot?.state.call?.id]);
  const state = snapshot?.state;
  const photos = state?.media.filter((m) => m.kind === 'photo') ?? [];
  const media = photos[photoIndex % Math.max(photos.length, 1)];
  const activeMedia = state?.media.find((item) => item.id === state.playback.mediaId);
  const activeVideo =
    activeMedia && ['tv', 'youtube'].includes(activeMedia.kind) ? activeMedia : undefined;
  const activeVideoKey = `${activeVideo?.id ?? ''}:${state?.commands.filter((command) => command.action === 'play').at(-1)?.id ?? ''}`;
  const reportVideoStatus = useCallback(
    (status: VideoStatus) => setVideoStatus({ id: activeVideoKey, status }),
    [activeVideoKey],
  );
  const currentVideoStatus = videoStatus.id === activeVideoKey ? videoStatus.status : 'loading';
  const activeTvChannel = activeVideo?.kind === 'tv' ? tvChannelByUrl(activeVideo.url) : undefined;
  // As on a television, the channel shows its logo when it starts, then gives the picture back.
  const [channelShownFor, setChannelShownFor] = useState('');
  useEffect(() => {
    if (!activeTvChannel || currentVideoStatus !== 'ready') return;
    const timer = window.setTimeout(() => setChannelShownFor(activeVideoKey), 6000);
    return () => window.clearTimeout(timer);
  }, [activeTvChannel, activeVideoKey, currentVideoStatus]);
  const showChannel =
    !!activeTvChannel && channelShownFor !== activeVideoKey && currentVideoStatus !== 'error';
  const activeRadio = activeMedia?.kind === 'stream' ? activeMedia : undefined;
  const activePodcast = activeMedia?.kind === 'podcast' ? activeMedia : undefined;
  const activeAudio = activeRadio ?? activePodcast;
  const videoPlaying =
    !!activeVideo &&
    currentVideoStatus === 'ready' &&
    !state?.playback.paused &&
    !state?.playback.asleep &&
    !inCall;
  useEffect(() => {
    setCapabilities((current) =>
      current.videoPlaying === videoPlaying ? current : { ...current, videoPlaying },
    );
  }, [videoPlaying]);

  useEffect(() => {
    const requestedIndex = photos.findIndex((photo) => photo.id === state?.playback.mediaId);
    if (requestedIndex >= 0) setPhotoIndex(requestedIndex);
  }, [state?.playback.mediaId, photos.map((photo) => photo.id).join(',')]);
  useEffect(() => {
    if (
      photos.length < 2 ||
      state?.playback.paused ||
      state?.playback.asleep ||
      inCall ||
      activeVideo
    )
      return;
    const timer = window.setInterval(
      () => setPhotoIndex((index) => (index + 1) % photos.length),
      (state?.settings.slideshowSeconds ?? 15) * 1000,
    );
    return () => window.clearInterval(timer);
  }, [
    photos.length,
    state?.playback.paused,
    state?.playback.asleep,
    state?.settings.slideshowSeconds,
    inCall,
    activeVideo?.id,
  ]);
  useEffect(() => {
    let disposed = false;
    let objectUrl = '';
    setSource('');
    setMediaStatus('loading');
    if (media) {
      if (media.url.startsWith('/api/'))
        void cachedMedia(media, token)
          .then((url) => {
            objectUrl = url;
            if (!disposed) setSource(url);
            else URL.revokeObjectURL(url);
          })
          .catch(() => {
            setMediaStatus('error');
            setError(t('residentScreen.localContentUnavailable'));
          });
      else setSource(media.url);
    }
    return () => {
      disposed = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [media?.id, token]);
  useEffect(() => {
    const player = radioRef.current;
    if (!player || !activeAudio) return;
    // The appliance controls the real HDMI sink so Jitsi, speech and media share one volume.
    player.volume = snapshot?.capabilities.host ? 1 : (state?.playback.volume ?? 30) / 100;
    if (state?.playback.paused || state?.playback.asleep || inCall) player.pause();
    else
      void player.play().catch((error: unknown) => {
        if (isPlaybackFailure(error)) setRadioStatus('error');
      });
  }, [
    activeAudio?.id,
    state?.playback.asleep,
    state?.playback.paused,
    state?.playback.volume,
    inCall,
    snapshot?.capabilities.host,
  ]);
  // The browser does not reconnect a radio by itself after an Internet cut.
  useEffect(() => {
    const player = radioRef.current;
    if (!player || !activeAudio) return;
    if (state?.playback.paused || state?.playback.asleep || inCall) return;
    const recovery = createAudioRecovery(player, activeAudio.kind === 'stream');
    const timer = window.setInterval(() => {
      if (!recovery.check()) return;
      void player.play().catch((error: unknown) => {
        if (isPlaybackFailure(error)) setRadioStatus('error');
      });
    }, AUDIO_CHECK_MS);
    return () => window.clearInterval(timer);
  }, [activeAudio?.id, state?.playback.asleep, state?.playback.paused, inCall]);
  // Keep a local copy of all uploaded media for an Internet outage.
  useEffect(() => {
    if (!online || !state) return;
    let stopped = false;
    void (async () => {
      for (const m of state.media.filter((m) => m.url.startsWith('/api/'))) {
        if (stopped) break;
        try {
          const url = await cachedMedia(m, token);
          URL.revokeObjectURL(url);
        } catch {
          /* Retry when connectivity returns. */
        }
      }
    })();
    return () => {
      stopped = true;
    };
  }, [state?.media.map((m) => m.id).join(','), online, token]);
  useEffect(() => {
    if (!online && snapshot) {
      setSnapshot((current) => {
        if (!current) return current;
        const next = structuredClone(current);
        advanceScreenSchedule(next.state, new Date(), next.timezone);
        return next;
      });
    }
  }, [online, now]);
  useEffect(() => {
    if (!snapshot?.state.settings.consent || !navigator.mediaDevices) return;
    void navigator.mediaDevices
      .enumerateDevices()
      .then((devices) =>
        setCapabilities((c) => ({
          ...c,
          camera: devices.some((d) => d.kind === 'videoinput'),
          microphone: hasPhysicalMicrophone(devices),
        })),
      )
      .catch(() => undefined);
  }, [snapshot?.state.settings.consent]);
  useEffect(() => {
    if (!token || !state || !online) return;
    for (const c of state.commands.filter(
      (c) => c.status === 'pending' && c.expiresAt > Date.now(),
    )) {
      const contentStatus = activeVideo
        ? currentVideoStatus
        : activeAudio
          ? radioStatus
          : mediaStatus;
      if (
        ['play', 'resume', 'next'].includes(c.action) &&
        (activeVideo || activeAudio || media) &&
        contentStatus === 'loading'
      )
        continue;
      const error =
        c.revision !== state.playback.revision
          ? t('residentScreen.replacedByAMoreRecent')
          : ['play', 'resume', 'next'].includes(c.action) && contentStatus === 'error'
            ? t('residentScreen.playbackUnavailable')
            : undefined;
      void screenRequest(
        `screen-device/commands/${c.id}/ack`,
        error ? { error } : {},
        'POST',
        token,
      ).catch(() => undefined);
    }
  }, [
    state?.commands,
    online,
    token,
    mediaStatus,
    radioStatus,
    currentVideoStatus,
    activeVideo?.id,
    activeAudio?.id,
  ]);
  if (!snapshot)
    return (
      <main className="resident-pair">
        <h1>{t('residentScreen.preparingTheTvDisplay')}</h1>
        <p>{t('residentScreen.eliseSetsUpTheResident')}</p>
        <p role="alert">{error}</p>
      </main>
    );
  return (
    <main className={`resident-display ${state?.playback.asleep && !call ? 'resident-sleep' : ''}`}>
      {!state?.playback.asleep && !call && heatwave?.active && <HeatwaveBanner view={heatwave} />}
      {!state?.playback.asleep && state && !call && (
        <FamilyMessageBanner state={state} now={now.getTime()} />
      )}
      {!state?.playback.asleep && !inCall && (
        <HydrationReminderOverlay reminder={heatwave?.active ? heatwave.reminder : null} />
      )}
      {callSession && !(call && call.id !== callSession.callId) && (
        <JitsiCall
          key={callSession.callId}
          variant="tv"
          join={callSession.join}
          peerName={callerName.current}
          ended={!!callSession.ended}
          joinFailed={!!callSession.joinFailed}
          onRetryJoin={retryJoin}
          devices={{ camera: !!capabilities.camera, microphone: !!capabilities.microphone }}
          onHangup={() => {
            const id = callSession.callId;
            endCall();
            void screenRequest(`screen-device/calls/${id}`, undefined, 'DELETE', token)
              .catch(() => undefined)
              .then(refresh);
          }}
        />
      )}
      {call && (!callSession || callSession.callId !== call.id) && (
        <IncomingCallOverlay callId={call.id} callerName={call.name} automatic={call.automatic} />
      )}
      <div
        className={`resident-program ${activeAudio ? 'has-radio' : ''}`}
        style={{ display: inCall || state?.playback.asleep ? 'none' : 'grid' }}
      >
        {activeVideo && (
          <>
            <ResidentVideo
              key={activeVideoKey}
              media={activeVideo}
              paused={state.playback.paused || state.playback.asleep || inCall}
              volume={snapshot.capabilities.host ? 100 : state.playback.volume}
              nextCommandId={
                [...state.commands]
                  .reverse()
                  .find(
                    (command) =>
                      command.action === 'next' &&
                      command.status === 'pending' &&
                      command.revision === state.playback.revision,
                  )?.id
              }
              onStatus={reportVideoStatus}
            />
            {showChannel && activeTvChannel && (
              <div className="resident-tv-channel">
                <TvChannelLogo channel={activeTvChannel} className="resident-tv-channel__logo" />
                <strong>{activeTvChannel.name}</strong>
              </div>
            )}
            {currentVideoStatus === 'error' && (
              <p className="resident-video-error" role="alert">
                {t('residentScreen.playbackUnavailableCheckTheInternet')}
              </p>
            )}
          </>
        )}
        <div className="tv-information-grid" style={{ display: activeVideo ? 'none' : undefined }}>
          <ClockDate now={now} timezone={snapshot?.timezone} />
          <WeatherPanel
            weather={snapshot?.weather ?? null}
            citySet={Boolean(state?.settings.weatherCity)}
          />
          <UpcomingEvents agenda={snapshot?.agenda ?? []} timezone={snapshot?.timezone} />
        </div>
        {activeAudio && (
          <section
            className={`resident-radio-banner ${activePodcast ? 'resident-radio-banner--podcast' : ''}`}
            aria-label={
              activePodcast ? t('residentScreen.podcastPlaying') : t('residentScreen.radioPlaying')
            }
            aria-live="polite"
          >
            <audio
              key={activeAudio.id}
              ref={radioRef}
              src={activeAudio.url}
              autoPlay
              preload="none"
              onLoadStart={() => setRadioStatus('loading')}
              onCanPlay={() => setRadioStatus('ready')}
              onPlaying={() => setRadioStatus('ready')}
              onError={() => setRadioStatus('error')}
            />
            <div className="resident-radio-banner__logo">
              {activePodcast ? <Headphones aria-hidden="true" /> : <Radio aria-hidden="true" />}
              {activeAudio.artworkUrl && (
                <img
                  src={activeAudio.artworkUrl}
                  alt=""
                  onError={(event) => {
                    event.currentTarget.style.display = 'none';
                  }}
                />
              )}
            </div>
            <div
              className={`resident-radio-banner__wave ${state.playback.paused ? 'is-paused' : ''}`}
              aria-hidden="true"
            >
              <i />
              <i />
              <i />
              <i />
            </div>
            <div className="resident-radio-banner__text">
              <span>
                {activePodcast
                  ? state.playback.paused
                    ? t('residentScreen.podcastPaused')
                    : t('residentScreen.podcastPlaying')
                  : state.playback.paused
                    ? t('residentScreen.radioPaused')
                    : t('residentScreen.nowPlaying')}
              </span>
              <strong>{activeAudio.title}</strong>
              {activePodcast && <small>{activePodcast.podcastShowTitle}</small>}
            </div>
            <b className={radioStatus === 'error' ? 'is-error' : ''}>
              {radioStatus === 'error'
                ? t('residentScreen.unavailable')
                : state.playback.paused
                  ? 'Pause'
                  : activePodcast
                    ? t('residentScreen.playing')
                    : t('residentScreen.live')}
            </b>
          </section>
        )}
        <section
          className="resident-content"
          aria-label={t('residentScreen.photoAlbum')}
          style={{ display: activeVideo ? 'none' : undefined }}
        >
          {source && media ? (
            <div className="tv-photo-frame">
              <div className="tv-photo-stage">
                <img className="tv-photo-backdrop" src={source} alt="" aria-hidden="true" />
                <img
                  key={media.id}
                  className="tv-photo"
                  src={source}
                  alt={media.title}
                  onLoad={() => setMediaStatus('ready')}
                  onError={() => setMediaStatus('error')}
                />
              </div>
              {media.title && <p className="tv-photo-caption">{media.title}</p>}
              {photos.length > 1 && (
                <>
                  <button
                    className="tv-photo-nav tv-photo-nav--previous"
                    aria-label={t('residentScreen.previousPhoto')}
                    onClick={() =>
                      setPhotoIndex((index) => (index - 1 + photos.length) % photos.length)
                    }
                  >
                    <ChevronLeft />
                  </button>
                  <button
                    className="tv-photo-nav tv-photo-nav--next"
                    aria-label={t('residentScreen.nextPhoto')}
                    onClick={() => setPhotoIndex((index) => (index + 1) % photos.length)}
                  >
                    <ChevronRight />
                  </button>
                  <div className="tv-photo-pagination" aria-label={`${photos.length} photos`}>
                    {photos.map((photo, index) => (
                      <i
                        key={photo.id}
                        className={index === photoIndex % photos.length ? 'is-current' : ''}
                      />
                    ))}
                  </div>
                </>
              )}
            </div>
          ) : (
            <div className="tv-photo-empty">
              <ImageIcon aria-hidden="true" />
              <h1>{snapshot?.resident}</h1>
              <p>{t('residentScreen.noFamilyPhotosHaveBeen')}</p>
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
