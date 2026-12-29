import { describe, expect, it } from 'vitest';
import { fromHomeClock, toHomeClock } from './home-time';

describe('clocks of the home', () => {
  it('reads and writes an instant by the time zone of the home', () => {
    expect(toHomeClock('2026-10-14T10:00:00.000Z', 'Europe/Paris')).toBe('2026-10-14T12:00');
    expect(fromHomeClock('2026-10-14T12:00', 'Europe/Paris').toISOString()).toBe(
      '2026-10-14T10:00:00.000Z',
    );
    expect(toHomeClock('2026-10-14T22:30:00.000Z', 'Europe/Paris')).toBe('2026-10-15T00:30');
    expect(fromHomeClock('2026-01-05T09:00', 'America/Martinique').toISOString()).toBe(
      '2026-01-05T13:00:00.000Z',
    );
  });
  it('keeps the round trip through both clock changes of the year', () => {
    for (const value of ['2026-03-29T09:00', '2026-10-25T09:00', '2026-10-25T00:15'])
      expect(toHomeClock(fromHomeClock(value, 'Europe/Paris'), 'Europe/Paris')).toBe(value);
  });
  it('says plainly that a value is not a date', () => {
    expect(toHomeClock('soon', 'Europe/Paris')).toBe('');
    expect(Number.isNaN(fromHomeClock('', 'Europe/Paris').getTime())).toBe(true);
  });
});
