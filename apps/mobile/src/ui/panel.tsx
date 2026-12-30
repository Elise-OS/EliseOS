import { ChevronLeft, ChevronRight, X, type LucideIcon } from 'lucide-react-native';
import type { ReactNode } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { t } from '../i18n';
import { colors, radius } from '../theme';
import { Text } from './Text';

/** What a colour says: all is well, to watch, act now. Nothing is coloured for decoration. */
export type Tone = 'neutral' | 'ok' | 'warn' | 'alert';

const TONES: Record<Tone, { dot: string; text: string }> = {
  neutral: { dot: colors.ink4, text: colors.ink2 },
  ok: { dot: colors.okMid, text: colors.ok },
  warn: { dot: colors.amber, text: colors.warn },
  alert: { dot: colors.alert, text: colors.alert },
};
export const toneColor = (tone: Tone) => TONES[tone].text;

/** The top of a page: its name, one line about it, and its small actions. */
export function PageTitle({
  title,
  over,
  detail,
  onBack,
  backLabel,
  actions,
}: {
  title: string;
  /** A short line above the title, such as the date. */
  over?: string | undefined;
  detail?: string | undefined;
  onBack?: (() => void) | undefined;
  backLabel?: string | undefined;
  actions?: ReactNode;
}) {
  return (
    <View style={styles.page}>
      {onBack ? <BackLink label={backLabel ?? t('app.back')} onPress={onBack} /> : null}
      <View style={styles.pageHead}>
        <View style={styles.pageCopy}>
          {over ? <Text style={styles.over}>{over}</Text> : null}
          <Text accessibilityRole="header" style={styles.pageTitle}>
            {title}
          </Text>
        </View>
        {actions ? <View style={styles.pageActions}>{actions}</View> : null}
      </View>
      {detail ? <Text style={styles.pageDetail}>{detail}</Text> : null}
    </View>
  );
}

export function BackLink({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [styles.back, pressed && styles.dimmed]}
    >
      <ChevronLeft size={22} strokeWidth={2} color={colors.blue} />
      <Text style={styles.link}>{label}</Text>
    </Pressable>
  );
}

/** A round button with only an icon. `mark` puts a small dot on it. */
export function IconButton({
  icon: Icon,
  label,
  hint,
  onPress,
  mark,
  disabled = false,
  plain = false,
  filled = false,
}: {
  icon: LucideIcon;
  label: string;
  hint?: string | undefined;
  onPress: () => void;
  mark?: Tone | undefined;
  disabled?: boolean;
  plain?: boolean;
  /** A pale disc, for a button that sits on a white card and must look like one. */
  filled?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={hint}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.iconButton,
        !plain && styles.iconButtonSurface,
        filled && styles.iconButtonFilled,
        (pressed || disabled) && styles.dimmed,
      ]}
    >
      <Icon size={22} strokeWidth={1.8} color={colors.ink} />
      {mark ? <View style={[styles.mark, { backgroundColor: TONES[mark].dot }]} /> : null}
    </Pressable>
  );
}

/** One white sheet on the ground. `rows` when it ends with rows, which bring their own space. */
export function Card({
  children,
  rows = false,
  style,
}: {
  children: ReactNode;
  rows?: boolean;
  style?: StyleProp<ViewStyle> | undefined;
}) {
  return <View style={[styles.card, rows && styles.cardRows, style]}>{children}</View>;
}

export function CardTitle({
  title,
  detail,
  action,
}: {
  title: string;
  detail?: string | undefined;
  action?: ReactNode;
}) {
  return (
    <View style={styles.cardHead}>
      <View style={styles.cardCopy}>
        <Text accessibilityRole="header" style={styles.cardTitle}>
          {title}
        </Text>
        {detail ? <Text style={styles.detail}>{detail}</Text> : null}
      </View>
      {action}
    </View>
  );
}

/** A small action written in words. */
export function TextAction({
  label,
  onPress,
  accessibilityLabel,
  danger = false,
  disabled = false,
}: {
  label: string;
  onPress: () => void;
  accessibilityLabel?: string | undefined;
  danger?: boolean;
  disabled?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      hitSlop={{ top: 6, bottom: 6, left: 8, right: 8 }}
      onPress={onPress}
      style={({ pressed }) => [styles.textAction, (pressed || disabled) && styles.dimmed]}
    >
      <Text style={[styles.link, danger && styles.danger]}>{label}</Text>
    </Pressable>
  );
}

/** One line of a card: an icon, what it is, what to know about it. */
export function Row({
  icon: Icon,
  title,
  detail,
  detailTone = 'neutral',
  trailing,
  onPress,
  first = false,
  danger = false,
  disabled = false,
  accessibilityLabel,
  children,
}: {
  icon?: LucideIcon | undefined;
  title: string;
  detail?: string | undefined;
  detailTone?: Tone;
  /** Replaces the chevron of a row that opens something; `null` leaves nothing. */
  trailing?: ReactNode;
  onPress?: (() => void) | undefined;
  /** The first row of a card has no line above it. */
  first?: boolean;
  danger?: boolean;
  disabled?: boolean;
  accessibilityLabel?: string | undefined;
  /** More under the two lines of text. */
  children?: ReactNode;
}) {
  const content = (
    <>
      {Icon ? (
        <Icon size={22} strokeWidth={1.8} color={danger ? colors.alert : colors.ink2} />
      ) : null}
      <View style={styles.rowCopy}>
        <Text style={[styles.rowTitle, danger && styles.danger]}>{title}</Text>
        {detail ? (
          <Text
            style={[styles.detail, detailTone !== 'neutral' && { color: TONES[detailTone].text }]}
          >
            {detail}
          </Text>
        ) : null}
        {children}
      </View>
      {trailing !== undefined ? (
        trailing
      ) : onPress ? (
        <ChevronRight size={18} color={colors.ink4} />
      ) : null}
    </>
  );
  const row = [
    styles.row,
    !first && styles.rowLine,
    Boolean(children) && !onPress && styles.rowTall,
  ];
  if (!onPress) return <View style={row}>{content}</View>;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? [title, detail].filter(Boolean).join('. ')}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [...row, (pressed || disabled) && styles.dimmed]}
    >
      {content}
    </Pressable>
  );
}

/** A state in one or two words, with its dot. */
export function StateText({ label, tone = 'neutral' }: { label: string; tone?: Tone }) {
  return (
    <View style={styles.state}>
      <View style={[styles.dot, { backgroundColor: TONES[tone].dot }]} />
      <Text style={[styles.stateText, { color: TONES[tone].text }]}>{label}</Text>
    </View>
  );
}

/** A browser colours the thumb of a switch that is on, unless told otherwise. */
const WEB_THUMB = Platform.OS === 'web' ? { activeThumbColor: colors.surface } : null;

/** On or off. The words beside it say what; `label` repeats them for a screen reader. */
export function Toggle({
  label,
  value,
  onChange,
  disabled = false,
}: {
  label: string;
  value: boolean;
  onChange: (value: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <Switch
      accessibilityLabel={label}
      value={value}
      disabled={disabled}
      onValueChange={onChange}
      trackColor={{ false: colors.lineStrong, true: colors.navy }}
      thumbColor={colors.surface}
      ios_backgroundColor={colors.lineStrong}
      {...WEB_THUMB}
    />
  );
}

/** Nothing to show yet, said in one or two lines. */
export function EmptyText({
  title,
  detail,
  action,
}: {
  title: string;
  detail?: string | undefined;
  action?: ReactNode;
}) {
  return (
    <View style={styles.empty}>
      <Text style={styles.emptyTitle}>{title}</Text>
      {detail ? <Text style={[styles.detail, styles.centered]}>{detail}</Text> : null}
      {action}
    </View>
  );
}

/** Short choices side by side; the chosen one is filled. `scroll` keeps them on one line. */
export function Chips<T extends string>({
  options,
  value,
  onChange,
  label,
  scroll = false,
  disabled = false,
}: {
  options: ReadonlyArray<{ value: T; label: string; icon?: LucideIcon }>;
  value: T;
  onChange: (value: T) => void;
  label: string;
  scroll?: boolean;
  disabled?: boolean;
}) {
  const chips = options.map((option) => {
    const checked = option.value === value;
    const Icon = option.icon;
    return (
      <Pressable
        key={option.value}
        accessibilityRole="radio"
        accessibilityState={{ checked, disabled }}
        accessibilityLabel={option.label}
        disabled={disabled}
        onPress={() => onChange(option.value)}
        style={[styles.chip, checked && styles.chipOn]}
      >
        {Icon ? (
          <Icon size={18} strokeWidth={1.8} color={checked ? colors.onDark : colors.ink2} />
        ) : null}
        <Text
          numberOfLines={scroll ? 1 : undefined}
          style={[styles.chipText, checked && styles.chipTextOn]}
        >
          {option.label}
        </Text>
      </Pressable>
    );
  });
  if (!scroll)
    return (
      <View accessibilityRole="radiogroup" accessibilityLabel={label} style={styles.chips}>
        {chips}
      </View>
    );
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      accessibilityRole="radiogroup"
      accessibilityLabel={label}
      style={styles.chipScroll}
      contentContainerStyle={styles.chipLine}
    >
      {chips}
    </ScrollView>
  );
}

/** A dialog on a phone: it comes from the bottom, with its title and its main action pinned. */
export function BottomSheet({
  visible = true,
  title,
  detail,
  onClose,
  closeLabel,
  footer,
  locked = false,
  children,
}: {
  visible?: boolean;
  title: string;
  detail?: string | undefined;
  onClose: () => void;
  closeLabel?: string | undefined;
  footer?: ReactNode;
  /** While something is being saved, a touch outside does not close it. */
  locked?: boolean;
  children?: ReactNode;
}) {
  const insets = useSafeAreaInsets();
  const close = () => {
    if (!locked) onClose();
  };
  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      statusBarTranslucent
      onRequestClose={close}
    >
      <KeyboardAvoidingView
        style={styles.sheetFrame}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <Pressable
          accessibilityElementsHidden
          importantForAccessibility="no"
          tabIndex={-1}
          style={[StyleSheet.absoluteFill, styles.scrim]}
          onPress={close}
        />
        <View accessibilityViewIsModal style={[styles.sheet, { marginTop: insets.top + 24 }]}>
          <View style={styles.sheetHead}>
            <View style={styles.cardCopy}>
              <Text accessibilityRole="header" style={styles.sheetTitle}>
                {title}
              </Text>
              {detail ? <Text style={styles.sheetDetail}>{detail}</Text> : null}
            </View>
            <IconButton
              plain
              icon={X}
              label={closeLabel ?? t('sensorSetup.close')}
              disabled={locked}
              onPress={close}
            />
          </View>
          <ScrollView
            style={styles.sheetScroll}
            contentContainerStyle={[
              styles.sheetContent,
              !footer && { paddingBottom: insets.bottom + 24 },
            ]}
            keyboardShouldPersistTaps="handled"
          >
            {children}
          </ScrollView>
          {footer ? (
            <View style={[styles.sheetFooter, { paddingBottom: Math.max(insets.bottom, 16) }]}>
              {footer}
            </View>
          ) : null}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  page: { gap: 6 },
  pageHead: { flexDirection: 'row', alignItems: 'flex-end', gap: 12 },
  pageCopy: { flex: 1, gap: 2 },
  over: { color: colors.ink3, fontSize: 15, lineHeight: 21 },
  pageTitle: { color: colors.ink, fontSize: 28, lineHeight: 34, fontWeight: '600' },
  pageDetail: { color: colors.ink3, fontSize: 16, lineHeight: 23 },
  pageActions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  back: {
    minHeight: 44,
    marginLeft: -6,
    paddingRight: 12,
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  iconButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconButtonSurface: { backgroundColor: colors.surface },
  iconButtonFilled: { backgroundColor: colors.fill2 },
  mark: {
    position: 'absolute',
    top: 10,
    right: 11,
    width: 10,
    height: 10,
    borderRadius: 5,
    borderWidth: 2,
    borderColor: colors.surface,
  },
  card: { padding: 18, borderRadius: radius.card, backgroundColor: colors.surface },
  cardRows: { paddingBottom: 6 },
  cardHead: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, marginBottom: 8 },
  cardCopy: { flex: 1, gap: 2 },
  cardTitle: { color: colors.ink, fontSize: 18, lineHeight: 24, fontWeight: '600' },
  detail: { color: colors.ink3, fontSize: 14, lineHeight: 20 },
  textAction: { minHeight: 32, justifyContent: 'center' },
  link: { color: colors.blue, fontSize: 15, lineHeight: 21, fontWeight: '600' },
  danger: { color: colors.alert },
  row: { minHeight: 60, paddingVertical: 12, flexDirection: 'row', alignItems: 'center', gap: 14 },
  rowLine: { borderTopWidth: 1, borderTopColor: colors.line },
  rowTall: { alignItems: 'flex-start' },
  rowCopy: { flex: 1, minWidth: 0, gap: 1 },
  rowTitle: { color: colors.ink, fontSize: 16, lineHeight: 22, fontWeight: '600' },
  dimmed: { opacity: 0.55 },
  state: { flexDirection: 'row', gap: 7 },
  dot: { width: 8, height: 8, marginTop: 6, borderRadius: 4 },
  stateText: { flexShrink: 1, fontSize: 14, lineHeight: 20, fontWeight: '600' },
  empty: { paddingVertical: 20, gap: 4, alignItems: 'center' },
  emptyTitle: {
    color: colors.ink,
    fontSize: 16,
    lineHeight: 22,
    fontWeight: '600',
    textAlign: 'center',
  },
  centered: { textAlign: 'center' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  /* Runs to the edges of the card it is in. */
  chipScroll: { marginHorizontal: -18, flexGrow: 0 },
  chipLine: { paddingHorizontal: 18, gap: 8 },
  chip: {
    minHeight: 44,
    paddingHorizontal: 14,
    borderRadius: radius.control,
    borderWidth: 1,
    borderColor: colors.lineStrong,
    backgroundColor: colors.surface,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  chipOn: { borderColor: colors.navy, backgroundColor: colors.navy },
  chipText: { flexShrink: 1, color: colors.ink2, fontSize: 15, lineHeight: 20, fontWeight: '500' },
  chipTextOn: { color: colors.onDark, fontWeight: '600' },
  sheetFrame: { flex: 1, justifyContent: 'flex-end' },
  scrim: { backgroundColor: colors.scrim },
  sheet: {
    flexShrink: 1,
    maxWidth: 640,
    width: '100%',
    alignSelf: 'center',
    borderTopLeftRadius: radius.sheet,
    borderTopRightRadius: radius.sheet,
    backgroundColor: colors.surface,
    overflow: 'hidden',
  },
  sheetHead: {
    paddingTop: 16,
    paddingLeft: 20,
    paddingRight: 10,
    paddingBottom: 8,
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
  },
  sheetTitle: {
    paddingTop: 8,
    color: colors.ink,
    fontSize: 22,
    lineHeight: 28,
    fontWeight: '600',
  },
  sheetDetail: { color: colors.ink3, fontSize: 15, lineHeight: 21 },
  sheetScroll: { flexGrow: 0, flexShrink: 1 },
  sheetContent: { paddingHorizontal: 20, paddingTop: 8, paddingBottom: 24, gap: 16 },
  sheetFooter: {
    paddingTop: 12,
    paddingHorizontal: 20,
    borderTopWidth: 1,
    borderTopColor: colors.line,
    gap: 10,
  },
});
