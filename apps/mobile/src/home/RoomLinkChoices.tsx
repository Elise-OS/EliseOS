import {
  areRoomsLinked,
  linkCandidates,
  toggleRoomLink,
  type HomeSetup,
  type HomeSetupRoom,
} from '@elise/contracts';
import { Check } from 'lucide-react-native';
import { Pressable, StyleSheet, View } from 'react-native';
import { t } from '../i18n';
import { colors, radius } from '../theme';
import { Text } from '../ui/Text';
import { roomIcon } from './room-icons';

/** One room to tick, large enough for any thumb. */
export function RoomChoice({
  room,
  checked,
  single = false,
  onPress,
}: {
  room: Pick<HomeSetupRoom, 'kind' | 'name'>;
  checked: boolean;
  /** Only one room can be the answer. */
  single?: boolean;
  onPress: () => void;
}) {
  const Icon = roomIcon(room);
  return (
    <Pressable
      accessibilityRole={single ? 'radio' : 'checkbox'}
      accessibilityState={{ checked }}
      accessibilityLabel={room.name}
      onPress={onPress}
      style={({ pressed }) => [
        styles.choice,
        checked && styles.choiceOn,
        pressed && styles.pressed,
      ]}
    >
      <Icon size={22} strokeWidth={1.8} color={checked ? colors.blue : colors.ink2} />
      <Text style={styles.name}>{room.name}</Text>
      <View style={[styles.box, single && styles.boxRound, checked && styles.boxOn]}>
        {checked ? <Check size={15} strokeWidth={3} color={colors.onDark} /> : null}
      </View>
    </Pressable>
  );
}

/** Tick the rooms one walks into from this one. Those of another floor are reached by the stairs. */
export function RoomLinkChoices({
  setup,
  roomId,
  onChange,
}: {
  setup: HomeSetup;
  roomId: string;
  onChange: (setup: HomeSetup) => void;
}) {
  const ownFloorId = setup.rooms.find(({ id }) => id === roomId)?.floorId;
  return (
    <View style={styles.floors}>
      {linkCandidates(setup, roomId).map(({ floor, rooms }) => (
        <View key={floor.id} style={styles.choices}>
          {floor.id === ownFloorId ? null : (
            <Text accessibilityRole="header" style={styles.floor}>
              {t('homeConfig.links.byStairs', { floor: floor.name })}
            </Text>
          )}
          {rooms.map((room) => (
            <RoomChoice
              key={room.id}
              room={room}
              checked={areRoomsLinked(setup, roomId, room.id)}
              onPress={() => onChange(toggleRoomLink(setup, roomId, room.id))}
            />
          ))}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  floors: { alignSelf: 'stretch', gap: 24 },
  choices: { alignSelf: 'stretch', gap: 8 },
  floor: { color: colors.ink2, fontSize: 15, fontWeight: '600', marginBottom: 2 },
  choice: {
    minHeight: 54,
    paddingVertical: 10,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    borderRadius: radius.control,
    borderWidth: 1,
    borderColor: colors.lineStrong,
    backgroundColor: colors.surface,
  },
  choiceOn: { borderColor: colors.blue, backgroundColor: colors.blueSoft },
  pressed: { opacity: 0.7 },
  name: { flex: 1, color: colors.ink, fontSize: 16, fontWeight: '500' },
  box: {
    width: 24,
    height: 24,
    borderRadius: 7,
    borderWidth: 1.5,
    borderColor: colors.lineStrong,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface,
  },
  boxRound: { borderRadius: 12 },
  boxOn: { borderColor: colors.blue, backgroundColor: colors.blue },
});
