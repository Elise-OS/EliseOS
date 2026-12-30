/**
 * What the screens need to find in an answer of the box before they show it.
 *
 * An older box, or another device that now has its address, can answer 200 with something else.
 * Such an answer must count as "the home does not answer", never reach a screen nor the saved
 * copy of the home. Only what the screens read without checking is listed here, so that a box
 * one version behind or ahead still opens.
 */
type Shape = (value: unknown) => boolean;
type Fields = Record<string, unknown>;

const isFields = (value: unknown): value is Fields =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const listOf = (value: unknown, item: Shape = () => true) =>
  Array.isArray(value) && value.every((entry) => item(entry));
const named: Shape = (value) => isFields(value) && typeof value.name === 'string';

export const isList: Shape = (value) => listOf(value);
export const isPage: Shape = (value) => isFields(value) && listOf(value.items, isFields);
export const isCurrentUser: Shape = (value) => isFields(value) && listOf(value.capabilities);
export const isHomePlan: Shape = (value) =>
  isFields(value) &&
  listOf(value.levels, (level) => isFields(level) && listOf(level.rooms, isFields));
export const isHomeSummary: Shape = (value) =>
  isFields(value) &&
  isFields(value.presence) &&
  listOf(value.rooms, named) &&
  listOf(value.roomSummaries, (room) => isFields(room) && listOf(room.sensors, isFields)) &&
  listOf(value.cards, isFields);
export const isActivitySummary: Shape = (value) =>
  isFields(value) &&
  listOf(value.buckets) &&
  listOf(value.byRoom, isFields) &&
  listOf(value.dwellByRoom, isFields) &&
  listOf(value.sequences, isFields);
export const isScreenSnapshot: Shape = (value) =>
  isFields(value) &&
  isFields(value.grant) &&
  isFields(value.state) &&
  isFields(value.state.settings) &&
  listOf(value.state.media, (media) => isFields(media) && typeof media.title === 'string');
