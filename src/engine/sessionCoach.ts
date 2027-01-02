import { EXERCISE_DB } from '../data/exerciseDb';
import type {
  DayIndex,
  DaySlotType,
  GtGSkillItem,
  PersistedState,
  ReadinessPreset,
  SkipDayMode,
  SkippedDayRecord,
  TendonFreshnessItem,
  WeekPlan,
  WorkoutDayPlan,
} from '../types/training';
import { DAY_NAMES_SHORT, getLocalDateKey } from '../utils/dateUtils';
import { getEffectiveDaySlot } from './programCompiler';

const ALL_DAYS: DayIndex[] = [0, 1, 2, 3, 4, 5, 6];

const BICEPS_TENDON_PLANCHE_IDS = new Set([
  'pl_planche_lean',
  'pl_tuck',
  'pl_adv_tuck',
  'pl_one_leg',
  'pl_straddle',
  'pl_full',
  'pl_full_pushup',
  'pl_tuck_press',
  'pl_tuck_pushup',
  'pl_zanetti_raise',
]);

const BICEPS_TENDON_BL_IDS = new Set([
  'bl_german_hang',
  'bl_skin_the_cat',
  'bl_tuck',
  'bl_adv_tuck',
  'bl_one_leg',
  'bl_straddle',
  'bl_full',
  'bl_hefesto_neg',
  'ring_pelican_neg',
]);

function isSa(slot: DaySlotType): boolean {
  return slot === 'sa_a' || slot === 'sa_b';
}

function isBa(slot: DaySlotType): boolean {
  return slot === 'ba_a' || slot === 'ba_b';
}

function isGymSlot(slot: DaySlotType): boolean {
  return isSa(slot) || isBa(slot);
}

function isSaExerciseId(exerciseId: string): boolean {
  const cat = EXERCISE_DB[exerciseId]?.category;
  return cat === 'sa_push' || cat === 'sa_pull' || cat === 'sa_skill';
}

function shiftDateKey(dateKey: string, deltaDays: number): string {
  const parts = dateKey.split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) {
    return dateKey;
  }
  const shifted = new Date(parts[0], parts[1] - 1, parts[2] + deltaDays, 12, 0, 0, 0);
  return getLocalDateKey(shifted);
}

/**
 * Checks whether two heavy straight-arm biceps-tendon loads (Planche + Back Lever
 * / Pelican) appear together in the same session.
 */
export function detectBicepsTendonClash(dayPlan: WorkoutDayPlan): string | null {
  const hasPlanche = dayPlan.prescriptions.some((rx) =>
    BICEPS_TENDON_PLANCHE_IDS.has(rx.exerciseId)
  );
  const hasBackLever = dayPlan.prescriptions.some((rx) =>
    BICEPS_TENDON_BL_IDS.has(rx.exerciseId)
  );
  if (hasPlanche && hasBackLever) {
    return 'Planche + Back Lever share peak biceps-tendon load — keep one crisp/sub-maximal or swap to a later day.';
  }
  return null;
}

/**
 * Minimal tendon freshness indicators (dots only, zero silhouettes) derived from
 * the 48h surrounding SA/BA window, current session exercises, optional active
 * GtG items (incl. cross-session Planche/BL biceps clashes), and readiness preset.
 */
export function computeTendonFreshness(
  schedule: Record<DayIndex, DaySlotType>,
  dayIndex: DayIndex,
  dayPlan: WorkoutDayPlan,
  readiness: ReadinessPreset = 'fresh',
  gtgItems?: GtGSkillItem[]
): TendonFreshnessItem[] {
  const prevIdx = ((dayIndex + 6) % 7) as DayIndex;
  const prev2Idx = ((dayIndex + 5) % 7) as DayIndex;
  const prevSlot = schedule[prevIdx];
  const prev2Slot = schedule[prev2Idx];
  const curSlot = dayPlan.slotType;

  const enabledGtg = (gtgItems ?? []).filter((g) => g.enabled);
  const hasSaGtg = enabledGtg.some((g) => isSaExerciseId(g.exerciseId));
  const hasPlancheGtg = enabledGtg.some((g) => BICEPS_TENDON_PLANCHE_IDS.has(g.exerciseId));
  const hasBlGtg = enabledGtg.some((g) => BICEPS_TENDON_BL_IDS.has(g.exerciseId));
  const hasHighRpeMuGtg = enabledGtg.some((g) => g.exerciseId === 'mu_strict_single');

  const hasPlancheSa = dayPlan.prescriptions.some((rx) =>
    BICEPS_TENDON_PLANCHE_IDS.has(rx.exerciseId)
  );
  const hasBlSa = dayPlan.prescriptions.some((rx) =>
    BICEPS_TENDON_BL_IDS.has(rx.exerciseId)
  );
  const crossSessionBicepsClash =
    (hasPlancheGtg && hasBlSa) || (hasBlGtg && hasPlancheSa) || (hasPlancheSa && hasBlSa);

  const hasWristLoad = dayPlan.prescriptions.some((rx) =>
    ['hspu', 'press_hs', 'planche', 'handstand'].includes(rx.skillId ?? '')
  );
  const hasElbowLoad = dayPlan.prescriptions.some((rx) => {
    const ex = EXERCISE_DB[rx.exerciseId];
    return Boolean(ex?.contraindications?.includes('elbows') || isSa(curSlot));
  });
  const hasShoulderLoad = dayPlan.prescriptions.some((rx) =>
    Boolean(EXERCISE_DB[rx.exerciseId]?.contraindications?.includes('shoulders'))
  );
  const hasNeckLoad = dayPlan.prescriptions.some((rx) =>
    Boolean(EXERCISE_DB[rx.exerciseId]?.contraindications?.includes('neck_c5c7'))
  );

  const saIn48h = isSa(prevSlot) || isSa(prev2Slot);

  const elbowStatus: TendonFreshnessItem['status'] =
    readiness === 'tendons_tender' ||
    (isSa(prevSlot) && isSa(curSlot)) ||
    crossSessionBicepsClash ||
    hasHighRpeMuGtg
      ? 'loaded'
      : saIn48h || hasElbowLoad || hasSaGtg
        ? 'moderate'
        : 'fresh';

  const wristStatus: TendonFreshnessItem['status'] =
    readiness === 'tendons_tender' || (hasPlancheGtg && hasWristLoad && isSa(curSlot))
      ? 'loaded'
      : hasWristLoad || hasPlancheGtg
        ? 'moderate'
        : 'fresh';

  const shoulderStatus: TendonFreshnessItem['status'] =
    readiness === 'neck_tight'
      ? 'loaded'
      : (saIn48h || isBa(prevSlot)) && hasShoulderLoad
        ? 'moderate'
        : 'fresh';

  const neckStatus: TendonFreshnessItem['status'] =
    readiness === 'neck_tight'
      ? 'loaded'
      : hasNeckLoad
        ? 'moderate'
        : 'fresh';

  const elbowNote =
    readiness === 'tendons_tender'
      ? 'Trim straight-arm volume today'
      : crossSessionBicepsClash
        ? 'Planche GtG + Back Lever clash — trim GtG'
        : hasHighRpeMuGtg
          ? 'Daily 1RM MU GtG spikes elbow load — use high pulls'
          : isSa(prevSlot) && isSa(curSlot)
            ? 'Back-to-back SA days — trim volume'
            : hasSaGtg
              ? 'SA GtG active — keep holds crisp & spaced'
              : prev2Slot && isSa(prev2Slot) && !isSa(prevSlot)
                ? '48h SA tendon window — warm elbows well'
                : elbowStatus === 'moderate'
                  ? 'Warm up straight arms well'
                  : 'Fresh for full tension';

  return [
    {
      area: 'elbows',
      label: 'Elbows',
      status: elbowStatus,
      note: elbowNote,
    },
    {
      area: 'wrists',
      label: 'Wrists',
      status: wristStatus,
      note:
        wristStatus === 'loaded'
          ? hasPlancheGtg
            ? 'Planche GtG + SA day — use parallettes / trim GtG'
            : 'Use parallettes / lighter lean'
          : wristStatus === 'moderate'
            ? 'Complete 5-min wrist prep'
            : 'Fresh',
    },
    {
      area: 'shoulders',
      label: 'Shoulders',
      status: shoulderStatus,
      note:
        shoulderStatus === 'loaded'
          ? 'Use gentle overhead range'
          : shoulderStatus === 'moderate'
            ? 'Prime rotator cuff first'
            : 'Fresh',
    },
    {
      area: 'neck',
      label: 'C5–C7',
      status: neckStatus,
      note:
        neckStatus === 'loaded'
          ? 'Non-inverted swaps active'
          : neckStatus === 'moderate'
            ? 'Keep neutral gaze; PM physio'
            : 'Calm',
    },
  ];
}

/**
 * Single crisp sentence comparing this week's wave step against last week.
 */
export function getWeekChangeBrief(
  weekPlan: WeekPlan,
  prevWeekPlan?: WeekPlan | null
): string {
  const weekInPhase = ((weekPlan.weekNumber - 1) % 4) + 1;
  if (weekPlan.weekNumber === 1) {
    return 'Week 1 establishes clean base mechanics and movement tension before stepping volume up next week.';
  }
  if (weekPlan.isDeload) {
    return `Compared to Peak W${weekPlan.weekNumber - 1}, working sets drop ~40% so tendons absorb gains ahead of Gate Tests.`;
  }
  if (prevWeekPlan?.isDeload) {
    return `Fresh out of Deload W${prevWeekPlan.weekNumber} — Phase ${weekPlan.phaseNumber} resets at crisp base mechanics.`;
  }
  if (weekInPhase === 2) {
    return `Up from Base W${weekPlan.weekNumber - 1}: adding +1 rep, +2s hold, or density with identical clean form.`;
  }
  return `Up from Build W${weekPlan.weekNumber - 1}: peak wave step — hardest tempo, lighter band, or top load before W4 deload.`;
}

/**
 * Applies today-only ephemeral readiness adjustment to a compiled WorkoutDayPlan.
 * `neck_tight` relies on the effective `cervical_safe` profile override in App.tsx.
 */
export function applyReadinessToDayPlan(
  dayPlan: WorkoutDayPlan,
  preset: ReadinessPreset
): WorkoutDayPlan {
  if (preset === 'fresh' || preset === 'neck_tight') {
    return dayPlan;
  }
  if (!isGymSlot(dayPlan.slotType)) {
    return dayPlan;
  }

  const prescriptions = dayPlan.prescriptions.map((rx) => {
    const isStraightArmWork =
      isSaExerciseId(rx.exerciseId) ||
      (rx.isIsometric && (isSa(dayPlan.slotType) || rx.pairGroup === 'A'));
    const nextSets =
      preset === 'tired'
        ? Math.max(2, rx.sets - 1)
        : isStraightArmWork
          ? Math.max(2, rx.sets - 1)
          : rx.sets;

    const updatedSetsReps =
      nextSets !== rx.sets ? rx.setsReps.replace(/^\d+/, String(nextSets)) : rx.setsReps;

    if (preset === 'tendons_tender' && isStraightArmWork) {
      const reducedHold =
        rx.isIsometric && rx.targetHoldSec
          ? Math.max(2, Math.round(rx.targetHoldSec * 0.8))
          : undefined;
      const finalSetsReps =
        reducedHold && rx.targetHoldSec
          ? updatedSetsReps.replace(`${rx.targetHoldSec}s`, `${reducedHold}s`)
          : updatedSetsReps;
      return {
        ...rx,
        sets: nextSets,
        targetHoldSec: reducedHold ?? rx.targetHoldSec,
        setsReps: finalSetsReps,
        intensity: `${rx.intensity} · Tendon-Easy`,
      };
    }

    if (preset === 'tired' && nextSets !== rx.sets) {
      return {
        ...rx,
        sets: nextSets,
        setsReps: updatedSetsReps,
        intensity: `${rx.intensity} · -1 Set Today`,
      };
    }

    return rx;
  });

  const estDelta = preset === 'tired' ? 8 : 5;
  return {
    ...dayPlan,
    prescriptions,
    estimatedMinutes: Math.max(20, dayPlan.estimatedMinutes - estDelta),
    notes:
      preset === 'tired'
        ? 'Tired preset active for today: -1 working set per block while keeping skill tension crisp.'
        : 'Tendons-tender preset active today: straight-arm volume trimmed (~20%).',
  };
}

export interface SkipDayOption {
  mode: SkipDayMode;
  title: string;
  description: string;
  recommended: boolean;
  targetDayIndex?: DayIndex;
  targetDateKey?: string;
}

function getEffectiveScheduleMap(
  state: PersistedState
): Record<DayIndex, DaySlotType> {
  const out = {} as Record<DayIndex, DaySlotType>;
  for (const d of ALL_DAYS) {
    out[d] = getEffectiveDaySlot(d, state.dayScheduleOverride);
  }
  return out;
}

function hasConsecutiveSameType(
  slots: Record<DayIndex, DaySlotType>,
  dayIndex: DayIndex,
  candidateSlot: DaySlotType
): boolean {
  const prev = slots[((dayIndex + 6) % 7) as DayIndex];
  const next = slots[((dayIndex + 1) % 7) as DayIndex];
  if (isSa(candidateSlot)) return isSa(prev) || isSa(next);
  if (isBa(candidateSlot)) return isBa(prev) || isBa(next);
  return false;
}

/**
 * Finds coach-safe options when skipping a workout day.
 * Football match days remain anchored; never stacks two workouts into one day;
 * respects 36–72h straight-arm spacing.
 */
export function buildSkipDayOptions(
  schedule: Record<DayIndex, DaySlotType>,
  dayIndex: DayIndex,
  dateKey: string
): SkipDayOption[] {
  const missedSlot = schedule[dayIndex];
  const restCandidates = ALL_DAYS.filter(
    (d) => d > dayIndex && schedule[d] === 'rest'
  );
  const safeRestTarget = restCandidates.find(
    (d) => !hasConsecutiveSameType(schedule, d, missedSlot)
  );
  const fallbackRestTarget = restCandidates[0];
  const parkTarget = safeRestTarget ?? fallbackRestTarget;

  // Shift forward: find next day after dayIndex that is non-match
  const shiftCandidates = ALL_DAYS.filter(
    (d) => d > dayIndex && schedule[d] !== 'football_match'
  );
  const nextOpenNonMatch = shiftCandidates[0];

  const options: SkipDayOption[] = [];

  if (nextOpenNonMatch !== undefined && parkTarget !== undefined) {
    options.push({
      mode: 'shift_forward',
      title: 'Shift This Week Forward',
      description: `Moves ${DAY_NAMES_SHORT[dayIndex]} into ${DAY_NAMES_SHORT[nextOpenNonMatch]} and slides later gym days down into ${DAY_NAMES_SHORT[parkTarget]} (Football Match days stay locked).`,
      recommended: true,
      targetDayIndex: nextOpenNonMatch,
      targetDateKey: shiftDateKey(dateKey, nextOpenNonMatch - dayIndex),
    });
  }

  if (parkTarget !== undefined) {
    options.push({
      mode: 'park_rest',
      title: `Park on ${DAY_NAMES_SHORT[parkTarget]} (Rest Day)`,
      description: `Keeps tomorrow untouched and moves today's session to ${DAY_NAMES_SHORT[parkTarget]} so your weekly skill volume stays complete.`,
      recommended: nextOpenNonMatch === undefined,
      targetDayIndex: parkTarget,
      targetDateKey: shiftDateKey(dateKey, parkTarget - dayIndex),
    });
  }

  options.push({
    mode: 'clean_skip',
    title: 'Clean Skip & Recover',
    description:
      'Marks today as Skipped · Recovery with zero guilt. Keeps tomorrow unchanged; light GtG remains optional if you feel fresh.',
    recommended: parkTarget === undefined,
  });

  return options;
}

/**
 * Applies a chosen skip-day strategy cleanly with undo metadata stored in
 * `state.skippedDays[dateKey]`.
 */
export function applySkipDayPlan(
  state: PersistedState,
  dayIndex: DayIndex,
  dateKey: string,
  weekNumber: number,
  mode: SkipDayMode
): PersistedState {
  const schedule = getEffectiveScheduleMap(state);
  const originalSlot = state.tempDayOverrides?.[dateKey] ?? schedule[dayIndex];
  const prevTemp = { ...(state.tempDayOverrides ?? {}) };
  const prevSkipped = { ...(state.skippedDays ?? {}) };

  const previousDateOverride = prevTemp[dateKey];
  const nextTemp: Record<string, DaySlotType> = {
    ...prevTemp,
    [dateKey]: 'rest',
  };

  let movedToDayIndex: DayIndex | undefined;
  let movedToDateKey: string | undefined;
  let previousMovedOverride: DaySlotType | undefined;
  const previousScheduleSnapshot: Record<string, DaySlotType> = {};

  if (mode === 'park_rest') {
    const restCandidates = ALL_DAYS.filter(
      (d) => d > dayIndex && (nextTemp[shiftDateKey(dateKey, d - dayIndex)] ?? schedule[d]) === 'rest'
    );
    const target =
      restCandidates.find((d) => !hasConsecutiveSameType(schedule, d, originalSlot)) ??
      restCandidates[0];
    if (target !== undefined) {
      const targetKey = shiftDateKey(dateKey, target - dayIndex);
      movedToDayIndex = target;
      movedToDateKey = targetKey;
      previousMovedOverride = prevTemp[targetKey];
      nextTemp[targetKey] = originalSlot;
    }
  } else if (mode === 'shift_forward') {
    // Collect movable days after dayIndex up to first rest day (leaving football_match locked!)
    const movableDays: DayIndex[] = [];
    for (let d = (dayIndex + 1) as number; d <= 6; d++) {
      const idx = d as DayIndex;
      const slot = prevTemp[shiftDateKey(dateKey, idx - dayIndex)] ?? schedule[idx];
      if (slot === 'football_match') continue;
      movableDays.push(idx);
      if (slot === 'rest') break;
    }

    if (movableDays.length > 0) {
      // Snapshot before shifting so Undo restores every touched date exactly
      for (const idx of movableDays) {
        const k = shiftDateKey(dateKey, idx - dayIndex);
        if (prevTemp[k] !== undefined) {
          previousScheduleSnapshot[k] = prevTemp[k];
        }
      }

      let carrySlot: DaySlotType = originalSlot;
      movedToDayIndex = movableDays[0];
      movedToDateKey = shiftDateKey(dateKey, movableDays[0] - dayIndex);
      previousMovedOverride = prevTemp[movedToDateKey];

      for (const idx of movableDays) {
        const k = shiftDateKey(dateKey, idx - dayIndex);
        const currentHere = prevTemp[k] ?? schedule[idx];
        nextTemp[k] = carrySlot;
        carrySlot = currentHere;
      }
    }
  }

  const record: SkippedDayRecord = {
    dateKey,
    weekNumber,
    dayIndex,
    originalSlotType: originalSlot,
    mode,
    movedToDateKey,
    movedToDayIndex,
    previousDateOverride,
    previousMovedOverride,
    previousScheduleSnapshot:
      Object.keys(previousScheduleSnapshot).length > 0
        ? previousScheduleSnapshot
        : undefined,
    timestampMs: Date.now(),
  };

  prevSkipped[dateKey] = record;

  return {
    ...state,
    tempDayOverrides: nextTemp,
    skippedDays: prevSkipped,
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Reverses a skipped day cleanly, restoring exact previous tempDayOverrides.
 */
export function undoSkipDay(state: PersistedState, dateKey: string): PersistedState {
  const record = state.skippedDays?.[dateKey];
  if (!record) return state;

  const nextTemp = { ...(state.tempDayOverrides ?? {}) };
  const nextSkipped = { ...(state.skippedDays ?? {}) };

  if (record.previousDateOverride !== undefined) {
    nextTemp[dateKey] = record.previousDateOverride;
  } else {
    delete nextTemp[dateKey];
  }

  if (record.mode === 'park_rest' && record.movedToDateKey) {
    if (record.previousMovedOverride !== undefined) {
      nextTemp[record.movedToDateKey] = record.previousMovedOverride;
    } else {
      delete nextTemp[record.movedToDateKey];
    }
  } else if (record.mode === 'shift_forward') {
    for (let d = (record.dayIndex + 1) as number; d <= 6; d++) {
      const idx = d as DayIndex;
      const k = shiftDateKey(dateKey, idx - record.dayIndex);
      if (record.previousScheduleSnapshot && k in record.previousScheduleSnapshot) {
        nextTemp[k] = record.previousScheduleSnapshot[k];
      } else if (k in nextTemp) {
        delete nextTemp[k];
      }
    }
  }

  delete nextSkipped[dateKey];

  return {
    ...state,
    tempDayOverrides: nextTemp,
    skippedDays: nextSkipped,
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Counts skipped workouts in the specified week number.
 */
export function countSkippedInWeek(
  skippedDays: Record<string, SkippedDayRecord> | undefined,
  weekNumber: number
): number {
  if (!skippedDays) return 0;
  return Object.values(skippedDays).filter((r) => r.weekNumber === weekNumber).length;
}

/**
 * Tendon Readiness Gate for high-torque supinated Planche / Maltese / Hefesto prep.
 * Unlocked strictly when Back Lever >= Rung 4 AND `tendons_tender` is inactive.
 */
export function isSupinatedTorqueUnlocked(
  evaluations: PersistedState['profile']['evaluations'],
  readiness: ReadinessPreset = 'fresh'
): boolean {
  const blRung = evaluations.back_lever?.currentRung ?? 0;
  return blRung >= 4 && readiness !== 'tendons_tender';
}

export interface SmartGtgRotationResult {
  effectiveSets: number;
  mode: 'full' | 'deload' | 'match_optional' | 'paused_sa_guard';
  paused: boolean;
  reason: string;
}

/**
 * Smart 48h tendon-budget GtG rotation:
 * - SA days (`sa_a` / `sa_b`): pauses Tuck/Planche GtG under 48h tendon guard (unless overridden)
 *   while keeping Freestanding HS kick-ups & explosive high pulls active.
 * - BA / Rest days: enables HS + Low-Parallette Tuck Planche (40–50% crisp holds) + high pulls.
 * - Match / W4 Deload days: tapers sets with 1-tap override.
 */
export function getSmartGtgRotation(
  item: GtGSkillItem,
  daySlotType: DaySlotType,
  isDeload: boolean,
  overrideFull = false,
  includeItemOverride = false
): SmartGtgRotationResult {
  const isPlancheGtg =
    item.skillId === 'planche' || BICEPS_TENDON_PLANCHE_IDS.has(item.exerciseId);

  if (isSa(daySlotType) && isPlancheGtg && !includeItemOverride && !overrideFull) {
    return {
      effectiveSets: 0,
      mode: 'paused_sa_guard',
      paused: true,
      reason: 'Paused on SA day (48h tendon guard)',
    };
  }

  const fullTarget = Math.max(1, item.dailyTargetSets);
  if (overrideFull || includeItemOverride) {
    const sets = includeItemOverride && isPlancheGtg ? Math.min(4, fullTarget) : fullTarget;
    return {
      effectiveSets: sets,
      mode: 'full',
      paused: false,
      reason: isSa(daySlotType) && isPlancheGtg
        ? 'Override active — 40–50% crisp holds only'
        : daySlotType === 'football_match'
          ? 'Override active — full GtG on match day (RPE ≤ 6)'
          : isDeload
            ? 'Override active — full GtG on deload week (keep crisp)'
            : item.spacingHint,
    };
  }

  if (daySlotType === 'football_match') {
    const matchSets = Math.min(2, Math.max(1, Math.round(fullTarget * 0.35)));
    return {
      effectiveSets: matchSets,
      mode: 'match_optional',
      paused: false,
      reason: `Match day — ${matchSets} light crisp feeler set${matchSets === 1 ? '' : 's'} (stop fresh)`,
    };
  }

  if (isDeload) {
    const deloadSets = Math.max(1, Math.round(fullTarget * 0.5));
    return {
      effectiveSets: deloadSets,
      mode: 'deload',
      paused: false,
      reason: 'W4 Deload — ~50% GtG micro-dose to absorb gains',
    };
  }

  return {
    effectiveSets: fullTarget,
    mode: 'full',
    paused: false,
    reason:
      isPlancheGtg && (isBa(daySlotType) || daySlotType === 'rest')
        ? '40–50% crisp holds · stop fresh · 45–60m apart'
        : item.spacingHint,
  };
}

