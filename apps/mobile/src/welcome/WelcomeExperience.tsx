import { StatusBar } from 'expo-status-bar';
import { House, LockKeyhole, Smartphone, Tv, type LucideIcon } from 'lucide-react-native';
import { Image, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import eliseLogo from '../../assets/logo-transparent.png';
import type { Locale } from '../setup/MobileSetup';
import { t as i18nT, textBlock } from '../i18n';
import { LanguageMenu } from '../i18n/LanguagePicker';
import { PrimaryButton, SecondaryButton } from '../sensors/ui';
import { colors, radius } from '../theme';
import { Text } from '../ui/Text';

/** The first screen: what Élise does in four points, then find the box or try the demo. */
export function WelcomeExperience({
  locale,
  onLocaleChange,
  onDiscover,
  onDemo,
}: {
  locale: Locale;
  onLocaleChange: (locale: Locale) => void;
  onDiscover: () => void;
  onDemo: () => void;
}) {
  const t = textBlock('welcomeExperience.copy');
  const points: Array<[LucideIcon, { title: string; body: string }]> = [
    [House, t.sensors],
    [Smartphone, t.mobile],
    [Tv, t.tv],
    [LockKeyhole, t.privacy],
  ];

  return (
    <SafeAreaView style={styles.screen} edges={['top', 'left', 'right']}>
      <StatusBar style="dark" />
      <View style={styles.header}>
        <View style={styles.brand}>
          <Image source={eliseLogo} style={styles.logo} resizeMode="contain" />
          <Text style={styles.name}>Élise OS</Text>
        </View>
        <LanguageMenu value={locale} onChange={onLocaleChange} label={t.language} />
      </View>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        <Text style={styles.title}>
          {t.hero.title} <Text style={styles.titleEnd}>{t.hero.italic}</Text>
        </Text>
        <Text style={styles.intro}>{t.hero.body}</Text>
        <View style={styles.card}>
          {points.map(([Icon, { title, body }], index) => (
            <View key={title} style={[styles.point, index > 0 && styles.divided]}>
              <Icon size={24} color={colors.ink2} strokeWidth={1.8} />
              <View style={styles.copy}>
                <Text style={styles.pointTitle}>{title}</Text>
                <Text style={styles.pointText}>{body}</Text>
              </View>
            </View>
          ))}
        </View>
        <Text style={styles.disclaimer}>{t.privacy.disclaimer}</Text>
      </ScrollView>
      <SafeAreaView style={styles.footer} edges={['bottom']}>
        <PrimaryButton label={t.discover} onPress={onDiscover} />
        <SecondaryButton label={i18nT('welcomeExperience.exploreTheDemo')} onPress={onDemo} />
      </SafeAreaView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.ground },
  header: {
    height: 60,
    paddingHorizontal: 20,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  logo: { width: 38, height: 38 },
  name: { color: colors.ink, fontSize: 18, lineHeight: 24, fontWeight: '600' },
  scroll: { flex: 1 },
  content: { paddingHorizontal: 20, paddingTop: 24, paddingBottom: 32 },
  title: { color: colors.ink, fontSize: 38, lineHeight: 44, fontWeight: '600' },
  titleEnd: { color: colors.blue },
  intro: { color: colors.ink2, fontSize: 17, lineHeight: 26, marginTop: 14 },
  card: {
    marginTop: 28,
    paddingHorizontal: 18,
    borderRadius: radius.card,
    backgroundColor: colors.surface,
  },
  point: { flexDirection: 'row', gap: 16, paddingVertical: 18 },
  divided: { borderTopWidth: 1, borderTopColor: colors.line },
  copy: { flex: 1, minWidth: 0, gap: 4 },
  pointTitle: { color: colors.ink, fontSize: 17, lineHeight: 24, fontWeight: '600' },
  pointText: { color: colors.ink2, fontSize: 15, lineHeight: 22 },
  disclaimer: { color: colors.ink3, fontSize: 14, lineHeight: 21, marginTop: 20 },
  footer: {
    gap: 10,
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 12,
    borderTopWidth: 1,
    borderTopColor: colors.line,
    backgroundColor: colors.surface,
  },
});
