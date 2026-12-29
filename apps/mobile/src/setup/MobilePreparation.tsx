import { Check, ChevronLeft, KeyRound } from 'lucide-react-native';
import { useEffect, useRef, useState } from 'react';
import { Animated, Easing, Image, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import eliseLogo from '../../assets/logo-transparent.png';
import { fetchPreparation, sendPreparationLanguage } from '../discovery/preparation';
import type { DiscoveryInfo, PreparationStatus } from '../discovery/types';
import type { Locale } from './MobileSetup';
import { colors, radius } from '../theme';
import { t } from '../i18n';
import { Text } from '../ui/Text';

const POLL_MS = 3000;

export function MobilePreparation({
  url,
  instanceName,
  initial,
  locale,
  onBack,
  onReady,
}: {
  url: string;
  instanceName: string;
  initial?: PreparationStatus | null;
  locale: Locale;
  onBack: () => void;
  onReady: (info: DiscoveryInfo) => void;
}) {
  const [status, setStatus] = useState<PreparationStatus | null>(initial ?? null);
  const [switching, setSwitching] = useState(false);
  const progress = useRef(new Animated.Value(initial?.percent ?? 0)).current;
  const spin = useRef(new Animated.Value(0)).current;
  const sentLocale = useRef<Locale | null>(null);

  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      const result = await fetchPreparation(url);
      if (!active) return;
      if ('ready' in result) {
        onReady(result.ready);
        return;
      }
      if (result.preparation) {
        setStatus(result.preparation);
        setSwitching(false);
      } else setSwitching(true);
      timer = setTimeout(() => void poll(), POLL_MS);
    };
    void poll();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [onReady, url]);

  // The box's TV speaks the app's language from now on; an older box simply ignores it.
  useEffect(() => {
    if (!status || sentLocale.current === locale) return;
    sentLocale.current = locale;
    if (status.languageSource === 'app' && status.language === locale) return;
    void sendPreparationLanguage(url, locale).then((answered) => {
      if (!answered && sentLocale.current === locale) sentLocale.current = null;
    });
  }, [locale, status, url]);

  useEffect(() => {
    Animated.timing(progress, {
      toValue: status?.percent ?? 0,
      duration: 700,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false,
    }).start();
  }, [progress, status?.percent]);

  useEffect(() => {
    const loop = Animated.loop(
      Animated.timing(spin, {
        toValue: 1,
        duration: 1000,
        easing: Easing.linear,
        useNativeDriver: true,
      }),
    );
    loop.start();
    return () => loop.stop();
  }, [spin]);

  const percent = Math.max(2, Math.min(100, Math.round(status?.percent ?? 0)));
  const rotate = spin.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] });
  const message = switching
    ? t('mobilePreparation.eliseIsStartingAFew')
    : status?.error
      ? status.message
      : (status?.message ?? t('mobilePreparation.connectingToElise'));

  return (
    <SafeAreaView style={styles.screen}>
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={styles.nav}>
          <Pressable
            style={styles.iconButton}
            accessibilityRole="button"
            accessibilityLabel={t('sensorSetup.back')}
            onPress={onBack}
          >
            <ChevronLeft size={24} strokeWidth={2.2} color={colors.blue} />
          </Pressable>
          <Text style={styles.navCaption}>{instanceName}</Text>
          <View style={styles.iconSpacer} />
        </View>

        <View style={styles.hero}>
          <Image source={eliseLogo} style={styles.logo} resizeMode="contain" />
          <Text style={styles.eyebrow}>{t('mobilePreparation.firstStart')}</Text>
          <Text style={styles.title}>{t('mobilePreparation.eliseIsGettingReady')}</Text>
          <Text style={styles.text}>{t('mobilePreparation.theBoxIsInstallingIts')}</Text>
        </View>

        <View style={styles.card}>
          <Text style={[styles.message, status?.error && styles.messageError]}>{message}</Text>
          <View style={styles.meter}>
            <View style={styles.track}>
              <Animated.View
                style={[
                  styles.fill,
                  status?.error && styles.fillError,
                  {
                    width: progress.interpolate({
                      inputRange: [0, 100],
                      outputRange: ['2%', '100%'],
                      extrapolate: 'clamp',
                    }),
                  },
                ]}
              />
            </View>
            <Text style={styles.percent}>{percent} %</Text>
          </View>

          <View style={styles.steps}>
            {(status?.steps ?? []).map((step) => (
              <View key={step.id} style={styles.step}>
                {step.state === 'current' ? (
                  <Animated.View
                    style={[styles.dot, styles.dotCurrent, { transform: [{ rotate }] }]}
                  />
                ) : (
                  <View
                    style={[
                      styles.dot,
                      step.state === 'done' && styles.dotDone,
                      step.state === 'failed' && styles.dotFailed,
                    ]}
                  >
                    {step.state === 'done' && (
                      <Check size={14} strokeWidth={3} color={colors.onDark} />
                    )}
                    {step.state === 'failed' && <Text style={styles.dotMark}>!</Text>}
                  </View>
                )}
                <Text
                  style={[
                    styles.stepLabel,
                    step.state === 'pending' && styles.stepPending,
                    step.state === 'current' && styles.stepLabelStrong,
                    step.state === 'failed' && styles.stepLabelFailed,
                  ]}
                >
                  {t(`mobilePreparation.step.${step.id}`)}
                </Text>
                {step.detail ? <Text style={styles.stepDetail}>{step.detail}</Text> : null}
              </View>
            ))}
          </View>

          {status?.needsGithubAuth && (
            <View style={styles.notice}>
              <KeyRound size={20} strokeWidth={1.8} color={colors.warn} />
              <Text style={styles.noticeText}>
                {t('mobilePreparation.theEliseRepositoryIsPrivate', {
                  value: status.address ?? 'elise.local',
                })}
              </Text>
            </View>
          )}
        </View>

        <View style={styles.footer}>
          <Text style={styles.footerText}>
            {[status?.address, status?.ipAddress, status?.version].filter(Boolean).join(' · ') ||
              url}
          </Text>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.ground },
  content: { paddingHorizontal: 20, paddingBottom: 30, gap: 24 },
  nav: {
    height: 56,
    marginHorizontal: -8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  iconButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  iconSpacer: { width: 44 },
  navCaption: { flexShrink: 1, color: colors.ink, fontSize: 16, fontWeight: '600' },
  hero: { gap: 10 },
  logo: { width: 60, height: 60, marginBottom: 8 },
  eyebrow: { color: colors.ink3, fontSize: 15, lineHeight: 20 },
  title: { color: colors.ink, fontSize: 28, lineHeight: 34, fontWeight: '600' },
  text: { color: colors.ink2, fontSize: 16, lineHeight: 24 },
  card: { padding: 18, borderRadius: radius.card, backgroundColor: colors.surface, gap: 14 },
  message: { color: colors.ink, fontSize: 17, lineHeight: 24, fontWeight: '600' },
  messageError: { color: colors.alert },
  meter: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  track: {
    flex: 1,
    height: 8,
    borderRadius: radius.pill,
    backgroundColor: colors.fill2,
    overflow: 'hidden',
  },
  fill: { height: '100%', borderRadius: radius.pill, backgroundColor: colors.navy },
  fillError: { backgroundColor: colors.alert },
  percent: {
    color: colors.ink,
    fontSize: 16,
    fontWeight: '600',
    minWidth: 44,
    textAlign: 'right',
    fontVariant: ['tabular-nums'],
  },
  steps: { gap: 2 },
  step: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 12 },
  dot: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 2,
    borderColor: colors.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dotCurrent: { borderColor: colors.navy, borderTopColor: 'transparent' },
  dotDone: { backgroundColor: colors.okMid, borderColor: colors.okMid },
  dotFailed: { backgroundColor: colors.alert, borderColor: colors.alert },
  dotMark: { color: colors.onDark, fontWeight: '600', fontSize: 14 },
  stepLabel: { flex: 1, color: colors.ink2, fontSize: 16, lineHeight: 22 },
  stepPending: { color: colors.ink3 },
  stepLabelStrong: { color: colors.ink, fontWeight: '600' },
  stepLabelFailed: { color: colors.alert, fontWeight: '600' },
  stepDetail: { color: colors.ink3, fontSize: 14, fontVariant: ['tabular-nums'] },
  notice: {
    flexDirection: 'row',
    gap: 12,
    padding: 14,
    borderRadius: radius.control,
    backgroundColor: colors.warnSoft,
  },
  noticeText: { flex: 1, color: colors.ink, fontSize: 15, lineHeight: 22 },
  footer: { alignItems: 'center' },
  footerText: { color: colors.ink3, fontSize: 14, lineHeight: 20, textAlign: 'center' },
});
