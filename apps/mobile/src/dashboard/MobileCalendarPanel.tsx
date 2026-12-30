import { calendarCreateSchema, type CalendarRecurrence } from '@elise/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarDays, Clock, Plus, Trash2, X } from 'lucide-react-native';
import { useState } from 'react';
import { Alert, Pressable, StyleSheet, View } from 'react-native';
import { mobileApi } from '../api';
import type { SavedServer } from '../discovery/types';
import { t } from '../i18n';
import { dateLocale } from '../locale';
import { PrimaryButton, SecondaryButton } from '../sensors/ui';
import { colors } from '../theme';
import { PickerButton, useDateTimePicker } from '../ui/date-time';
import { Field } from '../ui/Field';
import { Card, Chips, EmptyText, IconButton, PageTitle, Row } from '../ui/panel';
import { Text } from '../ui/Text';
import { recurrenceEnd } from './calendar-recurrence';
import { TabScreen } from './TabScreen';

type PickerTarget = 'start' | 'end';
type PickerMode = 'date' | 'time';

function nextHalfHour() {
  const start = new Date();
  start.setSeconds(0, 0);
  start.setMinutes(Math.ceil((start.getMinutes() + 1) / 30) * 30);
  return start;
}

/** The appointments every caregiver sees, soonest first. */
export function MobileCalendarPanel({
  server,
  token,
  onBack,
}: {
  server: SavedServer;
  token: string;
  onBack: () => void;
}) {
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
  const picker = useDateTimePicker();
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
  const openPicker = (target: PickerTarget, mode: PickerMode) =>
    picker.ask({
      value: pickerValue(target),
      mode,
      minimumDate: target === 'end' && mode === 'date' ? startsAt : undefined,
      onPick: (value) => applyPickerValue(target, mode, value),
    });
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
  const canWrite = Boolean(calendar.data?.canWrite);
  const dateTime = (target: PickerTarget, value: Date) => (
    <View style={s.dateTimes}>
      <PickerButton
        label="Date"
        value={formatPickerDate(value)}
        wide
        icon={CalendarDays}
        onPress={() => openPicker(target, 'date')}
      />
      <PickerButton
        label={t('mobileCalendarPanel.time')}
        value={formatPickerTime(value)}
        icon={Clock}
        onPress={() => openPicker(target, 'time')}
      />
    </View>
  );

  return (
    <TabScreen onRefresh={() => calendar.refetch()}>
      <PageTitle
        title={t('mobileCalendarPanel.sharedCalendar')}
        backLabel={t('mobileCalendarPanel.notebook')}
        onBack={onBack}
        actions={
          canWrite ? (
            <IconButton
              icon={formOpen ? X : Plus}
              label={formOpen ? t('mobileCalendarPanel.cancel') : t('mobileCalendarPanel.add')}
              onPress={toggleForm}
            />
          ) : null
        }
      />
      {formOpen && canWrite ? (
        <Card style={s.form}>
          <Field
            label={t('mobileCalendarPanel.appointment')}
            value={title}
            onChangeText={setTitle}
            autoCorrect
          />
          <View style={s.group}>
            <Text style={s.label}>{t('mobileCalendarPanel.start')}</Text>
            {dateTime('start', startsAt)}
          </View>
          <View style={s.group}>
            <View style={s.groupHead}>
              <Text style={[s.label, s.flex]}>{t('mobileCalendarPanel.endOptional')}</Text>
              {endsAt ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t('mobileCalendarPanel.removeTheEndTime')}
                  hitSlop={12}
                  onPress={() => setEndsAt(null)}
                  style={({ pressed }) => pressed && s.dimmed}
                >
                  <Text style={s.link}>{t('mobileCalendarPanel.remove')}</Text>
                </Pressable>
              ) : null}
            </View>
            {endsAt ? (
              dateTime('end', endsAt)
            ) : (
              <SecondaryButton
                label={t('mobileCalendarPanel.addAnEndTime')}
                icon={<Plus size={20} strokeWidth={1.8} color={colors.ink} />}
                onPress={() => setEndsAt(new Date(startsAt.getTime() + 60 * 60 * 1000))}
              />
            )}
          </View>
          <Chips
            label={t('mobileCalendarPanel.numberOfRepeats')}
            value={recurrence}
            onChange={setRecurrence}
            options={[
              { value: 'NONE', label: t('mobileCalendarPanel.noRepeat') },
              { value: 'DAILY', label: t('mobileCalendarPanel.everyDay') },
              { value: 'WEEKLY', label: t('mobileCalendarPanel.everyWeek') },
              { value: 'MONTHLY', label: t('mobileCalendarPanel.everyMonth') },
            ]}
          />
          {recurrence !== 'NONE' ? (
            <Field
              label={
                recurrence === 'DAILY'
                  ? t('mobileCalendarPanel.forDays')
                  : t('mobileCalendarPanel.numberOfRepeats')
              }
              value={recurrenceCount}
              onChangeText={setRecurrenceCount}
              keyboardType="number-pad"
              placeholder="7"
            />
          ) : null}
          {error ? (
            <Text accessibilityRole="alert" style={s.error}>
              {error}
            </Text>
          ) : null}
          <PrimaryButton
            label={t('mobileCalendarPanel.save')}
            busy={create.isPending}
            disabled={create.isPending}
            onPress={() => create.mutate()}
          />
        </Card>
      ) : null}
      {calendar.isPending ? (
        <Text style={s.muted}>{t('mobileCalendarPanel.loading')}</Text>
      ) : events.length ? (
        <Card style={s.list}>
          {events.map((event, index) => (
            <Row
              key={event.id}
              first={index === 0}
              icon={CalendarDays}
              title={event.title}
              detail={format(event.startsAt)}
              trailing={
                canWrite ? (
                  <IconButton
                    plain
                    icon={Trash2}
                    label={`${t('mobileCalendarPanel.delete')} : ${event.title}`}
                    onPress={() => confirmRemoval(event)}
                  />
                ) : undefined
              }
            />
          ))}
        </Card>
      ) : (
        <Card>
          <EmptyText
            title={t('mobileCalendarPanel.noAppointmentsPlanned')}
            detail={t('mobileCalendarPanel.addAnAppointmentForThe')}
          />
        </Card>
      )}
      {picker.sheet}
    </TabScreen>
  );
}

const s = StyleSheet.create({
  flex: { flex: 1 },
  form: { gap: 20 },
  group: { gap: 8 },
  groupHead: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  label: { color: colors.ink, fontSize: 15, lineHeight: 20, fontWeight: '600' },
  link: { color: colors.blue, fontSize: 15, lineHeight: 20, fontWeight: '600' },
  dateTimes: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  error: { color: colors.alert, fontSize: 15, lineHeight: 21 },
  muted: { color: colors.ink3, fontSize: 15, lineHeight: 21 },
  list: { paddingVertical: 6 },
  dimmed: { opacity: 0.55 },
});
