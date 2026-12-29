import type { ScreenJoin } from '@elise/contracts';
import { shouldRunHomeSetup } from '@elise/contracts';
import NetInfo from '@react-native-community/netinfo';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Activity,
  Bell,
  BellOff,
  BookOpen,
  ChevronRight,
  House,
  LogOut,
  Settings,
  Sofa,
  Tv,
  Users,
  type LucideIcon,
} from 'lucide-react-native';
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Alert, AppState, Platform, Pressable, StyleSheet, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import EventSource, { type MessageEvent } from 'react-native-sse';
import { isMobileApiAuthError, mobileApi } from '../api';
import { isDemoServer } from '../demo/mock-api';
import {
  activeServerUrl,
  preferredServerUrls,
  rememberActiveServerUrl,
} from '../discovery/helpers';
import type { SavedServer } from '../discovery/types';
import {
  HomeConfigurationSheet,
  type HomeConfigurationApi,
  type HomeConfigurationTarget,
} from '../home/HomeConfigurationSheet';
import { HomeSetupBanner } from '../home/HomeSetupInvite';
import { t, type Language } from '../i18n';
import { canManageNightPaths, residentFirstName } from '../nightPath/night-path-view';
import {
  pushProblem,
  subscribeNotificationNavigation,
  subscribePushProblem,
} from '../notifications';
import { type MobileCallEnd, MobileCallOverlay } from '../screen/MobileCallOverlay';
import { MobileScreenPanel } from '../screen/MobileScreenPanel';
import { AddSensorFlow } from '../sensors/AddSensorFlow';
import { sensorFlowApiFor } from '../sensors/pairingApi';
import { colors, shadows } from '../theme';
import { BottomSheet, Row, TextAction } from '../ui/panel';
import { Text } from '../ui/Text';
import { ActivityTab } from './ActivityTab';
import { AlertsTab } from './AlertsTab';
import { AppleLiquidGlassBackground } from './AppleLiquidGlassBackground';
import { HouseTab } from './HouseTab';
import { JournalTab } from './JournalTab';
import { MobileCalendarPanel } from './MobileCalendarPanel';
import { roomSensorCount } from './MobileHomePlanPanel';
import { MobileLiaisonPanel } from './MobileLiaisonPanel';
import { MobilePeoplePanel } from './MobilePeoplePanel';
import { MobileSettingsPanel } from './MobileSettingsPanel';
import { MobileWelcomePanel } from './MobileWelcomePanel';
import { TabBarSpaceContext } from './tabBarSpace';
import { TabScreen } from './TabScreen';

type Tab = 'home' | 'activity' | 'alerts' | 'house' | 'journal' | 'screen' | 'people' | 'settings';

const TAB_BAR_HEIGHT = Platform.OS === 'ios' ? 58 : 56;

const tabs = (): Array<{ id: Tab; label: string; icon: LucideIcon; fullName?: string }> => [
  { id: 'home', label: t('dashboardApp.home'), icon: House },
  { id: 'house', label: t('dashboardApp.myHome'), icon: Sofa },
  { id: 'journal', label: t('dashboardApp.notebook'), icon: BookOpen },
  {
    id: 'screen',
    label: t('dashboardApp.tv'),
    icon: Tv,
    fullName: t('dashboardApp.tvDisplay'),
  },
  { id: 'settings', label: t('dashboardApp.settings'), icon: Settings },
];

/** The pages without a tab of their own. */
const otherPages = (): Array<{ id: Tab; label: string; icon: LucideIcon }> => [
  { id: 'activity', label: t('dashboardApp.activity'), icon: Activity },
  { id: 'alerts', label: t('dashboardApp.alerts'), icon: Bell },
  { id: 'people', label: t('dashboardApp.people'), icon: Users },
];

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
          <BellOff size={22} strokeWidth={1.8} color={colors.alert} />
          <View style={styles.pushWarningCopy}>
            <Text style={styles.pushWarningTitle}>{t('dashboardApp.phoneGetsNoAlerts')}</Text>
            <Text style={styles.pushWarningText}>{t('dashboardApp.phoneGetsNoAlertsHelp')}</Text>
          </View>
          <ChevronRight size={18} color={colors.alert} />
        </Pressable>
      ) : null}
      {demoMode ? (
        <View style={styles.demoBanner}>
          <Text style={styles.demoBannerText}>{t('dashboardApp.demoModeSampleData')}</Text>
          <TextAction
            label={t('dashboardApp.exit')}
            accessibilityLabel={t('dashboardApp.exitDemo')}
            onPress={logout}
          />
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
              onRefresh={invalidateAll}
              onOpenRoom={() => setTab('house')}
              onOpenJournal={() => setTab('journal')}
              onOpenPages={() => setPagesOpen(true)}
            />
          )}
          {tab === 'alerts' && (
            <AlertsTab
              server={server}
              token={token}
              items={alertItems}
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
              onRefresh={invalidateAll}
            />
          )}
          {tab === 'screen' && (
            <TabScreen onRefresh={invalidateAll}>
              <MobileScreenPanel
                server={server}
                token={token}
                snapshot={screen.data}
                onChanged={() =>
                  void queryClient.invalidateQueries({ queryKey: [...rootKey, 'screen'] })
                }
              />
            </TabScreen>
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
        {tabs().map(({ id, label, icon: Icon, fullName }) => {
          const active = id === tab;
          return (
            <Pressable
              key={id}
              accessibilityRole="tab"
              accessibilityLabel={fullName ?? label}
              accessibilityState={{ selected: active }}
              style={styles.tabButton}
              onPress={() => {
                setCalendarOpen(false);
                setTab(id);
              }}
            >
              <Icon
                size={23}
                strokeWidth={active ? 2.25 : 1.8}
                color={active ? colors.blue : colors.ink3}
              />
              <Text
                numberOfLines={1}
                adjustsFontSizeToFit
                style={[styles.tabText, active && styles.tabTextActive]}
              >
                {label}
              </Text>
            </Pressable>
          );
        })}
      </View>
      <BottomSheet
        visible={pagesOpen}
        title={t('dashboardApp.allPages')}
        onClose={() => setPagesOpen(false)}
      >
        <View>
          {otherPages().map(({ id, label, icon }, index) => (
            <Row
              key={id}
              first={index === 0}
              icon={icon}
              title={label}
              onPress={() => {
                setPagesOpen(false);
                setCalendarOpen(false);
                setTab(id);
              }}
            />
          ))}
          <Row
            danger
            icon={LogOut}
            title={demoMode ? t('dashboardApp.exitDemo') : t('dashboardApp.signOut2')}
            onPress={() => {
              setPagesOpen(false);
              logout();
            }}
          />
        </View>
      </BottomSheet>
    </SafeAreaView>
  );
}

const floating = Platform.OS === 'ios';
const styles = StyleSheet.create({
  shell: { flex: 1, backgroundColor: colors.ground },
  content: { flex: 1, paddingTop: 12 },
  demoBanner: {
    minHeight: 44,
    paddingHorizontal: 20,
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  demoBannerText: { flexShrink: 1, color: colors.ink3, fontSize: 14, lineHeight: 20 },
  pushWarning: {
    minHeight: 60,
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: colors.alertLine,
    backgroundColor: colors.alertSoft,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  pushWarningCopy: { flex: 1 },
  pushWarningTitle: { color: colors.alert, fontSize: 15, lineHeight: 21, fontWeight: '600' },
  pushWarningText: { color: colors.ink, fontSize: 14, lineHeight: 20 },
  /* On iPhone the bar floats over the page; elsewhere it closes the screen. */
  tabBar: {
    position: 'absolute',
    left: floating ? 18 : 0,
    right: floating ? 18 : 0,
    bottom: 0,
    minHeight: TAB_BAR_HEIGHT,
    paddingVertical: floating ? 3 : 4,
    paddingHorizontal: floating ? 4 : 0,
    borderTopWidth: floating ? 0 : 1,
    borderTopColor: colors.line,
    borderRadius: floating ? TAB_BAR_HEIGHT / 2 : 0,
    flexDirection: 'row',
    backgroundColor: floating ? 'transparent' : colors.surface,
    ...(floating ? shadows.floating : null),
  },
  tabButton: { flex: 1, minHeight: 48, alignItems: 'center', justifyContent: 'center', gap: 2 },
  tabText: { color: colors.ink3, fontSize: 13, lineHeight: 17, fontWeight: '500' },
  tabTextActive: { color: colors.blue, fontWeight: '600' },
});
