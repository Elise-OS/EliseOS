import { ArrowRight, ChevronRight, RotateCw } from 'lucide-react-native';
import { useEffect, useRef } from 'react';
import {
  ActivityIndicator,
  Keyboard,
  Pressable,
  type ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import type { DiscoveredServer } from '../discovery/types';
import { t } from '../i18n';
import { SetupNotice } from '../sensors/ui';
import { colors, radius } from '../theme';
import { fieldInput } from '../ui/Field';
import { Text, TextInput } from '../ui/Text';
import { HeaderButton, StartScreen, startStyles } from './StartScreen';

/** Finds the box at home: on the Wi-Fi, among the known ones, or by its address. */
export function DiscoveryScreen({
  found,
  remembered,
  searching,
  previewId,
  address,
  busy,
  error,
  onAddressChange,
  onConnect,
  onChoose,
  onRetry,
  onBack,
}: {
  found: DiscoveredServer[];
  remembered: DiscoveredServer[];
  /** No real box has answered yet. */
  searching: boolean;
  /** The guided tour of the setup, listed with the boxes. */
  previewId: string;
  address: string;
  busy: boolean;
  error: string;
  onAddressChange: (address: string) => void;
  onConnect: () => void;
  onChoose: (server: DiscoveredServer) => void;
  onRetry: () => void;
  onBack: () => void;
}) {
  const scrollRef = useRef<ScrollView | null>(null);
  useEffect(() => {
    const keyboard = Keyboard.addListener('keyboardDidShow', () => {
      requestAnimationFrame(() => scrollRef.current?.scrollToEnd({ animated: true }));
    });
    return () => keyboard.remove();
  }, []);

  const status = (server: DiscoveredServer, known: boolean) => {
    if (server.preparing)
      return t('app.gettingReady', { round: Math.round(server.preparation?.percent ?? 0) });
    if (server.setupRequired)
      return server.instanceId === previewId
        ? t('app.demoEliseOsNeedsSetup')
        : t('app.eliseOsNeedsSetup');
    if (known) return t('app.recentConnection');
    return server.source === 'tailscale' ? t('app.viaTailscale') : t('app.readyToConnect');
  };

  const list = (title: string, servers: DiscoveredServer[], known = false) =>
    servers.length ? (
      <View style={styles.block}>
        <Text style={startStyles.section}>{title}</Text>
        <View style={startStyles.card}>
          {servers.map((server, index) => (
            <Pressable
              key={server.instanceId}
              accessibilityRole="button"
              disabled={busy}
              onPress={() => onChoose(server)}
              style={({ pressed }) => [
                startStyles.row,
                styles.server,
                index > 0 && startStyles.divided,
                pressed && styles.pressed,
              ]}
            >
              <View style={startStyles.copy}>
                <Text style={startStyles.rowTitle}>{server.instanceName}</Text>
                <Text style={startStyles.rowText}>
                  {server.instanceId === previewId ? t('app.localPreviewNoDataIs') : server.url}
                </Text>
                <Text style={styles.status}>{status(server, known)}</Text>
              </View>
              <ChevronRight size={20} color={colors.ink3} strokeWidth={1.8} />
            </Pressable>
          ))}
        </View>
      </View>
    ) : null;

  return (
    <StartScreen
      name={t('app.homeConnection')}
      onBack={onBack}
      scrollRef={scrollRef}
      action={
        <HeaderButton label={t('app.searchAgain')} onPress={onRetry}>
          <RotateCw size={20} color={colors.ink} strokeWidth={1.8} />
        </HeaderButton>
      }
    >
      <Text style={startStyles.title}>
        {searching ? t('app.connectEliseToYourHome') : t('app.eliseHasBeenFound')}
      </Text>
      <Text style={startStyles.intro}>{t('app.yourPhoneLooksForElise')}</Text>
      {searching ? (
        <View style={styles.searching} accessibilityLiveRegion="polite">
          <ActivityIndicator color={colors.navy} />
          <View style={startStyles.copy}>
            <Text style={startStyles.rowTitle}>{t('app.searchingNow')}</Text>
            <Text style={startStyles.rowText}>{t('app.thisMayTakeAFew')}</Text>
          </View>
        </View>
      ) : null}
      {list(t('app.foundNow'), found)}
      {list(t('app.recentConnections'), remembered, true)}
      <View style={styles.block}>
        <View style={styles.addressCopy}>
          <Text style={startStyles.section}>{t('app.enterAnAddress')}</Text>
          <Text style={styles.hint}>{t('app.useYourServerSLocal')}</Text>
        </View>
        <View style={styles.address}>
          <TextInput
            style={[fieldInput, styles.input]}
            value={address}
            onChangeText={onAddressChange}
            onSubmitEditing={onConnect}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="url"
            returnKeyType="go"
            placeholder="http://192.168.1.55:8090"
            placeholderTextColor={colors.ink4}
            selectionColor={colors.blue}
            accessibilityLabel={t('app.serverAddress')}
          />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('app.connect')}
            disabled={busy}
            onPress={onConnect}
            style={({ pressed }) => [styles.go, pressed && styles.pressed]}
          >
            {busy ? (
              <ActivityIndicator color={colors.onDark} />
            ) : (
              <ArrowRight size={22} color={colors.onDark} strokeWidth={1.8} />
            )}
          </Pressable>
        </View>
        {error ? <SetupNotice tone="danger">{error}</SetupNotice> : null}
      </View>
    </StartScreen>
  );
}

const styles = StyleSheet.create({
  block: { marginTop: 32, gap: 14 },
  searching: { marginTop: 28, flexDirection: 'row', alignItems: 'center', gap: 16 },
  server: { minHeight: 92 },
  status: { color: colors.ink2, fontSize: 14, lineHeight: 20, fontWeight: '500' },
  addressCopy: { gap: 4 },
  hint: { color: colors.ink3, fontSize: 15, lineHeight: 22 },
  address: { flexDirection: 'row', gap: 10 },
  input: { flex: 1, minWidth: 0 },
  go: {
    width: 50,
    height: 50,
    borderRadius: radius.control,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.navy,
  },
  pressed: { opacity: 0.7 },
});
