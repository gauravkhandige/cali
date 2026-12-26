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
  type GoalRole,
  type GraduationGate,
  type IntensityMode,
  type PhasePlan,
  type Prescription,
  type PrimaryGoalId,
  type SkillId,
  type WeekPlan,
  type WorkoutDayPlan,
} from '../types/training';
import { calculatePrilepin } from './prilepin';

const ALL_DAY_INDICES: DayIndex[] = [0, 1, 2, 3, 4, 5, 6];

const FALLBACK_CERVICAL_SWAPS: Record<string, string> = {
  hspu_pike_floor: 'landmine_or_incline_press',
  hspu_pike_elevated: 'db_overhead_press',
  hspu_wall_eccentric: 'db_overhead_press',
  hspu_wall_partial: 'db_overhead_press',
  hspu_wall_full: 'db_overhead_press',
  hspu_wall_deficit: 'db_overhead_press',
  hspu_freestanding_neg: 'db_overhead_press',
  hspu_freestanding_full: 'db_overhead_press',
  press_wall_tiptoe_float: 'press_seated_compression',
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
  'hspu_wall_eccentric',
  'hspu_wall_partial',
  'hspu_wall_full',
  'hspu_wall_deficit',
  'hspu_freestanding_neg',
  'hspu_freestanding_full',
  'press_wall_tiptoe_float',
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

const PHASE_META: Array<{
  title: string;
  subtitle: string;
  focusTemplate: (primaryName: string, secondaryName?: string) => string;
}> = [
  {
    title: 'Foundation & Calibration',
    subtitle: 'Clean lines, tendon tolerance, sub-max skill groove',
    focusTemplate: (p, s) =>
      `Establish repeatable mechanics for ${p}${s ? ` and ${s}` : ''}, paired blocks under 60 min, and Week 4 deload.`,
  },
  {
    title: 'Volume Accumulation',
    subtitle: 'High-quality Prilepin volume & eccentric ownership',
    focusTemplate: (p, s) =>
      `Expand crisp time-under-tension and controlled reps for ${p}${s ? ` while layering ${s} float capacity` : ''}.`,
  },
  {
    title: 'Leverage & Control',
    subtitle: 'Longer levers, deeper ROM, smoother transitions',
    focusTemplate: (p, s) =>
      `Step up rung difficulty on ${p}${s ? ` and transition ${s} toward elevated concentric work` : ''}.`,
  },
  {
    title: 'Intensification',
    subtitle: 'Lower reps, sharper neural output, full recovery',
    focusTemplate: (p, s) =>
      `Shift ${p} toward higher-tension sets with 90s pair spacing${s ? ` and consolidate ${s} strength` : ''}.`,
  },
  {
    title: 'Specificity & Integration',
    subtitle: 'Freestanding transfer & strict skill linking',
    focusTemplate: (p, s) =>
      `Integrate ${p} into competition-clean sets${s ? ` alongside ${s} control drills` : ''}.`,
  },
  {
    title: 'Peak Output & Gate Testing',
    subtitle: 'Tapered mastery checks & cycle graduation',
    focusTemplate: (p, s) =>
      `Express peak strength on ${p}${s ? ` and ${s}` : ''}, test graduation gates, then absorb gains in Week 24.`,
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

function getPressExercisePair(
  profile: AthleteProfile,
  phaseNumber: number
): { primaryId: string; primaryRung: number; companionId: string; companionRung: number } {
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
        companionId: 'press_ctw_straddle_neg',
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
    primaryId: getLadderRung('press_hs', rung)?.exerciseId ?? 'press_wall_straddle_press',
    primaryRung: rung,
    companionId: getLadderRung('press_hs', companionRung)?.exerciseId ?? 'press_box_straddle_press',
    companionRung,
  };
}

function resolveCervicalSwap(exerciseId: string): string {
  return EXERCISE_DB[exerciseId]?.cervicalSafeSwapId ?? FALLBACK_CERVICAL_SWAPS[exerciseId] ?? exerciseId;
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

function buildTargetText(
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
  items: Prescription[],
  prefix: string
): Prescription[] {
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
  restSec?: number;
  tempo?: string;
  rpeTarget?: string;
  restMobilityNote?: string;
  restMobilityExerciseId?: string;
  skillId?: SkillId;
  rung?: number;
}

function skillSpec(
  profile: AthleteProfile,
  skillId: SkillId,
  rung: number,
  blockLabel: string,
  pairGroup: 'A' | 'B' | 'C',
  baseSets: number,
  weekInPhase: number,
  isDeload: boolean,
  extra?: Partial<RawPrescriptionSpec>
): RawPrescriptionSpec {
  const rungData = getLadderRung(skillId, clamp(rung, 0, 7));
  const evalData = profile.evaluations[skillId];
  const isIso = rungData?.isIsometric ?? false;

  if (isIso) {
    const estimatedMax =
      evalData && evalData.currentRung === rung && evalData.maxHoldSec
        ? evalData.maxHoldSec
        : Math.max(6, Math.round((rungData?.targetHoldSec ?? 12) * 0.78));
    const prilepin = calculatePrilepin(estimatedMax, true, 'strength');
    const buildBump = isDeload ? 0 : weekInPhase === 3 ? 2 : weekInPhase === 2 ? 1 : 0;
    const holdSec = prilepin.perSetTarget + buildBump;
    return {
      blockLabel,
      pairGroup,
      exerciseId: rungData?.exerciseId ?? 'fl_tuck',
      baseSets,
      isIsometric: true,
      targetHoldSec: holdSec,
      restSec: 90,
      rpeTarget: isDeload ? 'RPE 6 · crisp' : 'RPE 7.5–8',
      skillId,
      rung: clamp(rung, 0, 7),
      ...extra,
    };
  }

  const baseReps =
    evalData && evalData.currentRung === rung && evalData.maxReps
      ? Math.max(1, Math.min(rungData?.targetReps ?? 6, calculatePrilepin(evalData.maxReps, false, 'strength').perSetTarget))
      : Math.max(1, (rungData?.targetReps ?? 5) - (weekInPhase === 1 ? 1 : 0));
  const reps = isDeload ? Math.max(1, baseReps) : Math.max(1, baseReps + (weekInPhase === 3 ? 1 : 0));

  return {
    blockLabel,
    pairGroup,
    exerciseId: rungData?.exerciseId ?? 'hspu_pike_elevated',
    baseSets,
    isIsometric: false,
    targetReps: reps,
    restSec: 90,
    rpeTarget: isDeload ? 'RPE 6 · crisp' : 'RPE 7.5–8.5',
    skillId,
    rung: clamp(rung, 0, 7),
    ...extra,
  };
}

function finalizePrescription(
  spec: RawPrescriptionSpec,
  weekNumber: number,
  slotType: DaySlotType,
  intensityMode: IntensityMode,
  isDeload: boolean,
  exerciseOverrides?: Record<string, string>
): Prescription {
  const id = `w${weekNumber}_${slotType}_${spec.blockLabel}`;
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
    reps = 10;
    holdSec = undefined;
  }
  if (swappedForCervical && finalExerciseId === 'db_overhead_press') {
    reps = Math.max(8, Math.min(12, spec.targetReps ?? 10));
  }
  if (swappedForCervical && finalExerciseId === 'press_seated_compression') {
    holdSec = 20;
  }
  if (swappedForCervical && finalExerciseId === 'bar_hang_hollow') {
    holdSec = 30;
  }
  if (swappedForCervical && finalExerciseId === 'mob_pike_compression') {
    holdSec = 20;
  }

  const targetText = buildTargetText(sets, isIsometric, holdSec, reps, spec.suffix);

  return {
    id,
    blockLabel: spec.blockLabel,
    exerciseId: finalExerciseId,
    sets,
    targetText,
    isIsometric,
    targetHoldSec: holdSec,
    targetReps: reps,
    restSec: spec.restSec ?? 90,
    tempo: spec.tempo,
    rpeTarget: spec.rpeTarget,
    pairGroup: spec.pairGroup,
    restMobilityNote: spec.restMobilityNote,
    restMobilityExerciseId: spec.restMobilityExerciseId,
    skillId: spec.skillId,
    rung: spec.rung,
  };
}

function estimateGymMinutes(
  prescriptions: Prescription[],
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

function buildGymDaySpecs(
  profile: AthleteProfile,
  slotType: 'sa_a' | 'ba_a' | 'sa_b' | 'ba_b',
  phaseNumber: number,
  weekInPhase: number,
  isDeload: boolean
): {
  title: string;
  subtitle: string;
  focusSkills: SkillId[];
  specs: RawPrescriptionSpec[];
} {
  const goal: PrimaryGoalId = profile.primaryGoal;
  const press = getPressExercisePair(profile, phaseNumber);
  const isPressNegPhase = needsPressNegatives(profile) && phaseNumber <= 2;

  const hspuRung = getPhaseRung(profile, 'hspu', phaseNumber);
  const flRung = getPhaseRung(profile, 'front_lever', phaseNumber);
  const blRung = getPhaseRung(profile, 'back_lever', phaseNumber);
  const plRung = getPhaseRung(profile, 'planche', phaseNumber);
  const hsRung = getPhaseRung(profile, 'handstand', phaseNumber);
  const muRung = getPhaseRung(profile, 'muscle_up', phaseNumber);

  const buildHypertrophyReps = weekInPhase === 1 ? 8 : weekInPhase === 2 ? 9 : weekInPhase === 3 ? 10 : 8;
  const pullKg = profile.benchmarks.weightedPullUpKg;
  const dipKg = profile.benchmarks.weightedDipKg;
  const decKg = profile.benchmarks.weightedDeclinePushUpKg;
  const pullSuffix = pullKg ? `(+${pullKg} kg)` : undefined;
  const dipSuffix = dipKg ? `(+${dipKg} kg)` : undefined;
  const decSuffix = decKg ? `(+${decKg} kg)` : undefined;

  const pressNegSpec = (blockLabel: string, pairGroup: 'A' | 'B', baseSets: number): RawPrescriptionSpec => ({
    blockLabel,
    pairGroup,
    exerciseId: press.primaryId,
    baseSets,
    isIsometric: false,
    targetReps: isDeload ? 2 : 3,
    tempo: '5-0-1-0',
    restSec: 90,
    rpeTarget: isDeload ? 'RPE 6 · crisp' : 'RPE 8 · 5s lower',
    restMobilityNote: 'Seated Straddle Compression — 15–20s lift during rest',
    restMobilityExerciseId: 'press_seated_compression',
    skillId: 'press_hs',
    rung: press.primaryRung,
  });

  const pressFloatSpec = (blockLabel: string, pairGroup: 'A' | 'B', baseSets: number): RawPrescriptionSpec => ({
    blockLabel,
    pairGroup,
    exerciseId: press.companionId,
    baseSets,
    isIsometric: true,
    targetHoldSec: isDeload ? 8 : 10 + (weekInPhase === 3 ? 2 : 0),
    restSec: 90,
    rpeTarget: 'Light toes · stacked line',
    restMobilityNote: 'Pancake Stretch — 45s chest-forward during rest',
    restMobilityExerciseId: 'mob_pancake_stretch',
    skillId: 'press_hs',
    rung: press.companionRung,
  });

  const pressPrimarySpec = (blockLabel: string, pairGroup: 'A' | 'B', baseSets: number): RawPrescriptionSpec =>
    isPressNegPhase
      ? pressNegSpec(blockLabel, pairGroup, baseSets)
      : skillSpec(profile, 'press_hs', press.primaryRung, blockLabel, pairGroup, baseSets, weekInPhase, isDeload, {
          restMobilityNote: 'Seated Straddle Compression — 15s during rest',
          restMobilityExerciseId: 'press_seated_compression',
        });

  const pressCompanionSpec = (blockLabel: string, pairGroup: 'A' | 'B', baseSets: number): RawPrescriptionSpec =>
    isPressNegPhase
      ? pressFloatSpec(blockLabel, pairGroup, baseSets)
      : skillSpec(profile, 'press_hs', press.companionRung, blockLabel, pairGroup, baseSets, weekInPhase, isDeload, {
          restMobilityNote: 'Pancake Stretch — 45s during rest',
          restMobilityExerciseId: 'mob_pancake_stretch',
        });

  // Block C finishers — weighted calisthenics live strictly in Block C (2–3 × 8–12)
  const blockCSaA: RawPrescriptionSpec[] = [
    {
      blockLabel: 'C1',
      pairGroup: 'C',
      exerciseId: 'face_pull_band',
      baseSets: 3,
      isIsometric: false,
      targetReps: 15,
      restSec: 90,
      restMobilityNote: 'Pike Compression — 20s active pulses',
      restMobilityExerciseId: 'mob_pike_compression',
    },
    {
      blockLabel: 'C2',
      pairGroup: 'C',
      exerciseId: 'bar_hang_hollow',
      baseSets: 3,
      isIsometric: true,
      targetHoldSec: 30,
      restSec: 90,
      restMobilityNote: 'PNF Couch Stretch — 45s / side',
      restMobilityExerciseId: 'mob_couch_stretch',
    },
  ];

  const blockCSaB: RawPrescriptionSpec[] = [
    {
      blockLabel: 'C1',
      pairGroup: 'C',
      exerciseId: 'pseudo_planche_pushup',
      baseSets: 3,
      isIsometric: false,
      targetReps: Math.min(12, buildHypertrophyReps),
      tempo: '2-1-1-0',
      restSec: 90,
      restMobilityNote: 'Pancake Stretch — 45s during rest',
      restMobilityExerciseId: 'mob_pancake_stretch',
    },
    {
      blockLabel: 'C2',
      pairGroup: 'C',
      exerciseId: 'face_pull_band',
      baseSets: 3,
      isIsometric: false,
      targetReps: 15,
      restSec: 90,
      restMobilityNote: 'PNF Couch Stretch — 45s / side',
      restMobilityExerciseId: 'mob_couch_stretch',
    },
  ];

  const blockCBaA: RawPrescriptionSpec[] = [
    {
      blockLabel: 'C1',
      pairGroup: 'C',
      exerciseId: 'w_pullup',
      baseSets: 3,
      isIsometric: false,
      targetReps: Math.min(12, buildHypertrophyReps),
      suffix: pullSuffix,
      restSec: 90,
      rpeTarget: 'RPE 8 · Block C',
      restMobilityNote: 'PNF Couch Stretch — 45s / side',
      restMobilityExerciseId: 'mob_couch_stretch',
    },
    {
      blockLabel: 'C2',
      pairGroup: 'C',
      exerciseId: 'w_decline_pushup',
      baseSets: 3,
      isIsometric: false,
      targetReps: Math.min(12, buildHypertrophyReps + 2),
      suffix: decSuffix,
      restSec: 90,
      rpeTarget: 'RPE 8 · Block C',
    },
  ];

  const blockCBaB: RawPrescriptionSpec[] = [
    {
      blockLabel: 'C1',
      pairGroup: 'C',
      exerciseId: 'w_dip',
      baseSets: 3,
      isIsometric: false,
      targetReps: Math.min(12, buildHypertrophyReps),
      suffix: dipSuffix,
      restSec: 90,
      rpeTarget: 'RPE 8 · Block C',
      restMobilityNote: 'Pike Compression — 20s active tuck/straddle',
      restMobilityExerciseId: 'mob_pike_compression',
    },
    {
      blockLabel: 'C2',
      pairGroup: 'C',
      exerciseId: 'ring_or_cable_row',
      baseSets: 3,
      isIsometric: false,
      targetReps: Math.min(12, buildHypertrophyReps + 2),
      restSec: 90,
      restMobilityNote: 'PNF Couch Stretch — 45s / side',
      restMobilityExerciseId: 'mob_couch_stretch',
    },
  ];

  // Goal-specific A/B blocks across all 5 primary goals
  if (goal === 'press_hs') {
    if (slotType === 'sa_a') {
      return {
        title: 'SA-A · Press HS Primary',
        subtitle: 'Press negatives / floats + FL & BL maintenance',
        focusSkills: ['press_hs', 'front_lever', 'back_lever'],
        specs: [
          pressPrimarySpec('A1', 'A', 4),
          pressCompanionSpec('A2', 'A', 4),
          skillSpec(profile, 'front_lever', flRung, 'B1', 'B', 3, weekInPhase, isDeload),
          skillSpec(profile, 'back_lever', blRung, 'B2', 'B', 3, weekInPhase, isDeload),
          ...blockCSaA,
        ],
      };
    }
    if (slotType === 'sa_b') {
      return {
        title: 'SA-B · Press Compression & Balance',
        subtitle: 'Press HS volume + HS line & Planche support',
        focusSkills: ['press_hs', 'handstand', 'planche'],
        specs: [
          pressPrimarySpec('A1', 'A', 4),
          skillSpec(profile, 'handstand', hsRung, 'A2', 'A', 3, weekInPhase, isDeload, {
            restMobilityNote: 'Seated Straddle Compression — 15s lift',
            restMobilityExerciseId: 'press_seated_compression',
          }),
          skillSpec(profile, 'planche', plRung, 'B1', 'B', 3, weekInPhase, isDeload, {
            restMobilityNote: 'Pancake Stretch — 45s during rest',
            restMobilityExerciseId: 'mob_pancake_stretch',
          }),
          pressCompanionSpec('B2', 'B', 3),
          ...blockCSaB,
        ],
      };
    }
    if (slotType === 'ba_a') {
      return {
        title: 'BA-A · Overhead Press Support',
        subtitle: 'HSPU strength + horizontal pull & weighted C-block',
        focusSkills: ['hspu'],
        specs: [
          skillSpec(profile, 'hspu', hspuRung, 'A1', 'A', 4, weekInPhase, isDeload, {
            restMobilityNote: 'PNF Couch Stretch — 45s / side',
            restMobilityExerciseId: 'mob_couch_stretch',
          }),
          { blockLabel: 'A2', pairGroup: 'A', exerciseId: phaseNumber >= 3 ? 'fl_row_adv_tuck' : 'fl_row_tuck', baseSets: 4, isIsometric: false, targetReps: 8, restSec: 90 },
          { blockLabel: 'B1', pairGroup: 'B', exerciseId: 'db_overhead_press', baseSets: 3, isIsometric: false, targetReps: 10, restSec: 90 },
          { blockLabel: 'B2', pairGroup: 'B', exerciseId: 'ring_or_cable_row', baseSets: 3, isIsometric: false, targetReps: 10, restSec: 90 },
          ...blockCBaA,
        ],
      };
    }
    return {
      title: 'BA-B · Pressing Volume & MU',
      subtitle: 'Incline press + Muscle-Up skill & weighted dips',
      focusSkills: ['muscle_up', 'hspu'],
      specs: [
        skillSpec(profile, 'muscle_up', muRung, 'A1', 'A', 3, weekInPhase, isDeload, {
          restMobilityNote: 'Pike Compression — 20s pulses',
          restMobilityExerciseId: 'mob_pike_compression',
        }),
        { blockLabel: 'A2', pairGroup: 'A', exerciseId: 'landmine_or_incline_press', baseSets: 3, isIsometric: false, targetReps: 10, restSec: 90 },
        skillSpec(profile, 'hspu', Math.max(0, hspuRung - 1), 'B1', 'B', 3, weekInPhase, isDeload),
        { blockLabel: 'B2', pairGroup: 'B', exerciseId: 'fl_row_adv_tuck', baseSets: 3, isIsometric: false, targetReps: 8, restSec: 90 },
        ...blockCBaB,
      ],
    };
  }

  if (goal === 'front_lever') {
    if (slotType === 'sa_a') {
      return {
        title: 'SA-A · Front Lever Primary',
        subtitle: 'Prilepin FL holds + Planche & Press support',
        focusSkills: ['front_lever', 'planche', 'press_hs'],
        specs: [
          skillSpec(profile, 'front_lever', flRung, 'A1', 'A', 4, weekInPhase, isDeload, {
            restMobilityNote: 'Pancake Stretch — 45s during rest',
            restMobilityExerciseId: 'mob_pancake_stretch',
          }),
          skillSpec(profile, 'planche', plRung, 'A2', 'A', 3, weekInPhase, isDeload),
          pressPrimarySpec('B1', 'B', 3),
          skillSpec(profile, 'back_lever', blRung, 'B2', 'B', 3, weekInPhase, isDeload),
          ...blockCSaA,
        ],
      };
    }
    if (slotType === 'sa_b') {
      return {
        title: 'SA-B · FL Back-Off & Press',
        subtitle: 'Volume FL progression + Press HS float & HS balance',
        focusSkills: ['front_lever', 'press_hs', 'handstand'],
        specs: [
          skillSpec(profile, 'front_lever', Math.max(0, flRung - 1), 'A1', 'A', 4, weekInPhase, isDeload),
          skillSpec(profile, 'handstand', hsRung, 'A2', 'A', 3, weekInPhase, isDeload),
          { blockLabel: 'B1', pairGroup: 'B', exerciseId: 'fl_scap_depress_hang', baseSets: 3, isIsometric: true, targetHoldSec: isDeload ? 15 : 22, restSec: 90 },
          pressCompanionSpec('B2', 'B', 3),
          ...blockCSaB,
        ],
      };
    }
    if (slotType === 'ba_a') {
      return {
        title: 'BA-A · Dynamic Lever Pulls',
        subtitle: 'Front lever rows + HSPU & weighted C-block',
        focusSkills: ['front_lever', 'hspu', 'muscle_up'],
        specs: [
          { blockLabel: 'A1', pairGroup: 'A', exerciseId: phaseNumber >= 3 ? 'fl_row_adv_tuck' : 'fl_row_tuck', baseSets: 4, isIsometric: false, targetReps: 6, tempo: '2-1-1-0', restSec: 90, restMobilityNote: 'PNF Couch Stretch — 45s / side', restMobilityExerciseId: 'mob_couch_stretch' },
          skillSpec(profile, 'hspu', hspuRung, 'A2', 'A', 4, weekInPhase, isDeload),
          skillSpec(profile, 'muscle_up', muRung, 'B1', 'B', 3, weekInPhase, isDeload),
          { blockLabel: 'B2', pairGroup: 'B', exerciseId: 'db_overhead_press', baseSets: 3, isIsometric: false, targetReps: 10, restSec: 90 },
          ...blockCBaA,
        ],
      };
    }
    return {
      title: 'BA-B · Pulling Power & Support',
      subtitle: 'Explosive pull-ups + FL row & weighted dips',
      focusSkills: ['front_lever', 'muscle_up'],
      specs: [
        { blockLabel: 'A1', pairGroup: 'A', exerciseId: 'fl_row_tuck', baseSets: 4, isIsometric: false, targetReps: 8, restSec: 90 },
        { blockLabel: 'A2', pairGroup: 'A', exerciseId: 'landmine_or_incline_press', baseSets: 3, isIsometric: false, targetReps: 10, restSec: 90 },
        { blockLabel: 'B1', pairGroup: 'B', exerciseId: 'mu_explosive_pullup', baseSets: 3, isIsometric: false, targetReps: 4, restSec: 90 },
        skillSpec(profile, 'hspu', Math.max(0, hspuRung - 1), 'B2', 'B', 3, weekInPhase, isDeload),
        ...blockCBaB,
      ],
    };
  }

  if (goal === 'planche') {
    if (slotType === 'sa_a') {
      return {
        title: 'SA-A · Planche Primary',
        subtitle: 'Prilepin planche holds + FL & BL maintenance',
        focusSkills: ['planche', 'front_lever', 'back_lever'],
        specs: [
          skillSpec(profile, 'planche', plRung, 'A1', 'A', 4, weekInPhase, isDeload, {
            restMobilityNote: 'Pancake Stretch — 45s during rest',
            restMobilityExerciseId: 'mob_pancake_stretch',
          }),
          skillSpec(profile, 'front_lever', flRung, 'A2', 'A', 3, weekInPhase, isDeload),
          { blockLabel: 'B1', pairGroup: 'B', exerciseId: 'pl_planche_lean', baseSets: 3, isIsometric: true, targetHoldSec: isDeload ? 15 : 22, restSec: 90 },
          skillSpec(profile, 'back_lever', blRung, 'B2', 'B', 3, weekInPhase, isDeload),
          ...blockCSaA,
        ],
      };
    }
    if (slotType === 'sa_b') {
      return {
        title: 'SA-B · Planche Volume & Press',
        subtitle: 'Planche back-off holds + Press HS & HS balance',
        focusSkills: ['planche', 'press_hs', 'handstand'],
        specs: [
          skillSpec(profile, 'planche', Math.max(0, plRung - 1), 'A1', 'A', 4, weekInPhase, isDeload),
          pressPrimarySpec('A2', 'A', 3),
          skillSpec(profile, 'handstand', hsRung, 'B1', 'B', 3, weekInPhase, isDeload),
          pressCompanionSpec('B2', 'B', 3),
          ...blockCSaB,
        ],
      };
    }
    if (slotType === 'ba_a') {
      return {
        title: 'BA-A · Planche Pressing Drive',
        subtitle: 'Pseudo planche push-ups + FL rows & weighted C-block',
        focusSkills: ['planche', 'hspu'],
        specs: [
          { blockLabel: 'A1', pairGroup: 'A', exerciseId: 'pseudo_planche_pushup', baseSets: 4, isIsometric: false, targetReps: 8, tempo: '3-1-1-0', restSec: 90, restMobilityNote: 'PNF Couch Stretch — 45s / side', restMobilityExerciseId: 'mob_couch_stretch' },
          { blockLabel: 'A2', pairGroup: 'A', exerciseId: 'fl_row_tuck', baseSets: 4, isIsometric: false, targetReps: 8, restSec: 90 },
          skillSpec(profile, 'hspu', hspuRung, 'B1', 'B', 3, weekInPhase, isDeload),
          { blockLabel: 'B2', pairGroup: 'B', exerciseId: 'fl_row_adv_tuck', baseSets: 3, isIsometric: false, targetReps: 8, restSec: 90 },
          ...blockCBaA,
        ],
      };
    }
    return {
      title: 'BA-B · Deltoid & Lockout Support',
      subtitle: 'Overhead/incline pressing + MU & weighted dips',
      focusSkills: ['muscle_up', 'hspu'],
      specs: [
        { blockLabel: 'A1', pairGroup: 'A', exerciseId: 'db_overhead_press', baseSets: 4, isIsometric: false, targetReps: 10, restSec: 90 },
        skillSpec(profile, 'muscle_up', muRung, 'A2', 'A', 3, weekInPhase, isDeload),
        { blockLabel: 'B1', pairGroup: 'B', exerciseId: 'landmine_or_incline_press', baseSets: 3, isIsometric: false, targetReps: 10, restSec: 90 },
        { blockLabel: 'B2', pairGroup: 'B', exerciseId: 'ring_or_cable_row', baseSets: 3, isIsometric: false, targetReps: 10, restSec: 90 },
        ...blockCBaB,
      ],
    };
  }

  if (goal === 'muscle_up') {
    if (slotType === 'sa_a') {
      return {
        title: 'SA-A · Press & Lever Maintenance',
        subtitle: 'Press HS floats + low-volume FL/BL maintenance',
        focusSkills: ['press_hs', 'front_lever', 'back_lever'],
        specs: [
          pressPrimarySpec('A1', 'A', 3),
          skillSpec(profile, 'front_lever', flRung, 'A2', 'A', 3, weekInPhase, isDeload),
          skillSpec(profile, 'back_lever', blRung, 'B1', 'B', 3, weekInPhase, isDeload),
          pressCompanionSpec('B2', 'B', 3),
          ...blockCSaA,
        ],
      };
    }
    if (slotType === 'sa_b') {
      return {
        title: 'SA-B · Tendon Balance & Compression',
        subtitle: 'SA push/pull balance + HS & compression mobility',
        focusSkills: ['front_lever', 'planche', 'handstand'],
        specs: [
          skillSpec(profile, 'front_lever', flRung, 'A1', 'A', 3, weekInPhase, isDeload),
          skillSpec(profile, 'planche', plRung, 'A2', 'A', 3, weekInPhase, isDeload),
          skillSpec(profile, 'handstand', hsRung, 'B1', 'B', 3, weekInPhase, isDeload),
          { blockLabel: 'B2', pairGroup: 'B', exerciseId: 'press_seated_compression', baseSets: 3, isIsometric: true, targetHoldSec: 20, restSec: 90 },
          ...blockCSaB,
        ],
      };
    }
    if (slotType === 'ba_a') {
      return {
        title: 'BA-A · Muscle-Up Primary',
        subtitle: 'Strict MU skill + explosive pull & straight-bar dip',
        focusSkills: ['muscle_up', 'hspu'],
        specs: [
          skillSpec(profile, 'muscle_up', muRung, 'A1', 'A', 4, weekInPhase, isDeload, {
            restMobilityNote: 'PNF Couch Stretch — 45s / side',
            restMobilityExerciseId: 'mob_couch_stretch',
          }),
          skillSpec(profile, 'hspu', hspuRung, 'A2', 'A', 4, weekInPhase, isDeload),
          { blockLabel: 'B1', pairGroup: 'B', exerciseId: 'mu_explosive_pullup', baseSets: 3, isIsometric: false, targetReps: 4, restSec: 90 },
          { blockLabel: 'B2', pairGroup: 'B', exerciseId: 'mu_straight_bar_dip', baseSets: 3, isIsometric: false, targetReps: 8, restSec: 90 },
          ...blockCBaA,
        ],
      };
    }
    return {
      title: 'BA-B · Transition & Press Volume',
      subtitle: 'MU transition control + rows & weighted dips',
      focusSkills: ['muscle_up'],
      specs: [
        { blockLabel: 'A1', pairGroup: 'A', exerciseId: 'mu_transition_neg', baseSets: 4, isIsometric: false, targetReps: isDeload ? 2 : 3, tempo: '4-0-1-0', restSec: 90, skillId: 'muscle_up', rung: 2 },
        { blockLabel: 'A2', pairGroup: 'A', exerciseId: 'db_overhead_press', baseSets: 3, isIsometric: false, targetReps: 10, restSec: 90 },
        { blockLabel: 'B1', pairGroup: 'B', exerciseId: 'fl_row_adv_tuck', baseSets: 3, isIsometric: false, targetReps: 8, restSec: 90 },
        { blockLabel: 'B2', pairGroup: 'B', exerciseId: 'landmine_or_incline_press', baseSets: 3, isIsometric: false, targetReps: 10, restSec: 90 },
        ...blockCBaB,
      ],
    };
  }

  // Default Primary Goal: 'hspu' (with Press HS secondary + FL/BL maintenance)
  if (slotType === 'sa_a') {
    return {
      title: 'SA-A · Press HS & Lever Maint',
      subtitle: 'Straddle press negatives / floats + 1×/wk FL & BL',
      focusSkills: ['press_hs', 'front_lever', 'back_lever'],
      specs: [
        pressPrimarySpec('A1', 'A', 4),
        pressCompanionSpec('A2', 'A', 4),
        skillSpec(profile, 'front_lever', flRung, 'B1', 'B', 3, weekInPhase, isDeload, {
          restMobilityNote: 'Pike Compression — 20s active pulses',
          restMobilityExerciseId: 'mob_pike_compression',
        }),
        skillSpec(profile, 'back_lever', blRung, 'B2', 'B', 3, weekInPhase, isDeload),
        ...blockCSaA,
      ],
    };
  }
  if (slotType === 'sa_b') {
    return {
      title: 'SA-B · Press Volume & Planche',
      subtitle: 'Press HS balance work + straight-arm push conditioning',
      focusSkills: ['press_hs', 'planche'],
      specs: [
        pressPrimarySpec('A1', 'A', 4),
        pressCompanionSpec('A2', 'A', 3),
        skillSpec(profile, 'planche', plRung, 'B1', 'B', 3, weekInPhase, isDeload, {
          restMobilityNote: 'Pancake Stretch — 45s during rest',
          restMobilityExerciseId: 'mob_pancake_stretch',
        }),
        { blockLabel: 'B2', pairGroup: 'B', exerciseId: 'fl_row_adv_tuck', baseSets: 3, isIsometric: false, targetReps: 8, restSec: 90 },
        ...blockCSaB,
      ],
    };
  }
  if (slotType === 'ba_a') {
    return {
      title: 'BA-A · HSPU Primary',
      subtitle: 'Primary vertical push + lever rows & weighted C-block',
      focusSkills: ['hspu', 'handstand'],
      specs: [
        skillSpec(profile, 'hspu', hspuRung, 'A1', 'A', 4, weekInPhase, isDeload, {
          restMobilityNote: 'PNF Couch Stretch — 45s / side',
          restMobilityExerciseId: 'mob_couch_stretch',
        }),
        { blockLabel: 'A2', pairGroup: 'A', exerciseId: phaseNumber >= 3 ? 'fl_row_adv_tuck' : 'fl_row_tuck', baseSets: 4, isIsometric: false, targetReps: 8, restSec: 90 },
        skillSpec(profile, 'handstand', hsRung, 'B1', 'B', 3, weekInPhase, isDeload),
        { blockLabel: 'B2', pairGroup: 'B', exerciseId: 'db_overhead_press', baseSets: 3, isIsometric: false, targetReps: 10, restSec: 90 },
        ...blockCBaA,
      ],
    };
  }
  return {
    title: 'BA-B · HSPU Volume & MU',
    subtitle: 'Secondary vertical press + Muscle-Up & weighted dips',
    focusSkills: ['hspu', 'muscle_up'],
    specs: [
      skillSpec(profile, 'hspu', Math.max(0, hspuRung - 1), 'A1', 'A', 4, weekInPhase, isDeload, {
        restMobilityNote: 'PNF Couch Stretch — 45s / side',
        restMobilityExerciseId: 'mob_couch_stretch',
      }),
      skillSpec(profile, 'muscle_up', muRung, 'A2', 'A', 3, weekInPhase, isDeload),
      { blockLabel: 'B1', pairGroup: 'B', exerciseId: 'landmine_or_incline_press', baseSets: 3, isIsometric: false, targetReps: 10, restSec: 90 },
      { blockLabel: 'B2', pairGroup: 'B', exerciseId: 'fl_row_tuck', baseSets: 3, isIsometric: false, targetReps: 8, restSec: 90 },
      ...blockCBaB,
    ],
  };
}

function buildPhaseGates(
  profile: AthleteProfile,
  phaseNumber: number
): GraduationGate[] {
  const candidates: SkillId[] = [];
  const pushUnique = (skillId?: SkillId) => {
    if (skillId && !candidates.includes(skillId) && getSkillRole(profile, skillId) !== 'off') {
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
    FOOTBALL_TEMPLATES.find((t) => t.id === templateId || t.slotType === templateId) ??
    FOOTBALL_TEMPLATES[0];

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
        sets: 2,
        targetText: '2 × 45s / side',
        isIsometric: true,
        targetHoldSec: 45,
        restSec: 20,
      },
      {
        id: `d${dayIndex}_rest_2`,
        blockLabel: 'M2',
        exerciseId: 'mob_pancake_stretch',
        sets: 2,
        targetText: '2 × 45s',
        isIsometric: true,
        targetHoldSec: 45,
        restSec: 20,
      },
      {
        id: `d${dayIndex}_rest_3`,
        blockLabel: 'M3',
        exerciseId: 'mob_pike_compression',
        sets: 2,
        targetText: '2 × 20s',
        isIsometric: true,
        targetHoldSec: 20,
        restSec: 20,
      },
    ],
    cooldown: cloneScopedPrescriptions(PM_PHYSIO_CHECKLIST, `d${dayIndex}_rest_ph`),
    notes: 'No heavy loading today. Light walking, sleep, and optional hip/shoulder decompression only.',
  };
}

/**
 * Compiles a full 6-phase × 4-week (24-week) SA/BA + GtG + Football program
 * tailored to the athlete's goals, evaluations, intensity mode, schedule overrides,
 * and per-prescription exercise swaps.
 */
export function compileProgram(
  profile: AthleteProfile,
  dayScheduleOverride?: Partial<Record<DayIndex, DaySlotType>>,
  exerciseOverrides?: Record<string, string>
): CompiledProgram {
  const primaryName = SKILL_LADDERS[profile.primaryGoal]?.name ?? profile.primaryGoal;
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
    const isDeload = weekInPhase === 4;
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
        isDeload
      );

      const prescriptions = raw.specs.map((spec) =>
        finalizePrescription(
          spec,
          weekNumber,
          slotType,
          profile.intensityMode,
          isDeload,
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
          ? 'Automatic Phase Deload: ~40% fewer working sets, keep intensity crisp and stop well shy of failure.'
          : 'Paired sets A1/A2, B1/B2, C1/C2 · 90s rest between exercises (3+ min recovery per pattern).',
      };
    }

    weeks.push({
      weekNumber,
      label: isDeload
        ? `Week ${weekNumber} · Deload`
        : `Week ${weekNumber} · P${phaseNumber}W${weekInPhase}`,
      phaseNumber,
      isDeload,
      volumeMultiplier,
      intensityNote: isDeload
        ? 'Deload week: -40% working sets, preserve clean target intensity.'
        : profile.intensityMode === 'cervical_safe'
          ? 'Cervical-safe mode active: axial inverted loads swapped.'
          : profile.intensityMode === 'moderate'
            ? 'Moderate mode: -1 working set per exercise, crisp effort.'
            : '100% Full Send prescribed volume.',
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
