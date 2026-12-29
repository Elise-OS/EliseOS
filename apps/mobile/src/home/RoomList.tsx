import { linkedRooms, unreachedRooms, type HomeSetup } from '@elise/contracts';
import { ChevronRight, DoorOpen } from 'lucide-react-native';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { t } from '../i18n';
import { colors } from '../theme';
import { Text } from '../ui/Text';
import { roomLinksText } from './home-text';
import { roomIcon } from './room-icons';

/** Every room, floor by floor, with the rooms it leads to. Touching one corrects it. */
export function RoomList({
  setup,
  onSelect,
  floorHeading,
  details,
}: {
  setup: HomeSetup;
  onSelect: (roomId: string) => void;
  floorHeading?: ((floor: HomeSetup['floors'][number]) => ReactNode) | undefined;
  details?: ((roomId: string) => string) | undefined;
}) {
  const unreached = new Set(
    setup.rooms.length > 1 ? unreachedRooms(setup).map(({ id }) => id) : [],
  );
  const floors = setup.floors
    .map((floor) => ({ floor, rooms: setup.rooms.filter(({ floorId }) => floorId === floor.id) }))
    .filter(({ rooms }) => rooms.length > 0);
  return (
    <View style={styles.floors}>
      {floors.map(({ floor, rooms }) => (
        <View key={floor.id}>
          {floors.length > 1
            ? (floorHeading?.(floor) ?? (
                <Text accessibilityRole="header" style={styles.floor}>
                  {floor.name}
                </Text>
              ))
            : null}
          <View style={styles.rooms}>
            {rooms.map((room) => {
              const Icon = roomIcon(room);
              const missing = unreached.has(room.id);
              const links =
                setup.rooms.length < 2
                  ? ''
                  : !missing
                    ? roomLinksText(setup, room.id)
                    : linkedRooms(setup, room.id).length
                      ? t('homeConfig.review.cutOff')
                      : t('homeConfig.review.alone');
              const more = details?.(room.id) ?? '';
              const frontDoor = room.id === setup.entranceRoomId;
              return (
                <Pressable
                  key={room.id}
                  accessibilityRole="button"
                  accessibilityLabel={[
                    room.name,
                    frontDoor ? t('homeConfig.review.frontDoor') : '',
                    links,
                    more,
                  ]
                    .filter(Boolean)
                    .join('. ')}
                  onPress={() => onSelect(room.id)}
                  style={({ pressed }) => [styles.room, pressed && styles.pressed]}
                >
                  <Icon size={22} strokeWidth={1.8} color={colors.ink2} />
                  <View style={styles.copy}>
                    <View style={styles.heading}>
                      <Text style={styles.name}>{room.name}</Text>
                      {frontDoor ? (
                        <View style={styles.door}>
                          <DoorOpen size={15} strokeWidth={1.8} color={colors.ink3} />
                          <Text style={styles.doorText}>{t('homeConfig.review.frontDoor')}</Text>
                        </View>
                      ) : null}
                    </View>
                    {links ? (
                      <Text style={[styles.detail, missing && styles.missing]}>{links}</Text>
                    ) : null}
                    {more ? <Text style={styles.detail}>{more}</Text> : null}
                  </View>
                  {missing ? <Text style={styles.link}>{t('homeConfig.review.link')}</Text> : null}
                  <ChevronRight size={18} color={colors.ink4} />
                </Pressable>
              );
            })}
          </View>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  floors: { alignSelf: 'stretch', gap: 28 },
  floor: { color: colors.ink, fontSize: 20, lineHeight: 26, fontWeight: '600', marginBottom: 12 },
  rooms: { borderTopWidth: 1, borderColor: colors.line },
  room: {
    minHeight: 64,
    paddingVertical: 13,
    paddingHorizontal: 2,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
    borderBottomWidth: 1,
    borderColor: colors.line,
  },
  pressed: { backgroundColor: colors.fill },
  copy: { flex: 1, gap: 2 },
  heading: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 12 },
  name: { color: colors.ink, fontSize: 16, lineHeight: 22, fontWeight: '600' },
  door: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  doorText: { color: colors.ink3, fontSize: 14, fontWeight: '500' },
  detail: { color: colors.ink3, fontSize: 14, lineHeight: 20 },
  missing: { color: colors.warn, fontWeight: '600' },
  link: { color: colors.blue, fontSize: 15, fontWeight: '600' },
});
