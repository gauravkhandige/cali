import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DEFAULT_DAY_SCHEDULE, createDefaultState } from '../../data/defaults';
import { compileSingleDay, compileSingleWeek } from '../programCompiler';
import {
  applyReadinessToDayPlan,
  applySkipDayPlan,
  buildSkipDayOptions,
  computeTendonFreshness,
  countSkippedInWeek,
  detectBicepsTendonClash,
  getWeekChangeBrief,
  undoSkipDay,
} from '../sessionCoach';
import { exportStateJson, importStateJson } from '../../utils/storage';

const ROOT_DIR = resolve(process.cwd());

describe('upgrade blueprint engines (sessionCoach, skip-day, readiness, constellation & gating)', () => {
  it('computes minimal Tendon Freshness dots and responds to readiness presets', () => {
    const state = createDefaultState();
    const saDay = compileSingleDay(state.profile, 1, 0);

    const freshDots = computeTendonFreshness(DEFAULT_DAY_SCHEDULE, 0, saDay, 'fresh');
    expect(freshDots.map((d) => d.area)).toEqual(['elbows', 'wrists', 'shoulders', 'neck']);

    const tendonDots = computeTendonFreshness(DEFAULT_DAY_SCHEDULE, 0, saDay, 'tendons_tender');
    expect(tendonDots.find((d) => d.area === 'elbows')?.status).toBe('loaded');
    expect(tendonDots.find((d) => d.area === 'wrists')?.status).toBe('loaded');

    const neckDots = computeTendonFreshness(DEFAULT_DAY_SCHEDULE, 0, saDay, 'neck_tight');
    expect(neckDots.find((d) => d.area === 'neck')?.status).toBe('loaded');
  });

  it('detects heavy Planche + Back Lever biceps-tendon clash inside a session', () => {
    const state = createDefaultState();
    const baseDay = compileSingleDay(state.profile, 1, 0);
    const clashDay = {
      ...baseDay,
      prescriptions: [
        { ...baseDay.prescriptions[0], exerciseId: 'pl_planche_lean' },
        { ...baseDay.prescriptions[1], exerciseId: 'bl_tuck' },
      ],
    };
    expect(detectBicepsTendonClash(clashDay)).toContain('biceps-tendon');

    const cleanDay = {
      ...baseDay,
      prescriptions: [{ ...baseDay.prescriptions[0], exerciseId: 'pl_planche_lean' }],
    };
    expect(detectBicepsTendonClash(cleanDay)).toBeNull();
  });

  it('emits distinct week-change coach briefs across W1, W2, W3, W4 deload, and P2 reset', () => {
    const state = createDefaultState();
    const w1 = compileSingleWeek(state.profile, 1);
    const w2 = compileSingleWeek(state.profile, 2);
    const w3 = compileSingleWeek(state.profile, 3);
    const w4 = compileSingleWeek(state.profile, 4);
    const w5 = compileSingleWeek(state.profile, 5);

    expect(getWeekChangeBrief(w1, null)).toMatch(/Week 1/i);
    expect(getWeekChangeBrief(w2, w1)).toMatch(/Base W1/i);
    expect(getWeekChangeBrief(w3, w2)).toMatch(/peak wave step/i);
    expect(getWeekChangeBrief(w4, w3)).toMatch(/40%/i);
    expect(getWeekChangeBrief(w5, w4)).toMatch(/Deload W4/i);
  });

  it('applies today-only readiness presets cleanly without permanently mutating base plan', () => {
    const state = createDefaultState();
    const saDay = compileSingleDay(state.profile, 1, 0);

    expect(applyReadinessToDayPlan(saDay, 'fresh')).toEqual(saDay);

    const tired = applyReadinessToDayPlan(saDay, 'tired');
    expect(tired.prescriptions[0].sets).toBe(Math.max(2, saDay.prescriptions[0].sets - 1));
    expect(tired.estimatedMinutes).toBeLessThan(saDay.estimatedMinutes);

    const tendonEasy = applyReadinessToDayPlan(saDay, 'tendons_tender');
    expect(tendonEasy.estimatedMinutes).toBeLessThan(saDay.estimatedMinutes);
    expect(tendonEasy.notes).toMatch(/tendon/i);
  });

  it('builds safe Skip-Day options, shifts forward while anchoring Football Match days, and cleanly undoes', () => {
    const base = createDefaultState();
    // Monday (0) = sa_a, Tue (1) = ba_a, Wed (2) = football_match, Thu (3) = sa_b, Fri (4) = ba_b, Sat (5) = football_match, Sun (6) = rest
    const options = buildSkipDayOptions(DEFAULT_DAY_SCHEDULE, 0, '2026-12-28');
    expect(options.map((o) => o.mode)).toEqual(['shift_forward', 'park_rest', 'clean_skip']);
    expect(options[0].recommended).toBe(true);

    // Shift forward: Mon -> rest, Tue gets Mon's sa_a, Wed (football_match) untouched!, Thu gets Tue's ba_a, Fri gets Thu's sa_b, Sun gets Fri's ba_b
    const shifted = applySkipDayPlan(base, 0, '2026-12-28', 1, 'shift_forward');
    expect(shifted.tempDayOverrides?.['2026-12-28']).toBe('rest');
    expect(shifted.tempDayOverrides?.['2026-12-29']).toBe('sa_a');
    expect(shifted.tempDayOverrides?.['2026-12-30']).toBeUndefined(); // Wed match untouched
    expect(shifted.tempDayOverrides?.['2026-12-31']).toBe('ba_a');
    expect(shifted.tempDayOverrides?.['2027-01-01']).toBe('sa_b');
    expect(shifted.tempDayOverrides?.['2027-01-02']).toBeUndefined(); // Sat match untouched
    expect(shifted.tempDayOverrides?.['2027-01-03']).toBe('ba_b');
    expect(countSkippedInWeek(shifted.skippedDays, 1)).toBe(1);

    // Undo restores original tempDayOverrides cleanly
    const undone = undoSkipDay(shifted, '2026-12-28');
    expect(undone.tempDayOverrides).toEqual({});
    expect(undone.skippedDays).toEqual({});

    // Park on rest day + Clean skip + 2 skips triggers repeat-week threshold
    const parked = applySkipDayPlan(base, 0, '2026-12-28', 1, 'park_rest');
    expect(parked.tempDayOverrides?.['2026-12-28']).toBe('rest');
    expect(parked.tempDayOverrides?.['2027-01-03']).toBe('sa_a');
    const cleanSecond = applySkipDayPlan(parked, 1, '2026-12-29', 1, 'clean_skip');
    expect(countSkippedInWeek(cleanSecond.skippedDays, 1)).toBe(2);

    // Storage round-trip preserves skippedDays and readinessOverrides
    const withReadiness = {
      ...cleanSecond,
      readinessOverrides: { '2026-12-29': 'tired' as const },
      dismissedReadinessDates: ['2026-12-28'],
      dismissedRepeatWeekKeys: ['w1'],
    };
    const exported = exportStateJson(withReadiness);
    const reimported = importStateJson(exported);
    expect(reimported.ok).toBe(true);
    if (reimported.ok) {
      expect(reimported.state.readinessOverrides?.['2026-12-29']).toBe('tired');
      expect(reimported.state.dismissedReadinessDates).toEqual(['2026-12-28']);
      expect(reimported.state.dismissedRepeatWeekKeys).toEqual(['w1']);
      expect(countSkippedInWeek(reimported.state.skippedDays, 1)).toBe(2);
    }
  });

  it('wires SkipDaySheet useBodyScrollLock, ConstellationSkillMap 7 skills, Roadmap gating, and Week 4 Gate Test Mode', () => {
    const skipSheet = readFileSync(resolve(ROOT_DIR, 'src/components/SkipDaySheet.tsx'), 'utf8');
    expect(skipSheet).toContain('useBodyScrollLock(open)');

    const constellation = readFileSync(
      resolve(ROOT_DIR, 'src/components/ConstellationSkillMap.tsx'),
      'utf8'
    );
    for (const skill of [
      'handstand',
      'hspu',
      'press_hs',
      'planche',
      'front_lever',
      'muscle_up',
      'back_lever',
    ]) {
      expect(constellation).toContain(`skillId: '${skill}'`);
    }
    expect(constellation).toContain('Push Base');
    expect(constellation).toContain('Core / Hollow');
    expect(constellation).toContain('Pull Base');
    expect(constellation).toContain("focusOnly: true");
    // Ensure Press-to-HS is NOT gated behind Planche, and MU is NOT gated behind FL/BL
    expect(constellation).toContain("press_hs: ['handstand', 'base_core', 'base_push']");
    expect(constellation).toContain("muscle_up: ['base_pull']");
    expect(constellation).not.toContain("planche', to: 'press_hs'");
    expect(constellation).not.toContain("front_lever', to: 'muscle_up'");
    expect(constellation).not.toContain("back_lever', to: 'muscle_up'");

    const skillMapView = readFileSync(resolve(ROOT_DIR, 'src/views/SkillMapView.tsx'), 'utf8');
    expect(skillMapView).not.toContain('Skill Switcher Pills');

    const planView = readFileSync(resolve(ROOT_DIR, 'src/views/PlanView.tsx'), 'utf8');
    expect(planView).toContain('Week 4 Gate Test Mode');
    expect(planView).toContain('Start Phase {phase.phaseNumber + 1}');
    expect(planView).toContain('Pass Phase {phase.phaseNumber - 1} Graduation Gates');
    expect(planView).toContain('active-focus-glow');
  });

  it('enforces 5-exercise MED core gym sessions, 3 calm tabs, and SessionSetupSheet body scroll lock', () => {
    const goals = ['hspu', 'press_hs', 'front_lever', 'planche', 'muscle_up'] as const;
    for (const primaryGoal of goals) {
      const state = createDefaultState('2026-12-29');
      state.profile.primaryGoal = primaryGoal;
      const week = compileSingleWeek(state.profile, 1);
      for (const day of Object.values(week.days)) {
        if (['sa_a', 'sa_b', 'ba_a', 'ba_b'].includes(day.slotType)) {
          expect(day.prescriptions.length).toBe(5);
          expect(day.prescriptions.some((p) => p.blockLabel === 'C2')).toBe(false);
        }
      }
    }

    const setupSheet = readFileSync(
      resolve(ROOT_DIR, 'src/components/SessionSetupSheet.tsx'),
      'utf8'
    );
    expect(setupSheet).toContain('useBodyScrollLock(isOpen)');

    const bottomNav = readFileSync(resolve(ROOT_DIR, 'src/components/BottomNav.tsx'), 'utf8');
    expect(bottomNav).toContain("grid-cols-3");
    expect(bottomNav).not.toContain("'guide'");

    const todayView = readFileSync(resolve(ROOT_DIR, 'src/views/TodayView.tsx'), 'utf8');
    expect(todayView).toContain('active-focus-glow');
    expect(todayView).toContain("mode === 'gym'");
    expect(todayView).toContain("mode === 'gtg'");
  });
});

