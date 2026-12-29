import {
  askedRoomIds,
  isRoomNameTaken,
  nextRoomToLink,
  reachedRoomIds,
  settleEntrance,
  unreachedRooms,
  type HomePlan,
  type HomeSetup,
  type HomeSetupStep,
} from '@elise/contracts';
import { ArrowLeft, ArrowRight, Check, Plus, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { roomIcon } from '../home-visuals';
import { t } from '../i18n';
import { fromRoom, roomKindLabel, theRoom } from './home-text';
import { startHomeSetup } from './plan-data';
import { RoomLinkChoices } from './RoomLinkChoices';
import { RoomList } from './RoomList';
import { RoomPicker } from './RoomPicker';

type Screen =
  | { step: 'ROOMS' | 'ENTRANCE' | 'REVIEW' }
  /** `correcting`: opened from the summary, which comes back right after. */
  | { step: 'LINKS'; roomId: string; correcting?: boolean };

/** Where the setup opens again: every answer already given is kept. */
const openingScreen = (setup: HomeSetup, step: HomeSetupStep): Screen => {
  if (step === 'ROOMS') return { step };
  if (step === 'REVIEW') return { step };
  const settled = settleEntrance(setup);
  if (!settled.entranceRoomId && settled.rooms.length > 1) return { step: 'ENTRANCE' };
  const roomId = nextRoomToLink(settled, askedRoomIds(settled));
  return roomId ? { step: 'LINKS', roomId } : { step: 'REVIEW' };
};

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
  onClose,
}: {
  plan: HomePlan;
  initialStep: HomeSetupStep;
  busy: boolean;
  error: string;
  /** Resolves to false when nothing could be saved: the same screen then stays. */
  onSave: (setup: HomeSetup, step: HomeSetupStep) => Promise<boolean>;
  onClose?: (() => void) | undefined;
}) {
  const [setup, setSetup] = useState(() => startHomeSetup(plan));
  const [screen, setScreen] = useState<Screen>(() => openingScreen(setup, initialStep));
  const [asked, setAsked] = useState<string[]>(() => askedRoomIds(settleEntrance(setup)));
  const [naming, setNaming] = useState(false);
  const [problem, setProblem] = useState('');
  const page = useRef<HTMLElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const roomId = screen.step === 'LINKS' ? screen.roomId : null;
  const shown = `${screen.step} ${roomId ?? ''}`;
  const opened = useRef(shown);
  useEffect(() => {
    if (opened.current === shown) return;
    opened.current = shown;
    heading.current?.focus({ preventScroll: true });
    page.current?.scrollIntoView?.({ block: 'start' });
  }, [shown]);

  const change = (next: HomeSetup) => {
    setProblem('');
    setSetup(next);
  };
  const askFrom = (next: HomeSetup, alreadyAsked: string[]): Screen => {
    const nextRoomId = nextRoomToLink(next, alreadyAsked);
    return nextRoomId ? { step: 'LINKS', roomId: nextRoomId } : { step: 'REVIEW' };
  };
  /** Saves the answers, then shows the next question. */
  const go = async (next: HomeSetup, to: Screen, alreadyAsked = asked) => {
    if (!(await onSave(next, to.step === 'REVIEW' ? 'REVIEW' : 'LINKS'))) return;
    setSetup(next);
    setAsked(alreadyAsked);
    setScreen(to);
  };

  const finishRooms = () => {
    if (setup.rooms.some(({ name }) => !name.trim())) {
      setNaming(true);
      return setProblem(t('homeConfig.rooms.nameMissing'));
    }
    if (setup.rooms.some(({ id, name }) => isRoomNameTaken(setup, name, id))) {
      setNaming(true);
      return setProblem(t('homeConfig.rooms.nameTaken'));
    }
    const next = settleEntrance(setup);
    if (next.rooms.length === 1) {
      const only = { ...next, entranceRoomId: next.rooms[0]!.id };
      return void go(only, { step: 'REVIEW' }, []);
    }
    if (!next.entranceRoomId) return void go(next, { step: 'ENTRANCE' }, []);
    const known = askedRoomIds(next);
    void go(next, askFrom(next, known), known);
  };
  const finishEntrance = () => {
    const known = askedRoomIds(setup);
    void go(setup, askFrom(setup, known), known);
  };
  const finishLinks = () => {
    if (screen.step !== 'LINKS') return;
    if (screen.correcting) return void go(setup, { step: 'REVIEW' });
    const known = [...asked, screen.roomId];
    void go(setup, askFrom(setup, known), known);
  };
  /** Back to the question before. Nothing is lost: the answers stay ticked. */
  const back = () => {
    setProblem('');
    if (screen.step === 'LINKS' && screen.correcting) return setScreen({ step: 'REVIEW' });
    const before = asked.at(-1);
    if (screen.step === 'ENTRANCE' || !before) return setScreen({ step: 'ROOMS' });
    setAsked(asked.slice(0, -1));
    setScreen({ step: 'LINKS', roomId: before });
  };

  const room = setup.rooms.find(({ id }) => id === roomId);
  const nextRoom =
    room && setup.rooms.find(({ id }) => id === nextRoomToLink(setup, [...asked, room.id]));
  const reached = reachedRoomIds(setup).length;
  const total = setup.rooms.length;
  const missing = total > 1 ? unreachedRooms(setup).length : 0;
  const progress =
    screen.step === 'ROOMS'
      ? [1, 0, 0]
      : screen.step === 'REVIEW'
        ? [1, 1, 1]
        : [1, screen.step === 'LINKS' ? Math.max(0.12, reached / total) : 0.12, 0];
  const position = { ROOMS: 1, ENTRANCE: 2, LINKS: 2, REVIEW: 3 }[screen.step];
  const message = problem || error;

  return (
    <section className="home-setup" ref={page}>
      <header className="home-setup-top">
        <span>{t('homeConfig.progress', { step: position, count: 3 })}</span>
        {onClose && (
          <button type="button" className="btn btn--quiet" onClick={onClose}>
            <X /> {t('homeConfig.close')}
          </button>
        )}
      </header>
      <div className="home-setup-progress" aria-hidden="true">
        {progress.map((value, index) => (
          <i key={index} style={{ '--done': `${value * 100}%` } as React.CSSProperties} />
        ))}
      </div>

      <div className="home-setup-step" key={shown}>
        {screen.step === 'ROOMS' && (
          <>
            <h1 ref={heading} tabIndex={-1}>
              {t('homeConfig.rooms.title')}
            </h1>
            <p>{t('homeConfig.rooms.text', { bedroom: roomKindLabel('BEDROOM') })}</p>
            <RoomPicker
              setup={setup}
              onChange={change}
              naming={naming}
              onNaming={(open) => {
                setProblem('');
                setNaming(open);
              }}
            />
          </>
        )}
        {screen.step === 'ENTRANCE' && (
          <>
            <h1 ref={heading} tabIndex={-1}>
              {t('homeConfig.entrance.title')}
            </h1>
            <p>{t('homeConfig.entrance.text')}</p>
            <fieldset className="room-links">
              <legend className="sr-only">{t('homeConfig.entrance.title')}</legend>
              {setup.rooms.map((item) => {
                const Icon = roomIcon(item);
                return (
                  <label key={item.id}>
                    <input
                      type="radio"
                      name="front-door"
                      checked={item.id === setup.entranceRoomId}
                      onChange={() => change({ ...setup, entranceRoomId: item.id })}
                    />
                    <Icon aria-hidden="true" />
                    <span>{item.name}</span>
                    <i aria-hidden="true">
                      <Check />
                    </i>
                  </label>
                );
              })}
            </fieldset>
          </>
        )}
        {room && (
          <>
            <h1 ref={heading} tabIndex={-1}>
              {t('homeConfig.links.question', { from: fromRoom(room) })}
            </h1>
            <p>{t('homeConfig.links.text')}</p>
            <RoomLinkChoices setup={setup} roomId={room.id} onChange={change} />
          </>
        )}
        {screen.step === 'REVIEW' && (
          <>
            <h1 ref={heading} tabIndex={-1}>
              {t('homeConfig.review.title')}
            </h1>
            <p>{t('homeConfig.review.text')}</p>
            {missing > 0 && (
              <p className="home-setup-warning">
                {t('homeConfig.review.unreached', { count: missing })}
              </p>
            )}
            <RoomList
              setup={setup}
              onSelect={(id) => setScreen({ step: 'LINKS', roomId: id, correcting: true })}
            />
            <button
              type="button"
              className="btn btn--quiet home-setup-add"
              onClick={() => setScreen({ step: 'ROOMS' })}
            >
              <Plus /> {t('homeConfig.manage.addRoom')}
            </button>
          </>
        )}
      </div>

      <footer className="home-setup-actions">
        {message && (
          <p className="form-error" role="alert">
            {message}
          </p>
        )}
        {screen.step === 'ROOMS' ? (
          <span aria-live="polite">{t('homeConfig.rooms.chosen', { count: total })}</span>
        ) : (
          <button type="button" className="btn" disabled={busy} onClick={back}>
            <ArrowLeft /> {t('homeConfig.back')}
          </button>
        )}
        {screen.step === 'LINKS' && !screen.correcting && (
          <span aria-live="polite">{t('homeConfig.links.reached', { count: reached, total })}</span>
        )}
        {screen.step === 'ROOMS' && (
          <button
            type="button"
            className="btn btn--primary"
            disabled={busy || !total}
            onClick={finishRooms}
          >
            {t('homeConfig.rooms.next')} <ArrowRight />
          </button>
        )}
        {screen.step === 'ENTRANCE' && (
          <button
            type="button"
            className="btn btn--primary"
            disabled={busy || !setup.entranceRoomId}
            onClick={finishEntrance}
          >
            {t('homeConfig.rooms.next')} <ArrowRight />
          </button>
        )}
        {screen.step === 'LINKS' && (
          <button type="button" className="btn btn--primary" disabled={busy} onClick={finishLinks}>
            {screen.correcting
              ? t('homeConfig.links.done')
              : nextRoom
                ? t('homeConfig.links.next', { room: theRoom(nextRoom) })
                : t('homeConfig.links.check')}
            <ArrowRight />
          </button>
        )}
        {screen.step === 'REVIEW' && (
          <button
            type="button"
            className="btn btn--primary"
            disabled={busy}
            onClick={() => void onSave(setup, 'RECOMMENDATIONS')}
          >
            {t('homeConfig.review.finish')} <ArrowRight />
          </button>
        )}
      </footer>
    </section>
  );
}
