import { describe, expect, it } from 'vitest';
import { recurrenceEnd } from './calendar-recurrence';

const day = (value: Date | null) =>
  value && [value.getFullYear(), value.getMonth() + 1, value.getDate()].join('-');

describe('end of a repeated appointment', () => {
  it('counts days and weeks', () => {
    const start = new Date(2026, 11, 29, 10, 30);
    expect(day(recurrenceEnd(start, 'DAILY', 7))).toBe('2027-1-4');
    expect(day(recurrenceEnd(start, 'WEEKLY', 3))).toBe('2027-1-12');
  });

  it('comes back to the 31st after a shorter month', () => {
    const start = new Date(2027, 0, 31, 10, 0);
    expect(day(recurrenceEnd(start, 'MONTHLY', 2))).toBe('2027-2-28');
    expect(day(recurrenceEnd(start, 'MONTHLY', 3))).toBe('2027-3-31');
  });

  it('refuses a number of repeats that makes no sense', () => {
    const start = new Date(2027, 0, 31);
    expect(recurrenceEnd(start, 'DAILY', 0)).toBeNull();
    expect(recurrenceEnd(start, 'DAILY', Number.NaN)).toBeNull();
    expect(recurrenceEnd(start, 'DAILY', 401)).toBeNull();
  });
});
