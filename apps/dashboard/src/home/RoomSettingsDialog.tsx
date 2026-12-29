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
import { Trash2 } from 'lucide-react';
import { useId, useState, type FormEvent } from 'react';
import { useAsk } from '../AskDialog';
import { EquipmentDialog } from '../EquipmentDialog';
import { t } from '../i18n';
import { floorLabel, roomKindLabel } from './home-text';
import { addKind, homeSetupWords } from './plan-data';
import { RoomLinkChoices } from './RoomLinkChoices';

/** One room of the home: its name, its floor, and the rooms it leads to. All saved together. */
export function RoomSettingsDialog({
  plan,
  roomId: openedRoomId,
  busy,
  error,
  onSave,
  onDelete,
  onSensors,
  onClose,
}: {
  plan: HomePlan;
  /** null: a room to add. */
  roomId: string | null;
  busy: boolean;
  error: string;
  onSave: (setup: HomeSetup) => void;
  onDelete: (roomId: string) => void;
  onSensors?: ((roomId: string) => void) | undefined;
  onClose: () => void;
}) {
  const ids = useId();
  const { ask, dialog } = useAsk();
  const [problem, setProblem] = useState('');
  const [setup, setSetup] = useState<HomeSetup>(() => {
    const saved = startFloors(homeSetupFromPlan(plan), homeSetupWords);
    if (openedRoomId) return saved;
    const ground = saved.floors.find(({ floor }) => floor === 0) ?? saved.floors[0]!;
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
  };
  const changeFloor = (value: string) => {
    if (value !== 'UP' && value !== 'DOWN') return changeRoom({ floorId: value });
    const floor = nextFloorNumber(setup, value)!;
    const next = addSetupFloor(setup, floor, floorLabel(floor));
    changeRoom({ floorId: next.floors.find((item) => item.floor === floor)!.id }, next);
  };
  const save = (event: FormEvent) => {
    event.preventDefault();
    if (!room.name.trim()) return setProblem(t('homeConfig.rooms.nameMissing'));
    if (isRoomNameTaken(setup, room.name, roomId))
      return setProblem(t('homeConfig.rooms.nameTaken'));
    onSave(setup);
  };
  const remove = async () => {
    const sensors = roomSensorPlacements(plan, roomId).length;
    if (sensors) return setProblem(t('homeConfig.room.hasSensors', { count: sensors }));
    const answer = await ask({
      text: t('homeConfig.room.deleteAsk', { name: room.name }),
      icon: <Trash2 />,
      action: t('homeConfig.room.deleteAction'),
      danger: true,
    });
    if (answer) onDelete(roomId);
  };
  const kinds = new Set<string>([...HOME_ROOM_KINDS, 'OTHER', room.kind]);
  const message = problem || error;

  return (
    <EquipmentDialog
      title={t(openedRoomId ? 'homeConfig.room.edit' : 'homeConfig.room.addTitle')}
      onClose={onClose}
      busy={busy}
    >
      <form className="equipment-category-content room-settings" onSubmit={save}>
        <div className="room-settings-fields">
          <label htmlFor={`${ids}-kind`}>
            <span>{t('homeConfig.room.kind')}</span>
            <select
              id={`${ids}-kind`}
              className="field-input"
              value={room.kind}
              onChange={(event) => changeKind(event.target.value)}
            >
              {[...kinds].map((kind) => (
                <option key={kind} value={kind}>
                  {roomKindLabel(kind)}
                </option>
              ))}
            </select>
          </label>
          <label htmlFor={`${ids}-name`}>
            <span>{t('homeConfig.room.name')}</span>
            <input
              id={`${ids}-name`}
              className="field-input"
              maxLength={100}
              value={room.name}
              onChange={(event) => {
                setNamed(true);
                changeRoom({ name: event.target.value });
              }}
            />
          </label>
          <label htmlFor={`${ids}-floor`}>
            <span>{t('homeConfig.room.floor')}</span>
            <select
              id={`${ids}-floor`}
              className="field-input"
              value={room.floorId}
              onChange={(event) => changeFloor(event.target.value)}
            >
              {setup.floors.map((floor) => (
                <option key={floor.id} value={floor.id}>
                  {floor.name}
                </option>
              ))}
              {nextFloorNumber(setup, 'UP') !== null && (
                <option value="UP">{t('homeConfig.rooms.addFloor')}</option>
              )}
              {nextFloorNumber(setup, 'DOWN') !== null && (
                <option value="DOWN">{t('homeConfig.rooms.addBasement')}</option>
              )}
            </select>
          </label>
        </div>
        {setup.rooms.length > 1 && (
          <section className="room-settings-links" aria-labelledby={`${ids}-links`}>
            <h3 id={`${ids}-links`}>{t('homeConfig.room.links')}</h3>
            <p>{t('homeConfig.room.linksHelp')}</p>
            <RoomLinkChoices setup={setup} roomId={roomId} onChange={change} />
          </section>
        )}
        <label className="room-settings-door">
          <span>{t('homeConfig.room.frontDoor')}</span>
          <input
            type="checkbox"
            role="switch"
            className="switch"
            checked={setup.entranceRoomId === roomId}
            onChange={(event) =>
              change({ ...setup, entranceRoomId: event.target.checked ? roomId : null })
            }
          />
        </label>
        {openedRoomId && (
          <div className="room-settings-more">
            {onSensors && (
              <button type="button" className="btn btn--quiet" onClick={() => onSensors(roomId)}>
                {t('homeConfig.room.sensors')}
              </button>
            )}
            <button
              type="button"
              className="btn btn--quiet is-danger"
              onClick={() => void remove()}
            >
              {t('homeConfig.room.delete')}
            </button>
          </div>
        )}
        <footer className="equipment-dialog-footer">
          {message && (
            <p className="form-error" role="alert">
              {message}
            </p>
          )}
          <button type="button" className="btn" disabled={busy} onClick={onClose}>
            {t('homeConfig.cancel')}
          </button>
          <button type="submit" className="btn btn--primary" disabled={busy}>
            {t(busy ? 'homeConfig.room.saving' : 'homeConfig.room.save')}
          </button>
        </footer>
      </form>
      {dialog}
    </EquipmentDialog>
  );
}
