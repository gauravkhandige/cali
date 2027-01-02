import { EXERCISE_DB } from '../data/exerciseDb';
import { SKILL_LADDER_ORDER, SKILL_LADDERS, getLadderRung } from '../data/skillLadders';
import type {
  AthleteBenchmarks,
  AthleteProfile,
  BandLevel,
  CoachMode,
  CoachPlan,
  GtGSkillItem,
  MicroStepDosing,
  PersistedState,
  PrimaryGoalId,
  SkillId,
  SkillStrengthState,
  StepRailResult,
  StrengthConfidence,
  StrengthSignal,
  StrengthSignalType,
} from '../types/training';
import { getLocalDateKey } from '../utils/dateUtils';
import { graduateSkill } from './analytics';
import {
  formatMicroStepKey,
  getActiveBottleneck,
  getActiveMicroStep,
  getBottleneckOption,
} from './bottleneckEngine';
import { calculatePrilepin, evaluateReadiness } from './prilepin';

const MAX_RECENT_SIGNALS = 6;
const RUNG_BAND_WIDTH = 12.5;
const WITHIN_RUNG_SPAN = 12;

const PRIMARY_GOAL_SET = new Set<PrimaryGoalId>([
  'hspu',
  'press_hs',
  'front_lever',
  'planche',
  'muscle_up',
]);

const BAND_SCORE_OFFSET: Record<BandLevel, number> = {
  heavy: -4,
  medium: -2,
  light: -1,
  none: 0,
};

const SIGNAL_DELTAS: Record<Exclude<StrengthSignalType, 'seam_cross_up'>, number> = {
  micro_step_down: -6,
  easier_rung: -6,
  form_broke: -6,
  seam_cross_down: -10,
  band_increase: -4,
  band_decrease: 4,
  clean_session: 2,
  sets_complete: 2,
  micro_step_up: 6,
  easy: 6,
  harder_rung: 6,
  tissue_tight: 0,
};

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function isPrimaryGoalId(skillId: SkillId): skillId is PrimaryGoalId {
  return PRIMARY_GOAL_SET.has(skillId as PrimaryGoalId);
}

function deriveConfidence(signalCount: number): StrengthConfidence {
  if (signalCount >= 5) return 'high';
  if (signalCount >= 2) return 'medium';
  return 'low';
}

function computeBenchmarkSupportBonus(
  skillId: SkillId,
  benchmarks: AthleteBenchmarks
): number {
  const ratio = (val: number | undefined, ref: number): number =>
    typeof val === 'number' && Number.isFinite(val) && val > 0
      ? clamp(val / ref, 0, 1)
      : 0;

  let avg = 0;
  switch (skillId) {
    case 'hspu':
      avg =
        (ratio(benchmarks.pikePushUpReps, 10) +
          ratio(benchmarks.wallHandstandSec, 40) +
          ratio(benchmarks.maxDips, 15)) /
        3;
      break;
    case 'press_hs':
      avg =
        (ratio(benchmarks.wallHandstandSec, 40) +
          ratio(benchmarks.lSitHoldSec, 20) +
          ratio(benchmarks.freestandingHandstandSec, 20)) /
        3;
      break;
    case 'front_lever':
      avg =
        (ratio(benchmarks.maxPullUps, 12) +
          ratio(benchmarks.hollowBodyHoldSec, 45) +
          ratio(benchmarks.deadHangSec, 60)) /
        3;
      break;
    case 'planche':
      avg =
        (ratio(benchmarks.maxPushUps, 25) +
          ratio(benchmarks.maxDips, 15) +
          ratio(benchmarks.hollowBodyHoldSec, 45)) /
        3;
      break;
    case 'back_lever':
      avg =
        (ratio(benchmarks.germanHangSec, 30) +
          ratio(benchmarks.skinTheCatReps, 5) +
          ratio(benchmarks.maxPullUps, 10)) /
        3;
      break;
    case 'handstand':
      avg =
        (ratio(benchmarks.wallHandstandSec, 45) +
          ratio(benchmarks.freestandingHandstandSec, 20) +
          ratio(benchmarks.hsCatchRatePct, 80)) /
        3;
      break;
    case 'muscle_up':
      avg =
        (ratio(benchmarks.maxPullUps, 12) +
          ratio(benchmarks.maxDips, 15) +
          ratio(benchmarks.weightedPullUpKg, 20)) /
        3;
      break;
  }

  return clamp(avg * 2.5, 0, 2.5);
}

function resolveCurrentStepCeiling(
  rung: number,
  stepIndex: number,
  totalSteps: number
): number {
  const safeTotal = Math.max(1, totalSteps);
  const safeStep = clamp(Math.round(stepIndex), 0, safeTotal - 1);
  return clamp(
    Math.round(rung * RUNG_BAND_WIDTH + ((safeStep + 1) / safeTotal) * WITHIN_RUNG_SPAN),
    1,
    100
  );
}

function resolveMicroStepIndexNumber(
  skillId: SkillId,
  rung: number,
  microStepIndex?: number | Partial<Record<string, number>>
): number {
  if (typeof microStepIndex === 'number' && Number.isFinite(microStepIndex)) {
    return Math.max(0, Math.round(microStepIndex));
  }
  if (microStepIndex && typeof microStepIndex === 'object') {
    const raw = microStepIndex[formatMicroStepKey(skillId, rung)];
    if (typeof raw === 'number' && Number.isFinite(raw)) {
      return Math.max(0, Math.round(raw));
    }
  }
  return 0;
}

/**
 * Computes a deterministic 0–100 Hard Strength anchor score from the athlete's
 * ladder rung, active micro-step index, logged maxHoldSec/maxReps vs. rung target
 * (via `evaluateReadiness` in `prilepin.ts`), band assistance, and supporting benchmarks.
 */
export function computeHardScore(
  profile: AthleteProfile,
  skillId: SkillId,
  microStepIndex?: number | Partial<Record<string, number>>,
  bandLevels?: Partial<Record<SkillId, BandLevel>>
): number {
  const ladder = SKILL_LADDERS[skillId];
  const maxRung = ladder ? Math.max(0, ladder.rungs.length - 1) : 7;
  const evaluation = profile.evaluations[skillId];
  const currentRung = clamp(Math.round(evaluation?.currentRung ?? 0), 0, maxRung);
  const rungData = getLadderRung(skillId, currentRung);
  const totalSteps = Math.max(1, rungData?.microSteps.length ?? 1);
  const stepIdx = clamp(
    resolveMicroStepIndexNumber(skillId, currentRung, microStepIndex),
    0,
    totalSteps - 1
  );

  const rungBase = currentRung * RUNG_BAND_WIDTH;
  const stepFrac = totalSteps > 1 ? stepIdx / (totalSteps - 1) : 0;
  const readiness = evaluateReadiness(
    skillId,
    currentRung,
    evaluation?.maxHoldSec,
    evaluation?.maxReps,
    profile.benchmarks
  );
  const readinessFrac = clamp(readiness.progressPct / 100, 0, 1);

  const withinRung = (0.5 * stepFrac + 0.5 * readinessFrac) * WITHIN_RUNG_SPAN;
  const effectiveBand: BandLevel =
    bandLevels?.[skillId] ?? evaluation?.bandLevel ?? 'none';
  const bandOffset = BAND_SCORE_OFFSET[effectiveBand] ?? 0;
  const supportBonus = computeBenchmarkSupportBonus(skillId, profile.benchmarks);

  return clamp(Math.round(rungBase + withinRung + bandOffset + supportBonus), 0, 100);
}

/**
 * Returns a normalized SkillStrengthState for `skillId`, always anchoring `hardScore`
 * to current profile state and initializing `softScore = hardScore`, `confidence: 'low'`,
 * and empty `recentSignals` when not yet tracked.
 */
export function getSkillStrengthState(
  state: PersistedState,
  skillId: SkillId
): SkillStrengthState {
  const evaluation = state.profile.evaluations[skillId];
  const currentRung = clamp(Math.round(evaluation?.currentRung ?? 0), 0, 7);
  const activeStep = getActiveMicroStep(state, skillId, currentRung);
  const hardScore = computeHardScore(
    state.profile,
    skillId,
    activeStep.index,
    state.bandLevels
  );

  const existing = state.skillStrength?.[skillId];
  if (!existing) {
    return {
      skillId,
      hardScore,
      softScore: hardScore,
      confidence: 'low',
      recentSignals: [],
      tissueProtected: false,
      updatedAtMs: 0,
    };
  }

  const recentSignals = existing.recentSignals.slice(-MAX_RECENT_SIGNALS);
  const softScore = Number.isFinite(existing.softScore)
    ? clamp(Math.round(existing.softScore), 0, 100)
    : hardScore;

  return {
    skillId,
    hardScore,
    softScore,
    confidence: deriveConfidence(recentSignals.length),
    recentSignals,
    tissueProtected: Boolean(existing.tissueProtected),
    updatedAtMs:
      typeof existing.updatedAtMs === 'number' && Number.isFinite(existing.updatedAtMs)
        ? existing.updatedAtMs
        : 0,
  };
}

/**
 * Records a behavioral strength signal against `skillId`, updating bounded `softScore`
 * [0, 100], capping `recentSignals` to the last 6 entries, and updating confidence.
 * `'tissue_tight'` flags joint protection without penalizing strength estimates.
 */
export function recordStrengthSignal(
  state: PersistedState,
  skillId: SkillId,
  signalType: StrengthSignalType,
  options?: {
    timestampMs?: number;
    dateKey?: string;
    note?: string;
  }
): PersistedState {
  const prev = getSkillStrengthState(state, skillId);
  const timestampMs =
    typeof options?.timestampMs === 'number' && Number.isFinite(options.timestampMs)
      ? options.timestampMs
      : Date.now();

  let nextSoft: number;
  let delta: number;
  if (signalType === 'seam_cross_up') {
    const candidate = clamp(Math.max(prev.softScore + 2, prev.hardScore - 2), 0, 100);
    nextSoft = Math.round(candidate);
    delta = nextSoft - prev.softScore;
  } else {
    const rawDelta = SIGNAL_DELTAS[signalType];
    nextSoft = clamp(Math.round(prev.softScore + rawDelta), 0, 100);
    delta = rawDelta;
  }

  const signal: StrengthSignal = {
    type: signalType,
    delta,
    timestampMs,
    ...(options?.dateKey ? { dateKey: options.dateKey } : {}),
    ...(options?.note ? { note: options.note } : {}),
  };

  const recentSignals = [...prev.recentSignals, signal].slice(-MAX_RECENT_SIGNALS);
  const tissueProtected =
    signalType === 'tissue_tight'
      ? true
      : signalType === 'clean_session' ||
          signalType === 'easy' ||
          signalType === 'micro_step_up' ||
          signalType === 'harder_rung'
        ? false
        : Boolean(prev.tissueProtected);

  const nextEntry: SkillStrengthState = {
    skillId,
    hardScore: prev.hardScore,
    softScore: nextSoft,
    confidence: deriveConfidence(recentSignals.length),
    recentSignals,
    tissueProtected,
    updatedAtMs: timestampMs,
  };

  return {
    ...state,
    skillStrength: {
      ...(state.skillStrength ?? {}),
      [skillId]: nextEntry,
    },
    updatedAt: new Date(timestampMs).toISOString(),
  };
}

function recalibrateGtgItemsForRung(
  items: GtGSkillItem[],
  skillId: SkillId,
  rung: number,
  maxHoldSec?: number,
  maxReps?: number
): GtGSkillItem[] {
  const rungData = getLadderRung(skillId, rung);
  if (!rungData) return items;

  return items.map((item) => {
    if (item.skillId !== skillId) return item;
    const baseMax = rungData.isIsometric
      ? maxHoldSec ?? Math.max(6, Math.round((rungData.targetHoldSec ?? 12) * 0.65))
      : maxReps ?? Math.max(1, Math.round((rungData.targetReps ?? 4) * 0.7));
    const dosed = calculatePrilepin(baseMax, rungData.isIsometric, 'grease_the_groove');
    const keepKickupHold = rungData.exerciseId === 'hs_kickup_drill';
    return {
      ...item,
      exerciseId: rungData.exerciseId,
      label: rungData.label,
      isIsometric: rungData.isIsometric,
      targetHoldSec: rungData.isIsometric
        ? dosed.perSetTarget
        : keepKickupHold
          ? item.targetHoldSec ?? 5
          : undefined,
      targetReps: rungData.isIsometric ? undefined : dosed.perSetTarget,
      cue: rungData.isIsometric
        ? `${dosed.perSetTarget}s sub-max holds (RPE ≤ 6), crisp form.`
        : keepKickupHold
          ? `${dosed.perSetTarget} fresh kick-up${dosed.perSetTarget > 1 ? 's' : ''} aiming ~${item.targetHoldSec ?? 5}s quiet catch.`
          : `${dosed.perSetTarget} crisp rep(s) (RPE ≤ 6), stop fresh.`,
    };
  });
}

function stripOverridesForSkill(
  overrides: Record<string, string> | undefined,
  skillId: SkillId
): Record<string, string> {
  const next: Record<string, string> = {};
  for (const [key, exId] of Object.entries(overrides ?? {})) {
    if (EXERCISE_DB[exId]?.skillId !== skillId) {
      next[key] = exId;
    }
  }
  return next;
}

/**
 * Continuous cross-rung micro-step rail moving across `(rung, microStepIdx)`.
 * - Stepping `-1` at step 0 crosses down to `(rung - 1, lastStepIdx)`, clearing obsolete
 *   overrides for `skillId` (without marking phase gates met) and recording `'seam_cross_down'`.
 * - Stepping `+1` at the last step crosses up to `(rung + 1, 0)` using `graduateSkill`
 *   semantics (preserving benchmarks, scaling phantom maxes, clearing obsolete overrides)
 *   and records `'seam_cross_up'`.
 */
export function stepSkillRail(
  state: PersistedState,
  skillId: SkillId,
  direction: -1 | 1,
  options?: {
    timestampMs?: number;
    dateKey?: string;
  }
): StepRailResult {
  const ladder = SKILL_LADDERS[skillId];
  const maxRung = ladder ? Math.max(0, ladder.rungs.length - 1) : 7;
  const currentEval = state.profile.evaluations[skillId];
  const prevRung = clamp(Math.round(currentEval?.currentRung ?? 0), 0, maxRung);
  const prevRungData = getLadderRung(skillId, prevRung);
  const prevExerciseId = prevRungData?.exerciseId ?? '';
  const activeStep = getActiveMicroStep(state, skillId, prevRung);
  const prevStepIndex = activeStep.index;
  const lastStepIdx = Math.max(0, activeStep.total - 1);
  // Anchor untracked skills from pre-step hardScore so the first step applies only the signal delta.
  const seededStrength: PersistedState['skillStrength'] = state.skillStrength?.[skillId]
    ? state.skillStrength
    : {
        ...(state.skillStrength ?? {}),
        [skillId]: getSkillStrengthState(state, skillId),
      };

  if (direction === -1) {
    if (prevStepIndex > 0) {
      const nextStepIndex = prevStepIndex - 1;
      const nextLabel = activeStep.steps[nextStepIndex] ?? activeStep.label;
      const steppedState: PersistedState = {
        ...state,
        microStepIndex: {
          ...(state.microStepIndex ?? {}),
          [formatMicroStepKey(skillId, prevRung)]: nextStepIndex,
        },
        skillStrength: seededStrength,
      };
      const nextState = recordStrengthSignal(steppedState, skillId, 'micro_step_down', {
        timestampMs: options?.timestampMs,
        dateKey: options?.dateKey,
        note: `Step ${nextStepIndex + 1}/${activeStep.total}`,
      });
      return {
        changed: true,
        skillId,
        direction,
        prevRung,
        nextRung: prevRung,
        prevStepIndex,
        nextStepIndex,
        prevExerciseId,
        nextExerciseId: prevExerciseId,
        crossedRung: false,
        nextState,
        summary: `Step ${nextStepIndex + 1}/${activeStep.total} · ${nextLabel}`,
      };
    }

    if (prevRung === 0) {
      return {
        changed: false,
        skillId,
        direction,
        prevRung,
        nextRung: prevRung,
        prevStepIndex,
        nextStepIndex: prevStepIndex,
        prevExerciseId,
        nextExerciseId: prevExerciseId,
        crossedRung: false,
        nextState: state,
        summary: 'Already at easiest step',
        reason: 'Already at the first step of the foundational rung.',
      };
    }

    const nextRung = prevRung - 1;
    const nextRungData = getLadderRung(skillId, nextRung);
    const nextExerciseId = nextRungData?.exerciseId ?? prevExerciseId;
    const nextTotal = Math.max(1, nextRungData?.microSteps.length ?? 1);
    const nextStepIndex = nextTotal - 1;
    const todayKey = options?.dateKey ?? getLocalDateKey();
    const nowIso = new Date(
      typeof options?.timestampMs === 'number' && Number.isFinite(options.timestampMs)
        ? options.timestampMs
        : Date.now()
    ).toISOString();

    const nextEval = {
      ...(currentEval ?? { skillId, currentRung: prevRung, evaluatedAt: todayKey }),
      skillId,
      currentRung: nextRung,
      readyToGraduate: false,
      evaluatedAt: todayKey,
    };

    const downState: PersistedState = {
      ...state,
      profile: {
        ...state.profile,
        evaluations: {
          ...state.profile.evaluations,
          [skillId]: nextEval,
        },
        updatedAt: nowIso,
      },
      gtgItems: recalibrateGtgItemsForRung(
        state.gtgItems,
        skillId,
        nextRung,
        nextEval.maxHoldSec,
        nextEval.maxReps
      ),
      exerciseOverrides: stripOverridesForSkill(state.exerciseOverrides, skillId),
      slotOverrides: stripOverridesForSkill(state.slotOverrides, skillId),
      microStepIndex: {
        ...(state.microStepIndex ?? {}),
        [formatMicroStepKey(skillId, nextRung)]: nextStepIndex,
      },
      skillStrength: seededStrength,
      updatedAt: nowIso,
    };

    const nextState = recordStrengthSignal(downState, skillId, 'seam_cross_down', {
      timestampMs: options?.timestampMs,
      dateKey: options?.dateKey,
      note: `R${prevRung} → R${nextRung} (Step ${nextStepIndex + 1}/${nextTotal})`,
    });

    return {
      changed: true,
      skillId,
      direction,
      prevRung,
      nextRung,
      prevStepIndex,
      nextStepIndex,
      prevExerciseId,
      nextExerciseId,
      crossedRung: true,
      nextState,
      summary: `Moved to ${nextRungData?.label ?? `R${nextRung}`} · Step ${nextStepIndex + 1}/${nextTotal}`,
    };
  }

  // direction === 1
  if (prevStepIndex < lastStepIdx) {
    const nextStepIndex = prevStepIndex + 1;
    const nextLabel = activeStep.steps[nextStepIndex] ?? activeStep.label;
    const steppedState: PersistedState = {
      ...state,
      microStepIndex: {
        ...(state.microStepIndex ?? {}),
        [formatMicroStepKey(skillId, prevRung)]: nextStepIndex,
      },
      skillStrength: seededStrength,
    };
    const nextState = recordStrengthSignal(steppedState, skillId, 'micro_step_up', {
      timestampMs: options?.timestampMs,
      dateKey: options?.dateKey,
      note: `Step ${nextStepIndex + 1}/${activeStep.total}`,
    });
    return {
      changed: true,
      skillId,
      direction,
      prevRung,
      nextRung: prevRung,
      prevStepIndex,
      nextStepIndex,
      prevExerciseId,
      nextExerciseId: prevExerciseId,
      crossedRung: false,
      nextState,
      summary: `Step ${nextStepIndex + 1}/${activeStep.total} · ${nextLabel}`,
    };
  }

  if (prevRung >= maxRung) {
    return {
      changed: false,
      skillId,
      direction,
      prevRung,
      nextRung: prevRung,
      prevStepIndex,
      nextStepIndex: prevStepIndex,
      prevExerciseId,
      nextExerciseId: prevExerciseId,
      crossedRung: false,
      nextState: state,
      summary: 'Already at peak rung',
      reason: 'Already at the top step of the highest ladder rung.',
    };
  }

  const nextRung = prevRung + 1;
  const nextRungData = getLadderRung(skillId, nextRung);
  const nextExerciseId = nextRungData?.exerciseId ?? prevExerciseId;
  const nextTotal = Math.max(1, nextRungData?.microSteps.length ?? 1);

  const graduated = graduateSkill(state, skillId, nextRung);
  const graduatedWithSeed: PersistedState = {
    ...graduated,
    ...(options?.dateKey
      ? {
          profile: {
            ...graduated.profile,
            evaluations: {
              ...graduated.profile.evaluations,
              [skillId]: {
                ...graduated.profile.evaluations[skillId]!,
                evaluatedAt: options.dateKey,
              },
            },
          },
        }
      : {}),
    skillStrength: seededStrength,
  };

  const nextState = recordStrengthSignal(graduatedWithSeed, skillId, 'seam_cross_up', {
    timestampMs: options?.timestampMs,
    dateKey: options?.dateKey,
    note: `R${prevRung} → R${nextRung} (Step 1/${nextTotal})`,
  });

  return {
    changed: true,
    skillId,
    direction,
    prevRung,
    nextRung,
    prevStepIndex,
    nextStepIndex: 0,
    prevExerciseId,
    nextExerciseId,
    crossedRung: true,
    nextState,
    summary: `Unlocked ${nextRungData?.label ?? `R${nextRung}`} · Step 1/${nextTotal}`,
  };
}

function detectBandHint(label: string): { bandHint?: BandLevel; bandLabel?: string } {
  if (/\b(no band|unassisted)\b/i.test(label)) {
    return { bandHint: 'none', bandLabel: 'No band' };
  }
  if (/\b(heavy|green\/purple|green[- ]band)\b/i.test(label)) {
    return { bandHint: 'heavy', bandLabel: 'Heavy Green band' };
  }
  if (/\b(micro band|light red|light[- ]band|red[- ]band|red band)\b/i.test(label)) {
    return { bandHint: 'light', bandLabel: 'Light Red band' };
  }
  if (/\b(medium|purple[- ]band|purple band|band assist|band-assisted)\b/i.test(label)) {
    return { bandHint: 'medium', bandLabel: 'Medium Purple band' };
  }
  return {};
}

function detectHeightCue(label: string): string | undefined {
  const patterns: RegExp[] = [
    /\b\d+\s*[- ]?pad stack(?:\s*\([^)]*\))?/i,
    /\b\d+\s*(?:thick mats?|firm pads?|thin mats?)(?:\s*\([^)]*\))?/i,
    /\bthin mat(?:\s*\([^)]*\))?/i,
    /\b(?:hip|knee)-height box(?:\s*\([^)]*\))?/i,
    /\blow step(?:\s*\([^)]*\))?/i,
    /\b(?:low )?plates(?:\/blocks)?(?:\s*\([^)]*\))?/i,
    /\b(?:low|mid-height) parallettes(?:\s*\([^)]*\))?/i,
    /\b(?:thick yoga-block|1-block hover)\b/i,
    /\bhands\s+\d+(?:[–-]\d+)?\s*cm\s+out\b/i,
    /\bfloor kiss\b/i,
  ];

  for (const re of patterns) {
    const match = label.match(re);
    if (match) {
      return match[0].trim();
    }
  }
  return undefined;
}

function detectTempoOverride(label: string): string | undefined {
  const tempoMatch = label.match(/@\s*(\d+-\d+-[\dX])/i);
  if (tempoMatch) {
    return tempoMatch[1];
  }
  const lowerMatch = label.match(
    /\b(\d+s)\s+(?:slow\s+|full\s+|eccentric\s+)?(?:lower|descent|negative)s?\b/i
  );
  if (lowerMatch) {
    return `${lowerMatch[1]} lower`;
  }
  const pauseMatch = label.match(/\b(\d+s)\s+(?:dead-stop|hover-kiss|bottom hover|pause)\b/i);
  if (pauseMatch) {
    return `${pauseMatch[1]} pause`;
  }
  return undefined;
}

/**
 * Parses a ladder rung's active micro-step into structured mechanical dosing dials
 * (band hint, box/pad height cue, lean cm, tempo/pause override, sets/reps label,
 * and automatic Cluster Hold format on Step 1–2 of hard straight-arm rungs when
 * `maxHoldSec < 8`).
 */
export function parseMicroStepDosing(
  skillId: SkillId,
  rung: number,
  stepIndex: number,
  maxHoldSec?: number
): MicroStepDosing {
  const ladder = SKILL_LADDERS[skillId];
  const maxRung = ladder ? Math.max(0, ladder.rungs.length - 1) : 7;
  const clampedRung = clamp(Math.round(rung), 0, maxRung);
  const rungData = getLadderRung(skillId, clampedRung);
  const steps = rungData?.microSteps ?? [];
  const safeStepIndex =
    steps.length > 0 ? clamp(Math.round(stepIndex), 0, steps.length - 1) : 0;
  const stepLabel = steps[safeStepIndex] ?? rungData?.label ?? `R${clampedRung} base step`;

  const { bandHint, bandLabel } = detectBandHint(stepLabel);
  const heightCue = detectHeightCue(stepLabel);
  const leanMatch = stepLabel.match(/\+(\d+)\s*cm\s*lean/i);
  const leanCmHint = leanMatch ? Number(leanMatch[1]) : undefined;
  let tempoOrHoldOverride = detectTempoOverride(stepLabel);

  const rxMatch = stepLabel.match(/(\d+)\s*[×x]\s*(\d+(?:[–-]\d+)?s?(?:\/(?:side|leg))?)/i);
  let setsOverride = rxMatch ? Number(rxMatch[1]) : undefined;
  let repsOrHoldLabel = rxMatch ? `${rxMatch[1]} × ${rxMatch[2]}` : undefined;

  const isHardStraightArm =
    ladder?.domain === 'sa' &&
    Boolean(rungData?.isIsometric) &&
    clampedRung >= 2;
  const hasLowHold =
    typeof maxHoldSec === 'number' &&
    Number.isFinite(maxHoldSec) &&
    maxHoldSec > 0 &&
    maxHoldSec < 8;

  if (isHardStraightArm && safeStepIndex <= 1 && hasLowHold) {
    const miniHold = maxHoldSec <= 4 ? 2 : 3;
    const clusterHoldFormat = `4 × (${miniHold}s + ${miniHold}s + ${miniHold}s) · 15s shake`;
    setsOverride = 4;
    repsOrHoldLabel = clusterHoldFormat;
    tempoOrHoldOverride = `${miniHold}s cluster holds · 15s shake`;
    return {
      skillId,
      rung: clampedRung,
      stepIndex: safeStepIndex,
      stepLabel,
      bandHint,
      bandLabel,
      heightCue,
      tempoOrHoldOverride,
      setsOverride,
      repsOrHoldLabel,
      clusterHoldFormat,
      isClusterHold: true,
      leanCmHint,
      notes: 'Cluster holds protect 0° elbow lock and scapular shape without grinding.',
    };
  }

  return {
    skillId,
    rung: clampedRung,
    stepIndex: safeStepIndex,
    stepLabel,
    bandHint,
    bandLabel,
    heightCue,
    tempoOrHoldOverride,
    setsOverride,
    repsOrHoldLabel,
    isClusterHold: false,
    leanCmHint,
  };
}

/**
 * Derives a concise, non-destructive CoachPlan by blending deterministic `hardScore`
 * and behavioral `softScore` (weighting `softScore` higher as confidence grows).
 * - `'bridge'` when `softScore <= hardScore - 8` or after a recent downward seam-cross
 * - `'ready_to_advance'` when `softScore >= currentStepCeiling` with >= 2 clean/easy signals
 * - `'build'` otherwise
 */
export function deriveCoachPlan(state: PersistedState, skillId: SkillId): CoachPlan {
  const ladder = SKILL_LADDERS[skillId];
  const maxRung = ladder ? Math.max(0, ladder.rungs.length - 1) : 7;
  const evaluation = state.profile.evaluations[skillId];
  const currentRung = clamp(Math.round(evaluation?.currentRung ?? 0), 0, maxRung);
  const activeStep = getActiveMicroStep(state, skillId, currentRung);
  const strength = getSkillStrengthState(state, skillId);

  const softWeight =
    strength.confidence === 'high'
      ? 0.7
      : strength.confidence === 'medium'
        ? 0.5
        : 0.25;
  const blendedScore = clamp(
    Math.round(strength.hardScore * (1 - softWeight) + strength.softScore * softWeight),
    0,
    100
  );

  const currentStepCeiling = resolveCurrentStepCeiling(
    currentRung,
    activeStep.index,
    activeStep.total
  );
  const recentDownSeam = strength.recentSignals
    .slice(-2)
    .some((s) => s.type === 'seam_cross_down');
  const cleanOrEasyCount = strength.recentSignals.filter(
    (s) => s.type === 'clean_session' || s.type === 'easy'
  ).length;

  let mode: CoachMode = 'build';
  if (strength.softScore <= strength.hardScore - 8 || recentDownSeam) {
    mode = 'bridge';
  } else if (strength.softScore >= currentStepCeiling && cleanOrEasyCount >= 2) {
    mode = 'ready_to_advance';
  }

  const dosing = parseMicroStepDosing(
    skillId,
    currentRung,
    activeStep.index,
    evaluation?.maxHoldSec
  );

  const nextStepLabel =
    activeStep.index < activeStep.total - 1
      ? activeStep.steps[activeStep.index + 1]
      : getLadderRung(skillId, currentRung + 1)?.label;

  const skillShort = ladder?.shortName ?? skillId;
  const nextMilestone = nextStepLabel;

  let bottleneckHint = `Keep ${skillShort} clean on ${dosing.stepLabel}`;
  if (isPrimaryGoalId(skillId)) {
    const activeBn = getActiveBottleneck(state.profile, skillId);
    const bnOption = getBottleneckOption(skillId, activeBn);
    if (bnOption) {
      bottleneckHint = `${bnOption.shortLabel}: ${bnOption.blockBFocus}`;
    }
  }

  let headline: string;
  let bestPathSummary: string;
  let recommendedAction: string;

  if (mode === 'bridge') {
    headline = `Bridge ${skillShort} · lock clean reps`;
    bestPathSummary = dosing.isClusterHold && dosing.clusterHoldFormat
      ? `Cluster ${dosing.clusterHoldFormat} + prerequisite support`
      : `Hold Step ${activeStep.index + 1}/${activeStep.total} & bias B/C accessories`;
    recommendedAction = strength.tissueProtected
      ? 'Protect joints today — stay crisp on this easier step.'
      : 'Rebuild clean speed here before nudging up again.';
  } else if (mode === 'ready_to_advance') {
    headline = `Ready to step up ${skillShort}`;
    bestPathSummary = nextStepLabel
      ? `Next: ${nextStepLabel}`
      : `Peak rung mastered — hold clean capacity`;
    recommendedAction =
      activeStep.index < activeStep.total - 1
        ? `Tap + in exercise modal for Step ${activeStep.index + 2}/${activeStep.total}.`
        : currentRung < maxRung
          ? `Tap + in exercise modal to unlock R${currentRung + 1}.`
          : 'Maintain crisp technical reps at peak rung.';
  } else {
    headline = `Building ${skillShort} · Step ${activeStep.index + 1}/${activeStep.total}`;
    bestPathSummary = dosing.isClusterHold && dosing.clusterHoldFormat
      ? `Use ${dosing.clusterHoldFormat}`
      : `${dosing.stepLabel}`;
    recommendedAction = strength.tissueProtected
      ? 'Joint flag active — keep tempo controlled and pain-free.'
      : 'Stay 1–2 reps shy of breakdown and stack clean sets.';
  }

  return {
    skillId,
    mode,
    hardScore: strength.hardScore,
    softScore: strength.softScore,
    blendedScore,
    confidence: strength.confidence,
    currentRung,
    microStepIndex: activeStep.index,
    microStepTotal: activeStep.total,
    headline,
    bestPathSummary,
    recommendedAction,
    bottleneckHint,
    useClusterHolds: dosing.isClusterHold,
    shouldSteerAccessories: mode === 'bridge',
    nextMilestone,
  };
}

/**
 * Convenience helper to list all supported skill ladder IDs in display order.
 */
export function getTrackedSkillIds(): SkillId[] {
  return [...SKILL_LADDER_ORDER];
}

export interface FormFaultMeta {
  id: 'elbows_bent' | 'shoulders_sank' | 'hips_piked_sagged' | 'wrists_tendons';
  label: string;
  cue: string;
  hint: string;
  penalizesSoftScore: boolean;
  signalType: StrengthSignalType;
  suggestsTendonGuard?: boolean;
  suggestsMicroStepDown?: boolean;
  blockCNote: string;
}

/**
 * Iliesse single-joint form fault hierarchy + 24-hour tendon safety rule.
 */
export const FORM_FAULT_OPTIONS: Record<FormFaultMeta['id'], FormFaultMeta> = {
  elbows_bent: {
    id: 'elbows_bent',
    label: 'Elbows bent',
    cue: 'Lock elbows to 0° straight before leaning — turn elbow pits forward.',
    hint: 'Drops leverage 1 notch & adds straight-arm lock focus.',
    penalizesSoftScore: true,
    signalType: 'form_broke',
    suggestsMicroStepDown: true,
    blockCNote: 'Prioritize straight-arm Zanetti raises / SA pulldowns in Block C.',
  },
  shoulders_sank: {
    id: 'shoulders_sank',
    label: 'Shoulders sank',
    cue: 'Push tall into a full upper-back dome — depress away from ears.',
    hint: 'Flags scapular push-ups / pulls in Block C.',
    penalizesSoftScore: true,
    signalType: 'form_broke',
    blockCNote: 'Prioritize scapular push-ups or scapular pulls in Block C.',
  },
  hips_piked_sagged: {
    id: 'hips_piked_sagged',
    label: 'Hips piked / sagged',
    cue: 'Tuck tailbone (PPT), squeeze glutes, and lock ribs to pelvis.',
    hint: 'Sharpens hollow/compression line focus.',
    penalizesSoftScore: true,
    signalType: 'form_broke',
    blockCNote: 'Keep core/compression tight during rest periods.',
  },
  wrists_tendons: {
    id: 'wrists_tendons',
    label: 'Wrists / tendons felt it',
    cue: '24-Hour Tendon Rule: stop aggravation now — switch to neutral parallettes or Tendons readiness.',
    hint: 'Zero Strength Soft Score penalty — protects tissue.',
    penalizesSoftScore: false,
    signalType: 'tissue_tight',
    suggestsTendonGuard: true,
    blockCNote: 'Trim straight-arm volume today; favor neutral parallettes.',
  },
};

export const FORM_FAULT_ORDER: Array<FormFaultMeta['id']> = [
  'elbows_bent',
  'shoulders_sank',
  'hips_piked_sagged',
  'wrists_tendons',
];

/**
 * Persists a single active focus cue for a skill and records the corresponding
 * Soft Score signal (`wrists_tendons` NEVER lowers Soft Score).
 */
export function applyFormFault(
  state: PersistedState,
  skillId: SkillId,
  fault: FormFaultMeta['id'],
  options?: { timestampMs?: number; dateKey?: string }
): { nextState: PersistedState; meta: FormFaultMeta } {
  const meta = FORM_FAULT_OPTIONS[fault];
  const timestampMs = options?.timestampMs ?? Date.now();
  const nextCueState: PersistedState = {
    ...state,
    activeFormCue: {
      ...(state.activeFormCue ?? {}),
      [skillId]: {
        fault,
        cue: meta.cue,
        updatedAtMs: timestampMs,
      },
    },
  };
  const nextState = recordStrengthSignal(nextCueState, skillId, meta.signalType, {
    timestampMs,
    dateKey: options?.dateKey,
    note: `fault:${fault}`,
  });
  return { nextState, meta };
}

