import { describe, expect, it } from 'vitest';
import { DEFAULT_ATHLETE_PROFILE } from '../../data/defaults';
import { EXERCISE_DB } from '../../data/exerciseDb';
import { compileProgram, getEffectiveDaySlot, getFootballDayPlan } from '../programCompiler';
import type { AthleteProfile, DayIndex, IntensityMode, PrimaryGoalId } from '../../types/training';

const ALL_GOALS: PrimaryGoalId[] = ['hspu', 'press_hs', 'front_lever', 'planche', 'muscle_up'];
const ALL_INTENSITY_MODES: IntensityMode[] = ['full', 'moderate', 'cervical_safe'];
const GYM_DAYS: DayIndex[] = [0, 1, 3, 4]; // Mon sa_a, Tue ba_a, Thu sa_b, Fri ba_b
const ALL_DAYS: DayIndex[] = [0, 1, 2, 3, 4, 5, 6];
const DELOAD_WEEKS = [4, 8, 12, 16, 20, 24];
const WEIGHTED_IDS = new Set(['w_pullup', 'w_dip', 'w_decline_pushup']);
const HEAVY_INVERTED_AXIAL_IDS = new Set([
  'hspu_pike_floor',
  'hspu_pike_elevated',
  'hspu_wall_eccentric',
  'hspu_wall_partial',
  'hspu_wall_full',
  'hspu_wall_deficit',
  'hspu_freestanding_neg',
  'hspu_freestanding_full',
  'press_wall_tiptoe_float',
  'press_ctw_straddle_neg',
  'press_box_straddle_press',
  'press_wall_straddle_press',
  'press_floor_straddle_press',
  'press_floor_pike_press',
  'press_stalder_press',
  'hs_wall_chest',
  'hs_wall_heel_pull',
  'hs_wall_toe_pull',
  'hs_kickup_drill',
  'hs_freestanding_hold',
  'hs_shape_changes',
  'hs_parallettes_hold',
  'hs_one_arm_shift',
]);

function makeProfile(overrides?: {
  primaryGoal?: PrimaryGoalId;
  intensityMode?: IntensityMode;
  benchmarks?: Partial<AthleteProfile['benchmarks']>;
  evaluations?: Partial<AthleteProfile['evaluations']>;
}): AthleteProfile {
  return {
    ...DEFAULT_ATHLETE_PROFILE,
    primaryGoal: overrides?.primaryGoal ?? DEFAULT_ATHLETE_PROFILE.primaryGoal,
    intensityMode: overrides?.intensityMode ?? DEFAULT_ATHLETE_PROFILE.intensityMode,
    goals: { ...DEFAULT_ATHLETE_PROFILE.goals },
    equipmentAvailable: [...DEFAULT_ATHLETE_PROFILE.equipmentAvailable],
    footballDays: [...DEFAULT_ATHLETE_PROFILE.footballDays],
    benchmarks: {
      ...DEFAULT_ATHLETE_PROFILE.benchmarks,
      ...overrides?.benchmarks,
    },
    evaluations: {
      ...DEFAULT_ATHLETE_PROFILE.evaluations,
      ...overrides?.evaluations,
    },
  };
}

function sumWorkingSets(weekDaySets: number[]): number {
  return weekDaySets.reduce((sum, n) => sum + n, 0);
}

describe('programCompiler', () => {
  it('compiles 6 phases × 4 weeks = 24 weeks with valid SA/BA split and <= 60 min core sessions for all 5 goals', () => {
    for (const goal of ALL_GOALS) {
      const program = compileProgram(makeProfile({ primaryGoal: goal }));

      expect(program.primaryGoal).toBe(goal);
      expect(program.totalWeeks).toBe(24);
      expect(program.phases).toHaveLength(6);
      expect(program.weeks).toHaveLength(24);

      for (let p = 0; p < 6; p++) {
        const phase = program.phases[p];
        expect(phase.phaseNumber).toBe(p + 1);
        expect(phase.weekStart).toBe(p * 4 + 1);
        expect(phase.weekEnd).toBe((p + 1) * 4);
        expect(phase.deloadWeeks).toEqual([(p + 1) * 4]);
      }

      for (const week of program.weeks) {
        expect(week.days[0].slotType).toBe('sa_a');
        expect(week.days[1].slotType).toBe('ba_a');
        expect(week.days[3].slotType).toBe('sa_b');
        expect(week.days[4].slotType).toBe('ba_b');

        for (const dayIndex of GYM_DAYS) {
          const day = week.days[dayIndex];
          expect(
            day.estimatedMinutes,
            `${goal} w${week.weekNumber} d${dayIndex} duration`
          ).toBeLessThanOrEqual(60);
          expect(day.prescriptions.length).toBeGreaterThanOrEqual(6);
        }
      }
    }
  });

  it('marks Week 4 of every phase as deload and reduces working sets by ~40% vs Week 3', () => {
    for (const goal of ALL_GOALS) {
      const program = compileProgram(makeProfile({ primaryGoal: goal }));

      for (const week of program.weeks) {
        const expectedDeload = DELOAD_WEEKS.includes(week.weekNumber);
        expect(week.isDeload, `${goal} week ${week.weekNumber}`).toBe(expectedDeload);
        expect(week.volumeMultiplier).toBe(expectedDeload ? 0.6 : 1.0);
      }

      for (const deloadWeekNum of DELOAD_WEEKS) {
        const week3 = program.weeks[deloadWeekNum - 2];
        const week4 = program.weeks[deloadWeekNum - 1];

        for (const dayIndex of GYM_DAYS) {
          const w3Sets = sumWorkingSets(week3.days[dayIndex].prescriptions.map((p) => p.sets));
          const w4Sets = sumWorkingSets(week4.days[dayIndex].prescriptions.map((p) => p.sets));
          const ratio = w4Sets / w3Sets;

          expect(w4Sets, `${goal} w${deloadWeekNum} d${dayIndex} < w3`).toBeLessThan(w3Sets);
          // Rounding per exercise (3 -> 2, 4 -> 2) yields ~0.50–0.67 around 0.60 (-40%).
          expect(ratio, `${goal} w${deloadWeekNum} d${dayIndex} ratio=${ratio.toFixed(2)}`).toBeGreaterThanOrEqual(0.5);
          expect(ratio, `${goal} w${deloadWeekNum} d${dayIndex} ratio=${ratio.toFixed(2)}`).toBeLessThanOrEqual(0.7);
        }
      }
    }
  });

  describe('adaptive evaluations', () => {
    it('assigns press negatives, wall tiptoe float, and rest-period compression for default press_hs profile in Phase 1', () => {
      const program = compileProgram(makeProfile({ primaryGoal: 'press_hs' }));
      const saA = program.weeks[0].days[0];
      const exerciseIds = saA.prescriptions.map((p) => p.exerciseId);
      const restMobIds = saA.prescriptions
        .map((p) => p.restMobilityExerciseId)
        .filter((id): id is string => Boolean(id));

      expect(exerciseIds).toContain('press_ctw_straddle_neg');
      expect(exerciseIds).toContain('press_wall_tiptoe_float');
      expect(restMobIds).toContain('press_seated_compression');
    });

    it('adapts Phase 1 press_hs exercises when currentRung >= 4 and canStraddlePressLift is true', () => {
      const defaultProgram = compileProgram(makeProfile({ primaryGoal: 'press_hs' }));
      const advancedProgram = compileProgram(
        makeProfile({
          primaryGoal: 'press_hs',
          benchmarks: { canStraddlePressLift: true },
          evaluations: {
            press_hs: {
              skillId: 'press_hs',
              currentRung: 4,
              maxReps: 3,
              cleanForm: true,
              evaluatedAt: '2026-12-26',
            },
          },
        })
      );

      const defaultSaAIds = defaultProgram.weeks[0].days[0].prescriptions.map((p) => p.exerciseId);
      const advSaAIds = advancedProgram.weeks[0].days[0].prescriptions.map((p) => p.exerciseId);

      expect(advSaAIds).not.toEqual(defaultSaAIds);
      expect(advSaAIds).toContain('press_wall_straddle_press');
      expect(advSaAIds).toContain('press_box_straddle_press');
      expect(advSaAIds).not.toContain('press_ctw_straddle_neg');
      expect(advSaAIds).not.toContain('press_wall_tiptoe_float');
    });

    it('adapts Phase 1 exercises when hspu or front_lever rungs change', () => {
      const baseHspu = compileProgram(makeProfile({ primaryGoal: 'hspu' }));
      const advHspu = compileProgram(
        makeProfile({
          primaryGoal: 'hspu',
          evaluations: {
            hspu: {
              skillId: 'hspu',
              currentRung: 5,
              maxReps: 5,
              cleanForm: true,
              evaluatedAt: '2026-12-26',
            },
          },
        })
      );

      expect(baseHspu.weeks[0].days[1].prescriptions[0].exerciseId).toBe('hspu_pike_elevated');
      expect(advHspu.weeks[0].days[1].prescriptions[0].exerciseId).toBe('hspu_wall_deficit');

      const baseFl = compileProgram(makeProfile({ primaryGoal: 'front_lever' }));
      const advFl = compileProgram(
        makeProfile({
          primaryGoal: 'front_lever',
          evaluations: {
            front_lever: {
              skillId: 'front_lever',
              currentRung: 5,
              maxHoldSec: 8,
              cleanForm: true,
              evaluatedAt: '2026-12-26',
            },
          },
        })
      );

      expect(baseFl.weeks[0].days[0].prescriptions[0].exerciseId).toBe('fl_adv_tuck');
      expect(advFl.weeks[0].days[0].prescriptions[0].exerciseId).toBe('fl_straddle');
    });
  });

  it('places weighted calisthenics strictly in Block C across all goals, modes, weeks, and days', () => {
    for (const goal of ALL_GOALS) {
      for (const mode of ALL_INTENSITY_MODES) {
        const program = compileProgram(makeProfile({ primaryGoal: goal, intensityMode: mode }));
        for (const week of program.weeks) {
          for (const dayIndex of ALL_DAYS) {
            for (const rx of week.days[dayIndex].prescriptions) {
              if (WEIGHTED_IDS.has(rx.exerciseId)) {
                expect(
                  rx.pairGroup,
                  `${goal}/${mode}/w${week.weekNumber}/d${dayIndex}/${rx.blockLabel} ${rx.exerciseId}`
                ).toBe('C');
                expect(
                  rx.blockLabel.startsWith('C'),
                  `${goal}/${mode}/w${week.weekNumber}/d${dayIndex}/${rx.blockLabel} ${rx.exerciseId}`
                ).toBe(true);
              }
            }
          }
        }
      }
    }
  });

  describe('intensity modes', () => {
    it('reduces working sets in moderate mode compared to full mode', () => {
      for (const goal of ALL_GOALS) {
        const fullProgram = compileProgram(makeProfile({ primaryGoal: goal, intensityMode: 'full' }));
        const modProgram = compileProgram(makeProfile({ primaryGoal: goal, intensityMode: 'moderate' }));

        for (const dayIndex of GYM_DAYS) {
          const fullSets = sumWorkingSets(fullProgram.weeks[0].days[dayIndex].prescriptions.map((p) => p.sets));
          const modSets = sumWorkingSets(modProgram.weeks[0].days[dayIndex].prescriptions.map((p) => p.sets));
          expect(modSets, `${goal} d${dayIndex} moderate < full`).toBeLessThan(fullSets);
        }
      }
    });

    it('swaps heavy inverted axial pressing out of core blocks in cervical_safe mode', () => {
      for (const goal of ALL_GOALS) {
        const safeProgram = compileProgram(
          makeProfile({ primaryGoal: goal, intensityMode: 'cervical_safe' })
        );

        for (const week of safeProgram.weeks) {
          for (const dayIndex of GYM_DAYS) {
            for (const rx of week.days[dayIndex].prescriptions) {
              expect(
                HEAVY_INVERTED_AXIAL_IDS.has(rx.exerciseId),
                `${goal} w${week.weekNumber} d${dayIndex} ${rx.blockLabel} retained ${rx.exerciseId}`
              ).toBe(false);
            }
          }
        }
      }
    });
  });

  describe('overrides', () => {
    it('applies dayScheduleOverride cleanly (injecting football_a, football_b, or rest onto Monday)', () => {
      expect(getEffectiveDaySlot(0)).toBe('sa_a');
      expect(getEffectiveDaySlot(0, { 0: 'football_a' })).toBe('football_a');

      const withFbA = compileProgram(makeProfile(), { 0: 'football_a' });
      expect(withFbA.weeks[0].days[0].slotType).toBe('football_a');
      expect(withFbA.weeks[0].days[0].accent).toBe('football');
      expect(withFbA.weeks[0].days[0].prescriptions.length).toBeGreaterThan(0);

      const withFbB = compileProgram(makeProfile(), { 0: 'football_b' });
      expect(withFbB.weeks[0].days[0].slotType).toBe('football_b');
      expect(withFbB.weeks[0].days[0].accent).toBe('football');
      expect(withFbB.weeks[0].days[0].prescriptions).toEqual(getFootballDayPlan('football_b', 0).prescriptions);

      const withRest = compileProgram(makeProfile(), { 1: 'rest' });
      expect(withRest.weeks[0].days[1].slotType).toBe('rest');
      expect(withRest.weeks[0].days[1].accent).toBe('muted');
    });

    it('applies exerciseOverrides cleanly and aligns isometric flag to target exercise', () => {
      const rxId = 'w1_sa_a_A1';
      const replacementId = 'fl_tuck'; // isometric exercise overriding dynamic press negative
      const program = compileProgram(makeProfile({ primaryGoal: 'hspu' }), undefined, {
        [rxId]: replacementId,
      });

      const target = program.weeks[0].days[0].prescriptions.find((p) => p.id === rxId);
      expect(target).toBeDefined();
      expect(target?.exerciseId).toBe(replacementId);
      expect(target?.isIsometric).toBe(EXERCISE_DB[replacementId].isIsometric);

      // Invalid override IDs are ignored safely
      const ignored = compileProgram(makeProfile({ primaryGoal: 'hspu' }), undefined, {
        [rxId]: 'nonexistent_exercise_xyz',
      });
      const intact = ignored.weeks[0].days[0].prescriptions.find((p) => p.id === rxId);
      expect(intact?.exerciseId).not.toBe('nonexistent_exercise_xyz');
      expect(EXERCISE_DB[intact!.exerciseId]).toBeDefined();
    });
  });
});
