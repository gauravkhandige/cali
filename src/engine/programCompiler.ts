import {
  DEFAULT_DAY_SCHEDULE,
  FOOTBALL_TEMPLATES,
  PM_PHYSIO_CHECKLIST,
  WARMUP_PRIME,
} from '../data/defaults';
import { EXERCISE_DB } from '../data/exerciseDb';
import { SKILL_LADDERS, getLadderRung } from '../data/skillLadders';
import {
  SCHEMA_VERSION,
  type AthleteProfile,
  type CompiledProgram,
  type DayIndex,
  type DaySlotType,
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

const ALL_DAY_INDICES: DayIndex[] = [0, 1, 2, 3, 4, 5, 6];

type WaveStage = 'accumulation' | 'volume' | 'peak' | 'deload';

const WAVE_TITLES: Record<WaveStage, string> = {
  accumulation: 'W1 · Accumulation Base',
  volume: 'W2 · Volume / Density Step',
  peak: 'W3 · Overreach / Intensity Peak',
  deload: 'W4 · Neural Deload & Gate Test',
};

const FALLBACK_CERVICAL_SWAPS: Record<string, string> = {
  hspu_pike_floor: 'landmine_or_incline_press',
  hspu_pike_elevated: 'db_overhead_press',
  hspu_parallette_box_pike: 'landmine_or_incline_press',
  hspu_wall_eccentric: 'db_overhead_press',
  hspu_wall_partial: 'db_overhead_press',
  hspu_wall_full: 'db_overhead_press',
  hspu_wall_deficit: 'db_overhead_press',
  hspu_freestanding_neg: 'db_overhead_press',
  hspu_freestanding_full: 'db_overhead_press',
  press_wall_tiptoe_float: 'press_seated_compression',
  press_band_straddle_liftoff: 'press_seated_compression',
  press_ctw_straddle_neg: 'press_seated_compression',
  press_box_straddle_press: 'press_seated_compression',
  press_wall_straddle_press: 'press_seated_compression',
  press_floor_straddle_press: 'press_seated_compression',
  press_floor_pike_press: 'mob_pike_compression',
  press_stalder_press: 'press_seated_compression',
  hs_wall_chest: 'bar_hang_hollow',
  hs_wall_heel_pull: 'bar_hang_hollow',
  hs_wall_toe_pull: 'bar_hang_hollow',
  hs_kickup_drill: 'bar_hang_hollow',
  hs_freestanding_hold: 'bar_hang_hollow',
  hs_shape_changes: 'bar_hang_hollow',
  hs_parallettes_hold: 'bar_hang_hollow',
  hs_one_arm_shift: 'bar_hang_hollow',
};

const NECK_ADJACENT_HEAVY_IDS = new Set([
  'hspu_pike_floor',
  'hspu_pike_elevated',
  'hspu_parallette_box_pike',
  'hspu_wall_eccentric',
  'hspu_wall_partial',
  'hspu_wall_full',
  'hspu_wall_deficit',
  'hspu_freestanding_neg',
  'hspu_freestanding_full',
  'press_wall_tiptoe_float',
  'press_band_straddle_liftoff',
  'press_ctw_straddle_neg',
  'press_box_straddle_press',
  'press_wall_straddle_press',
  'press_floor_straddle_press',
  'press_floor_pike_press',
  'press_stalder_press',
  'hs_wall_chest',
  'hs_wall_heel_pull',
  'hs_wall_toe_pull',
  'hs_kickup_drill',
  'hs_freestanding_hold',
  'hs_shape_changes',
  'hs_parallettes_hold',
  'hs_one_arm_shift',
  'db_overhead_press',
  'w_dip',
]);

// Fallback labels/cues for the 8 new elite IDs and core lifts so lookups stay crisp
const FALLBACK_EXERCISE_META: Record<
  string,
  { name: string; keyCue: string; progressionTrigger: string }
> = {
  fl_raise_pull: {
    name: 'Front Lever Pull / Raise',
    keyCue: 'Keep elbows 0° locked and pull lats down through horizontal.',
    progressionTrigger: 'All 4×4 crisp slow lowers → advance tuck/straddle width.',
  },
  fl_ice_cream_maker: {
    name: 'Ice Cream Maker',
    keyCue: 'Pause 1s at horizontal lever with flat back and depressed blades.',
    progressionTrigger: 'All 3×6 clean 1s pauses → open hip angle further.',
  },
  fl_band_full: {
    name: 'Band-Assisted Full Front Lever',
    keyCue: 'Full body straight line, glutes tight, PPT, zero elbow bend.',
    progressionTrigger: 'All 4×10s crisp → drop 1 band thickness.',
  },
  pl_tuck_press: {
    name: 'Lean-to-Tuck Planche Press',
    keyCue: 'Lean 5–10 cm past wrists first, round upper back, float hips gently.',
    progressionTrigger: 'All 4×4 smooth floats → pause 2s at top tuck.',
  },
  pl_zanetti_raise: {
    name: 'Weighted Zanetti / Planche Raise',
    keyCue: 'Arms dead straight; drive anterior delts smoothly to shoulder height.',
    progressionTrigger: 'All 3×10 @ 2s top hold → +1–2 kg dumbbell.',
  },
  press_band_straddle_liftoff: {
    name: 'Band-Assisted Straddle Press Liftoff',
    keyCue: 'Stack shoulders over wrists before toes ever float from floor.',
    progressionTrigger: 'All 4×4 silent liftoffs → drop 1 band thickness.',
  },
  sa_pulldown_straight_arm: {
    name: 'Heavy Straight-Arm Pulldown',
    keyCue: 'Lock elbows straight, hinge 30°, sweep bar tightly into thighs.',
    progressionTrigger: 'All 3×10 clean 1s hip hold → +2.5 kg load.',
  },
  hspu_parallette_box_pike: {
    name: 'Parallette Deficit Box Pike Push-Up',
    keyCue: 'Head travels forward in tripod; 1–2s dead-stop bottom hover.',
    progressionTrigger: 'All 4×6 @ 2s dead-stop → progress to wall HSPU eccentrics.',
  },
  w_pullup: {
    name: 'Weighted Pull-Up',
    keyCue: 'Depress shoulders from dead hang and pull chest-high with zero kip.',
    progressionTrigger: 'All 3×8 clean @ RPE 8 → add +2.5 kg.',
  },
  w_dip: {
    name: 'Weighted Parallel-Bar Dip',
    keyCue: 'Control 90°+ depth with elbows tucked and lock out shoulders low.',
    progressionTrigger: 'All 3×8 clean @ RPE 8 → add +2.5 kg.',
  },
  w_decline_pushup: {
    name: 'Weighted Decline Push-Up',
    keyCue: 'Keep hollow PPT line and pause 1s at bottom before explosive drive.',
    progressionTrigger: 'All 3×10 crisp → add +2.5 kg plate.',
  },
  db_overhead_press: {
    name: 'Dumbbell Overhead Press',
    keyCue: 'Press in scapular plane with ribs stacked and zero lumbar arch.',
    progressionTrigger: 'All 3×10 clean lockout → +1–2 kg per hand.',
  },
  landmine_or_incline_press: {
    name: 'Landmine / Incline Press',
    keyCue: 'Drive straight through upper chest with protraction finish at top.',
    progressionTrigger: 'All 3×10 smooth @ RPE 8 → +2.5 kg.',
  },
  fl_row_tuck: {
    name: 'Tuck Front Lever Row',
    keyCue: 'Keep hips flat at bar height and pull elbows past ribs cleanly.',
    progressionTrigger: 'All 4×8 crisp holds at top → advance to Adv. Tuck row.',
  },
  fl_row_adv_tuck: {
    name: 'Adv. Tuck Front Lever Row',
    keyCue: 'Open back parallel to floor, squeeze lats 1s at top contact.',
    progressionTrigger: 'All 4×6 @ 1s top pause → extend one knee outward.',
  },
  pseudo_planche_pushup: {
    name: 'Pseudo Planche Push-Up',
    keyCue: 'Maintain constant forward lean; pause 2s protracted at top of each rep.',
    progressionTrigger: 'All 3×8 @ 2s top protraction → lean +2–3 cm further.',
  },
  face_pull_band: {
    name: 'Band Face Pull',
    keyCue: 'Pull toward forehead with thumbs back and external rotation finish.',
    progressionTrigger: 'All 3×10–12 paused 2s → step back for extra band tension.',
  },
  ring_or_cable_row: {
    name: 'Ring / Cable Row',
    keyCue: 'Keep hollow body rigid and pull shoulder blades around spine.',
    progressionTrigger: 'All 3×10 @ 2s top hold → elevate feet or add load.',
  },
  bar_hang_hollow: {
    name: 'Active Hollow Bar Hang',
    keyCue: 'Depress scapulae lightly, ribs tucked down, quiet vertical midline.',
    progressionTrigger: 'All 3×35s clean hollow → add light ankle weight.',
  },
  press_seated_compression: {
    name: 'Seated Straddle Compression',
    keyCue: 'Walk palms forward past knees, crush quads tight, lift heels silently.',
    progressionTrigger: '4×20s active lifts → slide palms 2 cm closer to ankles.',
  },
  press_wall_tiptoe_float: {
    name: 'Wall Tiptoe Press Float',
    keyCue: 'Press tall through palms, lean past fingers until toes lighten cleanly.',
    progressionTrigger: '4×12s quiet float → reduce toe contact to single breath.',
  },
  press_ctw_straddle_neg: {
    name: 'CTW Straddle Press Negative',
    keyCue: 'Stack hips over wrists, elbows 0° locked, lower strictly over 5s.',
    progressionTrigger: 'All 4×3 @ 5s lower → progress to box-elevated straddle press.',
  },
  mob_couch_stretch: {
    name: 'PNF Couch Stretch',
    keyCue: 'Squeeze rear glute with PPT before drifting hips forward.',
    progressionTrigger: 'Full vertical torso with zero lower-back arch.',
  },
  mob_pancake_stretch: {
    name: 'Straddle Pancake Stretch',
    keyCue: 'Hinge straight at pelvis leading with sternum, toes pointing up.',
    progressionTrigger: 'Chest past 60° comfortably during rest blocks.',
  },
  mob_pike_compression: {
    name: 'Active Pike Compression',
    keyCue: 'Lock knees solid and lift legs via hip flexors without leaning back.',
    progressionTrigger: '3×20s lifts with palms past mid-shin.',
  },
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
      `Expand crisp static volume and dead-stop control on ${p}${s ? ` while deepening ${s} float specificity` : ''}.`,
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

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function getBaseRung(profile: AthleteProfile, skillId: SkillId): number {
  const raw = profile.evaluations[skillId]?.currentRung ?? 0;
  return clamp(Math.round(raw), 0, 7);
}

function getSkillRole(profile: AthleteProfile, skillId: SkillId): GoalRole {
  if (profile.primaryGoal === skillId) return 'primary';
  if (profile.secondaryGoal === skillId) return 'secondary';
  return profile.goals[skillId]?.role ?? 'off';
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
  const pressBase = getBaseRung(profile, 'press_hs');
  return !profile.benchmarks.canStraddlePressLift || pressBase <= 2;
}

function bandForPhase(phaseNumber: number, weekInPhase: number): string {
  if (phaseNumber <= 2) {
    return weekInPhase === 3 ? 'Med→Light Band' : 'Med Band';
  }
  if (phaseNumber <= 4) {
    return weekInPhase === 3 ? 'Light→Micro Band' : 'Light Band';
  }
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

function getPressExercisePair(
  profile: AthleteProfile,
  phaseNumber: number
): {
  primaryId: string;
  primaryRung: number;
  companionId: string;
  companionRung: number;
} {
  if (needsPressNegatives(profile)) {
    if (phaseNumber <= 2) {
      return {
        primaryId: 'press_ctw_straddle_neg',
        primaryRung: 2,
        companionId: 'press_wall_tiptoe_float',
        companionRung: 1,
      };
    }
    if (phaseNumber <= 4) {
      return {
        primaryId: 'press_box_straddle_press',
        primaryRung: 3,
        companionId: 'press_band_straddle_liftoff',
        companionRung: 2,
      };
    }
    return {
      primaryId: 'press_wall_straddle_press',
      primaryRung: 4,
      companionId: 'press_box_straddle_press',
      companionRung: 3,
    };
  }

  const rung = getPhaseRung(profile, 'press_hs', phaseNumber);
  const companionRung = Math.max(0, rung - 1);
  return {
    primaryId:
      getLadderRung('press_hs', rung)?.exerciseId ?? 'press_wall_straddle_press',
    primaryRung: rung,
    companionId:
      getLadderRung('press_hs', companionRung)?.exerciseId ??
      'press_box_straddle_press',
    companionRung,
  };
}

function resolveExerciseName(exerciseId: string): string {
  return (
    EXERCISE_DB[exerciseId]?.name ??
    FALLBACK_EXERCISE_META[exerciseId]?.name ??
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
    FALLBACK_EXERCISE_META[exerciseId]?.keyCue ??
    EXERCISE_DB[exerciseId]?.defaultCue ??
    'Control full range with stacked posture and 0° wasted motion.'
  );
}

function resolveProgressionTrigger(exerciseId: string, override?: string): string {
  if (override && override.trim().length > 0) return override;
  return (
    EXERCISE_DB[exerciseId]?.progressionTrigger ??
    FALLBACK_EXERCISE_META[exerciseId]?.progressionTrigger ??
    'Hit all prescribed sets/reps cleanly → progress rung or load.'
  );
}

function resolveCervicalSwap(exerciseId: string): string {
  return (
    EXERCISE_DB[exerciseId]?.cervicalSafeSwapId ??
    FALLBACK_CERVICAL_SWAPS[exerciseId] ??
    exerciseId
  );
}

function restCueForBlock(
  blockLabel: string,
  pairGroup: 'A' | 'B' | 'C'
): string {
  const num = blockLabel.endsWith('1') ? '2' : '1';
  if (pairGroup === 'C') {
    return `Pair w/ C${num} · 2m alt`;
  }
  return `Pair w/ ${pairGroup}${num} · 90s alt`;
}

function waveIntensityLabel(
  waveStage: WaveStage,
  prefix?: string
): string {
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
  return items.map((item, idx) => ({
    ...item,
    id: `${prefix}_${idx + 1}`,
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
  restCue?: string;
  bandAssistance?: string;
  restMobilityNote?: string;
  restMobilityExerciseId?: string;
  skillId?: SkillId;
  rung?: number;
}

/**
 * Generates wave-differentiated specs for any skill ladder rung so W1, W2, and W3
 * strictly progress in reps/hold, tempo, or intensity.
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
  const evalData = profile.evaluations[skillId];
  const isIso = rungData?.isIsometric ?? false;
  const exerciseId = rungData?.exerciseId ?? (isIso ? 'fl_tuck' : 'hspu_pike_elevated');
  const isDeload = waveStage === 'deload';

  if (isIso) {
    const estimatedMax =
      evalData && evalData.currentRung === clampedRung && evalData.maxHoldSec
        ? evalData.maxHoldSec
        : Math.max(6, Math.round((rungData?.targetHoldSec ?? 12) * 0.78));
    const prilepin = calculatePrilepin(estimatedMax, true, 'strength');
    const holdDelta =
      waveStage === 'accumulation'
        ? 0
        : waveStage === 'volume'
          ? 2
          : waveStage === 'peak'
            ? 4
            : 0;
    const holdSec = Math.max(4, prilepin.perSetTarget + holdDelta);
    const pctLabel =
      waveStage === 'accumulation'
        ? '65% Max'
        : waveStage === 'volume'
          ? '70% Max'
          : waveStage === 'peak'
            ? '75% Max'
            : '60% Max';
    const tempoOrHold =
      skillId === 'planche'
        ? `0° Lock · Lean ${leanCmForPhase(phaseNumber, weekInPhase)}`
        : skillId === 'front_lever' || skillId === 'back_lever'
          ? waveStage === 'peak'
            ? '0° Lock · Peak PPT Hold'
            : '0° Lock · Depress + PPT'
          : waveStage === 'peak'
            ? 'Quiet Line · Peak Tension'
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

  const baseReps =
    evalData && evalData.currentRung === clampedRung && evalData.maxReps
      ? Math.max(
          1,
          Math.min(
            rungData?.targetReps ?? 6,
            calculatePrilepin(evalData.maxReps, false, 'strength').perSetTarget
          )
        )
      : Math.max(1, (rungData?.targetReps ?? 5) - 1);

  const repDelta =
    waveStage === 'accumulation'
      ? 0
      : waveStage === 'volume'
        ? 1
        : waveStage === 'peak'
          ? 2
          : 0;
  const reps = Math.max(1, baseReps + repDelta);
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
    targetReps: isDeload ? Math.max(1, baseReps) : reps,
    tempoOrHold,
    intensity: waveIntensityLabel(waveStage),
    skillId,
    rung: clampedRung,
    ...extra,
  };
}

function finalizePrescription(
  spec: RawPrescriptionSpec,
  weekNumber: number,
  slotType: DaySlotType,
  intensityMode: IntensityMode,
  waveStage: WaveStage,
  exerciseOverrides?: Record<string, string>
): ExercisePrescription {
  const id = `w${weekNumber}_${slotType}_${spec.blockLabel}`;
  const isDeload = waveStage === 'deload';
  const isNeckAdjacent = NECK_ADJACENT_HEAVY_IDS.has(spec.exerciseId);

  let finalExerciseId = spec.exerciseId;
  let swappedForCervical = false;

  if (intensityMode === 'cervical_safe') {
    const candidate = resolveCervicalSwap(spec.exerciseId);
    if (candidate !== spec.exerciseId) {
      finalExerciseId = candidate;
      swappedForCervical = true;
    }
  }

  const overrideCandidate = exerciseOverrides?.[id];
  if (overrideCandidate && EXERCISE_DB[overrideCandidate]) {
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

  let holdSec = isIsometric ? spec.targetHoldSec ?? 12 : undefined;
  let reps = !isIsometric ? spec.targetReps ?? 8 : undefined;
  if (swappedForCervical && !isIsometric && spec.isIsometric) {
    reps = waveStage === 'volume' ? 9 : waveStage === 'peak' ? 10 : 8;
    holdSec = undefined;
  }
  if (swappedForCervical && finalExerciseId === 'db_overhead_press') {
    reps =
      waveStage === 'volume' ? 9 : waveStage === 'peak' ? 10 : 8;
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

  const setsReps = buildSetsReps(sets, isIsometric, holdSec, reps, spec.suffix);
  const name = resolveExerciseName(finalExerciseId);
  const restCue = spec.restCue ?? restCueForBlock(spec.blockLabel, spec.pairGroup);
  const keyCue = resolveKeyCue(
    finalExerciseId,
    finalExerciseId === spec.exerciseId ? spec.keyCue : undefined
  );
  const progressionTrigger = isDeload
    ? 'Deload check: crisp pain-free form → attempt Phase Gate test.'
    : resolveProgressionTrigger(
        finalExerciseId,
        finalExerciseId === spec.exerciseId ? spec.progressionTrigger : undefined
      );

  return {
    id,
    blockLabel: spec.blockLabel,
    exerciseId: finalExerciseId,
    name,
    sets,
    setsReps,
    tempoOrHold: spec.tempoOrHold,
    intensity: spec.intensity,
    restCue,
    keyCue,
    progressionTrigger,
    isIsometric,
    targetHoldSec: holdSec,
    targetReps: reps,
    pairGroup: spec.pairGroup,
    restMobilityNote: spec.restMobilityNote,
    restMobilityExerciseId: spec.restMobilityExerciseId,
    skillId: spec.skillId,
    rung: spec.rung,
    bandAssistance: spec.bandAssistance,
  };
}

function estimateGymMinutes(
  prescriptions: ExercisePrescription[],
  intensityMode: IntensityMode,
  isDeload: boolean
): number {
  const totalSets = prescriptions.reduce((sum, p) => sum + p.sets, 0);
  const raw = 6 + totalSets * 2.4;
  if (isDeload) {
    return clamp(Math.round(raw), 34, 48);
  }
  if (intensityMode === 'moderate') {
    return clamp(Math.round(raw), 46, 54);
  }
  return clamp(Math.round(raw), 50, 58);
}

function buildDynamicWaveSpec(
  blockLabel: string,
  pairGroup: 'A' | 'B' | 'C',
  exerciseId: string,
  baseSets: number,
  baseReps: number,
  waveStage: WaveStage,
  opts?: {
    tempoBase?: string;
    tempoVol?: string;
    tempoPeak?: string;
    suffix?: string;
    keyCue?: string;
    progressionTrigger?: string;
    bandAssistance?: string;
    restMobilityNote?: string;
    restMobilityExerciseId?: string;
    skillId?: SkillId;
    rung?: number;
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
  opts?: {
    tempoBase?: string;
    tempoVol?: string;
    tempoPeak?: string;
    keyCue?: string;
    progressionTrigger?: string;
    bandAssistance?: string;
    restMobilityNote?: string;
    restMobilityExerciseId?: string;
    skillId?: SkillId;
    rung?: number;
    intensityPrefix?: string;
  }
): RawPrescriptionSpec {
  const holdSec =
    waveStage === 'accumulation'
      ? baseHoldSec
      : waveStage === 'volume'
        ? baseHoldSec + 2
        : waveStage === 'peak'
          ? baseHoldSec + 4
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

function buildGymDaySpecs(
  profile: AthleteProfile,
  slotType: 'sa_a' | 'ba_a' | 'sa_b' | 'ba_b',
  phaseNumber: number,
  weekInPhase: number,
  waveStage: WaveStage
): {
  title: string;
  subtitle: string;
  focusSkills: SkillId[];
  specs: RawPrescriptionSpec[];
} {
  const goal: PrimaryGoalId = profile.primaryGoal;
  const press = getPressExercisePair(profile, phaseNumber);
  const isPressNegPhase = needsPressNegatives(profile) && phaseNumber <= 2;
  const bandStep = bandForPhase(phaseNumber, weekInPhase);

  const hspuRung = getPhaseRung(profile, 'hspu', phaseNumber);
  const flRung = getPhaseRung(profile, 'front_lever', phaseNumber);
  const blRung = getPhaseRung(profile, 'back_lever', phaseNumber);
  const plRung = getPhaseRung(profile, 'planche', phaseNumber);
  const hsRung = getPhaseRung(profile, 'handstand', phaseNumber);
  const muRung = getPhaseRung(profile, 'muscle_up', phaseNumber);

  const pullKg = profile.benchmarks.weightedPullUpKg;
  const dipKg = profile.benchmarks.weightedDipKg;
  const decKg = profile.benchmarks.weightedDeclinePushUpKg;
  const pullSuffix = pullKg ? `(+${pullKg} kg)` : undefined;
  const dipSuffix = dipKg ? `(+${dipKg} kg)` : undefined;
  const decSuffix = decKg ? `(+${decKg} kg)` : undefined;

  // Pillar 1 & 2 helpers
  const pressPrimarySpec = (blockLabel: string, pairGroup: 'A' | 'B', baseSets: number) =>
    isPressNegPhase
      ? buildDynamicWaveSpec(blockLabel, pairGroup, press.primaryId, baseSets, 3, waveStage, {
          tempoBase: 'Tempo 4-1-X (Lower)',
          tempoVol: 'Tempo 5-0-X (Lower)',
          tempoPeak: 'Tempo 6-0-X (Lower)',
          keyCue: 'Stack shoulders past wrists, 0° elbows, straddle low and slow.',
          progressionTrigger: 'All 4×3 @ 5s lower → progress to box straddle press.',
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
    isPressNegPhase
      ? buildIsoWaveSpec(blockLabel, pairGroup, press.companionId, baseSets, 10, waveStage, {
          tempoBase: 'Stacked Float · Tip-Toe',
          tempoVol: 'Stacked Float · Light Toes',
          tempoPeak: 'Stacked Float · Micro Hover',
          keyCue: 'Push floor hard, hips high over wrists until toes feel weightless.',
          progressionTrigger: 'All 4×12s silent float → begin unassisted liftoffs.',
          restMobilityNote: 'Pancake Stretch — 45s chest-forward during rest',
          restMobilityExerciseId: 'mob_pancake_stretch',
          skillId: 'press_hs',
          rung: press.companionRung,
        })
      : skillSpec(profile, 'press_hs', press.companionRung, blockLabel, pairGroup, baseSets, weekInPhase, waveStage, phaseNumber, {
          restMobilityNote: 'Pancake Stretch — 45s chest-forward during rest',
          restMobilityExerciseId: 'mob_pancake_stretch',
        });

  const pressBandSpec = (blockLabel: string, pairGroup: 'A' | 'B' | 'C', baseSets: number) =>
    buildDynamicWaveSpec(blockLabel, pairGroup, 'press_band_straddle_liftoff', baseSets, 4, waveStage, {
      tempoBase: '1s Top Float · Pause',
      tempoVol: '2s Top Float · Control',
      tempoPeak: '2s Hover · Lighter Band',
      bandAssistance: bandStep,
      intensityPrefix: bandStep,
      keyCue: 'Drive hips over wrists smoothly before feet leave the ground.',
      progressionTrigger: 'All 4×5 quiet liftoffs → drop 1 band thickness.',
      restMobilityNote: 'Seated Straddle Compression — 15–20s lift during rest',
      restMobilityExerciseId: 'press_seated_compression',
    });

  const flBandSpec = (blockLabel: string, pairGroup: 'A' | 'B' | 'C', baseSets: number) =>
    buildIsoWaveSpec(blockLabel, pairGroup, 'fl_band_full', baseSets, 8, waveStage, {
      tempoBase: '0° Lock · Full Line',
      tempoVol: '0° Lock · Tight Glutes',
      tempoPeak: '0° Lock · Peak PPT',
      bandAssistance: bandStep,
      intensityPrefix: bandStep,
      keyCue: 'Keep head-to-ankle line flat horizontal; depress blades into back pockets.',
      progressionTrigger: 'All 4×10s clean → drop 1 band thickness.',
    });

  const hspuPikeTransferSpec = (blockLabel: string, pairGroup: 'A' | 'B' | 'C', baseSets: number) =>
    buildDynamicWaveSpec(blockLabel, pairGroup, 'hspu_parallette_box_pike', baseSets, 5, waveStage, {
      tempoBase: '1s Dead-Stop Bottom',
      tempoVol: '1.5s Dead-Stop Bottom',
      tempoPeak: '2s Dead-Stop · Tripod',
      keyCue: 'Shift nose far forward past parallettes; press straight through scapulae.',
      progressionTrigger: 'All 4×6 @ 2s dead-stop → progress to wall HSPU eccentrics.',
      restMobilityNote: 'PNF Couch Stretch — 45s / side',
      restMobilityExerciseId: 'mob_couch_stretch',
    });

  const plancheLeanSpec = (blockLabel: string, pairGroup: 'A' | 'B' | 'C', baseSets: number) =>
    buildIsoWaveSpec(blockLabel, pairGroup, 'pl_planche_lean', baseSets, 18, waveStage, {
      tempoBase: `Lean ${leanCmForPhase(phaseNumber, 1)}`,
      tempoVol: `Lean ${leanCmForPhase(phaseNumber, 2)}`,
      tempoPeak: `Lean ${leanCmForPhase(phaseNumber, 3)}`,
      keyCue: 'Protract hard, squeeze glutes into PPT, elbows 0° locked over fingers.',
      progressionTrigger: 'All 3×22s steady → advance forward lean +2 cm.',
    });

  // Pillar 3: Heavy mechanical tension Block C finishers (strictly 2–3 × 6–10 @ RPE 8–9)
  const blockCSaStandard = (c1: RawPrescriptionSpec, c2: RawPrescriptionSpec) => [c1, c2];

  const cWeightedDip = (label: string, baseSets = 3) =>
    buildDynamicWaveSpec(label, 'C', 'w_dip', baseSets, 6, waveStage, {
      suffix: dipSuffix,
      tempoBase: 'Tempo 3-1-X',
      tempoVol: 'Tempo 3-1-X · Control',
      tempoPeak: 'Tempo 4-1-X · Heavy',
      keyCue: 'Hit 90°+ shoulder depth smoothly and depress into clean lockout.',
      progressionTrigger: 'All 3×8 clean @ RPE 8.5 → add +2.5 kg.',
      restMobilityNote: 'Pike Compression — 20s active lifts',
      restMobilityExerciseId: 'mob_pike_compression',
    });

  const cDbOverhead = (label: string, baseSets = 3) =>
    buildDynamicWaveSpec(label, 'C', 'db_overhead_press', baseSets, 7, waveStage, {
      tempoBase: 'Tempo 3-0-X',
      tempoVol: 'Tempo 3-1-X',
      tempoPeak: 'Tempo 3-1-X · Top Lock',
      keyCue: 'Press strictly in scapular plane; keep lower ribs stacked over hips.',
      progressionTrigger: 'All 3×9 clean → add +1–2 kg per hand.',
    });

  const cWeightedPullup = (label: string, baseSets = 3, explosive = false) =>
    buildDynamicWaveSpec(label, 'C', 'w_pullup', baseSets, 6, waveStage, {
      suffix: pullSuffix,
      tempoBase: explosive ? 'Explosive C2B · 2-1-X' : 'Tempo 3-1-X',
      tempoVol: explosive ? 'High Pull · 2-1-X' : 'Tempo 3-1-X · Control',
      tempoPeak: explosive ? 'Sternum Pull · Peak' : 'Tempo 4-1-X · Heavy',
      keyCue: explosive
        ? 'Drive bar explosively toward lower sternum from full dead-hang.'
        : 'Depress shoulders cleanly at bottom and clear chin without neck crane.',
      progressionTrigger: 'All 3×8 clean @ RPE 8.5 → add +2.5 kg.',
      restMobilityNote: 'PNF Couch Stretch — 45s / side',
      restMobilityExerciseId: 'mob_couch_stretch',
    });

  const cWeightedDeclinePushup = (label: string, baseSets = 3) =>
    buildDynamicWaveSpec(label, 'C', 'w_decline_pushup', baseSets, 8, waveStage, {
      suffix: decSuffix,
      tempoBase: 'Tempo 3-1-X',
      tempoVol: 'Tempo 3-1-X · Hollow',
      tempoPeak: 'Tempo 4-1-X · Protract',
      keyCue: 'Hold hollow PPT line and push into 1s protraction cap at top.',
      progressionTrigger: 'All 3×10 crisp → add +2.5 kg plate.',
    });

  const cSaPulldown = (label: string, baseSets = 3) =>
    buildDynamicWaveSpec(label, 'C', 'sa_pulldown_straight_arm', baseSets, 8, waveStage, {
      tempoBase: '1s Hip Pause · 0° Elbow',
      tempoVol: '1.5s Hip Pause · Heavy',
      tempoPeak: '2s Hip Squeeze · Peak',
      keyCue: 'Hinge 30°, arms dead straight, sweep handle tightly into upper thighs.',
      progressionTrigger: 'All 3×10 crisp pause → add +2.5 kg.',
    });

  const cZanettiRaise = (label: string, baseSets = 3) =>
    buildDynamicWaveSpec(label, 'C', 'pl_zanetti_raise', baseSets, 7, waveStage, {
      tempoBase: '1s Shoulder-Line Hold',
      tempoVol: '1.5s Top Hold · Control',
      tempoPeak: '2s Top Hold · Peak',
      keyCue: 'Elbows locked 0°; drive forward delts smooth to parallel.',
      progressionTrigger: 'All 3×9 clean → add +1–2 kg DB.',
    });

  const cPppu = (label: string, baseSets = 3) =>
    buildDynamicWaveSpec(label, 'C', 'pseudo_planche_pushup', baseSets, 6, waveStage, {
      tempoBase: '2s Top Protract Pause',
      tempoVol: '2s Top · +1 Rep',
      tempoPeak: '2s Top · Lean +2 cm',
      keyCue: `Hold ${leanCmForPhase(phaseNumber, weekInPhase)} lean through the entire press.`,
      progressionTrigger: 'All 3×8 @ 2s top protraction → lean +2–3 cm further.',
      restMobilityNote: 'Pancake Stretch — 45s chest-forward',
      restMobilityExerciseId: 'mob_pancake_stretch',
    });

  const cFacePull = (label: string, baseSets = 3) =>
    buildDynamicWaveSpec(label, 'C', 'face_pull_band', baseSets, 8, waveStage, {
      tempoBase: '2s External-Rot Hold',
      tempoVol: '2s Hold · Step Back',
      tempoPeak: '3s Hold · Peak Tension',
      keyCue: 'Lead thumbs back past ears keeping ribs stacked and neck relaxed.',
      progressionTrigger: 'All 3×10 @ 2s pause → increase band thickness.',
      restMobilityNote: 'PNF Couch Stretch — 45s / side',
      restMobilityExerciseId: 'mob_couch_stretch',
    });

  // Goal-specific workout architecture across ALL 5 Primary Goals
  if (goal === 'front_lever') {
    if (slotType === 'sa_a') {
      return {
        title: 'Straight-Arm A · Front Lever Primary',
        subtitle: 'Prilepin FL static + band-assisted full line + FL raises',
        focusSkills: ['front_lever', 'planche', 'back_lever'],
        specs: [
          skillSpec(profile, 'front_lever', flRung, 'A1', 'A', 4, weekInPhase, waveStage, phaseNumber, {
            restMobilityNote: 'Pancake Stretch — 45s during rest',
            restMobilityExerciseId: 'mob_pancake_stretch',
          }),
          flBandSpec('A2', 'A', 4),
          buildDynamicWaveSpec('B1', 'B', 'fl_raise_pull', 3, 4, waveStage, {
            tempoBase: 'Tempo 3-1-X',
            tempoVol: 'Tempo 4-1-X',
            tempoPeak: 'Tempo 5-1-X · Control',
            skillId: 'front_lever',
          }),
          skillSpec(profile, 'back_lever', blRung, 'B2', 'B', 3, weekInPhase, waveStage, phaseNumber),
          ...blockCSaStandard(cSaPulldown('C1'), cFacePull('C2')),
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
          ...blockCSaStandard(cPppu('C1'), cSaPulldown('C2')),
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
            restMobilityNote: 'PNF Couch Stretch — 45s / side',
            restMobilityExerciseId: 'mob_couch_stretch',
          }),
          hspuPikeTransferSpec('A2', 'A', 3),
          skillSpec(profile, 'muscle_up', muRung, 'B1', 'B', 3, weekInPhase, waveStage, phaseNumber),
          buildDynamicWaveSpec('B2', 'B', 'fl_ice_cream_maker', 3, 5, waveStage, {
            tempoBase: '1s Pause',
            tempoVol: '1.5s Pause',
            tempoPeak: '2s Pause',
          }),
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
        buildDynamicWaveSpec('A1', 'A', 'fl_row_tuck', 4, 6, waveStage, {
          tempoBase: 'Tempo 2-1-X',
          tempoVol: 'Tempo 3-1-X',
          tempoPeak: 'Tempo 3-2-X',
        }),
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
          skillSpec(profile, 'planche', plRung, 'A1', 'A', 4, weekInPhase, waveStage, phaseNumber, {
            restMobilityNote: 'Pancake Stretch — 45s during rest',
            restMobilityExerciseId: 'mob_pancake_stretch',
          }),
          buildDynamicWaveSpec('A2', 'A', 'pl_tuck_press', 4, 3, waveStage, {
            tempoBase: '1s Tuck Float',
            tempoVol: '2s Tuck Float',
            tempoPeak: '2s Hold · Peak Lean',
            skillId: 'planche',
          }),
          plancheLeanSpec('B1', 'B', 3),
          skillSpec(profile, 'front_lever', flRung, 'B2', 'B', 3, weekInPhase, waveStage, phaseNumber),
          ...blockCSaStandard(cZanettiRaise('C1'), cFacePull('C2')),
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
          skillSpec(profile, 'back_lever', blRung, 'B2', 'B', 3, weekInPhase, waveStage, phaseNumber),
          ...blockCSaStandard(cPppu('C1'), cFacePull('C2')),
        ],
      };
    }
    if (slotType === 'ba_a') {
      return {
        title: 'Bent-Arm A · Planche Pushing Drive',
        subtitle: 'PPPU 2s protraction + FL row + Zanetti & weighted push',
        focusSkills: ['planche', 'hspu'],
        specs: [
          buildDynamicWaveSpec('A1', 'A', 'pseudo_planche_pushup', 4, 6, waveStage, {
            tempoBase: '2s Top Protract Pause',
            tempoVol: '2s Top · Density',
            tempoPeak: '3s Top · Peak Lean',
            restMobilityNote: 'PNF Couch Stretch — 45s / side',
            restMobilityExerciseId: 'mob_couch_stretch',
          }),
          buildDynamicWaveSpec('A2', 'A', 'fl_row_tuck', 4, 7, waveStage),
          hspuPikeTransferSpec('B1', 'B', 3),
          buildDynamicWaveSpec('B2', 'B', 'fl_row_adv_tuck', 3, 6, waveStage),
          cZanettiRaise('C1'),
          cWeightedDeclinePushup('C2'),
        ],
      };
    }
    return {
      title: 'Bent-Arm B · Anterior Delt Tension',
      subtitle: 'Overhead/incline pressing + MU + weighted dips & Zanetti',
      focusSkills: ['planche', 'muscle_up'],
      specs: [
        buildDynamicWaveSpec('A1', 'A', 'db_overhead_press', 4, 7, waveStage),
        skillSpec(profile, 'muscle_up', muRung, 'A2', 'A', 3, weekInPhase, waveStage, phaseNumber),
        buildDynamicWaveSpec('B1', 'B', 'landmine_or_incline_press', 3, 7, waveStage),
        buildDynamicWaveSpec('B2', 'B', 'ring_or_cable_row', 3, 8, waveStage),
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
          pressBandSpec('A2', 'A', 4),
          skillSpec(profile, 'front_lever', flRung, 'B1', 'B', 3, weekInPhase, waveStage, phaseNumber),
          skillSpec(profile, 'back_lever', blRung, 'B2', 'B', 3, weekInPhase, waveStage, phaseNumber),
          ...blockCSaStandard(cSaPulldown('C1'), cFacePull('C2')),
        ],
      };
    }
    if (slotType === 'sa_b') {
      return {
        title: 'Straight-Arm B · Press Float & Compression',
        subtitle: 'Tip-toe float specificity + HS line + Planche support',
        focusSkills: ['press_hs', 'handstand', 'planche'],
        specs: [
          pressPrimarySpec('A1', 'A', 4),
          pressCompanionSpec('A2', 'A', 3),
          skillSpec(profile, 'handstand', hsRung, 'B1', 'B', 3, weekInPhase, waveStage, phaseNumber),
          skillSpec(profile, 'planche', plRung, 'B2', 'B', 3, weekInPhase, waveStage, phaseNumber, {
            restMobilityNote: 'Pancake Stretch — 45s during rest',
            restMobilityExerciseId: 'mob_pancake_stretch',
          }),
          ...blockCSaStandard(cPppu('C1'), cFacePull('C2')),
        ],
      };
    }
    if (slotType === 'ba_a') {
      return {
        title: 'Bent-Arm A · Overhead Press Carryover',
        subtitle: 'HSPU transfer + FL row + weighted dip & DB overhead',
        focusSkills: ['hspu', 'press_hs'],
        specs: [
          skillSpec(profile, 'hspu', hspuRung, 'A1', 'A', 4, weekInPhase, waveStage, phaseNumber, {
            restMobilityNote: 'PNF Couch Stretch — 45s / side',
            restMobilityExerciseId: 'mob_couch_stretch',
          }),
          buildDynamicWaveSpec('A2', 'A', phaseNumber >= 3 ? 'fl_row_adv_tuck' : 'fl_row_tuck', 4, 7, waveStage),
          hspuPikeTransferSpec('B1', 'B', 3),
          buildDynamicWaveSpec('B2', 'B', 'ring_or_cable_row', 3, 8, waveStage),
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
    if (slotType === 'sa_a') {
      return {
        title: 'Straight-Arm A · Lever & Press Maint',
        subtitle: 'Press HS band liftoffs + low-volume FL/BL maintenance',
        focusSkills: ['press_hs', 'front_lever', 'back_lever'],
        specs: [
          pressPrimarySpec('A1', 'A', 3),
          skillSpec(profile, 'front_lever', flRung, 'A2', 'A', 3, weekInPhase, waveStage, phaseNumber),
          skillSpec(profile, 'back_lever', blRung, 'B1', 'B', 3, weekInPhase, waveStage, phaseNumber),
          pressBandSpec('B2', 'B', 3),
          ...blockCSaStandard(cSaPulldown('C1'), cFacePull('C2')),
        ],
      };
    }
    if (slotType === 'sa_b') {
      return {
        title: 'Straight-Arm B · Tendon Armor & HS',
        subtitle: 'SA balance + FL band line + freestanding HS',
        focusSkills: ['front_lever', 'planche', 'handstand'],
        specs: [
          flBandSpec('A1', 'A', 3),
          skillSpec(profile, 'planche', plRung, 'A2', 'A', 3, weekInPhase, waveStage, phaseNumber),
          skillSpec(profile, 'handstand', hsRung, 'B1', 'B', 3, weekInPhase, waveStage, phaseNumber),
          buildIsoWaveSpec('B2', 'B', 'press_seated_compression', 3, 16, waveStage),
          ...blockCSaStandard(cPppu('C1'), cFacePull('C2')),
        ],
      };
    }
    if (slotType === 'ba_a') {
      return {
        title: 'Bent-Arm A · Muscle-Up Primary',
        subtitle: 'Strict MU skill + explosive pull & weighted C2B/dip',
        focusSkills: ['muscle_up', 'hspu'],
        specs: [
          skillSpec(profile, 'muscle_up', muRung, 'A1', 'A', 4, weekInPhase, waveStage, phaseNumber, {
            restMobilityNote: 'PNF Couch Stretch — 45s / side',
            restMobilityExerciseId: 'mob_couch_stretch',
          }),
          hspuPikeTransferSpec('A2', 'A', 3),
          buildDynamicWaveSpec('B1', 'B', 'mu_explosive_pullup', 3, 4, waveStage, {
            tempoBase: 'Explosive Sternum Pull',
            tempoVol: 'Explosive · Tight Rest',
            tempoPeak: 'Explosive · Peak Height',
          }),
          buildDynamicWaveSpec('B2', 'B', 'mu_straight_bar_dip', 3, 6, waveStage),
          cWeightedPullup('C1', 3, true),
          cWeightedDip('C2'),
        ],
      };
    }
    return {
      title: 'Bent-Arm B · Transition & Power',
      subtitle: 'MU transition negatives + rows + weighted pull-up/push',
      focusSkills: ['muscle_up'],
      specs: [
        buildDynamicWaveSpec('A1', 'A', 'mu_transition_neg', 4, 3, waveStage, {
          tempoBase: 'Tempo 4-0-1',
          tempoVol: 'Tempo 5-0-1',
          tempoPeak: 'Tempo 6-0-1 · Slow Catch',
          skillId: 'muscle_up',
          rung: 2,
        }),
        buildDynamicWaveSpec('A2', 'A', 'db_overhead_press', 3, 7, waveStage),
        buildDynamicWaveSpec('B1', 'B', 'fl_row_adv_tuck', 3, 6, waveStage),
        buildDynamicWaveSpec('B2', 'B', 'landmine_or_incline_press', 3, 7, waveStage),
        cWeightedPullup('C1', 3, true),
        cWeightedDeclinePushup('C2'),
      ],
    };
  }

  // Default Primary Goal: 'hspu' (with Press HS secondary + FL/BL maintenance)
  if (slotType === 'sa_a') {
    return {
      title: 'Straight-Arm A · Press & Lever',
      subtitle: 'Press negatives / floats + band liftoffs + 1×/wk FL & BL',
      focusSkills: ['press_hs', 'front_lever', 'back_lever'],
      specs: [
        pressPrimarySpec('A1', 'A', 4),
        pressCompanionSpec('A2', 'A', 4),
        skillSpec(profile, 'front_lever', flRung, 'B1', 'B', 3, weekInPhase, waveStage, phaseNumber, {
          restMobilityNote: 'Pike Compression — 20s active lifts',
          restMobilityExerciseId: 'mob_pike_compression',
        }),
        skillSpec(profile, 'back_lever', blRung, 'B2', 'B', 3, weekInPhase, waveStage, phaseNumber),
        ...blockCSaStandard(cSaPulldown('C1'), cFacePull('C2')),
      ],
    };
  }
  if (slotType === 'sa_b') {
    return {
      title: 'Straight-Arm B · Press Band & Planche',
      subtitle: 'Band liftoff specificity + Planche lean/tuck + FL rows',
      focusSkills: ['press_hs', 'planche'],
      specs: [
        pressBandSpec('A1', 'A', 4),
        pressCompanionSpec('A2', 'A', 3),
        skillSpec(profile, 'planche', plRung, 'B1', 'B', 3, weekInPhase, waveStage, phaseNumber, {
          restMobilityNote: 'Pancake Stretch — 45s during rest',
          restMobilityExerciseId: 'mob_pancake_stretch',
        }),
        flBandSpec('B2', 'B', 3),
        ...blockCSaStandard(cPppu('C1'), cFacePull('C2')),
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
        buildDynamicWaveSpec('A2', 'A', phaseNumber >= 3 ? 'fl_row_adv_tuck' : 'fl_row_tuck', 4, 6, waveStage, {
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
    subtitle: 'Wall HSPU/eccentrics + MU skill + weighted decline & pull-up',
    focusSkills: ['hspu', 'muscle_up'],
    specs: [
      skillSpec(profile, 'hspu', Math.max(0, hspuRung), 'A1', 'A', 4, weekInPhase, waveStage, phaseNumber, {
        restMobilityNote: 'PNF Couch Stretch — 45s / side',
        restMobilityExerciseId: 'mob_couch_stretch',
      }),
      skillSpec(profile, 'muscle_up', muRung, 'A2', 'A', 3, weekInPhase, waveStage, phaseNumber),
      buildDynamicWaveSpec('B1', 'B', 'landmine_or_incline_press', 3, 7, waveStage),
      buildDynamicWaveSpec('B2', 'B', 'fl_row_tuck', 3, 7, waveStage),
      cWeightedDeclinePushup('C1'),
      cWeightedPullup('C2'),
    ],
  };
}

function buildPhaseGates(
  profile: AthleteProfile,
  phaseNumber: number
): GraduationGate[] {
  const candidates: SkillId[] = [];
  const pushUnique = (skillId?: SkillId) => {
    if (
      skillId &&
      !candidates.includes(skillId) &&
      getSkillRole(profile, skillId) !== 'off'
    ) {
      candidates.push(skillId);
    }
  };

  pushUnique(profile.primaryGoal);
  pushUnique(profile.secondaryGoal);
  for (const skillId of Object.keys(profile.goals) as SkillId[]) {
    if (getSkillRole(profile, skillId) === 'maintenance') {
      pushUnique(skillId);
    }
  }

  return candidates.slice(0, 4).map((skillId) => {
    const fromRung =
      skillId === 'press_hs' && needsPressNegatives(profile)
        ? phaseNumber <= 2
          ? 2
          : phaseNumber <= 4
            ? 3
            : 4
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

  return {
    dayIndex,
    slotType: template.slotType,
    title: template.name,
    subtitle: `${template.durationMinutes} min · ${template.shortName}`,
    accent: 'football',
    estimatedMinutes: template.durationMinutes,
    prescriptions: cloneScopedPrescriptions(
      template.prescriptions,
      `d${dayIndex}_${template.slotType}`
    ),
    notes: template.notes ?? template.description,
  };
}

function buildRestDayPlan(dayIndex: DayIndex): WorkoutDayPlan {
  return {
    dayIndex,
    slotType: 'rest',
    title: 'Full Rest & Recovery',
    subtitle: 'CNS reset · optional light mobility & PM physio',
    accent: 'muted',
    estimatedMinutes: 20,
    prescriptions: [
      {
        id: `d${dayIndex}_rest_1`,
        blockLabel: 'M1',
        exerciseId: 'mob_couch_stretch',
        name: resolveExerciseName('mob_couch_stretch'),
        sets: 2,
        setsReps: '2 × 45s / side',
        tempoOrHold: 'Easy Exhale · PPT',
        intensity: 'Mild Pull · 4/10',
        restCue: 'Rest 20s / switch',
        keyCue: resolveKeyCue('mob_couch_stretch'),
        progressionTrigger: resolveProgressionTrigger('mob_couch_stretch'),
        isIsometric: true,
        targetHoldSec: 45,
      },
      {
        id: `d${dayIndex}_rest_2`,
        blockLabel: 'M2',
        exerciseId: 'mob_pancake_stretch',
        name: resolveExerciseName('mob_pancake_stretch'),
        sets: 2,
        setsReps: '2 × 45s',
        tempoOrHold: 'Forward Sternum Hinge',
        intensity: 'Mild Pull · 4/10',
        restCue: 'Rest 20s',
        keyCue: resolveKeyCue('mob_pancake_stretch'),
        progressionTrigger: resolveProgressionTrigger('mob_pancake_stretch'),
        isIsometric: true,
        targetHoldSec: 45,
      },
      {
        id: `d${dayIndex}_rest_3`,
        blockLabel: 'M3',
        exerciseId: 'mob_pike_compression',
        name: resolveExerciseName('mob_pike_compression'),
        sets: 2,
        setsReps: '2 × 20s',
        tempoOrHold: 'Active Lift · Locked Knees',
        intensity: 'RPE 6 · Active',
        restCue: 'Rest 20s',
        keyCue: resolveKeyCue('mob_pike_compression'),
        progressionTrigger: resolveProgressionTrigger('mob_pike_compression'),
        isIsometric: true,
        targetHoldSec: 20,
      },
    ],
    cooldown: cloneScopedPrescriptions(
      PM_PHYSIO_CHECKLIST,
      `d${dayIndex}_rest_ph`
    ),
    notes:
      'No heavy loading today. Light walking, sleep, and optional hip/shoulder decompression only.',
  };
}

/**
 * Compiles a full 6-phase × 4-week (24-week) SA/BA + GtG + Football program
 * implementing all 4 elite methodology pillars with strict 3:1 weekly waves.
 */
export function compileProgram(
  profile: AthleteProfile,
  dayScheduleOverride?: Partial<Record<DayIndex, DaySlotType>>,
  exerciseOverrides?: Record<string, string>
): CompiledProgram {
  const primaryName =
    SKILL_LADDERS[profile.primaryGoal]?.name ?? profile.primaryGoal;
  const secondaryName = profile.secondaryGoal
    ? SKILL_LADDERS[profile.secondaryGoal]?.name ?? profile.secondaryGoal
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
    const phaseNumber = Math.ceil(weekNumber / 4);
    const weekInPhase = ((weekNumber - 1) % 4) + 1;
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
      const slotType = getEffectiveDaySlot(dayIndex, dayScheduleOverride);

      if (
        slotType === 'football_match' ||
        slotType === 'football_a' ||
        slotType === 'football_b'
      ) {
        days[dayIndex] = getFootballDayPlan(slotType, dayIndex);
        continue;
      }

      if (slotType === 'rest') {
        days[dayIndex] = buildRestDayPlan(dayIndex);
        continue;
      }

      const raw = buildGymDaySpecs(
        profile,
        slotType,
        phaseNumber,
        weekInPhase,
        waveStage
      );

      const prescriptions = raw.specs.map((spec) =>
        finalizePrescription(
          spec,
          weekNumber,
          slotType,
          profile.intensityMode,
          waveStage,
          exerciseOverrides
        )
      );

      const isSa = slotType === 'sa_a' || slotType === 'sa_b';
      days[dayIndex] = {
        dayIndex,
        slotType,
        title: raw.title,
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
        warmup: cloneScopedPrescriptions(
          WARMUP_PRIME,
          `w${weekNumber}_${slotType}_wu`
        ),
        prescriptions,
        cooldown: cloneScopedPrescriptions(
          PM_PHYSIO_CHECKLIST,
          `w${weekNumber}_${slotType}_ph`
        ),
        notes: isDeload
          ? 'Automatic W4 Neural Deload: ~40% fewer working sets, crisp form, unlock phase gate check.'
          : 'Paired sets A1/A2, B1/B2 · 90s alt | C1/C2 · 2m alt — 3+ min local recovery per pattern.',
      };
    }

    weeks.push({
      weekNumber,
      label: isDeload
        ? `Week ${weekNumber} · Deload`
        : `Week ${weekNumber} · P${phaseNumber}W${weekInPhase}`,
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
    });
  }

  return {
    schemaVersion: SCHEMA_VERSION,
    generatedAt: new Date().toISOString(),
    primaryGoal: profile.primaryGoal,
    secondaryGoal: profile.secondaryGoal,
    intensityMode: profile.intensityMode,
    totalWeeks: 24,
    phases,
    weeks,
  };
}
