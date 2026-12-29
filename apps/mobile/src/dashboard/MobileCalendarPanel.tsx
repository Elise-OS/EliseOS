import { useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Alert,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { calendarCreateSchema, type CalendarRecurrence } from '@elise/contracts';
import { mobileApi } from '../api';
import type { SavedServer } from '../discovery/types';
import { dateLocale } from '../locale';
import { MobileDateTimePicker } from '../MobileDateTimePicker';
import { t } from '../i18n';
import { recurrenceEnd } from './calendar-recurrence';
import { useTabBarPadding } from './tabBarSpace';
import { colors } from '../theme';
import { Text, TextInput } from '../ui/Text';

type PickerTarget = 'start' | 'end';
type PickerMode = 'date' | 'time';
type ActivePicker = { target: PickerTarget; mode: PickerMode } | null;

function nextHalfHour() {
  const start = new Date();
  start.setSeconds(0, 0);
  start.setMinutes(Math.ceil((start.getMinutes() + 1) / 30) * 30);
  return start;
}

export function MobileCalendarPanel({
  server,
  token,
  onBack,
}: {
  server: SavedServer;
  token: string;
  onBack: () => void;
}) {
  const tabBarPadding = useTabBarPadding(40);
  const client = useQueryClient();
  const queryKey = ['elise', server.id, 'calendar'];
  const calendar = useQuery({
    queryKey,
    queryFn: () => mobileApi.calendar(server, token),
    refetchInterval: 30000,
  });
  const [formOpen, setFormOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [startsAt, setStartsAt] = useState(() => nextHalfHour());
  const [endsAt, setEndsAt] = useState<Date | null>(null);
  const [activePicker, setActivePicker] = useState<ActivePicker>(null);
  const [pickerDraft, setPickerDraft] = useState(() => nextHalfHour());
  const [recurrence, setRecurrence] = useState<CalendarRecurrence>('NONE');
  const [recurrenceCount, setRecurrenceCount] = useState('7');
  const [error, setError] = useState('');
  const pickerValue = (target: PickerTarget) =>
    target === 'start' ? startsAt : (endsAt ?? new Date(startsAt.getTime() + 60 * 60 * 1000));
  const applyPickerValue = (target: PickerTarget, mode: PickerMode, selected: Date) => {
    const next = new Date(pickerValue(target));
    if (mode === 'date') {
      next.setFullYear(selected.getFullYear(), selected.getMonth(), selected.getDate());
    } else {
      next.setHours(selected.getHours(), selected.getMinutes(), 0, 0);
    }
    if (target === 'start') {
      setStartsAt(next);
      if (endsAt && endsAt <= next) setEndsAt(new Date(next.getTime() + 60 * 60 * 1000));
      setError('');
    } else {
      setEndsAt(next);
      setError(next <= startsAt ? t('mobileCalendarPanel.theEndMustBeAfter') : '');
    }
  };
  const openPicker = (target: PickerTarget, mode: PickerMode) => {
    const value = pickerValue(target);
    const onChange = (_event: unknown, selected?: Date) => {
      if (selected) applyPickerValue(target, mode, selected);
    };
    if (Platform.OS === 'android') {
      if (mode === 'date') {
        DateTimePickerAndroid.open({
          value,
          mode,
          display: 'calendar',
          ...(target === 'end' ? { minimumDate: startsAt } : {}),
          onChange,
        });
      } else {
        DateTimePickerAndroid.open({ value, mode, display: 'clock', is24Hour: true, onChange });
      }
      return;
    }
    setPickerDraft(value);
    setActivePicker({ target, mode });
  };
  const toggleForm = () => {
    if (formOpen) {
      setFormOpen(false);
      return;
    }
    setTitle('');
    setStartsAt(nextHalfHour());
    setEndsAt(null);
    setError('');
    setFormOpen(true);
  };
  const create = useMutation({
    mutationFn: () => {
      const until =
        recurrence === 'NONE' ? null : recurrenceEnd(startsAt, recurrence, Number(recurrenceCount));
      if (
        Number.isNaN(startsAt.getTime()) ||
        (endsAt && endsAt <= startsAt) ||
        (recurrence !== 'NONE' && !until)
      )
        throw new Error('Invalid calendar input');
      const input = {
        type: 'APPOINTMENT' as const,
        startsAt: startsAt.toISOString(),
        endsAt: endsAt?.toISOString() ?? null,
        notes: null,
        recurrence,
        recurrenceUntil: until?.toISOString() ?? null,
        title: title.trim(),
        location: null,
      };
      const parsed = calendarCreateSchema.parse(input);
      return mobileApi.createCalendar(server, token, parsed);
    },
    onSuccess: async () => {
      setFormOpen(false);
      setTitle('');
      setStartsAt(nextHalfHour());
      setEndsAt(null);
      setRecurrenceCount('7');
      setError('');
      await client.invalidateQueries({ queryKey });
      await client.invalidateQueries({ queryKey: ['elise', server.id, 'schedule'] });
    },
    onError: () => setError(t('mobileCalendarPanel.checkTheAppointmentAndIts')),
  });
  const remove = useMutation({
    mutationFn: ({ id, scope }: { id: string; scope: 'ONE' | 'SERIES' }) =>
      mobileApi.deleteCalendar(server, token, id, scope),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey });
      await client.invalidateQueries({ queryKey: ['elise', server.id, 'schedule'] });
    },
    onError: () => Alert.alert(t('mobileCalendarPanel.couldNotDelete')),
  });
  const events = calendar.data?.items ?? [];
  const format = (value: string) =>
    new Date(value).toLocaleString(dateLocale(), {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone: calendar.data?.timezone,
    });
  const confirmRemoval = (event: (typeof events)[number]) =>
    Alert.alert(
      t('mobileCalendarPanel.deleteThisAppointment'),
      `${event.title}\n${format(event.startsAt)}`,
      [
        { text: t('mobileCalendarPanel.cancel'), style: 'cancel' },
        ...(event.seriesId
          ? [
              {
                text: t('mobileCalendarPanel.deleteAllRepeats'),
                style: 'destructive' as const,
                onPress: () => remove.mutate({ id: event.id, scope: 'SERIES' }),
              },
            ]
          : []),
        {
          text: event.seriesId
            ? t('mobileCalendarPanel.deleteOnlyThisDate')
            : t('mobileCalendarPanel.delete'),
          style: 'destructive',
          onPress: () => remove.mutate({ id: event.id, scope: 'ONE' }),
        },
      ],
    );
  const formatPickerDate = (value: Date) =>
    value.toLocaleDateString(dateLocale(), { day: 'numeric', month: 'short', year: 'numeric' });
  const formatPickerTime = (value: Date) =>
    value.toLocaleTimeString(dateLocale(), { hour: '2-digit', minute: '2-digit' });
  const confirmPicker = () => {
    if (activePicker) applyPickerValue(activePicker.target, activePicker.mode, pickerDraft);
    setActivePicker(null);
  };
  return (
    <ScrollView
      contentContainerStyle={[s.page, tabBarPadding]}
      refreshControl={
        <RefreshControl
          refreshing={calendar.isRefetching}
          onRefresh={() => void calendar.refetch()}
        />
      }
    >
      <View style={s.header}>
        <Pressable onPress={onBack} accessibilityRole="button">
          <Ionicons name="arrow-back" size={24} color={colors.blue} />
        </Pressable>
        <View style={{ flex: 1 }}>
          <Text style={s.eyebrow}>{t('mobileCalendarPanel.notebook')}</Text>
          <Text accessibilityRole="header" style={s.title}>
            {t('mobileCalendarPanel.sharedCalendar')}
          </Text>
        </View>
        {calendar.data?.canWrite && (
          <Pressable style={s.add} onPress={toggleForm}>
            <Ionicons name="add" size={20} color={colors.onDark} />
            <Text style={s.addText}>{t('mobileCalendarPanel.add')}</Text>
          </Pressable>
        )}
      </View>
      {formOpen && calendar.data?.canWrite && (
        <View style={s.form}>
          <Field
            label={t('mobileCalendarPanel.appointment')}
            value={title}
            onChangeText={setTitle}
          />
          <View style={s.dateTimeGroup}>
            <Text style={s.label}>{t('mobileCalendarPanel.start')}</Text>
            <View style={s.dateTimeRow}>
              <PickerButton
                label="Date"
                value={formatPickerDate(startsAt)}
                icon="calendar-outline"
                onPress={() => openPicker('start', 'date')}
              />
              <PickerButton
                label={t('mobileCalendarPanel.time')}
                value={formatPickerTime(startsAt)}
                icon="time-outline"
                onPress={() => openPicker('start', 'time')}
              />
            </View>
          </View>
          <View style={s.dateTimeGroup}>
            <View style={s.endHeading}>
              <Text style={s.label}>{t('mobileCalendarPanel.endOptional')}</Text>
              {endsAt && (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t('mobileCalendarPanel.removeTheEndTime')}
                  onPress={() => setEndsAt(null)}
                  style={s.clearEnd}
                >
                  <Ionicons name="close-circle-outline" size={18} color={colors.ink3} />
                  <Text style={s.clearEndText}>{t('mobileCalendarPanel.remove')}</Text>
                </Pressable>
              )}
            </View>
            {endsAt ? (
              <View style={s.dateTimeRow}>
                <PickerButton
                  label="Date"
                  value={formatPickerDate(endsAt)}
                  icon="calendar-outline"
                  onPress={() => openPicker('end', 'date')}
                />
                <PickerButton
                  label={t('mobileCalendarPanel.time')}
                  value={formatPickerTime(endsAt)}
                  icon="time-outline"
                  onPress={() => openPicker('end', 'time')}
                />
              </View>
            ) : (
              <Pressable
                accessibilityRole="button"
                onPress={() => setEndsAt(new Date(startsAt.getTime() + 60 * 60 * 1000))}
                style={s.addEnd}
              >
                <Ionicons name="add-circle-outline" size={19} color={colors.blue} />
                <Text style={s.addEndText}>{t('mobileCalendarPanel.addAnEndTime')}</Text>
              </Pressable>
            )}
          </View>
          <View style={s.choices}>
            <Choice
              label={t('mobileCalendarPanel.noRepeat')}
              active={recurrence === 'NONE'}
              onPress={() => setRecurrence('NONE')}
            />
            <Choice
              label={t('mobileCalendarPanel.everyDay')}
              active={recurrence === 'DAILY'}
              onPress={() => setRecurrence('DAILY')}
            />
            <Choice
              label={t('mobileCalendarPanel.everyWeek')}
              active={recurrence === 'WEEKLY'}
              onPress={() => setRecurrence('WEEKLY')}
            />
            <Choice
              label={t('mobileCalendarPanel.everyMonth')}
              active={recurrence === 'MONTHLY'}
              onPress={() => setRecurrence('MONTHLY')}
            />
          </View>
          {recurrence !== 'NONE' && (
            <Field
              label={
                recurrence === 'DAILY'
                  ? t('mobileCalendarPanel.forDays')
                  : t('mobileCalendarPanel.numberOfRepeats')
              }
              value={recurrenceCount}
              onChangeText={setRecurrenceCount}
              placeholder="7"
            />
          )}
          {error ? <Text style={s.error}>{error}</Text> : null}
          <Pressable
            style={[s.save, create.isPending && s.disabled]}
            onPress={() => create.mutate()}
            disabled={create.isPending}
          >
            <Text style={s.saveText}>{create.isPending ? '…' : t('mobileCalendarPanel.save')}</Text>
          </Pressable>
        </View>
      )}
      <Modal
        transparent
        animationType="slide"
        visible={Boolean(activePicker)}
        onRequestClose={() => setActivePicker(null)}
      >
        <View style={s.pickerOverlay}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('mobileCalendarPanel.closeThePicker')}
            onPress={() => setActivePicker(null)}
            style={StyleSheet.absoluteFill}
          />
          <View style={s.pickerSheet}>
            <View style={s.pickerHeader}>
              <Pressable onPress={() => setActivePicker(null)} style={s.pickerHeaderButton}>
                <Text style={s.pickerCancel}>{t('mobileCalendarPanel.cancel')}</Text>
              </Pressable>
              <Text style={s.pickerTitle}>
                {activePicker?.mode === 'date'
                  ? t('mobileCalendarPanel.chooseTheDate')
                  : t('mobileCalendarPanel.chooseTheTime')}
              </Text>
              <Pressable onPress={confirmPicker} style={s.pickerHeaderButton}>
                <Text style={s.pickerConfirm}>{t('mobileCalendarPanel.confirm')}</Text>
              </Pressable>
            </View>
            {activePicker && (
              <MobileDateTimePicker
                value={pickerDraft}
                mode={activePicker.mode}
                is24Hour
                locale={dateLocale()}
                themeVariant="light"
                minuteInterval={5}
                minimumDate={
                  activePicker.target === 'end' && activePicker.mode === 'date'
                    ? startsAt
                    : undefined
                }
                onChange={(_event, selected) => {
                  if (selected) setPickerDraft(selected);
                }}
                style={s.picker}
              />
            )}
          </View>
        </View>
      </Modal>
      {calendar.isPending && <Text style={s.muted}>{t('mobileCalendarPanel.loading')}</Text>}
      {!events.length && !calendar.isPending && (
        <View style={s.empty}>
          <Ionicons name="calendar-outline" size={42} color={colors.ink4} />
          <Text style={s.emptyTitle}>{t('mobileCalendarPanel.noAppointmentsPlanned')}</Text>
          <Text style={s.muted}>{t('mobileCalendarPanel.addAnAppointmentForThe')}</Text>
        </View>
      )}
      {events.map((event) => (
        <View style={s.card} key={event.id}>
          <View style={s.icon}>
            <Ionicons name="calendar-outline" size={22} color={colors.blue} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={s.cardTitle}>{event.title}</Text>
            <Text style={s.muted}>{format(event.startsAt)}</Text>
          </View>
          {calendar.data?.canWrite && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${t('mobileCalendarPanel.delete')} : ${event.title}`}
              hitSlop={12}
              onPress={() => confirmRemoval(event)}
            >
              <Ionicons name="trash-outline" size={20} color={colors.alert} />
            </Pressable>
          )}
        </View>
      ))}
    </ScrollView>
  );
}
function Field({
  label,
  multiline,
  ...props
}: {
  label: string;
  multiline?: boolean;
  value: string;
  onChangeText: (value: string) => void;
  placeholder?: string;
}) {
  return (
    <View>
      <Text style={s.label}>{label}</Text>
      <TextInput
        {...props}
        multiline={multiline}
        style={[s.input, multiline && s.textarea]}
        placeholderTextColor={colors.ink4}
      />
    </View>
  );
}
function PickerButton({
  label,
  value,
  icon,
  onPress,
}: {
  label: string;
  value: string;
  icon: React.ComponentProps<typeof Ionicons>['name'];
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${label} : ${value}`}
      onPress={onPress}
      style={s.dateTimeButton}
    >
      <View style={s.dateTimeButtonCopy}>
        <Text style={s.dateTimeButtonLabel}>{label}</Text>
        <Text style={s.dateTimeButtonValue} numberOfLines={1} adjustsFontSizeToFit>
          {value}
        </Text>
      </View>
      <Ionicons name={icon} size={19} color={colors.blue} />
    </Pressable>
  );
}
function Choice({
  label,
  active,
  onPress,
}: {
  label: string;
  active: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable onPress={onPress} style={[s.choice, active && s.choiceActive]}>
      <Text style={[s.choiceText, active && s.choiceTextActive]}>{label}</Text>
    </Pressable>
  );
}
const s = StyleSheet.create({
  page: { padding: 18, gap: 12, paddingBottom: 40 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingBottom: 8 },
  eyebrow: { color: colors.ink3, fontSize: 14, fontWeight: '600' },
  title: { color: colors.ink, fontSize: 30, fontWeight: '600' },
  add: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    backgroundColor: colors.blue,
  },
  addText: { color: colors.onDark, fontWeight: '600' },
  form: { gap: 12, borderRadius: 16, padding: 15, backgroundColor: colors.fill },
  dateTimeGroup: { gap: 6 },
  dateTimeRow: { flexDirection: 'row', gap: 8 },
  dateTimeButton: {
    minWidth: 0,
    minHeight: 66,
    flex: 1,
    paddingHorizontal: 11,
    paddingVertical: 9,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 7,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 12,
    backgroundColor: colors.surface,
  },
  dateTimeButtonCopy: { minWidth: 0, flex: 1, gap: 3 },
  dateTimeButtonLabel: {
    color: colors.ink3,
    fontSize: 13,
    fontWeight: '600',
  },
  dateTimeButtonValue: { color: colors.blue, fontSize: 16, fontWeight: '600', flexShrink: 1 },
  endHeading: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  clearEnd: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingVertical: 4 },
  clearEndText: { color: colors.ink3, fontSize: 15, fontWeight: '600' },
  addEnd: {
    minHeight: 48,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: colors.lineStrong,
    borderRadius: 12,
    backgroundColor: colors.surface,
  },
  addEndText: { color: colors.blue, fontSize: 16, fontWeight: '600' },
  choices: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  choice: {
    minWidth: 112,
    flexGrow: 1,
    flexBasis: '45%',
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 9,
    padding: 10,
    alignItems: 'center',
    backgroundColor: colors.surface,
  },
  choiceActive: { backgroundColor: colors.blueSoft, borderColor: colors.lineStrong },
  choiceText: { color: colors.ink3, fontSize: 15 },
  choiceTextActive: { color: colors.blue, fontWeight: '600' },
  label: { color: colors.ink3, fontSize: 15, fontWeight: '600', marginBottom: 5 },
  input: {
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 9,
    padding: 10,
    backgroundColor: colors.surface,
    color: colors.blue,
  },
  textarea: { minHeight: 70, textAlignVertical: 'top' },
  save: { alignItems: 'center', borderRadius: 10, padding: 12, backgroundColor: colors.blue },
  disabled: { opacity: 0.6 },
  saveText: { color: colors.onDark, fontWeight: '600' },
  error: { color: colors.alert },
  pickerOverlay: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(12, 28, 45, 0.42)' },
  pickerSheet: {
    paddingTop: 14,
    paddingHorizontal: 18,
    paddingBottom: 30,
    gap: 8,
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    backgroundColor: colors.surface,
  },
  pickerHeader: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 4 },
  pickerHeaderButton: {
    minWidth: 64,
    minHeight: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pickerCancel: { color: colors.ink3, fontSize: 17, fontWeight: '600' },
  pickerTitle: {
    minWidth: 0,
    flex: 1,
    color: colors.blue,
    fontSize: 17,
    fontWeight: '600',
    textAlign: 'center',
  },
  pickerConfirm: { color: colors.blue, fontSize: 17, fontWeight: '600' },
  picker: { width: '100%' },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 15,
    padding: 14,
    backgroundColor: colors.surface,
  },
  icon: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.blueSoft,
  },
  cardTitle: { color: colors.blue, fontSize: 19, fontWeight: '600' },
  muted: { color: colors.ink3, fontSize: 16 },
  note: { color: colors.ink3, marginTop: 4 },
  empty: { alignItems: 'center', paddingVertical: 70, gap: 8 },
  emptyTitle: { color: colors.blue, fontSize: 20, fontWeight: '600' },
});
