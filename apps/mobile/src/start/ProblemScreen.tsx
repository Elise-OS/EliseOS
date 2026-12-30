import { useQueryClient } from '@tanstack/react-query';
import type { ErrorBoundaryProps } from 'expo-router';
import { RotateCw } from 'lucide-react-native';
import { useEffect } from 'react';
import { StyleSheet } from 'react-native';
import { t } from '../i18n';
import { PrimaryButton } from '../sensors/ui';
import { colors } from '../theme';
import { Text } from '../ui/Text';
import { StartScreen, startStyles } from './StartScreen';

/** Shown instead of closing the app when a screen cannot be displayed. */
export function ProblemScreen({ error, retry }: ErrorBoundaryProps) {
  const queryClient = useQueryClient();
  // The saved copy of the home may be what could not be shown: the next try starts without it.
  useEffect(() => {
    queryClient.clear();
  }, [queryClient]);
  return (
    <StartScreen
      footer={
        <PrimaryButton
          label={t('app.problemRetry')}
          icon={<RotateCw size={20} color={colors.onDark} strokeWidth={1.8} />}
          onPress={() => void retry()}
        />
      }
    >
      <Text style={startStyles.title}>{t('app.problemTitle')}</Text>
      <Text style={startStyles.intro}>{t('app.problemText')}</Text>
      <Text style={styles.detail} selectable>
        {t('app.problemDetail', { detail: error.message })}
      </Text>
    </StartScreen>
  );
}

const styles = StyleSheet.create({
  detail: { color: colors.ink3, fontSize: 14, lineHeight: 20, marginTop: 28 },
});
