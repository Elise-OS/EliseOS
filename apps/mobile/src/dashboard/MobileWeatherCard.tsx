import type { ScreenSnapshot } from '@elise/contracts';
import {
  Cloud,
  CloudFog,
  CloudLightning,
  CloudRain,
  CloudSnow,
  CloudSun,
  MapPin,
  Pencil,
  Sun,
  type LucideIcon,
} from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { mobileApi, type WeatherCity } from '../api';
import type { SavedServer } from '../discovery/types';
import { type Language, t } from '../i18n';
import { PrimaryButton, SecondaryButton } from '../sensors/ui';
import { colors } from '../theme';
import { fieldInput } from '../ui/Field';
import { BottomSheet, Row, StateText } from '../ui/panel';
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
  const WeatherIcon = weatherIcon(weather?.weatherCode ?? 0);

  return (
    <View style={s.section}>
      <View style={s.header}>
        <Text accessibilityRole="header" style={s.title}>
          {t('mobileWeatherCard.homeWeather')}
        </Text>
        <StateText label={badge} tone={weather ? 'ok' : 'neutral'} />
      </View>

      {weatherCity ? (
        <View style={s.summary}>
          <WeatherIcon size={30} strokeWidth={1.6} color={colors.ink2} />
          <Text style={s.temperature}>
            {weather ? `${Math.round(weather.temperature)}°C` : '—'}
          </Text>
          <View style={s.flex}>
            <Text style={s.city}>{weatherCity}</Text>
            <Text style={s.body}>
              {weather
                ? weatherText(weather.weatherCode)
                : t('mobileWeatherCard.forecastIsUnavailableRightNow')}
            </Text>
            {weather?.minimum != null && weather.maximum != null ? (
              <Text style={s.body}>
                {t('mobileWeatherCard.low')} {Math.round(weather.minimum)}° ·{' '}
                {t('mobileWeatherCard.high')} {Math.round(weather.maximum)}°
              </Text>
            ) : null}
          </View>
        </View>
      ) : (
        <Text style={s.body}>{t('mobileWeatherCard.chooseACityToShow')}</Text>
      )}

      <Text style={s.body}>{t('mobileWeatherCard.theSelectedCityIsAlso')}</Text>

      {canManage ? (
        <SecondaryButton
          label={
            weatherCity ? t('mobileWeatherCard.changeCity') : t('mobileWeatherCard.setUpWeather')
          }
          icon={<Pencil size={18} strokeWidth={1.8} color={colors.ink} />}
          onPress={openWeather}
        />
      ) : (
        <Text style={s.body}>{t('mobileWeatherCard.onlyAnAdministratorCanChange')}</Text>
      )}

      <BottomSheet
        visible={weatherOpen}
        title={t('mobileWeatherCard.chooseACity')}
        detail={t('mobileWeatherCard.theSelectedCityAlsoUpdates')}
        onClose={() => setWeatherOpen(false)}
        locked={saving}
        footer={
          <PrimaryButton
            label={
              saving
                ? t('mobileWeatherCard.saving')
                : weatherCity
                  ? t('mobileWeatherCard.update')
                  : t('mobileWeatherCard.setUp2')
            }
            disabled={!selectedCity || saving}
            onPress={() => void saveWeather()}
          />
        }
      >
        <TextInput
          accessibilityLabel={t('mobileWeatherCard.chooseACity')}
          style={fieldInput}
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
        {weatherSearch.length ? (
          <View>
            {weatherSearch.map((city, index) => (
              <Row
                key={`${city.name}-${city.latitude}`}
                first={index === 0}
                icon={MapPin}
                title={city.name}
                detail={city.label}
                onPress={() => {
                  setWeatherQuery(city.name);
                  setSelectedCity(city.name);
                  setWeatherSearch([]);
                }}
              />
            ))}
          </View>
        ) : null}
        {notice ? (
          <Text accessibilityRole="alert" style={s.notice}>
            {notice}
          </Text>
        ) : null}
      </BottomSheet>
    </View>
  );
}

function weatherIcon(code: number): LucideIcon {
  if (code === 0) return Sun;
  if (code <= 2) return CloudSun;
  if (code === 3) return Cloud;
  if ([45, 48].includes(code)) return CloudFog;
  if ([71, 73, 75, 77, 85, 86].includes(code)) return CloudSnow;
  if (code >= 95) return CloudLightning;
  return CloudRain;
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
  section: { paddingTop: 18, borderTopWidth: 1, borderTopColor: colors.line, gap: 12 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  flex: { flex: 1 },
  title: { flexShrink: 1, color: colors.ink, fontSize: 16, lineHeight: 22, fontWeight: '600' },
  summary: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  temperature: { color: colors.ink, fontSize: 28, lineHeight: 34, fontWeight: '600' },
  city: { color: colors.ink, fontSize: 16, lineHeight: 22, fontWeight: '600' },
  body: { color: colors.ink3, fontSize: 14, lineHeight: 20 },
  notice: { color: colors.alert, fontSize: 15, lineHeight: 21 },
});
