import { describe, expect, it } from 'vitest';
import {
  CURATED_TRACKS,
  createDefaultState,
  DEFAULT_DAY_SCHEDULE,
} from '../../data/defaults';
import { EXERCISE_DB } from '../../data/exerciseDb';
import { SKILL_LADDER_ORDER } from '../../data/skillLadders';
import {
  analyzeWeeklySchedule,
  applyCuratedTrack,
  buildSkillClimbSeries,
  buildWaveChartSeries,
  computeConsistencyHeatmap,
  computeCurrentStreak,
  computeWeeklyLoadMap,
  formatWorkoutSummaryText,
  getEffectiveGtgTarget,
  getExerciseBestLabel,
  getLateralSwaps,
  getNextCycleRecommendation,
  getSessionFeedbackSuggestion,
  getSkillCoachingStatus,
  getSkillPrerequisites,
  graduateSkill,
  holdIncrementSeconds,
} from '../analytics';
import { compileProgram } from '../programCompiler';
import type { DayIndex, DaySlotType, IntensityMode, SessionFeedback } from '../../types/training';

describe('analytics', () => {
  describe('graduateSkill', () => {
    it('bumps skill rung, recalibrates matching gtgItems, marks phase gates met, and clears stale overrides', () => {
      const state = createDefaultState('2026-12-27');
      state.currentWeek = 5; // Phase 2
      state.exerciseOverrides = { w1_sa_b_B1: 'pl_tuck', w1_sa_a_B1: 'fl_adv_tuck' };
      state.slotOverrides = { sa_b_B1: 'pl_adv_tuck', sa_a_B1: 'fl_straddle' };

      const graduated = graduateSkill(state, 'planche');
      expect(graduated.profile.evaluations.planche?.currentRung).toBe(3); // 2 -> 3
      expect(graduated.profile.evaluations.planche?.readyToGraduate).toBe(false);

      const gtgPl = graduated.gtgItems.find((g) => g.skillId === 'planche');
      expect(gtgPl?.exerciseId).toBe('pl_adv_tuck');
      expect(gtgPl?.targetHoldSec).toBeGreaterThan(0);

      expect(graduated.gateChecks?.gate_p1_planche).toBe(true);
      expect(graduated.gateChecks?.gate_p2_planche).toBe(true);

      // Planche overrides cleared; Front Lever overrides preserved
      expect(graduated.exerciseOverrides).toEqual({ w1_sa_a_B1: 'fl_adv_tuck' });
      expect(graduated.slotOverrides).toEqual({ sa_a_B1: 'fl_straddle' });
    });

    it('supports explicit targetRung clamped inside [0..7]', () => {
      const state = createDefaultState('2026-12-27');
      expect(graduateSkill(state, 'hspu', 99).profile.evaluations.hspu?.currentRung).toBe(7);
      expect(graduateSkill(state, 'hspu', -5).profile.evaluations.hspu?.currentRung).toBe(0);
    });
  });

  describe('analyzeWeeklySchedule', () => {
    it('flags consecutive SA->SA, BA->BA, football_a adjacent to match, long high-CNS runs, and missing rest days with deterministic ids, suggestedAction, and zero mutation', () => {
      const badSchedule: Record<DayIndex, DaySlotType> = {
        0: 'sa_a',
        1: 'sa_b',
        2: 'ba_a',
        3: 'ba_b',
        4: 'football_a',
        5: 'football_match',
        6: 'football_b',
      };
      const snapshot = { ...badSchedule };
      const warnings = analyzeWeeklySchedule(badSchedule);
      const repeatWarnings = analyzeWeeklySchedule(badSchedule);

      // Non-mutating and deterministic
      expect(badSchedule).toEqual(snapshot);
      expect(repeatWarnings).toEqual(warnings);

      const ids = warnings.map((w) => w.id);
      expect(ids.every((id) => typeof id === 'string' && id.length > 0)).toBe(true);
      expect(new Set(ids).size).toBe(ids.length);

      for (const w of warnings) {
        expect(w.suggestedAction).toBeDefined();
        if (w.suggestedAction?.type === 'swap') {
          expect(w.suggestedAction.dayA).toBeGreaterThanOrEqual(0);
          expect(w.suggestedAction.dayA).toBeLessThanOrEqual(6);
          expect(w.suggestedAction.dayB).toBeGreaterThanOrEqual(0);
          expect(w.suggestedAction.dayB).toBeLessThanOrEqual(6);
          expect(w.suggestedAction.dayA).not.toBe(w.suggestedAction.dayB);
        } else if (w.suggestedAction?.type === 'assign') {
          expect(w.suggestedAction.dayIndex).toBeGreaterThanOrEqual(0);
          expect(w.suggestedAction.dayIndex).toBeLessThanOrEqual(6);
          expect(typeof w.suggestedAction.slotType).toBe('string');
        } else {
          throw new Error(`Unexpected suggestedAction on ${w.id}`);
        }
      }

      const titles = warnings.map((w) => w.title);
      expect(titles.some((t) => t.includes('Back-to-back Straight-Arm'))).toBe(true);
      expect(titles.some((t) => t.includes('Back-to-back Bent-Arm'))).toBe(true);
      expect(titles.some((t) => t.includes('Football Power next to Match'))).toBe(true);
      expect(titles.some((t) => t.includes('consecutive high-CNS days'))).toBe(true);
      expect(titles.some((t) => t.includes('No full Rest day'))).toBe(true);
    });

    it('returns fewer/no SA-SA/BA-BA collision warnings on the default balanced split', () => {
      const warnings = analyzeWeeklySchedule(DEFAULT_DAY_SCHEDULE);
      expect(warnings.some((w) => w.title.includes('Back-to-back Straight-Arm'))).toBe(false);
      expect(warnings.some((w) => w.title.includes('Back-to-back Bent-Arm'))).toBe(false);
      expect(warnings.some((w) => w.title.includes('No full Rest day'))).toBe(false);
    });
  });

  describe('getEffectiveGtgTarget', () => {
    const item = createDefaultState('2026-12-27').gtgItems[1]; // dailyTargetSets: 5

    it('returns full target on normal training days', () => {
      const res = getEffectiveGtgTarget(item, false, 'sa_a');
      expect(res.mode).toBe('full');
      expect(res.effectiveSets).toBe(item.dailyTargetSets);
    });

    it('tapers to ~50% on W4 deload weeks and restores full target with overrideFull', () => {
      const res = getEffectiveGtgTarget(item, true, 'sa_a');
      expect(res.mode).toBe('deload');
      expect(res.effectiveSets).toBe(3); // round(5 * 0.5)

      const overridden = getEffectiveGtgTarget(item, true, 'sa_a', true);
      expect(overridden.mode).toBe('full');
      expect(overridden.effectiveSets).toBe(item.dailyTargetSets);
      expect(overridden.note).toContain('Override active');
    });

    it('keeps 1–2 light crisp feeler sets on Match Day (never 0) and restores full target with overrideFull', () => {
      const res = getEffectiveGtgTarget(item, false, 'football_match');
      expect(res.mode).toBe('match_optional');
      expect(res.effectiveSets).toBeGreaterThanOrEqual(1);
      expect(res.effectiveSets).toBeLessThanOrEqual(2);
      expect(res.effectiveSets).toBe(2); // clamp(round(5 * 0.35), 1, 2)

      const smallItem = { ...item, dailyTargetSets: 2 };
      const smallRes = getEffectiveGtgTarget(smallItem, false, 'football_match');
      expect(smallRes.mode).toBe('match_optional');
      expect(smallRes.effectiveSets).toBe(1);

      const overridden = getEffectiveGtgTarget(item, false, 'football_match', true);
      expect(overridden.mode).toBe('full');
      expect(overridden.effectiveSets).toBe(item.dailyTargetSets);
      expect(overridden.note).toContain('Override active');
    });
  });

  describe('getSkillPrerequisites', () => {
    it('returns both strength and mobility chips for all 7 skills × rungs 0–7', () => {
      const state = createDefaultState('2026-12-27');
      expect(SKILL_LADDER_ORDER).toHaveLength(7);

      for (const skillId of SKILL_LADDER_ORDER) {
        for (let rung = 0; rung <= 7; rung++) {
          const chips = getSkillPrerequisites(skillId, rung, state.profile);
          expect(chips.length, `${skillId} R${rung} should return chips`).toBeGreaterThanOrEqual(2);
          expect(
            chips.some((c) => c.kind === 'strength'),
            `${skillId} R${rung} missing strength chip`
          ).toBe(true);
          expect(
            chips.some((c) => c.kind === 'mobility'),
            `${skillId} R${rung} missing mobility chip`
          ).toBe(true);
          for (const chip of chips) {
            expect(chip.label.trim().length).toBeGreaterThan(0);
            expect(chip.detail.trim().length).toBeGreaterThan(0);
            expect(typeof chip.met).toBe('boolean');
          }
        }
      }

      // Benchmark sensitivity check
      const tightProfile = {
        ...state.profile,
        benchmarks: { ...state.profile.benchmarks, hipFlexorTight: true, lSitHoldSec: 5 },
      };
      const openProfile = {
        ...state.profile,
        benchmarks: { ...state.profile.benchmarks, hipFlexorTight: false, lSitHoldSec: 5 },
      };
      const tightChip = getSkillPrerequisites('press_hs', 2, tightProfile).find(
        (c) => c.label === 'Pike Compression'
      );
      const openChip = getSkillPrerequisites('press_hs', 2, openProfile).find(
        (c) => c.label === 'Pike Compression'
      );
      expect(tightChip?.met).toBe(false);
      expect(openChip?.met).toBe(true);
    });
  });

  describe('getSessionFeedbackSuggestion', () => {
    it('returns concrete mode-aware guidance across all 4 feedback options × 3 intensity modes', () => {
      const feedbacks: SessionFeedback[] = ['too_easy', 'dialed_in', 'too_hard', 'tight'];
      const modes: IntensityMode[] = ['full', 'moderate', 'cervical_safe'];

      for (const feedback of feedbacks) {
        for (const mode of modes) {
          const res = getSessionFeedbackSuggestion(feedback, mode);
          expect(res.title.trim().length).toBeGreaterThan(0);
          expect(res.detail.trim().length).toBeGreaterThan(0);
        }
      }

      expect(getSessionFeedbackSuggestion('too_easy', 'full').action).toBe('progress_tip');
      expect(getSessionFeedbackSuggestion('too_easy', 'moderate').action).toBe('progress_tip');
      expect(getSessionFeedbackSuggestion('too_easy', 'cervical_safe').action).toBe('progress_tip');
      expect(getSessionFeedbackSuggestion('dialed_in', 'full').action).toBe('hold_steady');
      expect(getSessionFeedbackSuggestion('too_hard', 'full').action).toBe('intensity_moderate');
      expect(getSessionFeedbackSuggestion('too_hard', 'moderate').action).toBe('regress_tip');
      expect(getSessionFeedbackSuggestion('too_hard', 'cervical_safe').action).toBe('regress_tip');
      expect(getSessionFeedbackSuggestion('tight', 'full').action).toBe('intensity_cervical');
      expect(getSessionFeedbackSuggestion('tight', 'moderate').action).toBe('intensity_cervical');
      expect(getSessionFeedbackSuggestion('tight', 'cervical_safe').action).toBe('regress_tip');
    });
  });

  describe('computeWeeklyLoadMap', () => {
    it('aggregates SA, BA, core, football, cervical load, push:pull ratio, and per-day totals', () => {
      const state = createDefaultState('2026-12-27');
      const program = compileProgram(state.profile);
      const load = computeWeeklyLoadMap(program.weeks[0]);

      expect(load.straightArm).toBeGreaterThan(0);
      expect(load.bentArm).toBeGreaterThan(0);
      expect(load.lowerFootball).toBeGreaterThan(0);
      expect(load.totalSets).toBeGreaterThan(0);
      expect(load.pushPullRatio).toBeGreaterThan(0);
      expect(Object.keys(load.days)).toHaveLength(7);
      expect(load.days[6].sa).toBe(0);
      expect(load.days[6].ba).toBe(0);
    });
  });

  describe('computeConsistencyHeatmap and computeCurrentStreak', () => {
    it('builds an 84-day (12-week) heatmap ending on todayDateKey with accurate intensity levels', () => {
      const state = createDefaultState('2026-12-27');
      state.workoutLogs['2026-12-27'] = {
        dateKey: '2026-12-27',
        slotType: 'sa_a',
        completed: true,
        sets: {
          rx1: [
            { exerciseId: 'fl_tuck', prescriptionId: 'rx1', setIndex: 0, completed: true, timestampMs: 1 },
          ],
        },
        updatedAtMs: 1,
      };
      state.gtgLogs['2026-12-27'] = [
        {
          id: 'g1',
          itemId: 'gtg_pl_tuck',
          exerciseId: 'pl_tuck',
          dateKey: '2026-12-27',
          timestampMs: 1,
        },
      ];
      state.workoutLogs['2026-12-26'] = {
        dateKey: '2026-12-26',
        slotType: 'ba_a',
        completed: true,
        sets: {},
        updatedAtMs: 1,
      };

      const heatmap = computeConsistencyHeatmap(state, '2026-12-27', 12);
      expect(heatmap).toHaveLength(84);
      expect(heatmap[83].dateKey).toBe('2026-12-27');
      expect(heatmap[83].isToday).toBe(true);
      expect(heatmap[83].level).toBe(4);
      expect(heatmap[82].dateKey).toBe('2026-12-26');
      expect(heatmap[82].level).toBe(3);

      const streak = computeCurrentStreak(state, '2026-12-27');
      expect(streak.currentDays).toBe(2);
      expect(streak.bestDays).toBe(2);
      expect(streak.totalSessions).toBe(2);
      expect(streak.totalGtgSets).toBe(1);
    });
  });

  describe('buildWaveChartSeries, formatWorkoutSummaryText, and getLateralSwaps', () => {
    it('builds a 24-week 3:1 sawtooth series with deload troughs strictly below W3 peaks', () => {
      const state = createDefaultState('2026-12-27');
      const program = compileProgram(state.profile);
      const series = buildWaveChartSeries(program);

      expect(series).toHaveLength(24);
      for (let p = 0; p < 6; p++) {
        const w3 = series[p * 4 + 2];
        const w4 = series[p * 4 + 3];
        expect(w4.isDeload).toBe(true);
        expect(w4.totalSets).toBeLessThan(w3.totalSets);
        expect(w4.avgIntensityScore).toBeLessThan(w3.avgIntensityScore);
      }
    });

    it('formats crisp shareable workout summary text including feel and set progress', () => {
      const state = createDefaultState('2026-12-27');
      const program = compileProgram(state.profile);
      const dayPlan = program.weeks[0].days[0];
      const text = formatWorkoutSummaryText(
        dayPlan,
        {
          dateKey: '2026-12-27',
          slotType: 'sa_a',
          completed: true,
          sessionFeel: 'crisp',
          sets: {},
          updatedAtMs: 1,
        },
        1,
        1,
        '2026-12-27'
      );

      expect(text).toContain('P1 W1 (2026-12-27)');
      expect(text).toContain('Feel: Crisp');
      expect(text).toContain('Completed: 0/');
    });

    it('returns deduped valid lateral swaps excluding self and resolving in EXERCISE_DB', () => {
      const swaps = getLateralSwaps('w_dip');
      expect(swaps.length).toBeGreaterThan(0);
      expect(swaps).not.toContain('w_dip');
      for (const id of swaps) {
        expect(EXERCISE_DB[id]).toBeDefined();
      }
      expect(getLateralSwaps('nonexistent_id')).toEqual([]);
    });

    it('filters getLateralSwaps by equipmentAvailable (0 ring swaps when rings excluded)', () => {
      const noRings = DEFAULT_ATHLETE_PROFILE_NO_RINGS();
      for (const id of Object.keys(EXERCISE_DB)) {
        const swaps = getLateralSwaps(id, noRings);
        for (const swapId of swaps) {
          expect(
            EXERCISE_DB[swapId].equipment.includes('rings'),
            `${id} leaked ring swap ${swapId}`
          ).toBe(false);
        }
      }

      // Direct ring exercise swap returns only non-ring swaps when rings excluded
      const ringDipNoRings = getLateralSwaps('ring_dip', noRings);
      expect(ringDipNoRings.every((id) => !EXERCISE_DB[id].equipment.includes('rings'))).toBe(true);
      const ringDipWithRings = getLateralSwaps('ring_dip', [...noRings, 'rings']);
      expect(ringDipWithRings.length).toBeGreaterThanOrEqual(ringDipNoRings.length);

      // Minimal gear filter enforces floor/wall/bar only
      const minimalGear: Array<'floor' | 'wall' | 'bar'> = ['floor', 'wall', 'bar'];
      const allowed = new Set(['floor', 'wall', 'bar', 'none']);
      for (const id of Object.keys(EXERCISE_DB)) {
        for (const swapId of getLateralSwaps(id, minimalGear)) {
          expect(
            EXERCISE_DB[swapId].equipment.every((tag) => allowed.has(tag)),
            `${id} leaked unavailable gear swap ${swapId}`
          ).toBe(true);
        }
      }
    });
  });

  describe('holdIncrementSeconds', () => {
    it('clamps progression step cleanly between 1s and 5s', () => {
      expect(holdIncrementSeconds(Number.NaN)).toBe(1);
      expect(holdIncrementSeconds(-10)).toBe(1);
      expect(holdIncrementSeconds(0)).toBe(1);
      expect(holdIncrementSeconds(8)).toBe(1);
      expect(holdIncrementSeconds(20)).toBe(2);
      expect(holdIncrementSeconds(35)).toBe(4);
      expect(holdIncrementSeconds(50)).toBe(5);
      expect(holdIncrementSeconds(120)).toBe(5);
    });
  });

  describe('getSkillCoachingStatus', () => {
    it('covers all 5 coaching states: fatigued, stalled (history & sessions), ready, progressing, and baseline', () => {
      const today = '2026-12-27';

      // baseline (no PR, not ready, low feedback)
      const base = createDefaultState(today);
      base.profile.evaluations.front_lever = {
        skillId: 'front_lever',
        currentRung: 2,
        maxHoldSec: 6,
        cleanForm: true,
        readyToGraduate: false,
        evaluatedAt: '2026-11-01',
      };
      base.evaluationHistory = [];
      const baselineRes = getSkillCoachingStatus('front_lever', base, today);
      expect(baselineRes.status).toBe('baseline');
      expect(baselineRes.holdIncrementSec).toBe(1);
      expect(baselineRes.reason.length).toBeGreaterThan(0);

      // progressing (PR in trailing 14d)
      const progressing = structuredClone(base);
      progressing.evaluationHistory = [
        {
          id: 'pr1',
          skillId: 'front_lever',
          rung: 2,
          maxHoldSec: 8,
          dateKey: '2026-12-20',
          isPR: true,
        },
      ];
      expect(getSkillCoachingStatus('front_lever', progressing, today).status).toBe('progressing');

      // ready (readyToGraduate gate met)
      const ready = structuredClone(base);
      ready.profile.evaluations.front_lever = {
        ...ready.profile.evaluations.front_lever!,
        readyToGraduate: true,
      };
      expect(getSkillCoachingStatus('front_lever', ready, today).status).toBe('ready');

      // stalled via 3+ flat non-PR evaluationHistory entries
      const stalledHistory = structuredClone(base);
      stalledHistory.evaluationHistory = [
        { id: 'e1', skillId: 'front_lever', rung: 2, maxHoldSec: 6, dateKey: '2026-12-10', isPR: false },
        { id: 'e2', skillId: 'front_lever', rung: 2, maxHoldSec: 6, dateKey: '2026-12-17', isPR: false },
        { id: 'e3', skillId: 'front_lever', rung: 2, maxHoldSec: 6, dateKey: '2026-12-24', isPR: false },
      ];
      expect(getSkillCoachingStatus('front_lever', stalledHistory, today).status).toBe('stalled');

      // stalled via 3+ completed skill sessions after latest PR
      const stalledSessions = structuredClone(progressing);
      for (const dateKey of ['2026-12-22', '2026-12-24', '2026-12-26']) {
        stalledSessions.workoutLogs[dateKey] = {
          dateKey,
          slotType: 'sa_a',
          completed: true,
          sets: {
            rx1: [
              {
                exerciseId: 'fl_tuck',
                prescriptionId: 'rx1',
                setIndex: 0,
                completed: true,
                timestampMs: 1,
              },
            ],
          },
          updatedAtMs: 1,
        };
      }
      expect(getSkillCoachingStatus('front_lever', stalledSessions, today).status).toBe('stalled');

      // fatigued takes precedence when 2+ of last 3 feedback logs are too_hard/tight
      const fatigued = structuredClone(ready);
      fatigued.workoutLogs = {
        '2026-12-24': {
          dateKey: '2026-12-24',
          slotType: 'sa_a',
          completed: true,
          sessionFeedback: 'too_hard',
          sets: {},
          updatedAtMs: 1,
        },
        '2026-12-25': {
          dateKey: '2026-12-25',
          slotType: 'ba_a',
          completed: true,
          sessionFeedback: 'dialed_in',
          sets: {},
          updatedAtMs: 2,
        },
        '2026-12-26': {
          dateKey: '2026-12-26',
          slotType: 'sa_b',
          completed: true,
          sessionFeedback: 'tight',
          sets: {},
          updatedAtMs: 3,
        },
      };
      expect(getSkillCoachingStatus('front_lever', fatigued, today).status).toBe('fatigued');
    });
  });

  describe('buildSkillClimbSeries', () => {
    it('returns monotonic high-water rungs, merges same-day entries, and handles empty state', () => {
      const empty = createDefaultState('2026-12-27');
      delete empty.profile.evaluations.planche;
      empty.evaluationHistory = [];
      expect(buildSkillClimbSeries(empty, 'planche')).toEqual([]);

      const state = createDefaultState('2026-12-27');
      state.profile.evaluations.planche = {
        skillId: 'planche',
        currentRung: 2, // temporary regression below earlier rung 3
        maxHoldSec: 10,
        evaluatedAt: '2026-12-20',
      };
      state.evaluationHistory = [
        { id: 'h1', skillId: 'planche', rung: 1, maxHoldSec: 8, dateKey: '2026-12-01', isPR: true },
        { id: 'h2', skillId: 'planche', rung: 3, maxHoldSec: 6, dateKey: '2026-12-10', isPR: true },
        { id: 'h3', skillId: 'planche', rung: 2, maxHoldSec: 12, dateKey: '2026-12-10', isPR: false },
        { id: 'h4', skillId: 'front_lever', rung: 5, maxHoldSec: 10, dateKey: '2026-12-12', isPR: true },
      ];

      const series = buildSkillClimbSeries(state, 'planche');
      expect(series).toHaveLength(3);
      expect(series.map((p) => p.dateKey)).toEqual(['2026-12-01', '2026-12-10', '2026-12-20']);
      expect(series.map((p) => p.rung)).toEqual([1, 3, 3]);
      expect(series[0].met).toBe(true);
      expect(series[1].met).toBe(true);
      for (let i = 1; i < series.length; i++) {
        expect(series[i].rung).toBeGreaterThanOrEqual(series[i - 1].rung);
      }
    });
  });

  describe('getExerciseBestLabel', () => {
    it('isolates skill PRs strictly by rung and maps weighted/benchmark fallbacks', () => {
      const state = createDefaultState('2026-12-27');
      state.profile.evaluations.front_lever = {
        skillId: 'front_lever',
        currentRung: 2,
        maxHoldSec: 12,
        evaluatedAt: '2026-12-27',
      };
      state.evaluationHistory = [
        { id: 'fl_r2', skillId: 'front_lever', rung: 2, maxHoldSec: 15, dateKey: '2026-12-20', isPR: true },
      ];

      // Same rung (fl_adv_tuck is R2) gets PR; neighboring rungs (fl_tuck R1, fl_one_leg R3) must NOT leak R2 PR
      expect(EXERCISE_DB.fl_tuck.rung).toBe(1);
      expect(EXERCISE_DB.fl_adv_tuck.rung).toBe(2);
      expect(EXERCISE_DB.fl_one_leg.rung).toBe(3);
      expect(getExerciseBestLabel('fl_adv_tuck', state)).toBe('Best: 15s');
      expect(getExerciseBestLabel('fl_tuck', state)).toBeNull();
      expect(getExerciseBestLabel('fl_one_leg', state)).toBeNull();

      // Weighted direct benchmark mappings
      expect(getExerciseBestLabel('w_pullup', state)).toBe('Best: +15kg × 6');
      expect(getExerciseBestLabel('w_dip', state)).toBe('Best: +15kg × 6');
      expect(getExerciseBestLabel('w_decline_pushup', state)).toBe('Best: +20kg');

      // Exercise-specific fallback (maxReps takes precedence; falls back to catch rate when unlogged) and nonexistent ID
      expect(getExerciseBestLabel('hs_kickup_drill', state)).toBe('Best: 4 reps');
      const noRepsState = structuredClone(state);
      delete noRepsState.profile.evaluations.handstand?.maxReps;
      expect(getExerciseBestLabel('hs_kickup_drill', noRepsState)).toBe('Best: 75% catch');
      expect(getExerciseBestLabel('nonexistent_id', state)).toBeNull();
    });
  });

  describe('getNextCycleRecommendation', () => {
    it('returns valid next-cycle recommendations across all 5 primary goals and appends minimal-gear note', () => {
      const goals: Array<'hspu' | 'press_hs' | 'front_lever' | 'planche' | 'muscle_up'> = [
        'hspu',
        'press_hs',
        'front_lever',
        'planche',
        'muscle_up',
      ];
      const trackIds = new Set(CURATED_TRACKS.map((t) => t.id));

      for (const goal of goals) {
        const state = createDefaultState('2026-12-27');
        state.profile.primaryGoal = goal;
        const rec = getNextCycleRecommendation(state);
        expect(rec.title.trim().length).toBeGreaterThan(0);
        expect(rec.detail.trim().length).toBeGreaterThan(0);
        expect(trackIds.has(rec.suggestedTrackId)).toBe(true);
        expect(goals).toContain(rec.suggestedPrimaryGoal);
      }

      const hspuLowPress = createDefaultState('2026-12-27');
      hspuLowPress.profile.primaryGoal = 'hspu';
      hspuLowPress.profile.evaluations.press_hs = {
        skillId: 'press_hs',
        currentRung: 1,
        evaluatedAt: '2026-12-27',
      };
      expect(getNextCycleRecommendation(hspuLowPress).suggestedTrackId).toBe('press_hs_balance');

      const hspuHighPressPlanche = createDefaultState('2026-12-27');
      hspuHighPressPlanche.profile.primaryGoal = 'hspu';
      hspuHighPressPlanche.profile.evaluations.press_hs = {
        skillId: 'press_hs',
        currentRung: 5,
        evaluatedAt: '2026-12-27',
      };
      hspuHighPressPlanche.profile.evaluations.planche = {
        skillId: 'planche',
        currentRung: 5,
        evaluatedAt: '2026-12-27',
      };
      hspuHighPressPlanche.profile.equipmentAvailable = ['floor', 'wall', 'bar'];
      const rec = getNextCycleRecommendation(hspuHighPressPlanche);
      expect(rec.suggestedTrackId).toBe('front_lever_mu');
      expect(rec.detail).toContain('floor/wall/bar');
    });
  });

  describe('applyCuratedTrack', () => {
    it('applies curated tracks non-destructively, preserving logs, PRs, pins, and explicit secondaryGoal: null', () => {
      const state = createDefaultState('2026-12-27');
      state.workoutLogs['2026-12-26'] = {
        dateKey: '2026-12-26',
        slotType: 'sa_a',
        completed: true,
        sets: {},
        updatedAtMs: 1,
      };
      state.gtgLogs['2026-12-26'] = [
        { id: 'g1', itemId: 'gtg_pl', exerciseId: 'pl_tuck', dateKey: '2026-12-26', timestampMs: 1 },
      ];
      state.evaluationHistory = [
        { id: 'pr1', skillId: 'hspu', rung: 2, maxReps: 6, dateKey: '2026-12-20', isPR: true },
      ];
      state.pinnedExerciseIds = ['fl_tuck', 'w_pullup'];
      state.tempDayOverrides = { '2026-12-27': 'ba_a' };

      const pressBalance = CURATED_TRACKS.find((t) => t.id === 'press_hs_balance')!;
      const updated = applyCuratedTrack(state, pressBalance);

      // Original state unmutated
      expect(state.profile.primaryGoal).toBe('hspu');
      expect(state.profile.secondaryGoal).toBe('press_hs');

      // Track applied with explicit null secondaryGoal preserved
      expect(updated.profile.primaryGoal).toBe('press_hs');
      expect(updated.profile.secondaryGoal).toBeNull();
      expect(updated.profile.goals.press_hs.role).toBe('primary');
      expect(updated.profile.goals.handstand.role).toBe('secondary');

      // Logs, PRs, evaluations, pins, and tempDayOverrides preserved
      expect(updated.workoutLogs).toBe(state.workoutLogs);
      expect(updated.gtgLogs).toBe(state.gtgLogs);
      expect(updated.profile.evaluations).toBe(state.profile.evaluations);
      expect(updated.evaluationHistory).toBe(state.evaluationHistory);
      expect(updated.pinnedExerciseIds).toBe(state.pinnedExerciseIds);
      expect(updated.tempDayOverrides).toBe(state.tempDayOverrides);

      // Equipment & schedule overrides honored
      const minimal = CURATED_TRACKS.find((t) => t.id === 'minimal_gear')!;
      const minUpdated = applyCuratedTrack(updated, minimal);
      expect(minUpdated.profile.equipmentAvailable).toEqual(['floor', 'wall', 'bar']);

      const inSeason = CURATED_TRACKS.find((t) => t.id === 'in_season_football')!;
      const seasonUpdated = applyCuratedTrack(minUpdated, inSeason);
      expect(seasonUpdated.dayScheduleOverride).toEqual(inSeason.scheduleOverride);
    });
  });
});

function DEFAULT_ATHLETE_PROFILE_NO_RINGS() {
  return createDefaultState('2026-12-27').profile.equipmentAvailable.filter((e) => e !== 'rings');
}
