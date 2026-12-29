import { useEffect, useRef } from 'react';
import {
  ActivityIndicator,
  Animated,
  AppState,
  type AppStateStatus,
  Easing,
  StyleSheet,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import eliseLogo from '../../assets/logo-transparent.png';
import { t } from '../i18n';
import { colors } from '../theme';
import { Text } from '../ui/Text';

/** Shown for the second or two it takes to reach the home. */
export function BootScreen() {
  const breath = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const half = (toValue: number) =>
      Animated.timing(breath, {
        toValue,
        duration: 1400,
        easing: Easing.inOut(Easing.ease),
        isInteraction: false,
        useNativeDriver: true,
      });
    const loop = Animated.loop(Animated.sequence([half(1), half(0)]));
    loop.start();
    // An animation left running in the background would drain the battery.
    const appState = AppState.addEventListener('change', (state: AppStateStatus) => {
      if (state === 'active') loop.start();
      else loop.stop();
    });
    return () => {
      appState.remove();
      loop.stop();
    };
  }, [breath]);

  return (
    <SafeAreaView style={styles.screen}>
      <View style={styles.content}>
        <Animated.Image
          source={eliseLogo}
          style={[
            styles.logo,
            {
              transform: [
                { scale: breath.interpolate({ inputRange: [0, 1], outputRange: [1, 1.05] }) },
              ],
            },
          ]}
          resizeMode="contain"
          accessibilityLabel="Élise OS"
        />
        <Text style={styles.title}>{t('app.preparingYourSpace')}</Text>
        <Text style={styles.text}>{t('app.eliseIsBringingYourHome')}</Text>
        <ActivityIndicator
          color={colors.ink3}
          style={styles.spinner}
          accessibilityLabel={t('app.justAMoment')}
        />
      </View>
      <Text style={styles.footer}>{t('app.homeConnectionPeaceOfMind')}</Text>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, paddingHorizontal: 28, backgroundColor: colors.ground },
  content: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  logo: { width: 104, height: 104, marginBottom: 28 },
  title: {
    color: colors.ink,
    fontSize: 24,
    lineHeight: 30,
    fontWeight: '600',
    textAlign: 'center',
  },
  text: { color: colors.ink2, fontSize: 16, lineHeight: 24, marginTop: 8, textAlign: 'center' },
  spinner: { marginTop: 28 },
  footer: { color: colors.ink3, fontSize: 14, paddingBottom: 20, textAlign: 'center' },
});
