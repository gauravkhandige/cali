import { DEFAULT_BOTTLENECKS, createDefaultState } from '../data/defaults';
import { EXERCISE_DB } from '../data/exerciseDb';
import { BOTTLENECK_OPTIONS } from '../engine/bottleneckEngine';
import { evaluateReadiness } from '../engine/prilepin';
import {
  SCHEMA_VERSION,
  STORAGE_KEY,
  type ActiveFormCue,
  type BackupPreview,
  type BandLevel,
  type BottleneckId,
  type CoachCheckIn,
  type DayIndex,
  type DaySlotType,
  type DayWorkoutLog,
  type EquipmentTag,
  type FormFaultId,
  type GtGLogEntry,
  type GtGSkillItem,
  type IntensityMode,
  type PersistedState,
  type PrimaryGoalId,
  type ReadinessPreset,
  type SetLogEntry,
  type SkillEvaluation,
  type SkillId,
  type SkillStrengthState,
  type SkipDayMode,
  type SkippedDayRecord,
  type StrengthConfidence,
  type StrengthSignal,
  type StrengthSignalType,
  type TabId,
} from '../types/training';
import { getLocalDateKey } from './dateUtils';

const DATE_KEY_RE = /^\d{4}-\d{2}-\d{2}$/;
const SAFE_KEY_RE = /^[a-zA-Z0-9_-]{1,64}$/;
const GTG_INCLUDE_KEY_RE = /^\d{4}-\d{2}-\d{2}:[a-zA-Z0-9_-]{1,64}$/;
const MAX_PINNED_EXERCISES = 100;
const MAX_RECENT_SIGNALS = 6;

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

const VALID_COACH_CHECKINS = new Set<CoachCheckIn>([
  'easy',
  'clean',
  'form_broke',
  'stuck_limiter',
  'tight',
]);

const VALID_FORM_FAULTS = new Set<FormFaultId>([
  'elbows_bent',
  'shoulders_sank',
  'hips_piked_sagged',
  'wrists_tendons',
]);

const VALID_STRENGTH_CONFIDENCES = new Set<StrengthConfidence>([
  'low',
  'medium',
  'high',
]);

const VALID_STRENGTH_SIGNAL_TYPES = new Set<StrengthSignalType>([
  'micro_step_down',
  'micro_step_up',
  'seam_cross_down',
  'seam_cross_up',
  'easier_rung',
  'harder_rung',
  'band_increase',
  'band_decrease',
  'form_broke',
  'clean_session',
  'sets_complete',
  'easy',
  'tissue_tight',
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

const VALID_TABS = new Set<TabId>(['today', 'plan', 'skills']);

const LEGACY_TAB_MAP: Record<string, TabId> = {
  workout: 'today',
  gtg: 'today',
  guide: 'today',
  blueprint: 'plan',
  program: 'plan',
  roadmap: 'plan',
  football: 'plan',
  diagnose: 'skills',
  evaluate: 'skills',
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

function sanitizeBottlenecks(
  raw: unknown
): Partial<Record<PrimaryGoalId, BottleneckId>> {
  const out: Partial<Record<PrimaryGoalId, BottleneckId>> = {
    ...DEFAULT_BOTTLENECKS,
  };
  if (!isPlainObject(raw)) return out;
  for (const skillId of VALID_PRIMARY_GOALS) {
    const val = raw[skillId];
    if (
      typeof val === 'string' &&
      BOTTLENECK_OPTIONS[skillId].some((opt) => opt.id === val)
    ) {
      out[skillId] = val as BottleneckId;
    }
  }
  return out;
}

function sanitizeMicroStepIndex(raw: unknown): Partial<Record<string, number>> {
  if (!isPlainObject(raw)) return {};
  const out: Partial<Record<string, number>> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (
      SAFE_KEY_RE.test(k) &&
      typeof v === 'number' &&
      Number.isFinite(v) &&
      v >= 0
    ) {
      out[k] = Math.round(v);
    }
  }
  return out;
}

function sanitizeCoachCheckIns(raw: unknown): Record<string, CoachCheckIn> {
  if (!isPlainObject(raw)) return {};
  const out: Record<string, CoachCheckIn> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (
      SAFE_KEY_RE.test(k) &&
      typeof v === 'string' &&
      VALID_COACH_CHECKINS.has(v as CoachCheckIn)
    ) {
      out[k] = v as CoachCheckIn;
    }
  }
  return out;
}

function sanitizeActiveFormCue(
  raw: unknown
): Partial<Record<SkillId, ActiveFormCue>> | undefined {
  if (!isPlainObject(raw)) return undefined;
  const out: Partial<Record<SkillId, ActiveFormCue>> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (!VALID_SKILLS.has(k as SkillId) || !isPlainObject(v)) continue;
    if (
      typeof v.fault !== 'string' ||
      !VALID_FORM_FAULTS.has(v.fault as FormFaultId) ||
      typeof v.cue !== 'string'
    ) {
      continue;
    }
    const cue = v.cue.trim();
    if (!cue) continue;
    out[k as SkillId] = {
      fault: v.fault as FormFaultId,
      cue: cue.slice(0, 220),
      ...(typeof v.updatedAtMs === 'number' && Number.isFinite(v.updatedAtMs)
        ? { updatedAtMs: v.updatedAtMs }
        : {}),
    };
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

function clampScore(value: number): number {
  return Math.min(100, Math.max(0, Math.round(value)));
}

function deriveStrengthConfidence(count: number): StrengthConfidence {
  if (count >= 5) return 'high';
  if (count >= 2) return 'medium';
  return 'low';
}

function sanitizeSkillStrength(
  raw: unknown
): Partial<Record<SkillId, SkillStrengthState>> | undefined {
  if (!isPlainObject(raw)) return undefined;
  const out: Partial<Record<SkillId, SkillStrengthState>> = {};

  for (const [k, v] of Object.entries(raw)) {
    if (!VALID_SKILLS.has(k as SkillId) || !isPlainObject(v)) continue;
    const skillId = k as SkillId;

    const hasHard = typeof v.hardScore === 'number' && Number.isFinite(v.hardScore);
    const hasSoft = typeof v.softScore === 'number' && Number.isFinite(v.softScore);
    if (!hasHard && !hasSoft) continue;

    const hardScore = clampScore(hasHard ? (v.hardScore as number) : (v.softScore as number));
    const softScore = clampScore(hasSoft ? (v.softScore as number) : hardScore);

    const recentSignals: StrengthSignal[] = [];
    if (Array.isArray(v.recentSignals)) {
      for (const sig of v.recentSignals) {
        if (!isPlainObject(sig)) continue;
        if (
          typeof sig.type !== 'string' ||
          !VALID_STRENGTH_SIGNAL_TYPES.has(sig.type as StrengthSignalType)
        ) {
          continue;
        }
        if (typeof sig.delta !== 'number' || !Number.isFinite(sig.delta)) continue;
        const timestampMs =
          typeof sig.timestampMs === 'number' && Number.isFinite(sig.timestampMs)
            ? sig.timestampMs
            : 0;
        const cleanSig: StrengthSignal = {
          type: sig.type as StrengthSignalType,
          delta: Math.min(100, Math.max(-100, Math.round(sig.delta))),
          timestampMs,
        };
        if (typeof sig.dateKey === 'string' && DATE_KEY_RE.test(sig.dateKey)) {
          cleanSig.dateKey = sig.dateKey;
        }
        if (typeof sig.note === 'string' && sig.note.trim().length > 0) {
          cleanSig.note = sig.note.trim().slice(0, 120);
        }
        recentSignals.push(cleanSig);
      }
    }

    const cappedSignals = recentSignals.slice(-MAX_RECENT_SIGNALS);
    const confidence: StrengthConfidence =
      typeof v.confidence === 'string' &&
      VALID_STRENGTH_CONFIDENCES.has(v.confidence as StrengthConfidence)
        ? (v.confidence as StrengthConfidence)
        : deriveStrengthConfidence(cappedSignals.length);

    out[skillId] = {
      skillId,
      hardScore,
      softScore,
      confidence,
      recentSignals: cappedSignals,
      ...(typeof v.tissueProtected === 'boolean'
        ? { tissueProtected: v.tissueProtected }
        : {}),
      updatedAtMs:
        typeof v.updatedAtMs === 'number' && Number.isFinite(v.updatedAtMs)
          ? v.updatedAtMs
          : 0,
    };
  }

  return Object.keys(out).length > 0 ? out : undefined;
}

const VALID_READINESS_PRESETS = new Set<ReadinessPreset>([
  'fresh',
  'tired',
  'tendons_tender',
  'neck_tight',
]);

const VALID_SKIP_MODES = new Set<SkipDayMode>([
  'shift_forward',
  'park_rest',
  'clean_skip',
]);

function sanitizeReadinessOverrides(raw: unknown): Record<string, ReadinessPreset> {
  if (!isPlainObject(raw)) return {};
  const out: Record<string, ReadinessPreset> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (
      DATE_KEY_RE.test(k) &&
      typeof v === 'string' &&
      VALID_READINESS_PRESETS.has(v as ReadinessPreset)
    ) {
      out[k] = v as ReadinessPreset;
    }
  }
  return out;
}

function sanitizeSkippedDays(raw: unknown): Record<string, SkippedDayRecord> {
  if (!isPlainObject(raw)) return {};
  const out: Record<string, SkippedDayRecord> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (!DATE_KEY_RE.test(k) || !isPlainObject(v)) continue;
    const dayIndex = Number(v.dayIndex);
    const weekNumber = Number(v.weekNumber);
    if (
      !Number.isInteger(dayIndex) ||
      dayIndex < 0 ||
      dayIndex > 6 ||
      !Number.isInteger(weekNumber) ||
      weekNumber < 1 ||
      weekNumber > 24 ||
      typeof v.originalSlotType !== 'string' ||
      !VALID_DAY_SLOTS.has(v.originalSlotType as DaySlotType) ||
      typeof v.mode !== 'string' ||
      !VALID_SKIP_MODES.has(v.mode as SkipDayMode)
    ) {
      continue;
    }
    const rec: SkippedDayRecord = {
      dateKey: k,
      weekNumber,
      dayIndex: dayIndex as DayIndex,
      originalSlotType: v.originalSlotType as DaySlotType,
      mode: v.mode as SkipDayMode,
      timestampMs:
        typeof v.timestampMs === 'number' && Number.isFinite(v.timestampMs)
          ? v.timestampMs
          : Date.now(),
    };
    if (typeof v.movedToDateKey === 'string' && DATE_KEY_RE.test(v.movedToDateKey)) {
      rec.movedToDateKey = v.movedToDateKey;
    }
    if (
      typeof v.movedToDayIndex === 'number' &&
      Number.isInteger(v.movedToDayIndex) &&
      v.movedToDayIndex >= 0 &&
      v.movedToDayIndex <= 6
    ) {
      rec.movedToDayIndex = v.movedToDayIndex as DayIndex;
    }
    if (
      typeof v.previousDateOverride === 'string' &&
      VALID_DAY_SLOTS.has(v.previousDateOverride as DaySlotType)
    ) {
      rec.previousDateOverride = v.previousDateOverride as DaySlotType;
    }
    if (
      typeof v.previousMovedOverride === 'string' &&
      VALID_DAY_SLOTS.has(v.previousMovedOverride as DaySlotType)
    ) {
      rec.previousMovedOverride = v.previousMovedOverride as DaySlotType;
    }
    if (isPlainObject(v.previousScheduleSnapshot)) {
      const snap: Record<string, DaySlotType> = {};
      for (const [sk, sv] of Object.entries(v.previousScheduleSnapshot)) {
        if (
          DATE_KEY_RE.test(sk) &&
          typeof sv === 'string' &&
          VALID_DAY_SLOTS.has(sv as DaySlotType)
        ) {
          snap[sk] = sv as DaySlotType;
        }
      }
      if (Object.keys(snap).length > 0) rec.previousScheduleSnapshot = snap;
    }
    out[k] = rec;
  }
  return out;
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
  fallbackDateKey: string,
  benchmarks: PersistedState['profile']['benchmarks']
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

    const maxHoldSec =
      typeof v.maxHoldSec === 'number' && Number.isFinite(v.maxHoldSec) && v.maxHoldSec >= 0
        ? v.maxHoldSec
        : out[skillId]?.maxHoldSec;
    const maxReps =
      typeof v.maxReps === 'number' && Number.isFinite(v.maxReps) && v.maxReps >= 0
        ? v.maxReps
        : out[skillId]?.maxReps;
    const plancheLeanCm =
      typeof v.plancheLeanCm === 'number' &&
      Number.isFinite(v.plancheLeanCm) &&
      v.plancheLeanCm >= 0
        ? Math.min(60, Math.round(v.plancheLeanCm))
        : out[skillId]?.plancheLeanCm;
    const computedReady = evaluateReadiness(
      skillId,
      currentRung,
      maxHoldSec,
      maxReps,
      benchmarks
    ).readyToGraduate;

    out[skillId] = {
      skillId,
      currentRung,
      maxHoldSec,
      maxReps,
      rpe:
        typeof v.rpe === 'number' && Number.isFinite(v.rpe) && v.rpe >= 1 && v.rpe <= 10
          ? v.rpe
          : out[skillId]?.rpe,
      cleanForm:
        typeof v.cleanForm === 'boolean' ? v.cleanForm : out[skillId]?.cleanForm,
      readyToGraduate: computedReady,
      bandLevel:
        typeof v.bandLevel === 'string' && VALID_BAND_LEVELS.has(v.bandLevel as BandLevel)
          ? (v.bandLevel as BandLevel)
          : out[skillId]?.bandLevel,
      plancheLeanCm,
      evaluatedAt:
        typeof v.evaluatedAt === 'string' && v.evaluatedAt.length >= 8
          ? v.evaluatedAt
          : out[skillId]?.evaluatedAt ?? fallbackDateKey,
    };
  }
  return out;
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
          ? `Space sets ≥ ${legacyMinSpacing} min apart`
          : 'Space sets ≥ 45–60 min apart';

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
    fallbackDateKey,
    mergedBenchmarks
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

  // Preserve explicit null (user cleared Secondary Goal to "None")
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

  const sanitizedSkillStrength = sanitizeSkillStrength(raw.skillStrength);
  const sanitizedActiveFormCue = sanitizeActiveFormCue(raw.activeFormCue);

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
      closedLegMode:
        typeof raw.profile.closedLegMode === 'boolean'
          ? raw.profile.closedLegMode
          : true,
      bottlenecks: sanitizeBottlenecks(raw.profile.bottlenecks),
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
    equipmentProfileMode:
      raw.equipmentProfileMode === 'home' || raw.equipmentProfileMode === 'gym'
        ? raw.equipmentProfileMode
        : 'gym',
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
    gtgIncludeOverrideKeys: sanitizeStringArray(
      raw.gtgIncludeOverrideKeys,
      GTG_INCLUDE_KEY_RE
    ),
    ignoredInterferenceIds: sanitizeStringArray(raw.ignoredInterferenceIds),
    pinnedExerciseIds: sanitizePinnedExerciseIds(raw.pinnedExerciseIds),
    tempDayOverrides: sanitizeTempDayOverrides(raw.tempDayOverrides),
    microStepIndex: sanitizeMicroStepIndex(raw.microStepIndex),
    coachCheckIns: sanitizeCoachCheckIns(raw.coachCheckIns),
    ...(sanitizedActiveFormCue ? { activeFormCue: sanitizedActiveFormCue } : {}),
    ...(sanitizedSkillStrength ? { skillStrength: sanitizedSkillStrength } : {}),
    skippedDays: sanitizeSkippedDays(raw.skippedDays),
    readinessOverrides: sanitizeReadinessOverrides(raw.readinessOverrides),
    dismissedReadinessDates: sanitizeStringArray(
      raw.dismissedReadinessDates,
      DATE_KEY_RE
    ),
    dismissedRepeatWeekKeys: sanitizeStringArray(raw.dismissedRepeatWeekKeys),
    lastExportedAt:
      typeof raw.lastExportedAt === 'string' ? raw.lastExportedAt : undefined,
    updatedAt:
      typeof raw.updatedAt === 'string' ? raw.updatedAt : new Date().toISOString(),
  };

  return { ok: true, state };
}

/**
 * Loads persisted state from localStorage under `calisthenics_os_v1`.
 * Migrates legacy tab names and GtG spacing fields cleanly, ignoring unknown
 * legacy tracking fields on older backups. Safe in Node/Vitest.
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
 * versions, preserving explicit secondaryGoal=null, and migrating legacy tabs.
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
    updatedAt: state.updatedAt,
  };
  return { ok: true, preview, state };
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
