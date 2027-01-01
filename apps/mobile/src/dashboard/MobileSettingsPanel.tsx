import type {
  AlertRuleSettings,
  MembershipRole,
  RemoteAccessStatus,
  ScreenSnapshot,
} from '@elise/contracts';
import Constants from 'expo-constants';
import * as Linking from 'expo-linking';
import {
  Activity,
  BadgeCheck,
  BellRing,
  ChevronDown,
  ChevronRight,
  Clock,
  FileText,
  Info,
  KeyRound,
  LogOut,
  Settings2,
  ShieldCheck,
  Smartphone,
  Users,
  type LucideIcon,
} from 'lucide-react-native';
import { useCallback, useEffect, useState, type PropsWithChildren } from 'react';
import {
  Alert,
  Linking as NativeLinking,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { mobileApi, type SimulationScenario } from '../api';
import type { NotificationPreferences } from '@elise/contracts';
import { registerPushNotifications, type PushRegistrationStatus } from '../notifications';
import type { SavedServer } from '../discovery/types';
import { isDemoServer } from '../demo/mock-api';
import { activeServerUrl } from '../discovery/helpers';
import { MobilePartnerRibbon } from './MobilePartnerRibbon';
import { MobileWeatherCard } from './MobileWeatherCard';
import { MobileZigbeeKeyPanel } from './MobileZigbeeKeyPanel';
import { MobileBoxHealthPanel, type BoxHealthPlace } from './MobileBoxHealthPanel';
import { HeatwavePanel, HeatwaveSettingsRow } from '../heatwave/HeatwavePanel';
import { canManageBox } from './box-health-view';
import { dateLocale, type Language, t } from '../i18n';
import { LanguageList } from '../i18n/LanguagePicker';
import { useTabBarPadding } from './tabBarSpace';
import { PrimaryButton, SecondaryButton } from '../sensors/ui';
import { colors } from '../theme';
import { PickerButton, useDateTimePicker } from '../ui/date-time';
import { fieldInput } from '../ui/Field';
import { Card, CardTitle, PageTitle, Row, StateText, Toggle, type Tone } from '../ui/panel';
import { Text, TextInput } from '../ui/Text';

type SettingsSection =
  'general' | 'heatwave' | 'zigbee' | 'health' | 'rules' | 'notifications' | 'about' | 'legal';
type Locale = Language;

function defaultRules(): AlertRuleSettings {
  return {
    inactivity: { enabled: true, minutes: 180 },
    doorOpen: { enabled: true, minutes: 5 },
    lowTemperature: { enabled: true, celsius: 17, minutes: 15 },
    highTemperature: { enabled: true, celsius: 30, minutes: 15 },
    nightActivity: { enabled: true, startMinute: 22 * 60, endMinute: 6 * 60, minimumEvents: 3 },
    sensorOffline: { enabled: true, minutes: 120 },
    lowBattery: { enabled: true, percent: 15 },
    behavioral: { enabled: false },
  };
}

const HEALTH_PLACES: BoxHealthPlace[] = ['zigbee', 'sensors', 'remote-access'];

const timeText = (minute: number) =>
  `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;
const minuteDate = (minute: number) => {
  const date = new Date();
  date.setHours(Math.floor(minute / 60), minute % 60, 0, 0);
  return date;
};

export function MobileSettingsPanel({
  server,
  token,
  role,
  locale,
  initialSection,
  screen,
  onLocaleChange,
  onScreenUpdated,
  onOpenPage,
  onLogout,
}: {
  server: SavedServer;
  token: string;
  role: MembershipRole;
  locale: Locale;
  initialSection: SettingsSection;
  screen?: ScreenSnapshot;
  onLocaleChange: (locale: Locale) => void;
  onScreenUpdated: () => void;
  onOpenPage: (
    page: 'home' | 'activity' | 'alerts' | 'house' | 'journal' | 'screen' | 'people' | 'settings',
  ) => void;
  onLogout: () => void;
}) {
  const tabBarPadding = useTabBarPadding(28);
  const demoMode = isDemoServer(server);
  const appVersion = Constants.expoConfig?.version ?? '—';
  const privacyPolicyUrl = t('mobileSettingsPanel.privacyPolicyUrl');
  const canManage = canManageBox(role);
  const activeUrl = activeServerUrl(server);
  const localGateway = (() => {
    try {
      return new URL(activeUrl).protocol === 'http:';
    } catch {
      return false;
    }
  })();
  const [section, setSection] = useState<SettingsSection>(initialSection);
  const [rules, setRules] = useState<AlertRuleSettings | null>(null);
  const [rulesBusy, setRulesBusy] = useState(false);
  const [rulesNotice, setRulesNotice] = useState('');
  const [remoteStatus, setRemoteStatus] = useState<RemoteAccessStatus | null>(null);
  const [remoteBusy, setRemoteBusy] = useState(false);
  const [remoteNotice, setRemoteNotice] = useState('');
  const [pingBusy, setPingBusy] = useState(false);
  const [remoteExpanded, setRemoteExpanded] = useState(false);
  const [generalExpanded, setGeneralExpanded] = useState(false);
  const [scenarios, setScenarios] = useState<SimulationScenario[]>([]);
  const [runningScenario, setRunningScenario] = useState<string | null>(null);
  const [simulationNotice, setSimulationNotice] = useState('');
  const [notificationPreferences, setNotificationPreferences] =
    useState<NotificationPreferences | null>(null);
  const [notificationPreferencesLoading, setNotificationPreferencesLoading] = useState(true);
  const [notificationPreferencesError, setNotificationPreferencesError] = useState(false);
  const [notificationBusy, setNotificationBusy] = useState(false);
  const [notificationNotice, setNotificationNotice] = useState('');
  const [pushBusy, setPushBusy] = useState(false);
  const [pushNotice, setPushNotice] = useState('');
  const [pushStatus, setPushStatus] = useState<PushRegistrationStatus | null>(null);
  const [healthRefreshSignal, setHealthRefreshSignal] = useState(0);
  const [healthRefreshing, setHealthRefreshing] = useState(false);
  const picker = useDateTimePicker();

  const sectionTitle =
    section === 'heatwave'
      ? t('heatwave.card.settingsTitle')
      : section === 'zigbee'
        ? t('zigbeeKey.tab')
        : section === 'health'
          ? t('boxHealth.title')
          : section === 'notifications'
            ? 'Notifications'
            : section === 'about'
              ? t('mobileSettingsPanel.about')
              : section === 'legal'
                ? t('mobileSettingsPanel.legalInformation')
                : t('mobileSettingsPanel.settings');
  const sectionSubtitle =
    section === 'heatwave'
      ? t('heatwave.card.settingsIntro')
      : section === 'zigbee'
        ? t('zigbeeKey.intro')
        : section === 'health'
          ? t('boxHealth.intro')
          : section === 'notifications'
            ? t('mobileSettingsPanel.chooseWhichPushNotificationsYou')
            : section === 'about'
              ? t('mobileSettingsPanel.learnMoreAboutEliseAnd')
              : section === 'legal'
                ? t('mobileSettingsPanel.projectPublisherSoftwareLicenceAnd')
                : t('mobileSettingsPanel.adaptEliseToYourDaily');

  useEffect(() => setSection(initialSection), [initialSection]);

  const loadNotificationPreferences = useCallback(async () => {
    setNotificationPreferencesLoading(true);
    setNotificationPreferencesError(false);
    try {
      setNotificationPreferences(await mobileApi.notificationPreferences(server, token));
    } catch {
      setNotificationPreferencesError(true);
    } finally {
      setNotificationPreferencesLoading(false);
    }
  }, [server, token]);

  useEffect(() => {
    void loadNotificationPreferences();
  }, [loadNotificationPreferences]);

  useEffect(() => {
    if (!canManage) return;
    let active = true;
    void Promise.all([
      mobileApi.alertRules(server, token).catch(() => defaultRules()),
      mobileApi.simulationScenarios(server, token).catch(() => []),
      mobileApi.remoteAccessStatus(server, token).catch(() => null),
    ]).then(([nextRules, nextScenarios, nextRemote]) => {
      if (!active) return;
      setRules(nextRules);
      setScenarios(nextScenarios);
      setRemoteStatus(nextRemote);
    });
    return () => {
      active = false;
    };
  }, [canManage, server.id, token]);

  const refreshRemote = async () => {
    try {
      setRemoteStatus(await mobileApi.remoteAccessStatus(server, token));
    } catch {
      setRemoteNotice(t('mobileSettingsPanel.privateAccessIsUnavailable'));
    }
  };
  const runRemoteAction = async (action: 'connect' | 'enable' | 'disable') => {
    setRemoteBusy(true);
    setRemoteNotice('');
    try {
      setRemoteStatus(await mobileApi.remoteAccessAction(server, token, action));
    } catch (error) {
      setRemoteNotice(
        error instanceof Error ? error.message : t('mobileSettingsPanel.actionFailed'),
      );
    } finally {
      setRemoteBusy(false);
    }
  };
  const pingRemote = async () => {
    const remoteUrl = remoteStatus?.remoteUrl;
    if (!remoteUrl || pingBusy) return;

    if (demoMode) {
      setRemoteNotice(t('mobileSettingsPanel.simulatedConnectionEliseIsResponding'));
      return;
    }

    setPingBusy(true);
    setRemoteNotice('');
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    try {
      const healthUrl = new URL('/api/v1/system/health', remoteUrl).toString();
      const response = await fetch(healthUrl, { signal: controller.signal });
      if (!response.ok) throw new Error('health-check-failed');
      const health = (await response.json()) as { status?: string };
      if (health.status !== 'ok') throw new Error('health-check-failed');
      setRemoteNotice(t('mobileSettingsPanel.connectionTestedEliseIsResponding'));
    } catch {
      setRemoteNotice(t('mobileSettingsPanel.noResponseCheckTailscaleAnd'));
    } finally {
      clearTimeout(timeout);
      setPingBusy(false);
    }
  };
  useEffect(() => {
    if (!remoteStatus || !['AUTHORIZING', 'CONFIGURING'].includes(remoteStatus.state)) return;
    const timer = setInterval(() => void refreshRemote(), 2500);
    return () => clearInterval(timer);
  }, [remoteStatus?.state, server.id, token]);

  const saveRules = async () => {
    if (!rules) return;
    setRulesBusy(true);
    setRulesNotice('');
    try {
      setRules(await mobileApi.saveAlertRules(server, token, rules));
      setRulesNotice(t('mobileSettingsPanel.theAlertRulesWereSaved'));
    } catch {
      setRulesNotice(t('mobileSettingsPanel.theAlertRulesCouldNot'));
    } finally {
      setRulesBusy(false);
    }
  };
  const updateNotificationPreference = async (
    key: keyof NotificationPreferences,
    value: boolean,
  ) => {
    if (!notificationPreferences || notificationBusy) return;
    const previous = notificationPreferences;
    const next = { ...previous, [key]: value };
    setNotificationPreferences(next);
    setNotificationBusy(true);
    setNotificationNotice('');
    try {
      setNotificationPreferences(await mobileApi.saveNotificationPreferences(server, token, next));
      setNotificationNotice(t('mobileSettingsPanel.preferenceSaved'));
    } catch {
      setNotificationPreferences(previous);
      setNotificationNotice(t('mobileSettingsPanel.thePreferenceCouldNotBe'));
    } finally {
      setNotificationBusy(false);
    }
  };
  const enablePushOnDevice = async () => {
    setPushBusy(true);
    setPushStatus(null);
    setPushNotice('');
    try {
      const status = await registerPushNotifications(server, token);
      setPushStatus(status);
      if (status === 'registered') {
        setPushNotice(t('mobileSettingsPanel.thisDeviceCanReceiveThe'));
      } else if (status === 'permission-denied') {
        setPushNotice(t('mobileSettingsPanel.allowEliseNotificationsInYour'));
      } else if (status === 'project-id-missing') {
        setPushNotice(t('mobileSettingsPanel.pushNotificationsAreNotAvailable'));
      } else {
        setPushNotice(t('mobileSettingsPanel.pushNotificationsRequireAPhone'));
      }
    } catch {
      setPushNotice(t('mobileSettingsPanel.thisDeviceCouldNotBe'));
    } finally {
      setPushBusy(false);
    }
  };
  const runScenario = async (scenario: SimulationScenario) => {
    setRunningScenario(scenario.id);
    setSimulationNotice('');
    try {
      const runId = `mobile-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const result = await mobileApi.runSimulation(server, token, scenario.id, runId);
      setSimulationNotice(
        result.accepted > 0
          ? t('mobileSettingsPanel.eventSAddedToThe', { accepted: result.accepted })
          : t('mobileSettingsPanel.thisScenarioHadAlreadyBeen'),
      );
    } catch {
      setSimulationNotice(t('mobileSettingsPanel.theSituationCouldNotBe'));
    } finally {
      setRunningScenario(null);
    }
  };

  // Box health buttons lead to the nearest place of the app: the Zigbee key, the home and its
  // sensors, or the private access card of the general settings.
  const openHealthPlace = (place: BoxHealthPlace) => {
    if (place === 'zigbee') setSection('zigbee');
    else if (place === 'sensors') onOpenPage('house');
    else {
      setRemoteExpanded(true);
      setSection('general');
    }
  };

  const remoteState: { label: string; tone: Tone } = !remoteStatus
    ? { label: t('mobileSettingsPanel.checking'), tone: 'neutral' }
    : remoteStatus.state === 'READY'
      ? { label: t('mobileSettingsPanel.activeAndPrivate'), tone: 'ok' }
      : remoteStatus.state === 'SIGNED_OUT'
        ? { label: t('mobileSettingsPanel.notConnected'), tone: 'neutral' }
        : remoteStatus.state === 'UNAVAILABLE'
          ? { label: t('mobileSettingsPanel.unavailable'), tone: 'neutral' }
          : { label: t('mobileSettingsPanel.needsAttention'), tone: 'warn' };
  const signOutLabel = demoMode
    ? t('mobileSettingsPanel.exitDemo')
    : t('mobileSettingsPanel.signOut');

  return (
    <>
      <ScrollView
        key={section}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[s.scroll, tabBarPadding]}
        refreshControl={
          section === 'health' && canManage ? (
            <RefreshControl
              refreshing={healthRefreshing}
              onRefresh={() => setHealthRefreshSignal((signal) => signal + 1)}
              tintColor={colors.blue}
              colors={[colors.blue]}
            />
          ) : undefined
        }
      >
        <PageTitle
          title={sectionTitle}
          detail={sectionSubtitle}
          onBack={
            section === 'general'
              ? undefined
              : () => setSection(section === 'legal' ? 'about' : 'general')
          }
          backLabel={
            section === 'legal'
              ? t('mobileSettingsPanel.backToAbout')
              : t('mobileSettingsPanel.backToSettings')
          }
        />

        {section === 'general' ? (
          <>
            <Card style={s.list}>
              <Disclosure
                first
                icon={Settings2}
                title={t('mobileSettingsPanel.general')}
                detail={t('mobileSettingsPanel.applicationPreferences')}
                expanded={generalExpanded}
                onToggle={() => setGeneralExpanded((expanded) => !expanded)}
              >
                <View style={s.group}>
                  <Text style={s.label}>{t('mobileSettingsPanel.interfaceLanguage')}</Text>
                  <Text style={s.body}>{t('mobileSettingsPanel.chooseTheLanguageEliseUses')}</Text>
                  <View style={s.languages}>
                    <LanguageList
                      value={locale}
                      onChange={onLocaleChange}
                      label={t('mobileSettingsPanel.interfaceLanguage')}
                    />
                  </View>
                </View>
                <MobileWeatherCard
                  server={server}
                  token={token}
                  locale={locale}
                  snapshot={screen}
                  onChanged={onScreenUpdated}
                />
              </Disclosure>
              <HeatwaveSettingsRow
                server={server}
                token={token}
                onPress={() => setSection('heatwave')}
              />
              {canManage ? (
                <Row
                  icon={KeyRound}
                  title={t('zigbeeKey.tab')}
                  detail={t('zigbeeKey.intro')}
                  onPress={() => setSection('zigbee')}
                />
              ) : null}
              {canManage ? (
                <Row
                  icon={Activity}
                  title={t('boxHealth.settingsRow.title')}
                  detail={t('boxHealth.settingsRow.body')}
                  onPress={() => setSection('health')}
                />
              ) : null}
              <Row
                icon={Users}
                title={t('mobileSettingsPanel.people')}
                detail={t('mobileSettingsPanel.manageTrustedPeopleAndTheir')}
                onPress={() => onOpenPage('people')}
              />
              <Row
                icon={BellRing}
                title={t('mobileSettingsPanel.situationsToFlag')}
                detail={t('mobileSettingsPanel.homeLandmarks')}
                onPress={() => setSection('rules')}
              />
              <Row
                icon={Smartphone}
                title={t('mobileSettingsPanel.pushNotifications')}
                detail={t('mobileSettingsPanel.fallsSmokeWaterLeaksAnd')}
                onPress={() => setSection('notifications')}
              />
              {canManage ? (
                <Disclosure
                  icon={ShieldCheck}
                  title={t('mobileSettingsPanel.remoteAccess')}
                  state={remoteState}
                  expanded={remoteExpanded}
                  onToggle={() => setRemoteExpanded((expanded) => !expanded)}
                >
                  <Text style={s.body}>{t('mobileSettingsPanel.useEliseAwayFromHome')}</Text>
                  {remoteStatus?.state === 'UNAVAILABLE' ? (
                    <Text style={s.notice}>
                      {t('mobileSettingsPanel.privateAccessIsNotAvailable')}
                    </Text>
                  ) : null}
                  {remoteStatus?.state === 'SIGNED_OUT' ? (
                    <Text style={s.body}>{t('mobileSettingsPanel.linkEliseToYourFamily')}</Text>
                  ) : null}
                  {remoteStatus?.state === 'AUTHORIZING' ? (
                    <Text style={s.body}>
                      {t('mobileSettingsPanel.approveTheTailscaleConnectionApproval')}
                    </Text>
                  ) : null}
                  {remoteStatus?.state === 'CONFIGURING' ? (
                    <Text style={s.body}>{t('mobileSettingsPanel.openThePrivateLinkTo')}</Text>
                  ) : null}
                  {remoteStatus?.remoteUrl ? (
                    <>
                      <View>
                        <Text style={s.body}>{t('mobileSettingsPanel.privateAddress')}</Text>
                        <Text selectable style={s.address}>
                          {remoteStatus.remoteUrl}
                        </Text>
                        {remoteStatus.keyExpiresAt ? (
                          <Text style={s.body}>
                            {t('mobileSettingsPanel.keyValidUntil')}{' '}
                            {new Date(remoteStatus.keyExpiresAt).toLocaleDateString(dateLocale())}
                          </Text>
                        ) : null}
                      </View>
                      <SecondaryButton
                        label={
                          pingBusy
                            ? t('mobileSettingsPanel.testing')
                            : t('mobileSettingsPanel.testConnection')
                        }
                        disabled={pingBusy}
                        onPress={() => void pingRemote()}
                      />
                    </>
                  ) : null}
                  {localGateway && remoteStatus?.state === 'SIGNED_OUT' ? (
                    <PrimaryButton
                      label={t('mobileSettingsPanel.enablePrivateAccess')}
                      disabled={remoteBusy}
                      onPress={() => void runRemoteAction('connect')}
                    />
                  ) : null}
                  {localGateway && remoteStatus?.state === 'CONFIGURING' ? (
                    <PrimaryButton
                      label={t('mobileSettingsPanel.finishSetup')}
                      disabled={remoteBusy}
                      onPress={() => void runRemoteAction('enable')}
                    />
                  ) : null}
                  {localGateway && remoteStatus?.remoteUrl ? (
                    <SecondaryButton
                      label={t('mobileSettingsPanel.disableEliseAccess')}
                      disabled={remoteBusy}
                      onPress={() =>
                        Alert.alert(t('mobileSettingsPanel.disableRemoteAccess'), undefined, [
                          { text: t('mobileSettingsPanel.cancel'), style: 'cancel' },
                          {
                            text: t('mobileSettingsPanel.disable'),
                            style: 'destructive',
                            onPress: () => void runRemoteAction('disable'),
                          },
                        ])
                      }
                    />
                  ) : null}
                  {remoteStatus?.authUrl ? (
                    <SecondaryButton
                      label={t('mobileSettingsPanel.openTailscale')}
                      onPress={() => void Linking.openURL(remoteStatus.authUrl!)}
                    />
                  ) : null}
                  {remoteNotice ? <Notice>{remoteNotice}</Notice> : null}
                  <Text style={s.body}>{t('mobileSettingsPanel.toInviteSomeoneCreateTheir')}</Text>
                </Disclosure>
              ) : null}
            </Card>

            {scenarios.length ? (
              <Card rows>
                <CardTitle
                  title={t('mobileSettingsPanel.testASituation')}
                  detail={t('mobileSettingsPanel.theseScenariosFollowTheSame')}
                />
                {scenarios.map((scenario, index) => (
                  <Row
                    key={scenario.id}
                    first={index === 0}
                    title={scenario.title}
                    detail={scenario.description}
                    disabled={Boolean(runningScenario)}
                    onPress={() => void runScenario(scenario)}
                    trailing={
                      <Text style={s.link}>
                        {runningScenario === scenario.id
                          ? t('mobileSettingsPanel.simulating')
                          : t('mobileSettingsPanel.run')}
                      </Text>
                    }
                  />
                ))}
                {simulationNotice ? <Notice>{simulationNotice}</Notice> : null}
              </Card>
            ) : null}
            <Card style={s.list}>
              <Row
                first
                icon={Info}
                title={t('mobileSettingsPanel.about')}
                detail={t('mobileSettingsPanel.learnAboutEliseOsAnd')}
                onPress={() => setSection('about')}
              />
            </Card>
          </>
        ) : null}

        {section === 'heatwave' ? <HeatwavePanel server={server} token={token} /> : null}

        {section === 'zigbee' ? <MobileZigbeeKeyPanel server={server} token={token} /> : null}

        {section === 'health' && canManage ? (
          <MobileBoxHealthPanel
            server={server}
            token={token}
            refreshSignal={healthRefreshSignal}
            onRefreshingChange={setHealthRefreshing}
            places={HEALTH_PLACES}
            onOpenPlace={openHealthPlace}
          />
        ) : null}

        {section === 'rules' ? (
          !canManage || !rules ? (
            <Card>
              <CardTitle
                title={t('mobileSettingsPanel.situationsToFlag')}
                detail={
                  canManage
                    ? t('mobileSettingsPanel.loadingAlertRules')
                    : t('mobileSettingsPanel.onlyAnAdministratorCanChange')
                }
              />
            </Card>
          ) : (
            <>
              <Card rows>
                <CardTitle
                  title={t('mobileSettingsPanel.situationsToFlag')}
                  detail={t('mobileSettingsPanel.chooseSimpleThresholdsEliseExplains')}
                />
                <RuleToggle
                  title={t('mobileSettingsPanel.changesFromLearnedRoutines')}
                  detail={t('mobileSettingsPanel.availableAfter14ReliableDays')}
                  value={rules.behavioral.enabled}
                  onChange={(value) => setRules({ ...rules, behavioral: { enabled: value } })}
                />
                <RuleToggle
                  title={t('mobileSettingsPanel.noMovement')}
                  detail={t('mobileSettingsPanel.onlyWhenSensorsAreResponding')}
                  value={rules.inactivity.enabled}
                  onChange={(value) =>
                    setRules({ ...rules, inactivity: { ...rules.inactivity, enabled: value } })
                  }
                />
                <NumberField
                  label={t('mobileSettingsPanel.noMovementDelayMinutes')}
                  value={rules.inactivity.minutes}
                  min={15}
                  max={1440}
                  onChange={(value) =>
                    setRules({ ...rules, inactivity: { ...rules.inactivity, minutes: value } })
                  }
                />
                <RuleToggle
                  title={t('mobileSettingsPanel.doorLeftOpen')}
                  detail={t('mobileSettingsPanel.aBriefOpeningRemainsA')}
                  value={rules.doorOpen.enabled}
                  onChange={(value) =>
                    setRules({ ...rules, doorOpen: { ...rules.doorOpen, enabled: value } })
                  }
                />
                <NumberField
                  label={t('mobileSettingsPanel.doorOpenDurationMinutes')}
                  value={rules.doorOpen.minutes}
                  min={1}
                  max={120}
                  onChange={(value) =>
                    setRules({ ...rules, doorOpen: { ...rules.doorOpen, minutes: value } })
                  }
                />
                <RuleToggle
                  title={t('mobileSettingsPanel.unusualTemperature')}
                  detail={t('mobileSettingsPanel.theThresholdMustPersistBefore')}
                  value={rules.lowTemperature.enabled || rules.highTemperature.enabled}
                  onChange={(value) =>
                    setRules({
                      ...rules,
                      lowTemperature: { ...rules.lowTemperature, enabled: value },
                      highTemperature: { ...rules.highTemperature, enabled: value },
                    })
                  }
                />
                <NumberField
                  label={t('mobileSettingsPanel.minimumTemperatureC')}
                  value={rules.lowTemperature.celsius}
                  min={5}
                  max={25}
                  onChange={(value) =>
                    setRules({
                      ...rules,
                      lowTemperature: { ...rules.lowTemperature, celsius: value },
                    })
                  }
                />
                <NumberField
                  label={t('mobileSettingsPanel.maximumTemperatureC')}
                  value={rules.highTemperature.celsius}
                  min={20}
                  max={45}
                  onChange={(value) =>
                    setRules({
                      ...rules,
                      highTemperature: { ...rules.highTemperature, celsius: value },
                    })
                  }
                />
                <NumberField
                  label={t('mobileSettingsPanel.temperatureDurationMinutes')}
                  value={rules.lowTemperature.minutes}
                  min={1}
                  max={240}
                  onChange={(value) =>
                    setRules({
                      ...rules,
                      lowTemperature: { ...rules.lowTemperature, minutes: value },
                      highTemperature: { ...rules.highTemperature, minutes: value },
                    })
                  }
                />
                <RuleToggle
                  title={t('mobileSettingsPanel.repeatedNightActivity')}
                  detail={t('mobileSettingsPanel.severalMovementsNeverASingle')}
                  value={rules.nightActivity.enabled}
                  onChange={(value) =>
                    setRules({
                      ...rules,
                      nightActivity: { ...rules.nightActivity, enabled: value },
                    })
                  }
                />
                <View style={s.times}>
                  {(['startMinute', 'endMinute'] as const).map((edge) => {
                    const label =
                      edge === 'startMinute'
                        ? t('mobileSettingsPanel.nightBegins')
                        : t('mobileSettingsPanel.nightEnds');
                    return (
                      <View key={edge} style={s.time}>
                        <Text style={s.body}>{label}</Text>
                        <View style={s.timeField}>
                          <PickerButton
                            label={label}
                            value={timeText(rules.nightActivity[edge])}
                            icon={Clock}
                            onPress={() =>
                              picker.ask({
                                value: minuteDate(rules.nightActivity[edge]),
                                mode: 'time',
                                title: label,
                                onPick: (date) =>
                                  setRules({
                                    ...rules,
                                    nightActivity: {
                                      ...rules.nightActivity,
                                      [edge]: date.getHours() * 60 + date.getMinutes(),
                                    },
                                  }),
                              })
                            }
                          />
                        </View>
                      </View>
                    );
                  })}
                </View>
                <NumberField
                  label={t('mobileSettingsPanel.minimumMovements')}
                  value={rules.nightActivity.minimumEvents}
                  min={2}
                  max={20}
                  onChange={(value) =>
                    setRules({
                      ...rules,
                      nightActivity: { ...rules.nightActivity, minimumEvents: value },
                    })
                  }
                />
                <RuleToggle
                  title={t('mobileSettingsPanel.silentSensor')}
                  detail={t('mobileSettingsPanel.avoidsConfusingAFaultWith')}
                  value={rules.sensorOffline.enabled}
                  onChange={(value) =>
                    setRules({
                      ...rules,
                      sensorOffline: { ...rules.sensorOffline, enabled: value },
                    })
                  }
                />
                <NumberField
                  label={t('mobileSettingsPanel.silentSensorDelayMinutes')}
                  value={rules.sensorOffline.minutes}
                  min={15}
                  max={10080}
                  onChange={(value) =>
                    setRules({
                      ...rules,
                      sensorOffline: { ...rules.sensorOffline, minutes: value },
                    })
                  }
                />
                <RuleToggle
                  title={t('mobileSettingsPanel.lowBattery')}
                  detail={t('mobileSettingsPanel.aCalmReminderToPlan')}
                  value={rules.lowBattery.enabled}
                  onChange={(value) =>
                    setRules({ ...rules, lowBattery: { ...rules.lowBattery, enabled: value } })
                  }
                />
                <NumberField
                  label={t('mobileSettingsPanel.batteryThreshold')}
                  value={rules.lowBattery.percent}
                  min={1}
                  max={50}
                  onChange={(value) =>
                    setRules({ ...rules, lowBattery: { ...rules.lowBattery, percent: value } })
                  }
                />
              </Card>
              {rulesNotice ? <Notice>{rulesNotice}</Notice> : null}
              <PrimaryButton
                label={
                  rulesBusy
                    ? t('mobileSettingsPanel.saving')
                    : t('mobileSettingsPanel.saveAlertRules')
                }
                disabled={rulesBusy}
                onPress={() => void saveRules()}
              />
            </>
          )
        ) : null}

        {section === 'notifications' ? (
          <>
            <Card style={s.block}>
              <CardTitle
                title={t('mobileSettingsPanel.receivePushNotifications')}
                detail={t('mobileSettingsPanel.alertsAndNewJournalEntries')}
              />
              {demoMode ? (
                <Text style={s.notice}>{t('mobileSettingsPanel.theDemoCannotSendReal')}</Text>
              ) : (
                <>
                  <PrimaryButton
                    label={
                      pushBusy
                        ? t('mobileSettingsPanel.checking')
                        : t('mobileSettingsPanel.enableOnThisDevice')
                    }
                    disabled={pushBusy}
                    onPress={() => void enablePushOnDevice()}
                  />
                  {pushStatus === 'permission-denied' ? (
                    <SecondaryButton
                      label={t('mobileSettingsPanel.openPhoneSettings')}
                      onPress={() => void NativeLinking.openSettings()}
                    />
                  ) : null}
                </>
              )}
              {pushNotice ? <Notice>{pushNotice}</Notice> : null}
              {notificationNotice ? <Notice>{notificationNotice}</Notice> : null}
            </Card>
            {notificationPreferencesLoading ? (
              <Card>
                <CardTitle
                  title={t('mobileSettingsPanel.notificationPreferences')}
                  detail={t('mobileSettingsPanel.loading')}
                />
              </Card>
            ) : notificationPreferencesError || !notificationPreferences ? (
              <Card style={s.block}>
                <CardTitle
                  title={t('mobileSettingsPanel.notificationPreferences')}
                  detail={t('mobileSettingsPanel.notificationPreferencesCouldNotBe')}
                />
                <SecondaryButton
                  label={t('mobileSettingsPanel.tryAgain')}
                  onPress={() => void loadNotificationPreferences()}
                />
              </Card>
            ) : (
              <>
                <Card rows>
                  <CardTitle
                    title={t('mobileSettingsPanel.safety')}
                    detail={t('mobileSettingsPanel.chooseWhichSafetyAlertsTo')}
                  />
                  <RuleToggle
                    title={t('mobileSettingsPanel.fallDetection')}
                    detail={t('mobileSettingsPanel.whenAFallIsDetected')}
                    value={notificationPreferences.fallDetection}
                    disabled={notificationBusy}
                    onChange={(value) => void updateNotificationPreference('fallDetection', value)}
                  />
                  <RuleToggle
                    title={t('mobileSettingsPanel.smokeDetection')}
                    detail={t('mobileSettingsPanel.whenASensorDetectsSmoke')}
                    value={notificationPreferences.smoke}
                    disabled={notificationBusy}
                    onChange={(value) => void updateNotificationPreference('smoke', value)}
                  />
                  <RuleToggle
                    title={t('mobileSettingsPanel.waterLeak')}
                    detail={t('mobileSettingsPanel.whenAWaterLeakIs')}
                    value={notificationPreferences.waterLeak}
                    disabled={notificationBusy}
                    onChange={(value) => void updateNotificationPreference('waterLeak', value)}
                  />
                </Card>
                <Card rows>
                  <CardTitle
                    title={t('mobileSettingsPanel.newEntries')}
                    detail={t('mobileSettingsPanel.aNotificationIsSentFor')}
                  />
                  <RuleToggle
                    title={t('mobileSettingsPanel.newMessage')}
                    detail={t('mobileSettingsPanel.messagesAddedToTheLiaison')}
                    value={notificationPreferences.liaisonMessages}
                    disabled={notificationBusy}
                    onChange={(value) =>
                      void updateNotificationPreference('liaisonMessages', value)
                    }
                  />
                  <RuleToggle
                    title={t('mobileSettingsPanel.newMood')}
                    detail={t('mobileSettingsPanel.moodsAddedToTheLiaison')}
                    value={notificationPreferences.liaisonMoods}
                    disabled={notificationBusy}
                    onChange={(value) => void updateNotificationPreference('liaisonMoods', value)}
                  />
                </Card>
              </>
            )}
          </>
        ) : null}

        {section === 'about' ? (
          <>
            <Card style={s.list}>
              <Row
                first
                icon={ShieldCheck}
                title={t('mobileSettingsPanel.privacyPolicy')}
                detail={t('mobileSettingsPanel.dataProcessingAndRetention')}
                onPress={() => void Linking.openURL(privacyPolicyUrl)}
              />
              <Row
                icon={FileText}
                title={t('mobileSettingsPanel.legalInformation')}
                detail={t('mobileSettingsPanel.publisherLicenceAndAppleEula')}
                onPress={() => setSection('legal')}
              />
              <Row
                icon={BadgeCheck}
                title={t('installerCheck.title')}
                detail={t('installerCheck.detail')}
                accessibilityLabel={`${t('installerCheck.title')} ${t('installerCheck.action')}`}
                onPress={() => void Linking.openURL(t('installerCheck.url'))}
              />
            </Card>
            <Card>
              <CardTitle
                title="Élise OS"
                detail={t('mobileSettingsPanel.eliseBringsTogetherCuesFrom')}
                action={
                  <Text
                    accessibilityLabel={`${t('mobileSettingsPanel.appVersion')} ${appVersion}`}
                    style={s.version}
                  >
                    v{appVersion}
                  </Text>
                }
              />
            </Card>
            <Card>
              <CardTitle
                title={t('mobileSettingsPanel.localProcessing')}
                detail={t('mobileSettingsPanel.householdEventsAreProcessedOn')}
              />
            </Card>
            <Card>
              <CardTitle
                title={t('mobileSettingsPanel.inAnEmergencyCall112')}
                detail={t('mobileSettingsPanel.eliseIsNeitherAMedical')}
              />
            </Card>
            <MobilePartnerRibbon locale={locale} />
          </>
        ) : null}

        {section === 'legal' ? (
          <>
            <Card style={s.block}>
              <CardTitle
                title="Élise OS"
                detail={t('mobileSettingsPanel.eliseOsIsAnIndependently')}
              />
              <Text style={s.label}>contact@paulbreton.dev</Text>
              <SecondaryButton
                label={t('mobileSettingsPanel.contactTheProjectLead')}
                onPress={() => void Linking.openURL('mailto:contact@paulbreton.dev')}
              />
            </Card>
            <Card>
              <CardTitle
                title={t('mobileSettingsPanel.eliseOsLicense')}
                detail={t('mobileSettingsPanel.eliseOsLicenseDetail')}
              />
            </Card>
            <Card style={s.block}>
              <CardTitle
                title={t('mobileSettingsPanel.appleStandardEula')}
                detail={t('mobileSettingsPanel.forAppsDistributedThroughThe')}
              />
              <SecondaryButton
                label={t('mobileSettingsPanel.readAppleSStandardEula')}
                onPress={() =>
                  void Linking.openURL(
                    'https://www.apple.com/legal/internet-services/itunes/dev/stdeula/',
                  )
                }
              />
            </Card>
            <Text style={s.body}>© Élise OS · Paul Breton</Text>
          </>
        ) : null}

        <Card style={s.list}>
          <Row
            first
            danger
            icon={LogOut}
            title={signOutLabel}
            detail={t('mobileSettingsPanel.signOutOnThisDevice')}
            accessibilityLabel={signOutLabel}
            trailing={null}
            onPress={onLogout}
          />
        </Card>
      </ScrollView>
      {picker.sheet}
    </>
  );
}

/** A row that opens its content just below it, in the same card. */
function Disclosure({
  icon: Icon,
  title,
  detail,
  state,
  expanded,
  first = false,
  onToggle,
  children,
}: PropsWithChildren<{
  icon: LucideIcon;
  title: string;
  detail?: string;
  state?: { label: string; tone: Tone };
  expanded: boolean;
  first?: boolean;
  onToggle: () => void;
}>) {
  const Chevron = expanded ? ChevronDown : ChevronRight;
  return (
    <View style={!first && s.rule}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={[title, detail ?? state?.label].filter(Boolean).join('. ')}
        accessibilityState={{ expanded }}
        style={({ pressed }) => [s.disclosure, pressed && s.dimmed]}
        onPress={onToggle}
      >
        <Icon size={22} strokeWidth={1.8} color={colors.ink2} />
        <View style={s.flex}>
          <Text style={s.label}>{title}</Text>
          {detail ? <Text style={s.body}>{detail}</Text> : null}
          {state ? <StateText {...state} /> : null}
        </View>
        <Chevron size={18} color={colors.ink4} />
      </Pressable>
      {expanded ? <View style={s.disclosed}>{children}</View> : null}
    </View>
  );
}

/** What just happened, said to a screen reader too. */
function Notice({ children }: PropsWithChildren) {
  return (
    <Text accessibilityLiveRegion="polite" style={s.notice}>
      {children}
    </Text>
  );
}

function RuleToggle({
  title,
  detail,
  value,
  onChange,
  disabled = false,
}: {
  title: string;
  detail: string;
  value: boolean;
  onChange: (value: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <Row
      title={title}
      detail={detail}
      trailing={<Toggle label={title} value={value} disabled={disabled} onChange={onChange} />}
    />
  );
}

function NumberField({
  label,
  value,
  min,
  max,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
}) {
  const [draft, setDraft] = useState(String(value));
  useEffect(() => setDraft(String(value)), [value]);
  const commit = () => {
    const next = Number(draft);
    if (!draft.trim() || !Number.isFinite(next)) {
      setDraft(String(value));
      return;
    }
    const clamped = Math.max(min, Math.min(max, Math.round(next)));
    setDraft(String(clamped));
    onChange(clamped);
  };
  return (
    <View style={s.numberRow}>
      <Text style={[s.body, s.flex]}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        style={[fieldInput, s.numberInput]}
        value={draft}
        keyboardType="number-pad"
        onChangeText={setDraft}
        onEndEditing={commit}
      />
    </View>
  );
}

const s = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  scroll: { paddingHorizontal: 20, paddingTop: 8, gap: 16 },
  list: { paddingVertical: 6 },
  block: { gap: 12 },
  group: { gap: 4 },
  label: { color: colors.ink, fontSize: 16, lineHeight: 22, fontWeight: '600' },
  body: { color: colors.ink3, fontSize: 14, lineHeight: 20 },
  notice: { paddingVertical: 6, color: colors.ink2, fontSize: 15, lineHeight: 21 },
  link: { color: colors.blue, fontSize: 15, lineHeight: 21, fontWeight: '600' },
  version: {
    color: colors.ink3,
    fontSize: 15,
    lineHeight: 24,
    fontWeight: '500',
    fontVariant: ['tabular-nums'],
  },
  address: { color: colors.ink, fontSize: 15, lineHeight: 21, fontWeight: '600' },
  rule: { borderTopWidth: 1, borderTopColor: colors.line },
  dimmed: { opacity: 0.55 },
  disclosure: {
    minHeight: 60,
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  disclosed: { paddingTop: 4, paddingBottom: 18, gap: 14 },
  languages: { marginHorizontal: -18 },
  numberRow: { paddingBottom: 14, flexDirection: 'row', alignItems: 'center', gap: 14 },
  numberInput: { width: 84, textAlign: 'center' },
  times: { paddingBottom: 14, flexDirection: 'row', gap: 10 },
  time: { flex: 1, gap: 6 },
  timeField: { flexDirection: 'row' },
});
