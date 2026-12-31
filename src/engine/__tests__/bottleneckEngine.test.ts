import { describe, expect, it } from 'vitest';
import { createDefaultState, DEFAULT_ATHLETE_PROFILE, DEFAULT_BOTTLENECKS } from '../../data/defaults';
import { EXERCISE_DB } from '../../data/exerciseDb';
import { getLadderRung } from '../../data/skillLadders';
import {
  BOTTLENECK_OPTIONS,
  formatMicroStepKey,
  getActiveBottleneck,
  getActiveMicroStep,
  getBottleneckOption,
  getBottleneckRewire,
  getCoachCheckInSuggestion,
} from '../bottleneckEngine';
import { compileProgram } from '../programCompiler';
import type {
  AthleteProfile,
  BottleneckId,
  CoachCheckIn,
  DayIndex,
  IntensityMode,
  PrimaryGoalId,
} from '../../types/training';

const ALL_GOALS: PrimaryGoalId[] = ['hspu', 'press_hs', 'front_lever', 'planche', 'muscle_up'];
const WEIGHTED_IDS = new Set(['w_pullup', 'w_dip', 'w_decline_pushup']);

function makeProfile(goal: PrimaryGoalId, bottleneckId: BottleneckId): AthleteProfile {
  return {
    ...DEFAULT_ATHLETE_PROFILE,
    primaryGoal: goal,
    goals: { ...DEFAULT_ATHLETE_PROFILE.goals },
    equipmentAvailable: [...DEFAULT_ATHLETE_PROFILE.equipmentAvailable],
    footballDays: [...DEFAULT_ATHLETE_PROFILE.footballDays],
    benchmarks: { ...DEFAULT_ATHLETE_PROFILE.benchmarks },
    evaluations: { ...DEFAULT_ATHLETE_PROFILE.evaluations },
    bottlenecks: {
      ...DEFAULT_BOTTLENECKS,
      [goal]: bottleneckId,
    },
  };
}

function primaryDayIndexForGoal(goal: PrimaryGoalId): DayIndex {
  return goal === 'press_hs' || goal === 'front_lever' || goal === 'planche' ? 0 : 1;
}

describe('bottleneckEngine', () => {
  it('defines all 13 valid BottleneckIds with ring-safe EXERCISE_DB rewires and Block C-only weighted lifts', () => {
    const allIds: BottleneckId[] = [];
    for (const goal of ALL_GOALS) {
      const opts = BOTTLENECK_OPTIONS[goal];
      expect(opts.length).toBeGreaterThanOrEqual(2);
      for (const opt of opts) {
        allIds.push(opt.id);
        expect(opt.skillId).toBe(goal);
        expect(opt.label.trim().length).toBeGreaterThan(0);
        expect(opt.shortLabel.trim().length).toBeGreaterThan(0);
        expect(opt.summary.trim().length).toBeGreaterThan(0);
        expect(opt.blockBFocus.trim().length).toBeGreaterThan(0);
        expect(opt.blockCFocus.trim().length).toBeGreaterThan(0);
        expect(opt.mobilityFocus.trim().length).toBeGreaterThan(0);
        expect(getBottleneckOption(goal, opt.id)).toEqual(opt);

        const rewire = getBottleneckRewire(goal, opt.id);
        expect(EXERCISE_DB[rewire.blockBExerciseId], `${opt.id} blockB missing`).toBeDefined();
        expect(EXERCISE_DB[rewire.blockCExerciseId], `${opt.id} blockC missing`).toBeDefined();
        expect(EXERCISE_DB[rewire.restMobilityId], `${opt.id} restMob missing`).toBeDefined();
        expect(EXERCISE_DB[rewire.blockBExerciseId].equipment.includes('rings')).toBe(false);
        expect(EXERCISE_DB[rewire.blockCExerciseId].equipment.includes('rings')).toBe(false);
        expect(EXERCISE_DB[rewire.restMobilityId].equipment.includes('rings')).toBe(false);
        expect(WEIGHTED_IDS.has(rewire.blockBExerciseId)).toBe(false);
        expect(rewire.blockBRole.trim().length).toBeGreaterThan(0);
        expect(rewire.blockCRole.trim().length).toBeGreaterThan(0);
        expect(rewire.restMobilityNote.trim().length).toBeGreaterThan(0);
      }
    }

    expect(allIds).toHaveLength(13);
    expect(new Set(allIds).size).toBe(13);

    // Balance-focused bottlenecks emit GtG hints
    expect(getBottleneckRewire('hspu', 'freestanding_balance').gtgHint).toBeTruthy();
    expect(getBottleneckRewire('press_hs', 'handstand_line_stability').gtgHint).toBeTruthy();
  });

  it('produces distinct (B1, C1, restMobility) rewiring in compileProgram across all 13 bottlenecks', () => {
    for (const goal of ALL_GOALS) {
      const opts = BOTTLENECK_OPTIONS[goal];
      const dayIdx = primaryDayIndexForGoal(goal);
      const signatures = new Set<string>();

      for (const opt of opts) {
        const program = compileProgram(makeProfile(goal, opt.id));
        const day = program.weeks[0].days[dayIdx];
        const b1 = day.prescriptions.find((p) => p.blockLabel === 'B1');
        const c1 = day.prescriptions.find((p) => p.blockLabel === 'C1');
        const restMobs = day.prescriptions
          .map((p) => p.restMobilityExerciseId ?? '')
          .filter(Boolean)
          .join(',');

        expect(b1, `${goal}/${opt.id} missing B1`).toBeDefined();
        expect(c1, `${goal}/${opt.id} missing C1`).toBeDefined();
        expect(WEIGHTED_IDS.has(b1!.exerciseId)).toBe(false);
        expect(day.sessionIntent.trim().length).toBeGreaterThan(0);

        const sig = `${b1!.exerciseId}|${c1!.exerciseId}|${restMobs}`;
        signatures.add(sig);
      }

      expect(
        signatures.size,
        `${goal} bottlenecks must produce ${opts.length} distinct compiled signatures`
      ).toBe(opts.length);
    }
  });

  it('resolves getActiveBottleneck with fallback to DEFAULT_BOTTLENECKS for missing or mismatched IDs', () => {
    const profile: AthleteProfile = {
      ...DEFAULT_ATHLETE_PROFILE,
      bottlenecks: {
        hspu: 'freestanding_balance',
        planche: 'explosive_high_pull', // mismatched skill
      },
    };
    expect(getActiveBottleneck(profile, 'hspu')).toBe('freestanding_balance');
    expect(getActiveBottleneck(profile, 'planche')).toBe(DEFAULT_BOTTLENECKS.planche);
    expect(getActiveBottleneck(profile, 'front_lever')).toBe(DEFAULT_BOTTLENECKS.front_lever);

    // Mismatched rewire input falls back safely to skill default
    expect(getBottleneckRewire('planche', 'explosive_high_pull')).toEqual(
      getBottleneckRewire('planche', DEFAULT_BOTTLENECKS.planche)
    );
  });

  it('formats clamped micro-step keys and reads bounded active micro-step progress', () => {
    expect(formatMicroStepKey('hspu', 2)).toBe('hspu_r2');
    expect(formatMicroStepKey('planche', -3)).toBe('planche_r0');
    expect(formatMicroStepKey('front_lever', 99)).toBe('front_lever_r7');

    const state = createDefaultState('2026-12-27');
    const hspuR1 = getLadderRung('hspu', 1)!;
    expect(hspuR1.microSteps.length).toBeGreaterThanOrEqual(3);

    expect(getActiveMicroStep(state, 'hspu', 1)).toEqual({
      index: 0,
      label: hspuR1.microSteps[0],
      total: hspuR1.microSteps.length,
      steps: hspuR1.microSteps,
    });

    state.microStepIndex = { hspu_r1: 2, front_lever_r2: 99, planche_r2: -5 };
    expect(getActiveMicroStep(state, 'hspu', 1)).toEqual({
      index: 2,
      label: hspuR1.microSteps[2],
      total: hspuR1.microSteps.length,
      steps: hspuR1.microSteps,
    });

    const flR2 = getLadderRung('front_lever', 2)!;
    expect(getActiveMicroStep(state, 'front_lever', 2).index).toBe(flR2.microSteps.length - 1);
    expect(getActiveMicroStep(state, 'planche', 2).index).toBe(0);
  });

  it('maps all 4 CoachCheckIn options across all 3 intensity modes to actionable next-session cues', () => {
    const checkIns: CoachCheckIn[] = ['clean', 'form_broke', 'stuck_limiter', 'tight'];
    const modes: IntensityMode[] = ['full', 'moderate', 'cervical_safe'];

    for (const checkIn of checkIns) {
      for (const mode of modes) {
        const res = getCoachCheckInSuggestion(checkIn, mode);
        expect(res.title.trim().length).toBeGreaterThan(0);
        expect(res.detail.trim().length).toBeGreaterThan(0);
      }
    }

    expect(getCoachCheckInSuggestion('clean', 'full').action).toBe('keep_wave');
    expect(getCoachCheckInSuggestion('form_broke', 'full').action).toBe('step_down_micro');
    expect(getCoachCheckInSuggestion('stuck_limiter', 'full').action).toBe('open_bottleneck');
    expect(getCoachCheckInSuggestion('tight', 'full').action).toBe('intensity_cervical');
    expect(getCoachCheckInSuggestion('tight', 'moderate').action).toBe('intensity_cervical');
    expect(getCoachCheckInSuggestion('tight', 'cervical_safe').action).toBe('step_down_micro');
  });
});
