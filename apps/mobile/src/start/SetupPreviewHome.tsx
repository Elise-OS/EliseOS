import { CircleCheck } from 'lucide-react-native';
import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { t } from '../i18n';
import { PrimaryButton } from '../sensors/ui';
import { colors } from '../theme';
import { Text } from '../ui/Text';
import { StartScreen, startStyles } from './StartScreen';

/** The end of the guided tour: what a home looks like on its first day. */
export function SetupPreviewHome({
  onLeave,
  children,
}: {
  onLeave: () => void;
  children?: ReactNode;
}) {
  const facts = [
    [t('app.learning'), t('app.day1'), t('app.of14Days')],
    [t('app.presence'), t('app.atHome'), t('app.setupComplete')],
  ];
  return (
    <>
      <StartScreen
        name={t('app.demoDashboard')}
        footer={<PrimaryButton label={t('app.exitDemo')} onPress={onLeave} />}
      >
        <Text style={styles.hello}>{t('app.helloCamille')}</Text>
        <Text style={startStyles.title}>{t('app.jeanneSHome')}</Text>
        <View style={[startStyles.card, styles.card]}>
          <View style={styles.status}>
            <CircleCheck size={24} color={colors.ok} strokeWidth={1.8} />
            <View style={startStyles.copy}>
              <Text style={startStyles.section}>{t('app.everythingLooksNormal')}</Text>
              <Text style={styles.detail}>{t('app.eliseIsStartingToLearn')}</Text>
              <Text style={styles.detail}>{t('app.nothingNeedsYourAttention')}</Text>
            </View>
          </View>
          {facts.map(([name, value, detail]) => (
            <View key={name} style={[startStyles.row, startStyles.divided]}>
              <Text style={[startStyles.copy, styles.name]}>{name}</Text>
              <View style={styles.value}>
                <Text style={startStyles.rowTitle}>{value}</Text>
                <Text style={startStyles.rowText}>{detail}</Text>
              </View>
            </View>
          ))}
        </View>
      </StartScreen>
      {children}
    </>
  );
}

const styles = StyleSheet.create({
  hello: { color: colors.ink2, fontSize: 16, lineHeight: 24 },
  card: { marginTop: 24 },
  status: { padding: 18, flexDirection: 'row', gap: 14 },
  detail: { color: colors.ink2, fontSize: 15, lineHeight: 22 },
  name: { color: colors.ink2, fontSize: 16 },
  value: { alignItems: 'flex-end' },
});
