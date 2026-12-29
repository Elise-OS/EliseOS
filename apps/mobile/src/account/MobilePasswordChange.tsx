import { useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { isMobileApiAuthError, mobileApi } from '../api';
import type { SavedServer } from '../discovery/types';
import { t } from '../i18n';
import { colors } from '../theme';
import { newPasswordIssue } from './new-password';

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
    <KeyboardAvoidingView
      style={styles.screen}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <SafeAreaView style={styles.screen}>
        <View style={styles.nav}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('dashboardApp.signOut2')}
            style={styles.iconButton}
            onPress={() => void onCancel()}
          >
            <Ionicons name="arrow-back" size={21} color={colors.navy} />
          </Pressable>
        </View>
        <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
          <Text style={styles.eyebrow}>{t('app.firstSignIn')}</Text>
          <Text style={styles.title}>{t('app.chooseYourPassword')}</Text>
          <Text style={styles.text}>{t('app.temporaryPasswordMustBeReplaced')}</Text>
          <Text style={styles.label}>{t('app.newPassword')}</Text>
          <TextInput
            style={styles.input}
            value={password}
            onChangeText={setPassword}
            secureTextEntry
            autoCapitalize="none"
            autoComplete="new-password"
            accessibilityLabel={t('app.newPassword')}
          />
          <Text style={styles.hint}>{t('app.useAtLeast12Characters')}</Text>
          <Text style={styles.label}>{t('app.confirmPassword')}</Text>
          <TextInput
            style={styles.input}
            value={confirmation}
            onChangeText={setConfirmation}
            secureTextEntry
            autoCapitalize="none"
            autoComplete="new-password"
            accessibilityLabel={t('app.confirmPassword')}
          />
          {error ? (
            <Text style={styles.error} accessibilityLiveRegion="polite">
              {error}
            </Text>
          ) : null}
          <Pressable
            accessibilityRole="button"
            style={styles.primary}
            disabled={busy}
            onPress={() => void save()}
          >
            {busy ? (
              <ActivityIndicator color="#fff" />
            ) : (
              <Text style={styles.primaryText}>{t('app.saveAndContinue')}</Text>
            )}
          </Pressable>
        </ScrollView>
      </SafeAreaView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#F7F4EE' },
  nav: { height: 62, paddingHorizontal: 20, justifyContent: 'center' },
  iconButton: {
    width: 44,
    height: 44,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.paper,
  },
  body: { flexGrow: 1, justifyContent: 'center', paddingHorizontal: 20, paddingBottom: 45 },
  eyebrow: { color: colors.accent, fontSize: 13, letterSpacing: 0.6, fontWeight: '800' },
  title: {
    color: colors.navy,
    fontFamily: 'Georgia',
    fontSize: 32,
    lineHeight: 40,
    marginTop: 7,
  },
  text: { color: colors.muted, fontSize: 16, lineHeight: 25, marginTop: 9, marginBottom: 26 },
  label: { color: colors.navy, fontSize: 14, fontWeight: '800', marginBottom: 7 },
  input: {
    height: 49,
    paddingHorizontal: 13,
    borderRadius: 11,
    borderWidth: 1,
    borderColor: colors.line,
    color: colors.navy,
    backgroundColor: '#fff',
    marginBottom: 6,
  },
  hint: { color: colors.muted, fontSize: 14, marginBottom: 16 },
  error: { color: colors.red, fontSize: 14, marginTop: 8 },
  primary: {
    minHeight: 52,
    marginTop: 18,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.blue,
  },
  primaryText: { color: '#fff', fontSize: 16, fontWeight: '800' },
});
