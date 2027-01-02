import { describe, expect, it } from 'vitest';
import { DEFAULT_GTG_ITEMS, createDefaultState } from '../../data/defaults';
import { EXERCISE_DB } from '../../data/exerciseDb';
import { isStraddleExerciseId } from '../../data/skillLadders';
import { recommendSkillPriority } from '../analytics';
import { applyFormFault, FORM_FAULT_OPTIONS } from '../coachIntelligence';
import { compileProgram, compileSingleDay } from '../programCompiler';
import { getSmartGtgRotation, isSupinatedTorqueUnlocked } from '../sessionCoach';
import { importStateJson } from '../../utils/storage';
import type { AthleteProfile, DayIndex, IntensityMode, PrimaryGoalId } from '../../types/training';

const ALL_GOALS: PrimaryGoalId[] = ['hspu', 'press_hs', 'front_lever', 'planche', 'muscle_up'];
const ALL_MODES: IntensityMode[] = ['full', 'moderate', 'cervical_safe'];
const ALL_DAYS: DayIndex[] = [0, 1, 2, 3, 4, 5, 6];

function makeProfile(overrides: Partial<AthleteProfile> = {}): AthleteProfile {
  const base = createDefaultState('2027-01-01').profile;
  return {
    ...base,
    ...overrides,
    goals: { ...base.goals, ...(overrides.goals ?? {}) },
    benchmarks: { ...base.benchmarks, ...(overrides.benchmarks ?? {}) },
    evaluations: { ...base.evaluations, ...(overrides.evaluations ?? {}) },
    equipmentAvailable: [...(overrides.equipmentAvailable ?? base.equipmentAvailable)],
    footballDays: [...(overrides.footballDays ?? base.footballDays)],
  };
}

describe('Elite Statics Intelligence Upgrade', () => {
  it('emits zero straddle exercises across all 24 weeks, 5 goals, and 3 modes when closedLegMode is true (default)', () => {
    for (const goal of ALL_GOALS) {
      for (const mode of ALL_MODES) {
        const prog = compileProgram(makeProfile({ primaryGoal: goal, intensityMode: mode }));
        for (const week of prog.weeks) {
          for (const d of ALL_DAYS) {
            const day = week.days[d];
            const items = [
              ...(day.warmup ?? []),
              ...day.prescriptions,
              ...(day.cooldown ?? []),
            ];
            const ids = day.prescriptions.map((r) => r.exerciseId);
            expect(new Set(ids).size, `duplicate in ${goal}/${mode}/w${week.weekNumber}/d${d}`).toBe(ids.length);

            for (const rx of items) {
              expect(
                isStraddleExerciseId(rx.exerciseId),
                `straddle leak ${rx.exerciseId} in ${goal}/${mode}/w${week.weekNumber}/d${d}`
              ).toBe(false);
              if (rx.restMobilityExerciseId) {
                expect(
                  isStraddleExerciseId(rx.restMobilityExerciseId),
                  `straddle mob leak ${rx.restMobilityExerciseId} in ${goal}/${mode}/w${week.weekNumber}/d${d}`
                ).toBe(false);
              }
            }
          }
        }
      }
    }
  });

  it('restores straddle progressions cleanly when closedLegMode is false', () => {
    const pressStandard = compileProgram(
      makeProfile({ primaryGoal: 'press_hs', closedLegMode: false })
    );
    const ids = pressStandard.weeks[0].days[0].prescriptions.map((r) => r.exerciseId);
    expect(ids).toContain('press_ctw_straddle_neg');

    const flStandard = compileProgram(
      makeProfile({
        primaryGoal: 'front_lever',
        closedLegMode: false,
        evaluations: {
          front_lever: {
            skillId: 'front_lever',
            currentRung: 5,
            maxHoldSec: 8,
            evaluatedAt: '2026-01-01',
          },
        },
      })
    );
    expect(flStandard.weeks[0].days[0].prescriptions[0].exerciseId).toBe('fl_straddle');
  });

  it('auto-injects W2–W3 dropset combos when maxHoldSec < 6 or bridging, while keeping W1 single holds and W4 deload', () => {
    const shortHoldPlanche = makeProfile({
      primaryGoal: 'planche',
      evaluations: {
        planche: {
          skillId: 'planche',
          currentRung: 2,
          maxHoldSec: 4,
          evaluatedAt: '2026-01-01',
        },
      },
    });

    const w1 = compileSingleDay(shortHoldPlanche, 1, 0).prescriptions.find((r) => r.blockLabel === 'A1')!;
    const w2 = compileSingleDay(shortHoldPlanche, 2, 0).prescriptions.find((r) => r.blockLabel === 'A1')!;
    const w3 = compileSingleDay(shortHoldPlanche, 3, 0).prescriptions.find((r) => r.blockLabel === 'A1')!;
    const w4 = compileSingleDay(shortHoldPlanche, 4, 0).prescriptions.find((r) => r.blockLabel === 'A1')!;

    expect(w1.comboBreakdown).toBeUndefined();
    expect(w2.sets).toBe(3);
    expect(w2.setsReps).toContain('Combo');
    expect(w2.comboBreakdown?.length).toBeGreaterThanOrEqual(2);
    expect(w2.restCue).toBe('Rest 3–4m');
    expect(w3.setsReps).toContain('Combo');
    expect(w3.comboBreakdown?.length).toBeGreaterThanOrEqual(2);
    expect(w4.comboBreakdown).toBeUndefined();

    // Hybrid grip defaults
    expect(w1.gripCue).toBe('Neutral parallettes');
    const flDay = compileSingleDay(makeProfile({ primaryGoal: 'front_lever' }), 1, 0);
    expect(flDay.prescriptions.find((r) => r.blockLabel === 'A1')?.gripCue).toBe(
      'Pronated / slight false grip'
    );
  });

  it('enforces Tendon Readiness Gate for Hefesto / supinated high-torque prep', () => {
    expect(
      isSupinatedTorqueUnlocked(
        { back_lever: { skillId: 'back_lever', currentRung: 3, evaluatedAt: '2026-01-01' } },
        'fresh'
      )
    ).toBe(false);
    expect(
      isSupinatedTorqueUnlocked(
        { back_lever: { skillId: 'back_lever', currentRung: 5, evaluatedAt: '2026-01-01' } },
        'tendons_tender'
      )
    ).toBe(false);
    expect(
      isSupinatedTorqueUnlocked(
        { back_lever: { skillId: 'back_lever', currentRung: 5, evaluatedAt: '2026-01-01' } },
        'fresh'
      )
    ).toBe(true);
  });

  it('rotates Smart GtG by day type (pauses Tuck Planche on SA days with Include Anyway override)', () => {
    const hsItem = DEFAULT_GTG_ITEMS.find((i) => i.skillId === 'handstand')!;
    const plItem = DEFAULT_GTG_ITEMS.find((i) => i.skillId === 'planche')!;
    const muItem = DEFAULT_GTG_ITEMS.find((i) => i.skillId === 'muscle_up')!;

    // SA day pauses Planche, keeps HS & high pulls active
    expect(getSmartGtgRotation(hsItem, 'sa_a', false).paused).toBe(false);
    expect(getSmartGtgRotation(muItem, 'sa_a', false).paused).toBe(false);
    const saPl = getSmartGtgRotation(plItem, 'sa_a', false);
    expect(saPl.paused).toBe(true);
    expect(saPl.effectiveSets).toBe(0);
    expect(saPl.reason).toContain('48h tendon guard');

    // Include Anyway override restores Planche safely
    const saPlOverride = getSmartGtgRotation(plItem, 'sa_a', false, false, true);
    expect(saPlOverride.paused).toBe(false);
    expect(saPlOverride.effectiveSets).toBeGreaterThan(0);

    // BA & Rest days keep Planche active
    expect(getSmartGtgRotation(plItem, 'ba_a', false).paused).toBe(false);
    expect(getSmartGtgRotation(plItem, 'rest', false).paused).toBe(false);
  });

  it('persists single-cue Form Fixer via storage migration; wrists_tendons leaves Soft Score untouched', () => {
    const base = createDefaultState('2027-01-01');
    const preSoft = base.skillStrength?.planche?.softScore;

    const wristRes = applyFormFault(base, 'planche', 'wrists_tendons', {
      timestampMs: 1000,
      dateKey: '2027-01-01',
    });
    expect(wristRes.nextState.activeFormCue?.planche?.fault).toBe('wrists_tendons');
    expect(wristRes.nextState.activeFormCue?.planche?.cue).toBe(FORM_FAULT_OPTIONS.wrists_tendons.cue);
    expect(wristRes.nextState.skillStrength?.planche?.tissueProtected).toBe(true);
    expect(wristRes.nextState.skillStrength?.planche?.softScore).toBe(
      preSoft ?? wristRes.nextState.skillStrength?.planche?.hardScore
    );

    const elbowRes = applyFormFault(wristRes.nextState, 'planche', 'elbows_bent', {
      timestampMs: 2000,
      dateKey: '2027-01-01',
    });
    expect(elbowRes.nextState.activeFormCue?.planche?.fault).toBe('elbows_bent');
    expect(elbowRes.nextState.skillStrength?.planche?.softScore).toBeLessThan(
      elbowRes.nextState.skillStrength?.planche?.hardScore ?? 100
    );

    // Storage round-trip preserves activeFormCue, closedLegMode, and gtgIncludeOverrideKeys
    const exported = JSON.stringify({
      ...elbowRes.nextState,
      gtgIncludeOverrideKeys: ['2027-01-01:gtg_pl_tuck', 'bad-key'],
    });
    const parsed = importStateJson(exported);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.state.profile.closedLegMode).toBe(true);
      expect(parsed.state.activeFormCue?.planche?.fault).toBe('elbows_bent');
      expect(parsed.state.gtgIncludeOverrideKeys).toEqual(['2027-01-01:gtg_pl_tuck']);
    }
  });

  it('keeps OG2 Tier 3 HSPU + Pike Press prioritized and all 5 new closed-leg exercises defined', () => {
    const rec = recommendSkillPriority(makeProfile());
    expect(rec.recommendedPrimary).toBe('press_hs');
    expect(rec.recommendedSecondary).toBe('hspu');
    expect(rec.headline).toContain('Tier 3');

    for (const id of [
      'press_tuck_press',
      'press_box_pike_press',
      'pl_band_full',
      'bl_half_lay',
      'bl_band_full',
    ]) {
      expect(EXERCISE_DB[id]).toBeDefined();
    }
  });
});
