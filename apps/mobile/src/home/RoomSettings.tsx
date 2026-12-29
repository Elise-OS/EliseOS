import {
  addSetupFloor,
  HOME_ROOM_KINDS,
  homeSetupFromPlan,
  isRoomNameTaken,
  nextFloorNumber,
  roomSensorPlacements,
  startFloors,
  uniqueRoomName,
  type HomePlan,
  type HomeSetup,
  type HomeSetupRoom,
} from '@elise/contracts';
import { Check, Layers } from 'lucide-react-native';
import { useState } from 'react';
import { StyleSheet, Switch, View } from 'react-native';
import { t } from '../i18n';
import {
  PrimaryButton,
  SecondaryButton,
  SetupField,
  SetupList,
  SetupNotice,
  SetupPage,
  SetupRow,
  SetupSection,
  useSetupStep,
} from '../sensors/ui';
import { colors } from '../theme';
import { Text } from '../ui/Text';
import { addKind, floorLabel, homeSetupWords, roomKindLabel } from './home-text';
import { QuietButton } from './QuietButton';
import { roomIcon } from './room-icons';
import { RoomLinkChoices } from './RoomLinkChoices';

/** One room of the home: its name, its floor, and the rooms it leads to. All saved together. */
export function RoomSettings({
  plan,
  roomId: openedRoomId,
  busy,
  error,
  onSave,
  onDelete,
  onBack,
}: {
  plan: HomePlan;
  /** null: a room to add. */
  roomId: string | null;
  busy: boolean;
  error: string;
  onSave: (setup: HomeSetup) => void;
  onDelete: (roomId: string) => void;
  onBack?: (() => void) | undefined;
}) {
  const page = useSetupStep<'KIND' | 'FLOOR' | 'DETAILS'>(openedRoomId ? 'DETAILS' : 'KIND');
  const [problem, setProblem] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [setup, setSetup] = useState<HomeSetup>(() => {
    const saved = startFloors(homeSetupFromPlan(plan), homeSetupWords);
    if (openedRoomId) return saved;
    const ground = saved.floors.find(({ floor }) => floor === 0) ?? saved.floors[0];
    return addKind(saved, 'BEDROOM', ground.id);
  });
  const roomId = openedRoomId ?? setup.rooms.at(-1)!.id;
  const room = setup.rooms.find(({ id }) => id === roomId);
  // A new room is called by its kind until somebody types a name.
  const [named, setNamed] = useState(openedRoomId !== null);
  if (!room) return null;

  const change = (next: HomeSetup) => {
    setProblem('');
    setSetup(next);
  };
  const changeRoom = (values: Partial<HomeSetupRoom>, base = setup) =>
    change({
      ...base,
      rooms: base.rooms.map((item) => (item.id === roomId ? { ...item, ...values } : item)),
    });
  const changeKind = (kind: string) => {
    const others = { rooms: setup.rooms.filter(({ id }) => id !== roomId) };
    changeRoom({ kind, ...(named ? {} : { name: uniqueRoomName(others, roomKindLabel(kind)) }) });
    page.go('DETAILS');
  };
  const addFloor = (direction: 'UP' | 'DOWN') => {
    const floor = nextFloorNumber(setup, direction);
    if (floor === null) return;
    const next = addSetupFloor(setup, floor, floorLabel(floor));
    changeRoom({ floorId: next.floors.find((item) => item.floor === floor)!.id }, next);
    page.back('DETAILS');
  };
  const save = () => {
    if (!room.name.trim()) return setProblem(t('homeConfig.rooms.nameMissing'));
    if (isRoomNameTaken(setup, room.name, roomId))
      return setProblem(t('homeConfig.rooms.nameTaken'));
    onSave(setup);
  };
  const askToDelete = () => {
    const sensors = roomSensorPlacements(plan, roomId).length;
    if (sensors) return setProblem(t('homeConfig.room.hasSensors', { count: sensors }));
    setProblem('');
    setDeleting(true);
  };
  const title = t(openedRoomId ? 'homeConfig.room.edit' : 'homeConfig.room.addTitle');

  if (page.step === 'KIND') {
    const kinds = new Set<string>([...HOME_ROOM_KINDS, 'OTHER', room.kind]);
    return (
      <SetupPage
        pageKey="ROOM KIND"
        direction={page.direction}
        eyebrow={title}
        title={t('homeConfig.room.kind')}
        backLabel={t('homeConfig.back')}
        onBack={openedRoomId ? () => page.back('DETAILS') : onBack}
      >
        <SetupList>
          {[...kinds].map((kind, index) => {
            const Icon = roomIcon({ kind, name: '' });
            const selected = openedRoomId !== null && kind === room.kind;
            return (
              <SetupRow
                key={kind}
                first={index === 0}
                icon={<Icon size={22} strokeWidth={1.8} color={colors.ink2} />}
                title={roomKindLabel(kind)}
                trailing={
                  selected ? <Check size={20} strokeWidth={2.4} color={colors.blue} /> : undefined
                }
                onSelect={() => changeKind(kind)}
              />
            );
          })}
        </SetupList>
      </SetupPage>
    );
  }

  if (page.step === 'FLOOR')
    return (
      <SetupPage
        pageKey="ROOM FLOOR"
        direction={page.direction}
        eyebrow={room.name}
        title={t('homeConfig.room.floor')}
        backLabel={t('homeConfig.back')}
        onBack={() => page.back('DETAILS')}
      >
        <SetupList>
          {setup.floors.map((floor, index) => (
            <SetupRow
              key={floor.id}
              first={index === 0}
              icon={<Layers size={22} strokeWidth={1.8} color={colors.ink2} />}
              title={floor.name}
              trailing={
                floor.id === room.floorId ? (
                  <Check size={20} strokeWidth={2.4} color={colors.blue} />
                ) : undefined
              }
              onSelect={() => {
                changeRoom({ floorId: floor.id });
                page.back('DETAILS');
              }}
            />
          ))}
        </SetupList>
        <View style={styles.more}>
          {nextFloorNumber(setup, 'UP') !== null ? (
            <QuietButton
              add
              label={t('homeConfig.rooms.addFloor')}
              onPress={() => addFloor('UP')}
            />
          ) : null}
          {nextFloorNumber(setup, 'DOWN') !== null ? (
            <QuietButton
              add
              label={t('homeConfig.rooms.addBasement')}
              onPress={() => addFloor('DOWN')}
            />
          ) : null}
        </View>
      </SetupPage>
    );

  const Icon = roomIcon(room);
  const message = problem || error;
  return (
    <SetupPage
      pageKey="ROOM DETAILS"
      direction={page.direction}
      title={title}
      backLabel={t('homeConfig.back')}
      onBack={openedRoomId ? onBack : () => page.back('KIND')}
      footer={
        <>
          {message ? <SetupNotice tone="danger">{message}</SetupNotice> : null}
          {deleting ? (
            <>
              <Text accessibilityRole="alert" style={styles.ask}>
                {t('homeConfig.room.deleteAsk', { name: room.name })}
              </Text>
              <View style={styles.answers}>
                <View style={styles.answer}>
                  <SecondaryButton
                    label={t('homeConfig.cancel')}
                    disabled={busy}
                    onPress={() => setDeleting(false)}
                  />
                </View>
                <View style={styles.answer}>
                  <PrimaryButton
                    danger
                    label={t('homeConfig.room.deleteAction')}
                    busy={busy}
                    onPress={() => onDelete(roomId)}
                  />
                </View>
              </View>
            </>
          ) : (
            <PrimaryButton
              label={t(busy ? 'homeConfig.room.saving' : 'homeConfig.room.save')}
              busy={busy}
              onPress={save}
            />
          )}
        </>
      }
    >
      <SetupField
        label={t('homeConfig.room.name')}
        value={room.name}
        maxLength={100}
        onChange={(name) => {
          setNamed(true);
          changeRoom({ name });
        }}
      />
      <SetupList>
        <SetupRow
          first
          icon={<Icon size={22} strokeWidth={1.8} color={colors.ink2} />}
          title={t('homeConfig.room.kind')}
          detail={roomKindLabel(room.kind)}
          onSelect={() => page.go('KIND')}
        />
        <SetupRow
          icon={<Layers size={22} strokeWidth={1.8} color={colors.ink2} />}
          title={t('homeConfig.room.floor')}
          detail={setup.floors.find(({ id }) => id === room.floorId)?.name}
          onSelect={() => page.go('FLOOR')}
        />
        <View style={styles.door}>
          <Text style={styles.doorText}>{t('homeConfig.room.frontDoor')}</Text>
          <Switch
            accessibilityLabel={t('homeConfig.room.frontDoor')}
            value={setup.entranceRoomId === roomId}
            onValueChange={(on) => change({ ...setup, entranceRoomId: on ? roomId : null })}
            trackColor={{ false: colors.lineStrong, true: colors.blue }}
            thumbColor={colors.surface}
          />
        </View>
      </SetupList>
      {setup.rooms.length > 1 ? (
        <SetupSection title={t('homeConfig.room.links')}>
          <Text style={styles.help}>{t('homeConfig.room.linksHelp')}</Text>
          <RoomLinkChoices setup={setup} roomId={roomId} onChange={change} />
        </SetupSection>
      ) : null}
      {openedRoomId && !deleting ? (
        <QuietButton danger label={t('homeConfig.room.delete')} onPress={askToDelete} />
      ) : null}
    </SetupPage>
  );
}

const styles = StyleSheet.create({
  more: { alignItems: 'center' },
  door: {
    minHeight: 60,
    paddingHorizontal: 2,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
    borderTopWidth: 1,
    borderColor: colors.line,
  },
  doorText: { flex: 1, color: colors.ink, fontSize: 16, fontWeight: '600' },
  help: { color: colors.ink3, fontSize: 15, lineHeight: 21, paddingHorizontal: 2 },
  ask: { color: colors.ink, fontSize: 15, lineHeight: 21, textAlign: 'center' },
  answers: { flexDirection: 'row', gap: 10 },
  answer: { flex: 1 },
});
