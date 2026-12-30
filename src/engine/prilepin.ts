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
  | 'grease_the_groove'
  | 'eccentric';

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
 * Calculates Prilepin-adapted set/hold, set/rep, or OG2 cluster-eccentric
 * prescriptions for straight-arm isometrics, dynamic calisthenics strength,
 * eccentric negatives, or Grease the Groove.
 */
export function calculatePrilepin(
  maxValue: number,
  isIsometric: boolean,
  intensityZone: IntensityZone = 'strength'
): PrilepinResult {
  const safeMax = Number.isFinite(maxValue) && maxValue > 0 ? maxValue : 0;

  if (intensityZone === 'eccentric') {
    if (isIsometric) {
      if (safeMax === 0) {
        return {
          maxValue: 0,
          isIsometric: true,
          intensityZone: 'eccentric',
          sets: 3,
          perSetTarget: 5,
          totalVolume: 15,
          targetPct: 0.7,
          restCue: 'Rest 3m+',
          label: '3 × 5s neg',
        };
      }
      const perSetTarget = clamp(Math.round(safeMax * 0.75), 3, 10);
      const sets = chooseSetCount(perSetTarget, 18, 2, 3, [12, 30]);
      return {
        maxValue: safeMax,
        isIsometric: true,
        intensityZone: 'eccentric',
        sets,
        perSetTarget,
        totalVolume: sets * perSetTarget,
        targetPct: Number((perSetTarget / safeMax).toFixed(2)),
        restCue: 'Rest 3m+',
        label: `${sets} × ${perSetTarget}s neg`,
      };
    }

    // Dynamic OG2 cluster negative dosing (1 conc ≈ 2s iso ≈ 3s ecc):
    // 2–3 sets × 2–3 cluster reps @ 3–10s lowers, Rest 3m+
    if (safeMax === 0) {
      return {
        maxValue: 0,
        isIsometric: false,
        intensityZone: 'eccentric',
        sets: 3,
        perSetTarget: 2,
        totalVolume: 6,
        targetPct: 0.7,
        restCue: 'Rest 3m+',
        label: '3 × 2 cluster neg',
      };
    }
    const perSetTarget = safeMax <= 2 ? 2 : clamp(Math.round(safeMax * 0.6), 2, 3);
    const sets = safeMax >= 4 ? 3 : 2;
    return {
      maxValue: safeMax,
      isIsometric: false,
      intensityZone: 'eccentric',
      sets,
      perSetTarget,
      totalVolume: sets * perSetTarget,
      targetPct: Number(Math.min(1, perSetTarget / safeMax).toFixed(2)),
      restCue: 'Rest 3m+',
      label: `${sets} × ${perSetTarget} cluster neg`,
    };
  }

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
      // Strictly cap tiny holds so GtG never exceeds 60% of max hold
      const perSetTarget =
        safeMax <= 6
          ? Math.max(1, Math.floor(safeMax * 0.6))
          : clamp(Math.round(safeMax * 0.55), 3, Math.floor(safeMax * 0.6));
      const sets = perSetTarget >= 15 ? 4 : perSetTarget >= 5 ? 5 : 6;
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
      const minSets = safeMax >= 35 ? 2 : 3;
      const sets = chooseSetCount(perSetTarget, 84, minSets, 5, [65, 105]);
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

    // Tiered OG2 isometric 'strength' dosing:
    // - Short high-torque holds (<= 8s max): ~70% cap (strictly <= 70% floor so 8s -> 6 × 5s = 30s)
    // - Mid holds (9–20s max): ~65% targeting [40, 60]s quality volume
    // - Long holds (>= 21s max): ~60% targeting [52, 65]s quality volume
    if (safeMax <= 8) {
      const perSetTarget =
        safeMax <= 1
          ? 1
          : Math.max(1, Math.min(safeMax - 1, Math.floor(safeMax * 0.7)));
      const sets = chooseSetCount(perSetTarget, 36, 3, 6, [30, 44]);
      const totalVolume = sets * perSetTarget;
      return {
        maxValue: safeMax,
        isIsometric: true,
        intensityZone: 'strength',
        sets,
        perSetTarget,
        totalVolume,
        targetPct: Number((perSetTarget / safeMax).toFixed(2)),
        restCue: 'Rest 3m',
        label: `${sets} × ${perSetTarget}s`,
      };
    }

    if (safeMax <= 20) {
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

    const perSetTarget = Math.max(10, Math.round(safeMax * 0.6));
    const minSets = safeMax >= 25 ? 2 : 3;
    const sets = chooseSetCount(perSetTarget, 56, minSets, 5, [52, 65]);
    const totalVolume = sets * perSetTarget;
    return {
      maxValue: safeMax,
      isIsometric: true,
      intensityZone: 'strength',
      sets,
      perSetTarget,
      totalVolume,
      targetPct: Number((perSetTarget / safeMax).toFixed(2)),
      restCue: 'Rest 2m',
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
 * athlete's recorded evaluation (with smart benchmark fallbacks for Press HS
 * negatives and Handstand kick-up catch rate).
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

    // Unlock P1 Press HS gate from currentRung 1 once lift/float threshold is cleared
    if (
      gate.skillId === 'press_hs' &&
      gate.fromRung <= 2 &&
      evaluation.currentRung === 1 &&
      evaluation.cleanForm !== false
    ) {
      if (benchmarks?.canStraddlePressLift === true) {
        return true;
      }
      if (
        typeof gate.targetHoldSec === 'number' &&
        (evaluation.maxHoldSec ?? 0) >= gate.targetHoldSec
      ) {
        return true;
      }
      if (
        typeof gate.targetReps === 'number' &&
        (evaluation.maxReps ?? 0) >= gate.targetReps
      ) {
        return true;
      }
      return false;
    }

    if (evaluation.currentRung < gate.fromRung) {
      return false;
    }
    if (evaluation.cleanForm === false) {
      return false;
    }

    // Handstand R3 kick-up drill also recognizes catch-rate / freestanding hold benchmark
    if (
      gate.skillId === 'handstand' &&
      gate.fromRung === 3 &&
      ((benchmarks?.hsCatchRatePct ?? 0) >= 75 &&
        (benchmarks?.freestandingHandstandSec ?? 0) >= 5)
    ) {
      return true;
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
      gate.fromRung === 3 &&
      (benchmarks.hsCatchRatePct ?? 0) >= 75 &&
      (benchmarks.freestandingHandstandSec ?? 0) >= 5
    ) {
      return true;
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
 * on best logged isometric hold time, dynamic rep count, or optional benchmarks
 * (so Handstand R3 kick-up drill tracks catch-rate instead of getting stuck at 0%).
 */
export function evaluateReadiness(
  skillId: SkillId,
  currentRung: number,
  maxHoldSec?: number,
  maxReps?: number,
  benchmarks?: AthleteBenchmarks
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
  const hasMeasurement =
    typeof maxReps === 'number' && Number.isFinite(maxReps);

  // Handstand R3 kick-up drill: fall back to catch rate / freestanding HS benchmark if reps unlogged
  if (skillId === 'handstand' && clampedRung === 3 && !hasMeasurement && benchmarks) {
    const catchPct = benchmarks.hsCatchRatePct ?? 0;
    const freeSec = benchmarks.freestandingHandstandSec ?? 0;
    const progressPct = clamp(
      Math.round(Math.max((catchPct / 80) * 100, (freeSec / 10) * 100)),
      0,
      100
    );
    const readyToGraduate = catchPct >= 75 && freeSec >= 8;
    const nextTargetLabel = readyToGraduate
      ? nextRungData
        ? `Ready → ${nextRungData.label}`
        : 'Mastered (Peak Rung)'
      : `${catchPct}% catch · ${freeSec}s HS (${rungData.graduationTarget})`;
    return { readyToGraduate, nextTargetLabel, progressPct };
  }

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
