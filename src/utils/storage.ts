import { createDefaultState } from '../data/defaults';
import {
  SCHEMA_VERSION,
  STORAGE_KEY,
  type DayIndex,
  type DaySlotType,
  type GtGSkillItem,
  type IntensityMode,
  type PersistedState,
  type PrimaryGoalId,
  type SkillId,
  type TabId,
} from '../types/training';
import { getLocalDateKey } from './dateUtils';

const VALID_PRIMARY_GOALS = new Set<PrimaryGoalId>([
  'hspu',
  'press_hs',
  'front_lever',
  'planche',
  'muscle_up',
]);

const VALID_INTENSITY_MODES = new Set<IntensityMode>([
  'full',
  'moderate',
  'cervical_safe',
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
      typeof item.exerciseId !== 'string' ||
      typeof item.label !== 'string'
    ) {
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

  const defaults = createDefaultState(
    typeof raw.lastOpenedDateKey === 'string' && raw.lastOpenedDateKey.length >= 8
      ? raw.lastOpenedDateKey
      : getLocalDateKey()
  );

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

  const mergedBenchmarks = isPlainObject(raw.profile.benchmarks)
    ? { ...defaults.profile.benchmarks, ...raw.profile.benchmarks }
    : defaults.profile.benchmarks;

  const mergedEvaluations = isPlainObject(raw.profile.evaluations)
    ? { ...defaults.profile.evaluations, ...raw.profile.evaluations }
    : defaults.profile.evaluations;

  const equipmentAvailable = Array.isArray(raw.profile.equipmentAvailable)
    ? raw.profile.equipmentAvailable.filter(
        (item): item is (typeof defaults.profile.equipmentAvailable)[number] =>
          typeof item === 'string'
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

  const rawSecondaryGoal = raw.profile.secondaryGoal;
  const secondaryGoal =
    typeof rawSecondaryGoal === 'string' &&
    VALID_PRIMARY_GOALS.has(rawSecondaryGoal as PrimaryGoalId)
      ? (rawSecondaryGoal as PrimaryGoalId)
      : undefined;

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
      secondaryGoal:
        secondaryGoal && secondaryGoal !== (rawPrimaryGoal as PrimaryGoalId)
          ? secondaryGoal
          : defaults.profile.secondaryGoal !== (rawPrimaryGoal as PrimaryGoalId)
            ? defaults.profile.secondaryGoal
            : undefined,
      intensityMode: rawIntensityMode as IntensityMode,
      equipmentAvailable,
      benchmarks: mergedBenchmarks,
      evaluations: mergedEvaluations as PersistedState['profile']['evaluations'],
      footballDays,
      matchDay,
      sessionsPerWeek:
        typeof raw.profile.sessionsPerWeek === 'number'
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
    workoutLogs: isPlainObject(raw.workoutLogs)
      ? (raw.workoutLogs as PersistedState['workoutLogs'])
      : {},
    gtgItems,
    gtgLogs: isPlainObject(raw.gtgLogs)
      ? (raw.gtgLogs as PersistedState['gtgLogs'])
      : {},
    footballTemplateId:
      typeof raw.footballTemplateId === 'string'
        ? raw.footballTemplateId
        : defaults.footballTemplateId,
    lastOpenedDateKey:
      typeof raw.lastOpenedDateKey === 'string'
        ? raw.lastOpenedDateKey
        : getLocalDateKey(),
    dayScheduleOverride: sanitizeDayScheduleOverride(raw.dayScheduleOverride),
    exerciseOverrides: sanitizeStringRecord(raw.exerciseOverrides),
    gateChecks: sanitizeBoolRecord(raw.gateChecks),
    physioChecks: sanitizePhysioChecks(raw.physioChecks),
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
 * Saves persisted state to localStorage safely, ignoring quota/privacy errors.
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
    localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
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
 * Parses and validates an imported JSON backup string, migrating legacy fields
 * and merging optional defaults cleanly.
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
 * Resets local persistence to a clean default state and returns it.
 */
export function resetState(): PersistedState {
  const fresh = createDefaultState();
  saveState(fresh);
  return fresh;
}

/**
 * Triggers a browser JSON download safely (no-op in non-DOM environments).
 */
export function downloadJsonFile(filename: string, content: string): void {
  if (
    typeof document === 'undefined' ||
    typeof Blob === 'undefined' ||
    typeof URL === 'undefined' ||
    typeof URL.createObjectURL !== 'function'
  ) {
    return;
  }

  const blob = new Blob([content], { type: 'application/json' });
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
