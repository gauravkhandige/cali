import { EXERCISE_DB } from '../data/exerciseDb';
import { getLadderRung } from '../data/skillLadders';
import type {
  AthleteProfile,
  ClimbPoint,
  CoachingStatus,
  CompiledProgram,
  CuratedTrack,
  CuratedTrackId,
  DayIndex,
  DaySlotType,
  DayWorkoutLog,
  EquipmentTag,
  GtGSkillItem,
  HeatmapDay,
  IntensityMode,
  PersistedState,
  PrimaryGoalId,
  ScheduleWarning,
  SessionFeedback,
  SkillId,
  SkillPrereqChip,
  WavePoint,
  WeekPlan,
  WeeklyLoadMap,
  WorkoutDayPlan,
} from '../types/training';
import { DAY_NAMES_SHORT, getLocalDateKey } from '../utils/dateUtils';
import { calculatePrilepin, evaluateReadiness } from './prilepin';

const ALL_DAYS: DayIndex[] = [0, 1, 2, 3, 4, 5, 6];

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function parseLocalDateKey(dateKey: string): Date {
  const parts = dateKey.split('-').map((n) => Number(n));
  if (
    parts.length === 3 &&
    Number.isFinite(parts[0]) &&
    Number.isFinite(parts[1]) &&
    Number.isFinite(parts[2])
  ) {
    return new Date(parts[0], parts[1] - 1, parts[2], 12, 0, 0, 0);
  }
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12, 0, 0, 0);
}

function shiftDateKey(baseDateKey: string, deltaDays: number): string {
  const base = parseLocalDateKey(baseDateKey);
  const shifted = new Date(
    base.getFullYear(),
    base.getMonth(),
    base.getDate() + deltaDays,
    12,
    0,
    0,
    0
  );
  return getLocalDateKey(shifted);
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

  const updatedEvaluations: PersistedState['profile']['evaluations'] = {
    ...state.profile.evaluations,
    [skillId]: {
      ...currentEval,
      skillId,
      currentRung: nextRung,
      readyToGraduate: false,
      evaluatedAt: todayKey,
    },
  };

  // Recalibrate matching GtG items cleanly
  const updatedGtgItems: GtGSkillItem[] = state.gtgItems.map((item) => {
    if (item.skillId !== skillId || !rungData) return item;
    const baseMax = rungData.isIsometric
      ? Math.max(6, Math.round((rungData.targetHoldSec ?? 12) * 0.65))
      : Math.max(1, Math.round((rungData.targetReps ?? 4) * 0.7));
    const dosed = calculatePrilepin(baseMax, rungData.isIsometric, 'grease_the_groove');
    return {
      ...item,
      exerciseId: rungData.exerciseId,
      label: rungData.label,
      isIsometric: rungData.isIsometric,
      targetHoldSec: rungData.isIsometric ? dosed.perSetTarget : undefined,
      targetReps: rungData.isIsometric ? undefined : dosed.perSetTarget,
      cue: rungData.isIsometric
        ? `${dosed.perSetTarget}s sub-max holds (RPE ≤ 6), crisp form.`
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
 * vertical Skill Tree in EvaluateView.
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
 * Maps 1-tap post-session feedback into a concrete next-session recommendation
 * aware of the athlete's current intensity mode.
 */
export function getSessionFeedbackSuggestion(
  feedback: SessionFeedback,
  currentIntensity: IntensityMode
): {
  title: string;
  detail: string;
  action:
    | 'intensity_cervical'
    | 'intensity_moderate'
    | 'regress_tip'
    | 'progress_tip'
    | 'hold_steady';
} {
  if (feedback === 'too_easy') {
    if (currentIntensity === 'moderate') {
      return {
        title: 'Ready for 100% Full Send',
        detail:
          'Session felt light at -1 set. Keep form strict and step up volume or +1 rep next session.',
        action: 'progress_tip',
      };
    }
    if (currentIntensity === 'cervical_safe') {
      return {
        title: 'Crisp cervical-safe control',
        detail:
          'Easy margin today — add +1 rep or tighter tempo while keeping neck unloaded.',
        action: 'progress_tip',
      };
    }
    return {
      title: 'Ready to progress',
      detail:
        'Clean surplus — add +1 rep, +1–2s hold (≤82% SA max), or test graduation gate after W4.',
      action: 'progress_tip',
    };
  }

  if (feedback === 'dialed_in') {
    return {
      title: 'Sweet spot — hold steady',
      detail: 'Target RPE hit cleanly. Keep riding the 3:1 wave next session.',
      action: 'hold_steady',
    };
  }

  if (feedback === 'too_hard') {
    if (currentIntensity === 'full') {
      return {
        title: 'Switch to Moderate (-1 set)',
        detail:
          'Grindy effort builds tendon debt. Drop to Moderate (-1 set/exercise) until energy rebounds.',
        action: 'intensity_moderate',
      };
    }
    return {
      title: 'Take a regression step',
      detail:
        'Still heavy on reduced volume — use a heavier band or step back 1 rung for 1–2 sessions.',
      action: 'regress_tip',
    };
  }

  // feedback === 'tight'
  if (currentIntensity !== 'cervical_safe') {
    return {
      title: 'Switch to Cervical-Safe',
      detail:
        'Joint/neck tightness flagged — swap heavy overhead/axial loads to cervical-safe options now.',
      action: 'intensity_cervical',
    };
  }
  return {
    title: 'Ease back & prioritize physio',
    detail:
      'Already cervical-safe — lighten assistance, stop short of tightness, and complete PM physio.',
    action: 'regress_tip',
  };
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
 * Builds a local-timezone-safe N-week OLED consistency heatmap ending on `todayDateKey`.
 */
export function computeConsistencyHeatmap(
  state: PersistedState,
  todayDateKey: string,
  weeks = 12
): HeatmapDay[] {
  const totalDays = Math.max(7, Math.round(weeks) * 7);
  const result: HeatmapDay[] = [];

  for (let i = totalDays - 1; i >= 0; i--) {
    const dateKey = shiftDateKey(todayDateKey, -i);
    const workout = state.workoutLogs[dateKey];
    const gtgEntries = state.gtgLogs[dateKey] ?? [];
    const workoutSets = workout
      ? Object.values(workout.sets).reduce(
          (sum, list) => sum + list.filter((s) => s.completed).length,
          0
        )
      : 0;
    const hasWorkout = Boolean(workout && (workout.completed || workoutSets > 0));
    const hasGtg = gtgEntries.length > 0;
    const count = workoutSets + gtgEntries.length;

    let level: 0 | 1 | 2 | 3 | 4 = 0;
    if (workout?.completed && hasGtg) {
      level = 4;
    } else if (workout?.completed) {
      level = 3;
    } else if (workoutSets >= 6 || gtgEntries.length >= 6) {
      level = 2;
    } else if (hasWorkout || hasGtg) {
      level = 1;
    }

    result.push({
      dateKey,
      count,
      level,
      isToday: dateKey === todayDateKey,
      hasWorkout,
      hasGtg,
    });
  }

  return result;
}

/**
 * Computes active streak, best historical streak, total completed sessions,
 * and total logged GtG micro-sets using local calendar keys.
 */
export function computeCurrentStreak(
  state: PersistedState,
  todayDateKey: string
): {
  currentDays: number;
  bestDays: number;
  totalSessions: number;
  totalGtgSets: number;
} {
  const activeDates = new Set<string>();
  let totalSessions = 0;

  for (const [key, log] of Object.entries(state.workoutLogs)) {
    const doneSets = Object.values(log.sets).reduce(
      (sum, list) => sum + list.filter((s) => s.completed).length,
      0
    );
    if (log.completed) totalSessions += 1;
    if (/^\d{4}-\d{2}-\d{2}$/.test(key) && (log.completed || doneSets > 0)) {
      activeDates.add(key);
    }
  }

  let totalGtgSets = 0;
  for (const [dateKey, entries] of Object.entries(state.gtgLogs)) {
    totalGtgSets += entries.length;
    if (/^\d{4}-\d{2}-\d{2}$/.test(dateKey) && entries.length > 0) {
      activeDates.add(dateKey);
    }
  }

  // Current streak (allow continuing through yesterday if nothing logged yet today)
  let currentDays = 0;
  const startOffset = activeDates.has(todayDateKey) ? 0 : -1;
  for (let offset = startOffset; offset >= -365; offset--) {
    const dk = shiftDateKey(todayDateKey, offset);
    if (activeDates.has(dk)) {
      currentDays += 1;
    } else {
      break;
    }
  }

  // Best historical streak
  const sortedDates = [...activeDates].sort();
  let bestDays = 0;
  let running = 0;
  let prevKey: string | null = null;
  for (const dk of sortedDates) {
    if (prevKey !== null && shiftDateKey(prevKey, 1) === dk) {
      running += 1;
    } else {
      running = 1;
    }
    if (running > bestDays) bestDays = running;
    prevKey = dk;
  }

  return { currentDays, bestDays, totalSessions, totalGtgSets };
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
 * Formats a completed or in-progress session into a clean shareable text block.
 */
export function formatWorkoutSummaryText(
  dayPlan: WorkoutDayPlan,
  log: DayWorkoutLog | undefined,
  phaseNumber: number,
  weekNumber: number,
  dateKey: string
): string {
  const lines: string[] = [
    `Calisthenics OS · P${phaseNumber} W${weekNumber} (${dateKey})`,
    `${dayPlan.title}`,
  ];

  if (log?.sessionFeel) {
    const feelLabel =
      log.sessionFeel === 'crisp'
        ? 'Crisp'
        : log.sessionFeel === 'solid'
          ? 'Solid'
          : 'Grind';
    lines.push(`Feel: ${feelLabel}`);
  }

  lines.push('');

  for (const rx of dayPlan.prescriptions) {
    const completedCount = (log?.sets[rx.id] ?? []).filter((s) => s.completed).length;
    const doneMark = completedCount >= rx.sets ? '[✓]' : `[${completedCount}/${rx.sets}]`;
    lines.push(`${doneMark} ${rx.blockLabel} · ${rx.name} — ${rx.setsReps} (${rx.tempoOrHold})`);
  }

  const totalSets = dayPlan.prescriptions.reduce((sum, rx) => sum + rx.sets, 0);
  const doneSets = dayPlan.prescriptions.reduce(
    (sum, rx) =>
      sum + (log?.sets[rx.id] ?? []).filter((s) => s.completed).length,
    0
  );
  lines.push('');
  lines.push(`Completed: ${doneSets}/${totalSets} working sets`);

  return lines.join('\n');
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
 * Deterministic double-progression coaching status combining recent session feedback,
 * evaluationHistory PRs/stalls, and Prilepin readiness gates.
 */
export function getSkillCoachingStatus(
  skillId: SkillId,
  state: PersistedState,
  todayDateKey?: string
): { status: CoachingStatus; reason: string; holdIncrementSec: number } {
  const today = todayDateKey ?? state.lastOpenedDateKey ?? getLocalDateKey();
  const ev = state.profile.evaluations[skillId];
  const currentRung = clamp(Math.round(ev?.currentRung ?? 0), 0, 7);
  const rungData = getLadderRung(skillId, currentRung);
  const holdIncrementSec = holdIncrementSeconds(ev?.maxHoldSec ?? 0);
  const readiness = evaluateReadiness(
    skillId,
    currentRung,
    ev?.maxHoldSec,
    ev?.maxReps,
    state.profile.benchmarks
  );

  // 1. Fatigue guard: 2+ of the 3 most recent feedback-tagged sessions rated too_hard/tight
  const recentFeedbacks = Object.values(state.workoutLogs)
    .filter(
      (log) =>
        log.sessionFeedback !== undefined &&
        (!todayDateKey || log.dateKey <= today)
    )
    .sort((a, b) => b.dateKey.localeCompare(a.dateKey) || b.updatedAtMs - a.updatedAtMs)
    .slice(0, 3)
    .map((log) => log.sessionFeedback);
  const hardOrTightCount = recentFeedbacks.filter(
    (fb) => fb === 'too_hard' || fb === 'tight'
  ).length;
  if (hardOrTightCount >= 2) {
    return {
      status: 'fatigued',
      reason: `${hardOrTightCount} of last ${recentFeedbacks.length} sessions rated Too Hard/Tight — trim volume or hold steady.`,
      holdIncrementSec,
    };
  }

  // Sort evaluation history newest first for stall & recent PR checks
  const skillHistory = (state.evaluationHistory ?? [])
    .filter((entry) => entry.skillId === skillId && (!todayDateKey || entry.dateKey <= today))
    .sort((a, b) => b.dateKey.localeCompare(a.dateKey));

  // 2a. Stall check on 3+ consecutive non-PR evaluation entries with zero rung/hold/rep gain
  if (skillHistory.length >= 3) {
    const last3 = skillHistory.slice(0, 3);
    const hasPr = last3.some((entry) => entry.isPR);
    const gained =
      last3[0].rung > last3[2].rung ||
      (last3[0].maxHoldSec ?? 0) > (last3[2].maxHoldSec ?? 0) ||
      (last3[0].maxReps ?? 0) > (last3[2].maxReps ?? 0);
    if (!hasPr && !gained) {
      return {
        status: 'stalled',
        reason: rungData?.isIsometric
          ? `No PR across last 3 tests — hold steady or add micro +${holdIncrementSec}s step.`
          : 'No PR across last 3 tests — adjust band assistance or drop 1 rep target.',
        holdIncrementSec,
      };
    }
  }

  // 3. Ready gate check
  if (readiness.readyToGraduate || ev?.readyToGraduate === true) {
    return {
      status: 'ready',
      reason: readiness.readyToGraduate
        ? readiness.nextTargetLabel
        : `Ready to advance past R${currentRung}.`,
      holdIncrementSec,
    };
  }

  // 2b. Stall check via 3+ completed workout sessions exercising this skill since the latest PR
  const latestPr = skillHistory.find((entry) => entry.isPR);
  const completedSkillSessions = Object.values(state.workoutLogs).filter((log) => {
    if (!log.completed) return false;
    if (todayDateKey && log.dateKey > today) return false;
    if (latestPr && log.dateKey <= latestPr.dateKey) return false;
    return Object.values(log.sets).some((setList) =>
      setList.some((s) => s.completed && EXERCISE_DB[s.exerciseId]?.skillId === skillId)
    );
  });
  if (completedSkillSessions.length >= 3) {
    return {
      status: 'stalled',
      reason: `${completedSkillSessions.length} completed sessions without a logged PR — re-test or adjust leverage.`,
      holdIncrementSec,
    };
  }

  // 4. Progressing: PR recorded within the trailing 14 days
  const cutoff14d = shiftDateKey(today, -14);
  if (latestPr && latestPr.dateKey >= cutoff14d && latestPr.dateKey <= today) {
    const metric =
      latestPr.maxHoldSec !== undefined
        ? `${latestPr.maxHoldSec}s`
        : latestPr.maxReps !== undefined
          ? `${latestPr.maxReps} ${latestPr.maxReps === 1 ? 'rep' : 'reps'}`
          : `R${latestPr.rung}`;
    return {
      status: 'progressing',
      reason: rungData?.isIsometric
        ? `PR (${metric}) on ${latestPr.dateKey} — next +${holdIncrementSec}s step.`
        : `PR (${metric}) on ${latestPr.dateKey} — keep riding the wave.`,
      holdIncrementSec,
    };
  }

  // 5. Baseline fallback
  return {
    status: 'baseline',
    reason:
      ev?.maxHoldSec !== undefined || ev?.maxReps !== undefined
        ? rungData?.isIsometric
          ? `${readiness.nextTargetLabel} · step +${holdIncrementSec}s`
          : readiness.nextTargetLabel
        : `R${currentRung} baseline — log a test to unlock coaching cues.`,
    holdIncrementSec,
  };
}

/**
 * Builds a monotonic stepped climb series tracking the highest rung started/reached
 * across evaluationHistory and current evaluation (never dips on temporary regressions).
 */
export function buildSkillClimbSeries(
  state: PersistedState,
  skillId: SkillId
): ClimbPoint[] {
  interface RawClimbSample {
    dateKey: string;
    rung: number;
    maxHoldSec?: number;
    maxReps?: number;
    isPR: boolean;
    readyFlag?: boolean;
  }

  const samples: RawClimbSample[] = (state.evaluationHistory ?? [])
    .filter((entry) => entry.skillId === skillId)
    .map((entry) => ({
      dateKey: entry.dateKey,
      rung: clamp(Math.round(entry.rung), 0, 7),
      maxHoldSec: entry.maxHoldSec,
      maxReps: entry.maxReps,
      isPR: entry.isPR,
    }));

  const currentEval = state.profile.evaluations[skillId];
  if (currentEval) {
    samples.push({
      dateKey: currentEval.evaluatedAt || currentEval.dateUnlocked || state.lastOpenedDateKey,
      rung: clamp(Math.round(currentEval.currentRung), 0, 7),
      maxHoldSec: currentEval.maxHoldSec,
      maxReps: currentEval.maxReps,
      isPR: false,
      readyFlag: currentEval.readyToGraduate,
    });
  }

  if (samples.length === 0) return [];

  // Group by dateKey keeping the highest rung reached and best metric on that date
  const byDate = new Map<string, RawClimbSample>();
  for (const s of samples) {
    const existing = byDate.get(s.dateKey);
    if (!existing) {
      byDate.set(s.dateKey, { ...s });
      continue;
    }
    const pickRung = Math.max(existing.rung, s.rung);
    byDate.set(s.dateKey, {
      dateKey: s.dateKey,
      rung: pickRung,
      maxHoldSec:
        existing.maxHoldSec !== undefined || s.maxHoldSec !== undefined
          ? Math.max(existing.maxHoldSec ?? 0, s.maxHoldSec ?? 0)
          : undefined,
      maxReps:
        existing.maxReps !== undefined || s.maxReps !== undefined
          ? Math.max(existing.maxReps ?? 0, s.maxReps ?? 0)
          : undefined,
      isPR: existing.isPR || s.isPR,
      readyFlag: existing.readyFlag || s.readyFlag,
    });
  }

  const ordered = [...byDate.values()].sort((a, b) => a.dateKey.localeCompare(b.dateKey));
  let highWaterRung = 0;

  return ordered.map((sample) => {
    highWaterRung = Math.max(highWaterRung, sample.rung);
    const rungData = getLadderRung(skillId, highWaterRung);
    const readiness = evaluateReadiness(
      skillId,
      sample.rung,
      sample.maxHoldSec,
      sample.maxReps,
      state.profile.benchmarks
    );
    const met = Boolean(
      sample.isPR ||
        sample.readyFlag ||
        readiness.readyToGraduate ||
        (currentEval && highWaterRung < clamp(Math.round(currentEval.currentRung), 0, 7))
    );
    return {
      dateKey: sample.dateKey,
      skillId,
      rung: highWaterRung,
      met,
      label: rungData?.label ?? `R${highWaterRung}`,
    };
  });
}

/**
 * Returns a crisp read-only personal-best badge string for an exercise
 * (e.g. "Best: 12s", "Best: +15kg × 6", "Best: 10 reps") or null when unrecorded.
 */
export function getExerciseBestLabel(
  exerciseId: string,
  state: PersistedState
): string | null {
  const def = EXERCISE_DB[exerciseId];
  if (!def) return null;
  const b = state.profile.benchmarks;

  const formatReps = (reps: number) =>
    `Best: ${reps} ${reps === 1 ? 'rep' : 'reps'}`;

  // Weighted / benchmark-specific direct mappings
  if (exerciseId === 'w_pullup') {
    if (b.weightedPullUpKg && b.weightedPullUpKg > 0) {
      return b.weightedPullUpReps
        ? `Best: +${b.weightedPullUpKg}kg × ${b.weightedPullUpReps}`
        : `Best: +${b.weightedPullUpKg}kg`;
    }
    return b.maxPullUps && b.maxPullUps > 0 ? formatReps(b.maxPullUps) : null;
  }
  if (exerciseId === 'w_dip') {
    if (b.weightedDipKg && b.weightedDipKg > 0) {
      return b.weightedDipReps
        ? `Best: +${b.weightedDipKg}kg × ${b.weightedDipReps}`
        : `Best: +${b.weightedDipKg}kg`;
    }
    return b.maxDips && b.maxDips > 0 ? formatReps(b.maxDips) : null;
  }
  if (exerciseId === 'w_decline_pushup') {
    if (b.weightedDeclinePushUpKg && b.weightedDeclinePushUpKg > 0) {
      return `Best: +${b.weightedDeclinePushUpKg}kg`;
    }
    return b.maxPushUps && b.maxPushUps > 0 ? formatReps(b.maxPushUps) : null;
  }

  // Skill evaluation + evaluationHistory lookup (strictly rung-matched when rung is defined)
  let bestHold = 0;
  let bestReps = 0;
  if (def.skillId) {
    const ev = state.profile.evaluations[def.skillId];
    if (ev && (def.rung === undefined || ev.currentRung === def.rung)) {
      if (typeof ev.maxHoldSec === 'number' && ev.maxHoldSec > bestHold) {
        bestHold = ev.maxHoldSec;
      }
      if (typeof ev.maxReps === 'number' && ev.maxReps > bestReps) {
        bestReps = ev.maxReps;
      }
    }
    for (const entry of state.evaluationHistory ?? []) {
      if (entry.skillId !== def.skillId) continue;
      if (def.rung !== undefined && entry.rung !== def.rung) continue;
      if (typeof entry.maxHoldSec === 'number' && entry.maxHoldSec > bestHold) {
        bestHold = entry.maxHoldSec;
      }
      if (typeof entry.maxReps === 'number' && entry.maxReps > bestReps) {
        bestReps = entry.maxReps;
      }
    }
  }

  // Exercise-specific benchmark fallbacks
  if (
    (exerciseId === 'hspu_pike_floor' ||
      exerciseId === 'hspu_pike_elevated' ||
      exerciseId === 'hspu_parallette_box_pike') &&
    b.pikePushUpReps &&
    b.pikePushUpReps > bestReps
  ) {
    bestReps = b.pikePushUpReps;
  } else if (exerciseId === 'hspu_wall_full' && b.wallHspuReps && b.wallHspuReps > bestReps) {
    bestReps = b.wallHspuReps;
  } else if (exerciseId === 'hs_wall_chest' && b.wallHandstandSec && b.wallHandstandSec > bestHold) {
    bestHold = b.wallHandstandSec;
  } else if (
    exerciseId === 'hs_freestanding_hold' &&
    b.freestandingHandstandSec &&
    b.freestandingHandstandSec > bestHold
  ) {
    bestHold = b.freestandingHandstandSec;
  } else if (exerciseId === 'hollow_body_rock' && b.hollowBodyHoldSec && b.hollowBodyHoldSec > bestHold) {
    bestHold = b.hollowBodyHoldSec;
  } else if (exerciseId === 'lsit_parallettes' && b.lSitHoldSec && b.lSitHoldSec > bestHold) {
    bestHold = b.lSitHoldSec;
  } else if (exerciseId === 'bl_skin_the_cat' && b.skinTheCatReps && b.skinTheCatReps > bestReps) {
    bestReps = b.skinTheCatReps;
  } else if (exerciseId === 'bl_german_hang' && b.germanHangSec && b.germanHangSec > bestHold) {
    bestHold = b.germanHangSec;
  } else if (exerciseId === 'ring_support_rto' && b.ringSupportHoldSec && b.ringSupportHoldSec > bestHold) {
    bestHold = b.ringSupportHoldSec;
  } else if (
    (exerciseId === 'fl_scap_depress_hang' || exerciseId === 'bar_hang_hollow') &&
    b.deadHangSec &&
    b.deadHangSec > bestHold
  ) {
    bestHold = b.deadHangSec;
  }

  if (def.isIsometric) {
    if (bestHold > 0) return `Best: ${bestHold}s`;
    if (bestReps > 0) return formatReps(bestReps);
  } else {
    if (bestReps > 0) return formatReps(bestReps);
    if (exerciseId === 'hs_kickup_drill' && b.hsCatchRatePct && b.hsCatchRatePct > 0) {
      return `Best: ${b.hsCatchRatePct}% catch`;
    }
    if (bestHold > 0) return `Best: ${bestHold}s`;
  }

  return null;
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
