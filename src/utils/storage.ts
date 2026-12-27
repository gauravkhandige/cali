import { createDefaultState } from '../data/defaults';
import { EXERCISE_DB } from '../data/exerciseDb';
import {
  SCHEMA_VERSION,
  STORAGE_KEY,
  type BackupPreview,
  type BandLevel,
  type CompiledProgram,
  type DayIndex,
  type DaySlotType,
  type DayWorkoutLog,
  type EquipmentTag,
  type GtGLogEntry,
  type GtGSkillItem,
  type IntensityMode,
  type PersistedState,
  type PrimaryGoalId,
  type SessionFeel,
  type SessionFeedback,
  type SetLogEntry,
  type SkillEvaluation,
  type SkillId,
  type SkillPrEntry,
  type TabId,
} from '../types/training';
import { DAY_NAMES_SHORT, getLocalDateKey } from './dateUtils';

const DATE_KEY_RE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_EVALUATION_HISTORY = 500;
const MAX_PINNED_EXERCISES = 100;
const VALID_HS_WOBBLES = new Set<'low' | 'med' | 'high'>(['low', 'med', 'high']);

const VALID_PRIMARY_GOALS = new Set<PrimaryGoalId>([
  'hspu',
  'press_hs',
  'front_lever',
  'planche',
  'muscle_up',
]);

const VALID_SKILLS = new Set<SkillId>([
  'hspu',
  'press_hs',
  'front_lever',
  'planche',
  'back_lever',
  'handstand',
  'muscle_up',
]);

const VALID_INTENSITY_MODES = new Set<IntensityMode>([
  'full',
  'moderate',
  'cervical_safe',
]);

const VALID_BAND_LEVELS = new Set<BandLevel>([
  'heavy',
  'medium',
  'light',
  'none',
]);

const VALID_SESSION_FEELS = new Set<SessionFeel>(['crisp', 'solid', 'grind']);

const VALID_SESSION_FEEDBACKS = new Set<SessionFeedback>([
  'too_easy',
  'dialed_in',
  'too_hard',
  'tight',
]);

const VALID_EQUIPMENT = new Set<EquipmentTag>([
  'floor',
  'wall',
  'bar',
  'rings',
  'parallettes',
  'box',
  'bench',
  'band',
  'dumbbell',
  'none',
]);

const VALID_TABS = new Set<TabId>(['workout', 'gtg', 'program', 'evaluate']);

const LEGACY_TAB_MAP: Record<string, TabId> = {
  today: 'workout',
  roadmap: 'program',
  football: 'program',
};

const VALID_DAY_SLOTS = new Set<DaySlotType>([
  'sa_a',
  'ba_a',
  'sa_b',
  'ba_b',
  'football_match',
  'football_a',
  'football_b',
  'rest',
]);

const VALID_GOAL_ROLES = new Set([
  'primary',
  'secondary',
  'maintenance',
  'gtg',
  'off',
]);

const NUMERIC_BENCHMARK_KEYS = [
  'maxPullUps',
  'maxDips',
  'maxPushUps',
  'wallHandstandSec',
  'freestandingHandstandSec',
  'hollowBodyHoldSec',
  'lSitHoldSec',
  'pikePushUpReps',
  'wallHspuReps',
  'skinTheCatReps',
  'ringSupportHoldSec',
  'germanHangSec',
  'deadHangSec',
  'weightedPullUpKg',
  'weightedPullUpReps',
  'weightedDeclinePushUpKg',
  'weightedDipKg',
  'weightedDipReps',
  'hsCatchRatePct',
] as const;

const BOOLEAN_BENCHMARK_KEYS = [
  'canStraddlePressLift',
  'hipFlexorTight',
  'hamstringsFlexible',
] as const;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function hasLocalStorage(): boolean {
  try {
    return typeof localStorage !== 'undefined' && localStorage !== null;
  } catch {
    return false;
  }
}

function sanitizeDayScheduleOverride(
  raw: unknown
): Partial<Record<DayIndex, DaySlotType>> {
  if (!isPlainObject(raw)) return {};
  const result: Partial<Record<DayIndex, DaySlotType>> = {};
  for (const key of Object.keys(raw)) {
    const idx = Number(key);
    const val = raw[key];
    if (
      Number.isInteger(idx) &&
      idx >= 0 &&
      idx <= 6 &&
      typeof val === 'string' &&
      VALID_DAY_SLOTS.has(val as DaySlotType)
    ) {
      result[idx as DayIndex] = val as DaySlotType;
    }
  }
  return result;
}

function sanitizeStringRecord(raw: unknown): Record<string, string> {
  if (!isPlainObject(raw)) return {};
  const result: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (typeof v === 'string') {
      result[k] = v;
    }
  }
  return result;
}

function sanitizeBoolRecord(raw: unknown): Record<string, boolean> {
  if (!isPlainObject(raw)) return {};
  const result: Record<string, boolean> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (typeof v === 'boolean') {
      result[k] = v;
    }
  }
  return result;
}

function sanitizeStringArray(raw: unknown, pattern?: RegExp): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const trimmed = item.trim();
    if (!trimmed) continue;
    if (pattern && !pattern.test(trimmed)) continue;
    if (!seen.has(trimmed)) {
      seen.add(trimmed);
      out.push(trimmed);
    }
  }
  return out;
}

function sanitizeBandLevels(
  raw: unknown,
  fallback: Partial<Record<SkillId, BandLevel>>
): Partial<Record<SkillId, BandLevel>> {
  if (!isPlainObject(raw)) return { ...fallback };
  const result: Partial<Record<SkillId, BandLevel>> = { ...fallback };
  for (const [k, v] of Object.entries(raw)) {
    if (
      VALID_SKILLS.has(k as SkillId) &&
      typeof v === 'string' &&
      VALID_BAND_LEVELS.has(v as BandLevel)
    ) {
      result[k as SkillId] = v as BandLevel;
    }
  }
  return result;
}

function sanitizeBenchmarks(
  raw: unknown,
  fallback: PersistedState['profile']['benchmarks']
): PersistedState['profile']['benchmarks'] {
  if (!isPlainObject(raw)) return { ...fallback };
  const out: Record<string, unknown> = { ...fallback };
  for (const key of NUMERIC_BENCHMARK_KEYS) {
    if (key in raw) {
      const v = raw[key];
      if (typeof v === 'number' && Number.isFinite(v) && v >= 0) {
        out[key] = v;
      } else if (v === undefined) {
        delete out[key];
      }
    }
  }
  for (const key of BOOLEAN_BENCHMARK_KEYS) {
    if (key in raw && typeof raw[key] === 'boolean') {
      out[key] = raw[key];
    }
  }
  return out as PersistedState['profile']['benchmarks'];
}

function sanitizeEvaluations(
  raw: unknown,
  fallback: PersistedState['profile']['evaluations'],
  fallbackDateKey: string
): PersistedState['profile']['evaluations'] {
  if (!isPlainObject(raw)) return { ...fallback };
  const out: Partial<Record<SkillId, SkillEvaluation>> = { ...fallback };
  for (const [k, v] of Object.entries(raw)) {
    if (!VALID_SKILLS.has(k as SkillId) || !isPlainObject(v)) continue;
    const skillId = k as SkillId;
    const currentRung =
      typeof v.currentRung === 'number' && Number.isFinite(v.currentRung)
        ? Math.min(7, Math.max(0, Math.round(v.currentRung)))
        : out[skillId]?.currentRung ?? 0;

    out[skillId] = {
      skillId,
      currentRung,
      maxHoldSec:
        typeof v.maxHoldSec === 'number' && Number.isFinite(v.maxHoldSec) && v.maxHoldSec >= 0
          ? v.maxHoldSec
          : out[skillId]?.maxHoldSec,
      maxReps:
        typeof v.maxReps === 'number' && Number.isFinite(v.maxReps) && v.maxReps >= 0
          ? v.maxReps
          : out[skillId]?.maxReps,
      rpe:
        typeof v.rpe === 'number' && Number.isFinite(v.rpe) && v.rpe >= 1 && v.rpe <= 10
          ? v.rpe
          : out[skillId]?.rpe,
      cleanForm:
        typeof v.cleanForm === 'boolean' ? v.cleanForm : out[skillId]?.cleanForm,
      readyToGraduate:
        typeof v.readyToGraduate === 'boolean'
          ? v.readyToGraduate
          : out[skillId]?.readyToGraduate,
      bandLevel:
        typeof v.bandLevel === 'string' && VALID_BAND_LEVELS.has(v.bandLevel as BandLevel)
          ? (v.bandLevel as BandLevel)
          : out[skillId]?.bandLevel,
      evaluatedAt:
        typeof v.evaluatedAt === 'string' && v.evaluatedAt.length >= 8
          ? v.evaluatedAt
          : out[skillId]?.evaluatedAt ?? fallbackDateKey,
      notes: typeof v.notes === 'string' ? v.notes : out[skillId]?.notes,
      dateUnlocked:
        typeof v.dateUnlocked === 'string' && DATE_KEY_RE.test(v.dateUnlocked)
          ? v.dateUnlocked
          : out[skillId]?.dateUnlocked,
      wristComfort:
        typeof v.wristComfort === 'number' &&
        Number.isFinite(v.wristComfort) &&
        v.wristComfort >= 1 &&
        v.wristComfort <= 5
          ? Math.round(v.wristComfort)
          : out[skillId]?.wristComfort,
      hsWobble:
        typeof v.hsWobble === 'string' &&
        VALID_HS_WOBBLES.has(v.hsWobble as 'low' | 'med' | 'high')
          ? (v.hsWobble as 'low' | 'med' | 'high')
          : out[skillId]?.hsWobble,
    };
  }
  return out;
}

function sanitizeEvaluationHistory(raw: unknown): SkillPrEntry[] {
  if (!Array.isArray(raw)) return [];
  const valid: SkillPrEntry[] = [];
  for (const item of raw) {
    if (!isPlainObject(item)) continue;
    if (
      typeof item.id !== 'string' ||
      item.id.trim().length === 0 ||
      typeof item.skillId !== 'string' ||
      !VALID_SKILLS.has(item.skillId as SkillId) ||
      typeof item.rung !== 'number' ||
      !Number.isFinite(item.rung) ||
      typeof item.dateKey !== 'string' ||
      !DATE_KEY_RE.test(item.dateKey)
    ) {
      continue;
    }
    valid.push({
      id: item.id,
      skillId: item.skillId as SkillId,
      rung: Math.min(7, Math.max(0, Math.round(item.rung))),
      maxHoldSec:
        typeof item.maxHoldSec === 'number' &&
        Number.isFinite(item.maxHoldSec) &&
        item.maxHoldSec >= 0
          ? item.maxHoldSec
          : undefined,
      maxReps:
        typeof item.maxReps === 'number' &&
        Number.isFinite(item.maxReps) &&
        item.maxReps >= 0
          ? item.maxReps
          : undefined,
      dateKey: item.dateKey,
      isPR: Boolean(item.isPR),
    });
  }
  return valid.length > MAX_EVALUATION_HISTORY
    ? valid.slice(-MAX_EVALUATION_HISTORY)
    : valid;
}

function sanitizePinnedExerciseIds(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const trimmed = item.trim();
    if (!trimmed || !EXERCISE_DB[trimmed] || seen.has(trimmed)) continue;
    seen.add(trimmed);
    out.push(trimmed);
    if (out.length >= MAX_PINNED_EXERCISES) break;
  }
  return out;
}

function sanitizeTempDayOverrides(raw: unknown): Record<string, DaySlotType> {
  if (!isPlainObject(raw)) return {};
  const out: Record<string, DaySlotType> = {};
  for (const [dateKey, slot] of Object.entries(raw)) {
    if (
      DATE_KEY_RE.test(dateKey) &&
      typeof slot === 'string' &&
      VALID_DAY_SLOTS.has(slot as DaySlotType)
    ) {
      out[dateKey] = slot as DaySlotType;
    }
  }
  return out;
}

function sanitizeSetEntry(raw: unknown): SetLogEntry | null {
  if (!isPlainObject(raw)) return null;
  if (
    typeof raw.exerciseId !== 'string' ||
    typeof raw.prescriptionId !== 'string' ||
    typeof raw.setIndex !== 'number' ||
    !Number.isInteger(raw.setIndex) ||
    raw.setIndex < 0
  ) {
    return null;
  }
  return {
    exerciseId: raw.exerciseId,
    prescriptionId: raw.prescriptionId,
    setIndex: raw.setIndex,
    completed: Boolean(raw.completed),
    holdSec:
      typeof raw.holdSec === 'number' && Number.isFinite(raw.holdSec)
        ? raw.holdSec
        : undefined,
    reps:
      typeof raw.reps === 'number' && Number.isFinite(raw.reps)
        ? raw.reps
        : undefined,
    rpe:
      typeof raw.rpe === 'number' && Number.isFinite(raw.rpe)
        ? raw.rpe
        : undefined,
    timestampMs:
      typeof raw.timestampMs === 'number' && Number.isFinite(raw.timestampMs)
        ? raw.timestampMs
        : Date.now(),
  };
}

function sanitizeWorkoutLogs(raw: unknown): Record<string, DayWorkoutLog> {
  if (!isPlainObject(raw)) return {};
  const result: Record<string, DayWorkoutLog> = {};
  for (const [key, entry] of Object.entries(raw)) {
    if (!isPlainObject(entry)) continue;
    if (
      typeof entry.slotType !== 'string' ||
      !VALID_DAY_SLOTS.has(entry.slotType as DaySlotType)
    ) {
      continue;
    }
    const setsOut: Record<string, SetLogEntry[]> = {};
    if (isPlainObject(entry.sets)) {
      for (const [rxId, list] of Object.entries(entry.sets)) {
        if (!Array.isArray(list)) continue;
        const cleanList = list
          .map(sanitizeSetEntry)
          .filter((item): item is SetLogEntry => item !== null);
        if (cleanList.length > 0) {
          setsOut[rxId] = cleanList;
        }
      }
    }
    result[key] = {
      dateKey: typeof entry.dateKey === 'string' ? entry.dateKey : key,
      slotType: entry.slotType as DaySlotType,
      completed: Boolean(entry.completed),
      sets: setsOut,
      notes: typeof entry.notes === 'string' ? entry.notes : undefined,
      weekNumber:
        typeof entry.weekNumber === 'number' &&
        Number.isInteger(entry.weekNumber) &&
        entry.weekNumber >= 1 &&
        entry.weekNumber <= 24
          ? entry.weekNumber
          : undefined,
      phaseNumber:
        typeof entry.phaseNumber === 'number' &&
        Number.isInteger(entry.phaseNumber) &&
        entry.phaseNumber >= 1 &&
        entry.phaseNumber <= 6
          ? entry.phaseNumber
          : undefined,
      sessionFeel:
        typeof entry.sessionFeel === 'string' &&
        VALID_SESSION_FEELS.has(entry.sessionFeel as SessionFeel)
          ? (entry.sessionFeel as SessionFeel)
          : undefined,
      sessionFeedback:
        typeof entry.sessionFeedback === 'string' &&
        VALID_SESSION_FEEDBACKS.has(entry.sessionFeedback as SessionFeedback)
          ? (entry.sessionFeedback as SessionFeedback)
          : undefined,
      completedAtMs:
        typeof entry.completedAtMs === 'number' && Number.isFinite(entry.completedAtMs)
          ? entry.completedAtMs
          : undefined,
      updatedAtMs:
        typeof entry.updatedAtMs === 'number' && Number.isFinite(entry.updatedAtMs)
          ? entry.updatedAtMs
          : Date.now(),
    };
  }
  return result;
}

function sanitizeGtgLogs(raw: unknown): Record<string, GtGLogEntry[]> {
  if (!isPlainObject(raw)) return {};
  const result: Record<string, GtGLogEntry[]> = {};
  for (const [dateKey, list] of Object.entries(raw)) {
    if (!Array.isArray(list)) continue;
    const clean: GtGLogEntry[] = [];
    for (const item of list) {
      if (!isPlainObject(item)) continue;
      if (
        typeof item.id !== 'string' ||
        typeof item.itemId !== 'string' ||
        typeof item.exerciseId !== 'string'
      ) {
        continue;
      }
      clean.push({
        id: item.id,
        itemId: item.itemId,
        exerciseId: item.exerciseId,
        dateKey: typeof item.dateKey === 'string' ? item.dateKey : dateKey,
        timestampMs:
          typeof item.timestampMs === 'number' && Number.isFinite(item.timestampMs)
            ? item.timestampMs
            : Date.now(),
        holdSec:
          typeof item.holdSec === 'number' && Number.isFinite(item.holdSec)
            ? item.holdSec
            : undefined,
        reps:
          typeof item.reps === 'number' && Number.isFinite(item.reps)
            ? item.reps
            : undefined,
        rpe:
          typeof item.rpe === 'number' && Number.isFinite(item.rpe)
            ? item.rpe
            : undefined,
        clean: typeof item.clean === 'boolean' ? item.clean : undefined,
      });
    }
    if (clean.length > 0) {
      result[dateKey] = clean;
    }
  }
  return result;
}

function sanitizePhysioChecks(
  raw: unknown
): Record<string, Record<string, boolean>> {
  if (!isPlainObject(raw)) return {};
  const result: Record<string, Record<string, boolean>> = {};
  for (const [dateKey, checks] of Object.entries(raw)) {
    if (isPlainObject(checks)) {
      result[dateKey] = sanitizeBoolRecord(checks);
    }
  }
  return result;
}

function migrateActiveTab(rawTab: unknown, fallback: TabId): TabId {
  if (typeof rawTab !== 'string') return fallback;
  if (VALID_TABS.has(rawTab as TabId)) return rawTab as TabId;
  return LEGACY_TAB_MAP[rawTab] ?? fallback;
}

function migrateGtgItems(raw: unknown, fallback: GtGSkillItem[]): GtGSkillItem[] {
  if (!Array.isArray(raw)) return fallback;
  const migrated: GtGSkillItem[] = [];

  for (const item of raw) {
    if (!isPlainObject(item)) continue;
    if (
      typeof item.id !== 'string' ||
      typeof item.skillId !== 'string' ||
      !VALID_SKILLS.has(item.skillId as SkillId) ||
      typeof item.exerciseId !== 'string' ||
      typeof item.label !== 'string'
    ) {
      continue;
    }
    // Skip stale/unknown exercise IDs that no longer exist in EXERCISE_DB
    if (!EXERCISE_DB[item.exerciseId]) {
      continue;
    }

    const legacyMinSpacing =
      typeof item.minSpacingMinutes === 'number' && Number.isFinite(item.minSpacingMinutes)
        ? Math.max(15, Math.round(item.minSpacingMinutes))
        : null;
    const spacingHint =
      typeof item.spacingHint === 'string' && item.spacingHint.trim().length > 0
        ? item.spacingHint
        : legacyMinSpacing !== null
          ? `Space ${legacyMinSpacing}m+ · fresh CNS`
          : 'Space 60m+ · fresh CNS';

    migrated.push({
      id: item.id,
      skillId: item.skillId as SkillId,
      exerciseId: item.exerciseId,
      label: item.label,
      isIsometric: Boolean(item.isIsometric),
      dailyTargetSets:
        typeof item.dailyTargetSets === 'number' && Number.isFinite(item.dailyTargetSets)
          ? Math.max(1, Math.round(item.dailyTargetSets))
          : 5,
      targetHoldSec:
        typeof item.targetHoldSec === 'number' && Number.isFinite(item.targetHoldSec)
          ? item.targetHoldSec
          : undefined,
      targetReps:
        typeof item.targetReps === 'number' && Number.isFinite(item.targetReps)
          ? item.targetReps
          : undefined,
      spacingHint,
      maxRpe:
        typeof item.maxRpe === 'number' && Number.isFinite(item.maxRpe)
          ? item.maxRpe
          : 6,
      cue: typeof item.cue === 'string' ? item.cue : undefined,
      enabled: typeof item.enabled === 'boolean' ? item.enabled : true,
    });
  }

  return migrated.length > 0 ? migrated : fallback;
}

function normalizePersistedState(
  raw: unknown
): { ok: true; state: PersistedState } | { ok: false; error: string } {
  if (!isPlainObject(raw)) {
    return { ok: false, error: 'Backup payload must be a JSON object.' };
  }

  if (typeof raw.schemaVersion !== 'number' || !Number.isFinite(raw.schemaVersion)) {
    return { ok: false, error: 'Missing or invalid schemaVersion field.' };
  }

  if (raw.schemaVersion > SCHEMA_VERSION) {
    return {
      ok: false,
      error: `Backup schema v${raw.schemaVersion} is newer than this app (v${SCHEMA_VERSION}). Update the app before importing.`,
    };
  }

  if (!isPlainObject(raw.profile)) {
    return { ok: false, error: 'Missing or invalid profile object.' };
  }

  const rawPrimaryGoal = raw.profile.primaryGoal;
  if (
    typeof rawPrimaryGoal !== 'string' ||
    !VALID_PRIMARY_GOALS.has(rawPrimaryGoal as PrimaryGoalId)
  ) {
    return { ok: false, error: 'Missing or invalid profile.primaryGoal.' };
  }

  const rawIntensityMode = raw.profile.intensityMode;
  if (
    typeof rawIntensityMode !== 'string' ||
    !VALID_INTENSITY_MODES.has(rawIntensityMode as IntensityMode)
  ) {
    return { ok: false, error: 'Missing or invalid profile.intensityMode.' };
  }

  if (!isPlainObject(raw.profile.goals)) {
    return { ok: false, error: 'Missing or invalid profile.goals object.' };
  }

  const fallbackDateKey =
    typeof raw.lastOpenedDateKey === 'string' && raw.lastOpenedDateKey.length >= 8
      ? raw.lastOpenedDateKey
      : getLocalDateKey();
  const defaults = createDefaultState(fallbackDateKey);

  const mergedGoals = { ...defaults.profile.goals };
  for (const skillKey of Object.keys(mergedGoals) as Array<keyof typeof mergedGoals>) {
    const incoming = raw.profile.goals[skillKey];
    if (
      isPlainObject(incoming) &&
      typeof incoming.role === 'string' &&
      VALID_GOAL_ROLES.has(incoming.role)
    ) {
      mergedGoals[skillKey] = {
        ...mergedGoals[skillKey],
        role: incoming.role as (typeof mergedGoals)[typeof skillKey]['role'],
        priority:
          typeof incoming.priority === 'number' && Number.isFinite(incoming.priority)
            ? incoming.priority
            : mergedGoals[skillKey].priority,
        skillId: skillKey,
      };
    }
  }

  const mergedBenchmarks = sanitizeBenchmarks(
    raw.profile.benchmarks,
    defaults.profile.benchmarks
  );

  const mergedEvaluations = sanitizeEvaluations(
    raw.profile.evaluations,
    defaults.profile.evaluations,
    fallbackDateKey
  );

  const equipmentAvailable = Array.isArray(raw.profile.equipmentAvailable)
    ? raw.profile.equipmentAvailable.filter(
        (item): item is EquipmentTag =>
          typeof item === 'string' && VALID_EQUIPMENT.has(item as EquipmentTag)
      )
    : defaults.profile.equipmentAvailable;

  const footballDays = Array.isArray(raw.profile.footballDays)
    ? raw.profile.footballDays.filter(
        (d): d is DayIndex =>
          typeof d === 'number' && Number.isInteger(d) && d >= 0 && d <= 6
      )
    : defaults.profile.footballDays;

  const rawWeek =
    typeof raw.currentWeek === 'number' && Number.isFinite(raw.currentWeek)
      ? Math.min(24, Math.max(1, Math.round(raw.currentWeek)))
      : defaults.currentWeek;

  const activeTab = migrateActiveTab(raw.activeTab, defaults.activeTab);

  const selectedDayIndex =
    typeof raw.selectedDayIndex === 'number' &&
    Number.isInteger(raw.selectedDayIndex) &&
    raw.selectedDayIndex >= 0 &&
    raw.selectedDayIndex <= 6
      ? (raw.selectedDayIndex as DayIndex)
      : defaults.selectedDayIndex;

  const gtgItems = migrateGtgItems(raw.gtgItems, defaults.gtgItems);

  // Preserve explicit null (user cleared Secondary Goal to "None")!
  const hasSecondaryKey = 'secondaryGoal' in raw.profile;
  const rawSecondaryGoal = raw.profile.secondaryGoal;
  let secondaryGoal: PrimaryGoalId | null | undefined;
  if (rawSecondaryGoal === null) {
    secondaryGoal = null;
  } else if (
    typeof rawSecondaryGoal === 'string' &&
    VALID_PRIMARY_GOALS.has(rawSecondaryGoal as PrimaryGoalId) &&
    rawSecondaryGoal !== rawPrimaryGoal
  ) {
    secondaryGoal = rawSecondaryGoal as PrimaryGoalId;
  } else if (hasSecondaryKey && rawSecondaryGoal === undefined) {
    secondaryGoal = null;
  } else {
    secondaryGoal =
      defaults.profile.secondaryGoal !== (rawPrimaryGoal as PrimaryGoalId)
        ? defaults.profile.secondaryGoal
        : null;
  }

  const matchDay =
    raw.profile.matchDay === null
      ? null
      : typeof raw.profile.matchDay === 'number' &&
          Number.isInteger(raw.profile.matchDay) &&
          raw.profile.matchDay >= 0 &&
          raw.profile.matchDay <= 6
        ? (raw.profile.matchDay as DayIndex)
        : defaults.profile.matchDay;

  const state: PersistedState = {
    schemaVersion: SCHEMA_VERSION,
    profile: {
      ...defaults.profile,
      name:
        typeof raw.profile.name === 'string'
          ? raw.profile.name
          : defaults.profile.name,
      goals: mergedGoals,
      primaryGoal: rawPrimaryGoal as PrimaryGoalId,
      secondaryGoal,
      intensityMode: rawIntensityMode as IntensityMode,
      equipmentAvailable,
      benchmarks: mergedBenchmarks,
      evaluations: mergedEvaluations,
      footballDays,
      matchDay,
      sessionsPerWeek:
        typeof raw.profile.sessionsPerWeek === 'number' &&
        Number.isFinite(raw.profile.sessionsPerWeek)
          ? raw.profile.sessionsPerWeek
          : defaults.profile.sessionsPerWeek,
      programStartDate:
        typeof raw.profile.programStartDate === 'string'
          ? raw.profile.programStartDate
          : defaults.profile.programStartDate,
      updatedAt:
        typeof raw.profile.updatedAt === 'string'
          ? raw.profile.updatedAt
          : defaults.profile.updatedAt,
    },
    currentWeek: rawWeek,
    activeTab,
    selectedDayIndex,
    workoutLogs: sanitizeWorkoutLogs(raw.workoutLogs),
    gtgItems,
    gtgLogs: sanitizeGtgLogs(raw.gtgLogs),
    footballTemplateId:
      typeof raw.footballTemplateId === 'string'
        ? raw.footballTemplateId
        : defaults.footballTemplateId,
    lastOpenedDateKey: fallbackDateKey,
    dayScheduleOverride: sanitizeDayScheduleOverride(raw.dayScheduleOverride),
    exerciseOverrides: sanitizeStringRecord(raw.exerciseOverrides),
    slotOverrides: sanitizeStringRecord(raw.slotOverrides),
    bandLevels: sanitizeBandLevels(raw.bandLevels, defaults.bandLevels ?? {}),
    gateChecks: sanitizeBoolRecord(raw.gateChecks),
    physioChecks: sanitizePhysioChecks(raw.physioChecks),
    gtgFullOverrideDates: sanitizeStringArray(
      raw.gtgFullOverrideDates,
      DATE_KEY_RE
    ),
    ignoredInterferenceIds: sanitizeStringArray(raw.ignoredInterferenceIds),
    evaluationHistory: sanitizeEvaluationHistory(raw.evaluationHistory),
    pinnedExerciseIds: sanitizePinnedExerciseIds(raw.pinnedExerciseIds),
    tempDayOverrides: sanitizeTempDayOverrides(raw.tempDayOverrides),
    lastExportedAt:
      typeof raw.lastExportedAt === 'string' ? raw.lastExportedAt : undefined,
    updatedAt:
      typeof raw.updatedAt === 'string' ? raw.updatedAt : new Date().toISOString(),
  };

  return { ok: true, state };
}

/**
 * Loads persisted state from localStorage under `calisthenics_os_v1`.
 * Migrates legacy tab names and GtG spacing fields cleanly. Safe in Node/Vitest.
 */
export function loadState(): PersistedState {
  if (!hasLocalStorage()) {
    return createDefaultState();
  }

  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return createDefaultState();
    }
    const parsed: unknown = JSON.parse(raw);
    const normalized = normalizePersistedState(parsed);
    return normalized.ok ? normalized.state : createDefaultState();
  } catch {
    return createDefaultState();
  }
}

/**
 * Saves persisted state to localStorage safely with byte-for-byte read-back
 * verification (silently ignoring quota/privacy/mock mismatches).
 */
export function saveState(state: PersistedState): void {
  if (!hasLocalStorage()) {
    return;
  }

  try {
    const payload: PersistedState = {
      ...state,
      schemaVersion: SCHEMA_VERSION,
      updatedAt: new Date().toISOString(),
    };
    const serialized = JSON.stringify(payload);
    localStorage.setItem(STORAGE_KEY, serialized);
    const readBack = localStorage.getItem(STORAGE_KEY);
    if (readBack !== null && readBack !== serialized) {
      const isDev =
        typeof import.meta !== 'undefined' &&
        Boolean((import.meta as { env?: { DEV?: boolean } }).env?.DEV);
      if (isDev && typeof console !== 'undefined' && typeof console.warn === 'function') {
        console.warn('[storage] localStorage byte-for-byte read-back mismatch');
      }
    }
  } catch {
    // Ignore storage quota or restricted-context failures gracefully.
  }
}

/**
 * Serializes persisted state to a formatted JSON backup string.
 */
export function exportStateJson(state: PersistedState): string {
  const payload: PersistedState = {
    ...state,
    schemaVersion: SCHEMA_VERSION,
    lastExportedAt: new Date().toISOString(),
  };
  return JSON.stringify(payload, null, 2);
}

/**
 * Parses and validates an imported JSON backup string, rejecting newer schema
 * versions, preserving explicit secondaryGoal=null, and sanitizing nested fields.
 */
export function importStateJson(
  json: string
): { ok: true; state: PersistedState } | { ok: false; error: string } {
  if (typeof json !== 'string' || json.trim().length === 0) {
    return { ok: false, error: 'Backup JSON is empty.' };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    return { ok: false, error: 'Invalid JSON syntax.' };
  }

  return normalizePersistedState(parsed);
}

/**
 * Validates a backup JSON string and returns summary row counts BEFORE
 * overwriting localStorage.
 */
export function inspectBackupJson(
  json: string
): { ok: true; preview: BackupPreview; state: PersistedState } | { ok: false; error: string } {
  const result = importStateJson(json);
  if (!result.ok) {
    return result;
  }
  const { state } = result;
  const gtgEntries = Object.values(state.gtgLogs).reduce(
    (sum, list) => sum + list.length,
    0
  );
  const preview: BackupPreview = {
    schemaVersion: state.schemaVersion,
    skillsEvaluated: Object.keys(state.profile.evaluations).length,
    workoutLogs: Object.keys(state.workoutLogs).length,
    gtgEntries,
    prEntries: state.evaluationHistory?.length ?? 0,
    updatedAt: state.updatedAt,
  };
  return { ok: true, preview, state };
}

function escapeCsvCell(
  value: string | number | boolean | undefined | null
): string {
  if (value === undefined || value === null) return '';
  const str = String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Exports workoutLogs and evaluationHistory as RFC-4180 CSV with escaped quotes.
 */
export function exportLogsCsv(state: PersistedState): string {
  const headers = [
    'record_type',
    'date',
    'id',
    'skill_or_slot',
    'detail',
    'sets_or_rung',
    'reps_or_hold',
    'feedback_or_pr',
    'notes',
  ];
  const rows: string[] = [headers.join(',')];

  const sortedWorkouts = Object.values(state.workoutLogs).sort((a, b) =>
    a.dateKey.localeCompare(b.dateKey)
  );
  for (const log of sortedWorkouts) {
    const doneSets = Object.values(log.sets).reduce(
      (sum, list) => sum + list.filter((s) => s.completed).length,
      0
    );
    const logId = log.weekNumber
      ? `w${log.weekNumber}_${log.slotType}`
      : log.slotType;
    rows.push(
      [
        'workout',
        log.dateKey,
        logId,
        log.slotType,
        log.completed ? 'completed' : 'in_progress',
        doneSets,
        log.sessionFeel ?? '',
        log.sessionFeedback ?? '',
        log.notes ?? '',
      ]
        .map(escapeCsvCell)
        .join(',')
    );
  }

  const sortedPrs = [...(state.evaluationHistory ?? [])].sort((a, b) =>
    a.dateKey.localeCompare(b.dateKey)
  );
  for (const entry of sortedPrs) {
    const metric =
      entry.maxHoldSec !== undefined
        ? `${entry.maxHoldSec}s`
        : entry.maxReps !== undefined
          ? `${entry.maxReps} ${entry.maxReps === 1 ? 'rep' : 'reps'}`
          : '';
    rows.push(
      [
        'skill_pr',
        entry.dateKey,
        entry.id,
        entry.skillId,
        entry.isPR ? 'PR' : 'check',
        `R${entry.rung}`,
        metric,
        entry.isPR ? 'true' : 'false',
        '',
      ]
        .map(escapeCsvCell)
        .join(',')
    );
  }

  return rows.join('\r\n');
}

/**
 * Exports a clean printable/shareable Markdown summary of goals, 6 phases, and the current week.
 */
export function exportProgramMarkdown(
  program: CompiledProgram,
  state: PersistedState
): string {
  const lines: string[] = [
    '# Calisthenics OS — 24-Week Program',
    '',
    '## Goals & Profile',
    `- **Primary Goal:** ${program.primaryGoal}`,
    `- **Secondary Goal:** ${program.secondaryGoal ?? 'None'}`,
    `- **Intensity Mode:** ${program.intensityMode}`,
    `- **Current Week:** Week ${state.currentWeek} / ${program.totalWeeks}`,
    `- **Equipment:** ${state.profile.equipmentAvailable.join(', ') || 'floor'}`,
    '',
    '## 6-Phase Roadmap',
  ];

  for (const phase of program.phases) {
    lines.push(
      `### ${phase.title} (W${phase.weekStart}–W${phase.weekEnd})`,
      `_${phase.subtitle}_`,
      '',
      phase.focusSummary
    );
    if (phase.graduationGates.length > 0) {
      lines.push('', '**Graduation Gates:**');
      for (const gate of phase.graduationGates) {
        const checked = state.gateChecks?.[gate.id] || gate.met ? '[x]' : '[ ]';
        lines.push(`- ${checked} ${gate.criterion}`);
      }
    }
    lines.push('');
  }

  const currentWeekPlan =
    program.weeks.find((w) => w.weekNumber === state.currentWeek) ??
    program.weeks[0];
  if (currentWeekPlan) {
    lines.push(
      `## Current Week — ${currentWeekPlan.label}`,
      `${currentWeekPlan.waveTitle}${currentWeekPlan.intensityNote ? ` · ${currentWeekPlan.intensityNote}` : ''}`,
      ''
    );

    const dayOrder: DayIndex[] = [0, 1, 2, 3, 4, 5, 6];
    for (const dayIndex of dayOrder) {
      const day = currentWeekPlan.days[dayIndex];
      if (!day) continue;
      lines.push(
        `### ${DAY_NAMES_SHORT[dayIndex]} · ${day.title} (${day.estimatedMinutes}m)`
      );
      if (day.prescriptions.length === 0) {
        lines.push('- Rest / recovery');
      } else {
        for (const rx of day.prescriptions) {
          lines.push(
            `- **${rx.blockLabel} ${rx.name}** — ${rx.setsReps} | ${rx.tempoOrHold} | ${rx.intensity} | ${rx.restCue}`
          );
        }
      }
      lines.push('');
    }
  }

  return lines.join('\n').trimEnd();
}

/**
 * Resets local persistence to a clean default state and returns it.
 */
export function resetState(): PersistedState {
  const fresh = createDefaultState();
  saveState(fresh);
  return fresh;
}

/**
 * Triggers a browser text download safely (no-op in non-DOM environments).
 */
export function downloadTextFile(
  filename: string,
  content: string,
  mimeType: string
): void {
  if (
    typeof document === 'undefined' ||
    typeof Blob === 'undefined' ||
    typeof URL === 'undefined' ||
    typeof URL.createObjectURL !== 'function'
  ) {
    return;
  }

  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

/**
 * Triggers a browser JSON download safely (no-op in non-DOM environments).
 */
export function downloadJsonFile(filename: string, content: string): void {
  downloadTextFile(filename, content, 'application/json');
}
