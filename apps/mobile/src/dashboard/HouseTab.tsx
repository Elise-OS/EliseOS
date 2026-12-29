import type { HomePlan, SensorDevice } from '@elise/contracts';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import type { CameraItem } from '../api';
import type { SavedServer } from '../discovery/types';
import type { HomeConfigurationTarget } from '../home/HomeConfigurationSheet';
import { HomeSetupInvite } from '../home/HomeSetupInvite';
import { t } from '../i18n';
import { NightPathCard } from '../nightPath/NightPathCard';
import { AddSensorSheet, type SensorFlowApi } from '../sensors/AddSensorFlow';
import { colors } from '../theme';
import { Card, CardTitle, PageTitle, toneColor, type Tone } from '../ui/panel';
import { Text } from '../ui/Text';
import { MobileHomePlanPanel } from './MobileHomePlanPanel';
import { TabScreen } from './TabScreen';

function sensorHealth(device: SensorDevice): 'ONLINE' | 'DEGRADED' | 'OFFLINE' {
  const primary = device.capabilities.filter((capability) => capability.primary);
  const statuses = (primary.length > 0 ? primary : device.capabilities).map(({ status }) => status);
  if (!device.enabled || statuses.every((status) => status === 'OFFLINE')) return 'OFFLINE';
  return statuses.every((status) => status === 'ONLINE') ? 'ONLINE' : 'DEGRADED';
}

/** The home room by room, the night path, and whether its equipment answers. */
export function HouseTab({
  cameras,
  sensorDevices,
  homePlan,
  imageBaseUrl,
  homePlanLoading,
  homePlanError,
  protocols,
  server,
  token,
  canConfigure,
  needsHomeSetup,
  onConfigureHome,
  sensorApi,
  residentFirstName,
  canManageNightPaths,
  onSensorsChanged,
  onRefresh,
}: {
  server: SavedServer;
  token: string;
  canConfigure: boolean;
  needsHomeSetup: boolean;
  onConfigureHome: (target: HomeConfigurationTarget) => void;
  sensorApi: SensorFlowApi;
  residentFirstName: string;
  canManageNightPaths: boolean;
  onSensorsChanged: () => void;
  cameras: CameraItem[];
  sensorDevices: SensorDevice[] | undefined;
  homePlan: HomePlan | undefined;
  imageBaseUrl: string;
  homePlanLoading: boolean;
  homePlanError: boolean;
  protocols: Array<{ id: string; available: boolean; native: boolean }>;
  onRefresh: () => void;
}) {
  const [roomDetailOpen, setRoomDetailOpen] = useState(false);
  const [addingSensor, setAddingSensor] = useState<{ roomId?: string } | null>(null);
  const count = (health: ReturnType<typeof sensorHealth>) =>
    sensorDevices?.filter((device) => sensorHealth(device) === health).length;
  const degraded = count('DEGRADED');
  const offline = count('OFFLINE');
  const zigbee = protocols.find(({ id }) => id === 'zigbee')?.available;
  return (
    <TabScreen onRefresh={onRefresh}>
      {!roomDetailOpen && <PageTitle title={t('dashboardApp.theHome2')} />}
      {homePlan && needsHomeSetup ? (
        <HomeSetupInvite
          resume={homePlan.levels.some(({ rooms }) => rooms.length > 0)}
          onStart={canConfigure ? () => onConfigureHome('SETUP') : undefined}
        />
      ) : (
        <MobileHomePlanPanel
          plan={homePlan}
          sensorDevices={sensorDevices}
          cameras={cameras}
          imageBaseUrl={imageBaseUrl}
          loading={homePlanLoading}
          error={homePlanError}
          onRefresh={onRefresh}
          onRoomDetailChange={setRoomDetailOpen}
          onAddSensor={
            canConfigure && homePlan
              ? (roomId) => setAddingSensor(roomId ? { roomId } : {})
              : undefined
          }
          onManageRooms={canConfigure ? () => onConfigureHome('MANAGE') : undefined}
          onEditRoom={canConfigure ? (roomId) => onConfigureHome({ roomId }) : undefined}
        />
      )}
      {addingSensor && homePlan ? (
        <AddSensorSheet
          plan={homePlan}
          devices={sensorDevices ?? []}
          api={sensorApi}
          initialRoomId={addingSensor.roomId}
          onClose={() => setAddingSensor(null)}
          onInstalled={onSensorsChanged}
        />
      ) : null}
      {!roomDetailOpen && !canConfigure && homePlan && !needsHomeSetup ? (
        <Text style={styles.hint}>{t('mobileSensors.adminOnly')}</Text>
      ) : null}
      {!roomDetailOpen && homePlan ? (
        <NightPathCard
          server={server}
          token={token}
          resident={residentFirstName}
          canManage={canManageNightPaths}
        />
      ) : null}
      {!roomDetailOpen && (
        <Card rows>
          <CardTitle title={t('dashboardApp.homeEquipment')} />
          <Line first label={t('dashboardApp.online')} value={count('ONLINE') ?? '—'} />
          <Line
            label={t('dashboardApp.degraded')}
            value={degraded ?? '—'}
            tone={degraded ? 'warn' : 'neutral'}
          />
          <Line
            label={t('dashboardApp.offline')}
            value={offline ?? '—'}
            tone={offline ? 'alert' : 'neutral'}
          />
          <Line
            label={t('dashboardApp.camerasAvailable')}
            value={cameras.filter((camera) => camera.status === 'ONLINE').length}
          />
          <Line
            label={t('dashboardApp.zigbeeNetwork')}
            value={zigbee ? t('dashboardApp.available') : t('dashboardApp.toSetUp')}
          />
        </Card>
      )}
    </TabScreen>
  );
}

function Line({
  label,
  value,
  tone = 'neutral',
  first = false,
}: {
  label: string;
  value: number | string;
  tone?: Tone;
  first?: boolean;
}) {
  return (
    <View style={[styles.line, !first && styles.divided]}>
      <Text style={styles.label}>{label}</Text>
      <Text style={[styles.value, tone !== 'neutral' && { color: toneColor(tone) }]}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  hint: { color: colors.ink3, fontSize: 15, lineHeight: 21, textAlign: 'center' },
  line: {
    minHeight: 48,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  divided: { borderTopWidth: 1, borderTopColor: colors.line },
  label: { flex: 1, color: colors.ink2, fontSize: 16, lineHeight: 22 },
  value: { color: colors.ink, fontSize: 16, lineHeight: 22, fontWeight: '600' },
});
