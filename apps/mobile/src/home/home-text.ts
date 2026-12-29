import {
  addSetupRoom,
  HOME_ROOM_KINDS,
  linkedRooms,
  type HomeRoomKind,
  type HomeSetup,
  type HomeSetupRoom,
  type HomeSetupWords,
} from '@elise/contracts';
import { t } from '../i18n';
import { createId } from './createId';

const NAMED_KINDS = [...HOME_ROOM_KINDS, 'STORAGE', 'OTHER'] as const;

export function roomKindLabel(kind: string) {
  const known = NAMED_KINDS.find((candidate) => candidate === kind);
  return known ? t(`roomKinds.${known}`) : kind;
}

/** « Rez-de-chaussée », « 1er étage », « Sous-sol »… */
export const floorLabel = (floor: number) => {
  if (floor < -1) return t('common.levelName.basementNumbered', { floor: -floor });
  if (floor === -1) return t('common.levelName.basement');
  if (floor === 0) return t('common.levelName.ground');
  return floor === 1 ? t('common.levelName.first') : t('common.levelName.numbered', { floor });
};

/** What the shared setup needs from this app: its words, and a way to name new rooms. */
export const homeSetupWords: HomeSetupWords = {
  floor: floorLabel,
  roomKind: roomKindLabel,
  newId: createId,
};

export const addKind = (setup: HomeSetup, kind: string, floorId: string, label?: string) =>
  addSetupRoom(setup, { kind, floorId, label }, homeSetupWords);

/** The kind of a room still called by it: a sentence can then say « le salon ». */
const plainKind = ({ kind, name }: Pick<HomeSetupRoom, 'kind' | 'name'>): HomeRoomKind | null => {
  const known = HOME_ROOM_KINDS.find((item) => item === kind);
  return known && roomKindLabel(known) === name.trim() ? known : null;
};

/** « Depuis le salon », or « Depuis « Atelier de Jean » ». */
export const fromRoom = (room: Pick<HomeSetupRoom, 'kind' | 'name'>) => {
  const kind = plainKind(room);
  return kind ? t(`homeConfig.from.${kind}`) : t('homeConfig.fromNamed', { name: room.name });
};

/** « le salon », or the name the family gave to the room. */
export const theRoom = (room: Pick<HomeSetupRoom, 'kind' | 'name'>) => {
  const kind = plainKind(room);
  return kind ? t(`homeConfig.the.${kind}`) : room.name;
};

/** « Communique avec Salon, Cuisine », or nothing when the room is linked to none. */
export const roomLinksText = (setup: HomeSetup, roomId: string) => {
  const rooms = linkedRooms(setup, roomId).map(({ name }) => name);
  return rooms.length ? t('homeConfig.communicates', { rooms: rooms.join(', ') }) : '';
};
