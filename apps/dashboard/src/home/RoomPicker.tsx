import {
  addSetupFloor,
  HOME_ROOM_KINDS,
  isRoomNameTaken,
  nextFloorNumber,
  removeSetupRoom,
  type HomeSetup,
  type HomeSetupRoom,
} from '@elise/contracts';
import { Minus, Plus, X } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { roomIcon } from '../home-visuals';
import { t } from '../i18n';
import { floorLabel, roomKindLabel } from './home-text';
import { addKind } from './plan-data';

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
  const [floorId, setFloorId] = useState(
    () => setup.floors.find(({ floor }) => floor === 0)?.id ?? setup.floors[0]!.id,
  );
  const [other, setOther] = useState<string | null>(null);
  const current = setup.floors.find(({ id }) => id === floorId) ?? setup.floors[0]!;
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
  const addFloor = (direction: 'UP' | 'DOWN') => {
    const floor = nextFloorNumber(setup, direction);
    if (floor === null) return;
    const next = addSetupFloor(setup, floor, floorLabel(floor));
    onChange(next);
    setFloorId(next.floors.find((item) => item.floor === floor)!.id);
  };
  const addOther = (event: FormEvent) => {
    event.preventDefault();
    if (!other?.trim()) return;
    onChange(addKind(setup, 'OTHER', current.id, other));
    setOther(null);
  };

  return (
    <div className="room-picker">
      {setup.floors.length > 1 && (
        <div className="segmented" role="group" aria-label={t('homeConfig.rooms.floors')}>
          {setup.floors.map((floor) => (
            <button
              key={floor.id}
              type="button"
              aria-pressed={floor.id === current.id}
              onClick={() => setFloorId(floor.id)}
            >
              {floor.name}
              <small>{setup.rooms.filter((room) => room.floorId === floor.id).length}</small>
            </button>
          ))}
        </div>
      )}
      {!here.length && <p className="room-picker-empty">{t('homeConfig.rooms.emptyFloor')}</p>}
      <ul className="room-picks" aria-label={t('homeConfig.rooms.pick')}>
        {picks.map(({ key, kind, label, rooms }) => {
          const Icon = roomIcon({ kind, name: label });
          const last = rooms.at(-1);
          const unique = !listed.has(kind);
          return (
            <li key={key} className={last ? 'is-chosen' : undefined}>
              <button
                type="button"
                disabled={unique}
                aria-label={unique ? undefined : t('homeConfig.rooms.add', { room: label })}
                onClick={() => onChange(addKind(setup, kind, current.id))}
              >
                <Icon aria-hidden="true" />
                <span>{label}</span>
                {rooms.length > 1 && <b>{rooms.length}</b>}
                {!last && <Plus aria-hidden="true" />}
              </button>
              {last && (
                <button
                  type="button"
                  className="icon-btn"
                  aria-label={t('homeConfig.rooms.remove', { name: last.name })}
                  onClick={() => onChange(removeSetupRoom(setup, last.id))}
                >
                  <Minus />
                </button>
              )}
            </li>
          );
        })}
        <li className="room-pick-other">
          {other === null ? (
            <button type="button" onClick={() => setOther('')}>
              <Plus aria-hidden="true" />
              <span>{t('homeConfig.rooms.other')}</span>
            </button>
          ) : (
            <form onSubmit={addOther}>
              <input
                className="field-input"
                autoFocus
                aria-label={t('homeConfig.rooms.otherName')}
                placeholder={t('homeConfig.rooms.otherExample')}
                maxLength={100}
                value={other}
                onChange={(event) => setOther(event.target.value)}
                onKeyDown={(event) => event.key === 'Escape' && setOther(null)}
              />
              <button type="submit" className="btn" disabled={!other.trim()}>
                {t('homeConfig.rooms.confirmOther')}
              </button>
            </form>
          )}
        </li>
      </ul>
      <div className="room-picker-more">
        {nextFloorNumber(setup, 'UP') !== null && (
          <button type="button" className="btn btn--quiet" onClick={() => addFloor('UP')}>
            <Plus /> {t('homeConfig.rooms.addFloor')}
          </button>
        )}
        {nextFloorNumber(setup, 'DOWN') !== null && (
          <button type="button" className="btn btn--quiet" onClick={() => addFloor('DOWN')}>
            <Plus /> {t('homeConfig.rooms.addBasement')}
          </button>
        )}
        {setup.rooms.length > 0 && (
          <button
            type="button"
            className="btn btn--quiet"
            aria-expanded={naming}
            onClick={() => onNaming(!naming)}
          >
            {t('homeConfig.rooms.rename')}
          </button>
        )}
      </div>
      {naming && (
        <ul className="room-names">
          {here.map((room) => {
            const Icon = roomIcon(room);
            return (
              <li key={room.id}>
                <Icon aria-hidden="true" />
                <input
                  className="field-input"
                  aria-label={t('homeConfig.rooms.nameOf', { name: room.name })}
                  aria-invalid={!room.name.trim() || isRoomNameTaken(setup, room.name, room.id)}
                  maxLength={100}
                  value={room.name}
                  onChange={(event) =>
                    onChange({
                      ...setup,
                      rooms: setup.rooms.map((item) =>
                        item.id === room.id ? { ...item, name: event.target.value } : item,
                      ),
                    })
                  }
                />
                <button
                  type="button"
                  className="icon-btn icon-btn--danger"
                  aria-label={t('homeConfig.rooms.remove', { name: room.name })}
                  onClick={() => onChange(removeSetupRoom(setup, room.id))}
                >
                  <X />
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
