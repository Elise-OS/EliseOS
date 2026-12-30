import { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import type { LucideIcon } from 'lucide-react-native';
import { useState } from 'react';
import { Platform, Pressable, StyleSheet } from 'react-native';
import { t } from '../i18n';
import { dateLocale } from '../locale';
import { MobileDateTimePicker } from '../MobileDateTimePicker';
import { PrimaryButton, SecondaryButton } from '../sensors/ui';
import { colors, radius } from '../theme';
import { BottomSheet } from './panel';
import { Text } from './Text';

type Question = {
  value: Date;
  mode: 'date' | 'time';
  title?: string;
  minimumDate?: Date | undefined;
  onPick: (value: Date) => void;
};

/**
 * Asks for a date or a time with the picker of the phone: a dialog of the system on Android, a
 * sheet elsewhere. Place `sheet` in the page and call `ask`.
 */
export function useDateTimePicker() {
  const [question, setQuestion] = useState<Question | null>(null);

  const ask = (next: Question) => {
    if (Platform.OS !== 'android') {
      setQuestion(next);
      return;
    }
    DateTimePickerAndroid.open({
      value: next.value,
      mode: next.mode,
      display: next.mode === 'date' ? 'calendar' : 'clock',
      is24Hour: true,
      ...(next.minimumDate ? { minimumDate: next.minimumDate } : {}),
      onChange: (_event, picked) => {
        if (picked) next.onPick(picked);
      },
    });
  };

  const close = () => setQuestion(null);
  const sheet = (
    <BottomSheet
      visible={Boolean(question)}
      title={
        question?.title ??
        (question?.mode === 'date'
          ? t('mobileScreenTabs.chooseTheDate')
          : t('mobileScreenTabs.chooseTheTime'))
      }
      closeLabel={t('mobileScreenTabs.closeTheDatePicker')}
      onClose={close}
      footer={
        <>
          <PrimaryButton
            label={t('mobileScreenTabs.confirm')}
            onPress={() => {
              question?.onPick(question.value);
              close();
            }}
          />
          <SecondaryButton label={t('mobileScreenTabs.cancel')} onPress={close} />
        </>
      }
    >
      {question ? (
        <MobileDateTimePicker
          value={question.value}
          mode={question.mode}
          is24Hour
          locale={dateLocale()}
          themeVariant="light"
          minuteInterval={5}
          minimumDate={question.minimumDate}
          onChange={(_event, picked) => {
            if (picked) setQuestion((current) => current && { ...current, value: picked });
          }}
          style={styles.picker}
        />
      ) : null}
    </BottomSheet>
  );

  return { ask, sheet };
}

/** A field that opens the date or time picker of the phone. */
export function PickerButton({
  label,
  value,
  icon: Icon,
  wide = false,
  disabled = false,
  onPress,
}: {
  label: string;
  value: string;
  icon: LucideIcon;
  /** For a date, which is longer than a time. */
  wide?: boolean;
  disabled?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${label} : ${value}`}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        wide && styles.wide,
        (pressed || disabled) && styles.dimmed,
      ]}
    >
      <Icon size={20} strokeWidth={1.8} color={colors.ink2} />
      <Text style={styles.value} numberOfLines={1} adjustsFontSizeToFit>
        {value}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  picker: { width: '100%' },
  button: {
    minHeight: 50,
    flexGrow: 1,
    flexBasis: 100,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderColor: colors.lineStrong,
    borderRadius: radius.control,
    backgroundColor: colors.surface,
  },
  wide: { flexBasis: 168 },
  value: { flexShrink: 1, color: colors.ink, fontSize: 16 },
  dimmed: { opacity: 0.55 },
});
