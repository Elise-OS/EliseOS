import type { Installation, RemoteAccessStatus } from '@elise/contracts';
import {
  Check,
  ChevronDown,
  ChevronLeft,
  EyeOff,
  HeartHandshake,
  Moon,
  ShieldCheck,
  Sun,
  Utensils,
  UtensilsCrossed,
  type LucideIcon,
} from 'lucide-react-native';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Image,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import eliseLogo from '../../assets/logo-transparent.png';
import { mobileApi } from '../api';
import type { SavedServer } from '../discovery/types';
import { isClock } from './clock';
import { RemoteAccessStep } from './RemoteAccessStep';
import { RoutineTimeField } from './RoutineTimeField';
import { SetupSummary } from './SetupSummary';
import { PrimaryButton, SetupNotice } from '../sensors/ui';
import { colors, radius } from '../theme';
import { currentLanguage, type Language, t as i18nT, textBlock } from '../i18n';
import { habitLabel, RELATIONS, relationLabel } from './labels';
import { Field } from '../ui/Field';
import { Text } from '../ui/Text';

export type Locale = Language;

type Draft = {
  firstName: string;
  lastName: string;
  username: string;
  password: string;
  confirmation: string;
  relation: string;
  usernameEdited: boolean;
  residentFirstName: string;
  residentLastName: string;
  dailyName: string;
  dailyNameEdited: boolean;
  habits: Record<string, { from: string; to: string; unknown: boolean }>;
};

const initialDraft: Draft = {
  firstName: '',
  lastName: '',
  username: '',
  usernameEdited: false,
  password: '',
  confirmation: '',
  relation: '',
  residentFirstName: '',
  residentLastName: '',
  dailyName: '',
  dailyNameEdited: false,
  habits: {
    Lever: { from: '07:30', to: '09:00', unknown: false },
    Coucher: { from: '21:00', to: '23:00', unknown: false },
    Déjeuner: { from: '12:00', to: '13:30', unknown: true },
    Dîner: { from: '19:00', to: '20:30', unknown: true },
  },
};

const previewDraft: Draft = {
  ...initialDraft,
  firstName: 'Camille',
  lastName: 'Martin',
  username: 'camille.martin',
  password: 'Elise-Demo-2026!',
  confirmation: 'Elise-Demo-2026!',
  relation: 'Enfant',
  residentFirstName: 'Jeanne',
  residentLastName: 'Martin',
  dailyName: 'Jeanne',
  habits: {
    Lever: { from: '07:30', to: '09:00', unknown: false },
    Coucher: { from: '21:00', to: '23:00', unknown: false },
    Déjeuner: { from: '12:00', to: '13:30', unknown: true },
    Dîner: { from: '19:00', to: '20:30', unknown: true },
  },
};

function generateUsername(firstName: string, lastName: string): string {
  const normalizePart = (value: string) =>
    value
      .trim()
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '.')
      .replace(/^\.+|\.+$/g, '');
  const first = normalizePart(firstName);
  const last = normalizePart(lastName);
  return first && last ? `${first}.${last}` : '';
}

// Texts of this screen, kept as one block in the catalogs (mobileSetup.copy).
const copyText = () => textBlock('mobileSetup.copy');

const HABIT_ICONS: Record<string, LucideIcon> = {
  Lever: Sun,
  Déjeuner: Utensils,
  Dîner: UtensilsCrossed,
  Coucher: Moon,
};

export function MobileSetup({
  server,
  locale,
  previewMode = false,
  onBack,
  onCompleted,
  onPreviewCompleted,
}: {
  server: SavedServer;
  locale: Locale;
  previewMode?: boolean;
  onBack: () => void;
  onCompleted: (token: string, displayName: string) => Promise<void>;
  onPreviewCompleted?: () => void;
}) {
  const t = copyText();
  const [step, setStep] = useState(0);
  const [draft, setDraft] = useState<Draft>(() => (previewMode ? previewDraft : initialDraft));
  const [error, setError] = useState('');
  const [openHabit, setOpenHabit] = useState<string | null>('Lever');
  const [busy, setBusy] = useState(false);
  const [creationPhase, setCreationPhase] = useState<'form' | 'creating' | 'ready'>('form');
  const [creationStep, setCreationStep] = useState(0);
  const scrollRef = useRef<ScrollView>(null);
  // Every step opens at its top, not where the previous one was scrolled to.
  useEffect(() => {
    scrollRef.current?.scrollTo({ y: 0, animated: false });
  }, [step, creationPhase]);
  const [session, setSession] = useState<{ token: string; displayName: string } | null>(null);
  const [remoteStatus, setRemoteStatus] = useState<RemoteAccessStatus | null>(null);
  const [remoteChecked, setRemoteChecked] = useState(false);
  const [remoteBusy, setRemoteBusy] = useState(false);
  const [remoteError, setRemoteError] = useState('');
  const pulse = useRef(new Animated.Value(0)).current;
  const strength = useMemo(
    () =>
      [
        draft.password.length >= 12,
        /[A-Z]/.test(draft.password) && /[a-z]/.test(draft.password),
        /\d/.test(draft.password) && /[^A-Za-z0-9]/.test(draft.password),
      ].filter(Boolean).length,
    [draft.password],
  );

  const patch = (value: Partial<Draft>) => setDraft((current) => ({ ...current, ...value }));
  const patchCaregiverName = (field: 'firstName' | 'lastName', value: string) =>
    setDraft((current) => {
      const nextDraft: Draft = { ...current, [field]: value };
      if (!current.usernameEdited)
        nextDraft.username = generateUsername(nextDraft.firstName, nextDraft.lastName);
      return nextDraft;
    });

  useEffect(() => {
    if (creationPhase === 'form') return;
    const animation = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1, duration: 700, useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 0, duration: 700, useNativeDriver: true }),
      ]),
    );
    animation.start();
    return () => animation.stop();
  }, [creationPhase, pulse]);

  useEffect(() => {
    if (step !== 4 || !session || previewMode) return;
    let cancelled = false;
    void mobileApi
      .remoteAccessStatus(server, session.token)
      .then((status) => {
        if (!cancelled) {
          setRemoteStatus(status);
          setRemoteChecked(true);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setRemoteStatus(null);
          setRemoteChecked(true);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [previewMode, server, session, step]);

  useEffect(() => {
    if (
      step !== 4 ||
      !session ||
      !remoteStatus ||
      !['AUTHORIZING', 'CONFIGURING'].includes(remoteStatus.state)
    )
      return;
    const timer = setTimeout(() => {
      void mobileApi
        .remoteAccessStatus(server, session.token)
        .then(setRemoteStatus)
        .catch(() => setRemoteStatus(null));
    }, 2500);
    return () => clearTimeout(timer);
  }, [remoteStatus, server, session, step]);

  const playCreation = async () => {
    setCreationPhase('creating');
    setCreationStep(0);
    await new Promise<void>((resolve) => {
      let current = 0;
      const timer = setInterval(() => {
        current += 1;
        setCreationStep(Math.min(current, 3));
        if (current >= 3) {
          clearInterval(timer);
          setTimeout(resolve, 550);
        }
      }, 650);
    });
  };

  const valid = () => {
    if (
      step === 1 &&
      (!draft.firstName ||
        !draft.lastName ||
        !draft.username ||
        !draft.relation ||
        draft.password.length < 12)
    ) {
      setError(t.required);
      return false;
    }
    if (step === 1 && draft.password !== draft.confirmation) {
      setError(t.mismatch);
      return false;
    }
    if (step === 2 && (!draft.residentFirstName || !draft.residentLastName || !draft.dailyName)) {
      setError(t.required);
      return false;
    }
    if (
      step === 3 &&
      Object.values(draft.habits).some(
        (habit) => !habit.unknown && (!isClock(habit.from) || !isClock(habit.to)),
      )
    ) {
      setError(t.required);
      return false;
    }
    setError('');
    return true;
  };

  const runRemoteAction = async (action: 'connect' | 'enable') => {
    if (!session) return;
    setRemoteBusy(true);
    setRemoteError('');
    try {
      setRemoteStatus(await mobileApi.remoteAccessAction(server, session.token, action));
    } catch {
      setRemoteError(t.remoteActionFailed);
    } finally {
      setRemoteBusy(false);
    }
  };

  // Linking Élise to Tailscale needs an administrator session: the account is created
  // when leaving the routines, and the creation screen plays once everything is chosen.
  const createAccount = async () => {
    if (!valid()) return;
    if (previewMode || session) {
      setStep(4);
      return;
    }
    setBusy(true);
    setError('');
    const username = draft.username
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9._-]/g, '');
    const installation: Installation = {
      username,
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Paris',
      caregiver: {
        firstName: draft.firstName.trim(),
        lastName: draft.lastName.trim(),
        relation: draft.relation,
      },
      resident: {
        firstName: draft.residentFirstName.trim(),
        lastName: draft.residentLastName.trim(),
        dailyName: draft.dailyName.trim(),
        birthDate: '',
        // The server stores the resident's language as one of these two values.
        language: currentLanguage() === 'fr' ? 'Français' : 'English',
        addressAs: 'daily',
        customAddress: '',
      },
      life: [],
      mobility: 'unknown',
      senses: [],
      important: [],
      importantNote: '',
      habits: draft.habits,
    };
    try {
      const result = await mobileApi.bootstrap(server, {
        displayName: `${draft.firstName.trim()} ${draft.lastName.trim()}`,
        password: draft.password,
        installation,
      });
      setSession({ token: result.accessToken, displayName: result.user.displayName });
      setRemoteStatus(null);
      setRemoteChecked(false);
      setStep(4);
    } catch {
      setError(t.failed);
    } finally {
      setBusy(false);
    }
  };

  const finish = async () => {
    setError('');
    await playCreation();
    setCreationPhase('ready');
    await new Promise((resolve) => setTimeout(resolve, 900));
    if (previewMode) {
      onPreviewCompleted?.();
      return;
    }
    if (!session) {
      setCreationPhase('form');
      return;
    }
    try {
      await onCompleted(session.token, session.displayName);
    } catch {
      setCreationPhase('form');
      setError(t.failed);
    }
  };

  const next = () => {
    if (!valid()) return;
    if (step === 3) void createAccount();
    else if (step === 5) void finish();
    else setStep((value) => value + 1);
  };

  // Coming back from Tailscale, the last activation step needs no extra tap.
  const autoEnabled = useRef(false);
  useEffect(() => {
    if (step !== 4 || remoteBusy || autoEnabled.current || remoteStatus?.state !== 'CONFIGURING')
      return;
    autoEnabled.current = true;
    void runRemoteAction('enable');
  }, [remoteBusy, remoteStatus?.state, runRemoteAction, step]);

  if (creationPhase !== 'form') {
    const ready = creationPhase === 'ready';
    return (
      <SafeAreaView style={styles.creation}>
        <View style={styles.creationBody}>
          <Animated.View
            style={[
              styles.creationLogoWrap,
              {
                transform: [
                  { scale: pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 1.04] }) },
                ],
              },
            ]}
          >
            <Image source={eliseLogo} style={styles.creationLogo} resizeMode="contain" />
          </Animated.View>
          <Text style={styles.creationTitle} accessibilityLiveRegion="polite">
            {ready ? t.readyTitle : t.creatingTitle}
          </Text>
          <Text style={styles.creationIntro}>{ready ? t.readyText : t.creatingIntro}</Text>
          <View style={styles.creationList}>
            {t.creatingSteps.map((label, index) => {
              const complete = ready || index < creationStep;
              const active = !ready && index === creationStep;
              return (
                <View key={label} style={styles.creationRow}>
                  <View style={styles.creationMark}>
                    {complete ? (
                      <Check size={20} strokeWidth={2.4} color={colors.onDark} />
                    ) : active ? (
                      <ActivityIndicator size="small" color={colors.onDark} />
                    ) : (
                      <View style={styles.creationDot} />
                    )}
                  </View>
                  <Text
                    style={[
                      styles.creationRowText,
                      (complete || active) && styles.creationRowTextActive,
                    ]}
                  >
                    {label}
                  </Text>
                </View>
              );
            })}
          </View>
        </View>
        <Text style={styles.creationLocal}>{previewMode ? t.preview : t.secure}</Text>
      </SafeAreaView>
    );
  }

  const residentFullName = [draft.residentFirstName.trim(), draft.residentLastName.trim()]
    .filter(Boolean)
    .join(' ');
  const patchHabit = (name: string, value: Partial<Draft['habits'][string]>) =>
    patch({ habits: { ...draft.habits, [name]: { ...draft.habits[name], ...value } } });
  // Once the account exists, going back would only show answers that can no longer change.
  const canGoBack = step <= 3 || step === 5;

  return (
    <KeyboardAvoidingView
      style={styles.shell}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <SafeAreaView style={styles.shell}>
        <View style={styles.header}>
          {canGoBack ? (
            <Pressable
              style={({ pressed }) => [styles.back, pressed && styles.pressed]}
              accessibilityRole="button"
              accessibilityLabel={t.back}
              onPress={step ? () => setStep(step - 1) : onBack}
              hitSlop={6}
            >
              <ChevronLeft size={24} strokeWidth={2.2} color={colors.blue} />
            </Pressable>
          ) : (
            <View style={styles.back} />
          )}
          <Text style={styles.stepName} numberOfLines={1}>
            {t.steps[step]}
          </Text>
          <Text style={styles.counter}>
            {step + 1}/{t.steps.length}
          </Text>
        </View>
        <View style={styles.progress}>
          {t.steps.map((name, index) => (
            <View
              key={name}
              style={[styles.progressPart, index <= step && styles.progressPartDone]}
            />
          ))}
        </View>
        <ScrollView
          ref={scrollRef}
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          showsVerticalScrollIndicator={false}
        >
          <Text style={styles.title} accessibilityRole="header">
            {t.titles[step].replace(
              '{{name}}',
              draft.residentFirstName.trim() || draft.dailyName.trim() || t.profileDefault,
            )}
          </Text>
          <Text style={styles.intro}>{t.intros[step]}</Text>

          {step === 0 ? (
            <View style={styles.card}>
              <View style={styles.server}>
                <Image source={eliseLogo} style={styles.serverLogo} resizeMode="contain" />
                <View style={styles.serverCopy}>
                  <Text style={styles.serverName}>{server.instanceName}</Text>
                  <Text style={styles.serverUrl} numberOfLines={1}>
                    {server.url}
                  </Text>
                </View>
              </View>
              {(
                [
                  [ShieldCheck, t.localBadge],
                  [EyeOff, t.privacyBadge],
                  [HeartHandshake, t.caregiverBadge],
                ] as const
              ).map(([Icon, label]) => (
                <View key={label} style={styles.promise}>
                  <Icon size={22} strokeWidth={1.8} color={colors.ink2} />
                  <Text style={styles.promiseText}>{label}</Text>
                </View>
              ))}
            </View>
          ) : null}

          {step === 1 ? (
            <View style={styles.form}>
              <View style={styles.pair}>
                <Field
                  half
                  label={t.firstName}
                  autoComplete="given-name"
                  value={draft.firstName}
                  onChangeText={(firstName) => patchCaregiverName('firstName', firstName)}
                />
                <Field
                  half
                  label={t.lastName}
                  autoComplete="family-name"
                  value={draft.lastName}
                  onChangeText={(lastName) => patchCaregiverName('lastName', lastName)}
                />
              </View>
              <View style={styles.field}>
                <Text style={styles.fieldLabel}>{t.relation}</Text>
                <View style={styles.choices} accessibilityRole="radiogroup">
                  {RELATIONS.map(({ value }) => {
                    const active = draft.relation === value;
                    return (
                      <Pressable
                        key={value}
                        accessibilityRole="radio"
                        accessibilityState={{ checked: active }}
                        style={[styles.choice, active && styles.choiceActive]}
                        onPress={() => patch({ relation: value })}
                      >
                        <Text style={[styles.choiceText, active && styles.choiceTextActive]}>
                          {relationLabel(value)}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
              <Field
                label={t.username}
                autoCapitalize="none"
                autoComplete="username"
                value={draft.username}
                onChangeText={(username) => patch({ username, usernameEdited: true })}
              />
              <View style={styles.field}>
                <Field
                  label={t.password}
                  secureTextEntry
                  autoCapitalize="none"
                  autoComplete="new-password"
                  value={draft.password}
                  onChangeText={(password) => patch({ password })}
                />
                <View style={styles.strength}>
                  {[1, 2, 3].map((value) => (
                    <View
                      key={value}
                      style={[styles.strengthBar, value <= strength && styles.strengthOn]}
                    />
                  ))}
                </View>
              </View>
              <Field
                label={t.confirm}
                secureTextEntry
                autoCapitalize="none"
                autoComplete="new-password"
                value={draft.confirmation}
                onChangeText={(confirmation) => patch({ confirmation })}
              />
            </View>
          ) : null}

          {step === 2 ? (
            <View style={styles.form}>
              <View style={styles.resident}>
                <View style={styles.residentMark}>
                  <Text style={styles.residentInitial}>
                    {(draft.dailyName.trim() || t.profileDefault).charAt(0).toUpperCase()}
                  </Text>
                </View>
                <View style={styles.serverCopy}>
                  <Text style={styles.residentName}>
                    {draft.dailyName.trim() || t.profileDefault}
                  </Text>
                  <Text style={styles.serverUrl}>{residentFullName || t.profileNameEmpty}</Text>
                </View>
              </View>
              <View style={styles.pair}>
                <Field
                  half
                  label={t.firstName}
                  placeholder={i18nT('mobileSetup.eGElise')}
                  value={draft.residentFirstName}
                  onChangeText={(residentFirstName) =>
                    setDraft((current) => ({
                      ...current,
                      residentFirstName,
                      dailyName:
                        current.dailyNameEdited && current.dailyName.trim()
                          ? current.dailyName
                          : residentFirstName,
                    }))
                  }
                />
                <Field
                  half
                  label={t.lastName}
                  placeholder={i18nT('mobileSetup.eGMartin')}
                  value={draft.residentLastName}
                  onChangeText={(residentLastName) => patch({ residentLastName })}
                />
              </View>
              <Field
                label={t.dailyName}
                hint={t.profileHint}
                placeholder={i18nT('mobileSetup.eGLily')}
                value={draft.dailyName}
                onChangeText={(dailyName) => patch({ dailyName, dailyNameEdited: true })}
              />
            </View>
          ) : null}

          {step === 3 ? (
            <>
              <View style={styles.card}>
                {Object.entries(draft.habits).map(([name, habit], index) => {
                  const Icon = HABIT_ICONS[name] ?? Sun;
                  const open = openHabit === name;
                  return (
                    <View key={name} style={index > 0 && styles.divided}>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityState={{ expanded: open }}
                        onPress={() => setOpenHabit(open ? null : name)}
                        style={({ pressed }) => [styles.habit, pressed && styles.pressed]}
                      >
                        <Icon size={22} strokeWidth={1.8} color={colors.ink2} />
                        <View style={styles.serverCopy}>
                          <Text style={styles.habitName}>{habitLabel(name)}</Text>
                          <Text style={styles.habitSummary}>
                            {habit.unknown ? t.routineLearn : `${habit.from} – ${habit.to}`}
                          </Text>
                        </View>
                        <View style={open && styles.turned}>
                          <ChevronDown size={20} strokeWidth={2} color={colors.ink4} />
                        </View>
                      </Pressable>
                      {open ? (
                        <View style={styles.habitDetails}>
                          {habit.unknown ? null : (
                            <>
                              <RoutineTimeField
                                label={t.routineFrom}
                                value={habit.from}
                                locale={locale}
                                onChange={(from) => patchHabit(name, { from })}
                              />
                              <RoutineTimeField
                                label={t.routineUntil}
                                value={habit.to}
                                locale={locale}
                                onChange={(to) => patchHabit(name, { to })}
                              />
                            </>
                          )}
                          <Pressable
                            accessibilityRole="checkbox"
                            accessibilityState={{ checked: habit.unknown }}
                            onPress={() => patchHabit(name, { unknown: !habit.unknown })}
                            style={styles.unknown}
                          >
                            <View style={[styles.box, habit.unknown && styles.boxOn]}>
                              {habit.unknown ? (
                                <Check size={16} strokeWidth={3} color={colors.onDark} />
                              ) : null}
                            </View>
                            <Text style={styles.unknownText}>{t.unknown}</Text>
                          </Pressable>
                        </View>
                      ) : null}
                    </View>
                  );
                })}
              </View>
              <Text style={styles.note}>
                {i18nT('mobileSetup.nothingIsFixed')}
                {t.routineNote}
              </Text>
            </>
          ) : null}

          {step === 4 ? (
            <RemoteAccessStep
              locale={locale}
              status={remoteStatus}
              checked={remoteChecked}
              busy={remoteBusy}
              error={remoteError}
              previewMode={previewMode}
              onConnect={() => void runRemoteAction('connect')}
              onEnable={() => void runRemoteAction('enable')}
              onError={() => setRemoteError(t.remoteActionFailed)}
            />
          ) : null}

          {step === 5 ? (
            <SetupSummary
              locale={locale}
              caregiver={{
                name: `${draft.firstName.trim()} ${draft.lastName.trim()}`,
                relation: draft.relation,
                username: draft.username,
              }}
              resident={{ dailyName: draft.dailyName.trim(), fullName: residentFullName }}
              habits={draft.habits}
              remoteReady={remoteStatus?.state === 'READY'}
            />
          ) : null}
        </ScrollView>
        <View style={styles.footer}>
          {error ? (
            <SetupNotice tone="danger">{error}</SetupNotice>
          ) : previewMode ? (
            <Text style={styles.preview}>{t.preview}</Text>
          ) : null}
          <PrimaryButton
            busy={busy}
            disabled={step === 5 && !previewMode && !session}
            onPress={next}
            label={
              step === 0
                ? t.start
                : step === 4
                  ? t.remoteContinue
                  : step === 5
                    ? previewMode
                      ? t.previewFinish
                      : t.finish
                    : t.next
            }
          />
        </View>
      </SafeAreaView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  shell: { flex: 1, backgroundColor: colors.ground },
  pressed: { backgroundColor: colors.fill },
  header: {
    height: 56,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  back: {
    width: 44,
    height: 44,
    borderRadius: radius.control,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepName: {
    flex: 1,
    color: colors.ink,
    fontSize: 16,
    fontWeight: '600',
    textAlign: 'center',
  },
  counter: {
    width: 44,
    paddingRight: 8,
    textAlign: 'right',
    color: colors.ink3,
    fontSize: 15,
    fontVariant: ['tabular-nums'],
  },
  progress: { flexDirection: 'row', gap: 4, paddingHorizontal: 20 },
  progressPart: { flex: 1, height: 4, borderRadius: 2, backgroundColor: colors.line },
  progressPartDone: { backgroundColor: colors.navy },
  content: { paddingHorizontal: 20, paddingTop: 28, paddingBottom: 28 },
  title: { color: colors.ink, fontSize: 28, lineHeight: 34, fontWeight: '600' },
  intro: { color: colors.ink2, fontSize: 16, lineHeight: 24, marginTop: 10, marginBottom: 24 },
  card: { borderRadius: radius.card, backgroundColor: colors.surface, overflow: 'hidden' },
  divided: { borderTopWidth: 1, borderTopColor: colors.line },
  server: { padding: 18, flexDirection: 'row', alignItems: 'center', gap: 14 },
  serverLogo: { width: 52, height: 52 },
  serverCopy: { flex: 1, gap: 2 },
  serverName: { color: colors.ink, fontSize: 18, lineHeight: 24, fontWeight: '600' },
  serverUrl: { color: colors.ink3, fontSize: 14, lineHeight: 20 },
  promise: {
    minHeight: 56,
    marginHorizontal: 18,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    borderTopWidth: 1,
    borderTopColor: colors.line,
  },
  promiseText: { flex: 1, color: colors.ink, fontSize: 16, lineHeight: 22 },
  form: { gap: 20 },
  pair: { flexDirection: 'row', gap: 12 },
  field: { gap: 8 },
  fieldLabel: { color: colors.ink, fontSize: 15, lineHeight: 20, fontWeight: '600' },
  choices: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  choice: {
    minHeight: 44,
    paddingHorizontal: 15,
    justifyContent: 'center',
    borderRadius: radius.control,
    borderWidth: 1,
    borderColor: colors.lineStrong,
    backgroundColor: colors.surface,
  },
  choiceActive: { borderColor: colors.navy, backgroundColor: colors.navy },
  choiceText: { color: colors.ink2, fontSize: 15, fontWeight: '500' },
  choiceTextActive: { color: colors.onDark, fontWeight: '600' },
  strength: { flexDirection: 'row', gap: 5 },
  strengthBar: { flex: 1, height: 4, borderRadius: 2, backgroundColor: colors.line },
  strengthOn: { backgroundColor: colors.okMid },
  resident: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  residentMark: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: colors.navy,
    alignItems: 'center',
    justifyContent: 'center',
  },
  residentInitial: { color: colors.onDark, fontSize: 24, lineHeight: 30, fontWeight: '600' },
  residentName: { color: colors.ink, fontSize: 22, lineHeight: 28, fontWeight: '600' },
  habit: {
    minHeight: 68,
    paddingHorizontal: 18,
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  habitName: { color: colors.ink, fontSize: 16, lineHeight: 22, fontWeight: '600' },
  habitSummary: {
    color: colors.ink3,
    fontSize: 15,
    lineHeight: 20,
    fontVariant: ['tabular-nums'],
  },
  turned: { transform: [{ rotate: '180deg' }] },
  habitDetails: { gap: 10, paddingHorizontal: 18, paddingBottom: 14 },
  unknown: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 12 },
  box: {
    width: 24,
    height: 24,
    borderRadius: 7,
    borderWidth: 1.5,
    borderColor: colors.lineStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  boxOn: { borderColor: colors.navy, backgroundColor: colors.navy },
  unknownText: { flex: 1, color: colors.ink, fontSize: 16, lineHeight: 22 },
  note: { color: colors.ink3, fontSize: 14, lineHeight: 20, marginTop: 16 },
  footer: {
    gap: 10,
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 12,
    borderTopWidth: 1,
    borderTopColor: colors.line,
    backgroundColor: colors.surface,
  },
  preview: { color: colors.ink3, fontSize: 13, lineHeight: 18, textAlign: 'center' },
  creation: { flex: 1, backgroundColor: colors.navy, paddingHorizontal: 28 },
  creationBody: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  creationLogoWrap: {
    width: 104,
    height: 104,
    borderRadius: 28,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 32,
  },
  creationLogo: { width: 72, height: 72 },
  creationTitle: {
    color: colors.onDark,
    fontSize: 28,
    lineHeight: 34,
    fontWeight: '600',
    textAlign: 'center',
  },
  creationIntro: {
    color: colors.onDarkSoft,
    fontSize: 16,
    lineHeight: 24,
    textAlign: 'center',
    marginTop: 10,
  },
  creationList: { alignSelf: 'center', marginTop: 32, gap: 16 },
  creationRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  creationMark: { width: 24, height: 24, alignItems: 'center', justifyContent: 'center' },
  creationDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: colors.ink4 },
  creationRowText: { flexShrink: 1, color: colors.onDarkSoft, fontSize: 16, lineHeight: 22 },
  creationRowTextActive: { color: colors.onDark, fontWeight: '600' },
  creationLocal: {
    paddingBottom: 24,
    color: colors.onDarkSoft,
    fontSize: 14,
    lineHeight: 20,
    textAlign: 'center',
  },
});
