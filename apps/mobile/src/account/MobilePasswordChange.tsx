import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { isMobileApiAuthError, mobileApi } from '../api';
import type { SavedServer } from '../discovery/types';
import { t } from '../i18n';
import { PrimaryButton, SetupNotice } from '../sensors/ui';
import { StartScreen, startStyles } from '../start/StartScreen';
import { Field } from '../ui/Field';
import { newPasswordIssue } from './new-password';
import { Text } from '../ui/Text';

/** First sign-in of an invited person: their temporary password is replaced before the home. */
export function MobilePasswordChange({
  server,
  token,
  onChanged,
  onCancel,
}: {
  server: SavedServer;
  token: string;
  onChanged: () => Promise<void>;
  onCancel: () => Promise<void>;
}) {
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const save = async () => {
    const issue = newPasswordIssue(password, confirmation);
    if (issue) {
      setError(
        issue === 'too-short' ? t('app.useAtLeast12Characters') : t('app.thePasswordsDiffer'),
      );
      return;
    }
    setBusy(true);
    setError('');
    try {
      await mobileApi.replaceTemporaryPassword(server, token, password);
    } catch (failure) {
      setBusy(false);
      if (isMobileApiAuthError(failure)) await onCancel();
      else setError(t('app.thePasswordCouldNotBe'));
      return;
    }
    await onChanged();
  };

  return (
    <StartScreen
      name={t('app.firstSignIn')}
      backLabel={t('dashboardApp.signOut2')}
      onBack={() => void onCancel()}
      footer={
        <PrimaryButton label={t('app.saveAndContinue')} busy={busy} onPress={() => void save()} />
      }
    >
      <Text style={startStyles.title}>{t('app.chooseYourPassword')}</Text>
      <Text style={startStyles.intro}>{t('app.temporaryPasswordMustBeReplaced')}</Text>
      <View style={styles.form}>
        <Field
          label={t('app.newPassword')}
          hint={t('app.useAtLeast12Characters')}
          value={password}
          onChangeText={setPassword}
          secureTextEntry
          autoCapitalize="none"
          autoComplete="new-password"
        />
        <Field
          label={t('app.confirmPassword')}
          value={confirmation}
          onChangeText={setConfirmation}
          secureTextEntry
          autoCapitalize="none"
          autoComplete="new-password"
        />
        {error ? <SetupNotice tone="danger">{error}</SetupNotice> : null}
      </View>
    </StartScreen>
  );
}

const styles = StyleSheet.create({
  form: { marginTop: 28, gap: 24 },
});
