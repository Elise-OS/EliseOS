import { digestZonedTime } from '@elise/contracts';

/**
 * Appointments live by the clocks of the home, wherever the family opens the page from.
 * Without a known time zone (nothing loaded yet) the clocks of the browser are used.
 */

/** An instant as the home reads it: « 2026-10-14T12:00 », the format of a date and time field. */
export function toHomeClock(at: Date | string, timeZone?: string): string {
  const date = typeof at === 'string' ? new Date(at) : at;
  if (Number.isNaN(date.getTime())) return '';
  const parts = new Intl.DateTimeFormat('en-CA', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    ...(timeZone ? { timeZone } : {}),
  }).formatToParts(date);
  const part = (type: string) => parts.find((item) => item.type === type)?.value ?? '';
  return `${part('year')}-${part('month')}-${part('day')}T${part('hour')}:${part('minute')}`;
}

/** The instant written in a date and time field, by the clocks of the home. */
export function fromHomeClock(value: string, timeZone?: string): Date {
  const match = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})/.exec(value);
  if (!match) return new Date(Number.NaN);
  if (!timeZone) return new Date(value);
  return digestZonedTime(match[1]!, Number(match[2]) * 60 + Number(match[3]), timeZone);
}
