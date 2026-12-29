import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import type { Locale } from './MobileSetup';
import { colors, radius } from '../theme';
import { t } from '../i18n';
import { habitLabel, relationLabel } from './labels';
import { Text } from '../ui/Text';

function Section({
  title,
  first = false,
  children,
}: {
  title: string;
  first?: boolean;
  children: ReactNode;
}) {
  return (
    <View style={[styles.section, !first && styles.divided]}>
      <Text style={styles.sectionTitle}>{title}</Text>
      {children}
    </View>
  );
}

export function SetupSummary({
  caregiver,
  resident,
  habits,
  remoteReady,
}: {
  locale: Locale;
  caregiver: { name: string; relation: string; username: string };
  resident: { dailyName: string; fullName: string };
  habits: Record<string, { from: string; to: string; unknown: boolean }>;
  remoteReady: boolean;
}) {
  return (
    <View>
      <View style={styles.card}>
        <Section first title={t('setupSummary.you')}>
          <Text style={styles.primary}>{caregiver.name}</Text>
          <Text style={styles.secondary}>
            {relationLabel(caregiver.relation)} · {caregiver.username}
          </Text>
        </Section>
        <Section title={t('setupSummary.thePersonSupported')}>
          <Text style={styles.primary}>{resident.dailyName}</Text>
          <Text style={styles.secondary}>{resident.fullName}</Text>
        </Section>
        <Section title={t('setupSummary.firstRoutines')}>
          {Object.entries(habits).map(([name, habit]) => (
            <View key={name} style={styles.habit}>
              <Text style={styles.habitName}>{habitLabel(name)}</Text>
              <Text style={[styles.habitValue, habit.unknown && styles.habitLearn]}>
                {habit.unknown ? t('setupSummary.eliseWillLearn') : `${habit.from} – ${habit.to}`}
              </Text>
            </View>
          ))}
        </Section>
        <Section title={t('setupSummary.remoteAccess')}>
          <Text style={[styles.primary, remoteReady && styles.ready]}>
            {remoteReady ? t('setupSummary.on') : t('setupSummary.toTurnOnLater')}
          </Text>
        </Section>
      </View>
      <Text style={styles.note}>{t('setupSummary.everythingCanBeChangedLater')}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: radius.card, backgroundColor: colors.surface },
  section: { marginHorizontal: 18, paddingVertical: 16, gap: 3 },
  divided: { borderTopWidth: 1, borderTopColor: colors.line },
  sectionTitle: { color: colors.ink3, fontSize: 14, lineHeight: 20 },
  primary: { color: colors.ink, fontSize: 17, lineHeight: 24, fontWeight: '600' },
  secondary: { color: colors.ink3, fontSize: 15, lineHeight: 21 },
  habit: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    columnGap: 12,
    paddingVertical: 4,
  },
  habitName: { color: colors.ink, fontSize: 16, lineHeight: 22 },
  habitValue: {
    color: colors.ink,
    fontSize: 16,
    lineHeight: 22,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  habitLearn: { color: colors.ink3, fontWeight: '400' },
  ready: { color: colors.ok },
  note: { color: colors.ink3, fontSize: 14, lineHeight: 20, marginTop: 16 },
});
