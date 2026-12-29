import { areRoomsLinked, linkCandidates, toggleRoomLink, type HomeSetup } from '@elise/contracts';
import { Check } from 'lucide-react';
import { roomIcon } from '../home-visuals';
import { t } from '../i18n';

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
  return linkCandidates(setup, roomId).map(({ floor, rooms }) => (
    <fieldset className="room-links" key={floor.id}>
      <legend className={floor.id === ownFloorId ? 'sr-only' : undefined}>
        {floor.id === ownFloorId
          ? floor.name
          : t('homeConfig.links.byStairs', { floor: floor.name })}
      </legend>
      {rooms.map((room) => {
        const Icon = roomIcon(room);
        return (
          <label key={room.id}>
            <input
              type="checkbox"
              checked={areRoomsLinked(setup, roomId, room.id)}
              onChange={() => onChange(toggleRoomLink(setup, roomId, room.id))}
            />
            <Icon aria-hidden="true" />
            <span>{room.name}</span>
            <i aria-hidden="true">
              <Check />
            </i>
          </label>
        );
      })}
    </fieldset>
  ));
}
