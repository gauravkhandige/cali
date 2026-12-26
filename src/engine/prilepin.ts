import { getLadderRung } from '../data/skillLadders';
import type {
  AthleteBenchmarks,
  GraduationGate,
  PrilepinResult,
  SkillEvaluation,
  SkillId,
} from '../types/training';

export type IntensityZone =
  | 'strength'
  | 'power'
  | 'endurance'
  | 'grease_the_groove';

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function chooseSetCount(
  perSetTarget: number,
  targetTotal: number,
  minSets: number,
  maxSets: number,
  preferredRange?: [number, number]
): number {
  let bestSets = minSets;
  let bestScore = Number.POSITIVE_INFINITY;

  for (let sets = minSets; sets <= maxSets; sets++) {
    const total = sets * perSetTarget;
    const inPreferred =
      preferredRange !== undefined &&
      total >= preferredRange[0] &&
      total <= preferredRange[1];
    const penalty = inPreferred ? 0 : 100;
    const score = penalty + Math.abs(total - targetTotal);
    if (score < bestScore) {
      bestScore = score;
      bestSets = sets;
    }
  }

  return bestSets;
}

/**
 * Calculates Prilepin-adapted set/hold or set/rep prescriptions for
 * straight-arm isometrics, dynamic calisthenics strength, or Grease the Groove.
 */
export function calculatePrilepin(
  maxValue: number,
  isIsometric: boolean,
  intensityZone: IntensityZone = 'strength'
): PrilepinResult {
  const safeMax = Number.isFinite(maxValue) && maxValue > 0 ? maxValue : 0;

  if (isIsometric) {
    if (safeMax === 0) {
      const sets =
        intensityZone === 'grease_the_groove'
          ? 5
          : intensityZone === 'endurance'
            ? 3
            : 4;
      const perSetTarget =
        intensityZone === 'grease_the_groove'
          ? 5
          : intensityZone === 'endurance'
            ? 8
            : intensityZone === 'power'
              ? 4
              : 5;
      const totalVolume = sets * perSetTarget;
      const restCue =
        intensityZone === 'grease_the_groove'
          ? 'Space 60m+ apart'
          : intensityZone === 'power'
            ? 'Rest 3m+'
            : intensityZone === 'endurance'
              ? 'Rest 90s–2m'
              : 'Rest 2–3m';
      const targetPct =
        intensityZone === 'grease_the_groove' || intensityZone === 'power'
          ? 0.55
          : intensityZone === 'endurance'
            ? 0.75
            : 0.65;
      const suffix =
        intensityZone === 'grease_the_groove' ? ' (GtG · RPE ≤ 6)' : '';

      return {
        maxValue: 0,
        isIsometric: true,
        intensityZone,
        sets,
        perSetTarget,
        totalVolume,
        targetPct,
        restCue,
        label: `${sets} × ${perSetTarget}s${suffix}`,
      };
    }

    if (intensityZone === 'grease_the_groove') {
      const perSetTarget = clamp(
        Math.round(safeMax * 0.55),
        3,
        Math.max(3, Math.floor(safeMax * 0.65) || 3)
      );
      const sets = perSetTarget >= 15 ? 4 : perSetTarget >= 6 ? 5 : 6;
      const totalVolume = sets * perSetTarget;
      return {
        maxValue: safeMax,
        isIsometric: true,
        intensityZone,
        sets,
        perSetTarget,
        totalVolume,
        targetPct: Number((perSetTarget / safeMax).toFixed(2)),
        restCue: 'Space 60m+ apart',
        label: `${sets} × ${perSetTarget}s (GtG · RPE ≤ 6)`,
      };
    }

    if (intensityZone === 'power') {
      const perSetTarget = Math.max(3, Math.round(safeMax * 0.55));
      const sets = chooseSetCount(perSetTarget, 36, 3, 6, [28, 44]);
      const totalVolume = sets * perSetTarget;
      return {
        maxValue: safeMax,
        isIsometric: true,
        intensityZone,
        sets,
        perSetTarget,
        totalVolume,
        targetPct: Number((perSetTarget / safeMax).toFixed(2)),
        restCue: 'Rest 3m+',
        label: `${sets} × ${perSetTarget}s`,
      };
    }

    if (intensityZone === 'endurance') {
      const perSetTarget = Math.max(5, Math.round(safeMax * 0.75));
      const sets = chooseSetCount(perSetTarget, 84, 3, 5, [65, 105]);
      const totalVolume = sets * perSetTarget;
      return {
        maxValue: safeMax,
        isIsometric: true,
        intensityZone,
        sets,
        perSetTarget,
        totalVolume,
        targetPct: Number((perSetTarget / safeMax).toFixed(2)),
        restCue: 'Rest 90s–2m',
        label: `${sets} × ${perSetTarget}s`,
      };
    }

    // Default isometric 'strength' zone: 60–70% hold targeting 40–60s quality volume (aim ~51s)
    const perSetTarget = Math.max(4, Math.round(safeMax * 0.65));
    const sets = chooseSetCount(perSetTarget, 51, 3, 6, [40, 60]);
    const totalVolume = sets * perSetTarget;
    return {
      maxValue: safeMax,
      isIsometric: true,
      intensityZone: 'strength',
      sets,
      perSetTarget,
      totalVolume,
      targetPct: Number((perSetTarget / safeMax).toFixed(2)),
      restCue: perSetTarget >= 12 || safeMax <= 15 ? 'Rest 2–3m' : 'Rest 2m',
      label: `${sets} × ${perSetTarget}s`,
    };
  }

  // Dynamic (rep-based) prescriptions
  if (safeMax === 0) {
    const sets =
      intensityZone === 'grease_the_groove'
        ? 4
        : intensityZone === 'power'
          ? 4
          : 3;
    const perSetTarget =
      intensityZone === 'grease_the_groove'
        ? 1
        : intensityZone === 'endurance'
          ? 6
          : intensityZone === 'power'
            ? 2
            : 3;
    const restCue =
      intensityZone === 'grease_the_groove'
        ? 'Space 60m+ apart'
        : intensityZone === 'power'
          ? 'Rest 3m+'
          : intensityZone === 'endurance'
            ? 'Rest 90s–2m'
            : 'Rest 2–3m';
    const targetPct =
      intensityZone === 'grease_the_groove'
        ? 0.55
        : intensityZone === 'power'
          ? 0.5
          : intensityZone === 'endurance'
            ? 0.75
            : 0.65;
    const suffix =
      intensityZone === 'grease_the_groove' ? ' (GtG · RPE ≤ 6)' : '';

    return {
      maxValue: 0,
      isIsometric: false,
      intensityZone,
      sets,
      perSetTarget,
      totalVolume: sets * perSetTarget,
      targetPct,
      restCue,
      label: `${sets} × ${perSetTarget}${suffix}`,
    };
  }

  if (intensityZone === 'grease_the_groove') {
    const rawTarget = Math.max(1, Math.round(safeMax * 0.55));
    const perSetTarget = safeMax > 1 ? Math.min(rawTarget, safeMax - 1) : 1;
    const sets = perSetTarget <= 1 ? 4 : perSetTarget <= 5 ? 5 : 4;
    const totalVolume = sets * perSetTarget;
    return {
      maxValue: safeMax,
      isIsometric: false,
      intensityZone,
      sets,
      perSetTarget,
      totalVolume,
      targetPct: Number((perSetTarget / safeMax).toFixed(2)),
      restCue: 'Space 60m+ apart',
      label: `${sets} × ${perSetTarget} (GtG · RPE ≤ 6)`,
    };
  }

  if (intensityZone === 'power') {
    const perSetTarget = Math.max(1, Math.round(safeMax * 0.5));
    const sets = chooseSetCount(perSetTarget, 15, 4, 5, [10, 20]);
    const totalVolume = sets * perSetTarget;
    return {
      maxValue: safeMax,
      isIsometric: false,
      intensityZone,
      sets,
      perSetTarget,
      totalVolume,
      targetPct: Number((perSetTarget / safeMax).toFixed(2)),
      restCue: 'Rest 3m+',
      label: `${sets} × ${perSetTarget}`,
    };
  }

  if (intensityZone === 'endurance') {
    const perSetTarget = Math.max(1, Math.round(safeMax * 0.75));
    const sets = chooseSetCount(perSetTarget, 32, 3, 4, [24, 48]);
    const totalVolume = sets * perSetTarget;
    return {
      maxValue: safeMax,
      isIsometric: false,
      intensityZone,
      sets,
      perSetTarget,
      totalVolume,
      targetPct: Number((perSetTarget / safeMax).toFixed(2)),
      restCue: 'Rest 90s–2m',
      label: `${sets} × ${perSetTarget}`,
    };
  }

  // Default dynamic 'strength' zone: ~65% reps across 3–5 crisp sets
  const perSetTarget = Math.max(1, Math.round(safeMax * 0.65));
  const sets = chooseSetCount(perSetTarget, 20, 3, 5, [14, 24]);
  const totalVolume = sets * perSetTarget;
  return {
    maxValue: safeMax,
    isIsometric: false,
    intensityZone: 'strength',
    sets,
    perSetTarget,
    totalVolume,
    targetPct: Number((perSetTarget / safeMax).toFixed(2)),
    restCue: 'Rest 2–3m',
    label: `${sets} × ${perSetTarget}`,
  };
}

/**
 * Determines whether a phase graduation gate has been satisfied by the
 * athlete's recorded evaluation (with optional benchmark fallbacks when no
 * skill evaluation has been logged yet).
 */
export function isGateMet(
  gate: GraduationGate,
  evaluation?: SkillEvaluation,
  benchmarks?: AthleteBenchmarks
): boolean {
  if (evaluation) {
    if (evaluation.skillId !== gate.skillId) {
      return false;
    }
    if (evaluation.currentRung >= gate.toRung) {
      return true;
    }
    if (evaluation.currentRung < gate.fromRung) {
      return false;
    }
    if (evaluation.cleanForm === false) {
      return false;
    }

    const hasHoldReq = typeof gate.targetHoldSec === 'number';
    const hasRepReq = typeof gate.targetReps === 'number';

    if (!hasHoldReq && !hasRepReq) {
      return Boolean(evaluation.readyToGraduate || gate.met);
    }

    const holdOk =
      !hasHoldReq || (evaluation.maxHoldSec ?? 0) >= (gate.targetHoldSec ?? 0);
    const repsOk =
      !hasRepReq || (evaluation.maxReps ?? 0) >= (gate.targetReps ?? 0);

    return holdOk && repsOk;
  }

  if (benchmarks) {
    if (gate.skillId === 'press_hs' && gate.fromRung <= 2 && gate.toRung >= 3) {
      if (benchmarks.canStraddlePressLift === false) {
        return false;
      }
      if (benchmarks.canStraddlePressLift === true) {
        return true;
      }
    }
    if (
      gate.skillId === 'hspu' &&
      gate.fromRung === 0 &&
      typeof gate.targetReps === 'number'
    ) {
      return (benchmarks.pikePushUpReps ?? 0) >= gate.targetReps;
    }
    if (
      gate.skillId === 'handstand' &&
      gate.fromRung === 4 &&
      typeof gate.targetHoldSec === 'number'
    ) {
      return (benchmarks.freestandingHandstandSec ?? 0) >= gate.targetHoldSec;
    }
  }

  return Boolean(gate.met);
}

/**
 * Evaluates readiness to advance from the athlete's current ladder rung based
 * on best logged isometric hold time or dynamic rep count.
 */
export function evaluateReadiness(
  skillId: SkillId,
  currentRung: number,
  maxHoldSec?: number,
  maxReps?: number
): {
  readyToGraduate: boolean;
  nextTargetLabel: string;
  progressPct: number;
} {
  const clampedRung = clamp(Math.round(currentRung), 0, 7);
  const rungData = getLadderRung(skillId, clampedRung);
  const nextRungData = getLadderRung(skillId, clampedRung + 1);

  if (!rungData) {
    return {
      readyToGraduate: false,
      nextTargetLabel: 'No target defined',
      progressPct: 0,
    };
  }

  if (rungData.isIsometric) {
    const target = Math.max(1, rungData.targetHoldSec ?? 15);
    const hasMeasurement =
      typeof maxHoldSec === 'number' && Number.isFinite(maxHoldSec);
    const actual = hasMeasurement ? Math.max(0, maxHoldSec) : 0;
    const progressPct = clamp(Math.round((actual / target) * 100), 0, 100);
    const readyToGraduate = hasMeasurement && actual >= target;

    const nextTargetLabel = readyToGraduate
      ? nextRungData
        ? `Ready → ${nextRungData.label}`
        : 'Mastered (Peak Rung)'
      : hasMeasurement
        ? `${actual}s / ${target}s (${rungData.graduationTarget})`
        : rungData.graduationTarget;

    return {
      readyToGraduate,
      nextTargetLabel,
      progressPct,
    };
  }

  const target = Math.max(1, rungData.targetReps ?? 5);
  const hasMeasurement = typeof maxReps === 'number' && Number.isFinite(maxReps);
  const actual = hasMeasurement ? Math.max(0, maxReps) : 0;
  const progressPct = clamp(Math.round((actual / target) * 100), 0, 100);
  const readyToGraduate = hasMeasurement && actual >= target;

  const nextTargetLabel = readyToGraduate
    ? nextRungData
      ? `Ready → ${nextRungData.label}`
      : 'Mastered (Peak Rung)'
    : hasMeasurement
      ? `${actual} / ${target} reps (${rungData.graduationTarget})`
      : rungData.graduationTarget;

  return {
    readyToGraduate,
    nextTargetLabel,
    progressPct,
  };
}
