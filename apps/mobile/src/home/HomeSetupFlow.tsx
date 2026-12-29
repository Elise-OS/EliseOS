import {
  afterRoomsScreen,
  askedRoomIds,
  isRoomNameTaken,
  nextRoomToLink,
  nextSetupScreen,
  openingSetupScreen,
  reachedRoomIds,
  settleEntrance,
  startHomeSetup,
  unreachedRooms,
  type HomePlan,
  type HomeSetup,
  type HomeSetupScreen,
  type HomeSetupStep,
} from '@elise/contracts';
import { useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { t } from '../i18n';
import {
  PrimaryButton,
  SetupNotice,
  SetupPage,
  useSheetControls,
  type SetupDirection,
} from '../sensors/ui';
import { colors } from '../theme';
import { Text } from '../ui/Text';
import { fromRoom, homeSetupWords, roomKindLabel, theRoom } from './home-text';
import { QuietButton } from './QuietButton';
import { RoomChoice, RoomLinkChoices } from './RoomLinkChoices';
import { RoomList } from './RoomList';
import { RoomPicker } from './RoomPicker';

/**
 * Describing a home without drawing it: its rooms, then where one can walk from each of them, then
 * a last look. Every step is saved, so it can be finished on another device.
 */
export function HomeSetupFlow({
  plan,
  initialStep,
  busy,
  error,
  onSave,
  onFinish,
  onClose,
}: {
  plan: HomePlan;
  initialStep: HomeSetupStep;
  busy: boolean;
  error: string;
  /** Resolves to false when nothing could be saved: the same screen then stays. */
  onSave: (setup: HomeSetup, step: HomeSetupStep) => Promise<boolean>;
  onFinish: (setup: HomeSetup) => void;
  onClose: () => void;
}) {
  const [setup, setSetup] = useState(() => startHomeSetup(plan, homeSetupWords));
  const [screen, setScreen] = useState<HomeSetupScreen>(() =>
    openingSetupScreen(setup, initialStep),
  );
  const [direction, setDirection] = useState<SetupDirection>('forward');
  const [asked, setAsked] = useState<string[]>(() => askedRoomIds(settleEntrance(setup)));
  const [naming, setNaming] = useState(false);
  const [problem, setProblem] = useState('');
  /** The answers already on the server. */
  const saved = useRef(setup);
  const leaving = useRef(false);

  const show = (next: HomeSetupScreen, way: SetupDirection) => {
    setProblem('');
    setDirection(way);
    setScreen(next);
  };
  const change = (next: HomeSetup) => {
    setProblem('');
    setSetup(next);
  };
  /** Saves the answers, then shows the next question. */
  const go = async (next: HomeSetup, to: HomeSetupScreen, alreadyAsked = asked) => {
    if (!(await onSave(next, to.step === 'REVIEW' ? 'REVIEW' : 'LINKS'))) return;
    saved.current = next;
    setSetup(next);
    setAsked(alreadyAsked);
    show(to, 'forward');
  };
  /** Leaving in the middle keeps the last answers. When they cannot be saved, it says so once. */
  const leave = async () => {
    if (setup === saved.current || leaving.current) return onClose();
    const step =
      screen.step === 'ROOMS' || screen.step === 'REVIEW' ? screen.step : ('LINKS' as const);
    if (await onSave(setup, step)) return onClose();
    leaving.current = true;
  };
  useSheetControls({ busy, onClose: () => void leave() });

  const finishRooms = () => {
    if (setup.rooms.some(({ name }) => !name.trim())) {
      setNaming(true);
      return setProblem(t('homeConfig.rooms.nameMissing'));
    }
    if (setup.rooms.some(({ id, name }) => isRoomNameTaken(setup, name, id))) {
      setNaming(true);
      return setProblem(t('homeConfig.rooms.nameTaken'));
    }
    const next = afterRoomsScreen(setup);
    void go(next.setup, next.screen, next.asked);
  };
  const finishEntrance = () => {
    const known = askedRoomIds(setup);
    void go(setup, nextSetupScreen(setup, known), known);
  };
  const finishLinks = () => {
    if (screen.step !== 'LINKS') return;
    if (screen.correcting) return void go(setup, { step: 'REVIEW' });
    const known = [...asked, screen.roomId];
    void go(setup, nextSetupScreen(setup, known), known);
  };
  /** Back to the question before. Nothing is lost: the answers stay ticked. */
  const back = () => {
    if (screen.step === 'LINKS' && screen.correcting) return show({ step: 'REVIEW' }, 'back');
    const before = asked.at(-1);
    if (screen.step === 'ENTRANCE' || !before) return show({ step: 'ROOMS' }, 'back');
    setAsked(asked.slice(0, -1));
    show({ step: 'LINKS', roomId: before }, 'back');
  };

  const roomId = screen.step === 'LINKS' ? screen.roomId : null;
  const room = setup.rooms.find(({ id }) => id === roomId);
  const nextRoom =
    room && setup.rooms.find(({ id }) => id === nextRoomToLink(setup, [...asked, room.id]));
  const reached = reachedRoomIds(setup).length;
  const total = setup.rooms.length;
  const missing = total > 1 ? unreachedRooms(setup).length : 0;
  const position = { ROOMS: 1, ENTRANCE: 2, LINKS: 2, REVIEW: 3 }[screen.step];
  const linked = screen.step === 'LINKS' ? Math.max(0.12, reached / total) : 0.12;
  const page = {
    pageKey: `${screen.step} ${roomId ?? ''}`,
    direction,
    centered: true,
    progress: {
      value: position,
      total: 3,
      label: t('homeConfig.progress', { step: position, count: 3 }),
      parts: position === 1 ? [1, 0, 0] : position === 2 ? [1, linked, 0] : [1, 1, 1],
    },
    backLabel: t('homeConfig.back'),
  };
  const message = problem || error;
  const footer = (count: string, label: string, onPress: () => void, disabled = false) => (
    <>
      {message ? (
        <SetupNotice tone="danger">{message}</SetupNotice>
      ) : count ? (
        <Text accessibilityLiveRegion="polite" style={styles.count}>
          {count}
        </Text>
      ) : null}
      <PrimaryButton label={label} busy={busy} disabled={disabled} onPress={onPress} />
    </>
  );

  if (room)
    return (
      <SetupPage
        {...page}
        title={t('homeConfig.links.question', { from: fromRoom(room) })}
        subtitle={t('homeConfig.links.text')}
        onBack={back}
        footer={footer(
          screen.step === 'LINKS' && screen.correcting
            ? ''
            : t('homeConfig.links.reached', { count: reached, total }),
          screen.step === 'LINKS' && screen.correcting
            ? t('homeConfig.links.done')
            : nextRoom
              ? t('homeConfig.links.next', { room: theRoom(nextRoom) })
              : t('homeConfig.links.check'),
          finishLinks,
        )}
      >
        <RoomLinkChoices setup={setup} roomId={room.id} onChange={change} />
      </SetupPage>
    );

  if (screen.step === 'ENTRANCE')
    return (
      <SetupPage
        {...page}
        title={t('homeConfig.entrance.title')}
        subtitle={t('homeConfig.entrance.text')}
        onBack={back}
        footer={footer('', t('homeConfig.rooms.next'), finishEntrance, !setup.entranceRoomId)}
      >
        <View style={styles.choices} accessibilityRole="radiogroup">
          {setup.rooms.map((item) => (
            <RoomChoice
              key={item.id}
              room={item}
              single
              checked={item.id === setup.entranceRoomId}
              onPress={() => change({ ...setup, entranceRoomId: item.id })}
            />
          ))}
        </View>
      </SetupPage>
    );

  if (screen.step === 'REVIEW')
    return (
      <SetupPage
        {...page}
        title={t('homeConfig.review.title')}
        subtitle={t('homeConfig.review.text')}
        onBack={back}
        footer={footer('', t('homeConfig.review.finish'), () => onFinish(setup))}
      >
        {missing ? (
          <SetupNotice tone="warning">
            {t('homeConfig.review.unreached', { count: missing })}
          </SetupNotice>
        ) : null}
        <RoomList
          setup={setup}
          onSelect={(id) => show({ step: 'LINKS', roomId: id, correcting: true }, 'forward')}
        />
        <QuietButton
          add
          label={t('homeConfig.manage.addRoom')}
          onPress={() => show({ step: 'ROOMS' }, 'back')}
        />
      </SetupPage>
    );

  return (
    <SetupPage
      {...page}
      title={t('homeConfig.rooms.title')}
      subtitle={t('homeConfig.rooms.text', { bedroom: roomKindLabel('BEDROOM') })}
      footer={footer(
        t('homeConfig.rooms.chosen', { count: total }),
        t('homeConfig.rooms.next'),
        finishRooms,
        !total,
      )}
    >
      <RoomPicker
        setup={setup}
        onChange={change}
        naming={naming}
        onNaming={(open) => {
          setProblem('');
          setNaming(open);
        }}
      />
    </SetupPage>
  );
}

const styles = StyleSheet.create({
  choices: { alignSelf: 'stretch', gap: 8 },
  count: { color: colors.ink3, fontSize: 14, textAlign: 'center' },
});
