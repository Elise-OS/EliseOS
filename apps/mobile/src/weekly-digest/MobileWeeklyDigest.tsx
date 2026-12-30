import {
  WEEKLY_DIGEST_MEALS,
  weeklyDigestLanguage,
  weeklyDigestTexts,
  digestPeriod,
  digestPlural,
  type WeeklyDigest,
  type WeeklyDigestTheme,
} from '@elise/contracts';
import { useQuery } from '@tanstack/react-query';
import {
  BellRing,
  ChevronLeft,
  ChevronRight,
  Footprints,
  Info,
  Moon,
  RadioTower,
  Share2,
  Users,
  Utensils,
  X,
  type LucideIcon,
} from 'lucide-react-native';
import { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle, Line, Rect, Text as SvgText } from 'react-native-svg';
import { mobileApi } from '../api';
import type { SavedServer } from '../discovery/types';
import { t } from '../i18n';
import { appLocale } from '../locale';
import { shareWeeklyDigestPdf } from './share-pdf';
import {
  digestAlertsView,
  digestCardView,
  digestChangesView,
  digestChartData,
  digestSensorsView,
  digestThemesView,
  type DigestListItem,
  type DigestThemeKey,
  type DigestThemeView,
} from './weekly-digest-view';
import { PrimaryButton } from '../sensors/ui';
import { colors, fontFamily } from '../theme';
import {
  Card,
  CardTitle,
  IconButton,
  PageTitle,
  Row,
  StateText,
  toneColor,
  type Tone,
} from '../ui/panel';
import { Text } from '../ui/Text';

/**
 * "Bilan de la semaine" in the mobile notebook: a card, then a full sheet with what changed,
 * one card per theme with its 7-day chart, alerts, sensors and the PDF to share with the doctor
 * or the nurse. For the family only: nothing of it reaches the resident's TV.
 */

export const weeklyDigestQueryKey = (server: SavedServer, week?: string | null) => [
  'elise',
  server.id,
  'weekly-digest',
  week ?? 'latest',
];

const THEME_ICON: Record<WeeklyDigestTheme, LucideIcon> = {
  nights: Moon,
  meals: Utensils,
  outings: Footprints,
  visits: Users,
  alerts: BellRing,
  sensors: RadioTower,
  general: Info,
};

const language = () => weeklyDigestLanguage(appLocale());

const TREND_TONE: Record<string, Tone> = { change: 'warn', stable: 'ok' };
const trendTone = (tone: string): Tone => TREND_TONE[tone] ?? 'neutral';

/** The card of the notebook. */
export function MobileWeeklyDigestCard({ server, token }: { server: SavedServer; token: string }) {
  const [open, setOpen] = useState(false);
  const query = useQuery({
    queryKey: weeklyDigestQueryKey(server),
    queryFn: () => mobileApi.weeklyDigest(server, token),
    retry: false,
    staleTime: 10 * 60_000,
  });
  const lang = language();
  const text = weeklyDigestTexts(lang);
  const digest = query.data;
  if (!digest)
    return (
      <Card>
        <CardTitle
          title={text.title}
          detail={
            query.isPending
              ? t('weeklyDigest.loading')
              : (query.error as { status?: number } | null)?.status === 404
                ? text.readySoon
                : t('weeklyDigest.unavailable')
          }
        />
      </Card>
    );
  const view = digestCardView(digest, lang);
  return (
    <Card>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${view.title}. ${view.summary}`}
        onPress={() => setOpen(true)}
        style={({ pressed }) => pressed && s.pressed}
      >
        <CardTitle title={view.title} detail={view.period} />
        <Text style={s.cardSummary}>{view.summary}</Text>
        {view.highlights.map((item) => (
          <View key={item.text} style={s.line}>
            <View style={[s.dot, s.dotChange]} />
            <Text style={s.lineText}>{item.text}</Text>
          </View>
        ))}
        <View style={s.miniGrid}>
          {view.tiles.map((tile) => {
            const Icon = THEME_ICON[tile.theme];
            return (
              <View key={tile.theme} style={s.mini}>
                <View style={s.miniHead}>
                  <Icon size={18} strokeWidth={1.8} color={colors.ink2} />
                  <Text style={s.miniTitle}>{tile.title}</Text>
                </View>
                <Text style={s.miniValue}>{tile.value}</Text>
                <Text style={[s.miniTrend, { color: toneColor(trendTone(tile.trend.tone)) }]}>
                  {tile.trend.label}
                </Text>
              </View>
            );
          })}
        </View>
        <View style={s.open}>
          <Text style={s.openText}>{t('weeklyDigest.open')}</Text>
          <ChevronRight size={18} color={colors.blue} />
        </View>
      </Pressable>
      {open && (
        <MobileWeeklyDigestSheet
          server={server}
          token={token}
          initial={digest}
          onClose={() => setOpen(false)}
        />
      )}
    </Card>
  );
}

/** The charts use the font of the app. */
const SVG_FONT = fontFamily.textSemiBold;
const W = 300;
const LEFT = 48;
const STEP = (W - LEFT - 6) / 7;
const cx = (index: number) => LEFT + STEP * index + STEP / 2;

function DayRow({ days }: { days: string[] }) {
  return (
    <>
      {days.map((day, index) => (
        <SvgText
          fontFamily={SVG_FONT}
          key={day + index}
          x={cx(index)}
          y={112}
          fontSize={11}
          fill={colors.ink3}
          textAnchor="middle"
        >
          {day}
        </SvgText>
      ))}
    </>
  );
}

function ThemeChart({ theme, digest }: { theme: DigestThemeKey; digest: WeeklyDigest }) {
  const data = digestChartData(digest, language());
  const base = 90;
  if (theme === 'nights') {
    const top = 8;
    const height = 78;
    const toY = (minute: number) =>
      top + Math.min(1, Math.max(0, (minute - 21 * 60) / (13 * 60))) * height;
    return (
      <Svg width="100%" height={128} viewBox={`0 0 ${W} 118`}>
        <Rect x={LEFT} y={top} width={W - LEFT - 6} height={height} rx={8} fill={colors.fill} />
        <SvgText
          fontFamily={SVG_FONT}
          x={LEFT - 6}
          y={top + 8}
          fontSize={11}
          fill={colors.ink3}
          textAnchor="end"
        >
          21:00
        </SvgText>
        <SvgText
          fontFamily={SVG_FONT}
          x={LEFT - 6}
          y={top + height}
          fontSize={11}
          fill={colors.ink3}
          textAnchor="end"
        >
          10:00
        </SvgText>
        {data.usualWake !== null && (
          <Line
            x1={LEFT}
            x2={W - 6}
            y1={toY(data.usualWake)}
            y2={toY(data.usualWake)}
            stroke={colors.ink}
            strokeWidth={1.2}
            strokeDasharray="4 3"
          />
        )}
        {data.nights.map((night, index) =>
          night.bedtime === null || night.wake === null ? (
            <SvgText
              fontFamily={SVG_FONT}
              key={index}
              x={cx(index)}
              y={top + height / 2 + 4}
              fontSize={13}
              fill={colors.ink3}
              textAnchor="middle"
            >
              ?
            </SvgText>
          ) : (
            <Rect
              key={index}
              x={cx(index) - 7}
              y={toY(night.bedtime)}
              width={14}
              height={Math.max(4, toY(night.wake) - toY(night.bedtime))}
              rx={6}
              fill={night.restless ? colors.amber : colors.blue}
            />
          ),
        )}
        {data.nights.map((night, index) =>
          night.wake !== null && night.risings ? (
            <SvgText
              fontFamily={SVG_FONT}
              key={`r${index}`}
              x={cx(index)}
              y={Math.min(top + height - 3, toY(night.wake) + 11)}
              fontSize={11}
              fill={night.restless ? colors.warn : colors.ink}
              textAnchor="middle"
            >
              {night.risings}
            </SvgText>
          ) : null,
        )}
        <DayRow days={data.days} />
      </Svg>
    );
  }
  if (theme === 'meals') {
    const rows = [22, 50, 78];
    return (
      <Svg width="100%" height={128} viewBox={`0 0 ${W} 118`}>
        {WEEKLY_DIGEST_MEALS.map((meal, row) => (
          <SvgText
            fontFamily={SVG_FONT}
            key={meal}
            x={LEFT - 6}
            y={rows[row] + 4}
            fontSize={11}
            fill={colors.ink3}
            textAnchor="end"
          >
            {data.mealRows[row]}
          </SvgText>
        ))}
        {data.meals.map((day, index) =>
          day.map((state, row) =>
            state === 'SEEN' ? (
              <Circle
                key={`${index}-${row}`}
                cx={cx(index)}
                cy={rows[row]}
                r={8}
                fill={colors.okMid}
              />
            ) : state === 'NOT_SEEN' ? (
              <Circle
                key={`${index}-${row}`}
                cx={cx(index)}
                cy={rows[row]}
                r={7}
                fill={colors.surface}
                stroke={colors.amber}
                strokeWidth={2.4}
              />
            ) : (
              <Circle
                key={`${index}-${row}`}
                cx={cx(index)}
                cy={rows[row]}
                r={7}
                fill={colors.surface}
                stroke={colors.lineStrong}
                strokeWidth={1.6}
                strokeDasharray="2 2"
              />
            ),
          ),
        )}
        <DayRow days={data.days} />
      </Svg>
    );
  }
  if (theme === 'outings') {
    const max = Math.max(60, ...data.outings.map((day) => day.minutes ?? 0));
    return (
      <Svg width="100%" height={128} viewBox={`0 0 ${W} 118`}>
        <Line x1={LEFT} x2={W - 6} y1={base} y2={base} stroke={colors.line} strokeWidth={1.2} />
        {data.outings.map((day, index) => {
          if (day.count === null)
            return (
              <SvgText
                fontFamily={SVG_FONT}
                key={index}
                x={cx(index)}
                y={base - 6}
                fontSize={13}
                fill={colors.ink3}
                textAnchor="middle"
              >
                ?
              </SvgText>
            );
          if (day.count === 0)
            return <Circle key={index} cx={cx(index)} cy={base - 3} r={2.5} fill={colors.ink3} />;
          const height = Math.max(4, ((day.minutes ?? 0) / max) * 66);
          return (
            <Rect
              key={index}
              x={cx(index) - 9}
              y={base - height}
              width={18}
              height={height}
              rx={4}
              fill={colors.blue}
            />
          );
        })}
        {data.outings.map((day, index) =>
          day.count ? (
            <SvgText
              fontFamily={SVG_FONT}
              key={`c${index}`}
              x={cx(index)}
              y={base - Math.max(4, ((day.minutes ?? 0) / max) * 66) - 5}
              fontSize={11}
              fill={colors.ink}
              textAnchor="middle"
            >
              {day.count}
            </SvgText>
          ) : null,
        )}
        <DayRow days={data.days} />
      </Svg>
    );
  }
  return (
    <Svg width="100%" height={128} viewBox={`0 0 ${W} 118`}>
      <Line x1={LEFT} x2={W - 6} y1={base} y2={base} stroke={colors.line} strokeWidth={1.2} />
      {data.visits.map((day, index) => {
        const marks: Array<'visit' | 'call' | 'presence'> = [
          ...Array<'visit'>(day.visits).fill('visit'),
          ...Array<'call'>(day.calls).fill('call'),
          ...(day.presence ? (['presence'] as const) : []),
        ];
        return marks.map((mark, position) => {
          const y = base - 11 - position * 19;
          if (mark === 'visit')
            return (
              <Rect
                key={`${index}-${position}`}
                x={cx(index) - 7}
                y={y - 7}
                width={14}
                height={14}
                rx={4}
                fill={colors.blue}
              />
            );
          if (mark === 'call')
            return (
              <Circle
                key={`${index}-${position}`}
                cx={cx(index)}
                cy={y}
                r={7}
                fill={colors.okMid}
              />
            );
          return (
            <Circle
              key={`${index}-${position}`}
              cx={cx(index)}
              cy={y}
              r={6}
              fill={colors.surface}
              stroke={colors.amber}
              strokeWidth={2.2}
            />
          );
        });
      })}
      <DayRow days={data.days} />
    </Svg>
  );
}

function LegendMark({ kind }: { kind: string }) {
  const map: Record<string, object> = {
    night: { width: 8, height: 13, borderRadius: 4, backgroundColor: colors.blue },
    restless: { width: 8, height: 13, borderRadius: 4, backgroundColor: colors.amber },
    usual: {
      width: 16,
      height: 0,
      borderTopWidth: 2,
      borderStyle: 'dashed',
      borderColor: colors.ink,
    },
    seen: { width: 11, height: 11, borderRadius: 6, backgroundColor: colors.okMid },
    call: { width: 11, height: 11, borderRadius: 6, backgroundColor: colors.okMid },
    notSeen: { width: 11, height: 11, borderRadius: 6, borderWidth: 2, borderColor: colors.amber },
    presence: { width: 11, height: 11, borderRadius: 6, borderWidth: 2, borderColor: colors.amber },
    unknown: {
      width: 11,
      height: 11,
      borderRadius: 6,
      borderWidth: 1.5,
      borderStyle: 'dashed',
      borderColor: colors.lineStrong,
    },
    outing: { width: 11, height: 11, borderRadius: 3, backgroundColor: colors.blue },
    visit: { width: 11, height: 11, borderRadius: 3, backgroundColor: colors.blue },
  };
  return <View style={map[kind]} />;
}

function ThemeCard({ view, digest }: { view: DigestThemeView; digest: WeeklyDigest }) {
  return (
    <Card>
      <CardTitle
        title={view.title}
        action={
          view.trend ? (
            <View style={s.trend}>
              <StateText tone={trendTone(view.trend.tone)} label={view.trend.label} />
            </View>
          ) : null
        }
      />
      {view.message ? (
        <Text style={s.detail}>{view.message}</Text>
      ) : (
        <>
          {view.stats.map((stat, index) => (
            <View key={stat.label} style={[s.stat, index > 0 && s.ruled]}>
              <Text style={s.statLabel}>{stat.label}</Text>
              <View style={s.statRight}>
                <Text style={s.statValue}>{stat.value}</Text>
                {stat.usual ? <Text style={s.statUsual}>{stat.usual}</Text> : null}
              </View>
            </View>
          ))}
          <View style={s.chart}>
            <ThemeChart theme={view.theme} digest={digest} />
          </View>
          <View style={s.legend}>
            {view.legend.map((item) => (
              <View key={item.kind} style={s.legendItem}>
                <LegendMark kind={item.kind} />
                <Text style={s.legendText}>{item.label}</Text>
              </View>
            ))}
          </View>
          {view.facts.map((fact) => (
            <View key={fact.text} style={s.line}>
              <View
                style={[
                  s.dot,
                  fact.tone === 'change' && s.dotChange,
                  fact.tone === 'stable' && s.dotStable,
                ]}
              />
              <Text style={[s.lineText, fact.tone === 'muted' && s.muted]}>{fact.text}</Text>
            </View>
          ))}
        </>
      )}
      {view.method ? <Text style={s.method}>{view.method}</Text> : null}
    </Card>
  );
}

const itemTone = (tone: string): Tone =>
  tone === 'urgent' ? 'alert' : tone === 'attention' ? 'warn' : 'neutral';

function ListCard({
  theme,
  title,
  items,
  empty,
  more,
}: {
  theme: WeeklyDigestTheme;
  title: string;
  items: DigestListItem[];
  empty: string;
  more?: string | null;
}) {
  return (
    <Card rows>
      <CardTitle title={title} />
      {items.length === 0 ? (
        <Row first icon={THEME_ICON[theme]} title={empty} />
      ) : (
        items.map((item, index) => (
          <Row key={item.key} first={index === 0} icon={THEME_ICON[theme]} title={item.title}>
            {item.detail ? <Text style={s.detail}>{item.detail}</Text> : null}
            <View style={s.state}>
              <StateText tone={itemTone(item.tone)} label={item.badge} />
            </View>
          </Row>
        ))
      )}
      {more ? <Text style={s.more}>{more}</Text> : null}
    </Card>
  );
}

/** The full sheet of a week, with the weeks before and after and the PDF to share. */
export function MobileWeeklyDigestSheet({
  server,
  token,
  initial,
  onClose,
}: {
  server: SavedServer;
  token: string;
  initial: WeeklyDigest;
  onClose: () => void;
}) {
  const insets = useSafeAreaInsets();
  const [week, setWeek] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const [exporting, setExporting] = useState(false);
  const query = useQuery({
    queryKey: weeklyDigestQueryKey(server, week),
    queryFn: () => mobileApi.weeklyDigest(server, token, week ?? undefined),
    enabled: week !== null,
    retry: false,
  });
  const digest = week === null ? initial : (query.data ?? initial);
  const lang = language();
  const text = weeklyDigestTexts(lang);
  const comparison =
    digest.comparisonWeeks > 0
      ? digestPlural(text.pdf.comparison, digest.comparisonWeeks, lang)
      : text.pdf.noComparison;
  const loading = week !== null && query.isFetching;

  const share = async () => {
    setExporting(true);
    setNotice('');
    try {
      const result = await shareWeeklyDigestPdf({
        server,
        token,
        weekStart: digest.weekStart,
        language: lang,
        dialogTitle: t('weeklyDigest.shareTitle'),
      });
      if (result === 'downloaded') setNotice(t('weeklyDigest.downloaded'));
    } catch {
      setNotice(t('weeklyDigest.exportFailed'));
    } finally {
      setExporting(false);
    }
  };

  const alerts = digestAlertsView(digest, lang);
  const sensors = digestSensorsView(digest, lang);

  return (
    <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <View style={[s.sheet, { paddingTop: Math.max(insets.top, 16) }]}>
        <View style={s.sheetHead}>
          <PageTitle
            over={text.eyebrow}
            title={text.title}
            detail={[
              digest.residentName,
              digestPeriod(digest.weekStart, digest.weekEnd, lang, true),
            ]
              .filter(Boolean)
              .join(' · ')}
            actions={<IconButton icon={X} label={t('weeklyDigest.close')} onPress={onClose} />}
          />
          <View style={s.weeks}>
            <WeekButton
              label={t('weeklyDigest.previousWeek')}
              text={t('weeklyDigest.previousShort')}
              disabled={!digest.previousWeek || loading}
              onPress={() => digest.previousWeek && setWeek(digest.previousWeek)}
            />
            <WeekButton
              next
              label={t('weeklyDigest.nextWeek')}
              text={t('weeklyDigest.nextShort')}
              disabled={!digest.nextWeek || loading}
              onPress={() => digest.nextWeek && setWeek(digest.nextWeek)}
            />
          </View>
        </View>
        <ScrollView
          contentContainerStyle={[s.sheetBody, { paddingBottom: insets.bottom + 28 }]}
          style={loading ? s.loading : undefined}
        >
          <PrimaryButton
            label={exporting ? t('weeklyDigest.exporting') : t('weeklyDigest.exportPdf')}
            icon={<Share2 size={20} strokeWidth={1.8} color={colors.onDark} />}
            disabled={exporting}
            onPress={() => void share()}
          />
          {notice ? (
            <Text accessibilityLiveRegion="polite" style={s.detail}>
              {notice}
            </Text>
          ) : null}
          <Card>
            <Text style={s.summary}>{digestCardView(digest, lang).summary}</Text>
            <Text style={s.detail}>{comparison}</Text>
          </Card>
          <Card>
            <CardTitle title={text.themes.changes} />
            {digestChangesView(digest, lang).map((item) => (
              <View key={item.key} style={s.line}>
                <View
                  style={[
                    s.dot,
                    item.tone === 'change' && s.dotChange,
                    item.tone === 'stable' && s.dotStable,
                    item.tone === 'warning' && s.dotAlert,
                  ]}
                />
                <Text style={s.lineText}>{item.text}</Text>
              </View>
            ))}
          </Card>
          {digestThemesView(digest, lang).map((view) => (
            <ThemeCard key={view.theme} view={view} digest={digest} />
          ))}
          <ListCard
            theme="alerts"
            title={alerts.title}
            items={alerts.items}
            empty={alerts.empty}
            more={alerts.more}
          />
          <ListCard
            theme="sensors"
            title={sensors.title}
            items={sensors.items}
            empty={sensors.empty}
          />
          <Text style={s.disclaimer}>
            <Text style={s.strong}>{text.disclaimer}</Text> {text.advice}
          </Text>
        </ScrollView>
      </View>
    </Modal>
  );
}

function WeekButton({
  label,
  text,
  next = false,
  disabled,
  onPress,
}: {
  label: string;
  text: string;
  next?: boolean;
  disabled: boolean;
  onPress: () => void;
}) {
  const Icon = next ? ChevronRight : ChevronLeft;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [s.week, next && s.weekNext, (pressed || disabled) && s.dimmed]}
    >
      <Icon size={20} color={disabled ? colors.ink3 : colors.blue} />
      <Text style={[s.weekText, disabled && s.muted]}>{text}</Text>
    </Pressable>
  );
}

const s = StyleSheet.create({
  pressed: { opacity: 0.7 },
  dimmed: { opacity: 0.55 },
  detail: { color: colors.ink3, fontSize: 14, lineHeight: 20 },
  muted: { color: colors.ink3 },
  strong: { color: colors.ink, fontWeight: '600' },
  ruled: { borderTopWidth: 1, borderTopColor: colors.line },
  cardSummary: { marginBottom: 4, color: colors.ink, fontSize: 18, lineHeight: 25 },
  line: { paddingVertical: 5, flexDirection: 'row', gap: 12 },
  lineText: { flex: 1, color: colors.ink2, fontSize: 15, lineHeight: 22 },
  dot: {
    width: 8,
    height: 8,
    marginTop: 7,
    borderRadius: 4,
    backgroundColor: colors.lineStrong,
  },
  dotChange: { backgroundColor: colors.amber },
  dotStable: { backgroundColor: colors.okMid },
  dotAlert: { backgroundColor: colors.alert },
  miniGrid: { marginTop: 10, flexDirection: 'row', flexWrap: 'wrap', columnGap: 18 },
  mini: {
    flexBasis: '44%',
    flexGrow: 1,
    paddingVertical: 14,
    gap: 2,
    borderTopWidth: 1,
    borderTopColor: colors.line,
  },
  miniHead: { marginBottom: 4, flexDirection: 'row', alignItems: 'center', gap: 7 },
  miniTitle: { flexShrink: 1, color: colors.ink3, fontSize: 14, lineHeight: 20 },
  miniValue: { color: colors.ink, fontSize: 16, lineHeight: 22, fontWeight: '600' },
  miniTrend: { fontSize: 14, lineHeight: 20 },
  open: {
    minHeight: 48,
    marginBottom: -10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderTopWidth: 1,
    borderTopColor: colors.line,
  },
  openText: { color: colors.blue, fontSize: 16, lineHeight: 22, fontWeight: '600' },
  trend: { maxWidth: '58%', paddingTop: 2 },
  sheet: { flex: 1, backgroundColor: colors.ground },
  sheetHead: { paddingHorizontal: 20 },
  weeks: { flexDirection: 'row', justifyContent: 'space-between' },
  week: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 4 },
  weekNext: { flexDirection: 'row-reverse' },
  weekText: { color: colors.blue, fontSize: 15, lineHeight: 21, fontWeight: '600' },
  sheetBody: { paddingHorizontal: 20, paddingTop: 4, gap: 16 },
  loading: { opacity: 0.55 },
  summary: { marginBottom: 4, color: colors.ink, fontSize: 20, lineHeight: 27, fontWeight: '600' },
  stat: { paddingVertical: 11, flexDirection: 'row', alignItems: 'center', gap: 14 },
  statLabel: { flex: 1, color: colors.ink3, fontSize: 15, lineHeight: 21 },
  statRight: { flexShrink: 1, alignItems: 'flex-end' },
  statValue: {
    color: colors.ink,
    fontSize: 17,
    lineHeight: 23,
    fontWeight: '600',
    textAlign: 'right',
  },
  statUsual: { color: colors.ink3, fontSize: 14, lineHeight: 19, textAlign: 'right' },
  chart: { marginTop: 14 },
  legend: { marginBottom: 10, flexDirection: 'row', flexWrap: 'wrap', columnGap: 14, rowGap: 6 },
  legendItem: { maxWidth: '100%', flexDirection: 'row', alignItems: 'center', gap: 6 },
  legendText: { flexShrink: 1, color: colors.ink3, fontSize: 14, lineHeight: 19 },
  method: {
    marginTop: 10,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: colors.line,
    color: colors.ink3,
    fontSize: 14,
    lineHeight: 20,
  },
  state: { marginTop: 4 },
  more: { paddingBottom: 12, color: colors.ink3, fontSize: 14, lineHeight: 20 },
  disclaimer: { paddingHorizontal: 4, color: colors.ink3, fontSize: 14, lineHeight: 20 },
});
