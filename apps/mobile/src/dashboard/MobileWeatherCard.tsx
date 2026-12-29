import { Ionicons } from '@expo/vector-icons';
import type { ScreenSnapshot } from '@elise/contracts';
import { useEffect, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { mobileApi, type WeatherCity } from '../api';
import type { SavedServer } from '../discovery/types';
import { type Language, t } from '../i18n';
import { colors } from '../theme';
import { Text, TextInput } from '../ui/Text';

type Locale = Language;

export function MobileWeatherCard({
  server,
  token,
  locale,
  snapshot,
  onChanged,
}: {
  server: SavedServer;
  token: string;
  locale: Locale;
  snapshot?: ScreenSnapshot;
  onChanged: () => void;
}) {
  const [weatherOpen, setWeatherOpen] = useState(false);
  const [weatherQuery, setWeatherQuery] = useState('');
  const [selectedCity, setSelectedCity] = useState('');
  const [weatherSearch, setWeatherSearch] = useState<WeatherCity[]>([]);
  const [weatherBusy, setWeatherBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState('');
  const weatherCity = snapshot?.weather?.city ?? snapshot?.state.settings.weatherCity ?? '';
  const weather = snapshot?.weather;
  const canManage = Boolean(snapshot?.grant.administer);

  useEffect(() => {
    if (
      !weatherOpen ||
      !canManage ||
      weatherQuery.trim().length < 2 ||
      weatherQuery.trim() === selectedCity
    ) {
      setWeatherSearch([]);
      setWeatherBusy(false);
      return;
    }
    let active = true;
    const timer = setTimeout(() => {
      setWeatherBusy(true);
      void mobileApi
        .weatherCities(server, token, weatherQuery.trim())
        .then((cities) => {
          if (active) setWeatherSearch(cities);
        })
        .catch(() => {
          if (active) setNotice(t('mobileWeatherCard.citySearchIsTemporarilyUnavailable'));
        })
        .finally(() => {
          if (active) setWeatherBusy(false);
        });
    }, 250);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [canManage, locale, selectedCity, server.id, token, weatherOpen, weatherQuery]);

  const openWeather = () => {
    setNotice('');
    setWeatherQuery(weatherCity);
    setSelectedCity(weatherCity);
    setWeatherOpen(true);
  };

  const saveWeather = async () => {
    if (!snapshot?.grant.administer || !selectedCity || saving) return;
    setSaving(true);
    setNotice('');
    try {
      await mobileApi.updateScreenSettings(server, token, {
        ...snapshot.state.settings,
        weatherCity: selectedCity,
      });
      setWeatherOpen(false);
      onChanged();
    } catch {
      setNotice(t('mobileWeatherCard.theWeatherSettingsCouldNot'));
    } finally {
      setSaving(false);
    }
  };

  const badge = !snapshot
    ? t('mobileWeatherCard.loading')
    : weather
      ? t('mobileWeatherCard.available')
      : weatherCity
        ? t('mobileWeatherCard.unavailable')
        : t('mobileWeatherCard.setUp');

  return (
    <>
      <View style={s.card}>
        <View style={s.header}>
          <View style={s.headerIcon}>
            <Ionicons name="partly-sunny-outline" size={19} color={colors.blue} />
          </View>
          <View style={s.flex}>
            <Text style={s.eyebrow}>{t('mobileWeatherCard.homeWeather')}</Text>
            <Text style={s.title}>{t('mobileWeatherCard.weather')}</Text>
          </View>
          <Text style={[s.badge, !weather && s.badgeMuted]}>{badge}</Text>
        </View>

        {weatherCity ? (
          <View style={s.summary}>
            <View style={s.weatherIcon}>
              <Ionicons
                name={weatherIcon(weather?.weatherCode ?? 0)}
                size={25}
                color={colors.blue}
              />
            </View>
            <View style={s.flex}>
              <Text style={s.temperature}>
                {weather ? `${Math.round(weather.temperature)}°C` : '—'}
              </Text>
              <Text style={s.city}>{weatherCity}</Text>
              <Text style={s.body}>
                {weather
                  ? weatherText(weather.weatherCode)
                  : t('mobileWeatherCard.forecastIsUnavailableRightNow')}
              </Text>
              {weather?.minimum != null && weather.maximum != null ? (
                <Text style={s.caption}>
                  {t('mobileWeatherCard.low')} {Math.round(weather.minimum)}° ·{' '}
                  {t('mobileWeatherCard.high')} {Math.round(weather.maximum)}°
                </Text>
              ) : null}
            </View>
          </View>
        ) : (
          <Text style={s.body}>{t('mobileWeatherCard.chooseACityToShow')}</Text>
        )}

        <Text style={s.caption}>{t('mobileWeatherCard.theSelectedCityIsAlso')}</Text>

        {canManage ? (
          <Pressable style={s.configureButton} onPress={openWeather}>
            <Ionicons name="pencil-outline" size={16} color={colors.blue} />
            <Text style={s.configureLabel}>
              {weatherCity
                ? t('mobileWeatherCard.changeCity')
                : t('mobileWeatherCard.setUpWeather')}
            </Text>
          </Pressable>
        ) : (
          <Text style={s.caption}>{t('mobileWeatherCard.onlyAnAdministratorCanChange')}</Text>
        )}
      </View>

      <Modal
        visible={weatherOpen}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={() => setWeatherOpen(false)}
      >
        <View style={s.modalShell}>
          <View style={s.modalHeader}>
            <View>
              <Text style={s.eyebrow}>{t('mobileWeatherCard.homeAndTvWeather')}</Text>
              <Text style={s.modalTitle}>{t('mobileWeatherCard.chooseACity')}</Text>
            </View>
            <Pressable style={s.close} onPress={() => setWeatherOpen(false)}>
              <Ionicons name="close" size={22} color={colors.ink} />
            </Pressable>
          </View>
          <ScrollView contentContainerStyle={s.modalContent} keyboardShouldPersistTaps="handled">
            <Text style={s.body}>{t('mobileWeatherCard.theSelectedCityAlsoUpdates')}</Text>
            <TextInput
              style={s.input}
              autoFocus
              value={weatherQuery}
              onChangeText={(value) => {
                setWeatherQuery(value);
                setSelectedCity('');
                setNotice('');
              }}
              placeholder={t('mobileWeatherCard.eGOrleansTours')}
              placeholderTextColor={colors.ink4}
            />
            {weatherBusy ? <Text style={s.body}>{t('mobileWeatherCard.searching')}</Text> : null}
            {weatherSearch.map((city) => (
              <Pressable
                key={`${city.name}-${city.latitude}`}
                style={s.cityRow}
                onPress={() => {
                  setWeatherQuery(city.name);
                  setSelectedCity(city.name);
                  setWeatherSearch([]);
                }}
              >
                <Ionicons name="location-outline" size={18} color={colors.blue} />
                <View style={s.flex}>
                  <Text style={s.cityResult}>{city.name}</Text>
                  <Text style={s.caption}>{city.label}</Text>
                </View>
                <Ionicons name="chevron-forward" size={16} color={colors.ink3} />
              </Pressable>
            ))}
            {notice ? <Text style={s.notice}>{notice}</Text> : null}
            <Pressable
              disabled={!selectedCity || saving}
              style={[s.saveButton, (!selectedCity || saving) && s.disabled]}
              onPress={() => void saveWeather()}
            >
              <Text style={s.saveLabel}>
                {saving
                  ? t('mobileWeatherCard.saving')
                  : weatherCity
                    ? t('mobileWeatherCard.update')
                    : t('mobileWeatherCard.setUp2')}
              </Text>
            </Pressable>
          </ScrollView>
        </View>
      </Modal>
    </>
  );
}

function weatherIcon(code: number): React.ComponentProps<typeof Ionicons>['name'] {
  if (code === 0) return 'sunny-outline';
  if (code <= 2) return 'partly-sunny-outline';
  if ([45, 48].includes(code)) return 'cloud-outline';
  if ([71, 73, 75, 77, 85, 86].includes(code)) return 'snow-outline';
  if (code >= 95) return 'thunderstorm-outline';
  return 'rainy-outline';
}

function weatherText(code: number) {
  if (code === 0) return t('mobileWeatherCard.clearSky');
  if (code <= 2) return t('mobileWeatherCard.partlyCloudy');
  if (code === 3) return t('mobileWeatherCard.cloudy');
  if ([45, 48].includes(code)) return t('mobileWeatherCard.fog');
  if ([71, 73, 75, 77, 85, 86].includes(code)) return t('mobileWeatherCard.snow');
  if (code >= 95) return t('mobileWeatherCard.thunderstorm');
  return t('mobileWeatherCard.rain');
}

const s = StyleSheet.create({
  card: {
    padding: 16,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
  },
  header: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  headerIcon: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.blueSoft,
  },
  flex: { flex: 1 },
  eyebrow: { color: colors.blue, fontSize: 13, fontWeight: '600' },
  title: { marginTop: 4, color: colors.ink, fontSize: 16, fontWeight: '600' },
  badge: {
    maxWidth: 100,
    paddingHorizontal: 8,
    paddingVertical: 5,
    overflow: 'hidden',
    borderRadius: 12,
    color: colors.ok,
    backgroundColor: colors.okSoft,
    fontSize: 13,
    fontWeight: '600',
    textAlign: 'center',
  },
  badgeMuted: { color: colors.blue, backgroundColor: colors.blueSoft },
  summary: { marginTop: 14, flexDirection: 'row', alignItems: 'center', gap: 12 },
  weatherIcon: {
    width: 48,
    height: 48,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.blueSoft,
  },
  temperature: { color: colors.ink, fontSize: 24 },
  city: { color: colors.ink, fontSize: 13, fontWeight: '600' },
  body: { marginTop: 12, color: colors.ink3, fontSize: 13, lineHeight: 21 },
  caption: { marginTop: 5, color: colors.ink3, fontSize: 13, lineHeight: 18 },
  configureButton: {
    minHeight: 40,
    marginTop: 13,
    paddingHorizontal: 11,
    borderRadius: 11,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    backgroundColor: colors.blueSoft,
  },
  configureLabel: { color: colors.blue, fontSize: 13, fontWeight: '600' },
  modalShell: { flex: 1, backgroundColor: colors.ground },
  modalHeader: {
    minHeight: 74,
    paddingHorizontal: 18,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  modalTitle: { marginTop: 5, color: colors.ink, fontSize: 19, fontWeight: '600' },
  close: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface,
  },
  modalContent: { padding: 18, paddingBottom: 32, gap: 12 },
  input: {
    minHeight: 43,
    paddingHorizontal: 10,
    borderRadius: 11,
    borderWidth: 1,
    borderColor: colors.line,
    color: colors.ink,
    backgroundColor: colors.surface,
    fontSize: 13,
  },
  cityRow: {
    minHeight: 58,
    paddingHorizontal: 10,
    borderRadius: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    backgroundColor: colors.surface,
  },
  cityResult: { color: colors.ink, fontSize: 14, fontWeight: '600' },
  notice: { color: colors.alert, fontSize: 13, lineHeight: 19 },
  saveButton: {
    minHeight: 43,
    marginTop: 5,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.navy,
  },
  saveLabel: { color: colors.onDark, fontSize: 13, fontWeight: '600' },
  disabled: { opacity: 0.45 },
});
