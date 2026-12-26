/**
 * Local wall-clock date utilities for Calisthenics OS.
 *
 * Uses local calendar getters exclusively (never `toISOString()`) so day
 * boundaries and date keys always reflect the athlete's device timezone.
 */

export type LocalDayIndex = 0 | 1 | 2 | 3 | 4 | 5 | 6;

export const DAY_NAMES_SHORT = [
  'Mon',
  'Tue',
  'Wed',
  'Thu',
  'Fri',
  'Sat',
  'Sun',
] as const;

export const DAY_NAMES_FULL = [
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
  'Sunday',
] as const;

const MONTH_NAMES_SHORT = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

/**
 * Maps a Date to a Monday-first weekday index (0 = Mon ... 6 = Sun)
 * using local wall-clock time.
 */
export function getLocalDayIndex(date: Date = new Date()): LocalDayIndex {
  return ((date.getDay() + 6) % 7) as LocalDayIndex;
}

/**
 * Formats a Date as a local calendar key (`YYYY-MM-DD`).
 */
export function getLocalDateKey(date: Date = new Date()): string {
  const year = String(date.getFullYear()).padStart(4, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Formats a Date as a compact local label, e.g. `"Sat, Dec 26"`.
 */
export function formatShortDate(date: Date = new Date()): string {
  const dayName = DAY_NAMES_SHORT[getLocalDayIndex(date)];
  const monthName = MONTH_NAMES_SHORT[date.getMonth()];
  const dayOfMonth = date.getDate();
  return `${dayName}, ${monthName} ${dayOfMonth}`;
}

/**
 * Formats elapsed time since a previous timestamp for GtG spacing cues.
 */
export function formatElapsedAgo(
  timestampMs: number | null,
  nowMs: number = Date.now()
): string {
  if (timestampMs === null || !Number.isFinite(timestampMs)) {
    return 'No sets today';
  }

  const elapsedMs = Math.max(0, nowMs - timestampMs);
  const totalMinutes = Math.floor(elapsedMs / 60_000);

  if (totalMinutes < 1) {
    return 'Just now';
  }

  if (totalMinutes < 60) {
    return `${totalMinutes}m ago`;
  }

  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;

  if (hours < 24) {
    return minutes === 0 ? `${hours}h ago` : `${hours}h ${minutes}m ago`;
  }

  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}
