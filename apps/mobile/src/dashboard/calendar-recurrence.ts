import type { CalendarRecurrence } from '@elise/contracts';

/**
 * End of the last day of a repeated appointment. Months are counted from the first day: an
 * appointment on the 31st falls on the last day of a shorter month, then on the 31st again.
 */
export function recurrenceEnd(start: Date, recurrence: CalendarRecurrence, count: number) {
  if (Number.isNaN(start.getTime()) || !Number.isInteger(count) || count < 1 || count > 400)
    return null;
  const steps = count - 1;
  const year = start.getFullYear();
  const month = start.getMonth();
  const day = start.getDate();
  if (recurrence === 'MONTHLY') {
    const lastDay = new Date(year, month + steps + 1, 0).getDate();
    return new Date(year, month + steps, Math.min(day, lastDay), 23, 59, 0, 0);
  }
  const days = recurrence === 'DAILY' ? steps : recurrence === 'WEEKLY' ? steps * 7 : 0;
  return new Date(year, month, day + days, 23, 59, 0, 0);
}
