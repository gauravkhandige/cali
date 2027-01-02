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
import {
  SKILL_LADDERS,
  getLadderRung,
  getLadderRungForMode,
  isStraddleExerciseId,
  resolveClosedLegExerciseId,
} from '../data/skillLadders';
import {
  SCHEMA_VERSION,
  type AthleteProfile,
  type BandLevel,
  type CoachPlan,
  type CompiledProgram,
  type DayIndex,
  type DaySlotType,
  type EquipmentTag,
  type ExercisePrescription,
  type GoalRole,
  type GraduationGate,
  type IntensityMode,
  type PersistedState,
  type PhasePlan,
  type PrimaryGoalId,
  type ReadinessPreset,
  type SkillId,
  type SkillStrengthState,
  type WeekPlan,
  type WorkoutDayPlan,
} from '../types/training';
import { getLocalDateKey } from '../utils/dateUtils';
import { calculatePrilepin } from './prilepin';
import {
  formatMicroStepKey,
  getActiveBottleneck,
  getBottleneckRewire,
} from './bottleneckEngine';
import { deriveCoachPlan, parseMicroStepDosing } from './coachIntelligence';
import { isSupinatedTorqueUnlocked } from './sessionCoach';

const ALL_DAY_INDICES: DayIndex[] = [0, 1, 2, 3, 4, 5, 6];

type WaveStage = 'accumulation' | 'volume' | 'peak' | 'deload';

const NEGATIVE_EXERCISE_IDS = new Set([
  'press_ctw_straddle_neg',
  'hspu_wall_eccentric',
  'mu_transition_neg',
  'bl_hefesto_neg',
]);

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
  press_tuck_press: [{ requires: 'wall', swapId: 'press_floor_pike_press' }],
  press_box_pike_press: [{ requires: 'box', swapId: 'press_tuck_press' }],
  pl_tuck_press: [{ requires: 'parallettes', swapId: 'pl_frog_stand' }],
  pl_tuck_pushup: [{ requires: 'parallettes', swapId: 'pseudo_planche_pushup' }],
  pl_tuck: [{ requires: 'parallettes', swapId: 'pl_planche_lean' }],
  pl_adv_tuck: [{ requires: 'parallettes', swapId: 'pl_planche_lean' }],
  pl_one_leg: [{ requires: 'parallettes', swapId: 'pl_planche_lean' }],
  pl_straddle: [{ requires: 'parallettes', swapId: 'pl_planche_lean' }],
  pl_band_full: [
    { requires: 'parallettes', swapId: 'pl_planche_lean' },
    { requires: 'band', swapId: 'pl_one_leg' },
  ],
  pl_full: [{ requires: 'parallettes', swapId: 'pl_planche_lean' }],
  lsit_parallettes: [{ requires: 'parallettes', swapId: 'press_seated_compression' }],
  hs_parallettes_hold: [{ requires: 'parallettes', swapId: 'hs_freestanding_hold' }],
  ring_or_cable_row: [
    { requires: 'rings', swapId: 'fl_row_tuck' },
    { requires: 'bar', swapId: 'sa_pulldown_straight_arm' },
  ],
  ring_dip: [
    { requires: 'rings', swapId: 'w_dip' },
    { requires: 'bar', swapId: 'pseudo_planche_pushup' },
  ],
  ring_support_rto: [{ requires: 'rings', swapId: 'pl_planche_lean' }],
  ring_pushup_rto: [{ requires: 'rings', swapId: 'pseudo_planche_pushup' }],
  ring_pelican_neg: [
    { requires: 'rings', swapId: 'bl_german_hang' },
    { requires: 'bar', swapId: 'mob_pancake_stretch' },
  ],
  db_overhead_press: [{ requires: 'dumbbell', swapId: 'hspu_pike_elevated' }],
  pl_zanetti_raise: [{ requires: 'dumbbell', swapId: 'pl_planche_lean' }],
  jefferson_curl: [{ requires: 'dumbbell', swapId: 'mob_pike_compression' }],
  fl_band_full: [
    { requires: 'band', swapId: 'fl_one_leg' },
    { requires: 'bar', swapId: 'hollow_body_rock' },
  ],
  fl_scap_depress_hang: [{ requires: 'bar', swapId: 'hollow_body_rock' }],
  fl_tuck: [{ requires: 'bar', swapId: 'hollow_body_rock' }],
  fl_adv_tuck: [{ requires: 'bar', swapId: 'hollow_body_rock' }],
  fl_one_leg: [{ requires: 'bar', swapId: 'hollow_body_rock' }],
  fl_half_lay: [{ requires: 'bar', swapId: 'hollow_body_rock' }],
  fl_straddle: [{ requires: 'bar', swapId: 'hollow_body_rock' }],
  fl_full: [{ requires: 'bar', swapId: 'hollow_body_rock' }],
  fl_full_pull: [{ requires: 'bar', swapId: 'sa_pulldown_straight_arm' }],
  fl_row_tuck: [{ requires: 'bar', swapId: 'sa_pulldown_straight_arm' }],
  fl_row_adv_tuck: [{ requires: 'bar', swapId: 'sa_pulldown_straight_arm' }],
  fl_raise_pull: [{ requires: 'bar', swapId: 'sa_pulldown_straight_arm' }],
  fl_ice_cream_maker: [{ requires: 'bar', swapId: 'hollow_body_rock' }],
  bl_german_hang: [{ requires: 'bar', swapId: 'mob_pancake_stretch' }],
  bl_skin_the_cat: [{ requires: 'bar', swapId: 'mob_pancake_stretch' }],
  bl_tuck: [{ requires: 'bar', swapId: 'mob_pike_compression' }],
  bl_adv_tuck: [{ requires: 'bar', swapId: 'mob_pike_compression' }],
  bl_one_leg: [{ requires: 'bar', swapId: 'mob_pike_compression' }],
  bl_half_lay: [{ requires: 'bar', swapId: 'mob_pike_compression' }],
  bl_band_full: [
    { requires: 'bar', swapId: 'mob_pike_compression' },
    { requires: 'band', swapId: 'bl_half_lay' },
  ],
  bl_straddle: [{ requires: 'bar', swapId: 'mob_pike_compression' }],
  bl_full: [{ requires: 'bar', swapId: 'mob_pike_compression' }],
  bl_hefesto_neg: [{ requires: 'bar', swapId: 'mob_pancake_stretch' }],
  mu_explosive_pullup: [{ requires: 'bar', swapId: 'sa_pulldown_straight_arm' }],
  mu_straight_bar_dip: [{ requires: 'bar', swapId: 'pseudo_planche_pushup' }],
  mu_transition_neg: [{ requires: 'bar', swapId: 'scapula_pushup' }],
  mu_banded: [{ requires: 'bar', swapId: 'sa_pulldown_straight_arm' }],
  mu_strict_single: [{ requires: 'bar', swapId: 'sa_pulldown_straight_arm' }],
  mu_strict_reps: [{ requires: 'bar', swapId: 'sa_pulldown_straight_arm' }],
  mu_weighted: [{ requires: 'bar', swapId: 'sa_pulldown_straight_arm' }],
  mu_slow_false_grip: [{ requires: 'bar', swapId: 'sa_pulldown_straight_arm' }],
  dragon_flag_neg: [{ requires: 'bench', swapId: 'hollow_body_rock' }],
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
  w_pullup: [
    { requires: 'bar', swapId: 'sa_pulldown_straight_arm' },
    { requires: 'bar', swapId: 'hollow_body_rock' },
  ],
  w_dip: [
    { requires: 'bar', swapId: 'pseudo_planche_pushup' },
  ],
  w_decline_pushup: [
    { requires: 'box', swapId: 'pseudo_planche_pushup' },
  ],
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

export interface AutoAdjustment {
  slot: string;
  fromId: string;
  toId: string;
  reason: string;
}

export interface SessionCoherenceContext {
  profile: AthleteProfile;
  waveStage: WaveStage;
  phaseNumber?: number;
  weekInPhase?: number;
  slotType?: DaySlotType;
  overriddenSlots?: Set<string>;
  bandLevels?: Partial<Record<SkillId, BandLevel>>;
  microStepIndex?: Partial<Record<string, number>>;
  skillStrength?: Partial<Record<SkillId, SkillStrengthState>>;
  coachPlans?: Partial<Record<SkillId, CoachPlan>>;
  readiness?: ReadinessPreset;
}

export interface CompiledDayWithMeta {
  dayPlan: WorkoutDayPlan;
  autoAdjustments: AutoAdjustment[];
}

export interface CompileProgramOptions {
  slotOverrides?: Record<string, string>;
  bandLevels?: Partial<Record<SkillId, BandLevel>>;
  microStepIndex?: Partial<Record<string, number>>;
  skillStrength?: Partial<Record<SkillId, SkillStrengthState>>;
  coachPlans?: Partial<Record<SkillId, CoachPlan>>;
  readiness?: ReadinessPreset;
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

function leanCmForPhase(
  phaseNumber: number,
  weekInPhase: number,
  baseLeanCm?: number
): string {
  const startCm =
    typeof baseLeanCm === 'number' && Number.isFinite(baseLeanCm) && baseLeanCm > 0
      ? Math.round(baseLeanCm)
      : 6;
  const baseCm = startCm + (phaseNumber - 1) * 2;
  const bump = weekInPhase === 3 ? 2 : weekInPhase === 2 ? 1 : 0;
  return `${baseCm + bump} cm past wrists`;
}

function isInTendonRamp(profile: AthleteProfile, skillId: SkillId): boolean {
  const ev = profile.evaluations[skillId];
  if (!ev || ev.currentRung <= 0 || !ev.evaluatedAt) return false;
  const evalParts = ev.evaluatedAt.slice(0, 10).split('-').map(Number);
  const todayParts = getLocalDateKey().split('-').map(Number);
  if (
    evalParts.length !== 3 ||
    todayParts.length !== 3 ||
    evalParts.some((n) => !Number.isFinite(n)) ||
    todayParts.some((n) => !Number.isFinite(n))
  ) {
    return false;
  }
  const evalMs = new Date(evalParts[0], evalParts[1] - 1, evalParts[2], 12).getTime();
  const todayMs = new Date(todayParts[0], todayParts[1] - 1, todayParts[2], 12).getTime();
  const diffDays = (todayMs - evalMs) / (1000 * 60 * 60 * 24);
  return diffDays >= 0 && diffDays < 28;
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
  if (getBaseRung(profile, 'press_hs') === 0 && phaseNumber === 1) {
    return {
      primaryId: 'press_seated_compression',
      primaryRung: 0,
      companionId: 'press_wall_tiptoe_float',
      companionRung: 1,
    };
  }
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

function getSaSkillPrimer(primaryGoal?: PrimaryGoalId): ExercisePrescription | null {
  if (primaryGoal === 'planche') {
    return {
      id: 'wu_sa_skill_planche',
      blockLabel: 'W4',
      exerciseId: 'pl_planche_lean',
      name: 'Light Planche Lean Primer',
      sets: 1,
      setsReps: '1 × 15s',
      tempoOrHold: 'Light Lean · 0° Lock',
      intensity: 'RPE 4 · SA Prime',
      restCue: 'Start Block A fresh',
      keyCue: 'Elbow pits forward, protract hard, and lean only until wrists feel warmly loaded.',
      progressionTrigger: 'Pain-free wrist & distal biceps tension before planche sets.',
      role: 'Planche Straight-Arm Primer',
      stopRule: 'Stop before wrist pinch, elbow bend, or hip sag.',
      unlockRule: '15s calm protracted lean priming wrists and biceps tendons.',
      isIsometric: true,
      targetHoldSec: 15,
    };
  }
  if (primaryGoal === 'press_hs') {
    return {
      id: 'wu_sa_skill_press',
      blockLabel: 'W4',
      exerciseId: 'press_seated_compression',
      name: 'Seated Straddle Compression Primer',
      sets: 1,
      setsReps: '1 × 15s',
      tempoOrHold: 'Active Lift · 0° Knees',
      intensity: 'RPE 4 · Flex Prime',
      restCue: 'Start Block A fresh',
      keyCue: 'Lock quads straight, hinge tall forward, and float heels actively without leaning back.',
      progressionTrigger: 'Warm hip flexors ready for straddle press negatives/floats.',
      role: 'Press HS Compression Primer',
      stopRule: 'Stop if quads cramp hard or lumbar spine rounds backward.',
      unlockRule: '15s tall compression hold activating press lift-off pattern.',
      isIsometric: true,
      targetHoldSec: 15,
    };
  }
  if (primaryGoal === 'front_lever') {
    return {
      id: 'wu_sa_skill_fl',
      blockLabel: 'W4',
      exerciseId: 'fl_scap_depress_hang',
      name: 'Depressed Hollow Hang Primer',
      sets: 1,
      setsReps: '1 × 15s',
      tempoOrHold: 'Depressed Hollow · 0° Lock',
      intensity: 'RPE 4 · Lat Prime',
      restCue: 'Start Block A fresh',
      keyCue: 'Pack shoulders down away from ears with tucked hollow ribs and locked straight elbows.',
      progressionTrigger: 'Crisp depressed lat engagement before lever sets.',
      role: 'Front Lever Lat Primer',
      stopRule: 'End hold if upper traps hike or elbows soften.',
      unlockRule: '15s active hollow depression priming full lever tension.',
      isIsometric: true,
      targetHoldSec: 15,
    };
  }
  return null;
}

function buildGymWarmup(
  items: ExercisePrescription[],
  prefix: string,
  equipmentAvailable: EquipmentTag[],
  primaryGoal?: PrimaryGoalId,
  isSaDay = false,
  isDeload = false
): ExercisePrescription[] {
  const available = new Set<EquipmentTag>([...equipmentAvailable, 'none', 'floor']);
  const seen = new Set<string>();
  const out: ExercisePrescription[] = [];

  const skillPrimer = !isDeload && isSaDay ? getSaSkillPrimer(primaryGoal) : null;
  const effectiveItems =
    skillPrimer &&
    items.length >= 4 &&
    isExerciseEquipmentAvailable(skillPrimer.exerciseId, available)
      ? [...items.slice(0, 3), skillPrimer]
      : items;

  for (const item of effectiveItems) {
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
 * Honors tiered Prilepin set/hold math (with 4-week post-graduation 72% tendon ramp),
 * OG2 eccentric cluster dosing, true % Max labels, and bandLevels wiring.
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
  extra?: Partial<RawPrescriptionSpec>,
  bandLevels?: Partial<Record<SkillId, BandLevel>>
): RawPrescriptionSpec {
  const clampedRung = clamp(rung, 0, 7);
  const rungData = getLadderRung(skillId, clampedRung);
  const isIso = rungData?.isIsometric ?? false;
  const exerciseId = rungData?.exerciseId ?? (isIso ? 'fl_tuck' : 'hspu_pike_elevated');
  const isDeload = waveStage === 'deload';

  const isBandEligibleRung =
    exerciseId.includes('band') ||
    !(
      exerciseId === 'fl_scap_depress_hang' ||
      exerciseId === 'press_seated_compression' ||
      exerciseId === 'press_wall_tiptoe_float' ||
      exerciseId === 'press_ctw_straddle_neg' ||
      exerciseId === 'hs_wall_chest' ||
      exerciseId === 'hs_kickup_drill' ||
      exerciseId === 'hs_freestanding_hold'
    );
  const explicitBand = bandLevels?.[skillId] ?? profile.evaluations[skillId]?.bandLevel;
  const useBand =
    exerciseId.includes('band') ||
    (isBandEligibleRung && explicitBand !== undefined && explicitBand !== 'none');
  const resolvedBand = useBand
    ? bandForPhase(skillId, phaseNumber, weekInPhase, profile, bandLevels)
    : undefined;

  if (isIso) {
    const estimatedMax = getCalibratedMaxHold(profile, skillId, clampedRung);
    const prilepin = calculatePrilepin(estimatedMax, true, 'strength');
    const inRamp = isInTendonRamp(profile, skillId);
    const rampPct = inRamp ? 0.72 : 0.82;
    const baseHold = Math.max(1, prilepin.perSetTarget);
    const peakCap =
      estimatedMax >= 5
        ? Math.max(baseHold, Math.floor(estimatedMax * rampPct))
        : estimatedMax >= 2
          ? Math.min(estimatedMax - 1, Math.max(baseHold, Math.floor(estimatedMax * rampPct)))
          : 1;

    let holdSec = baseHold;
    if (waveStage === 'volume') {
      holdSec = Math.min(peakCap, baseHold + 1);
    } else if (waveStage === 'peak') {
      holdSec = Math.min(peakCap, baseHold <= 8 ? baseHold + 1 : baseHold + 2);
    }

    const actualPct = Math.round((holdSec / Math.max(1, estimatedMax)) * 100);
    const pctLabel = `${actualPct}% Max${inRamp ? ' · Tendon Ramp' : ''}`;
    const intensityPrefix = resolvedBand ? `${resolvedBand} · ${pctLabel}` : pctLabel;
    const prilepinSets = clamp(prilepin.sets, 2, 6);

    const baseLeanCm =
      skillId === 'planche' ? profile.evaluations.planche?.plancheLeanCm : undefined;
    const tempoOrHold =
      skillId === 'planche'
        ? `0° Lock · Lean ${leanCmForPhase(phaseNumber, weekInPhase, baseLeanCm)}`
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
      baseSets: prilepinSets,
      isIsometric: true,
      targetHoldSec: holdSec,
      tempoOrHold,
      intensity: waveIntensityLabel(waveStage, intensityPrefix),
      bandAssistance: extra?.bandAssistance ?? resolvedBand,
      skillId,
      rung: clampedRung,
      ...extra,
    };
  }

  const estimatedMaxReps = getCalibratedMaxReps(profile, skillId, clampedRung);

  if (NEGATIVE_EXERCISE_IDS.has(exerciseId)) {
    const ecc = calculatePrilepin(estimatedMaxReps, false, 'eccentric');
    const lowerSec =
      waveStage === 'accumulation'
        ? 4
        : waveStage === 'volume'
          ? 5
          : waveStage === 'peak'
            ? 6
            : 3;
    const sets = clamp(ecc.sets, 2, 3);
    const reps = clamp(ecc.perSetTarget, 2, 3);
    return {
      blockLabel,
      pairGroup,
      exerciseId,
      baseSets: sets,
      isIsometric: false,
      targetReps: reps,
      tempoOrHold: isDeload
        ? 'Tempo 3-0-X · Crisp Neg'
        : `Tempo ${lowerSec}-0-X (Cluster Neg)`,
      intensity: waveIntensityLabel(waveStage, resolvedBand),
      restCue: ecc.restCue,
      bandAssistance: extra?.bandAssistance ?? resolvedBand,
      skillId,
      rung: clampedRung,
      ...extra,
    };
  }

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
    exerciseId === 'hs_kickup_drill'
      ? waveStage === 'peak'
        ? '2s Quiet Catch · Stick'
        : waveStage === 'volume'
          ? '2s Quiet Catch · Calm'
          : isDeload
            ? '1s Easy Catch'
            : '2s Quiet Catch'
      : skillId === 'hspu' && exerciseId === 'hspu_wall_partial'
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
    intensity: waveIntensityLabel(waveStage, resolvedBand),
    bandAssistance: extra?.bandAssistance ?? resolvedBand,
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

function weightedSuffixForExercise(
  exerciseId: string,
  profile: AthleteProfile
): string | undefined {
  if (exerciseId === 'w_pullup' && profile.benchmarks.weightedPullUpKg) {
    return `(+${profile.benchmarks.weightedPullUpKg} kg)`;
  }
  if (exerciseId === 'w_dip' && profile.benchmarks.weightedDipKg) {
    return `(+${profile.benchmarks.weightedDipKg} kg)`;
  }
  if (exerciseId === 'w_decline_pushup' && profile.benchmarks.weightedDeclinePushUpKg) {
    return `(+${profile.benchmarks.weightedDeclinePushUpKg} kg)`;
  }
  return undefined;
}

function getWaveStageWeekFallback(waveStage: WaveStage): number {
  if (waveStage === 'volume') return 2;
  if (waveStage === 'peak') return 3;
  if (waveStage === 'deload') return 4;
  return 1;
}

function applyMicroStepDosingToFields(params: {
  exerciseId: string;
  skillId: SkillId | undefined;
  rung: number | undefined;
  isIsometric: boolean;
  sets: number;
  targetHoldSec: number | undefined;
  targetReps: number | undefined;
  setsReps: string;
  tempoOrHold: string;
  intensity: string;
  bandAssistance: string | undefined;
  profile: AthleteProfile;
  microStepIndex?: Partial<Record<string, number>>;
}): {
  setsReps: string;
  tempoOrHold: string;
  intensity: string;
  bandAssistance: string | undefined;
} {
  const {
    exerciseId,
    skillId,
    rung,
    isIsometric,
    sets,
    setsReps,
    tempoOrHold,
    intensity,
    bandAssistance,
    profile,
    microStepIndex,
  } = params;

  if (skillId === undefined || rung === undefined) {
    return { setsReps, tempoOrHold, intensity, bandAssistance };
  }

  const clampedRung = clamp(Math.round(rung), 0, 7);
  const stepKey = formatMicroStepKey(skillId, clampedRung);
  const rawIdx = microStepIndex?.[stepKey];
  const hasExplicitStep =
    rawIdx !== undefined && typeof rawIdx === 'number' && Number.isFinite(rawIdx);
  const stepIdx = hasExplicitStep ? Math.max(0, Math.round(rawIdx)) : 0;
  const maxHoldForDosing = isIsometric
    ? getCalibratedMaxHold(profile, skillId, clampedRung)
    : undefined;

  const dosing = parseMicroStepDosing(skillId, clampedRung, stepIdx, maxHoldForDosing);
  let nextSetsReps = setsReps;
  let nextTempoOrHold = tempoOrHold;
  let nextIntensity = intensity;
  let nextBand = bandAssistance;

  if (dosing.isClusterHold && clampedRung >= 2) {
    const miniHold =
      maxHoldForDosing !== undefined && maxHoldForDosing <= 4 ? 2 : 3;
    nextSetsReps = `${sets} × (${miniHold}s + ${miniHold}s + ${miniHold}s) · 15s shake`;
    nextTempoOrHold =
      dosing.tempoOrHoldOverride ?? `${miniHold}s cluster holds · 15s shake`;
    return {
      setsReps: nextSetsReps,
      tempoOrHold: nextTempoOrHold,
      intensity: nextIntensity,
      bandAssistance: nextBand,
    };
  }

  if (!hasExplicitStep) {
    return { setsReps, tempoOrHold, intensity, bandAssistance };
  }

  if (dosing.bandLabel) {
    nextBand = dosing.bandLabel;
    if (!/\bband\b/i.test(nextIntensity)) {
      nextIntensity = `${dosing.bandLabel} · ${nextIntensity}`;
    }
  }

  if (exerciseId === 'hspu_wall_partial' && dosing.heightCue) {
    nextTempoOrHold = `Dead-Stop · ${dosing.heightCue}`;
  } else if (dosing.tempoOrHoldOverride) {
    if (dosing.heightCue) {
      nextTempoOrHold = `${dosing.tempoOrHoldOverride} · ${dosing.heightCue}`;
    } else if (dosing.leanCmHint !== undefined) {
      nextTempoOrHold = `0° Lock · Lean +${dosing.leanCmHint} cm · ${dosing.tempoOrHoldOverride}`;
    } else {
      nextTempoOrHold = dosing.tempoOrHoldOverride;
    }
  } else if (
    dosing.heightCue &&
    !nextTempoOrHold.toLowerCase().includes(dosing.heightCue.toLowerCase())
  ) {
    nextTempoOrHold = `${nextTempoOrHold} · ${dosing.heightCue}`;
  } else if (
    dosing.leanCmHint !== undefined &&
    !nextTempoOrHold.toLowerCase().includes('lean')
  ) {
    nextTempoOrHold = `0° Lock · Lean +${dosing.leanCmHint} cm`;
  }

  return {
    setsReps: nextSetsReps,
    tempoOrHold: nextTempoOrHold,
    intensity: nextIntensity,
    bandAssistance: nextBand,
  };
}

interface RecomputeTargetParams {
  id: string;
  blockLabel: string;
  pairGroup: 'A' | 'B' | 'C';
  targetExerciseId: string;
  slotType: DaySlotType;
  profile: AthleteProfile;
  waveStage: WaveStage;
  phaseNumber: number;
  weekInPhase: number;
  fallbackBaseSets?: number;
  preserveDefaultTempo?: boolean;
  swappedForCervical?: boolean;
  cervicalSourceIsIso?: boolean;
  roleOverride?: string;
  restMobilityNote?: string;
  restMobilityExerciseId?: string;
  bandLevels?: Partial<Record<SkillId, BandLevel>>;
  microStepIndex?: Partial<Record<string, number>>;
}

function recomputePrescriptionForTarget(
  params: RecomputeTargetParams
): ExercisePrescription {
  const {
    id,
    blockLabel,
    pairGroup,
    targetExerciseId,
    slotType,
    profile,
    waveStage,
    phaseNumber,
    weekInPhase,
    fallbackBaseSets,
    preserveDefaultTempo = false,
    swappedForCervical = false,
    cervicalSourceIsIso,
    roleOverride,
    restMobilityNote,
    restMobilityExerciseId,
    bandLevels,
    microStepIndex,
  } = params;

  const isDeload = waveStage === 'deload';
  const intensityMode = profile.intensityMode;
  const exerciseDef = EXERCISE_DB[targetExerciseId];
  const isIsometric = exerciseDef?.isIsometric ?? false;
  const skillId = exerciseDef?.skillId;
  const rung = exerciseDef?.rung;

  const defaultBaseSets =
    fallbackBaseSets ??
    (pairGroup === 'C' ? 3 : exerciseDef?.category === 'mobility' ? 2 : 3);

  let baseSets = defaultBaseSets;
  let targetHoldSec: number | undefined;
  let targetReps: number | undefined;
  let suffix: string | undefined;
  let tempoOrHold: string;
  let intensity: string;
  let restCue: string;
  let bandAssistance: string | undefined;

  if (NEGATIVE_EXERCISE_IDS.has(targetExerciseId)) {
    const skillForNeg = skillId ?? 'press_hs';
    const rungForNeg = rung ?? 2;
    const ecc = calculatePrilepin(
      getCalibratedMaxReps(profile, skillForNeg, rungForNeg),
      false,
      'eccentric'
    );
    const lowerSec =
      waveStage === 'accumulation'
        ? 4
        : waveStage === 'volume'
          ? 5
          : waveStage === 'peak'
            ? 6
            : 3;
    const negBandSkill: SkillId | undefined =
      targetExerciseId === 'hspu_wall_eccentric' || targetExerciseId === 'press_ctw_straddle_neg'
        ? undefined
        : skillId;
    const explicitBand = negBandSkill
      ? bandLevels?.[negBandSkill] ?? profile.evaluations[negBandSkill]?.bandLevel
      : undefined;
    const resolvedBand =
      negBandSkill && explicitBand && explicitBand !== 'none'
        ? bandForPhase(negBandSkill, phaseNumber, weekInPhase, profile, bandLevels)
        : undefined;

    baseSets = clamp(ecc.sets, 2, 3);
    targetReps = clamp(ecc.perSetTarget, 2, 3);
    targetHoldSec = undefined;
    restCue = ecc.restCue;
    tempoOrHold = preserveDefaultTempo
      ? exerciseDef?.defaultTempoOrHold ?? `Tempo ${lowerSec}-0-X (Cluster Neg)`
      : isDeload
        ? 'Tempo 3-0-X · Crisp Neg'
        : `Tempo ${lowerSec}-0-X (Cluster Neg)`;
    intensity = waveIntensityLabel(waveStage, resolvedBand);
    bandAssistance = resolvedBand ?? exerciseDef?.bandHint;
  } else if (skillId !== undefined && rung !== undefined) {
    const recomputedSpec = skillSpec(
      profile,
      skillId,
      rung,
      blockLabel,
      pairGroup,
      defaultBaseSets,
      weekInPhase,
      waveStage,
      phaseNumber,
      undefined,
      bandLevels
    );
    baseSets = recomputedSpec.baseSets;
    targetHoldSec = recomputedSpec.isIsometric ? recomputedSpec.targetHoldSec : undefined;
    targetReps = !recomputedSpec.isIsometric ? recomputedSpec.targetReps : undefined;
    tempoOrHold = preserveDefaultTempo
      ? exerciseDef?.defaultTempoOrHold ?? recomputedSpec.tempoOrHold
      : recomputedSpec.tempoOrHold;
    intensity = recomputedSpec.intensity;
    restCue = recomputedSpec.restCue ?? restCueForBlock(blockLabel, pairGroup);
    bandAssistance = recomputedSpec.bandAssistance ?? exerciseDef?.bandHint;
  } else {
    const cfg = BOTTLENECK_BASE_DOSING[targetExerciseId];
    const cat = exerciseDef?.category;
    const fallbackHold =
      cat === 'mobility' || cat === 'prehab'
        ? 35
        : cat === 'core'
          ? 18
          : cat === 'sa_push' || cat === 'sa_pull' || cat === 'sa_skill'
            ? 12
            : 20;
    const fallbackReps =
      cat === 'ba_push' || cat === 'ba_pull' ? 7 : cat === 'core' ? 8 : 6;
    const built = isIsometric
      ? buildIsoWaveSpec(
          blockLabel,
          pairGroup,
          targetExerciseId,
          defaultBaseSets,
          cfg?.isIso ? cfg.base : fallbackHold,
          waveStage,
          {
            tempoBase: cfg?.tempoBase,
            tempoVol: cfg?.tempoVol,
            tempoPeak: cfg?.tempoPeak,
          }
        )
      : buildDynamicWaveSpec(
          blockLabel,
          pairGroup,
          targetExerciseId,
          defaultBaseSets,
          !cfg?.isIso && cfg ? cfg.base : fallbackReps,
          waveStage,
          {
            tempoBase: cfg?.tempoBase,
            tempoVol: cfg?.tempoVol,
            tempoPeak: cfg?.tempoPeak,
          }
        );

    const bandSkillId: SkillId | undefined =
      targetExerciseId === 'fl_band_full'
        ? 'front_lever'
        : targetExerciseId === 'press_band_straddle_liftoff'
          ? 'press_hs'
          : targetExerciseId === 'hspu_banded'
            ? 'hspu'
            : undefined;
    const resolvedBand = bandSkillId
      ? bandForPhase(bandSkillId, phaseNumber, weekInPhase, profile, bandLevels)
      : undefined;

    baseSets = built.baseSets;
    targetHoldSec = isIsometric ? built.targetHoldSec : undefined;
    targetReps = !isIsometric ? built.targetReps : undefined;
    suffix = weightedSuffixForExercise(targetExerciseId, profile);
    tempoOrHold = preserveDefaultTempo
      ? exerciseDef?.defaultTempoOrHold ?? built.tempoOrHold
      : cfg
        ? built.tempoOrHold
        : exerciseDef?.defaultTempoOrHold ?? built.tempoOrHold;
    intensity = waveIntensityLabel(waveStage, resolvedBand);
    restCue = restCueForBlock(blockLabel, pairGroup);
    bandAssistance = resolvedBand ?? exerciseDef?.bandHint;
  }

  // Keep proven cervical-safe dosing overrides for automatic axial swaps
  if (swappedForCervical) {
    if (!isIsometric && cervicalSourceIsIso) {
      targetReps = waveStage === 'volume' ? 9 : waveStage === 'peak' ? 10 : 8;
      targetHoldSec = undefined;
    } else if (isIsometric && cervicalSourceIsIso === false) {
      targetHoldSec = waveStage === 'volume' ? 22 : waveStage === 'peak' ? 25 : 20;
      targetReps = undefined;
    }
    if (targetExerciseId === 'db_overhead_press') {
      targetReps = waveStage === 'volume' ? 9 : waveStage === 'peak' ? 10 : 8;
      targetHoldSec = undefined;
    } else if (targetExerciseId === 'press_seated_compression') {
      targetHoldSec = waveStage === 'volume' ? 20 : waveStage === 'peak' ? 24 : 16;
      targetReps = undefined;
    } else if (targetExerciseId === 'bar_hang_hollow') {
      targetHoldSec = waveStage === 'volume' ? 30 : waveStage === 'peak' ? 35 : 25;
      targetReps = undefined;
    } else if (targetExerciseId === 'mob_pike_compression') {
      targetHoldSec = waveStage === 'volume' ? 20 : waveStage === 'peak' ? 24 : 16;
      targetReps = undefined;
    } else if (targetExerciseId === 'mob_pancake_stretch') {
      targetHoldSec = waveStage === 'volume' ? 40 : waveStage === 'peak' ? 45 : 35;
      targetReps = undefined;
    } else if (targetExerciseId === 'lsit_parallettes') {
      targetHoldSec = waveStage === 'volume' ? 14 : waveStage === 'peak' ? 16 : 12;
      targetReps = undefined;
    } else if (targetExerciseId === 'hollow_body_rock') {
      targetHoldSec = waveStage === 'volume' ? 22 : waveStage === 'peak' ? 25 : 20;
      targetReps = undefined;
    }
  }

  const isNeckAdjacent = NECK_ADJACENT_HEAVY_IDS.has(targetExerciseId);
  const sets = adjustSets(
    baseSets,
    intensityMode,
    isDeload,
    isNeckAdjacent || swappedForCervical
  );

  let setsReps = buildSetsReps(sets, isIsometric, targetHoldSec, targetReps, suffix);
  const applied = applyMicroStepDosingToFields({
    exerciseId: targetExerciseId,
    skillId,
    rung,
    isIsometric,
    sets,
    targetHoldSec,
    targetReps,
    setsReps,
    tempoOrHold,
    intensity,
    bandAssistance,
    profile,
    microStepIndex,
  });
  setsReps = applied.setsReps;
  tempoOrHold = applied.tempoOrHold;
  intensity = applied.intensity;
  bandAssistance = applied.bandAssistance;

  const isGoalSa =
    profile.primaryGoal === 'press_hs' ||
    profile.primaryGoal === 'front_lever' ||
    profile.primaryGoal === 'planche';
  const isPrimaryA1PeakTest =
    isDeload &&
    blockLabel === 'A1' &&
    (isGoalSa ? slotType === 'sa_a' : slotType === 'ba_a');

  const keyCue = resolveKeyCue(targetExerciseId);
  const progressionTrigger = isPrimaryA1PeakTest
    ? 'W4 Peak Test: 1–2 crisp primers → 1 fresh max clean hold/rep (stop on first bend/arch); log in Skills / W4 Test.'
    : isDeload
      ? 'Deload check: crisp pain-free form → attempt Phase Gate test.'
      : resolveProgressionTrigger(targetExerciseId);
  const role = roleOverride?.trim() || exerciseDef?.defaultRole || 'Quality Skill Work';
  const stopRule =
    exerciseDef?.stopRule || 'Stop set immediately if tempo or posture breaks.';
  const unlockRule = isPrimaryA1PeakTest
    ? 'Log fresh W4 max in Skills or Plan → W4 Test to auto-redose Phase N+1.'
    : isDeload
      ? 'Crisp pain-free deload sets → test Phase Graduation Gate.'
      : exerciseDef?.unlockRule || progressionTrigger;
  const microStepLabel = resolveMicroStepLabel(
    targetExerciseId,
    '',
    skillId,
    rung,
    microStepIndex
  );
  const safeMobility = resolveRestMobility(
    restMobilityExerciseId,
    restMobilityNote,
    profile.equipmentAvailable
  );

  return {
    id,
    blockLabel,
    exerciseId: targetExerciseId,
    name: resolveExerciseName(targetExerciseId),
    sets,
    setsReps,
    tempoOrHold,
    intensity,
    restCue,
    keyCue,
    progressionTrigger,
    role,
    stopRule,
    unlockRule,
    microStepLabel,
    isIsometric,
    targetHoldSec,
    targetReps,
    pairGroup,
    restMobilityNote: safeMobility.restMobilityNote,
    restMobilityExerciseId: safeMobility.restMobilityExerciseId,
    skillId,
    rung,
    bandAssistance,
  };
}

function finalizePrescription(
  spec: RawPrescriptionSpec,
  weekNumber: number,
  slotType: DaySlotType,
  profile: AthleteProfile,
  waveStage: WaveStage,
  exerciseOverrides?: Record<string, string>,
  slotOverrides?: Record<string, string>,
  microStepIndex?: Partial<Record<string, number>>,
  bandLevels?: Partial<Record<SkillId, BandLevel>>
): { prescription: ExercisePrescription; wasManuallyOverridden: boolean } {
  const id = `w${weekNumber}_${slotType}_${spec.blockLabel}`;
  const slotKey = `${slotType}_${spec.blockLabel}`;
  const phaseNumber = Math.ceil(weekNumber / 4);
  const weekInPhase = ((weekNumber - 1) % 4) + 1;
  const isDeload = waveStage === 'deload';
  const intensityMode = profile.intensityMode;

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
    // Manual override supersedes automatic cervical swap dosing
    swappedForCervical = false;
  }

  const sameExercise = finalExerciseId === spec.exerciseId;

  if (!sameExercise) {
    const prescription = recomputePrescriptionForTarget({
      id,
      blockLabel: spec.blockLabel,
      pairGroup: spec.pairGroup,
      targetExerciseId: finalExerciseId,
      slotType,
      profile,
      waveStage,
      phaseNumber,
      weekInPhase,
      fallbackBaseSets: swappedForCervical ? spec.baseSets : undefined,
      preserveDefaultTempo: wasManuallyOverridden,
      swappedForCervical,
      cervicalSourceIsIso: swappedForCervical ? spec.isIsometric : undefined,
      restMobilityNote: spec.restMobilityNote,
      restMobilityExerciseId: spec.restMobilityExerciseId,
      bandLevels,
      microStepIndex,
    });
    return { prescription, wasManuallyOverridden };
  }

  const isNeckAdjacent = NECK_ADJACENT_HEAVY_IDS.has(finalExerciseId);
  const sets = adjustSets(
    spec.baseSets,
    intensityMode,
    isDeload,
    isNeckAdjacent
  );

  const exerciseDef = EXERCISE_DB[finalExerciseId];
  const isIsometric = exerciseDef ? exerciseDef.isIsometric : spec.isIsometric;
  const holdSec = isIsometric ? spec.targetHoldSec ?? 12 : undefined;
  const reps = !isIsometric ? spec.targetReps ?? 8 : undefined;
  const skillId = spec.skillId ?? exerciseDef?.skillId;
  const rung = spec.rung ?? exerciseDef?.rung;

  let setsReps = buildSetsReps(sets, isIsometric, holdSec, reps, spec.suffix);
  let tempoOrHold = spec.tempoOrHold;
  let intensity = spec.intensity;
  let bandAssistance = spec.bandAssistance ?? exerciseDef?.bandHint;

  const applied = applyMicroStepDosingToFields({
    exerciseId: finalExerciseId,
    skillId,
    rung,
    isIsometric,
    sets,
    targetHoldSec: holdSec,
    targetReps: reps,
    setsReps,
    tempoOrHold,
    intensity,
    bandAssistance,
    profile,
    microStepIndex,
  });
  setsReps = applied.setsReps;
  tempoOrHold = applied.tempoOrHold;
  intensity = applied.intensity;
  bandAssistance = applied.bandAssistance;

  const isGoalSa =
    profile.primaryGoal === 'press_hs' ||
    profile.primaryGoal === 'front_lever' ||
    profile.primaryGoal === 'planche';
  const isPrimaryA1PeakTest =
    isDeload &&
    spec.blockLabel === 'A1' &&
    (isGoalSa ? slotType === 'sa_a' : slotType === 'ba_a');

  const name = resolveExerciseName(finalExerciseId);
  const restCue = spec.restCue ?? restCueForBlock(spec.blockLabel, spec.pairGroup);
  const keyCue = resolveKeyCue(finalExerciseId, spec.keyCue);
  const progressionTrigger = isPrimaryA1PeakTest
    ? 'W4 Peak Test: 1–2 crisp primers → 1 fresh max clean hold/rep (stop on first bend/arch); log in Skills / W4 Test.'
    : isDeload
      ? 'Deload check: crisp pain-free form → attempt Phase Gate test.'
      : resolveProgressionTrigger(finalExerciseId, spec.progressionTrigger);
  const role =
    spec.role?.trim() || exerciseDef?.defaultRole || 'Quality Skill Work';
  const stopRule =
    spec.stopRule?.trim() ||
    exerciseDef?.stopRule ||
    'Stop set immediately if tempo or posture breaks.';
  const unlockRule = isPrimaryA1PeakTest
    ? 'Log fresh W4 max in Skills or Plan → W4 Test to auto-redose Phase N+1.'
    : isDeload
      ? 'Crisp pain-free deload sets → test Phase Graduation Gate.'
      : spec.unlockRule?.trim() || exerciseDef?.unlockRule || progressionTrigger;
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
    wasManuallyOverridden,
    prescription: {
      id,
      blockLabel: spec.blockLabel,
      exerciseId: finalExerciseId,
      name,
      sets,
      setsReps,
      tempoOrHold,
      intensity,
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
      skillId: spec.skillId,
      rung: spec.rung,
      bandAssistance,
    },
  };
}

const SLOT_PRIORITY_ORDER: Record<string, number> = {
  A1: 0,
  A2: 1,
  B1: 2,
  B2: 3,
  C1: 4,
  C2: 5,
};

const SA_BUILDER_POOL = [
  'fl_scap_depress_hang',
  'hollow_body_rock',
  'press_seated_compression',
  'pl_planche_lean',
  'bar_hang_hollow',
  'lsit_parallettes',
  'sa_pulldown_straight_arm',
  'mob_pike_compression',
  'scapula_pushup',
  'mob_pancake_stretch',
  'thoracic_extension_bench',
  'bl_german_hang',
  'face_pull_band',
];

const BA_BUILDER_POOL = [
  'fl_row_tuck',
  'scapula_pushup',
  'pseudo_planche_pushup',
  'hollow_body_rock',
  'bar_hang_hollow',
  'sa_pulldown_straight_arm',
  'landmine_or_incline_press',
  'db_overhead_press',
  'dragon_flag_neg',
  'face_pull_band',
  'lsit_parallettes',
  'mob_pancake_stretch',
  'thoracic_extension_bench',
];

const BLOCK_C_BUILDER_POOL = [
  'w_pullup',
  'w_dip',
  'w_decline_pushup',
  'sa_pulldown_straight_arm',
  'pl_zanetti_raise',
  'pseudo_planche_pushup',
  'db_overhead_press',
  'scapula_pushup',
  'face_pull_band',
  'hollow_body_rock',
  'mob_pancake_stretch',
];

const BRIDGE_PREREQ_POOL: Record<
  PrimaryGoalId,
  { bPool: string[]; cPool: string[] }
> = {
  hspu: {
    bPool: ['hspu_pike_elevated', 'hs_wall_chest', 'scapula_pushup', 'hollow_body_rock', 'bar_hang_hollow'],
    cPool: ['db_overhead_press', 'w_dip', 'scapula_pushup'],
  },
  press_hs: {
    bPool: ['press_seated_compression', 'mob_pike_compression', 'lsit_parallettes', 'hollow_body_rock', 'scapula_pushup'],
    cPool: ['sa_pulldown_straight_arm', 'scapula_pushup', 'face_pull_band'],
  },
  front_lever: {
    bPool: ['fl_scap_depress_hang', 'fl_row_tuck', 'dragon_flag_neg', 'hollow_body_rock'],
    cPool: ['sa_pulldown_straight_arm', 'w_pullup', 'bar_hang_hollow'],
  },
  planche: {
    bPool: ['pl_planche_lean', 'scapula_pushup', 'pseudo_planche_pushup', 'hollow_body_rock'],
    cPool: ['pl_zanetti_raise', 'w_decline_pushup', 'scapula_pushup'],
  },
  muscle_up: {
    bPool: ['mu_explosive_pullup', 'fl_row_tuck', 'bar_hang_hollow', 'hollow_body_rock'],
    cPool: ['mu_straight_bar_dip', 'w_pullup', 'sa_pulldown_straight_arm'],
  },
};

const BICEPS_TENDON_PL_IDS = new Set([
  'pl_planche_lean',
  'pl_tuck',
  'pl_adv_tuck',
  'pl_one_leg',
  'pl_straddle',
  'pl_full',
  'pl_tuck_press',
  'pl_full_pushup',
]);

const BICEPS_TENDON_BL_IDS = new Set([
  'bl_tuck',
  'bl_adv_tuck',
  'bl_one_leg',
  'bl_straddle',
  'bl_full',
  'bl_hefesto_neg',
]);

function getMovementPolarity(exerciseId: string): 'push' | 'pull' | 'neutral' {
  const def = EXERCISE_DB[exerciseId];
  if (!def) return 'neutral';
  if (def.category === 'sa_push' || def.category === 'ba_push') return 'push';
  if (def.category === 'sa_pull' || def.category === 'ba_pull') return 'pull';
  if (def.category === 'sa_skill') {
    if (exerciseId === 'press_seated_compression') return 'neutral';
    if (
      exerciseId.startsWith('press_') ||
      exerciseId.startsWith('hs_') ||
      exerciseId === 'ring_support_rto'
    ) {
      return 'push';
    }
    if (exerciseId.startsWith('bl_')) return 'pull';
  }
  return 'neutral';
}

function isIntentionalSkillComplement(aId: string, bId: string): boolean {
  const aBand = aId.includes('band');
  const bBand = bId.includes('band');
  if (aBand !== bBand) return true;
  const aNeg = NEGATIVE_EXERCISE_IDS.has(aId);
  const bNeg = NEGATIVE_EXERCISE_IDS.has(bId);
  if (aNeg !== bNeg) return true;
  const aDef = EXERCISE_DB[aId];
  const bDef = EXERCISE_DB[bId];
  if (aDef && bDef && aDef.isIsometric !== bDef.isIsometric) return true;
  return false;
}

function isRedundantSamePatternPair(
  a: ExercisePrescription,
  b: ExercisePrescription
): boolean {
  if (a.exerciseId === b.exerciseId) return true;
  const aDef = EXERCISE_DB[a.exerciseId];
  const bDef = EXERCISE_DB[b.exerciseId];
  if (!aDef || !bDef) return false;

  const polA = getMovementPolarity(a.exerciseId);
  const polB = getMovementPolarity(b.exerciseId);
  if (polA === 'neutral' || polB === 'neutral' || polA !== polB) return false;

  if (isIntentionalSkillComplement(a.exerciseId, b.exerciseId)) return false;

  const skillA = a.skillId ?? aDef.skillId;
  const skillB = b.skillId ?? bDef.skillId;
  if (skillA && skillB && skillA === skillB) return true;

  if (
    (aDef.category === 'ba_push' && bDef.category === 'ba_push') ||
    (aDef.category === 'ba_pull' && bDef.category === 'ba_pull')
  ) {
    return true;
  }

  return false;
}

function getSlotPairGroup(rx: ExercisePrescription): 'A' | 'B' | 'C' {
  if (rx.pairGroup === 'A' || rx.pairGroup === 'B' || rx.pairGroup === 'C') {
    return rx.pairGroup;
  }
  const ch = rx.blockLabel.charAt(0).toUpperCase();
  if (ch === 'B') return 'B';
  if (ch === 'C') return 'C';
  return 'A';
}

function isSlotExplicitlyOverridden(
  rx: ExercisePrescription,
  slotType: DaySlotType,
  overriddenSlots?: Set<string>
): boolean {
  if (!overriddenSlots || overriddenSlots.size === 0) return false;
  return (
    overriddenSlots.has(rx.blockLabel) ||
    overriddenSlots.has(rx.id) ||
    overriddenSlots.has(`${slotType}_${rx.blockLabel}`)
  );
}

function getSlotPriorityRank(
  rx: ExercisePrescription,
  idx: number,
  slotType: DaySlotType,
  overriddenSlots?: Set<string>
): number {
  const overriddenBias = isSlotExplicitlyOverridden(rx, slotType, overriddenSlots)
    ? 0
    : 100;
  const blockRank = SLOT_PRIORITY_ORDER[rx.blockLabel] ?? 20 + idx;
  return overriddenBias + blockRank;
}

function matchesSlotDomain(exerciseId: string, isSaDay: boolean, allowWeighted: boolean): boolean {
  const def = EXERCISE_DB[exerciseId];
  if (!def) return false;
  if (allowWeighted) {
    return (
      def.category !== 'football' &&
      def.category !== 'gtg' &&
      def.category !== 'ba_legs' &&
      def.category !== 'prehab'
    );
  }
  if (isSaDay) {
    return (
      def.category === 'sa_push' ||
      def.category === 'sa_pull' ||
      def.category === 'sa_skill' ||
      def.category === 'core' ||
      def.category === 'mobility'
    );
  }
  return (
    def.category === 'ba_push' ||
    def.category === 'ba_pull' ||
    def.category === 'core' ||
    def.category === 'mobility' ||
    def.category === 'sa_pull' ||
    def.category === 'sa_push'
  );
}

function collectBottleneckCandidates(
  profile: AthleteProfile,
  isSaDay: boolean,
  allowWeighted: boolean
): string[] {
  const goals: PrimaryGoalId[] = [profile.primaryGoal];
  if (profile.secondaryGoal && profile.secondaryGoal !== profile.primaryGoal) {
    goals.push(profile.secondaryGoal);
  }
  const out: string[] = [];
  for (const goal of goals) {
    const bn = getActiveBottleneck(profile, goal);
    const rewire = getBottleneckRewire(goal, bn);
    const candidates = allowWeighted
      ? [rewire.blockCExerciseId, rewire.blockBExerciseId, rewire.restMobilityId]
      : [rewire.blockBExerciseId, rewire.restMobilityId, rewire.blockCExerciseId];
    for (const id of candidates) {
      if (!out.includes(id) && matchesSlotDomain(id, isSaDay, allowWeighted)) {
        out.push(id);
      }
    }
  }
  return out;
}

function pickCoherentReplacement(params: {
  slotRx: ExercisePrescription;
  partnerRx?: ExercisePrescription;
  usedIds: Set<string>;
  allPrescriptions: ExercisePrescription[];
  slotType: DaySlotType;
  context: SessionCoherenceContext;
}): string | null {
  const { slotRx, partnerRx, usedIds, allPrescriptions, slotType, context } = params;
  const { profile } = context;
  const isSaDay = slotType === 'sa_a' || slotType === 'sa_b';
  const pairGroup = getSlotPairGroup(slotRx);
  const allowWeighted = pairGroup === 'C';
  const isCervicalSafe = profile.intensityMode === 'cervical_safe';
  const available = new Set<EquipmentTag>([...profile.equipmentAvailable, 'none', 'floor']);

  const existingPlCount = allPrescriptions.filter(
    (p) => p.blockLabel !== slotRx.blockLabel && p.exerciseId.startsWith('pl_')
  ).length;
  const existingHasPlTendon = allPrescriptions.some(
    (p) => p.blockLabel !== slotRx.blockLabel && BICEPS_TENDON_PL_IDS.has(p.exerciseId)
  );
  const existingHasBlTendon = allPrescriptions.some(
    (p) => p.blockLabel !== slotRx.blockLabel && BICEPS_TENDON_BL_IDS.has(p.exerciseId)
  );

  const isValid = (id: string): boolean => {
    const def = EXERCISE_DB[id];
    if (!def) return false;
    if (id === slotRx.exerciseId) return false;
    if (usedIds.has(id)) return false;
    if (profile.closedLegMode !== false && isStraddleExerciseId(id)) return false;
    if (
      id === 'bl_hefesto_neg' &&
      !isSupinatedTorqueUnlocked(profile.evaluations, context.readiness)
    ) {
      return false;
    }
    if (!allowWeighted && WEIGHTED_BLOCK_C_IDS.has(id)) return false;
    if (!isExerciseEquipmentAvailable(id, available)) return false;
    if (isCervicalSafe && CERVICAL_SAFE_MAP[id]) return false;
    if (def.skillId && getSkillRole(profile, def.skillId) === 'off') return false;
    if (def.category === 'football' || def.category === 'gtg' || def.category === 'ba_legs') {
      return false;
    }
    return true;
  };

  const avoidsHeavyClash = (id: string): boolean => {
    if (profile.primaryGoal === 'hspu' && slotType === 'sa_b' && id.startsWith('pl_') && existingPlCount >= 1) {
      return false;
    }
    if (BICEPS_TENDON_PL_IDS.has(id) && existingHasBlTendon) return false;
    if (BICEPS_TENDON_BL_IDS.has(id) && existingHasPlTendon) return false;
    return true;
  };

  const isBalancedWithPartner = (id: string): boolean => {
    if (!partnerRx) return true;
    const candidateRx = {
      ...slotRx,
      exerciseId: id,
      skillId: EXERCISE_DB[id]?.skillId,
      rung: EXERCISE_DB[id]?.rung,
      isIsometric: EXERCISE_DB[id]?.isIsometric ?? slotRx.isIsometric,
    };
    return !isRedundantSamePatternPair(partnerRx, candidateRx);
  };

  const isAntagonistToPartner = (id: string): boolean => {
    if (!partnerRx) return false;
    const partnerPol = getMovementPolarity(partnerRx.exerciseId);
    const candPol = getMovementPolarity(id);
    return (
      (partnerPol === 'push' && candPol === 'pull') ||
      (partnerPol === 'pull' && candPol === 'push')
    );
  };

  const tier0Cervical = isCervicalSafe ? CERVICAL_DEDUPE_POOLS[slotRx.exerciseId] ?? [] : [];
  const tier1Alt = EXERCISE_DB[slotRx.exerciseId]?.altSwapIds ?? [];
  const tier2Bottleneck = collectBottleneckCandidates(profile, isSaDay, allowWeighted);
  const tier3Domain = allowWeighted
    ? BLOCK_C_BUILDER_POOL
    : isSaDay
      ? SA_BUILDER_POOL
      : BA_BUILDER_POOL;
  const tier4All = Object.keys(EXERCISE_DB).filter((id) =>
    matchesSlotDomain(id, isSaDay, allowWeighted)
  );
  const tier5Any = Object.keys(EXERCISE_DB);

  const tiers = [
    tier0Cervical,
    tier1Alt,
    tier2Bottleneck,
    tier3Domain,
    tier4All,
    tier5Any,
  ];

  // Pass 1: valid + balanced + no clash, preferring antagonist inside each tier
  for (const tier of tiers) {
    const validBalanced = tier.filter(
      (id) => isValid(id) && avoidsHeavyClash(id) && isBalancedWithPartner(id)
    );
    if (validBalanced.length > 0) {
      const antagonist = validBalanced.find(isAntagonistToPartner);
      return antagonist ?? validBalanced[0];
    }
  }

  // Pass 2: valid + no clash (even if same-pattern when options are scarce, e.g. floor-only)
  for (const tier of tiers) {
    const hit = tier.find((id) => isValid(id) && avoidsHeavyClash(id));
    if (hit) return hit;
  }

  // Pass 3: any valid non-duplicate
  for (const tier of tiers) {
    const hit = tier.find(isValid);
    if (hit) return hit;
  }

  return null;
}

/**
 * Enforces session coherence invariants on a gym WorkoutDayPlan:
 * 1) Zero duplicate exerciseIds across prescriptions (preserving explicitly overridden
 *    slots first, then A1 > A2 > B1 > B2 > C1 > C2).
 * 2) Balanced superset pairs inside Pair A, Pair B, and Pair C (avoiding redundant
 *    push-push or pull-pull variations of the same pattern when an antagonist or
 *    complementary non-duplicate option exists).
 * Every replacement is fully recomputed from EXERCISE_DB, SKILL_LADDERS, wave stage,
 * and micro-step dosing.
 */
export function ensureSessionCoherence(
  dayPlan: WorkoutDayPlan,
  context: SessionCoherenceContext
): CompiledDayWithMeta {
  const slotType = context.slotType ?? dayPlan.slotType;
  if (
    slotType === 'rest' ||
    slotType === 'football_match' ||
    slotType === 'football_a' ||
    slotType === 'football_b' ||
    dayPlan.prescriptions.length <= 1
  ) {
    return { dayPlan, autoAdjustments: [] };
  }

  const prescriptions = dayPlan.prescriptions.map((rx) => ({ ...rx }));
  const autoAdjustments: AutoAdjustment[] = [];
  const weekInPhase =
    context.weekInPhase ?? getWaveStageWeekFallback(context.waveStage);
  const phaseNumber =
    context.phaseNumber ??
    (() => {
      const match = prescriptions[0]?.id.match(/^w(\d+)_/);
      return match ? Math.ceil(Number(match[1]) / 4) : 1;
    })();

  const findPairPartner = (index: number): ExercisePrescription | undefined => {
    const rx = prescriptions[index];
    const group = getSlotPairGroup(rx);
    return prescriptions.find(
      (other, otherIdx) => otherIdx !== index && getSlotPairGroup(other) === group
    );
  };

  const replaceAt = (index: number, toId: string, reason: string) => {
    const prev = prescriptions[index];
    const pairGroup = getSlotPairGroup(prev);
    const nextRx = recomputePrescriptionForTarget({
      id: prev.id,
      blockLabel: prev.blockLabel,
      pairGroup,
      targetExerciseId: toId,
      slotType,
      profile: context.profile,
      waveStage: context.waveStage,
      phaseNumber,
      weekInPhase,
      fallbackBaseSets: undefined,
      preserveDefaultTempo: false,
      swappedForCervical: false,
      restMobilityNote: prev.restMobilityNote,
      restMobilityExerciseId: prev.restMobilityExerciseId,
      bandLevels: context.bandLevels,
      microStepIndex: context.microStepIndex,
    });
    prescriptions[index] = nextRx;
    autoAdjustments.push({
      slot: prev.blockLabel,
      fromId: prev.exerciseId,
      toId,
      reason,
    });
  };

  // Pass 1: Invariant 1 — Zero duplicate exerciseIds
  const priorityIndices = prescriptions
    .map((rx, idx) => ({
      idx,
      rank: getSlotPriorityRank(rx, idx, slotType, context.overriddenSlots),
    }))
    .sort((a, b) => a.rank - b.rank);

  const keptByExerciseId = new Map<string, number>();
  const duplicateIndices: Array<{ idx: number; collidesWith: string }> = [];

  for (const entry of priorityIndices) {
    const exId = prescriptions[entry.idx].exerciseId;
    const existingIdx = keptByExerciseId.get(exId);
    if (existingIdx === undefined) {
      keptByExerciseId.set(exId, entry.idx);
    } else {
      duplicateIndices.push({
        idx: entry.idx,
        collidesWith: prescriptions[existingIdx].blockLabel,
      });
    }
  }

  for (const dup of duplicateIndices) {
    const usedIds = new Set(prescriptions.map((rx) => rx.exerciseId));
    const slotRx = prescriptions[dup.idx];
    const partnerRx = findPairPartner(dup.idx);
    const replacement = pickCoherentReplacement({
      slotRx,
      partnerRx,
      usedIds,
      allPrescriptions: prescriptions,
      slotType,
      context,
    });
    if (replacement) {
      replaceAt(
        dup.idx,
        replacement,
        `Avoided duplicate of ${dup.collidesWith}`
      );
    }
  }

  // Pass 2: Invariant 2 — Balanced superset pairs (A1/A2, B1/B2, C1/C2)
  const visitedPairs = new Set<string>();
  for (let i = 0; i < prescriptions.length; i++) {
    const group = getSlotPairGroup(prescriptions[i]);
    if (visitedPairs.has(group)) continue;
    visitedPairs.add(group);

    const groupIndices = prescriptions
      .map((rx, idx) => (getSlotPairGroup(rx) === group ? idx : -1))
      .filter((idx) => idx >= 0);
    if (groupIndices.length < 2) continue;

    const firstIdx = groupIndices[0];
    const secondIdx = groupIndices[1];
    const firstRx = prescriptions[firstIdx];
    const secondRx = prescriptions[secondIdx];

    if (!isRedundantSamePatternPair(firstRx, secondRx)) continue;

    const firstOverridden = isSlotExplicitlyOverridden(
      firstRx,
      slotType,
      context.overriddenSlots
    );
    const secondOverridden = isSlotExplicitlyOverridden(
      secondRx,
      slotType,
      context.overriddenSlots
    );
    // Respect explicit user choices if both slots in a pair were manually overridden to distinct exercises
    if (firstOverridden && secondOverridden && firstRx.exerciseId !== secondRx.exerciseId) {
      continue;
    }
    // Preserve intentional un-overridden Press HS primary+companion Pair A ladder pairing (e.g. R4 wall + R3 box)
    if (
      !firstOverridden &&
      !secondOverridden &&
      group === 'A' &&
      (slotType === 'sa_a' || slotType === 'sa_b') &&
      firstRx.skillId === 'press_hs' &&
      secondRx.skillId === 'press_hs' &&
      firstRx.rung !== undefined &&
      secondRx.rung !== undefined &&
      Math.abs(firstRx.rung - secondRx.rung) === 1
    ) {
      continue;
    }

    const firstRank = getSlotPriorityRank(firstRx, firstIdx, slotType, context.overriddenSlots);
    const secondRank = getSlotPriorityRank(secondRx, secondIdx, slotType, context.overriddenSlots);
    const replaceIdx = secondRank >= firstRank ? secondIdx : firstIdx;
    const keepIdx = replaceIdx === secondIdx ? firstIdx : secondIdx;

    const usedIds = new Set(prescriptions.map((rx) => rx.exerciseId));
    const replacement = pickCoherentReplacement({
      slotRx: prescriptions[replaceIdx],
      partnerRx: prescriptions[keepIdx],
      usedIds,
      allPrescriptions: prescriptions,
      slotType,
      context,
    });
    if (!replacement) continue;

    const testRx = {
      ...prescriptions[replaceIdx],
      exerciseId: replacement,
      skillId: EXERCISE_DB[replacement]?.skillId,
      rung: EXERCISE_DB[replacement]?.rung,
      isIsometric: EXERCISE_DB[replacement]?.isIsometric ?? prescriptions[replaceIdx].isIsometric,
    };
    if (isRedundantSamePatternPair(prescriptions[keepIdx], testRx)) {
      continue;
    }

    replaceAt(
      replaceIdx,
      replacement,
      `Balanced Pair ${group} against ${prescriptions[keepIdx].blockLabel}`
    );
  }

  if (autoAdjustments.length === 0) {
    return { dayPlan, autoAdjustments: [] };
  }

  return {
    dayPlan: {
      ...dayPlan,
      prescriptions,
      estimatedMinutes: estimateGymMinutes(
        prescriptions,
        context.profile.intensityMode,
        context.waveStage === 'deload'
      ),
    },
    autoAdjustments,
  };
}

/**
 * Returns the deterministic auto-adjustments that ensureSessionCoherence would apply
 * to a given WorkoutDayPlan without mutating it.
 */
export function resolveAutoAdjustments(
  dayPlan: WorkoutDayPlan,
  context: SessionCoherenceContext
): AutoAdjustment[] {
  return ensureSessionCoherence(dayPlan, context).autoAdjustments;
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
  const pressBaseRung = getBaseRung(profile, 'press_hs');
  const isPressCompressionP1 = pressBaseRung === 0 && phaseNumber === 1;
  const isPressNegP1 = !isPressCompressionP1 && needsPressNegatives(profile) && phaseNumber === 1;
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

  const plancheBaseLeanCm = profile.evaluations.planche?.plancheLeanCm;
  const pressNegLowerSec =
    waveStage === 'accumulation'
      ? 4
      : waveStage === 'volume'
        ? 5
        : waveStage === 'peak'
          ? 6
          : 3;
  const pressNegEcc = calculatePrilepin(
    getCalibratedMaxReps(profile, 'press_hs', press.primaryRung),
    false,
    'eccentric'
  );

  const pressPrimarySpec = (blockLabel: string, pairGroup: 'A' | 'B', baseSets: number) =>
    isPressCompressionP1
      ? skillSpec(
          profile,
          'press_hs',
          0,
          blockLabel,
          pairGroup,
          baseSets,
          weekInPhase,
          waveStage,
          phaseNumber,
          hamMob,
          bandLevels
        )
      : isPressNegP1
        ? {
            blockLabel,
            pairGroup,
            exerciseId: press.primaryId,
            baseSets: clamp(pressNegEcc.sets, 2, 3),
            isIsometric: false,
            targetReps: clamp(pressNegEcc.perSetTarget, 2, 3),
            tempoOrHold:
              waveStage === 'deload'
                ? 'Tempo 3-0-X · Crisp Neg'
                : `Tempo ${pressNegLowerSec}-0-X (Cluster Neg)`,
            intensity: waveIntensityLabel(waveStage),
            restCue: pressNegEcc.restCue,
            restMobilityNote: 'Seated Straddle Compression — 15–20s lift during rest',
            restMobilityExerciseId: 'press_seated_compression',
            skillId: 'press_hs' as const,
            rung: press.primaryRung,
          }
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
          : skillSpec(
              profile,
              'press_hs',
              press.primaryRung,
              blockLabel,
              pairGroup,
              baseSets,
              weekInPhase,
              waveStage,
              phaseNumber,
              {
                restMobilityNote: 'Seated Straddle Compression — 15–20s lift during rest',
                restMobilityExerciseId: 'press_seated_compression',
              },
              bandLevels
            );

  const pressCompanionSpec = (blockLabel: string, pairGroup: 'A' | 'B', baseSets: number) =>
    isPressNegP1 || isPressCompressionP1
      ? skillSpec(
          profile,
          'press_hs',
          press.companionRung,
          blockLabel,
          pairGroup,
          baseSets,
          weekInPhase,
          waveStage,
          phaseNumber,
          {
            tempoOrHold:
              waveStage === 'accumulation'
                ? 'Stacked Float · Tip-Toe'
                : waveStage === 'volume'
                  ? 'Stacked Float · Light Toes'
                  : waveStage === 'peak'
                    ? 'Stacked Float · Micro Hover'
                    : 'Stacked Float · Crisp',
            ...hamMob,
          },
          bandLevels
        )
      : isPressBandP2
        ? {
            blockLabel,
            pairGroup,
            exerciseId: 'press_ctw_straddle_neg',
            baseSets: clamp(pressNegEcc.sets, 2, 3),
            isIsometric: false,
            targetReps: clamp(pressNegEcc.perSetTarget, 2, 3),
            tempoOrHold:
              waveStage === 'deload'
                ? 'Tempo 3-0-X · Crisp Neg'
                : `Tempo ${Math.min(7, pressNegLowerSec + 1)}-0-X (Cluster Neg)`,
            intensity: waveIntensityLabel(waveStage),
            restCue: pressNegEcc.restCue,
            ...hamMob,
            skillId: 'press_hs' as const,
            rung: 2,
          }
        : skillSpec(
            profile,
            'press_hs',
            press.companionRung,
            blockLabel,
            pairGroup,
            baseSets,
            weekInPhase,
            waveStage,
            phaseNumber,
            hamMob,
            bandLevels
          );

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
      : skillSpec(
          profile,
          'front_lever',
          flRung,
          label,
          group,
          baseSets,
          weekInPhase,
          waveStage,
          phaseNumber,
          {
            restMobilityNote: 'Pike Compression — 20s active lifts',
            restMobilityExerciseId: 'mob_pike_compression',
          },
          bandLevels
        );

  const maintBlSpec = (label: string, group: 'A' | 'B', baseSets: number) =>
    isSkillOff(profile, 'back_lever')
      ? buildDynamicWaveSpec(label, group, 'hollow_body_rock', baseSets, 8, waveStage)
      : skillSpec(
          profile,
          'back_lever',
          blRung,
          label,
          group,
          baseSets,
          weekInPhase,
          waveStage,
          phaseNumber,
          undefined,
          bandLevels
        );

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
      tempoBase: `Lean ${leanCmForPhase(phaseNumber, 1, plancheBaseLeanCm)}`,
      tempoVol: `Lean ${leanCmForPhase(phaseNumber, 2, plancheBaseLeanCm)}`,
      tempoPeak: `Lean ${leanCmForPhase(phaseNumber, 3, plancheBaseLeanCm)}`,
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

  if (goal === 'front_lever') {
    if (slotType === 'sa_a') {
      return {
        title: 'Straight-Arm A · Front Lever Primary',
        subtitle: 'Prilepin FL static + band-assisted full line + FL raises',
        focusSkills: ['front_lever', 'back_lever'],
        specs: [
          skillSpec(profile, 'front_lever', flRung, 'A1', 'A', 4, weekInPhase, waveStage, phaseNumber, hamMob, bandLevels),
          flBandSpec('A2', 'A', 4),
          buildDynamicWaveSpec('B1', 'B', 'fl_raise_pull', 3, 4, waveStage, {
            tempoBase: 'Tempo 3-1-X',
            tempoVol: 'Tempo 4-1-X',
            tempoPeak: 'Tempo 5-1-X · Control',
            skillId: 'front_lever',
          }),
          maintBlSpec('B2', 'B', 3),
          cSaPulldown('C1'),
        ],
      };
    }
    if (slotType === 'sa_b') {
      return {
        title: 'Straight-Arm B · FL Volume & Press',
        subtitle: 'FL back-off static + ice cream maker + Press HS float',
        focusSkills: ['front_lever', 'press_hs', 'handstand'],
        specs: [
          skillSpec(profile, 'front_lever', Math.max(0, flRung - 1), 'A1', 'A', 4, weekInPhase, waveStage, phaseNumber, undefined, bandLevels),
          pressBandSpec('A2', 'A', 3),
          buildDynamicWaveSpec('B1', 'B', 'fl_ice_cream_maker', 3, 4, waveStage, {
            tempoBase: '1s Lever Pause',
            tempoVol: '2s Lever Pause',
            tempoPeak: '2s Pause · Open Hips',
            skillId: 'front_lever',
          }),
          skillSpec(profile, 'handstand', hsRung, 'B2', 'B', 3, weekInPhase, waveStage, phaseNumber, undefined, bandLevels),
          cPppu('C1'),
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
          skillSpec(profile, 'muscle_up', muRung, 'B1', 'B', 3, weekInPhase, waveStage, phaseNumber, undefined, bandLevels),
          buildDynamicWaveSpec('B2', 'B', 'dragon_flag_neg', 3, 4, waveStage),
          cWeightedPullup('C1'),
        ],
      };
    }
    return {
      title: 'Bent-Arm B · Pulling Carryover',
      subtitle: 'Dynamic FL pulls + overhead strength + weighted C-block',
      focusSkills: ['front_lever', 'muscle_up'],
      specs: [
        buildDynamicWaveSpec('A1', 'A', 'ring_or_cable_row', 4, 7, waveStage),
        skillSpec(profile, 'hspu', hspuRung, 'A2', 'A', 3, weekInPhase, waveStage, phaseNumber, undefined, bandLevels),
        buildDynamicWaveSpec('B1', 'B', 'mu_explosive_pullup', 3, 4, waveStage),
        buildDynamicWaveSpec('B2', 'B', 'landmine_or_incline_press', 3, 7, waveStage),
        cWeightedPullup('C1'),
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
          skillSpec(profile, 'planche', plRung, 'A1', 'A', 4, weekInPhase, waveStage, phaseNumber, hamMob, bandLevels),
          buildDynamicWaveSpec('A2', 'A', 'pl_tuck_press', 4, 3, waveStage, {
            tempoBase: '1s Tuck Float',
            tempoVol: '2s Tuck Float',
            tempoPeak: '2s Hold · Peak Lean',
            skillId: 'planche',
          }),
          plancheLeanSpec('B1', 'B', 3),
          maintFlSpec('B2', 'B', 3),
          cZanettiRaise('C1'),
        ],
      };
    }
    if (slotType === 'sa_b') {
      return {
        title: 'Straight-Arm B · Planche Volume & Press',
        subtitle: 'Planche back-off + Press HS specificity + BL maint',
        focusSkills: ['planche', 'press_hs', 'handstand'],
        specs: [
          skillSpec(profile, 'planche', Math.max(0, plRung - 1), 'A1', 'A', 4, weekInPhase, waveStage, phaseNumber, undefined, bandLevels),
          pressPrimarySpec('A2', 'A', 3),
          skillSpec(profile, 'handstand', hsRung, 'B1', 'B', 3, weekInPhase, waveStage, phaseNumber, undefined, bandLevels),
          maintBlSpec('B2', 'B', 3),
          cPppu('C1'),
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
        ],
      };
    }
    return {
      title: 'Bent-Arm B · Anterior Delt Tension',
      subtitle: 'Ring/overhead pressing + MU + weighted dips & Zanetti',
      focusSkills: ['planche', 'muscle_up'],
      specs: [
        buildDynamicWaveSpec('A1', 'A', 'db_overhead_press', 4, 7, waveStage),
        skillSpec(profile, 'muscle_up', muRung, 'A2', 'A', 3, weekInPhase, waveStage, phaseNumber, undefined, bandLevels),
        buildDynamicWaveSpec('B1', 'B', 'ring_pushup_rto', 3, 7, waveStage),
        buildDynamicWaveSpec('B2', 'B', 'landmine_or_incline_press', 3, 7, waveStage),
        cWeightedDip('C1'),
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
          skillSpec(profile, 'handstand', hsRung, 'B1', 'B', 3, weekInPhase, waveStage, phaseNumber, undefined, bandLevels),
          skillSpec(profile, 'planche', plRung, 'B2', 'B', 3, weekInPhase, waveStage, phaseNumber, hamMob, bandLevels),
          cPppu('C1'),
        ],
      };
    }
    if (slotType === 'ba_a') {
      return {
        title: 'Bent-Arm A · Overhead Press Carryover',
        subtitle: 'HSPU transfer + ring row + weighted dip & DB overhead',
        focusSkills: ['hspu', 'press_hs'],
        specs: [
          skillSpec(profile, 'hspu', hspuRung, 'A1', 'A', 4, weekInPhase, waveStage, phaseNumber, hipMob, bandLevels),
          buildDynamicWaveSpec('A2', 'A', 'ring_or_cable_row', 4, 7, waveStage),
          hspuPikeTransferSpec('B1', 'B', 3),
          buildIsoWaveSpec('B2', 'B', 'lsit_parallettes', 3, 14, waveStage),
          cWeightedDip('C1'),
        ],
      };
    }
    return {
      title: 'Bent-Arm B · Compression Push & MU',
      subtitle: 'Incline press + MU + weighted pull-up & box pike',
      focusSkills: ['muscle_up', 'hspu'],
      specs: [
        skillSpec(
          profile,
          'muscle_up',
          muRung,
          'A1',
          'A',
          3,
          weekInPhase,
          waveStage,
          phaseNumber,
          {
            restMobilityNote: 'Pike Compression — 20s pulses',
            restMobilityExerciseId: 'mob_pike_compression',
          },
          bandLevels
        ),
        buildDynamicWaveSpec('A2', 'A', 'landmine_or_incline_press', 3, 7, waveStage),
        buildDynamicWaveSpec('B1', 'B', 'fl_row_adv_tuck', 3, 6, waveStage),
        buildIsoWaveSpec('B2', 'B', 'press_seated_compression', 3, 16, waveStage),
        cWeightedPullup('C1'),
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
        ],
      };
    }
    if (slotType === 'sa_b') {
      const rtoId = !profile.equipmentAvailable.includes('rings')
        ? 'bar_hang_hollow'
        : 'ring_support_rto';
      return {
        title: 'Straight-Arm B · Tendon Armor & HS',
        subtitle: 'RTO support + planche + freestanding HS & compression',
        focusSkills: ['planche', 'handstand'],
        specs: [
          buildIsoWaveSpec('A1', 'A', rtoId, 3, 18, waveStage),
          skillSpec(profile, 'planche', plRung, 'A2', 'A', 3, weekInPhase, waveStage, phaseNumber, undefined, bandLevels),
          skillSpec(profile, 'handstand', hsRung, 'B1', 'B', 3, weekInPhase, waveStage, phaseNumber, undefined, bandLevels),
          buildIsoWaveSpec('B2', 'B', 'press_seated_compression', 3, 16, waveStage),
          cPppu('C1'),
        ],
      };
    }
    if (slotType === 'ba_a') {
      return {
        title: 'Bent-Arm A · Muscle-Up Primary',
        subtitle: 'Strict MU skill + explosive pull & weighted C2B/dip',
        focusSkills: ['muscle_up', 'hspu'],
        specs: [
          skillSpec(profile, 'muscle_up', muRung, 'A1', 'A', 4, weekInPhase, waveStage, phaseNumber, hipMob, bandLevels),
          hspuPikeTransferSpec('A2', 'A', 3),
          buildDynamicWaveSpec('B1', 'B', 'mu_explosive_pullup', 3, 4, waveStage, {
            tempoBase: 'Explosive Sternum Pull',
            tempoVol: 'Explosive · Tight Rest',
            tempoPeak: 'Explosive · Peak Height',
          }),
          buildDynamicWaveSpec('B2', 'B', 'mu_straight_bar_dip', 3, 6, waveStage),
          cWeightedPullup('C1', true),
        ],
      };
    }
    const muNegEcc = calculatePrilepin(
      getCalibratedMaxReps(profile, 'muscle_up', baBMuRung),
      false,
      'eccentric'
    );
    return {
      title: 'Bent-Arm B · Transition & Power',
      subtitle: 'Scaled MU progression + rows + weighted pull-up/push',
      focusSkills: ['muscle_up'],
      specs: [
        baBMuId === 'mu_transition_neg'
          ? {
              blockLabel: 'A1',
              pairGroup: 'A' as const,
              exerciseId: baBMuId,
              baseSets: clamp(muNegEcc.sets, 2, 3),
              isIsometric: false,
              targetReps: clamp(muNegEcc.perSetTarget, 2, 3),
              tempoOrHold:
                waveStage === 'deload'
                  ? 'Tempo 3-0-1 · Crisp Neg'
                  : `Tempo ${pressNegLowerSec}-0-1 (Cluster Neg)`,
              intensity: waveIntensityLabel(waveStage),
              restCue: muNegEcc.restCue,
              skillId: 'muscle_up' as const,
              rung: baBMuRung,
            }
          : skillSpec(profile, 'muscle_up', baBMuRung, 'A1', 'A', 4, weekInPhase, waveStage, phaseNumber, undefined, bandLevels),
        buildDynamicWaveSpec('A2', 'A', 'ring_dip', 3, 6, waveStage),
        buildDynamicWaveSpec('B1', 'B', 'fl_row_adv_tuck', 3, 6, waveStage),
        buildDynamicWaveSpec('B2', 'B', 'landmine_or_incline_press', 3, 7, waveStage),
        cWeightedPullup('C1', true),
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
      ],
    };
  }
  if (slotType === 'sa_b') {
    const rtoId = !profile.equipmentAvailable.includes('rings')
      ? press.companionId === 'press_seated_compression'
        ? 'bar_hang_hollow'
        : 'press_seated_compression'
      : 'ring_support_rto';
    return {
      title: 'Straight-Arm B · Press Band & Planche',
      subtitle: 'Band liftoff specificity + Planche lean/tuck + compression support',
      focusSkills: ['press_hs', 'planche'],
      specs: [
        pressBandSpec('A1', 'A', 4),
        pressCompanionSpec('A2', 'A', 3),
        skillSpec(profile, 'planche', plRung, 'B1', 'B', 3, weekInPhase, waveStage, phaseNumber, hamMob, bandLevels),
        buildIsoWaveSpec('B2', 'B', rtoId, 3, 18, waveStage),
        cPppu('C1'),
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
        skillSpec(profile, 'hspu', hspuRung, 'B1', 'B', 3, weekInPhase, waveStage, phaseNumber, undefined, bandLevels),
        skillSpec(profile, 'handstand', hsRung, 'B2', 'B', 3, weekInPhase, waveStage, phaseNumber, undefined, bandLevels),
        cWeightedDip('C1'),
      ],
    };
  }
  return {
    title: 'Bent-Arm B · HSPU Volume & MU',
    subtitle: 'Volume HSPU rung + MU skill + weighted decline & pull-up',
    focusSkills: ['hspu', 'muscle_up'],
    specs: [
      skillSpec(profile, 'hspu', Math.max(0, hspuRung - 1), 'A1', 'A', 4, weekInPhase, waveStage, phaseNumber, hipMob, bandLevels),
      skillSpec(profile, 'muscle_up', muRung, 'A2', 'A', 3, weekInPhase, waveStage, phaseNumber, undefined, bandLevels),
      buildDynamicWaveSpec('B1', 'B', 'landmine_or_incline_press', 3, 7, waveStage),
      buildDynamicWaveSpec('B2', 'B', 'fl_row_tuck', 3, 7, waveStage),
      cWeightedDeclinePushup('C1'),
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
  weekInPhase: number,
  bandLevels?: Partial<Record<SkillId, BandLevel>>,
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

  const isDeload = waveStage === 'deload';
  const bandSkillId: SkillId | undefined =
    exerciseId === 'fl_band_full'
      ? 'front_lever'
      : exerciseId === 'press_band_straddle_liftoff'
        ? 'press_hs'
        : exerciseId === 'hspu_banded'
          ? 'hspu'
          : def?.skillId;
  const needsBand =
    exerciseId === 'fl_band_full' ||
    exerciseId === 'press_band_straddle_liftoff' ||
    exerciseId === 'hspu_banded';
  const resolvedBand =
    needsBand && bandSkillId
      ? bandForPhase(bandSkillId, phaseNumber, weekInPhase, profile, bandLevels)
      : undefined;

  // OG2 cluster negative dosing on bottleneck eccentric movements
  if (NEGATIVE_EXERCISE_IDS.has(exerciseId)) {
    const skillForNeg = def?.skillId ?? 'press_hs';
    const rungForNeg = def?.rung ?? 2;
    const ecc = calculatePrilepin(
      getCalibratedMaxReps(profile, skillForNeg, rungForNeg),
      false,
      'eccentric'
    );
    const lowerSec =
      waveStage === 'accumulation'
        ? 4
        : waveStage === 'volume'
          ? 5
          : waveStage === 'peak'
            ? 6
            : 3;
    return {
      blockLabel,
      pairGroup,
      exerciseId,
      baseSets: clamp(ecc.sets, 2, 3),
      isIsometric: false,
      targetReps: clamp(ecc.perSetTarget, 2, 3),
      tempoOrHold: isDeload
        ? 'Tempo 3-0-X · Crisp Neg'
        : `Tempo ${lowerSec}-0-X (Cluster Neg)`,
      intensity: waveIntensityLabel(waveStage, resolvedBand),
      restCue: ecc.restCue,
      bandAssistance: resolvedBand,
      role,
      skillId: def?.skillId,
      rung: def?.rung,
      ...extra,
    };
  }

  // Isometric ladder skills (e.g. press_wall_tiptoe_float, pl_planche_lean, press_seated_compression, fl_scap_depress_hang)
  // dose strictly off calibrated max hold + tendon ramp so bottlenecks never exceed max hold!
  if (isIso && def?.skillId && def.rung !== undefined) {
    return skillSpec(
      profile,
      def.skillId,
      def.rung,
      blockLabel,
      pairGroup,
      baseSets,
      weekInPhase,
      waveStage,
      phaseNumber,
      {
        role,
        ...(resolvedBand ? { bandAssistance: resolvedBand } : {}),
        ...extra,
      },
      bandLevels
    );
  }

  const isWallPartial = exerciseId === 'hspu_wall_partial';
  const padText = isWallPartial ? padStackForPhase(phaseNumber, weekInPhase) : undefined;
  const baseLeanCm =
    exerciseId === 'pl_planche_lean' ? profile.evaluations.planche?.plancheLeanCm : undefined;

  const opts = {
    tempoBase:
      exerciseId === 'pl_planche_lean'
        ? `Lean ${leanCmForPhase(phaseNumber, 1, baseLeanCm)}`
        : isWallPartial
          ? `2s Dead-Stop · ${padText}`
          : cfg?.tempoBase,
    tempoVol:
      exerciseId === 'pl_planche_lean'
        ? `Lean ${leanCmForPhase(phaseNumber, 2, baseLeanCm)}`
        : isWallPartial
          ? `2.5s Dead-Stop · ${padText}`
          : cfg?.tempoVol,
    tempoPeak:
      exerciseId === 'pl_planche_lean'
        ? `Lean ${leanCmForPhase(phaseNumber, 3, baseLeanCm)}`
        : isWallPartial
          ? `3s Dead-Stop · ${padText}`
          : cfg?.tempoPeak,
    bandAssistance: resolvedBand,
    intensityPrefix: resolvedBand,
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
  weekInPhase: number,
  waveStage: WaveStage,
  bandLevels?: Partial<Record<SkillId, BandLevel>>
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
      setSpec(
        'A2',
        buildBottleneckSpec(
          'A2',
          'A',
          a2Alt,
          specs[a2Idx].baseSets,
          waveStage,
          profile,
          EXERCISE_DB[a2Alt]?.defaultRole ?? 'Support Pattern',
          phaseNumber,
          weekInPhase,
          bandLevels
        )
      );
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
        weekInPhase,
        bandLevels,
        {
          restMobilityExerciseId: rewire.restMobilityId,
          restMobilityNote: rewire.restMobilityNote,
        }
      )
    );

    // Rewire Block C (C1), resolving B2 collision (e.g. mu_straight_bar_dip)
    const c1Id = rewire.blockCExerciseId;
    if (b2Idx >= 0 && specs[b2Idx].exerciseId === c1Id) {
      const b2Alt = 'fl_row_tuck';
      setSpec(
        'B2',
        buildBottleneckSpec(
          'B2',
          'B',
          b2Alt,
          specs[b2Idx].baseSets,
          waveStage,
          profile,
          EXERCISE_DB[b2Alt]?.defaultRole ?? 'Balanced Support Pull',
          phaseNumber,
          weekInPhase,
          bandLevels
        )
      );
    }
    const c1Sets = c1Idx >= 0 ? specs[c1Idx].baseSets : 3;
    setSpec(
      'C1',
      buildBottleneckSpec(
        'C1',
        'C',
        c1Id,
        c1Sets,
        waveStage,
        profile,
        rewire.blockCRole,
        phaseNumber,
        weekInPhase,
        bandLevels
      )
    );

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

function buildRestDayPlan(dayIndex: DayIndex, closedLegMode = true): WorkoutDayPlan {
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
        closedLegMode ? 'ph_lat_stretch' : 'mob_pancake_stretch',
        '2 × 45s',
        closedLegMode ? 'Easy Overhead Exhale' : 'Forward Sternum Hinge',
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

function resolveCoachPlanForSkill(
  profile: AthleteProfile,
  skillId: SkillId,
  options?: CompileProgramOptions
): CoachPlan | undefined {
  if (options?.coachPlans?.[skillId]) {
    return options.coachPlans[skillId];
  }
  if (!options?.skillStrength?.[skillId]) {
    return undefined;
  }
  const minimalState = {
    profile,
    microStepIndex: options.microStepIndex,
    bandLevels: options.bandLevels,
    skillStrength: options.skillStrength,
  } as PersistedState;
  return deriveCoachPlan(minimalState, skillId);
}

function applyCoachBridgeAdaptation(
  raw: {
    title: string;
    subtitle: string;
    sessionIntent: string;
    focusSkills: SkillId[];
    specs: RawPrescriptionSpec[];
  },
  profile: AthleteProfile,
  slotType: 'sa_a' | 'ba_a' | 'sa_b' | 'ba_b',
  phaseNumber: number,
  weekInPhase: number,
  waveStage: WaveStage,
  weekNumber: number,
  exerciseOverrides?: Record<string, string>,
  options?: CompileProgramOptions
): {
  title: string;
  subtitle: string;
  sessionIntent: string;
  focusSkills: SkillId[];
  specs: RawPrescriptionSpec[];
} {
  const goal = profile.primaryGoal;
  const coachPlan = resolveCoachPlanForSkill(profile, goal, options);
  if (!coachPlan || coachPlan.mode !== 'bridge') {
    return raw;
  }

  const isGoalSa = goal === 'press_hs' || goal === 'front_lever' || goal === 'planche';
  const isPrimaryDay = isGoalSa ? slotType === 'sa_a' : slotType === 'ba_a';
  const isSecondaryGoalDay = isGoalSa ? slotType === 'sa_b' : slotType === 'ba_b';
  if (!isPrimaryDay && !isSecondaryGoalDay) {
    return raw;
  }

  const activeBn = getActiveBottleneck(profile, goal);
  const rewire = getBottleneckRewire(goal, activeBn);
  const pools = BRIDGE_PREREQ_POOL[goal];
  const isCervicalSafe = profile.intensityMode === 'cervical_safe';
  const available = new Set<EquipmentTag>([...profile.equipmentAvailable, 'none', 'floor']);
  const specs = raw.specs.map((s) => ({ ...s }));
  const goalName = SKILL_LADDERS[goal]?.shortName ?? goal;

  const isOverridden = (blockLabel: string) => {
    const id = `w${weekNumber}_${slotType}_${blockLabel}`;
    const slotKey = `${slotType}_${blockLabel}`;
    const cand = exerciseOverrides?.[id] ?? options?.slotOverrides?.[slotKey];
    return Boolean(cand && EXERCISE_DB[cand]);
  };

  const canUseBridgeEx = (
    id: string,
    allowWeighted: boolean,
    used: Set<string>
  ): boolean => {
    const def = EXERCISE_DB[id];
    if (!def || used.has(id)) return false;
    if (!allowWeighted && WEIGHTED_BLOCK_C_IDS.has(id)) return false;
    if (!isExerciseEquipmentAvailable(id, available)) return false;
    if (isCervicalSafe && CERVICAL_SAFE_MAP[id]) return false;
    if (def.skillId && getSkillRole(profile, def.skillId) === 'off') return false;
    return true;
  };

  const byLabel = (label: string) => specs.findIndex((s) => s.blockLabel === label);
  const b1Idx = byLabel('B1');
  const b2Idx = byLabel('B2');
  const c1Idx = byLabel('C1');

  const usedIds = new Set(specs.map((s) => s.exerciseId));

  // Steer B1 toward active limiting prerequisite when not overridden
  if (b1Idx >= 0 && !isOverridden('B1')) {
    const currentB1 = specs[b1Idx].exerciseId;
    usedIds.delete(currentB1);
    const preferredB1 =
      canUseBridgeEx(rewire.blockBExerciseId, false, usedIds)
        ? rewire.blockBExerciseId
        : canUseBridgeEx(currentB1, false, usedIds)
          ? currentB1
          : pools.bPool.find((id) => canUseBridgeEx(id, false, usedIds));
    if (preferredB1) {
      if (preferredB1 !== currentB1) {
        specs[b1Idx] = buildBottleneckSpec(
          'B1',
          'B',
          preferredB1,
          specs[b1Idx].baseSets,
          waveStage,
          profile,
          `Bridge · ${rewire.blockBRole}`,
          phaseNumber,
          weekInPhase,
          options?.bandLevels,
          {
            restMobilityExerciseId: rewire.restMobilityId,
            restMobilityNote: rewire.restMobilityNote,
          }
        );
      } else {
        specs[b1Idx] = {
          ...specs[b1Idx],
          role: `Bridge · ${specs[b1Idx].role ?? rewire.blockBRole}`,
        };
      }
      usedIds.add(preferredB1);
    } else {
      usedIds.add(currentB1);
    }
  }

  // On primary day, also steer B2 toward limiting prerequisite builder
  if (isPrimaryDay && b2Idx >= 0 && !isOverridden('B2')) {
    const currentB2 = specs[b2Idx].exerciseId;
    usedIds.delete(currentB2);
    const prereqB2 = pools.bPool.find((id) => canUseBridgeEx(id, false, usedIds));
    if (prereqB2) {
      specs[b2Idx] = buildBottleneckSpec(
        'B2',
        'B',
        prereqB2,
        specs[b2Idx].baseSets,
        waveStage,
        profile,
        `Bridge · ${EXERCISE_DB[prereqB2]?.defaultRole ?? 'Prerequisite Builder'}`,
        phaseNumber,
        weekInPhase,
        options?.bandLevels
      );
      usedIds.add(prereqB2);
    } else {
      usedIds.add(currentB2);
    }
  }

  // Steer C1 toward limiting prerequisite support when not overridden
  if (c1Idx >= 0 && !isOverridden('C1')) {
    const currentC1 = specs[c1Idx].exerciseId;
    usedIds.delete(currentC1);
    const preferredC1 =
      canUseBridgeEx(rewire.blockCExerciseId, true, usedIds)
        ? rewire.blockCExerciseId
        : pools.cPool.find((id) => canUseBridgeEx(id, true, usedIds));
    if (preferredC1) {
      if (preferredC1 !== currentC1) {
        specs[c1Idx] = buildBottleneckSpec(
          'C1',
          'C',
          preferredC1,
          specs[c1Idx].baseSets,
          waveStage,
          profile,
          `Bridge · ${rewire.blockCRole}`,
          phaseNumber,
          weekInPhase,
          options?.bandLevels
        );
      } else {
        specs[c1Idx] = {
          ...specs[c1Idx],
          role: `Bridge · ${specs[c1Idx].role ?? rewire.blockCRole}`,
        };
      }
      usedIds.add(preferredC1);
    } else {
      usedIds.add(currentC1);
    }
  }

  return {
    ...raw,
    specs,
    sessionIntent: `Bridge mode — ${goalName} prerequisites: ${raw.sessionIntent}`,
  };
}

function buildStaticComboForSkill(
  skillId: SkillId,
  waveStage: WaveStage,
  maxHoldSec: number | undefined,
  closedLegMode: boolean
): {
  sets: number;
  setsReps: string;
  tempoOrHold: string;
  restCue: string;
  comboBreakdown: string[];
} | null {
  if (waveStage !== 'volume' && waveStage !== 'peak') return null;
  if (skillId === 'planche') {
    if (maxHoldSec !== undefined && maxHoldSec <= 3) {
      return {
        sets: 3,
        setsReps: '3 × Combo · 2+4s',
        tempoOrHold: 'Dropset · 0° Lock',
        restCue: 'Rest 3–4m',
        comboBreakdown: [
          'Tuck Press Negative × 2 (3s controlled lower)',
          'Hold Tuck Planche 4s immediately (0° arms, full dome)',
        ],
      };
    }
    return {
      sets: 3,
      setsReps: '3 × Combo · 3s→4s→6s',
      tempoOrHold: 'Dropset · 0° Lock',
      restCue: 'Rest 3–4m',
      comboBreakdown: [
        '1-Leg Planche Hold 3s (neutral parallettes, square hips)',
        'Drop directly to Tuck Planche Hold 4s (no break)',
        'Finish with Measured Planche Lean 6s (full dome PPT)',
      ],
    };
  }
  if (skillId === 'front_lever') {
    if (waveStage === 'peak') {
      return {
        sets: 3,
        setsReps: '3 × Combo · 3s→4s→6s',
        tempoOrHold: 'Dropset · 0° Lock',
        restCue: 'Rest 3–4m',
        comboBreakdown: [
          'One-Leg Front Lever Hold 3s (0° locked arms)',
          'Pull knees to Adv. Tuck Hold 4s (no break)',
          'Finish with Banded Full FL Hold 6s (flat PPT line)',
        ],
      };
    }
    return {
      sets: 3,
      setsReps: '3 × Combo · 2+5s',
      tempoOrHold: 'Combo · 0° Lock',
      restCue: 'Rest 3–4m',
      comboBreakdown: [
        'FL Pull to Horizontal × 2 (slow eccentric, 0° elbows)',
        'Hold Adv. Tuck Front Lever 5s immediately (depressed lats)',
      ],
    };
  }
  if (skillId === 'press_hs') {
    const negLabel = closedLegMode ? 'Wall Pike/Tuck Negative' : 'Wall Straddle Negative';
    return {
      sets: 3,
      setsReps: '3 × Combo · 2+5s',
      tempoOrHold: 'Neg→Float · 0° Lock',
      restCue: 'Rest 3–4m',
      comboBreakdown: [
        `Slow 5s ${negLabel} × 2 (silent landing, 0° arms)`,
        'Hold 5s Wall Tiptoe Float immediately (hips over wrists)',
      ],
    };
  }
  return null;
}

function resolveModeMicroStepLabel(
  exerciseId: string,
  skillId: SkillId | undefined,
  rung: number | undefined,
  closedLegMode: boolean,
  microStepIndex?: Partial<Record<string, number>>
): string | undefined {
  if (skillId !== undefined && rung !== undefined) {
    const steps = getLadderRungForMode(
      skillId,
      clamp(Math.round(rung), 0, 7),
      closedLegMode
    )?.microSteps;
    if (steps && steps.length > 0) {
      const rawIdx =
        microStepIndex?.[formatMicroStepKey(skillId, rung)] ?? 0;
      const idx = clamp(Number.isFinite(rawIdx) ? Math.round(rawIdx) : 0, 0, steps.length - 1);
      return `Step ${idx + 1}/${steps.length} · ${steps[idx]}`;
    }
  }
  const defSteps = EXERCISE_DB[exerciseId]?.microSteps;
  if (defSteps && defSteps.length > 0) {
    return `Step 1/${defSteps.length} · ${defSteps[0]}`;
  }
  return undefined;
}

function applyClosedLegAndStaticsIntelligence(
  dayPlan: WorkoutDayPlan,
  profile: AthleteProfile,
  waveStage: WaveStage,
  slotType: DaySlotType,
  overriddenSlots: Set<string>,
  options?: CompileProgramOptions
): WorkoutDayPlan {
  const closedLegMode = profile.closedLegMode !== false;
  const available = new Set<EquipmentTag>(profile.equipmentAvailable);
  const supinatedUnlocked = isSupinatedTorqueUnlocked(
    profile.evaluations,
    options?.readiness
  );
  const comboInjectedSkills = new Set<SkillId>();

  const nextPrescriptions = dayPlan.prescriptions.map((orig) => {
    let rx: ExercisePrescription = { ...orig };
    const isOverridden = overriddenSlots.has(rx.blockLabel);

    const preserveW4Trigger = (nextTrigger: string): string => {
      if (nextTrigger.includes('W4 Peak Test')) return nextTrigger;
      if (rx.progressionTrigger.startsWith('W4 Peak Test')) {
        return rx.progressionTrigger;
      }
      const idx = rx.progressionTrigger.indexOf(' · W4 Peak Test');
      return idx >= 0 ? `${nextTrigger}${rx.progressionTrigger.slice(idx)}` : nextTrigger;
    };
    const preserveW4Unlock = (nextUnlock: string): string => {
      if (nextUnlock.includes('W4 max')) return nextUnlock;
      if (rx.unlockRule.includes('W4 max')) {
        return rx.unlockRule;
      }
      const idx = rx.unlockRule.indexOf(' · W4 max');
      return idx >= 0 ? `${nextUnlock}${rx.unlockRule.slice(idx)}` : nextUnlock;
    };

    // A) Tendon Readiness Gate for high-torque supinated / Hefesto work
    if (rx.exerciseId === 'bl_hefesto_neg' && !supinatedUnlocked && !isOverridden) {
      const preferredBlId = isExerciseEquipmentAvailable('bl_full', available)
        ? 'bl_full'
        : 'bl_half_lay';
      const safeBlId = applyEquipmentFallback(preferredBlId, profile.equipmentAvailable);
      const safeDef = EXERCISE_DB[safeBlId];
      if (safeDef) {
        rx = {
          ...rx,
          exerciseId: safeBlId,
          name: resolveExerciseName(safeBlId),
          isIsometric: safeDef.isIsometric,
          keyCue: resolveKeyCue(safeBlId),
          progressionTrigger: preserveW4Trigger(resolveProgressionTrigger(safeBlId)),
          role: `Tendon Gate · ${safeDef.defaultRole}`,
          stopRule: safeDef.stopRule,
          unlockRule: preserveW4Unlock(safeDef.unlockRule),
          microStepLabel: resolveModeMicroStepLabel(
            safeBlId,
            rx.skillId,
            rx.rung,
            closedLegMode,
            options?.microStepIndex
          ),
        };
      }
    }

    // B) Closed-Leg / Anti-Straddle routing (when closedLegMode is ON)
    if (closedLegMode) {
      const rawMappedId = resolveClosedLegExerciseId(rx.exerciseId, true);
      const mappedId = applyEquipmentFallback(rawMappedId, profile.equipmentAvailable);
      if (mappedId !== rx.exerciseId && EXERCISE_DB[mappedId]) {
        const def = EXERCISE_DB[mappedId];
        rx = {
          ...rx,
          exerciseId: mappedId,
          name: resolveExerciseName(mappedId),
          isIsometric: def.isIsometric,
          keyCue: resolveKeyCue(mappedId),
          progressionTrigger: preserveW4Trigger(resolveProgressionTrigger(mappedId)),
          role: def.defaultRole,
          stopRule: def.stopRule,
          unlockRule: preserveW4Unlock(def.unlockRule),
          bandAssistance: def.bandHint ? rx.bandAssistance ?? def.bandHint : rx.bandAssistance,
          microStepLabel: resolveModeMicroStepLabel(
            mappedId,
            rx.skillId ?? def.skillId,
            rx.rung ?? def.rung,
            true,
            options?.microStepIndex
          ),
        };
      } else if (rx.skillId === 'press_hs' || rx.skillId === 'front_lever' || rx.skillId === 'back_lever' || rx.skillId === 'planche') {
        rx.microStepLabel = resolveModeMicroStepLabel(
          rx.exerciseId,
          rx.skillId,
          rx.rung,
          true,
          options?.microStepIndex
        );
      }

      if (rx.restMobilityExerciseId) {
        const rawMob = resolveClosedLegExerciseId(rx.restMobilityExerciseId, true);
        const mappedMob = applyEquipmentFallback(rawMob, profile.equipmentAvailable);
        if (mappedMob !== rx.restMobilityExerciseId) {
          rx.restMobilityExerciseId = mappedMob;
          rx.restMobilityNote = 'Seated Pike Compression — 15–20s lift during rest';
        }
      }
    }

    // C) Hybrid Grip defaults (Planche: neutral parallettes, FL: pronated / slight false grip)
    const effectiveDef = EXERCISE_DB[rx.exerciseId];
    const effectiveSkill = rx.skillId ?? effectiveDef?.skillId;
    if (effectiveSkill === 'planche' || rx.exerciseId.startsWith('pl_')) {
      rx.gripCue = 'Neutral parallettes';
    } else if (effectiveSkill === 'front_lever' || rx.exerciseId.startsWith('fl_')) {
      rx.gripCue = 'Pronated / slight false grip';
    }

    // D) W2–W3 Iliesse/Onizuka Mechanical Dropsets & Dynamic-to-Static Combos
    if (
      (waveStage === 'volume' || waveStage === 'peak') &&
      (slotType === 'sa_a' || slotType === 'sa_b') &&
      (rx.blockLabel === 'A1' || rx.blockLabel === 'A2' || rx.blockLabel === 'B1' || rx.blockLabel === 'B2') &&
      !isOverridden &&
      effectiveSkill &&
      (effectiveSkill === 'planche' || effectiveSkill === 'front_lever' || effectiveSkill === 'press_hs') &&
      !comboInjectedSkills.has(effectiveSkill)
    ) {
      const ev = profile.evaluations[effectiveSkill];
      const maxHoldSec = ev?.maxHoldSec;
      const strength = options?.skillStrength?.[effectiveSkill];
      const coachPlan =
        options?.coachPlans?.[effectiveSkill] ??
        deriveCoachPlan(
          {
            schemaVersion: SCHEMA_VERSION,
            profile,
            currentWeek: 1,
            activeTab: 'today',
            workoutLogs: {},
            gtgItems: [],
            gtgLogs: {},
            footballTemplateId: 'football_a',
            lastOpenedDateKey: getLocalDateKey(),
            bandLevels: options?.bandLevels,
            microStepIndex: options?.microStepIndex,
            skillStrength: options?.skillStrength,
            updatedAt: profile.updatedAt,
          },
          effectiveSkill
        );
      const isFlatSoftScore = Boolean(
        strength &&
          strength.recentSignals.length >= 2 &&
          strength.recentSignals.slice(-2).every((sig) => sig.delta <= 0)
      );
      const shouldCombo =
        (maxHoldSec !== undefined && maxHoldSec < 6) ||
        coachPlan.mode === 'bridge' ||
        isFlatSoftScore;

      if (shouldCombo) {
        const combo = buildStaticComboForSkill(
          effectiveSkill,
          waveStage,
          maxHoldSec,
          closedLegMode
        );
        if (combo) {
          rx = {
            ...rx,
            sets: combo.sets,
            setsReps: combo.setsReps,
            tempoOrHold: combo.tempoOrHold,
            restCue: combo.restCue,
            comboBreakdown: combo.comboBreakdown,
          };
          comboInjectedSkills.add(effectiveSkill);
        }
      }
    }

    return rx;
  });

  // Clean any straddle references in warmup/cooldown when closedLegMode is ON
  const cleanSection = (items?: ExercisePrescription[]): ExercisePrescription[] | undefined => {
    if (!items || !closedLegMode) return items;
    return items.map((item) => {
      const mapped = resolveClosedLegExerciseId(item.exerciseId, true);
      const mappedMob = item.restMobilityExerciseId
        ? resolveClosedLegExerciseId(item.restMobilityExerciseId, true)
        : undefined;
      if (mapped === item.exerciseId && mappedMob === item.restMobilityExerciseId) {
        return item;
      }
      const def = EXERCISE_DB[mapped];
      return {
        ...item,
        exerciseId: mapped,
        name: resolveExerciseName(mapped),
        keyCue: def ? resolveKeyCue(mapped) : item.keyCue,
        restMobilityExerciseId: mappedMob,
        restMobilityNote:
          mappedMob && mappedMob !== item.restMobilityExerciseId
            ? 'Seated Pike Compression — 15–20s lift during rest'
            : item.restMobilityNote,
      };
    });
  };

  return {
    ...dayPlan,
    warmup: cleanSection(dayPlan.warmup),
    prescriptions: nextPrescriptions,
    cooldown: cleanSection(dayPlan.cooldown),
  };
}

/**
 * Compiles a single WorkoutDayPlan along with any deterministic session-coherence
 * autoAdjustments (duplicate resolution / superset pair balancing).
 */
export function compileSingleDayWithMeta(
  profile: AthleteProfile,
  weekNumber: number,
  dayIndex: DayIndex,
  dayScheduleOverride?: Partial<Record<DayIndex, DaySlotType>>,
  exerciseOverrides?: Record<string, string>,
  options?: CompileProgramOptions
): CompiledDayWithMeta {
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
    return {
      dayPlan: getFootballDayPlan(slotType, dayIndex),
      autoAdjustments: [],
    };
  }

  if (slotType === 'rest') {
    return {
      dayPlan: buildRestDayPlan(dayIndex, profile.closedLegMode !== false),
      autoAdjustments: [],
    };
  }

  const baseRaw = buildGymDaySpecs(
    profile,
    slotType,
    phaseNumber,
    weekInPhase,
    waveStage,
    options?.bandLevels
  );

  const bottleneckRaw = applyBottleneckRewire(
    baseRaw,
    profile,
    slotType,
    phaseNumber,
    weekInPhase,
    waveStage,
    options?.bandLevels
  );

  const raw = applyCoachBridgeAdaptation(
    bottleneckRaw,
    profile,
    slotType,
    phaseNumber,
    weekInPhase,
    waveStage,
    safeWeek,
    exerciseOverrides,
    options
  );

  const overriddenSlots = new Set<string>();
  const prescriptions = raw.specs.map((spec) => {
    const finalized = finalizePrescription(
      spec,
      safeWeek,
      slotType,
      profile,
      waveStage,
      exerciseOverrides,
      options?.slotOverrides,
      options?.microStepIndex,
      options?.bandLevels
    );
    if (finalized.wasManuallyOverridden) {
      overriddenSlots.add(spec.blockLabel);
    }
    return finalized.prescription;
  });

  const isSa = slotType === 'sa_a' || slotType === 'sa_b';
  const draftDayPlan: WorkoutDayPlan = {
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
      profile.equipmentAvailable,
      profile.primaryGoal,
      isSa,
      isDeload
    ),
    prescriptions,
    cooldown: hydrateDefaultPrescriptions(
      PM_PHYSIO_CHECKLIST,
      `w${safeWeek}_${slotType}_ph`
    ),
    notes: isDeload
      ? 'Automatic W4 Neural Deload: ~40% fewer working sets, crisp form, Peak Test & gate check.'
      : 'Paired sets A1/A2, B1/B2 · 90s alt | C1 · Rest 2m — 3+ min local recovery per pattern.',
  };

  const enhancedDayPlan = applyClosedLegAndStaticsIntelligence(
    draftDayPlan,
    profile,
    waveStage,
    slotType,
    overriddenSlots,
    options
  );

  return ensureSessionCoherence(enhancedDayPlan, {
    profile,
    waveStage,
    phaseNumber,
    weekInPhase,
    slotType,
    overriddenSlots,
    bandLevels: options?.bandLevels,
    microStepIndex: options?.microStepIndex,
    skillStrength: options?.skillStrength,
    coachPlans: options?.coachPlans,
    readiness: options?.readiness,
  });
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
  return compileSingleDayWithMeta(
    profile,
    weekNumber,
    dayIndex,
    dayScheduleOverride,
    exerciseOverrides,
    options
  ).dayPlan;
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
