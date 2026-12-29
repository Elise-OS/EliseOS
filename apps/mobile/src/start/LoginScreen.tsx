import { Check, ShieldCheck } from 'lucide-react-native';
import { Image, Pressable, StyleSheet, View } from 'react-native';
import eliseLogo from '../../assets/logo-transparent.png';
import { isTailscaleUrl } from '../discovery/helpers';
import type { SavedServer } from '../discovery/types';
import { t } from '../i18n';
import { PrimaryButton, SetupNotice } from '../sensors/ui';
import { colors } from '../theme';
import { Field } from '../ui/Field';
import { Text } from '../ui/Text';
import { StartScreen, startStyles } from './StartScreen';

export type LoginOption = { id: string; displayName: string; identifier: string };

const initials = (name: string) =>
  name
    .split(' ')
    .map((part) => part[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

/** Who opens the home: their name in the list, then their password. */
export function LoginScreen({
  server,
  options,
  identifier,
  password,
  busy,
  error,
  onIdentifierChange,
  onPasswordChange,
  onSubmit,
  onBack,
}: {
  server: SavedServer;
  options: LoginOption[];
  identifier: string;
  password: string;
  busy: boolean;
  error: string;
  onIdentifierChange: (identifier: string) => void;
  onPasswordChange: (password: string) => void;
  onSubmit: () => void;
  onBack: () => void;
}) {
  return (
    <StartScreen
      name={t('app.signIn')}
      onBack={onBack}
      footer={
        <PrimaryButton
          label={t('app.signIn')}
          busy={busy}
          disabled={!identifier || password.length < 12}
          onPress={onSubmit}
        />
      }
    >
      <Image source={eliseLogo} style={styles.logo} resizeMode="contain" />
      <Text style={startStyles.title}>{server.instanceName}</Text>
      <View style={styles.connection}>
        <ShieldCheck size={18} color={colors.ink3} strokeWidth={1.8} />
        <Text style={styles.connectionText}>
          {isTailscaleUrl(server.url)
            ? t('app.securePrivateConnectionThroughTailscale')
            : t('app.directConnectionToYourLocal')}
          {'\n'}
          {server.url}
        </Text>
      </View>
      <View style={styles.form}>
        {options.length ? (
          <View style={styles.who}>
            <Text style={startStyles.section}>{t('app.whoAreYou')}</Text>
            <View style={startStyles.card}>
              {options.map((option, index) => {
                const selected = identifier === option.identifier;
                return (
                  <Pressable
                    key={option.id}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: selected }}
                    onPress={() => onIdentifierChange(option.identifier)}
                    style={({ pressed }) => [
                      startStyles.row,
                      index > 0 && startStyles.divided,
                      pressed && styles.pressed,
                    ]}
                  >
                    <View style={[styles.avatar, selected && styles.avatarOn]}>
                      <Text style={[styles.initials, selected && styles.initialsOn]}>
                        {initials(option.displayName)}
                      </Text>
                    </View>
                    <View style={startStyles.copy}>
                      <Text style={startStyles.rowTitle}>{option.displayName}</Text>
                      <Text style={startStyles.rowText}>{option.identifier}</Text>
                    </View>
                    {selected ? <Check size={22} color={colors.navy} strokeWidth={2.2} /> : null}
                  </Pressable>
                );
              })}
            </View>
          </View>
        ) : (
          <Field
            label={t('app.whoAreYou')}
            value={identifier}
            onChangeText={onIdentifierChange}
            autoCapitalize="none"
            autoComplete="username"
            placeholder={t('app.username')}
          />
        )}
        {identifier ? (
          <Field
            label={t('app.password')}
            value={password}
            onChangeText={onPasswordChange}
            onSubmitEditing={onSubmit}
            secureTextEntry
            autoCapitalize="none"
            autoComplete="current-password"
            autoFocus={options.length > 0}
            returnKeyType="go"
          />
        ) : null}
        {error ? <SetupNotice tone="danger">{error}</SetupNotice> : null}
      </View>
    </StartScreen>
  );
}

const styles = StyleSheet.create({
  logo: { width: 64, height: 64, marginBottom: 20 },
  connection: { marginTop: 10, flexDirection: 'row', gap: 10 },
  connectionText: { flex: 1, color: colors.ink3, fontSize: 14, lineHeight: 20 },
  form: { marginTop: 32, gap: 24 },
  who: { gap: 14 },
  avatar: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.fill2,
  },
  avatarOn: { backgroundColor: colors.navy },
  initials: { color: colors.ink, fontSize: 15, fontWeight: '600' },
  initialsOn: { color: colors.onDark },
  pressed: { opacity: 0.7 },
});
