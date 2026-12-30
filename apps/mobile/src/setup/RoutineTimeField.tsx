import { Minus, Plus } from 'lucide-react-native';
import { Pressable, StyleSheet, View } from 'react-native';
import { clockToDate, dateToClock, shiftClock } from './clock';
import type { Locale } from './MobileSetup';
import { colors, radius } from '../theme';
import { t } from '../i18n';
import { useDateTimePicker } from '../ui/date-time';
import { Text } from '../ui/Text';

const STEP_MINUTES = 15;

/**
 * A time of day chosen with the native picker or quarter-hour steps: the value can only
 * ever be a valid "HH:MM", which the installation contract requires.
 */
export function RoutineTimeField({
  label,
  value,
  disabled,
  onChange,
}: {
  label: string;
  value: string;
  disabled?: boolean;
  locale: Locale;
  onChange: (value: string) => void;
}) {
  const picker = useDateTimePicker();

  const open = () =>
    picker.ask({
      value: clockToDate(value),
      mode: 'time',
      title: label,
      onPick: (picked) => onChange(dateToClock(picked)),
    });

  return (
    <View style={[styles.row, disabled && styles.disabled]}>
      <Text style={styles.label}>{label}</Text>
      <View style={styles.controls}>
        <Pressable
          style={styles.step}
          disabled={disabled}
          onPress={() => onChange(shiftClock(value, -STEP_MINUTES))}
          accessibilityRole="button"
          accessibilityLabel={t('routineTimeField.n15MinutesEarlier', { label })}
          hitSlop={6}
        >
          <Minus size={20} strokeWidth={2} color={colors.blue} />
        </Pressable>
        <Pressable
          style={styles.time}
          disabled={disabled}
          onPress={open}
          accessibilityRole="button"
          accessibilityLabel={t('routineTimeField.change', { label, value })}
        >
          <Text style={styles.timeText}>{value}</Text>
        </Pressable>
        <Pressable
          style={styles.step}
          disabled={disabled}
          onPress={() => onChange(shiftClock(value, STEP_MINUTES))}
          accessibilityRole="button"
          accessibilityLabel={t('routineTimeField.n15MinutesLater', { label })}
          hitSlop={6}
        >
          <Plus size={20} strokeWidth={2} color={colors.blue} />
        </Pressable>
      </View>

      {picker.sheet}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  disabled: { opacity: 0.45 },
  label: { flex: 1, color: colors.ink2, fontSize: 16 },
  controls: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: radius.control,
    borderWidth: 1,
    borderColor: colors.lineStrong,
    backgroundColor: colors.surface,
  },
  step: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  time: { minWidth: 72, height: 44, alignItems: 'center', justifyContent: 'center' },
  timeText: {
    color: colors.ink,
    fontSize: 17,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
});
