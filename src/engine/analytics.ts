import { EXERCISE_DB } from '../data/exerciseDb';
import { getLadderRung } from '../data/skillLadders';
import type {
  CompiledProgram,
  DayIndex,
  DaySlotType,
  DayWorkoutLog,
  GtGSkillItem,
  HeatmapDay,
  PersistedState,
  ScheduleWarning,
  SkillId,
  WavePoint,
  WeekPlan,
  WeeklyLoadMap,
  WorkoutDayPlan,
} from '../types/training';
import { DAY_NAMES_SHORT, getLocalDateKey } from '../utils/dateUtils';
import { calculatePrilepin } from './prilepin';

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
 * Inspects a Mon–Sun weekly schedule (with wrap-around Sun→Mon checks) to flag
 * tendon collisions, match-day overlap, consecutive high-CNS blocks, and zero rest days.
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
      warnings.push({
        severity: 'warn',
        dayIndices: [d, nextD],
        title: `Back-to-back Straight-Arm (${DAY_NAMES_SHORT[d]}/${DAY_NAMES_SHORT[nextD]})`,
        detail:
          'Consecutive SA sessions spike distal biceps & elbow tendon load. Insert BA, Football, or Rest between them.',
      });
    } else if (isBa(cur) && isBa(nxt)) {
      warnings.push({
        severity: 'warn',
        dayIndices: [d, nextD],
        title: `Back-to-back Bent-Arm (${DAY_NAMES_SHORT[d]}/${DAY_NAMES_SHORT[nextD]})`,
        detail:
          'Consecutive BA sessions overlap pressing/pulling fatigue. Separate by 48h when possible.',
      });
    }

    if (
      (cur === 'football_a' && nxt === 'football_match') ||
      (cur === 'football_match' && nxt === 'football_a')
    ) {
      warnings.push({
        severity: 'warn',
        dayIndices: [d, nextD],
        title: `Football Power next to Match (${DAY_NAMES_SHORT[d]}/${DAY_NAMES_SHORT[nextD]})`,
        detail:
          'Option A (Nordics + plyos) directly adjacent to Match Day elevates hamstring/CNS fatigue. Prefer Option B or 48h gap.',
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
    warnings.push({
      severity: 'warn',
      dayIndices: maxRun,
      title: `${maxRun.length} consecutive high-CNS days`,
      detail:
        'Long uninterrupted streaks degrade skill output and tendon recovery. Consider injecting a Rest or Express Prehab day.',
    });
  }

  const restCount = ALL_DAYS.filter((d) => schedule[d] === 'rest').length;
  if (restCount === 0) {
    warnings.push({
      severity: 'info',
      dayIndices: [...ALL_DAYS],
      title: 'No full Rest day scheduled',
      detail:
        'Keep at least 1 dedicated Rest/mobility day per week to consolidate neural adaptations.',
    });
  }

  return warnings;
}

/**
 * Scales daily GtG targets for W4 Neural Deload (~50%) and Match Day (optional rest).
 */
export function getEffectiveGtgTarget(
  item: GtGSkillItem,
  isDeload: boolean,
  daySlotType: DaySlotType
): {
  effectiveSets: number;
  mode: 'full' | 'deload' | 'match_optional';
  note: string;
} {
  if (daySlotType === 'football_match') {
    return {
      effectiveSets: 0,
      mode: 'match_optional',
      note: 'Match day — rest CNS, skip GtG (optional 1 light feeler)',
    };
  }
  if (isDeload) {
    return {
      effectiveSets: Math.max(1, Math.round(item.dailyTargetSets * 0.5)),
      mode: 'deload',
      note: 'W4 Deload — 50% GtG micro-dose to absorb gains',
    };
  }
  return {
    effectiveSets: item.dailyTargetSets,
    mode: 'full',
    note: item.spacingHint,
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
 */
export function getLateralSwaps(exerciseId: string): string[] {
  const def = EXERCISE_DB[exerciseId];
  if (!def) return [];
  const candidates = [
    ...(def.altSwapIds ?? []),
    ...(def.cervicalSafeSwapId ? [def.cervicalSafeSwapId] : []),
  ];
  const seen = new Set<string>([exerciseId]);
  const out: string[] = [];
  for (const id of candidates) {
    if (!seen.has(id) && EXERCISE_DB[id]) {
      seen.add(id);
      out.push(id);
    }
  }
  return out;
}
