import { Clock, FileText, SquarePen, type LucideIcon } from 'lucide-react-native';
import { useEffect, useMemo, useState } from 'react';
import { StyleSheet } from 'react-native';
import type { JournalItem } from '../api';
import { t } from '../i18n';
import { colors } from '../theme';
import { Card, CardTitle, EmptyText, PageTitle, Row, TextAction } from '../ui/panel';
import { Text } from '../ui/Text';
import { clockTime, dayLabel } from './activity-view';
import { dateKeyInZone, shiftDate } from './homeDates';
import { TabScreen } from './TabScreen';

const SUMMARY_ID = 'liaison-summary:';

const kindOf = (kind: string): { label: string; icon: LucideIcon } =>
  kind === 'DAILY_SUMMARY'
    ? { label: t('dashboardApp.dailySummary'), icon: FileText }
    : kind === 'NOTE'
      ? { label: t('dashboardApp.familyNote'), icon: SquarePen }
      : { label: t('dashboardApp.event'), icon: Clock };

/** The memory of the household, day by day: events, notes and daily summaries. */
export function JournalTab({
  items,
  timezone,
  onRefresh,
  onMore,
  hasMore,
  onBack,
}: {
  items: JournalItem[];
  timezone: string;
  onRefresh: () => void | Promise<unknown>;
  onMore: () => void;
  hasMore?: boolean;
  onBack: () => void;
}) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(timer);
  }, []);

  const today = dateKeyInZone(now, timezone);
  const days = useMemo(() => {
    const oldest = shiftDate(today, -6);
    const groups = new Map<string, JournalItem[]>();
    const sorted = [...items].sort(
      (left, right) => Date.parse(right.occurredAt) - Date.parse(left.occurredAt),
    );
    for (const item of sorted) {
      const day = dateKeyInZone(new Date(item.occurredAt), timezone);
      if (item.kind === 'DAILY_SUMMARY') {
        const about = item.id.startsWith(SUMMARY_ID) ? item.id.slice(-10) : day;
        if (about < oldest || about > today) continue;
      }
      groups.set(day, [...(groups.get(day) ?? []), item]);
    }
    return [...groups];
  }, [items, timezone, today]);
  const dayName = (day: string) =>
    day === today
      ? t('dashboardApp.today')
      : day === shiftDate(today, -1)
        ? t('dashboardApp.yesterday')
        : dayLabel(day, { weekday: 'long', day: 'numeric', month: 'long' });

  return (
    <TabScreen onRefresh={onRefresh}>
      <PageTitle
        title={t('dashboardApp.householdLog')}
        detail={t('dashboardApp.eventsAndNotesWorthFinding')}
        backLabel={t('dashboardApp.backToTheNotebook2')}
        onBack={onBack}
      />
      {days.map(([day, entries]) => (
        <Card rows key={day}>
          <CardTitle
            title={dayName(day)}
            detail={t('dashboardApp.eventsCount', { count: entries.length })}
          />
          {entries.map((item, index) => {
            const kind = kindOf(item.kind);
            return (
              <Row
                key={item.id}
                first={index === 0}
                icon={kind.icon}
                title={
                  item.id.startsWith(SUMMARY_ID) ? t('dashboardApp.notebookSummary') : item.title
                }
                detail={`${clockTime(item.occurredAt, timezone)} · ${kind.label}`}
              >
                {item.body ? <Text style={styles.body}>{item.body}</Text> : null}
              </Row>
            );
          })}
        </Card>
      ))}
      {days.length ? null : (
        <Card>
          <EmptyText
            title={t('dashboardApp.theLogStartsHere')}
            detail={t('dashboardApp.dailySummariesAndNotesShared')}
            action={<TextAction label={t('dashboardApp.writeAFirstNote')} onPress={onBack} />}
          />
        </Card>
      )}
      {hasMore ? <TextAction label={t('dashboardApp.showMore')} onPress={onMore} /> : null}
    </TabScreen>
  );
}

const styles = StyleSheet.create({
  body: { marginTop: 4, color: colors.ink2, fontSize: 15, lineHeight: 22 },
});
