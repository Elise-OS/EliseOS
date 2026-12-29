import type { HomeSetup } from '@elise/contracts';
import { StyleSheet, View } from 'react-native';
import { t } from '../i18n';
import { PrimaryButton, SetupNotice, SetupPage, type SetupDirection } from '../sensors/ui';
import { colors } from '../theme';
import { Text } from '../ui/Text';
import { NameField } from './NameField';
import { RoomList } from './RoomList';

/** « Gérer mon logement »: the rooms of a home already set up, and the rooms they lead to. */
export function HomeManagement({
  setup,
  sensorCount,
  homeName,
  busy,
  error,
  direction,
  onRename,
  onSave,
  onRoom,
  onAdd,
}: {
  setup: HomeSetup;
  sensorCount: (roomId: string) => number;
  homeName: string | undefined;
  busy: boolean;
  error: string;
  direction: SetupDirection;
  onRename: (name: string) => void;
  onSave: (setup: HomeSetup) => void;
  onRoom: (roomId: string) => void;
  onAdd: () => void;
}) {
  return (
    <SetupPage
      pageKey="MANAGE"
      direction={direction}
      title={t('homeConfig.manage.title')}
      subtitle={t('homeConfig.manage.text')}
      footer={
        <>
          {error ? <SetupNotice tone="danger">{error}</SetupNotice> : null}
          <PrimaryButton label={t('homeConfig.manage.addRoom')} busy={busy} onPress={onAdd} />
        </>
      }
    >
      {homeName === undefined ? null : (
        <View style={styles.field}>
          <Text style={styles.label}>{t('homeConfig.manage.homeName')}</Text>
          <NameField label={t('homeConfig.manage.homeName')} value={homeName} onSave={onRename} />
        </View>
      )}
      {setup.rooms.length ? (
        <RoomList
          setup={setup}
          onSelect={onRoom}
          floorHeading={(floor) => (
            <View style={styles.floor}>
              <NameField
                label={t('homeConfig.manage.floorName', { name: floor.name })}
                value={floor.name}
                onSave={(name) =>
                  onSave({
                    ...setup,
                    floors: setup.floors.map((item) =>
                      item.id === floor.id ? { ...item, name } : item,
                    ),
                  })
                }
              />
            </View>
          )}
          details={(roomId) => {
            const count = sensorCount(roomId);
            return count ? t('homeConfig.manage.sensors', { count }) : '';
          }}
        />
      ) : (
        <Text style={styles.empty}>{t('homeConfig.manage.empty')}</Text>
      )}
    </SetupPage>
  );
}

const styles = StyleSheet.create({
  field: { alignSelf: 'stretch', gap: 6 },
  label: { color: colors.ink, fontSize: 14, fontWeight: '600' },
  floor: { marginBottom: 12 },
  empty: { color: colors.ink3, fontSize: 16, lineHeight: 23 },
});
