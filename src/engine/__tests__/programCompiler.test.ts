import { describe, expect, it } from 'vitest';
import { DEFAULT_ATHLETE_PROFILE, FOOTBALL_TEMPLATES } from '../../data/defaults';
import { EXERCISE_DB } from '../../data/exerciseDb';
import { compileProgram, getEffectiveDaySlot, getFootballDayPlan } from '../programCompiler';
import type {
  AthleteProfile,
  DayIndex,
  ExercisePrescription,
  IntensityMode,
  PrimaryGoalId,
} from '../../types/training';

const ALL_GOALS: PrimaryGoalId[] = ['hspu', 'press_hs', 'front_lever', 'planche', 'muscle_up'];
const ALL_INTENSITY_MODES: IntensityMode[] = ['full', 'moderate', 'cervical_safe'];
const GYM_DAYS: DayIndex[] = [0, 1, 3, 4]; // Mon sa_a, Tue ba_a, Thu sa_b, Fri ba_b
const ALL_DAYS: DayIndex[] = [0, 1, 2, 3, 4, 5, 6];
const DELOAD_WEEKS = [4, 8, 12, 16, 20, 24];
const WEIGHTED_IDS = new Set(['w_pullup', 'w_dip', 'w_decline_pushup']);
const HEAVY_INVERTED_AXIAL_IDS = new Set([
  'hspu_pike_floor',
  'hspu_pike_elevated',
  'hspu_parallette_box_pike',
  'hspu_wall_eccentric',
  'hspu_wall_partial',
  'hspu_wall_full',
  'hspu_wall_deficit',
  'hspu_freestanding_neg',
  'hspu_freestanding_full',
  'press_wall_tiptoe_float',
  'press_band_straddle_liftoff',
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

function rxSignature(rx: ExercisePrescription): string {
  return `${rx.sets}|${rx.setsReps}|${rx.tempoOrHold}|${rx.intensity}`;
}

function assertZeroVagueness(rx: ExercisePrescription, ctx: string): void {
  expect(rx.name.trim().length, `${ctx}.name`).toBeGreaterThan(0);
  expect(rx.setsReps.trim().length, `${ctx}.setsReps`).toBeGreaterThan(0);
  expect(rx.tempoOrHold.trim().length, `${ctx}.tempoOrHold`).toBeGreaterThan(0);
  expect(rx.intensity.trim().length, `${ctx}.intensity`).toBeGreaterThan(0);
  expect(rx.restCue.trim().length, `${ctx}.restCue`).toBeGreaterThan(0);
  expect(rx.keyCue.trim().length, `${ctx}.keyCue`).toBeGreaterThan(0);
  expect(rx.progressionTrigger.trim().length, `${ctx}.progressionTrigger`).toBeGreaterThan(0);
  expect('restSec' in rx, `${ctx} must not have restSec`).toBe(false);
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

  it('enforces distinct 3:1 weekly wave overload (W1 accumulation ≠ W2 volume ≠ W3 peak) and W4 ~40% deload across all goals and phases', () => {
    for (const goal of ALL_GOALS) {
      const program = compileProgram(makeProfile({ primaryGoal: goal }));

      for (let p = 0; p < 6; p++) {
        const w1 = program.weeks[p * 4];
        const w2 = program.weeks[p * 4 + 1];
        const w3 = program.weeks[p * 4 + 2];
        const w4 = program.weeks[p * 4 + 3];

        expect(w1.waveStage, `${goal} P${p + 1} W1`).toBe('accumulation');
        expect(w2.waveStage, `${goal} P${p + 1} W2`).toBe('volume');
        expect(w3.waveStage, `${goal} P${p + 1} W3`).toBe('peak');
        expect(w4.waveStage, `${goal} P${p + 1} W4`).toBe('deload');

        expect(w1.isDeload).toBe(false);
        expect(w2.isDeload).toBe(false);
        expect(w3.isDeload).toBe(false);
        expect(w4.isDeload).toBe(true);
        expect(w4.volumeMultiplier).toBe(0.6);

        for (const dayIndex of GYM_DAYS) {
          const d1 = w1.days[dayIndex].prescriptions;
          const d2 = w2.days[dayIndex].prescriptions;
          const d3 = w3.days[dayIndex].prescriptions;
          const d4 = w4.days[dayIndex].prescriptions;

          expect(d2.length).toBe(d1.length);
          expect(d3.length).toBe(d1.length);

          for (let i = 0; i < d1.length; i++) {
            const s1 = rxSignature(d1[i]);
            const s2 = rxSignature(d2[i]);
            const s3 = rxSignature(d3[i]);
            const slotCtx = `${goal} P${p + 1} d${dayIndex} ${d1[i].blockLabel} (${d1[i].exerciseId})`;

            expect(s2, `${slotCtx}: W2 must differ from W1 (${s1})`).not.toBe(s1);
            expect(s3, `${slotCtx}: W3 must differ from W1 (${s1})`).not.toBe(s1);
            expect(s3, `${slotCtx}: W3 must differ from W2 (${s2})`).not.toBe(s2);
          }

          const w3Sets = sumWorkingSets(d3.map((r) => r.sets));
          const w4Sets = sumWorkingSets(d4.map((r) => r.sets));
          const ratio = w4Sets / w3Sets;

          expect(w4Sets, `${goal} P${p + 1} d${dayIndex} W4 < W3`).toBeLessThan(w3Sets);
          expect(
            ratio,
            `${goal} P${p + 1} d${dayIndex} ratio=${ratio.toFixed(2)}`
          ).toBeGreaterThanOrEqual(0.45);
          expect(
            ratio,
            `${goal} P${p + 1} d${dayIndex} ratio=${ratio.toFixed(2)}`
          ).toBeLessThanOrEqual(0.7);
        }
      }

      for (const week of program.weeks) {
        expect(week.isDeload, `${goal} week ${week.weekNumber}`).toBe(
          DELOAD_WEEKS.includes(week.weekNumber)
        );
      }
    }
  });

  it('emits zero-vagueness ExercisePrescription objects with zero restSec across all goals, modes, weeks, days, and football templates', () => {
    for (const goal of ALL_GOALS) {
      for (const mode of ALL_INTENSITY_MODES) {
        const program = compileProgram(makeProfile({ primaryGoal: goal, intensityMode: mode }));
        for (const week of program.weeks) {
          for (const dayIndex of ALL_DAYS) {
            const day = week.days[dayIndex];
            for (const rx of day.warmup ?? []) {
              assertZeroVagueness(rx, `${goal}/${mode}/w${week.weekNumber}/d${dayIndex}/wu/${rx.id}`);
            }
            for (const rx of day.prescriptions) {
              assertZeroVagueness(rx, `${goal}/${mode}/w${week.weekNumber}/d${dayIndex}/rx/${rx.id}`);
            }
            for (const rx of day.cooldown ?? []) {
              assertZeroVagueness(rx, `${goal}/${mode}/w${week.weekNumber}/d${dayIndex}/cd/${rx.id}`);
            }
          }
        }
      }
    }

    for (const tpl of FOOTBALL_TEMPLATES) {
      for (const rx of tpl.warmup ?? []) {
        assertZeroVagueness(rx, `FOOTBALL_TEMPLATES.${tpl.id}.wu.${rx.id}`);
      }
      for (const rx of tpl.prescriptions) {
        assertZeroVagueness(rx, `FOOTBALL_TEMPLATES.${tpl.id}.rx.${rx.id}`);
      }
    }
  });

  describe('adaptive evaluations', () => {
    it('assigns press negatives, band liftoff, wall tiptoe float, and rest-period compression for default press_hs profile in Phase 1', () => {
      const program = compileProgram(makeProfile({ primaryGoal: 'press_hs' }));
      const saA = program.weeks[0].days[0];
      const saB = program.weeks[0].days[3];
      const saAIds = saA.prescriptions.map((p) => p.exerciseId);
      const saBIds = saB.prescriptions.map((p) => p.exerciseId);
      const restMobIds = saA.prescriptions
        .map((p) => p.restMobilityExerciseId)
        .filter((id): id is string => Boolean(id));

      expect(saAIds).toContain('press_ctw_straddle_neg');
      expect(saAIds).toContain('press_band_straddle_liftoff');
      expect(saBIds).toContain('press_wall_tiptoe_float');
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
      const advSaBIds = advancedProgram.weeks[0].days[3].prescriptions.map((p) => p.exerciseId);

      expect(advSaAIds).not.toEqual(defaultSaAIds);
      expect(advSaAIds).toContain('press_wall_straddle_press');
      expect(advSaBIds).toContain('press_box_straddle_press');
      expect(advSaAIds).not.toContain('press_ctw_straddle_neg');
      expect(advSaBIds).not.toContain('press_wall_tiptoe_float');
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

      // BA-A pairs dead-stop parallette box pike transfer at A1 with rung-adaptive HSPU skill at B1
      expect(baseHspu.weeks[0].days[1].prescriptions[0].exerciseId).toBe('hspu_parallette_box_pike');
      expect(baseHspu.weeks[0].days[1].prescriptions[2].exerciseId).toBe('hspu_pike_elevated');
      expect(advHspu.weeks[0].days[1].prescriptions[2].exerciseId).toBe('hspu_wall_deficit');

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

    it('applies exerciseOverrides cleanly and aligns isometric flag and name to target exercise', () => {
      const rxId = 'w1_sa_a_A1';
      const replacementId = 'fl_tuck';
      const program = compileProgram(makeProfile({ primaryGoal: 'hspu' }), undefined, {
        [rxId]: replacementId,
      });

      const target = program.weeks[0].days[0].prescriptions.find((p) => p.id === rxId);
      expect(target).toBeDefined();
      expect(target?.exerciseId).toBe(replacementId);
      expect(target?.isIsometric).toBe(EXERCISE_DB[replacementId].isIsometric);

      const ignored = compileProgram(makeProfile({ primaryGoal: 'hspu' }), undefined, {
        [rxId]: 'nonexistent_exercise_xyz',
      });
      const intact = ignored.weeks[0].days[0].prescriptions.find((p) => p.id === rxId);
      expect(intact?.exerciseId).not.toBe('nonexistent_exercise_xyz');
      expect(EXERCISE_DB[intact!.exerciseId]).toBeDefined();
    });
  });
});
