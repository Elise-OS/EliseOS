import {
  Annoyed,
  BookOpen,
  CalendarDays,
  Check,
  Frown,
  Laugh,
  Meh,
  RotateCcw,
  Smile,
  SquareCheck,
  SquarePen,
  TriangleAlert,
} from 'lucide-react-native';
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import {
  liaisonCreateSchema,
  liaisonMoodId,
  type LiaisonCreate,
  type LiaisonEntry,
  type ScheduleItem,
} from '@elise/contracts';
import { mobileApi, type AlertItem } from '../api';
import type { SavedServer } from '../discovery/types';
import { t } from '../i18n';
import { dateLocale } from '../locale';
import { PrimaryButton, SecondaryButton } from '../sensors/ui';
import { colors } from '../theme';
import { fieldInput } from '../ui/Field';
import {
  BottomSheet,
  Card,
  CardTitle,
  EmptyText,
  IconButton,
  PageTitle,
  Row,
  StateText,
  TextAction,
} from '../ui/panel';
import { Text, TextInput } from '../ui/Text';
import { MobileWeeklyDigestCard } from '../weekly-digest/MobileWeeklyDigest';
import { TabScreen } from './TabScreen';

const MOODS = [
  { id: 'HAPPY', icon: Laugh },
  { id: 'GOOD', icon: Smile },
  { id: 'NEUTRAL', icon: Meh },
  { id: 'LOW', icon: Annoyed },
  { id: 'SAD', icon: Frown },
] as const;

const TAGS: Record<string, () => string> = {
  MEAL: () => t('mobileLiaisonPanel.meal'),
  TREATMENT: () => t('mobileLiaisonPanel.treatment'),
  MOOD: () => t('mobileLiaisonPanel.mood'),
};
const tagLabel = (tag: string) => TAGS[tag]?.() ?? t('mobileLiaisonPanel.rest');

const dueDay = (day: string, month: 'long' | 'short') =>
  `${t('mobileLiaisonPanel.due')} ${new Date(`${day}T12:00:00Z`).toLocaleDateString(dateLocale(), {
    timeZone: 'UTC',
    day: 'numeric',
    month,
  })}`;

/** What the caregivers tell each other: the week, what to remember, and the thread of the day. */
export function MobileLiaisonPanel({
  server,
  token,
  offline,
  schedule,
  alerts,
  residentName,
  onJournal,
  onCalendar,
}: {
  server: SavedServer;
  token: string;
  offline: boolean;
  schedule: ScheduleItem[];
  alerts: AlertItem[];
  residentName: string;
  onJournal: () => void;
  onCalendar: () => void;
}) {
  const client = useQueryClient();
  const [noteOpen, setNoteOpen] = useState(false);
  const [moodOpen, setMoodOpen] = useState(false);
  const [body, setBody] = useState('');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const query = useInfiniteQuery({
    queryKey: ['elise', server.id, 'liaison', 'ALL'],
    queryFn: ({ pageParam }) => mobileApi.liaison(server, token, 'ALL', pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    refetchInterval: 30000,
  });
  const data = query.data?.pages[0];
  const moodResidentName = (data?.residentName ?? residentName).trim().split(/\s+/)[0] ?? '';
  const items = query.data?.pages.flatMap((page) => page.items) ?? [];
  const refresh = () => client.invalidateQueries({ queryKey: ['elise', server.id, 'liaison'] });
  const create = useMutation({
    mutationFn: (input: LiaisonCreate) => mobileApi.createLiaison(server, token, input),
    onSuccess: async () => {
      setBody('');
      setNoteOpen(false);
      setError('');
      setNotice(t('mobileLiaisonPanel.yourContributionWasShared'));
      await refresh();
    },
    onError: () => setError(t('mobileLiaisonPanel.notSavedCheckTheConnection')),
    retry: false,
  });
  const createMood = useMutation({
    mutationFn: (input: LiaisonCreate) => mobileApi.createLiaison(server, token, input),
    onSuccess: async () => {
      setMoodOpen(false);
      setError('');
      setNotice(t('mobileLiaisonPanel.moodAddedToTheNotebook'));
      await refresh();
    },
    onError: () => {
      setMoodOpen(false);
      setError(t('mobileLiaisonPanel.moodNotSavedCheckThe'));
    },
    retry: false,
  });
  const complete = useMutation({
    mutationFn: (input: { id: string; completed: boolean }) =>
      mobileApi.completeLiaison(server, token, input.id, input.completed),
    onSuccess: async () => {
      setError('');
      setNotice(t('mobileLiaisonPanel.theNotebookWasUpdated'));
      await refresh();
    },
    onError: () => setError(t('mobileLiaisonPanel.changeNotSavedCheckThe')),
    retry: false,
  });
  const busy = create.isPending || createMood.isPending || complete.isPending;
  const blocked = busy || offline;
  const submit = () => {
    const parsed = liaisonCreateSchema.safeParse({ kind: 'NOTE', body });
    if (!parsed.success) {
      setError(t('mobileLiaisonPanel.addSomeText'));
      return;
    }
    setNotice('');
    create.mutate(parsed.data);
  };
  const addMood = (mood: (typeof MOODS)[number]) => {
    const parsed = liaisonCreateSchema.safeParse({
      kind: 'NOTE',
      body: `mood:${mood.id}`,
      tags: ['MOOD'],
    });
    if (!parsed.success) return;
    setError('');
    createMood.mutate(parsed.data);
  };
  const date = (value: string) =>
    new Date(value).toLocaleString(dateLocale(), {
      timeZone: data?.timezone,
      dateStyle: 'medium',
      timeStyle: 'short',
    });
  const dayKey = (value: string) => {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: data?.timezone ?? 'Europe/Paris',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(new Date(value));
    const part = (type: string) =>
      parts.find(({ type: partType }) => partType === type)?.value ?? '00';
    return `${part('year')}-${part('month')}-${part('day')}`;
  };
  const time = (value: string) =>
    new Date(value).toLocaleTimeString(dateLocale(), {
      timeZone: data?.timezone ?? 'Europe/Paris',
      hour: '2-digit',
      minute: '2-digit',
    });
  const todayItems = [...items]
    .filter((item) => data?.today && dayKey(item.createdAt) === data.today)
    .sort((left, right) => left.createdAt.localeCompare(right.createdAt));

  useEffect(() => {
    const lastLoadedItem = query.data?.pages.at(-1)?.items.at(-1);
    if (
      data?.today &&
      lastLoadedItem &&
      dayKey(lastLoadedItem.createdAt) === data.today &&
      query.hasNextPage &&
      !query.isFetchingNextPage
    ) {
      void query.fetchNextPage();
    }
  }, [data?.today, query.data, query.fetchNextPage, query.hasNextPage, query.isFetchingNextPage]);
  const upcoming = schedule.find((item) => new Date(item.startsAt) >= new Date());
  const attention = alerts.find(
    (item) =>
      ['OPEN', 'ACKNOWLEDGED'].includes(item.status) &&
      ['ATTENTION', 'URGENT'].includes(item.severity),
  );
  const openTasks =
    data?.openTasks ?? items.filter((item) => item.kind === 'TASK' && !item.completedAt);
  const reminderCount = Number(Boolean(upcoming)) + Number(Boolean(attention)) + openTasks.length;
  const moodSentence = (item: LiaisonEntry) => {
    const id = item.tags.includes('MOOD') ? liaisonMoodId(item.body) : null;
    if (!id) return null;
    const mood = t(`moods.${id}`);
    return moodResidentName
      ? t('mobileLiaisonPanel.residentMood', { name: moodResidentName, mood })
      : t('mobileLiaisonPanel.moodLine', { label: t('mobileLiaisonPanel.mood'), mood });
  };

  return (
    <TabScreen onRefresh={refresh}>
      <PageTitle
        over={t('mobileLiaisonPanel.sharedBetweenCaregivers')}
        title={t('mobileLiaisonPanel.notebook')}
        detail={t('mobileLiaisonPanel.theLatestInformationSharedBetween')}
        actions={
          <>
            <IconButton
              icon={CalendarDays}
              label={t('mobileLiaisonPanel.openTheCalendar')}
              onPress={onCalendar}
            />
            <IconButton
              icon={BookOpen}
              label={t('mobileLiaisonPanel.openTheHouseholdLog')}
              onPress={onJournal}
            />
          </>
        }
      />
      {data?.canWrite ? (
        <View style={s.actions}>
          <View style={s.action}>
            <SecondaryButton
              label={t('mobileLiaisonPanel.addAMood')}
              icon={<Smile size={20} strokeWidth={1.8} color={colors.ink} />}
              onPress={() => setMoodOpen(true)}
            />
          </View>
          <View style={s.action}>
            <PrimaryButton
              label={t('mobileLiaisonPanel.addANote')}
              icon={<SquarePen size={20} strokeWidth={1.8} color={colors.onDark} />}
              onPress={() => setNoteOpen(true)}
            />
          </View>
        </View>
      ) : null}
      {error || query.isError ? (
        <Card>
          <Text accessibilityRole="alert" style={s.error}>
            {error || t('mobileLiaisonPanel.theNotebookIsUnreachablePull')}
          </Text>
          <TextAction
            label={t('mobileLiaisonPanel.tryAgain')}
            onPress={() => void query.refetch()}
          />
        </Card>
      ) : null}
      {notice ? (
        <Text accessibilityLiveRegion="polite" style={s.muted}>
          {notice}
        </Text>
      ) : null}
      <MobileWeeklyDigestCard server={server} token={token} />
      {query.isPending ? (
        <Text style={s.muted}>{t('mobileLiaisonPanel.loadingTheNotebook')}</Text>
      ) : null}
      {data && !data.canWrite ? (
        <Text style={s.muted}>{t('mobileLiaisonPanel.youCanReadTheNotebook')}</Text>
      ) : null}
      {data ? (
        <Card rows>
          <CardTitle
            title={t('mobileLiaisonPanel.worthRemembering')}
            detail={reminderCount ? `${reminderCount} ${t('mobileLiaisonPanel.items')}` : undefined}
          />
          {upcoming ? (
            <Row first icon={CalendarDays} title={upcoming.title}>
              <Text style={s.detail}>
                {t('mobileLiaisonPanel.nextAppointment')} · {date(upcoming.startsAt)}
              </Text>
            </Row>
          ) : null}
          {attention ? (
            <Row first={!upcoming} icon={TriangleAlert} title={attention.title}>
              <Text style={s.detail}>{attention.explanation}</Text>
              <View style={s.state}>
                <StateText tone="warn" label={t('mobileLiaisonPanel.pointOfAttention')} />
              </View>
            </Row>
          ) : null}
          {openTasks.slice(0, 2).map((task, index) => (
            <Row
              key={task.id}
              first={!upcoming && !attention && index === 0}
              icon={SquareCheck}
              title={task.body}
            >
              <Text style={s.detail}>
                {task.assignee?.displayName ?? t('mobileLiaisonPanel.unassigned')} ·{' '}
                {task.dueOn ? dueDay(task.dueOn, 'long') : t('mobileLiaisonPanel.noDueDate')}
              </Text>
            </Row>
          ))}
          {reminderCount ? null : (
            <EmptyText
              title={t('mobileLiaisonPanel.nothingToReport')}
              detail={t('mobileLiaisonPanel.noUpcomingTaskOrVisit')}
            />
          )}
        </Card>
      ) : null}
      {data ? (
        <Card rows>
          <CardTitle
            title={t('mobileLiaisonPanel.todaySThread')}
            detail={
              todayItems.length
                ? `${todayItems.length} ${
                    todayItems.length === 1
                      ? t('mobileLiaisonPanel.event')
                      : t('mobileLiaisonPanel.events')
                  }`
                : undefined
            }
          />
          {todayItems.map((item, index) => (
            <ThreadEntry
              key={item.id}
              item={item}
              first={index === 0}
              time={time(item.createdAt)}
              text={moodSentence(item) ?? item.body}
              today={data.today}
              doneAt={item.completedAt ? date(item.completedAt) : null}
              onDone={
                data.canWrite
                  ? () => complete.mutate({ id: item.id, completed: !item.completedAt })
                  : undefined
              }
              blocked={blocked}
            />
          ))}
          {todayItems.length ? null : (
            <EmptyText
              title={t('mobileLiaisonPanel.noEventsToday')}
              detail={t('mobileLiaisonPanel.informationSharedTodayWillAppear')}
            />
          )}
        </Card>
      ) : null}
      <BottomSheet
        visible={noteOpen}
        title={t('mobileLiaisonPanel.addANote')}
        closeLabel={t('mobileLiaisonPanel.close')}
        onClose={() => setNoteOpen(false)}
        footer={
          <PrimaryButton
            label={busy ? t('mobileLiaisonPanel.saving') : t('mobileLiaisonPanel.share')}
            disabled={blocked || !body.trim()}
            onPress={submit}
          />
        }
      >
        <View style={s.field}>
          <Text style={s.label}>{t('mobileLiaisonPanel.yourMessage')}</Text>
          <TextInput
            accessibilityLabel={t('mobileLiaisonPanel.yourMessage')}
            autoFocus
            multiline
            maxLength={3000}
            value={body}
            editable={!busy}
            onChangeText={setBody}
            placeholder={t('mobileLiaisonPanel.iStoppedByThisMorning')}
            placeholderTextColor={colors.ink4}
            selectionColor={colors.blue}
            style={[fieldInput, s.textarea]}
            textAlignVertical="top"
          />
        </View>
        {error ? (
          <Text accessibilityRole="alert" style={s.error}>
            {error}
          </Text>
        ) : null}
      </BottomSheet>
      <BottomSheet
        visible={moodOpen}
        title={t('mobileLiaisonPanel.addAMood')}
        detail={
          moodResidentName
            ? t('mobileLiaisonPanel.howIsResidentFeeling', { name: moodResidentName })
            : t('mobileLiaisonPanel.howIsTheResidentFeeling')
        }
        closeLabel={t('mobileLiaisonPanel.close')}
        onClose={() => setMoodOpen(false)}
      >
        {offline ? (
          <Text accessibilityRole="alert" style={s.error}>
            {t('mobileLiaisonPanel.reconnectToSaveAMood')}
          </Text>
        ) : null}
        <View>
          {MOODS.map((mood, index) => (
            <Row
              key={mood.id}
              first={index === 0}
              icon={mood.icon}
              title={t(`moods.${mood.id}`)}
              disabled={blocked}
              onPress={() => addMood(mood)}
            />
          ))}
        </View>
      </BottomSheet>
    </TabScreen>
  );
}

/** One message or task of the day: when, what, by whom, and what is left to do. */
function ThreadEntry({
  item,
  first,
  time,
  text,
  today,
  doneAt,
  onDone,
  blocked,
}: {
  item: LiaisonEntry;
  first: boolean;
  time: string;
  text: string;
  today: string;
  doneAt: string | null;
  onDone: (() => void) | undefined;
  blocked: boolean;
}) {
  const task = item.kind === 'TASK';
  const late = Boolean(!item.completedAt && item.dueOn && item.dueOn < today);
  const DoneIcon = item.completedAt ? RotateCcw : Check;
  return (
    <View style={[s.entry, !first && s.entryLine]}>
      <Text style={s.time}>{time}</Text>
      <View style={s.entryCopy}>
        <Text style={s.body}>{text}</Text>
        <Text style={s.detail}>
          {[
            item.author?.displayName ?? t('mobileLiaisonPanel.aFormerMember'),
            ...item.tags.map(tagLabel),
          ].join(' · ')}
        </Text>
        {task ? (
          <>
            <View style={s.state}>
              <StateText
                tone={item.completedAt ? 'ok' : late ? 'warn' : 'neutral'}
                label={
                  item.completedAt
                    ? t('mobileLiaisonPanel.done')
                    : `${t('mobileLiaisonPanel.toDo')}${late ? t('mobileLiaisonPanel.overdue') : ''}`
                }
              />
            </View>
            <Text style={s.detail}>
              {t('mobileLiaisonPanel.assignedTo')}{' '}
              {item.assignee?.displayName ?? t('mobileLiaisonPanel.unassigned')}
              {item.dueOn ? ` · ${dueDay(item.dueOn, 'short')}` : ''}
            </Text>
            {doneAt ? (
              <Text style={s.detail}>
                {t('mobileLiaisonPanel.doneBy')} {item.completedBy?.displayName ?? '—'} · {doneAt}
              </Text>
            ) : null}
            {onDone ? (
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ disabled: blocked }}
                disabled={blocked}
                onPress={onDone}
                style={({ pressed }) => [s.done, (pressed || blocked) && s.dimmed]}
              >
                <DoneIcon size={18} strokeWidth={2} color={colors.blue} />
                <Text style={s.doneText}>
                  {item.completedAt
                    ? t('mobileLiaisonPanel.markAsToDo')
                    : t('mobileLiaisonPanel.done2')}
                </Text>
              </Pressable>
            ) : null}
          </>
        ) : null}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  action: { flexGrow: 1, flexBasis: 190 },
  muted: { color: colors.ink3, fontSize: 15, lineHeight: 21 },
  detail: { color: colors.ink3, fontSize: 14, lineHeight: 20 },
  error: { color: colors.alert, fontSize: 15, lineHeight: 21 },
  state: { marginTop: 4 },
  entry: { paddingVertical: 14, flexDirection: 'row', gap: 14 },
  entryLine: { borderTopWidth: 1, borderTopColor: colors.line },
  entryCopy: { flex: 1, minWidth: 0, gap: 2 },
  time: {
    minWidth: 42,
    color: colors.ink3,
    fontSize: 14,
    lineHeight: 23,
    fontVariant: ['tabular-nums'],
  },
  body: { color: colors.ink, fontSize: 16, lineHeight: 23 },
  done: {
    minHeight: 44,
    paddingRight: 12,
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  doneText: { color: colors.blue, fontSize: 15, lineHeight: 21, fontWeight: '600' },
  dimmed: { opacity: 0.55 },
  field: { gap: 8 },
  label: { color: colors.ink, fontSize: 15, lineHeight: 20, fontWeight: '600' },
  textarea: { minHeight: 140, paddingTop: 12, paddingBottom: 12, lineHeight: 23 },
});
