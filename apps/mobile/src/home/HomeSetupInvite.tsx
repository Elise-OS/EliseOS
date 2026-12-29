import { ChevronRight, House } from 'lucide-react-native';
import { Pressable, StyleSheet, View } from 'react-native';
import { t } from '../i18n';
import { PrimaryButton } from '../sensors/ui';
import { colors, radius } from '../theme';
import { Text } from '../ui/Text';

/** The Home tab before its rooms are known: what is asked, and one button to begin. */
export function HomeSetupInvite({
  resume,
  onStart,
}: {
  /** Some rooms are already there: the setup goes on where it stopped. */
  resume: boolean;
  /** Absent for a person who may not set up the home. */
  onStart?: (() => void) | undefined;
}) {
  return (
    <View style={styles.card}>
      <House size={30} strokeWidth={1.6} color={colors.ink2} />
      <View style={styles.copy}>
        <Text accessibilityRole="header" style={styles.title}>
          {t('homeConfig.invite.title')}
        </Text>
        <Text style={styles.text}>
          {onStart ? t('homeConfig.invite.text') : t('homeConfig.invite.locked')}
        </Text>
      </View>
      {onStart ? (
        <PrimaryButton
          label={resume ? t('homeConfig.invite.resume') : t('homeConfig.invite.action')}
          onPress={onStart}
        />
      ) : null}
    </View>
  );
}

/** The same invitation in one line, above the first page. */
export function HomeSetupBanner({ onStart }: { onStart: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onStart}
      style={({ pressed }) => [styles.banner, pressed && styles.pressed]}
    >
      <House size={22} strokeWidth={1.8} color={colors.ink2} />
      <View style={styles.bannerCopy}>
        <Text style={styles.bannerTitle}>{t('homeConfig.invite.title')}</Text>
        <Text style={styles.bannerText}>{t('homeConfig.invite.text')}</Text>
      </View>
      <ChevronRight size={18} color={colors.ink4} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { gap: 20, padding: 22, borderRadius: radius.card, backgroundColor: colors.surface },
  copy: { gap: 8 },
  title: { color: colors.ink, fontSize: 24, lineHeight: 30, fontWeight: '600' },
  text: { color: colors.ink2, fontSize: 16, lineHeight: 24 },
  banner: {
    minHeight: 68,
    marginHorizontal: 20,
    marginTop: 12,
    paddingHorizontal: 16,
    paddingVertical: 13,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    borderRadius: radius.card,
    backgroundColor: colors.surface,
  },
  pressed: { backgroundColor: colors.fill },
  bannerCopy: { flex: 1, gap: 2 },
  bannerTitle: { color: colors.ink, fontSize: 16, lineHeight: 22, fontWeight: '600' },
  bannerText: { color: colors.ink3, fontSize: 14, lineHeight: 20 },
});
