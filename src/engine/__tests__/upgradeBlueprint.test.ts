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
import { formatPlainEffort } from '../../utils/plainEnglish';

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

  it('trims SA dynamic movements (press_ctw_straddle_neg, pl_tuck_press) under tendons_tender readiness', () => {
    const state = createDefaultState('2026-12-29');
    const baseDay = compileSingleDay(state.profile, 1, 0);
    const dynamicSaDay = {
      ...baseDay,
      prescriptions: [
        { ...baseDay.prescriptions[0], exerciseId: 'press_ctw_straddle_neg', isIsometric: false, sets: 3, setsReps: '3 × 2' },
        { ...baseDay.prescriptions[1], exerciseId: 'pl_tuck_press', isIsometric: false, sets: 4, setsReps: '4 × 3' },
      ],
    };

    const trimmed = applyReadinessToDayPlan(dynamicSaDay, 'tendons_tender');
    expect(trimmed.prescriptions[0].sets).toBe(2);
    expect(trimmed.prescriptions[0].intensity).toContain('Tendon-Easy');
    expect(trimmed.prescriptions[1].sets).toBe(3);
    expect(trimmed.prescriptions[1].intensity).toContain('Tendon-Easy');
  });

  it('flags cross-session Planche GtG + Back Lever clash, 48h window, and daily mu_strict_single load via computeTendonFreshness', () => {
    const state = createDefaultState('2026-12-29');
    const baseDay = compileSingleDay(state.profile, 1, 0);
    const blDay = {
      ...baseDay,
      prescriptions: [{ ...baseDay.prescriptions[0], exerciseId: 'bl_tuck' }],
    };
    const plancheGtg = [
      { ...state.gtgItems[1], exerciseId: 'pl_tuck', enabled: true },
    ];
    const clashDots = computeTendonFreshness(DEFAULT_DAY_SCHEDULE, 0, blDay, 'fresh', plancheGtg);
    const clashElbow = clashDots.find((d) => d.area === 'elbows');
    expect(clashElbow?.status).toBe('loaded');
    expect(clashElbow?.note).toMatch(/Planche GtG \+ Back Lever clash/i);

    // 48h window: day 2 (Wed, football_match) with prev2Idx = day 0 (Mon, sa_a)
    const restMatchDay = compileSingleDay(state.profile, 1, 2);
    const windowDots = computeTendonFreshness(DEFAULT_DAY_SCHEDULE, 2, restMatchDay, 'fresh', []);
    expect(windowDots.find((d) => d.area === 'elbows')?.status).toBe('moderate');
    expect(windowDots.find((d) => d.area === 'elbows')?.note).toMatch(/48h SA tendon window/i);

    // Daily 1RM mu_strict_single elbow-load warning
    const muGtg = [
      { ...state.gtgItems[0], exerciseId: 'mu_strict_single', enabled: true },
    ];
    const muDots = computeTendonFreshness(DEFAULT_DAY_SCHEDULE, 2, restMatchDay, 'fresh', muGtg);
    expect(muDots.find((d) => d.area === 'elbows')?.status).toBe('loaded');
    expect(muDots.find((d) => d.area === 'elbows')?.note).toMatch(/mu.*high pulls/i);
  });

  it('preserves Band prefixes and Deload suffixes in formatPlainEffort', () => {
    expect(formatPlainEffort('Med Band · 65% Max')).toMatch(/Med Band/i);
    expect(formatPlainEffort('Med Band · 65% Max')).toMatch(/65%/);
    expect(formatPlainEffort('Light→Free Band · RPE 8 · Deload')).toMatch(/Light→Free Band/i);
    expect(formatPlainEffort('Light→Free Band · RPE 8 · Deload')).toMatch(/Deload/);
    expect(formatPlainEffort('Heavy Band · Deload')).toMatch(/Heavy Band.*Deload/i);
  });

  it('recomputes readyToGraduate on import and sanitizes plancheLeanCm in storage.ts', () => {
    const state = createDefaultState('2026-12-29');
    const tampered = {
      ...state,
      profile: {
        ...state.profile,
        evaluations: {
          ...state.profile.evaluations,
          front_lever: {
            skillId: 'front_lever' as const,
            currentRung: 2,
            maxHoldSec: 5, // far below R2 target 15s
            readyToGraduate: true, // forged true -> must recompute false
            evaluatedAt: '2026-12-29',
          },
          planche: {
            skillId: 'planche' as const,
            currentRung: 2,
            maxHoldSec: 25, // meets/exceeds target -> must recompute true
            readyToGraduate: false,
            plancheLeanCm: 14.6,
            evaluatedAt: '2026-12-29',
          },
        },
      },
    };
    const reimported = importStateJson(JSON.stringify(tampered));
    expect(reimported.ok).toBe(true);
    if (reimported.ok) {
      expect(reimported.state.profile.evaluations.front_lever?.readyToGraduate).toBe(false);
      expect(reimported.state.profile.evaluations.planche?.readyToGraduate).toBe(true);
      expect(reimported.state.profile.evaluations.planche?.plancheLeanCm).toBe(15);
    }

    const clamped = {
      ...state,
      profile: {
        ...state.profile,
        evaluations: {
          ...state.profile.evaluations,
          planche: {
            skillId: 'planche' as const,
            currentRung: 2,
            plancheLeanCm: 99,
            evaluatedAt: '2026-12-29',
          },
        },
      },
    };
    const clampedResult = importStateJson(JSON.stringify(clamped));
    expect(clampedResult.ok).toBe(true);
    if (clampedResult.ok) {
      expect(clampedResult.state.profile.evaluations.planche?.plancheLeanCm).toBe(60);
    }
  });

  it('keeps ConstellationSkillMap roots unboxed (no bordered rect stroke) and provides keyboard focus-visible rings', () => {
    const constellation = readFileSync(
      resolve(ROOT_DIR, 'src/components/ConstellationSkillMap.tsx'),
      'utf8'
    );
    const rootBlockMatch = constellation.match(
      /Non-Clickable Foundation Root Anchors[\s\S]*?Clickable Skill Nodes/
    );
    expect(rootBlockMatch).not.toBeNull();
    expect(rootBlockMatch![0]).not.toContain('<rect');
    expect(rootBlockMatch![0]).toContain("cursor: 'default'");
    expect(constellation).toContain('static-meta');
    expect(constellation).toContain('csm-node');
    expect(constellation).toContain('group-focus-visible:opacity-95');
  });

  it('moves micro-step +/- controls into ExerciseModal with full step list while keeping TodayView card concise', async () => {
    const { getActiveMicroStep } = await import('../bottleneckEngine');
    const { SKILL_LADDERS } = await import('../../data/skillLadders');
    const state = createDefaultState();
    const hspuRung = SKILL_LADDERS.hspu.rungs.find(
      (r) => r.rung === (state.profile.evaluations.hspu?.currentRung ?? 0)
    );
    const info = getActiveMicroStep(
      state,
      'hspu',
      state.profile.evaluations.hspu?.currentRung ?? 0
    );
    expect(info.steps.length).toBeGreaterThan(0);
    expect(info.steps).toEqual(hspuRung?.microSteps ?? [info.label]);
    expect(info.total).toBe(info.steps.length);

    const todaySrc = readFileSync(resolve(ROOT_DIR, 'src/views/TodayView.tsx'), 'utf8');
    expect(todaySrc).not.toContain('Step down difficulty');
    expect(todaySrc).not.toContain('Step up difficulty');
    expect(todaySrc).not.toContain('onStepDownMicroStepForSkill');
    expect(todaySrc).toContain('rx.microStepLabel');

    const modalSrc = readFileSync(resolve(ROOT_DIR, 'src/components/ExerciseModal.tsx'), 'utf8');
    expect(modalSrc).toContain('onStepDownMicroStep');
    expect(modalSrc).toContain('onAdvanceMicroStep');
    expect(modalSrc).toContain('Previous micro-step');
    expect(modalSrc).toContain('Next micro-step');
    expect(modalSrc).toContain('aria-label="Micro-step ladder"');
  });
});
