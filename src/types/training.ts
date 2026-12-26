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

export type TabId = 'today' | 'gtg' | 'evaluate' | 'roadmap' | 'football';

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
  setupCues: string[];
  executionCues: string[];
  formCues: string[];
  neckSafetyCue?: string;
  youtubeQuery: string;
  cervicalSafeSwapId?: string;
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
  evaluatedAt: string;
  notes?: string;
}

export interface AthleteProfile {
  name?: string;
  goals: Record<SkillId, GoalConfig>;
  primaryGoal: PrimaryGoalId;
  secondaryGoal?: PrimaryGoalId;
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

export interface Prescription {
  id: string;
  blockLabel: string;
  exerciseId: string;
  sets: number;
  targetText: string;
  isIsometric: boolean;
  targetHoldSec?: number;
  targetReps?: number;
  restSec: number;
  tempo?: string;
  rpeTarget?: string;
  pairGroup?: string;
  restMobilityNote?: string;
  restMobilityExerciseId?: string;
  skillId?: SkillId;
  rung?: number;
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
  warmup?: Prescription[];
  prescriptions: Prescription[];
  cooldown?: Prescription[];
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
  minSpacingMinutes: number;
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
  audioMuted: boolean;
  lastOpenedDateKey: string;
  dayScheduleOverride?: Partial<Record<DayIndex, DaySlotType>>;
  exerciseOverrides?: Record<string, string>;
  gateChecks?: Record<string, boolean>;
  physioChecks?: Record<string, Record<string, boolean>>;
  wakeLockEnabled?: boolean;
  autoStartRestTimer?: boolean;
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
  restSec: number;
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
  warmup?: Prescription[];
  prescriptions: Prescription[];
  notes?: string;
}
