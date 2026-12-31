import { describe, expect, it } from 'vitest';
import { createDefaultState } from '../../data/defaults';
import { SKILL_LADDER_ORDER, SKILL_LADDERS, getLadderRung } from '../../data/skillLadders';
import {
  computeHardScore,
  deriveCoachPlan,
  getSkillStrengthState,
  getTrackedSkillIds,
  parseMicroStepDosing,
  recordStrengthSignal,
  stepSkillRail,
} from '../coachIntelligence';
import { getCoachCheckInSuggestion } from '../bottleneckEngine';
import { compileSingleDayWithMeta } from '../programCompiler';
import { exportStateJson, importStateJson } from '../../utils/storage';
import type { PersistedState, SkillId } from '../../types/training';

function makeState(mutator?: (state: PersistedState) => void): PersistedState {
  const base = createDefaultState();
  if (mutator) mutator(base);
  return base;
}

describe('coachIntelligence', () => {
  it('lists all 7 tracked skills in ladder order and initializes untracked strength states cleanly', () => {
    expect(getTrackedSkillIds()).toEqual(SKILL_LADDER_ORDER);

    const state = makeState();
    const strength = getSkillStrengthState(state, 'front_lever');
    const expectedHard = computeHardScore(state.profile, 'front_lever', 0, state.bandLevels);

    expect(strength.skillId).toBe('front_lever');
    expect(strength.hardScore).toBe(expectedHard);
    expect(strength.softScore).toBe(expectedHard);
    expect(strength.confidence).toBe('low');
    expect(strength.recentSignals).toEqual([]);
    expect(strength.tissueProtected).toBe(false);
    expect(strength.updatedAtMs).toBe(0);
  });

  it('computes deterministic hardScore anchored to rung, micro-step, band, and benchmarks', () => {
    const state = makeState((s) => {
      s.profile.evaluations.front_lever = {
        skillId: 'front_lever',
        currentRung: 1,
        maxHoldSec: 12,
        evaluatedAt: '2026-01-01',
      };
    });

    const base = computeHardScore(state.profile, 'front_lever', 0, { front_lever: 'none' });
    const higherStep = computeHardScore(state.profile, 'front_lever', 3, { front_lever: 'none' });
    const heavyBand = computeHardScore(state.profile, 'front_lever', 0, { front_lever: 'heavy' });
    const lightBand = computeHardScore(state.profile, 'front_lever', 0, { front_lever: 'light' });

    expect(higherStep).toBeGreaterThan(base);
    expect(heavyBand).toBeLessThan(lightBand);
    expect(lightBand).toBeLessThan(base);

    const higherRungProfile = structuredClone(state.profile);
    higherRungProfile.evaluations.front_lever = {
      skillId: 'front_lever',
      currentRung: 4,
      maxHoldSec: 10,
      evaluatedAt: '2026-01-01',
    };
    const higherRung = computeHardScore(higherRungProfile, 'front_lever', 0, {
      front_lever: 'none',
    });
    expect(higherRung).toBeGreaterThan(higherStep);
    expect(higherRung).toBeGreaterThanOrEqual(0);
    expect(higherRung).toBeLessThanOrEqual(100);

    const maxedProfile = structuredClone(state.profile);
    maxedProfile.evaluations.front_lever = {
      skillId: 'front_lever',
      currentRung: 7,
      maxReps: 20,
      evaluatedAt: '2026-01-01',
    };
    maxedProfile.benchmarks = {
      ...maxedProfile.benchmarks,
      maxPullUps: 30,
      hollowBodyHoldSec: 90,
      deadHangSec: 120,
    };
    expect(
      computeHardScore(maxedProfile, 'front_lever', 3, { front_lever: 'none' })
    ).toBe(100);
  });

  describe('stepSkillRail cross-rung navigation', () => {
    it('steps within a rung without crossing seams and records exact deltas', () => {
      const baseState = makeState((s) => {
        s.profile.primaryGoal = 'front_lever';
        s.profile.evaluations.front_lever = {
          skillId: 'front_lever',
          currentRung: 2,
          maxHoldSec: 10,
          evaluatedAt: '2026-01-01',
        };
        s.microStepIndex = { front_lever_r2: 2 };
      });
      // Seed tracked skillStrength so softScore is anchored before stepping
      const state = recordStrengthSignal(baseState, 'front_lever', 'sets_complete', {
        timestampMs: 1_700_000_000_000,
      });
      const initialSoft = getSkillStrengthState(state, 'front_lever').softScore;

      const down = stepSkillRail(state, 'front_lever', -1, {
        timestampMs: 1_700_000_001_000,
        dateKey: '2026-12-31',
      });
      expect(down.changed).toBe(true);
      expect(down.crossedRung).toBe(false);
      expect(down.prevRung).toBe(2);
      expect(down.nextRung).toBe(2);
      expect(down.prevStepIndex).toBe(2);
      expect(down.nextStepIndex).toBe(1);
      expect(down.nextExerciseId).toBe(down.prevExerciseId);
      expect(down.nextState.microStepIndex?.front_lever_r2).toBe(1);
      expect(getSkillStrengthState(down.nextState, 'front_lever').softScore).toBe(
        Math.max(0, initialSoft - 6)
      );
      expect(down.nextState.skillStrength?.front_lever?.recentSignals.at(-1)).toMatchObject({
        type: 'micro_step_down',
        delta: -6,
      });

      const up = stepSkillRail(down.nextState, 'front_lever', 1, {
        timestampMs: 1_700_000_002_000,
        dateKey: '2026-12-31',
      });
      expect(up.changed).toBe(true);
      expect(up.crossedRung).toBe(false);
      expect(up.nextRung).toBe(2);
      expect(up.nextStepIndex).toBe(2);
      expect(up.nextState.microStepIndex?.front_lever_r2).toBe(2);
      expect(getSkillStrengthState(up.nextState, 'front_lever').softScore).toBe(initialSoft);
      expect(up.nextState.skillStrength?.front_lever?.recentSignals.at(-1)).toMatchObject({
        type: 'micro_step_up',
        delta: 6,
      });
    });

    it('crosses down seamlessly from (Rung 2, Step 0) to (Rung 1, lastStep) without marking gates met', () => {
      const rung1 = getLadderRung('front_lever', 1)!;
      const rung2 = getLadderRung('front_lever', 2)!;
      const lastStepIdx = rung1.microSteps.length - 1;

      const state = makeState((s) => {
        s.profile.primaryGoal = 'front_lever';
        s.profile.evaluations.front_lever = {
          skillId: 'front_lever',
          currentRung: 2,
          maxHoldSec: 10,
          readyToGraduate: true,
          evaluatedAt: '2026-01-01',
        };
        s.microStepIndex = { front_lever_r2: 0 };
        s.exerciseOverrides = {
          w1_sa_a_A1: rung2.exerciseId,
          w1_sa_a_C1: 'w_pullup', // unrelated skill must stay intact
        };
        s.gateChecks = { gate_p1_hspu: true };
        s.gtgItems = [
          {
            id: 'gtg_fl',
            skillId: 'front_lever',
            exerciseId: rung2.exerciseId,
            label: rung2.label,
            isIsometric: true,
            targetHoldSec: 6,
            cue: 'Old cue',
            dailyTargetSets: 4,
            spacingHint: '45–60m apart',
            maxRpe: 6,
            enabled: true,
          },
        ];
      });

      const res = stepSkillRail(state, 'front_lever', -1, {
        timestampMs: 1_700_000_003_000,
        dateKey: '2026-12-31',
      });

      expect(res.changed).toBe(true);
      expect(res.crossedRung).toBe(true);
      expect(res.prevRung).toBe(2);
      expect(res.nextRung).toBe(1);
      expect(res.prevStepIndex).toBe(0);
      expect(res.nextStepIndex).toBe(lastStepIdx);
      expect(res.prevExerciseId).toBe(rung2.exerciseId);
      expect(res.nextExerciseId).toBe(rung1.exerciseId);

      // Must NOT mark phase gates met
      expect(res.nextState.gateChecks).toEqual({ gate_p1_hspu: true });
      expect(res.nextState.gateChecks?.gate_p1_front_lever).toBeUndefined();
      expect(res.nextState.profile.evaluations.front_lever?.readyToGraduate).toBe(false);

      // Clears overrides targeting moved skill while preserving unrelated overrides
      expect(res.nextState.exerciseOverrides?.w1_sa_a_A1).toBeUndefined();
      expect(res.nextState.exerciseOverrides?.w1_sa_a_C1).toBe('w_pullup');

      // Recalibrates GtG item onto rung 1
      expect(res.nextState.gtgItems[0].exerciseId).toBe(rung1.exerciseId);
      expect(res.nextState.gtgItems[0].label).toBe(rung1.label);

      // Records seam_cross_down (-10)
      const sig = res.nextState.skillStrength?.front_lever?.recentSignals.at(-1);
      expect(sig?.type).toBe('seam_cross_down');
      expect(sig?.delta).toBe(-10);

      // Recompiling with programCompiler reflects new rung exercise & micro-step
      const { dayPlan } = compileSingleDayWithMeta(
        res.nextState.profile,
        1,
        0,
        res.nextState.dayScheduleOverride,
        res.nextState.exerciseOverrides,
        {
          microStepIndex: res.nextState.microStepIndex,
          bandLevels: res.nextState.bandLevels,
          skillStrength: res.nextState.skillStrength,
        }
      );
      const a1 = dayPlan.prescriptions.find((p) => p.blockLabel === 'A1');
      expect(a1?.exerciseId).toBe(rung1.exerciseId);
      expect(a1?.microStepLabel).toBe(
        `Step ${lastStepIdx + 1}/${rung1.microSteps.length} · ${rung1.microSteps[lastStepIdx]}`
      );
    });

    it('graduates cleanly from (Rung 1, lastStep) to (Rung 2, Step 0) and scales down phantom maxes', () => {
      const rung1 = getLadderRung('front_lever', 1)!;
      const rung2 = getLadderRung('front_lever', 2)!;
      const lastStepIdx = rung1.microSteps.length - 1;

      const state = makeState((s) => {
        s.profile.primaryGoal = 'front_lever';
        s.profile.benchmarks = { ...s.profile.benchmarks, maxPullUps: 14 };
        s.profile.evaluations.front_lever = {
          skillId: 'front_lever',
          currentRung: 1,
          maxHoldSec: 20,
          maxReps: 10,
          evaluatedAt: '2026-01-01',
        };
        s.microStepIndex = { front_lever_r1: lastStepIdx };
        s.exerciseOverrides = { w1_sa_a_A1: rung1.exerciseId };
      });

      const res = stepSkillRail(state, 'front_lever', 1, {
        timestampMs: 1_700_000_004_000,
        dateKey: '2026-12-31',
      });

      expect(res.changed).toBe(true);
      expect(res.crossedRung).toBe(true);
      expect(res.prevRung).toBe(1);
      expect(res.nextRung).toBe(2);
      expect(res.nextStepIndex).toBe(0);
      expect(res.nextExerciseId).toBe(rung2.exerciseId);
      expect(res.nextState.microStepIndex?.front_lever_r2).toBe(0);

      // graduateSkill scales down prior-rung maxes (0.65× hold, 0.6× reps) rather than carrying over raw phantom maxes
      const nextEval = res.nextState.profile.evaluations.front_lever!;
      expect(nextEval.maxHoldSec).toBe(Math.max(4, Math.round(20 * 0.65)));
      expect(nextEval.maxReps).toBe(Math.max(1, Math.round(10 * 0.6)));
      expect(nextEval.maxHoldSec).toBeLessThan(20);
      expect(nextEval.maxReps).toBeLessThan(10);
      expect(nextEval.evaluatedAt).toBe('2026-12-31');

      // Preserves benchmarks and strips stale skill override
      expect(res.nextState.profile.benchmarks.maxPullUps).toBe(14);
      expect(res.nextState.exerciseOverrides?.w1_sa_a_A1).toBeUndefined();

      // Records seam_cross_up
      expect(res.nextState.skillStrength?.front_lever?.recentSignals.at(-1)?.type).toBe(
        'seam_cross_up'
      );
    });

    it('returns changed: false with a clear reason at both ladder boundaries', () => {
      const skill: SkillId = 'planche';
      const maxRung = SKILL_LADDERS[skill].rungs.length - 1;
      const topRung = getLadderRung(skill, maxRung)!;
      const topLastStep = topRung.microSteps.length - 1;

      const floorState = makeState((s) => {
        s.profile.evaluations[skill] = {
          skillId: skill,
          currentRung: 0,
          evaluatedAt: '2026-01-01',
        };
        s.microStepIndex = { [`${skill}_r0`]: 0 };
      });
      const floorRes = stepSkillRail(floorState, skill, -1);
      expect(floorRes.changed).toBe(false);
      expect(floorRes.crossedRung).toBe(false);
      expect(floorRes.reason?.trim().length).toBeGreaterThan(0);
      expect(floorRes.nextState).toBe(floorState);

      const ceilingState = makeState((s) => {
        s.profile.evaluations[skill] = {
          skillId: skill,
          currentRung: maxRung,
          evaluatedAt: '2026-01-01',
        };
        s.microStepIndex = { [`${skill}_r${maxRung}`]: topLastStep };
      });
      const ceilingRes = stepSkillRail(ceilingState, skill, 1);
      expect(ceilingRes.changed).toBe(false);
      expect(ceilingRes.crossedRung).toBe(false);
      expect(ceilingRes.reason?.trim().length).toBeGreaterThan(0);
      expect(ceilingRes.nextState).toBe(ceilingState);
    });
  });

  describe('dual hard/soft strength engine and deriveCoachPlan', () => {
    it('lowers softScore on micro_step_down (-6) and seam_cross_down (-10) and activates bridge mode', () => {
      const state = makeState((s) => {
        s.profile.primaryGoal = 'front_lever';
        s.profile.evaluations.front_lever = {
          skillId: 'front_lever',
          currentRung: 2,
          maxHoldSec: 12,
          evaluatedAt: '2026-01-01',
        };
      });
      const initial = getSkillStrengthState(state, 'front_lever').softScore;

      const afterDown = recordStrengthSignal(state, 'front_lever', 'micro_step_down', {
        timestampMs: 1_700_000_010_000,
      });
      expect(getSkillStrengthState(afterDown, 'front_lever').softScore).toBe(
        Math.max(0, initial - 6)
      );

      const afterSeam = recordStrengthSignal(afterDown, 'front_lever', 'seam_cross_down', {
        timestampMs: 1_700_000_011_000,
      });
      expect(getSkillStrengthState(afterSeam, 'front_lever').softScore).toBe(
        Math.max(0, initial - 16)
      );

      const plan = deriveCoachPlan(afterSeam, 'front_lever');
      expect(plan.mode).toBe('bridge');
      expect(plan.shouldSteerAccessories).toBe(true);
      expect(plan.softScore).toBeLessThanOrEqual(plan.hardScore - 8);
    });

    it('applies exact band_increase (-4) and band_decrease (+4) deltas', () => {
      const state = makeState((s) => {
        s.profile.evaluations.front_lever = {
          skillId: 'front_lever',
          currentRung: 3,
          maxHoldSec: 10,
          evaluatedAt: '2026-01-01',
        };
      });
      const start = getSkillStrengthState(state, 'front_lever').softScore;

      const moreBand = recordStrengthSignal(state, 'front_lever', 'band_increase', {
        timestampMs: 1_700_000_020_000,
      });
      expect(getSkillStrengthState(moreBand, 'front_lever').softScore).toBe(start - 4);

      const lessBand = recordStrengthSignal(moreBand, 'front_lever', 'band_decrease', {
        timestampMs: 1_700_000_021_000,
      });
      expect(getSkillStrengthState(lessBand, 'front_lever').softScore).toBe(start);
    });

    it('handles tissue_tight without penalizing softScore and sets tissueProtected', () => {
      const state = makeState((s) => {
        s.profile.evaluations.planche = {
          skillId: 'planche',
          currentRung: 2,
          maxHoldSec: 10,
          evaluatedAt: '2026-01-01',
        };
      });
      const before = getSkillStrengthState(state, 'planche');
      const after = recordStrengthSignal(state, 'planche', 'tissue_tight', {
        timestampMs: 1_700_000_030_000,
        note: 'Biceps tendon tender',
      });
      const updated = getSkillStrengthState(after, 'planche');

      expect(updated.softScore).toBe(before.softScore);
      expect(updated.tissueProtected).toBe(true);
      expect(updated.recentSignals.at(-1)).toMatchObject({
        type: 'tissue_tight',
        delta: 0,
      });

      const plan = deriveCoachPlan(after, 'planche');
      expect(plan.recommendedAction).toMatch(/joint/i);
    });

    it('lifts softScore and confidence (low -> medium -> high) on consecutive easy/clean_session signals and triggers ready_to_advance', () => {
      let state = makeState((s) => {
        s.profile.primaryGoal = 'hspu';
        s.profile.evaluations.hspu = {
          skillId: 'hspu',
          currentRung: 2,
          maxReps: 3,
          evaluatedAt: '2026-01-01',
        };
        s.microStepIndex = { hspu_r2: 0 };
      });
      const startSoft = getSkillStrengthState(state, 'hspu').softScore;

      // 1 signal -> low confidence
      state = recordStrengthSignal(state, 'hspu', 'clean_session', { timestampMs: 1 });
      expect(getSkillStrengthState(state, 'hspu').confidence).toBe('low');

      // 2 signals -> medium confidence
      state = recordStrengthSignal(state, 'hspu', 'easy', { timestampMs: 2 });
      expect(getSkillStrengthState(state, 'hspu').confidence).toBe('medium');

      // 5+ signals -> high confidence, capped to 6 recentSignals
      state = recordStrengthSignal(state, 'hspu', 'easy', { timestampMs: 3 });
      state = recordStrengthSignal(state, 'hspu', 'clean_session', { timestampMs: 4 });
      state = recordStrengthSignal(state, 'hspu', 'easy', { timestampMs: 5 });
      expect(getSkillStrengthState(state, 'hspu').confidence).toBe('high');

      state = recordStrengthSignal(state, 'hspu', 'clean_session', { timestampMs: 6 });
      state = recordStrengthSignal(state, 'hspu', 'easy', { timestampMs: 7 });
      const finalStrength = getSkillStrengthState(state, 'hspu');
      expect(finalStrength.recentSignals).toHaveLength(6);
      expect(finalStrength.recentSignals[0].timestampMs).toBe(2);
      expect(finalStrength.softScore).toBeGreaterThan(startSoft);

      const plan = deriveCoachPlan(state, 'hspu');
      expect(plan.mode).toBe('ready_to_advance');
      expect(plan.shouldSteerAccessories).toBe(false);

      // Bottleneck check-in helper supports 'easy' directly
      expect(getCoachCheckInSuggestion('easy', 'full').action).toBe('step_up_micro');
    });
  });

  describe('parseMicroStepDosing and Cluster Hold formatting', () => {
    it('emits Cluster Hold dosing on Step 0–1 of hard straight-arm isometrics when maxHoldSec < 8', () => {
      const flStep0 = parseMicroStepDosing('front_lever', 2, 0, 6);
      expect(flStep0.isClusterHold).toBe(true);
      expect(flStep0.clusterHoldFormat).toMatch(/\d+ × \(\d+s \+ \d+s \+ \d+s\) · 15s shake/);
      expect(flStep0.clusterHoldFormat).toBe('4 × (3s + 3s + 3s) · 15s shake');

      const plStep1Low = parseMicroStepDosing('planche', 2, 1, 4);
      expect(plStep1Low.isClusterHold).toBe(true);
      expect(plStep1Low.clusterHoldFormat).toBe('4 × (2s + 2s + 2s) · 15s shake');

      // Step 2+ does NOT trigger Cluster Hold
      expect(parseMicroStepDosing('front_lever', 2, 2, 6).isClusterHold).toBe(false);
      // maxHoldSec >= 8 does NOT trigger Cluster Hold
      expect(parseMicroStepDosing('front_lever', 2, 0, 8).isClusterHold).toBe(false);
      // Bent-arm dynamic skill does NOT trigger Cluster Hold
      expect(parseMicroStepDosing('hspu', 2, 0, 5).isClusterHold).toBe(false);
    });

    it('parses band, height, lean cm, tempo, and sets/reps cues accurately', () => {
      const banded = parseMicroStepDosing('front_lever', 2, 0, 10);
      expect(banded.bandHint).toBe('medium');
      expect(banded.bandLabel).toMatch(/medium/i);

      const partialHspu = parseMicroStepDosing('hspu', 3, 0);
      expect(partialHspu.heightCue).toMatch(/3-pad stack/i);
      expect(partialHspu.setsOverride).toBe(4);
      expect(partialHspu.repsOrHoldLabel).toBe('4 × 5');

      const lean = parseMicroStepDosing('planche', 0, 2, 20);
      expect(lean.leanCmHint).toBe(8);

      const neg = parseMicroStepDosing('hspu', 2, 2);
      expect(neg.tempoOrHoldOverride).toBe('5s lower');
    });
  });

  describe('storage migration and sanitization for skillStrength and easy check-in', () => {
    it('imports legacy state without skillStrength and accepts easy in coachCheckIns', () => {
      const base = createDefaultState();
      const raw = JSON.parse(exportStateJson(base)) as Record<string, unknown>;
      delete raw.skillStrength;
      raw.coachCheckIns = {
        '2026-12-30': 'easy',
        '2026-12-29': 'clean',
        '2026-12-28': 'not_valid_checkin',
      };

      const res = importStateJson(JSON.stringify(raw));
      expect(res.ok).toBe(true);
      if (!res.ok) return;

      expect(res.state.skillStrength).toBeUndefined();
      expect(res.state.coachCheckIns?.['2026-12-30']).toBe('easy');
      expect(res.state.coachCheckIns?.['2026-12-29']).toBe('clean');
      expect(res.state.coachCheckIns?.['2026-12-28']).toBeUndefined();

      // getSkillStrengthState transparently initializes legacy state
      expect(getSkillStrengthState(res.state, 'hspu').confidence).toBe('low');
    });

    it('clamps scores to [0, 100], drops unknown skill keys and invalid signals, and caps recentSignals to last 6', () => {
      const base = createDefaultState();
      const raw = JSON.parse(exportStateJson(base)) as Record<string, unknown>;
      raw.skillStrength = {
        front_lever: {
          skillId: 'front_lever',
          hardScore: 145,
          softScore: -20,
          confidence: 'invalid_conf',
          tissueProtected: true,
          recentSignals: [
            { type: 'clean_session', delta: 2, timestampMs: 1 },
            { type: 'bogus_signal', delta: 9, timestampMs: 2 },
            { type: 'easy', delta: 6, timestampMs: 3 },
            { type: 'band_increase', delta: -4, timestampMs: 4 },
            { type: 'band_decrease', delta: 4, timestampMs: 5 },
            { type: 'micro_step_up', delta: 6, timestampMs: 6 },
            { type: 'form_broke', delta: -6, timestampMs: 7 },
            { type: 'tissue_tight', delta: 0, timestampMs: 8 },
            { type: 'easy', delta: 'NaN', timestampMs: 9 },
          ],
          updatedAtMs: 8,
        },
        iron_cross: {
          skillId: 'iron_cross',
          hardScore: 50,
          softScore: 50,
          confidence: 'low',
          recentSignals: [],
          updatedAtMs: 1,
        },
      };

      const res = importStateJson(JSON.stringify(raw));
      expect(res.ok).toBe(true);
      if (!res.ok) return;

      expect('iron_cross' in (res.state.skillStrength ?? {})).toBe(false);
      const fl = res.state.skillStrength?.front_lever;
      expect(fl).toBeDefined();
      expect(fl?.hardScore).toBe(100);
      expect(fl?.softScore).toBe(0);
      expect(fl?.tissueProtected).toBe(true);
      expect(fl?.recentSignals).toHaveLength(6);
      // 7 valid signals existed (timestamps 1,3,4,5,6,7,8); last 6 kept => starts at 3
      expect(fl?.recentSignals.map((s) => s.timestampMs)).toEqual([3, 4, 5, 6, 7, 8]);
      // Invalid confidence falls back to derived confidence from 6 kept signals => 'high'
      expect(fl?.confidence).toBe('high');

      // When only invalid skill entries remain, skillStrength is omitted
      raw.skillStrength = { unknown_skill: { hardScore: 40, softScore: 40 } };
      const emptyRes = importStateJson(JSON.stringify(raw));
      expect(emptyRes.ok).toBe(true);
      if (!emptyRes.ok) return;
      expect(emptyRes.state.skillStrength).toBeUndefined();
    });
  });
});
