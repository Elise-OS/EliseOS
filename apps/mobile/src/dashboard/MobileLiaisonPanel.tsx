import { useEffect, useState } from 'react';
import { Annoyed, Frown, Laugh, Meh, Smile } from 'lucide-react-native';
import { Ionicons } from '@expo/vector-icons';
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  KeyboardAvoidingView,
  Pressable,
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Modal,
  View,
  useWindowDimensions,
} from 'react-native';
import {
  liaisonCreateSchema,
  liaisonMoodId,
  type LiaisonCreate,
  type ScheduleItem,
} from '@elise/contracts';
import { mobileApi, type AlertItem } from '../api';
import type { SavedServer } from '../discovery/types';
import { dateLocale } from '../locale';
import { t } from '../i18n';
import { useTabBarPadding } from './tabBarSpace';
import { MobileWeeklyDigestCard } from '../weekly-digest/MobileWeeklyDigest';
import { colors } from '../theme';
import { Text, TextInput } from '../ui/Text';

const MOODS = [
  {
    id: 'HAPPY',
    icon: Laugh,
    color: colors.ok,
    background: colors.okSoft,
  },
  {
    id: 'GOOD',
    icon: Smile,
    color: colors.ink3,
    background: colors.blueSoft,
  },
  {
    id: 'NEUTRAL',
    icon: Meh,
    color: colors.ink3,
    background: colors.fill,
  },
  {
    id: 'LOW',
    icon: Annoyed,
    color: colors.warn,
    background: colors.warnSoft,
  },
  {
    id: 'SAD',
    icon: Frown,
    color: colors.ink3,
    background: colors.blueSoft,
  },
] as const;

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
  const tabBarPadding = useTabBarPadding(28);
  const { width } = useWindowDimensions();
  const compact = width <= 520;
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
  return (
    <ScrollView
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={[s.page, tabBarPadding]}
      refreshControl={
        <RefreshControl refreshing={query.isRefetching} onRefresh={() => void refresh()} />
      }
    >
      <View style={s.hero}>
        <View style={s.heroHeadingRow}>
          <View style={s.heroHeadingCopy}>
            <Text style={s.heroEyebrow}>{t('mobileLiaisonPanel.sharedBetweenCaregivers')}</Text>
            <Text accessibilityRole="header" style={s.title}>
              {t('mobileLiaisonPanel.notebook')}
            </Text>
          </View>
          <View style={s.heroNavigation}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('mobileLiaisonPanel.openTheCalendar')}
              onPress={onCalendar}
              style={s.heroNavigationButton}
            >
              <Ionicons name="calendar-outline" size={20} color={colors.blue} />
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('mobileLiaisonPanel.openTheHouseholdLog')}
              onPress={onJournal}
              style={s.heroNavigationButton}
            >
              <Ionicons name="book-outline" size={20} color={colors.blue} />
            </Pressable>
          </View>
        </View>
        <Text style={s.heroCopy}>{t('mobileLiaisonPanel.theLatestInformationSharedBetween')}</Text>
        <View style={s.heroFooter}>
          {data?.canWrite && (
            <>
              <Pressable
                accessibilityRole="button"
                onPress={() => setMoodOpen(true)}
                style={[s.heroAction, s.secondaryAction]}
              >
                <Ionicons name="happy-outline" size={19} color={colors.blue} />
                <Text style={s.secondaryActionText}>{t('mobileLiaisonPanel.addAMood')}</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                onPress={() => setNoteOpen(true)}
                style={[s.heroAction, s.primaryAction]}
              >
                <Ionicons name="create-outline" size={19} color={colors.onDark} />
                <Text style={s.primaryActionText}>{t('mobileLiaisonPanel.addANote')}</Text>
              </Pressable>
            </>
          )}
        </View>
      </View>
      {(error || query.isError) && (
        <View style={s.warning}>
          <Text accessibilityRole="alert">
            {error || t('mobileLiaisonPanel.theNotebookIsUnreachablePull')}
          </Text>
          <Action label={t('mobileLiaisonPanel.tryAgain')} onPress={() => void query.refetch()} />
        </View>
      )}
      {notice ? (
        <Text accessibilityLiveRegion="polite" style={s.muted}>
          {notice}
        </Text>
      ) : null}
      <MobileWeeklyDigestCard server={server} token={token} />
      {query.isPending && <Text>{t('mobileLiaisonPanel.loadingTheNotebook')}</Text>}
      {data && !data.canWrite && (
        <Text style={s.muted}>{t('mobileLiaisonPanel.youCanReadTheNotebook')}</Text>
      )}
      {data && (
        <View style={[s.reminderSection, compact && s.reminderSectionCompact]}>
          <View style={[s.sectionHeading, compact && s.sectionHeadingCompact]}>
            <View style={[s.headingTitle, compact && s.headingTitleCompact]}>
              <View style={s.amberDot} />
              <Text
                accessibilityRole="header"
                style={[s.sectionTitle, compact && s.sectionTitleCompact]}
              >
                {t('mobileLiaisonPanel.worthRemembering')}
              </Text>
            </View>
            <Text style={[s.muted, compact && s.compactText]}>
              {reminderCount} {t('mobileLiaisonPanel.items')}
            </Text>
          </View>
          {upcoming && (
            <ReminderCard
              icon="calendar-outline"
              tone="blue"
              title={t('mobileLiaisonPanel.nextAppointment')}
              body={upcoming.title}
              detail={date(upcoming.startsAt)}
            />
          )}
          {attention && (
            <ReminderCard
              icon="warning-outline"
              tone="amber"
              title={t('mobileLiaisonPanel.pointOfAttention')}
              body={attention.title}
              detail={attention.explanation}
            />
          )}
          {openTasks.slice(0, 2).map((task) => (
            <ReminderCard
              key={task.id}
              icon="checkbox-outline"
              tone="green"
              title={task.assignee?.displayName ?? t('mobileLiaisonPanel.unassigned')}
              body={task.body}
              detail={
                task.dueOn
                  ? `${t('mobileLiaisonPanel.due')} ${new Date(`${task.dueOn}T12:00:00Z`).toLocaleDateString(dateLocale(), { timeZone: 'UTC', day: 'numeric', month: 'long' })}`
                  : t('mobileLiaisonPanel.noDueDate')
              }
            />
          ))}
          {!reminderCount && (
            <View style={[s.reminderCard, compact && s.reminderCardCompact, s.reminderGreen]}>
              <View style={[s.reminderIcon, compact && s.reminderIconCompact, s.reminderIconGreen]}>
                <Ionicons name="checkmark" size={23} color={colors.ok} />
              </View>
              <View style={[s.reminderCopy, compact && s.reminderCopyCompact]}>
                <Text style={s.reminderTitle}>{t('mobileLiaisonPanel.nothingToReport')}</Text>
                <Text style={[s.muted, compact && s.compactText]}>
                  {t('mobileLiaisonPanel.noUpcomingTaskOrVisit')}
                </Text>
              </View>
            </View>
          )}
        </View>
      )}
      <Modal
        transparent
        animationType="fade"
        visible={noteOpen}
        onRequestClose={() => setNoteOpen(false)}
      >
        <KeyboardAvoidingView
          style={[s.modalOverlay, compact && s.modalOverlayCompact]}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('mobileLiaisonPanel.close')}
            onPress={() => setNoteOpen(false)}
            style={StyleSheet.absoluteFill}
          />
          <View accessibilityViewIsModal style={[s.noteDialog, compact && s.noteDialogCompact]}>
            <View style={s.moodDialogHeading}>
              <View style={s.moodDialogCopy}>
                <Text style={s.moodEyebrow}>{t('mobileLiaisonPanel.notebook2')}</Text>
                <Text accessibilityRole="header" style={s.moodDialogTitle}>
                  {t('mobileLiaisonPanel.addANote')}
                </Text>
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('mobileLiaisonPanel.close')}
                onPress={() => setNoteOpen(false)}
                style={s.moodClose}
              >
                <Ionicons name="close" size={22} color={colors.ink3} />
              </Pressable>
            </View>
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
              style={[s.input, s.textarea]}
              textAlignVertical="top"
            />
            {error ? (
              <Text accessibilityRole="alert" style={s.modalError}>
                {error}
              </Text>
            ) : null}
            <Action
              label={busy ? t('mobileLiaisonPanel.saving') : t('mobileLiaisonPanel.share')}
              disabled={blocked || !body.trim()}
              onPress={submit}
            />
          </View>
        </KeyboardAvoidingView>
      </Modal>
      <Modal
        transparent
        animationType="fade"
        visible={moodOpen}
        onRequestClose={() => setMoodOpen(false)}
      >
        <View style={[s.modalOverlay, compact && s.modalOverlayCompact]}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('mobileLiaisonPanel.close')}
            onPress={() => setMoodOpen(false)}
            style={StyleSheet.absoluteFill}
          />
          <View accessibilityViewIsModal style={[s.moodDialog, compact && s.moodDialogCompact]}>
            <View style={s.moodDialogHeading}>
              <View style={s.moodDialogCopy}>
                <Text style={s.moodEyebrow}>{t('mobileLiaisonPanel.notebook2')}</Text>
                <Text
                  accessibilityRole="header"
                  style={[s.moodDialogTitle, compact && s.moodDialogTitleCompact]}
                >
                  {t('mobileLiaisonPanel.addAMood')}
                </Text>
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('mobileLiaisonPanel.close')}
                onPress={() => setMoodOpen(false)}
                style={s.moodClose}
              >
                <Ionicons name="close" size={22} color={colors.ink3} />
              </Pressable>
            </View>
            <Text style={s.moodDialogPrompt}>
              {moodResidentName
                ? t('mobileLiaisonPanel.howIsResidentFeeling', { name: moodResidentName })
                : t('mobileLiaisonPanel.howIsTheResidentFeeling')}
            </Text>
            {offline && (
              <Text accessibilityRole="alert" style={s.offlineMoodHint}>
                {t('mobileLiaisonPanel.reconnectToSaveAMood')}
              </Text>
            )}
            <View style={[s.moodOptions, compact && s.moodOptionsCompact]}>
              {MOODS.map((mood) => {
                const MoodIcon = mood.icon;
                return (
                  <Pressable
                    key={mood.id}
                    accessibilityRole="button"
                    accessibilityState={{ disabled: blocked }}
                    disabled={blocked}
                    onPress={() => addMood(mood)}
                    style={[
                      s.moodOption,
                      compact && s.moodOptionCompact,
                      createMood.isPending && s.disabled,
                    ]}
                  >
                    <View style={[s.moodPictogram, { backgroundColor: mood.background }]}>
                      <MoodIcon size={23} color={mood.color} strokeWidth={1.8} />
                    </View>
                    <Text style={s.moodLabel}>{t(`moods.${mood.id}`)}</Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
        </View>
      </Modal>
      <View style={[s.sectionHeading, compact && s.sectionHeadingCompact]}>
        <View style={[s.headingTitle, compact && s.headingTitleCompact]}>
          <View style={s.greenDot} />
          <Text
            accessibilityRole="header"
            style={[s.sectionTitle, compact && s.sectionTitleCompact]}
          >
            {t('mobileLiaisonPanel.todaySThread')}
          </Text>
        </View>
        <Text style={[s.muted, compact && s.compactText]}>
          {todayItems.length}{' '}
          {todayItems.length === 1 ? t('mobileLiaisonPanel.event') : t('mobileLiaisonPanel.events')}
        </Text>
      </View>
      {data && (
        <>
          <View style={s.timelineList}>
            {todayItems.map((item, index) => {
              const late = Boolean(!item.completedAt && item.dueOn && item.dueOn < data.today);
              const moodId = item.tags.includes('MOOD') ? liaisonMoodId(item.body) : null;
              const mood = moodId ? t(`moods.${moodId}`) : null;
              return (
                <View key={item.id} style={s.timelineEvent}>
                  <View style={s.timelineRow}>
                    <View style={s.timelineAxis}>
                      <Text style={s.timelineTime}>{time(item.createdAt)}</Text>
                      <View
                        style={[
                          s.timelineDot,
                          item.kind === 'TASK'
                            ? s.timelineDotTask
                            : mood
                              ? s.timelineDotMood
                              : null,
                        ]}
                      />
                      {index + 1 < todayItems.length ? <View style={s.timelineConnector} /> : null}
                    </View>
                    <View style={[s.timelineCard, compact && s.timelineCardCompact]}>
                      <View style={s.timelineHeader}>
                        <Text numberOfLines={1} style={s.timelineAuthor}>
                          {item.author?.displayName ?? t('mobileLiaisonPanel.aFormerMember')}
                        </Text>
                        {item.kind === 'TASK' ? (
                          <Text
                            style={[
                              s.timelineState,
                              item.completedAt ? s.timelineStateDone : s.timelineStateOpen,
                            ]}
                          >
                            {item.completedAt
                              ? t('mobileLiaisonPanel.done')
                              : t('mobileLiaisonPanel.toDo')}
                          </Text>
                        ) : null}
                      </View>
                      <Text style={s.timelineBody}>
                        {mood
                          ? moodResidentName
                            ? t('mobileLiaisonPanel.residentMood', { name: moodResidentName, mood })
                            : t('mobileLiaisonPanel.moodLine', {
                                label: t('mobileLiaisonPanel.mood'),
                                mood,
                              })
                          : item.body}
                      </Text>
                      {item.tags.length > 0 && (
                        <View style={s.timelineTags}>
                          {item.tags.map((tag) => (
                            <Text key={tag} style={s.timelineTag}>
                              {tag === 'MEAL'
                                ? t('mobileLiaisonPanel.meal')
                                : tag === 'TREATMENT'
                                  ? t('mobileLiaisonPanel.treatment')
                                  : tag === 'MOOD'
                                    ? t('mobileLiaisonPanel.mood')
                                    : t('mobileLiaisonPanel.rest')}
                            </Text>
                          ))}
                        </View>
                      )}
                      {item.kind === 'TASK' ? (
                        <>
                          <Text style={[s.timelineDetail, late && s.timelineDetailLate]}>
                            {t('mobileLiaisonPanel.assignedTo')}{' '}
                            {item.assignee?.displayName ?? t('mobileLiaisonPanel.unassigned')}
                            {item.dueOn
                              ? ` · ${t('mobileLiaisonPanel.due')} ${new Date(`${item.dueOn}T12:00:00Z`).toLocaleDateString(dateLocale(), { timeZone: 'UTC', day: 'numeric', month: 'short' })}`
                              : ''}
                            {late ? t('mobileLiaisonPanel.overdue') : ''}
                          </Text>
                          {item.completedAt ? (
                            <Text style={s.timelineDetail}>
                              {t('mobileLiaisonPanel.doneBy')}{' '}
                              {item.completedBy?.displayName ?? '—'} · {date(item.completedAt)}
                            </Text>
                          ) : null}
                          {data.canWrite ? (
                            <Pressable
                              accessibilityRole="button"
                              accessibilityState={{ disabled: blocked }}
                              disabled={blocked}
                              style={[s.timelineTaskAction, blocked && s.disabled]}
                              onPress={() =>
                                complete.mutate({ id: item.id, completed: !item.completedAt })
                              }
                            >
                              <Ionicons
                                name={item.completedAt ? 'refresh-outline' : 'checkmark-outline'}
                                size={14}
                                color={colors.blue}
                              />
                              <Text style={s.timelineTaskActionText}>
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
                </View>
              );
            })}
          </View>
          {!todayItems.length && (
            <View style={[s.card, compact && s.cardCompact]}>
              <Text style={s.subtitle}>{t('mobileLiaisonPanel.noEventsToday')}</Text>
              <Text style={s.muted}>
                {t('mobileLiaisonPanel.informationSharedTodayWillAppear')}
              </Text>
            </View>
          )}
        </>
      )}
    </ScrollView>
  );
}

function ReminderCard({
  icon,
  tone,
  title,
  body,
  detail,
}: {
  icon: React.ComponentProps<typeof Ionicons>['name'];
  tone: 'blue' | 'green' | 'amber';
  title: string;
  body: string;
  detail: string;
}) {
  const compact = useWindowDimensions().width <= 520;
  const iconColor = tone === 'green' ? colors.ok : tone === 'amber' ? colors.warn : colors.blue;
  return (
    <View
      style={[
        s.reminderCard,
        compact && s.reminderCardCompact,
        tone === 'green' ? s.reminderGreen : tone === 'amber' ? s.reminderAmber : s.reminderBlue,
      ]}
    >
      <View
        style={[
          s.reminderIcon,
          compact && s.reminderIconCompact,
          tone === 'green'
            ? s.reminderIconGreen
            : tone === 'amber'
              ? s.reminderIconAmber
              : s.reminderIconBlue,
        ]}
      >
        <Ionicons name={icon} size={compact ? 22 : 25} color={iconColor} />
      </View>
      <View style={[s.reminderCopy, compact && s.reminderCopyCompact]}>
        <Text style={[s.reminderTitle, compact && s.reminderTitleCompact]}>{title}</Text>
        <Text style={[s.reminderBody, compact && s.reminderBodyCompact]}>{body}</Text>
        <Text style={[s.muted, compact && s.compactText]}>{detail}</Text>
      </View>
      <Ionicons name="chevron-forward" size={compact ? 18 : 20} color={colors.blue} />
    </View>
  );
}

function Action({
  label,
  onPress,
  disabled = false,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={[s.action, disabled && s.disabled]}
    >
      <Text style={s.actionText}>{label}</Text>
    </Pressable>
  );
}
const s = StyleSheet.create({
  page: { paddingHorizontal: 20, paddingTop: 8, paddingBottom: 28, gap: 12 },
  hero: { gap: 5 },
  heroHeadingRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  heroHeadingCopy: { minWidth: 0, flex: 1 },
  heroEyebrow: { color: colors.ink3, fontSize: 13, fontWeight: '600' },
  title: {
    marginTop: 4,
    color: colors.ink,
    fontSize: 28,
    flexShrink: 1,
  },
  heroCopy: { fontSize: 16, lineHeight: 23, color: colors.ink3, flexShrink: 1 },
  heroNavigation: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  heroNavigationButton: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 14,
    backgroundColor: colors.fill,
  },
  heroFooter: {
    marginTop: 8,
    flexDirection: 'row',
    alignItems: 'stretch',
    justifyContent: 'flex-start',
    gap: 8,
  },
  heroAction: {
    minWidth: 0,
    maxWidth: 190,
    height: 48,
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: 0,
    paddingHorizontal: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    borderRadius: 14,
  },
  primaryAction: {
    backgroundColor: colors.navy,
  },
  primaryActionText: { color: colors.onDark, fontSize: 13, fontWeight: '600', flexShrink: 1 },
  secondaryAction: {
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
  },
  secondaryActionText: { color: colors.blue, fontSize: 13, fontWeight: '600', flexShrink: 1 },
  subtitle: { fontSize: 20, fontWeight: '600', color: colors.ink, flexShrink: 1 },
  muted: { color: colors.ink3, fontSize: 13, lineHeight: 21, flexShrink: 1 },
  compactText: { fontSize: 15, lineHeight: 23 },
  reminderSection: {
    padding: 17,
    gap: 12,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: colors.warnLine,
    backgroundColor: colors.fill,
  },
  reminderSectionCompact: { padding: 14, gap: 10 },
  sectionHeading: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  sectionHeadingCompact: { flexWrap: 'wrap', gap: 8 },
  headingTitle: { minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 10, flexShrink: 1 },
  headingTitleCompact: { flex: 1 },
  sectionTitle: { color: colors.blue, fontSize: 23, fontWeight: '600', flexShrink: 1 },
  sectionTitleCompact: { fontSize: 20 },
  amberDot: { width: 11, height: 11, borderRadius: 6, backgroundColor: colors.amber },
  greenDot: { width: 11, height: 11, borderRadius: 6, backgroundColor: colors.okMid },
  reminderCard: {
    minHeight: 96,
    padding: 15,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderRadius: 15,
    borderWidth: 1,
  },
  reminderCardCompact: { minHeight: 84, padding: 12, gap: 8 },
  reminderBlue: { borderColor: colors.blueLine, backgroundColor: colors.blueSoft },
  reminderGreen: { borderColor: colors.okLine, backgroundColor: colors.okSoft },
  reminderAmber: { borderColor: colors.warnLine, backgroundColor: colors.warnSoft },
  reminderIcon: {
    width: 48,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 24,
    flexShrink: 0,
  },
  reminderIconCompact: { width: 38, height: 38, borderRadius: 19 },
  reminderIconBlue: { backgroundColor: colors.blueSoft },
  reminderIconGreen: { backgroundColor: colors.okSoft },
  reminderIconAmber: { backgroundColor: colors.warnSoft },
  reminderCopy: { minWidth: 0, flex: 1, gap: 2 },
  reminderCopyCompact: { gap: 1 },
  reminderTitle: { color: colors.blue, fontSize: 14, fontWeight: '600', flexShrink: 1 },
  reminderTitleCompact: { fontSize: 13 },
  reminderBody: { color: colors.blue, fontSize: 16, lineHeight: 21, flexShrink: 1 },
  reminderBodyCompact: { fontSize: 15, lineHeight: 20 },
  card: {
    backgroundColor: colors.surface,
    borderRadius: 16,
    padding: 18,
    gap: 14,
    borderWidth: 1,
    borderColor: colors.line,
  },
  cardCompact: { padding: 14, gap: 12 },
  timelineList: { gap: 7 },
  timelineEvent: { gap: 5 },
  timelineDay: {
    marginLeft: 58,
    color: colors.ink3,
    fontSize: 13,
    fontWeight: '600',
    textTransform: 'capitalize',
  },
  timelineRow: { flexDirection: 'row', alignItems: 'stretch', gap: 7 },
  timelineAxis: { width: 51, position: 'relative', alignItems: 'flex-end' },
  timelineTime: {
    position: 'absolute',
    top: 2,
    left: 0,
    width: 37,
    color: colors.ink3,
    fontSize: 13,
    fontWeight: '600',
    textAlign: 'right',
  },
  timelineDot: {
    position: 'absolute',
    top: 4,
    right: 5,
    width: 9,
    height: 9,
    borderRadius: 5,
    borderWidth: 2,
    borderColor: colors.okLine,
    backgroundColor: colors.okMid,
  },
  timelineDotTask: { borderColor: colors.line, backgroundColor: colors.blue },
  timelineDotMood: { borderColor: colors.warnLine, backgroundColor: colors.amber },
  timelineConnector: {
    position: 'absolute',
    top: 15,
    right: 9,
    bottom: -11,
    width: 1,
    backgroundColor: colors.fill2,
  },
  timelineCard: {
    minWidth: 0,
    flex: 1,
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 13,
    backgroundColor: colors.surface,
  },
  timelineCardCompact: { gap: 4, paddingHorizontal: 10, paddingVertical: 8 },
  timelineHeader: {
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 7,
  },
  timelineAuthor: { minWidth: 0, flex: 1, color: colors.blue, fontSize: 13, fontWeight: '600' },
  timelineState: {
    overflow: 'hidden',
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 99,
    fontSize: 13,
    fontWeight: '600',
  },
  timelineStateOpen: { color: colors.warn, backgroundColor: colors.warnSoft },
  timelineStateDone: { color: colors.ok, backgroundColor: colors.okSoft },
  timelineBody: { color: colors.blue, fontSize: 13, lineHeight: 19, flexShrink: 1 },
  timelineTags: { flexDirection: 'row', flexWrap: 'wrap', gap: 4 },
  timelineTag: {
    overflow: 'hidden',
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 99,
    color: colors.ink3,
    backgroundColor: colors.fill,
    fontSize: 13,
    fontWeight: '600',
  },
  timelineDetail: { color: colors.ink3, fontSize: 13, lineHeight: 18, flexShrink: 1 },
  timelineDetailLate: { color: colors.warn },
  timelineTaskAction: {
    minHeight: 30,
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 8,
    borderRadius: 9,
    backgroundColor: colors.fill,
  },
  timelineTaskActionText: { color: colors.blue, fontSize: 13, fontWeight: '600' },
  noteDialog: {
    width: '100%',
    maxWidth: 480,
    backgroundColor: colors.surface,
    borderRadius: 20,
    padding: 18,
    gap: 14,
    borderWidth: 1,
    borderColor: colors.line,
  },
  noteDialogCompact: { padding: 16, gap: 12 },
  label: { color: colors.blue, fontWeight: '600', fontSize: 14, flexShrink: 1 },
  input: {
    width: '100%',
    backgroundColor: colors.surface,
    borderRadius: 12,
    padding: 14,
    minHeight: 48,
    fontSize: 16,
    color: colors.ink,
    borderColor: colors.line,
    borderWidth: 1,
  },
  textarea: { minHeight: 130 },
  modalError: { color: colors.alert, fontSize: 13, lineHeight: 18 },
  modalOverlay: {
    flex: 1,
    padding: 20,
    justifyContent: 'center',
    backgroundColor: 'rgba(12, 28, 45, 0.48)',
  },
  modalOverlayCompact: { padding: 12 },
  moodDialog: {
    width: '100%',
    maxWidth: 480,
    alignSelf: 'center',
    padding: 22,
    borderRadius: 20,
    backgroundColor: colors.surface,
    gap: 16,
  },
  moodDialogCompact: { padding: 16, gap: 14 },
  moodDialogHeading: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  moodDialogCopy: { flex: 1, gap: 5 },
  moodEyebrow: { color: colors.ink3, fontSize: 14, fontWeight: '600' },
  moodDialogTitle: { color: colors.blue, fontSize: 23, fontWeight: '600', flexShrink: 1 },
  moodDialogTitleCompact: { fontSize: 20 },
  moodClose: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 12,
  },
  moodDialogPrompt: { color: colors.ink3, fontSize: 15 },
  offlineMoodHint: {
    padding: 10,
    borderRadius: 10,
    color: colors.warn,
    backgroundColor: colors.warnSoft,
    fontSize: 13,
    lineHeight: 18,
  },
  moodOptions: { flexDirection: 'row', flexWrap: 'nowrap', justifyContent: 'center', gap: 4 },
  moodOptionsCompact: { gap: 2 },
  moodOption: {
    minWidth: 0,
    minHeight: 92,
    flex: 1,
    paddingHorizontal: 2,
    paddingVertical: 8,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 14,
    backgroundColor: colors.fill,
  },
  moodOptionCompact: { minHeight: 84, paddingHorizontal: 0, paddingVertical: 5, gap: 4 },
  moodPictogram: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: 'center',
    justifyContent: 'center',
  },
  moodLabel: { color: colors.blue, fontSize: 14, textAlign: 'center', flexShrink: 1 },
  action: {
    backgroundColor: colors.fill2,
    borderRadius: 12,
    padding: 14,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionText: { color: colors.blue, fontWeight: '600', fontSize: 14, flexShrink: 1 },
  disabled: { opacity: 0.5 },
  warning: { backgroundColor: colors.warnSoft, padding: 14, borderRadius: 12, color: colors.warn },
});
