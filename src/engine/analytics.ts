import { EXERCISE_DB } from '../data/exerciseDb';
import { getLadderRung } from '../data/skillLadders';
import type {
  AthleteProfile,
  CompiledProgram,
  CuratedTrack,
  CuratedTrackId,
  DayIndex,
  DaySlotType,
  EquipmentTag,
  GtGSkillItem,
  PersistedState,
  PrimaryGoalId,
  ScheduleWarning,
  SkillId,
  SkillPrereqChip,
  WavePoint,
  WeekPlan,
  WeeklyLoadMap,
} from '../types/training';
import { DAY_NAMES_SHORT, getLocalDateKey } from '../utils/dateUtils';
import { formatMicroStepKey } from './bottleneckEngine';
import { calculatePrilepin } from './prilepin';

const ALL_DAYS: DayIndex[] = [0, 1, 2, 3, 4, 5, 6];

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function isSa(slot: DaySlotType): boolean {
  return slot === 'sa_a' || slot === 'sa_b';
}

function isBa(slot: DaySlotType): boolean {
  return slot === 'ba_a' || slot === 'ba_b';
}

function isHighCns(slot: DaySlotType): boolean {
  return (
    isSa(slot) ||
    isBa(slot) ||
    slot === 'football_a' ||
    slot === 'football_match'
  );
}

function hasAdjacentType(
  schedule: Record<DayIndex, DaySlotType>,
  dayIndex: DayIndex,
  predicate: (slot: DaySlotType) => boolean
): boolean {
  const prev = ((dayIndex + 6) % 7) as DayIndex;
  const next = ((dayIndex + 1) % 7) as DayIndex;
  return predicate(schedule[prev]) || predicate(schedule[next]);
}

function findCleanSwapTarget(
  schedule: Record<DayIndex, DaySlotType>,
  sourceDay: DayIndex,
  mode: 'sa' | 'ba'
): DayIndex | null {
  const preferredOrder = (d: DayIndex): number => {
    const slot = schedule[d];
    if (mode === 'sa') {
      if (isBa(slot)) return 0;
      if (slot === 'rest') return 1;
      if (slot === 'football_b') return 2;
    } else {
      if (isSa(slot)) return 0;
      if (slot === 'rest') return 1;
      if (slot === 'football_b') return 2;
    }
    return 99;
  };

  const candidates = ALL_DAYS.filter((d) => d !== sourceDay && preferredOrder(d) < 99).sort(
    (a, b) => preferredOrder(a) - preferredOrder(b) || a - b
  );

  for (const cand of candidates) {
    const simulated: Record<DayIndex, DaySlotType> = {
      ...schedule,
      [sourceDay]: schedule[cand],
      [cand]: schedule[sourceDay],
    };
    const a = simulated[sourceDay];
    const b = simulated[cand];
    const aOk =
      (!isSa(a) || !hasAdjacentType(simulated, sourceDay, isSa)) &&
      (!isBa(a) || !hasAdjacentType(simulated, sourceDay, isBa));
    const bOk =
      (!isSa(b) || !hasAdjacentType(simulated, cand, isSa)) &&
      (!isBa(b) || !hasAdjacentType(simulated, cand, isBa));
    if (aOk && bOk) return cand;
  }

  return null;
}

/**
 * Graduates a skill to the target rung (default: +1), recalibrates matching GtG
 * items using Prilepin `grease_the_groove` dosing, marks matching phase gates met,
 * and clears stale exercise/slot overrides belonging to the graduated skill.
 */
export function graduateSkill(
  state: PersistedState,
  skillId: SkillId,
  targetRung?: number
): PersistedState {
  const currentEval = state.profile.evaluations[skillId] ?? {
    skillId,
    currentRung: 0,
    evaluatedAt: getLocalDateKey(),
  };
  const nextRung = clamp(
    Math.round(targetRung ?? currentEval.currentRung + 1),
    0,
    7
  );
  const rungData = getLadderRung(skillId, nextRung);
  const todayKey = getLocalDateKey();

  const isUpward = nextRung > currentEval.currentRung;
  const nextMaxHoldSec =
    typeof currentEval.maxHoldSec === 'number' && currentEval.maxHoldSec > 0
      ? isUpward
        ? Math.max(4, Math.round(currentEval.maxHoldSec * 0.65))
        : currentEval.maxHoldSec
      : undefined;
  const nextMaxReps =
    typeof currentEval.maxReps === 'number' && currentEval.maxReps > 0
      ? isUpward
        ? Math.max(1, Math.round(currentEval.maxReps * 0.6))
        : currentEval.maxReps
      : undefined;

  const updatedEvaluations: PersistedState['profile']['evaluations'] = {
    ...state.profile.evaluations,
    [skillId]: {
      ...currentEval,
      skillId,
      currentRung: nextRung,
      maxHoldSec: nextMaxHoldSec,
      maxReps: nextMaxReps,
      readyToGraduate: false,
      evaluatedAt: todayKey,
    },
  };

  // Recalibrate matching GtG items cleanly from the scaled new-rung max
  const updatedGtgItems: GtGSkillItem[] = state.gtgItems.map((item) => {
    if (item.skillId !== skillId || !rungData) return item;
    const baseMax = rungData.isIsometric
      ? nextMaxHoldSec ?? Math.max(6, Math.round((rungData.targetHoldSec ?? 12) * 0.65))
      : nextMaxReps ?? Math.max(1, Math.round((rungData.targetReps ?? 4) * 0.7));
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

  // Mark active phase gate(s) for this skill as met
  const currentPhase = Math.ceil(state.currentWeek / 4);
  const nextGateChecks = { ...(state.gateChecks ?? {}) };
  for (let p = 1; p <= currentPhase; p++) {
    nextGateChecks[`gate_p${p}_${skillId}`] = true;
  }

  // Clear stale overrides that targeted the graduated skill
  const nextExerciseOverrides: Record<string, string> = {};
  for (const [key, exId] of Object.entries(state.exerciseOverrides ?? {})) {
    if (EXERCISE_DB[exId]?.skillId !== skillId) {
      nextExerciseOverrides[key] = exId;
    }
  }
  const nextSlotOverrides: Record<string, string> = {};
  for (const [key, exId] of Object.entries(state.slotOverrides ?? {})) {
    if (EXERCISE_DB[exId]?.skillId !== skillId) {
      nextSlotOverrides[key] = exId;
    }
  }

  // Reset micro-step index cleanly for the graduated skill (new rung starts at Step 1)
  const nextMicroStepIndex: Partial<Record<string, number>> = {
    ...(state.microStepIndex ?? {}),
    [formatMicroStepKey(skillId, nextRung)]: 0,
  };

  return {
    ...state,
    profile: {
      ...state.profile,
      evaluations: updatedEvaluations,
      updatedAt: new Date().toISOString(),
    },
    gtgItems: updatedGtgItems,
    gateChecks: nextGateChecks,
    exerciseOverrides: nextExerciseOverrides,
    slotOverrides: nextSlotOverrides,
    microStepIndex: nextMicroStepIndex,
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Inspects a Mon–Sun weekly schedule (with wrap-around Sun→Mon checks) without
 * mutating it. Emits deterministic IDs and actionable swap/assign suggestions
 * so the UI can show inline Apply / Ignore controls.
 */
export function analyzeWeeklySchedule(
  schedule: Record<DayIndex, DaySlotType>
): ScheduleWarning[] {
  const warnings: ScheduleWarning[] = [];

  for (const d of ALL_DAYS) {
    const nextD = ((d + 1) % 7) as DayIndex;
    const cur = schedule[d];
    const nxt = schedule[nextD];

    if (isSa(cur) && isSa(nxt)) {
      const swapTarget = findCleanSwapTarget(schedule, nextD, 'sa');
      const suggestedAction: ScheduleWarning['suggestedAction'] =
        swapTarget !== null
          ? { type: 'swap', dayA: nextD, dayB: swapTarget }
          : !hasAdjacentType(schedule, nextD, isBa)
            ? { type: 'assign', dayIndex: nextD, slotType: 'ba_b' }
            : { type: 'assign', dayIndex: nextD, slotType: 'rest' };
      const actionHint =
        suggestedAction.type === 'swap'
          ? `Swap ${DAY_NAMES_SHORT[suggestedAction.dayA]} with ${DAY_NAMES_SHORT[suggestedAction.dayB]} recommended`
          : suggestedAction.slotType === 'ba_b'
            ? `${DAY_NAMES_SHORT[nextD]} swapped to BA recommended`
            : `Set ${DAY_NAMES_SHORT[nextD]} to Rest recommended`;

      warnings.push({
        id: `sa_consec_${d}_${nextD}`,
        severity: 'warn',
        dayIndices: [d, nextD],
        title: `Back-to-back Straight-Arm (${DAY_NAMES_SHORT[d]}/${DAY_NAMES_SHORT[nextD]})`,
        detail: `2 consecutive SA days — ${actionHint} to protect elbow & biceps tendons.`,
        suggestedAction,
      });
    } else if (isBa(cur) && isBa(nxt)) {
      const swapTarget = findCleanSwapTarget(schedule, nextD, 'ba');
      const suggestedAction: ScheduleWarning['suggestedAction'] =
        swapTarget !== null
          ? { type: 'swap', dayA: nextD, dayB: swapTarget }
          : !hasAdjacentType(schedule, nextD, isSa)
            ? { type: 'assign', dayIndex: nextD, slotType: 'sa_b' }
            : { type: 'assign', dayIndex: nextD, slotType: 'rest' };
      const actionHint =
        suggestedAction.type === 'swap'
          ? `Swap ${DAY_NAMES_SHORT[suggestedAction.dayA]} with ${DAY_NAMES_SHORT[suggestedAction.dayB]} recommended`
          : suggestedAction.slotType === 'sa_b'
            ? `${DAY_NAMES_SHORT[nextD]} swapped to SA recommended`
            : `Set ${DAY_NAMES_SHORT[nextD]} to Rest recommended`;

      warnings.push({
        id: `ba_consec_${d}_${nextD}`,
        severity: 'warn',
        dayIndices: [d, nextD],
        title: `Back-to-back Bent-Arm (${DAY_NAMES_SHORT[d]}/${DAY_NAMES_SHORT[nextD]})`,
        detail: `2 consecutive BA days — ${actionHint} to separate pressing/pulling fatigue.`,
        suggestedAction,
      });
    }

    if (
      (cur === 'football_a' && nxt === 'football_match') ||
      (cur === 'football_match' && nxt === 'football_a')
    ) {
      const fbADay = cur === 'football_a' ? d : nextD;
      warnings.push({
        id: `fb_match_adj_${d}_${nextD}`,
        severity: 'warn',
        dayIndices: [d, nextD],
        title: `Football Power next to Match (${DAY_NAMES_SHORT[d]}/${DAY_NAMES_SHORT[nextD]})`,
        detail: `Option A next to Match spikes hamstring/CNS fatigue — switch ${DAY_NAMES_SHORT[fbADay]} to Option B recommended.`,
        suggestedAction: { type: 'assign', dayIndex: fbADay, slotType: 'football_b' },
      });
    }
  }

  // Check >3 consecutive high-CNS days (circular across week)
  let runStart = -1;
  let maxRun: DayIndex[] = [];
  for (let i = 0; i < 14; i++) {
    const d = (i % 7) as DayIndex;
    if (isHighCns(schedule[d])) {
      if (runStart === -1) runStart = i;
      const len = i - runStart + 1;
      if (len >= 4 && len <= 7 && len > maxRun.length) {
        maxRun = [];
        for (let j = runStart; j <= i; j++) {
          maxRun.push((j % 7) as DayIndex);
        }
      }
    } else {
      runStart = -1;
    }
  }
  if (maxRun.length >= 4) {
    const midIdx = Math.floor(maxRun.length / 2);
    const preferredBreakDay =
      maxRun.find((day, idx) => idx >= midIdx && schedule[day] !== 'football_match') ??
      maxRun.find((day) => schedule[day] !== 'football_match') ??
      maxRun[midIdx];
    warnings.push({
      id: `cns_streak_${maxRun[0]}_${maxRun[maxRun.length - 1]}`,
      severity: 'warn',
      dayIndices: maxRun,
      title: `${maxRun.length} consecutive high-CNS days`,
      detail: `Long uninterrupted streaks degrade skill output — set ${DAY_NAMES_SHORT[preferredBreakDay]} to Rest recommended.`,
      suggestedAction: { type: 'assign', dayIndex: preferredBreakDay, slotType: 'rest' },
    });
  }

  const restCount = ALL_DAYS.filter((d) => schedule[d] === 'rest').length;
  if (restCount === 0) {
    const restDay =
      ALL_DAYS.find((d) => schedule[d] === 'football_b') ??
      ALL_DAYS.find((d) => schedule[d] === 'ba_b') ??
      ALL_DAYS.find((d) => schedule[d] === 'football_a') ??
      6;
    warnings.push({
      id: 'no_rest_day',
      severity: 'info',
      dayIndices: [...ALL_DAYS],
      title: 'No full Rest day scheduled',
      detail: `Set ${DAY_NAMES_SHORT[restDay]} to Rest recommended to consolidate neural adaptations.`,
      suggestedAction: { type: 'assign', dayIndex: restDay, slotType: 'rest' },
    });
  }

  return warnings;
}

/**
 * Scales daily GtG targets for W4 Neural Deload (~50%) and Match Day (1–2 light
 * crisp feeler sets — never 0 / hidden). Pass `overrideFull: true` to restore
 * the full daily target via a 1-tap override.
 */
export function getEffectiveGtgTarget(
  item: GtGSkillItem,
  isDeload: boolean,
  daySlotType: DaySlotType,
  overrideFull = false
): {
  effectiveSets: number;
  mode: 'full' | 'deload' | 'match_optional';
  note: string;
} {
  const fullTarget = Math.max(1, item.dailyTargetSets);

  if (overrideFull) {
    return {
      effectiveSets: fullTarget,
      mode: 'full',
      note:
        daySlotType === 'football_match'
          ? 'Override active — full GtG on match day (RPE ≤ 6)'
          : isDeload
            ? 'Override active — full GtG on deload week (keep crisp)'
            : item.spacingHint,
    };
  }

  if (daySlotType === 'football_match') {
    const matchSets = clamp(Math.round(fullTarget * 0.35), 1, 2);
    return {
      effectiveSets: matchSets,
      mode: 'match_optional',
      note: `Match day — ${matchSets} light crisp feeler set${matchSets === 1 ? '' : 's'} (stop fresh)`,
    };
  }

  if (isDeload) {
    const deloadSets = Math.max(1, Math.round(fullTarget * 0.5));
    return {
      effectiveSets: deloadSets,
      mode: 'deload',
      note: 'W4 Deload — ~50% GtG micro-dose to absorb gains',
    };
  }

  return {
    effectiveSets: fullTarget,
    mode: 'full',
    note: item.spacingHint,
  };
}

/**
 * Returns separate Strength and Mobility prerequisite chips for rendering a
 * vertical Skill Tree in SkillMapView.
 */
export function getSkillPrerequisites(
  skillId: SkillId,
  rung: number,
  profile: AthleteProfile
): SkillPrereqChip[] {
  const r = clamp(Math.round(rung), 0, 7);
  const b = profile.benchmarks;
  const ev = profile.evaluations[skillId];
  const curRung = ev?.currentRung ?? 0;

  switch (skillId) {
    case 'hspu': {
      const strength: SkillPrereqChip =
        r <= 1
          ? {
              label: r === 0 ? 'Push-Up Base' : 'Pike PU Base',
              kind: 'strength',
              met:
                r === 0
                  ? (b.maxPushUps ?? 0) >= 15
                  : (b.pikePushUpReps ?? 0) >= 8 || curRung >= 1,
              detail:
                r === 0
                  ? '15+ strict hollow push-ups'
                  : '8+ floor/elevated pike push-ups',
            }
          : r <= 3
            ? {
                label: r === 2 ? 'CTW HS + Pike' : 'Wall Eccentric Base',
                kind: 'strength',
                met:
                  r === 2
                    ? (b.wallHandstandSec ?? 0) >= 30 && (b.pikePushUpReps ?? 0) >= 8
                    : curRung >= 2 && (b.maxDips ?? 0) >= 12,
                detail:
                  r === 2
                    ? '30s CTW HS + 8 pike push-ups'
                    : 'Controlled 5s CTW negatives + 12 dips',
              }
            : {
                label: r >= 6 ? 'Free HS + Dip Base' : 'Weighted Dip Base',
                kind: 'strength',
                met:
                  r >= 6
                    ? (b.freestandingHandstandSec ?? 0) >= 15 &&
                      ((b.weightedDipKg ?? 0) >= 15 || (b.maxDips ?? 0) >= 15)
                    : (b.weightedDipKg ?? 0) >= 15 || (b.maxDips ?? 0) >= 15,
                detail:
                  r >= 6
                    ? '15s freestanding HS + +15 kg dip base'
                    : '+15 kg weighted dip or 15 strict dips',
              };
      const mobility: SkillPrereqChip =
        r <= 2
          ? {
              label: 'OH & Wrist Prep',
              kind: 'mobility',
              met: (b.wallHandstandSec ?? 0) >= 20 || curRung >= 1,
              detail: 'Pain-free overhead line & 90° wrist extension',
            }
          : {
              label: 'Hollow OH Line',
              kind: 'mobility',
              met: b.hipFlexorTight === false || (b.hollowBodyHoldSec ?? 0) >= 30,
              detail: 'Open hip flexors / hollow ribs to prevent arch',
            };
      return [strength, mobility];
    }

    case 'press_hs': {
      const strength: SkillPrereqChip =
        r <= 1
          ? {
              label: 'Wall HS 30s+',
              kind: 'strength',
              met: (b.wallHandstandSec ?? 0) >= 30,
              detail: 'Stacked chest-to-wall HS with 0° elbows',
            }
          : r === 2
            ? {
                label: 'Float & Compression',
                kind: 'strength',
                met:
                  curRung >= 2 ||
                  ((b.wallHandstandSec ?? 0) >= 30 && (b.pikePushUpReps ?? 0) >= 6),
                detail: '30s CTW HS + quiet tiptoe press float control',
              }
            : r <= 4
              ? {
                  label: 'Straddle Press Lift',
                  kind: 'strength',
                  met: b.canStraddlePressLift === true || curRung >= r,
                  detail: 'Active straddle lift-off at 0° straight arms',
                }
              : {
                  label: 'Freestanding HS 20s+',
                  kind: 'strength',
                  met:
                    (b.freestandingHandstandSec ?? 0) >= 20 &&
                    (b.canStraddlePressLift === true || curRung >= r),
                  detail: '20s quiet freestanding HS + strict wall press',
                };
      const pancakeChip: SkillPrereqChip = {
        label: 'Pancake Readiness',
        kind: 'mobility',
        met: b.hamstringsFlexible === true,
        detail: 'Flexible hamstrings for stacked straddle lean',
      };
      const hipChip: SkillPrereqChip = {
        label: 'Pike Compression',
        kind: 'mobility',
        met: b.hipFlexorTight === false || (b.lSitHoldSec ?? 0) >= 15,
        detail: 'Open hip flexors & active thigh-to-rib compression',
      };
      return [strength, pancakeChip, hipChip];
    }

    case 'front_lever': {
      const strength: SkillPrereqChip =
        r <= 2
          ? {
              label: r <= 1 ? 'Pull-Up Base (8+)' : 'Pull-Up Base (10+)',
              kind: 'strength',
              met: (b.maxPullUps ?? 0) >= (r <= 1 ? 8 : 10),
              detail:
                r <= 1
                  ? '8 strict full-ROM pull-ups'
                  : '10 strict pull-ups + tuck FL row control',
            }
          : {
              label: r >= 5 ? 'Weighted Pull (+20 kg)' : 'Weighted Pull (+15 kg)',
              kind: 'strength',
              met:
                (b.weightedPullUpKg ?? 0) >= (r >= 5 ? 20 : 15) ||
                (b.maxPullUps ?? 0) >= (r >= 5 ? 16 : 14),
              detail:
                r >= 5
                  ? '+20 kg pull-up strength or 16 strict reps'
                  : '+15 kg pull-up base or 14 strict reps',
            };
      const mobility: SkillPrereqChip = {
        label: 'Scapular Depression',
        kind: 'mobility',
        met:
          (b.deadHangSec ?? 0) >= 30 ||
          (b.skinTheCatReps ?? 0) >= 2 ||
          curRung >= 1,
        detail: 'Active depressed hang & thoracic clearance',
      };
      const coreChip: SkillPrereqChip = {
        label: 'PPT Hollow Line',
        kind: 'mobility',
        met: (b.hollowBodyHoldSec ?? 0) >= 30 || b.hipFlexorTight === false,
        detail: 'Neutral pelvis & open hip flexors for flat lever',
      };
      return [strength, mobility, coreChip];
    }

    case 'planche': {
      const strength: SkillPrereqChip =
        r <= 2
          ? {
              label: r <= 1 ? 'Push-Up Base (15+)' : 'Dip & Push Base',
              kind: 'strength',
              met:
                r <= 1
                  ? (b.maxPushUps ?? 0) >= 15
                  : (b.maxDips ?? 0) >= 12 || (b.maxPushUps ?? 0) >= 20,
              detail:
                r <= 1
                  ? '15 strict hollow push-ups'
                  : '12 dips or 20 protracted push-ups',
            }
          : {
              label: r >= 5 ? 'Heavy Dip (+20 kg)' : 'Weighted Dip / Push',
              kind: 'strength',
              met:
                (b.weightedDipKg ?? 0) >= (r >= 5 ? 20 : 15) ||
                (b.weightedDeclinePushUpKg ?? 0) >= 15 ||
                (b.maxDips ?? 0) >= 15,
              detail:
                r >= 5
                  ? '+20 kg dips + straight-arm lean conditioning'
                  : '+15 kg dip/decline push-up or 15 strict dips',
            };
      const wristChip: SkillPrereqChip = {
        label: 'Wrist Extension',
        kind: 'mobility',
        met: curRung >= 1 || (b.wallHandstandSec ?? 0) >= 20,
        detail: 'Pain-free loaded wrist lean past fingertips',
      };
      const scapChip: SkillPrereqChip = {
        label: 'Scap Protraction',
        kind: 'mobility',
        met:
          r >= 5
            ? b.hipFlexorTight === false
            : (b.hollowBodyHoldSec ?? 0) >= 30 ||
              (b.wallHandstandSec ?? 0) >= 30 ||
              curRung >= 2,
        detail:
          r >= 5
            ? 'Full PPT hollow + rounded upper-back dome'
            : '0° elbow lock with active protraction dome',
      };
      return [strength, wristChip, scapChip];
    }

    case 'back_lever': {
      const strength: SkillPrereqChip =
        r <= 1
          ? {
              label: 'Pull & Hang Base',
              kind: 'strength',
              met: (b.maxPullUps ?? 0) >= 6 || (b.deadHangSec ?? 0) >= 30,
              detail: '6 strict pull-ups or 30s active hang',
            }
          : r <= 4
            ? {
                label: 'Skin-the-Cat Control',
                kind: 'strength',
                met: (b.skinTheCatReps ?? 0) >= 3 || curRung >= 2,
                detail: '3+ strict slow Skin-the-Cat turnovers',
              }
            : {
                label: 'Straight-Arm Pull',
                kind: 'strength',
                met: (b.maxPullUps ?? 0) >= 12 || (b.weightedPullUpKg ?? 0) >= 10,
                detail: '12 pull-ups or +10 kg base for full lever',
              };
      const extMob: SkillPrereqChip = {
        label: 'Shoulder Extension',
        kind: 'mobility',
        met: (b.germanHangSec ?? 0) >= 20 || (b.skinTheCatReps ?? 0) >= 2,
        detail: 'Pain-free German hang shoulder extension',
      };
      const elbowMob: SkillPrereqChip = {
        label: 'Elbow Tendon Prep',
        kind: 'mobility',
        met: (b.ringSupportHoldSec ?? 0) >= 20 || curRung >= 2,
        detail: 'Conditioned straight-arm biceps tendons',
      };
      return [strength, extMob, elbowMob];
    }

    case 'handstand': {
      const strength: SkillPrereqChip =
        r <= 3
          ? {
              label: r >= 3 ? 'Wall HS 40s+' : 'Wall HS Base',
              kind: 'strength',
              met:
                (b.wallHandstandSec ?? 0) >= (r === 0 ? 15 : r <= 2 ? 30 : 40),
              detail:
                r >= 3
                  ? '40s quiet chest-to-wall handstand'
                  : '15–30s stable wall handstand hold',
            }
          : r === 4
            ? {
                label: 'Catch Rate ≥ 75%',
                kind: 'strength',
                met:
                  (b.hsCatchRatePct ?? 0) >= 75 &&
                  (b.freestandingHandstandSec ?? 0) >= 5,
                detail: '75%+ quiet kick-up catch & 5s hold',
              }
            : {
                label: r >= 7 ? 'Free HS 30s+' : 'Free HS 20s+',
                kind: 'strength',
                met: (b.freestandingHandstandSec ?? 0) >= (r >= 7 ? 30 : 20),
                detail:
                  r >= 7
                    ? '30s freestanding HS w/ shape control'
                    : '20s quiet freestanding line',
              };
      const ohMob: SkillPrereqChip = {
        label: 'OH Shoulder Mobility',
        kind: 'mobility',
        met: (b.wallHandstandSec ?? 0) >= 20 || curRung >= 1,
        detail: 'Full overhead flexion hiding ears behind arms',
      };
      const stackMob: SkillPrereqChip = {
        label: 'Rib & Hip Stack',
        kind: 'mobility',
        met: b.hipFlexorTight === false || (b.hollowBodyHoldSec ?? 0) >= 30,
        detail: 'Open hip flexors for calm straight-line stack',
      };
      return [strength, ohMob, stackMob];
    }

    case 'muscle_up': {
      const strength: SkillPrereqChip =
        r <= 1
          ? {
              label: 'Pull-Up Base (10+)',
              kind: 'strength',
              met:
                (b.maxPullUps ?? 0) >= 10 ||
                ((b.weightedPullUpKg ?? 0) >= 15 && (b.weightedPullUpReps ?? 0) >= 5),
              detail: '10 strict pull-ups or +15 kg × 5',
            }
          : r <= 3
            ? {
                label: 'Dip Base (12+)',
                kind: 'strength',
                met:
                  (b.maxDips ?? 0) >= 12 ||
                  ((b.weightedDipKg ?? 0) >= 15 && (b.weightedDipReps ?? 0) >= 6),
                detail: '12 parallel dips or +15 kg × 6',
              }
            : r <= 5
              ? {
                  label: 'Pull 12+ / Dip 12+',
                  kind: 'strength',
                  met: (b.maxPullUps ?? 0) >= 12 && (b.maxDips ?? 0) >= 12,
                  detail: 'Explosive pull height + deep dip lockout',
                }
              : {
                  label: 'Weighted Pull (+20 kg)',
                  kind: 'strength',
                  met: (b.weightedPullUpKg ?? 0) >= 20,
                  detail: '+20 kg weighted pull-up power base',
                };
      const transitionMob: SkillPrereqChip = {
        label: 'Transition Mobility',
        kind: 'mobility',
        met:
          (b.skinTheCatReps ?? 0) >= 2 ||
          (b.germanHangSec ?? 0) >= 15 ||
          curRung >= 2,
        detail: 'Shoulder extension clearing turnover cleanly',
      };
      const gripMob: SkillPrereqChip = {
        label: r >= 7 ? 'False-Grip Prep' : 'Wrist & Scap Prep',
        kind: 'mobility',
        met: (b.deadHangSec ?? 0) >= 30 || curRung >= (r >= 7 ? 6 : 1),
        detail:
          r >= 7
            ? 'Wrist flexion tolerance for slow false grip'
            : 'Scapular depression & neutral wrist wrap',
      };
      return [strength, transitionMob, gripMob];
    }
  }
}

/**
 * Aggregates weekly set load across movement domains, cervical exposure,
 * push:pull balance, and per-day breakdown for pure-SVG charts.
 */
export function computeWeeklyLoadMap(weekPlan: WeekPlan): WeeklyLoadMap {
  let straightArm = 0;
  let bentArm = 0;
  let core = 0;
  let lowerFootball = 0;
  let cervical = 0;
  let pushSets = 0;
  let pullSets = 0;
  let totalSets = 0;

  const days = {} as WeeklyLoadMap['days'];

  for (const d of ALL_DAYS) {
    const plan = weekPlan.days[d];
    let daySa = 0;
    let dayBa = 0;
    let dayFb = 0;
    const dayPhysio = (plan.cooldown ?? []).reduce((s, p) => s + p.sets, 0);

    for (const rx of plan.prescriptions) {
      const def = EXERCISE_DB[rx.exerciseId];
      const cat = def?.category;
      const sets = rx.sets;
      if (cat === 'sa_push' || cat === 'sa_pull' || cat === 'sa_skill') {
        straightArm += sets;
        daySa += sets;
        totalSets += sets;
        if (cat === 'sa_push') pushSets += sets;
        if (cat === 'sa_pull') pullSets += sets;
      } else if (cat === 'ba_push' || cat === 'ba_pull') {
        bentArm += sets;
        dayBa += sets;
        totalSets += sets;
        if (cat === 'ba_push') pushSets += sets;
        if (cat === 'ba_pull') pullSets += sets;
      } else if (cat === 'core') {
        core += sets;
        dayBa += sets;
        totalSets += sets;
      } else if (cat === 'football' || cat === 'ba_legs') {
        lowerFootball += sets;
        dayFb += sets;
        totalSets += sets;
      }
      if (def?.cervicalSafeSwapId) {
        cervical += sets;
      }
    }

    days[d] = { sa: daySa, ba: dayBa, football: dayFb, physio: dayPhysio };
  }

  const pushPullRatio =
    pullSets > 0
      ? Number((pushSets / pullSets).toFixed(2))
      : pushSets > 0
        ? pushSets
        : 1;

  return {
    straightArm,
    bentArm,
    core,
    lowerFootball,
    cervical,
    pushPullRatio,
    totalSets,
    days,
  };
}

/**
 * Generates a 24-week 3:1 sawtooth series for the pure-SVG WaveProgressionChart.
 */
export function buildWaveChartSeries(
  program: CompiledProgram,
  slotType?: DaySlotType
): WavePoint[] {
  return program.weeks.map((week) => {
    let totalSets = 0;
    const scoreSamples: number[] = [];

    for (const d of ALL_DAYS) {
      const plan = week.days[d];
      if (slotType && plan.slotType !== slotType) continue;
      if (
        !slotType &&
        (plan.slotType === 'rest' || plan.slotType === 'football_match')
      ) {
        continue;
      }
      for (const rx of plan.prescriptions) {
        totalSets += rx.sets;
        const rpeMatch = rx.intensity.match(/RPE\s*([0-9]+(?:\.[0-9]+)?)/i);
        if (rpeMatch) {
          scoreSamples.push(Number(rpeMatch[1]));
        }
      }
    }

    const stageDefault =
      week.waveStage === 'accumulation'
        ? 8.0
        : week.waveStage === 'volume'
          ? 8.5
          : week.waveStage === 'peak'
            ? 9.0
            : 7.0;
    const avgIntensityScore =
      scoreSamples.length > 0
        ? Number(
            (
              scoreSamples.reduce((a, b) => a + b, 0) / scoreSamples.length
            ).toFixed(2)
          )
        : stageDefault;

    return {
      weekNumber: week.weekNumber,
      phaseNumber: week.phaseNumber,
      waveStage: week.waveStage,
      totalSets,
      isDeload: week.isDeload,
      avgIntensityScore,
    };
  });
}

/**
 * Returns deduped, verified lateral/equipment and cervical-safe swap IDs for an exercise.
 * When `equipmentAvailable` is provided, excludes swaps requiring unowned equipment.
 */
export function getLateralSwaps(
  exerciseId: string,
  equipmentAvailable?: EquipmentTag[]
): string[] {
  const def = EXERCISE_DB[exerciseId];
  if (!def) return [];
  const candidates = [
    ...(def.altSwapIds ?? []),
    ...(def.cervicalSafeSwapId ? [def.cervicalSafeSwapId] : []),
  ];
  const availableSet =
    equipmentAvailable !== undefined
      ? new Set<EquipmentTag>([...equipmentAvailable, 'none', 'floor'])
      : null;
  const seen = new Set<string>([exerciseId]);
  const out: string[] = [];
  for (const id of candidates) {
    const candidateDef = EXERCISE_DB[id];
    if (!candidateDef || seen.has(id)) continue;
    if (availableSet && !candidateDef.equipment.every((tag) => availableSet.has(tag))) {
      continue;
    }
    seen.add(id);
    out.push(id);
  }
  return out;
}

/**
 * Deterministic isometric hold progression step (1s on short holds up to 5s on 50s+ holds).
 */
export function holdIncrementSeconds(maxHoldSec: number): number {
  const safe = Number.isFinite(maxHoldSec) ? Math.max(0, maxHoldSec) : 0;
  return Math.max(1, Math.min(5, Math.round(safe / 10)));
}

/**
 * Recommends the next 24-week curated track and primary goal based on current
 * cycle focus and skill progression balance.
 */
export function getNextCycleRecommendation(state: PersistedState): {
  title: string;
  detail: string;
  suggestedTrackId: CuratedTrackId;
  suggestedPrimaryGoal: PrimaryGoalId;
} {
  const { primaryGoal, evaluations, equipmentAvailable } = state.profile;
  const rungOf = (skillId: SkillId) => evaluations[skillId]?.currentRung ?? 0;
  const minimalOnly =
    !equipmentAvailable.includes('parallettes') &&
    !equipmentAvailable.includes('box') &&
    !equipmentAvailable.includes('bench');
  const gearNote = minimalOnly
    ? ' Uses your current floor/wall/bar setup.'
    : '';

  if (primaryGoal === 'hspu') {
    if (rungOf('press_hs') < 4) {
      return {
        title: 'Next Cycle: Press HS + Balance',
        detail: `Convert your HSPU overhead strength into straight-arm Press HS compression and freestanding balance.${gearNote}`,
        suggestedTrackId: 'press_hs_balance',
        suggestedPrimaryGoal: 'press_hs',
      };
    }
    if (rungOf('planche') < 4) {
      return {
        title: 'Next Cycle: Planche + HSPU',
        detail: `Carry your vertical pressing base forward into anterior-delt straight-arm planche lean volume.${gearNote}`,
        suggestedTrackId: 'planche_hspu',
        suggestedPrimaryGoal: 'planche',
      };
    }
    return {
      title: 'Next Cycle: Front Lever + Muscle-Up',
      detail: `Rebalance shoulder health by shifting primary focus to pulling strength and strict bar muscle-ups.${gearNote}`,
      suggestedTrackId: 'front_lever_mu',
      suggestedPrimaryGoal: 'front_lever',
    };
  }

  if (primaryGoal === 'press_hs') {
    if (rungOf('planche') < 4) {
      return {
        title: 'Next Cycle: Planche + HSPU',
        detail: `Build on your Press HS straight-arm shoulder prep with focused protraction and planche progression.${gearNote}`,
        suggestedTrackId: 'planche_hspu',
        suggestedPrimaryGoal: 'planche',
      };
    }
    return {
      title: 'Next Cycle: HSPU + Press HS',
      detail: `Pair bent-arm vertical pressing back in as primary while holding Press HS gains steady.${gearNote}`,
      suggestedTrackId: 'hspu_press',
      suggestedPrimaryGoal: 'hspu',
    };
  }

  if (primaryGoal === 'front_lever') {
    if (rungOf('planche') < 4) {
      return {
        title: 'Next Cycle: Planche + HSPU',
        detail: `Balance a heavy pulling cycle with straight-arm pushing protraction and vertical pressing power.${gearNote}`,
        suggestedTrackId: 'planche_hspu',
        suggestedPrimaryGoal: 'planche',
      };
    }
    return {
      title: 'Next Cycle: HSPU + Press HS',
      detail: `Shift primary volume to overhead bent-arm and compression pressing while maintaining FL.${gearNote}`,
      suggestedTrackId: 'hspu_press',
      suggestedPrimaryGoal: 'hspu',
    };
  }

  if (primaryGoal === 'planche') {
    if (rungOf('front_lever') < 4) {
      return {
        title: 'Next Cycle: Front Lever + Muscle-Up',
        detail: `Restore push:pull tendon balance with straight-arm pulling and explosive muscle-up transitions.${gearNote}`,
        suggestedTrackId: 'front_lever_mu',
        suggestedPrimaryGoal: 'front_lever',
      };
    }
    return {
      title: 'Next Cycle: Press HS + Balance',
      detail: `Channel planche shoulder strength into stacked compression presses and quiet freestanding line.${gearNote}`,
      suggestedTrackId: 'press_hs_balance',
      suggestedPrimaryGoal: 'press_hs',
    };
  }

  // primaryGoal === 'muscle_up'
  if (rungOf('front_lever') < 4) {
    return {
      title: 'Next Cycle: Front Lever + Muscle-Up',
      detail: `Convert explosive high-pull strength into straight-arm front lever tension while keeping MU crisp.${gearNote}`,
      suggestedTrackId: 'front_lever_mu',
      suggestedPrimaryGoal: 'front_lever',
    };
  }
  return {
    title: 'Next Cycle: HSPU + Press HS',
    detail: `Build balanced vertical pushing strength and overhead control after a pulling-heavy MU cycle.${gearNote}`,
    suggestedTrackId: 'hspu_press',
    suggestedPrimaryGoal: 'hspu',
  };
}

/**
 * Applies a curated track preset cleanly without wiping workout logs, GtG logs,
 * evaluations, PR history, or pinned exercises.
 */
export function applyCuratedTrack(
  state: PersistedState,
  track: CuratedTrack
): PersistedState {
  const nowIso = new Date().toISOString();
  const nextGoals = { ...state.profile.goals };
  for (const skillId of Object.keys(nextGoals) as SkillId[]) {
    nextGoals[skillId] = {
      ...nextGoals[skillId],
      role: track.roles[skillId] ?? nextGoals[skillId].role,
    };
  }
  nextGoals[track.primaryGoal] = {
    ...nextGoals[track.primaryGoal],
    skillId: track.primaryGoal,
    role: 'primary',
  };
  if (track.secondaryGoal) {
    nextGoals[track.secondaryGoal] = {
      ...nextGoals[track.secondaryGoal],
      skillId: track.secondaryGoal,
      role: 'secondary',
    };
  }

  return {
    ...state,
    profile: {
      ...state.profile,
      goals: nextGoals,
      primaryGoal: track.primaryGoal,
      secondaryGoal: track.secondaryGoal,
      equipmentAvailable: track.equipmentOverride
        ? [...track.equipmentOverride]
        : [...state.profile.equipmentAvailable],
      updatedAt: nowIso,
    },
    dayScheduleOverride: track.scheduleOverride
      ? { ...track.scheduleOverride }
      : state.dayScheduleOverride,
    updatedAt: nowIso,
  };
}

export interface PriorityRecommendation {
  recommendedPrimary: PrimaryGoalId;
  recommendedSecondary: PrimaryGoalId;
  headline: string;
  rationale: string;
  gtgTip: string;
  shouldSuggestChange: boolean;
}

/**
 * Pure benchmark-aware coach advisor that recommends the highest-ROI primary
 * and secondary skill priority for the athlete's current strength, balance,
 * mobility, and tendon profile (zero tracking clutter or mutation).
 */
export function recommendSkillPriority(
  profile: AthleteProfile
): PriorityRecommendation {
  const b = profile.benchmarks;
  const rungOf = (skillId: SkillId) => profile.evaluations[skillId]?.currentRung ?? 0;

  const hspuRung = rungOf('hspu');
  const pressRung = rungOf('press_hs');
  const flRung = rungOf('front_lever');
  const plRung = rungOf('planche');

  const wallHsSec = b.wallHandstandSec ?? 0;
  const freeHsSec = b.freestandingHandstandSec ?? 0;
  const catchPct = b.hsCatchRatePct ?? 0;
  const pullBaseOk =
    (b.weightedPullUpKg ?? 0) >= 12 || (b.maxPullUps ?? 0) >= 10;
  const dipBaseOk =
    (b.weightedDipKg ?? 0) >= 12 || (b.maxDips ?? 0) >= 12;
  const pancakeReady = b.hamstringsFlexible === true;
  const pressNotYetLifted = b.canStraddlePressLift !== true || pressRung < 3;

  // 1) Tier 3 keystone: overhead base + unlifted press (closed-leg pike or straddle) + early HS
  if (
    pressNotYetLifted &&
    wallHsSec >= 30 &&
    (profile.closedLegMode !== false || pancakeReady) &&
    pullBaseOk &&
    dipBaseOk
  ) {
    const pressLabel = profile.closedLegMode !== false ? 'Pike Press HS' : 'Press to Handstand';
    const hsNote =
      freeHsSec < 15
        ? `${freeHsSec}s freestanding HS${catchPct ? ` (${catchPct}% catch)` : ''} is the shared bottleneck`
        : `${wallHsSec}s wall HS overhead base is already ready`;
    const hipNote = b.hipFlexorTight
      ? ', and active compression closes tight hip flexors'
      : '';
    return {
      recommendedPrimary: 'press_hs',
      recommendedSecondary: 'hspu',
      headline: `Unlock Tier 3: ${pressLabel} + HSPU`,
      rationale: `Your +pull/+dip base is ready for Tier 3 unlocks before Tier 4–5 Planche/Full FL: ${hsNote}${hipNote}. Building HSPU + ${pressLabel} feeds straight-arm Planche readiness with less C5–C7 load.`,
      gtgTip:
        'Smart GtG: HS kick-ups daily; Tuck Planche paused on SA days (48h tendon guard).',
      shouldSuggestChange: profile.primaryGoal !== 'press_hs',
    };
  }

  // 2) Pulling base lagging behind pushing skills
  if (!pullBaseOk || flRung + 2 <= Math.min(hspuRung, plRung)) {
    return {
      recommendedPrimary: 'front_lever',
      recommendedSecondary: 'muscle_up',
      headline: 'Rebalance with Front Lever First',
      rationale:
        'Pulling leverage trails your pressing base. Prioritizing straight-arm FL holds plus explosive pulls restores push:pull tendon balance and unlocks strict muscle-ups faster.',
      gtgTip:
        'Daily GtG: HS kick-ups + light scapular depression hangs; keep pulling sub-max.',
      shouldSuggestChange: profile.primaryGoal !== 'front_lever',
    };
  }

  // 3) Freestanding HS solid (10s+) and bent-arm HSPU still early
  if (hspuRung < 4 && freeHsSec >= 10) {
    return {
      recommendedPrimary: 'hspu',
      recommendedSecondary: 'press_hs',
      headline: 'Drive Tier 3 HSPU + Press Keystone',
      rationale:
        'With stable freestanding balance unlocked, prioritizing strict HSPU force paired with Press-to-HS builds the strongest upstream bridge into Tier 4–5 Planche.',
      gtgTip:
        'Smart GtG: freestanding HS holds daily; Tuck Planche only on BA/Rest days.',
      shouldSuggestChange: profile.primaryGoal !== 'hspu',
    };
  }

  // 4) Tier 3 Press HS + HSPU unlocked -> graduate primary to Tier 4-5 Planche
  if (pressRung >= 4 && hspuRung >= 4 && plRung < 4) {
    return {
      recommendedPrimary: 'planche',
      recommendedSecondary: 'hspu',
      headline: 'Advance Primary to Tier 4–5 Planche',
      rationale:
        'Tier 3 HSPU and Press HS already built your stacked wrist and straight-arm shoulder armor. Moving Planche to primary lets you push lean cm and W2–3 combos safely.',
      gtgTip:
        'Smart GtG: HS kick-ups daily — keep Tuck Planche off SA days (48h tendon guard).',
      shouldSuggestChange: profile.primaryGoal !== 'planche',
    };
  }

  // 5) High-level cycle rotation
  if (hspuRung >= 5 && pressRung >= 5 && flRung < 5) {
    return {
      recommendedPrimary: 'front_lever',
      recommendedSecondary: 'muscle_up',
      headline: 'Rotate to Tier 4 Front Lever + MU',
      rationale:
        'Vertical pressing and compression are well developed. Rotating a primary cycle onto Front Lever protects shoulder balance and unlocks advanced lever pulling.',
      gtgTip:
        'Daily GtG: freestanding HS maintenance (4×10–15s) to hold balance effortlessly.',
      shouldSuggestChange: profile.primaryGoal !== 'front_lever',
    };
  }

  return {
    recommendedPrimary: 'hspu',
    recommendedSecondary: 'press_hs',
    headline: 'Keep Tier 3 HSPU + Press HS Paired',
    rationale:
      'Pairing bent-arm HSPU strength with straight-arm Press HS compression maximizes carryover into Tier 4–5 Planche with low weekly joint clash.',
    gtgTip:
      'Smart GtG: HS kick-ups daily; Tuck Planche rotates onto BA/Rest days.',
    shouldSuggestChange: profile.primaryGoal !== 'hspu',
  };
}

/**
 * Resolves today's effective DaySlotType, giving priority to any 1-day
 * temporary override (e.g., "Train Anyway" or single-day swap) for today's
 * local calendar date before falling back to the recurring weekly schedule.
 */
export function resolveTodaySlotType(
  schedule: Record<DayIndex, DaySlotType>,
  todayIndex: DayIndex,
  todayDateKey: string,
  tempDayOverrides?: Record<string, DaySlotType>
): DaySlotType {
  return tempDayOverrides?.[todayDateKey] ?? schedule[todayIndex];
}

