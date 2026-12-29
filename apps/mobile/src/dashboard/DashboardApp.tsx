import { MobileLiaisonPanel } from './MobileLiaisonPanel';
import { MobileCalendarPanel } from './MobileCalendarPanel';
import { MobileScreenPanel } from '../screen/MobileScreenPanel';
import { MobileWelcomePanel } from './MobileWelcomePanel';
import { MobilePeoplePanel } from './MobilePeoplePanel';
import { MobileSettingsPanel } from './MobileSettingsPanel';
import { MobileHomePlanPanel, roomSensorCount } from './MobileHomePlanPanel';
import { NightPathCard } from '../nightPath/NightPathCard';
import { canManageNightPaths, residentFirstName } from '../nightPath/night-path-view';
import { AddSensorFlow, AddSensorSheet, type SensorFlowApi } from '../sensors/AddSensorFlow';
import { sensorFlowApiFor } from '../sensors/pairingApi';
import {
  HomeConfigurationSheet,
  type HomeConfigurationApi,
  type HomeConfigurationTarget,
} from '../home/HomeConfigurationSheet';
import { HomeSetupBanner, HomeSetupInvite } from '../home/HomeSetupInvite';
import { AppleLiquidGlassBackground } from './AppleLiquidGlassBackground';
import { type MobileCallEnd, MobileCallOverlay } from '../screen/MobileCallOverlay';
import { Ionicons } from '@expo/vector-icons';
import { Sofa } from 'lucide-react-native';
import { configuredHomeDevicesForCategory, shouldRunHomeSetup } from '@elise/contracts';
import NetInfo from '@react-native-community/netinfo';
import type {
  ActivityEvent,
  ActivitySequence,
  HomePlan,
  HomeSummary,
  RoomSensorCategory,
  ScreenJoin,
  SensorDevice,
} from '@elise/contracts';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import {
  Alert,
  AppState,
  Image,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import EventSource, { type MessageEvent } from 'react-native-sse';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  isMobileApiAuthError,
  mobileApi,
  type AlertItem,
  type CameraItem,
  type JournalItem,
} from '../api';
import { caregiverPresenceCopy } from './presence-copy';
import type { SavedServer } from '../discovery/types';
import {
  activeServerUrl,
  preferredServerUrls,
  rememberActiveServerUrl,
} from '../discovery/helpers';
import {
  pushProblem,
  subscribeNotificationNavigation,
  subscribePushProblem,
} from '../notifications';
import { relativeTime } from './formatters';
import { isDemoServer } from '../demo/mock-api';
import { colors } from '../theme';
import { dateLocale } from '../locale';
import { currentLanguage, t, type Language } from '../i18n';
import { TabBarSpaceContext, useTabBarPadding } from './tabBarSpace';
import { Text, TextInput } from '../ui/Text';

type Tab = 'home' | 'activity' | 'alerts' | 'house' | 'journal' | 'screen' | 'people' | 'settings';
type IconName = React.ComponentProps<typeof Ionicons>['name'];
type SafetyCategory = Extract<RoomSensorCategory, 'fall_detection' | 'smoke' | 'water_leak'>;
type SafetyCoverage = { devices: SensorDevice[]; attentionCount: number };

const tabs = (): Array<{ id: Tab; label: string; icon: IconName; active: IconName }> => [
  { id: 'home', label: t('dashboardApp.home'), icon: 'home-outline', active: 'home' },
  { id: 'house', label: t('dashboardApp.myHome'), icon: 'home-outline', active: 'home' },
  { id: 'journal', label: t('dashboardApp.notebook'), icon: 'book-outline', active: 'book' },
  { id: 'screen', label: t('dashboardApp.tvDisplay'), icon: 'tv-outline', active: 'tv' },
  {
    id: 'settings',
    label: t('dashboardApp.settings'),
    icon: 'settings-outline',
    active: 'settings',
  },
];

const capabilityMeta: Record<string, { label: () => string; icon: IconName }> = {
  motion: { label: () => t('dashboardApp.capability.motion'), icon: 'walk-outline' },
  occupancy: { label: () => t('dashboardApp.capability.occupancy'), icon: 'person-outline' },
  person_presence: {
    label: () => t('dashboardApp.capability.personPresence'),
    icon: 'eye-outline',
  },
  contact: { label: () => t('dashboardApp.capability.contact'), icon: 'enter-outline' },
  button: { label: () => t('dashboardApp.capability.button'), icon: 'radio-button-on-outline' },
  temperature: {
    label: () => t('dashboardApp.capability.temperature'),
    icon: 'thermometer-outline',
  },
  humidity: { label: () => t('dashboardApp.capability.humidity'), icon: 'water-outline' },
  power: { label: () => t('dashboardApp.capability.power'), icon: 'flash-outline' },
  energy: { label: () => t('dashboardApp.capability.energy'), icon: 'battery-charging-outline' },
  battery: { label: () => t('dashboardApp.capability.battery'), icon: 'battery-half-outline' },
  light: { label: () => t('sensorCategories.light.label'), icon: 'bulb-outline' },
};
const capabilityLabel = (capability: string) => capabilityMeta[capability]?.label() ?? capability;

const fullDate = (value: string, timeZone = 'Europe/Paris') =>
  new Intl.DateTimeFormat(dateLocale(), {
    timeZone,
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(value));

const safetyCoverage = (
  plan: HomePlan,
  devices: SensorDevice[],
  category: SafetyCategory,
): SafetyCoverage => {
  const configured = configuredHomeDevicesForCategory(plan, devices, category);
  return {
    devices: configured,
    attentionCount: configured.filter(
      (device) =>
        !device.enabled ||
        device.installationStatus !== 'OPERATIONAL' ||
        device.capabilities.some(
          ({ capability, status }) => capability === category && status !== 'ONLINE',
        ),
    ).length,
  };
};

const safetyCoverageCopy = (coverage: SafetyCoverage | null, loading: boolean) => {
  if (loading) return t('dashboardApp.loadingSensors');
  if (!coverage) return t('dashboardApp.homeDataUnavailable');
  const { devices, attentionCount } = coverage;
  if (!devices.length) return t('dashboardApp.noDetectorConfigured');
  const onlineCount = devices.length - attentionCount;
  if (!attentionCount) return t('dashboardApp.sensorsOnline', { count: devices.length });
  if (!onlineCount) return t('dashboardApp.sensorsToCheck', { count: devices.length });
  return t('dashboardApp.onlineToCheck', { onlineCount, attentionCount });
};

const safetyCoverageTone = (coverage: SafetyCoverage | null, loading: boolean) =>
  loading
    ? 'pending'
    : !coverage
      ? 'unavailable'
      : !coverage.devices.length
        ? 'unconfigured'
        : coverage.attentionCount
          ? 'attention'
          : 'online';

const alertTitleText = (item: AlertItem) => {
  const titles: Record<string, () => string> = {
    WATER_LEAK: () => t('dashboardApp.alertTitle.waterLeakDetected'),
    SMOKE: () => t('dashboardApp.alertTitle.smokeDetected'),
    CARBON_MONOXIDE: () => t('dashboardApp.alertTitle.carbonMonoxideDetected'),
    FALL_DETECTION: () => t('dashboardApp.alertTitle.possibleFallDetected'),
    SOS: () => t('dashboardApp.alertTitle.assistanceButtonPressed'),
  };
  const title = titles[item.type];
  if (title) return title();
  if (item.type === 'SENSOR_OFFLINE') {
    const sensorName = item.title.replace(/ ne répond plus$/i, '');
    // The server writes this title in French; other languages rebuild it from the sensor name.
    return currentLanguage() === 'fr'
      ? item.title
      : t('dashboardApp.sensorIsOffline', { sensorName });
  }
  return item.title;
};

const alertExplanationText = (item: AlertItem) => {
  const explanations: Record<string, () => string> = {
    WATER_LEAK: () => t('dashboardApp.alertExplanation.waterLeak'),
    SMOKE: () => t('dashboardApp.alertExplanation.smoke'),
    CARBON_MONOXIDE: () => t('dashboardApp.alertExplanation.carbonMonoxide'),
    FALL_DETECTION: () => t('dashboardApp.alertExplanation.possibleFall'),
    SOS: () => t('dashboardApp.alertExplanation.assistanceButton'),
    SENSOR_OFFLINE: () => t('dashboardApp.alertExplanation.sensorOffline'),
  };
  return explanations[item.type]?.() ?? item.explanation;
};

const sensorEventText = (payload: unknown) => {
  if (!payload || typeof payload !== 'object') return t('dashboardApp.sensorEvent');
  const value = payload as Record<string, unknown>;
  if (value.fallStatus === 'fall_alarm') return t('dashboardApp.fallReported');
  if (value.fallStatus === 'fall_warning') return t('dashboardApp.possibleFallReported');
  if (value.fallStatus === 'normal') return t('dashboardApp.detectorReturnedToNormal');
  if (typeof value.active === 'boolean')
    return value.active ? t('dashboardApp.detectionActive') : t('dashboardApp.returnedToNormal');
  if (typeof value.open === 'boolean')
    return value.open ? t('dashboardApp.openingDetected') : t('dashboardApp.closed');
  return t('dashboardApp.sensorEvent');
};

interface DashboardAppProps {
  server: SavedServer;
  token: string;
  userName: string;
  locale: Language;
  onLocaleChange: (locale: Language) => void;
  onLogout: () => Promise<void>;
  /** Right after the installation: ask for the rooms at once if the home has none. */
  startHomeSetup?: boolean;
}

export function DashboardApp({
  server,
  token,
  userName,
  locale,
  onLocaleChange,
  onLogout,
  startHomeSetup = false,
}: DashboardAppProps) {
  const queryClient = useQueryClient();
  const insets = useSafeAreaInsets();
  const alertsBlocked = useSyncExternalStore(subscribePushProblem, pushProblem, pushProblem);
  // Floating tab bar: it sits low, over the home-indicator area like native iOS tab
  // bars, and pages scroll behind its glass. TAB_BAR_HEIGHT matches styles.tabBar.
  const tabBarBottom = Platform.OS === 'ios' ? Math.max(insets.bottom - 12, 10) : 0;
  const tabBarSpace =
    TAB_BAR_HEIGHT + tabBarBottom + (Platform.OS === 'ios' ? 0 : insets.bottom) + 12;
  const rootKey = useMemo(() => ['elise', server.id] as const, [server.id]);
  const [tab, setTab] = useState<Tab>('home');
  const [legacyJournal, setLegacyJournal] = useState(false);
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [pagesOpen, setPagesOpen] = useState(false);
  const [settingsSection, setSettingsSection] = useState<'general' | 'rules' | 'notifications'>(
    'general',
  );
  const [homeConfig, setHomeConfig] = useState<HomeConfigurationTarget | null>(null);
  const homeSetupAsked = useRef(!startHomeSetup);
  const [mobileCallId, setMobileCallId] = useState<string | null>(null);
  const [mobileCallJoin, setMobileCallJoin] = useState<ScreenJoin | null>(null);
  const [mobileCallJoinError, setMobileCallJoinError] = useState('');
  const [mobileCallJoinAttempt, setMobileCallJoinAttempt] = useState(0);
  const mobileCallJoinRequested = useRef<string | null>(null);
  const mobileCallStarting = useRef(false);
  const demoMode = isDemoServer(server);
  const loggedOutForAuth = useRef(false);

  useEffect(
    () =>
      subscribeNotificationNavigation((destination) => {
        setTab(destination);
        if (destination === 'journal') {
          setCalendarOpen(false);
          setLegacyJournal(false);
        }
        void queryClient.invalidateQueries({ queryKey: [...rootKey, destination] });
      }),
    [queryClient, rootKey],
  );

  const overview = useQuery({
    queryKey: [...rootKey, 'overview'],
    queryFn: () => mobileApi.overview(server, token),
  });
  const serverHealth = useQuery({
    queryKey: [...rootKey, 'server-health'],
    queryFn: () => mobileApi.health(server),
    enabled: !demoMode,
    refetchInterval: 30_000,
    refetchIntervalInBackground: false,
  });
  const currentUser = useQuery({
    queryKey: [...rootKey, 'current-user'],
    queryFn: () => mobileApi.me(server, token),
  });
  const homeSummary = useQuery({
    queryKey: [...rootKey, 'home-summary'],
    queryFn: () => mobileApi.homeSummary(server, token),
  });
  const screen = useQuery({
    queryKey: [...rootKey, 'screen'],
    queryFn: () => mobileApi.screen(server, token),
    refetchInterval: (query) => (query.state.data?.state.call ? 2_000 : false),
    refetchIntervalInBackground: false,
  });
  const schedule = useQuery({
    queryKey: [...rootKey, 'schedule'],
    queryFn: () => mobileApi.schedule(server, token),
  });
  const activity = useInfiniteQuery({
    queryKey: [...rootKey, 'activity'],
    queryFn: ({ pageParam }) => mobileApi.activity(server, token, pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (page) => page.nextCursor ?? undefined,
  });
  const alerts = useInfiniteQuery({
    queryKey: [...rootKey, 'alerts'],
    queryFn: ({ pageParam }) => mobileApi.alerts(server, token, pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (page) => page.nextCursor ?? undefined,
  });
  const journal = useInfiniteQuery({
    queryKey: [...rootKey, 'journal'],
    queryFn: ({ pageParam }) => mobileApi.journal(server, token, pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (page) => page.nextCursor ?? undefined,
  });
  const cameras = useQuery({
    queryKey: [...rootKey, 'cameras'],
    queryFn: () => mobileApi.cameras(server, token),
  });
  const sensorDevices = useQuery({
    queryKey: [...rootKey, 'sensor-devices'],
    queryFn: () => mobileApi.sensorDevices(server, token),
  });
  const homePlan = useQuery({
    queryKey: [...rootKey, 'home-plan'],
    queryFn: () => mobileApi.homePlan(server, token),
  });
  const sensorProtocols = useQuery({
    queryKey: [...rootKey, 'sensor-protocols'],
    queryFn: () => mobileApi.sensorProtocols(server, token),
  });
  const screenRole = currentUser.data?.role ?? 'VIEWER';
  const canConfigure = currentUser.data?.capabilities.includes('configuration:manage') ?? false;
  const household = useQuery({
    queryKey: [...rootKey, 'household'],
    queryFn: () => mobileApi.household(server, token),
    enabled: canConfigure,
  });
  const home = household.data?.home;
  const needsHomeSetup =
    homePlan.data !== undefined &&
    !(canConfigure && household.isPending) &&
    shouldRunHomeSetup({ plan: homePlan.data, installationStatus: home?.installationStatus });
  useEffect(() => {
    if (homeSetupAsked.current || !canConfigure || household.isPending || !homePlan.data) return;
    homeSetupAsked.current = true;
    if (!needsHomeSetup) return;
    setTab('house');
    setHomeConfig('SETUP');
  }, [canConfigure, homePlan.data, household.isPending, needsHomeSetup]);
  const sensorApi = useMemo(() => sensorFlowApiFor(server, token), [server, token]);
  const refetchHousehold = household.refetch;
  const homeConfigApi = useMemo<HomeConfigurationApi>(
    () => ({
      load: () => mobileApi.homePlan(server, token),
      save: (plan) => mobileApi.saveHomePlan(server, token, plan),
      rename: home
        ? async (name) => {
            const { type, timezone } = home;
            const address = home.address ?? '';
            await mobileApi.updateHome(server, token, { name, type, address, timezone });
            await refetchHousehold();
          }
        : undefined,
    }),
    [home, refetchHousehold, server, token],
  );

  const startMobileCall = async () => {
    if (demoMode) {
      Alert.alert(t('dashboardApp.simulatedCall'), t('dashboardApp.theDemoDoesNotStart'));
      return;
    }
    if (mobileCallStarting.current || mobileCallId) return;
    mobileCallStarting.current = true;
    try {
      const snapshot = await mobileApi.screenCall(server, token);
      const call = snapshot.state.call;
      if (!call) throw new Error(t('dashboardApp.theCallCouldNotBe'));
      mobileCallJoinRequested.current = null;
      setMobileCallJoin(null);
      setMobileCallJoinError('');
      queryClient.setQueryData([...rootKey, 'screen'], snapshot);
      setMobileCallId(call.id);
    } finally {
      mobileCallStarting.current = false;
    }
  };

  useEffect(() => {
    if (!mobileCallId) return;
    const call = screen.data?.state.call;
    if (!call || call.id !== mobileCallId) {
      setMobileCallId(null);
      setMobileCallJoin(null);
      setMobileCallJoinError('');
      mobileCallJoinRequested.current = null;
      return;
    }
    if (
      !call.acceptedAt ||
      call.userId !== currentUser.data?.id ||
      mobileCallJoinRequested.current === call.id
    )
      return;

    mobileCallJoinRequested.current = call.id;
    let disposed = false;
    void mobileApi
      .screenCallJoin(server, token, call.id)
      .then((join) => {
        if (!disposed) setMobileCallJoin(join);
      })
      .catch((cause) => {
        if (!disposed)
          setMobileCallJoinError(
            cause instanceof Error ? cause.message : t('dashboardApp.couldNotJoinTheVideo'),
          );
      });
    return () => {
      disposed = true;
    };
  }, [
    currentUser.data?.id,
    mobileCallId,
    mobileCallJoinAttempt,
    screen.data?.state.call?.acceptedAt,
    screen.data?.state.call?.id,
    screen.data?.state.call?.userId,
    server,
    token,
  ]);

  const endMobileCall = async (reason: MobileCallEnd = 'hangup') => {
    const callId = mobileCallId;
    setMobileCallId(null);
    setMobileCallJoin(null);
    setMobileCallJoinError('');
    mobileCallJoinRequested.current = null;
    if (!callId || demoMode) return;
    try {
      await mobileApi.screenEndCall(server, token, callId);
    } catch {
      // The TV already ended the call on its side: nothing to warn about.
      if (reason !== 'remote-ended')
        Alert.alert(t('dashboardApp.callEnded'), t('dashboardApp.theHomeScreenCouldNot'));
    } finally {
      void queryClient.invalidateQueries({ queryKey: [...rootKey, 'screen'] });
    }
  };

  // "Retry" on the call screen after a failed join: ask for a new seat in the same call.
  const retryMobileCallJoin = () => {
    mobileCallJoinRequested.current = null;
    setMobileCallJoin(null);
    setMobileCallJoinError('');
    setMobileCallJoinAttempt((attempt) => attempt + 1);
  };

  // Reopens the call screen for a call this user started and left (app closed, failed join).
  const rejoinMobileCall = () => {
    const call = screen.data?.state.call;
    if (!call || call.userId !== currentUser.data?.id) return;
    mobileCallJoinRequested.current = null;
    setMobileCallJoin(null);
    setMobileCallJoinError('');
    setMobileCallId(call.id);
  };

  const endOngoingCall = async () => {
    const call = screen.data?.state.call;
    if (!call || demoMode) return;
    try {
      await mobileApi.screenEndCall(server, token, call.id);
    } finally {
      void queryClient.invalidateQueries({ queryKey: [...rootKey, 'screen'] });
    }
  };

  const invalidateAll = () => queryClient.invalidateQueries({ queryKey: rootKey });

  useEffect(() => {
    let wasAvailable = true;
    return NetInfo.addEventListener((state) => {
      const available = state.isConnected !== false;
      if (available && !wasAvailable) {
        void queryClient.refetchQueries({ queryKey: rootKey, type: 'active' });
      }
      wasAvailable = available;
    });
  }, [queryClient, rootKey]);

  useEffect(() => {
    if (demoMode) return;
    let stream: EventSource | null = null;
    let streamUrl = '';
    let endpointIndex = 0;
    let reconnectTimer: ReturnType<typeof setTimeout> | undefined;
    let refreshTimer: ReturnType<typeof setTimeout> | undefined;
    const pendingDomains = new Set<string>();
    const refreshDomains = () => {
      refreshTimer = undefined;
      for (const domain of pendingDomains)
        void queryClient.invalidateQueries(
          { queryKey: [...rootKey, domain] },
          { cancelRefetch: false },
        );
      pendingDomains.clear();
    };
    let appActive = true;
    let disposed = false;
    let generation = 0;
    const clearReconnect = () => {
      if (reconnectTimer) clearTimeout(reconnectTimer);
      reconnectTimer = undefined;
    };
    const open = (preferActive = true) => {
      if (disposed || !appActive) return;
      clearReconnect();
      const urls = preferredServerUrls(server);
      if (!urls.length) return;
      if (preferActive) {
        const activeIndex = urls.indexOf(activeServerUrl(server));
        if (activeIndex >= 0) endpointIndex = activeIndex;
      }
      endpointIndex %= urls.length;
      const url = urls[endpointIndex];
      stream?.close();
      streamUrl = url;
      const currentGeneration = ++generation;
      const current = new EventSource(`${url}/api/v1/events`, {
        headers: { Authorization: `Bearer ${token}` },
        pollingInterval: 3_000,
      });
      stream = current;
      current.addEventListener('open', () => {
        if (currentGeneration !== generation) return;
        rememberActiveServerUrl(server, url);
      });
      current.addEventListener('error', () => {
        if (currentGeneration !== generation) return;
        endpointIndex = (endpointIndex + 1) % urls.length;
        reconnectTimer = setTimeout(() => open(false), 1_500);
      });
      current.addEventListener('message', (message: MessageEvent) => {
        if (currentGeneration !== generation) return;
        if (!message.data) return;
        try {
          const event = JSON.parse(message.data) as { type: string };
          if (event.type === 'heartbeat' || event.type === 'connected') return;
          const domains: Record<string, string[]> = {
            activity: [
              'overview',
              'activity',
              'summary',
              'activity-summary-day',
              'home-summary',
              'household',
              'presence',
            ],
            alerts: ['overview', 'alerts', 'alert-summary'],
            household: [
              'overview',
              'household',
              'home-plan',
              'sensor-devices',
              'sensor-protocols',
              'home-summary',
              'liaison',
            ],
            screen: ['screen'],
            home: ['overview', 'home-summary', 'screen', 'activity', 'summary', 'schedule'],
            liaison: ['liaison'],
            journal: ['journal'],
            schedule: ['overview', 'schedule', 'liaison'],
            presence: ['presence', 'presence-history'],
          };
          for (const domain of domains[event.type] ?? []) {
            if (
              event.type === 'activity' ||
              event.type === 'presence' ||
              event.type === 'household'
            ) {
              pendingDomains.add(domain);
              refreshTimer ??= setTimeout(refreshDomains, 3_000);
            } else {
              void queryClient.invalidateQueries(
                { queryKey: [...rootKey, domain] },
                { cancelRefetch: false },
              );
            }
          }
        } catch {
          // Ignore malformed local events; the next reconnect performs a full refresh.
        }
      });
    };
    open();
    const endpointCheck = setInterval(() => {
      if (activeServerUrl(server) !== streamUrl) open();
    }, 3_000);
    const state = AppState.addEventListener('change', (next) => {
      if (next === 'active') {
        appActive = true;
        open();
        void queryClient.refetchQueries({ queryKey: rootKey, type: 'active' });
      } else {
        appActive = false;
        generation += 1;
        clearReconnect();
        if (refreshTimer) clearTimeout(refreshTimer);
        refreshTimer = undefined;
        pendingDomains.clear();
        stream?.close();
        stream = null;
      }
    });
    const network = NetInfo.addEventListener((next) => {
      if (next.isConnected !== false && (!stream || streamUrl !== activeServerUrl(server))) open();
    });
    return () => {
      disposed = true;
      generation += 1;
      clearInterval(endpointCheck);
      clearReconnect();
      if (refreshTimer) clearTimeout(refreshTimer);
      state.remove();
      network();
      stream?.close();
    };
  }, [demoMode, queryClient, rootKey, server, token]);

  const authError = [
    overview.error,
    currentUser.error,
    homeSummary.error,
    screen.error,
    activity.error,
    alerts.error,
    journal.error,
    cameras.error,
    sensorDevices.error,
    homePlan.error,
    sensorProtocols.error,
  ].find(isMobileApiAuthError);

  useEffect(() => {
    if (!authError || loggedOutForAuth.current) return;
    loggedOutForAuth.current = true;
    void onLogout();
  }, [authError, onLogout]);

  const offline =
    !demoMode &&
    (serverHealth.isError || (serverHealth.isSuccess && serverHealth.data.status !== 'ok'));
  const hideGlobalHeader =
    tab === 'house' || tab === 'journal' || tab === 'screen' || tab === 'alerts';
  const activityItems = activity.data?.pages.flatMap((page) => page.items) ?? [];
  const alertItems = alerts.data?.pages.flatMap((page) => page.items) ?? [];
  const journalItems = journal.data?.pages.flatMap((page) => page.items) ?? [];

  const logout = () => {
    const confirmLogout = () => {
      queryClient.removeQueries({ queryKey: rootKey });
      void onLogout();
    };

    if (demoMode) {
      queryClient.removeQueries({ queryKey: rootKey });
      void onLogout();
      return;
    }

    const title = t('dashboardApp.signOut');
    const message = t('dashboardApp.offlineDataStoredOnThis');

    if (Platform.OS === 'web') {
      if (typeof window !== 'undefined' && window.confirm(`${title}\n\n${message}`)) {
        confirmLogout();
      }
      return;
    }

    Alert.alert(title, message, [
      { text: t('dashboardApp.cancel'), style: 'cancel' },
      {
        text: t('dashboardApp.signOut2'),
        style: 'destructive',
        onPress: confirmLogout,
      },
    ]);
  };

  return (
    <SafeAreaView style={styles.shell} edges={['top', 'left', 'right']}>
      {tab === 'home' && !demoMode && !offline && alertsBlocked ? (
        <Pressable
          accessibilityRole="button"
          style={styles.pushWarning}
          onPress={() => {
            setSettingsSection('notifications');
            setTab('settings');
          }}
        >
          <Ionicons name="notifications-off-outline" size={20} color={colors.alert} />
          <View style={styles.pushWarningCopy}>
            <Text style={styles.pushWarningTitle}>{t('dashboardApp.phoneGetsNoAlerts')}</Text>
            <Text style={styles.pushWarningText}>{t('dashboardApp.phoneGetsNoAlertsHelp')}</Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color={colors.alert} />
        </Pressable>
      ) : null}
      {demoMode ? (
        <View style={styles.demoBanner}>
          <View style={styles.demoBannerLabel}>
            <Ionicons name="sparkles-outline" size={15} color={colors.blue} />
            <Text style={styles.demoBannerText}>{t('dashboardApp.demoModeSampleData')}</Text>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('dashboardApp.exitDemo')}
            onPress={logout}
            style={styles.demoExitButton}
          >
            <Text style={styles.demoExitText}>{t('dashboardApp.exit')}</Text>
          </Pressable>
        </View>
      ) : null}
      {tab !== 'home' && !hideGlobalHeader && tab !== 'settings' && tab !== 'people' ? (
        <View style={styles.appHeader}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('dashboardApp.openTheOtherPages')}
            style={styles.headerMenuButton}
            onPress={() => setPagesOpen(true)}
          >
            <Ionicons name="menu-outline" size={23} color={colors.blue} />
          </Pressable>
        </View>
      ) : null}
      {tab === 'home' && canConfigure && needsHomeSetup ? (
        <HomeSetupBanner onStart={() => setHomeConfig('SETUP')} />
      ) : null}
      <TabBarSpaceContext.Provider value={tabBarSpace}>
        <View style={styles.content}>
          {tab === 'home' && (
            <MobileWelcomePanel
              server={server}
              token={token}
              userName={userName}
              locale={locale}
              overview={overview.data}
              homeSummary={homeSummary.data}
              screen={screen.data}
              schedule={schedule.data ?? []}
              activity={activityItems}
              refreshing={overview.isRefetching || homeSummary.isRefetching}
              connectionAvailable={!offline}
              onStartCall={startMobileCall}
              currentUserId={currentUser.data?.id}
              onRejoinCall={rejoinMobileCall}
              onEndOngoingCall={endOngoingCall}
              onRefresh={invalidateAll}
              onNavigate={setTab}
            />
          )}
          {tab === 'activity' && (
            <ActivityTab
              server={server}
              token={token}
              homeSummary={homeSummary.data}
              timeZone={homeSummary.data?.timezone ?? 'Europe/Paris'}
              refreshing={activity.isRefetching}
              onRefresh={invalidateAll}
              onOpenRoom={() => setTab('house')}
              onOpenJournal={() => setTab('journal')}
            />
          )}
          {tab === 'alerts' && (
            <AlertsTab
              server={server}
              token={token}
              locale={locale}
              items={alertItems}
              refreshing={alerts.isRefetching}
              onRefresh={invalidateAll}
              onMore={() => void alerts.fetchNextPage()}
              hasMore={alerts.hasNextPage}
              loadingMore={alerts.isFetchingNextPage}
              canManage={currentUser.data?.capabilities.includes('alerts:manage') ?? false}
              residentName={overview.data?.home?.resident ?? 'Élise'}
              timezone={homeSummary.data?.timezone ?? 'Europe/Paris'}
              homePlan={homePlan.data}
              sensorDevices={sensorDevices.data}
              safetyLoading={homePlan.isLoading || sensorDevices.isLoading}
              onCall={startMobileCall}
              onSettings={() => {
                setSettingsSection('rules');
                setTab('settings');
              }}
            />
          )}
          {tab === 'house' && (
            <HouseTab
              cameras={cameras.data ?? []}
              sensorDevices={sensorDevices.data}
              homePlan={homePlan.data}
              imageBaseUrl={activeServerUrl(server)}
              homePlanLoading={homePlan.isPending}
              homePlanError={homePlan.isError}
              protocols={sensorProtocols.data ?? []}
              server={server}
              token={token}
              canConfigure={canConfigure}
              needsHomeSetup={needsHomeSetup}
              onConfigureHome={setHomeConfig}
              residentFirstName={residentFirstName(
                homeSummary.data?.residentName || overview.data?.home?.resident,
              )}
              canManageNightPaths={canManageNightPaths(currentUser.data?.role)}
              sensorApi={sensorApi}
              onSensorsChanged={invalidateAll}
              refreshing={
                cameras.isRefetching ||
                sensorDevices.isRefetching ||
                homePlan.isRefetching ||
                sensorProtocols.isRefetching
              }
              onRefresh={invalidateAll}
            />
          )}
          {tab === 'screen' && (
            <Screen refreshing={screen.isRefetching} onRefresh={invalidateAll}>
              <MobileScreenPanel
                server={server}
                token={token}
                snapshot={screen.data}
                onChanged={() =>
                  void queryClient.invalidateQueries({ queryKey: [...rootKey, 'screen'] })
                }
              />
            </Screen>
          )}
          {tab === 'people' && (
            <MobilePeoplePanel
              server={server}
              token={token}
              role={screenRole}
              onBackToSettings={() => {
                setSettingsSection('general');
                setTab('settings');
              }}
            />
          )}
          {tab === 'settings' && (
            <MobileSettingsPanel
              server={server}
              token={token}
              role={screenRole}
              locale={locale}
              initialSection={settingsSection}
              screen={screen.data}
              onLocaleChange={onLocaleChange}
              onScreenUpdated={() =>
                void queryClient.invalidateQueries({ queryKey: [...rootKey, 'screen'] })
              }
              onOpenPage={setTab}
              onLogout={logout}
            />
          )}
          {tab === 'journal' && calendarOpen && (
            <MobileCalendarPanel
              server={server}
              token={token}
              onBack={() => setCalendarOpen(false)}
            />
          )}
          {tab === 'journal' && !legacyJournal && !calendarOpen && (
            <MobileLiaisonPanel
              server={server}
              token={token}
              offline={offline}
              schedule={schedule.data ?? []}
              alerts={alertItems}
              residentName={overview.data?.home?.resident ?? 'Élise'}
              onJournal={() => setLegacyJournal(true)}
              onCalendar={() => setCalendarOpen(true)}
            />
          )}
          {tab === 'journal' && legacyJournal && (
            <JournalTab
              items={journalItems}
              timezone={homeSummary.data?.timezone ?? 'Europe/Paris'}
              refreshing={journal.isRefetching}
              onRefresh={invalidateAll}
              onMore={() => void journal.fetchNextPage()}
              hasMore={journal.hasNextPage}
              onBack={() => setLegacyJournal(false)}
            />
          )}
        </View>
      </TabBarSpaceContext.Provider>
      {homeConfig && homePlan.data ? (
        <HomeConfigurationSheet
          plan={homePlan.data}
          target={homeConfig}
          api={homeConfigApi}
          homeName={home?.name}
          sensorCount={(roomId) =>
            homePlan.data ? roomSensorCount(homePlan.data, roomId, sensorDevices.data ?? []) : 0
          }
          onChanged={(plan) => {
            queryClient.setQueryData([...rootKey, 'home-plan'], plan);
            void invalidateAll();
          }}
          afterSetup={(plan) => (
            <AddSensorFlow
              plan={plan}
              devices={sensorDevices.data ?? []}
              api={sensorApi}
              onClose={() => setHomeConfig(null)}
              onInstalled={invalidateAll}
            />
          )}
          onClose={() => {
            if (homeConfig === 'SETUP') setTab('house');
            setHomeConfig(null);
          }}
        />
      ) : null}
      <MobileCallOverlay
        visible={Boolean(mobileCallId)}
        residentName={screen.data?.resident ?? overview.data?.home?.resident ?? 'Élise'}
        locale={locale}
        accepted={Boolean(
          screen.data?.state.call?.id === mobileCallId && screen.data.state.call.acceptedAt,
        )}
        join={mobileCallJoin}
        error={mobileCallJoinError}
        onEnd={endMobileCall}
        onRetry={retryMobileCallJoin}
      />
      <View
        style={[
          styles.tabBar,
          Platform.OS === 'ios' ? { bottom: tabBarBottom } : { paddingBottom: insets.bottom },
        ]}
      >
        {Platform.OS === 'ios' ? (
          <AppleLiquidGlassBackground style={StyleSheet.absoluteFill} />
        ) : null}
        {tabs().map((item) => {
          const active = item.id === tab;
          return (
            <Pressable
              key={item.id}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
              style={styles.tabButton}
              onPress={() => {
                setCalendarOpen(false);
                setTab(item.id);
              }}
            >
              <View style={[styles.tabIcon, active && styles.tabIconActive]}>
                {item.id === 'house' ? (
                  <Sofa
                    color={active ? colors.blue : colors.ink3}
                    size={22}
                    strokeWidth={active ? 2.25 : 1.9}
                  />
                ) : (
                  <Ionicons
                    name={active ? item.active : item.icon}
                    color={active ? colors.blue : colors.ink3}
                    size={21}
                  />
                )}
              </View>
              <Text
                numberOfLines={1}
                adjustsFontSizeToFit
                style={[styles.tabText, active && styles.tabTextActive]}
              >
                {item.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
      <Modal
        visible={pagesOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setPagesOpen(false)}
      >
        <Pressable style={styles.pagesBackdrop} onPress={() => setPagesOpen(false)}>
          <View style={styles.pagesSheet}>
            <View style={styles.pagesHeader}>
              <View>
                <Text style={styles.eyebrow}>{t('dashboardApp.yourHousehold')}</Text>
                <Text style={styles.pagesTitle}>{t('dashboardApp.allPages')}</Text>
              </View>
              <Pressable style={styles.close} onPress={() => setPagesOpen(false)}>
                <Ionicons name="close" size={22} color={colors.ink} />
              </Pressable>
            </View>
            {(
              [
                ['activity', t('dashboardApp.activity'), 'pulse-outline'],
                ['alerts', t('dashboardApp.alerts'), 'notifications-outline'],
                ['people', t('dashboardApp.people'), 'people-outline'],
              ] as Array<[Tab, string, IconName]>
            ).map(([id, label, icon]) => (
              <Pressable
                key={id}
                style={styles.pageMenuRow}
                onPress={() => {
                  setPagesOpen(false);
                  setCalendarOpen(false);
                  setTab(id);
                }}
              >
                <View style={styles.pageMenuIcon}>
                  <Ionicons name={icon} size={20} color={colors.blue} />
                </View>
                <Text style={styles.pageMenuLabel}>{label}</Text>
                <Ionicons name="chevron-forward" size={18} color={colors.ink3} />
              </Pressable>
            ))}
            <Pressable
              accessibilityRole="button"
              style={styles.pageMenuRow}
              onPress={() => {
                setPagesOpen(false);
                logout();
              }}
            >
              <View style={styles.pageMenuIcon}>
                <Ionicons name="log-out-outline" size={20} color={colors.alert} />
              </View>
              <Text style={[styles.pageMenuLabel, styles.pageMenuLabelDanger]}>
                {demoMode ? t('dashboardApp.exitDemo') : t('dashboardApp.signOut2')}
              </Text>
              <Ionicons name="chevron-forward" size={18} color={colors.ink3} />
            </Pressable>
          </View>
        </Pressable>
      </Modal>
    </SafeAreaView>
  );
}

function Screen({
  children,
  onRefresh,
}: React.PropsWithChildren<{
  refreshing: boolean;
  onRefresh: () => void | Promise<unknown>;
}>) {
  const [pullRefreshing, setPullRefreshing] = useState(false);
  const tabBarPadding = useTabBarPadding(28);
  const refresh = async () => {
    if (pullRefreshing) return;
    setPullRefreshing(true);
    try {
      await onRefresh();
    } finally {
      setPullRefreshing(false);
    }
  };
  return (
    <ScrollView
      showsVerticalScrollIndicator={false}
      refreshControl={
        <RefreshControl
          refreshing={pullRefreshing}
          onRefresh={() => void refresh()}
          tintColor={colors.blue}
        />
      }
      contentContainerStyle={[styles.scroll, tabBarPadding]}
    >
      {children}
    </ScrollView>
  );
}

function SectionTitle({
  eyebrow,
  title,
  action,
}: {
  eyebrow: string;
  title: string;
  action?: React.ReactNode;
}) {
  return (
    <View style={styles.sectionHead}>
      <View>
        <Text style={styles.eyebrow}>{eyebrow}</Text>
        <Text style={styles.sectionTitle}>{title}</Text>
      </View>
      {action}
    </View>
  );
}

function ActivityTab({
  server,
  token,
  timeZone,
  homeSummary,
  refreshing,
  onRefresh,
  onOpenRoom,
  onOpenJournal,
}: {
  server: SavedServer;
  token: string;
  timeZone: string;
  homeSummary?: HomeSummary;
  refreshing: boolean;
  onRefresh: () => void;
  onOpenRoom: (roomId: string) => void;
  onOpenJournal: () => void;
}) {
  const todayKey = dashboardDateKey(new Date(), timeZone);
  const [selectedDate, setSelectedDate] = useState(todayKey);
  const [compare, setCompare] = useState(false);
  const [comparisonDate, setComparisonDate] = useState('');
  const [expanded, setExpanded] = useState<string | null>(null);
  const [visibleSequences, setVisibleSequences] = useState(8);
  const daySummary = useQuery({
    queryKey: ['elise', server.id, 'activity-summary-day', selectedDate],
    queryFn: () => mobileApi.activitySummary(server, token, selectedDate),
  });
  const compareSummary = useQuery({
    queryKey: ['elise', server.id, 'activity-summary-day', comparisonDate],
    queryFn: () => mobileApi.activitySummary(server, token, comparisonDate),
    enabled: compare && Boolean(comparisonDate) && comparisonDate !== selectedDate,
  });
  const summary = daySummary.data;
  const sequences = [...(summary?.sequences ?? [])].sort(
    (left, right) => Date.parse(right.startedAt) - Date.parse(left.startedAt),
  );
  const usedRooms = new Set(sequences.flatMap((sequence) => sequence.roomNames)).size;
  const dates = Array.from({ length: 7 }, (_, index) => dashboardShiftDate(todayKey, -index));
  const durationMinutes = Math.round((summary?.observedSeconds ?? 0) / 60);
  const comparison = compareSummary.data;
  const comparisonRooms = new Set(
    (comparison?.sequences ?? []).flatMap((sequence) => sequence.roomNames),
  ).size;
  const liveAt =
    selectedDate === todayKey
      ? (homeSummary?.latestPresence?.occurredAt ??
        homeSummary?.presence.lastEvidenceAt ??
        homeSummary?.presence.lastConfirmedAt ??
        homeSummary?.presence.detectedAt ??
        null)
      : null;
  const lastReliable = summary?.lastReliableActivity;
  const selectedDateLabel =
    selectedDate === todayKey
      ? `${t('dashboardApp.today')} · ${dashboardDateLabel(selectedDate, timeZone)}`
      : dashboardDateLabel(selectedDate, timeZone);

  useEffect(() => {
    setVisibleSequences(8);
    setExpanded(null);
  }, [selectedDate]);

  return (
    <Screen refreshing={refreshing} onRefresh={onRefresh}>
      <SectionTitle eyebrow={t('dashboardApp.analysis')} title={t('dashboardApp.activity')} />
      <View style={styles.activityReliableBanner}>
        <Ionicons name="checkmark-circle-outline" size={18} color={colors.ok} />
        <Text style={styles.activityReliableText}>
          {lastReliable
            ? t('dashboardApp.theLatestReliableActivityWas', {
                roomName: lastReliable.roomName,
                dashboardClock: dashboardClock(lastReliable.occurredAt, timeZone),
              })
            : t('dashboardApp.noReliableActivityCanSummarise')}
        </Text>
      </View>
      <View style={styles.card}>
        <View style={styles.totalRow}>
          <View style={styles.rowCopy}>
            <Text style={styles.metricLabel}>{t('dashboardApp.dailyMoments')}</Text>
            <Text style={styles.trendText}>{t('dashboardApp.anOverviewOfTheDay')}</Text>
          </View>
          <Pressable
            style={styles.datePickerButton}
            onPress={() =>
              setSelectedDate(
                (current) => dates[(dates.indexOf(current) + 1) % dates.length] ?? todayKey,
              )
            }
          >
            <Ionicons name="calendar-outline" size={16} color={colors.blue} />
            <Text style={styles.datePickerText}>{selectedDateLabel}</Text>
            <Ionicons name="chevron-down" size={14} color={colors.blue} />
          </Pressable>
        </View>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.chips}
        >
          {dates.map((date) => (
            <Chip
              key={date}
              active={selectedDate === date}
              label={
                date === todayKey ? t('dashboardApp.today') : dashboardShortDate(date, timeZone)
              }
              onPress={() => {
                setSelectedDate(date);
                if (date === comparisonDate) setComparisonDate('');
              }}
            />
          ))}
        </ScrollView>
        <Pressable
          style={styles.compareToggle}
          onPress={() => {
            setCompare((value) => !value);
            if (compare) setComparisonDate('');
          }}
          accessibilityRole="switch"
          accessibilityState={{ checked: compare }}
        >
          <Ionicons name="git-compare-outline" size={16} color={colors.blue} />
          <Text style={styles.link}>{t('dashboardApp.compareWithAnotherDay')}</Text>
          <View style={[styles.toggleTrack, compare && styles.toggleTrackActive]}>
            <View style={[styles.toggleKnob, compare && styles.toggleKnobActive]} />
          </View>
        </Pressable>
        {compare ? (
          <View style={styles.comparePanel}>
            <Text style={styles.metricLabel}>{t('dashboardApp.compareWith')}</Text>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.chips}
            >
              {dates
                .filter((date) => date !== selectedDate)
                .map((date) => (
                  <Chip
                    key={date}
                    active={comparisonDate === date}
                    label={dashboardShortDate(date, timeZone)}
                    onPress={() => setComparisonDate(date)}
                  />
                ))}
            </ScrollView>
            {compare && comparisonDate ? (
              compareSummary.isPending ? (
                <Text style={styles.rowDetail}>{t('dashboardApp.comparing')}</Text>
              ) : comparison ? (
                <View style={styles.comparisonStats}>
                  <ComparisonStat
                    value={dashboardDelta(
                      sequences.length - comparison.sequences.length,
                      'moments',
                    )}
                    label={t('dashboardApp.momentsDetected')}
                  />
                  <ComparisonStat
                    value={dashboardDelta(
                      durationMinutes - Math.round(comparison.observedSeconds / 60),
                      'min',
                    )}
                    label={t('dashboardApp.ofActivity')}
                  />
                  <ComparisonStat
                    value={dashboardDelta(usedRooms - comparisonRooms, t('dashboardApp.rooms'))}
                    label={t('dashboardApp.roomsUsed')}
                  />
                </View>
              ) : (
                <Text style={styles.rowDetail}>
                  {t('dashboardApp.comparisonUnavailableForThisDay')}
                </Text>
              )
            ) : null}
          </View>
        ) : null}
        <View style={styles.momentStats}>
          <MomentStat
            icon="footsteps-outline"
            value={String(sequences.length)}
            label={t('dashboardApp.momentsDetected')}
            tone="blue"
          />
          <MomentStat
            icon="time-outline"
            value={dashboardDuration(summary?.observedSeconds ?? 0)}
            label={t('dashboardApp.ofActivity')}
            tone="green"
          />
          <MomentStat
            icon="home-outline"
            value={String(usedRooms)}
            label={t('dashboardApp.roomsUsed')}
            tone="amber"
          />
        </View>
      </View>
      <View style={styles.card}>
        <SectionTitle
          eyebrow={t('dashboardApp.timeline')}
          title={t('dashboardApp.observedMoments')}
        />
        {selectedDate === todayKey && homeSummary && liveAt ? (
          <View style={styles.liveMomentRow}>
            <View style={styles.liveTime}>
              <Text style={styles.liveTimeText}>{dashboardClock(liveAt, timeZone)}</Text>
              <Text style={styles.rowDetail}>{t('dashboardApp.rightNow')}</Text>
            </View>
            <View style={styles.timelineDotLive} />
            <View style={styles.liveCard}>
              <Ionicons name="footsteps-outline" size={18} color={colors.ok} />
              <View style={styles.rowCopy}>
                <Text style={styles.rowTitle}>{mobileActivityPresence(homeSummary)}</Text>
                <Text style={styles.rowDetail}>{t('dashboardApp.currentSituation')}</Text>
              </View>
            </View>
          </View>
        ) : null}
        {daySummary.isPending ? (
          <Text style={styles.rowDetail}>{t('dashboardApp.loadingMoments')}</Text>
        ) : null}
        {sequences.slice(0, visibleSequences).map((sequence) => (
          <View key={sequence.id} style={styles.sequenceBlock}>
            <Pressable
              style={styles.sequenceSummary}
              onPress={() =>
                setExpanded((current) => (current === sequence.id ? null : sequence.id))
              }
            >
              <View style={styles.liveTime}>
                <Text style={styles.liveTimeText}>
                  {dashboardClock(sequence.startedAt, timeZone)}
                </Text>
                <Text style={styles.rowDetail}>{dashboardRelative(sequence.startedAt)}</Text>
              </View>
              <View style={styles.timelineDot} />
              <View style={styles.sequenceCard}>
                <View style={styles.sequenceIcon}>
                  <Ionicons name="footsteps-outline" size={17} color={colors.blue} />
                </View>
                <View style={styles.rowCopy}>
                  <Text style={styles.rowTitle}>{dashboardSequenceSentence(sequence)}</Text>
                  <Text style={styles.rowDetail}>
                    {sequence.totalEventCount} {t('dashboardApp.events')} ·{' '}
                    {sequence.durationSeconds
                      ? t('dashboardApp.activityFor', {
                          dashboardDuration: dashboardDuration(sequence.durationSeconds),
                        })
                      : dashboardRelative(sequence.startedAt)}
                  </Text>
                </View>
                <Ionicons
                  name={expanded === sequence.id ? 'chevron-up' : 'chevron-down'}
                  size={16}
                  color={colors.ink3}
                />
              </View>
            </Pressable>
            {expanded === sequence.id ? (
              <View style={styles.sequenceEvents}>
                {sequence.hiddenEventCount > 0 ? (
                  <Text style={styles.rowDetail}>
                    {t('dashboardApp.repeatedEventsWereGrouped', {
                      hiddenEventCount: sequence.hiddenEventCount,
                    })}
                  </Text>
                ) : null}
                {sequence.events.map((event) => (
                  <Pressable
                    key={event.id}
                    style={styles.sequenceEvent}
                    onPress={() => onOpenRoom(event.roomId)}
                  >
                    <Text style={styles.sequenceEventTime}>
                      {dashboardClock(event.occurredAt, timeZone)}
                    </Text>
                    <View style={styles.eventIcon}>
                      <Ionicons
                        name={capabilityMeta[event.capability]?.icon ?? 'pulse-outline'}
                        size={16}
                        color={colors.blue}
                      />
                    </View>
                    <View style={styles.rowCopy}>
                      <Text style={styles.rowTitle}>{mobileEventDescription(event)}</Text>
                      <Text style={styles.rowDetail}>
                        {event.roomName} · {event.sensorName ?? t('dashboardApp.homeSensor')}
                      </Text>
                    </View>
                    <Text
                      style={[
                        styles.reliability,
                        event.quality === 'good' ? styles.reliable : styles.unreliable,
                      ]}
                    >
                      {event.quality === 'good'
                        ? t('dashboardApp.reliable')
                        : t('dashboardApp.toConfirm')}
                    </Text>
                  </Pressable>
                ))}
              </View>
            ) : null}
          </View>
        ))}
        {!daySummary.isPending && !sequences.length && !(selectedDate === todayKey && liveAt) ? (
          <Empty icon="pulse-outline" text={t('dashboardApp.noReliableMomentMatchesThis')} />
        ) : null}
        {visibleSequences < sequences.length ? (
          <Pressable
            style={styles.loadMore}
            onPress={() => setVisibleSequences((value) => value + 8)}
          >
            <Text style={styles.link}>{t('dashboardApp.showEarlierMoments')}</Text>
          </Pressable>
        ) : null}
        {summary?.hasMoreSequences && visibleSequences >= sequences.length ? (
          <View style={styles.olderNote}>
            <Text style={styles.rowDetail}>{t('dashboardApp.olderEventsRemainAvailableIn')}</Text>
            <Pressable onPress={onOpenJournal}>
              <Text style={styles.link}>{t('dashboardApp.openTheLog')}</Text>
            </Pressable>
          </View>
        ) : null}
      </View>
    </Screen>
  );
}

function dashboardDateKey(date: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const part = (type: string) => parts.find((item) => item.type === type)?.value ?? '00';
  return `${part('year')}-${part('month')}-${part('day')}`;
}
function dashboardShiftDate(value: string, offset: number) {
  const date = new Date(`${value}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
}
function dashboardDateLabel(value: string, timezone: string) {
  return new Date(`${value}T12:00:00Z`).toLocaleDateString(dateLocale(), {
    timeZone: timezone,
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  });
}
function dashboardShortDate(value: string, timezone: string) {
  return new Date(`${value}T12:00:00Z`).toLocaleDateString(dateLocale(), {
    timeZone: timezone,
    day: 'numeric',
    month: 'short',
  });
}
function dashboardClock(value: string, timezone: string) {
  return new Date(value).toLocaleTimeString(dateLocale(), {
    timeZone: timezone,
    hour: '2-digit',
    minute: '2-digit',
  });
}
function dashboardRelative(value: string) {
  return relativeTime(value);
}
function dashboardDuration(seconds: number) {
  const minutes = Math.max(0, Math.round(seconds / 60));
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const remainder = minutes % 60;
  return remainder
    ? t('common.durationHoursMinutes', { hours, minutes: remainder })
    : t('common.durationHours', { hours });
}
function dashboardDelta(value: number, unit: string) {
  return value === 0
    ? t('dashboardApp.same')
    : `${value > 0 ? '+' : '−'}${Math.abs(value)} ${unit}`;
}
function dashboardSequenceSentence(sequence: ActivitySequence) {
  const passage = sequence.passages[0];
  if (passage)
    return t('dashboardApp.movementBetweenAnd', {
      fromLevelName: passage.fromLevelName,
      toLevelName: passage.toLevelName,
    });
  if (sequence.roomNames.length > 1) {
    const first = sequence.roomNames[0] ?? t('dashboardApp.theHome');
    const last = sequence.roomNames.at(-1) ?? first;
    return first === last
      ? t('dashboardApp.roundTripBackTo', { first })
      : t('dashboardApp.movementFromTo', { first, last });
  }
  return t('dashboardApp.activityObservedIn', {
    room: sequence.roomNames[0] ?? t('dashboardApp.theHome'),
  });
}
function dashboardPayload(event: ActivityEvent) {
  return event.payload && typeof event.payload === 'object' && !Array.isArray(event.payload)
    ? (event.payload as Record<string, unknown>)
    : {};
}
function mobileEventDescription(event: ActivityEvent) {
  const payload = dashboardPayload(event);
  const context =
    payload.context && typeof payload.context === 'object' && !Array.isArray(payload.context)
      ? (payload.context as Record<string, unknown>)
      : {};
  const raw = payload.open ?? payload.active ?? payload.value ?? payload.state;
  if (
    event.capability === 'contact' ||
    event.capability === 'dry_contact' ||
    (event.capability === 'occupancy' && context.role === 'BED')
  ) {
    const open =
      raw === true || raw === 'open' || raw === 'contact_open' || raw === 'on' || raw === 1;
    if (context.role === 'BED')
      return open === (context.bedOccupiedWhen === 'OPEN' || event.capability === 'occupancy')
        ? t('dashboardApp.bedOccupied')
        : t('dashboardApp.bedEmpty');
    return open
      ? event.capability === 'dry_contact'
        ? t('dashboardApp.contactOpen')
        : t('dashboardApp.openingDetected')
      : event.capability === 'dry_contact'
        ? t('dashboardApp.contactClosed')
        : t('dashboardApp.closingDetected');
  }
  if (event.capability === 'motion') return t('dashboardApp.movementDetected');
  if (event.capability === 'occupancy' || event.capability === 'person_presence')
    return t('dashboardApp.presenceDetected');
  if (event.capability === 'button') return t('dashboardApp.callButtonPressed');
  const value =
    typeof raw === 'string' || typeof raw === 'number' || typeof raw === 'boolean'
      ? String(raw)
      : '';
  return value
    ? `${capabilityLabel(event.capability)} · ${value}${event.unit ? ` ${event.unit}` : ''}`
    : capabilityLabel(event.capability);
}
function mobileActivityPresence(data: HomeSummary) {
  const roomId =
    data.latestPresence?.roomId ?? data.presence.confirmedRoomId ?? data.presence.roomId;
  const room = data.rooms.find(({ id }) => id === roomId);
  return room
    ? t('dashboardApp.presenceObservedIn', { name: room.name })
    : caregiverPresenceCopy(data.presence).detail;
}
function ComparisonStat({ value, label }: { value: string; label: string }) {
  return (
    <View style={styles.comparisonStat}>
      <Text style={styles.comparisonValue}>{value}</Text>
      <Text style={styles.rowDetail}>{label}</Text>
    </View>
  );
}
function MomentStat({
  icon,
  value,
  label,
  tone,
}: {
  icon: IconName;
  value: string;
  label: string;
  tone: 'blue' | 'green' | 'amber';
}) {
  return (
    <View style={styles.momentStat}>
      <View
        style={[
          styles.momentIcon,
          tone === 'green'
            ? styles.momentIconGreen
            : tone === 'amber'
              ? styles.momentIconAmber
              : null,
        ]}
      >
        <Ionicons
          name={icon}
          size={17}
          color={tone === 'green' ? colors.ok : tone === 'amber' ? colors.amber : colors.blue}
        />
      </View>
      <Text style={styles.momentValue}>{value}</Text>
      <Text style={styles.rowDetail}>{label}</Text>
    </View>
  );
}

function SafetySensorCard({
  icon,
  iconColor,
  iconBackground,
  eyebrow,
  title,
  coverage,
  loading,
}: {
  icon: IconName;
  iconColor: string;
  iconBackground: string;
  eyebrow: string;
  title: string;
  coverage: SafetyCoverage | null;
  locale: Language;
  loading: boolean;
}) {
  const tone = safetyCoverageTone(coverage, loading);
  return (
    <View style={[styles.card, styles.alertSafetyCard]}>
      <View style={styles.alertSafetyHeader}>
        <View style={[styles.alertSafetyIcon, { backgroundColor: iconBackground }]}>
          <Ionicons name={icon} size={23} color={iconColor} />
        </View>
        <View style={styles.rowCopy}>
          <Text style={styles.alertSafetyEyebrow}>{eyebrow}</Text>
          <Text style={styles.alertSafetyTitle}>{title}</Text>
          <Text
            style={[
              styles.alertSafetyDetail,
              tone === 'online'
                ? styles.alertSafetyOnline
                : tone === 'attention'
                  ? styles.alertSafetyAttention
                  : null,
            ]}
          >
            {safetyCoverageCopy(coverage, loading)}
          </Text>
        </View>
      </View>
    </View>
  );
}

function AlertsTab({
  server,
  token,
  locale,
  items,
  refreshing,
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
  locale: Language;
  items: AlertItem[];
  refreshing: boolean;
  onRefresh: () => void;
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
  const client = useQueryClient();
  const [filter, setFilter] = useState<'ALL' | 'OPEN' | 'ACKNOWLEDGED' | 'RESOLVED'>('ALL');
  const [showHistory, setShowHistory] = useState(false);
  const [severity, setSeverity] = useState<'ALL' | AlertItem['severity']>('ALL');
  const [room, setRoom] = useState('ALL');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [displayedCount, setDisplayedCount] = useState(8);
  const [selected, setSelected] = useState<AlertItem | null>(null);
  const [snapshotVisible, setSnapshotVisible] = useState(false);
  const [dismissOpen, setDismissOpen] = useState(false);
  const [dismissReason, setDismissReason] = useState('');
  const [callOpen, setCallOpen] = useState(false);
  const urgentCount = useQuery({
    queryKey: ['elise', server.id, 'alert-summary'],
    queryFn: () => mobileApi.alertSummary(server, token),
  });
  const detail = useQuery({
    queryKey: ['elise', server.id, 'alert-detail', selected?.id],
    queryFn: () => mobileApi.alertDetail(server, token, selected!.id),
    enabled: Boolean(selected),
  });
  const rooms = [
    ...new Map(
      items.filter((item) => item.room).map((item) => [item.room!.id, item.room!]),
    ).values(),
  ];
  const fallCoverage =
    homePlan && sensorDevices ? safetyCoverage(homePlan, sensorDevices, 'fall_detection') : null;
  const smokeCoverage =
    homePlan && sensorDevices ? safetyCoverage(homePlan, sensorDevices, 'smoke') : null;
  const waterCoverage =
    homePlan && sensorDevices ? safetyCoverage(homePlan, sensorDevices, 'water_leak') : null;
  const todayKey = dashboardDateKey(new Date(), timezone);
  const matching = items.filter(
    (item) =>
      (filter === 'ALL' ||
        (filter === 'RESOLVED'
          ? ['RESOLVED', 'DISMISSED'].includes(item.status)
          : item.status === filter)) &&
      (severity === 'ALL' || item.severity === severity) &&
      (room === 'ALL' || item.room?.id === room),
  );
  const isOngoing = (item: AlertItem) => ['OPEN', 'ACKNOWLEDGED'].includes(item.status);
  const currentItems = matching.filter(
    (item) => dashboardDateKey(new Date(item.openedAt), timezone) === todayKey || isOngoing(item),
  );
  const olderItems = matching.filter(
    (item) => dashboardDateKey(new Date(item.openedAt), timezone) !== todayKey && !isOngoing(item),
  );
  const olderCount = olderItems.length;
  const filtered = showHistory ? olderItems : currentItems;
  const visible = filtered.slice(0, displayedCount);
  const hasMoreLoaded = filtered.length > visible.length;
  const extraFilterCount = Number(severity !== 'ALL') + Number(room !== 'ALL');
  useEffect(() => {
    setDisplayedCount(8);
  }, [filter, severity, room, showHistory]);
  const mutation = useMutation({
    mutationFn: ({
      id,
      status,
      note,
    }: {
      id: string;
      status: 'ACKNOWLEDGED' | 'RESOLVED' | 'DISMISSED';
      note?: string;
    }) => mobileApi.transitionAlert(server, token, id, status, note),
    onSuccess: async () => {
      setSelected(null);
      setDismissOpen(false);
      setDismissReason('');
      await client.invalidateQueries({ queryKey: ['elise', server.id] });
    },
  });
  const act = (status: 'ACKNOWLEDGED' | 'RESOLVED' | 'DISMISSED', note?: string) => {
    if (!selected) return;
    if (!canManage) return;
    Alert.alert(
      t('dashboardApp.confirmThisAction'),
      status === 'ACKNOWLEDGED'
        ? t('dashboardApp.theAlertWillStayVisible')
        : t('dashboardApp.theAlertWillLeaveThe'),
      [
        { text: t('dashboardApp.cancel'), style: 'cancel' },
        {
          text: t('dashboardApp.confirm'),
          onPress: () => mutation.mutate({ id: selected.id, status, note }),
        },
      ],
    );
  };
  const closeDetail = () => {
    setSelected(null);
    setDismissOpen(false);
    setCallOpen(false);
  };
  const actualDetail = detail.data?.id === selected?.id ? detail.data : null;
  const observations =
    actualDetail?.observations.filter((entry) => entry.quality !== 'INVALID') ?? [];
  const latestValue =
    observations[0]?.payload &&
    typeof observations[0].payload === 'object' &&
    'value' in observations[0].payload
      ? (observations[0].payload as { value?: unknown }).value
      : null;
  const numberValue =
    typeof latestValue === 'number'
      ? latestValue
      : typeof latestValue === 'string' &&
          latestValue.trim() &&
          Number.isFinite(Number(latestValue))
        ? Number(latestValue)
        : null;
  const timelineEntries = selected
    ? [
        {
          id: 'opened',
          at: selected.openedAt,
          label: t('dashboardApp.situationDetected'),
        },
        ...(actualDetail?.transitions ?? []).map((entry) => ({
          id: entry.id,
          at: entry.createdAt,
          label: `${alertStatusLabel(entry.to)}${entry.note ? ` · ${entry.note}` : ''}`,
        })),
        ...observations.slice(0, 3).map((entry) => {
          const measured = numberFromPayload(entry.payload);
          return {
            id: entry.id,
            at: entry.occurredAt,
            label:
              measured !== null
                ? `${t('dashboardApp.reading')} ${measured} ${actualDetail?.sensor?.unit ?? ''}`
                : sensorEventText(entry.payload),
          };
        }),
      ].sort((left, right) => Date.parse(left.at) - Date.parse(right.at))
    : [];
  return (
    <Screen refreshing={refreshing} onRefresh={onRefresh}>
      <SectionTitle
        eyebrow={t('dashboardApp.homeAlerts')}
        title={t('dashboardApp.alerts')}
        action={
          <Pressable onPress={onSettings}>
            <Text style={styles.link}>{t('dashboardApp.alertRules')}</Text>
          </Pressable>
        }
      />
      <View
        style={styles.alertSafetyCards}
        accessibilityLabel={t('dashboardApp.homeSafetySensors')}
      >
        <SafetySensorCard
          icon="shield-outline"
          iconColor={colors.ink3}
          iconBackground={colors.blueSoft}
          eyebrow={t('dashboardApp.personalSafety')}
          title={t('dashboardApp.fallDetection')}
          coverage={fallCoverage}
          locale={locale}
          loading={safetyLoading}
        />
        <SafetySensorCard
          icon="flame-outline"
          iconColor={colors.alert}
          iconBackground={colors.alertSoft}
          eyebrow={t('dashboardApp.homeSafety')}
          title={t('dashboardApp.smokeDetection')}
          coverage={smokeCoverage}
          locale={locale}
          loading={safetyLoading}
        />
        <SafetySensorCard
          icon="water-outline"
          iconColor={colors.blue}
          iconBackground={colors.blueSoft}
          eyebrow={t('dashboardApp.homeSafety')}
          title={t('dashboardApp.waterLeakDetection')}
          coverage={waterCoverage}
          locale={locale}
          loading={safetyLoading}
        />
      </View>
      <View
        style={[
          styles.alertReassurance,
          (urgentCount.data?.urgentCount ?? 0) > 0 && styles.alertReassuranceUrgent,
        ]}
      >
        <Ionicons
          name="shield-checkmark-outline"
          size={22}
          color={(urgentCount.data?.urgentCount ?? 0) > 0 ? colors.alert : colors.ok}
        />
        <View style={styles.rowCopy}>
          <Text style={styles.rowTitle}>
            {urgentCount.isError
              ? t('dashboardApp.urgentStatusUnavailable')
              : urgentCount.data?.urgentCount
                ? t('dashboardApp.urgentAlertsOngoing', { count: urgentCount.data.urgentCount })
                : t('dashboardApp.noUrgentAlertsRightNow')}
          </Text>
          <Text style={styles.rowDetail}>
            {showHistory
              ? t('dashboardApp.situationsInHistory', { count: visible.length })
              : t('dashboardApp.recentSituationsShown', { count: visible.length })}
          </Text>
        </View>
      </View>
      <Segment
        options={[
          ['ALL', showHistory ? t('dashboardApp.all') : t('dashboardApp.current')],
          ['OPEN', t('dashboardApp.open')],
          ['ACKNOWLEDGED', t('dashboardApp.acknowledged')],
          ['RESOLVED', t('dashboardApp.resolved')],
        ]}
        value={filter}
        onChange={(value) => setFilter(value as typeof filter)}
      />
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: filtersOpen }}
        style={[styles.filterToggle, filtersOpen && styles.filterToggleActive]}
        onPress={() => setFiltersOpen((value) => !value)}
      >
        <Ionicons name="filter-outline" size={17} color={colors.blue} />
        <Text style={styles.filterToggleText}>
          {filtersOpen ? t('dashboardApp.hideFilters') : t('dashboardApp.filterAlerts')}
        </Text>
        {extraFilterCount > 0 ? (
          <View style={styles.filterCountBadge}>
            <Text style={styles.filterCountText}>{extraFilterCount}</Text>
          </View>
        ) : null}
        <Ionicons
          name={filtersOpen ? 'chevron-up' : 'chevron-down'}
          size={15}
          color={colors.ink3}
        />
      </Pressable>
      {filtersOpen ? (
        <View style={styles.alertFilterPanel}>
          <View style={styles.alertFilterPanelHeading}>
            <View>
              <Text style={styles.alertFilterPanelTitle}>{t('dashboardApp.refineAlerts')}</Text>
              <Text style={styles.alertFilterPanelDetail}>
                {filtered.length} {t('dashboardApp.result')}
                {filtered.length > 1 ? 's' : ''}
              </Text>
            </View>
            {extraFilterCount > 0 ? (
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  setSeverity('ALL');
                  setRoom('ALL');
                }}
                style={styles.alertFilterReset}
              >
                <Text style={styles.alertFilterResetText}>{t('dashboardApp.reset')}</Text>
              </Pressable>
            ) : null}
          </View>
          <View
            accessibilityRole="radiogroup"
            accessibilityLabel={t('dashboardApp.priority')}
            style={styles.alertFilterGroup}
          >
            <Text style={styles.alertFilterLabel}>{t('dashboardApp.priority2')}</Text>
            <View style={styles.alertFilterOptions}>
              {(['ALL', 'INFO', 'ATTENTION', 'URGENT'] as const).map((value) => (
                <Pressable
                  key={value}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: severity === value }}
                  onPress={() => setSeverity(value)}
                  style={[
                    styles.alertFilterPill,
                    severity === value && styles.alertFilterPillActive,
                  ]}
                >
                  <Text
                    style={[
                      styles.alertFilterPillText,
                      severity === value && styles.alertFilterPillTextActive,
                    ]}
                  >
                    {value === 'ALL'
                      ? t('dashboardApp.all')
                      : value === 'INFO'
                        ? 'Information'
                        : value === 'ATTENTION'
                          ? t('dashboardApp.needsAttention')
                          : t('dashboardApp.urgent')}
                  </Text>
                </Pressable>
              ))}
            </View>
          </View>
          <View
            accessibilityRole="radiogroup"
            accessibilityLabel={t('dashboardApp.room')}
            style={styles.alertFilterGroup}
          >
            <Text style={styles.alertFilterLabel}>{t('dashboardApp.room2')}</Text>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.alertFilterRoomOptions}
            >
              <Pressable
                accessibilityRole="radio"
                accessibilityState={{ selected: room === 'ALL' }}
                onPress={() => setRoom('ALL')}
                style={[styles.alertFilterPill, room === 'ALL' && styles.alertFilterPillActive]}
              >
                <Text
                  style={[
                    styles.alertFilterPillText,
                    room === 'ALL' && styles.alertFilterPillTextActive,
                  ]}
                >
                  {t('dashboardApp.allRooms')}
                </Text>
              </Pressable>
              {rooms.map((value) => (
                <Pressable
                  key={value.id}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: room === value.id }}
                  onPress={() => setRoom(value.id)}
                  style={[
                    styles.alertFilterPill,
                    room === value.id && styles.alertFilterPillActive,
                  ]}
                >
                  <Text
                    style={[
                      styles.alertFilterPillText,
                      room === value.id && styles.alertFilterPillTextActive,
                    ]}
                  >
                    {value.name}
                  </Text>
                </Pressable>
              ))}
            </ScrollView>
          </View>
        </View>
      ) : null}
      <View style={styles.card}>
        {visible.map((item) => (
          <Pressable
            key={item.id}
            style={styles.alertRow}
            onPress={() => {
              setSnapshotVisible(false);
              setSelected(item);
            }}
          >
            <View
              style={[
                styles.severity,
                {
                  backgroundColor:
                    item.severity === 'URGENT'
                      ? colors.alert
                      : item.severity === 'ATTENTION'
                        ? colors.amber
                        : colors.blue,
                },
              ]}
            />
            <View style={styles.rowCopy}>
              <View style={styles.alertMeta}>
                <Text style={styles.statusText}>
                  {item.status === 'ACKNOWLEDGED'
                    ? t('dashboardApp.acknowledged2')
                    : item.status === 'OPEN'
                      ? t('dashboardApp.open2')
                      : item.status === 'RESOLVED'
                        ? t('dashboardApp.resolved2')
                        : t('dashboardApp.dismissed')}
                </Text>
                <Text style={styles.rowTime}>{relativeTime(item.openedAt)}</Text>
              </View>
              <Text style={styles.alertTitle}>{alertTitleText(item)}</Text>
              <Text numberOfLines={2} style={styles.alertExplanation}>
                {alertExplanationText(item)}
              </Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color={colors.ink3} />
          </Pressable>
        ))}
        {!visible.length ? (
          <Empty
            icon="checkmark-circle-outline"
            text={
              loadingMore && !visible.length
                ? showHistory
                  ? t('dashboardApp.loadingOlderSituations')
                  : t('dashboardApp.loadingSituations')
                : olderCount > 0 && !showHistory
                  ? t('dashboardApp.noRecentOrOngoingAlerts')
                  : filter !== 'RESOLVED'
                    ? t('dashboardApp.noAlertsNeedYourAttention')
                    : t('dashboardApp.noAlertsInTheHistory')
            }
          />
        ) : null}
        {hasMoreLoaded ? (
          <Pressable
            accessibilityRole="button"
            onPress={() => setDisplayedCount((count) => count + 8)}
            style={styles.alertPaginationButton}
          >
            <Text style={styles.alertPaginationText}>{t('dashboardApp.show8MoreSituations')}</Text>
            <Ionicons name="chevron-down" size={16} color={colors.blue} />
          </Pressable>
        ) : null}
        {!showHistory && !hasMoreLoaded && hasMore ? (
          <Pressable
            accessibilityRole="button"
            disabled={loadingMore}
            onPress={() => {
              setDisplayedCount(visible.length + 8);
              onMore();
            }}
            style={styles.alertPaginationButton}
          >
            <Text style={styles.alertPaginationText}>
              {loadingMore ? t('dashboardApp.loading') : t('dashboardApp.loadMoreSituations')}
            </Text>
            <Ionicons name="chevron-down" size={16} color={colors.blue} />
          </Pressable>
        ) : null}
        {!showHistory && olderCount > 0 ? (
          <Pressable
            accessibilityRole="button"
            onPress={() => setShowHistory(true)}
            style={[styles.alertPaginationButton, styles.alertHistoryButton]}
          >
            <Text style={styles.alertPaginationText}>{t('dashboardApp.viewOlderSituations')}</Text>
            {olderCount > 0 ? (
              <View style={styles.filterCountBadge}>
                <Text style={styles.filterCountText}>{olderCount}</Text>
              </View>
            ) : null}
            <Ionicons name="chevron-down" size={16} color={colors.blue} />
          </Pressable>
        ) : null}
        {showHistory && !hasMoreLoaded && hasMore ? (
          <Pressable
            accessibilityRole="button"
            disabled={loadingMore}
            onPress={() => {
              setDisplayedCount(visible.length + 8);
              onMore();
            }}
            style={styles.alertPaginationButton}
          >
            <Text style={styles.alertPaginationText}>
              {loadingMore ? t('dashboardApp.loading') : t('dashboardApp.loadMoreSituations')}
            </Text>
            <Ionicons name="chevron-down" size={16} color={colors.blue} />
          </Pressable>
        ) : null}
        {showHistory ? (
          <Pressable
            accessibilityRole="button"
            onPress={() => setShowHistory(false)}
            style={styles.alertHistoryButton}
          >
            <Text style={styles.alertHistoryText}>{t('dashboardApp.backToCurrentSituations')}</Text>
          </Pressable>
        ) : null}
      </View>
      <Modal
        visible={Boolean(selected)}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={closeDetail}
      >
        <SafeAreaView style={styles.modal}>
          <View style={styles.modalHeader}>
            <Pressable style={styles.close} onPress={closeDetail}>
              <Ionicons name="close" size={22} color={colors.ink} />
            </Pressable>
            <Text style={styles.modalLabel}>{t('dashboardApp.alertDetails')}</Text>
            <View style={styles.close} />
          </View>
          {selected ? (
            <ScrollView contentContainerStyle={styles.modalContent}>
              <View
                style={[
                  styles.largeAlertIcon,
                  { backgroundColor: selected.severity === 'URGENT' ? colors.alert : colors.amber },
                ]}
              >
                <Ionicons name="notifications" color={colors.onDark} size={30} />
              </View>
              <Text style={styles.modalTitle}>{alertTitleText(selected)}</Text>
              <Text style={styles.modalDate}>{fullDate(selected.openedAt, timezone)}</Text>
              <View style={styles.explanationCard}>
                <Text style={styles.explanationTitle}>{t('dashboardApp.whatWasObserved')}</Text>
                <Text style={styles.explanationText}>{alertExplanationText(selected)}</Text>
                {selected.room?.name ? (
                  <Text style={styles.rowDetail}>
                    {t('dashboardApp.room3')} {selected.room.name}
                  </Text>
                ) : null}
                {selected.type === 'INACTIVITY' && selected.lastMovement ? (
                  <Text style={styles.rowDetail}>
                    {t('dashboardApp.lastReliableMovement')}{' '}
                    {fullDate(selected.lastMovement.occurredAt, timezone)}
                    {selected.lastMovement.roomName ? ` · ${selected.lastMovement.roomName}` : ''}
                  </Text>
                ) : null}
              </View>
              {detail.isPending ? (
                <Text style={styles.rowDetail}>{t('dashboardApp.loadingObservations')}</Text>
              ) : null}
              {actualDetail?.sensor ? (
                <View style={styles.alertMeasure}>
                  <Ionicons name="thermometer-outline" size={18} color={colors.blue} />
                  <Text style={styles.rowDetail}>
                    {t('dashboardApp.sensor')}{' '}
                    {actualDetail.sensor.sourceName ?? actualDetail.sensor.capability}
                    {numberValue !== null
                      ? ` · ${numberValue}${actualDetail.sensor.unit ? ` ${actualDetail.sensor.unit}` : ''}`
                      : ''}
                    {observations[0] ? ` · ${relativeTime(observations[0].occurredAt)}` : ''}
                  </Text>
                </View>
              ) : null}
              {selected.cameraSnapshots?.length ? (
                <View style={styles.mobileAlertSnapshot}>
                  {snapshotVisible ? (
                    <>
                      <Image
                        style={styles.mobileAlertSnapshotImage}
                        source={{
                          uri: `${activeServerUrl(server)}/api/v1/alerts/${selected.id}/snapshot`,
                          headers: { Authorization: `Bearer ${token}` },
                        }}
                      />
                      <Text style={styles.mobileAlertSnapshotNote}>
                        {t('dashboardApp.localImageDeletedAutomaticallyAfter')}
                      </Text>
                    </>
                  ) : (
                    <Pressable
                      style={styles.mobileSnapshotButton}
                      onPress={() => setSnapshotVisible(true)}
                    >
                      <Ionicons name="image-outline" size={18} color={colors.ok} />
                      <Text style={styles.mobileSnapshotButtonText}>
                        {t('dashboardApp.showTheRoomSnapshot')}
                      </Text>
                    </Pressable>
                  )}
                </View>
              ) : null}
              {actualDetail?.transitions?.length || observations.length ? (
                <View style={styles.timeline}>
                  <Text style={styles.eyebrow}>{t('dashboardApp.timeline')}</Text>
                  {timelineEntries.map((entry) => (
                    <View key={entry.id} style={styles.timelineRow}>
                      <View style={styles.timelineDot} />
                      <Text style={styles.timelineText}>
                        {entry.label} · {fullDate(entry.at, timezone)}
                      </Text>
                    </View>
                  ))}
                </View>
              ) : null}
              {['OPEN', 'ACKNOWLEDGED'].includes(selected.status) ? (
                <View style={styles.alertActions}>
                  {canManage && selected.status === 'OPEN' ? (
                    <Pressable style={styles.primaryButton} onPress={() => act('ACKNOWLEDGED')}>
                      <Text style={styles.primaryButtonText}>{t('dashboardApp.acknowledge')}</Text>
                    </Pressable>
                  ) : null}
                  <Pressable style={styles.secondaryButton} onPress={() => setCallOpen(true)}>
                    <Text style={styles.secondaryButtonText}>
                      {t('dashboardApp.call', { residentName })}
                    </Text>
                  </Pressable>
                  {canManage ? (
                    <Pressable style={styles.secondaryButton} onPress={() => act('RESOLVED')}>
                      <Text style={styles.secondaryButtonText}>
                        {t('dashboardApp.markAsResolved')}
                      </Text>
                    </Pressable>
                  ) : null}
                  {canManage ? (
                    <Pressable onPress={() => setDismissOpen(true)}>
                      <Text style={styles.dismissText}>{t('dashboardApp.reportAFalseAlarm')}</Text>
                    </Pressable>
                  ) : null}
                </View>
              ) : null}
              {dismissOpen ? (
                <View style={styles.dismissPanel}>
                  <Text style={styles.explanationTitle}>
                    {t('dashboardApp.whyIsThisAlertFalse')}
                  </Text>
                  <TextInput
                    value={dismissReason}
                    onChangeText={setDismissReason}
                    multiline
                    maxLength={1000}
                    placeholder={t('dashboardApp.describeWhatHappened')}
                    style={styles.dismissInput}
                  />
                  <View style={styles.dismissButtons}>
                    <Pressable style={styles.secondaryButton} onPress={() => setDismissOpen(false)}>
                      <Text style={styles.secondaryButtonText}>{t('dashboardApp.cancel')}</Text>
                    </Pressable>
                    <Pressable
                      disabled={!dismissReason.trim() || mutation.isPending}
                      style={[
                        styles.primaryButton,
                        (!dismissReason.trim() || mutation.isPending) && styles.buttonDisabled,
                      ]}
                      onPress={() => act('DISMISSED', dismissReason.trim())}
                    >
                      <Text style={styles.primaryButtonText}>{t('dashboardApp.confirm')}</Text>
                    </Pressable>
                  </View>
                </View>
              ) : null}
            </ScrollView>
          ) : null}
        </SafeAreaView>
      </Modal>
      <Modal
        visible={callOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setCallOpen(false)}
      >
        <View style={styles.confirmBackdrop}>
          <View style={styles.confirmCard}>
            <Text style={styles.modalTitle}>{t('dashboardApp.call2', { residentName })}</Text>
            <Text style={styles.rowDetail}>{t('dashboardApp.theHomeScreenWillAnswer')}</Text>
            <View style={styles.dismissButtons}>
              <Pressable style={styles.secondaryButton} onPress={() => setCallOpen(false)}>
                <Text style={styles.secondaryButtonText}>{t('dashboardApp.cancel')}</Text>
              </Pressable>
              <Pressable
                style={styles.primaryButton}
                onPress={() => {
                  setCallOpen(false);
                  void onCall().catch(() =>
                    Alert.alert(
                      t('dashboardApp.callUnavailable'),
                      t('dashboardApp.theCallCannotBeStarted'),
                    ),
                  );
                }}
              >
                <Text style={styles.primaryButtonText}>{t('dashboardApp.startTheCall')}</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </Screen>
  );
}

function numberFromPayload(payload: unknown): number | null {
  if (!payload || typeof payload !== 'object' || !('value' in payload)) return null;
  const value = payload.value;
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() && Number.isFinite(Number(value)))
    return Number(value);
  return null;
}
function alertStatusLabel(status: AlertItem['status']) {
  return status === 'ACKNOWLEDGED'
    ? t('dashboardApp.acknowledged3')
    : status === 'RESOLVED'
      ? t('dashboardApp.resolved3')
      : status === 'DISMISSED'
        ? t('dashboardApp.dismissed2')
        : t('dashboardApp.open3');
}

function mobileSensorDeviceHealth(device: SensorDevice): 'ONLINE' | 'DEGRADED' | 'OFFLINE' {
  const primaryCapabilities = device.capabilities.filter(({ primary }) => primary);
  const capabilities = primaryCapabilities.length > 0 ? primaryCapabilities : device.capabilities;
  const statuses = capabilities.map(({ status }) => status);
  if (!device.enabled || statuses.length === 0 || statuses.every((status) => status === 'OFFLINE'))
    return 'OFFLINE';
  if (statuses.some((status) => ['DEGRADED', 'OFFLINE', 'UNKNOWN'].includes(status)))
    return 'DEGRADED';
  return 'ONLINE';
}

function HouseTab({
  cameras,
  sensorDevices,
  homePlan,
  imageBaseUrl,
  homePlanLoading,
  homePlanError,
  protocols,
  server,
  token,
  canConfigure,
  needsHomeSetup,
  onConfigureHome,
  sensorApi,
  residentFirstName: resident,
  canManageNightPaths: canManageNight,
  onSensorsChanged,
  refreshing,
  onRefresh,
}: {
  server: SavedServer;
  token: string;
  canConfigure: boolean;
  needsHomeSetup: boolean;
  onConfigureHome: (target: HomeConfigurationTarget) => void;
  sensorApi: SensorFlowApi;
  residentFirstName: string;
  canManageNightPaths: boolean;
  onSensorsChanged: () => void;
  cameras: CameraItem[];
  sensorDevices: SensorDevice[] | undefined;
  homePlan: HomePlan | undefined;
  imageBaseUrl: string;
  homePlanLoading: boolean;
  homePlanError: boolean;
  protocols: Array<{ id: string; available: boolean; native: boolean }>;
  refreshing: boolean;
  onRefresh: () => void;
}) {
  const [roomDetailOpen, setRoomDetailOpen] = useState(false);
  const [addingSensor, setAddingSensor] = useState<{ roomId?: string } | null>(null);
  const sensorCounts = sensorDevices?.reduce(
    (counts, device) => {
      counts[mobileSensorDeviceHealth(device)] += 1;
      return counts;
    },
    { ONLINE: 0, DEGRADED: 0, OFFLINE: 0 },
  );
  const onlineCameras = cameras.filter((camera) => camera.status === 'ONLINE').length;
  return (
    <Screen refreshing={refreshing} onRefresh={onRefresh}>
      {!roomDetailOpen && (
        <SectionTitle eyebrow={t('dashboardApp.household')} title={t('dashboardApp.theHome2')} />
      )}
      {homePlan && needsHomeSetup ? (
        <HomeSetupInvite
          resume={homePlan.levels.some(({ rooms }) => rooms.length > 0)}
          onStart={canConfigure ? () => onConfigureHome('SETUP') : undefined}
        />
      ) : (
        <MobileHomePlanPanel
          plan={homePlan}
          sensorDevices={sensorDevices}
          cameras={cameras}
          imageBaseUrl={imageBaseUrl}
          loading={homePlanLoading}
          error={homePlanError}
          onRefresh={onRefresh}
          onRoomDetailChange={setRoomDetailOpen}
          onAddSensor={
            canConfigure && homePlan
              ? (roomId) => setAddingSensor(roomId ? { roomId } : {})
              : undefined
          }
          onManageRooms={canConfigure ? () => onConfigureHome('MANAGE') : undefined}
          onEditRoom={canConfigure ? (roomId) => onConfigureHome({ roomId }) : undefined}
        />
      )}
      {addingSensor && homePlan ? (
        <AddSensorSheet
          plan={homePlan}
          devices={sensorDevices ?? []}
          api={sensorApi}
          initialRoomId={addingSensor.roomId}
          onClose={() => setAddingSensor(null)}
          onInstalled={onSensorsChanged}
        />
      ) : null}
      {!roomDetailOpen && !canConfigure && homePlan && !needsHomeSetup ? (
        <Text style={styles.addSensorHint}>{t('mobileSensors.adminOnly')}</Text>
      ) : null}
      {!roomDetailOpen && homePlan ? (
        <NightPathCard
          server={server}
          token={token}
          resident={resident}
          canManage={canManageNight}
        />
      ) : null}
      {!roomDetailOpen && (
        <View style={styles.card}>
          <SectionTitle
            eyebrow={t('dashboardApp.homeStatus')}
            title={t('dashboardApp.homeEquipment')}
          />
          <EquipmentStateRow
            label={t('dashboardApp.online')}
            value={sensorCounts?.ONLINE ?? '—'}
            color={colors.ok}
          />
          <EquipmentStateRow
            label={t('dashboardApp.degraded')}
            value={sensorCounts?.DEGRADED ?? '—'}
            color={colors.amber}
          />
          <EquipmentStateRow
            label={t('dashboardApp.offline')}
            value={sensorCounts?.OFFLINE ?? '—'}
            color={colors.alert}
          />
          <EquipmentStateRow
            label={t('dashboardApp.camerasAvailable')}
            value={onlineCameras}
            color={colors.blue}
          />
          <View style={styles.protocolRow}>
            <Ionicons name="radio-outline" size={18} color={colors.blue} />
            <Text style={styles.rowTitle}>{t('dashboardApp.zigbeeNetwork')}</Text>
            <Text style={styles.protocolState}>
              {protocols.find(({ id }) => id === 'zigbee')?.available
                ? t('dashboardApp.available')
                : t('dashboardApp.toSetUp')}
            </Text>
          </View>
        </View>
      )}
    </Screen>
  );
}

function EquipmentStateRow({
  label,
  value,
  color,
}: {
  label: string;
  value: number | string;
  color: string;
}) {
  return (
    <View style={styles.equipmentStateRow}>
      <View style={[styles.equipmentStateDot, { backgroundColor: color }]} />
      <Text style={styles.rowTitle}>{label}</Text>
      <Text style={styles.equipmentStateValue}>{value}</Text>
    </View>
  );
}

function journalDayKey(value: Date, timezone: string): string {
  const parts = new Intl.DateTimeFormat('en', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    timeZone: timezone,
  }).formatToParts(value);
  const part = (type: string) => parts.find((item) => item.type === type)?.value ?? '';
  return `${part('year')}-${part('month')}-${part('day')}`;
}

function shiftJournalDayKey(value: string, days: number): string {
  const [year, month, day] = value.split('-').map(Number);
  const shifted = new Date(Date.UTC(year ?? 0, (month ?? 1) - 1, (day ?? 1) + days));
  return `${shifted.getUTCFullYear()}-${String(shifted.getUTCMonth() + 1).padStart(2, '0')}-${String(shifted.getUTCDate()).padStart(2, '0')}`;
}

function journalKindMeta(kind: string): {
  label: string;
  icon: IconName;
  tone: 'blue' | 'green' | 'amber';
} {
  if (kind === 'DAILY_SUMMARY') {
    return { label: t('dashboardApp.dailySummary'), icon: 'sparkles-outline', tone: 'blue' };
  }
  if (kind === 'NOTE') {
    return { label: t('dashboardApp.familyNote'), icon: 'create-outline', tone: 'green' };
  }
  return { label: t('dashboardApp.event'), icon: 'time-outline', tone: 'amber' };
}

function JournalTab({
  items,
  timezone,
  refreshing,
  onRefresh,
  onMore,
  hasMore,
  onBack,
}: {
  items: JournalItem[];
  timezone: string;
  refreshing: boolean;
  onRefresh: () => void;
  onMore: () => void;
  hasMore?: boolean;
  onBack: () => void;
}) {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(timer);
  }, []);

  const recentItems = useMemo(() => {
    const today = journalDayKey(now, timezone);
    const firstDay = shiftJournalDayKey(today, -6);
    return items.filter((item) => {
      if (item.kind !== 'DAILY_SUMMARY') return true;
      const summaryDay = item.id.startsWith('liaison-summary:')
        ? item.id.slice(-10)
        : journalDayKey(new Date(item.occurredAt), timezone);
      return summaryDay >= firstDay && summaryDay <= today;
    });
  }, [items, now, timezone]);

  const groups = useMemo(() => {
    const sorted = [...recentItems].sort(
      (left, right) => new Date(right.occurredAt).getTime() - new Date(left.occurredAt).getTime(),
    );
    const result: Array<{ key: string; date: Date; items: JournalItem[] }> = [];
    for (const item of sorted) {
      const date = new Date(item.occurredAt);
      const key = journalDayKey(date, timezone);
      const existing = result.find((group) => group.key === key);
      if (existing) existing.items.push(item);
      else result.push({ key, date, items: [item] });
    }
    return result;
  }, [recentItems, timezone]);

  const today = journalDayKey(now, timezone);
  const dateHeading = (date: Date) => {
    const key = journalDayKey(date, timezone);
    if (key === today) return t('dashboardApp.today');
    if (key === shiftJournalDayKey(today, -1)) return t('dashboardApp.yesterday');
    return new Intl.DateTimeFormat(dateLocale(), {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      timeZone: timezone,
    }).format(date);
  };
  const formatTime = (value: string) =>
    new Intl.DateTimeFormat(dateLocale(), {
      hour: '2-digit',
      minute: '2-digit',
      timeZone: timezone,
    }).format(new Date(value));

  return (
    <Screen refreshing={refreshing} onRefresh={onRefresh}>
      <View style={styles.journalHero}>
        <View style={styles.journalHeroCopy}>
          <Text style={styles.journalHeroTitle}>{t('dashboardApp.householdLog')}</Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('dashboardApp.backToTheNotebook')}
          style={styles.journalBack}
          onPress={onBack}
        >
          <Ionicons name="chevron-back" size={16} color={colors.blue} />
          <Text style={styles.journalBackText}>{t('dashboardApp.backToTheNotebook2')}</Text>
        </Pressable>
      </View>

      <View style={styles.journalFeed}>
        <View style={styles.journalFeedHeading}>
          <View style={styles.journalFeedCopy}>
            <View style={styles.journalSectionTitleRow}>
              <View style={styles.journalDot} />
              <Text style={styles.journalSectionTitle}>{t('dashboardApp.householdMemory')}</Text>
            </View>
            <Text style={styles.journalSectionDescription}>
              {t('dashboardApp.eventsAndNotesWorthFinding')}
            </Text>
          </View>
          <Text style={styles.journalCount}>
            {recentItems.length}{' '}
            {recentItems.length === 1 ? t('dashboardApp.event2') : t('dashboardApp.events')}
          </Text>
        </View>

        {groups.length ? (
          <View style={styles.journalTimeline}>
            {groups.map((group) => (
              <View key={group.key} style={styles.journalDay}>
                <View style={styles.journalDayHeading}>
                  <Text style={styles.journalDayTitle}>{dateHeading(group.date)}</Text>
                  <Text style={styles.journalDayCount}>
                    {group.items.length}{' '}
                    {group.items.length === 1 ? t('dashboardApp.event2') : t('dashboardApp.events')}
                  </Text>
                </View>
                <View style={styles.journalDayItems}>
                  {group.items.map((item) => {
                    const meta = journalKindMeta(item.kind);
                    const title = item.id.startsWith('liaison-summary:')
                      ? t('dashboardApp.notebookSummary')
                      : item.title;
                    return (
                      <View key={item.id} style={styles.journalEntry}>
                        <View
                          style={[
                            styles.journalEntryIcon,
                            meta.tone === 'green'
                              ? styles.journalEntryIconGreen
                              : meta.tone === 'amber'
                                ? styles.journalEntryIconAmber
                                : styles.journalEntryIconBlue,
                          ]}
                        >
                          <Ionicons
                            name={meta.icon}
                            size={18}
                            color={
                              meta.tone === 'green'
                                ? colors.ok
                                : meta.tone === 'amber'
                                  ? colors.warn
                                  : colors.blue
                            }
                          />
                        </View>
                        <View style={styles.journalEntryCopy}>
                          <View style={styles.journalEntryMeta}>
                            <Text style={styles.journalEntryTime}>
                              {formatTime(item.occurredAt)}
                            </Text>
                            <Text style={styles.journalEntryKind}>{meta.label}</Text>
                          </View>
                          <Text style={styles.journalEntryTitle}>{title}</Text>
                          {item.body ? (
                            <Text style={styles.journalEntryBody}>{item.body}</Text>
                          ) : null}
                        </View>
                        <Ionicons
                          name="chevron-forward"
                          size={17}
                          color={colors.ink3}
                          style={styles.journalEntryChevron}
                        />
                      </View>
                    );
                  })}
                </View>
              </View>
            ))}
          </View>
        ) : (
          <View style={styles.journalEmpty}>
            <View style={styles.journalEmptyIcon}>
              <Ionicons name="book-outline" size={27} color={colors.blue} />
            </View>
            <Text style={styles.journalEmptyTitle}>{t('dashboardApp.theLogStartsHere')}</Text>
            <Text style={styles.journalEmptyText}>
              {t('dashboardApp.dailySummariesAndNotesShared')}
            </Text>
            <Pressable style={styles.journalEmptyAction} onPress={onBack}>
              <Ionicons name="create-outline" size={17} color={colors.blue} />
              <Text style={styles.journalEmptyActionText}>{t('dashboardApp.writeAFirstNote')}</Text>
            </Pressable>
          </View>
        )}
        {hasMore ? <LoadMore onPress={onMore} /> : null}
      </View>
    </Screen>
  );
}

function Segment({
  options,
  value,
  onChange,
}: {
  options: string[][];
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <View style={styles.segment}>
      {options.map(([id, label]) => (
        <Pressable
          key={id}
          style={[styles.segmentButton, value === id && styles.segmentActive]}
          onPress={() => onChange(id)}
        >
          <Text style={[styles.segmentText, value === id && styles.segmentTextActive]}>
            {label}
          </Text>
        </Pressable>
      ))}
    </View>
  );
}
function Chip({ label, active, onPress }: { label: string; active: boolean; onPress: () => void }) {
  return (
    <Pressable style={[styles.chip, active && styles.chipActive]} onPress={onPress}>
      <Text style={[styles.chipText, active && styles.chipTextActive]}>{label}</Text>
    </Pressable>
  );
}
function Empty({ icon, text }: { icon: IconName; text: string }) {
  return (
    <View style={styles.empty}>
      <Ionicons name={icon} size={25} color={colors.ok} />
      <Text style={styles.emptyText}>{text}</Text>
    </View>
  );
}
function LoadMore({ onPress }: { onPress: () => void }) {
  return (
    <Pressable style={styles.loadMore} onPress={onPress}>
      <Text style={styles.link}>{t('dashboardApp.showMore')}</Text>
      <Ionicons name="chevron-down" size={16} color={colors.blue} />
    </Pressable>
  );
}
const TAB_BAR_HEIGHT = Platform.OS === 'ios' ? 58 : 56;
const styles = StyleSheet.create({
  shell: { flex: 1, backgroundColor: colors.ground },
  pushWarning: {
    minHeight: 58,
    paddingHorizontal: 16,
    paddingVertical: 10,
    backgroundColor: colors.alertSoft,
    borderBottomWidth: 1,
    borderBottomColor: colors.alertLine,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
  },
  pushWarningCopy: { flex: 1 },
  pushWarningTitle: { color: colors.alert, fontSize: 15, fontWeight: '600' },
  pushWarningText: { color: colors.ink, fontSize: 14, lineHeight: 19, marginTop: 1 },
  demoBanner: {
    minHeight: 38,
    paddingHorizontal: 16,
    backgroundColor: colors.okSoft,
    borderBottomWidth: 1,
    borderBottomColor: colors.okLine,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  demoBannerLabel: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  demoBannerText: { color: colors.blue, fontSize: 13, fontWeight: '600' },
  demoExitButton: { minHeight: 32, justifyContent: 'center', paddingHorizontal: 8 },
  demoExitText: { color: colors.blue, fontSize: 14, fontWeight: '600' },
  content: { flex: 1, paddingTop: 16 },
  appHeader: {
    minHeight: 52,
    paddingHorizontal: 20,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
  },
  scroll: { paddingHorizontal: 20, paddingTop: 8, paddingBottom: 28, gap: 12 },
  tabBar: {
    position: 'absolute',
    left: Platform.OS === 'ios' ? 18 : 0,
    right: Platform.OS === 'ios' ? 18 : 0,
    bottom: 0,
    minHeight: TAB_BAR_HEIGHT,
    paddingVertical: Platform.OS === 'ios' ? 3 : 4,
    paddingHorizontal: Platform.OS === 'ios' ? 4 : 0,
    borderTopWidth: Platform.OS === 'ios' ? 0 : StyleSheet.hairlineWidth,
    borderTopColor: colors.line,
    borderRadius: Platform.OS === 'ios' ? TAB_BAR_HEIGHT / 2 : 0,
    flexDirection: 'row',
    backgroundColor: Platform.OS === 'ios' ? 'transparent' : colors.surface,
    ...(Platform.OS === 'ios'
      ? {
          shadowColor: colors.ink,
          shadowOpacity: 0.1,
          shadowRadius: 18,
          shadowOffset: { width: 0, height: 6 },
        }
      : {}),
  },
  tabButton: { flex: 1, minHeight: 48, alignItems: 'center', justifyContent: 'center', gap: 1 },
  tabIcon: { paddingHorizontal: 12, paddingVertical: 2, borderRadius: 13 },
  tabIconActive: { backgroundColor: colors.blueSoft },
  tabText: { color: colors.ink3, fontSize: 13, fontWeight: '600' },
  tabTextActive: { color: colors.blue, fontWeight: '600' },
  hero: {
    padding: 21,
    borderWidth: 1,
    borderRadius: 21,
    alignItems: 'center',
    backgroundColor: colors.surface,
  },
  heroIcon: {
    width: 52,
    height: 52,
    marginBottom: 14,
    borderRadius: 26,
    alignItems: 'center',
    justifyContent: 'center',
  },
  eyebrow: { color: colors.blue, fontSize: 13, fontWeight: '600' },
  heroTitle: {
    marginTop: 7,
    color: colors.ink,
    textAlign: 'center',
    fontSize: 25,
  },
  heroDetail: {
    marginTop: 7,
    color: colors.ink3,
    textAlign: 'center',
    fontSize: 14,
    lineHeight: 22,
  },
  presenceSummaryHead: { alignItems: 'flex-start', flexDirection: 'row', gap: 12 },
  presenceSummaryCopy: { flex: 1 },
  presenceSummaryTitle: {
    color: colors.ink,
    fontSize: 18,
    fontWeight: '600',
    lineHeight: 25,
    marginTop: 5,
  },
  presenceWarningIcon: { backgroundColor: colors.warnSoft },
  presenceWarning: {
    alignItems: 'center',
    backgroundColor: colors.warnSoft,
    borderRadius: 10,
    flexDirection: 'row',
    gap: 8,
    marginTop: 12,
    padding: 10,
  },
  presenceWarningText: { color: colors.warn, flex: 1, fontSize: 13, lineHeight: 20 },
  presenceActions: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 14 },
  presenceWhy: {
    backgroundColor: colors.blueSoft,
    borderRadius: 12,
    gap: 8,
    marginTop: 12,
    padding: 12,
  },
  presenceWhyText: { color: colors.ink3, fontSize: 13, lineHeight: 21 },
  presenceDecisionRow: {
    borderTopColor: colors.line,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: 8,
  },
  presenceDecisionTime: { color: colors.blue, fontSize: 13, fontWeight: '600', marginBottom: 3 },
  metricGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  metric: {
    width: '48.5%',
    minHeight: 137,
    padding: 14,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 16,
    backgroundColor: colors.surface,
  },
  smallIcon: {
    width: 34,
    height: 34,
    borderRadius: 10,
    marginBottom: 11,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.blueSoft,
  },
  metricLabel: { color: colors.ink3, fontSize: 13, fontWeight: '600' },
  metricValue: { marginTop: 6, color: colors.ink, fontSize: 17, fontWeight: '600' },
  metricDetail: { marginTop: 4, color: colors.ink3, fontSize: 13 },
  card: {
    padding: 17,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 18,
    backgroundColor: colors.surface,
  },
  sectionHead: {
    marginBottom: 14,
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
  },
  sectionTitle: { marginTop: 4, color: colors.ink, fontSize: 28 },
  link: { color: colors.blue, fontSize: 13, fontWeight: '600' },
  chartLabels: { marginTop: -12, flexDirection: 'row', justifyContent: 'space-between' },
  chartLabel: { color: colors.ink3, fontSize: 13 },
  listRow: {
    minHeight: 65,
    paddingVertical: 11,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.line,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
  },
  rowIcon: {
    width: 39,
    height: 39,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.blueSoft,
  },
  rowCopy: { flex: 1 },
  rowTitle: { color: colors.ink, fontSize: 15, fontWeight: '600' },
  rowDetail: { marginTop: 4, color: colors.ink3, fontSize: 13 },
  rowTime: { color: colors.ink3, fontSize: 13 },
  segment: { padding: 4, borderRadius: 13, flexDirection: 'row', backgroundColor: colors.fill2 },
  segmentButton: {
    flex: 1,
    minHeight: 37,
    paddingHorizontal: 8,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  segmentActive: { backgroundColor: colors.surface },
  segmentText: { color: colors.ink3, fontSize: 13, fontWeight: '600' },
  segmentTextActive: { color: colors.ink },
  totalRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  bigNumber: { marginTop: 4, color: colors.ink, fontSize: 36 },
  trendPill: {
    paddingHorizontal: 10,
    minHeight: 29,
    borderRadius: 15,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: colors.okSoft,
  },
  trendText: { color: colors.ok, fontSize: 13, fontWeight: '600' },
  barBlock: { marginBottom: 13 },
  barLabels: { marginBottom: 7, flexDirection: 'row', justifyContent: 'space-between' },
  barTrack: { height: 7, borderRadius: 4, overflow: 'hidden', backgroundColor: colors.fill2 },
  barFill: { height: 7, borderRadius: 4, backgroundColor: colors.blue },
  chips: { gap: 7, paddingBottom: 2 },
  chip: {
    minHeight: 35,
    paddingHorizontal: 13,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
  },
  chipActive: { borderColor: colors.navy, backgroundColor: colors.navy },
  chipText: { color: colors.ink3, fontSize: 13, fontWeight: '600' },
  chipTextActive: { color: colors.onDark },
  empty: { minHeight: 105, alignItems: 'center', justifyContent: 'center', gap: 8 },
  emptyText: { color: colors.ink3, textAlign: 'center', fontSize: 13 },
  loadMore: {
    minHeight: 44,
    marginTop: 7,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
  },
  alertRow: {
    minHeight: 104,
    paddingVertical: 13,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.line,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
  },
  severity: { width: 4, height: 58, borderRadius: 2 },
  alertMeta: { flexDirection: 'row', justifyContent: 'space-between' },
  statusText: { color: colors.blue, fontSize: 13, fontWeight: '600' },
  alertTitle: { marginTop: 6, color: colors.ink, fontSize: 16, fontWeight: '600' },
  alertExplanation: { marginTop: 4, color: colors.ink3, fontSize: 13, lineHeight: 20 },
  modal: { flex: 1, backgroundColor: colors.ground },
  modalHeader: {
    minHeight: 62,
    paddingHorizontal: 18,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  close: {
    width: 42,
    height: 42,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface,
  },
  modalLabel: { color: colors.blue, fontSize: 13, fontWeight: '600' },
  modalContent: { padding: 23, alignItems: 'center', paddingBottom: 50 },
  largeAlertIcon: {
    width: 65,
    height: 65,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalTitle: {
    marginTop: 20,
    color: colors.ink,
    textAlign: 'center',
    fontSize: 31,
  },
  modalDate: { marginTop: 8, color: colors.ink3, fontSize: 13 },
  explanationCard: {
    width: '100%',
    marginTop: 25,
    padding: 18,
    borderRadius: 17,
    backgroundColor: colors.surface,
  },
  explanationTitle: { color: colors.ink, fontSize: 15, fontWeight: '600' },
  explanationText: { marginTop: 9, color: colors.ink3, fontSize: 15, lineHeight: 24 },
  timeline: { width: '100%', marginTop: 25 },
  timelineRow: { minHeight: 37, flexDirection: 'row', alignItems: 'center', gap: 10 },
  timelineDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.blue },
  timelineText: { color: colors.ink3, fontSize: 13 },
  alertActions: { width: '100%', marginTop: 25, gap: 10 },
  primaryButton: {
    minHeight: 51,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.navy,
  },
  primaryButtonText: { color: colors.onDark, fontSize: 15, fontWeight: '600' },
  secondaryButton: {
    minHeight: 51,
    borderWidth: 1,
    borderColor: colors.navy,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryButtonText: { color: colors.blue, fontSize: 14, fontWeight: '600' },
  dismissText: {
    padding: 13,
    color: colors.alert,
    textAlign: 'center',
    fontSize: 13,
    fontWeight: '600',
  },
  roomGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  roomCard: {
    width: '48.5%',
    minHeight: 156,
    padding: 15,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 17,
    backgroundColor: colors.surface,
  },
  roomTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  roomIcon: {
    width: 39,
    height: 39,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.blueSoft,
  },
  healthDot: { width: 8, height: 8, borderRadius: 4 },
  roomName: { marginTop: 14, color: colors.ink, fontSize: 17, fontWeight: '600' },
  roomStatus: { marginTop: 5, color: colors.ink3, fontSize: 13 },
  roomValue: { marginTop: 10, color: colors.blue, fontSize: 15, fontWeight: '600' },
  sensorRow: {
    minHeight: 75,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.line,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  sensorStatus: {
    width: 40,
    height: 40,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sensorRight: { alignItems: 'flex-end' },
  sensorValue: { color: colors.ink, fontSize: 15, fontWeight: '600' },
  sensorState: { marginTop: 4, fontSize: 13, fontWeight: '600' },
  personRow: {
    minHeight: 68,
    paddingVertical: 9,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.line,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
  },
  personAvatar: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.navy,
  },
  personInitials: { color: colors.onDark, fontSize: 14, fontWeight: '600' },
  primaryPill: {
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 10,
    backgroundColor: colors.okSoft,
  },
  primaryPillText: { color: colors.ok, fontSize: 13, fontWeight: '600' },
  journalHero: {
    minHeight: 104,
    padding: 17,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 20,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    backgroundColor: colors.fill,
  },
  journalHeroCopy: { flex: 1 },
  journalHeroTitle: {
    marginTop: 5,
    color: colors.blue,
    fontSize: 26,
    fontWeight: '600',
  },
  journalBack: {
    minHeight: 36,
    paddingHorizontal: 9,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 1,
    backgroundColor: colors.surface,
  },
  journalBackText: { color: colors.blue, fontSize: 13, fontWeight: '600' },
  journalFeed: {
    padding: 16,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 20,
    backgroundColor: colors.fill,
  },
  journalFeedHeading: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 8,
  },
  journalFeedCopy: { flex: 1 },
  journalSectionTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  journalDot: {
    width: 11,
    height: 11,
    borderRadius: 6,
    backgroundColor: colors.lineStrong,
    shadowColor: colors.ink,
    shadowOpacity: 0.9,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 0 },
  },
  journalSectionTitle: {
    color: colors.blue,
    fontSize: 23,
    fontWeight: '600',
  },
  journalSectionDescription: {
    marginTop: 6,
    color: colors.ink3,
    fontSize: 13,
    lineHeight: 20,
  },
  journalCount: { marginTop: 2, color: colors.ink3, fontSize: 13, fontWeight: '600' },
  journalTimeline: { marginTop: 20 },
  journalDay: { marginBottom: 19 },
  journalDayHeading: {
    marginBottom: 9,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'baseline',
    gap: 8,
  },
  journalDayTitle: {
    color: colors.blue,
    fontSize: 15,
    fontWeight: '600',
    textTransform: 'capitalize',
  },
  journalDayCount: { color: colors.ink3, fontSize: 13 },
  journalDayItems: { gap: 8 },
  journalEntry: {
    minHeight: 70,
    paddingVertical: 10,
    paddingHorizontal: 9,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    backgroundColor: colors.surface,
    shadowColor: colors.ink,
    shadowOpacity: 0.035,
    shadowRadius: 7,
    shadowOffset: { width: 0, height: 3 },
  },
  journalEntryIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  journalEntryIconBlue: { backgroundColor: colors.blueSoft },
  journalEntryIconGreen: { backgroundColor: colors.okSoft },
  journalEntryIconAmber: { backgroundColor: colors.warnSoft },
  journalEntryCopy: { flex: 1, minWidth: 0 },
  journalEntryMeta: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6 },
  journalEntryTime: { color: colors.ink3, fontSize: 13 },
  journalEntryKind: {
    overflow: 'hidden',
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 8,
    color: colors.ink3,
    backgroundColor: colors.fill,
    fontSize: 13,
    fontWeight: '600',
  },
  journalEntryTitle: {
    marginTop: 5,
    color: colors.blue,
    fontSize: 16,
    fontWeight: '600',
    lineHeight: 21,
  },
  journalEntryBody: { marginTop: 4, color: colors.ink3, fontSize: 13, lineHeight: 19 },
  journalEntryChevron: { marginLeft: 0 },
  journalEmpty: {
    minHeight: 240,
    padding: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  journalEmptyIcon: {
    width: 52,
    height: 52,
    marginBottom: 12,
    borderRadius: 26,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.blueSoft,
  },
  journalEmptyTitle: { color: colors.blue, fontSize: 19, fontWeight: '600' },
  journalEmptyText: {
    marginTop: 7,
    color: colors.ink3,
    textAlign: 'center',
    fontSize: 13,
    lineHeight: 20,
  },
  journalEmptyAction: {
    minHeight: 38,
    marginTop: 15,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.surface,
  },
  journalEmptyActionText: { color: colors.blue, fontSize: 13, fontWeight: '600' },
  note: {
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.line,
    flexDirection: 'row',
    gap: 13,
  },
  noteDate: {
    width: 43,
    height: 48,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.blueSoft,
  },
  noteDay: { color: colors.ink, fontSize: 19, fontWeight: '600' },
  noteMonth: { color: colors.blue, fontSize: 13, fontWeight: '600' },
  noteBody: { marginTop: 6, color: colors.ink3, fontSize: 13, lineHeight: 20 },
  noteKind: { marginTop: 7, color: colors.blue, fontSize: 13, fontWeight: '600' },
  healthCard: { backgroundColor: colors.surface },
  alertCount: { color: colors.alert },
  dashboard: { flex: 1 },
  separator: { height: 1, backgroundColor: colors.line },
  muted: { color: colors.ink3 },
  paper: { backgroundColor: colors.surface },
  blue: { color: colors.blue },
  green: { color: colors.ok },
  amber: { color: colors.amber },
  red: { color: colors.alert },
  line: { borderColor: colors.line },
  cream: { backgroundColor: colors.ground },
  spacer: { height: 8 },
  center: { alignItems: 'center' },
  row: { flexDirection: 'row' },
  fill: { flex: 1 },
  hidden: { opacity: 0 },
  caption: { fontSize: 13 },
  body: { fontSize: 15 },
  title: { fontSize: 22 },
  rounded: { borderRadius: 12 },
  shadow: {
    shadowColor: colors.ink,
    shadowOpacity: 0.06,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 5 },
  },
  border: { borderWidth: 1 },
  padding: { padding: 12 },
  gap: { gap: 8 },
  transparent: { backgroundColor: 'transparent' },
  white: { color: colors.onDark },
  bold: { fontWeight: '600' },
  textCenter: { textAlign: 'center' },
  overflow: { overflow: 'hidden' },
  absolute: { position: 'absolute' },
  small: { fontSize: 13 },
  large: { fontSize: 26 },
  top: { marginTop: 10 },
  bottom: { marginBottom: 10 },
  left: { marginLeft: 10 },
  right: { marginRight: 10 },
  width: { width: '100%' },
  height: { minHeight: 44 },
  opacity: { opacity: 0.7 },
  uppercase: { textTransform: 'uppercase' },
  letter: {},
  justify: { justifyContent: 'space-between' },
  align: { alignItems: 'center' },
  wrap: { flexWrap: 'wrap' },
  noBorder: { borderWidth: 0 },
  noMargin: { margin: 0 },
  noPadding: { padding: 0 },
  square: { aspectRatio: 1 },
  circle: { borderRadius: 999 },
  screen: { flex: 1 },
  safe: { flex: 1 },
  box: { padding: 10 },
  info: { color: colors.blue },
  warning: { color: colors.amber },
  danger: { color: colors.alert },
  success: { color: colors.ok },
  background: { backgroundColor: colors.ground },
  surface: { backgroundColor: colors.surface },
  hairline: { borderWidth: StyleSheet.hairlineWidth },
  compact: { minHeight: 36 },
  normal: { fontWeight: '400' },
  semibold: { fontWeight: '600' },
  extraBold: { fontWeight: '600' },
  serif: {},
  tiny: { fontSize: 13 },
  medium: { fontSize: 17 },
  extraLarge: { fontSize: 31 },
  icon: { width: 40, height: 40 },
  pill: { borderRadius: 20 },
  divider: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.line },
  end: { alignItems: 'flex-end' },
  start: { alignItems: 'flex-start' },
  around: { justifyContent: 'space-around' },
  evenly: { justifyContent: 'space-evenly' },
  baseline: { alignItems: 'baseline' },
  grow: { flexGrow: 1 },
  shrink: { flexShrink: 1 },
  relative: { position: 'relative' },
  z: { zIndex: 1 },
  clip: { overflow: 'hidden' },
  underline: { textDecorationLine: 'underline' },
  italic: { fontStyle: 'italic' },
  strike: { textDecorationLine: 'line-through' },
  full: { width: '100%', height: '100%' },
  flexEnd: { justifyContent: 'flex-end' },
  flexStart: { justifyContent: 'flex-start' },
  justifyCenter: { justifyContent: 'center' },
  selfCenter: { alignSelf: 'center' },
  selfStretch: { alignSelf: 'stretch' },
  textRight: { textAlign: 'right' },
  textLeft: { textAlign: 'left' },
  elevation: { elevation: 1 },
  none: { display: 'none' },
  auto: { alignSelf: 'auto' },
  stretch: { alignItems: 'stretch' },
  relativeTop: { top: 0 },
  relativeBottom: { bottom: 0 },
  relativeLeft: { left: 0 },
  relativeRight: { right: 0 },
  zero: { width: 0, height: 0 },
  one: { flex: 1 },
  horizontal: { flexDirection: 'row' },
  vertical: { flexDirection: 'column' },
  centered: { alignItems: 'center', justifyContent: 'center' },
  inset: { marginHorizontal: 20 },
  section: { marginTop: 16 },
  footer: { paddingBottom: 20 },
  header: { paddingTop: 10 },
  cardGap: { gap: 12 },
  listGap: { gap: 4 },
  textGap: { gap: 3 },
  iconGap: { gap: 6 },
  buttonGap: { gap: 10 },
  safeBottom: { paddingBottom: 8 },
  safeTop: { paddingTop: 8 },
  max: { maxWidth: 520 },
  min: { minHeight: 1 },
  visible: { opacity: 1 },
  disabled: { opacity: 0.45 },
  selected: { borderColor: colors.navy },
  deselected: { borderColor: colors.line },
  interactive: { minHeight: 44 },
  focus: { borderColor: colors.blue },
  pressed: { opacity: 0.8 },
  loading: { opacity: 0.6 },
  stale: { opacity: 0.75 },
  connected: { color: colors.ok },
  disconnected: { color: colors.alert },
  local: { color: colors.blue },
  realtime: { color: colors.ok },
  cached: { color: colors.amber },
  online: { color: colors.ok },
  offline: { color: colors.alert },
  active: { color: colors.blue },
  inactive: { color: colors.ink3 },
  open: { color: colors.amber },
  resolved: { color: colors.ok },
  dismissed: { color: colors.ink3 },
  acknowledged: { color: colors.blue },
  urgent: { color: colors.alert },
  attention: { color: colors.amber },
  cameraPrivacyNote: {
    alignItems: 'center',
    backgroundColor: colors.okSoft,
    borderRadius: 14,
    flexDirection: 'row',
    gap: 9,
    marginBottom: 12,
    padding: 13,
  },
  cameraPrivacyText: { color: colors.ok, flex: 1, fontSize: 14, fontWeight: '600' },
  mobileCameraGrid: { gap: 12 },
  mobileCameraCard: {
    backgroundColor: colors.surface,
    borderColor: colors.line,
    borderRadius: 18,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
    paddingBottom: 15,
  },
  mobileCameraVisual: {
    alignItems: 'center',
    backgroundColor: colors.navy,
    height: 132,
    justifyContent: 'center',
    marginBottom: 14,
    position: 'relative',
  },
  mobileCameraVisualPrivate: { backgroundColor: colors.fill2 },
  mobileCameraStatus: {
    backgroundColor: 'rgba(5, 28, 29, 0.72)',
    borderRadius: 12,
    left: 12,
    paddingHorizontal: 8,
    paddingVertical: 5,
    position: 'absolute',
    top: 12,
  },
  mobileCameraStatusText: { color: colors.onDark, fontSize: 13, fontWeight: '600' },
  mobileCameraRoom: {
    color: colors.ok,
    fontSize: 13,
    fontWeight: '600',
    marginHorizontal: 15,
  },
  mobileCameraName: {
    color: colors.ink,
    fontSize: 21,
    marginHorizontal: 15,
    marginTop: 4,
  },
  mobileCameraDetail: { color: colors.ink3, fontSize: 14, marginHorizontal: 15, marginTop: 4 },
  mobileCameraActions: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 9,
    marginHorizontal: 15,
    marginTop: 14,
  },
  mobileCameraOpen: {
    alignItems: 'center',
    backgroundColor: colors.navy,
    borderRadius: 12,
    flexDirection: 'row',
    gap: 7,
    minHeight: 42,
    paddingHorizontal: 16,
  },
  mobileCameraOpenText: { color: colors.onDark, fontSize: 15, fontWeight: '600' },
  mobilePrivacyButton: {
    alignItems: 'center',
    borderColor: colors.line,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    height: 42,
    justifyContent: 'center',
    width: 42,
  },
  disabledButton: { opacity: 0.45 },
  cameraModal: { backgroundColor: colors.surface, flex: 1 },
  cameraModalHeader: {
    alignItems: 'flex-start',
    flexDirection: 'row',
    justifyContent: 'space-between',
    padding: 18,
  },
  cameraModalLive: { color: colors.alert, fontSize: 13, fontWeight: '600' },
  cameraModalTitle: { color: colors.ink, fontSize: 26, marginTop: 4 },
  cameraModalRoom: { color: colors.ink3, fontSize: 15, marginTop: 2 },
  modalClose: {
    alignItems: 'center',
    borderColor: colors.line,
    borderRadius: 22,
    borderWidth: StyleSheet.hairlineWidth,
    height: 42,
    justifyContent: 'center',
    width: 42,
  },
  cameraWebView: { backgroundColor: colors.night, flex: 1 },
  cameraTalkArea: { alignItems: 'center', gap: 10, padding: 20 },
  cameraTalkButton: {
    alignItems: 'center',
    backgroundColor: colors.navy,
    borderRadius: 30,
    flexDirection: 'row',
    gap: 9,
    minHeight: 50,
    paddingHorizontal: 22,
  },
  cameraTalkButtonActive: { backgroundColor: colors.alert },
  cameraTalkText: { color: colors.onDark, fontSize: 16, fontWeight: '600' },
  cameraAudioNote: { color: colors.ink3, fontSize: 13 },
  mobileAlertSnapshot: { marginTop: 14, width: '100%' },
  mobileAlertSnapshotImage: {
    aspectRatio: 16 / 9,
    backgroundColor: colors.night,
    borderRadius: 15,
    width: '100%',
  },
  mobileAlertSnapshotNote: { color: colors.ink3, fontSize: 13, marginTop: 7 },
  mobileSnapshotButton: {
    alignItems: 'center',
    alignSelf: 'flex-start',
    backgroundColor: colors.okSoft,
    borderRadius: 12,
    flexDirection: 'row',
    gap: 8,
    minHeight: 42,
    paddingHorizontal: 13,
  },
  mobileSnapshotButtonText: { color: colors.ok, fontSize: 14, fontWeight: '600' },
  sensorAddButton: {
    alignItems: 'center',
    backgroundColor: colors.navy,
    borderRadius: 14,
    flexDirection: 'row',
    gap: 8,
    justifyContent: 'center',
    marginBottom: 12,
    minHeight: 48,
  },
  sensorAddText: { color: colors.onDark, fontSize: 16, fontWeight: '600' },
  sensorSetupShell: { backgroundColor: colors.surface, flex: 1 },
  sensorSetupContent: { padding: 20, paddingBottom: 50 },
  sensorSetupTitle: { color: colors.ink, fontSize: 30, marginTop: 6 },
  sensorSetupLead: { color: colors.ink3, fontSize: 16, lineHeight: 25, marginTop: 7 },
  sensorSetupSection: {
    borderTopColor: colors.line,
    borderTopWidth: StyleSheet.hairlineWidth,
    marginTop: 24,
    paddingTop: 20,
  },
  sensorSetupHeading: { color: colors.ink, fontSize: 18, fontWeight: '600', marginTop: 8 },
  sensorChoiceGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 },
  sensorChoice: {
    backgroundColor: colors.blueSoft,
    borderColor: 'transparent',
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 13,
    paddingVertical: 11,
  },
  sensorChoiceActive: { backgroundColor: colors.okSoft, borderColor: colors.okMid },
  sensorChoiceText: { color: colors.ink, fontSize: 14, fontWeight: '600' },
  sensorGuide: { backgroundColor: colors.fill, borderRadius: 16, marginTop: 24, padding: 17 },
  sensorGuideStep: { color: colors.ink, fontSize: 15, lineHeight: 24, marginTop: 8 },
  sensorSafety: {
    borderLeftColor: colors.amber,
    borderLeftWidth: 3,
    color: colors.warn,
    fontSize: 14,
    lineHeight: 22,
    marginTop: 14,
    paddingLeft: 10,
  },
  sensorConfirmButton: {
    alignItems: 'center',
    backgroundColor: colors.navy,
    borderRadius: 14,
    marginTop: 20,
    minHeight: 48,
    justifyContent: 'center',
  },
  sensorConfirmText: { color: colors.onDark, fontSize: 16, fontWeight: '600' },
  sensorTestButton: {
    alignItems: 'center',
    borderColor: colors.navy,
    borderRadius: 14,
    borderWidth: 1,
    flexDirection: 'row',
    gap: 8,
    justifyContent: 'center',
    marginTop: 10,
    minHeight: 48,
  },
  sensorTestText: { color: colors.blue, fontSize: 15, fontWeight: '600' },
  buttonDisabled: { opacity: 0.45 },
  sensorProtocolList: { gap: 10, marginTop: 20 },
  sensorGroupLabel: {
    color: colors.ink3,
    fontSize: 13,
    fontWeight: '600',
    marginTop: 25,
  },
  mobilePreparationList: { gap: 9, marginTop: 22 },
  mobilePreparationStep: {
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderColor: colors.line,
    borderRadius: 15,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    gap: 12,
    minHeight: 72,
    padding: 13,
  },
  mobilePreparationNumber: {
    backgroundColor: colors.blueSoft,
    borderRadius: 19,
    color: colors.blue,
    fontSize: 16,
    fontWeight: '600',
    height: 38,
    lineHeight: 47,
    textAlign: 'center',
    width: 38,
  },
  mobileAutomaticSearchButton: {
    alignItems: 'center',
    backgroundColor: colors.navy,
    borderRadius: 14,
    flexDirection: 'row',
    gap: 9,
    justifyContent: 'center',
    marginTop: 18,
    minHeight: 50,
  },
  sensorProtocolButton: {
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderColor: colors.line,
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    gap: 13,
    minHeight: 72,
    paddingHorizontal: 14,
  },
  sensorProtocolIcon: {
    alignItems: 'center',
    backgroundColor: colors.blueSoft,
    borderRadius: 12,
    height: 45,
    justifyContent: 'center',
    width: 45,
  },
  unavailableProtocolRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 7, marginTop: 10 },
  unavailableProtocolChip: {
    backgroundColor: colors.fill2,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  unavailableProtocolText: { color: colors.ink3, fontSize: 13, fontWeight: '600' },
  mobilePairing: { alignItems: 'center', gap: 8, marginTop: 70, paddingHorizontal: 20 },
  mobilePairingRadar: {
    alignItems: 'center',
    backgroundColor: colors.blueSoft,
    borderColor: colors.lineStrong,
    borderRadius: 48,
    borderWidth: 8,
    height: 96,
    justifyContent: 'center',
    marginBottom: 12,
    width: 96,
  },
  mobilePairingTime: { color: colors.blue, fontSize: 16, fontWeight: '600' },
  mobileNetworkChip: {
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderColor: colors.line,
    borderRadius: 20,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    gap: 8,
    marginTop: 18,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  mobileNetworkDot: { borderRadius: 4, height: 8, width: 8 },
  mobileNetworkText: { color: colors.ink3, fontSize: 13, fontWeight: '600' },
  mobileFoundBadge: {
    alignItems: 'center',
    alignSelf: 'flex-start',
    backgroundColor: colors.okSoft,
    borderRadius: 20,
    flexDirection: 'row',
    gap: 6,
    marginTop: 14,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  mobileFoundBadgeText: {
    color: colors.ok,
    fontSize: 13,
    fontWeight: '600',
  },
  mobileDetectedCard: {
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderColor: colors.line,
    borderRadius: 17,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    gap: 12,
    marginTop: 18,
    padding: 14,
  },
  mobileCapabilityGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 9 },
  mobileCapability: {
    backgroundColor: colors.fill,
    borderRadius: 11,
    minWidth: '47%',
    padding: 11,
  },
  mobileCapabilityLabel: { color: colors.ink3, fontSize: 13, fontWeight: '600' },
  mobileCapabilityValue: { color: colors.ink, fontSize: 16, fontWeight: '600', marginTop: 3 },
  mobileSensorNameInput: {
    backgroundColor: colors.surface,
    borderColor: colors.line,
    borderRadius: 13,
    borderWidth: 1,
    color: colors.ink,
    fontSize: 17,
    fontWeight: '600',
    marginTop: 9,
    minHeight: 48,
    paddingHorizontal: 13,
  },
  mobileRoomChoice: {
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderColor: colors.line,
    borderRadius: 13,
    borderWidth: 1,
    flexDirection: 'row',
    gap: 9,
    marginTop: 9,
    minHeight: 55,
    paddingHorizontal: 12,
  },
  mobileFloorGroup: { color: colors.blue, fontSize: 13, fontWeight: '600', marginTop: 17 },
  mobilePlanShell: {
    backgroundColor: colors.surface,
    borderColor: colors.line,
    borderRadius: 18,
    borderWidth: StyleSheet.hairlineWidth,
    marginTop: 14,
    overflow: 'hidden',
  },
  mobilePlanMode: { backgroundColor: colors.ground, flexDirection: 'row', gap: 5, padding: 6 },
  mobilePlanModeButton: {
    alignItems: 'center',
    borderRadius: 11,
    flex: 1,
    flexDirection: 'row',
    gap: 7,
    justifyContent: 'center',
    minHeight: 42,
  },
  mobilePlanModeActive: { backgroundColor: colors.navy },
  mobilePlanModeText: { color: colors.blue, fontSize: 14, fontWeight: '600' },
  mobilePlanModeTextActive: { color: colors.onDark },
  mobileFloorTabs: {
    alignItems: 'center',
    borderBottomColor: colors.line,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 6,
    padding: 8,
  },
  mobileFloorTab: {
    backgroundColor: colors.ground,
    borderRadius: 9,
    paddingHorizontal: 13,
    paddingVertical: 9,
  },
  mobileFloorTabActive: { backgroundColor: colors.blueSoft },
  mobileFloorText: { color: colors.ink3, fontSize: 13, fontWeight: '600' },
  mobileFloorTextActive: { color: colors.blue },
  mobilePlanTools: {
    alignItems: 'center',
    borderBottomColor: colors.line,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 7,
    padding: 8,
  },
  mobileSaving: { justifyContent: 'center', paddingHorizontal: 6 },
  mobilePlanScroller: { backgroundColor: colors.fill2 },
  mobilePlanCanvas: { backgroundColor: colors.surface, margin: 10 },
  mobilePresence: {
    alignItems: 'center',
    backgroundColor: colors.okSoft,
    flexDirection: 'row',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  mobilePresenceDot: { backgroundColor: colors.okMid, borderRadius: 6, height: 11, width: 11 },
  mobilePresenceDotTransit: { backgroundColor: colors.amber },
  mobilePresenceTitle: { color: colors.ink, fontSize: 13, fontWeight: '600' },
  mobilePresenceDetail: { color: colors.ink3, fontSize: 13, marginTop: 2 },
  mobileRoomInspector: {
    borderTopColor: colors.line,
    borderTopWidth: StyleSheet.hairlineWidth,
    padding: 14,
  },
  mobileInspectorHead: {
    alignItems: 'flex-start',
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  mobileInspectorTitle: { color: colors.ink, fontSize: 22, marginTop: 3 },
  mobilePlanInput: {
    backgroundColor: colors.surface,
    borderColor: colors.line,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    color: colors.ink,
    fontSize: 15,
    height: 44,
    marginTop: 12,
    paddingHorizontal: 12,
  },
  mobileDimensionRow: { alignItems: 'center', flexDirection: 'row', gap: 6, marginTop: 9 },
  mobileDimensionInput: {
    backgroundColor: colors.surface,
    borderColor: colors.line,
    borderRadius: 9,
    borderWidth: StyleSheet.hairlineWidth,
    color: colors.ink,
    fontSize: 15,
    height: 40,
    paddingHorizontal: 10,
    width: 72,
  },
  mobileDimensionLabel: { color: colors.ink3, fontSize: 13 },
  mobileInspectorActions: { gap: 7, marginTop: 12 },
  mobileEquipmentTray: {
    borderTopColor: colors.line,
    borderTopWidth: StyleSheet.hairlineWidth,
    padding: 13,
  },
  mobileTrayTitle: { color: colors.ink, fontSize: 13, fontWeight: '600', marginBottom: 9 },
  mobileEquipmentChip: {
    alignItems: 'center',
    backgroundColor: colors.blueSoft,
    borderRadius: 10,
    flexDirection: 'row',
    gap: 7,
    marginRight: 7,
    paddingHorizontal: 11,
    paddingVertical: 10,
  },
  mobileWizardBackdrop: {
    alignItems: 'center',
    backgroundColor: 'rgba(11,41,72,.7)',
    flex: 1,
    justifyContent: 'center',
    padding: 20,
  },
  mobileWizard: { backgroundColor: colors.surface, borderRadius: 22, padding: 26, width: '100%' },
  mobileWizardIcon: {
    alignItems: 'center',
    alignSelf: 'center',
    backgroundColor: colors.navy,
    borderRadius: 17,
    height: 58,
    justifyContent: 'center',
    marginBottom: 18,
    width: 58,
  },
  mobileWizardTitle: {
    color: colors.ink,
    fontSize: 29,
    marginTop: 5,
    textAlign: 'center',
  },
  mobileWizardText: {
    color: colors.ink3,
    fontSize: 15,
    lineHeight: 23,
    marginTop: 7,
    textAlign: 'center',
  },
  mobileWizardLabel: { color: colors.ink, fontSize: 13, fontWeight: '600', marginTop: 22 },
  mobileWizardLevels: { flexDirection: 'row', gap: 8, marginTop: 9 },
  mobileWizardLevel: {
    alignItems: 'center',
    backgroundColor: colors.ground,
    borderRadius: 10,
    flex: 1,
    height: 44,
    justifyContent: 'center',
  },
  mobileWizardLevelActive: { backgroundColor: colors.navy },
  mobileWizardLevelText: { color: colors.ink, fontSize: 15, fontWeight: '600' },
  mobileWizardLevelTextActive: { color: colors.onDark },
  mobileWizardButton: {
    alignItems: 'center',
    backgroundColor: colors.navy,
    borderRadius: 12,
    height: 48,
    justifyContent: 'center',
    marginTop: 22,
  },
  mobileWizardFoot: { color: colors.ink3, fontSize: 13, marginTop: 10, textAlign: 'center' },
  headerMenuButton: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
  },
  pagesBackdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(11, 41, 72, 0.34)' },
  pagesSheet: {
    paddingHorizontal: 22,
    paddingTop: 20,
    paddingBottom: 35,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    backgroundColor: colors.ground,
    gap: 9,
  },
  pagesHeader: {
    marginBottom: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  pagesTitle: { marginTop: 5, color: colors.ink, fontSize: 25 },
  pageMenuRow: {
    minHeight: 64,
    paddingHorizontal: 12,
    borderRadius: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    backgroundColor: colors.surface,
  },
  pageMenuIcon: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.blueSoft,
  },
  pageMenuLabel: { flex: 1, color: colors.ink, fontSize: 15, fontWeight: '600' },
  pageMenuLabelDanger: { color: colors.alert },
  alertReassurance: {
    minHeight: 72,
    padding: 13,
    borderRadius: 15,
    borderWidth: 1,
    borderColor: colors.line,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: colors.okSoft,
  },
  alertReassuranceUrgent: { borderColor: colors.alertLine, backgroundColor: colors.alertSoft },
  alertSafetyCards: { gap: 10, marginBottom: 11 },
  alertSafetyCard: { gap: 11, backgroundColor: colors.fill },
  alertSafetyHeader: { flexDirection: 'row', alignItems: 'center', gap: 11 },
  alertSafetyIcon: {
    width: 43,
    height: 43,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  alertSafetyEyebrow: {
    color: colors.ink3,
    fontSize: 13,
    fontWeight: '600',
  },
  alertSafetyTitle: { marginTop: 3, color: colors.ink, fontSize: 17, fontWeight: '600' },
  alertSafetyDetail: { marginTop: 5, color: colors.ink3, fontSize: 13, lineHeight: 17 },
  alertSafetyOnline: { color: colors.ok, fontWeight: '600' },
  alertSafetyAttention: { color: colors.warn, fontWeight: '600' },
  filterToggle: {
    minHeight: 42,
    paddingHorizontal: 13,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 13,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    backgroundColor: colors.surface,
  },
  filterToggleActive: { borderColor: colors.lineStrong, backgroundColor: colors.fill },
  filterToggleText: { flex: 1, color: colors.ink, fontSize: 14, fontWeight: '600' },
  filterCountBadge: {
    minWidth: 22,
    height: 22,
    paddingHorizontal: 6,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.navy,
  },
  filterCountText: { color: colors.onDark, fontSize: 13, fontWeight: '600' },
  alertFilterPanel: {
    padding: 14,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 16,
    gap: 14,
    backgroundColor: colors.fill,
  },
  alertFilterPanelHeading: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingBottom: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.line,
  },
  alertFilterPanelTitle: { color: colors.ink, fontSize: 15, fontWeight: '600' },
  alertFilterPanelDetail: { marginTop: 3, color: colors.ink3, fontSize: 13 },
  alertFilterReset: {
    minHeight: 31,
    paddingHorizontal: 10,
    borderRadius: 16,
    justifyContent: 'center',
    backgroundColor: colors.blueSoft,
  },
  alertFilterResetText: { color: colors.blue, fontSize: 13, fontWeight: '600' },
  alertFilterGroup: { gap: 8 },
  alertFilterLabel: { color: colors.ink3, fontSize: 13, fontWeight: '600' },
  alertFilterOptions: { flexDirection: 'row', flexWrap: 'wrap', gap: 7, paddingRight: 2 },
  alertFilterRoomOptions: { flexDirection: 'row', gap: 7, paddingRight: 2 },
  alertFilterPill: {
    minHeight: 34,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface,
  },
  alertFilterPillActive: {
    borderColor: colors.navy,
    backgroundColor: colors.navy,
  },
  alertFilterPillText: { color: colors.ink3, fontSize: 13, fontWeight: '600' },
  alertFilterPillTextActive: { color: colors.onDark },
  alertPaginationButton: {
    minHeight: 42,
    marginTop: 8,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 21,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: colors.surface,
  },
  alertPaginationText: { color: colors.blue, fontSize: 13, fontWeight: '600' },
  alertHistoryButton: {
    minHeight: 38,
    marginTop: 7,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  alertHistoryText: { color: colors.ink3, fontSize: 13, fontWeight: '600' },
  filterPanel: {
    padding: 13,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 14,
    gap: 8,
    backgroundColor: colors.surface,
  },
  alertMeasure: {
    width: '100%',
    marginTop: 12,
    padding: 12,
    borderRadius: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.blueSoft,
  },
  dismissPanel: {
    width: '100%',
    marginTop: 16,
    padding: 14,
    borderRadius: 14,
    gap: 9,
    backgroundColor: colors.warnSoft,
  },
  dismissInput: {
    minHeight: 84,
    padding: 10,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.line,
    color: colors.ink,
    textAlignVertical: 'top',
    backgroundColor: colors.surface,
    fontSize: 14,
  },
  dismissButtons: { flexDirection: 'row', gap: 8 },
  confirmBackdrop: {
    flex: 1,
    padding: 22,
    justifyContent: 'center',
    backgroundColor: 'rgba(11, 41, 72, 0.35)',
  },
  confirmCard: { padding: 19, borderRadius: 18, gap: 12, backgroundColor: colors.surface },
  activityReliableBanner: {
    minHeight: 48,
    padding: 12,
    borderRadius: 13,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    backgroundColor: colors.okSoft,
  },
  activityReliableText: {
    flex: 1,
    color: colors.ok,
    fontSize: 13,
    fontWeight: '600',
    lineHeight: 20,
  },
  datePickerButton: {
    minHeight: 37,
    maxWidth: '62%',
    paddingHorizontal: 9,
    borderRadius: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: colors.blueSoft,
  },
  datePickerText: { flexShrink: 1, color: colors.blue, fontSize: 13, fontWeight: '600' },
  compareToggle: { minHeight: 42, flexDirection: 'row', alignItems: 'center', gap: 7 },
  toggleTrack: {
    width: 38,
    height: 22,
    padding: 3,
    marginLeft: 'auto',
    borderRadius: 12,
    justifyContent: 'center',
    backgroundColor: colors.fill2,
  },
  toggleTrackActive: { alignItems: 'flex-end', backgroundColor: colors.okMid },
  toggleKnob: { width: 16, height: 16, borderRadius: 8, backgroundColor: colors.surface },
  toggleKnobActive: { alignSelf: 'flex-end' },
  comparePanel: { padding: 11, borderRadius: 12, gap: 9, backgroundColor: colors.fill },
  comparisonStats: { flexDirection: 'row', gap: 7 },
  comparisonStat: {
    flex: 1,
    minHeight: 60,
    padding: 8,
    borderRadius: 10,
    backgroundColor: colors.surface,
  },
  comparisonValue: { color: colors.ink, fontSize: 16, fontWeight: '600' },
  momentStats: { marginTop: 13, flexDirection: 'row', gap: 7 },
  momentStat: {
    flex: 1,
    minHeight: 88,
    padding: 8,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 12,
    backgroundColor: colors.surface,
  },
  momentIcon: {
    width: 29,
    height: 29,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.blueSoft,
  },
  momentIconGreen: { backgroundColor: colors.okSoft },
  momentIconAmber: { backgroundColor: colors.warnSoft },
  momentValue: { marginTop: 6, color: colors.ink, fontSize: 17, fontWeight: '600' },
  liveMomentRow: { minHeight: 73, flexDirection: 'row', alignItems: 'center', gap: 9 },
  liveTime: { width: 57, alignItems: 'flex-end' },
  liveTimeText: { color: colors.ink, fontSize: 13, fontWeight: '600' },
  timelineDotLive: {
    width: 11,
    height: 11,
    borderWidth: 2,
    borderColor: colors.okMid,
    borderRadius: 7,
    backgroundColor: colors.surface,
  },
  liveCard: {
    minHeight: 56,
    flex: 1,
    padding: 10,
    borderRadius: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.okSoft,
  },
  sequenceBlock: { marginTop: 4 },
  sequenceSummary: { minHeight: 68, flexDirection: 'row', alignItems: 'center', gap: 9 },
  sequenceCard: {
    minHeight: 58,
    flex: 1,
    padding: 9,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.surface,
  },
  sequenceIcon: {
    width: 31,
    height: 31,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.blueSoft,
  },
  sequenceEvents: {
    marginLeft: 66,
    paddingLeft: 9,
    borderLeftWidth: 1,
    borderLeftColor: colors.line,
    gap: 5,
  },
  sequenceEvent: {
    minHeight: 45,
    paddingVertical: 5,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  sequenceEventTime: { width: 35, color: colors.ink3, fontSize: 13 },
  reliability: {
    paddingHorizontal: 6,
    paddingVertical: 4,
    borderRadius: 7,
    fontSize: 13,
    fontWeight: '600',
  },
  reliable: { color: colors.ok, backgroundColor: colors.okSoft },
  unreliable: { color: colors.warn, backgroundColor: colors.warnSoft },
  olderNote: {
    paddingTop: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  eventIcon: {
    width: 31,
    height: 31,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.blueSoft,
  },
  equipmentStateRow: {
    minHeight: 34,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderBottomColor: colors.line,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  equipmentStateDot: { width: 8, height: 8, borderRadius: 4 },
  equipmentStateValue: { marginLeft: 'auto', color: colors.ink, fontSize: 14, fontWeight: '600' },
  protocolRow: {
    minHeight: 44,
    marginTop: 6,
    padding: 10,
    borderRadius: 11,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.blueSoft,
  },
  addSensorHint: { color: colors.ink3, fontSize: 13, lineHeight: 19, paddingHorizontal: 4 },
  protocolState: { marginLeft: 'auto', color: colors.blue, fontSize: 13, fontWeight: '600' },
});
