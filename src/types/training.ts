export const STORAGE_KEY = 'calisthenics_os_v1';
export const SCHEMA_VERSION = 1;

export type SkillId =
  | 'hspu'
  | 'press_hs'
  | 'front_lever'
  | 'planche'
  | 'back_lever'
  | 'handstand'
  | 'muscle_up';

export type PrimaryGoalId =
  | 'hspu'
  | 'press_hs'
  | 'front_lever'
  | 'planche'
  | 'muscle_up';

export type GoalRole = 'primary' | 'secondary' | 'maintenance' | 'gtg' | 'off';

export type IntensityMode = 'full' | 'moderate' | 'cervical_safe';

export type DayIndex = 0 | 1 | 2 | 3 | 4 | 5 | 6;

export type TabId = 'today' | 'plan' | 'skills';

export type EquipmentProfileMode = 'gym' | 'home';

export type BottleneckId =
  | 'bottom_sticking_point'
  | 'overhead_pressing_force'
  | 'freestanding_balance'
  | 'hip_flexor_compression'
  | 'shoulder_protraction_lean'
  | 'handstand_line_stability'
  | 'scapular_depression_lockout'
  | 'dynamic_pulling_force'
  | 'midline_pelvic_tension'
  | 'sa_lean_tendon_tolerance'
  | 'ba_pushing_carryover'
  | 'explosive_high_pull'
  | 'false_grip_transition';

export interface BottleneckOption {
  id: BottleneckId;
  skillId: PrimaryGoalId;
  label: string;
  shortLabel: string;
  summary: string;
  blockBFocus: string;
  blockCFocus: string;
  mobilityFocus: string;
}

export type CoachCheckIn = 'easy' | 'clean' | 'form_broke' | 'stuck_limiter' | 'tight';

export type FormFaultId =
  | 'elbows_bent'
  | 'shoulders_sank'
  | 'hips_piked_sagged'
  | 'wrists_tendons';

export interface ActiveFormCue {
  fault: FormFaultId;
  cue: string;
  updatedAtMs?: number;
}

export type CoachMode = 'bridge' | 'build' | 'ready_to_advance';

export type StrengthConfidence = 'low' | 'medium' | 'high';

export type StrengthSignalType =
  | 'micro_step_down'
  | 'micro_step_up'
  | 'seam_cross_down'
  | 'seam_cross_up'
  | 'easier_rung'
  | 'harder_rung'
  | 'band_increase'
  | 'band_decrease'
  | 'form_broke'
  | 'clean_session'
  | 'sets_complete'
  | 'easy'
  | 'tissue_tight';

export interface StrengthSignal {
  type: StrengthSignalType;
  delta: number;
  timestampMs: number;
  dateKey?: string;
  note?: string;
}

export interface SkillStrengthState {
  skillId: SkillId;
  hardScore: number;
  softScore: number;
  confidence: StrengthConfidence;
  recentSignals: StrengthSignal[];
  tissueProtected?: boolean;
  updatedAtMs: number;
}

export interface CoachPlan {
  skillId: SkillId;
  mode: CoachMode;
  hardScore: number;
  softScore: number;
  blendedScore: number;
  confidence: StrengthConfidence;
  currentRung: number;
  microStepIndex: number;
  microStepTotal: number;
  headline: string;
  bestPathSummary: string;
  recommendedAction: string;
  bottleneckHint: string;
  useClusterHolds: boolean;
  shouldSteerAccessories: boolean;
  nextMilestone?: string;
}

export interface MicroStepDosing {
  skillId: SkillId;
  rung: number;
  stepIndex: number;
  stepLabel: string;
  bandHint?: BandLevel;
  bandLabel?: string;
  heightCue?: string;
  tempoOrHoldOverride?: string;
  setsOverride?: number;
  repsOrHoldLabel?: string;
  clusterHoldFormat?: string;
  isClusterHold: boolean;
  leanCmHint?: number;
  notes?: string;
}

export interface StepRailResult {
  changed: boolean;
  skillId: SkillId;
  direction: -1 | 1;
  prevRung: number;
  nextRung: number;
  prevStepIndex: number;
  nextStepIndex: number;
  prevExerciseId: string;
  nextExerciseId: string;
  crossedRung: boolean;
  nextState: PersistedState;
  summary: string;
  reason?: string;
}

export type BandLevel = 'heavy' | 'medium' | 'light' | 'none';

export type ExerciseCategory =
  | 'sa_push'
  | 'sa_pull'
  | 'sa_skill'
  | 'ba_push'
  | 'ba_pull'
  | 'ba_legs'
  | 'core'
  | 'mobility'
  | 'prehab'
  | 'football'
  | 'gtg';

export type EquipmentTag =
  | 'floor'
  | 'wall'
  | 'bar'
  | 'rings'
  | 'parallettes'
  | 'box'
  | 'bench'
  | 'band'
  | 'dumbbell'
  | 'none';

export interface Point {
  x: number;
  y: number;
}

export interface PoseJoints {
  head: Point;
  neck: Point;
  shoulder: Point;
  elbow: Point;
  wrist: Point;
  hip: Point;
  knee: Point;
  ankle: Point;
  backShoulder?: Point;
  backElbow?: Point;
  backWrist?: Point;
  backHip?: Point;
  backKnee?: Point;
  backAnkle?: Point;
}

export interface MotionArrow {
  from: Point;
  to: Point;
  curve?: Point;
  color?: 'green' | 'amber' | 'cyan' | 'orange' | 'purple' | 'emerald' | string;
  label?: string;
  bidirectional?: boolean;
}

export interface DiagramProps {
  wall?: 'left' | 'right';
  parallettes?: boolean | { leftX: number; rightX?: number };
  barY?: number;
  box?: { x: number; y: number; w: number; h: number };
  bench?: { x: number; y: number; w: number; h: number };
  dumbbell?: boolean;
  band?: {
    anchor: Point;
    target?: Point;
    style?: 'pull' | 'push' | 'waist' | 'lateral';
  };
  rings?: {
    anchorY?: number;
    strapX?: number;
    rightStrapX?: number;
  };
  weightBelt?: boolean | { kg?: number };
  foot?: {
    angleDeg?: number;
    backAngleDeg?: number;
  };
  comPlumb?: boolean | { x?: number };
  annotations?: Array<{
    x: number;
    y: number;
    text: string;
    color?: string;
  }>;
}

export interface DiagramFrame {
  label?: string;
  joints: PoseJoints;
  arrows?: MotionArrow[];
  highlightJoints?: Array<keyof PoseJoints>;
}

export interface ExerciseDiagramSpec {
  groundY: 102;
  props?: DiagramProps;
  frames: [DiagramFrame, DiagramFrame];
}

export interface ExerciseMedia {
  url: string;
  type: 'gif' | 'webp';
  source: string;
  verified: boolean;
}

export interface ExerciseDef {
  id: string;
  name: string;
  shortName: string;
  category: ExerciseCategory;
  skillId?: SkillId;
  rung?: number;
  isIsometric: boolean;
  equipment: EquipmentTag[];
  defaultCue: string;
  keyCue: string;
  progressionTrigger: string;
  defaultRole: string;
  stopRule: string;
  unlockRule: string;
  microSteps?: string[];
  defaultTempoOrHold: string;
  defaultIntensity: string;
  methodologyTag?: string;
  bandHint?: string;
  setupCues: string[];
  executionCues: string[];
  formCues: string[];
  neckSafetyCue?: string;
  youtubeQuery: string;
  cervicalSafeSwapId?: string;
  altSwapIds?: string[];
  contraindications?: string[];
  gripTag?:
    | 'false_grip'
    | 'pronated'
    | 'supinated'
    | 'neutral'
    | 'floor_palms'
    | 'parallettes';
  media?: ExerciseMedia;
  diagram: ExerciseDiagramSpec;
}

export interface SkillLadderRung {
  rung: number;
  exerciseId: string;
  label: string;
  isIsometric: boolean;
  graduationTarget: string;
  targetHoldSec?: number;
  targetReps?: number;
  minSets?: number;
  prerequisites?: string;
  microSteps: string[];
}

export interface SkillLadder {
  skillId: SkillId;
  name: string;
  shortName: string;
  domain: 'sa' | 'ba' | 'hybrid';
  primaryGoalEligible: boolean;
  rungs: SkillLadderRung[];
}

export interface GoalConfig {
  skillId: SkillId;
  role: GoalRole;
  priority?: number;
}

export interface AthleteBenchmarks {
  maxPullUps?: number;
  maxDips?: number;
  maxPushUps?: number;
  wallHandstandSec?: number;
  freestandingHandstandSec?: number;
  hollowBodyHoldSec?: number;
  lSitHoldSec?: number;
  pikePushUpReps?: number;
  wallHspuReps?: number;
  skinTheCatReps?: number;
  ringSupportHoldSec?: number;
  germanHangSec?: number;
  deadHangSec?: number;
  weightedPullUpKg?: number;
  weightedPullUpReps?: number;
  weightedDeclinePushUpKg?: number;
  weightedDipKg?: number;
  weightedDipReps?: number;
  hsCatchRatePct?: number;
  canStraddlePressLift?: boolean;
  hipFlexorTight?: boolean;
  hamstringsFlexible?: boolean;
}

export interface SkillEvaluation {
  skillId: SkillId;
  currentRung: number;
  maxHoldSec?: number;
  maxReps?: number;
  rpe?: number;
  cleanForm?: boolean;
  readyToGraduate?: boolean;
  bandLevel?: BandLevel;
  plancheLeanCm?: number;
  evaluatedAt: string;
}

export interface AthleteProfile {
  name?: string;
  goals: Record<SkillId, GoalConfig>;
  primaryGoal: PrimaryGoalId;
  secondaryGoal?: PrimaryGoalId | null;
  intensityMode: IntensityMode;
  closedLegMode?: boolean;
  bottlenecks?: Partial<Record<PrimaryGoalId, BottleneckId>>;
  equipmentAvailable: EquipmentTag[];
  benchmarks: AthleteBenchmarks;
  evaluations: Partial<Record<SkillId, SkillEvaluation>>;
  footballDays: DayIndex[];
  matchDay: DayIndex | null;
  sessionsPerWeek?: number;
  programStartDate: string;
  updatedAt: string;
}

export interface ExercisePrescription {
  id: string;
  blockLabel: string;
  exerciseId: string;
  name: string;
  sets: number;
  setsReps: string;
  tempoOrHold: string;
  intensity: string;
  restCue: string;
  keyCue: string;
  progressionTrigger: string;
  role: string;
  stopRule: string;
  unlockRule: string;
  microStepLabel?: string;
  isIsometric: boolean;
  targetHoldSec?: number;
  targetReps?: number;
  pairGroup?: 'A' | 'B' | 'C';
  restMobilityNote?: string;
  restMobilityExerciseId?: string;
  skillId?: SkillId;
  rung?: number;
  bandAssistance?: string;
  comboBreakdown?: string[];
  gripCue?: string;
}

export type DaySlotType =
  | 'sa_a'
  | 'ba_a'
  | 'sa_b'
  | 'ba_b'
  | 'football_match'
  | 'football_a'
  | 'football_b'
  | 'rest';

export interface WorkoutDayPlan {
  dayIndex: DayIndex;
  slotType: DaySlotType;
  title: string;
  sessionIntent: string;
  subtitle?: string;
  accent: 'sa' | 'ba' | 'football' | 'gtg' | 'deload' | 'muted';
  estimatedMinutes: number;
  focusSkills?: SkillId[];
  warmup?: ExercisePrescription[];
  prescriptions: ExercisePrescription[];
  cooldown?: ExercisePrescription[];
  notes?: string;
}

export interface GraduationGate {
  id: string;
  skillId: SkillId;
  fromRung: number;
  toRung: number;
  criterion: string;
  targetHoldSec?: number;
  targetReps?: number;
  minSets?: number;
  met?: boolean;
}

export interface WeekPlan {
  weekNumber: number;
  label: string;
  phaseNumber: number;
  waveStage: 'accumulation' | 'volume' | 'peak' | 'deload';
  waveTitle: string;
  isDeload: boolean;
  volumeMultiplier: number;
  intensityNote?: string;
  days: Record<DayIndex, WorkoutDayPlan>;
}

export interface PhasePlan {
  phaseNumber: number;
  title: string;
  subtitle: string;
  weekStart: number;
  weekEnd: number;
  focusSummary: string;
  deloadWeeks: number[];
  graduationGates: GraduationGate[];
}

export interface CompiledProgram {
  schemaVersion: number;
  generatedAt: string;
  primaryGoal: PrimaryGoalId;
  secondaryGoal?: PrimaryGoalId;
  intensityMode: IntensityMode;
  totalWeeks: number;
  phases: PhasePlan[];
  weeks: WeekPlan[];
}

export interface GtGSkillItem {
  id: string;
  skillId: SkillId;
  exerciseId: string;
  label: string;
  isIsometric: boolean;
  dailyTargetSets: number;
  targetHoldSec?: number;
  targetReps?: number;
  spacingHint: string;
  maxRpe: number;
  cue?: string;
  enabled: boolean;
}

export interface GtGLogEntry {
  id: string;
  itemId: string;
  exerciseId: string;
  dateKey: string;
  timestampMs: number;
  holdSec?: number;
  reps?: number;
  rpe?: number;
  clean?: boolean;
}

export interface SetLogEntry {
  exerciseId: string;
  prescriptionId: string;
  setIndex: number;
  completed: boolean;
  holdSec?: number;
  reps?: number;
  rpe?: number;
  timestampMs: number;
}

export interface DayWorkoutLog {
  dateKey: string;
  slotType: DaySlotType;
  completed: boolean;
  sets: Record<string, SetLogEntry[]>;
  weekNumber?: number;
  phaseNumber?: number;
  updatedAtMs: number;
}

export type ReadinessPreset = 'fresh' | 'tired' | 'tendons_tender' | 'neck_tight';

export type SkipDayMode = 'shift_forward' | 'park_rest' | 'clean_skip';

export interface SkippedDayRecord {
  dateKey: string;
  weekNumber: number;
  dayIndex: DayIndex;
  originalSlotType: DaySlotType;
  mode: SkipDayMode;
  movedToDateKey?: string;
  movedToDayIndex?: DayIndex;
  previousDateOverride?: DaySlotType;
  previousMovedOverride?: DaySlotType;
  previousScheduleSnapshot?: Record<string, DaySlotType>;
  timestampMs: number;
}

export type TendonArea = 'elbows' | 'wrists' | 'shoulders' | 'neck';

export interface TendonFreshnessItem {
  area: TendonArea;
  label: string;
  status: 'fresh' | 'moderate' | 'loaded';
  note: string;
}

export interface PersistedState {
  schemaVersion: number;
  profile: AthleteProfile;
  currentWeek: number;
  activeTab: TabId;
  equipmentProfileMode?: EquipmentProfileMode;
  selectedDayIndex?: DayIndex;
  workoutLogs: Record<string, DayWorkoutLog>;
  gtgItems: GtGSkillItem[];
  gtgLogs: Record<string, GtGLogEntry[]>;
  footballTemplateId: string;
  lastOpenedDateKey: string;
  dayScheduleOverride?: Partial<Record<DayIndex, DaySlotType>>;
  exerciseOverrides?: Record<string, string>;
  slotOverrides?: Record<string, string>;
  bandLevels?: Partial<Record<SkillId, BandLevel>>;
  gateChecks?: Record<string, boolean>;
  physioChecks?: Record<string, Record<string, boolean>>;
  gtgFullOverrideDates?: string[];
  gtgIncludeOverrideKeys?: string[];
  ignoredInterferenceIds?: string[];
  pinnedExerciseIds?: string[];
  tempDayOverrides?: Record<string, DaySlotType>;
  microStepIndex?: Partial<Record<string, number>>;
  coachCheckIns?: Record<string, CoachCheckIn>;
  activeFormCue?: Partial<Record<SkillId, ActiveFormCue>>;
  skillStrength?: Partial<Record<SkillId, SkillStrengthState>>;
  skippedDays?: Record<string, SkippedDayRecord>;
  readinessOverrides?: Record<string, ReadinessPreset>;
  dismissedReadinessDates?: string[];
  dismissedRepeatWeekKeys?: string[];
  lastExportedAt?: string;
  updatedAt: string;
}

export interface PrilepinResult {
  maxValue: number;
  isIsometric: boolean;
  intensityZone:
    | 'strength'
    | 'power'
    | 'endurance'
    | 'grease_the_groove'
    | 'eccentric';
  sets: number;
  perSetTarget: number;
  totalVolume: number;
  targetPct: number;
  restCue: string;
  label: string;
}

export interface FootballTemplate {
  id: string;
  name: string;
  shortName: string;
  description: string;
  slotType: 'football_match' | 'football_a' | 'football_b';
  durationMinutes: number;
  intensity: 'low' | 'moderate' | 'high';
  warmup?: ExercisePrescription[];
  prescriptions: ExercisePrescription[];
  notes?: string;
}

export interface ScheduleWarning {
  id?: string;
  severity: 'warn' | 'info';
  dayIndices: DayIndex[];
  title: string;
  detail: string;
  suggestedAction?:
    | { type: 'swap'; dayA: DayIndex; dayB: DayIndex }
    | { type: 'assign'; dayIndex: DayIndex; slotType: DaySlotType };
}

export interface WeeklyLoadMap {
  straightArm: number;
  bentArm: number;
  core: number;
  lowerFootball: number;
  cervical: number;
  pushPullRatio: number;
  totalSets: number;
  days: Record<DayIndex, { sa: number; ba: number; football: number; physio: number }>;
}

export interface WavePoint {
  weekNumber: number;
  phaseNumber: number;
  waveStage: 'accumulation' | 'volume' | 'peak' | 'deload';
  totalSets: number;
  isDeload: boolean;
  avgIntensityScore: number;
}

export interface SkillPrereqChip {
  label: string;
  kind: 'strength' | 'mobility';
  met: boolean;
  detail: string;
}

export type CuratedTrackId =
  | 'hspu_press'
  | 'press_hs_balance'
  | 'press_hs_hspu'
  | 'front_lever_mu'
  | 'planche_hspu'
  | 'minimal_gear'
  | 'in_season_football';

export interface CuratedTrack {
  id: CuratedTrackId;
  name: string;
  shortLabel: string;
  description: string;
  primaryGoal: PrimaryGoalId;
  secondaryGoal: PrimaryGoalId | null;
  roles: Partial<Record<SkillId, GoalRole>>;
  equipmentOverride?: EquipmentTag[];
  scheduleOverride?: Partial<Record<DayIndex, DaySlotType>>;
}

export interface BackupPreview {
  schemaVersion: number;
  skillsEvaluated: number;
  workoutLogs: number;
  gtgEntries: number;
  updatedAt: string;
}
