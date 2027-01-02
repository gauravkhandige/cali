import { describe, expect, it } from 'vitest';
import {
  DEFAULT_ATHLETE_PROFILE,
  FOOTBALL_TEMPLATES,
  WARMUP_BA,
  WARMUP_DELOAD,
  WARMUP_FOOTBALL,
  WARMUP_SA,
  createDefaultState,
} from '../../data/defaults';
import { EXERCISE_DB } from '../../data/exerciseDb';
import {
  compileProgram,
  compileSingleDay,
  compileSingleDayWithMeta,
  compileSingleWeek,
  ensureSessionCoherence,
  getEffectiveDaySlot,
  getFootballDayPlan,
} from '../programCompiler';
import { recordStrengthSignal, stepSkillRail } from '../coachIntelligence';
import { calculatePrilepin } from '../prilepin';
import { getLocalDateKey } from '../../utils/dateUtils';
import { HOME_EQUIPMENT } from '../../utils/plainEnglish';
import type {
  AthleteProfile,
  BottleneckId,
  DayIndex,
  EquipmentTag,
  ExercisePrescription,
  IntensityMode,
  PrimaryGoalId,
  SkillId,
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
  'hspu_banded',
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
  closedLegMode?: boolean;
  equipmentAvailable?: EquipmentTag[];
  goals?: Partial<AthleteProfile['goals']>;
  benchmarks?: Partial<AthleteProfile['benchmarks']>;
  evaluations?: Partial<AthleteProfile['evaluations']>;
  bottlenecks?: Partial<Record<PrimaryGoalId, BottleneckId>>;
}): AthleteProfile {
  return {
    ...DEFAULT_ATHLETE_PROFILE,
    primaryGoal: overrides?.primaryGoal ?? DEFAULT_ATHLETE_PROFILE.primaryGoal,
    intensityMode: overrides?.intensityMode ?? DEFAULT_ATHLETE_PROFILE.intensityMode,
    closedLegMode: overrides?.closedLegMode ?? DEFAULT_ATHLETE_PROFILE.closedLegMode,
    goals: {
      ...DEFAULT_ATHLETE_PROFILE.goals,
      ...overrides?.goals,
    },
    equipmentAvailable: overrides?.equipmentAvailable
      ? [...overrides.equipmentAvailable]
      : [...DEFAULT_ATHLETE_PROFILE.equipmentAvailable],
    footballDays: [...DEFAULT_ATHLETE_PROFILE.footballDays],
    benchmarks: {
      ...DEFAULT_ATHLETE_PROFILE.benchmarks,
      ...overrides?.benchmarks,
    },
    evaluations: {
      ...DEFAULT_ATHLETE_PROFILE.evaluations,
      ...overrides?.evaluations,
    },
    bottlenecks: overrides?.bottlenecks
      ? { ...DEFAULT_ATHLETE_PROFILE.bottlenecks, ...overrides.bottlenecks }
      : DEFAULT_ATHLETE_PROFILE.bottlenecks,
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
  expect(rx.role.trim().length, `${ctx}.role`).toBeGreaterThan(0);
  expect(rx.stopRule.trim().length, `${ctx}.stopRule`).toBeGreaterThan(0);
  expect(rx.unlockRule.trim().length, `${ctx}.unlockRule`).toBeGreaterThan(0);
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
          expect(day.prescriptions.length).toBeGreaterThanOrEqual(5);
        }
      }
    }
  });

  it('enforces distinct 3:1 weekly wave overload (W1 ≠ W2 ≠ W3), caps W3 peak isometrics <= 82% of calibrated max, and deloads W4 ~40%', () => {
    for (const goal of ALL_GOALS) {
      const profile = makeProfile({ primaryGoal: goal });
      const program = compileProgram(profile);

      for (let p = 0; p < 6; p++) {
        const w1 = program.weeks[p * 4];
        const w2 = program.weeks[p * 4 + 1];
        const w3 = program.weeks[p * 4 + 2];
        const w4 = program.weeks[p * 4 + 3];

        expect(w1.waveStage).toBe('accumulation');
        expect(w2.waveStage).toBe('volume');
        expect(w3.waveStage).toBe('peak');
        expect(w4.waveStage).toBe('deload');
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

            // Check W3 peak isometric sub-failure cap (<= 82% of calibrated maxHoldSec)
            const rx3 = d3[i];
            if (rx3.isIsometric && rx3.skillId && rx3.targetHoldSec) {
              const ev = profile.evaluations[rx3.skillId];
              if (ev && ev.currentRung === rx3.rung && ev.maxHoldSec && ev.maxHoldSec >= 5) {
                const pct = rx3.targetHoldSec / ev.maxHoldSec;
                expect(
                  pct,
                  `${slotCtx}: W3 peak hold ${rx3.targetHoldSec}s exceeds 82% of ${ev.maxHoldSec}s (${(pct * 100).toFixed(1)}%)`
                ).toBeLessThanOrEqual(0.8201);
              }
            }
          }

          const w3Sets = sumWorkingSets(d3.map((r) => r.sets));
          const w4Sets = sumWorkingSets(d4.map((r) => r.sets));
          const ratio = w4Sets / w3Sets;

          expect(w4Sets, `${goal} P${p + 1} d${dayIndex} W4 < W3`).toBeLessThan(w3Sets);
          expect(ratio).toBeGreaterThanOrEqual(0.45);
          expect(ratio).toBeLessThanOrEqual(0.7);
        }
      }

      for (const week of program.weeks) {
        expect(week.isDeload).toBe(DELOAD_WEEKS.includes(week.weekNumber));
      }
    }
  });

  it('produces zero duplicate exercises inside any core day in cervical_safe mode and distinct Phase 1 vs Phase 2 Press-HS progressions across all modes', () => {
    for (const goal of ALL_GOALS) {
      const safeProgram = compileProgram(makeProfile({ primaryGoal: goal, intensityMode: 'cervical_safe' }));
      for (const week of safeProgram.weeks) {
        for (const dayIndex of GYM_DAYS) {
          const rxList = week.days[dayIndex].prescriptions;
          const seen = new Set<string>();
          for (const rx of rxList) {
            expect(
              seen.has(rx.exerciseId),
              `${goal}/cervical_safe/w${week.weekNumber}/d${dayIndex} duplicated ${rx.exerciseId}`
            ).toBe(false);
            seen.add(rx.exerciseId);
            expect(
              HEAVY_INVERTED_AXIAL_IDS.has(rx.exerciseId),
              `${goal}/cervical_safe/w${week.weekNumber}/d${dayIndex} retained ${rx.exerciseId}`
            ).toBe(false);
          }
        }
      }
    }

    // Phase 1 vs Phase 2 Press-HS progressions stay distinct across ALL 3 intensity modes
    for (const mode of ALL_INTENSITY_MODES) {
      const prog = compileProgram(makeProfile({ primaryGoal: 'hspu', intensityMode: mode }));
      const p1Ids = prog.weeks[0].days[0].prescriptions.map((r) => r.exerciseId).slice(0, 2);
      const p2Ids = prog.weeks[4].days[0].prescriptions.map((r) => r.exerciseId).slice(0, 2);
      expect(p2Ids, `hspu/${mode} P1 vs P2 SA-A must differ`).not.toEqual(p1Ids);
    }
  });

  it('emits zero-vagueness ExercisePrescription objects with zero restSec across all goals, modes, weeks, days, and football templates', () => {
    for (const goal of ALL_GOALS) {
      for (const mode of ALL_INTENSITY_MODES) {
        const program = compileProgram(makeProfile({ primaryGoal: goal, intensityMode: mode }));
        for (const week of program.weeks) {
          for (const dayIndex of ALL_DAYS) {
            const day = week.days[dayIndex];
            expect(
              day.sessionIntent.trim().length,
              `${goal}/${mode}/w${week.weekNumber}/d${dayIndex}.sessionIntent`
            ).toBeGreaterThan(0);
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

  it('honors equipmentAvailable filtering, role=off omission, hspu ba_b != ba_a B1, bandLevels, slotOverrides, and un-clamped moderate ETA', () => {
    // Removing rings/parallettes/box swaps unavailable exercises cleanly
    const minimalGear = makeProfile({
      primaryGoal: 'hspu',
      equipmentAvailable: ['floor', 'wall', 'bar'],
    });
    const minProg = compileProgram(minimalGear);
    const minIds = minProg.weeks[0].days[1].prescriptions.map((r) => r.exerciseId);
    expect(minIds).not.toContain('hspu_parallette_box_pike');
    expect(minIds).not.toContain('ring_or_cable_row');

    // role: 'off' removes maintenance skill slots from SA-A
    const blOff = makeProfile({
      primaryGoal: 'hspu',
      goals: {
        ...DEFAULT_ATHLETE_PROFILE.goals,
        back_lever: { skillId: 'back_lever', role: 'off', priority: 4 },
      },
    });
    const blOffProg = compileProgram(blOff);
    const saAIds = blOffProg.weeks[0].days[0].prescriptions.map((r) => r.exerciseId);
    expect(saAIds.some((id) => id.startsWith('bl_'))).toBe(false);

    // hspu ba_b A1 != ba_a B1 (no duplicate rung prescription)
    const hspuProg = compileProgram(makeProfile({ primaryGoal: 'hspu' }));
    const baAB1 = hspuProg.weeks[0].days[1].prescriptions.find((r) => r.blockLabel === 'B1');
    const baBA1 = hspuProg.weeks[0].days[4].prescriptions.find((r) => r.blockLabel === 'A1');
    expect(baBA1?.exerciseId).not.toBe(baAB1?.exerciseId);

    // slotOverrides applies phase-wide across W1–W4
    const phaseOverrideProg = compileProgram(
      makeProfile({ primaryGoal: 'hspu' }),
      undefined,
      undefined,
      { slotOverrides: { sa_a_B1: 'fl_tuck' } }
    );
    for (let w = 0; w < 4; w++) {
      const b1 = phaseOverrideProg.weeks[w].days[0].prescriptions.find((r) => r.blockLabel === 'B1');
      expect(b1?.exerciseId).toBe('fl_tuck');
    }

    // bandLevels updates bandAssistance / intensity hint on banded slots
    const heavyBandProg = compileProgram(
      makeProfile({ primaryGoal: 'front_lever' }),
      undefined,
      undefined,
      { bandLevels: { front_lever: 'heavy' } }
    );
    const lightBandProg = compileProgram(
      makeProfile({ primaryGoal: 'front_lever' }),
      undefined,
      undefined,
      { bandLevels: { front_lever: 'light' } }
    );
    const hFl = heavyBandProg.weeks[0].days[0].prescriptions.find((r) => r.exerciseId === 'fl_band_full');
    const lFl = lightBandProg.weeks[0].days[0].prescriptions.find((r) => r.exerciseId === 'fl_band_full');
    expect(hFl?.bandAssistance).not.toBe(lFl?.bandAssistance);

    // moderate ETA reflects real shorter duration (no artificial 46m floor)
    const modProg = compileProgram(makeProfile({ primaryGoal: 'hspu', intensityMode: 'moderate' }));
    const fullProg = compileProgram(makeProfile({ primaryGoal: 'hspu', intensityMode: 'full' }));
    expect(modProg.weeks[0].days[0].estimatedMinutes).toBeLessThan(
      fullProg.weeks[0].days[0].estimatedMinutes
    );
  });

  describe('adaptive evaluations', () => {
    it('assigns press negatives, band liftoff, wall tiptoe float, and rest-period compression for default press_hs profile in Phase 1', () => {
      const program = compileProgram(makeProfile({ primaryGoal: 'press_hs', closedLegMode: false }));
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
      const defaultProgram = compileProgram(makeProfile({ primaryGoal: 'press_hs', closedLegMode: false }));
      const advancedProgram = compileProgram(
        makeProfile({
          primaryGoal: 'press_hs',
          closedLegMode: false,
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
      expect(advSaAIds[0]).toBe('press_wall_straddle_press');
      expect(advSaBIds).toContain('press_box_straddle_press');
      // B1 intentionally retains bottleneck drill for default hip_flexor_compression limiter
      expect(advSaAIds[2]).toBe('press_ctw_straddle_neg');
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

      expect(baseHspu.weeks[0].days[1].prescriptions[0].exerciseId).toBe('hspu_parallette_box_pike');
      expect(baseHspu.weeks[0].days[1].prescriptions[2].exerciseId).toBe('hspu_wall_partial');
      expect(baseHspu.weeks[0].days[4].prescriptions[0].exerciseId).toBe('hspu_pike_floor');
      expect(advHspu.weeks[0].days[4].prescriptions[0].exerciseId).toBe('hspu_wall_full');

      const baseFl = compileProgram(makeProfile({ primaryGoal: 'front_lever', closedLegMode: false }));
      const advFl = compileProgram(
        makeProfile({
          primaryGoal: 'front_lever',
          closedLegMode: false,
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
                expect(rx.pairGroup).toBe('C');
                expect(rx.blockLabel.startsWith('C')).toBe(true);
              }
            }
          }
        }
      }
    }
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
      const replacementId = 'fl_tuck';
      const program = compileProgram(makeProfile({ primaryGoal: 'hspu' }), undefined, {
        [rxId]: replacementId,
      });

      const target = program.weeks[0].days[0].prescriptions.find((p) => p.id === rxId);
      expect(target).toBeDefined();
      expect(target?.exerciseId).toBe(replacementId);
      expect(target?.isIsometric).toBe(EXERCISE_DB[replacementId].isIsometric);
      expect(target?.tempoOrHold).toBe(EXERCISE_DB[replacementId].defaultTempoOrHold);
      expect(target?.targetHoldSec).toBeGreaterThanOrEqual(4);
      expect(target?.targetReps).toBeUndefined();

      const replacementRung = EXERCISE_DB[replacementId].rung ?? 0;
      const withStep = compileProgram(
        makeProfile({ primaryGoal: 'hspu' }),
        undefined,
        { [rxId]: replacementId },
        { microStepIndex: { [`${EXERCISE_DB[replacementId].skillId}_r${replacementRung}`]: 2 } }
      );
      const steppedTarget = withStep.weeks[0].days[0].prescriptions.find((p) => p.id === rxId);
      expect(steppedTarget?.microStepLabel).toMatch(/^Step 3\//);

      const ignored = compileProgram(makeProfile({ primaryGoal: 'hspu' }), undefined, {
        [rxId]: 'nonexistent_exercise_xyz',
      });
      const intact = ignored.weeks[0].days[0].prescriptions.find((p) => p.id === rxId);
      expect(intact?.exerciseId).not.toBe('nonexistent_exercise_xyz');
      expect(EXERCISE_DB[intact!.exerciseId]).toBeDefined();
    });
  });

  describe('equipment defaults and productive overload peaks', () => {
    it('compiles zero rings exercises on the default profile across all 5 goals × 3 modes × 6 phases × 4 weeks', () => {
      expect(DEFAULT_ATHLETE_PROFILE.equipmentAvailable).not.toContain('rings');
      const ringLeaks: string[] = [];

      for (const goal of ALL_GOALS) {
        for (const mode of ALL_INTENSITY_MODES) {
          const program = compileProgram(makeProfile({ primaryGoal: goal, intensityMode: mode }));
          for (const week of program.weeks) {
            for (const dayIndex of ALL_DAYS) {
              const day = week.days[dayIndex];
              const allRx = [
                ...(day.warmup ?? []),
                ...day.prescriptions,
                ...(day.cooldown ?? []),
              ];
              for (const rx of allRx) {
                const ex = EXERCISE_DB[rx.exerciseId];
                if (ex?.equipment.includes('rings')) {
                  ringLeaks.push(`${goal}/${mode}/w${week.weekNumber}/d${dayIndex}/${rx.id}:${rx.exerciseId}`);
                }
              }
            }
          }
        }
      }

      expect(ringLeaks).toEqual([]);
    });

    it('hits RPE 8.5–9 on BA and weighted W3 peaks across all 5 goals × 6 phases', () => {
      const parseRpe = (label: string): number | null => {
        const m = label.match(/RPE\s*(\d+(?:\.\d+)?)/i);
        return m ? Number(m[1]) : null;
      };

      const checked: number[] = [];
      const violations: string[] = [];

      for (const goal of ALL_GOALS) {
        const program = compileProgram(makeProfile({ primaryGoal: goal, intensityMode: 'full' }));
        for (let p = 0; p < 6; p++) {
          const w3 = program.weeks[p * 4 + 2];
          const w4 = program.weeks[p * 4 + 3];
          expect(w3.waveStage).toBe('peak');
          expect(w4.isDeload).toBe(true);

          for (const dayIndex of GYM_DAYS) {
            const day = w3.days[dayIndex];
            const isBaDay = day.slotType === 'ba_a' || day.slotType === 'ba_b';
            for (const rx of day.prescriptions) {
              const isWeighted = WEIGHTED_IDS.has(rx.exerciseId);
              if (!isBaDay && !isWeighted) continue;
              const rpe = parseRpe(rx.intensity);
              checked.push(rpe ?? -1);
              if (rpe === null || rpe < 8.5 || rpe > 9) {
                violations.push(
                  `${goal}/P${p + 1}/W3/${day.slotType}/${rx.blockLabel}/${rx.exerciseId}: "${rx.intensity}"`
                );
              }
            }

            // Ensure W4 deload RPE drops strictly below W3 peak for weighted/BA slots
            for (const rx of w4.days[dayIndex].prescriptions) {
              const isWeighted = WEIGHTED_IDS.has(rx.exerciseId);
              if (!isBaDay && !isWeighted) continue;
              const rpe = parseRpe(rx.intensity);
              if (rpe !== null && rpe >= 8.5) {
                violations.push(
                  `${goal}/P${p + 1}/W4/${day.slotType}/${rx.blockLabel}/${rx.exerciseId}: deload too high "${rx.intensity}"`
                );
              }
            }
          }
        }
      }

      expect(checked.length).toBeGreaterThan(0);
      expect(violations).toEqual([]);
    });
  });

  describe('slot-specific warm-ups and equipment filtering', () => {
    it('wires WARMUP_SA on SA days, WARMUP_BA on BA days, WARMUP_DELOAD on W4 deloads, and WARMUP_FOOTBALL on Football A/B only', () => {
      const profile = makeProfile({ primaryGoal: 'hspu' });
      const program = compileProgram(profile);

      // Non-deload W1: SA days use WARMUP_SA, BA days use WARMUP_BA
      const w1 = program.weeks[0];
      expect(w1.days[0].warmup?.map((r) => r.exerciseId)).toEqual(WARMUP_SA.map((r) => r.exerciseId));
      expect(w1.days[3].warmup?.map((r) => r.exerciseId)).toEqual(WARMUP_SA.map((r) => r.exerciseId));
      expect(w1.days[1].warmup?.map((r) => r.exerciseId)).toEqual(WARMUP_BA.map((r) => r.exerciseId));
      expect(w1.days[4].warmup?.map((r) => r.exerciseId)).toEqual(WARMUP_BA.map((r) => r.exerciseId));

      // Deload weeks (W4, W8, ..., W24): all gym days use WARMUP_DELOAD
      const deloadIds = WARMUP_DELOAD.map((r) => r.exerciseId);
      for (const weekNum of DELOAD_WEEKS) {
        const week = program.weeks[weekNum - 1];
        expect(week.isDeload).toBe(true);
        for (const dayIndex of GYM_DAYS) {
          expect(
            week.days[dayIndex].warmup?.map((r) => r.exerciseId),
            `W${weekNum} d${dayIndex} must use WARMUP_DELOAD`
          ).toEqual(deloadIds);
        }
      }

      // Football A & B get WARMUP_FOOTBALL; Match Day leaves warmup undefined
      const fbIds = WARMUP_FOOTBALL.map((r) => r.exerciseId);
      expect(getFootballDayPlan('football_a', 0).warmup?.map((r) => r.exerciseId)).toEqual(fbIds);
      expect(getFootballDayPlan('football_b', 3).warmup?.map((r) => r.exerciseId)).toEqual(fbIds);
      expect(getFootballDayPlan('football_match', 2).warmup).toBeUndefined();

      const withFb = compileProgram(profile, { 0: 'football_a', 2: 'football_match', 3: 'football_b' });
      expect(withFb.weeks[0].days[0].warmup?.map((r) => r.exerciseId)).toEqual(fbIds);
      expect(withFb.weeks[0].days[2].warmup).toBeUndefined();
      expect(withFb.weeks[0].days[3].warmup?.map((r) => r.exerciseId)).toEqual(fbIds);
    });

    it('filters and deduplicates gym warm-ups cleanly on minimal gear and floor-only setups', () => {
      const gearSets: Array<{ label: string; gear: EquipmentTag[] }> = [
        { label: 'minimal', gear: ['floor', 'wall', 'bar'] },
        { label: 'floor-only', gear: ['floor'] },
      ];

      for (const { label, gear } of gearSets) {
        const allowed = new Set<EquipmentTag>([...gear, 'none', 'floor']);
        const program = compileProgram(makeProfile({ primaryGoal: 'hspu', equipmentAvailable: gear }));

        for (const weekIndex of [0, 3]) {
          for (const dayIndex of GYM_DAYS) {
            const warmup = program.weeks[weekIndex].days[dayIndex].warmup ?? [];
            expect(warmup.length, `${label} w${weekIndex + 1} d${dayIndex} non-empty warmup`).toBeGreaterThan(0);

            const seen = new Set<string>();
            warmup.forEach((rx, idx) => {
              expect(
                seen.has(rx.exerciseId),
                `${label} w${weekIndex + 1} d${dayIndex} duplicated ${rx.exerciseId}`
              ).toBe(false);
              seen.add(rx.exerciseId);
              expect(rx.blockLabel).toBe(`W${idx + 1}`);
              expect(
                EXERCISE_DB[rx.exerciseId].equipment.every((tag) => allowed.has(tag)),
                `${label} w${weekIndex + 1} d${dayIndex} leaked unavailable gear on ${rx.exerciseId}`
              ).toBe(true);
              if (idx < warmup.length - 1) {
                expect(rx.restCue).toBe(`Flow straight to W${idx + 2}`);
              } else {
                expect(rx.restCue).toBe('Start Block A fresh');
              }
            });
          }
        }
      }

      // Specific floor-only fallback checks
      const floorOnly = compileProgram(makeProfile({ primaryGoal: 'hspu', equipmentAvailable: ['floor'] }));
      const floorSaIds = floorOnly.weeks[0].days[0].warmup?.map((r) => r.exerciseId) ?? [];
      const floorBaIds = floorOnly.weeks[0].days[1].warmup?.map((r) => r.exerciseId) ?? [];
      const floorDeloadIds = floorOnly.weeks[3].days[0].warmup?.map((r) => r.exerciseId) ?? [];

      expect(floorSaIds).toEqual(['wu_wrist_prep', 'scapula_pushup']);
      expect(floorBaIds).toEqual(['wu_wrist_prep', 'scapula_pushup', 'mob_pike_compression']);
      expect(floorDeloadIds).toEqual(['wu_wrist_prep', 'scapula_pushup']);
    });

    it('wires microStepIndex onto compiled skill prescription microStepLabel fields', () => {
      const hspuProfile = makeProfile({ primaryGoal: 'hspu' });
      const baseHspuProg = compileProgram(hspuProfile);
      const steppedHspuProg = compileProgram(hspuProfile, undefined, undefined, {
        microStepIndex: { hspu_r3: 2 },
      });

      const baseHspu = baseHspuProg.weeks[0].days[1].prescriptions.find((r) => r.skillId === 'hspu' && r.rung === 3);
      const steppedHspu = steppedHspuProg.weeks[0].days[1].prescriptions.find(
        (r) => r.skillId === 'hspu' && r.rung === 3
      );
      expect(baseHspu?.microStepLabel).toBeTruthy();
      expect(steppedHspu?.microStepLabel).toBeTruthy();
      expect(steppedHspu?.microStepLabel).not.toBe(baseHspu?.microStepLabel);

      const flProfile = makeProfile({ primaryGoal: 'front_lever' });
      const baseFlProg = compileProgram(flProfile);
      const steppedFlProg = compileProgram(flProfile, undefined, undefined, {
        microStepIndex: { front_lever_r2: 2 },
      });
      const baseFl = baseFlProg.weeks[0].days[0].prescriptions.find((r) => r.skillId === 'front_lever' && r.rung === 2);
      const steppedFl = steppedFlProg.weeks[0].days[0].prescriptions.find(
        (r) => r.skillId === 'front_lever' && r.rung === 2
      );
      expect(baseFl?.microStepLabel).toBeTruthy();
      expect(steppedFl?.microStepLabel).toBeTruthy();
      expect(steppedFl?.microStepLabel).not.toBe(baseFl?.microStepLabel);
    });

    it('matches compileProgram output identically via compileSingleDay and compileSingleWeek', () => {
      const cases: Array<{
        goal: PrimaryGoalId;
        mode: IntensityMode;
        week: number;
        day: DayIndex;
        scheduleOverride?: Partial<Record<DayIndex, 'sa_a' | 'ba_a' | 'football_a' | 'rest'>>;
        exOverrides?: Record<string, string>;
      }> = [
        { goal: 'hspu', mode: 'full', week: 1, day: 1 },
        { goal: 'press_hs', mode: 'moderate', week: 4, day: 0 },
        {
          goal: 'front_lever',
          mode: 'cervical_safe',
          week: 3,
          day: 2,
          scheduleOverride: { 2: 'sa_a' },
        },
        {
          goal: 'planche',
          mode: 'full',
          week: 8,
          day: 4,
          exOverrides: { w8_ba_b_A1: 'pseudo_planche_pushup' },
        },
        { goal: 'muscle_up', mode: 'full', week: 12, day: 6 },
      ];

      for (const c of cases) {
        const profile = makeProfile({ primaryGoal: c.goal, intensityMode: c.mode });
        const full = compileProgram(profile, c.scheduleOverride, c.exOverrides, {
          bandLevels: { front_lever: 'light' },
          microStepIndex: { hspu_r3: 1 },
        });
        const expectedWeek = full.weeks[c.week - 1];
        const actualWeek = compileSingleWeek(profile, c.week, c.scheduleOverride, c.exOverrides, {
          bandLevels: { front_lever: 'light' },
          microStepIndex: { hspu_r3: 1 },
        });
        expect(actualWeek).toEqual(expectedWeek);

        const actualDay = compileSingleDay(
          profile,
          c.week,
          c.day,
          c.scheduleOverride,
          c.exOverrides,
          {
            bandLevels: { front_lever: 'light' },
            microStepIndex: { hspu_r3: 1 },
          }
        );
        expect(actualDay).toEqual(expectedWeek.days[c.day]);
      }
    });
  });

  describe('Wave 2 coaching safety, bottleneck dosing, Home mode & tendon ramp', () => {
    it('keeps W1–W4 holds safe (true % Max, <=82%, honors prilepin.sets) across maxHoldSec = [4, 5, 10, 20, 30, 45]', () => {
      for (const maxHold of [4, 5, 10, 20, 30, 45]) {
        const profile = makeProfile({
          primaryGoal: 'planche',
          evaluations: {
            planche: {
              skillId: 'planche',
              currentRung: 2,
              maxHoldSec: maxHold,
              evaluatedAt: '2026-01-01', // outside 28-day tendon ramp
            },
          },
        });
        const expectedPrilepin = calculatePrilepin(maxHold, true, 'strength');
        const expectedSets = Math.min(6, Math.max(2, expectedPrilepin.sets));

        for (let w = 1; w <= 4; w++) {
          const day = compileSingleDay(profile, w, 0);
          const a1 = day.prescriptions.find((r) => r.blockLabel === 'A1');
          expect(a1?.skillId).toBe('planche');
          expect(a1?.isIsometric).toBe(true);
          expect(a1?.targetHoldSec).toBeDefined();
          const hold = a1!.targetHoldSec!;
          expect(hold / maxHold, `max=${maxHold}s W${w} hold=${hold}s`).toBeLessThanOrEqual(0.8201);
          if (w < 4) {
            if (maxHold < 6 && (w === 2 || w === 3)) {
              expect(a1?.sets, `max=${maxHold}s W${w} combo sets`).toBe(3);
              expect(a1?.comboBreakdown?.length).toBeGreaterThanOrEqual(2);
            } else {
              expect(a1?.sets, `max=${maxHold}s W${w} sets`).toBe(expectedSets);
            }
          }
          const actualPct = Math.round((hold / maxHold) * 100);
          expect(a1?.intensity, `max=${maxHold}s W${w} true % Max`).toContain(`${actualPct}% Max`);
        }
      }
    });

    it('caps W3 peak hold at <=72% during the 4-week post-graduation tendon ramp', () => {
      const profile = makeProfile({
        primaryGoal: 'planche',
        evaluations: {
          planche: {
            skillId: 'planche',
            currentRung: 2,
            maxHoldSec: 20,
            evaluatedAt: getLocalDateKey(), // fresh graduation today -> inside 28-day ramp
          },
        },
      });
      const w3 = compileSingleDay(profile, 3, 0);
      const a1 = w3.prescriptions.find((r) => r.blockLabel === 'A1');
      expect(a1?.targetHoldSec).toBeDefined();
      expect(a1!.targetHoldSec! / 20).toBeLessThanOrEqual(0.7201);
      expect(a1?.intensity).toContain('Tendon Ramp');
    });

    it('preserves bandAssistance on rewired fl_band_full, padStackForPhase on hspu_wall_partial, and safe maxHoldSec in buildBottleneckSpec', () => {
      const flProfile = makeProfile({
        primaryGoal: 'front_lever',
        bottlenecks: { front_lever: 'scapular_depression_lockout' },
      });
      const flDay = compileSingleDay(flProfile, 1, 0, undefined, undefined, {
        bandLevels: { front_lever: 'heavy' },
      });
      const flBand = flDay.prescriptions.find((r) => r.exerciseId === 'fl_band_full');
      expect(flBand).toBeDefined();
      expect(flBand?.bandAssistance).toMatch(/Heavy Band/i);

      const hspuProfile = makeProfile({
        primaryGoal: 'hspu',
        bottlenecks: { hspu: 'bottom_sticking_point' },
      });
      const hspuDay = compileSingleDay(hspuProfile, 1, 1);
      const partial = hspuDay.prescriptions.find((r) => r.exerciseId === 'hspu_wall_partial');
      expect(partial).toBeDefined();
      expect(partial?.tempoOrHold).toMatch(/Dead-Stop · \d+ pad/i);

      const pressProfile = makeProfile({
        primaryGoal: 'press_hs',
        bottlenecks: { press_hs: 'shoulder_protraction_lean' },
        evaluations: {
          press_hs: {
            skillId: 'press_hs',
            currentRung: 2,
            maxHoldSec: 8,
            evaluatedAt: '2026-01-01',
          },
        },
      });
      const pressDay = compileSingleDay(pressProfile, 1, 0);
      const tiptoeFloat = pressDay.prescriptions.find(
        (r) => r.exerciseId === 'press_wall_tiptoe_float'
      );
      expect(tiptoeFloat).toBeDefined();
      expect(tiptoeFloat!.targetHoldSec!).toBeLessThan(8);
      expect(tiptoeFloat!.targetHoldSec! / 8).toBeLessThanOrEqual(0.8201);
    });

    it('uses non-strength Quiet Catch tempo on hs_kickup_drill', () => {
      const profile = makeProfile({
        primaryGoal: 'press_hs',
        evaluations: {
          handstand: {
            skillId: 'handstand',
            currentRung: 3,
            evaluatedAt: '2026-01-01',
          },
        },
      });
      const w1 = compileSingleDay(profile, 1, 3);
      const w4 = compileSingleDay(profile, 4, 3);
      const hsW1 = w1.prescriptions.find((r) => r.exerciseId === 'hs_kickup_drill');
      const hsW4 = w4.prescriptions.find((r) => r.exerciseId === 'hs_kickup_drill');
      if (hsW1) {
        expect(hsW1.tempoOrHold).toContain('Quiet Catch');
        expect(hsW1.tempoOrHold).not.toContain('Tempo 4-1-X');
      }
      if (hsW4) {
        expect(hsW4.tempoOrHold).toContain('Easy Catch');
      }

      // Direct check via override guarantees coverage regardless of slot routing
      const overridden = compileSingleDay(profile, 1, 0, undefined, {
        w1_sa_a_B1: 'hs_kickup_drill',
      });
      const drill = overridden.prescriptions.find((r) => r.exerciseId === 'hs_kickup_drill');
      expect(drill).toBeDefined();
      expect(drill?.tempoOrHold).not.toContain('Tempo 4-1-X');
    });

    it('has zero missing-bar or unavailable equipment leaks in Home mode across all 5 goals', () => {
      const allowed = new Set<EquipmentTag>([...HOME_EQUIPMENT, 'none']);
      const leaks: string[] = [];

      for (const goal of ALL_GOALS) {
        const homeProfile = makeProfile({
          primaryGoal: goal,
          equipmentAvailable: [...HOME_EQUIPMENT],
        });
        for (const weekNum of [1, 4, 5]) {
          const week = compileSingleWeek(homeProfile, weekNum);
          for (const dayIndex of GYM_DAYS) {
            const day = week.days[dayIndex];
            // Check warmups and main workout prescriptions (PM physio checklist is a separate optional cooldown)
            for (const rx of [...(day.warmup ?? []), ...day.prescriptions]) {
              const eq = EXERCISE_DB[rx.exerciseId]?.equipment ?? [];
              if (!eq.every((tag) => allowed.has(tag))) {
                leaks.push(`${goal}/W${weekNum}/d${dayIndex}/${rx.exerciseId}:[${eq.join(',')}]`);
              }
            }
          }
        }
      }

      expect(leaks).toEqual([]);
    });

    it('avoids Planche triple-stack on hspu sa_b (rings off), adds W4 Peak-Test cue on A1, keeps 5-MED limit, and has zero C2 in notes', () => {
      const hspuSaB = compileSingleDay(makeProfile({ primaryGoal: 'hspu' }), 1, 3);
      const plancheCount = hspuSaB.prescriptions.filter((r) =>
        r.exerciseId.startsWith('pl_')
      ).length;
      expect(plancheCount).toBeLessThanOrEqual(1);

      for (const goal of ALL_GOALS) {
        const w4 = compileSingleWeek(makeProfile({ primaryGoal: goal }), 4);
        for (const dayIndex of GYM_DAYS) {
          const day = w4.days[dayIndex];
          expect(day.prescriptions).toHaveLength(5);
          expect(day.notes ?? '').not.toMatch(/\bC2\b/);
        }
        const primaryDayIdx = goal === 'hspu' || goal === 'muscle_up' ? 1 : 0;
        const primaryA1 = w4.days[primaryDayIdx].prescriptions.find((r) => r.blockLabel === 'A1');
        expect(primaryA1?.progressionTrigger).toContain('W4 Peak Test');
        expect(primaryA1?.unlockRule).toContain('W4 max');
      }
    });
  });

  describe('session coherence, cross-rung rail sweep, bridge steering, cluster holds & same-mode re-dosing', () => {
    it('maintains strictly zero duplicate exerciseIds when stepping A1 down and up across seams for all 5 goals × 4 gym days', () => {
      const violations: string[] = [];

      for (const goal of ALL_GOALS) {
        for (const dayIndex of GYM_DAYS) {
          let state = createDefaultState();
          state.profile = makeProfile({
            primaryGoal: goal,
            evaluations: {
              ...DEFAULT_ATHLETE_PROFILE.evaluations,
              [goal]: {
                skillId: goal,
                currentRung: 2,
                maxHoldSec: 10,
                maxReps: 5,
                evaluatedAt: '2026-01-01',
              },
            },
          });

          const checkDay = (label: string, s: typeof state) => {
            const { dayPlan } = compileSingleDayWithMeta(
              s.profile,
              1,
              dayIndex,
              s.dayScheduleOverride,
              s.exerciseOverrides,
              {
                bandLevels: s.bandLevels,
                microStepIndex: s.microStepIndex,
                skillStrength: s.skillStrength,
              }
            );
            const ids = dayPlan.prescriptions.map((r) => r.exerciseId);
            if (new Set(ids).size !== ids.length) {
              violations.push(`${goal}/d${dayIndex}/${label}: [${ids.join(', ')}]`);
            }
            for (const rx of dayPlan.prescriptions) {
              if (EXERCISE_DB[rx.exerciseId]?.equipment.includes('rings')) {
                violations.push(`${goal}/d${dayIndex}/${label}: ring leak ${rx.exerciseId}`);
              }
            }
            return dayPlan.prescriptions.find((r) => r.blockLabel === 'A1')?.skillId;
          };

          const targetSkill: SkillId = checkDay('start', state) ?? goal;

          // Step down repeatedly (crosses at least 1 full rung seam from R2 -> R1)
          for (let i = 0; i < 6; i++) {
            const step = stepSkillRail(state, targetSkill, -1, {
              timestampMs: 1_700_000_000_000 + i * 1000,
              dateKey: '2026-12-31',
            });
            if (!step.changed) break;
            state = step.nextState;
            checkDay(`down_${i + 1}_r${step.nextRung}_s${step.nextStepIndex}`, state);
          }

          // Step back up repeatedly (crosses multiple rung seams upward)
          for (let i = 0; i < 10; i++) {
            const step = stepSkillRail(state, targetSkill, 1, {
              timestampMs: 1_700_000_100_000 + i * 1000,
              dateKey: '2026-12-31',
            });
            if (!step.changed) break;
            state = step.nextState;
            checkDay(`up_${i + 1}_r${step.nextRung}_s${step.nextStepIndex}`, state);
          }
        }
      }

      expect(violations).toEqual([]);
    });

    it('resolves colliding exerciseOverrides preserving the explicitly overridden slot, emits descriptive autoAdjustments, is idempotent, and excludes rings', () => {
      const profile = makeProfile({ primaryGoal: 'hspu' });
      expect(profile.equipmentAvailable).not.toContain('rings');

      const base = compileSingleDay(profile, 1, 0);
      const baseA1 = base.prescriptions.find((r) => r.blockLabel === 'A1')!;
      const baseA2 = base.prescriptions.find((r) => r.blockLabel === 'A2')!;
      expect(baseA1.exerciseId).not.toBe(baseA2.exerciseId);

      // Force A2 onto A1's exerciseId -> A2 must be preserved, A1 adjusted
      const forceA2 = compileSingleDayWithMeta(profile, 1, 0, undefined, {
        w1_sa_a_A2: baseA1.exerciseId,
      });
      const forceA2Ids = forceA2.dayPlan.prescriptions.map((r) => r.exerciseId);
      expect(new Set(forceA2Ids).size).toBe(forceA2Ids.length);
      expect(forceA2.dayPlan.prescriptions.find((r) => r.blockLabel === 'A2')?.exerciseId).toBe(
        baseA1.exerciseId
      );
      const a1Adj = forceA2.autoAdjustments.find((a) => a.slot === 'A1');
      expect(a1Adj).toBeDefined();
      expect(a1Adj?.fromId).toBe(baseA1.exerciseId);
      expect(a1Adj?.toId).not.toBe(baseA1.exerciseId);
      expect(a1Adj?.reason.trim().length).toBeGreaterThan(0);

      // Force A1 onto A2's exerciseId -> A1 must be preserved, A2 adjusted
      const forceA1 = compileSingleDayWithMeta(profile, 1, 0, undefined, {
        w1_sa_a_A1: baseA2.exerciseId,
      });
      const forceA1Ids = forceA1.dayPlan.prescriptions.map((r) => r.exerciseId);
      expect(new Set(forceA1Ids).size).toBe(forceA1Ids.length);
      expect(forceA1.dayPlan.prescriptions.find((r) => r.blockLabel === 'A1')?.exerciseId).toBe(
        baseA2.exerciseId
      );
      const a2Adj = forceA1.autoAdjustments.find((a) => a.slot === 'A2');
      expect(a2Adj).toBeDefined();
      expect(a2Adj?.fromId).toBe(baseA2.exerciseId);
      expect(a2Adj?.toId).not.toBe(baseA2.exerciseId);
      expect(a2Adj?.reason.trim().length).toBeGreaterThan(0);

      // Cervical-safe mode collision keeps zero duplicates, preserves override, and never leaks rings
      const safeProfile = makeProfile({ primaryGoal: 'hspu', intensityMode: 'cervical_safe' });
      const safeBase = compileSingleDay(safeProfile, 1, 0);
      const safeA1 = safeBase.prescriptions.find((r) => r.blockLabel === 'A1')!;
      const safeForceA2 = compileSingleDayWithMeta(safeProfile, 1, 0, undefined, {
        w1_sa_a_A2: safeA1.exerciseId,
      });
      const safeIds = safeForceA2.dayPlan.prescriptions.map((r) => r.exerciseId);
      expect(new Set(safeIds).size).toBe(safeIds.length);
      expect(safeForceA2.dayPlan.prescriptions.find((r) => r.blockLabel === 'A2')?.exerciseId).toBe(
        safeA1.exerciseId
      );
      expect(safeForceA2.autoAdjustments.length).toBeGreaterThan(0);
      for (const id of safeIds) {
        expect(EXERCISE_DB[id]?.equipment.includes('rings')).toBe(false);
      }

      // Idempotency check on ensureSessionCoherence
      const secondPass = ensureSessionCoherence(safeForceA2.dayPlan, {
        profile: safeProfile,
        waveStage: 'accumulation',
        phaseNumber: 1,
        weekInPhase: 1,
        slotType: 'sa_a',
        overriddenSlots: new Set(['A2']),
      });
      expect(secondPass.autoAdjustments).toEqual([]);
      expect(secondPass.dayPlan.prescriptions.map((r) => r.exerciseId)).toEqual(safeIds);
    });

    it('applies Bridge · steering on Block B/C when coachPlan mode is bridge', () => {
      let state = createDefaultState();
      state.profile = makeProfile({
        primaryGoal: 'front_lever',
        evaluations: {
          ...DEFAULT_ATHLETE_PROFILE.evaluations,
          front_lever: {
            skillId: 'front_lever',
            currentRung: 2,
            maxHoldSec: 12,
            evaluatedAt: '2026-01-01',
          },
        },
      });
      state = recordStrengthSignal(state, 'front_lever', 'seam_cross_down', {
        timestampMs: 1_700_000_050_000,
      });

      const { dayPlan } = compileSingleDayWithMeta(
        state.profile,
        1,
        0,
        state.dayScheduleOverride,
        state.exerciseOverrides,
        {
          skillStrength: state.skillStrength,
          microStepIndex: state.microStepIndex,
          bandLevels: state.bandLevels,
        }
      );

      expect(dayPlan.sessionIntent).toMatch(/^Bridge mode — /);
      const bridgedRoles = dayPlan.prescriptions
        .filter((r) => r.pairGroup === 'B' || r.pairGroup === 'C')
        .map((r) => r.role);
      expect(bridgedRoles.some((role) => role.startsWith('Bridge · '))).toBe(true);
    });

    it('formats Cluster Hold dosing in setsReps for hard straight-arm rungs at Step 0–1 with maxHoldSec < 8', () => {
      const makeSaProfile = (maxHoldSec: number) =>
        makeProfile({
          primaryGoal: 'front_lever',
          evaluations: {
            ...DEFAULT_ATHLETE_PROFILE.evaluations,
            front_lever: {
              skillId: 'front_lever',
              currentRung: 2,
              maxHoldSec,
              evaluatedAt: '2026-01-01',
            },
          },
        });

      const day6s = compileSingleDay(makeSaProfile(6), 1, 0, undefined, undefined, {
        microStepIndex: { front_lever_r2: 0 },
      });
      const a16s = day6s.prescriptions.find((r) => r.blockLabel === 'A1')!;
      expect(a16s.setsReps).toMatch(/^\d+ × \(3s \+ 3s \+ 3s\) · 15s shake$/);
      expect(a16s.tempoOrHold).toMatch(/cluster holds/i);

      const day4s = compileSingleDay(makeSaProfile(4), 1, 0, undefined, undefined, {
        microStepIndex: { front_lever_r2: 1 },
      });
      const a14s = day4s.prescriptions.find((r) => r.blockLabel === 'A1')!;
      expect(a14s.setsReps).toMatch(/^\d+ × \(2s \+ 2s \+ 2s\) · 15s shake$/);

      const day10s = compileSingleDay(makeSaProfile(10), 1, 0, undefined, undefined, {
        microStepIndex: { front_lever_r2: 0 },
      });
      const a110s = day10s.prescriptions.find((r) => r.blockLabel === 'A1')!;
      expect(a110s.setsReps).not.toMatch(/shake/);
    });

    it('recomputes all prescription fields on same-mode iso -> iso and iso -> NEGATIVE_EXERCISE_IDS swaps', () => {
      const profile = makeProfile({
        primaryGoal: 'front_lever',
        evaluations: {
          ...DEFAULT_ATHLETE_PROFILE.evaluations,
          front_lever: {
            skillId: 'front_lever',
            currentRung: 2,
            maxHoldSec: 12,
            evaluatedAt: '2026-01-01',
          },
        },
      });
      const baseline = compileSingleDay(profile, 1, 0);
      const origA1 = baseline.prescriptions.find((r) => r.blockLabel === 'A1')!;
      expect(origA1.isIsometric).toBe(true);

      // Same-mode swap: iso (fl_adv_tuck) -> iso (pl_planche_lean)
      const isoTarget = 'pl_planche_lean';
      const isoSwapped = compileSingleDay(profile, 1, 0, undefined, {
        w1_sa_a_A1: isoTarget,
      });
      const newIsoA1 = isoSwapped.prescriptions.find((r) => r.blockLabel === 'A1')!;
      expect(newIsoA1.exerciseId).toBe(isoTarget);
      expect(newIsoA1.isIsometric).toBe(true);
      expect(newIsoA1.targetHoldSec).toBeDefined();
      expect(newIsoA1.targetReps).toBeUndefined();
      expect(newIsoA1.setsReps).toMatch(/^\d+ × \d+s$/);
      expect(newIsoA1.tempoOrHold).toBe(EXERCISE_DB[isoTarget].defaultTempoOrHold);
      expect(newIsoA1.intensity).toMatch(/% Max|RPE/i);
      expect(newIsoA1.restCue).toBe(origA1.restCue);
      expect(newIsoA1.keyCue).not.toBe(origA1.keyCue);
      expect(newIsoA1.role).not.toBe(origA1.role);
      expect(newIsoA1.stopRule).not.toBe(origA1.stopRule);
      expect(newIsoA1.unlockRule).not.toBe(origA1.unlockRule);
      expect(newIsoA1.microStepLabel).toBe(
        `Step 1/${EXERCISE_DB[isoTarget].microSteps?.length} · ${EXERCISE_DB[isoTarget].microSteps?.[0]}`
      );
      assertZeroVagueness(newIsoA1, 'iso->iso swap A1');

      // Swap from iso -> NEGATIVE_EXERCISE_IDS (press_ctw_straddle_neg) in standard mode
      const negTarget = 'press_ctw_straddle_neg';
      const negSwapped = compileSingleDay(
        { ...profile, closedLegMode: false },
        1,
        0,
        undefined,
        {
          w1_sa_a_A1: negTarget,
        }
      );
      const newNegA1 = negSwapped.prescriptions.find((r) => r.blockLabel === 'A1')!;
      expect(newNegA1.exerciseId).toBe(negTarget);
      expect(newNegA1.isIsometric).toBe(false);
      expect(newNegA1.targetReps).toBeDefined();
      expect(newNegA1.targetHoldSec).toBeUndefined();
      expect(newNegA1.setsReps).toMatch(/^\d+ × \d+/);
      expect(newNegA1.tempoOrHold).not.toBe(origA1.tempoOrHold);
      expect(newNegA1.intensity).not.toBe(origA1.intensity);
      expect(newNegA1.keyCue).not.toBe(origA1.keyCue);
      expect(newNegA1.role).not.toBe(origA1.role);
      expect(newNegA1.stopRule).not.toBe(origA1.stopRule);
      expect(newNegA1.unlockRule).not.toBe(origA1.unlockRule);
      expect(newNegA1.microStepLabel).toBeTruthy();
      assertZeroVagueness(newNegA1, 'iso->neg swap A1');

      // Manual override in cervical_safe clears swappedForCervical and re-doses to target
      const safeSwapped = compileSingleDay(
        makeProfile({ primaryGoal: 'hspu', intensityMode: 'cervical_safe' }),
        1,
        0,
        undefined,
        { w1_sa_a_A1: isoTarget }
      );
      const safeNewA1 = safeSwapped.prescriptions.find((r) => r.blockLabel === 'A1')!;
      expect(safeNewA1.exerciseId).toBe(isoTarget);
      expect(safeNewA1.isIsometric).toBe(true);
      expect(safeNewA1.tempoOrHold).toBe(EXERCISE_DB[isoTarget].defaultTempoOrHold);
      assertZeroVagueness(safeNewA1, 'cervical_safe override A1');
    });
  });
});

