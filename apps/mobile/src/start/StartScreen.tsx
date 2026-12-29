import { ChevronLeft } from 'lucide-react-native';
import type { ReactNode, RefObject } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { t } from '../i18n';
import { colors, radius } from '../theme';
import { Text } from '../ui/Text';

/** The frame of every screen before the home opens: a way back, the content, the main action. */
export function StartScreen({
  name,
  onBack,
  backLabel,
  action,
  footer,
  scrollRef,
  children,
}: {
  name?: string;
  onBack?: () => void;
  backLabel?: string;
  /** A second small button, at the end of the header. */
  action?: ReactNode;
  /** Stays at the bottom of the screen. */
  footer?: ReactNode;
  scrollRef?: RefObject<ScrollView | null>;
  children: ReactNode;
}) {
  return (
    <KeyboardAvoidingView
      style={styles.screen}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
    >
      <SafeAreaView style={styles.screen} edges={['top', 'left', 'right']}>
        <View style={styles.header}>
          <View style={styles.side}>
            {onBack ? (
              <HeaderButton label={backLabel ?? t('app.back')} onPress={onBack}>
                <ChevronLeft size={24} color={colors.ink} strokeWidth={1.8} />
              </HeaderButton>
            ) : null}
          </View>
          <Text style={styles.name} numberOfLines={1}>
            {name}
          </Text>
          <View style={styles.side}>{action}</View>
        </View>
        <ScrollView
          ref={scrollRef}
          style={styles.scroll}
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
          showsVerticalScrollIndicator={false}
        >
          {children}
        </ScrollView>
        {footer ? (
          <SafeAreaView style={styles.footer} edges={['bottom']}>
            {footer}
          </SafeAreaView>
        ) : null}
      </SafeAreaView>
    </KeyboardAvoidingView>
  );
}

export function HeaderButton({
  label,
  onPress,
  children,
}: {
  label: string;
  onPress: () => void;
  children: ReactNode;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [styles.button, pressed && styles.pressed]}
    >
      {children}
    </Pressable>
  );
}

export const startStyles = StyleSheet.create({
  title: { color: colors.ink, fontSize: 28, lineHeight: 34, fontWeight: '600' },
  intro: { color: colors.ink2, fontSize: 16, lineHeight: 24, marginTop: 10 },
  section: { color: colors.ink, fontSize: 18, lineHeight: 24, fontWeight: '600' },
  card: { borderRadius: radius.card, backgroundColor: colors.surface, overflow: 'hidden' },
  row: {
    minHeight: 68,
    paddingHorizontal: 18,
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  divided: { borderTopWidth: 1, borderTopColor: colors.line },
  copy: { flex: 1, minWidth: 0, gap: 2 },
  rowTitle: { color: colors.ink, fontSize: 16, lineHeight: 22, fontWeight: '600' },
  rowText: { color: colors.ink3, fontSize: 14, lineHeight: 20 },
});

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.ground },
  header: {
    height: 56,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  side: { width: 44, height: 44 },
  name: { flex: 1, color: colors.ink, fontSize: 16, fontWeight: '600', textAlign: 'center' },
  button: {
    width: 44,
    height: 44,
    borderRadius: radius.control,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: { opacity: 0.6 },
  scroll: { flex: 1 },
  content: { flexGrow: 1, paddingHorizontal: 20, paddingTop: 12, paddingBottom: 36 },
  footer: {
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 12,
    borderTopWidth: 1,
    borderTopColor: colors.line,
    backgroundColor: colors.surface,
  },
});
