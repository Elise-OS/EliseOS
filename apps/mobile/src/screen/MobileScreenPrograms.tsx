import { screenLocalTime } from '@elise/contracts';
import type { ScreenMedia, ScreenProgram, ScreenSnapshot, TvChannel } from '@elise/contracts';
import {
  CalendarDays,
  Clock,
  Play,
  Plus,
  Radio,
  Trash2,
  Tv,
  type LucideIcon,
} from 'lucide-react-native';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { mobileApi } from '../api';
import type { SavedServer } from '../discovery/types';
import { t } from '../i18n';
import { dateLocale } from '../locale';
import { PrimaryButton } from '../sensors/ui';
import { colors, radius } from '../theme';
import { PickerButton, useDateTimePicker } from '../ui/date-time';
import { Card, CardTitle, Chips, EmptyText, IconButton, Row, StateText } from '../ui/panel';
import { Text } from '../ui/Text';

/** Monday first; 0 is Sunday as in Date.getDay(). */
const WEEK = [1, 2, 3, 4, 5, 6, 0] as const;
const weekdayName = (day: number, width: 'short' | 'long') =>
  // 4 January 2026 is a Sunday.
  new Intl.DateTimeFormat(dateLocale(), { weekday: width, timeZone: 'UTC' })
    .format(Date.UTC(2026, 0, 4 + day))
    .replace('.', '');

function daysLabel(days: readonly number[]) {
  const set = new Set(days);
  if (set.size === 7) return t('mobileScreenPrograms.everyDay');
  if (set.size === 5 && [1, 2, 3, 4, 5].every((day) => set.has(day)))
    return t('mobileScreenPrograms.weekdays');
  const ordered = WEEK.filter((day) => set.has(day));
  return ordered.map((day) => weekdayName(day, ordered.length > 2 ? 'short' : 'long')).join(', ');
}

function whenLabel(program: ScreenProgram) {
  const hours = `${program.start} – ${program.end}`;
  if (program.repeat === 'weekly') return `${daysLabel(program.days ?? [])} · ${hours}`;
  const date = new Intl.DateTimeFormat(dateLocale(), {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  }).format(new Date(`${program.date}T12:00:00Z`));
  return `${date} · ${hours}`;
}

const pad = (value: number) => String(value).padStart(2, '0');
const clockOf = (date: Date) => `${pad(date.getHours())}:${pad(date.getMinutes())}`;
const dateOf = (date: Date) =>
  `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
const asDate = (date: string, clock = '12:00') => {
  const [year, month, day] = date.split('-').map(Number);
  const [hours, minutes] = clock.split(':').map(Number);
  return new Date(year, month - 1, day, hours, minutes);
};

type Field = 'start' | 'end' | 'date';
type Choice = { value: string; label: string; icon: LucideIcon };

const mediaIcon = (kind?: ScreenMedia['kind']) =>
  kind === 'tv' ? Tv : kind === 'youtube' ? Play : Radio;

export function MobileScreenPrograms({
  server,
  token,
  snapshot,
  busy,
  liveChannels,
  mediaIdForUrl,
  run,
}: {
  server: SavedServer;
  token: string;
  snapshot: ScreenSnapshot;
  busy: boolean;
  liveChannels: TvChannel[];
  mediaIdForUrl: (kind: ScreenMedia['kind'], url: string) => string;
  run: (action: () => Promise<void>, refresh?: boolean) => Promise<void>;
}) {
  const { state } = snapshot;
  const today = screenLocalTime(new Date(), snapshot.timezone).date;
  const radios = state.media.filter((media) => media.kind === 'stream');
  const videos = state.media.filter((media) => media.kind === 'youtube');
  const choices: Choice[] = [
    ...radios.map((media) => ({
      value: `media:${media.id}`,
      label: media.title,
      icon: Radio,
    })),
    ...liveChannels.map((channel) => ({
      value: `channel:${channel.id}`,
      label: channel.name,
      icon: Tv,
    })),
    ...videos.map((media) => ({
      value: `media:${media.id}`,
      label: media.title,
      icon: Play,
    })),
  ];
  const [choice, setChoice] = useState('');
  const [repeat, setRepeat] = useState<'weekly' | 'once'>('weekly');
  const [days, setDays] = useState<number[]>([1, 2, 3, 4, 5]);
  const [date, setDate] = useState(today);
  const [start, setStart] = useState('09:00');
  const [end, setEnd] = useState('10:00');
  const picker = useDateTimePicker();
  const selected = choice || choices[0]?.value || '';
  const valid = !!selected && start !== end && (repeat === 'once' ? !!date : days.length > 0);
  const sortKey = (program: ScreenProgram) =>
    `${program.repeat === 'once' ? program.date : '0000'} ${program.start}`;
  const programs = [...(state.programs ?? [])].sort((a, b) => sortKey(a).localeCompare(sortKey(b)));

  const apply = (field: Field, value: Date) => {
    if (field === 'date') setDate(dateOf(value));
    else if (field === 'start') setStart(clockOf(value));
    else setEnd(clockOf(value));
  };
  const openPicker = (field: Field) =>
    picker.ask({
      value: field === 'date' ? asDate(date) : asDate(today, field === 'start' ? start : end),
      mode: field === 'date' ? 'date' : 'time',
      minimumDate: field === 'date' ? asDate(today) : undefined,
      onPick: (value) => apply(field, value),
    });

  const submit = () =>
    run(async () => {
      let mediaId = selected.slice('media:'.length);
      if (selected.startsWith('channel:')) {
        const channel = liveChannels.find(({ id }) => `channel:${id}` === selected);
        if (!channel) return;
        mediaId = mediaIdForUrl('tv', channel.url);
        if (!state.media.some((media) => media.id === mediaId))
          await mobileApi.createScreenMedia(server, token, {
            id: mediaId,
            title: channel.name,
            kind: 'tv',
            url: channel.url,
          });
      }
      await mobileApi.addScreenProgram(server, token, {
        ...(repeat === 'weekly'
          ? { repeat: 'weekly' as const, days }
          : { repeat: 'once' as const, date }),
        start,
        end,
        mediaId,
      });
      setChoice('');
    }, true);

  return (
    <>
      <Card style={s.card}>
        <CardTitle
          title={t('mobileScreenPrograms.title')}
          detail={t('mobileScreenPrograms.intro', { resident: snapshot.resident })}
        />
        <View style={s.group}>
          <Text style={s.label}>{t('mobileScreenPrograms.what')}</Text>
          {choices.length === 0 ? (
            <Text style={s.hint}>{t('mobileScreenPrograms.nothingToProgram')}</Text>
          ) : (
            <Chips
              scroll
              label={t('mobileScreenPrograms.what')}
              options={choices}
              value={selected}
              onChange={setChoice}
            />
          )}
        </View>
        <View style={s.group}>
          <Text style={s.label}>{t('mobileScreenPrograms.when')}</Text>
          <Chips
            label={t('mobileScreenPrograms.when')}
            options={[
              { value: 'weekly', label: t('mobileScreenPrograms.everyWeek') },
              { value: 'once', label: t('mobileScreenPrograms.once') },
            ]}
            value={repeat}
            onChange={setRepeat}
          />
          {repeat === 'weekly' ? (
            <View style={s.days}>
              {WEEK.map((day) => {
                const active = days.includes(day);
                return (
                  <Pressable
                    key={day}
                    accessibilityRole="checkbox"
                    accessibilityLabel={weekdayName(day, 'long')}
                    accessibilityState={{ checked: active }}
                    style={({ pressed }) => [s.day, active && s.dayOn, pressed && s.dimmed]}
                    onPress={() =>
                      setDays((current) =>
                        active ? current.filter((item) => item !== day) : [...current, day],
                      )
                    }
                  >
                    <Text style={[s.dayText, active && s.dayTextOn]}>
                      {weekdayName(day, 'short').slice(0, 3)}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          ) : (
            <View style={s.fields}>
              <PickerButton
                label={t('mobileScreenTabs.date')}
                value={new Intl.DateTimeFormat(dateLocale(), {
                  weekday: 'long',
                  day: 'numeric',
                  month: 'long',
                }).format(asDate(date))}
                icon={CalendarDays}
                onPress={() => openPicker('date')}
              />
            </View>
          )}
        </View>
        <View style={s.fields}>
          {(['start', 'end'] as const).map((field) => (
            <View key={field} style={[s.group, s.flex]}>
              <Text style={s.label}>{t(`mobileScreenPrograms.${field}`)}</Text>
              <View style={s.fields}>
                <PickerButton
                  label={t(`mobileScreenPrograms.${field}`)}
                  value={field === 'start' ? start : end}
                  icon={Clock}
                  onPress={() => openPicker(field)}
                />
              </View>
            </View>
          ))}
        </View>
        <Text style={s.hint}>{t('mobileScreenPrograms.howItWorks')}</Text>
        <PrimaryButton
          label={t('mobileScreenPrograms.add')}
          icon={<Plus size={20} strokeWidth={2} color={colors.onDark} />}
          disabled={busy || !valid}
          onPress={() => void submit()}
        />
      </Card>

      {programs.length === 0 ? (
        <Card>
          <EmptyText title={t('mobileScreenPrograms.empty')} />
        </Card>
      ) : (
        <Card style={s.list}>
          {programs.map((program, index) => {
            const media = state.media.find((item) => item.id === program.mediaId);
            const title = media?.title ?? program.title;
            return (
              <Row
                key={program.id}
                first={index === 0}
                icon={mediaIcon(media?.kind)}
                title={title}
                detail={whenLabel(program)}
                trailing={
                  <IconButton
                    plain
                    icon={Trash2}
                    label={t('mobileScreenPrograms.remove', { title })}
                    disabled={busy}
                    onPress={() =>
                      void run(
                        () =>
                          mobileApi
                            .removeScreenProgram(server, token, program.id)
                            .then(() => undefined),
                        true,
                      )
                    }
                  />
                }
              >
                {state.programRun?.programId === program.id ? (
                  <StateText label={t('mobileScreenPrograms.playingNow')} tone="ok" />
                ) : null}
              </Row>
            );
          })}
        </Card>
      )}
      {picker.sheet}
    </>
  );
}

const s = StyleSheet.create({
  flex: { flex: 1 },
  card: { gap: 20 },
  group: { gap: 10 },
  label: { color: colors.ink, fontSize: 15, lineHeight: 20, fontWeight: '600' },
  hint: { color: colors.ink3, fontSize: 14, lineHeight: 20 },
  days: { flexDirection: 'row', gap: 4 },
  day: {
    flex: 1,
    minHeight: 46,
    borderRadius: radius.m,
    borderWidth: 1,
    borderColor: colors.lineStrong,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dayOn: { borderColor: colors.navy, backgroundColor: colors.navy },
  dayText: { color: colors.ink2, fontSize: 13, fontWeight: '500', textTransform: 'capitalize' },
  dayTextOn: { color: colors.onDark, fontWeight: '600' },
  dimmed: { opacity: 0.55 },
  fields: { flexDirection: 'row', gap: 8 },
  list: { paddingVertical: 6 },
});
