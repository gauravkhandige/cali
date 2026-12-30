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
  buildWaveChartSeries,
  computeWeeklyLoadMap,
  getEffectiveGtgTarget,
  getLateralSwaps,
  getNextCycleRecommendation,
  getSkillPrerequisites,
  graduateSkill,
  holdIncrementSeconds,
  recommendSkillPriority,
} from '../analytics';
import { formatMicroStepKey } from '../bottleneckEngine';
import { compileProgram } from '../programCompiler';
import type { DayIndex, DaySlotType } from '../../types/training';

describe('analytics', () => {
  describe('graduateSkill', () => {
    it('bumps skill rung, resets microStepIndex for the new rung, recalibrates matching gtgItems, marks phase gates met, and clears stale overrides', () => {
      const state = createDefaultState('2026-12-27');
      state.currentWeek = 5; // Phase 2
      state.exerciseOverrides = { w1_sa_b_B1: 'pl_tuck', w1_sa_a_B1: 'fl_adv_tuck' };
      state.slotOverrides = { sa_b_B1: 'pl_adv_tuck', sa_a_B1: 'fl_straddle' };
      state.microStepIndex = {
        [formatMicroStepKey('planche', 2)]: 3,
        [formatMicroStepKey('planche', 3)]: 2,
        [formatMicroStepKey('front_lever', 2)]: 1,
      };

      const graduated = graduateSkill(state, 'planche');
      expect(graduated.profile.evaluations.planche?.currentRung).toBe(3); // 2 -> 3
      expect(graduated.profile.evaluations.planche?.readyToGraduate).toBe(false);

      // New rung starts cleanly at micro-step 0 while other skills stay intact
      expect(graduated.microStepIndex?.[formatMicroStepKey('planche', 3)]).toBe(0);
      expect(graduated.microStepIndex?.[formatMicroStepKey('front_lever', 2)]).toBe(1);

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

    it('scales maxHoldSec and maxReps upward to prevent phantom carryover and preserves targetHoldSec on hs_kickup_drill', () => {
      const state = createDefaultState('2026-12-27');
      state.profile.evaluations.front_lever = {
        skillId: 'front_lever',
        currentRung: 2,
        maxHoldSec: 12,
        readyToGraduate: true,
        evaluatedAt: '2026-12-20',
      };
      const gradFl = graduateSkill(state, 'front_lever');
      expect(gradFl.profile.evaluations.front_lever?.currentRung).toBe(3);
      expect(gradFl.profile.evaluations.front_lever?.maxHoldSec).toBe(8); // round(12 * 0.65)
      expect(gradFl.profile.evaluations.front_lever?.readyToGraduate).toBe(false);

      // Tiny hold floors at 4s on upward graduation
      state.profile.evaluations.planche = {
        skillId: 'planche',
        currentRung: 2,
        maxHoldSec: 5,
        evaluatedAt: '2026-12-20',
      };
      expect(graduateSkill(state, 'planche').profile.evaluations.planche?.maxHoldSec).toBe(4);

      // Dynamic reps scale to 60% (floor 1) upward, stay unchanged downward
      state.profile.evaluations.hspu = {
        skillId: 'hspu',
        currentRung: 2,
        maxReps: 10,
        evaluatedAt: '2026-12-20',
      };
      expect(graduateSkill(state, 'hspu').profile.evaluations.hspu?.maxReps).toBe(6);
      expect(graduateSkill(state, 'hspu', 1).profile.evaluations.hspu?.maxReps).toBe(10);

      // Handstand graduation onto rung 3 (hs_kickup_drill) preserves targetHoldSec
      state.profile.evaluations.handstand = {
        skillId: 'handstand',
        currentRung: 2,
        maxHoldSec: 30,
        evaluatedAt: '2026-12-20',
      };
      state.gtgItems = state.gtgItems.map((g) =>
        g.skillId === 'handstand' ? { ...g, targetHoldSec: 6 } : g
      );
      const gradHs = graduateSkill(state, 'handstand', 3);
      const hsGtg = gradHs.gtgItems.find((g) => g.skillId === 'handstand');
      expect(hsGtg?.exerciseId).toBe('hs_kickup_drill');
      expect(hsGtg?.targetHoldSec).toBe(6);
      expect(hsGtg?.cue).toContain('~6s');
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
    const item = createDefaultState('2026-12-27').gtgItems[1]; // gtg_pl_tuck dailyTargetSets: 4

    it('returns full target on normal training days', () => {
      const res = getEffectiveGtgTarget(item, false, 'sa_a');
      expect(res.mode).toBe('full');
      expect(res.effectiveSets).toBe(item.dailyTargetSets);
    });

    it('tapers to ~50% on W4 deload weeks and restores full target with overrideFull', () => {
      const res = getEffectiveGtgTarget(item, true, 'sa_a');
      expect(res.mode).toBe('deload');
      expect(res.effectiveSets).toBe(2); // round(4 * 0.5)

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
      expect(res.effectiveSets).toBe(1); // clamp(round(4 * 0.35), 1, 2)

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

  describe('buildWaveChartSeries and getLateralSwaps', () => {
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
      const noRings = createDefaultState('2026-12-27').profile.equipmentAvailable.filter(
        (e) => e !== 'rings'
      );
      for (const id of Object.keys(EXERCISE_DB)) {
        const swaps = getLateralSwaps(id, noRings);
        for (const swapId of swaps) {
          expect(
            EXERCISE_DB[swapId].equipment.includes('rings'),
            `${id} leaked ring swap ${swapId}`
          ).toBe(false);
        }
      }

      const ringDipNoRings = getLateralSwaps('ring_dip', noRings);
      expect(ringDipNoRings.every((id) => !EXERCISE_DB[id].equipment.includes('rings'))).toBe(true);
      const ringDipWithRings = getLateralSwaps('ring_dip', [...noRings, 'rings']);
      expect(ringDipWithRings.length).toBeGreaterThanOrEqual(ringDipNoRings.length);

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
    it('applies curated tracks non-destructively, preserving logs, pins, microStepIndex, and explicit secondaryGoal: null', () => {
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
      state.pinnedExerciseIds = ['fl_tuck', 'w_pullup'];
      state.tempDayOverrides = { '2026-12-27': 'ba_a' };
      state.microStepIndex = { hspu_r1: 2 };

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

      // Logs, evaluations, pins, tempDayOverrides, and microStepIndex preserved
      expect(updated.workoutLogs).toBe(state.workoutLogs);
      expect(updated.gtgLogs).toBe(state.gtgLogs);
      expect(updated.profile.evaluations).toBe(state.profile.evaluations);
      expect(updated.pinnedExerciseIds).toBe(state.pinnedExerciseIds);
      expect(updated.tempDayOverrides).toBe(state.tempDayOverrides);
      expect(updated.microStepIndex).toBe(state.microStepIndex);

      // Equipment & schedule overrides honored
      const minimal = CURATED_TRACKS.find((t) => t.id === 'minimal_gear')!;
      const minUpdated = applyCuratedTrack(updated, minimal);
      expect(minUpdated.profile.equipmentAvailable).toEqual(['floor', 'wall', 'bar']);

      const inSeason = CURATED_TRACKS.find((t) => t.id === 'in_season_football')!;
      const seasonUpdated = applyCuratedTrack(minUpdated, inSeason);
      expect(seasonUpdated.dayScheduleOverride).toEqual(inSeason.scheduleOverride);
    });
  });

  describe('recommendSkillPriority', () => {
    it('recommends press_hs + hspu on default athlete and clears shouldSuggestChange once already press_hs', () => {
      const state = createDefaultState('2026-12-27');
      const rec = recommendSkillPriority(state.profile);
      expect(rec.recommendedPrimary).toBe('press_hs');
      expect(rec.recommendedSecondary).toBe('hspu');
      expect(rec.shouldSuggestChange).toBe(true);
      expect(rec.headline.trim().length).toBeGreaterThan(0);
      expect(rec.rationale.trim().length).toBeGreaterThan(0);
      expect(rec.gtgTip.trim().length).toBeGreaterThan(0);

      const alreadyPress = recommendSkillPriority({
        ...state.profile,
        primaryGoal: 'press_hs',
      });
      expect(alreadyPress.recommendedPrimary).toBe('press_hs');
      expect(alreadyPress.shouldSuggestChange).toBe(false);
    });

    it('rebalances to front_lever when pulling base trails pushing base', () => {
      const state = createDefaultState('2026-12-27');
      const weakPull = recommendSkillPriority({
        ...state.profile,
        benchmarks: {
          ...state.profile.benchmarks,
          weightedPullUpKg: 0,
          maxPullUps: 5,
        },
      });
      expect(weakPull.recommendedPrimary).toBe('front_lever');
      expect(weakPull.recommendedSecondary).toBe('muscle_up');
      expect(weakPull.shouldSuggestChange).toBe(true);
    });
  });
});
