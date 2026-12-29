import { linkedRooms, unreachedRooms, type HomeSetup } from '@elise/contracts';
import { ChevronRight, DoorOpen } from 'lucide-react';
import type { ReactNode } from 'react';
import { roomIcon } from '../home-visuals';
import { t } from '../i18n';
import { roomLinksText } from './home-text';

/** Every room, floor by floor, with the rooms it leads to. Touching one corrects it. */
export function RoomList({
  setup,
  onSelect,
  floorHeading,
  details,
}: {
  setup: HomeSetup;
  onSelect: (roomId: string) => void;
  floorHeading?: (floor: HomeSetup['floors'][number]) => ReactNode;
  details?: (roomId: string) => string;
}) {
  const unreached = new Set(
    setup.rooms.length > 1 ? unreachedRooms(setup).map(({ id }) => id) : [],
  );
  const floors = setup.floors
    .map((floor) => ({ floor, rooms: setup.rooms.filter(({ floorId }) => floorId === floor.id) }))
    .filter(({ rooms }) => rooms.length > 0);
  return floors.map(({ floor, rooms }) => (
    <section className="home-rooms" key={floor.id}>
      {floors.length > 1 && (floorHeading?.(floor) ?? <h2>{floor.name}</h2>)}
      <ul>
        {rooms.map((room) => {
          const Icon = roomIcon(room);
          const missing = unreached.has(room.id);
          const more = details?.(room.id);
          return (
            <li key={room.id}>
              <button type="button" onClick={() => onSelect(room.id)}>
                <Icon className="home-rooms-icon" aria-hidden="true" />
                <span>
                  <strong>{room.name}</strong>
                  {room.id === setup.entranceRoomId && (
                    <em>
                      <DoorOpen aria-hidden="true" />
                      {t('homeConfig.review.frontDoor')}
                    </em>
                  )}
                  {setup.rooms.length > 1 && (
                    <small className={missing ? 'is-missing' : undefined}>
                      {missing
                        ? linkedRooms(setup, room.id).length
                          ? t('homeConfig.review.cutOff')
                          : t('homeConfig.review.alone')
                        : roomLinksText(setup, room.id)}
                    </small>
                  )}
                  {more && <small>{more}</small>}
                </span>
                {missing && <b>{t('homeConfig.review.link')}</b>}
                <ChevronRight className="home-rooms-more" aria-hidden="true" />
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  ));
}
