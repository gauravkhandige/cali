import { describe, expect, it } from 'vitest';
import {
  DAY_NAMES_FULL,
  DAY_NAMES_SHORT,
  computeActiveTrainingWeek,
  formatElapsedAgo,
  formatShortDate,
  getClockRolloverUpdate,
  getLocalDateKey,
  getLocalDayIndex,
} from '../../utils/dateUtils';
import { resolveTodaySlotType } from '../analytics';
import { DEFAULT_DAY_SCHEDULE } from '../../data/defaults';

describe('dateUtils', () => {
  it('exports Monday-first day name arrays', () => {
    expect(DAY_NAMES_SHORT).toEqual(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']);
    expect(DAY_NAMES_FULL).toEqual([
      'Monday',
      'Tuesday',
      'Wednesday',
      'Thursday',
      'Friday',
      'Saturday',
      'Sunday',
    ]);
  });

  describe('getLocalDayIndex', () => {
    // 2026-12-21 is Monday ... 2026-12-27 is Sunday in local wall-clock time.
    const fullWeek = [
      { day: 21, jsDay: 1, expectedIndex: 0, label: 'Monday' },
      { day: 22, jsDay: 2, expectedIndex: 1, label: 'Tuesday' },
      { day: 23, jsDay: 3, expectedIndex: 2, label: 'Wednesday' },
      { day: 24, jsDay: 4, expectedIndex: 3, label: 'Thursday' },
      { day: 25, jsDay: 5, expectedIndex: 4, label: 'Friday' },
      { day: 26, jsDay: 6, expectedIndex: 5, label: 'Saturday' },
      { day: 27, jsDay: 0, expectedIndex: 6, label: 'Sunday' },
    ] as const;

    it('maps every day of the week at midday (Sun→6, Mon→0, ..., Sat→5)', () => {
      for (const entry of fullWeek) {
        const d = new Date(2026, 11, entry.day, 12, 0, 0, 0);
        expect(d.getDay(), `${entry.label} getDay()`).toBe(entry.jsDay);
        expect(getLocalDayIndex(d), `${entry.label} at 12:00`).toBe(entry.expectedIndex);
      }
    });

    it('preserves local day index at 00:30 morning and 23:30 night (no UTC shift)', () => {
      for (const entry of fullWeek) {
        const morning = new Date(2026, 11, entry.day, 0, 30, 0, 0);
        const night = new Date(2026, 11, entry.day, 23, 30, 0, 0);

        expect(morning.getDay()).toBe(entry.jsDay);
        expect(night.getDay()).toBe(entry.jsDay);
        expect(getLocalDayIndex(morning), `${entry.label} at 00:30`).toBe(entry.expectedIndex);
        expect(getLocalDayIndex(night), `${entry.label} at 23:30`).toBe(entry.expectedIndex);
      }
    });

    it('matches current local Date when called with no argument', () => {
      const now = new Date();
      const expected = (now.getDay() + 6) % 7;
      expect(getLocalDayIndex()).toBe(expected);
    });
  });

  describe('getLocalDateKey', () => {
    it('formats YYYY-MM-DD with zero-padding using local wall-clock fields', () => {
      expect(getLocalDateKey(new Date(2026, 0, 5, 0, 30, 0, 0))).toBe('2026-01-05');
      expect(getLocalDateKey(new Date(2026, 0, 5, 23, 30, 0, 0))).toBe('2026-01-05');
      expect(getLocalDateKey(new Date(2026, 11, 26, 0, 30, 0, 0))).toBe('2026-12-26');
      expect(getLocalDateKey(new Date(2026, 11, 26, 23, 30, 0, 0))).toBe('2026-12-26');
    });

    it('handles year boundaries at 00:30 and 23:30 without shifting dates', () => {
      expect(getLocalDateKey(new Date(2025, 11, 31, 23, 30, 0, 0))).toBe('2025-12-31');
      expect(getLocalDateKey(new Date(2026, 0, 1, 0, 30, 0, 0))).toBe('2026-01-01');
    });
  });

  describe('formatShortDate', () => {
    it('formats compact local weekday, month, and day labels', () => {
      expect(formatShortDate(new Date(2026, 11, 26, 0, 30, 0, 0))).toBe('Sat, Dec 26');
      expect(formatShortDate(new Date(2026, 11, 27, 23, 30, 0, 0))).toBe('Sun, Dec 27');
      expect(formatShortDate(new Date(2026, 0, 5, 9, 0, 0, 0))).toBe('Mon, Jan 5');
    });
  });

  describe('formatElapsedAgo', () => {
    const now = Date.UTC(2026, 11, 26, 12, 0, 0);

    it('returns "No sets today" for null or non-finite timestamps', () => {
      expect(formatElapsedAgo(null, now)).toBe('No sets today');
      expect(formatElapsedAgo(Number.NaN, now)).toBe('No sets today');
      expect(formatElapsedAgo(Number.POSITIVE_INFINITY, now)).toBe('No sets today');
    });

    it('returns "Just now" for sub-minute elapsed times and future timestamps', () => {
      expect(formatElapsedAgo(now, now)).toBe('Just now');
      expect(formatElapsedAgo(now - 59_000, now)).toBe('Just now');
      expect(formatElapsedAgo(now + 120_000, now)).toBe('Just now');
    });

    it('formats minutes, hours, hours + minutes, and days', () => {
      expect(formatElapsedAgo(now - 1 * 60_000, now)).toBe('1m ago');
      expect(formatElapsedAgo(now - 42 * 60_000, now)).toBe('42m ago');
      expect(formatElapsedAgo(now - 60 * 60_000, now)).toBe('1h ago');
      expect(formatElapsedAgo(now - 120 * 60_000, now)).toBe('2h ago');
      expect(formatElapsedAgo(now - 95 * 60_000, now)).toBe('1h 35m ago');
      expect(formatElapsedAgo(now - 26 * 60 * 60_000, now)).toBe('1d ago');
      expect(formatElapsedAgo(now - 72 * 60 * 60_000, now)).toBe('3d ago');
    });
  });

  describe('App.tsx clock & override helpers', () => {
    it('computes active training week cleanly across exact week boundaries and DST windows', () => {
      expect(computeActiveTrainingWeek('2026-03-02', '2026-03-02')).toBe(1);
      expect(computeActiveTrainingWeek('2026-03-02', '2026-03-08')).toBe(1);
      // 2026-03-08 is US DST spring-forward; 2026-03-09 must still cleanly roll to Week 2
      expect(computeActiveTrainingWeek('2026-03-02', '2026-03-09')).toBe(2);
      // 2026-11-01 is US DST fall-back; 2026-11-02 is 7 days after 2026-10-26 -> Week 2
      expect(computeActiveTrainingWeek('2026-10-26', '2026-11-02')).toBe(2);
      // Clamps before start to 1 and far future to 24
      expect(computeActiveTrainingWeek('2026-12-29', '2026-12-20')).toBe(1);
      expect(computeActiveTrainingWeek('2025-01-01', '2026-12-29')).toBe(24);
      expect(computeActiveTrainingWeek('bad', '2026-12-29')).toBe(1);
    });

    it('detects midnight clock rollover purely without redundant updates on the same day', () => {
      const sameDay = new Date(2026, 11, 29, 14, 0, 0, 0);
      expect(getClockRolloverUpdate({ index: 1, dateKey: '2026-12-29' }, sameDay)).toBeNull();

      const nextDay = new Date(2026, 11, 30, 0, 5, 0, 0);
      expect(getClockRolloverUpdate({ index: 1, dateKey: '2026-12-29' }, nextDay)).toEqual({
        index: 2,
        dateKey: '2026-12-30',
      });
    });

    it('honors 1-day temporary overrides for todaySlotType so GtG tapering stays in sync', () => {
      // Wednesday (index 2) is normally football_match
      expect(resolveTodaySlotType(DEFAULT_DAY_SCHEDULE, 2, '2026-12-30', undefined)).toBe(
        'football_match'
      );
      expect(
        resolveTodaySlotType(DEFAULT_DAY_SCHEDULE, 2, '2026-12-30', {
          '2026-12-30': 'sa_a',
        })
      ).toBe('sa_a');
      // Override on another date must not leak into today
      expect(
        resolveTodaySlotType(DEFAULT_DAY_SCHEDULE, 2, '2026-12-30', {
          '2026-12-31': 'sa_a',
        })
      ).toBe('football_match');
    });
  });
});

