/**
 * The night of a home, for the alerts: the usual bedtime and wake-up time given at setup, and
 * the night window of the alert settings. Hours are minutes of the day, in the home timezone.
 */
export interface UsualHours {
  kind: string;
  startMinute: number | null;
  endMinute: number | null;
}

export interface NightWindow {
  startMinute: number;
  endMinute: number;
}

/** Habit kinds as the setup of the box stores them. */
export const BEDTIME_HABIT = 'Coucher';
export const WAKE_UP_HABIT = 'Lever';

const DAY = 1_440;
const NOON = 720;
/** Minutes since noon: an evening and the morning after it stay in order. */
const sinceNoon = (minute: number) => (minute - NOON + DAY) % DAY;
const clock = (minutesSinceNoon: number) => (minutesSinceNoon + NOON) % DAY;

function known(habits: UsualHours[], kind: string) {
  return habits.flatMap((habit) => {
    if (habit.kind !== kind || habit.startMinute === null || habit.endMinute === null) return [];
    const from = sinceNoon(habit.startMinute);
    const to = sinceNoon(habit.endMinute);
    return [{ from, to: Math.max(from, to) }];
  });
}

/**
 * The night window proposed while the family has not chosen one: it starts once the resident is
 * usually in bed, and stops before they usually get up. An ordinary evening or an early morning
 * is not night-time activity.
 */
export function usualNightWindow(standard: NightWindow, habits: UsualHours[]): NightWindow {
  const start = Math.max(
    sinceNoon(standard.startMinute),
    ...known(habits, BEDTIME_HABIT).map((habit) => habit.to),
  );
  const end = Math.min(
    sinceNoon(standard.endMinute),
    ...known(habits, WAKE_UP_HABIT).map((habit) => habit.from),
  );
  // Hours that leave less than four hours of night were not entered as a night: keep the default.
  if (end - start < 4 * 60) return standard;
  return { startMinute: clock(start), endMinute: clock(end) };
}

/**
 * The hours during which a resident lying in bed is expected not to move: from the earliest
 * usual bedtime to the usual wake-up. `patienceMinutes` is the inactivity threshold: with a
 * short one, the morning starts later so that nobody is told before the latest usual wake-up.
 */
export function restHours(
  night: NightWindow,
  habits: UsualHours[],
  patienceMinutes: number,
): NightWindow | null {
  const starts = known(habits, BEDTIME_HABIT).map((habit) => habit.from);
  const ends = known(habits, WAKE_UP_HABIT).map((habit) =>
    Math.max(habit.from, habit.to - patienceMinutes),
  );
  if (sinceNoon(night.startMinute) < sinceNoon(night.endMinute)) {
    starts.push(sinceNoon(night.startMinute));
    ends.push(sinceNoon(night.endMinute));
  }
  if (!starts.length || !ends.length) return null;
  const start = Math.min(...starts);
  const end = Math.max(...ends);
  return start < end ? { startMinute: clock(start), endMinute: clock(end) } : null;
}
