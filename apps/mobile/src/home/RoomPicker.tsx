import {
  addSetupFloor,
  HOME_ROOM_KINDS,
  isRoomNameTaken,
  nextFloorNumber,
  removeSetupRoom,
  type HomeSetup,
  type HomeSetupRoom,
} from '@elise/contracts';
import { Minus, Plus, X } from 'lucide-react-native';
import { useState } from 'react';
import { Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { t } from '../i18n';
import { SecondaryButton, SetupSegmented } from '../sensors/ui';
import { colors, radius } from '../theme';
import { Text, TextInput } from '../ui/Text';
import { addKind, floorLabel, roomKindLabel } from './home-text';
import { QuietButton } from './QuietButton';
import { roomIcon } from './room-icons';

/** « Quelles pièces y a-t-il ? »: one touch adds a room, on the floor being looked at. */
export function RoomPicker({
  setup,
  onChange,
  naming,
  onNaming,
}: {
  setup: HomeSetup;
  onChange: (setup: HomeSetup) => void;
  naming: boolean;
  onNaming: (open: boolean) => void;
}) {
  const { width, fontScale } = useWindowDimensions();
  const [floorId, setFloorId] = useState(
    () => setup.floors.find(({ floor }) => floor === 0)?.id ?? setup.floors[0].id,
  );
  const [other, setOther] = useState<string | null>(null);
  const current = setup.floors.find(({ id }) => id === floorId) ?? setup.floors[0];
  const here = setup.rooms.filter((room) => room.floorId === current.id);
  const listed = new Set<string>(HOME_ROOM_KINDS);
  const picks: { key: string; kind: string; label: string; rooms: HomeSetupRoom[] }[] = [
    ...HOME_ROOM_KINDS.map((kind) => ({
      key: kind,
      kind,
      label: roomKindLabel(kind),
      rooms: here.filter((room) => room.kind === kind),
    })),
    ...here
      .filter(({ kind }) => !listed.has(kind))
      .map((room) => ({ key: room.id, kind: room.kind, label: room.name, rooms: [room] })),
  ];
  const slot = { width: width / fontScale < 340 ? '50%' : '33.333%' } as const;
  const addFloor = (direction: 'UP' | 'DOWN') => {
    const floor = nextFloorNumber(setup, direction);
    if (floor === null) return;
    const next = addSetupFloor(setup, floor, floorLabel(floor));
    onChange(next);
    setFloorId(next.floors.find((item) => item.floor === floor)!.id);
  };
  const addOther = () => {
    if (!other?.trim()) return;
    onChange(addKind(setup, 'OTHER', current.id, other));
    setOther(null);
  };

  return (
    <View style={styles.picker}>
      {setup.floors.length > 1 ? (
        <SetupSegmented
          label={t('homeConfig.rooms.floors')}
          value={current.id}
          onChange={setFloorId}
          options={setup.floors.map((floor) => ({
            value: floor.id,
            label: floor.name,
            count: setup.rooms.filter((room) => room.floorId === floor.id).length,
          }))}
        />
      ) : null}
      {here.length ? null : <Text style={styles.empty}>{t('homeConfig.rooms.emptyFloor')}</Text>}
      <View style={styles.grid} accessibilityLabel={t('homeConfig.rooms.pick')}>
        {picks.map(({ key, kind, label, rooms }) => {
          const Icon = roomIcon({ kind, name: label });
          const last = rooms.at(-1);
          const unique = !listed.has(kind);
          const tint = last ? colors.blue : colors.ink2;
          return (
            <View key={key} style={[styles.slot, slot]}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={
                  unique
                    ? label
                    : [t('homeConfig.rooms.add', { room: label }), rooms.length || '']
                        .filter(Boolean)
                        .join(', ')
                }
                accessibilityState={{ selected: !!last }}
                disabled={unique}
                onPress={() => onChange(addKind(setup, kind, current.id))}
                style={({ pressed }) => [
                  styles.tile,
                  last && styles.tileOn,
                  pressed && styles.pressed,
                ]}
              >
                <View style={styles.tileTop}>
                  <Icon size={24} strokeWidth={1.7} color={tint} />
                  {rooms.length > 1 ? (
                    <View style={styles.count}>
                      <Text style={styles.countText}>{rooms.length}</Text>
                    </View>
                  ) : null}
                </View>
                <Text style={[styles.label, last && styles.labelOn]}>{label}</Text>
                {last ? null : (
                  <View style={styles.corner} pointerEvents="none">
                    <Plus size={18} strokeWidth={1.8} color={colors.ink3} />
                  </View>
                )}
              </Pressable>
              {last ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t('homeConfig.rooms.remove', { name: last.name })}
                  onPress={() => onChange(removeSetupRoom(setup, last.id))}
                  style={({ pressed }) => [styles.minus, pressed && styles.pressed]}
                >
                  <Minus size={18} strokeWidth={2.2} color={colors.blue} />
                </Pressable>
              ) : null}
            </View>
          );
        })}
        {other === null ? (
          <View style={[styles.slot, slot]}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('homeConfig.rooms.other')}
              onPress={() => setOther('')}
              style={({ pressed }) => [styles.tile, styles.tileOther, pressed && styles.pressed]}
            >
              <Plus size={24} strokeWidth={1.7} color={colors.ink2} />
              <Text style={styles.label}>{t('homeConfig.rooms.other')}</Text>
            </Pressable>
          </View>
        ) : null}
      </View>
      {other === null ? null : (
        <View style={styles.otherForm}>
          <TextInput
            autoFocus
            accessibilityLabel={t('homeConfig.rooms.otherName')}
            placeholder={t('homeConfig.rooms.otherExample')}
            placeholderTextColor={colors.ink3}
            maxLength={100}
            value={other}
            onChangeText={setOther}
            onSubmitEditing={addOther}
            onBlur={() => !other.trim() && setOther(null)}
            returnKeyType="done"
            style={[styles.input, styles.otherInput]}
          />
          <SecondaryButton
            label={t('homeConfig.rooms.confirmOther')}
            disabled={!other.trim()}
            onPress={addOther}
          />
        </View>
      )}
      <View style={styles.more}>
        {nextFloorNumber(setup, 'UP') !== null ? (
          <QuietButton add label={t('homeConfig.rooms.addFloor')} onPress={() => addFloor('UP')} />
        ) : null}
        {nextFloorNumber(setup, 'DOWN') !== null ? (
          <QuietButton
            add
            label={t('homeConfig.rooms.addBasement')}
            onPress={() => addFloor('DOWN')}
          />
        ) : null}
        {setup.rooms.length ? (
          <QuietButton
            label={t('homeConfig.rooms.rename')}
            expanded={naming}
            onPress={() => onNaming(!naming)}
          />
        ) : null}
      </View>
      {naming ? (
        <View style={styles.names}>
          {here.map((room) => {
            const Icon = roomIcon(room);
            const wrong = !room.name.trim() || isRoomNameTaken(setup, room.name, room.id);
            return (
              <View key={room.id} style={styles.nameRow}>
                <Icon size={22} strokeWidth={1.8} color={colors.ink2} />
                <TextInput
                  accessibilityLabel={t('homeConfig.rooms.nameOf', { name: room.name })}
                  maxLength={100}
                  value={room.name}
                  autoCorrect={false}
                  returnKeyType="done"
                  onChangeText={(name) =>
                    onChange({
                      ...setup,
                      rooms: setup.rooms.map((item) =>
                        item.id === room.id ? { ...item, name } : item,
                      ),
                    })
                  }
                  style={[styles.input, styles.nameInput, wrong && styles.inputWrong]}
                />
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t('homeConfig.rooms.remove', { name: room.name })}
                  onPress={() => onChange(removeSetupRoom(setup, room.id))}
                  style={({ pressed }) => [styles.remove, pressed && styles.pressed]}
                >
                  <X size={20} strokeWidth={2} color={colors.ink3} />
                </Pressable>
              </View>
            );
          })}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  picker: { alignSelf: 'stretch', gap: 16 },
  empty: { color: colors.ink3, fontSize: 15, lineHeight: 21, textAlign: 'center' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', margin: -4 },
  slot: { padding: 4 },
  tile: {
    flexGrow: 1,
    minHeight: 98,
    padding: 12,
    justifyContent: 'space-between',
    gap: 14,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: colors.lineStrong,
    backgroundColor: colors.surface,
  },
  tileOn: { borderColor: colors.blue, backgroundColor: colors.blueSoft },
  tileOther: { borderStyle: 'dashed' },
  pressed: { opacity: 0.65 },
  tileTop: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  label: { color: colors.ink, fontSize: 14, lineHeight: 18, fontWeight: '500' },
  labelOn: { fontWeight: '600' },
  corner: { position: 'absolute', top: 11, right: 11 },
  count: {
    minWidth: 22,
    height: 22,
    paddingHorizontal: 6,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.blue,
  },
  countText: { color: colors.onDark, fontSize: 13, fontWeight: '600' },
  minus: {
    position: 'absolute',
    top: 4,
    right: 4,
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  otherForm: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  otherInput: { flex: 1 },
  input: {
    minHeight: 50,
    paddingHorizontal: 14,
    borderRadius: radius.control,
    borderWidth: 1,
    borderColor: colors.lineStrong,
    backgroundColor: colors.surface,
    color: colors.ink,
    fontSize: 16,
  },
  inputWrong: { borderColor: colors.alert },
  more: { alignItems: 'center' },
  names: { gap: 8 },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  nameInput: { flex: 1 },
  remove: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
});
