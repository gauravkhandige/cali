import {
  DEFAULT_DAY_SCHEDULE,
  FOOTBALL_TEMPLATES,
  PM_PHYSIO_CHECKLIST,
  WARMUP_BA,
  WARMUP_DELOAD,
  WARMUP_FOOTBALL,
  WARMUP_SA,
} from '../data/defaults';
import { EXERCISE_DB } from '../data/exerciseDb';
import { SKILL_LADDERS, getLadderRung } from '../data/skillLadders';
import {
  SCHEMA_VERSION,
  type AthleteProfile,
  type BandLevel,
  type CompiledProgram,
  type DayIndex,
  type DaySlotType,
  type EquipmentTag,
  type ExercisePrescription,
  type GoalRole,
  type GraduationGate,
  type IntensityMode,
  type PhasePlan,
  type PrimaryGoalId,
  type SkillId,
  type WeekPlan,
  type WorkoutDayPlan,
} from '../types/training';
import { calculatePrilepin } from './prilepin';
import {
  formatMicroStepKey,
  getActiveBottleneck,
  getBottleneckRewire,
} from './bottleneckEngine';

const ALL_DAY_INDICES: DayIndex[] = [0, 1, 2, 3, 4, 5, 6];

type WaveStage = 'accumulation' | 'volume' | 'peak' | 'deload';

const WAVE_TITLES: Record<WaveStage, string> = {
  accumulation: 'W1 · Accumulation Base',
  volume: 'W2 · Volume / Density Step',
  peak: 'W3 · Overreach / Intensity Peak',
  deload: 'W4 · Neural Deload & Gate Test',
};

const BAND_ORDER: BandLevel[] = ['heavy', 'medium', 'light', 'none'];

const CERVICAL_SAFE_MAP: Record<string, string> = {
  hspu_pike_floor: 'landmine_or_incline_press',
  hspu_pike_elevated: 'db_overhead_press',
  hspu_parallette_box_pike: 'landmine_or_incline_press',
  hspu_wall_eccentric: 'db_overhead_press',
  hspu_wall_partial: 'db_overhead_press',
  hspu_wall_full: 'db_overhead_press',
  hspu_wall_deficit: 'db_overhead_press',
  hspu_banded: 'landmine_or_incline_press',
  hspu_freestanding_neg: 'db_overhead_press',
  hspu_freestanding_full: 'db_overhead_press',
  press_wall_tiptoe_float: 'mob_pancake_stretch',
  press_band_straddle_liftoff: 'lsit_parallettes',
  press_ctw_straddle_neg: 'press_seated_compression',
  press_box_straddle_press: 'press_seated_compression',
  press_wall_straddle_press: 'press_seated_compression',
  press_floor_straddle_press: 'press_seated_compression',
  press_floor_pike_press: 'mob_pike_compression',
  press_stalder_press: 'lsit_parallettes',
  hs_wall_chest: 'bar_hang_hollow',
  hs_wall_heel_pull: 'scapula_pushup',
  hs_wall_toe_pull: 'thoracic_extension_bench',
  hs_kickup_drill: 'bar_hang_hollow',
  hs_freestanding_hold: 'bar_hang_hollow',
  hs_shape_changes: 'hollow_body_rock',
  hs_parallettes_hold: 'lsit_parallettes',
  hs_one_arm_shift: 'bar_hang_hollow',
};

const CERVICAL_DEDUPE_POOLS: Record<string, string[]> = {
  press_seated_compression: [
    'mob_pancake_stretch',
    'mob_pike_compression',
    'lsit_parallettes',
    'hollow_body_rock',
    'pl_planche_lean',
  ],
  db_overhead_press: [
    'landmine_or_incline_press',
    'pseudo_planche_pushup',
    'scapula_pushup',
    'pl_planche_lean',
    'ph_shoulder_press',
  ],
  landmine_or_incline_press: [
    'pseudo_planche_pushup',
    'db_overhead_press',
    'scapula_pushup',
    'pl_planche_lean',
  ],
  bar_hang_hollow: [
    'thoracic_extension_bench',
    'scapula_pushup',
    'hollow_body_rock',
    'face_pull_band',
  ],
};

const NECK_ADJACENT_HEAVY_IDS = new Set([
  ...Object.keys(CERVICAL_SAFE_MAP),
  'db_overhead_press',
  'w_dip',
]);

const EQUIPMENT_FALLBACKS: Record<string, Array<{ requires: EquipmentTag; swapId: string }>> = {
  hspu_parallette_box_pike: [
    { requires: 'parallettes', swapId: 'hspu_pike_elevated' },
    { requires: 'box', swapId: 'hspu_pike_floor' },
  ],
  hspu_pike_elevated: [{ requires: 'box', swapId: 'hspu_pike_floor' }],
  press_box_straddle_press: [{ requires: 'box', swapId: 'press_wall_straddle_press' }],
  pl_tuck_press: [{ requires: 'parallettes', swapId: 'pl_frog_stand' }],
  pl_tuck_pushup: [{ requires: 'parallettes', swapId: 'pseudo_planche_pushup' }],
  pl_tuck: [{ requires: 'parallettes', swapId: 'pl_planche_lean' }],
  pl_adv_tuck: [{ requires: 'parallettes', swapId: 'pl_planche_lean' }],
  pl_one_leg: [{ requires: 'parallettes', swapId: 'pl_planche_lean' }],
  pl_straddle: [{ requires: 'parallettes', swapId: 'pl_planche_lean' }],
  pl_full: [{ requires: 'parallettes', swapId: 'pl_planche_lean' }],
  lsit_parallettes: [{ requires: 'parallettes', swapId: 'press_seated_compression' }],
  hs_parallettes_hold: [{ requires: 'parallettes', swapId: 'hs_freestanding_hold' }],
  ring_or_cable_row: [{ requires: 'rings', swapId: 'fl_row_tuck' }],
  ring_dip: [{ requires: 'rings', swapId: 'w_dip' }],
  ring_support_rto: [{ requires: 'rings', swapId: 'pl_planche_lean' }],
  ring_pushup_rto: [{ requires: 'rings', swapId: 'pseudo_planche_pushup' }],
  ring_pelican_neg: [{ requires: 'rings', swapId: 'bl_german_hang' }],
  db_overhead_press: [{ requires: 'dumbbell', swapId: 'hspu_pike_elevated' }],
  pl_zanetti_raise: [{ requires: 'dumbbell', swapId: 'pl_planche_lean' }],
  jefferson_curl: [{ requires: 'dumbbell', swapId: 'mob_pike_compression' }],
  fl_band_full: [{ requires: 'band', swapId: 'fl_one_leg' }],
  press_band_straddle_liftoff: [{ requires: 'band', swapId: 'press_ctw_straddle_neg' }],
  hspu_banded: [{ requires: 'band', swapId: 'hspu_wall_eccentric' }],
  sa_pulldown_straight_arm: [{ requires: 'band', swapId: 'fl_scap_depress_hang' }],
  face_pull_band: [{ requires: 'band', swapId: 'scapula_pushup' }],
  wu_rhomboid_row: [{ requires: 'band', swapId: 'scapula_pushup' }],
  wu_rotator_cuff: [{ requires: 'band', swapId: 'scapula_pushup' }],
  wu_scap_shrugs: [{ requires: 'bar', swapId: 'scapula_pushup' }],
  landmine_or_incline_press: [
    { requires: 'bench', swapId: 'pseudo_planche_pushup' },
    { requires: 'dumbbell', swapId: 'pseudo_planche_pushup' },
  ],
  thoracic_extension_bench: [{ requires: 'bench', swapId: 'mob_pancake_stretch' }],
  w_pullup: [{ requires: 'bar', swapId: 'hollow_body_rock' }],
  bar_hang_hollow: [{ requires: 'bar', swapId: 'hollow_body_rock' }],
  fb_bulgarian_split_squat: [{ requires: 'box', swapId: 'fb_iso_split_squat' }],
  fb_copenhagen_plank: [{ requires: 'bench', swapId: 'fb_iso_split_squat' }],
};

const PHASE_META: Array<{
  title: string;
  subtitle: string;
  focusTemplate: (primaryName: string, secondaryName?: string) => string;
}> = [
  {
    title: 'Foundation & Calibration',
    subtitle: 'Sub-failure statics, band-assisted specificity, 3:1 wave',
    focusTemplate: (p, s) =>
      `Build repeatable line & tendon tolerance for ${p}${s ? ` and ${s}` : ''}, paired blocks under 60m, Week 4 deload & gate test.`,
  },
  {
    title: 'Volume Accumulation',
    subtitle: 'Prilepin quality time-under-tension & eccentric ownership',
    focusTemplate: (p, s) =>
      `Expand crisp static volume and dead-stop control on ${p}${s ? ` while advancing ${s} liftoff specificity` : ''}.`,
  },
  {
    title: 'Leverage & Control',
    subtitle: 'Drop band thickness, lower pads, extend levers',
    focusTemplate: (p, s) =>
      `Advance rung difficulty on ${p}${s ? ` and shift ${s} toward elevated concentric press work` : ''}.`,
  },
  {
    title: 'Intensification',
    subtitle: 'Peak mechanical tension & sticking-point transfers',
    focusTemplate: (p, s) =>
      `Push W1→W3 intensity waves across ${p}${s ? ` and sharpen ${s} top-end control` : ''} with full pair rest.`,
  },
  {
    title: 'Specificity & Integration',
    subtitle: 'Light bands to unassisted full-ROM transitions',
    focusTemplate: (p, s) =>
      `Convert heavy weak-link gains into freestanding/strict ${p}${s ? ` and ${s}` : ''} skill execution.`,
  },
  {
    title: 'Peak Output & Gate Testing',
    subtitle: 'Tapered peak intensity & cycle graduation',
    focusTemplate: (p, s) =>
      `Express cycle-best output on ${p}${s ? ` and ${s}` : ''}, test graduation gates, absorb gains in Week 24.`,
  },
];

export interface CompileProgramOptions {
  slotOverrides?: Record<string, string>;
  bandLevels?: Partial<Record<SkillId, BandLevel>>;
  microStepIndex?: Partial<Record<string, number>>;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function getBaseRung(profile: AthleteProfile, skillId: SkillId): number {
  return clamp(Math.round(profile.evaluations[skillId]?.currentRung ?? 0), 0, 7);
}

function getSkillRole(profile: AthleteProfile, skillId: SkillId): GoalRole {
  if (profile.primaryGoal === skillId) return 'primary';
  if (profile.secondaryGoal === skillId) return 'secondary';
  return profile.goals[skillId]?.role ?? 'off';
}

function isSkillOff(profile: AthleteProfile, skillId: SkillId): boolean {
  return getSkillRole(profile, skillId) === 'off';
}

function getPhaseRung(
  profile: AthleteProfile,
  skillId: SkillId,
  phaseNumber: number
): number {
  const base = getBaseRung(profile, skillId);
  const role = getSkillRole(profile, skillId);
  if (role === 'primary') {
    return clamp(base + Math.floor((phaseNumber - 1) / 2), 0, 7);
  }
  if (role === 'secondary') {
    return clamp(base + Math.floor((phaseNumber - 1) / 3), 0, 7);
  }
  return base;
}

function needsPressNegatives(profile: AthleteProfile): boolean {
  return !profile.benchmarks.canStraddlePressLift || getBaseRung(profile, 'press_hs') <= 2;
}

function bandLabelFromLevel(level: BandLevel, weekInPhase: number): string {
  const idx = Math.max(0, BAND_ORDER.indexOf(level));
  if (level === 'none') return 'Unassisted';
  const next = BAND_ORDER[Math.min(BAND_ORDER.length - 1, idx + 1)];
  const pretty = (b: BandLevel) =>
    b === 'heavy' ? 'Heavy' : b === 'medium' ? 'Med' : b === 'light' ? 'Light' : 'Free';
  return weekInPhase === 3 ? `${pretty(level)}→${pretty(next)} Band` : `${pretty(level)} Band`;
}

function bandForPhase(
  skillId: SkillId,
  phaseNumber: number,
  weekInPhase: number,
  profile: AthleteProfile,
  bandLevels?: Partial<Record<SkillId, BandLevel>>
): string {
  const explicit = bandLevels?.[skillId] ?? profile.evaluations[skillId]?.bandLevel;
  if (explicit) {
    const startIdx = Math.max(0, BAND_ORDER.indexOf(explicit));
    const progressedIdx = clamp(startIdx + Math.floor((phaseNumber - 1) / 2), 0, 3);
    return bandLabelFromLevel(BAND_ORDER[progressedIdx], weekInPhase);
  }
  if (phaseNumber <= 2) return weekInPhase === 3 ? 'Med→Light Band' : 'Med Band';
  if (phaseNumber <= 4) return weekInPhase === 3 ? 'Light→Micro Band' : 'Light Band';
  return weekInPhase === 3 ? 'Unassisted / Micro' : 'Micro Band';
}

function leanCmForPhase(phaseNumber: number, weekInPhase: number): string {
  const baseCm = 6 + (phaseNumber - 1) * 2;
  const bump = weekInPhase === 3 ? 2 : weekInPhase === 2 ? 1 : 0;
  return `${baseCm + bump} cm past wrists`;
}

function padStackForPhase(phaseNumber: number, weekInPhase: number): string {
  const pads = Math.max(0, 3 - Math.floor((phaseNumber - 1) / 2) - (weekInPhase === 3 ? 1 : 0));
  return pads === 0 ? 'Floor / 0 pads' : `${pads} pad${pads === 1 ? '' : 's'}`;
}

/**
 * Distinct Press HS progression across every single phase (P1 ≠ P2 ≠ P3..P6).
 */
function getPressExercisePair(
  profile: AthleteProfile,
  phaseNumber: number
): { primaryId: string; primaryRung: number; companionId: string; companionRung: number } {
  if (needsPressNegatives(profile)) {
    if (phaseNumber === 1) {
      return {
        primaryId: 'press_ctw_straddle_neg',
        primaryRung: 2,
        companionId: 'press_wall_tiptoe_float',
        companionRung: 1,
      };
    }
    if (phaseNumber === 2) {
      return {
        primaryId: 'press_band_straddle_liftoff',
        primaryRung: 2,
        companionId: 'press_ctw_straddle_neg',
        companionRung: 2,
      };
    }
    if (phaseNumber === 3) {
      return {
        primaryId: 'press_box_straddle_press',
        primaryRung: 3,
        companionId: 'press_band_straddle_liftoff',
        companionRung: 2,
      };
    }
    if (phaseNumber === 4) {
      return {
        primaryId: 'press_box_straddle_press',
        primaryRung: 3,
        companionId: 'press_wall_tiptoe_float',
        companionRung: 1,
      };
    }
    if (phaseNumber === 5) {
      return {
        primaryId: 'press_wall_straddle_press',
        primaryRung: 4,
        companionId: 'press_box_straddle_press',
        companionRung: 3,
      };
    }
    return {
      primaryId: 'press_floor_straddle_press',
      primaryRung: 5,
      companionId: 'press_wall_straddle_press',
      companionRung: 4,
    };
  }

  const rung = getPhaseRung(profile, 'press_hs', phaseNumber);
  const companionRung = Math.max(0, rung - 1);
  return {
    primaryId: getLadderRung('press_hs', rung)?.exerciseId ?? 'press_wall_straddle_press',
    primaryRung: rung,
    companionId: getLadderRung('press_hs', companionRung)?.exerciseId ?? 'press_box_straddle_press',
    companionRung,
  };
}

function getCalibratedMaxHold(
  profile: AthleteProfile,
  skillId: SkillId,
  clampedRung: number
): number {
  const evalData = profile.evaluations[skillId];
  const rungData = getLadderRung(skillId, clampedRung);
  if (evalData && typeof evalData.maxHoldSec === 'number' && evalData.maxHoldSec > 0) {
    const rungDiff = clampedRung - evalData.currentRung;
    if (rungDiff === 0) return evalData.maxHoldSec;
    if (rungDiff > 0) {
      return Math.max(4, Math.round(evalData.maxHoldSec * Math.pow(0.85, rungDiff)));
    }
    return Math.min(45, Math.round(evalData.maxHoldSec * Math.pow(1.15, Math.abs(rungDiff))));
  }
  return Math.max(6, Math.round((rungData?.targetHoldSec ?? 12) * 0.78));
}

function getCalibratedMaxReps(
  profile: AthleteProfile,
  skillId: SkillId,
  clampedRung: number
): number {
  const evalData = profile.evaluations[skillId];
  const rungData = getLadderRung(skillId, clampedRung);
  if (evalData && typeof evalData.maxReps === 'number' && evalData.maxReps > 0) {
    const rungDiff = clampedRung - evalData.currentRung;
    if (rungDiff === 0) return evalData.maxReps;
    if (rungDiff > 0) {
      return Math.max(1, Math.round(evalData.maxReps * Math.pow(0.82, rungDiff)));
    }
    return Math.min(20, Math.round(evalData.maxReps * Math.pow(1.18, Math.abs(rungDiff))));
  }
  return Math.max(2, rungData?.targetReps ?? 5);
}

function resolveExerciseName(exerciseId: string): string {
  return (
    EXERCISE_DB[exerciseId]?.name ??
    exerciseId
      .split('_')
      .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
      .join(' ')
  );
}

function resolveKeyCue(exerciseId: string, override?: string): string {
  if (override && override.trim().length > 0) return override;
  return (
    EXERCISE_DB[exerciseId]?.keyCue ??
    EXERCISE_DB[exerciseId]?.defaultCue ??
    'Control full range with stacked posture and zero wasted motion.'
  );
}

function resolveProgressionTrigger(exerciseId: string, override?: string): string {
  if (override && override.trim().length > 0) return override;
  return (
    EXERCISE_DB[exerciseId]?.progressionTrigger ??
    'Hit all prescribed sets/reps cleanly → progress rung or load.'
  );
}

function resolveCervicalSwap(exerciseId: string): string {
  return EXERCISE_DB[exerciseId]?.cervicalSafeSwapId ?? CERVICAL_SAFE_MAP[exerciseId] ?? exerciseId;
}

const WEIGHTED_BLOCK_C_IDS = new Set(['w_pullup', 'w_dip', 'w_decline_pushup']);

function isExerciseEquipmentAvailable(
  exerciseId: string,
  available: Set<EquipmentTag>
): boolean {
  const def = EXERCISE_DB[exerciseId];
  if (!def) return false;
  return def.equipment.every((tag) => available.has(tag));
}

function applyEquipmentFallback(
  exerciseId: string,
  equipmentAvailable: EquipmentTag[],
  allowWeighted = true
): string {
  if (!equipmentAvailable || equipmentAvailable.length === 0) return exerciseId;
  const available = new Set<EquipmentTag>([...equipmentAvailable, 'none', 'floor']);
  let current = exerciseId;
  const visited = new Set<string>();

  for (let depth = 0; depth < 4; depth++) {
    if (visited.has(current)) break;
    visited.add(current);
    const def = EXERCISE_DB[current];
    if (!def || isExerciseEquipmentAvailable(current, available)) {
      return current;
    }

    // Prefer curated domain-matched EQUIPMENT_FALLBACKS first (e.g. ring_dip -> mu_straight_bar_dip, ring_or_cable_row -> fl_row_tuck)
    let nextId: string | undefined;
    const rules = EQUIPMENT_FALLBACKS[current];
    if (rules) {
      for (const rule of rules) {
        if (
          !available.has(rule.requires) &&
          EXERCISE_DB[rule.swapId] &&
          (allowWeighted || !WEIGHTED_BLOCK_C_IDS.has(rule.swapId)) &&
          isExerciseEquipmentAvailable(rule.swapId, available)
        ) {
          nextId = rule.swapId;
          break;
        }
      }
      // If no directly available swap matched, take the first missing-equipment rule to continue chaining
      if (!nextId) {
        for (const rule of rules) {
          if (
            !available.has(rule.requires) &&
            EXERCISE_DB[rule.swapId] &&
            (allowWeighted || !WEIGHTED_BLOCK_C_IDS.has(rule.swapId))
          ) {
            nextId = rule.swapId;
            break;
          }
        }
      }
    }

    // Fallback to canonical altSwapIds whose equipment is fully available
    if (!nextId && def.altSwapIds) {
      for (const altId of def.altSwapIds) {
        if (
          (allowWeighted || !WEIGHTED_BLOCK_C_IDS.has(altId)) &&
          isExerciseEquipmentAvailable(altId, available)
        ) {
          nextId = altId;
          break;
        }
      }
    }

    if (!nextId || nextId === current) break;
    current = nextId;
  }

  return current;
}

function restCueForBlock(blockLabel: string, pairGroup: 'A' | 'B' | 'C'): string {
  const num = blockLabel.endsWith('1') ? '2' : '1';
  return pairGroup === 'C'
    ? `Pair w/ C${num} · 2m alt`
    : `Pair w/ ${pairGroup}${num} · 90s alt`;
}

function waveIntensityLabel(waveStage: WaveStage, prefix?: string): string {
  const base =
    waveStage === 'accumulation'
      ? 'RPE 8'
      : waveStage === 'volume'
        ? 'RPE 8.5'
        : waveStage === 'peak'
          ? 'RPE 9'
          : 'RPE 7 · Deload';
  return prefix ? `${prefix} · ${base}` : base;
}

function adjustSets(
  baseSets: number,
  intensityMode: IntensityMode,
  isDeload: boolean,
  isNeckAdjacent: boolean
): number {
  let sets = baseSets;
  if (intensityMode === 'moderate') {
    sets = Math.max(1, sets - 1);
  } else if (intensityMode === 'cervical_safe' && isNeckAdjacent) {
    sets = Math.max(1, sets - 1);
  }
  if (isDeload) {
    sets = Math.max(1, Math.round(sets * 0.6));
  }
  return sets;
}

function buildSetsReps(
  sets: number,
  isIsometric: boolean,
  holdSec?: number,
  reps?: number,
  suffix?: string
): string {
  const unit = isIsometric ? `${holdSec ?? 10}s` : `${reps ?? 5}`;
  return suffix ? `${sets} × ${unit} ${suffix}` : `${sets} × ${unit}`;
}

function cloneScopedPrescriptions(
  items: ExercisePrescription[],
  prefix: string
): ExercisePrescription[] {
  return items.map((item, idx) => ({ ...item, id: `${prefix}_${idx + 1}` }));
}

function buildGymWarmup(
  items: ExercisePrescription[],
  prefix: string,
  equipmentAvailable: EquipmentTag[]
): ExercisePrescription[] {
  const available = new Set<EquipmentTag>([...equipmentAvailable, 'none', 'floor']);
  const seen = new Set<string>();
  const out: ExercisePrescription[] = [];

  for (const item of items) {
    const resolvedId = applyEquipmentFallback(item.exerciseId, equipmentAvailable, false);
    if (!EXERCISE_DB[resolvedId] || !isExerciseEquipmentAvailable(resolvedId, available)) {
      continue;
    }
    if (seen.has(resolvedId)) continue;
    seen.add(resolvedId);

    const idx = out.length + 1;
    const blockLabel = `W${idx}`;
    if (resolvedId === item.exerciseId) {
      out.push({
        ...item,
        id: `${prefix}_${idx}`,
        blockLabel,
      });
      continue;
    }

    const def = EXERCISE_DB[resolvedId];
    const isIsometric = def.isIsometric;
    const holdSec = isIsometric ? item.targetHoldSec ?? 30 : undefined;
    const reps = !isIsometric ? item.targetReps ?? 10 : undefined;
    out.push({
      ...item,
      id: `${prefix}_${idx}`,
      blockLabel,
      exerciseId: resolvedId,
      name: resolveExerciseName(resolvedId),
      isIsometric,
      targetHoldSec: holdSec,
      targetReps: reps,
      setsReps: buildSetsReps(item.sets, isIsometric, holdSec, reps),
      keyCue: resolveKeyCue(resolvedId),
      progressionTrigger: resolveProgressionTrigger(resolvedId),
      role: def.defaultRole,
      stopRule: def.stopRule,
      unlockRule: def.unlockRule,
      microStepLabel: def.microSteps?.[0],
    });
  }

  return out.map((rx, i) => ({
    ...rx,
    restCue:
      i === out.length - 1 && /^Flow straight to W\d+$/i.test(rx.restCue)
        ? 'Start Block A fresh'
        : i < out.length - 1 && /^Flow straight to W\d+$/i.test(rx.restCue)
          ? `Flow straight to W${i + 2}`
          : rx.restCue,
  }));
}

interface RawPrescriptionSpec {
  blockLabel: string;
  pairGroup: 'A' | 'B' | 'C';
  exerciseId: string;
  baseSets: number;
  isIsometric: boolean;
  targetHoldSec?: number;
  targetReps?: number;
  suffix?: string;
  tempoOrHold: string;
  intensity: string;
  keyCue?: string;
  progressionTrigger?: string;
  role?: string;
  stopRule?: string;
  unlockRule?: string;
  microStepLabel?: string;
  restCue?: string;
  bandAssistance?: string;
  restMobilityNote?: string;
  restMobilityExerciseId?: string;
  skillId?: SkillId;
  rung?: number;
}

/**
 * Generates wave-differentiated specs for any skill ladder rung.
 * Isometric W3 peak holds are strictly capped at <= 82% of calibrated max hold!
 */
function skillSpec(
  profile: AthleteProfile,
  skillId: SkillId,
  rung: number,
  blockLabel: string,
  pairGroup: 'A' | 'B' | 'C',
  baseSets: number,
  weekInPhase: number,
  waveStage: WaveStage,
  phaseNumber: number,
  extra?: Partial<RawPrescriptionSpec>
): RawPrescriptionSpec {
  const clampedRung = clamp(rung, 0, 7);
  const rungData = getLadderRung(skillId, clampedRung);
  const isIso = rungData?.isIsometric ?? false;
  const exerciseId = rungData?.exerciseId ?? (isIso ? 'fl_tuck' : 'hspu_pike_elevated');
  const isDeload = waveStage === 'deload';

  if (isIso) {
    const estimatedMax = getCalibratedMaxHold(profile, skillId, clampedRung);
    const prilepin = calculatePrilepin(estimatedMax, true, 'strength');
    const baseHold = Math.max(4, prilepin.perSetTarget);
    const peakCap = Math.max(baseHold, Math.floor(estimatedMax * 0.82));

    let holdSec = baseHold;
    if (waveStage === 'volume') {
      holdSec = Math.min(peakCap, baseHold + 1);
    } else if (waveStage === 'peak') {
      holdSec = Math.min(peakCap, baseHold <= 8 ? baseHold + 1 : baseHold + 2);
    }

    const actualPct = Math.round((holdSec / Math.max(1, estimatedMax)) * 100);
    const pctLabel =
      waveStage === 'deload'
        ? `${Math.min(65, actualPct)}% Max`
        : `${Math.min(82, actualPct)}% Max`;

    const tempoOrHold =
      skillId === 'planche'
        ? `0° Lock · Lean ${leanCmForPhase(phaseNumber, weekInPhase)}`
        : skillId === 'front_lever' || skillId === 'back_lever'
          ? waveStage === 'peak'
            ? '0° Lock · Peak PPT Hold'
            : waveStage === 'volume'
              ? '0° Lock · Density Hold'
              : '0° Lock · Depress + PPT'
          : waveStage === 'peak'
            ? 'Quiet Line · Peak Tension'
            : waveStage === 'volume'
              ? 'Quiet Line · Density'
              : 'Stacked Line · Static';

    return {
      blockLabel,
      pairGroup,
      exerciseId,
      baseSets,
      isIsometric: true,
      targetHoldSec: holdSec,
      tempoOrHold,
      intensity: waveIntensityLabel(waveStage, pctLabel),
      skillId,
      rung: clampedRung,
      ...extra,
    };
  }

  const estimatedMaxReps = getCalibratedMaxReps(profile, skillId, clampedRung);
  const baseReps = Math.max(
    1,
    Math.min(
      rungData?.targetReps ?? 6,
      calculatePrilepin(estimatedMaxReps, false, 'strength').perSetTarget
    )
  );
  const repDelta = waveStage === 'volume' ? 1 : waveStage === 'peak' ? 2 : 0;
  const reps = isDeload ? Math.max(1, baseReps) : Math.max(1, baseReps + repDelta);
  const tempoOrHold =
    skillId === 'hspu' && exerciseId === 'hspu_wall_partial'
      ? `Dead-Stop · ${padStackForPhase(phaseNumber, weekInPhase)}`
      : waveStage === 'accumulation'
        ? 'Tempo 4-1-X'
        : waveStage === 'volume'
          ? 'Tempo 4-1-X · Density'
          : waveStage === 'peak'
            ? 'Tempo 5-1-X · Peak'
            : 'Tempo 3-1-X · Crisp';

  return {
    blockLabel,
    pairGroup,
    exerciseId,
    baseSets,
    isIsometric: false,
    targetReps: reps,
    tempoOrHold,
    intensity: waveIntensityLabel(waveStage),
    skillId,
    rung: clampedRung,
    ...extra,
  };
}

function buildDynamicWaveSpec(
  blockLabel: string,
  pairGroup: 'A' | 'B' | 'C',
  exerciseId: string,
  baseSets: number,
  baseReps: number,
  waveStage: WaveStage,
  opts?: Partial<RawPrescriptionSpec> & {
    tempoBase?: string;
    tempoVol?: string;
    tempoPeak?: string;
    intensityPrefix?: string;
  }
): RawPrescriptionSpec {
  const reps =
    waveStage === 'accumulation'
      ? baseReps
      : waveStage === 'volume'
        ? baseReps + 1
        : waveStage === 'peak'
          ? Math.min(12, baseReps + 2)
          : baseReps;
  const tempoOrHold =
    waveStage === 'accumulation'
      ? opts?.tempoBase ?? 'Tempo 3-1-X'
      : waveStage === 'volume'
        ? opts?.tempoVol ?? 'Tempo 3-1-X · Density'
        : waveStage === 'peak'
          ? opts?.tempoPeak ?? 'Tempo 4-1-X · Peak'
          : 'Tempo 3-0-X · Crisp';
  return {
    blockLabel,
    pairGroup,
    exerciseId,
    baseSets,
    isIsometric: false,
    targetReps: reps,
    suffix: opts?.suffix,
    tempoOrHold,
    intensity: waveIntensityLabel(waveStage, opts?.intensityPrefix),
    keyCue: opts?.keyCue,
    progressionTrigger: opts?.progressionTrigger,
    bandAssistance: opts?.bandAssistance,
    restMobilityNote: opts?.restMobilityNote,
    restMobilityExerciseId: opts?.restMobilityExerciseId,
    skillId: opts?.skillId,
    rung: opts?.rung,
  };
}

function buildIsoWaveSpec(
  blockLabel: string,
  pairGroup: 'A' | 'B' | 'C',
  exerciseId: string,
  baseSets: number,
  baseHoldSec: number,
  waveStage: WaveStage,
  opts?: Partial<RawPrescriptionSpec> & {
    tempoBase?: string;
    tempoVol?: string;
    tempoPeak?: string;
    intensityPrefix?: string;
  }
): RawPrescriptionSpec {
  const step = baseHoldSec <= 8 ? 1 : 2;
  const holdSec =
    waveStage === 'accumulation'
      ? baseHoldSec
      : waveStage === 'volume'
        ? baseHoldSec + step
        : waveStage === 'peak'
          ? baseHoldSec + step * 2
          : Math.max(4, baseHoldSec);
  const tempoOrHold =
    waveStage === 'accumulation'
      ? opts?.tempoBase ?? '0° Lock · Static'
      : waveStage === 'volume'
        ? opts?.tempoVol ?? '0° Lock · Tight Hold'
        : waveStage === 'peak'
          ? opts?.tempoPeak ?? '0° Lock · Peak Tension'
          : '0° Lock · Crisp Hold';
  return {
    blockLabel,
    pairGroup,
    exerciseId,
    baseSets,
    isIsometric: true,
    targetHoldSec: holdSec,
    tempoOrHold,
    intensity: waveIntensityLabel(waveStage, opts?.intensityPrefix),
    keyCue: opts?.keyCue,
    progressionTrigger: opts?.progressionTrigger,
    bandAssistance: opts?.bandAssistance,
    restMobilityNote: opts?.restMobilityNote,
    restMobilityExerciseId: opts?.restMobilityExerciseId,
    skillId: opts?.skillId,
    rung: opts?.rung,
  };
}

function getHipMobility(profile: AthleteProfile): {
  restMobilityNote: string;
  restMobilityExerciseId: string;
} {
  if (profile.benchmarks.hipFlexorTight === false) {
    return {
      restMobilityNote: 'Thoracic Extension — 30s active opener',
      restMobilityExerciseId: 'thoracic_extension_bench',
    };
  }
  return {
    restMobilityNote: 'PNF Couch Stretch — 45s / side',
    restMobilityExerciseId: 'mob_couch_stretch',
  };
}

function getHamstringMobility(profile: AthleteProfile): {
  restMobilityNote: string;
  restMobilityExerciseId: string;
} {
  if (profile.benchmarks.hamstringsFlexible === false) {
    return {
      restMobilityNote: 'Jefferson Curl — 5 slow reps during rest',
      restMobilityExerciseId: 'jefferson_curl',
    };
  }
  return {
    restMobilityNote: 'Pancake Stretch — 45s chest-forward',
    restMobilityExerciseId: 'mob_pancake_stretch',
  };
}

function resolveRestMobility(
  restMobilityExerciseId: string | undefined,
  restMobilityNote: string | undefined,
  equipmentAvailable: EquipmentTag[]
): { restMobilityExerciseId?: string; restMobilityNote?: string } {
  if (!restMobilityExerciseId) {
    return { restMobilityExerciseId, restMobilityNote };
  }
  const available = new Set<EquipmentTag>([...equipmentAvailable, 'none', 'floor']);
  if (isExerciseEquipmentAvailable(restMobilityExerciseId, available)) {
    return { restMobilityExerciseId, restMobilityNote };
  }
  const fallback = applyEquipmentFallback(restMobilityExerciseId, equipmentAvailable, false);
  const safeId = isExerciseEquipmentAvailable(fallback, available)
    ? fallback
    : 'mob_pancake_stretch';
  return {
    restMobilityExerciseId: safeId,
    restMobilityNote: `${resolveExerciseName(safeId)} — 30–45s during rest`,
  };
}

function resolveMicroStepLabel(
  finalExerciseId: string,
  originalExerciseId: string,
  skillId: SkillId | undefined,
  rung: number | undefined,
  microStepIndex?: Partial<Record<string, number>>,
  explicit?: string
): string | undefined {
  if (explicit && explicit.trim().length > 0 && finalExerciseId === originalExerciseId) {
    return explicit;
  }
  const effectiveDef = EXERCISE_DB[finalExerciseId];
  const resolvedSkillId =
    finalExerciseId === originalExerciseId ? skillId : effectiveDef?.skillId;
  const resolvedRung =
    finalExerciseId === originalExerciseId ? rung : effectiveDef?.rung;

  if (resolvedSkillId !== undefined && resolvedRung !== undefined) {
    const steps = getLadderRung(
      resolvedSkillId,
      clamp(Math.round(resolvedRung), 0, 7)
    )?.microSteps;
    if (steps && steps.length > 0) {
      const rawIdx =
        microStepIndex?.[formatMicroStepKey(resolvedSkillId, resolvedRung)] ?? 0;
      const idx = clamp(Number.isFinite(rawIdx) ? Math.round(rawIdx) : 0, 0, steps.length - 1);
      return `Step ${idx + 1}/${steps.length} · ${steps[idx]}`;
    }
  }
  const defSteps = effectiveDef?.microSteps;
  if (defSteps && defSteps.length > 0) {
    return `Step 1/${defSteps.length} · ${defSteps[0]}`;
  }
  return undefined;
}

function finalizePrescription(
  spec: RawPrescriptionSpec,
  weekNumber: number,
  slotType: DaySlotType,
  profile: AthleteProfile,
  waveStage: WaveStage,
  exerciseOverrides?: Record<string, string>,
  slotOverrides?: Record<string, string>,
  microStepIndex?: Partial<Record<string, number>>
): ExercisePrescription {
  const id = `w${weekNumber}_${slotType}_${spec.blockLabel}`;
  const slotKey = `${slotType}_${spec.blockLabel}`;
  const isDeload = waveStage === 'deload';
  const intensityMode = profile.intensityMode;
  const isNeckAdjacent = NECK_ADJACENT_HEAVY_IDS.has(spec.exerciseId);

  const allowWeighted = spec.pairGroup === 'C';
  let finalExerciseId = applyEquipmentFallback(
    spec.exerciseId,
    profile.equipmentAvailable,
    allowWeighted
  );
  let swappedForCervical = false;

  if (intensityMode === 'cervical_safe') {
    const candidate = resolveCervicalSwap(finalExerciseId);
    if (candidate !== finalExerciseId) {
      finalExerciseId = applyEquipmentFallback(
        candidate,
        profile.equipmentAvailable,
        allowWeighted
      );
      swappedForCervical = true;
    }
  }

  // Override precedence: exact week override > phase/slot override > compiled default
  const overrideCandidate = exerciseOverrides?.[id] ?? slotOverrides?.[slotKey];
  const wasManuallyOverridden = Boolean(
    overrideCandidate && EXERCISE_DB[overrideCandidate]
  );
  if (wasManuallyOverridden && overrideCandidate) {
    finalExerciseId = overrideCandidate;
  }

  const sets = adjustSets(
    spec.baseSets,
    intensityMode,
    isDeload,
    isNeckAdjacent || swappedForCervical
  );

  const exerciseDef = EXERCISE_DB[finalExerciseId];
  const isIsometric = exerciseDef ? exerciseDef.isIsometric : spec.isIsometric;
  const sameExercise = finalExerciseId === spec.exerciseId;

  let holdSec = isIsometric ? spec.targetHoldSec ?? 12 : undefined;
  let reps = !isIsometric ? spec.targetReps ?? 8 : undefined;
  if (swappedForCervical && !isIsometric && spec.isIsometric) {
    reps = waveStage === 'volume' ? 9 : waveStage === 'peak' ? 10 : 8;
    holdSec = undefined;
  }
  if (swappedForCervical && isIsometric && !spec.isIsometric) {
    holdSec = waveStage === 'volume' ? 22 : waveStage === 'peak' ? 25 : 20;
    reps = undefined;
  }
  if (swappedForCervical && finalExerciseId === 'db_overhead_press') {
    reps = waveStage === 'volume' ? 9 : waveStage === 'peak' ? 10 : 8;
  }
  if (swappedForCervical && finalExerciseId === 'press_seated_compression') {
    holdSec = waveStage === 'volume' ? 20 : waveStage === 'peak' ? 24 : 16;
  }
  if (swappedForCervical && finalExerciseId === 'bar_hang_hollow') {
    holdSec = waveStage === 'volume' ? 30 : waveStage === 'peak' ? 35 : 25;
  }
  if (swappedForCervical && finalExerciseId === 'mob_pike_compression') {
    holdSec = waveStage === 'volume' ? 20 : waveStage === 'peak' ? 24 : 16;
  }
  if (swappedForCervical && finalExerciseId === 'mob_pancake_stretch') {
    holdSec = waveStage === 'volume' ? 40 : waveStage === 'peak' ? 45 : 35;
  }
  if (swappedForCervical && finalExerciseId === 'lsit_parallettes') {
    holdSec = waveStage === 'volume' ? 14 : waveStage === 'peak' ? 16 : 12;
  }
  if (swappedForCervical && finalExerciseId === 'hollow_body_rock') {
    holdSec = waveStage === 'volume' ? 22 : waveStage === 'peak' ? 25 : 20;
  }

  // Keep hold/rep dosing biomechanically accurate when swapping onto a different movement mode
  if (!sameExercise && !swappedForCervical) {
    const swappedSkill = exerciseDef?.skillId;
    const swappedRung = exerciseDef?.rung;
    const rungData =
      swappedSkill !== undefined && swappedRung !== undefined
        ? getLadderRung(swappedSkill, swappedRung)
        : undefined;

    if (isIsometric && !spec.isIsometric) {
      const targetMax =
        swappedSkill !== undefined && swappedRung !== undefined
          ? getCalibratedMaxHold(profile, swappedSkill, swappedRung)
          : rungData?.targetHoldSec ?? 12;
      const baseHold = Math.max(4, calculatePrilepin(targetMax, true, 'strength').perSetTarget);
      holdSec =
        waveStage === 'peak'
          ? Math.min(Math.max(baseHold, Math.floor(targetMax * 0.82)), baseHold + 1)
          : waveStage === 'volume'
            ? baseHold + 1
            : baseHold;
      reps = undefined;
    } else if (!isIsometric && spec.isIsometric) {
      const baseReps = Math.max(
        1,
        Math.min(
          rungData?.targetReps ?? 6,
          swappedSkill !== undefined && swappedRung !== undefined
            ? calculatePrilepin(
                getCalibratedMaxReps(profile, swappedSkill, swappedRung),
                false,
                'strength'
              ).perSetTarget
            : 5
        )
      );
      reps =
        waveStage === 'peak' ? baseReps + 2 : waveStage === 'volume' ? baseReps + 1 : baseReps;
      holdSec = undefined;
    }
  }

  const setsReps = buildSetsReps(sets, isIsometric, holdSec, reps, sameExercise ? spec.suffix : undefined);
  const name = resolveExerciseName(finalExerciseId);
  const restCue = spec.restCue ?? restCueForBlock(spec.blockLabel, spec.pairGroup);
  const keyCue = resolveKeyCue(
    finalExerciseId,
    sameExercise ? spec.keyCue : undefined
  );
  const progressionTrigger = isDeload
    ? 'Deload check: crisp pain-free form → attempt Phase Gate test.'
    : resolveProgressionTrigger(
        finalExerciseId,
        sameExercise ? spec.progressionTrigger : undefined
      );

  const tempoOrHold = sameExercise
    ? spec.tempoOrHold
    : exerciseDef?.defaultTempoOrHold ?? (isIsometric ? '0° Lock · Static' : 'Tempo 3-1-X');
  const role =
    (sameExercise && spec.role?.trim()) ||
    exerciseDef?.defaultRole ||
    'Quality Skill Work';
  const stopRule =
    (sameExercise && spec.stopRule?.trim()) ||
    exerciseDef?.stopRule ||
    'Stop set immediately if tempo or posture breaks.';
  const unlockRule = isDeload
    ? 'Crisp pain-free deload sets → test Phase Graduation Gate.'
    : (sameExercise && spec.unlockRule?.trim()) ||
      exerciseDef?.unlockRule ||
      progressionTrigger;
  const microStepLabel = resolveMicroStepLabel(
    finalExerciseId,
    spec.exerciseId,
    spec.skillId,
    spec.rung,
    microStepIndex,
    spec.microStepLabel
  );
  const safeMobility = resolveRestMobility(
    spec.restMobilityExerciseId,
    spec.restMobilityNote,
    profile.equipmentAvailable
  );

  return {
    id,
    blockLabel: spec.blockLabel,
    exerciseId: finalExerciseId,
    name,
    sets,
    setsReps,
    tempoOrHold,
    intensity: spec.intensity,
    restCue,
    keyCue,
    progressionTrigger,
    role,
    stopRule,
    unlockRule,
    microStepLabel,
    isIsometric,
    targetHoldSec: holdSec,
    targetReps: reps,
    pairGroup: spec.pairGroup,
    restMobilityNote: safeMobility.restMobilityNote,
    restMobilityExerciseId: safeMobility.restMobilityExerciseId,
    skillId: sameExercise ? spec.skillId : exerciseDef?.skillId,
    rung: sameExercise ? spec.rung : exerciseDef?.rung,
    bandAssistance: sameExercise ? spec.bandAssistance : exerciseDef?.bandHint,
  };
}

/**
 * Ensures cervical-safe swaps never duplicate the same exercise inside a day/pair
 * and always respect the athlete's available equipment (no ring/missing-gear leaks).
 */
function dedupeCervicalDay(
  prescriptions: ExercisePrescription[],
  waveStage: WaveStage,
  equipmentAvailable: EquipmentTag[]
): ExercisePrescription[] {
  const seen = new Set<string>();
  const available = new Set<EquipmentTag>([...equipmentAvailable, 'none', 'floor']);
  const defaultPool = [
    'hollow_body_rock',
    'scapula_pushup',
    'pl_planche_lean',
    'pseudo_planche_pushup',
    'mob_pancake_stretch',
    'thoracic_extension_bench',
    'lsit_parallettes',
  ];
  return prescriptions.map((rx) => {
    if (!seen.has(rx.exerciseId)) {
      seen.add(rx.exerciseId);
      return rx;
    }
    const allowWeighted = rx.pairGroup === 'C';
    const pool = [...(CERVICAL_DEDUPE_POOLS[rx.exerciseId] ?? []), ...defaultPool];
    const replacement = pool.find(
      (id) =>
        !seen.has(id) &&
        Boolean(EXERCISE_DB[id]) &&
        (allowWeighted || !WEIGHTED_BLOCK_C_IDS.has(id)) &&
        isExerciseEquipmentAvailable(id, available)
    );
    if (!replacement) {
      seen.add(rx.exerciseId);
      return rx;
    }
    seen.add(replacement);
    const def = EXERCISE_DB[replacement];
    const isIso = def?.isIsometric ?? rx.isIsometric;
    const holdSec = isIso
      ? waveStage === 'volume'
        ? 22
        : waveStage === 'peak'
          ? 25
          : 20
      : undefined;
    const reps = !isIso
      ? waveStage === 'volume'
        ? 9
        : waveStage === 'peak'
          ? 10
          : 8
      : undefined;
    return {
      ...rx,
      exerciseId: replacement,
      name: resolveExerciseName(replacement),
      isIsometric: isIso,
      targetHoldSec: holdSec,
      targetReps: reps,
      setsReps: buildSetsReps(rx.sets, isIso, holdSec, reps),
      keyCue: resolveKeyCue(replacement),
      progressionTrigger: resolveProgressionTrigger(replacement),
      role: def?.defaultRole ?? rx.role,
      stopRule: def?.stopRule ?? rx.stopRule,
      unlockRule: def?.unlockRule ?? rx.unlockRule,
      microStepLabel: def?.microSteps?.[0]
        ? `Step 1/${def.microSteps.length} · ${def.microSteps[0]}`
        : undefined,
      skillId: def?.skillId,
      rung: def?.rung,
    };
  });
}

function estimateGymMinutes(
  prescriptions: ExercisePrescription[],
  intensityMode: IntensityMode,
  isDeload: boolean
): number {
  const totalSets = prescriptions.reduce((sum, p) => sum + p.sets, 0);
  const raw = 6 + totalSets * 2.4;
  if (isDeload) return clamp(Math.round(raw), 30, 44);
  if (intensityMode === 'moderate') return clamp(Math.round(raw), 38, 48);
  return clamp(Math.round(raw), 48, 58);
}

function buildGymDaySpecs(
  profile: AthleteProfile,
  slotType: 'sa_a' | 'ba_a' | 'sa_b' | 'ba_b',
  phaseNumber: number,
  weekInPhase: number,
  waveStage: WaveStage,
  bandLevels?: Partial<Record<SkillId, BandLevel>>
): {
  title: string;
  subtitle: string;
  focusSkills: SkillId[];
  specs: RawPrescriptionSpec[];
} {
  const goal: PrimaryGoalId = profile.primaryGoal;
  const press = getPressExercisePair(profile, phaseNumber);
  const isPressNegP1 = needsPressNegatives(profile) && phaseNumber === 1;
  const isPressBandP2 = needsPressNegatives(profile) && phaseNumber === 2;
  const pressBand = bandForPhase('press_hs', phaseNumber, weekInPhase, profile, bandLevels);
  const flBand = bandForPhase('front_lever', phaseNumber, weekInPhase, profile, bandLevels);
  const hipMob = getHipMobility(profile);
  const hamMob = getHamstringMobility(profile);

  const hspuRung = getPhaseRung(profile, 'hspu', phaseNumber);
  const flRung = getPhaseRung(profile, 'front_lever', phaseNumber);
  const blRung = getPhaseRung(profile, 'back_lever', phaseNumber);
  const plRung = getPhaseRung(profile, 'planche', phaseNumber);
  const hsRung = getPhaseRung(profile, 'handstand', phaseNumber);
  const muRung = getPhaseRung(profile, 'muscle_up', phaseNumber);

  const pullSuffix = profile.benchmarks.weightedPullUpKg
    ? `(+${profile.benchmarks.weightedPullUpKg} kg)`
    : undefined;
  const dipSuffix = profile.benchmarks.weightedDipKg
    ? `(+${profile.benchmarks.weightedDipKg} kg)`
    : undefined;
  const decSuffix = profile.benchmarks.weightedDeclinePushUpKg
    ? `(+${profile.benchmarks.weightedDeclinePushUpKg} kg)`
    : undefined;

  const pressPrimarySpec = (blockLabel: string, pairGroup: 'A' | 'B', baseSets: number) =>
    isPressNegP1
      ? buildDynamicWaveSpec(blockLabel, pairGroup, press.primaryId, baseSets, 3, waveStage, {
          tempoBase: 'Tempo 4-1-X (Lower)',
          tempoVol: 'Tempo 5-0-X (Lower)',
          tempoPeak: 'Tempo 6-0-X (Lower)',
          restMobilityNote: 'Seated Straddle Compression — 15–20s lift during rest',
          restMobilityExerciseId: 'press_seated_compression',
          skillId: 'press_hs',
          rung: press.primaryRung,
        })
      : isPressBandP2
        ? buildDynamicWaveSpec(blockLabel, pairGroup, press.primaryId, baseSets, 4, waveStage, {
            tempoBase: '1s Top Float · Pause',
            tempoVol: '2s Top Float · Control',
            tempoPeak: '2s Hover · Lighter Band',
            bandAssistance: pressBand,
            intensityPrefix: pressBand,
            restMobilityNote: 'Seated Straddle Compression — 15–20s lift during rest',
            restMobilityExerciseId: 'press_seated_compression',
            skillId: 'press_hs',
            rung: press.primaryRung,
          })
        : skillSpec(profile, 'press_hs', press.primaryRung, blockLabel, pairGroup, baseSets, weekInPhase, waveStage, phaseNumber, {
            restMobilityNote: 'Seated Straddle Compression — 15–20s lift during rest',
            restMobilityExerciseId: 'press_seated_compression',
          });

  const pressCompanionSpec = (blockLabel: string, pairGroup: 'A' | 'B', baseSets: number) =>
    isPressNegP1
      ? skillSpec(profile, 'press_hs', press.companionRung, blockLabel, pairGroup, baseSets, weekInPhase, waveStage, phaseNumber, {
          tempoOrHold:
            waveStage === 'accumulation'
              ? 'Stacked Float · Tip-Toe'
              : waveStage === 'volume'
                ? 'Stacked Float · Light Toes'
                : waveStage === 'peak'
                  ? 'Stacked Float · Micro Hover'
                  : 'Stacked Float · Crisp',
          ...hamMob,
        })
      : isPressBandP2
        ? buildDynamicWaveSpec(blockLabel, pairGroup, 'press_ctw_straddle_neg', baseSets, 3, waveStage, {
            tempoBase: 'Tempo 5-1-X (Lower)',
            tempoVol: 'Tempo 6-0-X (Lower)',
            tempoPeak: 'Tempo 6-1-X · Pause Bottom',
            ...hamMob,
            skillId: 'press_hs',
            rung: 2,
          })
        : skillSpec(profile, 'press_hs', press.companionRung, blockLabel, pairGroup, baseSets, weekInPhase, waveStage, phaseNumber, hamMob);

  const pressBandSpec = (blockLabel: string, pairGroup: 'A' | 'B' | 'C', baseSets: number) =>
    buildDynamicWaveSpec(blockLabel, pairGroup, 'press_band_straddle_liftoff', baseSets, 4, waveStage, {
      tempoBase: '1s Top Float · Pause',
      tempoVol: '2s Top Float · Control',
      tempoPeak: '2s Hover · Lighter Band',
      bandAssistance: pressBand,
      intensityPrefix: pressBand,
      restMobilityNote: 'Seated Straddle Compression — 15–20s lift during rest',
      restMobilityExerciseId: 'press_seated_compression',
    });

  const flBandSpec = (blockLabel: string, pairGroup: 'A' | 'B' | 'C', baseSets: number) =>
    buildIsoWaveSpec(blockLabel, pairGroup, 'fl_band_full', baseSets, 8, waveStage, {
      tempoBase: '0° Lock · Full Line',
      tempoVol: '0° Lock · Tight Glutes',
      tempoPeak: '0° Lock · Peak PPT',
      bandAssistance: flBand,
      intensityPrefix: flBand,
    });

  const maintFlSpec = (label: string, group: 'A' | 'B', baseSets: number) =>
    isSkillOff(profile, 'front_lever')
      ? buildIsoWaveSpec(label, group, 'lsit_parallettes', baseSets, 14, waveStage)
      : skillSpec(profile, 'front_lever', flRung, label, group, baseSets, weekInPhase, waveStage, phaseNumber, {
          restMobilityNote: 'Pike Compression — 20s active lifts',
          restMobilityExerciseId: 'mob_pike_compression',
        });

  const maintBlSpec = (label: string, group: 'A' | 'B', baseSets: number) =>
    isSkillOff(profile, 'back_lever')
      ? buildDynamicWaveSpec(label, group, 'hollow_body_rock', baseSets, 8, waveStage)
      : skillSpec(profile, 'back_lever', blRung, label, group, baseSets, weekInPhase, waveStage, phaseNumber);

  const hspuPikeTransferSpec = (blockLabel: string, pairGroup: 'A' | 'B' | 'C', baseSets: number) =>
    buildDynamicWaveSpec(
      blockLabel,
      pairGroup,
      phaseNumber >= 5 ? 'hspu_banded' : 'hspu_parallette_box_pike',
      baseSets,
      5,
      waveStage,
      {
        tempoBase: '1s Dead-Stop Bottom',
        tempoVol: '1.5s Dead-Stop Bottom',
        tempoPeak: '2s Dead-Stop · Tripod',
        ...hipMob,
      }
    );

  const plancheLeanSpec = (blockLabel: string, pairGroup: 'A' | 'B' | 'C', baseSets: number) =>
    buildIsoWaveSpec(blockLabel, pairGroup, 'pl_planche_lean', baseSets, 18, waveStage, {
      tempoBase: `Lean ${leanCmForPhase(phaseNumber, 1)}`,
      tempoVol: `Lean ${leanCmForPhase(phaseNumber, 2)}`,
      tempoPeak: `Lean ${leanCmForPhase(phaseNumber, 3)}`,
    });

  // Heavy mechanical tension Block C finishers (strictly 2–3 × 6–10 @ RPE 8–9)
  const cWeightedDip = (label: string) =>
    buildDynamicWaveSpec(label, 'C', 'w_dip', 3, 6, waveStage, {
      suffix: dipSuffix,
      tempoBase: 'Tempo 3-1-X',
      tempoVol: 'Tempo 3-1-X · Control',
      tempoPeak: 'Tempo 4-1-X · Heavy',
      restMobilityNote: 'Pike Compression — 20s active lifts',
      restMobilityExerciseId: 'mob_pike_compression',
    });

  const cDbOverhead = (label: string) =>
    buildDynamicWaveSpec(label, 'C', 'db_overhead_press', 3, 7, waveStage, {
      tempoBase: 'Tempo 3-0-X',
      tempoVol: 'Tempo 3-1-X',
      tempoPeak: 'Tempo 3-1-X · Top Lock',
    });

  const cWeightedPullup = (label: string, explosive = false) =>
    buildDynamicWaveSpec(label, 'C', 'w_pullup', 3, 6, waveStage, {
      suffix: pullSuffix,
      tempoBase: explosive ? 'Explosive C2B · 2-1-X' : 'Tempo 3-1-X',
      tempoVol: explosive ? 'High Pull · 2-1-X' : 'Tempo 3-1-X · Control',
      tempoPeak: explosive ? 'Sternum Pull · Peak' : 'Tempo 4-1-X · Heavy',
      ...hipMob,
    });

  const cWeightedDeclinePushup = (label: string) =>
    buildDynamicWaveSpec(label, 'C', 'w_decline_pushup', 3, 8, waveStage, {
      suffix: decSuffix,
      tempoBase: 'Tempo 3-1-X',
      tempoVol: 'Tempo 3-1-X · Hollow',
      tempoPeak: 'Tempo 4-1-X · Protract',
    });

  const cSaPulldown = (label: string) =>
    buildDynamicWaveSpec(label, 'C', 'sa_pulldown_straight_arm', 3, 8, waveStage, {
      tempoBase: '1s Hip Pause · 0° Elbow',
      tempoVol: '1.5s Hip Pause · Heavy',
      tempoPeak: '2s Hip Squeeze · Peak',
    });

  const cZanettiRaise = (label: string) =>
    buildDynamicWaveSpec(label, 'C', 'pl_zanetti_raise', 3, 7, waveStage, {
      tempoBase: '1s Shoulder-Line Hold',
      tempoVol: '1.5s Top Hold · Control',
      tempoPeak: '2s Top Hold · Peak',
    });

  const cPppu = (label: string) =>
    buildDynamicWaveSpec(label, 'C', 'pseudo_planche_pushup', 3, 6, waveStage, {
      tempoBase: '2s Top Protract Pause',
      tempoVol: '2s Top · +1 Rep',
      tempoPeak: '2s Top · Lean +2 cm',
      ...hamMob,
    });

  const cFacePull = (label: string) =>
    buildDynamicWaveSpec(label, 'C', 'face_pull_band', 3, 8, waveStage, {
      tempoBase: '2s External-Rot Hold',
      tempoVol: '2s Hold · Step Back',
      tempoPeak: '3s Hold · Peak Tension',
      ...hipMob,
    });

  if (goal === 'front_lever') {
    if (slotType === 'sa_a') {
      return {
        title: 'Straight-Arm A · Front Lever Primary',
        subtitle: 'Prilepin FL static + band-assisted full line + FL raises',
        focusSkills: ['front_lever', 'back_lever'],
        specs: [
          skillSpec(profile, 'front_lever', flRung, 'A1', 'A', 4, weekInPhase, waveStage, phaseNumber, hamMob),
          flBandSpec('A2', 'A', 4),
          buildDynamicWaveSpec('B1', 'B', 'fl_raise_pull', 3, 4, waveStage, {
            tempoBase: 'Tempo 3-1-X',
            tempoVol: 'Tempo 4-1-X',
            tempoPeak: 'Tempo 5-1-X · Control',
            skillId: 'front_lever',
          }),
          maintBlSpec('B2', 'B', 3),
          cSaPulldown('C1'),
          cFacePull('C2'),
        ],
      };
    }
    if (slotType === 'sa_b') {
      return {
        title: 'Straight-Arm B · FL Volume & Press',
        subtitle: 'FL back-off static + ice cream maker + Press HS float',
        focusSkills: ['front_lever', 'press_hs', 'handstand'],
        specs: [
          skillSpec(profile, 'front_lever', Math.max(0, flRung - 1), 'A1', 'A', 4, weekInPhase, waveStage, phaseNumber),
          pressBandSpec('A2', 'A', 3),
          buildDynamicWaveSpec('B1', 'B', 'fl_ice_cream_maker', 3, 4, waveStage, {
            tempoBase: '1s Lever Pause',
            tempoVol: '2s Lever Pause',
            tempoPeak: '2s Pause · Open Hips',
            skillId: 'front_lever',
          }),
          skillSpec(profile, 'handstand', hsRung, 'B2', 'B', 3, weekInPhase, waveStage, phaseNumber),
          cPppu('C1'),
          cSaPulldown('C2'),
        ],
      };
    }
    if (slotType === 'ba_a') {
      return {
        title: 'Bent-Arm A · FL Dynamic Pulls',
        subtitle: 'FL rows + HSPU transfer + weighted pull-up / SA pulldown',
        focusSkills: ['front_lever', 'hspu'],
        specs: [
          buildDynamicWaveSpec('A1', 'A', phaseNumber >= 3 ? 'fl_row_adv_tuck' : 'fl_row_tuck', 4, 6, waveStage, {
            tempoBase: 'Tempo 2-1-X',
            tempoVol: 'Tempo 3-1-X',
            tempoPeak: 'Tempo 3-2-X · Top Hold',
            ...hipMob,
          }),
          hspuPikeTransferSpec('A2', 'A', 3),
          skillSpec(profile, 'muscle_up', muRung, 'B1', 'B', 3, weekInPhase, waveStage, phaseNumber),
          buildDynamicWaveSpec('B2', 'B', 'dragon_flag_neg', 3, 4, waveStage),
          cWeightedPullup('C1'),
          cSaPulldown('C2'),
        ],
      };
    }
    return {
      title: 'Bent-Arm B · Pulling Carryover',
      subtitle: 'Dynamic FL pulls + overhead strength + weighted C-block',
      focusSkills: ['front_lever', 'muscle_up'],
      specs: [
        buildDynamicWaveSpec('A1', 'A', 'ring_or_cable_row', 4, 7, waveStage),
        skillSpec(profile, 'hspu', hspuRung, 'A2', 'A', 3, weekInPhase, waveStage, phaseNumber),
        buildDynamicWaveSpec('B1', 'B', 'mu_explosive_pullup', 3, 4, waveStage),
        buildDynamicWaveSpec('B2', 'B', 'landmine_or_incline_press', 3, 7, waveStage),
        cWeightedPullup('C1'),
        cWeightedDip('C2'),
      ],
    };
  }

  if (goal === 'planche') {
    if (slotType === 'sa_a') {
      return {
        title: 'Straight-Arm A · Planche Primary',
        subtitle: 'Prilepin planche holds + lean-to-tuck press + FL/BL maint',
        focusSkills: ['planche', 'front_lever', 'back_lever'],
        specs: [
          skillSpec(profile, 'planche', plRung, 'A1', 'A', 4, weekInPhase, waveStage, phaseNumber, hamMob),
          buildDynamicWaveSpec('A2', 'A', 'pl_tuck_press', 4, 3, waveStage, {
            tempoBase: '1s Tuck Float',
            tempoVol: '2s Tuck Float',
            tempoPeak: '2s Hold · Peak Lean',
            skillId: 'planche',
          }),
          plancheLeanSpec('B1', 'B', 3),
          maintFlSpec('B2', 'B', 3),
          cZanettiRaise('C1'),
          cFacePull('C2'),
        ],
      };
    }
    if (slotType === 'sa_b') {
      return {
        title: 'Straight-Arm B · Planche Volume & Press',
        subtitle: 'Planche back-off + Press HS specificity + BL maint',
        focusSkills: ['planche', 'press_hs', 'handstand'],
        specs: [
          skillSpec(profile, 'planche', Math.max(0, plRung - 1), 'A1', 'A', 4, weekInPhase, waveStage, phaseNumber),
          pressPrimarySpec('A2', 'A', 3),
          skillSpec(profile, 'handstand', hsRung, 'B1', 'B', 3, weekInPhase, waveStage, phaseNumber),
          maintBlSpec('B2', 'B', 3),
          cPppu('C1'),
          cFacePull('C2'),
        ],
      };
    }
    if (slotType === 'ba_a') {
      return {
        title: 'Bent-Arm A · Planche Pushing Drive',
        subtitle: 'Tuck planche push-ups + ring rows + Zanetti & weighted push',
        focusSkills: ['planche', 'hspu'],
        specs: [
          buildDynamicWaveSpec('A1', 'A', phaseNumber >= 3 ? 'pl_tuck_pushup' : 'pseudo_planche_pushup', 4, 6, waveStage, {
            tempoBase: '2s Top Protract Pause',
            tempoVol: '2s Top · Density',
            tempoPeak: '3s Top · Peak Lean',
            ...hipMob,
          }),
          buildDynamicWaveSpec('A2', 'A', 'ring_or_cable_row', 4, 7, waveStage),
          hspuPikeTransferSpec('B1', 'B', 3),
          buildIsoWaveSpec('B2', 'B', 'ring_support_rto', 3, 20, waveStage),
          cZanettiRaise('C1'),
          cWeightedDeclinePushup('C2'),
        ],
      };
    }
    return {
      title: 'Bent-Arm B · Anterior Delt Tension',
      subtitle: 'Ring/overhead pressing + MU + weighted dips & Zanetti',
      focusSkills: ['planche', 'muscle_up'],
      specs: [
        buildDynamicWaveSpec('A1', 'A', 'db_overhead_press', 4, 7, waveStage),
        skillSpec(profile, 'muscle_up', muRung, 'A2', 'A', 3, weekInPhase, waveStage, phaseNumber),
        buildDynamicWaveSpec('B1', 'B', 'ring_pushup_rto', 3, 7, waveStage),
        buildDynamicWaveSpec('B2', 'B', 'landmine_or_incline_press', 3, 7, waveStage),
        cWeightedDip('C1'),
        cZanettiRaise('C2'),
      ],
    };
  }

  if (goal === 'press_hs') {
    if (slotType === 'sa_a') {
      return {
        title: 'Straight-Arm A · Press HS Primary',
        subtitle: 'Press negatives / floats + band liftoffs + FL/BL maint',
        focusSkills: ['press_hs', 'front_lever', 'back_lever'],
        specs: [
          pressPrimarySpec('A1', 'A', 4),
          isPressBandP2 ? pressCompanionSpec('A2', 'A', 4) : pressBandSpec('A2', 'A', 4),
          maintFlSpec('B1', 'B', 3),
          maintBlSpec('B2', 'B', 3),
          cSaPulldown('C1'),
          cFacePull('C2'),
        ],
      };
    }
    if (slotType === 'sa_b') {
      return {
        title: 'Straight-Arm B · Press Float & Compression',
        subtitle: 'Press progression + HS line + Planche support',
        focusSkills: ['press_hs', 'handstand', 'planche'],
        specs: [
          pressPrimarySpec('A1', 'A', 4),
          pressCompanionSpec('A2', 'A', 3),
          skillSpec(profile, 'handstand', hsRung, 'B1', 'B', 3, weekInPhase, waveStage, phaseNumber),
          skillSpec(profile, 'planche', plRung, 'B2', 'B', 3, weekInPhase, waveStage, phaseNumber, hamMob),
          cPppu('C1'),
          cFacePull('C2'),
        ],
      };
    }
    if (slotType === 'ba_a') {
      return {
        title: 'Bent-Arm A · Overhead Press Carryover',
        subtitle: 'HSPU transfer + ring row + weighted dip & DB overhead',
        focusSkills: ['hspu', 'press_hs'],
        specs: [
          skillSpec(profile, 'hspu', hspuRung, 'A1', 'A', 4, weekInPhase, waveStage, phaseNumber, hipMob),
          buildDynamicWaveSpec('A2', 'A', 'ring_or_cable_row', 4, 7, waveStage),
          hspuPikeTransferSpec('B1', 'B', 3),
          buildIsoWaveSpec('B2', 'B', 'lsit_parallettes', 3, 14, waveStage),
          cWeightedDip('C1'),
          cDbOverhead('C2'),
        ],
      };
    }
    return {
      title: 'Bent-Arm B · Compression Push & MU',
      subtitle: 'Incline press + MU + weighted pull-up & box pike',
      focusSkills: ['muscle_up', 'hspu'],
      specs: [
        skillSpec(profile, 'muscle_up', muRung, 'A1', 'A', 3, weekInPhase, waveStage, phaseNumber, {
          restMobilityNote: 'Pike Compression — 20s pulses',
          restMobilityExerciseId: 'mob_pike_compression',
        }),
        buildDynamicWaveSpec('A2', 'A', 'landmine_or_incline_press', 3, 7, waveStage),
        buildDynamicWaveSpec('B1', 'B', 'fl_row_adv_tuck', 3, 6, waveStage),
        buildIsoWaveSpec('B2', 'B', 'press_seated_compression', 3, 16, waveStage),
        cWeightedPullup('C1'),
        hspuPikeTransferSpec('C2', 'C', 3),
      ],
    };
  }

  if (goal === 'muscle_up') {
    const baBMuRung = muRung >= 4 ? Math.max(2, muRung - 1) : 2;
    const baBMuId =
      muRung >= 4
        ? getLadderRung('muscle_up', baBMuRung)?.exerciseId ?? 'mu_transition_neg'
        : 'mu_transition_neg';

    if (slotType === 'sa_a') {
      return {
        title: 'Straight-Arm A · Lever & Press Maint',
        subtitle: 'Press HS band liftoffs + low-volume FL/BL maintenance',
        focusSkills: ['press_hs', 'front_lever', 'back_lever'],
        specs: [
          pressPrimarySpec('A1', 'A', 3),
          maintFlSpec('A2', 'A', 3),
          maintBlSpec('B1', 'B', 3),
          isPressBandP2 ? pressCompanionSpec('B2', 'B', 3) : pressBandSpec('B2', 'B', 3),
          cSaPulldown('C1'),
          cFacePull('C2'),
        ],
      };
    }
    if (slotType === 'sa_b') {
      const rtoId =
        !profile.equipmentAvailable.includes('rings') && plRung === 0
          ? 'bar_hang_hollow'
          : 'ring_support_rto';
      return {
        title: 'Straight-Arm B · Tendon Armor & HS',
        subtitle: 'RTO support + planche + freestanding HS & compression',
        focusSkills: ['planche', 'handstand'],
        specs: [
          buildIsoWaveSpec('A1', 'A', rtoId, 3, 18, waveStage),
          skillSpec(profile, 'planche', plRung, 'A2', 'A', 3, weekInPhase, waveStage, phaseNumber),
          skillSpec(profile, 'handstand', hsRung, 'B1', 'B', 3, weekInPhase, waveStage, phaseNumber),
          buildIsoWaveSpec('B2', 'B', 'press_seated_compression', 3, 16, waveStage),
          cPppu('C1'),
          cFacePull('C2'),
        ],
      };
    }
    if (slotType === 'ba_a') {
      return {
        title: 'Bent-Arm A · Muscle-Up Primary',
        subtitle: 'Strict MU skill + explosive pull & weighted C2B/dip',
        focusSkills: ['muscle_up', 'hspu'],
        specs: [
          skillSpec(profile, 'muscle_up', muRung, 'A1', 'A', 4, weekInPhase, waveStage, phaseNumber, hipMob),
          hspuPikeTransferSpec('A2', 'A', 3),
          buildDynamicWaveSpec('B1', 'B', 'mu_explosive_pullup', 3, 4, waveStage, {
            tempoBase: 'Explosive Sternum Pull',
            tempoVol: 'Explosive · Tight Rest',
            tempoPeak: 'Explosive · Peak Height',
          }),
          buildDynamicWaveSpec('B2', 'B', 'mu_straight_bar_dip', 3, 6, waveStage),
          cWeightedPullup('C1', true),
          cWeightedDip('C2'),
        ],
      };
    }
    return {
      title: 'Bent-Arm B · Transition & Power',
      subtitle: 'Scaled MU progression + rows + weighted pull-up/push',
      focusSkills: ['muscle_up'],
      specs: [
        baBMuId === 'mu_transition_neg'
          ? buildDynamicWaveSpec('A1', 'A', baBMuId, 4, 3, waveStage, {
              tempoBase: 'Tempo 4-0-1',
              tempoVol: 'Tempo 5-0-1',
              tempoPeak: 'Tempo 6-0-1 · Slow Catch',
              skillId: 'muscle_up',
              rung: baBMuRung,
            })
          : skillSpec(profile, 'muscle_up', baBMuRung, 'A1', 'A', 4, weekInPhase, waveStage, phaseNumber),
        buildDynamicWaveSpec('A2', 'A', 'ring_dip', 3, 6, waveStage),
        buildDynamicWaveSpec('B1', 'B', 'fl_row_adv_tuck', 3, 6, waveStage),
        buildDynamicWaveSpec('B2', 'B', 'landmine_or_incline_press', 3, 7, waveStage),
        cWeightedPullup('C1', true),
        cWeightedDeclinePushup('C2'),
      ],
    };
  }

  // Default Primary Goal: 'hspu' (Press HS secondary + 1x/wk FL & BL maint)
  if (slotType === 'sa_a') {
    return {
      title: 'Straight-Arm A · Press & Lever',
      subtitle: 'Press negatives / floats + 1×/wk FL & BL maintenance',
      focusSkills: ['press_hs', 'front_lever', 'back_lever'],
      specs: [
        pressPrimarySpec('A1', 'A', 4),
        pressCompanionSpec('A2', 'A', 4),
        maintFlSpec('B1', 'B', 3),
        maintBlSpec('B2', 'B', 3),
        cSaPulldown('C1'),
        cFacePull('C2'),
      ],
    };
  }
  if (slotType === 'sa_b') {
    const rtoId =
      !profile.equipmentAvailable.includes('rings') && plRung === 0
        ? 'bar_hang_hollow'
        : 'ring_support_rto';
    return {
      title: 'Straight-Arm B · Press Band & Planche',
      subtitle: 'Band liftoff specificity + Planche lean/tuck + RTO support',
      focusSkills: ['press_hs', 'planche'],
      specs: [
        pressBandSpec('A1', 'A', 4),
        pressCompanionSpec('A2', 'A', 3),
        skillSpec(profile, 'planche', plRung, 'B1', 'B', 3, weekInPhase, waveStage, phaseNumber, hamMob),
        buildIsoWaveSpec('B2', 'B', rtoId, 3, 18, waveStage),
        cPppu('C1'),
        cFacePull('C2'),
      ],
    };
  }
  if (slotType === 'ba_a') {
    return {
      title: 'Bent-Arm A · HSPU Primary',
      subtitle: 'Dead-stop pike transfer + HSPU ladder + weighted dip & DB OHP',
      focusSkills: ['hspu', 'handstand'],
      specs: [
        hspuPikeTransferSpec('A1', 'A', 4),
        buildDynamicWaveSpec('A2', 'A', 'ring_or_cable_row', 4, 7, waveStage, {
          tempoBase: 'Tempo 2-1-X',
          tempoVol: 'Tempo 3-1-X',
          tempoPeak: 'Tempo 3-2-X · Top Pause',
        }),
        skillSpec(profile, 'hspu', hspuRung, 'B1', 'B', 3, weekInPhase, waveStage, phaseNumber),
        skillSpec(profile, 'handstand', hsRung, 'B2', 'B', 3, weekInPhase, waveStage, phaseNumber),
        cWeightedDip('C1'),
        cDbOverhead('C2'),
      ],
    };
  }
  return {
    title: 'Bent-Arm B · HSPU Volume & MU',
    subtitle: 'Volume HSPU rung + MU skill + weighted decline & pull-up',
    focusSkills: ['hspu', 'muscle_up'],
    specs: [
      skillSpec(profile, 'hspu', Math.max(0, hspuRung - 1), 'A1', 'A', 4, weekInPhase, waveStage, phaseNumber, hipMob),
      skillSpec(profile, 'muscle_up', muRung, 'A2', 'A', 3, weekInPhase, waveStage, phaseNumber),
      buildDynamicWaveSpec('B1', 'B', 'landmine_or_incline_press', 3, 7, waveStage),
      buildDynamicWaveSpec('B2', 'B', 'fl_row_tuck', 3, 7, waveStage),
      cWeightedDeclinePushup('C1'),
      cWeightedPullup('C2'),
    ],
  };
}

function buildPhaseGates(profile: AthleteProfile, phaseNumber: number): GraduationGate[] {
  const candidates: SkillId[] = [];
  const pushUnique = (skillId?: SkillId | null) => {
    if (
      skillId &&
      !candidates.includes(skillId) &&
      getSkillRole(profile, skillId) !== 'off'
    ) {
      candidates.push(skillId);
    }
  };

  pushUnique(profile.primaryGoal);
  pushUnique(profile.secondaryGoal ?? undefined);
  for (const skillId of Object.keys(profile.goals) as SkillId[]) {
    if (getSkillRole(profile, skillId) === 'maintenance') {
      pushUnique(skillId);
    }
  }

  return candidates.slice(0, 4).map((skillId) => {
    // Phase 1 always starts directly at the athlete's real evaluated rung so gates are unlockable immediately
    const fromRung =
      phaseNumber === 1
        ? getBaseRung(profile, skillId)
        : skillId === 'press_hs' && needsPressNegatives(profile)
          ? phaseNumber === 2
            ? 2
            : phaseNumber <= 4
              ? 3
              : phaseNumber === 5
                ? 4
                : 5
          : getPhaseRung(profile, skillId, phaseNumber);
    const toRung = Math.min(7, fromRung + 1);
    const rungData = getLadderRung(skillId, fromRung);
    const skillName = SKILL_LADDERS[skillId]?.shortName ?? skillId;

    return {
      id: `gate_p${phaseNumber}_${skillId}`,
      skillId,
      fromRung,
      toRung,
      criterion: rungData
        ? `${skillName}: ${rungData.label} — ${rungData.graduationTarget}`
        : `${skillName}: clean mastery of rung ${fromRung}`,
      targetHoldSec: rungData?.targetHoldSec,
      targetReps: rungData?.targetReps,
      minSets: rungData?.minSets,
      met: false,
    };
  });
}

/**
 * Resolves the effective day slot after applying any user Day Swapper overrides.
 */
export function getEffectiveDaySlot(
  dayIndex: DayIndex,
  override?: Partial<Record<DayIndex, DaySlotType>>
): DaySlotType {
  return override?.[dayIndex] ?? DEFAULT_DAY_SCHEDULE[dayIndex];
}

const BOTTLENECK_BASE_DOSING: Record<
  string,
  {
    isIso: boolean;
    base: number;
    tempoBase: string;
    tempoVol: string;
    tempoPeak: string;
    suffixKey?: 'pull' | 'dip' | 'dec';
  }
> = {
  hspu_wall_partial: {
    isIso: false,
    base: 5,
    tempoBase: '2s Dead-Stop Bottom',
    tempoVol: '2.5s Dead-Stop Bottom',
    tempoPeak: '3s Dead-Stop · Tight',
  },
  hspu_wall_eccentric: {
    isIso: false,
    base: 4,
    tempoBase: 'Tempo 5-0-X (Lower)',
    tempoVol: 'Tempo 5-1-X (Lower)',
    tempoPeak: 'Tempo 6-0-X (Lower)',
  },
  hs_wall_heel_pull: {
    isIso: false,
    base: 6,
    tempoBase: '2s Fingertip Float',
    tempoVol: '2.5s Fingertip Float',
    tempoPeak: '3s Quiet Float',
  },
  press_ctw_straddle_neg: {
    isIso: false,
    base: 3,
    tempoBase: 'Tempo 5-1-X (Lower)',
    tempoVol: 'Tempo 6-0-X (Lower)',
    tempoPeak: 'Tempo 6-1-X · Pause',
  },
  press_seated_compression: {
    isIso: true,
    base: 16,
    tempoBase: 'Active Lift · 0° Knees',
    tempoVol: 'Active Lift · Tight',
    tempoPeak: 'Peak Compression Lift',
  },
  press_wall_tiptoe_float: {
    isIso: true,
    base: 12,
    tempoBase: 'Stacked Float · 0° Lock',
    tempoVol: 'Light Toes · 0° Lock',
    tempoPeak: 'Micro Hover · Peak',
  },
  fl_band_full: {
    isIso: true,
    base: 8,
    tempoBase: '0° Lock · Full Line',
    tempoVol: '0° Lock · Depress',
    tempoPeak: '0° Lock · Peak PPT',
  },
  fl_scap_depress_hang: {
    isIso: true,
    base: 20,
    tempoBase: 'Depressed Hollow Hang',
    tempoVol: 'Deep Depression · PPT',
    tempoPeak: 'Peak Depressed Lock',
  },
  fl_raise_pull: {
    isIso: false,
    base: 4,
    tempoBase: 'Tempo 3-1-X',
    tempoVol: 'Tempo 4-1-X',
    tempoPeak: 'Tempo 5-1-X · Control',
  },
  dragon_flag_neg: {
    isIso: false,
    base: 4,
    tempoBase: 'Tempo 4-0-X · PPT',
    tempoVol: 'Tempo 5-0-X · PPT',
    tempoPeak: 'Tempo 6-0-X · Slow',
  },
  pl_planche_lean: {
    isIso: true,
    base: 18,
    tempoBase: '0° Lock · Measured Lean',
    tempoVol: '0° Lock · +1 cm Lean',
    tempoPeak: '0° Lock · +2 cm Lean',
  },
  pseudo_planche_pushup: {
    isIso: false,
    base: 6,
    tempoBase: '2s Top Protract Pause',
    tempoVol: '2s Top · +1 Rep',
    tempoPeak: '3s Top · Peak Lean',
  },
  mu_explosive_pullup: {
    isIso: false,
    base: 4,
    tempoBase: 'Explosive Sternum Pull',
    tempoVol: 'Explosive · Tight Rest',
    tempoPeak: 'Explosive · Peak Height',
  },
  mu_transition_neg: {
    isIso: false,
    base: 3,
    tempoBase: 'Tempo 4-0-1 · Catch',
    tempoVol: 'Tempo 5-0-1 · Catch',
    tempoPeak: 'Tempo 6-0-1 · Slow Catch',
  },
  w_dip: {
    isIso: false,
    base: 6,
    tempoBase: 'Tempo 3-1-X',
    tempoVol: 'Tempo 3-1-X · Control',
    tempoPeak: 'Tempo 4-1-X · Heavy',
    suffixKey: 'dip',
  },
  w_pullup: {
    isIso: false,
    base: 6,
    tempoBase: 'Tempo 3-1-X',
    tempoVol: 'Tempo 3-1-X · Control',
    tempoPeak: 'Tempo 4-1-X · Heavy',
    suffixKey: 'pull',
  },
  w_decline_pushup: {
    isIso: false,
    base: 8,
    tempoBase: 'Tempo 3-1-X',
    tempoVol: 'Tempo 3-1-X · Hollow',
    tempoPeak: 'Tempo 4-1-X · Protract',
    suffixKey: 'dec',
  },
  db_overhead_press: {
    isIso: false,
    base: 7,
    tempoBase: 'Tempo 3-0-X',
    tempoVol: 'Tempo 3-1-X',
    tempoPeak: 'Tempo 3-1-X · Top Lock',
  },
  sa_pulldown_straight_arm: {
    isIso: false,
    base: 8,
    tempoBase: '1s Hip Pause · 0° Elbow',
    tempoVol: '1.5s Hip Pause · Heavy',
    tempoPeak: '2s Hip Squeeze · Peak',
  },
  scapula_pushup: {
    isIso: false,
    base: 10,
    tempoBase: 'Tempo 2-2-2 · 0° Lock',
    tempoVol: 'Tempo 3-2-2 · Dome',
    tempoPeak: 'Tempo 3-3-2 · Peak Dome',
  },
  face_pull_band: {
    isIso: false,
    base: 8,
    tempoBase: '2s External-Rot Hold',
    tempoVol: '2s Hold · Step Back',
    tempoPeak: '3s Hold · Peak Tension',
  },
  pl_zanetti_raise: {
    isIso: false,
    base: 7,
    tempoBase: '1s Shoulder-Line Hold',
    tempoVol: '1.5s Top Hold · Control',
    tempoPeak: '2s Top Hold · Peak',
  },
  mu_straight_bar_dip: {
    isIso: false,
    base: 6,
    tempoBase: 'Tempo 3-1-X · Deep',
    tempoVol: 'Tempo 3-1-X · Bar-Rib',
    tempoPeak: 'Tempo 4-1-X · Lockout',
  },
};

function buildBottleneckSpec(
  blockLabel: string,
  pairGroup: 'A' | 'B' | 'C',
  exerciseId: string,
  baseSets: number,
  waveStage: WaveStage,
  profile: AthleteProfile,
  role: string,
  phaseNumber: number,
  extra?: Partial<RawPrescriptionSpec>
): RawPrescriptionSpec {
  const def = EXERCISE_DB[exerciseId];
  const cfg = BOTTLENECK_BASE_DOSING[exerciseId];
  const isIso = cfg?.isIso ?? def?.isIsometric ?? false;
  const suffix =
    cfg?.suffixKey === 'pull' && profile.benchmarks.weightedPullUpKg
      ? `(+${profile.benchmarks.weightedPullUpKg} kg)`
      : cfg?.suffixKey === 'dip' && profile.benchmarks.weightedDipKg
        ? `(+${profile.benchmarks.weightedDipKg} kg)`
        : cfg?.suffixKey === 'dec' && profile.benchmarks.weightedDeclinePushUpKg
          ? `(+${profile.benchmarks.weightedDeclinePushUpKg} kg)`
          : undefined;

  const opts = {
    tempoBase:
      exerciseId === 'pl_planche_lean'
        ? `Lean ${leanCmForPhase(phaseNumber, 1)}`
        : cfg?.tempoBase,
    tempoVol:
      exerciseId === 'pl_planche_lean'
        ? `Lean ${leanCmForPhase(phaseNumber, 2)}`
        : cfg?.tempoVol,
    tempoPeak:
      exerciseId === 'pl_planche_lean'
        ? `Lean ${leanCmForPhase(phaseNumber, 3)}`
        : cfg?.tempoPeak,
    suffix,
    role,
    skillId: def?.skillId,
    rung: def?.rung,
    ...extra,
  };

  return isIso
    ? buildIsoWaveSpec(blockLabel, pairGroup, exerciseId, baseSets, cfg?.base ?? 12, waveStage, opts)
    : buildDynamicWaveSpec(blockLabel, pairGroup, exerciseId, baseSets, cfg?.base ?? 6, waveStage, opts);
}

function applyBottleneckRewire(
  raw: {
    title: string;
    subtitle: string;
    focusSkills: SkillId[];
    specs: RawPrescriptionSpec[];
  },
  profile: AthleteProfile,
  slotType: 'sa_a' | 'ba_a' | 'sa_b' | 'ba_b',
  phaseNumber: number,
  waveStage: WaveStage
): {
  title: string;
  subtitle: string;
  sessionIntent: string;
  focusSkills: SkillId[];
  specs: RawPrescriptionSpec[];
} {
  const goal = profile.primaryGoal;
  const goalName = SKILL_LADDERS[goal]?.shortName ?? goal;
  const isGoalSa = goal === 'press_hs' || goal === 'front_lever' || goal === 'planche';
  const isSlotSa = slotType === 'sa_a' || slotType === 'sa_b';
  const isPrimaryDay = isGoalSa ? slotType === 'sa_a' : slotType === 'ba_a';
  const isSecondaryGoalDay = isGoalSa ? slotType === 'sa_b' : slotType === 'ba_b';
  const isDeload = waveStage === 'deload';

  const activeBottleneck = getActiveBottleneck(profile, goal);
  const rewire = getBottleneckRewire(goal, activeBottleneck);
  const secondaryGoal =
    profile.secondaryGoal && profile.secondaryGoal !== goal
      ? profile.secondaryGoal
      : undefined;
  const secondaryRewire =
    secondaryGoal && !isGoalSa === !isSlotSa
      ? undefined
      : secondaryGoal
        ? getBottleneckRewire(secondaryGoal, getActiveBottleneck(profile, secondaryGoal))
        : undefined;

  const specs = raw.specs.map((s) => ({ ...s }));
  const byLabel = (label: string) => specs.findIndex((s) => s.blockLabel === label);
  const setSpec = (label: string, next: RawPrescriptionSpec) => {
    const idx = byLabel(label);
    if (idx >= 0) specs[idx] = next;
  };
  const a1Idx = byLabel('A1');
  const a2Idx = byLabel('A2');
  const b1Idx = byLabel('B1');
  const b2Idx = byLabel('B2');
  const c1Idx = byLabel('C1');
  const c2Idx = byLabel('C2');

  if (isPrimaryDay) {
    // Rewire Block B (B1), resolving any collision against A1/A2/B2 cleanly without weighted lifts in A/B
    let b1Id = rewire.blockBExerciseId;
    if (WEIGHTED_BLOCK_C_IDS.has(b1Id)) {
      b1Id = 'scapula_pushup';
    }
    const a1Id = a1Idx >= 0 ? specs[a1Idx].exerciseId : undefined;
    if (b1Id === a1Id) {
      b1Id =
        goal === 'press_hs'
          ? 'press_seated_compression'
          : goal === 'planche'
            ? 'scapula_pushup'
            : goal === 'front_lever'
              ? 'fl_scap_depress_hang'
              : goal === 'hspu'
                ? 'hspu_pike_elevated'
                : 'fl_row_tuck';
    }
    if (a2Idx >= 0 && specs[a2Idx].exerciseId === b1Id) {
      const a2Alt =
        goal === 'front_lever'
          ? 'fl_scap_depress_hang'
          : goal === 'press_hs'
            ? 'press_seated_compression'
            : 'hollow_body_rock';
      setSpec('A2', buildBottleneckSpec('A2', 'A', a2Alt, specs[a2Idx].baseSets, waveStage, profile, EXERCISE_DB[a2Alt]?.defaultRole ?? 'Support Pattern', phaseNumber));
    }
    const b1Sets = b1Idx >= 0 ? specs[b1Idx].baseSets : 3;
    setSpec(
      'B1',
      buildBottleneckSpec(
        'B1',
        'B',
        b1Id,
        b1Sets,
        waveStage,
        profile,
        rewire.blockBRole,
        phaseNumber,
        {
          restMobilityExerciseId: rewire.restMobilityId,
          restMobilityNote: rewire.restMobilityNote,
        }
      )
    );

    // Rewire Block C (C1), keeping C2 non-duplicate and resolving B2 collision (e.g. mu_straight_bar_dip)
    const c1Id = rewire.blockCExerciseId;
    if (b2Idx >= 0 && specs[b2Idx].exerciseId === c1Id) {
      const b2Alt = 'fl_row_tuck';
      setSpec('B2', buildBottleneckSpec('B2', 'B', b2Alt, specs[b2Idx].baseSets, waveStage, profile, EXERCISE_DB[b2Alt]?.defaultRole ?? 'Balanced Support Pull', phaseNumber));
    }
    const c1Sets = c1Idx >= 0 ? specs[c1Idx].baseSets : 3;
    setSpec('C1', buildBottleneckSpec('C1', 'C', c1Id, c1Sets, waveStage, profile, rewire.blockCRole, phaseNumber));
    if (c2Idx >= 0 && specs[c2Idx].exerciseId === c1Id) {
      const c2Alt = c1Id === 'face_pull_band' ? 'scapula_pushup' : 'face_pull_band';
      setSpec('C2', buildBottleneckSpec('C2', 'C', c2Alt, specs[c2Idx].baseSets, waveStage, profile, EXERCISE_DB[c2Alt]?.defaultRole ?? 'Joint Armor Accessory', phaseNumber));
    }

    // Rewire rest-period mobility on A1
    if (a1Idx >= 0) {
      specs[a1Idx] = {
        ...specs[a1Idx],
        restMobilityExerciseId: rewire.restMobilityId,
        restMobilityNote: rewire.restMobilityNote,
      };
    }

    const intentCore = rewire.sessionIntentAddon ?? raw.subtitle;
    return {
      ...raw,
      specs,
      sessionIntent: isDeload
        ? `W4 Deload · Crisp sets & gate check. ${goalName}: ${intentCore}`
        : `${goalName} primary — ${intentCore}`,
    };
  }

  if (isSecondaryGoalDay) {
    if (a1Idx >= 0) {
      specs[a1Idx] = {
        ...specs[a1Idx],
        restMobilityExerciseId: rewire.restMobilityId,
        restMobilityNote: rewire.restMobilityNote,
      };
    }
    return {
      ...raw,
      specs,
      sessionIntent: isDeload
        ? `W4 Deload · Light volume & form check for ${goalName}.`
        : `${goalName} volume & transfer — ${rewire.sessionIntentAddon ?? raw.subtitle}`,
    };
  }

  if (secondaryRewire && a1Idx >= 0) {
    specs[a1Idx] = {
      ...specs[a1Idx],
      restMobilityExerciseId: secondaryRewire.restMobilityId,
      restMobilityNote: secondaryRewire.restMobilityNote,
    };
    const secName = SKILL_LADDERS[secondaryGoal!]?.shortName ?? secondaryGoal;
    return {
      ...raw,
      specs,
      sessionIntent: isDeload
        ? `W4 Deload · Keep ${secName} lines sharp & test phase gates.`
        : `${secName} support — ${secondaryRewire.sessionIntentAddon ?? raw.subtitle}`,
    };
  }

  return {
    ...raw,
    specs,
    sessionIntent: isDeload
      ? `W4 Deload · Crisp -40% set maintenance & gate check.`
      : `${raw.subtitle}.`,
  };
}

function hydrateDefaultPrescriptions(
  items: ExercisePrescription[],
  prefix: string
): ExercisePrescription[] {
  return cloneScopedPrescriptions(items, prefix).map((item) => {
    const def = EXERCISE_DB[item.exerciseId];
    return {
      ...item,
      role: item.role?.trim() || def?.defaultRole || 'Quality Skill Work',
      stopRule:
        item.stopRule?.trim() ||
        def?.stopRule ||
        'Stop immediately if posture or tempo breaks.',
      unlockRule:
        item.unlockRule?.trim() || def?.unlockRule || item.progressionTrigger,
      microStepLabel:
        item.microStepLabel ||
        (def?.microSteps?.[0]
          ? `Step 1/${def.microSteps.length} · ${def.microSteps[0]}`
          : undefined),
    };
  });
}

/**
 * Builds a complete `WorkoutDayPlan` from one of the football conditioning templates.
 */
export function getFootballDayPlan(
  templateId: string,
  dayIndex: DayIndex
): WorkoutDayPlan {
  const template =
    FOOTBALL_TEMPLATES.find(
      (t) => t.id === templateId || t.slotType === templateId
    ) ?? FOOTBALL_TEMPLATES[0];

  const includeWarmup =
    template.slotType === 'football_a' || template.slotType === 'football_b';

  const sessionIntent =
    template.slotType === 'football_a'
      ? 'Build reactive ankle stiffness, lateral deceleration, and hamstring/groin armor.'
      : template.slotType === 'football_b'
        ? '25-min low-fatigue tendon stiffness & prehab micro-dose without CNS debt.'
        : 'Match (~90m) priority — light ankle primer pre-game and hip flush post-game.';

  return {
    dayIndex,
    slotType: template.slotType,
    title: template.name,
    sessionIntent,
    subtitle: `${template.durationMinutes} min · ${template.shortName}`,
    accent: 'football',
    estimatedMinutes: template.durationMinutes,
    warmup: includeWarmup
      ? hydrateDefaultPrescriptions(
          WARMUP_FOOTBALL,
          `d${dayIndex}_${template.slotType}_wu`
        )
      : undefined,
    prescriptions: hydrateDefaultPrescriptions(
      template.prescriptions,
      `d${dayIndex}_${template.slotType}`
    ),
    notes: template.notes ?? template.description,
  };
}

function buildRestDayPlan(dayIndex: DayIndex): WorkoutDayPlan {
  const makeMob = (
    id: string,
    blockLabel: string,
    exerciseId: string,
    setsReps: string,
    tempoOrHold: string,
    intensity: string,
    restCue: string,
    targetHoldSec: number
  ): ExercisePrescription => {
    const def = EXERCISE_DB[exerciseId];
    return {
      id,
      blockLabel,
      exerciseId,
      name: resolveExerciseName(exerciseId),
      sets: 2,
      setsReps,
      tempoOrHold,
      intensity,
      restCue,
      keyCue: resolveKeyCue(exerciseId),
      progressionTrigger: resolveProgressionTrigger(exerciseId),
      role: def?.defaultRole ?? 'Active Recovery Mobility',
      stopRule:
        def?.stopRule ?? 'Stop short of sharp pull, pinch, or joint numbness.',
      unlockRule: def?.unlockRule ?? resolveProgressionTrigger(exerciseId),
      microStepLabel: def?.microSteps?.[0]
        ? `Step 1/${def.microSteps.length} · ${def.microSteps[0]}`
        : undefined,
      isIsometric: true,
      targetHoldSec,
    };
  };

  return {
    dayIndex,
    slotType: 'rest',
    title: 'Full Rest & Recovery',
    sessionIntent:
      'Consolidate neural adaptations with easy hip/compression mobility, walking, and sleep.',
    subtitle: 'CNS reset · optional light mobility & PM physio',
    accent: 'muted',
    estimatedMinutes: 20,
    prescriptions: [
      makeMob(
        `d${dayIndex}_rest_1`,
        'M1',
        'mob_couch_stretch',
        '2 × 45s / side',
        'Easy Exhale · PPT',
        'Mild Pull · 4/10',
        'Rest 20s / switch',
        45
      ),
      makeMob(
        `d${dayIndex}_rest_2`,
        'M2',
        'mob_pancake_stretch',
        '2 × 45s',
        'Forward Sternum Hinge',
        'Mild Pull · 4/10',
        'Rest 20s',
        45
      ),
      makeMob(
        `d${dayIndex}_rest_3`,
        'M3',
        'mob_pike_compression',
        '2 × 20s',
        'Active Lift · Locked Knees',
        'RPE 6 · Active',
        'Rest 20s',
        20
      ),
    ],
    cooldown: hydrateDefaultPrescriptions(PM_PHYSIO_CHECKLIST, `d${dayIndex}_rest_ph`),
    notes:
      'No heavy loading today. Light walking, sleep, and optional hip/shoulder decompression only.',
  };
}

/**
 * Compiles a single WorkoutDayPlan for a specific week and weekday without
 * rebuilding all 24 weeks / 168 days.
 */
export function compileSingleDay(
  profile: AthleteProfile,
  weekNumber: number,
  dayIndex: DayIndex,
  dayScheduleOverride?: Partial<Record<DayIndex, DaySlotType>>,
  exerciseOverrides?: Record<string, string>,
  options?: CompileProgramOptions
): WorkoutDayPlan {
  const safeWeek = clamp(Math.round(weekNumber), 1, 24);
  const phaseNumber = Math.ceil(safeWeek / 4);
  const weekInPhase = ((safeWeek - 1) % 4) + 1;
  const waveStage: WaveStage =
    weekInPhase === 1
      ? 'accumulation'
      : weekInPhase === 2
        ? 'volume'
        : weekInPhase === 3
          ? 'peak'
          : 'deload';
  const isDeload = waveStage === 'deload';
  const slotType = getEffectiveDaySlot(dayIndex, dayScheduleOverride);

  if (
    slotType === 'football_match' ||
    slotType === 'football_a' ||
    slotType === 'football_b'
  ) {
    return getFootballDayPlan(slotType, dayIndex);
  }

  if (slotType === 'rest') {
    return buildRestDayPlan(dayIndex);
  }

  const baseRaw = buildGymDaySpecs(
    profile,
    slotType,
    phaseNumber,
    weekInPhase,
    waveStage,
    options?.bandLevels
  );

  const raw = applyBottleneckRewire(
    baseRaw,
    profile,
    slotType,
    phaseNumber,
    waveStage
  );

  let prescriptions = raw.specs.map((spec) =>
    finalizePrescription(
      spec,
      safeWeek,
      slotType,
      profile,
      waveStage,
      exerciseOverrides,
      options?.slotOverrides,
      options?.microStepIndex
    )
  );

  if (profile.intensityMode === 'cervical_safe') {
    prescriptions = dedupeCervicalDay(
      prescriptions,
      waveStage,
      profile.equipmentAvailable
    );
  }

  const isSa = slotType === 'sa_a' || slotType === 'sa_b';
  return {
    dayIndex,
    slotType,
    title: raw.title,
    sessionIntent: raw.sessionIntent,
    subtitle: isDeload
      ? `DELOAD (-40% sets) · ${raw.subtitle}`
      : raw.subtitle,
    accent: isDeload ? 'deload' : isSa ? 'sa' : 'ba',
    estimatedMinutes: estimateGymMinutes(
      prescriptions,
      profile.intensityMode,
      isDeload
    ),
    focusSkills: raw.focusSkills,
    warmup: buildGymWarmup(
      isDeload ? WARMUP_DELOAD : isSa ? WARMUP_SA : WARMUP_BA,
      `w${safeWeek}_${slotType}_wu`,
      profile.equipmentAvailable
    ),
    prescriptions,
    cooldown: hydrateDefaultPrescriptions(
      PM_PHYSIO_CHECKLIST,
      `w${safeWeek}_${slotType}_ph`
    ),
    notes: isDeload
      ? 'Automatic W4 Neural Deload: ~40% fewer working sets, crisp form, unlock phase gate check.'
      : 'Paired sets A1/A2, B1/B2 · 90s alt | C1/C2 · 2m alt — 3+ min local recovery per pattern.',
  };
}

/**
 * Compiles a single WeekPlan (7 days) without rebuilding all 24 weeks.
 */
export function compileSingleWeek(
  profile: AthleteProfile,
  weekNumber: number,
  dayScheduleOverride?: Partial<Record<DayIndex, DaySlotType>>,
  exerciseOverrides?: Record<string, string>,
  options?: CompileProgramOptions
): WeekPlan {
  const safeWeek = clamp(Math.round(weekNumber), 1, 24);
  const phaseNumber = Math.ceil(safeWeek / 4);
  const weekInPhase = ((safeWeek - 1) % 4) + 1;
  const waveStage: WaveStage =
    weekInPhase === 1
      ? 'accumulation'
      : weekInPhase === 2
        ? 'volume'
        : weekInPhase === 3
          ? 'peak'
          : 'deload';
  const isDeload = waveStage === 'deload';
  const volumeMultiplier = isDeload ? 0.6 : 1.0;

  const days = {} as Record<DayIndex, WorkoutDayPlan>;
  for (const dayIndex of ALL_DAY_INDICES) {
    days[dayIndex] = compileSingleDay(
      profile,
      safeWeek,
      dayIndex,
      dayScheduleOverride,
      exerciseOverrides,
      options
    );
  }

  return {
    weekNumber: safeWeek,
    label: isDeload
      ? `Week ${safeWeek} · Deload`
      : `Week ${safeWeek} · P${phaseNumber}W${weekInPhase}`,
    phaseNumber,
    waveStage,
    waveTitle: WAVE_TITLES[waveStage],
    isDeload,
    volumeMultiplier,
    intensityNote: isDeload
      ? 'W4 Neural Deload: -40% working sets, preserve clean target intensity & test gates.'
      : profile.intensityMode === 'cervical_safe'
        ? `${WAVE_TITLES[waveStage]} · Cervical-safe swaps active.`
        : profile.intensityMode === 'moderate'
          ? `${WAVE_TITLES[waveStage]} · Moderate (-1 set per exercise).`
          : `${WAVE_TITLES[waveStage]} · 100% Full Send.`,
    days,
  };
}

/**
 * Compiles a full 6-phase × 4-week (24-week) SA/BA + GtG + Football program
 * with bottleneck rewiring, sub-failure Prilepin dosing (W3 <= 82% max),
 * equipment & role filtering, de-duplicated cervical-safe swaps, and strict 3:1 waves.
 */
export function compileProgram(
  profile: AthleteProfile,
  dayScheduleOverride?: Partial<Record<DayIndex, DaySlotType>>,
  exerciseOverrides?: Record<string, string>,
  options?: CompileProgramOptions
): CompiledProgram {
  const safeSecondaryGoal: PrimaryGoalId | undefined =
    profile.secondaryGoal ?? undefined;
  const primaryName =
    SKILL_LADDERS[profile.primaryGoal]?.name ?? profile.primaryGoal;
  const secondaryName = safeSecondaryGoal
    ? SKILL_LADDERS[safeSecondaryGoal]?.name ?? safeSecondaryGoal
    : undefined;

  const phases: PhasePlan[] = PHASE_META.map((meta, idx) => {
    const phaseNumber = idx + 1;
    const weekStart = idx * 4 + 1;
    const weekEnd = phaseNumber * 4;
    return {
      phaseNumber,
      title: `Phase ${phaseNumber} · ${meta.title}`,
      subtitle: meta.subtitle,
      weekStart,
      weekEnd,
      focusSummary: meta.focusTemplate(primaryName, secondaryName),
      deloadWeeks: [weekEnd],
      graduationGates: buildPhaseGates(profile, phaseNumber),
    };
  });

  const weeks: WeekPlan[] = [];
  for (let weekNumber = 1; weekNumber <= 24; weekNumber++) {
    weeks.push(
      compileSingleWeek(
        profile,
        weekNumber,
        dayScheduleOverride,
        exerciseOverrides,
        options
      )
    );
  }

  return {
    schemaVersion: SCHEMA_VERSION,
    generatedAt: profile.updatedAt || '2026-01-01T00:00:00.000Z',
    primaryGoal: profile.primaryGoal,
    secondaryGoal: safeSecondaryGoal,
    intensityMode: profile.intensityMode,
    totalWeeks: 24,
    phases,
    weeks,
  };
}
