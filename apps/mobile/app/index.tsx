import AsyncStorage from '@react-native-async-storage/async-storage';
import { useQueryClient } from '@tanstack/react-query';
import * as Linking from 'expo-linking';
import { AppState, type AppStateStatus } from 'react-native';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { isMobileApiAuthError, mobileApi } from '../src/api';
import { ServerRegistry } from '../src/discovery/registry';
import { discoveryService } from '../src/discovery/service';
import { remoteUrlFromDeepLink } from '../src/discovery/helpers';
import { parseSetupLink, resolveSetupLinkTarget, type SetupLink } from '../src/discovery/setupLink';
import type { DiscoveredServer, SavedServer } from '../src/discovery/types';
import { DashboardApp } from '../src/dashboard/DashboardApp';
import { prefetchHomeData } from '../src/dashboard/prefetchHomeData';
import {
  createDemoServer,
  DEMO_SERVER_ID,
  DEMO_TOKEN,
  resetDemoSession,
} from '../src/demo/mock-api';
import { MobilePasswordChange } from '../src/account/MobilePasswordChange';
import { pushProblem, registerPushNotifications } from '../src/notifications';
import { MobilePreparation } from '../src/setup/MobilePreparation';
import { emptyHomePlan, type HomePlan } from '@elise/contracts';
import { homeSetupWords } from '../src/home/home-text';
import { HomeConfigurationSheet } from '../src/home/HomeConfigurationSheet';
import { MobileSetup, type Locale } from '../src/setup/MobileSetup';
import { setAppLocale } from '../src/locale';
import { BootScreen } from '../src/start/BootScreen';
import { DiscoveryScreen } from '../src/start/DiscoveryScreen';
import { LoginScreen, type LoginOption } from '../src/start/LoginScreen';
import { SetupPreviewHome } from '../src/start/SetupPreviewHome';
import { WelcomeExperience } from '../src/welcome/WelcomeExperience';
import { isLanguage, t } from '../src/i18n';
import { deviceLanguage } from '../src/i18n/device';

type Stage =
  | 'boot'
  | 'welcome'
  | 'discovery'
  | 'preparing'
  | 'login'
  | 'change-password'
  | 'setup'
  | 'dashboard-preview'
  | 'dashboard';

const LOCALE_KEY = '@elise:locale';
// A box on the home network answers at once: the TV's address is tried briefly, a few times.
const SETUP_LINK_PROBE_TIMEOUT = 2500;
const SETUP_PREVIEW_ID = 'elise-setup-preview';
const setupPreviewServer: DiscoveredServer = {
  id: SETUP_PREVIEW_ID,
  instanceId: SETUP_PREVIEW_ID,
  instanceName: 'Élise OS · Démo installation',
  version: '0.1.1-demo',
  apiVersion: 1,
  serverTime: new Date().toISOString(),
  supportsMobile: true,
  setupRequired: true,
  localUrl: null,
  remoteUrl: null,
  url: 'http://elise-demo.local:8090',
  host: 'elise-demo.local',
  port: 8090,
  source: 'manual',
  lastSeenAt: new Date().toISOString(),
};

const asDiscovered = (server: SavedServer): DiscoveredServer => {
  const parsed = new URL(server.url);
  return {
    ...server,
    host: parsed.hostname,
    port: Number(parsed.port || (parsed.protocol === 'https:' ? 443 : 80)),
    lastSeenAt: server.lastConnectedAt,
  };
};

export default function HomeScreen() {
  const queryClient = useQueryClient();
  const incomingUrl = Linking.useURL();
  const [stage, setStage] = useState<Stage>('boot');
  // The phone's language until the user picks one on the welcome screen or in the settings.
  const [locale, setLocale] = useState<Locale>(deviceLanguage);
  // Helpers outside React read the language from here; set it before children render.
  setAppLocale(locale);
  const [servers, setServers] = useState<DiscoveredServer[]>([]);
  const [knownServers, setKnownServers] = useState<SavedServer[]>([]);
  const [server, setServer] = useState<SavedServer | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [userName, setUserName] = useState('');
  const [loginOptions, setLoginOptions] = useState<LoginOption[]>([]);
  const [setupPreview, setSetupPreview] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [manualUrl, setManualUrl] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  // Opens the three questions about the home, right after the installation.
  const [startHomeSetup, setStartHomeSetup] = useState(false);
  /** The tour of the setup: this home lives in memory and is forgotten on leaving. */
  const [previewPlan, setPreviewPlan] = useState<HomePlan | null>(null);
  const handledDeepLink = useRef<string | null>(null);
  // Set once a setup link (the TV's QR code) decides the screen: the start-up stops choosing one.
  const setupLinkTookOver = useRef(false);
  // Box of a setup link that has not answered yet: opened as soon as the scan finds it.
  const pendingLinkBox = useRef<string | null>(null);
  // The saved box and language, read once at start-up and shared with a setup link.
  const initialState = useRef<Promise<{
    last: SavedServer | null;
    savedLocale: string | null;
  }> | null>(null);
  const readInitialState = () =>
    (initialState.current ??= Promise.all([
      ServerRegistry.last(),
      AsyncStorage.getItem(LOCALE_KEY),
    ]).then(([last, savedLocale]) => ({ last, savedLocale })));
  const discoverRememberedRemoteServers = useCallback(async () => {
    const savedServers = await ServerRegistry.list();
    setKnownServers(savedServers);
    await Promise.all(
      savedServers.map((savedServer) => discoveryService.discoverRemote(savedServer)),
    );
  }, []);

  /** Opens the dashboard of a box the user is signed in to (or its sign-in if the session ended). */
  const openSignedIn = async (saved: SavedServer, savedToken: string, active: () => boolean) => {
    setServer(saved);
    try {
      const user = await mobileApi.me(saved, savedToken);
      if (!active()) return;
      setToken(savedToken);
      setUserName(user.displayName);
      if (user.mustChangePassword) {
        setStage('change-password');
        return;
      }
      await prefetchHomeData(queryClient, saved, savedToken);
      if (!active()) return;
      setStage('dashboard');
    } catch (error) {
      if (isMobileApiAuthError(error)) {
        await ServerRegistry.clearToken(saved.id);
        if (active()) setStage('login');
        return;
      }
      if (!active()) return;
      setToken(savedToken);
      setStage('dashboard');
    }
  };

  useEffect(() => {
    let mounted = true;
    const bootstrap = async () => {
      const { last, savedLocale } = await readInitialState();
      if (!mounted) return;
      if (isLanguage(savedLocale)) setLocale(savedLocale);
      const active = () => mounted && !setupLinkTookOver.current;
      if (!active()) return;
      if (!last) {
        setStage('welcome');
        return;
      }
      setServer(last);
      const savedToken = await ServerRegistry.token(last.id);
      if (!active()) return;
      if (!savedToken) {
        void mobileApi
          .loginOptions(last)
          .then(setLoginOptions)
          .catch(() => setLoginOptions([]));
        setStage('login');
        return;
      }
      await openSignedIn(last, savedToken, active);
    };
    void bootstrap();
    return () => {
      mounted = false;
    };
  }, [queryClient]);

  useEffect(() => {
    if (stage !== 'discovery') return;
    const unsubscribe = discoveryService.subscribe(setServers);
    const unsubscribeError = discoveryService.onError(setError);
    void discoverRememberedRemoteServers().catch(() => {});
    discoveryService.start();
    const appState = AppState.addEventListener('change', (state: AppStateStatus) => {
      if (state === 'active') {
        discoveryService.restart();
        void discoverRememberedRemoteServers().catch(() => {});
      } else discoveryService.stop();
    });
    return () => {
      // Leaving the search ends the wait for the box of a setup link.
      pendingLinkBox.current = null;
      appState.remove();
      unsubscribe();
      unsubscribeError();
      discoveryService.stop();
    };
  }, [discoverRememberedRemoteServers, stage]);

  useEffect(() => {
    if (stage !== 'dashboard' || !server || !token || server.id === DEMO_SERVER_ID) return;
    void registerPushNotifications(server, token).catch(() => undefined);
    // Back from the phone settings, or from a place without network: try again.
    const appState = AppState.addEventListener('change', (state: AppStateStatus) => {
      if (state === 'active' && pushProblem())
        void registerPushNotifications(server, token, { ask: false }).catch(() => undefined);
    });
    return () => appState.remove();
  }, [server, stage, token]);

  const remembered = useMemo(() => {
    const discoveredIds = new Set(servers.map((item) => item.instanceId));
    return knownServers.filter((item) => !discoveredIds.has(item.instanceId)).map(asDiscovered);
  }, [knownServers, servers]);

  /** Opens a box the usual way; false when it no longer answers (the error is shown). */
  const chooseServer = async (candidate: DiscoveredServer): Promise<boolean> => {
    setBusy(true);
    setError('');
    try {
      if (candidate.instanceId === SETUP_PREVIEW_ID) {
        setSetupPreview(true);
        setServer({
          ...candidate,
          urls: [candidate.url],
          lastConnectedAt: candidate.lastSeenAt,
        });
        setStage('setup');
        return true;
      }
      setSetupPreview(false);
      const current = await discoveryService.refreshServer(candidate);
      const saved = await ServerRegistry.save(current);
      setServer(saved);
      setEmail('');
      setPassword('');
      setLoginOptions([]);
      if (current.preparing) {
        setStage('preparing');
        return true;
      }
      if (current.setupRequired) {
        setStage('setup');
        return true;
      }
      const options = await mobileApi.loginOptions(saved).catch(() => []);
      setLoginOptions(options);
      setStage('login');
      return true;
    } catch {
      setError(t('app.eliseIsNoLongerResponding'));
      return false;
    } finally {
      setBusy(false);
    }
  };

  // The preparation screen polls with a stable callback; it reads the latest state here.
  const chooseServerRef = useRef(chooseServer);
  const serverRef = useRef(server);
  // A setup link is handled across several awaits: it reads the latest screen and scan here.
  const stageRef = useRef(stage);
  const serversRef = useRef(servers);
  useEffect(() => {
    chooseServerRef.current = chooseServer;
    serverRef.current = server;
    stageRef.current = stage;
    serversRef.current = servers;
  });
  const onPreparationReady = useCallback(() => {
    if (serverRef.current) void chooseServerRef.current(asDiscovered(serverRef.current));
  }, []);

  const connectManual = async () => {
    setBusy(true);
    setError('');
    try {
      await chooseServer(await discoveryService.manual(manualUrl));
    } catch {
      setError(t('app.addressNotFoundCheckThe'));
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (!incomingUrl || handledDeepLink.current === incomingUrl) return;
    const value = remoteUrlFromDeepLink(incomingUrl);
    if (!value) return;
    handledDeepLink.current = incomingUrl;
    setManualUrl(value);
    setStage('discovery');
    void discoveryService
      .manual(value)
      .then(chooseServer)
      .catch(() => setError(t('app.theEliseLinkIsValid')));
  }, [incomingUrl]);

  /**
   * Opens the box whose TV shows the QR code. A saved box opens the usual way and nothing is
   * overwritten; a new one is looked for on the network, then at the TV's address, and opens on
   * its preparation screen. The app language stays the user's (or the phone's): the preparation
   * screen sends it to the box, the TV's language never changes it.
   */
  const openSetupLink = async (url: string, link: SetupLink) => {
    const current = () => handledDeepLink.current === url;
    const [{ last }, saved] = await Promise.all([readInitialState(), ServerRegistry.list()]);
    if (!current()) return;
    const known = link.box ? saved.find((item) => item.instanceId === link.box) : undefined;
    const savedToken = known ? await ServerRegistry.token(known.id) : null;
    if (!current()) return;

    // Already on that box: its dashboard (or the start-up opening it), setup or preparation.
    const shownId = (serverRef.current ?? last)?.instanceId;
    const shownStage = stageRef.current;
    if (
      known &&
      shownId === known.instanceId &&
      (['preparing', 'setup'].includes(shownStage) ||
        (savedToken && ['boot', 'dashboard'].includes(shownStage)))
    )
      return;

    setupLinkTookOver.current = true;
    setError('');
    setSetupPreview(false);

    const openKnown = async (box: SavedServer, boxToken: string | null) => {
      if (boxToken) {
        await ServerRegistry.remember(box);
        setStage('boot');
        await openSignedIn(box, boxToken, current);
        return;
      }
      // Still preparing, to set up or to sign in to: asking the box tells which.
      setStage('boot');
      if (await chooseServer(asDiscovered(box))) return;
      if (!current()) return;
      pendingLinkBox.current = box.instanceId;
      setStage('discovery');
    };

    if (known) {
      await openKnown(known, savedToken);
      return;
    }

    // The search screen scans the network while the TV's address is tried.
    pendingLinkBox.current = link.box;
    setStage('discovery');
    stageRef.current = 'discovery';
    const target = await resolveSetupLinkTarget({
      link,
      saved,
      discovered: () => serversRef.current,
      probe: (ip) => discoveryService.manual(ip, SETUP_LINK_PROBE_TIMEOUT),
      // Stops once another link arrived or the scan already opened the box.
      cancelled: () => !current() || pendingLinkBox.current !== link.box,
    });
    // The user left the search, or the scan found the box first and is opening it.
    if (!current() || stageRef.current !== 'discovery' || pendingLinkBox.current !== link.box)
      return;
    if (target.kind === 'saved') {
      await openKnown(target.server, await ServerRegistry.token(target.server.id));
    } else if (target.kind === 'found') {
      pendingLinkBox.current = null;
      await chooseServer(target.server);
    } else if (target.kind === 'mismatch') {
      setError(t('app.anotherEliseBoxAnswersAt'));
    } else {
      setError(t('app.theTvBoxIsNotFound'));
    }
  };

  useEffect(() => {
    if (!incomingUrl || handledDeepLink.current === incomingUrl) return;
    const link = parseSetupLink(incomingUrl);
    if (!link) return;
    handledDeepLink.current = incomingUrl;
    void openSetupLink(incomingUrl, link);
  }, [incomingUrl]);

  // The box of a setup link that did not answer at once: opened as soon as the scan finds it.
  useEffect(() => {
    const box = pendingLinkBox.current;
    if (stage !== 'discovery' || !box) return;
    const found = servers.find((item) => item.instanceId === box);
    if (!found) return;
    pendingLinkBox.current = null;
    void chooseServer(found);
  }, [servers, stage]);

  const login = async () => {
    if (!server) return;
    setBusy(true);
    setError('');
    try {
      const result = await mobileApi.login(server, email.trim(), password);
      await ServerRegistry.saveToken(server.id, result.accessToken);
      await ServerRegistry.remember(server);
      setToken(result.accessToken);
      setUserName(result.user.displayName);
      if (result.user.mustChangePassword) {
        setStage('change-password');
        return;
      }
      setStage('boot');
      await prefetchHomeData(queryClient, server, result.accessToken);
      setStage('dashboard');
    } catch {
      setError(t('app.incorrectCredentialsOrEliseIs'));
    } finally {
      setBusy(false);
    }
  };

  /** An invited person chose their own password: the home opens. */
  const openAfterPasswordChange = async () => {
    if (!server || !token) return;
    setPassword('');
    setStage('boot');
    await prefetchHomeData(queryClient, server, token);
    setStage('dashboard');
  };

  const logout = async () => {
    if (server?.id === DEMO_SERVER_ID) {
      queryClient.removeQueries({ queryKey: ['elise', DEMO_SERVER_ID] });
      setToken(null);
      setServer(null);
      setStage('welcome');
      return;
    }
    if (server && token) void mobileApi.logout(server, token).catch(() => undefined);
    if (server) await ServerRegistry.clearToken(server.id);
    setToken(null);
    setStage('welcome');
  };

  const changeLocale = (next: Locale) => {
    setAppLocale(next);
    setLocale(next);
    void AsyncStorage.setItem(LOCALE_KEY, next);
    // Fetched texts (demo data, labels from the server) are fetched again in the new language.
    void queryClient.invalidateQueries();
  };

  const completeSetup = async (accessToken: string, displayName: string) => {
    if (!server) return;
    await ServerRegistry.saveToken(server.id, accessToken);
    await ServerRegistry.remember(server);
    setToken(accessToken);
    setUserName(displayName);
    setStage('boot');
    await prefetchHomeData(queryClient, server, accessToken);
    setStartHomeSetup(true);
    setStage('dashboard');
  };

  const enterDemo = async () => {
    const demoServer = createDemoServer();
    resetDemoSession();
    queryClient.removeQueries({ queryKey: ['elise', DEMO_SERVER_ID] });
    setServer(demoServer);
    setToken(DEMO_TOKEN);
    setUserName('Claire Martin');
    setSetupPreview(false);
    setStage('boot');
    await prefetchHomeData(queryClient, demoServer, DEMO_TOKEN);
    setStage('dashboard');
  };

  if (stage === 'boot') return <BootScreen />;

  if (stage === 'discovery')
    return (
      <DiscoveryScreen
        found={[...servers, setupPreviewServer]}
        remembered={remembered}
        searching={!servers.length}
        previewId={SETUP_PREVIEW_ID}
        address={manualUrl}
        busy={busy}
        error={error}
        onAddressChange={setManualUrl}
        onConnect={() => void connectManual()}
        onChoose={(candidate) => void chooseServer(candidate)}
        onRetry={() => {
          discoveryService.restart();
          void discoverRememberedRemoteServers().catch(() => {});
        }}
        onBack={() => setStage('welcome')}
      />
    );

  if (stage === 'login' && server)
    return (
      <LoginScreen
        server={server}
        options={loginOptions}
        identifier={email}
        password={password}
        busy={busy}
        error={error}
        onIdentifierChange={(identifier) => {
          setEmail(identifier);
          if (loginOptions.length) setPassword('');
        }}
        onPasswordChange={setPassword}
        onSubmit={() => void login()}
        onBack={() => setStage('discovery')}
      />
    );

  if (stage === 'change-password' && server && token) {
    return (
      <MobilePasswordChange
        server={server}
        token={token}
        onChanged={openAfterPasswordChange}
        onCancel={logout}
      />
    );
  }

  if (stage === 'preparing' && server) {
    return (
      <MobilePreparation
        url={server.url}
        instanceName={server.instanceName}
        initial={server.preparation}
        locale={locale}
        onBack={() => setStage('discovery')}
        onReady={onPreparationReady}
      />
    );
  }

  if (stage === 'setup' && server) {
    return (
      <MobileSetup
        server={server}
        locale={locale}
        previewMode={setupPreview}
        onBack={() => {
          setSetupPreview(false);
          setStage('discovery');
        }}
        onCompleted={completeSetup}
        onPreviewCompleted={() => {
          setPreviewPlan(emptyHomePlan(homeSetupWords));
          setStage('dashboard-preview');
        }}
      />
    );
  }

  if (stage === 'dashboard-preview' && server) {
    return (
      <SetupPreviewHome
        onLeave={() => {
          setSetupPreview(false);
          setServer(null);
          setStage('discovery');
        }}
      >
        {previewPlan ? (
          <HomeConfigurationSheet
            plan={previewPlan}
            target="SETUP"
            api={{
              load: () => Promise.resolve(previewPlan),
              save: (plan) => Promise.resolve(plan),
            }}
            sensorCount={() => 0}
            onChanged={() => undefined}
            onClose={() => setPreviewPlan(null)}
          />
        ) : null}
      </SetupPreviewHome>
    );
  }

  if (stage === 'dashboard' && server && token) {
    return (
      <DashboardApp
        server={server}
        token={token}
        userName={userName}
        locale={locale}
        onLocaleChange={changeLocale}
        onLogout={logout}
        startHomeSetup={startHomeSetup}
      />
    );
  }

  return (
    <WelcomeExperience
      locale={locale}
      onLocaleChange={changeLocale}
      onDiscover={() => setStage('discovery')}
      onDemo={() => void enterDemo()}
    />
  );
}
