import { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { Minus, Plus } from 'lucide-react-native';
import { useState } from 'react';
import { Modal, Platform, Pressable, StyleSheet, View } from 'react-native';
import { MobileDateTimePicker } from '../MobileDateTimePicker';
import { clockToDate, dateToClock, shiftClock } from './clock';
import type { Locale } from './MobileSetup';
import { colors, radius } from '../theme';
import { dateLocale, t } from '../i18n';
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
  const [draft, setDraft] = useState<Date | null>(null);

  const open = () => {
    if (disabled) return;
    if (Platform.OS === 'android') {
      DateTimePickerAndroid.open({
        value: clockToDate(value),
        mode: 'time',
        display: 'clock',
        is24Hour: true,
        onChange: (_event, selected) => {
          if (selected) onChange(dateToClock(selected));
        },
      });
      return;
    }
    setDraft(clockToDate(value));
  };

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

      <Modal
        visible={Boolean(draft)}
        transparent
        animationType="slide"
        onRequestClose={() => setDraft(null)}
      >
        <View style={styles.backdrop}>
          <View style={styles.sheet}>
            <View style={styles.sheetHeader}>
              <Pressable onPress={() => setDraft(null)} hitSlop={8}>
                <Text style={styles.sheetCancel}>{t('routineTimeField.cancel')}</Text>
              </Pressable>
              <Text style={styles.sheetTitle}>{label}</Text>
              <Pressable
                onPress={() => {
                  if (draft) onChange(dateToClock(draft));
                  setDraft(null);
                }}
                hitSlop={8}
              >
                <Text style={styles.sheetConfirm}>{t('routineTimeField.done')}</Text>
              </Pressable>
            </View>
            {draft && (
              <MobileDateTimePicker
                value={draft}
                mode="time"
                is24Hour
                locale={dateLocale()}
                themeVariant="light"
                minuteInterval={5}
                onChange={(_event, selected) => {
                  if (selected) setDraft(selected);
                }}
              />
            )}
          </View>
        </View>
      </Modal>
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
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: colors.scrim },
  sheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: radius.sheet,
    borderTopRightRadius: radius.sheet,
    paddingBottom: 28,
  },
  sheetHeader: {
    minHeight: 60,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
  },
  sheetTitle: { color: colors.ink, fontSize: 17, fontWeight: '600' },
  sheetCancel: { color: colors.ink3, fontSize: 17 },
  sheetConfirm: { color: colors.blue, fontSize: 17, fontWeight: '600' },
});
