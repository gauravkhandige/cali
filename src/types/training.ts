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

export type TabId = 'workout' | 'gtg' | 'program' | 'evaluate';

export type SessionFeel = 'crisp' | 'solid' | 'grind';

export type SessionFeedback = 'too_easy' | 'dialed_in' | 'too_hard' | 'tight';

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
  evaluatedAt: string;
  notes?: string;
  dateUnlocked?: string;
  wristComfort?: number;
  hsWobble?: 'low' | 'med' | 'high';
}

export interface AthleteProfile {
  name?: string;
  goals: Record<SkillId, GoalConfig>;
  primaryGoal: PrimaryGoalId;
  secondaryGoal?: PrimaryGoalId | null;
  intensityMode: IntensityMode;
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
  isIsometric: boolean;
  targetHoldSec?: number;
  targetReps?: number;
  pairGroup?: 'A' | 'B' | 'C';
  restMobilityNote?: string;
  restMobilityExerciseId?: string;
  skillId?: SkillId;
  rung?: number;
  bandAssistance?: string;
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
  notes?: string;
  weekNumber?: number;
  phaseNumber?: number;
  sessionFeel?: SessionFeel;
  sessionFeedback?: SessionFeedback;
  completedAtMs?: number;
  updatedAtMs: number;
}

export interface PersistedState {
  schemaVersion: number;
  profile: AthleteProfile;
  currentWeek: number;
  activeTab: TabId;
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
  ignoredInterferenceIds?: string[];
  evaluationHistory?: SkillPrEntry[];
  pinnedExerciseIds?: string[];
  tempDayOverrides?: Record<string, DaySlotType>;
  lastExportedAt?: string;
  updatedAt: string;
}

export interface PrilepinResult {
  maxValue: number;
  isIsometric: boolean;
  intensityZone: 'strength' | 'power' | 'endurance' | 'grease_the_groove';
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

export interface HeatmapDay {
  dateKey: string;
  count: number;
  level: 0 | 1 | 2 | 3 | 4;
  isToday: boolean;
  hasWorkout: boolean;
  hasGtg: boolean;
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

export type CoachingStatus =
  | 'progressing'
  | 'stalled'
  | 'fatigued'
  | 'ready'
  | 'baseline';

export type CuratedTrackId =
  | 'hspu_press'
  | 'press_hs_balance'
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

export interface SkillPrEntry {
  id: string;
  skillId: SkillId;
  rung: number;
  maxHoldSec?: number;
  maxReps?: number;
  dateKey: string;
  isPR: boolean;
}

export interface BackupPreview {
  schemaVersion: number;
  skillsEvaluated: number;
  workoutLogs: number;
  gtgEntries: number;
  prEntries: number;
  updatedAt: string;
}

export interface ClimbPoint {
  dateKey: string;
  skillId: SkillId;
  rung: number;
  met: boolean;
  label: string;
}
