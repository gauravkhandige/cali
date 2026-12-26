import { describe, expect, it } from 'vitest';
import {
  DEFAULT_ATHLETE_PROFILE,
  DEFAULT_GTG_ITEMS,
  FOOTBALL_TEMPLATES,
  PM_PHYSIO_CHECKLIST,
  WARMUP_PRIME,
} from '../../data/defaults';
import { EXERCISE_DB } from '../../data/exerciseDb';
import { SKILL_LADDERS, SKILL_LADDER_ORDER } from '../../data/skillLadders';
import { compileProgram } from '../programCompiler';
import type {
  AthleteProfile,
  DayIndex,
  DiagramFrame,
  ExerciseDef,
  IntensityMode,
  Point,
  PrimaryGoalId,
} from '../../types/training';

const ALL_GOALS: PrimaryGoalId[] = ['hspu', 'press_hs', 'front_lever', 'planche', 'muscle_up'];
const ALL_INTENSITY_MODES: IntensityMode[] = ['full', 'moderate', 'cervical_safe'];
const ALL_DAYS: DayIndex[] = [0, 1, 2, 3, 4, 5, 6];

const AIRBORNE_FRAME_ALLOWLIST = new Set(['fb_pogo_hops:0']);
const ROUND_EPS = 0.08;
const CONTACT_EPS = 1.0;
const PARALLETTE_Y = 92;

function dist(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function makeProfile(primaryGoal: PrimaryGoalId, intensityMode: IntensityMode): AthleteProfile {
  return {
    ...DEFAULT_ATHLETE_PROFILE,
    primaryGoal,
    intensityMode,
    goals: { ...DEFAULT_ATHLETE_PROFILE.goals },
    equipmentAvailable: [...DEFAULT_ATHLETE_PROFILE.equipmentAvailable],
    footballDays: [...DEFAULT_ATHLETE_PROFILE.footballDays],
    benchmarks: { ...DEFAULT_ATHLETE_PROFILE.benchmarks },
    evaluations: { ...DEFAULT_ATHLETE_PROFILE.evaluations },
  };
}

function isOnRectTop(p: Point, rect: { x: number; y: number; w: number; h: number }): boolean {
  return (
    Math.abs(p.y - rect.y) <= CONTACT_EPS &&
    p.x >= rect.x - 2 &&
    p.x <= rect.x + rect.w + 2
  );
}

function isOnSupportSurface(ex: ExerciseDef, p: Point): boolean {
  const groundY = ex.diagram.groundY;
  const props = ex.diagram.props;

  if (Math.abs(p.y - groundY) <= CONTACT_EPS) return true;
  if (props?.barY !== undefined && Math.abs(p.y - props.barY) <= CONTACT_EPS) return true;
  if (props?.parallettes) {
    if (Math.abs(p.y - PARALLETTE_Y) <= CONTACT_EPS) return true;
  }
  if (props?.box && isOnRectTop(p, props.box)) return true;
  if (props?.bench && isOnRectTop(p, props.bench)) return true;
  return false;
}

function frameHasContact(ex: ExerciseDef, frame: DiagramFrame): boolean {
  const j = frame.joints;
  const candidates: Point[] = [j.wrist, j.ankle, j.hip, j.knee];
  if (j.backWrist) candidates.push(j.backWrist);
  if (j.backAnkle) candidates.push(j.backAnkle);
  if (j.backHip) candidates.push(j.backHip);
  if (j.backKnee) candidates.push(j.backKnee);
  return candidates.some((pt) => isOnSupportSurface(ex, pt));
}

describe('referential and biomechanical integrity', () => {
  it('contains all 92 canonical exercises in EXERCISE_DB', () => {
    expect(Object.keys(EXERCISE_DB).length).toBe(92);
  });

  it('resolves 100% of exerciseId, restMobilityExerciseId, and cervicalSafeSwapId references', () => {
    const missing: string[] = [];
    const check = (id: string | undefined, source: string) => {
      if (!id) return;
      if (!EXERCISE_DB[id]) {
        missing.push(`${source} -> ${id}`);
      }
    };

    // All 5 primary goals × 3 intensity modes × 24 weeks × 7 days (warmup, prescriptions, cooldown)
    for (const goal of ALL_GOALS) {
      for (const mode of ALL_INTENSITY_MODES) {
        const program = compileProgram(makeProfile(goal, mode));
        for (const week of program.weeks) {
          for (const dayIndex of ALL_DAYS) {
            const day = week.days[dayIndex];
            const sections = [
              { name: 'warmup', items: day.warmup ?? [] },
              { name: 'prescriptions', items: day.prescriptions },
              { name: 'cooldown', items: day.cooldown ?? [] },
            ];
            for (const sec of sections) {
              for (const rx of sec.items) {
                const ctx = `${goal}/${mode}/w${week.weekNumber}/d${dayIndex}/${sec.name}/${rx.id}`;
                check(rx.exerciseId, `${ctx}.exerciseId`);
                check(rx.restMobilityExerciseId, `${ctx}.restMobilityExerciseId`);
              }
            }
          }
        }
      }
    }

    // Defaults
    for (const item of DEFAULT_GTG_ITEMS) {
      check(item.exerciseId, `DEFAULT_GTG_ITEMS.${item.id}`);
    }
    for (const item of WARMUP_PRIME) {
      check(item.exerciseId, `WARMUP_PRIME.${item.id}`);
      check(item.restMobilityExerciseId, `WARMUP_PRIME.${item.id}.restMob`);
    }
    for (const item of PM_PHYSIO_CHECKLIST) {
      check(item.exerciseId, `PM_PHYSIO_CHECKLIST.${item.id}`);
      check(item.restMobilityExerciseId, `PM_PHYSIO_CHECKLIST.${item.id}.restMob`);
    }
    for (const tpl of FOOTBALL_TEMPLATES) {
      for (const item of tpl.warmup ?? []) {
        check(item.exerciseId, `FOOTBALL_TEMPLATES.${tpl.id}.warmup.${item.id}`);
        check(item.restMobilityExerciseId, `FOOTBALL_TEMPLATES.${tpl.id}.warmup.${item.id}.restMob`);
      }
      for (const item of tpl.prescriptions) {
        check(item.exerciseId, `FOOTBALL_TEMPLATES.${tpl.id}.${item.id}`);
        check(item.restMobilityExerciseId, `FOOTBALL_TEMPLATES.${tpl.id}.${item.id}.restMob`);
      }
    }

    // All 7 skill ladders × rungs 0–7
    expect(SKILL_LADDER_ORDER).toHaveLength(7);
    for (const skillId of SKILL_LADDER_ORDER) {
      const ladder = SKILL_LADDERS[skillId];
      expect(ladder.rungs).toHaveLength(8);
      for (let r = 0; r <= 7; r++) {
        const rung = ladder.rungs[r];
        expect(rung.rung).toBe(r);
        check(rung.exerciseId, `SKILL_LADDERS.${skillId}[${r}]`);
      }
    }

    // Every cervicalSafeSwapId in EXERCISE_DB
    for (const [id, ex] of Object.entries(EXERCISE_DB)) {
      check(ex.cervicalSafeSwapId, `EXERCISE_DB.${id}.cervicalSafeSwapId`);
    }

    expect(missing).toEqual([]);
  });

  it('validates diagram bounds, frames, metadata, segment lengths, and surface contact for all 92 exercises', () => {
    const violations: string[] = [];

    for (const [id, ex] of Object.entries(EXERCISE_DB)) {
      if (ex.id !== id) violations.push(`${id}: key mismatch (${ex.id})`);
      if (!ex.name.trim()) violations.push(`${id}: empty name`);
      if (!ex.shortName.trim()) violations.push(`${id}: empty shortName`);
      if (!ex.defaultCue.trim()) violations.push(`${id}: empty defaultCue`);
      if (!ex.youtubeQuery.trim()) violations.push(`${id}: empty youtubeQuery`);
      if (ex.setupCues.length === 0 || ex.setupCues.some((c) => !c.trim())) {
        violations.push(`${id}: empty setupCues`);
      }
      if (ex.executionCues.length === 0 || ex.executionCues.some((c) => !c.trim())) {
        violations.push(`${id}: empty executionCues`);
      }
      if (ex.formCues.length === 0 || ex.formCues.some((c) => !c.trim())) {
        violations.push(`${id}: empty formCues`);
      }

      if (ex.diagram.groundY !== 102) {
        violations.push(`${id}: groundY=${ex.diagram.groundY} (expected 102)`);
      }
      if (ex.diagram.frames.length !== 2) {
        violations.push(`${id}: frames.length=${ex.diagram.frames.length} (expected 2)`);
      }

      for (let fi = 0; fi < ex.diagram.frames.length; fi++) {
        const frame = ex.diagram.frames[fi];
        const j = frame.joints;
        const tag = `${id}[f${fi}]`;

        // All joints (including optional back* joints) finite and inside safe viewport [8..152] x [8..112]
        for (const [jointName, pt] of Object.entries(j)) {
          if (!pt) continue;
          if (!Number.isFinite(pt.x) || !Number.isFinite(pt.y)) {
            violations.push(`${tag}.${jointName}: non-finite (${pt.x}, ${pt.y})`);
            continue;
          }
          if (pt.x < 8 || pt.x > 152 || pt.y < 8 || pt.y > 112) {
            violations.push(`${tag}.${jointName}: out of safe bounds (${pt.x}, ${pt.y})`);
          }
        }

        // Segment length tolerances (AGENTS.md)
        const checkLen = (name: string, a: Point, b: Point, min: number, max: number) => {
          const d = dist(a, b);
          if (d < min - ROUND_EPS || d > max + ROUND_EPS) {
            violations.push(`${tag}.${name}: len=${d.toFixed(2)} outside [${min}, ${max}]`);
          }
        };

        checkLen('torso', j.shoulder, j.hip, 28, 32);
        checkLen('upperArm', j.shoulder, j.elbow, 16, 18);
        checkLen('forearm', j.elbow, j.wrist, 15, 17);
        checkLen('thigh', j.hip, j.knee, 19, 22);
        checkLen('shin', j.knee, j.ankle, 18, 21);
        checkLen('neck', j.shoulder, j.neck, 4, 6);
        checkLen('head', j.neck, j.head, 5, 7);

        if (j.backElbow) {
          checkLen('backUpperArm', j.backShoulder ?? j.shoulder, j.backElbow, 16, 18);
          if (j.backWrist) {
            checkLen('backForearm', j.backElbow, j.backWrist, 15, 17);
          }
        }
        if (j.backKnee) {
          checkLen('backThigh', j.backHip ?? j.hip, j.backKnee, 19, 22);
          if (j.backAnkle) {
            checkLen('backShin', j.backKnee, j.backAnkle, 18, 21);
          }
        }

        // Physical contact check against support surfaces
        if (!AIRBORNE_FRAME_ALLOWLIST.has(`${id}:${fi}`) && !frameHasContact(ex, frame)) {
          violations.push(
            `${tag}: no limb contact on ground/bar/parallettes/box/bench/wall (wrist=${j.wrist.x},${j.wrist.y}; ankle=${j.ankle.x},${j.ankle.y})`
          );
        }
      }
    }

    expect(violations).toEqual([]);
  });
});
