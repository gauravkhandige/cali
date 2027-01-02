import type {
  DiagramFrame,
  DiagramProps,
  ExerciseCategory,
  ExerciseDef,
  ExerciseMedia,
  MotionArrow,
  Point,
  PoseJoints,
  SkillId,
  EquipmentTag,
} from '../types/training';
import { SKILL_LADDERS } from './skillLadders';

// ---------------------------------------------------------------------------
// Parametric Biomechanical Pose Engine (viewBox="0 0 160 120", groundY = 102)
// Segment ranges required by AGENTS.md:
//   torso: 28–32 | upperArm: 16–18 | forearm: 15–17
//   thigh: 19–22 | shin: 18–21 | neck: 4–6 | head: 5–7
// ---------------------------------------------------------------------------

const GROUND_Y = 102 as const;
const PARALLETTE_Y = 92;

const DEF_TORSO = 29;
const DEF_UARM = 16.5;
const DEF_FARM = 15.8;
const DEF_THIGH = 20;
const DEF_SHIN = 19;
const DEF_NECK = 4.6;
const DEF_HEAD = 5.6;

function r1(v: number): number {
  return Math.round(v * 100) / 100;
}

function pt(x: number, y: number): Point {
  return { x: r1(x), y: r1(y) };
}

/** SVG polar vector: 0° = right (+x), 90° = down (+y), -90° = up (-y), 180° = left (-x) */
function polar(origin: Point, len: number, deg: number): Point {
  const rad = (deg * Math.PI) / 180;
  return pt(origin.x + Math.cos(rad) * len, origin.y + Math.sin(rad) * len);
}

/** 2-bone analytical inverse kinematics (exact segment lengths l1, l2). */
function solveIK2(
  start: Point,
  target: Point,
  l1: number,
  l2: number,
  bendSign: 1 | -1 = 1,
): Point {
  const dx = target.x - start.x;
  const dy = target.y - start.y;
  const rawD = Math.hypot(dx, dy);
  const minD = Math.abs(l1 - l2) + 0.05;
  const maxD = l1 + l2 - 0.05;
  const d = Math.max(minD, Math.min(maxD, rawD || minD));
  const ux = rawD > 1e-6 ? dx / rawD : 1;
  const uy = rawD > 1e-6 ? dy / rawD : 0;
  const a = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, l1 * l1 - a * a));
  const mx = start.x + a * ux;
  const my = start.y + a * uy;
  return pt(mx + bendSign * (-uy) * h, my + bendSign * ux * h);
}

/** Snap an IK chain end point cleanly while keeping bone lengths exact when reachable. */
function legIK(
  hip: Point,
  ankle: Point,
  bendSign: 1 | -1 = 1,
  thigh = DEF_THIGH,
  shin = DEF_SHIN,
): { knee: Point; ankle: Point } {
  const knee = solveIK2(hip, ankle, thigh, shin, bendSign);
  const d = Math.hypot(ankle.x - hip.x, ankle.y - hip.y);
  if (d >= Math.abs(thigh - shin) && d <= thigh + shin) {
    return { knee, ankle: pt(ankle.x, ankle.y) };
  }
  const ang = (Math.atan2(ankle.y - knee.y, ankle.x - knee.x) * 180) / Math.PI;
  return { knee, ankle: polar(knee, shin, ang) };
}

function armIK(
  shoulder: Point,
  wrist: Point,
  bendSign: 1 | -1 = 1,
  upper = DEF_UARM,
  fore = DEF_FARM,
): { elbow: Point; wrist: Point } {
  const elbow = solveIK2(shoulder, wrist, upper, fore, bendSign);
  const d = Math.hypot(wrist.x - shoulder.x, wrist.y - shoulder.y);
  if (d >= Math.abs(upper - fore) && d <= upper + fore) {
    return { elbow, wrist: pt(wrist.x, wrist.y) };
  }
  const ang = (Math.atan2(wrist.y - elbow.y, wrist.x - elbow.x) * 180) / Math.PI;
  return { elbow, wrist: polar(elbow, fore, ang) };
}

interface Segs {
  torso?: number;
  upper?: number;
  fore?: number;
  thigh?: number;
  shin?: number;
  neck?: number;
  head?: number;
}

interface FKFromWristOpts {
  wrist: Point;
  foreDeg: number;
  upperDeg: number;
  torsoDeg: number;
  neckDeg?: number;
  headDeg?: number;
  thighDeg?: number;
  shinDeg?: number;
  backThighDeg?: number;
  backShinDeg?: number;
  backHipOffset?: Point;
  ankleTarget?: Point;
  ankleBend?: 1 | -1;
  backAnkleTarget?: Point;
  backAnkleBend?: 1 | -1;
  backArm?: { shoulderOffset?: Point; elbowDeg: number; wristDeg: number };
  segs?: Segs;
}

/** Build pose anchored exactly at `wrist` (floor / parallettes / pull-up bar). */
function poseFromWrist(o: FKFromWristOpts): PoseJoints {
  const s = o.segs ?? {};
  const tL = s.torso ?? DEF_TORSO;
  const uL = s.upper ?? DEF_UARM;
  const fL = s.fore ?? DEF_FARM;
  const thL = s.thigh ?? DEF_THIGH;
  const shL = s.shin ?? DEF_SHIN;
  const nL = s.neck ?? DEF_NECK;
  const hL = s.head ?? DEF_HEAD;

  const wrist = pt(o.wrist.x, o.wrist.y);
  const elbow = polar(wrist, fL, o.foreDeg);
  const shoulder = polar(elbow, uL, o.upperDeg);
  const neckDeg = o.neckDeg ?? o.torsoDeg + 180;
  const neck = polar(shoulder, nL, neckDeg);
  const head = polar(neck, hL, o.headDeg ?? neckDeg);
  const hip = polar(shoulder, tL, o.torsoDeg);

  let knee: Point;
  let ankle: Point;
  if (o.ankleTarget) {
    const leg = legIK(hip, o.ankleTarget, o.ankleBend ?? 1, thL, shL);
    knee = leg.knee;
    ankle = leg.ankle;
  } else {
    knee = polar(hip, thL, o.thighDeg ?? 0);
    ankle = polar(knee, shL, o.shinDeg ?? 0);
  }

  const out: PoseJoints = { head, neck, shoulder, elbow, wrist, hip, knee, ankle };

  if (o.backAnkleTarget || (o.backThighDeg !== undefined && o.backShinDeg !== undefined)) {
    const bHip = o.backHipOffset
      ? pt(hip.x + o.backHipOffset.x, hip.y + o.backHipOffset.y)
      : hip;
    if (o.backHipOffset) out.backHip = bHip;
    if (o.backAnkleTarget) {
      const bLeg = legIK(bHip, o.backAnkleTarget, o.backAnkleBend ?? 1, thL, shL);
      out.backKnee = bLeg.knee;
      out.backAnkle = bLeg.ankle;
    } else {
      const bKnee = polar(bHip, thL, o.backThighDeg!);
      out.backKnee = bKnee;
      out.backAnkle = polar(bKnee, shL, o.backShinDeg!);
    }
  }

  if (o.backArm) {
    const bs = o.backArm.shoulderOffset
      ? pt(shoulder.x + o.backArm.shoulderOffset.x, shoulder.y + o.backArm.shoulderOffset.y)
      : shoulder;
    if (o.backArm.shoulderOffset) out.backShoulder = bs;
    const be = polar(bs, uL, o.backArm.elbowDeg);
    out.backElbow = be;
    out.backWrist = polar(be, fL, o.backArm.wristDeg);
  }

  return out;
}

interface FKFromAnkleOpts {
  ankle: Point;
  shinDeg: number;
  thighDeg: number;
  torsoDeg: number;
  neckDeg?: number;
  headDeg?: number;
  upperDeg?: number;
  foreDeg?: number;
  wristTarget?: Point;
  wristBend?: 1 | -1;
  backAnkleTarget?: Point;
  backAnkleBend?: 1 | -1;
  backHipOffset?: Point;
  backLegAngles?: { thighDeg: number; shinDeg: number };
  backArm?: { shoulderOffset?: Point; upperDeg: number; foreDeg: number };
  segs?: Segs;
}

/** Build pose anchored exactly at `ankle` (standing / squatting / jumping / lunge). */
function poseFromAnkle(o: FKFromAnkleOpts): PoseJoints {
  const s = o.segs ?? {};
  const tL = s.torso ?? DEF_TORSO;
  const uL = s.upper ?? DEF_UARM;
  const fL = s.fore ?? DEF_FARM;
  const thL = s.thigh ?? DEF_THIGH;
  const shL = s.shin ?? DEF_SHIN;
  const nL = s.neck ?? DEF_NECK;
  const hL = s.head ?? DEF_HEAD;

  const ankle = pt(o.ankle.x, o.ankle.y);
  const knee = polar(ankle, shL, o.shinDeg);
  const hip = polar(knee, thL, o.thighDeg);
  const shoulder = polar(hip, tL, o.torsoDeg);
  const neckDeg = o.neckDeg ?? o.torsoDeg;
  const neck = polar(shoulder, nL, neckDeg);
  const head = polar(neck, hL, o.headDeg ?? neckDeg);

  let elbow: Point;
  let wrist: Point;
  if (o.wristTarget) {
    const a = armIK(shoulder, o.wristTarget, o.wristBend ?? 1, uL, fL);
    elbow = a.elbow;
    wrist = a.wrist;
  } else {
    elbow = polar(shoulder, uL, o.upperDeg ?? 90);
    wrist = polar(elbow, fL, o.foreDeg ?? 90);
  }

  const out: PoseJoints = { head, neck, shoulder, elbow, wrist, hip, knee, ankle };

  if (o.backAnkleTarget || o.backLegAngles) {
    const bHip = o.backHipOffset
      ? pt(hip.x + o.backHipOffset.x, hip.y + o.backHipOffset.y)
      : hip;
    if (o.backHipOffset) out.backHip = bHip;
    if (o.backAnkleTarget) {
      const bLeg = legIK(bHip, o.backAnkleTarget, o.backAnkleBend ?? 1, thL, shL);
      out.backKnee = bLeg.knee;
      out.backAnkle = bLeg.ankle;
    } else if (o.backLegAngles) {
      const bk = polar(bHip, thL, o.backLegAngles.thighDeg);
      out.backKnee = bk;
      out.backAnkle = polar(bk, shL, o.backLegAngles.shinDeg);
    }
  }

  if (o.backArm) {
    const bs = o.backArm.shoulderOffset
      ? pt(shoulder.x + o.backArm.shoulderOffset.x, shoulder.y + o.backArm.shoulderOffset.y)
      : shoulder;
    if (o.backArm.shoulderOffset) out.backShoulder = bs;
    const be = polar(bs, uL, o.backArm.upperDeg);
    out.backElbow = be;
    out.backWrist = polar(be, fL, o.backArm.foreDeg);
  }

  return out;
}

interface FKFromHipOpts {
  hip: Point;
  torsoDeg: number;
  neckDeg?: number;
  headDeg?: number;
  thighDeg?: number;
  shinDeg?: number;
  upperDeg?: number;
  foreDeg?: number;
  wristTarget?: Point;
  wristBend?: 1 | -1;
  ankleTarget?: Point;
  ankleBend?: 1 | -1;
  backHipOffset?: Point;
  backLegAngles?: { thighDeg: number; shinDeg: number };
  backAnkleTarget?: Point;
  backAnkleBend?: 1 | -1;
  backArm?: { shoulderOffset?: Point; upperDeg: number; foreDeg: number };
  segs?: Segs;
}

/** Build pose anchored exactly at `hip` (seated, pancake, pike, supine bench, plank). */
function poseFromHip(o: FKFromHipOpts): PoseJoints {
  const s = o.segs ?? {};
  const tL = s.torso ?? DEF_TORSO;
  const uL = s.upper ?? DEF_UARM;
  const fL = s.fore ?? DEF_FARM;
  const thL = s.thigh ?? DEF_THIGH;
  const shL = s.shin ?? DEF_SHIN;
  const nL = s.neck ?? DEF_NECK;
  const hL = s.head ?? DEF_HEAD;

  const hip = pt(o.hip.x, o.hip.y);
  const shoulder = polar(hip, tL, o.torsoDeg);
  const neckDeg = o.neckDeg ?? o.torsoDeg;
  const neck = polar(shoulder, nL, neckDeg);
  const head = polar(neck, hL, o.headDeg ?? neckDeg);

  let elbow: Point;
  let wrist: Point;
  if (o.wristTarget) {
    const a = armIK(shoulder, o.wristTarget, o.wristBend ?? 1, uL, fL);
    elbow = a.elbow;
    wrist = a.wrist;
  } else {
    elbow = polar(shoulder, uL, o.upperDeg ?? 90);
    wrist = polar(elbow, fL, o.foreDeg ?? 90);
  }

  let knee: Point;
  let ankle: Point;
  if (o.ankleTarget) {
    const leg = legIK(hip, o.ankleTarget, o.ankleBend ?? 1, thL, shL);
    knee = leg.knee;
    ankle = leg.ankle;
  } else {
    knee = polar(hip, thL, o.thighDeg ?? 0);
    ankle = polar(knee, shL, o.shinDeg ?? 0);
  }

  const out: PoseJoints = { head, neck, shoulder, elbow, wrist, hip, knee, ankle };

  if (o.backAnkleTarget || o.backLegAngles) {
    const bHip = o.backHipOffset
      ? pt(hip.x + o.backHipOffset.x, hip.y + o.backHipOffset.y)
      : hip;
    if (o.backHipOffset) out.backHip = bHip;
    if (o.backAnkleTarget) {
      const bLeg = legIK(bHip, o.backAnkleTarget, o.backAnkleBend ?? 1, thL, shL);
      out.backKnee = bLeg.knee;
      out.backAnkle = bLeg.ankle;
    } else if (o.backLegAngles) {
      const bk = polar(bHip, thL, o.backLegAngles.thighDeg);
      out.backKnee = bk;
      out.backAnkle = polar(bk, shL, o.backLegAngles.shinDeg);
    }
  }

  if (o.backArm) {
    const bs = o.backArm.shoulderOffset
      ? pt(shoulder.x + o.backArm.shoulderOffset.x, shoulder.y + o.backArm.shoulderOffset.y)
      : shoulder;
    if (o.backArm.shoulderOffset) out.backShoulder = bs;
    const be = polar(bs, uL, o.backArm.upperDeg);
    out.backElbow = be;
    out.backWrist = polar(be, fL, o.backArm.foreDeg);
  }

  return out;
}

/** Inverted straight-arm handstand helper using minimum-clean anatomical lengths so ankle.y >= 8.5 on floor. */
const HS_SEGS: Segs = {
  fore: 15.2,
  upper: 16.2,
  torso: 28.2,
  thigh: 19.2,
  shin: 18.2,
  neck: 4.3,
  head: 5.2,
};

/** Hanging straight-arm lever helper so dead hang stays comfortably above groundY=102. */
const HANG_SEGS: Segs = {
  fore: 15.3,
  upper: 16.3,
  torso: 28.4,
  thigh: 19.4,
  shin: 18.4,
  neck: 4.3,
  head: 5.2,
};

/** Helper to anchor a shoulder directly and attach arms via IK to a bar/floor + FK legs. */
function poseFromShoulderIKWrist(
  shoulder: Point,
  wrist: Point,
  armBend: 1 | -1,
  torsoDeg: number,
  thighDeg: number,
  shinDeg: number,
  opts?: {
    neckDeg?: number;
    headDeg?: number;
    backThighDeg?: number;
    backShinDeg?: number;
    backHipOffset?: Point;
    ankleTarget?: Point;
    ankleBend?: 1 | -1;
    segs?: Segs;
  },
): PoseJoints {
  const s = opts?.segs ?? {};
  const tL = s.torso ?? DEF_TORSO;
  const uL = s.upper ?? DEF_UARM;
  const fL = s.fore ?? DEF_FARM;
  const thL = s.thigh ?? DEF_THIGH;
  const shL = s.shin ?? DEF_SHIN;
  const nL = s.neck ?? DEF_NECK;
  const hL = s.head ?? DEF_HEAD;

  const arm = armIK(shoulder, wrist, armBend, uL, fL);
  const neckDeg = opts?.neckDeg ?? torsoDeg + 180;
  const neck = polar(shoulder, nL, neckDeg);
  const head = polar(neck, hL, opts?.headDeg ?? neckDeg);
  const hip = polar(shoulder, tL, torsoDeg);

  let knee: Point;
  let ankle: Point;
  if (opts?.ankleTarget) {
    const leg = legIK(hip, opts.ankleTarget, opts.ankleBend ?? 1, thL, shL);
    knee = leg.knee;
    ankle = leg.ankle;
  } else {
    knee = polar(hip, thL, thighDeg);
    ankle = polar(knee, shL, shinDeg);
  }

  const out: PoseJoints = {
    head,
    neck,
    shoulder: pt(shoulder.x, shoulder.y),
    elbow: arm.elbow,
    wrist: arm.wrist,
    hip,
    knee,
    ankle,
  };

  if (opts?.backThighDeg !== undefined && opts?.backShinDeg !== undefined) {
    const bHip = opts.backHipOffset
      ? pt(hip.x + opts.backHipOffset.x, hip.y + opts.backHipOffset.y)
      : hip;
    if (opts.backHipOffset) out.backHip = bHip;
    const bk = polar(bHip, thL, opts.backThighDeg);
    out.backKnee = bk;
    out.backAnkle = polar(bk, shL, opts.backShinDeg);
  }
  return out;
}

function arrow(
  from: Point,
  to: Point,
  color: MotionArrow['color'] = 'green',
  curve?: Point,
  bidirectional?: boolean,
  label?: string,
): MotionArrow {
  return { from: pt(from.x, from.y), to: pt(to.x, to.y), color, curve: curve ? pt(curve.x, curve.y) : undefined, bidirectional, label };
}

function frame(
  label: string,
  joints: PoseJoints,
  arrows?: MotionArrow[],
  highlightJoints?: Array<keyof PoseJoints>,
): DiagramFrame {
  return { label, joints, arrows, highlightJoints };
}

interface ExerciseInput {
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
  gripTag?: ExerciseDef['gripTag'];
  defaultRole?: string;
  stopRule?: string;
  unlockRule?: string;
  microSteps?: string[];
  props?: DiagramProps;
  frames: [DiagramFrame, DiagramFrame];
}

interface ExerciseCoachMeta {
  defaultRole: string;
  stopRule: string;
  unlockRule: string;
  microSteps?: string[];
}

const EXERCISE_COACH_META: Record<string, ExerciseCoachMeta> = {
  // 1. HSPU Ladder (R0–R7) — microSteps inherited from SKILL_LADDERS
  hspu_pike_floor: {
    defaultRole: 'Overhead Press Base',
    stopRule: 'Stop set when elbows flare past 45° or crown drops straight between palms.',
    unlockRule: '4 × 10 @ 3-1-1 steep pike → unlock Elevated Pike Push-Up.',
  },
  hspu_pike_elevated: {
    defaultRole: 'Vertical Press Builder',
    stopRule: 'End set if hips drift back behind wrists or lower back arches.',
    unlockRule: '4 × 8 @ 3-1-X stacked hips → unlock Wall HSPU Eccentric.',
  },
  hspu_wall_eccentric: {
    defaultRole: 'Bottom-Position Control',
    stopRule: 'Stop when descent drops under 3s or ribs collapse onto wall.',
    unlockRule: '4 × 4 @ 5-0-X zero-bounce lowers → unlock Partial Wall HSPU.',
  },
  hspu_wall_partial: {
    defaultRole: 'Sticking-Point Press',
    stopRule: 'End set if head bounces off pad or elbows flare outward on drive.',
    unlockRule: '4 × 6 off single thin pad → unlock Full-ROM Wall HSPU.',
  },
  hspu_wall_full: {
    defaultRole: 'Primary Vertical Press',
    stopRule: 'Stop when lumbar arches into wall or turnaround loses control.',
    unlockRule: '4 × 5 nose-to-floor @ 3-1-X → unlock Deficit Wall HSPU.',
  },
  hspu_wall_deficit: {
    defaultRole: 'Deep-Range Press Power',
    stopRule: 'End set if shoulder pinches below parallel or body twists off center.',
    unlockRule: '4 × 5 deep parallettes @ 3-1-X → unlock Freestanding Negatives.',
  },
  hspu_freestanding_neg: {
    defaultRole: 'Balanced Descent Control',
    stopRule: 'Stop session attempts once 2 lowers rush into early bail.',
    unlockRule: '5 × 3 @ 4s calm lowers → unlock Freestanding HSPU.',
  },
  hspu_freestanding_full: {
    defaultRole: 'Peak Vertical Skill Press',
    stopRule: 'Stop set if catch loses stacked line or rep turns into a grind.',
    unlockRule: '4 × 3 strict freestanding @ 3-1-X with calm top lockout.',
  },

  // 2. Press HS Ladder (R0–R7)
  press_seated_compression: {
    defaultRole: 'Hip-Flexor Compression',
    stopRule: 'End hold if torso leans back behind hips or knees unlock.',
    unlockRule: '4 × 20s hands past mid-thigh → unlock Wall Tiptoe Float.',
  },
  press_wall_tiptoe_float: {
    defaultRole: 'Stacked Wrist-Shift Entry',
    stopRule: 'Stop when elbows soften or toes jump instead of floating light.',
    unlockRule: '5 × 12s quiet floats → unlock CTW Straddle Negative.',
  },
  press_ctw_straddle_neg: {
    defaultRole: 'Eccentric Press Control',
    stopRule: 'Stop set if elbows bend or feet slam the floor before 4s.',
    unlockRule: '5 × 3 @ 5-1-X silent lowers → unlock Box-Elevated Press.',
  },
  press_box_straddle_press: {
    defaultRole: 'Concentric Liftoff Bridge',
    stopRule: 'End set if knees bend, arms unlock, or hips hop off box.',
    unlockRule: '4 × 4 @ 3-1-3 off low plates → unlock Back-to-Wall Press.',
  },
  press_wall_straddle_press: {
    defaultRole: 'Vertical Hip-Stack Press',
    stopRule: 'Stop when toes kick off floor or elbows break straight lock.',
    unlockRule: '5 × 3 unassisted off wall → unlock Floor Straddle Press.',
  },
  press_floor_straddle_press: {
    defaultRole: 'Freestanding Press Skill',
    stopRule: 'Stop rep if body jumps off floor or rushes past stacked line.',
    unlockRule: '4 × 2 @ 3-2-3 freestanding → unlock Floor Pike Press.',
  },
  press_floor_pike_press: {
    defaultRole: 'Peak Compression Press',
    stopRule: 'End set if thighs separate off ribs or knees bend during lift.',
    unlockRule: '4 × 2 @ 4-1-3 straight-arm pike → unlock Stalder Press.',
  },
  press_stalder_press: {
    defaultRole: 'Elite Straddle-L Press',
    stopRule: 'Stop if heels graze floor mid-sweep or elbows bend under load.',
    unlockRule: '3 × 2 clean stalder-to-HS @ 3-2-3 with quiet 2s lockout.',
  },

  // 3. Front Lever Ladder (R0–R7)
  fl_scap_depress_hang: {
    defaultRole: 'Lat-Depression Anchor',
    stopRule: 'Stop hold when shoulders creep to ears or grip slips off hollow.',
    unlockRule: '4 × 25s active hollow hang → unlock Tuck Front Lever.',
  },
  fl_tuck: {
    defaultRole: 'SA Pull Base Isometric',
    stopRule: 'End hold the second elbows bend or hips dip below bar plane.',
    unlockRule: '4 × 20s flat back @ 0° arms → unlock Advanced Tuck FL.',
  },
  fl_adv_tuck: {
    defaultRole: 'Horizontal Lever Tension',
    stopRule: 'Stop hold when lumbar rounds, hips sag >10°, or arms bend.',
    unlockRule: '4 × 15s flat 90° @ 0° arms → unlock One-Leg Front Lever.',
  },
  fl_one_leg: {
    defaultRole: 'Asymmetric Lever Bridge',
    stopRule: 'End hold if pelvis rotates sideways or free hip drops low.',
    unlockRule: '4 × 12s/side square hips → unlock Half-Lay Front Lever.',
  },
  fl_half_lay: {
    defaultRole: 'Long-Lever Line Hold',
    stopRule: 'Stop hold once glutes drop or lower back arches out of PPT.',
    unlockRule: '4 × 10s level 180° PPT → unlock Straddle Front Lever.',
  },
  fl_straddle: {
    defaultRole: 'Near-Full Lever Strength',
    stopRule: 'End hold immediately if hips sag below shoulder-bar line.',
    unlockRule: '5 × 8s flat horizontal @ 0° arms → unlock Full Front Lever.',
  },
  fl_full: {
    defaultRole: 'Peak SA Pulling Skill',
    stopRule: 'Stop hold at first elbow bend, pike break, or shoulder shrug.',
    unlockRule: '5 × 8s flat horizontal RPE ≤ 8.5 → unlock Full FL Pull.',
  },
  fl_full_pull: {
    defaultRole: 'Dynamic Full-Lever Power',
    stopRule: 'End set if elbows bend or swing replaces slow lat pull.',
    unlockRule: '4 × 3 dead-hang-to-flat @ 3-1-3 with strict locked arms.',
  },

  // 4. Planche Ladder (R0–R7)
  pl_planche_lean: {
    defaultRole: 'SA Protraction Lean Base',
    stopRule: 'Stop hold if elbows soften, scapulae retract, or wrists pinch.',
    unlockRule: '4 × 25s @ +10 cm lean + dome → unlock Frog Stand.',
  },
  pl_frog_stand: {
    defaultRole: 'Wrist-Balance Transfer',
    stopRule: 'End hold if palms dump weight backward or fingers stop gripping.',
    unlockRule: '4 × 25s calm finger balance → unlock Tuck Planche.',
  },
  pl_tuck: {
    defaultRole: 'SA Planche Entry Hold',
    stopRule: 'Stop hold once elbows bend, dome flattens, or shoulders lag back.',
    unlockRule: '4 × 15s @ 0° lock + level hips → unlock Adv Tuck Planche.',
  },
  pl_adv_tuck: {
    defaultRole: 'Horizontal Push Tension',
    stopRule: 'End hold if lower back arches, elbows unlock, or hips pike up.',
    unlockRule: '5 × 12s flat back @ +3 cm lean → unlock One-Leg Planche.',
  },
  pl_one_leg: {
    defaultRole: 'Extended-Lever Bridge',
    stopRule: 'Stop hold when hips twist or extended leg drops beneath level.',
    unlockRule: '4 × 10s/side square PPT → unlock Straddle Planche.',
  },
  pl_straddle: {
    defaultRole: 'High-Torque Planche Skill',
    stopRule: 'End hold if scapulae retract or anterior elbow ache rises.',
    unlockRule: '5 × 8s horizontal @ 0° lock → unlock Full Planche.',
  },
  pl_full: {
    defaultRole: 'Peak SA Pushing Skill',
    stopRule: 'Stop hold the instant lean recedes or elbow pits turn inward.',
    unlockRule: '5 × 6s glued-ankle horizontal → unlock Full Planche PU.',
  },
  pl_full_pushup: {
    defaultRole: 'Elite Dynamic Planche',
    stopRule: 'End set if lean drops back during press or shoulders collapse.',
    unlockRule: '4 × 2 strict @ 3-1-X holding constant forward lean.',
  },

  // 5. Back Lever Ladder (R0–R7)
  bl_german_hang: {
    defaultRole: 'Shoulder-Ext Conditioning',
    stopRule: 'Stop hold immediately on any anterior shoulder or bicep pinch.',
    unlockRule: '4 × 25s calm pain-free @ 0° arms → unlock Skin the Cat.',
  },
  bl_skin_the_cat: {
    defaultRole: 'Dynamic Shoulder Mobility',
    stopRule: 'End set if exit drops fast into bottom hang or twists asymmetrically.',
    unlockRule: '4 × 5 @ 3-2-3 strict → unlock Tuck Back Lever.',
  },
  bl_tuck: {
    defaultRole: 'Biceps-Tendon SA Prep',
    stopRule: 'Stop hold at any sharp distal-biceps/elbow ache or shrug.',
    unlockRule: '4 × 18s flat horizontal @ 0° arms → unlock Adv Tuck BL.',
  },
  bl_adv_tuck: {
    defaultRole: 'Horizontal Ext Tension',
    stopRule: 'End hold if lumbar hyperextends or elbows feel strained.',
    unlockRule: '4 × 15s flat 90° pain-free → unlock One-Leg Back Lever.',
  },
  bl_one_leg: {
    defaultRole: 'Unilateral BL Lever Step',
    stopRule: 'Stop hold if pelvis drops on straight side or shoulders roll forward.',
    unlockRule: '4 × 12s/side square hips → unlock Straddle Back Lever.',
  },
  bl_straddle: {
    defaultRole: 'Long-Lever BL Strength',
    stopRule: 'End hold if elbows unlock or ribs flare out of PPT.',
    unlockRule: '4 × 10s level PPT @ 0° arms → unlock Full Back Lever.',
  },
  bl_full: {
    defaultRole: 'Full SA Extension Skill',
    stopRule: 'Stop hold on arch break or any elbow/biceps tightness.',
    unlockRule: '4 × 10s glued-ankle PPT → unlock Hefesto Negative.',
  },
  bl_hefesto_neg: {
    defaultRole: 'Supinated Elbow Power',
    stopRule: 'Stop set immediately if descent drops fast or elbows ache.',
    unlockRule: '4 × 3 @ 4s slow lowers with zero bottom drop.',
  },

  // Closed-Leg Canonical Additions
  press_tuck_press: {
    defaultRole: 'Closed-Leg Press Bridge',
    stopRule: 'Stop rep if elbows bend, hips jump, or knees drift apart.',
    unlockRule: '5 × 3 quiet tuck floats @ 0° arms → unlock Box Pike Press.',
  },
  press_box_pike_press: {
    defaultRole: 'Closed-Leg Pike Transfer',
    stopRule: 'End set if knees unlock, elbows bend, or toes hop off box.',
    unlockRule: '4 × 4 off low plates @ 3-1-3 → unlock Floor Pike Press.',
  },
  pl_band_full: {
    defaultRole: 'Closed-Leg Planche Line',
    stopRule: 'Stop hold if elbows soften, hips sag, or band bounces you.',
    unlockRule: '5 × 6s micro-band flat PPT → unlock Full Planche.',
  },
  bl_half_lay: {
    defaultRole: 'Closed-Leg BL Extension',
    stopRule: 'Stop hold if lower back arches or elbows feel distal strain.',
    unlockRule: '4 × 10s level half-lay PPT → unlock Full Back Lever.',
  },
  bl_band_full: {
    defaultRole: 'Band-Assisted Full BL',
    stopRule: 'End hold if ribs flare, band bounces, or elbows ache.',
    unlockRule: '4 × 10s micro-band straight BL → unlock unassisted Full BL.',
  },

  // 6. Handstand Ladder (R0–R7)
  hs_wall_chest: {
    defaultRole: 'Line & Hollow Stack Base',
    stopRule: 'Stop hold when ribs flare off stack or wrists feel fatigued.',
    unlockRule: '4 × 40s stacked PPT → unlock Wall Heel Pulls.',
  },
  hs_wall_heel_pull: {
    defaultRole: 'Fingertip Save Reflex',
    stopRule: 'End set if hips peel off wall via arch instead of wrist torque.',
    unlockRule: '4 × 8 quiet 2s fingertip floats → unlock Wall Toe Pulls.',
  },
  hs_wall_toe_pull: {
    defaultRole: 'Palm-Heel Balance Control',
    stopRule: 'Stop set once shoulders shift forward instead of pressing palms.',
    unlockRule: '4 × 8 calm 2s toe floats → unlock Kick-Up Drill.',
  },
  hs_kickup_drill: {
    defaultRole: 'Consistent Entry Groove',
    stopRule: 'Stop session attempts once forearms pump or catches lose calm.',
    unlockRule: '5 × 5 quiet catches @ ≥ 80% stick → unlock Freestanding HS.',
  },
  hs_freestanding_hold: {
    defaultRole: 'Primary Balance Hold',
    stopRule: 'Stop set when saves turn frantic or line breaks into banana arch.',
    unlockRule: '5 × 20s quiet stacked holds → unlock Shape Changes.',
  },
  hs_shape_changes: {
    defaultRole: 'Dynamic CoM Control',
    stopRule: 'End set if shoulders leave wrist stack while folding hips.',
    unlockRule: '4 × 6 Tuck ↔ Straddle @ 2s pause → unlock Parallettes HS.',
  },
  hs_parallettes_hold: {
    defaultRole: 'Neutral-Grip HS Balance',
    stopRule: 'Stop hold when torque saves degrade into shoulder wobbles.',
    unlockRule: '5 × 20s still parallettes holds → unlock One-Arm Shifts.',
  },
  hs_one_arm_shift: {
    defaultRole: 'Unilateral Stack Strength',
    stopRule: 'Stop set when hips twist open or loaded shoulder sinks down.',
    unlockRule: '4 × 4/side 2s square shifts w/ calm fingertip lighten.',
  },

  // 7. Muscle-Up Ladder (R0–R7)
  mu_explosive_pullup: {
    defaultRole: 'High-Pull Power Engine',
    stopRule: 'Stop set the rep chest fails to clear bar height cleanly.',
    unlockRule: '5 × 4 sternum-to-bar zero kip → unlock Straight-Bar Dip.',
  },
  mu_straight_bar_dip: {
    defaultRole: 'Top-Support Press Strength',
    stopRule: 'End set if elbows flare wide or shoulders dip ahead of safe depth.',
    unlockRule: '4 × 10 deep bar-touch @ 3-1-X → unlock Transition Negative.',
  },
  mu_transition_neg: {
    defaultRole: 'Turnover Groove Control',
    stopRule: 'Stop set at first drop-through or asymmetric elbow chicken-wing.',
    unlockRule: '4 × 4 @ 4-1-X even catch → unlock Banded Bar Muscle-Up.',
  },
  mu_banded: {
    defaultRole: 'Full-Pattern Power Groove',
    stopRule: 'End set if knees kip forward or one arm clears bar late.',
    unlockRule: '5 × 3 Light Red band strict → unlock Strict Single MU.',
  },
  mu_strict_single: {
    defaultRole: 'Strict Bar MU Benchmark',
    stopRule: 'Stop set immediately on any kip swing or chicken-wing press.',
    unlockRule: '5 × 1 dead-stop w/ 1s top hold → unlock Strict MU Reps.',
  },
  mu_strict_reps: {
    defaultRole: 'Repeatable MU Capacity',
    stopRule: 'End set if turnover stalls or momentum creeps between reps.',
    unlockRule: '4 × 3 unbroken @ 2-1-X → unlock Weighted Bar MU.',
  },
  mu_weighted: {
    defaultRole: 'Overload Pulling Power',
    stopRule: 'Stop set if weight plate swings or shoulders shrug through pull.',
    unlockRule: '4 × 2 @ +5–10 kg zero swing → unlock Slow False-Grip MU.',
  },
  mu_slow_false_grip: {
    defaultRole: 'Peak Strict Turnover Skill',
    stopRule: 'End set immediately if false grip slips or kip initiates pull.',
    unlockRule: '4 × 2 unbroken slow @ 3-2-3 with quiet momentum-free roll.',
  },

  // 8. Accessories, Weighted, Core & Ring Variations (non-ladder)
  fl_row_tuck: {
    defaultRole: 'Horizontal Lever Pull',
    stopRule: 'End set when hips sag below bar or shoulders roll forward.',
    unlockRule: '4 × 8 paused 1s at hip → step to Adv Tuck FL Row.',
    microSteps: [
      'Tight tuck, partial pull to mid-range @ 2-0-2 (3 × 6)',
      'Full bar-to-ribs pull, 0s pause @ 2-0-1 (3 × 8)',
      '1s top scapular retract pause, flat back (4 × 6)',
      'Strict 4 × 8 w/ 1s retract & slow lower',
    ],
  },
  fl_row_adv_tuck: {
    defaultRole: 'Mid-Range Pull Transfer',
    stopRule: 'Stop set if knees tuck closer to cheat or lumbar rounds.',
    unlockRule: '4 × 6 @ 90° flat back → progress to One-Leg FL rows.',
    microSteps: [
      'Open hips to 90°, band-assisted pulls (3 × 6)',
      'Unassisted half-range pulls keeping flat back (4 × 5)',
      'Full rib touch, 1s top squeeze (4 × 5)',
      'Strict 4 × 6 paused flat horizontal',
    ],
  },
  w_pullup: {
    defaultRole: 'Vertical Pull Strength',
    stopRule: 'Stop set when chin strains past bar or body swings from legs.',
    unlockRule: '4 × 5 crisp @ 2-1-X → +2.5 kg dip-belt micro-load.',
    microSteps: [
      'Start load w/ 1s dead-hang pause (4 × 4)',
      'Add volume at same kg, zero kip (4 × 5)',
      'Strict 4 × 6 w/ collarbone-high pull',
      '+2.5 kg belt jump back to 4 × 4',
    ],
  },
  w_dip: {
    defaultRole: 'Vertical Press Strength',
    stopRule: 'End set if shoulders dump forward or depth cuts short of 90°.',
    unlockRule: '4 × 6 clean @ 3-1-X → +2.5 kg dip-belt increment.',
    microSteps: [
      'Start load, controlled 3s lower (4 × 4)',
      '1s dead-stop pause at bottom 90° (4 × 5)',
      'Full lockout volume @ 3-1-X (4 × 6)',
      '+2.5 kg jump returning to 4 × 4',
    ],
  },
  w_decline_pushup: {
    defaultRole: 'Upper-Chest Press Load',
    stopRule: 'Stop set if lower back sags or neck drops ahead of chest.',
    unlockRule: '4 × 8 @ 3-1-1 w/ dome top → +2.5 kg plate step.',
    microSteps: [
      'Box-elevated plate base @ 3-1-1 (4 × 6)',
      '2s peak protraction dome at top (4 × 6)',
      'Full crisp volume, hollow PPT (4 × 8)',
      '+2.5 kg plate step back to 4 × 6',
    ],
  },
  db_overhead_press: {
    defaultRole: 'Cervical-Safe Press Builder',
    stopRule: 'End set if lower ribs flare or head juts forward under load.',
    unlockRule: '4 × 8 strict scapular-plane → +1–2 kg per hand.',
    microSteps: [
      'Moderate weight, neutral neck @ 3-1-1 (4 × 6)',
      'Add 1s pause at collarbone level (4 × 6)',
      'Crisp overhead lockout volume (4 × 8)',
      '+1–2 kg per DB returning to 4 × 6',
    ],
  },
  landmine_or_incline_press: {
    defaultRole: 'Joint-Friendly Press Volume',
    stopRule: 'Stop set if shoulders shrug upward or torso arches off pad.',
    unlockRule: '4 × 8 @ 3-1-1 symmetric drive → +2.5 kg step.',
    microSteps: [
      'Smooth 30–45° path @ 3-0-1 (4 × 6)',
      'Add 1s bottom stretch pause (4 × 6)',
      'Consistent crisp lockout @ 3-1-1 (4 × 8)',
      '+2.5 kg increment back to 4 × 6',
    ],
  },
  face_pull_band: {
    defaultRole: 'Cuff & Mid-Trap Prehab',
    stopRule: 'Stop when elbows drop below wrists or neck cranes forward.',
    unlockRule: '3 × 15 paused 2s external rotate → thicker band.',
    microSteps: [
      'Light band, focus on high-wrist ER (3 × 12)',
      '2s end-range retract pause (3 × 12)',
      'Full crisp volume, zero torso sway (3 × 15)',
      'Step back 30 cm or bump band tension',
    ],
  },
  pseudo_planche_pushup: {
    defaultRole: 'BA-to-Planche Carryover',
    stopRule: 'End set the rep lean shifts back or elbows flare outward.',
    unlockRule: '4 × 8 @ marked lean + 2s dome → +2 cm lean.',
    microSteps: [
      '+4 cm tape lean, full dome top (4 × 5)',
      'Add 1s bottom hover @ 3-1-X (4 × 6)',
      '+6 cm lean holding 2s top dome (4 × 6)',
      'Clean 4 × 8 → move wrist line +2 cm',
    ],
  },
  ring_or_cable_row: {
    defaultRole: 'Horizontal Pull Balance',
    stopRule: 'Stop set if hips sag or chest drops shy of hand height.',
    unlockRule: '4 × 10 @ 2s retract → lower straps/walk feet forward.',
    microSteps: [
      '45° body angle, 1s top retract (3 × 8)',
      '2s squeeze w/ depressed shoulders (4 × 8)',
      'Walk feet 15 cm lower @ flat line (4 × 8)',
      'Near-horizontal strict 4 × 10',
    ],
  },
  bar_hang_hollow: {
    defaultRole: 'Grip & Rib-Stack Core',
    stopRule: 'End hold when ribs flare, shoulders shrug, or grip fails.',
    unlockRule: '3 × 40s calm PPT active hollow hang → add ankle weight.',
    microSteps: [
      'Bent-knee hollow hang, active lats (3 × 20s)',
      'Straight-leg PPT hang, toes forward (3 × 25s)',
      'Quiet nasal breaths, zero sway (3 × 30s)',
      '3 × 40s locked straight-arm hollow',
    ],
  },
  fl_raise_pull: {
    defaultRole: 'SA Straight-Arm Pull Power',
    stopRule: 'Stop set immediately if elbows unlock or hips drop off swing.',
    unlockRule: '4 × 4 controlled lowers & lifts → extend leg leverage.',
    microSteps: [
      'Tuck inverted-to-horizontal @ 3-1-2 (4 × 3)',
      'Adv tuck lowers @ 4s eccentric (4 × 3)',
      'One-leg controlled raise singles (4 × 2/side)',
      'Straddle full range @ 3-1-2 (4 × 4)',
    ],
  },
  fl_ice_cream_maker: {
    defaultRole: 'Dynamic Lever Torque',
    stopRule: 'End set if elbows bend mid-extension or hips bounce up.',
    unlockRule: '4 × 5 w/ crisp 1s horizontal pause → extend lever.',
    microSteps: [
      'Tuck pull-up top to horizontal pause (4 × 4)',
      'Adv tuck 1s flat hold per rep (4 × 4)',
      'Adv tuck controlled 2s hold (4 × 5)',
      'One-leg alternate 1s horizontal lock (4 × 4/side)',
    ],
  },
  fl_band_full: {
    defaultRole: 'Specific Full-Line Pattern',
    stopRule: 'Stop hold when lumbar arches or band whips body out of line.',
    unlockRule: '4 × 12s horizontal @ 0° arms → drop one band thickness.',
    microSteps: [
      'Medium band waist support, flat PPT (4 × 10s)',
      'Medium band, 15s crisp locked arms (4 × 12s)',
      'Light red band, 0° elbows, zero sag (4 × 10s)',
      'Light red band 4 × 12s → test unassisted',
    ],
  },
  pl_tuck_press: {
    defaultRole: 'Planche Lean-to-Lift Entry',
    stopRule: 'Stop rep if elbows bend or toes jump off ground.',
    unlockRule: '5 × 3 silent 2s float-offs → graduate to Tuck Hold.',
    microSteps: [
      'Band-assisted slow rock to toe-light (4 × 4)',
      'Unassisted 1s quiet knee-tuck float (5 × 2)',
      '2s float hold @ full protraction dome (5 × 3)',
      'Controlled 3s eccentric touchdown (5 × 3)',
    ],
  },
  pl_zanetti_raise: {
    defaultRole: 'Anterior Delt SA Isolation',
    stopRule: 'End set if elbows unlock past slight micro-bend or wrists curl.',
    unlockRule: '3 × 8 w/ 2s top hold → +1 kg per dumbbell.',
    microSteps: [
      'Light DB, 1s squeeze above chest (3 × 6)',
      '2s isometric pause at peak tension (3 × 6)',
      'Slow 3s lower back to hip line (3 × 8)',
      '+1 kg micro-load returning to 3 × 6',
    ],
  },
  press_band_straddle_liftoff: {
    defaultRole: 'Press Liftoff Specificity',
    stopRule: 'Stop rep if band launches hips fast or knees bend.',
    unlockRule: '4 × 4 controlled slow liftoffs → drop one band thickness.',
    microSteps: [
      'Heavy purple band, slow hip peel (4 × 3)',
      'Pause 1s hovering feet 5 cm off floor (4 × 4)',
      'Light red band, 0° locked elbows (4 × 3)',
      'Light red band 4 × 4 → box unassisted',
    ],
  },
  sa_pulldown_straight_arm: {
    defaultRole: 'Pure SA Lat Strength',
    stopRule: 'End set when elbows bend past 5° or torso hunches down.',
    unlockRule: '4 × 10 @ 2s bottom pause → heavier band/stack.',
    microSteps: [
      'Light resistance, 0° lock groove (3 × 10)',
      '2s isometric hip-line pause (4 × 8)',
      'Slow 3s eccentric rise overhead (4 × 8)',
      '4 × 10 strict → step tension heavier',
    ],
  },
  hspu_parallette_box_pike: {
    defaultRole: 'Deficit Pike Bridge',
    stopRule: 'Stop set if wrists break neutral or hips shift off vertical.',
    unlockRule: '4 × 8 deep deficit @ 3-1-X → Wall HSPU Eccentric.',
    microSteps: [
      'Low box (~35 cm), crown to bar line (4 × 5)',
      'Medium box (~50 cm), crown below bar (4 × 6)',
      '1s dead-stop pause in deficit hole (4 × 6)',
      'Full 4 × 8 deep deficit @ 3-1-X',
    ],
  },
  ring_support_rto: {
    defaultRole: 'Ring Stability & Tendons',
    stopRule: 'Stop hold when elbows bend, rings drift out, or shoulders shrug.',
    unlockRule: '4 × 30s steady 30° RTO → progress to Ring Dip.',
    microSteps: [
      'Neutral parallel straps, locked tall (4 × 20s)',
      '15° outward turn, zero ring shake (4 × 25s)',
      '30° RTO w/ depressed scapulae (4 × 25s)',
      'Clean 4 × 30s 30–45° RTO hold',
    ],
  },
  ring_dip: {
    defaultRole: 'Unstable Vertical Press',
    stopRule: 'End set if elbows flare sharply or top RTO turn disappears.',
    unlockRule: '4 × 8 full depth + RTO top → add light dip belt.',
    microSteps: [
      'Controlled depth, neutral lockout (3 × 5)',
      'Full bicep-to-ring touch @ 3-1-1 (4 × 5)',
      '1s RTO hold at top of every rep (4 × 6)',
      'Full 4 × 8 deep RTO dips',
    ],
  },
  ring_pushup_rto: {
    defaultRole: 'Ring Protraction Press',
    stopRule: 'Stop set if core sags or straps rub upper arms heavily.',
    unlockRule: '4 × 10 w/ 2s RTO dome → lower rings closer to floor.',
    microSteps: [
      'High rings (~45° angle), RTO lockout (3 × 8)',
      'Mid rings (~30°), 1s bottom stretch (4 × 8)',
      'Low rings (~15°), 2s RTO dome top (4 × 8)',
      'Floor-height RTO 4 × 10 strict PPT',
    ],
  },
  ring_pelican_neg: {
    defaultRole: 'Biceps/Elbow SA Conditioning',
    stopRule: 'Stop set immediately on anterior elbow tension or fast drop.',
    unlockRule: '3 × 5 slow 4s lowers → walk feet lower on straps.',
    microSteps: [
      'High straps (~60° torso), gentle 3s lower (3 × 4)',
      'Mid straps (~45°), full elbow extension (3 × 4)',
      '4s smooth negative w/ zero shrug (3 × 5)',
      'Lower straps 15 cm back to 3 × 4',
    ],
  },
  scapula_pushup: {
    defaultRole: 'Serratus Dome Control',
    stopRule: 'Stop if elbows bend or lower back drops out of hollow line.',
    unlockRule: '3 × 12 @ 2s dome pause → elevate feet on box.',
    microSteps: [
      'Quadruped base, 0° locked elbows (2 × 10)',
      'High plank, 1s protraction dome (3 × 10)',
      '2s full dome hold, quiet head (3 × 10)',
      'Strict 3 × 12 → elevate feet 30 cm',
    ],
  },
  lsit_parallettes: {
    defaultRole: 'Depression & Core Hold',
    stopRule: 'End hold when hips sink behind palms or knees bend off lock.',
    unlockRule: '4 × 20s level locked L-sit → progress to V-sit prep.',
    microSteps: [
      'Tuck L-sit, tall depressed shoulders (4 × 15s)',
      'One-leg extended alternating (4 × 10s/side)',
      'Full straight-leg @ 60% wave (4 × 12s)',
      'Crisp 4 × 20s quads tight + pointed toes',
    ],
  },
  hollow_body_rock: {
    defaultRole: 'PPT Midline Anchor',
    stopRule: 'Stop hold/rock the moment lower back peels off the floor.',
    unlockRule: '3 × 35s tight arms-overhead hollow rock.',
    microSteps: [
      'Tuck hollow, lower back glued flat (3 × 25s)',
      'Arms by sides, straight glued legs (3 × 25s)',
      'Arms overhead static hollow hold (3 × 30s)',
      'Controlled overhead hollow rocks (3 × 35s)',
    ],
  },
  dragon_flag_neg: {
    defaultRole: 'Full-Body Lever Core',
    stopRule: 'End set immediately if hips pike or lower back arches.',
    unlockRule: '4 × 4 slow 5s rigid lowers → partial concentric lift.',
    microSteps: [
      'Tuck-leg slow 4s lower to bench (3 × 4)',
      'Straddle-leg rigid 4s negative (4 × 3)',
      'Full glued-ankle 4s descent (4 × 3)',
      'Full 4 × 4 @ 5s lower zero hip break',
    ],
  },
  pl_tuck_pushup: {
    defaultRole: 'Dynamic Planche Carryover',
    stopRule: 'Stop set when lean drops back or hips sink below shoulders.',
    unlockRule: '4 × 5 strict @ 3-1-X → advance to Adv Tuck PU.',
    microSteps: [
      'Band-assisted tuck PU @ 3-1-X (4 × 3)',
      'Unassisted half-ROM w/ full dome top (4 × 3)',
      'Deep full ROM singles/doubles (4 × 3)',
      'Strict 4 × 5 constant forward lean',
    ],
  },
  hspu_banded: {
    defaultRole: 'Assisted Full-ROM Groove',
    stopRule: 'Stop set if band bounces hips or lower back arches off wall.',
    unlockRule: '4 × 6 @ light red band → remove band for unassisted.',
    microSteps: [
      'Medium purple band, slow 3s lower (4 × 5)',
      'Pause 1s hovering head off floor (4 × 6)',
      'Light red band, hollow PPT line (4 × 5)',
      'Light red band 4 × 6 → unassisted test',
    ],
  },

  // 9. Pre-Workout Warm-Ups
  wu_wrist_prep: {
    defaultRole: 'Wrist Tendon Primer',
    stopRule: 'Stop leaning before any sharp wrist pinch or palm heel lift.',
    unlockRule: '90s pain-free loaded rocks across all 4 hand angles.',
    microSteps: [
      'Quadruped gentle palms-forward rocks (45s)',
      'Add side-to-side & outward-finger lean (60s)',
      'Add controlled reverse-palm pulse (75s)',
      '90s smooth loaded 90° wrist prep',
    ],
  },
  wu_scap_shrugs: {
    defaultRole: 'Scapular Depression Primer',
    stopRule: 'End set if elbows soften or neck cranes upward.',
    unlockRule: '2 × 8 crisp 1s depressed pauses with locked elbows.',
    microSteps: [
      'Small controlled glides w/ zero shrug (1 × 8)',
      'Full passive-to-depressed range (1 × 10)',
      '1s isometric depressed lock @ top (2 × 8)',
      'Smooth 2 × 10 priming SA/BA pulls',
    ],
  },
  wu_rhomboid_row: {
    defaultRole: 'Mid-Back Retraction Primer',
    stopRule: 'Stop if upper traps lift shoulders toward ears.',
    unlockRule: '2 × 12 smooth squeezes with relaxed neck.',
    microSteps: [
      'Light band, 1s mid-back squeeze (1 × 10)',
      '2s end-range retract, ribs quiet (1 × 12)',
      'Slow 2s eccentric release forward (2 × 10)',
      'Crisp 2 × 12 zero forearm pump',
    ],
  },
  wu_rotator_cuff: {
    defaultRole: 'Rotator Cuff Primer',
    stopRule: 'Stop if elbow leaves ribs or wrist bends backward.',
    unlockRule: '2 × 12/side pain-free arcs with zero shrug.',
    microSteps: [
      'Mini band, small crisp pivot (1 × 10/side)',
      'Full external range w/ 1s pause (1 × 10/side)',
      'Tempo 2-1-2 zero torso twist (2 × 10/side)',
      '2 × 12/side steady shoulder depression',
    ],
  },

  // 10. PM Physio & Recovery
  ph_heat_pack: {
    defaultRole: 'Pre-Physio Tissue Prep',
    stopRule: 'Remove immediately if heat spikes uncomfortable or irritates skin.',
    unlockRule: '10 min calm warmth priming traps before neck isometrics.',
    microSteps: [
      'Check warm cloth barrier comfort',
      'Settle upper traps relaxed 5 min',
      'Full 10 min slow nasal breathing',
    ],
  },
  ph_neck_iso_ext: {
    defaultRole: 'Cervical Stability Care',
    stopRule: 'Stop at any radiating ache, dizziness, or sharp neck pinch.',
    unlockRule: '3 × 30s pain-free chin-tucked holds @ 50–55% effort.',
    microSteps: [
      'Gentle 30% pressure, tall neutral chin (2 × 20s)',
      '40% steady isometric press (3 × 20s)',
      '40–50% calm breaths (3 × 30s)',
      'Pain-free 55% ceiling effort (3 × 30s)',
    ],
  },
  ph_shoulder_shrugs: {
    defaultRole: 'Upper-Trap Endurance Care',
    stopRule: 'Stop if head juts forward or neck stiffness increases.',
    unlockRule: '3 × 10 smooth pain-free @ 3-1-2 → +1 kg step.',
    microSteps: [
      'Light DB, slow elevation focus (2 × 10)',
      '1s top hold + 3s full lower (3 × 10)',
      'Smooth symmetry L/R (3 × 12)',
      '+1 kg light micro-increment',
    ],
  },
  ph_shoulder_press: {
    defaultRole: 'Scapular-Plane Overhead Care',
    stopRule: 'Stop immediately on neck pinch or lower-rib flare.',
    unlockRule: '3 × 10 symmetric lockouts with relaxed long neck.',
    microSteps: [
      'Very light DB, partial 120° arc (2 × 10)',
      'Full overhead scapular-plane reach (3 × 10)',
      'Tempo 3-0-2 w/ ribs tucked (3 × 10)',
      'Zero-pinch smooth 3 × 12 lockouts',
    ],
  },
  ph_rhomboid_rows: {
    defaultRole: 'Postural Retraction Care',
    stopRule: 'Stop if upper traps hijack pull or elbows wing high.',
    unlockRule: '3 × 10 paused clean @ 2s squeeze → slight band bump.',
    microSteps: [
      'Light band, elbow-to-ribs groove (2 × 10)',
      '2s peak mid-back squeeze (3 × 10)',
      'Slow 3s return to soft stretch (3 × 10)',
      'Slightly thicker band @ 3 × 10',
    ],
  },
  ph_rotator_cuff: {
    defaultRole: 'Rotator Cuff Resilience',
    stopRule: 'Stop if wrist breaks neutral or front shoulder hikes.',
    unlockRule: '3 × 10/side controlled full arc zero shrug.',
    microSteps: [
      'Light band, elbow towel clamp (2 × 10/side)',
      'Tempo 2-2-2 peak external lock (3 × 10/side)',
      'Full symmetric pain-free arc (3 × 12/side)',
      'Subtle band tension step-up',
    ],
  },
  ph_lateral_raises: {
    defaultRole: 'Deltoid Stabilizer Care',
    stopRule: 'Lower weight if torso sways or shoulder pinches >80°.',
    unlockRule: '3 × 12 @ 3-1-2 scapular plane → +0.5–1 kg load.',
    microSteps: [
      'Light DB, raise cleanly to 75° (2 × 10)',
      'Full 85° scapular-plane arc (3 × 10)',
      'Add 1s smooth top pause (3 × 12)',
      '+0.5–1 kg light micro-load',
    ],
  },
  ph_lat_stretch: {
    defaultRole: 'Overhead Line Decompression',
    stopRule: 'Ease out if front shoulder pinches or low back arches.',
    unlockRule: '2 × 30s/side easy exhales with symmetric overhead reach.',
    microSteps: [
      'Gentle 3/10 sink, slow exhale (2 × 20s/side)',
      'Ribs softly knitted, mild 4/10 pull (2 × 30s/side)',
      'Deep overhead decompression (2 × 40s/side)',
    ],
  },
  ph_trap_stretch: {
    defaultRole: 'Cervical Tension Release',
    stopRule: 'Stop on any tingling, sharp tug, or forceful hand pull.',
    unlockRule: '2 × 30s/side even mild 4/10 release.',
    microSteps: [
      'Active drop only, zero hand weight (2 × 20s/side)',
      'Gentle anchor + soft ear tilt (2 × 30s/side)',
      'Symmetric calm exhale release (2 × 40s/side)',
    ],
  },
  ph_cold_pack: {
    defaultRole: 'Down-Regulation Cool-Down',
    stopRule: 'Remove early if skin turns numb or uncomfortable.',
    unlockRule: '10 min calm post-upper-session tissue settle.',
    microSteps: [
      'Wrap cloth barrier evenly',
      'Relax shoulders & breathe 4-6 rhythm (5 min)',
      'Complete 10 min calm flush',
    ],
  },

  // 11. Mobility & Flexibility
  mob_couch_stretch: {
    defaultRole: 'Hip-Flexor Extension Open',
    stopRule: 'Ease off on knee pressure or lumbar arch compensation.',
    unlockRule: '2 × 45–60s/side upright PPT w/ glute locked.',
    microSteps: [
      'Hands on floor/blocks, PPT tuck (2 × 30s/side)',
      'Hands on front knee, glute fired (2 × 40s/side)',
      'Torso upright, rear shin vertical (2 × 45s/side)',
      'Knee-to-wall tall stack (2 × 60s/side)',
    ],
  },
  mob_pancake_stretch: {
    defaultRole: 'Straddle Press Mobility',
    stopRule: 'Stop hinge before lower back rounds or inner knees roll.',
    unlockRule: '3 × 45s straight-back active fold past 60°.',
    microSteps: [
      'Cushion under hips, hands ahead (3 × 30s)',
      'Flat spine reach, quads flexed (3 × 40s)',
      'Walk fingertips forward past knees (3 × 45s)',
      'Chest past 60° active hold (3 × 45s)',
    ],
  },
  mob_pike_compression: {
    defaultRole: 'Pike Press Active Fold',
    stopRule: 'Stop immediately if knees unlock or hamstring feels sharp.',
    unlockRule: '3 × 30s fold + 10s heel-lift pulses w/ palms flat.',
    microSteps: [
      'Hands beside thighs, flat fold (3 × 20s)',
      'Hands beside knees, 10s quad pulse (3 × 25s)',
      'Palms past ankles on exhale (3 × 30s)',
      '30s fold + 10s active heel lifts',
    ],
  },
  thoracic_extension_bench: {
    defaultRole: 'Overhead T-Spine Opener',
    stopRule: 'Ease up if shoulder pinches front or lumbar hyperextends.',
    unlockRule: '3 × 45s calm breaths unlocking stacked overhead line.',
    microSteps: [
      'Light elbows on bench, soft tuck (2 × 30s)',
      'Slow 4s in / 6s out sternum melt (3 × 35s)',
      'Hands holding dowel narrow grip (3 × 40s)',
      'Deep calm 3 × 45s PPT open',
    ],
  },
  jefferson_curl: {
    defaultRole: 'Segmental Posterior-Chain',
    stopRule: 'Stop immediately on sharp lumbar pain or locked breath.',
    unlockRule: '3 × 5 slow vertebrae-by-vertebrae @ light DB.',
    microSteps: [
      'Bodyweight slow roll to shins (3 × 5)',
      '2–4 kg DB, 1s bottom breath (3 × 5)',
      '4–6 kg DB reaching past toes (3 × 5)',
      'Smooth 5s up/down segmental control',
    ],
  },

  // 12. Football Lower-Body Conditioning
  fb_pogo_hops: {
    defaultRole: 'Ankle Stiffness & Rebound',
    stopRule: 'End set when contact time slows or heels slap heavily.',
    unlockRule: '3 × 20 crisp quiet bounces → single-leg pogos.',
    microSteps: [
      'Low easy cadence hops (2 × 15)',
      'Snappy mid-height stiff ankles (3 × 15)',
      'Fast GCT minimal knee bend (3 × 20)',
      'Progress into single-leg pogos (2 × 10/side)',
    ],
  },
  fb_lateral_bound: {
    defaultRole: 'Lateral Cut & Decel Power',
    stopRule: 'Stop set if landing knee collapses inward or hops wobble.',
    unlockRule: '3 × 6/side silent 1s sticks → wider bound distance.',
    microSteps: [
      'Short lateral hops, 2s stick hold (3 × 5/side)',
      'Moderate distance, outside-edge push (3 × 6/side)',
      'Explosive crisp 1s stick landing (3 × 6/side)',
      'Wider turf bound keeping stacked knee',
    ],
  },
  fb_bulgarian_split_squat: {
    defaultRole: 'Unilateral Sprint Force',
    stopRule: 'End set if front knee caves or heel lifts off floor.',
    unlockRule: '3 × 8/side @ 3-1-X clean → +2.5 kg load.',
    microSteps: [
      'Bodyweight tripod balance @ 3-1-1 (3 × 8/side)',
      'Add light DB goblet/pair (3 × 6/side)',
      '1s dead-stop bottom hover @ 3-1-X (3 × 8/side)',
      '+2.5 kg load back to 3 × 6/side',
    ],
  },
  fb_nordic_eccentric: {
    defaultRole: 'Hamstring Sprint Armor',
    stopRule: 'Stop immediately if hips fold backward or hamstrings cramp.',
    unlockRule: '3 × 4 straight-hip 5s lowers → +1 rep or deeper catch.',
    microSteps: [
      'Band-assisted slow lower past 45° (3 × 4)',
      '3s unassisted lower to pillow catch (3 × 3)',
      '4s rigid-hip descent to mat (3 × 4)',
      '5s deep eccentric catch (3 × 4)',
    ],
  },
  fb_copenhagen_plank: {
    defaultRole: 'Groin & Adductor Armor',
    stopRule: 'End hold if top hip drops or pelvis twists open.',
    unlockRule: '3 × 30s/side clean knee lever → ankle lever.',
    microSteps: [
      'Short knee lever, bottom knee assisted (3 × 20s/side)',
      'Knee lever full hover, square hips (3 × 25s/side)',
      'Knee lever steady hold (3 × 30s/side)',
      'Long ankle lever straight line (3 × 20s/side)',
    ],
  },
  fb_iso_split_squat: {
    defaultRole: 'Patellar Tendon Tolerance',
    stopRule: 'Stop hold when front knee shakes inward or heel rises.',
    unlockRule: '2 × 40s/side steady 90° → light goblet load.',
    microSteps: [
      'High split stance, calm breathing (2 × 25s/side)',
      'Rear knee hovering 2 cm off floor (2 × 30s/side)',
      'Tall neutral ribs, steady quad burn (2 × 40s/side)',
      'Add light goblet DB back to 2 × 30s/side',
    ],
  },
  fb_tibialis_raise: {
    defaultRole: 'Shin-Splint Resilience',
    stopRule: 'Stop set when knees soften or top pause vanishes.',
    unlockRule: '3 × 20 crisp paused reps → step heels 5 cm farther.',
    microSteps: [
      'Heels close (~25 cm), smooth tempo (2 × 15)',
      'Mid stance (~35 cm), 1s top squeeze (2 × 20)',
      'Strict straight knees (~40 cm) (3 × 20)',
      'Step heels +5 cm farther out',
    ],
  },
  fb_pallof_press: {
    defaultRole: 'Anti-Rotation Core Transfer',
    stopRule: 'Stop set if ribs flare or chest rotates toward band.',
    unlockRule: '2 × 10/side zero twist @ 2s pause → step out 30 cm.',
    microSteps: [
      'Light tension, 1s press-out hold (2 × 8/side)',
      '2s full straight-arm pause (2 × 10/side)',
      'Slow 3s return resisting twist (3 × 10/side)',
      'Step 30 cm wider for higher lever',
    ],
  },
};

const VERIFIED_LOCAL_MEDIA: Partial<Record<string, ExerciseMedia>> = {
  hspu_pike_floor: {
    url: 'media/exercises/hspu_pike_floor.webp',
    type: 'webp',
    source: 'Wikimedia Commons · CC BY-SA 4.0 (Danielflefil)',
    verified: true,
  },
  ph_shoulder_press: {
    url: 'media/exercises/ph_shoulder_press.webp',
    type: 'webp',
    source: 'wger · CC BY-SA 4.0 (Goulart)',
    verified: true,
  },
  ph_lateral_raises: {
    url: 'media/exercises/ph_lateral_raises.webp',
    type: 'webp',
    source: 'wger · CC BY-SA 4.0 (Goulart)',
    verified: true,
  },
  ph_shoulder_shrugs: {
    url: 'media/exercises/ph_shoulder_shrugs.webp',
    type: 'webp',
    source: 'wger · CC BY-SA 4.0 (Goulart)',
    verified: true,
  },
  ph_rhomboid_rows: {
    url: 'media/exercises/ph_rhomboid_rows.webp',
    type: 'webp',
    source: 'wger · CC BY-SA 4.0 (Goulart)',
    verified: true,
  },
  sa_pulldown_straight_arm: {
    url: 'media/exercises/sa_pulldown_straight_arm.webp',
    type: 'webp',
    source: 'wger · CC BY-SA 4.0 (Goulart)',
    verified: true,
  },
  fb_bulgarian_split_squat: {
    url: 'media/exercises/fb_bulgarian_split_squat.webp',
    type: 'webp',
    source: 'wger · CC BY-SA 4.0 (Goulart)',
    verified: true,
  },
  wu_scap_shrugs: {
    url: 'media/exercises/wu_scap_shrugs.webp',
    type: 'webp',
    source: 'workout-motion-gifs (CC0)',
    verified: true,
  },
};

function ex(input: ExerciseInput): ExerciseDef {
  const meta = EXERCISE_COACH_META[input.id];
  const ladderMicroSteps =
    input.skillId !== undefined && input.rung !== undefined
      ? SKILL_LADDERS[input.skillId]?.rungs.find((r) => r.rung === input.rung)?.microSteps
      : undefined;
  const microSteps = input.microSteps ?? meta?.microSteps ?? ladderMicroSteps;
  const media = VERIFIED_LOCAL_MEDIA[input.id];

  return {
    id: input.id,
    name: input.name,
    shortName: input.shortName,
    category: input.category,
    skillId: input.skillId,
    rung: input.rung,
    isIsometric: input.isIsometric,
    equipment: input.equipment,
    defaultCue: input.defaultCue,
    keyCue: input.keyCue,
    progressionTrigger: input.progressionTrigger,
    defaultRole: input.defaultRole ?? meta?.defaultRole ?? 'Skill & Strength Support',
    stopRule:
      input.stopRule ??
      meta?.stopRule ??
      'End the set immediately when form breaks or joint discomfort appears.',
    unlockRule: input.unlockRule ?? meta?.unlockRule ?? input.progressionTrigger,
    ...(microSteps ? { microSteps } : {}),
    defaultTempoOrHold: input.defaultTempoOrHold,
    defaultIntensity: input.defaultIntensity,
    ...(input.methodologyTag ? { methodologyTag: input.methodologyTag } : {}),
    ...(input.bandHint ? { bandHint: input.bandHint } : {}),
    setupCues: input.setupCues,
    executionCues: input.executionCues,
    formCues: input.formCues,
    neckSafetyCue: input.neckSafetyCue,
    youtubeQuery: input.youtubeQuery,
    cervicalSafeSwapId: input.cervicalSafeSwapId,
    ...(input.altSwapIds ? { altSwapIds: input.altSwapIds } : {}),
    ...(input.contraindications ? { contraindications: input.contraindications } : {}),
    ...(input.gripTag ? { gripTag: input.gripTag } : {}),
    ...(media ? { media } : {}),
    diagram: {
      groundY: GROUND_Y,
      props: input.props,
      frames: input.frames,
    },
  };
}

// Shared reusable clean poses
const hsWallStacked = (wristX = 52): PoseJoints =>
  poseFromWrist({
    wrist: pt(wristX, GROUND_Y),
    foreDeg: -95,
    upperDeg: -95,
    torsoDeg: -94,
    neckDeg: 90,
    headDeg: 90,
    thighDeg: -116,
    shinDeg: -116,
    backHipOffset: pt(-1, 0),
    backThighDeg: -112,
    backShinDeg: -114,
    segs: HS_SEGS,
  });

const hsFreeStacked = (wristX = 80): PoseJoints =>
  poseFromWrist({
    wrist: pt(wristX, GROUND_Y),
    foreDeg: -95,
    upperDeg: -95,
    torsoDeg: -92,
    neckDeg: 90,
    headDeg: 90,
    thighDeg: -112,
    shinDeg: -122,
    backThighDeg: -72,
    backShinDeg: -62,
    segs: HS_SEGS,
  });

const hsFreeStraight = (wristX = 80): PoseJoints =>
  poseFromWrist({
    wrist: pt(wristX, GROUND_Y),
    foreDeg: -94,
    upperDeg: -94,
    torsoDeg: -96,
    neckDeg: 90,
    headDeg: 90,
    thighDeg: -112,
    shinDeg: -122,
    segs: HS_SEGS,
  });

const hangDead = (barY = 18, x = 80): PoseJoints =>
  poseFromWrist({
    wrist: pt(x, barY),
    foreDeg: 90,
    upperDeg: 90,
    torsoDeg: 86,
    neckDeg: -90,
    headDeg: -90,
    thighDeg: 42,
    shinDeg: 155,
    segs: HANG_SEGS,
  });

const barSupportTop = (barY = 50, x = 78): PoseJoints =>
  poseFromWrist({
    wrist: pt(x, barY),
    foreDeg: -90,
    upperDeg: -90,
    torsoDeg: 92,
    neckDeg: -90,
    headDeg: -90,
    thighDeg: 88,
    shinDeg: 96,
    segs: HANG_SEGS,
  });

const seatedBench = (x = 70, benchY = 74): PoseJoints =>
  poseFromHip({
    hip: pt(x, benchY),
    torsoDeg: -88,
    upperDeg: 75,
    foreDeg: 12,
    thighDeg: 6,
    shinDeg: 88,
    ankleTarget: pt(x + 22, GROUND_Y),
    ankleBend: -1,
    segs: { torso: 28.08, upper: 16.08, fore: 15.5, thigh: 20, shin: 19, neck: 4.5, head: 5.5 },
  });

// ---------------------------------------------------------------------------
// MASTER EXERCISE DATABASE — 112 Canonical Entries
// ---------------------------------------------------------------------------

export const EXERCISE_DB: Record<string, ExerciseDef> = {
  // =========================================================================
  // 1. HSPU LADDER (rungs 0–7) — BA Push
  // =========================================================================
  hspu_pike_floor: ex({
    id: 'hspu_pike_floor',
    name: 'Floor Pike Push-Up',
    shortName: 'Floor Pike PU',
    category: 'ba_push',
    skillId: 'hspu',
    rung: 0,
    isIsometric: false,
    equipment: ['floor'],
    defaultCue: 'Shift crown of head forward ahead of fingertips to form a tripod.',
    keyCue: "Track crown ahead of fingertips (tripod), elbows 45\u00b0 back, shrug tall at lockout.",
    progressionTrigger: "4\u00d710 clean @ 3-1-1 zero flare \u2192 advance to Elevated Pike PU",
    defaultTempoOrHold: "Tempo 3-1-1",
    defaultIntensity: "RPE 7.5\u20138",
    methodologyTag: "Sticking-Point Transfer",
    setupCues: ['Hands shoulder-width, fingers spread', 'Walk toes in until hips pike steeply', 'Push shoulders tall to ears'],
    executionCues: ['Elbows bend backward at 45°', 'Lower head gently in front of hands', 'Press back up and through shoulders'],
    formCues: ['Keep core braced and ribs tucked', 'Avoid flaring elbows out wide', 'Lock elbows fully at the top'],
    neckSafetyCue: 'Keep neutral neck looking back toward toes; tap softly, never bounce on crown.',
    youtubeQuery: 'floor pike push up proper form calisthenics tripod',
    contraindications: ['wrists', 'shoulders', 'neck_c5c7'],
    cervicalSafeSwapId: 'db_overhead_press',
    altSwapIds: ["hspu_pike_elevated", "db_overhead_press"],
    frames: [
      frame(
        'Top',
        poseFromWrist({
          wrist: pt(98, GROUND_Y),
          foreDeg: -96,
          upperDeg: -102,
          torsoDeg: -166,
          neckDeg: 150,
          headDeg: 145,
          thighDeg: 0,
          shinDeg: 0,
          ankleTarget: pt(58, GROUND_Y),
          ankleBend: -1,
          segs: { torso: 29, upper: 16.5, fore: 15.8, thigh: 20.5, shin: 19.5 },
        }),
        [arrow(pt(90, 74), pt(102, 92), 'amber', pt(101, 82))],
      ),
      frame(
        'Bottom',
        poseFromShoulderIKWrist(pt(102, 81), pt(96, GROUND_Y), 1, -148, 0, 0, {
          neckDeg: 40,
          headDeg: 65,
          ankleTarget: pt(62, GROUND_Y),
          ankleBend: -1,
          segs: { torso: 28.08, upper: 16.08, fore: 15.5, thigh: 20, shin: 19.5 },
        }),
        [arrow(pt(104, 86), pt(92, 69), 'green')],
        ['shoulder', 'elbow'],
      ),
    ],
  }),

  hspu_pike_elevated: ex({
    id: 'hspu_pike_elevated',
    name: 'Box-Elevated Pike Push-Up',
    shortName: 'Elev Pike PU',
    category: 'ba_push',
    skillId: 'hspu',
    rung: 1,
    isIsometric: false,
    equipment: ['floor', 'box'],
    defaultCue: 'Stack hips directly over wrists with feet on the box.',
    keyCue: "Stack hips vertically over wrists; hinge shoulders forward ahead of palms at bottom.",
    progressionTrigger: "4\u00d78 deep head-to-floor @ 3-1-X \u2192 advance to Parallette Box Pike / Wall Neg",
    defaultTempoOrHold: "Tempo 3-1-X",
    defaultIntensity: "RPE 8",
    methodologyTag: "Sticking-Point Transfer",
    setupCues: ['Toes placed on box edge', 'Hands flat shoulder-width apart', 'Press tall into elevated scapulae'],
    executionCues: ['Bend elbows back and lower head ahead of wrists', 'Pause 1s hovering above floor', 'Drive straight back into stacked pike'],
    formCues: ['Keep torso vertical as mobility allows', 'No arching through lower back', 'Squeeze quads to hold straight legs'],
    neckSafetyCue: 'Look back at box edge throughout to keep cervical spine long and unloaded.',
    youtubeQuery: 'elevated box pike push up form tutorial',
    contraindications: ['wrists', 'shoulders', 'neck_c5c7'],
    cervicalSafeSwapId: 'db_overhead_press',
    altSwapIds: ["hspu_parallette_box_pike", "hspu_pike_floor"],
    props: { box: { x: 26, y: 74, w: 30, h: 28 } },
    frames: [
      frame(
        'Top',
        poseFromWrist({
          wrist: pt(92, GROUND_Y),
          foreDeg: -95,
          upperDeg: -98,
          torsoDeg: -120,
          neckDeg: 95,
          headDeg: 95,
          thighDeg: 0,
          shinDeg: 0,
          ankleTarget: pt(48, 74),
          ankleBend: -1,
        }),
        [arrow(pt(88, 74), pt(98, 90), 'amber')],
      ),
      frame(
        'Bottom',
        poseFromShoulderIKWrist(pt(99, 82), pt(92, GROUND_Y), 1, -124, 0, 0, {
          neckDeg: 58,
          headDeg: 78,
          ankleTarget: pt(48, 74),
          ankleBend: -1,
          segs: { torso: 28.08, upper: 16.08, fore: 15.5, thigh: 20, shin: 19.5 },
        }),
        [arrow(pt(100, 82), pt(88, 66), 'green')],
        ['shoulder', 'hip'],
      ),
    ],
  }),

  hspu_wall_eccentric: ex({
    id: 'hspu_wall_eccentric',
    name: 'Chest-to-Wall HSPU Eccentric',
    shortName: 'Wall HSPU Neg',
    category: 'ba_push',
    skillId: 'hspu',
    rung: 2,
    isIsometric: false,
    equipment: ['floor', 'wall'],
    defaultCue: 'Control a 5–7s tripod lower (OG cluster negatives: 2–3 reps back-to-back) with hollow ribs.',
    keyCue: "Hollow PPT ribs tucked; descend 5–7s along tripod (build clusters 3–5s → 7–10s)—zero wall flop.",
    progressionTrigger: "4\u00d74 clean @ 5s lower zero bounce \u2192 advance to Wall Partial ROM",
    defaultTempoOrHold: "Tempo 5-0-X (Neg)",
    defaultIntensity: "RPE 8\u20138.5",
    methodologyTag: "Sticking-Point Transfer",
    setupCues: ['Kick or walk chest-to-wall with hands 15–20 cm out', 'Squeeze glutes and point toes', 'Stack ribs cleanly over wrists'],
    executionCues: ['Initiate lean slightly forward off the wall', 'Descend smoothly for 5s (build cluster negatives toward 7–10s)', 'Gently kiss head forward of hands, then step down'],
    formCues: ['Elbows track at 45° inside wrists', 'Avoid banana back collapsing onto wall', 'Only toes graze wall if needed'],
    neckSafetyCue: 'Use a thin pad under head and keep control all the way down—zero drop impact.',
    youtubeQuery: 'chest to wall eccentric HSPU tutorial form',
    contraindications: ['wrists', 'shoulders', 'elbows', 'neck_c5c7'],
    cervicalSafeSwapId: 'db_overhead_press',
    altSwapIds: ["hspu_banded", "hspu_parallette_box_pike"],
    props: {
      wall: 'left',
      annotations: [{ x: 112, y: 32, text: "5s lower", color: "#EAB308" }],
    },
    frames: [
      frame('Top', hsWallStacked(50), [arrow(pt(64, 50), pt(64, 78), 'amber')]),
      frame(
        'Lower',
        poseFromShoulderIKWrist(pt(58, 84), pt(50, GROUND_Y), 1, -108, -104, -108, {
          neckDeg: 78,
          headDeg: 85,
          segs: HS_SEGS,
        }),
        [arrow(pt(64, 84), pt(58, 95), 'amber')],
        ['shoulder', 'elbow'],
      ),
    ],
  }),

  hspu_wall_partial: ex({
    id: 'hspu_wall_partial',
    name: 'Wall HSPU Partial ROM',
    shortName: 'Wall HSPU Half',
    category: 'ba_push',
    skillId: 'hspu',
    rung: 3,
    isIsometric: false,
    equipment: ['floor', 'wall'],
    defaultCue: 'Lower to a 90° elbow bend, pause tightly, and drive up.',
    keyCue: "Lower to 90\u00b0 pad target, kill momentum 1s, drive elbows forward and up into locked ears.",
    progressionTrigger: "4\u00d76 clean on target stack \u2192 remove 1 pad (2\u20133 cm) until floor touch",
    defaultTempoOrHold: "Tempo 3-1-X",
    defaultIntensity: "RPE 8",
    methodologyTag: "Sticking-Point Transfer",
    setupCues: ['Chest-to-wall stacked position', 'Optionally stack a thick pad under head target', 'Lock elbows and protract overhead'],
    executionCues: ['Bend elbows back while shifting slightly forward', 'Stop cleanly at half depth (90° elbows)', 'Drive up through palms to full lockout'],
    formCues: ['Keep glutes squeezed in posterior pelvic tilt', 'Head stays ahead of wrist line', 'Maintain constant elbow tracking'],
    neckSafetyCue: 'Use a firm target pad so neck stays completely neutral at turnaround.',
    youtubeQuery: 'wall handstand push up partial range progression',
    contraindications: ['wrists', 'shoulders', 'elbows', 'neck_c5c7'],
    cervicalSafeSwapId: 'db_overhead_press',
    altSwapIds: ["hspu_banded", "hspu_wall_eccentric"],
    props: { wall: 'left' },
    frames: [
      frame('Top', hsWallStacked(50), [arrow(pt(64, 48), pt(64, 68), 'amber', undefined, true)]),
      frame(
        'Half',
        poseFromShoulderIKWrist(pt(56, 78), pt(48, GROUND_Y), 1, -106, -106, -110, {
          neckDeg: 80,
          headDeg: 85,
          segs: HS_SEGS,
        }),
        [arrow(pt(64, 78), pt(64, 58), 'green')],
        ['shoulder', 'elbow'],
      ),
    ],
  }),

  hspu_wall_full: ex({
    id: 'hspu_wall_full',
    name: 'Wall HSPU Full ROM',
    shortName: 'Wall HSPU Full',
    category: 'ba_push',
    skillId: 'hspu',
    rung: 4,
    isIsometric: false,
    equipment: ['floor', 'wall'],
    defaultCue: 'Head kisses floor ahead of hands into a strong tripod press.',
    keyCue: "Kiss crown lightly ahead of hands in true tripod; maintain PPT hollow through sticking point.",
    progressionTrigger: "4\u00d75 nose-to-floor strict lockout \u2192 advance to Deficit Wall HSPU",
    defaultTempoOrHold: "Tempo 3-1-X",
    defaultIntensity: "RPE 8.5",
    methodologyTag: "Sticking-Point Transfer",
    setupCues: ['Hands shoulder-width facing away from wall', 'Establish crisp hollow line with toes near wall', 'Gaze between thumbs'],
    executionCues: ['Lower smoothly shifting shoulders forward', 'Touch crown lightly ahead of fingers', 'Drive back and up until ears hide behind arms'],
    formCues: ['Keep elbows tucked 30–45°', 'Zero kip or hip arch rebound', 'Full scapular elevation at lockout'],
    neckSafetyCue: 'Stop if you feel neck compression; swap to dumbbell OHP on cervical-safe days.',
    youtubeQuery: 'strict chest to wall HSPU full ROM form',
    contraindications: ['wrists', 'shoulders', 'elbows', 'neck_c5c7'],
    cervicalSafeSwapId: 'db_overhead_press',
    altSwapIds: ["hspu_banded", "hspu_wall_deficit"],
    props: { wall: 'left' },
    frames: [
      frame('Top', hsWallStacked(50), [arrow(pt(64, 44), pt(64, 80), 'amber')]),
      frame(
        'Bottom',
        poseFromShoulderIKWrist(pt(59, 85), pt(48, GROUND_Y), 1, -105, -106, -110, {
          neckDeg: 86,
          headDeg: 90,
          segs: HS_SEGS,
        }),
        [arrow(pt(66, 86), pt(58, 52), 'green')],
        ['shoulder', 'elbow'],
      ),
    ],
  }),

  hspu_wall_deficit: ex({
    id: 'hspu_wall_deficit',
    name: 'Deficit Wall HSPU (Parallettes)',
    shortName: 'Deficit HSPU',
    category: 'ba_push',
    skillId: 'hspu',
    rung: 5,
    isIsometric: false,
    equipment: ['parallettes', 'wall'],
    defaultCue: 'Lower head smoothly past handle height before exploding up.',
    keyCue: "Drop head smoothly past handle height with neutral wrists and elbows tracking inside wrists.",
    progressionTrigger: "4\u00d75 full-depth parallette reps \u2192 advance to Freestanding HSPU Negative",
    defaultTempoOrHold: "Tempo 3-1-X",
    defaultIntensity: "RPE 8.5\u20139",
    methodologyTag: "Sticking-Point Transfer",
    setupCues: ['Low parallettes parallel, ~18 cm from wall', 'Grip firmly with wrists neutral', 'Enter clean chest-to-wall hollow'],
    executionCues: ['Lower deep with elbows tracking backward', 'Pass head past bar level without relaxing shoulders', 'Press powerfully back to full overhead push'],
    formCues: ['Wrists stay completely straight on handles', 'Core remains rigid through sticking point', 'Lock knees and toes together'],
    neckSafetyCue: 'Avoid dipping deeper than active shoulder flexion allows; swap to landmine press if irritated.',
    youtubeQuery: 'deficit wall HSPU parallettes strict form',
    contraindications: ['wrists', 'shoulders', 'elbows', 'neck_c5c7'],
    cervicalSafeSwapId: 'landmine_or_incline_press',
    altSwapIds: ["hspu_wall_full", "hspu_parallette_box_pike"],
    props: { wall: 'left', parallettes: { leftX: 58 } },
    frames: [
      frame(
        'Top',
        poseFromWrist({
          wrist: pt(58, PARALLETTE_Y),
          foreDeg: -92,
          upperDeg: -94,
          torsoDeg: -94,
          neckDeg: 90,
          headDeg: 90,
          thighDeg: -122,
          shinDeg: 170,
          backHipOffset: pt(-1, 0),
          backThighDeg: -50,
          backShinDeg: -10,
          segs: HS_SEGS,
        }),
        [arrow(pt(66, 48), pt(66, 82), 'amber')],
      ),
      frame(
        'Deficit',
        poseFromShoulderIKWrist(pt(66, 84), pt(58, PARALLETTE_Y), 1, -108, -112, -120, {
          neckDeg: 90,
          headDeg: 90,
          segs: { torso: 28.08, upper: 16.08, fore: 15.08, thigh: 19.08, shin: 18.08, neck: 4.2, head: 5.2 },
        }),
        [arrow(pt(66, 84), pt(62, 50), 'green')],
        ['shoulder', 'wrist'],
      ),
    ],
  }),

  hspu_freestanding_neg: ex({
    id: 'hspu_freestanding_neg',
    name: 'Freestanding HSPU Negative',
    shortName: 'FS HSPU Neg',
    category: 'ba_push',
    skillId: 'hspu',
    rung: 6,
    isIsometric: false,
    equipment: ['floor'],
    defaultCue: 'Counter-shift hips backward as shoulders lean forward to hold balance.',
    keyCue: "Counter-shift hips backward as shoulders travel ahead of palms; spider-grip floor throughout.",
    progressionTrigger: "5\u00d73 @ 4s balanced lowers zero bail \u2192 advance to Freestanding Full HSPU",
    defaultTempoOrHold: "Tempo 4-0-X (Neg)",
    defaultIntensity: "RPE 8.5",
    methodologyTag: "Static Specificity",
    setupCues: ['Kick into calm freestanding handstand', 'Grip floor actively with spider fingers', 'Keep gaze softly between hands'],
    executionCues: ['Initiate slow bent-arm descent', 'Maintain center of mass over palm base', 'Touch head softly at front of tripod'],
    formCues: ['No sudden collapse at 90°', 'Legs stay glued and stacked above hips', 'Squeeze glutes throughout lowering'],
    neckSafetyCue: 'Bail cleanly sideways onto feet instead of slamming head if balance slips.',
    youtubeQuery: 'freestanding HSPU negative balance counter lean tutorial',
    contraindications: ['wrists', 'shoulders', 'elbows', 'neck_c5c7'],
    cervicalSafeSwapId: 'db_overhead_press',
    altSwapIds: ["hspu_wall_eccentric", "hspu_wall_deficit"],
    props: {
      comPlumb: true,
    },
    frames: [
      frame('Balance', hsFreeStraight(80), [arrow(pt(96, 44), pt(96, 78), 'amber')], ['wrist', 'shoulder']),
      frame(
        'Negative',
        poseFromShoulderIKWrist(pt(90, 84), pt(80, GROUND_Y), 1, -106, -98, -94, {
          neckDeg: 86,
          headDeg: 90,
          segs: HS_SEGS,
        }),
        [arrow(pt(92, 85), pt(96, 95), 'amber')],
      ),
    ],
  }),

  hspu_freestanding_full: ex({
    id: 'hspu_freestanding_full',
    name: 'Freestanding Handstand Push-Up',
    shortName: 'FS HSPU',
    category: 'ba_push',
    skillId: 'hspu',
    rung: 7,
    isIsometric: false,
    equipment: ['floor'],
    defaultCue: 'Match forward shoulder lean with subtle hip counter-balance on ascent.',
    keyCue: "Hold tripod balance with slight hip counter-lean; press straight back through stacked shoulders.",
    progressionTrigger: "4\u00d73 strict freestanding reps \u2192 add deficit or weighted belt (+2\u20135 kg)",
    defaultTempoOrHold: "Tempo 3-1-X",
    defaultIntensity: "RPE 8.5\u20139",
    methodologyTag: "Static Specificity",
    setupCues: ['Hold steady 2s freestanding handstand', 'Screw palms slightly outward', 'Brace deep core before bending elbows'],
    executionCues: ['Lower smoothly to tripod touch', 'Drive immediately back up and slightly behind', 'Finish stacked over quiet fingertips'],
    formCues: ['Maintain straight body line throughout', 'Zero arch snap during sticking point', 'Controlled tempo both ways'],
    neckSafetyCue: 'Touch crown lightly—never rest body weight on cervical spine at the bottom.',
    youtubeQuery: 'strict freestanding handstand push up tutorial',
    contraindications: ['wrists', 'shoulders', 'elbows', 'neck_c5c7'],
    cervicalSafeSwapId: 'db_overhead_press',
    altSwapIds: ["hspu_wall_full", "hspu_wall_deficit"],
    props: {
      comPlumb: true,
    },
    frames: [
      frame(
        'Bottom',
        poseFromShoulderIKWrist(pt(90, 84), pt(80, GROUND_Y), 1, -106, -98, -94, {
          neckDeg: 86,
          headDeg: 90,
          segs: HS_SEGS,
        }),
        [arrow(pt(98, 80), pt(92, 42), 'green')],
      ),
      frame('Lockout', hsFreeStraight(80), [arrow(pt(94, 42), pt(94, 24), 'green')], ['wrist', 'shoulder']),
    ],
  }),

  // =========================================================================
  // 2. PRESS TO HANDSTAND LADDER (rungs 0–7) — SA Skill
  // =========================================================================
  press_seated_compression: ex({
    id: 'press_seated_compression',
    name: 'Seated Straddle Compression Lift',
    shortName: 'Straddle Comp',
    category: 'sa_skill',
    skillId: 'press_hs',
    rung: 0,
    isIsometric: true,
    equipment: ['floor'],
    defaultCue: 'Reach hands forward past mid-thigh and lift locked knees hard.',
    keyCue: "Hands past mid-thigh, knees 0\u00b0 locked, tall depressed shoulders, ribs tucked\u2014drive heels high, zero lean back.",
    progressionTrigger: "4\u00d720s active lifts zero quad cramp drop \u2192 pair w/ Wall Tiptoe Float",
    defaultTempoOrHold: "Strict Lock \u00b7 0\u00b0 Knee",
    defaultIntensity: "65\u201370% Max Lift",
    methodologyTag: "Weak-Link Tension",
    setupCues: ['Sit tall in wide straddle, toes pointed', 'Place fingertips firmly beside thighs', 'Lock elbows and quads completely'],
    executionCues: ['Lean torso slightly forward into hands', 'Lift heels aggressively off floor', 'Hold peak height with steady breathing'],
    formCues: ['Do not rock shoulders backward to cheat lift', 'Keep knees completely straight', 'Brace lower abs against cramping'],
    neckSafetyCue: 'Zero spinal inversion load; ideal cervical-safe compression builder.',
    youtubeQuery: 'seated straddle leg lift compression press handstand',
    contraindications: ['lower_back', 'hamstrings'],
    altSwapIds: ["mob_pike_compression", "lsit_parallettes"],
    frames: [
      frame(
        'Setup',
        poseFromHip({
          hip: pt(52, 101.6),
          torsoDeg: -82,
          wristTarget: pt(72, GROUND_Y),
          wristBend: 1,
          thighDeg: 0,
          shinDeg: 0,
          backHipOffset: pt(-3, -2),
          backLegAngles: { thighDeg: -10, shinDeg: -6 },
          segs: { torso: 28.5, upper: 17, fore: 16.5, thigh: 20, shin: 19 },
        }),
        [arrow(pt(91, 96), pt(91, 78), 'green')],
      ),
      frame(
        'Lift',
        poseFromHip({
          hip: pt(52, 101.6),
          torsoDeg: -68,
          wristTarget: pt(78, GROUND_Y),
          wristBend: 1,
          thighDeg: -22,
          shinDeg: -22,
          backHipOffset: pt(-3, -2),
          backLegAngles: { thighDeg: -32, shinDeg: -30 },
          segs: { torso: 28.5, upper: 17, fore: 16.5, thigh: 20, shin: 19 },
        }),
        [arrow(pt(90, 82), pt(90, 66), 'cyan')],
        ['hip', 'ankle'],
      ),
    ],
  }),

  press_wall_tiptoe_float: ex({
    id: 'press_wall_tiptoe_float',
    name: 'Wall Tiptoe Press Float',
    shortName: 'Tiptoe Float',
    category: 'sa_skill',
    skillId: 'press_hs',
    rung: 1,
    isIsometric: true,
    equipment: ['floor', 'wall'],
    defaultCue: 'Press upper back to wall, stack hips over hands, and float toes off.',
    keyCue: "0\u00b0 locked elbows, hips over wrists, elevate/protract upper back tall with PPT ribs tucked; lighten toes.",
    progressionTrigger: "5\u00d712s quiet floats zero jump \u2192 advance to CTW Straddle Neg + Band Liftoff",
    defaultTempoOrHold: "Strict Lock \u00b7 0\u00b0 Bend",
    defaultIntensity: "65% Max Hold",
    methodologyTag: "Static Specificity",
    setupCues: ['Hands 10–15 cm from wall', 'Place upper back gently against wall', 'Walk straight legs in onto tiptoes'],
    executionCues: ['Push shoulders tall and shift weight into fingers', 'Slowly lighten toes until they float off floor', 'Hold quietly with locked elbows'],
    formCues: ['Arms stay 100% locked straight', 'Do not jump hips into the float', 'Keep gaze focused between thumbs'],
    neckSafetyCue: 'Mild inversion—stop promptly on neck pressure and swap to seated compression.',
    youtubeQuery: 'back to wall tiptoe float press handstand drill',
    contraindications: ['wrists', 'shoulders', 'neck_c5c7'],
    cervicalSafeSwapId: 'press_seated_compression',
    altSwapIds: ["press_band_straddle_liftoff", "press_seated_compression"],
    props: {
      wall: 'left',
      comPlumb: true,
    },
    frames: [
      frame(
        'Tiptoe',
        poseFromWrist({
          wrist: pt(48, GROUND_Y),
          foreDeg: -96,
          upperDeg: -96,
          torsoDeg: -118,
          neckDeg: 90,
          headDeg: 90,
          ankleTarget: pt(64, GROUND_Y),
          ankleBend: -1,
          segs: HS_SEGS,
        }),
        [arrow(pt(68, 96), pt(72, 74), 'green', pt(75, 86))],
      ),
      frame(
        'Float',
        poseFromWrist({
          wrist: pt(48, GROUND_Y),
          foreDeg: -94,
          upperDeg: -94,
          torsoDeg: -116,
          neckDeg: 90,
          headDeg: 90,
          thighDeg: 40,
          shinDeg: 38,
          backHipOffset: pt(-3, -2),
          backThighDeg: 22,
          backShinDeg: 20,
          segs: HS_SEGS,
        }),
        [arrow(pt(72, 72), pt(74, 50), 'cyan')],
        ['hip'],
      ),
    ],
  }),

  press_ctw_straddle_neg: ex({
    id: 'press_ctw_straddle_neg',
    name: 'Chest-to-Wall Straddle Press Negative',
    shortName: 'CTW Straddle Neg',
    category: 'sa_skill',
    skillId: 'press_hs',
    rung: 2,
    isIsometric: false,
    equipment: ['floor', 'wall'],
    defaultCue: 'Keep shoulders leaning slightly over hands as straddled legs descend slowly.',
    keyCue: "Counter-lean shoulders forward over knuckles while lowering wide straddle straight down 5s.",
    progressionTrigger: "5\u00d73 clean @ 5s lower zero heel drop \u2192 advance to Box-Elevated Straddle Press",
    defaultTempoOrHold: "Tempo 5-1-X (Neg)",
    defaultIntensity: "RPE 8",
    methodologyTag: "Sticking-Point Transfer",
    setupCues: ['Hands 12 cm from wall facing wall', 'Start in crisp straddle handstand', 'Lock elbows and protract tall'],
    executionCues: ['Open legs wide into pancake straddle', 'Lower hips straight down wall line over 5s', 'Tap toes lightly without dropping heel weight'],
    formCues: ['Arms stay rigidly straight', 'Avoid falling back away from wall', 'Point toes throughout descent'],
    neckSafetyCue: 'Use slow control to protect upper traps; swap to seated compression if needed.',
    youtubeQuery: 'chest to wall straddle press handstand negative',
    contraindications: ['wrists', 'shoulders', 'neck_c5c7'],
    cervicalSafeSwapId: 'press_seated_compression',
    altSwapIds: ["press_band_straddle_liftoff", "press_box_straddle_press"],
    props: {
      wall: 'left',
      comPlumb: true,
      annotations: [{ x: 116, y: 26, text: "5s lower", color: "#EAB308" }],
    },
    frames: [
      frame(
        'Top',
        poseFromWrist({
          wrist: pt(48, GROUND_Y),
          foreDeg: -94,
          upperDeg: -94,
          torsoDeg: -96,
          neckDeg: 90,
          headDeg: 90,
          thighDeg: -120,
          shinDeg: -120,
          backThighDeg: -60,
          backShinDeg: -60,
          segs: HS_SEGS,
        }),
        [arrow(pt(68, 34), pt(74, 68), 'amber', pt(80, 50))],
      ),
      frame(
        'Lower',
        poseFromWrist({
          wrist: pt(48, GROUND_Y),
          foreDeg: -88,
          upperDeg: -86,
          torsoDeg: -124,
          neckDeg: 90,
          headDeg: 90,
          thighDeg: 20,
          shinDeg: 18,
          backHipOffset: pt(-3, -2),
          backThighDeg: 2,
          backShinDeg: 0,
          segs: HS_SEGS,
        }),
        [arrow(pt(76, 68), pt(76, 86), 'amber')],
        ['hip', 'shoulder'],
      ),
    ],
  }),

  press_box_straddle_press: ex({
    id: 'press_box_straddle_press',
    name: 'Box-Elevated Straddle Press HS',
    shortName: 'Box Press HS',
    category: 'sa_skill',
    skillId: 'press_hs',
    rung: 3,
    isIsometric: false,
    equipment: ['floor', 'box'],
    defaultCue: 'Shift shoulders forward until hips stack, then peel toes off the box.',
    keyCue: "Lean shoulders past wrists with 0\u00b0 locked elbows until weight leaves box; peel slow overhead.",
    progressionTrigger: "4\u00d74 quiet float-offs zero jump \u2192 lower box height or advance to Wall Straddle Press",
    defaultTempoOrHold: "Tempo 3-1-3",
    defaultIntensity: "RPE 8",
    methodologyTag: "Sticking-Point Transfer",
    setupCues: ['Box right behind feet, hands flat on floor', 'Feet wide in straddle atop box', 'Lock elbows and round upper back'],
    executionCues: ['Lean forward until weight leaves box', 'Lift straight straddled legs overhead slowly', 'Stack pelvis vertically before closing legs'],
    formCues: ['No bending elbows during initiation', 'No hop or knee bend takeoff', 'Keep toes pointed throughout'],
    neckSafetyCue: 'Look at fingertips; substitute seated compression during cervical-safe mode.',
    youtubeQuery: 'box elevated straddle press to handstand progression',
    contraindications: ['wrists', 'shoulders', 'neck_c5c7'],
    cervicalSafeSwapId: 'press_seated_compression',
    altSwapIds: ["press_wall_straddle_press", "press_ctw_straddle_neg"],
    props: {
      box: { x: 26, y: 74, w: 30, h: 28 },
      comPlumb: true,
    },
    frames: [
      frame(
        'Box Start',
        poseFromWrist({
          wrist: pt(92, GROUND_Y),
          foreDeg: -92,
          upperDeg: -90,
          torsoDeg: -126,
          neckDeg: 90,
          headDeg: 90,
          ankleTarget: pt(50, 74),
          ankleBend: -1,
          backHipOffset: pt(-3, -2),
          backAnkleTarget: pt(48, 74),
          backAnkleBend: -1,
          segs: HS_SEGS,
        }),
        [arrow(pt(56, 68), pt(76, 28), 'green', pt(54, 42))],
      ),
      frame(
        'Press Up',
        poseFromWrist({
          wrist: pt(92, GROUND_Y),
          foreDeg: -95,
          upperDeg: -95,
          torsoDeg: -94,
          neckDeg: 90,
          headDeg: 90,
          thighDeg: -130,
          shinDeg: -130,
          backThighDeg: -52,
          backShinDeg: -48,
          segs: HS_SEGS,
        }),
        [arrow(pt(78, 30), pt(82, 16), 'green')],
        ['hip', 'wrist'],
      ),
    ],
  }),

  press_wall_straddle_press: ex({
    id: 'press_wall_straddle_press',
    name: 'Back-to-Wall Straddle Press HS',
    shortName: 'Wall Press HS',
    category: 'sa_skill',
    skillId: 'press_hs',
    rung: 4,
    isIsometric: false,
    equipment: ['floor', 'wall'],
    defaultCue: 'Glue sacrum lightly to wall and float wide legs up through compression.',
    keyCue: "Glue sacrum softly on ascent, compress wide thighs to ribs, peel off wall only past vertical.",
    progressionTrigger: "5\u00d73 strict wall reps zero elbow bend \u2192 advance to Floor Straddle Press HS",
    defaultTempoOrHold: "Tempo 3-1-3",
    defaultIntensity: "RPE 8.5",
    methodologyTag: "Static Specificity",
    setupCues: ['Hands flat 12 cm from wall', 'Feet floating in wide low straddle', 'Arms straight and shoulders elevated'],
    executionCues: ['Compress thighs close toward chest', 'Sweep wide legs upward smoothly', 'Peel hips off wall into stacked line at top'],
    formCues: ['Zero elbow bend', 'Lift from hips and scapular push', 'Control the descent just as slowly'],
    neckSafetyCue: 'Keep gaze between hands to avoid crunching upper neck against wall.',
    youtubeQuery: 'back to wall straddle press handstand form',
    contraindications: ['wrists', 'shoulders', 'neck_c5c7'],
    cervicalSafeSwapId: 'press_seated_compression',
    altSwapIds: ["press_box_straddle_press", "press_floor_straddle_press"],
    props: {
      wall: 'left',
      comPlumb: true,
    },
    frames: [
      frame(
        'Straddle',
        poseFromWrist({
          wrist: pt(48, GROUND_Y),
          foreDeg: -88,
          upperDeg: -86,
          torsoDeg: -122,
          neckDeg: 90,
          headDeg: 90,
          thighDeg: 28,
          shinDeg: 26,
          backHipOffset: pt(-3, -2),
          backThighDeg: 10,
          backShinDeg: 8,
          segs: HS_SEGS,
        }),
        [arrow(pt(72, 74), pt(70, 28), 'green', pt(86, 52))],
      ),
      frame('Stacked', hsWallStacked(50), [arrow(pt(64, 34), pt(58, 16), 'cyan')], ['hip', 'shoulder']),
    ],
  }),

  press_floor_straddle_press: ex({
    id: 'press_floor_straddle_press',
    name: 'Floor Straddle Press to Handstand',
    shortName: 'Straddle Press',
    category: 'sa_skill',
    skillId: 'press_hs',
    rung: 5,
    isIsometric: false,
    equipment: ['floor'],
    defaultCue: 'Planche slightly forward so hips rise directly above wrists with locked arms.',
    keyCue: "Slight planche lean loads wrists; lift hips vertically above shoulders before closing wide legs.",
    progressionTrigger: "4\u00d72 strict silent freestanding reps \u2192 advance to Floor Pike Press HS",
    defaultTempoOrHold: "Tempo 3-2-3",
    defaultIntensity: "RPE 8.5\u20139",
    methodologyTag: "Static Specificity",
    setupCues: ['Palms shoulder-width, fingers gripping', 'Wide pancake straddle facing floor', 'Push firmly into floor'],
    executionCues: ['Lean shoulders past wrists until toes float', 'Elevate hips above shoulders', 'Sweep straddle legs smoothly up and close'],
    formCues: ['Keep straight knees and active toes', 'Slow, silent float-off with zero jump', 'Pause 1s cleanly at top handstand'],
    neckSafetyCue: 'Maintain neutral cervical line looking gently ahead of palms.',
    youtubeQuery: 'floor straddle press to handstand tutorial',
    contraindications: ['wrists', 'shoulders', 'neck_c5c7'],
    cervicalSafeSwapId: 'press_seated_compression',
    altSwapIds: ["press_wall_straddle_press", "press_stalder_press"],
    props: {
      comPlumb: true,
      annotations: [{ x: 118, y: 26, text: "0\u00b0 lock", color: "#38BDF8" }],
    },
    frames: [
      frame(
        'Float',
        poseFromWrist({
          wrist: pt(82, GROUND_Y),
          foreDeg: -78,
          upperDeg: -74,
          torsoDeg: -136,
          neckDeg: 90,
          headDeg: 90,
          thighDeg: 148,
          shinDeg: 148,
          backHipOffset: pt(3, -2),
          backThighDeg: 162,
          backShinDeg: 162,
          segs: HS_SEGS,
        }),
        [arrow(pt(46, 66), pt(66, 20), 'green', pt(40, 36))],
      ),
      frame('Top HS', hsFreeStacked(80), [arrow(pt(94, 34), pt(94, 18), 'cyan')], ['hip', 'wrist']),
    ],
  }),

  press_floor_pike_press: ex({
    id: 'press_floor_pike_press',
    name: 'Floor Pike Press to Handstand',
    shortName: 'Pike Press HS',
    category: 'sa_skill',
    skillId: 'press_hs',
    rung: 6,
    isIsometric: false,
    equipment: ['floor'],
    defaultCue: 'Pull thighs straight to chest as shoulders counter-lean over fingertips.',
    keyCue: "Draw straight glued thighs straight up against ribs with 0\u00b0 elbows and deep hamstring pike.",
    progressionTrigger: "4\u00d72 strict slow pike presses \u2192 advance to Stalder Press HS",
    defaultTempoOrHold: "Tempo 4-1-3",
    defaultIntensity: "RPE 9",
    methodologyTag: "Static Specificity",
    setupCues: ['Hands flat on floor, legs glued together', 'Deep hamstring pike close to palms', 'Engage quads and point toes'],
    executionCues: ['Shift forward until straight toes lift cleanly', 'Lift hips vertically past shoulders', 'Unfold legs slowly into locked handstand'],
    formCues: ['Zero leg straddle or knee bend', 'Elbows remain locked straight', 'Controlled 3–4s cadence'],
    neckSafetyCue: 'Keep gaze between hands; stop if cervical spine feels compressed.',
    youtubeQuery: 'floor pike press to handstand strict tutorial',
    contraindications: ['wrists', 'shoulders', 'neck_c5c7', 'hamstrings'],
    cervicalSafeSwapId: 'press_seated_compression',
    altSwapIds: ["press_floor_straddle_press", "mob_pike_compression"],
    props: {
      comPlumb: true,
    },
    frames: [
      frame(
        'Pike Float',
        poseFromWrist({
          wrist: pt(82, GROUND_Y),
          foreDeg: -76,
          upperDeg: -72,
          torsoDeg: -138,
          neckDeg: 90,
          headDeg: 90,
          thighDeg: 152,
          shinDeg: 152,
          segs: HS_SEGS,
        }),
        [arrow(pt(40, 70), pt(68, 22), 'green', pt(38, 42))],
      ),
      frame('Top HS', hsFreeStraight(80), [arrow(pt(94, 36), pt(94, 18), 'cyan')], ['hip', 'shoulder']),
    ],
  }),

  press_stalder_press: ex({
    id: 'press_stalder_press',
    name: 'Stalder Press to Handstand',
    shortName: 'Stalder Press',
    category: 'sa_skill',
    skillId: 'press_hs',
    rung: 7,
    isIsometric: false,
    equipment: ['parallettes'],
    defaultCue: 'Sweep hips backward through your arms into a deep straddle lean, then press up.',
    keyCue: "Push parallettes away hard in straddle L, sweep hips high through arms, open slow to HS.",
    progressionTrigger: "3\u00d72 clean Stalder reps @ 2s HS finish \u2192 progress to weighted / Tempo 4-2-4",
    defaultTempoOrHold: "Tempo 3-2-3",
    defaultIntensity: "RPE 9",
    methodologyTag: "Static Specificity",
    setupCues: ['Low parallettes set shoulder-width', 'Start in compressed straddle L-sit', 'Lock elbows and depress shoulders'],
    executionCues: ['Swing legs backward between arms slowly', 'Push hips up toward ceiling as shoulders lean', 'Open smoothly into stacked handstand'],
    formCues: ['Maintain straight locked arms throughout', 'Keep knees completely straight in straddle', 'Hold steady 2s lockout at top'],
    neckSafetyCue: 'Keep chin softly neutral; swap to seated compression when fatigued.',
    youtubeQuery: 'stalder press to handstand parallettes tutorial',
    contraindications: ['wrists', 'shoulders', 'neck_c5c7', 'lower_back'],
    cervicalSafeSwapId: 'press_seated_compression',
    altSwapIds: ["press_floor_straddle_press", "lsit_parallettes"],
    props: {
      parallettes: { leftX: 78 },
      comPlumb: true,
    },
    frames: [
      frame(
        'Straddle L',
        poseFromWrist({
          wrist: pt(78, PARALLETTE_Y),
          foreDeg: -90,
          upperDeg: -90,
          torsoDeg: 94,
          neckDeg: -90,
          headDeg: -90,
          thighDeg: -14,
          shinDeg: -14,
          backHipOffset: pt(-3, -2),
          backThighDeg: -26,
          backShinDeg: -26,
          segs: HS_SEGS,
        }),
        [arrow(pt(112, 74), pt(76, 34), 'green', pt(124, 52))],
      ),
      frame(
        'Pressing',
        poseFromWrist({
          wrist: pt(78, PARALLETTE_Y),
          foreDeg: -74,
          upperDeg: -70,
          torsoDeg: -122,
          neckDeg: 90,
          headDeg: 90,
          thighDeg: -148,
          shinDeg: -152,
          backThighDeg: -42,
          backShinDeg: -40,
          segs: HS_SEGS,
        }),
        [arrow(pt(64, 18), pt(76, 12), 'cyan')],
        ['hip', 'shoulder'],
      ),
    ],
  }),

  // =========================================================================
  // 3. FRONT LEVER LADDER (rungs 0–7) — SA Pull
  // =========================================================================
  fl_scap_depress_hang: ex({
    id: 'fl_scap_depress_hang',
    name: 'Scapular Depress Active Hang',
    shortName: 'Active Hollow Hang',
    category: 'sa_pull',
    skillId: 'front_lever',
    rung: 0,
    isIsometric: true,
    equipment: ['bar'],
    defaultCue: 'Pull shoulders firmly down from ears while locking ribs and glutes hollow.',
    keyCue: "Depress shoulder blades away from ears, ribs down, PPT glutes hollow, 0\u00b0 locked elbows.",
    progressionTrigger: "4\u00d725s dead-still active hollow holds \u2192 advance to Tuck Front Lever",
    defaultTempoOrHold: "Strict Lock \u00b7 0\u00b0 Bend",
    defaultIntensity: "65% Max Hold",
    methodologyTag: "Deload / Primer",
    setupCues: ['Grip bar shoulder-width, thumbs wrapped', 'Lock elbows 100% straight', 'Squeeze legs together'],
    executionCues: ['Depress shoulder blades downward away from ears', 'Tuck tailbone into slight hollow curve', 'Hold cleanly with calm nasal breaths'],
    formCues: ['Zero elbow bending', 'No neck straining upward', 'Keep lats engaged without swinging'],
    youtubeQuery: 'active scapular hang hollow body front lever prep',
    contraindications: ['shoulders'],
    props: { barY: 18 },
    frames: [
      frame('Passive', hangDead(18, 80), [arrow(pt(66, 52), pt(66, 66), 'amber')]),
      frame(
        'Active',
        poseFromWrist({
          wrist: pt(80, 18),
          foreDeg: 98,
          upperDeg: 100,
          torsoDeg: 80,
          neckDeg: -102,
          headDeg: -98,
          thighDeg: 38,
          shinDeg: 150,
          segs: HANG_SEGS,
        }),
        [arrow(pt(68, 52), pt(68, 62), 'cyan')],
        ['shoulder', 'hip'],
      ),
    ],
  }),

  fl_tuck: ex({
    id: 'fl_tuck',
    name: 'Tuck Front Lever',
    shortName: 'Tuck FL',
    category: 'sa_pull',
    skillId: 'front_lever',
    rung: 1,
    isIsometric: true,
    equipment: ['bar'],
    defaultCue: 'Push the bar down toward thighs with straight arms and flat horizontal back.',
    keyCue: "0\u00b0 locked elbows, press bar downward to hips; retract/depress scapulae for flat horizontal PPT back.",
    progressionTrigger: "4\u00d720s flat-back holds @ 0\u00b0 elbow lock \u2192 advance to Adv. Tuck FL",
    defaultTempoOrHold: "Strict Lock \u00b7 0\u00b0 Bend",
    defaultIntensity: "65% Max Hold",
    methodologyTag: "Static Specificity",
    setupCues: ['Start hanging from bar, shoulder-width grip', 'Lock elbows straight and engage lats', 'Draw knees tightly toward chest'],
    executionCues: ['Pull hips up to shoulder height', 'Keep straight-arm tension pushing down on bar', 'Hold torso parallel to ground'],
    formCues: ['Elbows stay rigidly locked', 'Keep head neutral in line with spine', 'Avoid letting hips sag below shoulders'],
    youtubeQuery: 'tuck front lever form straight arms flat back',
    contraindications: ['elbows', 'shoulders'],
    altSwapIds: ["fl_row_tuck", "fl_scap_depress_hang"],
    props: {
      barY: 18,
      annotations: [{ x: 122, y: 58, text: "Flat back", color: "#38BDF8" }],
    },
    frames: [
      frame(
        'Entry',
        poseFromWrist({
          wrist: pt(80, 18),
          foreDeg: 96,
          upperDeg: 98,
          torsoDeg: 42,
          neckDeg: -120,
          headDeg: -115,
          thighDeg: -65,
          shinDeg: 28,
          segs: HANG_SEGS,
        }),
        [arrow(pt(88, 70), pt(96, 48), 'green', pt(98, 62))],
      ),
      frame(
        'Hold',
        poseFromWrist({
          wrist: pt(80, 18),
          foreDeg: 112,
          upperDeg: 116,
          torsoDeg: 0,
          neckDeg: 180,
          headDeg: 180,
          thighDeg: -110,
          shinDeg: -8,
          segs: HANG_SEGS,
        }),
        [arrow(pt(82, 48), pt(82, 36), 'cyan')],
        ['shoulder', 'hip'],
      ),
    ],
  }),

  fl_adv_tuck: ex({
    id: 'fl_adv_tuck',
    name: 'Advanced Tuck Front Lever',
    shortName: 'Adv Tuck FL',
    category: 'sa_pull',
    skillId: 'front_lever',
    rung: 2,
    isIsometric: true,
    equipment: ['bar'],
    defaultCue: 'Open hip angle to 90° while keeping spine completely flat and parallel.',
    keyCue: "0\u00b0 locked elbows, depress/retract scapulae, open hips to 90\u00b0 with neutral head and flat PPT line.",
    progressionTrigger: "4\u00d715s flat holds @ RPE \u2264 8.5 \u2192 advance to One-Leg FL + FL Raises",
    defaultTempoOrHold: "Strict Lock \u00b7 0\u00b0 Bend",
    defaultIntensity: "65% Max Hold",
    methodologyTag: "Static Specificity",
    setupCues: ['Secure locked-arm Tuck Front Lever', 'Retract slightly and depress scapulae', 'Neutral cervical alignment'],
    executionCues: ['Push knees away until thighs point straight up (90°)', 'Keep shins tucked horizontally toward bar', 'Squeeze lats relentlessly'],
    formCues: ['No lumbar rounding or hip drop', 'Arms angled backward straight', 'Breathe softly through braced abs'],
    youtubeQuery: 'advanced tuck front lever flat back tutorial',
    contraindications: ['elbows', 'shoulders'],
    altSwapIds: ["fl_row_adv_tuck", "fl_ice_cream_maker"],
    props: {
      barY: 18,
      annotations: [{ x: 122, y: 58, text: "90\u00b0 hips", color: "#38BDF8" }],
    },
    frames: [
      frame(
        'Tuck',
        poseFromWrist({
          wrist: pt(80, 18),
          foreDeg: 112,
          upperDeg: 116,
          torsoDeg: 0,
          neckDeg: 180,
          headDeg: 180,
          thighDeg: -110,
          shinDeg: -8,
          segs: HANG_SEGS,
        }),
        [arrow(pt(90, 32), pt(106, 30), 'green')],
      ),
      frame(
        'Adv Tuck',
        poseFromWrist({
          wrist: pt(80, 18),
          foreDeg: 116,
          upperDeg: 120,
          torsoDeg: 0,
          neckDeg: 180,
          headDeg: 180,
          thighDeg: -90,
          shinDeg: 0,
          segs: HANG_SEGS,
        }),
        [arrow(pt(96, 46), pt(114, 46), 'cyan')],
        ['shoulder', 'hip'],
      ),
    ],
  }),

  fl_one_leg: ex({
    id: 'fl_one_leg',
    name: 'One-Leg Front Lever',
    shortName: '1-Leg FL',
    category: 'sa_pull',
    skillId: 'front_lever',
    rung: 3,
    isIsometric: true,
    equipment: ['bar'],
    defaultCue: 'Extend one leg horizontally while locking hips square and flat.',
    keyCue: "0\u00b0 locked elbows, depress lats pulling bar down, square PPT hips; extend straight leg level, toes pointed.",
    progressionTrigger: "4\u00d712s each leg square hips \u2192 advance to Half-Lay FL",
    defaultTempoOrHold: "Strict Lock \u00b7 0\u00b0 Bend",
    defaultIntensity: "65% Max Hold",
    methodologyTag: "Static Specificity",
    setupCues: ['Enter flat Advanced Tuck Front Lever', 'Alternate which leg extends each set', 'Brace obliques against hip twist'],
    executionCues: ['Extend front leg straight horizontally', 'Keep tucked heel pulled near glute', 'Press bar down to keep shoulders level'],
    formCues: ['No rotational dip toward extended leg', 'Straight locked elbows', 'Point toe on extended leg'],
    youtubeQuery: 'one leg front lever progression form cues',
    contraindications: ['elbows', 'shoulders'],
    props: { barY: 18 },
    frames: [
      frame(
        'Adv Tuck',
        poseFromWrist({
          wrist: pt(78, 18),
          foreDeg: 116,
          upperDeg: 120,
          torsoDeg: 0,
          neckDeg: 180,
          headDeg: 180,
          thighDeg: -90,
          shinDeg: 0,
          segs: HANG_SEGS,
        }),
        [arrow(pt(104, 34), pt(124, 46), 'green')],
      ),
      frame(
        'One Leg',
        poseFromWrist({
          wrist: pt(78, 18),
          foreDeg: 122,
          upperDeg: 126,
          torsoDeg: 0,
          neckDeg: 180,
          headDeg: 180,
          thighDeg: 0,
          shinDeg: 0,
          backHipOffset: pt(-2, -2),
          backThighDeg: -95,
          backShinDeg: 6,
          segs: HANG_SEGS,
        }),
        [arrow(pt(118, 42), pt(132, 42), 'cyan')],
        ['hip', 'ankle'],
      ),
    ],
  }),

  fl_half_lay: ex({
    id: 'fl_half_lay',
    name: 'Half-Lay Front Lever',
    shortName: 'Half-Lay FL',
    category: 'sa_pull',
    skillId: 'front_lever',
    rung: 4,
    isIsometric: true,
    equipment: ['bar'],
    defaultCue: 'Keep glutes squeezed straight so thighs extend parallel and shins drop 90°.',
    keyCue: "0\u00b0 locked elbows, depress scapulae pressing bar down, 180\u00b0 PPT hips, vertical shins\u2014zero waist pike.",
    progressionTrigger: "4\u00d710s level hips @ 0\u00b0 bend \u2192 advance to Straddle FL",
    defaultTempoOrHold: "Strict Lock \u00b7 0\u00b0 Bend",
    defaultIntensity: "65\u201370% Max Hold",
    methodologyTag: "Static Specificity",
    setupCues: ['Start from strong one-leg front lever', 'Depress lats aggressively downward', 'Squeeze inner thighs together'],
    executionCues: ['Open BOTH hips to 180° horizontal', 'Bend knees 90° with shins vertical down', 'Hold hips level with shoulders'],
    formCues: ['Avoid sagging hips into pike', 'Keep elbows locked', 'Neutral gaze toward ceiling/bar'],
    youtubeQuery: 'half lay front lever form tutorial',
    contraindications: ['elbows', 'shoulders', 'lower_back'],
    props: { barY: 18 },
    frames: [
      frame(
        'Setup',
        poseFromWrist({
          wrist: pt(78, 18),
          foreDeg: 120,
          upperDeg: 124,
          torsoDeg: 0,
          neckDeg: 180,
          headDeg: 180,
          thighDeg: 0,
          shinDeg: 0,
          backHipOffset: pt(-2, -2),
          backThighDeg: -95,
          backShinDeg: 6,
          segs: HANG_SEGS,
        }),
        [arrow(pt(108, 34), pt(108, 56), 'green')],
      ),
      frame(
        'Half Lay',
        poseFromWrist({
          wrist: pt(78, 18),
          foreDeg: 124,
          upperDeg: 128,
          torsoDeg: 0,
          neckDeg: 180,
          headDeg: 180,
          thighDeg: 0,
          shinDeg: 90,
          segs: HANG_SEGS,
        }),
        [arrow(pt(100, 62), pt(118, 50), 'cyan')],
        ['hip', 'knee'],
      ),
    ],
  }),

  fl_straddle: ex({
    id: 'fl_straddle',
    name: 'Straddle Front Lever',
    shortName: 'Straddle FL',
    category: 'sa_pull',
    skillId: 'front_lever',
    rung: 5,
    isIsometric: true,
    equipment: ['bar'],
    defaultCue: 'Split straight legs wide horizontally and squeeze glutes dead flat.',
    keyCue: "0\u00b0 locked elbows, depress lats pressing bar down, wide straight legs with hard glute squeeze (PPT).",
    progressionTrigger: "5\u00d78s flat horizontal holds \u2192 advance to Full Front Lever",
    defaultTempoOrHold: "Strict Lock \u00b7 0\u00b0 Bend",
    defaultIntensity: "65\u201370% Max Hold",
    methodologyTag: "Static Specificity",
    setupCues: ['Pull into inverted hang above bar', 'Press lats hard with locked elbows', 'Point toes firmly'],
    executionCues: ['Open legs into wide symmetrical straddle', 'Lower hips slowly to exact horizontal line', 'Freeze position cleanly'],
    formCues: ['Zero hip pike or sag', 'Elbows never soften', 'Neck stays relaxed and aligned'],
    youtubeQuery: 'straddle front lever form tutorial cues',
    contraindications: ['elbows', 'shoulders', 'lower_back'],
    props: { barY: 18 },
    frames: [
      frame(
        'Inverted',
        poseFromWrist({
          wrist: pt(78, 18),
          foreDeg: 118,
          upperDeg: 120,
          torsoDeg: -22,
          neckDeg: 162,
          headDeg: 162,
          thighDeg: -14,
          shinDeg: -14,
          backHipOffset: pt(-2, -2),
          backThighDeg: -28,
          backShinDeg: -28,
          segs: HANG_SEGS,
        }),
        [arrow(pt(112, 26), pt(116, 46), 'amber')],
      ),
      frame(
        'Straddle',
        poseFromWrist({
          wrist: pt(78, 18),
          foreDeg: 128,
          upperDeg: 132,
          torsoDeg: 0,
          neckDeg: 180,
          headDeg: 180,
          thighDeg: 0,
          shinDeg: 0,
          backHipOffset: pt(-2, -2),
          backThighDeg: -14,
          backShinDeg: -14,
          segs: HANG_SEGS,
        }),
        [arrow(pt(118, 42), pt(132, 42), 'cyan')],
        ['shoulder', 'hip', 'ankle'],
      ),
    ],
  }),

  fl_full: ex({
    id: 'fl_full',
    name: 'Full Front Lever',
    shortName: 'Full FL',
    category: 'sa_pull',
    skillId: 'front_lever',
    rung: 6,
    isIsometric: true,
    equipment: ['bar'],
    defaultCue: 'Press straight arms down, squeeze glutes together, hold razor-straight.',
    keyCue: "0\u00b0 locked elbows, depress scapulae, glue ankles, crush glutes into PPT\u2014one unbroken steel line.",
    progressionTrigger: "5\u00d78s dead-horizontal locked holds \u2192 advance to Full FL Pull",
    defaultTempoOrHold: "Strict Lock \u00b7 0\u00b0 Bend",
    defaultIntensity: "65\u201370% Max Hold",
    methodologyTag: "Static Specificity",
    setupCues: ['Firm false-neutral bar grip', 'Pull through inverted hang or tuck extension', 'Lock elbows and retract-depress scapulae'],
    executionCues: ['Bring legs tightly together and fully straight', 'Lower smoothly until parallel to floor', 'Hold crisp horizontal tension'],
    formCues: ['Zero hip drop below shoulders', 'Pointed toes, locked knees', 'Body forms one unbroken line'],
    youtubeQuery: 'full front lever perfect form tutorial',
    contraindications: ['elbows', 'shoulders', 'lower_back'],
    altSwapIds: ["fl_band_full", "fl_straddle"],
    props: {
      barY: 18,
      annotations: [{ x: 120, y: 56, text: "180\u00b0 PPT", color: "#38BDF8" }],
    },
    frames: [
      frame(
        'Lower In',
        poseFromWrist({
          wrist: pt(78, 18),
          foreDeg: 126,
          upperDeg: 128,
          torsoDeg: -20,
          neckDeg: 162,
          headDeg: 162,
          thighDeg: -18,
          shinDeg: -18,
          segs: HANG_SEGS,
        }),
        [arrow(pt(116, 28), pt(118, 44), 'amber')],
      ),
      frame(
        'Full Hold',
        poseFromWrist({
          wrist: pt(78, 18),
          foreDeg: 132,
          upperDeg: 135,
          torsoDeg: 0,
          neckDeg: 180,
          headDeg: 180,
          thighDeg: 0,
          shinDeg: 0,
          segs: HANG_SEGS,
        }),
        [arrow(pt(78, 46), pt(78, 36), 'cyan')],
        ['shoulder', 'hip', 'ankle'],
      ),
    ],
  }),

  fl_full_pull: ex({
    id: 'fl_full_pull',
    name: 'Full Front Lever Pull',
    shortName: 'FL Pull',
    category: 'sa_pull',
    skillId: 'front_lever',
    rung: 7,
    isIsometric: false,
    equipment: ['bar'],
    defaultCue: 'Sweep locked body seamlessly from dead hang up through horizontal lever.',
    keyCue: "Drive straight arms downward sweeping locked body from dead hang through horizontal\u2014zero swing.",
    progressionTrigger: "4\u00d73 strict dead-hang-to-horizontal pulls \u2192 add 2s horizontal pause",
    defaultTempoOrHold: "Tempo 3-1-3",
    defaultIntensity: "RPE 8.5\u20139",
    methodologyTag: "Sticking-Point Transfer",
    setupCues: ['Tight active hollow hang on bar', 'Thumbs wrapped securely', 'Straight locked elbows'],
    executionCues: ['Drive downward through straight arms like a pullover', 'Rise smoothly past horizontal without bending knees', 'Lower slowly back under full tension'],
    formCues: ['Zero hip swing or momentum kick', 'Keep elbows straight top to bottom', 'Pause 1s passing horizontal'],
    youtubeQuery: 'full front lever raises pulls strict form',
    contraindications: ['elbows', 'shoulders', 'lower_back'],
    altSwapIds: ["fl_raise_pull", "fl_band_full"],
    props: { barY: 18 },
    frames: [
      frame(
        'Hang',
        poseFromWrist({
          wrist: pt(78, 18),
          foreDeg: 95,
          upperDeg: 95,
          torsoDeg: 82,
          neckDeg: -95,
          headDeg: -95,
          thighDeg: 30,
          shinDeg: 36,
          segs: HANG_SEGS,
        }),
        [arrow(pt(96, 86), pt(122, 46), 'green', pt(122, 78))],
      ),
      frame(
        'Horizontal',
        poseFromWrist({
          wrist: pt(78, 18),
          foreDeg: 132,
          upperDeg: 135,
          torsoDeg: 0,
          neckDeg: 180,
          headDeg: 180,
          thighDeg: 0,
          shinDeg: 0,
          segs: HANG_SEGS,
        }),
        [arrow(pt(118, 44), pt(102, 24), 'cyan')],
        ['shoulder', 'hip'],
      ),
    ],
  }),

  // =========================================================================
  // 4. PLANCHE LADDER (rungs 0–7) — SA Push
  // =========================================================================
  pl_planche_lean: ex({
    id: 'pl_planche_lean',
    name: 'Planche Lean',
    shortName: 'Planche Lean',
    category: 'sa_push',
    skillId: 'planche',
    rung: 0,
    isIsometric: true,
    equipment: ['floor'],
    defaultCue: 'Protract shoulder blades wide and shift shoulders well past wrists.',
    keyCue: "Protract + depress hard, lock PPT hollow, push shoulders 8\u201315 cm past wrists at 0\u00b0 elbow bend.",
    progressionTrigger: "4\u00d725s @ +10 cm lean (mark tape!) \u2192 advance 2 cm further or to Tuck Planche",
    defaultTempoOrHold: "Strict Lock \u00b7 0\u00b0 Bend",
    defaultIntensity: "65% Max Lean",
    methodologyTag: "Static Specificity",
    setupCues: ['Hands shoulder-width, fingers turned 45° outward', 'Lock elbows and rotate elbow pits forward', 'Squeeze glutes into hollow line'],
    executionCues: ['Lean torso forward steadily keeping toes planted', 'Push floor away to round upper back slightly', 'Hold target lean angle with steady breathing'],
    formCues: ['Zero hip pike or sag', 'Elbows remain 100% locked', 'Wrists warmed thoroughly first'],
    neckSafetyCue: 'Zero inversion; great cervical-safe straight-arm pressing progression.',
    youtubeQuery: 'planche lean proper form protraction PPT tutorial',
    contraindications: ['wrists', 'elbows', 'shoulders'],
    altSwapIds: ["scapula_pushup", "pl_tuck"],
    props: {
      annotations: [{ x: 114, y: 48, text: "~12cm lean", color: "#38BDF8" }],
    },
    frames: [
      frame(
        'Plank',
        poseFromWrist({
          wrist: pt(88, GROUND_Y),
          foreDeg: -90,
          upperDeg: -90,
          torsoDeg: 152,
          neckDeg: -22,
          headDeg: -22,
          ankleTarget: pt(28, GROUND_Y),
          ankleBend: 1,
          segs: { torso: 29, upper: 16.08, fore: 15.5, thigh: 20, shin: 19 },
        }),
        [arrow(pt(92, 66), pt(110, 68), 'green')],
      ),
      frame(
        'Lean Hold',
        poseFromWrist({
          wrist: pt(88, GROUND_Y),
          foreDeg: -68,
          upperDeg: -64,
          torsoDeg: 150,
          neckDeg: -22,
          headDeg: -22,
          ankleTarget: pt(38, GROUND_Y),
          ankleBend: 1,
          segs: { torso: 29, upper: 16.08, fore: 15.5, thigh: 20, shin: 19 },
        }),
        [arrow(pt(104, 70), pt(116, 70), 'cyan')],
        ['shoulder', 'wrist'],
      ),
    ],
  }),

  pl_frog_stand: ex({
    id: 'pl_frog_stand',
    name: 'Frog Stand (Crow Pose)',
    shortName: 'Frog Stand',
    category: 'sa_push',
    skillId: 'planche',
    rung: 1,
    isIsometric: true,
    equipment: ['floor'],
    defaultCue: 'Shift forward until knees balance calmly on elbows and toes float free.',
    keyCue: "Knees braced above elbows (aim toward 0\u00b0 locked arms), claw fingertips, protract upper back, hollow ribs.",
    progressionTrigger: "4\u00d725s calm finger-balanced holds \u2192 progress elbows straight into Tuck Planche",
    defaultTempoOrHold: "Quiet Finger Balance",
    defaultIntensity: "65% Max Hold",
    methodologyTag: "Deload / Primer",
    setupCues: ['Hands shoulder-width, fingers clawing floor', 'Rest inside of knees cleanly on triceps', 'Look forward ahead of fingertips'],
    executionCues: ['Lean gently forward onto bent arms', 'Lift feet off floor one at a time', 'Pull heels up toward glutes'],
    formCues: ['Balance with finger pressure—not neck strain', 'Keep upper back gently rounded', 'Gradually work toward straighter arms'],
    neckSafetyCue: 'Look diagonally ahead, keeping head off floor; swap to planche lean if wrists/neck flare.',
    youtubeQuery: 'frog stand crow pose tutorial calisthenics planche',
    contraindications: ['wrists', 'elbows', 'shoulders'],
    cervicalSafeSwapId: 'pl_planche_lean',
    frames: [
      frame(
        'Setup',
        poseFromWrist({
          wrist: pt(86, GROUND_Y),
          foreDeg: -82,
          upperDeg: -118,
          torsoDeg: 156,
          neckDeg: -18,
          headDeg: -18,
          ankleTarget: pt(44, GROUND_Y),
          ankleBend: -1,
          segs: { torso: 28.08, upper: 16.08, fore: 15.5, thigh: 19.5, shin: 18.5 },
        }),
        [arrow(pt(48, 96), pt(54, 78), 'green')],
      ),
      frame(
        'Balance',
        poseFromWrist({
          wrist: pt(86, GROUND_Y),
          foreDeg: -66,
          upperDeg: -112,
          torsoDeg: 170,
          neckDeg: -12,
          headDeg: -10,
          thighDeg: 12,
          shinDeg: 152,
          segs: { torso: 28.08, upper: 16.2, fore: 15.5, thigh: 19.5, shin: 18.5 },
        }),
        [arrow(pt(54, 82), pt(64, 76), 'cyan')],
        ['elbow', 'wrist'],
      ),
    ],
  }),

  pl_tuck: ex({
    id: 'pl_tuck',
    name: 'Tuck Planche',
    shortName: 'Tuck Planche',
    category: 'sa_push',
    skillId: 'planche',
    rung: 2,
    isIsometric: true,
    equipment: ['parallettes'],
    defaultCue: 'Lock elbows straight, push upper back tall, and pull knees tight to chest.',
    keyCue: "0\u00b0 locked elbows rotated forward, protract + depress dome, hollow ribs, knees high, hips level.",
    progressionTrigger: "4\u00d715s locked-arm holds @ 0\u00b0 bend \u2192 advance to Adv. Tuck Planche",
    defaultTempoOrHold: "Strict Lock \u00b7 0\u00b0 Bend",
    defaultIntensity: "65% Max Hold",
    methodologyTag: "Static Specificity",
    setupCues: ['Grip parallettes firmly, wrists stacked', 'Lock elbow pits facing forward', 'Round upper back with strong protraction'],
    executionCues: ['Lean shoulders ahead of hands', 'Lift tucked knees smoothly off floor', 'Keep hips level with shoulder line'],
    formCues: ['Zero elbow bend', 'No collapsing shoulders into ears', 'Hold gaze slightly forward'],
    youtubeQuery: 'tuck planche parallettes form tutorial protraction',
    contraindications: ['wrists', 'elbows', 'shoulders'],
    altSwapIds: ["pl_planche_lean", "pl_tuck_press"],
    props: {
      parallettes: { leftX: 84 },
      comPlumb: true,
      annotations: [{ x: 116, y: 36, text: "0\u00b0 + dome", color: "#38BDF8" }],
    },
    frames: [
      frame(
        'Lean In',
        poseFromWrist({
          wrist: pt(84, PARALLETTE_Y),
          foreDeg: -76,
          upperDeg: -74,
          torsoDeg: 152,
          neckDeg: -20,
          headDeg: -20,
          ankleTarget: pt(40, GROUND_Y),
          ankleBend: -1,
          segs: { torso: 29, upper: 16.5, fore: 16, thigh: 19.5, shin: 18.5 },
        }),
        [arrow(pt(46, 94), pt(66, 72), 'green', pt(44, 80))],
      ),
      frame(
        'Tuck Hold',
        poseFromWrist({
          wrist: pt(84, PARALLETTE_Y),
          foreDeg: -70,
          upperDeg: -68,
          torsoDeg: 180,
          neckDeg: 0,
          headDeg: 0,
          thighDeg: 70,
          shinDeg: 170,
          segs: { torso: 29, upper: 16.5, fore: 16, thigh: 19.5, shin: 18.5 },
        }),
        [arrow(pt(96, 58), pt(106, 58), 'cyan')],
        ['shoulder', 'elbow', 'hip'],
      ),
    ],
  }),

  pl_adv_tuck: ex({
    id: 'pl_adv_tuck',
    name: 'Advanced Tuck Planche',
    shortName: 'Adv Tuck Planche',
    category: 'sa_push',
    skillId: 'planche',
    rung: 3,
    isIsometric: true,
    equipment: ['parallettes'],
    defaultCue: 'Push hips backward to flatten the spine while leaning shoulders further forward.',
    keyCue: "0\u00b0 locked elbows rotated forward, full protraction dome, 90\u00b0 flat hollow PPT back; lean +3 cm forward.",
    progressionTrigger: "5\u00d712s flat-back holds zero elbow bend \u2192 advance to One-Leg Planche",
    defaultTempoOrHold: "Strict Lock \u00b7 0\u00b0 Bend",
    defaultIntensity: "65\u201370% Max Hold",
    methodologyTag: "Static Specificity",
    setupCues: ['Solid 15s locked-arm Tuck Planche', 'Strong scapular protraction and depression', 'Core tightly braced'],
    executionCues: ['Unroll lower back into flat horizontal line', 'Open knees directly below hips (90°)', 'Match with deeper forward lean over hands'],
    formCues: ['Straight elbows, active forward lean', 'Back completely flat—no rounded banana', 'Toes tucked back horizontally'],
    youtubeQuery: 'advanced tuck planche flat back tutorial',
    contraindications: ['wrists', 'elbows', 'shoulders'],
    altSwapIds: ["pl_tuck", "pl_tuck_pushup"],
    props: {
      parallettes: { leftX: 84 },
      comPlumb: true,
      annotations: [{ x: 116, y: 34, text: "90\u00b0 flat", color: "#38BDF8" }],
    },
    frames: [
      frame(
        'Tuck',
        poseFromWrist({
          wrist: pt(84, PARALLETTE_Y),
          foreDeg: -70,
          upperDeg: -68,
          torsoDeg: 180,
          neckDeg: 0,
          headDeg: 0,
          thighDeg: 70,
          shinDeg: 170,
          segs: { torso: 29, upper: 16.5, fore: 16, thigh: 19.5, shin: 18.5 },
        }),
        [arrow(pt(72, 74), pt(54, 74), 'green')],
      ),
      frame(
        'Adv Tuck',
        poseFromWrist({
          wrist: pt(84, PARALLETTE_Y),
          foreDeg: -66,
          upperDeg: -62,
          torsoDeg: 180,
          neckDeg: 0,
          headDeg: 0,
          thighDeg: 90,
          shinDeg: 180,
          segs: { torso: 29, upper: 16.5, fore: 16, thigh: 19.5, shin: 18.5 },
        }),
        [arrow(pt(100, 58), pt(114, 58), 'cyan')],
        ['shoulder', 'hip'],
      ),
    ],
  }),

  pl_one_leg: ex({
    id: 'pl_one_leg',
    name: 'One-Leg Planche',
    shortName: '1-Leg Planche',
    category: 'sa_push',
    skillId: 'planche',
    rung: 4,
    isIsometric: true,
    equipment: ['parallettes'],
    defaultCue: 'Shoot one leg straight back at hip height while leaning forward symmetrically.',
    keyCue: "0\u00b0 locked elbows forward, protract + depress hard, extend one leg level with PPT squeeze; resist twist.",
    progressionTrigger: "4\u00d710s each leg square hips \u2192 advance to Straddle Planche",
    defaultTempoOrHold: "Strict Lock \u00b7 0\u00b0 Bend",
    defaultIntensity: "65\u201370% Max Hold",
    methodologyTag: "Static Specificity",
    setupCues: ['Establish flat Adv Tuck Planche', 'Lock straight arms hard', 'Alternate front/back leg each set'],
    executionCues: ['Extend one leg fully backward horizontally', 'Keep opposite knee tucked under hip', 'Squeeze glute on straight leg'],
    formCues: ['Do not twist pelvis sideways', 'Keep hips level with shoulders', 'Zero elbow bending'],
    youtubeQuery: 'one leg planche tutorial form tips',
    contraindications: ['wrists', 'elbows', 'shoulders'],
    altSwapIds: ["pl_adv_tuck", "pl_straddle"],
    props: {
      parallettes: { leftX: 86 },
      comPlumb: true,
    },
    frames: [
      frame(
        'Adv Tuck',
        poseFromWrist({
          wrist: pt(86, PARALLETTE_Y),
          foreDeg: -66,
          upperDeg: -62,
          torsoDeg: 180,
          neckDeg: 0,
          headDeg: 0,
          thighDeg: 90,
          shinDeg: 180,
          segs: { torso: 29, upper: 16.5, fore: 16, thigh: 19.5, shin: 18.5 },
        }),
        [arrow(pt(60, 76), pt(38, 62), 'green')],
      ),
      frame(
        'One Leg',
        poseFromWrist({
          wrist: pt(86, PARALLETTE_Y),
          foreDeg: -60,
          upperDeg: -58,
          torsoDeg: 180,
          neckDeg: 0,
          headDeg: 0,
          thighDeg: 180,
          shinDeg: 180,
          backHipOffset: pt(-2, -2),
          backThighDeg: 92,
          backShinDeg: 180,
          segs: { torso: 29, upper: 16.5, fore: 16, thigh: 19.5, shin: 18.5 },
        }),
        [arrow(pt(36, 56), pt(22, 56), 'cyan')],
        ['hip', 'ankle'],
      ),
    ],
  }),

  pl_straddle: ex({
    id: 'pl_straddle',
    name: 'Straddle Planche',
    shortName: 'Straddle Planche',
    category: 'sa_push',
    skillId: 'planche',
    rung: 5,
    isIsometric: true,
    equipment: ['parallettes'],
    defaultCue: 'Open straight legs wide, tuck tailbone under, and drive lean past wrists.',
    keyCue: "0\u00b0 locked elbows forward, protract + depress hard, wide straight legs, crush tailbone into PPT ahead of hands.",
    progressionTrigger: "5\u00d78s flat horizontal holds \u2192 advance to Full Planche",
    defaultTempoOrHold: "Strict Lock \u00b7 0\u00b0 Bend",
    defaultIntensity: "65\u201370% Max Hold",
    methodologyTag: "Static Specificity",
    setupCues: ['Grip parallettes tightly, fingers locked', 'Protract and depress shoulders tall', 'Engage glutes and quads before lift'],
    executionCues: ['Press into deep forward planche lean', 'Straddle straight legs wide at shoulder height', 'Hold flat horizontal spine'],
    formCues: ['Avoid sagging lower back into anterior tilt', 'Elbows rigidly straight', 'Toes pointed sharply'],
    youtubeQuery: 'straddle planche tutorial proper form PPT',
    contraindications: ['wrists', 'elbows', 'shoulders'],
    altSwapIds: ["pl_one_leg", "pl_full"],
    props: {
      parallettes: { leftX: 88 },
      comPlumb: true,
    },
    frames: [
      frame(
        'Lift',
        poseFromWrist({
          wrist: pt(88, PARALLETTE_Y),
          foreDeg: -62,
          upperDeg: -58,
          torsoDeg: 168,
          neckDeg: -6,
          headDeg: -6,
          thighDeg: 162,
          shinDeg: 162,
          backHipOffset: pt(-2, -2),
          backThighDeg: 148,
          backShinDeg: 148,
          segs: { torso: 29, upper: 16.5, fore: 16, thigh: 19.5, shin: 18.5 },
        }),
        [arrow(pt(46, 76), pt(34, 62), 'green')],
      ),
      frame(
        'Straddle',
        poseFromWrist({
          wrist: pt(88, PARALLETTE_Y),
          foreDeg: -58,
          upperDeg: -56,
          torsoDeg: 180,
          neckDeg: 0,
          headDeg: 0,
          thighDeg: 180,
          shinDeg: 180,
          backHipOffset: pt(-2, -2),
          backThighDeg: 166,
          backShinDeg: 166,
          segs: { torso: 29, upper: 16.5, fore: 16, thigh: 19.5, shin: 18.5 },
        }),
        [arrow(pt(108, 56), pt(124, 56), 'cyan')],
        ['shoulder', 'hip', 'ankle'],
      ),
    ],
  }),

  pl_full: ex({
    id: 'pl_full',
    name: 'Full Planche',
    shortName: 'Full Planche',
    category: 'sa_push',
    skillId: 'planche',
    rung: 6,
    isIsometric: true,
    equipment: ['parallettes'],
    defaultCue: 'Glue ankles together, lock knees and elbows, hold pure horizontal line.',
    keyCue: "0\u00b0 locked elbows (pits forward), ankles glued, full protraction + depression holding razor-flat PPT line.",
    progressionTrigger: "5\u00d76s strict horizontal holds \u2192 advance to Full Planche Push-Up",
    defaultTempoOrHold: "Strict Lock \u00b7 0\u00b0 Bend",
    defaultIntensity: "65\u201370% Max Hold",
    methodologyTag: "Static Specificity",
    setupCues: ['Strong protracted shoulders on parallettes', 'Turn elbow pits forward', 'Posterior pelvic tilt locked in'],
    executionCues: ['Lean shoulders far ahead of handles', 'Bring straight legs tightly together parallel to floor', 'Freeze body cleanly in single straight plane'],
    formCues: ['Zero hip pike or lumbar arch', 'No elbow bending', 'Calm breathing under tension'],
    youtubeQuery: 'full planche tutorial form alignment',
    contraindications: ['wrists', 'elbows', 'shoulders'],
    altSwapIds: ["pl_straddle", "pl_full_pushup"],
    props: {
      parallettes: { leftX: 88 },
      comPlumb: true,
      annotations: [{ x: 118, y: 34, text: "180\u00b0 PPT", color: "#38BDF8" }],
    },
    frames: [
      frame(
        'Tuck In',
        poseFromWrist({
          wrist: pt(88, PARALLETTE_Y),
          foreDeg: -66,
          upperDeg: -64,
          torsoDeg: 170,
          neckDeg: -6,
          headDeg: -6,
          thighDeg: 92,
          shinDeg: 178,
          segs: { torso: 29, upper: 16.5, fore: 16, thigh: 19.5, shin: 18.5 },
        }),
        [arrow(pt(64, 72), pt(40, 62), 'green')],
        ['hip', 'knee'],
      ),
      frame(
        'Full Hold',
        poseFromWrist({
          wrist: pt(88, PARALLETTE_Y),
          foreDeg: -56,
          upperDeg: -54,
          torsoDeg: 180,
          neckDeg: 0,
          headDeg: 0,
          thighDeg: 180,
          shinDeg: 180,
          segs: { torso: 29, upper: 16.5, fore: 16, thigh: 19.5, shin: 18.5 },
        }),
        [arrow(pt(112, 58), pt(126, 58), 'cyan')],
        ['shoulder', 'hip', 'ankle'],
      ),
    ],
  }),

  pl_full_pushup: ex({
    id: 'pl_full_pushup',
    name: 'Full Planche Push-Up',
    shortName: 'Planche PU',
    category: 'sa_push',
    skillId: 'planche',
    rung: 7,
    isIsometric: false,
    equipment: ['parallettes'],
    defaultCue: 'Keep horizontal body rigid like a plank while bending elbows down and pressing out.',
    keyCue: "Preserve exact horizontal planche lean as elbows tuck backward; press straight to full protraction dome.",
    progressionTrigger: "4\u00d72 strict full-ROM reps \u2192 progress to 2s top/bottom pauses",
    defaultTempoOrHold: "Tempo 3-1-X",
    defaultIntensity: "RPE 9",
    methodologyTag: "Sticking-Point Transfer",
    setupCues: ['Establish 2s locked Full Planche', 'Wrists stacked fiercely onto handles', 'Squeeze glutes and quads tightly'],
    executionCues: ['Bend elbows backward keeping lean forward', 'Lower chest close to handles with hips flat', 'Press strongly back to locked Full Planche'],
    formCues: ['Zero hip drop at bottom', 'Legs remain completely glued together', 'Pause top and bottom with control'],
    youtubeQuery: 'full planche push up strict form tutorial',
    contraindications: ['wrists', 'elbows', 'shoulders'],
    altSwapIds: ["pl_tuck_pushup", "pseudo_planche_pushup"],
    props: { parallettes: { leftX: 88 } },
    frames: [
      frame(
        'Top',
        poseFromWrist({
          wrist: pt(88, PARALLETTE_Y),
          foreDeg: -56,
          upperDeg: -54,
          torsoDeg: 180,
          neckDeg: 0,
          headDeg: 0,
          thighDeg: 180,
          shinDeg: 180,
          segs: { torso: 29, upper: 16.5, fore: 16, thigh: 19.5, shin: 18.5 },
        }),
        [arrow(pt(72, 66), pt(72, 80), 'amber')],
      ),
      frame(
        'Bottom',
        poseFromShoulderIKWrist(pt(104, 80), pt(88, PARALLETTE_Y), 1, 180, 180, 180, {
          neckDeg: 0,
          headDeg: 0,
          segs: { torso: 29, upper: 16.5, fore: 16, thigh: 19.5, shin: 18.5 },
        }),
        [arrow(pt(72, 78), pt(72, 62), 'green')],
        ['shoulder', 'elbow'],
      ),
    ],
  }),

  // =========================================================================
  // 5. BACK LEVER LADDER (rungs 0–7) — SA Skill
  // =========================================================================
  bl_german_hang: ex({
    id: 'bl_german_hang',
    name: 'German Hang',
    shortName: 'German Hang',
    category: 'sa_skill',
    skillId: 'back_lever',
    rung: 0,
    isIsometric: true,
    equipment: ['bar'],
    defaultCue: 'Relax gently into shoulder extension with chest proud and elbows straight.',
    keyCue: "0\u00b0 locked elbows in shoulder extension, depress scapulae smoothly, soft hollow ribs; slow exhales.",
    progressionTrigger: "4\u00d725s pain-free holds zero anterior pinch \u2192 advance to Skin the Cat",
    defaultTempoOrHold: "Strict Lock \u00b7 0\u00b0 Bend",
    defaultIntensity: "60\u201365% Tolerance",
    methodologyTag: "Prehab / Tendon",
    setupCues: ['Tuck through arms underneath bar or rings', 'Keep secure supinated or neutral grip', 'Stop before any sharp anterior shoulder pinch'],
    executionCues: ['Unroll legs carefully downward behind arms', 'Hold calm extended-shoulder stretch', 'Tuck tightly back out to dismount safely'],
    formCues: ['Ease into depth across weeks', 'Keep slight biceps-tendon awareness', 'Breathe slow and steady'],
    youtubeQuery: 'german hang tutorial shoulder mobility back lever prep',
    contraindications: ['shoulders', 'elbows'],
    props: { barY: 18 },
    frames: [
      frame(
        'Tuck In',
        poseFromWrist({
          wrist: pt(80, 18),
          foreDeg: 94,
          upperDeg: 96,
          torsoDeg: 138,
          neckDeg: -22,
          headDeg: -22,
          thighDeg: 40,
          shinDeg: 158,
          segs: HANG_SEGS,
        }),
        [arrow(pt(64, 72), pt(86, 92), 'amber', pt(68, 86))],
      ),
      frame(
        'Hang',
        poseFromWrist({
          wrist: pt(80, 18),
          foreDeg: 108,
          upperDeg: 112,
          torsoDeg: 64,
          neckDeg: -72,
          headDeg: -72,
          thighDeg: 34,
          shinDeg: 142,
          segs: HANG_SEGS,
        }),
        [arrow(pt(70, 52), pt(62, 46), 'cyan')],
        ['shoulder'],
      ),
    ],
  }),

  bl_skin_the_cat: ex({
    id: 'bl_skin_the_cat',
    name: 'Skin the Cat',
    shortName: 'Skin the Cat',
    category: 'sa_skill',
    skillId: 'back_lever',
    rung: 1,
    isIsometric: false,
    equipment: ['bar'],
    defaultCue: 'Slow smooth 360° tuck rotation between hang and German hang.',
    keyCue: "Keep 0\u00b0 straight arms through slow 360\u00b0 tuck turnover; zero flop exiting German hang.",
    progressionTrigger: "4\u00d75 slow controlled reps \u2192 advance to Tuck Back Lever",
    defaultTempoOrHold: "Tempo 3-2-3",
    defaultIntensity: "RPE 7.5\u20138",
    methodologyTag: "Prehab / Tendon",
    setupCues: ['Start hanging from bar shoulder-width', 'Use full grip with chalk if available', 'Keep arms completely straight'],
    executionCues: ['Tuck knees cleanly to bar and thread through', 'Lower under control into German hang', 'Reverse smoothly back through tuck to dead hang'],
    formCues: ['Zero kicking or momentum flop', 'Keep chin tucked during inversion', 'Slow down at the bottom transition'],
    youtubeQuery: 'skin the cat strict form rings bar tutorial',
    contraindications: ['shoulders', 'elbows'],
    altSwapIds: ["bl_german_hang", "ring_pelican_neg"],
    props: { barY: 18 },
    frames: [
      frame(
        'Rotate',
        poseFromWrist({
          wrist: pt(80, 18),
          foreDeg: 90,
          upperDeg: 92,
          torsoDeg: 150,
          neckDeg: -20,
          headDeg: -20,
          thighDeg: 15,
          shinDeg: 145,
          segs: HANG_SEGS,
        }),
        [arrow(pt(64, 70), pt(84, 88), 'green', pt(54, 88))],
      ),
      frame(
        'Extended',
        poseFromWrist({
          wrist: pt(80, 18),
          foreDeg: 108,
          upperDeg: 112,
          torsoDeg: 64,
          neckDeg: -72,
          headDeg: -72,
          thighDeg: 34,
          shinDeg: 142,
          segs: HANG_SEGS,
        }),
        [arrow(pt(94, 86), pt(72, 62), 'green', pt(102, 72))],
        ['shoulder'],
      ),
    ],
  }),

  bl_tuck: ex({
    id: 'bl_tuck',
    name: 'Tuck Back Lever',
    shortName: 'Tuck BL',
    category: 'sa_skill',
    skillId: 'back_lever',
    rung: 2,
    isIsometric: true,
    equipment: ['bar'],
    defaultCue: 'Press chest down into hands while lowering tucked back parallel to floor.',
    keyCue: "0\u00b0 locked elbows behind torso, protract/depress scapulae pressing chest down, ribs knitted hollow in PPT.",
    progressionTrigger: "4\u00d718s flat horizontal holds \u2192 advance to Adv. Tuck Back Lever",
    defaultTempoOrHold: "Strict Lock \u00b7 0\u00b0 Bend",
    defaultIntensity: "65% Max Hold",
    methodologyTag: "Static Specificity",
    setupCues: ['Supinated grip preferred once conditioned', 'Thread through tuck from inverted hang', 'Straight locked elbows'],
    executionCues: ['Extend torso until horizontal facing down', 'Keep knees tucked tightly near chest', 'Hold rock-solid level back'],
    formCues: ['Avoid flaring ribs into excess arch', 'Squeeze scapulae gently protracted', 'Neutral downward gaze'],
    youtubeQuery: 'tuck back lever bar rings form tutorial',
    contraindications: ['elbows', 'shoulders'],
    altSwapIds: ["bl_skin_the_cat", "bl_adv_tuck"],
    props: { barY: 18 },
    frames: [
      frame(
        'Lower',
        poseFromWrist({
          wrist: pt(80, 18),
          foreDeg: 78,
          upperDeg: 76,
          torsoDeg: 150,
          neckDeg: 20,
          headDeg: 20,
          thighDeg: 80,
          shinDeg: -10,
          segs: HANG_SEGS,
        }),
        [arrow(pt(62, 54), pt(54, 46), 'amber')],
      ),
      frame(
        'Tuck Hold',
        poseFromWrist({
          wrist: pt(80, 18),
          foreDeg: 76,
          upperDeg: 74,
          torsoDeg: 180,
          neckDeg: 10,
          headDeg: 10,
          thighDeg: 72,
          shinDeg: -4,
          segs: HANG_SEGS,
        }),
        [arrow(pt(72, 50), pt(72, 62), 'cyan')],
        ['shoulder', 'hip'],
      ),
    ],
  }),

  bl_adv_tuck: ex({
    id: 'bl_adv_tuck',
    name: 'Advanced Tuck Back Lever',
    shortName: 'Adv Tuck BL',
    category: 'sa_skill',
    skillId: 'back_lever',
    rung: 3,
    isIsometric: true,
    equipment: ['bar'],
    defaultCue: 'Open hips to 90° flat back while keeping shoulders extended behind torso.',
    keyCue: "0\u00b0 rigidly straight elbows, depress & slightly protract blades, thighs 90\u00b0, flat PPT spine (zero dip).",
    progressionTrigger: "4\u00d715s flat holds pain-free biceps tendon \u2192 advance to One-Leg Back Lever",
    defaultTempoOrHold: "Strict Lock \u00b7 0\u00b0 Bend",
    defaultIntensity: "65% Max Hold",
    methodologyTag: "Static Specificity",
    setupCues: ['Solid horizontal Tuck Back Lever', 'Supinated or neutral grip', 'Protect biceps tendons with locked prep'],
    executionCues: ['Slide thighs straight down to vertical (90°)', 'Keep shins tucked horizontally backward', 'Squeeze glutes flat'],
    formCues: ['Zero sway or lower-back sag', 'Keep head neutral looking slightly down', 'Straight arms throughout'],
    youtubeQuery: 'advanced tuck back lever flat back cues',
    contraindications: ['elbows', 'shoulders'],
    props: { barY: 18 },
    frames: [
      frame(
        'Tuck',
        poseFromWrist({
          wrist: pt(80, 18),
          foreDeg: 76,
          upperDeg: 74,
          torsoDeg: 180,
          neckDeg: 10,
          headDeg: 10,
          thighDeg: 72,
          shinDeg: -4,
          segs: HANG_SEGS,
        }),
        [arrow(pt(68, 66), pt(54, 68), 'green')],
      ),
      frame(
        'Adv Tuck',
        poseFromWrist({
          wrist: pt(80, 18),
          foreDeg: 64,
          upperDeg: 62,
          torsoDeg: 180,
          neckDeg: 8,
          headDeg: 8,
          thighDeg: 92,
          shinDeg: -6,
          segs: HANG_SEGS,
        }),
        [arrow(pt(62, 50), pt(48, 50), 'cyan')],
        ['shoulder', 'hip'],
      ),
    ],
  }),

  bl_one_leg: ex({
    id: 'bl_one_leg',
    name: 'One-Leg Back Lever',
    shortName: '1-Leg BL',
    category: 'sa_skill',
    skillId: 'back_lever',
    rung: 4,
    isIsometric: true,
    equipment: ['bar'],
    defaultCue: 'Extend one straight leg horizontally backward with zero hip twist.',
    keyCue: "0\u00b0 locked elbows, depress blades square under bar; extend straight leg level with hips, squeeze glute (PPT).",
    progressionTrigger: "4\u00d712s each side level hips \u2192 advance to Straddle Back Lever",
    defaultTempoOrHold: "Strict Lock \u00b7 0\u00b0 Bend",
    defaultIntensity: "65% Max Hold",
    methodologyTag: "Static Specificity",
    setupCues: ['Lower smoothly from inverted hang', 'Alternate extended leg every set', 'Locked arms and strong core'],
    executionCues: ['Shoot one leg dead flat horizontally', 'Keep tucked leg close to glute', 'Hold chest gently forward'],
    formCues: ['No lumbar hyperextension', 'Point toe cleanly', 'Keep elbows fully extended'],
    youtubeQuery: 'one leg back lever tutorial form',
    contraindications: ['elbows', 'shoulders'],
    props: { barY: 18 },
    frames: [
      frame(
        'Adv Tuck',
        poseFromWrist({
          wrist: pt(82, 18),
          foreDeg: 70,
          upperDeg: 68,
          torsoDeg: 180,
          neckDeg: 8,
          headDeg: 8,
          thighDeg: 90,
          shinDeg: 0,
          segs: HANG_SEGS,
        }),
        [arrow(pt(58, 66), pt(32, 50), 'green')],
      ),
      frame(
        'One Leg',
        poseFromWrist({
          wrist: pt(82, 18),
          foreDeg: 66,
          upperDeg: 64,
          torsoDeg: 180,
          neckDeg: 6,
          headDeg: 6,
          thighDeg: 180,
          shinDeg: 180,
          backHipOffset: pt(-2, -2),
          backThighDeg: 88,
          backShinDeg: 2,
          segs: HANG_SEGS,
        }),
        [arrow(pt(36, 46), pt(22, 46), 'cyan')],
        ['hip', 'ankle'],
      ),
    ],
  }),

  bl_straddle: ex({
    id: 'bl_straddle',
    name: 'Straddle Back Lever',
    shortName: 'Straddle BL',
    category: 'sa_skill',
    skillId: 'back_lever',
    rung: 5,
    isIsometric: true,
    equipment: ['bar'],
    defaultCue: 'Open straight legs wide horizontally and squeeze glutes into hollow line.',
    keyCue: "0\u00b0 dead-straight elbows, depress blades wide, horizontal straight legs, hard glute PPT\u2014zero arch.",
    progressionTrigger: "4\u00d710s locked holds zero tendon ache \u2192 advance to Full Back Lever",
    defaultTempoOrHold: "Strict Lock \u00b7 0\u00b0 Bend",
    defaultIntensity: "65\u201370% Max Hold",
    methodologyTag: "Static Specificity",
    setupCues: ['Invert smoothly under bar', 'Straight arms, strong grip', 'Neutral downward head angle'],
    executionCues: ['Split legs into symmetrical wide straddle', 'Lower smoothly until completely horizontal', 'Hold quiet tension with PPT'],
    formCues: ['No arch dip in lower back', 'Locked knees and pointed toes', 'Stop before elbow tendon ache'],
    youtubeQuery: 'straddle back lever tutorial cues',
    contraindications: ['elbows', 'shoulders'],
    props: { barY: 18 },
    frames: [
      frame(
        'Lower',
        poseFromWrist({
          wrist: pt(80, 18),
          foreDeg: 62,
          upperDeg: 60,
          torsoDeg: 162,
          neckDeg: 12,
          headDeg: 12,
          thighDeg: 160,
          shinDeg: 160,
          backHipOffset: pt(-2, -2),
          backThighDeg: 146,
          backShinDeg: 146,
          segs: HANG_SEGS,
        }),
        [arrow(pt(38, 62), pt(28, 46), 'amber')],
      ),
      frame(
        'Straddle',
        poseFromWrist({
          wrist: pt(80, 18),
          foreDeg: 60,
          upperDeg: 58,
          torsoDeg: 180,
          neckDeg: 4,
          headDeg: 4,
          thighDeg: 180,
          shinDeg: 180,
          backHipOffset: pt(-2, -2),
          backThighDeg: 166,
          backShinDeg: 166,
          segs: HANG_SEGS,
        }),
        [arrow(pt(34, 44), pt(20, 44), 'cyan')],
        ['shoulder', 'hip', 'ankle'],
      ),
    ],
  }),

  bl_full: ex({
    id: 'bl_full',
    name: 'Full Back Lever',
    shortName: 'Full BL',
    category: 'sa_skill',
    skillId: 'back_lever',
    rung: 6,
    isIsometric: true,
    equipment: ['bar'],
    defaultCue: 'Squeeze legs dead straight together with glutes tucked and elbows locked.',
    keyCue: "0\u00b0 locked elbows (biceps braced), depress scapulae, glue pointed feet, lock unbroken hollow PPT line.",
    progressionTrigger: "4\u00d710s horizontal straight holds \u2192 advance to Hefesto Negative",
    defaultTempoOrHold: "Strict Lock \u00b7 0\u00b0 Bend",
    defaultIntensity: "65\u201370% Max Hold",
    methodologyTag: "Static Specificity",
    setupCues: ['Secure grip, palms facing forward/underhand', 'Pull to inverted hang', 'Brace core tightly before lowering'],
    executionCues: ['Glue ankles together and point toes', 'Lower steadily until body matches ground plane', 'Maintain subtle hollow tension'],
    formCues: ['Zero banana arch', 'Straight locked elbows', 'Head aligned cleanly between arms'],
    youtubeQuery: 'full back lever clean form tutorial',
    contraindications: ['elbows', 'shoulders', 'wrists'],
    altSwapIds: ["bl_straddle", "ring_pelican_neg"],
    props: {
      barY: 18,
      annotations: [{ x: 116, y: 58, text: "0\u00b0 lock", color: "#38BDF8" }],
    },
    frames: [
      frame(
        'Lower In',
        poseFromWrist({
          wrist: pt(78, 18),
          foreDeg: 62,
          upperDeg: 60,
          torsoDeg: 160,
          neckDeg: 12,
          headDeg: 12,
          thighDeg: 160,
          shinDeg: 160,
          segs: HANG_SEGS,
        }),
        [arrow(pt(42, 62), pt(30, 46), 'amber')],
      ),
      frame(
        'Full Hold',
        poseFromWrist({
          wrist: pt(78, 18),
          foreDeg: 58,
          upperDeg: 56,
          torsoDeg: 180,
          neckDeg: 4,
          headDeg: 4,
          thighDeg: 180,
          shinDeg: 180,
          segs: HANG_SEGS,
        }),
        [arrow(pt(78, 46), pt(78, 34), 'cyan')],
        ['shoulder', 'hip', 'ankle'],
      ),
    ],
  }),

  bl_hefesto_neg: ex({
    id: 'bl_hefesto_neg',
    name: 'Hefesto Negative',
    shortName: 'Hefesto Neg',
    category: 'sa_skill',
    skillId: 'back_lever',
    rung: 7,
    isIsometric: false,
    equipment: ['bar'],
    defaultCue: 'Unroll slowly out of reverse bar support keeping biceps loaded safely.',
    keyCue: "Uncurl elbows smoothly over 4\u20135s from behind-bar support into controlled German hang\u2014zero drop.",
    progressionTrigger: "4\u00d73 clean @ 4s lowers pain-free elbows \u2192 add pause mid-range",
    defaultTempoOrHold: "Tempo 4-0-X (Neg)",
    defaultIntensity: "RPE 8.5",
    methodologyTag: "Sticking-Point Transfer",
    setupCues: ['Use strong straight-arm BL base first', 'Sit cleanly behind bar with supinated grip', 'Warm elbows and biceps thoroughly'],
    executionCues: ['Slowly uncurl elbows over 4–5 seconds', 'Keep hips extended as shoulders drop below bar', 'Finish under control into back lever / German hang'],
    formCues: ['Stop immediately at sharp elbow ache', 'No sudden drop into bottom hang', 'Maintain controlled grip wrap'],
    youtubeQuery: 'hefesto negative bar progression tendon safe form',
    contraindications: ['elbows', 'shoulders', 'wrists'],
    altSwapIds: ["ring_pelican_neg", "bl_full"],
    props: { barY: 42 },
    frames: [
      frame(
        'Top Dip',
        poseFromShoulderIKWrist(pt(80, 36), pt(82, 42), 1, 128, 38, 60, {
          neckDeg: -75,
          headDeg: -75,
          segs: { torso: 28.08, upper: 16.08, fore: 15.08, thigh: 19.08, shin: 18.08 },
        }),
        [arrow(pt(96, 44), pt(96, 72), 'amber')],
      ),
      frame(
        'Lower',
        poseFromWrist({
          wrist: pt(82, 42),
          foreDeg: 78,
          upperDeg: 74,
          torsoDeg: 174,
          neckDeg: -10,
          headDeg: -10,
          thighDeg: 174,
          shinDeg: 174,
          segs: { torso: 28.08, upper: 16.08, fore: 15.5, thigh: 19.5, shin: 18.5 },
        }),
        [arrow(pt(38, 76), pt(24, 76), 'amber')],
        ['elbow', 'shoulder'],
      ),
    ],
  }),

  // =========================================================================
  // 6. HANDSTAND LADDER (rungs 0–7) — Hybrid
  // =========================================================================
  hs_wall_chest: ex({
    id: 'hs_wall_chest',
    name: 'Chest-to-Wall Handstand',
    shortName: 'CTW Handstand',
    category: 'sa_skill',
    skillId: 'handstand',
    rung: 0,
    isIsometric: true,
    equipment: ['floor', 'wall'],
    defaultCue: 'Push tall through shoulders, flatten lower back, and lightly kiss toes to wall.',
    keyCue: "0\u00b0 locked elbows, elevate shoulders tall to ears, ribs down in PPT, gaze between thumbs, light toe kiss.",
    progressionTrigger: "4\u00d740s quiet stacked holds \u2192 advance to Wall Heel/Toe Pulls",
    defaultTempoOrHold: "Stacked Hollow Line",
    defaultIntensity: "65\u201370% Max Hold",
    methodologyTag: "Static Specificity",
    setupCues: ['Walk feet up wall until hands sit 10–15 cm out', 'Grip floor actively with fingertips', 'Point toes softly'],
    executionCues: ['Elevate shoulder blades into ears', 'Tuck tailbone into hollow line', 'Gaze calmly between thumbs'],
    formCues: ['No sagging lower back arch', 'Elbows rigidly locked', 'Keep breath steady and rhythmic'],
    neckSafetyCue: 'Mild overhead load; skip on cervical-safe days and perform dead-bug/hollow prep.',
    youtubeQuery: 'chest to wall handstand alignment hollow form',
    contraindications: ['wrists', 'shoulders', 'neck_c5c7'],
    cervicalSafeSwapId: 'bar_hang_hollow',
    altSwapIds: ["hs_wall_heel_pull", "bar_hang_hollow"],
    props: {
      wall: 'left',
      comPlumb: true,
      annotations: [{ x: 110, y: 30, text: "PPT hollow", color: "#38BDF8" }],
    },
    frames: [
      frame(
        'Walk Up',
        poseFromWrist({
          wrist: pt(76, GROUND_Y),
          foreDeg: -95,
          upperDeg: -98,
          torsoDeg: -124,
          neckDeg: 90,
          headDeg: 90,
          thighDeg: -158,
          shinDeg: -152,
          segs: HS_SEGS,
        }),
        [arrow(pt(36, 42), pt(38, 22), 'green')],
      ),
      frame('Stacked', hsWallStacked(50), [arrow(pt(58, 36), pt(58, 18), 'cyan')], ['shoulder', 'hip']),
    ],
  }),

  hs_wall_heel_pull: ex({
    id: 'hs_wall_heel_pull',
    name: 'Wall Heel Pulls',
    shortName: 'Heel Pulls',
    category: 'sa_skill',
    skillId: 'handstand',
    rung: 1,
    isIsometric: false,
    equipment: ['floor', 'wall'],
    defaultCue: 'Push fingers into floor to peel heels gently off the wall and float.',
    keyCue: "Press fingertips forcefully into mat to float heels quietly off wall without arching lower back.",
    progressionTrigger: "4\u00d78 quiet 2s balanced floats \u2192 advance to Wall Toe Pulls",
    defaultTempoOrHold: "2s Balanced Float",
    defaultIntensity: "RPE 7\u20137.5",
    methodologyTag: "Static Specificity",
    setupCues: ['Back-to-wall HS, hands 15 cm out', 'Fingers spread wide, locked elbows', 'Ribs tucked in'],
    executionCues: ['Press fingertips hard into floor', 'Slowly float straight heels away from wall', 'Pause balanced 2–3s, then settle lightly back'],
    formCues: ['Move strictly from wrists/shoulders—no kicking', 'Squeeze legs dead straight together', 'Keep gaze softly between palms'],
    neckSafetyCue: 'Keep neutral neck looking directly down; substitute hollow hang if neck is tight.',
    youtubeQuery: 'wall handstand heel pulls fingertip balance drill',
    contraindications: ['wrists', 'shoulders', 'neck_c5c7'],
    cervicalSafeSwapId: 'bar_hang_hollow',
    altSwapIds: ["hs_wall_toe_pull", "hs_wall_chest"],
    props: {
      wall: 'left',
      comPlumb: true,
    },
    frames: [
      frame('Wall Tap', hsWallStacked(50), [arrow(pt(38, 18), pt(56, 18), 'green')]),
      frame(
        'Float Off',
        poseFromWrist({
          wrist: pt(48, GROUND_Y),
          foreDeg: -84,
          upperDeg: -84,
          torsoDeg: -90,
          neckDeg: 90,
          headDeg: 90,
          thighDeg: -64,
          shinDeg: -52,
          segs: HS_SEGS,
        }),
        [arrow(pt(58, 18), pt(66, 18), 'cyan')],
        ['wrist', 'ankle'],
      ),
    ],
  }),

  hs_wall_toe_pull: ex({
    id: 'hs_wall_toe_pull',
    name: 'Wall Toe Pulls',
    shortName: 'Toe Pulls',
    category: 'sa_skill',
    skillId: 'handstand',
    rung: 2,
    isIsometric: false,
    equipment: ['floor', 'wall'],
    defaultCue: 'Use wrist extension (palm heel push) to draw toes gently off chest-to-wall.',
    keyCue: "Ease off fingertip push subtly shifting to palm base to peel toes off wall\u2014re-catch softly.",
    progressionTrigger: "4\u00d78 controlled 2s floats \u2192 advance to Kick-Up Drill",
    defaultTempoOrHold: "2s Balanced Float",
    defaultIntensity: "RPE 7.5",
    methodologyTag: "Static Specificity",
    setupCues: ['Crisp chest-to-wall HS, hands 12 cm from wall', 'Shoulders elevated fully', 'Glutes squeezed tight'],
    executionCues: ['Release fingertip grip subtly and shift to palm', 'Float toes softly off wall while stacked', 'Re-catch with fingers before losing line'],
    formCues: ['Do not arch lower back to leave wall', 'Keep elbows locked 100%', 'Control tiny 2–5 cm floats'],
    neckSafetyCue: 'Use calm exits; skip inversion during acute cervical-safe sessions.',
    youtubeQuery: 'chest to wall toe pulls handstand balance drill',
    contraindications: ['wrists', 'shoulders', 'neck_c5c7'],
    cervicalSafeSwapId: 'bar_hang_hollow',
    altSwapIds: ["hs_wall_heel_pull", "hs_kickup_drill"],
    props: {
      wall: 'left',
      comPlumb: true,
    },
    frames: [
      frame('Toes On', hsWallStacked(50), [arrow(pt(38, 22), pt(54, 22), 'green')]),
      frame(
        'Toe Float',
        poseFromWrist({
          wrist: pt(48, GROUND_Y),
          foreDeg: -84,
          upperDeg: -84,
          torsoDeg: -90,
          neckDeg: 90,
          headDeg: 90,
          thighDeg: -66,
          shinDeg: -54,
          segs: HS_SEGS,
        }),
        [arrow(pt(56, 20), pt(44, 20), 'cyan', undefined, true)],
        ['wrist'],
      ),
    ],
  }),

  hs_kickup_drill: ex({
    id: 'hs_kickup_drill',
    name: 'Consistent Handstand Kick-Up Drill',
    shortName: 'HS Kick-Up',
    category: 'sa_skill',
    skillId: 'handstand',
    rung: 3,
    isIsometric: false,
    equipment: ['floor'],
    defaultCue: 'Kick smoothly just shy of vertical and catch softly with scissor split control.',
    keyCue: "Kick calmly shy of vertical with straight arms; freeze scissor catch quietly via spider-finger pressure.",
    progressionTrigger: "5\u00d75 reps @ \u2265 80% calm catch rate \u2192 advance to Freestanding Hold",
    defaultTempoOrHold: "2s Quiet Catch",
    defaultIntensity: "RPE 7 (Skill Fresh)",
    methodologyTag: "Static Specificity",
    setupCues: ['Start standing lunge, arms locked overhead', 'Hands reach smoothly to mat shoulder-width', 'Spot between fingertips'],
    executionCues: ['Swing back straight leg smoothly up', 'Push off front bent leg lightly—no slam', 'Hold scissor split balance before joining legs'],
    formCues: ['Practice pirouette bail first for confidence', 'Keep shoulders stacked over wrists on catch', 'Aim for quiet effortless reps'],
    neckSafetyCue: 'Keep head between biceps, never craning straight forward.',
    youtubeQuery: 'handstand kick up consistency scissor drill',
    contraindications: ['wrists', 'shoulders', 'neck_c5c7'],
    cervicalSafeSwapId: 'bar_hang_hollow',
    altSwapIds: ["hs_wall_chest", "hs_freestanding_hold"],
    props: {
      comPlumb: true,
    },
    frames: [
      frame(
        'Scissor In',
        poseFromWrist({
          wrist: pt(80, GROUND_Y),
          foreDeg: -90,
          upperDeg: -90,
          torsoDeg: -102,
          neckDeg: 90,
          headDeg: 90,
          thighDeg: -120,
          shinDeg: -116,
          backThighDeg: 28,
          backShinDeg: 62,
          segs: HS_SEGS,
        }),
        [arrow(pt(112, 82), pt(88, 22), 'green', pt(122, 48))],
      ),
      frame('Catch', hsFreeStacked(80), [arrow(pt(72, 22), pt(82, 18), 'cyan')], ['wrist', 'shoulder']),
    ],
  }),

  hs_freestanding_hold: ex({
    id: 'hs_freestanding_hold',
    name: 'Freestanding Handstand Hold',
    shortName: 'Freestanding HS',
    category: 'sa_skill',
    skillId: 'handstand',
    rung: 4,
    isIsometric: true,
    equipment: ['floor'],
    defaultCue: 'Balance entirely through quiet fingertip presses over locked shoulders.',
    keyCue: "0\u00b0 locked elbows, elevate shoulders tall, PPT pelvis; steer balance purely via fingertip pulses.",
    progressionTrigger: "5\u00d720s quiet holds \u2192 advance to Shape Changes & Parallettes HS",
    defaultTempoOrHold: "Quiet Stacked Hold",
    defaultIntensity: "60\u201365% Max Hold",
    methodologyTag: "Static Specificity",
    setupCues: ['Calm controlled kick-up to stack', 'Spread fingers wide like claws', 'Squeeze glutes and point toes'],
    executionCues: ['Apply tiny finger pulses to stop forward tip', 'Relax finger pressure to bring hips forward', 'Hold quiet tall line'],
    formCues: ['Keep elbows rigidly locked', 'No wandering eyes—anchor gaze', 'Ribs softly knitted down'],
    neckSafetyCue: 'Maintain long neck looking softly between thumbs; avoid hyperextending.',
    youtubeQuery: 'freestanding handstand balance technique fingertips',
    contraindications: ['wrists', 'shoulders', 'neck_c5c7'],
    cervicalSafeSwapId: 'bar_hang_hollow',
    altSwapIds: ["hs_parallettes_hold", "hs_wall_chest"],
    props: {
      comPlumb: true,
      annotations: [{ x: 118, y: 28, text: "180\u00b0 stack", color: "#38BDF8" }],
    },
    frames: [
      frame(
        'Save',
        poseFromWrist({
          wrist: pt(80, GROUND_Y),
          foreDeg: -84,
          upperDeg: -84,
          torsoDeg: -92,
          neckDeg: 90,
          headDeg: 90,
          thighDeg: -114,
          shinDeg: -116,
          segs: HS_SEGS,
        }),
        [arrow(pt(88, 96), pt(88, 86), 'amber')],
      ),
      frame('Hold', hsFreeStraight(80), [arrow(pt(80, 32), pt(80, 14), 'cyan')], ['wrist', 'shoulder', 'hip']),
    ],
  }),

  hs_shape_changes: ex({
    id: 'hs_shape_changes',
    name: 'Handstand Shape Changes (Tuck / Straddle)',
    shortName: 'HS Shapes',
    category: 'sa_skill',
    skillId: 'handstand',
    rung: 5,
    isIsometric: false,
    equipment: ['floor'],
    defaultCue: 'Keep shoulders and wrists dead still while smoothly folding legs through shapes.',
    keyCue: "Keep wrists and shoulders frozen vertical while folding legs cleanly Tuck \u2194 Straddle \u2194 Straight.",
    progressionTrigger: "4\u00d76 unbroken shape cycles zero fall \u2192 advance to Parallettes HS",
    defaultTempoOrHold: "2s Pause Each Shape",
    defaultIntensity: "RPE 7.5\u20138",
    methodologyTag: "Static Specificity",
    setupCues: ['Solid calm freestanding handstand', 'Strong active shoulder push', 'Steady fingertip tension'],
    executionCues: ['Fold calmly into tight tuck handstand', 'Open out wide into balanced straddle', 'Return to straight line with zero wobble'],
    formCues: ['Move hips gently back as knees tuck', 'Never lose shoulder elevation', 'Breathe calmly through transitions'],
    neckSafetyCue: 'Avoid sudden neck shifts during leg folds; keep gaze fixed.',
    youtubeQuery: 'freestanding handstand shape changes tuck straddle stag',
    contraindications: ['wrists', 'shoulders', 'neck_c5c7'],
    cervicalSafeSwapId: 'bar_hang_hollow',
    altSwapIds: ["hs_freestanding_hold", "hs_parallettes_hold"],
    props: {
      comPlumb: true,
    },
    frames: [
      frame(
        'Tuck HS',
        poseFromWrist({
          wrist: pt(80, GROUND_Y),
          foreDeg: -90,
          upperDeg: -90,
          torsoDeg: -90,
          neckDeg: 90,
          headDeg: 90,
          thighDeg: 22,
          shinDeg: -110,
          segs: HS_SEGS,
        }),
        [arrow(pt(96, 38), pt(104, 18), 'green')],
      ),
      frame('Straddle HS', hsFreeStacked(80), [arrow(pt(64, 24), pt(50, 16), 'cyan')], ['hip', 'shoulder']),
    ],
  }),

  hs_parallettes_hold: ex({
    id: 'hs_parallettes_hold',
    name: 'Parallettes Freestanding Handstand',
    shortName: 'Parallettes HS',
    category: 'sa_skill',
    skillId: 'handstand',
    rung: 6,
    isIsometric: true,
    equipment: ['parallettes'],
    defaultCue: 'Balance using forearm push/pull twist around rigid neutral handles.',
    keyCue: "0\u00b0 locked elbows, elevate shoulders tall, ribs tucked in PPT; steer handles via forearm torque.",
    progressionTrigger: "5\u00d720s locked holds zero wobble \u2192 advance to One-Arm Weight Shifts",
    defaultTempoOrHold: "Strict Lock \u00b7 0\u00b0 Bend",
    defaultIntensity: "65% Max Hold",
    methodologyTag: "Static Specificity",
    setupCues: ['Low parallettes locked shoulder-width', 'Wrap thumbs firmly underneath rail', 'Straight elevated shoulders'],
    executionCues: ['Kick or press cleanly onto handles', 'Use ulnar/radial wrist torque to hold stack', 'Open into crisp stag or straight balance'],
    formCues: ['Keep wrists completely neutral and solid', 'Zero elbow bending', 'Calm quiet holds'],
    neckSafetyCue: 'Easy on wrists; skip during cervical-safe programming.',
    youtubeQuery: 'parallettes handstand balance tutorial wrist control',
    contraindications: ['wrists', 'shoulders', 'neck_c5c7'],
    cervicalSafeSwapId: 'bar_hang_hollow',
    altSwapIds: ["hs_freestanding_hold", "lsit_parallettes"],
    props: {
      parallettes: { leftX: 80 },
      comPlumb: true,
    },
    frames: [
      frame(
        'Stag In',
        poseFromWrist({
          wrist: pt(80, PARALLETTE_Y),
          foreDeg: -90,
          upperDeg: -90,
          torsoDeg: -90,
          neckDeg: 90,
          headDeg: 90,
          thighDeg: -148,
          shinDeg: 162,
          backThighDeg: -36,
          backShinDeg: 22,
          segs: HS_SEGS,
        }),
        [arrow(pt(66, 22), pt(74, 14), 'green')],
      ),
      frame(
        'Hold',
        poseFromWrist({
          wrist: pt(80, PARALLETTE_Y),
          foreDeg: -90,
          upperDeg: -90,
          torsoDeg: -90,
          neckDeg: 90,
          headDeg: 90,
          thighDeg: -128,
          shinDeg: -162,
          backThighDeg: -58,
          backShinDeg: -14,
          segs: HS_SEGS,
        }),
        [arrow(pt(80, 32), pt(80, 14), 'cyan')],
        ['wrist', 'shoulder'],
      ),
    ],
  }),

  hs_one_arm_shift: ex({
    id: 'hs_one_arm_shift',
    name: 'One-Arm Handstand Weight Shifts',
    shortName: '1-Arm HS Shift',
    category: 'sa_skill',
    skillId: 'handstand',
    rung: 7,
    isIsometric: false,
    equipment: ['floor'],
    defaultCue: 'Open wide straddle, translate entire torso laterally over one shoulder.',
    keyCue: "Wide straddle hips square; translate entire torso laterally over one shoulder until off-hand floats.",
    progressionTrigger: "4\u00d74 controlled 2s shifts per side \u2192 work fingertip-free floats",
    defaultTempoOrHold: "2s Unilateral Pause",
    defaultIntensity: "RPE 8.5",
    methodologyTag: "Static Specificity",
    setupCues: ['Freestanding wide straddle handstand', 'Hands slightly wider than shoulders', 'Push fiercely into supporting palm'],
    executionCues: ['Shift hips smoothly above one hand', 'Lighten opposite hand down onto fingertips', 'Pause 1–2s stacked, then glide to other side'],
    formCues: ['Supporting arm never bends', 'Keep hips square and level', 'Do not drop shoulder toward ear'],
    neckSafetyCue: 'High unilateral axial load—reserve for fresh full-intensity sessions only.',
    youtubeQuery: 'one arm handstand weight shifts straddle tutorial',
    contraindications: ['wrists', 'shoulders', 'neck_c5c7'],
    cervicalSafeSwapId: 'bar_hang_hollow',
    altSwapIds: ["hs_shape_changes", "hs_freestanding_hold"],
    props: {
      comPlumb: true,
    },
    frames: [
      frame('Center', hsFreeStacked(76), [arrow(pt(76, 46), pt(94, 46), 'green')]),
      frame(
        'Shifted',
        poseFromWrist({
          wrist: pt(84, GROUND_Y),
          foreDeg: -92,
          upperDeg: -92,
          torsoDeg: -90,
          neckDeg: 90,
          headDeg: 90,
          thighDeg: -116,
          shinDeg: -122,
          backThighDeg: -66,
          backShinDeg: -60,
          backArm: { shoulderOffset: pt(6, -1), elbowDeg: 78, wristDeg: 80 },
          segs: HS_SEGS,
        }),
        [arrow(pt(96, 86), pt(104, 76), 'cyan')],
        ['shoulder', 'wrist'],
      ),
    ],
  }),

  // =========================================================================
  // 7. MUSCLE-UP LADDER (rungs 0–7) — BA Skill
  // =========================================================================
  mu_explosive_pullup: ex({
    id: 'mu_explosive_pullup',
    name: 'Explosive High Pull-Up',
    shortName: 'High Pull-Up',
    category: 'ba_pull',
    skillId: 'muscle_up',
    rung: 0,
    isIsometric: false,
    equipment: ['bar'],
    defaultCue: 'Drive straight elbows down toward hips to pull sternum cleanly past bar.',
    keyCue: "Sweep slightly back from bar, pull straight-arm elbows fast toward hips driving sternum past bar.",
    progressionTrigger: "5\u00d74 crisp sternum-to-bar reps zero kip \u2192 advance to Transition Neg",
    defaultTempoOrHold: "Tempo 2-0-X (Expl)",
    defaultIntensity: "RPE 8\u20138.5",
    methodologyTag: "Sticking-Point Transfer",
    setupCues: ['Slightly wider than shoulder-width grip', 'Full dead hang with hollow core', 'Focus eyes ahead'],
    executionCues: ['Sweep slightly back from bar on initiation', 'Explode hips/chest upward as fast as possible', 'Pull bar to lower chest/sternum level'],
    formCues: ['Zero wild knee-kip flailing', 'Reset to calm hang every rep', 'Keep shoulders packed safely'],
    youtubeQuery: 'explosive high chest to bar pull up muscle up progression',
    contraindications: ['elbows', 'shoulders'],
    altSwapIds: ["w_pullup", "mu_banded"],
    props: { barY: 18 },
    frames: [
      frame('Hang', hangDead(18, 80), [arrow(pt(94, 62), pt(94, 28), 'orange')]),
      frame(
        'Sternum',
        poseFromShoulderIKWrist(pt(80, 28), pt(80, 18), 1, 96, 62, 100, {
          neckDeg: -95,
          headDeg: -95,
          segs: HANG_SEGS,
        }),
        [arrow(pt(94, 34), pt(94, 14), 'green')],
        ['elbow', 'shoulder'],
      ),
    ],
  }),

  mu_straight_bar_dip: ex({
    id: 'mu_straight_bar_dip',
    name: 'Straight-Bar Dip',
    shortName: 'Bar Dip',
    category: 'ba_push',
    skillId: 'muscle_up',
    rung: 1,
    isIsometric: false,
    equipment: ['bar'],
    defaultCue: 'Lean chest forward over the bar on descent, keeping elbows tight behind wrists.',
    keyCue: "Lean chest ahead of bar on descent, elbows tight behind wrists, drive straight to tall lockout.",
    progressionTrigger: "4\u00d710 deep bar-touch reps \u2192 add load or advance to Transition Neg",
    defaultTempoOrHold: "Tempo 3-1-X",
    defaultIntensity: "RPE 8",
    methodologyTag: "Sticking-Point Transfer",
    setupCues: ['Locked-out straight-arm support atop bar', 'Palms flat shoulder-width, fingers forward', 'Hollow slightly angled legs'],
    executionCues: ['Lower chest down touching the bar line', 'Allow hips to counter-balance slightly behind', 'Drive powerfully straight back to lockout'],
    formCues: ['No chicken-wing flared elbows', 'Depress shoulders firmly at top', 'Smooth full-range lockout'],
    youtubeQuery: 'straight bar dip muscle up form tutorial',
    contraindications: ['wrists', 'elbows', 'shoulders'],
    altSwapIds: ["ring_dip", "w_dip"],
    props: { barY: 56 },
    frames: [
      frame('Top', barSupportTop(56, 78), [arrow(pt(94, 32), pt(94, 52), 'amber')]),
      frame(
        'Bottom',
        poseFromShoulderIKWrist(pt(80, 52), pt(78, 56), -1, 108, 22, 162, {
          neckDeg: -72,
          headDeg: -72,
          segs: HANG_SEGS,
        }),
        [arrow(pt(94, 52), pt(94, 28), 'green')],
        ['shoulder', 'elbow'],
      ),
    ],
  }),

  mu_transition_neg: ex({
    id: 'mu_transition_neg',
    name: 'Muscle-Up Transition Negative',
    shortName: 'MU Trans Neg',
    category: 'ba_pull',
    skillId: 'muscle_up',
    rung: 2,
    isIsometric: false,
    equipment: ['bar'],
    defaultCue: 'Roll slowly behind bar and pause 1–2s at the 90° chest-on-bar transition point (build 10–30s holds).',
    keyCue: "Roll slowly behind bar, pause through the 90° chest-on-bar transition; thumbs over-gripped, symmetrical elbows.",
    progressionTrigger: "4\u00d74 @ 4s slow catch zero drop \u2192 advance to Banded Bar MU",
    defaultTempoOrHold: "Tempo 4-1-X (Neg)",
    defaultIntensity: "RPE 8\u20138.5",
    methodologyTag: "Sticking-Point Transfer",
    setupCues: ['Start atop bar in low support', 'Over-grip thumbs wrapping bar tightly', 'Core braced in hollow'],
    executionCues: ['Lower chest gently below bar line', 'Guide elbows backward over 4s, pausing briefly at 90° transition', 'Arrive into controlled high hang beneath bar'],
    formCues: ['Both arms transition strictly evenly', 'No sudden drop into dead hang', 'Keep bar skimming chest'],
    youtubeQuery: 'bar muscle up slow transition negative tutorial',
    contraindications: ['wrists', 'elbows', 'shoulders'],
    altSwapIds: ["mu_banded", "mu_straight_bar_dip"],
    props: { barY: 52 },
    frames: [
      frame(
        'Catch',
        poseFromShoulderIKWrist(pt(80, 38), pt(78, 52), -1, 102, 68, 110, {
          neckDeg: -82,
          headDeg: -82,
          segs: HANG_SEGS,
        }),
        [arrow(pt(64, 38), pt(60, 62), 'amber', pt(54, 50))],
      ),
      frame(
        'Under Bar',
        poseFromShoulderIKWrist(pt(74, 58), pt(78, 52), -1, 122, 14, 152, {
          neckDeg: -68,
          headDeg: -68,
          segs: HANG_SEGS,
        }),
        [arrow(pt(66, 62), pt(62, 74), 'amber')],
        ['shoulder', 'wrist'],
      ),
    ],
  }),

  mu_banded: ex({
    id: 'mu_banded',
    name: 'Banded Bar Muscle-Up',
    shortName: 'Banded MU',
    category: 'ba_pull',
    skillId: 'muscle_up',
    rung: 3,
    isIsometric: false,
    equipment: ['bar', 'band'],
    defaultCue: 'Pull high around the bar in a tight C-curve, then punch chest forward to support.',
    keyCue: "Explode bar-to-sternum in tight C-curve, throw head/chest cleanly forward over bar\u2014zero chicken-wing.",
    progressionTrigger: "5\u00d73 light-band strict reps \u2192 drop 1 band size / advance to Strict Single",
    defaultTempoOrHold: "Tempo 2-0-X",
    defaultIntensity: "Med \u2192 Light Band",
    methodologyTag: "Band-Assisted Full ROM",
    bandHint: "Purple (med) \u2192 Red (light) \u2192 Mini",
    setupCues: ['Loop resistance band evenly under both feet or one knee', 'Grip slightly wider than shoulders', 'Maintain clean hollow'],
    executionCues: ['Explode up keeping bar close to chest', 'Snap head and chest forward over bar smoothly', 'Lock straight-bar dip cleanly at top'],
    formCues: ['Avoid asymmetric chicken-wing pull', 'Use lightest band that preserves strict form', 'Slow controlled negative down'],
    youtubeQuery: 'strict banded bar muscle up proper form',
    contraindications: ['wrists', 'elbows', 'shoulders'],
    altSwapIds: ["mu_transition_neg", "mu_explosive_pullup"],
    props: {
      barY: 50,
      band: { anchor: { x: 78, y: 102 }, style: "waist" },
    },
    frames: [
      frame(
        'Pull In',
        poseFromShoulderIKWrist(pt(74, 58), pt(78, 50), -1, 124, 14, 156, {
          neckDeg: -72,
          headDeg: -72,
          segs: HANG_SEGS,
        }),
        [arrow(pt(94, 62), pt(94, 24), 'orange', pt(106, 44))],
      ),
      frame('Support', barSupportTop(50, 78), [arrow(pt(94, 30), pt(94, 16), 'green')], ['shoulder', 'elbow']),
    ],
  }),

  mu_strict_single: ex({
    id: 'mu_strict_single',
    name: 'Strict Single Bar Muscle-Up',
    shortName: 'Strict MU (1)',
    category: 'ba_pull',
    skillId: 'muscle_up',
    rung: 4,
    isIsometric: false,
    equipment: ['bar'],
    defaultCue: 'No kip, pull to sternum, roll wrists cleanly over top, press tall.',
    keyCue: "Dead-stop hollow hang, explosive chest pull, snap both wrists over evenly, pause 1s tall atop bar.",
    progressionTrigger: "5\u00d71 clean singles \u00d7 2 consecutive sessions \u2192 advance to Strict Reps",
    defaultTempoOrHold: "1\u20132s Dead-Stop",
    defaultIntensity: "RPE 8.5",
    methodologyTag: "Sticking-Point Transfer",
    setupCues: ['Dead-stop hang with active shoulders', 'Slightly turned-over knuckles (false grip helps)', 'Legs together hollow'],
    executionCues: ['Drive bar forcefully to lower chest', 'Simultaneously shoot shoulders forward over bar', 'Complete smooth straight-bar dip lockout'],
    formCues: ['Zero leg swing or knee hike', 'Symmetrical dual-arm transition', 'Pause 1s atop bar before descent'],
    youtubeQuery: 'strict bar muscle up no kip tutorial',
    contraindications: ['wrists', 'elbows', 'shoulders'],
    altSwapIds: ["mu_banded", "mu_strict_reps"],
    props: { barY: 50 },
    frames: [
      frame(
        'Transition',
        poseFromShoulderIKWrist(pt(76, 56), pt(78, 50), -1, 118, 16, 154, {
          neckDeg: -76,
          headDeg: -76,
          segs: HANG_SEGS,
        }),
        [arrow(pt(94, 58), pt(94, 24), 'orange', pt(104, 42))],
      ),
      frame('Lockout', barSupportTop(50, 78), [arrow(pt(92, 24), pt(92, 14), 'green')], ['shoulder', 'wrist']),
    ],
  }),

  mu_strict_reps: ex({
    id: 'mu_strict_reps',
    name: 'Strict Bar Muscle-Up Reps',
    shortName: 'Strict MU Reps',
    category: 'ba_pull',
    skillId: 'muscle_up',
    rung: 5,
    isIsometric: false,
    equipment: ['bar'],
    defaultCue: 'String strict reps with silent dead-hang bottom control and clean top lockouts.',
    keyCue: "Hit full lockout top and calm straight-arm hang bottom every rep\u2014zero leg kick or elbow flare.",
    progressionTrigger: "4\u00d73 unbroken strict reps \u2192 advance to Weighted Bar Muscle-Up",
    defaultTempoOrHold: "Tempo 2-1-X",
    defaultIntensity: "RPE 8.5",
    methodologyTag: "Sticking-Point Transfer",
    setupCues: ['Strong grip chalked if needed', 'Start calm from still hang', 'Keep toes pointed together'],
    executionCues: ['Smooth explosive pull to fast transition', 'Lock bar dip crisply overhead', 'Descend under tension and rebound cleanly'],
    formCues: ['Every rep hits dead-straight lockout', 'Zero chicken-winging', 'Minimal swing between reps'],
    youtubeQuery: 'multiple strict bar muscle up reps form',
    contraindications: ['wrists', 'elbows', 'shoulders'],
    altSwapIds: ["mu_strict_single", "mu_weighted"],
    props: { barY: 50 },
    frames: [
      frame(
        'Drive Over',
        poseFromShoulderIKWrist(pt(78, 48), pt(78, 50), -1, 112, 24, 154, {
          neckDeg: -82,
          headDeg: -82,
          segs: HANG_SEGS,
        }),
        [arrow(pt(94, 52), pt(94, 24), 'orange', undefined, true)],
      ),
      frame('Top Rep', barSupportTop(50, 78), [arrow(pt(92, 26), pt(92, 46), 'amber')], ['shoulder', 'elbow']),
    ],
  }),

  mu_weighted: ex({
    id: 'mu_weighted',
    name: 'Weighted Bar Muscle-Up',
    shortName: 'Weighted MU',
    category: 'ba_pull',
    skillId: 'muscle_up',
    rung: 6,
    isIsometric: false,
    equipment: ['bar'],
    defaultCue: 'Stay extra tight through the hollow pull so added weight tracks straight vertically.',
    keyCue: "Keep added plate/belt dead vertical with tight hollow ribs so bar tracks tightly past chest.",
    progressionTrigger: "4\u00d72 clean @ +5\u201310 kg \u2192 add +2.5 kg next cycle",
    defaultTempoOrHold: "Tempo 2-1-X",
    defaultIntensity: "RPE 8.5\u20139",
    methodologyTag: "Weak-Link Tension",
    setupCues: ['Dip belt / weight vest snug and centered', 'Strong false or high-knuckle grip', 'Start dead still'],
    executionCues: ['Explode straight down through lats', 'Snap fast over transition into close support', 'Press out to locked top before lowering cleanly'],
    formCues: ['Zero pendulum swing from added load', 'Elbows track evenly back', 'Controlled lowering speed'],
    youtubeQuery: 'weighted bar muscle up strict technique',
    contraindications: ['wrists', 'elbows', 'shoulders'],
    altSwapIds: ["mu_strict_reps", "w_pullup"],
    props: {
      barY: 50,
      weightBelt: { kg: 10 },
    },
    frames: [
      frame(
        'Pull',
        poseFromShoulderIKWrist(pt(76, 54), pt(78, 50), -1, 110, 22, 156, {
          neckDeg: -80,
          headDeg: -80,
          segs: HANG_SEGS,
        }),
        [arrow(pt(96, 54), pt(96, 20), 'orange')],
      ),
      frame('Support', barSupportTop(50, 78), [arrow(pt(94, 24), pt(94, 14), 'green')], ['shoulder', 'hip']),
    ],
  }),

  mu_slow_false_grip: ex({
    id: 'mu_slow_false_grip',
    name: 'Slow False-Grip Muscle-Up',
    shortName: 'Slow FG MU',
    category: 'ba_pull',
    skillId: 'muscle_up',
    rung: 7,
    isIsometric: false,
    equipment: ['bar'],
    defaultCue: 'Keep wrists curled deep atop the bar and grind slowly through zero-momentum transition.',
    keyCue: "Lock curled heel-of-palm false grip above bar; grind 3s pull, 2s transition roll, 3s press.",
    progressionTrigger: "4\u00d72 unbroken tempo 3-2-3 reps \u2192 add +2.5\u20135 kg vest",
    defaultTempoOrHold: "Tempo 3-2-3",
    defaultIntensity: "RPE 9",
    methodologyTag: "Sticking-Point Transfer",
    setupCues: ['Deep heel-of-palm false grip above bar', 'Chalk generously for slip resistance', 'Elbows track tight to ribs'],
    executionCues: ['Pull steadily 3s to chest', 'Roll elbows back and shoulders over for 2s', 'Press straight out 3s to top support'],
    formCues: ['Pure strength—zero speed or swing', 'Smooth unbroken tempo', 'Preserve deep wrist flexion through pull'],
    youtubeQuery: 'slow false grip muscle up bar tutorial',
    gripTag: 'false_grip',
    contraindications: ['wrists', 'elbows', 'shoulders'],
    altSwapIds: ["mu_strict_reps", "mu_weighted"],
    props: { barY: 50 },
    frames: [
      frame(
        'FG Grind',
        poseFromShoulderIKWrist(pt(74, 59), pt(78, 50), -1, 120, 12, 152, {
          neckDeg: -70,
          headDeg: -70,
          segs: HANG_SEGS,
        }),
        [arrow(pt(94, 60), pt(94, 26), 'orange', pt(104, 44))],
      ),
      frame('Top Hold', barSupportTop(50, 78), [arrow(pt(94, 22), pt(94, 14), 'cyan')], ['wrist', 'elbow']),
    ],
  }),

  // =========================================================================
  // 8. SUPPLEMENTARY BA / HYPERTROPHY / CERVICAL-SAFE SWAPS (11 entries)
  // =========================================================================
  fl_row_tuck: ex({
    id: 'fl_row_tuck',
    name: 'Tuck Front Lever Row',
    shortName: 'Tuck FL Row',
    category: 'ba_pull',
    isIsometric: false,
    equipment: ['bar'],
    defaultCue: 'Keep torso strictly horizontal and drive elbows past ribs to touch hips/bar.',
    keyCue: "Freeze hips flat at shoulder height; row elbows past ribs pausing 1s squeezed at top.",
    progressionTrigger: "3\u00d78 crisp flat-back reps \u2192 advance to Adv. Tuck FL Row",
    defaultTempoOrHold: "Tempo 2-1-1",
    defaultIntensity: "RPE 8",
    methodologyTag: "Sticking-Point Transfer",
    setupCues: ['Enter flat horizontal Tuck Front Lever', 'Grip bar shoulder-width', 'Brace glutes and abs tight'],
    executionCues: ['Row chest all the way up toward bar', 'Squeeze shoulder blades hard together at top', 'Lower smoothly back to full elbow lockout'],
    formCues: ['Hips stay flat at shoulder level', 'Zero swinging kick', 'Full dead-straight bottom stretch'],
    youtubeQuery: 'tuck front lever rows strict form tutorial',
    contraindications: ['elbows', 'shoulders'],
    altSwapIds: ["ring_or_cable_row", "fl_row_adv_tuck"],
    props: { barY: 18 },
    frames: [
      frame(
        'Bottom',
        poseFromWrist({
          wrist: pt(80, 18),
          foreDeg: 112,
          upperDeg: 116,
          torsoDeg: 0,
          neckDeg: 180,
          headDeg: 180,
          thighDeg: -108,
          shinDeg: -8,
          segs: HANG_SEGS,
        }),
        [arrow(pt(72, 48), pt(72, 26), 'orange')],
      ),
      frame(
        'Top Row',
        poseFromShoulderIKWrist(pt(72, 30), pt(80, 18), -1, 0, -108, -8, {
          neckDeg: 180,
          headDeg: 180,
          segs: HANG_SEGS,
        }),
        [arrow(pt(96, 30), pt(96, 48), 'amber')],
        ['shoulder', 'elbow'],
      ),
    ],
  }),

  fl_row_adv_tuck: ex({
    id: 'fl_row_adv_tuck',
    name: 'Advanced Tuck Front Lever Row',
    shortName: 'Adv FL Row',
    category: 'ba_pull',
    isIsometric: false,
    equipment: ['bar'],
    defaultCue: 'Open back completely flat with vertical thighs and pull hips level to bar.',
    keyCue: "Maintain 90\u00b0 vertical thighs + flat back; touch bar/rings high pausing 1s retracted at top.",
    progressionTrigger: "3\u00d76\u20138 full-ROM reps \u2192 extend one leg or slow 3s lower",
    defaultTempoOrHold: "Tempo 3-1-1",
    defaultIntensity: "RPE 8.5",
    methodologyTag: "Sticking-Point Transfer",
    setupCues: ['Hold crisp Advanced Tuck FL', 'Neutral head gaze', 'Grip firm and chalked'],
    executionCues: ['Pull elbows cleanly behind torso', 'Pause 1s near bar squeezing mid-back', 'Lower smoothly with locked-arm reset'],
    formCues: ['Avoid sagging hips into tuck', 'Equal pull left and right', 'Full scapular retraction top'],
    youtubeQuery: 'advanced tuck front lever rows form cues',
    contraindications: ['elbows', 'shoulders'],
    altSwapIds: ["w_pullup", "fl_ice_cream_maker"],
    props: { barY: 18 },
    frames: [
      frame(
        'Bottom',
        poseFromWrist({
          wrist: pt(80, 18),
          foreDeg: 116,
          upperDeg: 120,
          torsoDeg: 0,
          neckDeg: 180,
          headDeg: 180,
          thighDeg: -90,
          shinDeg: 0,
          segs: HANG_SEGS,
        }),
        [arrow(pt(74, 48), pt(74, 28), 'orange')],
      ),
      frame(
        'Top Row',
        poseFromShoulderIKWrist(pt(74, 30), pt(80, 18), -1, 0, -90, 0, {
          neckDeg: 180,
          headDeg: 180,
          segs: HANG_SEGS,
        }),
        [arrow(pt(96, 32), pt(96, 48), 'amber')],
        ['shoulder', 'elbow'],
      ),
    ],
  }),

  w_pullup: ex({
    id: 'w_pullup',
    name: 'Weighted Pull-Up',
    shortName: 'Weighted Pull-Up',
    category: 'ba_pull',
    isIsometric: false,
    equipment: ['bar'],
    defaultCue: 'Drive elbows straight down and chest slightly proud to bring chin cleanly past bar.',
    keyCue: "Full dead-hang stretch to chest/chin clear; depress shoulders first and drive elbows straight down.",
    progressionTrigger: "All sets hit top rep @ RPE \u2264 8 \u2192 add +2.5 kg next week",
    defaultTempoOrHold: "Tempo 2-1-X",
    defaultIntensity: "RPE 8\u20139",
    methodologyTag: "Weak-Link Tension",
    setupCues: ['Weight belt hanging straight down', 'Full dead hang shoulder-width', 'Brace core hollow'],
    executionCues: ['Depress shoulders first', 'Pull smoothly until chin clears bar', 'Control slow full descent every rep'],
    formCues: ['No chin jutting or kipping', 'Complete elbow extension bottom', 'Consistent tempo'],
    youtubeQuery: 'weighted pull up strict technique form',
    contraindications: ['elbows', 'shoulders'],
    altSwapIds: ["fl_row_adv_tuck", "mu_explosive_pullup"],
    props: {
      barY: 18,
      weightBelt: { kg: 15 },
    },
    frames: [
      frame('Hang', hangDead(18, 80), [arrow(pt(94, 58), pt(94, 26), 'orange')]),
      frame(
        'Top',
        poseFromShoulderIKWrist(pt(80, 22), pt(80, 18), 1, 92, 74, 118, {
          neckDeg: -90,
          headDeg: -90,
          segs: HANG_SEGS,
        }),
        [arrow(pt(94, 26), pt(94, 52), 'amber')],
        ['shoulder', 'elbow'],
      ),
    ],
  }),

  w_dip: ex({
    id: 'w_dip',
    name: 'Weighted Parallel-Bar Dip',
    shortName: 'Weighted Dip',
    category: 'ba_push',
    isIsometric: false,
    equipment: ['bar'],
    defaultCue: 'Keep elbows tucked, lower shoulders cleanly past elbow level, drive to lockout.',
    keyCue: "Depressed shoulders, slight forward lean, elbows tucked 30\u201345\u00b0, lower past parallel, full lockout.",
    progressionTrigger: "All sets hit top rep @ RPE \u2264 8 \u2192 add +2.5 kg next week",
    defaultTempoOrHold: "Tempo 3-1-X",
    defaultIntensity: "RPE 8\u20139",
    methodologyTag: "Weak-Link Tension",
    setupCues: ['Support tall with depressed scapulae', 'Slight forward torso lean', 'Keep knees tucked or legs straight'],
    executionCues: ['Control descent over 2–3s', 'Pause briefly at comfortable bottom stretch', 'Press cleanly straight to full lockout'],
    formCues: ['Do not shrug shoulders at bottom', 'No violent rebound', 'Elbows never flare wide'],
    youtubeQuery: 'weighted dips strict form forward lean depth',
    contraindications: ['shoulders', 'elbows'],
    altSwapIds: ["ring_dip", "mu_straight_bar_dip"],
    props: {
      barY: 58,
      weightBelt: { kg: 15 },
      annotations: [{ x: 118, y: 34, text: '0° top', color: '#EAB308' }],
    },
    frames: [
      frame(
        'Lockout',
        poseFromWrist({
          wrist: pt(78, 58),
          foreDeg: -86,
          upperDeg: -88,
          torsoDeg: 82,
          neckDeg: -96,
          headDeg: -96,
          thighDeg: 68,
          shinDeg: 146,
          segs: HANG_SEGS,
        }),
        [arrow(pt(94, 34), pt(94, 54), 'amber')],
        ['shoulder', 'elbow'],
      ),
      frame(
        'Depth',
        poseFromShoulderIKWrist(pt(86, 54), pt(78, 58), -1, 122, 52, 152, {
          neckDeg: -58,
          headDeg: -58,
          segs: HANG_SEGS,
        }),
        [arrow(pt(98, 54), pt(98, 28), 'orange')],
        ['shoulder', 'hip'],
      ),
    ],
  }),

  w_decline_pushup: ex({
    id: 'w_decline_pushup',
    name: 'Weighted Decline Push-Up',
    shortName: 'Decline PU',
    category: 'ba_push',
    isIsometric: false,
    equipment: ['floor', 'box'],
    defaultCue: 'Rigid plank line from box feet to crown, full scapular protraction at top.',
    keyCue: "Rigid PPT plank from box feet to crown; finish every rep with a 2s tall scapular protraction dome.",
    progressionTrigger: "All sets hit 10 clean reps @ 2s top protract \u2192 add +2.5\u20135 kg plate",
    defaultTempoOrHold: "2s Top Protract \u00b7 3-1-X",
    defaultIntensity: "RPE 8\u20139",
    methodologyTag: "Weak-Link Tension",
    setupCues: ['Feet elevated firmly on box', 'Hands shoulder-width on floor', 'Optional vest/plate centered on upper back'],
    executionCues: ['Lower chest cleanly to floor with 45° elbows', 'Pause lightly with zero hip sag', 'Press tall into rounded protraction top'],
    formCues: ['Keep glutes locked tight', 'Neutral head gaze just past fingers', 'Smooth controlled tempo'],
    youtubeQuery: 'weighted decline push up form scapular protraction',
    contraindications: ['wrists', 'shoulders'],
    altSwapIds: ["ring_pushup_rto", "pseudo_planche_pushup"],
    props: { box: { x: 24, y: 76, w: 30, h: 26 } },
    frames: [
      frame(
        'Top',
        poseFromWrist({
          wrist: pt(98, GROUND_Y),
          foreDeg: -90,
          upperDeg: -90,
          torsoDeg: 174,
          neckDeg: -6,
          headDeg: -6,
          ankleTarget: pt(31, 76),
          ankleBend: 1,
          segs: { torso: 29, upper: 16.5, fore: 15.8, thigh: 20, shin: 19 },
        }),
        [arrow(pt(92, 74), pt(92, 90), 'amber')],
      ),
      frame(
        'Bottom',
        poseFromShoulderIKWrist(pt(98, 86), pt(98, GROUND_Y), 1, 190, 0, 0, {
          neckDeg: -10,
          headDeg: -10,
          ankleTarget: pt(32, 76),
          ankleBend: 1,
          segs: { torso: 29, upper: 16.5, fore: 15.8, thigh: 20, shin: 19 },
        }),
        [arrow(pt(108, 86), pt(104, 68), 'orange')],
        ['shoulder', 'hip'],
      ),
    ],
  }),

  db_overhead_press: ex({
    id: 'db_overhead_press',
    name: 'Standing Dumbbell Overhead Press',
    shortName: 'DB OHP',
    category: 'ba_push',
    isIsometric: false,
    equipment: ['dumbbell'],
    defaultCue: 'Press smoothly overhead with ribs down, neutral grip option for happy shoulders.',
    keyCue: "Glutes locked, ribs down, press neutral-grip DBs straight overhead with biceps beside ears.",
    progressionTrigger: "All sets hit 8\u201310 crisp reps zero arch \u2192 add +2 kg per DB",
    defaultTempoOrHold: "Tempo 2-1-X",
    defaultIntensity: "RPE 8\u20138.5",
    methodologyTag: "Weak-Link Tension",
    setupCues: ['Feet hip-width, glutes locked', 'Dumbbells racked softly above front delts', 'Keep chin gently tucked'],
    executionCues: ['Drive weights vertically overhead', 'Stack biceps slightly behind ears at lockout', 'Lower smoothly under control to rack'],
    formCues: ['Zero lower-back lean back', 'Exhale past forehead', 'Even left/right bar path'],
    neckSafetyCue: 'Primary upright cervical-safe swap for inverted HSPUs—no head impact or blood rush.',
    youtubeQuery: 'standing dumbbell overhead press neutral grip strict form',
    altSwapIds: ["landmine_or_incline_press", "ph_shoulder_press"],
    props: { dumbbell: true },
    frames: [
      frame(
        'Rack',
        poseFromAnkle({
          ankle: pt(78, GROUND_Y),
          shinDeg: -90,
          thighDeg: -90,
          torsoDeg: -90,
          upperDeg: 68,
          foreDeg: -72,
          segs: { torso: 29, upper: 16.5, fore: 15.5, thigh: 20, shin: 19 },
        }),
        [arrow(pt(96, 42), pt(96, 18), 'orange')],
      ),
      frame(
        'Lockout',
        poseFromAnkle({
          ankle: pt(82, GROUND_Y),
          shinDeg: -64,
          thighDeg: -116,
          torsoDeg: -90,
          upperDeg: -72,
          foreDeg: -78,
          backHipOffset: pt(-3, 0),
          backAnkleTarget: pt(64, GROUND_Y),
          backAnkleBend: -1,
          segs: { torso: 28.08, upper: 16.08, fore: 15.2, thigh: 19.2, shin: 18.2 },
        }),
        [arrow(pt(96, 16), pt(96, 36), 'amber')],
        ['shoulder', 'wrist'],
      ),
    ],
  }),

  landmine_or_incline_press: ex({
    id: 'landmine_or_incline_press',
    name: 'Incline / Landmine Press',
    shortName: 'Incline Press',
    category: 'ba_push',
    isIsometric: false,
    equipment: ['dumbbell', 'bench'],
    defaultCue: 'Press diagonally forward-upward keeping scapulae gliding freely on ribcage.',
    keyCue: "Diagonal 45\u00b0 drive lets scapulae glide freely upward; keep shoulders packed off ears.",
    progressionTrigger: "All sets hit 10 controlled reps \u2192 add +2.5 kg load",
    defaultTempoOrHold: "Tempo 2-1-1",
    defaultIntensity: "RPE 8",
    methodologyTag: "Weak-Link Tension",
    setupCues: ['Set bench to ~35–45° incline or stand for landmine', 'Brace core solidly', 'Elbows angled ~45° from torso'],
    executionCues: ['Drive weights forward and up to full reach', 'Finish with gentle upward protraction', 'Lower smoothly down to shoulder rack'],
    formCues: ['Keep shoulder blades down off ears', 'Feet anchored firmly into floor', 'Smooth rhythmic breathing'],
    neckSafetyCue: 'Diagonal press drastically cuts upper-trap shear—ideal cervical-safe push swap.',
    youtubeQuery: 'incline dumbbell press shoulder friendly landmine tutorial',
    altSwapIds: ["db_overhead_press", "w_decline_pushup"],
    props: { bench: { x: 48, y: 74, w: 50, h: 28 }, dumbbell: true },
    frames: [
      frame(
        'Start',
        poseFromHip({
          hip: pt(68, 74),
          torsoDeg: -116,
          upperDeg: 40,
          foreDeg: -42,
          thighDeg: 22,
          shinDeg: 78,
          ankleTarget: pt(92, GROUND_Y),
          ankleBend: -1,
          segs: { torso: 29, upper: 16.5, fore: 15.5, thigh: 20, shin: 19 },
        }),
        [arrow(pt(88, 52), pt(102, 26), 'orange')],
      ),
      frame(
        'Press',
        poseFromHip({
          hip: pt(68, 74),
          torsoDeg: -116,
          upperDeg: -44,
          foreDeg: -50,
          thighDeg: 22,
          shinDeg: 78,
          ankleTarget: pt(92, GROUND_Y),
          ankleBend: -1,
          segs: { torso: 29, upper: 16.5, fore: 15.5, thigh: 20, shin: 19 },
        }),
        [arrow(pt(96, 26), pt(82, 48), 'amber')],
        ['shoulder', 'elbow'],
      ),
    ],
  }),

  face_pull_band: ex({
    id: 'face_pull_band',
    name: 'Band Face Pull',
    shortName: 'Face Pull',
    category: 'prehab',
    isIsometric: false,
    equipment: ['band'],
    defaultCue: 'Pull toward forehead leading with thumbs back to externally rotate shoulders.',
    keyCue: "Lead thumbs back past temples into external rotation; depress upper traps throughout 2s squeeze.",
    progressionTrigger: "3\u00d715 clean @ 2s peak hold \u2192 step up band tension",
    defaultTempoOrHold: "Tempo 2-2-2",
    defaultIntensity: "RPE 7.5",
    methodologyTag: "Prehab / Tendon",
    bandHint: "Light red/yellow long band",
    setupCues: ['Anchor band at chest/eye height', 'Athletic staggered stance', 'Hold band palms facing inward'],
    executionCues: ['Draw hands apart pulling back past ears', 'Rotate fists upward into double-bicep pose', 'Pause 2s squeezing rear delts & mid traps'],
    formCues: ['No leaning backward with hips', 'Keep chin gently tucked', 'Zero upper-trap shrugging'],
    youtubeQuery: 'band face pull external rotation rear delt form',
    altSwapIds: ["wu_rhomboid_row", "ph_rhomboid_rows"],
    props: {
      band: { anchor: { x: 134, y: 42 }, style: "pull" },
    },
    frames: [
      frame(
        'Reach',
        poseFromAnkle({
          ankle: pt(70, GROUND_Y),
          shinDeg: -90,
          thighDeg: -90,
          torsoDeg: -86,
          upperDeg: -6,
          foreDeg: -4,
          segs: { torso: 29, upper: 16.5, fore: 15.5, thigh: 20, shin: 19 },
        }),
        [arrow(pt(98, 42), pt(74, 24), 'purple')],
      ),
      frame(
        'Pull',
        poseFromAnkle({
          ankle: pt(70, GROUND_Y),
          shinDeg: -90,
          thighDeg: -90,
          torsoDeg: -86,
          upperDeg: -162,
          foreDeg: -48,
          segs: { torso: 29, upper: 16.5, fore: 15.5, thigh: 20, shin: 19 },
        }),
        [arrow(pt(64, 28), pt(88, 34), 'amber')],
        ['shoulder'],
      ),
    ],
  }),

  pseudo_planche_pushup: ex({
    id: 'pseudo_planche_pushup',
    name: 'Pseudo Planche Push-Up',
    shortName: 'PPPU',
    category: 'ba_push',
    isIsometric: false,
    equipment: ['floor'],
    defaultCue: 'Keep shoulders leaned ahead of wrists throughout both descent and lockout.',
    keyCue: "Hold constant forward lean (+8\u201312 cm) bottom to top; pause 2s at peak protraction dome.",
    progressionTrigger: "3\u00d78 clean @ 2s top protract \u2192 shift hands 2 cm closer to hips",
    defaultTempoOrHold: "2s Top Protract \u00b7 3-1-X",
    defaultIntensity: "RPE 8\u20138.5",
    methodologyTag: "Sticking-Point Transfer",
    setupCues: ['Hands beside lower ribs/waist, fingers 45° out', 'Squeeze glutes into hollow line', 'Protract upper back tall'],
    executionCues: ['Lower chest steadily toward ground staying leaned forward', 'Elbows tuck tightly close to ribs', 'Push back up without shifting hips backward'],
    formCues: ['Maintain constant lean angle', 'Full rounded protraction top', 'No dipping lower back'],
    youtubeQuery: 'pseudo planche push up strict form tutorial',
    altSwapIds: ["pl_tuck_pushup", "ring_pushup_rto"],
    frames: [
      frame(
        'Top Lean',
        poseFromWrist({
          wrist: pt(92, GROUND_Y),
          foreDeg: -68,
          upperDeg: -64,
          torsoDeg: 150,
          neckDeg: -22,
          headDeg: -22,
          ankleTarget: pt(42, GROUND_Y),
          ankleBend: 1,
          segs: { torso: 29, upper: 16.08, fore: 15.5, thigh: 20, shin: 19 },
        }),
        [arrow(pt(108, 72), pt(106, 88), 'amber')],
      ),
      frame(
        'Bottom',
        poseFromShoulderIKWrist(pt(104, 86), pt(92, GROUND_Y), 1, 166, 0, 0, {
          neckDeg: -10,
          headDeg: -10,
          ankleTarget: pt(42, GROUND_Y),
          ankleBend: 1,
          segs: { torso: 29, upper: 16.08, fore: 15.5, thigh: 20, shin: 19 },
        }),
        [arrow(pt(110, 86), pt(106, 68), 'orange')],
        ['shoulder', 'wrist'],
      ),
    ],
  }),

  ring_or_cable_row: ex({
    id: 'ring_or_cable_row',
    name: 'Horizontal Ring / Cable Row',
    shortName: 'Ring Row',
    category: 'ba_pull',
    isIsometric: false,
    equipment: ['rings', 'bar'],
    defaultCue: 'Hold a rigid plank line and pull sternum straight to rings/bar with full squeeze.',
    keyCue: "Rigid straight-body plank line; pull elbows tightly past ribs and squeeze mid-back 1s.",
    progressionTrigger: "3\u00d712 horizontal reps \u2192 elevate heels onto box or add vest",
    defaultTempoOrHold: "Tempo 2-1-2",
    defaultIntensity: "RPE 8",
    methodologyTag: "Weak-Link Tension",
    setupCues: ['Grip rings/low bar under chest height', 'Walk heels forward for challenge', 'Glutes squeezed flat'],
    executionCues: ['Pull elbows cleanly behind ribcage', 'Hold 1s pinching shoulder blades together', 'Lower slowly to full arm extension'],
    formCues: ['Keep neck neutral—never jut head', 'No hip sagging on fatigue', 'Elbows track 45°'],
    youtubeQuery: 'horizontal inverted ring row strict form cues',
    altSwapIds: ["ph_rhomboid_rows", "fl_row_tuck"],
    props: {
      barY: 54,
      rings: { anchorY: 14, strapX: 58 },
    },
    frames: [
      frame(
        'Hang',
        poseFromWrist({
          wrist: pt(58, 54),
          foreDeg: 86,
          upperDeg: 86,
          torsoDeg: 22,
          neckDeg: -162,
          headDeg: -162,
          ankleTarget: pt(124, GROUND_Y),
          ankleBend: -1,
          segs: { torso: 29, upper: 16.08, fore: 15.08, thigh: 20, shin: 19 },
        }),
        [arrow(pt(68, 82), pt(68, 60), 'orange')],
      ),
      frame(
        'Row Top',
        poseFromShoulderIKWrist(pt(60, 62), pt(58, 54), -1, 34, 0, 0, {
          neckDeg: -152,
          headDeg: -152,
          ankleTarget: pt(112, GROUND_Y),
          ankleBend: 1,
          segs: { torso: 29, upper: 16.1, fore: 15.2, thigh: 20, shin: 19 },
        }),
        [arrow(pt(76, 62), pt(76, 84), 'amber')],
        ['shoulder', 'elbow'],
      ),
    ],
  }),

  bar_hang_hollow: ex({
    id: 'bar_hang_hollow',
    name: 'Dead Hang Hollow Body Hold',
    shortName: 'Hollow Hang',
    category: 'core',
    isIsometric: true,
    equipment: ['bar'],
    defaultCue: 'Decompress spine while knitting ribs downward and squeezing straight legs ahead.',
    keyCue: "Traction spine long with active ribs knitted down and PPT glutes; zero lumbar arch.",
    progressionTrigger: "3\u00d740s relaxed nasal-breath holds \u2192 shift into active scapular pull",
    defaultTempoOrHold: "Long Traction Hold",
    defaultIntensity: "RPE 6.5\u20137",
    methodologyTag: "Prehab / Tendon",
    setupCues: ['Shoulder-width full bar grip', 'Relax upper traps softly before setting hollow', 'Point toes lightly'],
    executionCues: ['Tuck pelvis under and draw lower ribs down', 'Float legs gently ~20° forward together', 'Breathe calmly keeping spine tractioned'],
    formCues: ['Zero arching in lower back', 'Arms stay completely straight', 'Feel gentle spinal decompression'],
    neckSafetyCue: 'Zero inversion load—excellent cervical-safe handstand/core swap.',
    youtubeQuery: 'hollow body dead hang decompress spine form',
    altSwapIds: ["hollow_body_rock", "lsit_parallettes"],
    props: { barY: 18 },
    frames: [
      frame('Relax', hangDead(18, 80), [arrow(pt(90, 96), pt(106, 88), 'purple')]),
      frame(
        'Hollow',
        poseFromWrist({
          wrist: pt(80, 18),
          foreDeg: 94,
          upperDeg: 94,
          torsoDeg: 82,
          neckDeg: -96,
          headDeg: -96,
          thighDeg: 30,
          shinDeg: 36,
          segs: HANG_SEGS,
        }),
        [arrow(pt(80, 72), pt(74, 72), 'cyan')],
        ['hip'],
      ),
    ],
  }),

  // =========================================================================
  // 9. PRE-WORKOUT WARM-UP PRIME (4 entries)
  // =========================================================================
  wu_wrist_prep: ex({
    id: 'wu_wrist_prep',
    name: 'Quadruped Wrist Prep Rocks',
    shortName: 'Wrist Prep',
    category: 'prehab',
    isIsometric: false,
    equipment: ['floor'],
    defaultCue: 'Keep heels of palms glued flat while pulsing shoulders gently past fingertips.',
    keyCue: "Keep palm heels glued flat with 0\u00b0 elbows while rocking slowly past fingers across 4 angles.",
    progressionTrigger: "Complete 60\u201390s pain-free before every SA/HS session",
    defaultTempoOrHold: "Tempo 2-2-2",
    defaultIntensity: "RPE 5 \u00b7 Prep",
    methodologyTag: "Deload / Primer",
    setupCues: ['All fours on floor, fingers spread wide', 'Lock elbows straight', 'Rotate hands forward, out, then gently backward'],
    executionCues: ['Lean smoothly over wrists for 2s', 'Press fingertips into floor to push back', 'Repeat smoothly across wrist angles'],
    formCues: ['Pain-free progressive lean only', 'Elbows never soften', 'Warm 90s before all SA/HS work'],
    youtubeQuery: 'calisthenics wrist warm up routine handstand planche',
    altSwapIds: ["scapula_pushup"],
    frames: [
      frame(
        'Neutral',
        poseFromWrist({
          wrist: pt(94, GROUND_Y),
          foreDeg: -90,
          upperDeg: -90,
          torsoDeg: 170,
          neckDeg: -10,
          headDeg: -10,
          thighDeg: 100,
          shinDeg: 158,
          segs: { torso: 29, upper: 16.5, fore: 15.8, thigh: 19.5, shin: 18.5 },
        }),
        [arrow(pt(96, 66), pt(112, 66), 'purple')],
      ),
      frame(
        'Rock Fwd',
        poseFromWrist({
          wrist: pt(94, GROUND_Y),
          foreDeg: -72,
          upperDeg: -72,
          torsoDeg: 168,
          neckDeg: -12,
          headDeg: -12,
          thighDeg: 112,
          shinDeg: 170,
          segs: { torso: 29, upper: 16.5, fore: 15.8, thigh: 19.5, shin: 18.5 },
        }),
        [arrow(pt(110, 68), pt(94, 68), 'green', undefined, true)],
        ['wrist'],
      ),
    ],
  }),

  wu_scap_shrugs: ex({
    id: 'wu_scap_shrugs',
    name: 'Hanging Scapular Shrugs',
    shortName: 'Scap Shrugs',
    category: 'prehab',
    isIsometric: false,
    equipment: ['bar'],
    defaultCue: 'Alternate ears-to-shoulders sink and tall lat-depressed lift with locked elbows.',
    keyCue: "Move purely through shoulder girdle with 0\u00b0 locked elbows\u2014ear-sink to tall lat depression.",
    progressionTrigger: "2\u00d78 crisp 1s depressed pauses \u2192 ready for pulling/lever work",
    defaultTempoOrHold: "Tempo 2-1-2",
    defaultIntensity: "RPE 5\u20136 \u00b7 Prep",
    methodologyTag: "Deload / Primer",
    setupCues: ['Full dead hang from pull-up bar', 'Elbows locked straight', 'Core braced lightly'],
    executionCues: ['Relax upward briefly into passive stretch', 'Pull shoulder blades smoothly down and back', 'Pause 1s depressed before resetting'],
    formCues: ['Zero elbow bending', 'Move strictly from shoulder girdle', 'Keep head relaxed and neutral'],
    youtubeQuery: 'hanging scapular pull up shrugs warm up form',
    props: { barY: 18 },
    frames: [
      frame('Shrugged', hangDead(18, 80), [arrow(pt(64, 52), pt(64, 66), 'purple')]),
      frame(
        'Depressed',
        poseFromWrist({
          wrist: pt(80, 18),
          foreDeg: 96,
          upperDeg: 98,
          torsoDeg: 82,
          neckDeg: -96,
          headDeg: -96,
          thighDeg: 40,
          shinDeg: 152,
          segs: HANG_SEGS,
        }),
        [arrow(pt(66, 62), pt(66, 50), 'green')],
        ['shoulder'],
      ),
    ],
  }),

  wu_rhomboid_row: ex({
    id: 'wu_rhomboid_row',
    name: 'Band Rhomboid Activation Row',
    shortName: 'Rhomboid Row',
    category: 'prehab',
    isIsometric: false,
    equipment: ['band'],
    defaultCue: 'Retract shoulder blades warmly without shrugging upper traps toward ears.',
    keyCue: "Pinch shoulder blades cleanly back keeping upper traps dropped soft and neck long.",
    progressionTrigger: "2\u00d712 controlled reps zero shrugging \u2192 prime complete",
    defaultTempoOrHold: "Tempo 2-1-2",
    defaultIntensity: "RPE 5\u20136 \u00b7 Prep",
    methodologyTag: "Deload / Primer",
    bandHint: "Light warm-up band",
    setupCues: ['Slight athletic hip hinge', 'Band anchored low/mid height', 'Long tall neck'],
    executionCues: ['Drive elbows straight behind ribs', 'Hold 1s pinching mid-back cleanly', 'Return slowly to gentle protraction'],
    formCues: ['Low shoulders away from ears', 'Smooth crisp rhythm', 'No torso rocking'],
    youtubeQuery: 'band rhomboid row posture activation warm up',
    altSwapIds: ["face_pull_band", "ph_rhomboid_rows"],
    props: {
      band: { anchor: { x: 130, y: 56 }, style: "pull" },
    },
    frames: [
      frame(
        'Reach',
        poseFromAnkle({
          ankle: pt(72, GROUND_Y),
          shinDeg: -86,
          thighDeg: -102,
          torsoDeg: -56,
          upperDeg: 62,
          foreDeg: 40,
          segs: { torso: 29, upper: 16.5, fore: 15.5, thigh: 20, shin: 19 },
        }),
        [arrow(pt(96, 62), pt(74, 48), 'purple')],
      ),
      frame(
        'Squeeze',
        poseFromAnkle({
          ankle: pt(72, GROUND_Y),
          shinDeg: -86,
          thighDeg: -102,
          torsoDeg: -56,
          upperDeg: 138,
          foreDeg: 32,
          segs: { torso: 29, upper: 16.5, fore: 15.5, thigh: 20, shin: 19 },
        }),
        [arrow(pt(72, 46), pt(88, 60), 'amber')],
        ['shoulder'],
      ),
    ],
  }),

  wu_rotator_cuff: ex({
    id: 'wu_rotator_cuff',
    name: 'Band External Rotation Warm-Up',
    shortName: 'Ext Rotation',
    category: 'prehab',
    isIsometric: false,
    equipment: ['band'],
    defaultCue: 'Pin elbow firmly against ribcage and pivot forearm smoothly outward.',
    keyCue: "Pin elbow firmly to ribs at 90\u00b0 and pivot forearm outward purely via external rotators.",
    progressionTrigger: "2\u00d712 smooth reps each side zero torso twist",
    defaultTempoOrHold: "Tempo 2-1-2",
    defaultIntensity: "RPE 5\u20136 \u00b7 Prep",
    methodologyTag: "Prehab / Tendon",
    bandHint: "Mini / light red band",
    setupCues: ['Stand tall holding light band', 'Towel or tight gap closed at elbow-ribs', '90° elbow angle locked'],
    executionCues: ['Rotate forearm outward smoothly keeping elbow glued', 'Pause briefly at peak rotation', 'Control return cleanly inward'],
    formCues: ['No wrist flexing or torso twisting', 'Light smooth resistance only', 'Keep shoulders depressed'],
    youtubeQuery: 'band external rotation rotator cuff warm up form',
    altSwapIds: ["ph_rotator_cuff", "face_pull_band"],
    props: {
      band: { anchor: { x: 132, y: 56 }, style: "lateral" },
    },
    frames: [
      frame(
        'In',
        poseFromAnkle({
          ankle: pt(78, GROUND_Y),
          shinDeg: -90,
          thighDeg: -90,
          torsoDeg: -90,
          upperDeg: 90,
          foreDeg: 0,
          segs: { torso: 29, upper: 16.5, fore: 15.5, thigh: 20, shin: 19 },
        }),
        [arrow(pt(96, 52), pt(92, 30), 'purple', pt(102, 40))],
      ),
      frame(
        'Out',
        poseFromAnkle({
          ankle: pt(78, GROUND_Y),
          shinDeg: -90,
          thighDeg: -90,
          torsoDeg: -90,
          upperDeg: 90,
          foreDeg: -58,
          segs: { torso: 29, upper: 16.5, fore: 15.5, thigh: 20, shin: 19 },
        }),
        [arrow(pt(90, 32), pt(96, 50), 'green', pt(100, 42))],
        ['elbow', 'wrist'],
      ),
    ],
  }),

  // =========================================================================
  // 10. POST-WORKOUT / PM PHYSIO (10 entries)
  // =========================================================================
  ph_heat_pack: ex({
    id: 'ph_heat_pack',
    name: 'Moist Heat Pack (Upper Traps)',
    shortName: 'Heat Pack',
    category: 'prehab',
    isIsometric: true,
    equipment: ['bench', 'none'],
    defaultCue: 'Drape warm pack across upper traps and breathe deeply to down-regulate tone.',
    keyCue: "Drape warm pack across upper traps and exhale slowly (6s) to drop protective muscle guarding.",
    progressionTrigger: "8\u201310m relaxed session prior to gentle neck isometrics",
    defaultTempoOrHold: "8\u201310m Moist Heat",
    defaultIntensity: "Comfort Warmth",
    methodologyTag: "Prehab / Tendon",
    setupCues: ['Seated tall comfortably on bench/chair', 'Place warm towel/pack across neck base', 'Let hands rest lightly on lap'],
    executionCues: ['Slow 4s inhale, 6s exhale cycles', 'Allow shoulders to melt downward each exhale', 'Hold calm position 8–10 minutes'],
    formCues: ['Gentle comforting warmth—never hot', 'Keep jaw unclenched', 'Ideal before isometric neck work'],
    youtubeQuery: 'moist heat pack upper trap neck relaxation',
    props: { bench: { x: 48, y: 74, w: 48, h: 28 } },
    frames: [
      frame('Seated', seatedBench(68, 74), [arrow(pt(68, 36), pt(68, 44), 'purple')], ['neck', 'shoulder']),
      frame(
        'Exhale',
        poseFromHip({
          hip: pt(68, 74),
          torsoDeg: -78,
          neckDeg: -66,
          headDeg: -58,
          upperDeg: 58,
          foreDeg: 14,
          thighDeg: 6,
          shinDeg: 88,
          ankleTarget: pt(90, GROUND_Y),
          ankleBend: -1,
          segs: { torso: 28.08, upper: 16.08, fore: 15.5, thigh: 20, shin: 19, neck: 4.5, head: 5.5 },
        }),
        [arrow(pt(78, 46), pt(78, 56), 'emerald')],
        ['neck', 'shoulder'],
      ),
    ],
  }),

  ph_neck_iso_ext: ex({
    id: 'ph_neck_iso_ext',
    name: 'Isometric Neck Extension (Chin-Tuck)',
    shortName: 'Neck Iso Ext',
    category: 'prehab',
    isIsometric: true,
    equipment: ['bench', 'none'],
    defaultCue: 'Gentle 20–30% backward press into clasped hands keeping chin lightly tucked.',
    keyCue: "Subtle chin-tuck lengthening crown; gentle 20\u201330% backward press into hands\u2014zero jaw clench.",
    progressionTrigger: "5\u00d78s pain-free holds @ 25% effort \u2192 gradually nudge to 30%",
    defaultTempoOrHold: "6\u201310s Iso Hold",
    defaultIntensity: "20\u201330% Effort",
    methodologyTag: "Prehab / Tendon",
    setupCues: ['Sit tall upright on bench', 'Rest fingertips/palms gently behind occiput', 'Lengthen crown upward'],
    executionCues: ['Tuck chin slightly making subtle double chin', 'Press head back softly into hand resistance', 'Hold 6–10s smoothly, release gently'],
    formCues: ['Zero neck pain or jaw clenching', 'Submaximal gentle force only', 'Keep shoulders dropped'],
    neckSafetyCue: 'Use light 20–30% effort; stop if sharp pain or radiating symptoms appear.',
    youtubeQuery: 'gentle isometric cervical extension chin tuck physio',
    props: { bench: { x: 48, y: 74, w: 48, h: 28 } },
    frames: [
      frame('Set', seatedBench(68, 74), [arrow(pt(58, 36), pt(66, 36), 'purple')], ['neck', 'head']),
      frame(
        'Press',
        poseFromHip({
          hip: pt(68, 74),
          torsoDeg: -90,
          neckDeg: -90,
          headDeg: -90,
          upperDeg: -166,
          foreDeg: -42,
          thighDeg: 6,
          shinDeg: 88,
          ankleTarget: pt(90, GROUND_Y),
          ankleBend: -1,
          segs: { torso: 28.08, upper: 16.08, fore: 15.5, thigh: 20, shin: 19, neck: 4.5, head: 5.5 },
        }),
        [arrow(pt(74, 34), pt(60, 34), 'purple')],
        ['neck', 'head'],
      ),
    ],
  }),

  ph_shoulder_shrugs: ex({
    id: 'ph_shoulder_shrugs',
    name: 'Controlled Shoulder Shrugs (Physio)',
    shortName: 'Physio Shrugs',
    category: 'prehab',
    isIsometric: false,
    equipment: ['dumbbell'],
    defaultCue: 'Slow vertical shrug up toward ears, brief pause, full controlled melt downward.',
    keyCue: "Straight vertical lift 2s, soft 1s hold, 3s slow melt downward keeping neck relaxed.",
    progressionTrigger: "3\u00d712 pain-free slow reps \u2192 small +1 kg increment only when calm",
    defaultTempoOrHold: "Tempo 3-1-2",
    defaultIntensity: "Light \u00b7 RPE 5\u20136",
    methodologyTag: "Prehab / Tendon",
    setupCues: ['Light dumbbells resting beside thighs', 'Stand tall with chin neutral', 'Elbows straight'],
    executionCues: ['Elevate shoulders straight upward 2s', 'Hold softly 1s without rolling backward', 'Lower slowly 3s into full gentle stretch'],
    formCues: ['Light pain-free load only', 'Zero neck jutting forward', 'Breathe naturally'],
    youtubeQuery: 'slow controlled dumbbell shrugs physical therapy traps',
    altSwapIds: ["wu_scap_shrugs"],
    props: { dumbbell: true },
    frames: [
      frame(
        'Down',
        poseFromAnkle({
          ankle: pt(78, GROUND_Y),
          shinDeg: -90,
          thighDeg: -90,
          torsoDeg: -90,
          upperDeg: 86,
          foreDeg: 88,
          segs: { torso: 28.08, upper: 16.5, fore: 15.5, thigh: 20, shin: 19 },
        }),
        [arrow(pt(92, 46), pt(92, 34), 'purple')],
      ),
      frame(
        'Up',
        poseFromAnkle({
          ankle: pt(78, GROUND_Y),
          shinDeg: -90,
          thighDeg: -90,
          torsoDeg: -90,
          upperDeg: 74,
          foreDeg: 84,
          segs: { torso: 31.8, upper: 16.5, fore: 15.5, thigh: 20, shin: 19, neck: 4.1, head: 5.2 },
        }),
        [arrow(pt(92, 34), pt(92, 48), 'emerald')],
        ['shoulder'],
      ),
    ],
  }),

  ph_shoulder_press: ex({
    id: 'ph_shoulder_press',
    name: 'Seated Light Shoulder Press',
    shortName: 'Physio Press',
    category: 'prehab',
    isIsometric: false,
    equipment: ['dumbbell', 'bench'],
    defaultCue: 'Smooth scapular-plane overhead press with light load and slow negative.',
    keyCue: "Press smoothly in scapular plane (30\u00b0 forward) with slow 3s negative; stop short of pinch.",
    progressionTrigger: "3\u00d710 smooth pain-free reps \u2192 maintain light tissue blood flow",
    defaultTempoOrHold: "Tempo 3-1-2",
    defaultIntensity: "Light \u00b7 RPE 6",
    methodologyTag: "Prehab / Tendon",
    setupCues: ['Seated tall on bench, feet flat', 'Elbows slightly angled 30° forward', 'Light neutral-grip dumbbells'],
    executionCues: ['Press evenly overhead over 2s', 'Avoid locking aggressively or shrugging hard', 'Lower smoothly 3s to ear/chin level'],
    formCues: ['Ribs stay down against back', 'No lower-back arching', 'Zero pain range only'],
    youtubeQuery: 'seated light dumbbell shoulder press scapular plane physio',
    altSwapIds: ["db_overhead_press", "landmine_or_incline_press"],
    props: { bench: { x: 48, y: 74, w: 48, h: 28 }, dumbbell: true },
    frames: [
      frame(
        'Rack',
        poseFromHip({
          hip: pt(68, 74),
          torsoDeg: -90,
          upperDeg: 58,
          foreDeg: -72,
          thighDeg: 6,
          shinDeg: 88,
          ankleTarget: pt(90, GROUND_Y),
          ankleBend: -1,
          segs: { torso: 28.08, upper: 16.08, fore: 15.5, thigh: 20, shin: 19 },
        }),
        [arrow(pt(88, 42), pt(88, 22), 'purple')],
      ),
      frame(
        'Reach',
        poseFromHip({
          hip: pt(68, 74),
          torsoDeg: -90,
          upperDeg: -82,
          foreDeg: -86,
          thighDeg: 6,
          shinDeg: 88,
          ankleTarget: pt(90, GROUND_Y),
          ankleBend: -1,
          segs: { torso: 28.08, upper: 16.08, fore: 15.5, thigh: 20, shin: 19 },
        }),
        [arrow(pt(88, 22), pt(88, 44), 'emerald')],
        ['shoulder', 'elbow'],
      ),
    ],
  }),

  ph_rhomboid_rows: ex({
    id: 'ph_rhomboid_rows',
    name: 'Bent-Over Rhomboid Rows',
    shortName: 'Rhomboid Rows',
    category: 'prehab',
    isIsometric: false,
    equipment: ['dumbbell'],
    defaultCue: 'Pinch shoulder blades cleanly together with light load, holding 2s at the top.',
    keyCue: "Soft hinge, elbows angled 60\u00b0, pause 2s pinching mid-back without hiking upper traps.",
    progressionTrigger: "3\u00d712 crisp 2s pauses zero neck tone \u2192 tiny load bump if calm",
    defaultTempoOrHold: "Tempo 3-2-2",
    defaultIntensity: "Light \u00b7 RPE 6",
    methodologyTag: "Prehab / Tendon",
    setupCues: ['Soft knees, flat hip hinge ~45°', 'Light dumbbells hanging below shoulders', 'Long neck looking diagonally down'],
    executionCues: ['Pull elbows wide-back ~60°', 'Pause 2s squeezing between shoulder blades', 'Lower smoothly for 3s'],
    formCues: ['Do not hike upper traps', 'Keep lumbar spine completely neutral', 'Calm steady tempo'],
    youtubeQuery: 'light dumbbell rhomboid row posture physio form',
    altSwapIds: ["ring_or_cable_row", "face_pull_band"],
    props: { dumbbell: true },
    frames: [
      frame(
        'Hang',
        poseFromAnkle({
          ankle: pt(70, GROUND_Y),
          shinDeg: -84,
          thighDeg: -102,
          torsoDeg: -50,
          upperDeg: 88,
          foreDeg: 88,
          segs: { torso: 29, upper: 16.5, fore: 15.5, thigh: 20, shin: 19 },
        }),
        [arrow(pt(100, 62), pt(84, 46), 'purple')],
      ),
      frame(
        'Pinch',
        poseFromAnkle({
          ankle: pt(70, GROUND_Y),
          shinDeg: -84,
          thighDeg: -102,
          torsoDeg: -50,
          upperDeg: 142,
          foreDeg: 88,
          segs: { torso: 29, upper: 16.5, fore: 15.5, thigh: 20, shin: 19 },
        }),
        [arrow(pt(80, 44), pt(96, 62), 'emerald')],
        ['shoulder'],
      ),
    ],
  }),

  ph_rotator_cuff: ex({
    id: 'ph_rotator_cuff',
    name: 'Rotator Cuff External Rotation (Physio)',
    shortName: 'Cuff Rotation',
    category: 'prehab',
    isIsometric: false,
    equipment: ['band', 'dumbbell'],
    defaultCue: 'Slow pure external rotation around a fixed elbow tucked against ribs.',
    keyCue: "Elbow glued flush to side at 90\u00b0; slow 3s inward return builds cuff tendon resilience.",
    progressionTrigger: "3\u00d712 smooth reps each arm \u2192 increase band/DB slightly",
    defaultTempoOrHold: "Tempo 3-1-2",
    defaultIntensity: "Light \u00b7 RPE 6",
    methodologyTag: "Prehab / Tendon",
    bandHint: "Extra-light / light band",
    setupCues: ['Stand upright holding light band or cable', 'Elbow pinned cleanly to side at 90°', 'Depressed calm shoulder blade'],
    executionCues: ['Pivot forearm out 2s with zero swing', 'Hold 1s cleanly at end range', 'Return 3s slowly inward'],
    formCues: ['No wrist extension cheat', 'Keep torso dead square', 'Pain-free angle only'],
    youtubeQuery: 'rotator cuff external rotation physio tutorial',
    altSwapIds: ["wu_rotator_cuff", "face_pull_band"],
    props: {
      band: { anchor: { x: 132, y: 56 }, style: "lateral" },
      dumbbell: true,
    },
    frames: [
      frame(
        'In',
        poseFromAnkle({
          ankle: pt(78, GROUND_Y),
          shinDeg: -90,
          thighDeg: -90,
          torsoDeg: -90,
          upperDeg: 90,
          foreDeg: 0,
          segs: { torso: 29, upper: 16.5, fore: 15.5, thigh: 20, shin: 19 },
        }),
        [arrow(pt(96, 52), pt(92, 30), 'purple', pt(102, 42))],
      ),
      frame(
        'Out',
        poseFromAnkle({
          ankle: pt(78, GROUND_Y),
          shinDeg: -90,
          thighDeg: -90,
          torsoDeg: -90,
          upperDeg: 90,
          foreDeg: -62,
          segs: { torso: 29, upper: 16.5, fore: 15.5, thigh: 20, shin: 19 },
        }),
        [arrow(pt(90, 32), pt(98, 50), 'emerald', pt(100, 42))],
        ['elbow', 'wrist'],
      ),
    ],
  }),

  ph_lateral_raises: ex({
    id: 'ph_lateral_raises',
    name: 'Scapular-Plane Lateral Raises',
    shortName: 'Lateral Raises',
    category: 'prehab',
    isIsometric: false,
    equipment: ['dumbbell'],
    defaultCue: 'Lift slightly forward of body (~30°) to shoulder height with soft thumbs-up angle.',
    keyCue: "Raise strictly in scapular plane (~30\u00b0 forward) to parallel with depressed shoulder blades.",
    progressionTrigger: "3\u00d712 clean zero-shrug reps \u2192 +0.5\u20131 kg only if symptom-free",
    defaultTempoOrHold: "Tempo 3-1-2",
    defaultIntensity: "Light \u00b7 RPE 6",
    methodologyTag: "Prehab / Tendon",
    setupCues: ['Stand tall, light dumbbells at sides', 'Depress shoulder blades away from ears', 'Soft micro-bend in elbows'],
    executionCues: ['Raise smoothly to parallel (90°) over 2s', 'Pause calmly without shrugging neck', 'Lower softly 3s back to thighs'],
    formCues: ['Avoid swinging torso', 'Light controlled weight only', 'Thumbs neutral or slightly up'],
    youtubeQuery: 'scapular plane lateral raise shoulder friendly physio',
    altSwapIds: ["face_pull_band", "ph_shoulder_press"],
    props: { dumbbell: true },
    frames: [
      frame(
        'Low',
        poseFromAnkle({
          ankle: pt(78, GROUND_Y),
          shinDeg: -90,
          thighDeg: -90,
          torsoDeg: -90,
          upperDeg: 86,
          foreDeg: 82,
          backArm: { upperDeg: 94, foreDeg: 98 },
          segs: { torso: 29, upper: 16.5, fore: 15.5, thigh: 20, shin: 19 },
        }),
        [arrow(pt(90, 56), pt(108, 36), 'purple', pt(104, 48))],
      ),
      frame(
        'Raise',
        poseFromAnkle({
          ankle: pt(78, GROUND_Y),
          shinDeg: -90,
          thighDeg: -90,
          torsoDeg: -90,
          upperDeg: -8,
          foreDeg: -10,
          backArm: { upperDeg: -172, foreDeg: -170 },
          segs: { torso: 29, upper: 16.5, fore: 15.5, thigh: 20, shin: 19 },
        }),
        [arrow(pt(108, 36), pt(90, 58), 'emerald')],
        ['shoulder', 'wrist'],
      ),
    ],
  }),

  ph_lat_stretch: ex({
    id: 'ph_lat_stretch',
    name: 'Bench Child-Pose Lat Stretch',
    shortName: 'Lat Stretch',
    category: 'mobility',
    isIsometric: true,
    equipment: ['bench'],
    defaultCue: 'Rest hands atop bench and gently sink chest toward floor while exhaling long.',
    keyCue: "Palms flat on bench; melt sternum downward on long 6s exhales expanding lateral ribs.",
    progressionTrigger: "2\u00d745\u201360s calm breath holds zero top-shoulder pinch",
    defaultTempoOrHold: "45\u201360s Passive",
    defaultIntensity: "Mild 4/10 Stretch",
    methodologyTag: "Prehab / Tendon",
    setupCues: ['Kneel ~50 cm away from bench', 'Place palms flat on bench edge', 'Keep elbows straight or slightly soft'],
    executionCues: ['Push hips softly backward over heels', 'Melt chest down until gentle lat stretch builds', 'Breathe deeply expanding side ribs'],
    formCues: ['Zero pinching on top of shoulder', 'Relax forehead gently down', 'Hold calm 45–60s'],
    youtubeQuery: 'bench lat stretch prayer thoracic extension mobility',
    altSwapIds: ["thoracic_extension_bench"],
    props: { bench: { x: 84, y: 74, w: 38, h: 28 } },
    frames: [
      frame(
        'Setup',
        poseFromHip({
          hip: pt(62, 82),
          torsoDeg: -68,
          wristTarget: pt(100, 74),
          wristBend: 1,
          thighDeg: 90,
          shinDeg: 180,
          segs: { torso: 29, upper: 17, fore: 16.5, thigh: 20, shin: 19 },
        }),
        [arrow(pt(64, 66), pt(64, 82), 'purple')],
      ),
      frame(
        'Melt',
        poseFromHip({
          hip: pt(54, 84),
          torsoDeg: -24,
          wristTarget: pt(108, 74),
          wristBend: -1,
          thighDeg: 120,
          shinDeg: 178,
          segs: { torso: 29, upper: 17, fore: 16.5, thigh: 19.5, shin: 18.5 },
        }),
        [arrow(pt(76, 86), pt(76, 96), 'emerald')],
        ['shoulder'],
      ),
    ],
  }),

  ph_trap_stretch: ex({
    id: 'ph_trap_stretch',
    name: 'Upper Trap Gentle Stretch',
    shortName: 'Trap Stretch',
    category: 'mobility',
    isIsometric: true,
    equipment: ['bench'],
    defaultCue: 'Anchor one hand gently under bench edge and tilt opposite ear softly to shoulder.',
    keyCue: "Anchor hand beneath bench to drop shoulder; gentle ear-to-shoulder tilt with zero yanking.",
    progressionTrigger: "2\u00d730s each side mild tension only, slow neutral return",
    defaultTempoOrHold: "30s Each Side",
    defaultIntensity: "Mild 4/10 Stretch",
    methodologyTag: "Prehab / Tendon",
    setupCues: ['Seated tall on bench', 'Anchor left hand onto seat edge to depress shoulder', 'Face strictly forward'],
    executionCues: ['Gently tip right ear toward right shoulder', 'Optional fingertip weight only—never crank', 'Hold 30s each side with long exhales'],
    formCues: ['Mild stretch 4/10 only', 'Keep jaw relaxed and chin slightly tucked', 'Return head slowly upright'],
    neckSafetyCue: 'Mild passive stretch only—never yank head or hold past mild tension.',
    youtubeQuery: 'gentle upper trapezius seated stretch physio',
    altSwapIds: ["ph_heat_pack"],
    props: { bench: { x: 48, y: 74, w: 48, h: 28 } },
    frames: [
      frame('Neutral', seatedBench(68, 74), [arrow(pt(68, 32), pt(80, 38), 'purple', pt(76, 32))]),
      frame(
        'Tilt',
        poseFromHip({
          hip: pt(68, 74),
          torsoDeg: -90,
          neckDeg: -68,
          headDeg: -58,
          wristTarget: pt(56, 74),
          wristBend: 1,
          thighDeg: 6,
          shinDeg: 88,
          ankleTarget: pt(90, GROUND_Y),
          ankleBend: -1,
          segs: { torso: 28.08, upper: 16.08, fore: 15.5, thigh: 20, shin: 19, neck: 4.5, head: 5.5 },
        }),
        [arrow(pt(62, 52), pt(62, 62), 'emerald')],
        ['neck', 'shoulder'],
      ),
    ],
  }),

  ph_cold_pack: ex({
    id: 'ph_cold_pack',
    name: 'Cold Pack Recovery (Supine)',
    shortName: 'Cold Pack',
    category: 'prehab',
    isIsometric: true,
    equipment: ['bench', 'none'],
    defaultCue: 'Lie supported with wrapped cold pack over irritable zone for calm 10-min settle.',
    keyCue: "Wrap cold pack in thin cloth behind irritable zone; supine belly breathing settles tone.",
    progressionTrigger: "8\u201310m max cool down closing PM recovery block",
    defaultTempoOrHold: "8\u201310m Wrapped Ice",
    defaultIntensity: "Gentle Cool",
    methodologyTag: "Prehab / Tendon",
    setupCues: ['Recline comfortably on flat bench/mat', 'Bend knees with feet flat to relax lower back', 'Thin cloth barrier over cold pack'],
    executionCues: ['Rest neck cleanly supported without overhang', 'Practice slow diaphragmatic belly breaths', 'Finish after 10 minutes max'],
    formCues: ['Never apply ice directly to bare skin', 'Stay comfortable and relaxed', 'Closes PM physio routine'],
    youtubeQuery: 'cold pack recovery neck shoulder breathing supine',
    props: { bench: { x: 38, y: 76, w: 50, h: 26 } },
    frames: [
      frame(
        'Supine',
        poseFromHip({
          hip: pt(80, 76),
          torsoDeg: 180,
          neckDeg: 186,
          headDeg: 186,
          upperDeg: -16,
          foreDeg: -6,
          ankleTarget: pt(104, GROUND_Y),
          ankleBend: -1,
          segs: { torso: 29, upper: 16.08, fore: 15.5, thigh: 20, shin: 19, neck: 4.5, head: 5.5 },
        }),
        [arrow(pt(56, 62), pt(56, 72), 'cyan')],
        ['neck', 'shoulder'],
      ),
      frame(
        'Breathe',
        poseFromHip({
          hip: pt(80, 76),
          torsoDeg: 180,
          neckDeg: 186,
          headDeg: 186,
          upperDeg: -22,
          foreDeg: -38,
          ankleTarget: pt(104, GROUND_Y),
          ankleBend: -1,
          segs: { torso: 29, upper: 16.08, fore: 15.5, thigh: 20, shin: 19, neck: 4.5, head: 5.5 },
        }),
        [arrow(pt(68, 66), pt(68, 56), 'purple', undefined, true)],
        ['neck'],
      ),
    ],
  }),

  // =========================================================================
  // 11. REST-PERIOD MOBILITY (3 entries)
  // =========================================================================
  mob_couch_stretch: ex({
    id: 'mob_couch_stretch',
    name: 'Couch Stretch (Wall Hip Flexor)',
    shortName: 'Couch Stretch',
    category: 'mobility',
    isIsometric: true,
    equipment: ['floor', 'wall'],
    defaultCue: 'Squeeze rear glute fiercely and tuck tailbone under before leaning torso upright.',
    keyCue: "Tuck tailbone into PPT and fire rear glute hard before bringing chest upright\u2014no lumbar arch.",
    progressionTrigger: "2\u00d745\u201360s each side until knee-to-wall hips open cleanly upright",
    defaultTempoOrHold: "45\u201360s Each Side",
    defaultIntensity: "6/10 Active Stretch",
    methodologyTag: "Prehab / Tendon",
    setupCues: ['Back knee placed gently near wall base', 'Rear shin vertical up the wall', 'Plant front foot forward at 90°'],
    executionCues: ['Shift torso up gradually as hip opens', 'Lock pelvis tucked (no lumbar arch)', 'Hold 45–60s breathing calmly per side'],
    formCues: ['Use pad under knee', 'Keep ribs stacked directly above hips', 'Squeeze back glute gently'],
    youtubeQuery: 'couch stretch hip flexor quad wall mobility cues',
    altSwapIds: ["fb_iso_split_squat", "mob_pancake_stretch"],
    props: {
      wall: 'left',
      foot: { angleDeg: 0, backAngleDeg: 85 },
    },
    frames: [
      frame(
        'Low',
        poseFromHip({
          hip: pt(52, 82),
          torsoDeg: -22,
          wristTarget: pt(88, GROUND_Y),
          wristBend: 1,
          ankleTarget: pt(84, GROUND_Y),
          ankleBend: -1,
          backHipOffset: pt(-4, 0),
          backAnkleTarget: pt(24, 72),
          backAnkleBend: 1,
          segs: { torso: 28.08, upper: 16.5, fore: 16, thigh: 20, shin: 19 },
        }),
        [arrow(pt(74, 62), pt(58, 38), 'purple', pt(72, 46))],
      ),
      frame(
        'Tall',
        poseFromHip({
          hip: pt(50, 82),
          torsoDeg: -86,
          upperDeg: 62,
          foreDeg: 8,
          ankleTarget: pt(84, GROUND_Y),
          ankleBend: -1,
          backHipOffset: pt(-4, 0),
          backAnkleTarget: pt(24, 72),
          backAnkleBend: 1,
          segs: { torso: 28.08, upper: 16.5, fore: 16, thigh: 20, shin: 19 },
        }),
        [arrow(pt(52, 80), pt(62, 80), 'emerald')],
        ['hip', 'backKnee'],
      ),
    ],
  }),

  mob_pancake_stretch: ex({
    id: 'mob_pancake_stretch',
    name: 'Seated Pancake Stretch',
    shortName: 'Pancake Stretch',
    category: 'mobility',
    isIsometric: true,
    equipment: ['floor'],
    defaultCue: 'Hinge strictly from pelvis keeping straight back and toes pointing up.',
    keyCue: "Pivot strictly from pelvis with straight flat back, locked quads, and toes pointing skyward.",
    progressionTrigger: "3\u00d745s active reach \u2192 walk fingertips past 60\u00b0 toward chest-floor",
    defaultTempoOrHold: "45s Active Fold",
    defaultIntensity: "6/10 Tension",
    methodologyTag: "Weak-Link Tension",
    setupCues: ['Sit tall in wide straddle, knees locked', 'Optional slight cushion under hips', 'Fingertips lightly forward'],
    executionCues: ['Lead bellybutton forward toward floor', 'Walk hands ahead incrementally on exhales', 'Hold 45–60s pulsing quads firmly'],
    formCues: ['Do not roll knees inward', 'Zero aggressive lower-back rounding', 'Stay patient and steady'],
    youtubeQuery: 'seated pancake stretch press handstand mobility',
    altSwapIds: ["mob_pike_compression", "press_seated_compression"],
    frames: [
      frame(
        'Tall',
        poseFromHip({
          hip: pt(52, 101.6),
          torsoDeg: -84,
          wristTarget: pt(76, GROUND_Y),
          wristBend: 1,
          thighDeg: 0,
          shinDeg: 0,
          backHipOffset: pt(-3, -2),
          backLegAngles: { thighDeg: -10, shinDeg: -6 },
          segs: { torso: 28.5, upper: 16.5, fore: 16, thigh: 20, shin: 19 },
        }),
        [arrow(pt(66, 68), pt(84, 84), 'purple', pt(80, 70))],
      ),
      frame(
        'Fold',
        poseFromHip({
          hip: pt(52, 101.6),
          torsoDeg: -22,
          wristTarget: pt(102, GROUND_Y),
          wristBend: -1,
          thighDeg: 0,
          shinDeg: 0,
          backHipOffset: pt(-3, -2),
          backLegAngles: { thighDeg: -10, shinDeg: -6 },
          segs: { torso: 28.5, upper: 16.5, fore: 16, thigh: 20, shin: 19 },
        }),
        [arrow(pt(78, 84), pt(94, 92), 'emerald')],
        ['hip'],
      ),
    ],
  }),

  mob_pike_compression: ex({
    id: 'mob_pike_compression',
    name: 'Seated Pike Compression',
    shortName: 'Pike Comp',
    category: 'mobility',
    isIsometric: true,
    equipment: ['floor'],
    defaultCue: 'Glue thighs together, fold flat over straight knees, and lift heels if strong.',
    keyCue: "Glue straight legs together, fold belly toward thighs, pulse quads hard to lighten heels.",
    progressionTrigger: "3\u00d730s + 10s heel-lift pulses \u2192 palms flat past ankles",
    defaultTempoOrHold: "30s Fold + 10s Lift",
    defaultIntensity: "7/10 Active",
    methodologyTag: "Weak-Link Tension",
    setupCues: ['Sit legs together straight forward', 'Lock knees and point toes cleanly', 'Hands walk forward past knees'],
    executionCues: ['Draw chest forward toward shins', 'Fire hip flexors tightly to hold active fold', 'Breathe slow for 30–45s or pulse 10s lifts'],
    formCues: ['Keep straight knees 100%', 'Zero bouncing into hamstring strain', 'Press fingertips actively'],
    youtubeQuery: 'seated pike compression stretch press handstand',
    altSwapIds: ["jefferson_curl", "press_seated_compression"],
    frames: [
      frame(
        'Tall',
        poseFromHip({
          hip: pt(50, 101.6),
          torsoDeg: -86,
          wristTarget: pt(76, GROUND_Y),
          wristBend: 1,
          thighDeg: 0,
          shinDeg: 0,
          segs: { torso: 28.5, upper: 16.5, fore: 16, thigh: 20, shin: 19 },
        }),
        [arrow(pt(64, 68), pt(84, 84), 'purple')],
      ),
      frame(
        'Fold',
        poseFromHip({
          hip: pt(50, 101.6),
          torsoDeg: -18,
          wristTarget: pt(102, GROUND_Y),
          wristBend: -1,
          thighDeg: 0,
          shinDeg: 0,
          segs: { torso: 28.5, upper: 16.5, fore: 16, thigh: 20, shin: 19 },
        }),
        [arrow(pt(88, 96), pt(88, 84), 'cyan')],
        ['hip', 'ankle'],
      ),
    ],
  }),

  // =========================================================================
  // 12. FOOTBALL LOWER-BODY MODULE (8 entries)
  // =========================================================================
  fb_pogo_hops: ex({
    id: 'fb_pogo_hops',
    name: 'Stiff-Ankle Pogo Hops',
    shortName: 'Pogo Hops',
    category: 'football',
    isIsometric: false,
    equipment: ['floor'],
    defaultCue: 'Short snappy ground contact off balls of feet—think hot floor springs.',
    keyCue: "Stiff reactive ankle bounce off balls of feet\u2014minimal ground contact, tall posture.",
    progressionTrigger: "3\u00d712 crisp bouncy hops zero heel slap \u2192 progress to slightly higher rebounds",
    defaultTempoOrHold: "Elastic \u00b7 Fast GCT",
    defaultIntensity: "RPE 7 \u00b7 Explosive",
    methodologyTag: "Sticking-Point Transfer",
    setupCues: ['Tall posture, soft core brace', 'Hands poised athletically by ribs', 'Toes pulled up slightly in air'],
    executionCues: ['Bounce straight up using reactive calf/Achilles', 'Keep knees nearly straight (minimal bend)', 'Minimize ground-contact time per hop'],
    formCues: ['No heavy heel slapping', 'Crisp rhythmic cadence', 'Stop if elasticity drops'],
    youtubeQuery: 'stiff ankle pogo hops plyometrics soccer speed',
    altSwapIds: ["fb_lateral_bound", "fb_tibialis_raise"],
    props: {
      foot: { angleDeg: -14 },
    },
    frames: [
      frame(
        'Airborne',
        poseFromAnkle({
          ankle: pt(78, 88),
          shinDeg: -90,
          thighDeg: -90,
          torsoDeg: -90,
          upperDeg: 74,
          foreDeg: -16,
          segs: { torso: 28.5, upper: 16.08, fore: 15.5, thigh: 19.5, shin: 18.5 },
        }),
        [arrow(pt(96, 86), pt(96, 68), 'emerald', undefined, true)],
      ),
      frame(
        'Contact',
        poseFromAnkle({
          ankle: pt(78, GROUND_Y),
          shinDeg: -82,
          thighDeg: -98,
          torsoDeg: -86,
          upperDeg: 82,
          foreDeg: -6,
          segs: { torso: 28.5, upper: 16.08, fore: 15.5, thigh: 19.5, shin: 18.5 },
        }),
        [arrow(pt(96, 100), pt(96, 76), 'green')],
        ['ankle'],
      ),
    ],
  }),

  fb_lateral_bound: ex({
    id: 'fb_lateral_bound',
    name: 'Lateral Skate Bounds',
    shortName: 'Lateral Bound',
    category: 'football',
    isIsometric: false,
    equipment: ['floor'],
    defaultCue: 'Drive sideways explosively and stick the landing cleanly on one stable foot.',
    keyCue: "Drive powerfully off outside edge; stick landing silently 1\u20132s with knee tracking over toe.",
    progressionTrigger: "3\u00d76/side rock-solid deceleration \u2192 push wider horizontal distance",
    defaultTempoOrHold: "1\u20132s Stick Landing",
    defaultIntensity: "RPE 7.5\u20138",
    methodologyTag: "Sticking-Point Transfer",
    setupCues: ['Low athletic single-leg hinge', 'Chest tall, eyes straight ahead', 'Arms ready to counter-swing'],
    executionCues: ['Push laterally off outside foot edge', 'Travel wide across floor smoothly', 'Stick landing quiet for 1–2s without knee wobble'],
    formCues: ['Knee tracks cleanly over 2nd/3rd toe', 'No inward knee valgus collapse', 'Soft absorption on ball-to-heel'],
    youtubeQuery: 'lateral skater bounds deceleration soccer agility form',
    altSwapIds: ["fb_pogo_hops", "fb_bulgarian_split_squat"],
    frames: [
      frame(
        'Load L',
        poseFromAnkle({
          ankle: pt(52, GROUND_Y),
          shinDeg: -72,
          thighDeg: -116,
          torsoDeg: -68,
          upperDeg: 40,
          foreDeg: -18,
          backHipOffset: pt(-3, -2),
          backLegAngles: { thighDeg: 62, shinDeg: 112 },
          segs: { torso: 28.5, upper: 16.08, fore: 15.5, thigh: 19.5, shin: 18.5 },
        }),
        [arrow(pt(64, 58), pt(102, 58), 'emerald', pt(84, 42))],
      ),
      frame(
        'Stick R',
        poseFromAnkle({
          ankle: pt(108, GROUND_Y),
          shinDeg: -104,
          thighDeg: -64,
          torsoDeg: -108,
          upperDeg: 138,
          foreDeg: -162,
          backHipOffset: pt(-3, -2),
          backLegAngles: { thighDeg: 122, shinDeg: 154 },
          segs: { torso: 28.5, upper: 16.08, fore: 15.5, thigh: 19.5, shin: 18.5 },
        }),
        [arrow(pt(96, 56), pt(62, 56), 'green', pt(78, 42))],
        ['knee', 'ankle'],
      ),
    ],
  }),

  fb_bulgarian_split_squat: ex({
    id: 'fb_bulgarian_split_squat',
    name: 'Bulgarian Split Squat',
    shortName: 'Bulgarian SS',
    category: 'football',
    isIsometric: false,
    equipment: ['bench', 'dumbbell'],
    defaultCue: 'Control straight down into deep glute/quad stretch and drive through whole front foot.',
    keyCue: "Slight athletic forward hinge; drop rear knee softly straight down, drive whole front mid-foot.",
    progressionTrigger: "3\u00d78/leg clean knee track \u2192 add +2\u20134 kg per dumbbell",
    defaultTempoOrHold: "Tempo 3-1-X",
    defaultIntensity: "RPE 8\u20138.5",
    methodologyTag: "Weak-Link Tension",
    setupCues: ['Back shoelaces flat on bench top', 'Front foot far enough out for ~90° knee', 'Slight forward athletic torso lean'],
    executionCues: ['Lower rear knee straight toward floor softly', 'Hold 1s near bottom keeping tension', 'Drive cleanly back up through mid-foot'],
    formCues: ['Front knee tracks straight over toes', 'Hips stay level and square', 'Avoid bouncing rear knee off ground'],
    youtubeQuery: 'bulgarian split squat athletic form soccer strength',
    contraindications: ['knees', 'lower_back'],
    altSwapIds: ["fb_iso_split_squat", "fb_lateral_bound"],
    props: {
      bench: { x: 38, y: 78, w: 30, h: 24 },
      dumbbell: true,
    },
    frames: [
      frame(
        'Top',
        poseFromAnkle({
          ankle: pt(98, GROUND_Y),
          shinDeg: -90,
          thighDeg: -96,
          torsoDeg: -82,
          upperDeg: 86,
          foreDeg: 88,
          backHipOffset: pt(-4, 0),
          backAnkleTarget: pt(60, 78),
          backAnkleBend: -1,
          segs: { torso: 28.5, upper: 16.08, fore: 15.5, thigh: 20, shin: 19 },
        }),
        [arrow(pt(112, 56), pt(112, 76), 'amber')],
      ),
      frame(
        'Bottom',
        poseFromAnkle({
          ankle: pt(98, GROUND_Y),
          shinDeg: -84,
          thighDeg: -146,
          torsoDeg: -72,
          upperDeg: 88,
          foreDeg: 90,
          backHipOffset: pt(-4, 0),
          backAnkleTarget: pt(60, 78),
          backAnkleBend: -1,
          segs: { torso: 28.5, upper: 16.08, fore: 15.5, thigh: 20, shin: 19 },
        }),
        [arrow(pt(112, 76), pt(112, 52), 'emerald')],
        ['knee', 'hip'],
      ),
    ],
  }),

  fb_nordic_eccentric: ex({
    id: 'fb_nordic_eccentric',
    name: 'Nordic Hamstring Eccentric',
    shortName: 'Nordic Ecc',
    category: 'football',
    isIsometric: false,
    equipment: ['floor'],
    defaultCue: 'Lock hips dead straight and fight gravity as slowly as possible to the floor.',
    keyCue: "Lock hips dead straight ear-to-knee; resist gravity smoothly 4\u20136s before soft hand catch.",
    progressionTrigger: "3\u00d74\u20135 slow controlled lowers \u2192 extend lowering angle further",
    defaultTempoOrHold: "Tempo 5-0-X (Neg)",
    defaultIntensity: "RPE 8\u20138.5",
    methodologyTag: "Prehab / Tendon",
    setupCues: ['Kneel on thick pad with ankles firmly anchored', 'Squeeze glutes and brace abs flat', 'Hands crossed or poised at chest'],
    executionCues: ['Lower whole plank forward smoothly 4–6s', 'Catch softly with hands when tension breaks', 'Push gently back up to kneeling reset'],
    formCues: ['Zero hip piking/hinging forward', 'Maintain straight ear-to-knee line', 'High hamstring injury-prevention ROI'],
    youtubeQuery: 'nordic hamstring curl eccentric form soccer prevention',
    contraindications: ['hamstrings', 'knees'],
    altSwapIds: ["fb_bulgarian_split_squat"],
    frames: [
      frame(
        'Tall',
        poseFromAnkle({
          ankle: pt(34, GROUND_Y),
          shinDeg: 0,
          thighDeg: -90,
          torsoDeg: -90,
          upperDeg: 62,
          foreDeg: -26,
          segs: { torso: 29, upper: 16.5, fore: 15.5, thigh: 20, shin: 19 },
        }),
        [arrow(pt(64, 52), pt(100, 74), 'amber', pt(86, 54))],
      ),
      frame(
        'Lower',
        poseFromAnkle({
          ankle: pt(34, GROUND_Y),
          shinDeg: 0,
          thighDeg: -36,
          torsoDeg: -34,
          wristTarget: pt(108, GROUND_Y),
          wristBend: 1,
          segs: { torso: 29, upper: 16.5, fore: 15.5, thigh: 20, shin: 19 },
        }),
        [arrow(pt(96, 86), pt(74, 62), 'emerald')],
        ['hip', 'knee'],
      ),
    ],
  }),

  fb_copenhagen_plank: ex({
    id: 'fb_copenhagen_plank',
    name: 'Copenhagen Adductor Plank',
    shortName: 'Copenhagen',
    category: 'football',
    isIsometric: true,
    equipment: ['floor', 'bench'],
    defaultCue: 'Drive top inner thigh/foot into bench to lift hips dead straight sideways.',
    keyCue: "Drive top inner thigh/foot downward into bench stacking hip-to-crown straight sideways.",
    progressionTrigger: "3\u00d720s/side straight long lever \u2192 progress to 30s/side",
    defaultTempoOrHold: "Rigid Lateral Line",
    defaultIntensity: "RPE 8",
    methodologyTag: "Prehab / Tendon",
    setupCues: ['Top foot or knee placed cleanly on bench', 'Forearm/elbow anchored directly beneath shoulder', 'Bottom leg hovering softly below bench'],
    executionCues: ['Press downward into bench lifting pelvis level', 'Stack hips, chest, and crown in rigid line', 'Hold calmly keeping top adductor locked'],
    formCues: ['Zero hip drop or forward twist', 'Short lever (knee on bench) if intense', 'Breathe evenly throughout hold'],
    youtubeQuery: 'copenhagen adductor plank form groin prevention soccer',
    altSwapIds: ["hollow_body_rock", "fb_pallof_press"],
    props: { bench: { x: 86, y: 76, w: 36, h: 26 } },
    frames: [
      frame(
        'Dip',
        poseFromHip({
          hip: pt(66, 86),
          torsoDeg: 168,
          wristTarget: pt(38, GROUND_Y),
          wristBend: 1,
          ankleTarget: pt(104, 76),
          ankleBend: -1,
          backHipOffset: pt(-2, 3),
          backLegAngles: { thighDeg: 6, shinDeg: 6 },
          segs: { torso: 29, upper: 16.08, fore: 15.5, thigh: 20, shin: 19 },
        }),
        [arrow(pt(68, 90), pt(68, 72), 'emerald')],
      ),
      frame(
        'Plank',
        poseFromHip({
          hip: pt(65, 76),
          torsoDeg: 180,
          wristTarget: pt(36, GROUND_Y),
          wristBend: 1,
          ankleTarget: pt(104, 76),
          ankleBend: -1,
          backHipOffset: pt(-2, 3),
          backLegAngles: { thighDeg: 18, shinDeg: 14 },
          segs: { torso: 29, upper: 16.08, fore: 15.5, thigh: 20, shin: 19 },
        }),
        [arrow(pt(68, 74), pt(68, 62), 'cyan')],
        ['hip', 'knee'],
      ),
    ],
  }),

  fb_iso_split_squat: ex({
    id: 'fb_iso_split_squat',
    name: 'Isometric Split-Squat Hold',
    shortName: 'Iso Split Squat',
    category: 'football',
    isIsometric: true,
    equipment: ['floor'],
    defaultCue: 'Hover rear knee 3 cm off floor and push front mid-foot firmly down.',
    keyCue: "90/90 split angles, rear knee hovering 3 cm above turf, push front mid-foot hard into ground.",
    progressionTrigger: "3\u00d735s/leg calm zero slump \u2192 progress to 45s or light goblet load",
    defaultTempoOrHold: "35\u201345s Iso Hold",
    defaultIntensity: "RPE 8",
    methodologyTag: "Prehab / Tendon",
    setupCues: ['Long athletic split stance', 'Torso tall with light forward lean', 'Hands resting firmly at hips/chest'],
    executionCues: ['Sink into crisp 90/90 knee angles', 'Stop rear knee cleanly hovering off ground', 'Hold quietly keeping tension glued in front quad/glute'],
    formCues: ['Front knee stays stacked above ankle', 'Zero hip shifting or trembling slump', 'Breathe slow and steady'],
    youtubeQuery: 'isometric split squat hold patellar tendon soccer',
    altSwapIds: ["fb_bulgarian_split_squat"],
    frames: [
      frame(
        'Setup',
        poseFromAnkle({
          ankle: pt(104, GROUND_Y),
          shinDeg: -92,
          thighDeg: -98,
          torsoDeg: -86,
          upperDeg: 78,
          foreDeg: 84,
          backHipOffset: pt(-4, 0),
          backAnkleTarget: pt(52, GROUND_Y),
          backAnkleBend: -1,
          segs: { torso: 28.5, upper: 16.08, fore: 15.5, thigh: 20, shin: 19 },
        }),
        [arrow(pt(112, 58), pt(112, 78), 'emerald')],
      ),
      frame(
        'Hold',
        poseFromAnkle({
          ankle: pt(104, GROUND_Y),
          shinDeg: -86,
          thighDeg: -148,
          torsoDeg: -82,
          upperDeg: 72,
          foreDeg: -12,
          backHipOffset: pt(-4, 0),
          backAnkleTarget: pt(60, GROUND_Y),
          backAnkleBend: -1,
          segs: { torso: 28.5, upper: 16.08, fore: 15.5, thigh: 20, shin: 19 },
        }),
        [arrow(pt(80, 76), pt(80, 92), 'cyan')],
        ['knee', 'hip'],
      ),
    ],
  }),

  fb_tibialis_raise: ex({
    id: 'fb_tibialis_raise',
    name: 'Wall Tibialis Raise',
    shortName: 'Tib Raise',
    category: 'football',
    isIsometric: false,
    equipment: ['floor', 'wall'],
    defaultCue: 'Lock straight knees and pull toes aggressively high toward shins.',
    keyCue: "Lock straight knees against wall and dorsiflex toes steeply skyward; pause 1s flexed at top.",
    progressionTrigger: "3\u00d720 crisp slow reps \u2192 step heels 5 cm farther from wall",
    defaultTempoOrHold: "Tempo 2-1-2",
    defaultIntensity: "RPE 7.5\u20138",
    methodologyTag: "Prehab / Tendon",
    setupCues: ['Lean glutes/upper back softly onto wall', 'Walk heels 30–40 cm forward from wall', 'Keep knees rigidly locked'],
    executionCues: ['Dorsiflex toes steeply upward off floor', 'Pause 1s squeezing front shin muscles', 'Lower smoothly down without slapping floor'],
    formCues: ['Zero hip thrust off wall', 'Only ankles move', 'Builds shin-splint resilience for turf'],
    youtubeQuery: 'wall tibialis raise proper form knee health soccer',
    altSwapIds: ["fb_pogo_hops"],
    props: {
      wall: 'left',
      foot: { angleDeg: -38 },
      annotations: [{ x: 100, y: 88, text: 'Pull toes ↑', color: '#10B981' }],
    },
    frames: [
      frame(
        'Flat',
        poseFromAnkle({
          ankle: pt(54, GROUND_Y),
          shinDeg: -106,
          thighDeg: -112,
          torsoDeg: -96,
          upperDeg: 84,
          foreDeg: 88,
          segs: { torso: 29, upper: 16.08, fore: 15.5, thigh: 20, shin: 19 },
        }),
        [arrow(pt(74, 98), pt(74, 82), 'emerald')],
        ['ankle'],
      ),
      frame(
        'Dorsiflex',
        poseFromAnkle({
          ankle: pt(62, GROUND_Y),
          shinDeg: -118,
          thighDeg: -122,
          torsoDeg: -102,
          upperDeg: 78,
          foreDeg: 84,
          segs: { torso: 29, upper: 16.08, fore: 15.5, thigh: 20, shin: 19 },
        }),
        [arrow(pt(80, 82), pt(80, 96), 'green', undefined, true)],
        ['ankle'],
      ),
    ],
  }),

  fb_pallof_press: ex({
    id: 'fb_pallof_press',
    name: 'Band Pallof Anti-Rotation Press',
    shortName: 'Pallof Press',
    category: 'football',
    isIsometric: false,
    equipment: ['band'],
    defaultCue: 'Press straight out from sternum refusing to let the band twist torso sideways.',
    keyCue: "Square sternum and hips dead forward; press straight out pausing 2s resisting band rotation.",
    progressionTrigger: "3\u00d710/side zero torso twist \u2192 step farther out or thicker band",
    defaultTempoOrHold: "Tempo 2-2-2",
    defaultIntensity: "RPE 7.5",
    methodologyTag: "Weak-Link Tension",
    bandHint: "Light\u2013medium long band",
    setupCues: ['Stand sideways to anchored band at chest height', 'Soft athletic quarter-squat stance', 'Clasp band firmly against sternum'],
    executionCues: ['Press hands straight forward smoothly over 2s', 'Hold 2s fully locked resisting rotation', 'Draw back smoothly to chest center'],
    formCues: ['Keep nose, sternum, and belt buckle dead square', 'Do not shrug shoulders upward', 'Equal sets facing left and right'],
    youtubeQuery: 'band pallof press anti rotation core soccer form',
    altSwapIds: ["hollow_body_rock", "fb_copenhagen_plank"],
    props: {
      band: { anchor: { x: 30, y: 54 }, style: "push" },
    },
    frames: [
      frame(
        'Chest',
        poseFromAnkle({
          ankle: pt(74, GROUND_Y),
          shinDeg: -82,
          thighDeg: -104,
          torsoDeg: -84,
          upperDeg: 66,
          foreDeg: -12,
          segs: { torso: 29, upper: 16.08, fore: 15.5, thigh: 20, shin: 19 },
        }),
        [arrow(pt(92, 54), pt(116, 54), 'emerald')],
      ),
      frame(
        'Pressed',
        poseFromAnkle({
          ankle: pt(74, GROUND_Y),
          shinDeg: -82,
          thighDeg: -104,
          torsoDeg: -84,
          upperDeg: 2,
          foreDeg: -2,
          segs: { torso: 29, upper: 16.08, fore: 15.5, thigh: 20, shin: 19 },
        }),
        [arrow(pt(116, 54), pt(92, 54), 'cyan')],
        ['wrist', 'hip'],
      ),
    ],
  }),

  // =========================================================================
  // 13. ELITE TRANSFER / BAND-SPECIFICITY / WEAK-LINK EXERCISES (8 entries)
  // =========================================================================
  fl_raise_pull: ex({
    id: 'fl_raise_pull',
    name: 'Front Lever Pull / Raise (Inverted → Horizontal)',
    shortName: 'FL Raise Pull',
    category: 'sa_pull',
    isIsometric: false,
    equipment: ['bar'],
    defaultCue: 'Lower slowly from inverted hang through horizontal with locked 0° elbows, then pull back up.',
    keyCue: '0° locked elbows throughout; depress scapulae and freeze horizontal 1–2s at parallel.',
    progressionTrigger: 'All 4×3 clean @ 4s lower + 1s horizontal pause → open leg leverage 1 step',
    defaultTempoOrHold: 'Tempo 4-1-2',
    defaultIntensity: 'RPE 8–8.5',
    methodologyTag: 'Sticking-Point Transfer',
    setupCues: ['Grip bar shoulder-width, thumbs locked', 'Start smoothly in inverted hang', 'Lock elbows and squeeze glutes PPT'],
    executionCues: ['Lower straight body steadily over 4s to horizontal', 'Freeze parallel for 1s without sagging hips', 'Pull downward on bar to return smoothly overhead'],
    formCues: ['Zero elbow bending at sticking point', 'Keep neck aligned neutrally between biceps', 'Control momentum throughout'],
    youtubeQuery: 'front lever raise pull inverted hang to horizontal strict form',
    contraindications: ['elbows', 'shoulders', 'lower_back'],
    altSwapIds: ["fl_full_pull", "sa_pulldown_straight_arm"],
    props: { barY: 18 },
    frames: [
      frame(
        'Inverted',
        poseFromWrist({
          wrist: pt(80, 18),
          foreDeg: 116,
          upperDeg: 118,
          torsoDeg: -38,
          neckDeg: 142,
          headDeg: 142,
          thighDeg: -22,
          shinDeg: -22,
          segs: HANG_SEGS,
        }),
        [arrow(pt(118, 22), pt(122, 42), 'amber', pt(126, 30))],
      ),
      frame(
        'Horizontal',
        poseFromWrist({
          wrist: pt(80, 18),
          foreDeg: 132,
          upperDeg: 135,
          torsoDeg: 0,
          neckDeg: 180,
          headDeg: 180,
          thighDeg: 0,
          shinDeg: 0,
          segs: HANG_SEGS,
        }),
        [arrow(pt(116, 40), pt(108, 24), 'green')],
        ['shoulder', 'hip'],
      ),
    ],
  }),

  fl_ice_cream_maker: ex({
    id: 'fl_ice_cream_maker',
    name: 'Ice Cream Maker (Pull-Up Top ↔ Adv. Tuck FL)',
    shortName: 'Ice Cream Maker',
    category: 'ba_pull',
    isIsometric: false,
    equipment: ['bar'],
    defaultCue: 'Press straight back from chin-over-bar into flat horizontal lever, then pull back to top.',
    keyCue: 'Snap smoothly from locked chin-over-bar to 0° straight-arm flat Adv. Tuck FL with 1s pause.',
    progressionTrigger: 'All 4×5 clean @ 1s lever pause → extend 1 leg or progress to full FL raise',
    defaultTempoOrHold: 'Tempo 2-1-2',
    defaultIntensity: 'RPE 8–8.5',
    methodologyTag: 'Sticking-Point Transfer',
    setupCues: ['Start at locked pull-up top, chin clear', 'Pack shoulders down firmly', 'Tuck knees toward chest'],
    executionCues: ['Push bar forward/down while extending elbows to 0°', 'Freeze Adv. Tuck FL flat horizontal for 1s', 'Pull aggressively back up to chin-over-bar'],
    formCues: ['Zero hip flop below shoulder line', 'Hit true 0° lockout on every extension', 'Reset cleanly between reps'],
    youtubeQuery: 'ice cream maker front lever exercise tutorial strict form',
    contraindications: ['elbows', 'shoulders'],
    altSwapIds: ["fl_row_adv_tuck", "fl_raise_pull"],
    props: { barY: 18 },
    frames: [
      frame(
        'Pull Top',
        poseFromShoulderIKWrist(pt(80, 22), pt(80, 18), 1, 92, 42, 152, {
          neckDeg: -90,
          headDeg: -90,
          segs: HANG_SEGS,
        }),
        [arrow(pt(96, 26), pt(110, 46), 'cyan', pt(110, 34))],
      ),
      frame(
        'Adv FL',
        poseFromWrist({
          wrist: pt(80, 18),
          foreDeg: 116,
          upperDeg: 120,
          torsoDeg: 0,
          neckDeg: 180,
          headDeg: 180,
          thighDeg: -90,
          shinDeg: 0,
          segs: HANG_SEGS,
        }),
        [arrow(pt(108, 46), pt(94, 26), 'orange', pt(106, 32))],
        ['shoulder', 'hip'],
      ),
    ],
  }),

  fl_band_full: ex({
    id: 'fl_band_full',
    name: 'Band-Assisted Full Front Lever Hold',
    shortName: 'Band Full FL',
    category: 'sa_pull',
    isIsometric: true,
    equipment: ['bar', 'band'],
    defaultCue: 'Loop resistance band under hips/glutes so you master pure full-lever bodyline tension.',
    keyCue: '0° locked elbows, depress scapulae pushing bar straight down, glued legs in PPT hollow—zero band bounce.',
    progressionTrigger: 'All 4×12s clean horizontal holds → step down 1 band thickness (Green → Purple → Red)',
    defaultTempoOrHold: 'Strict Lock · 0° Bend',
    defaultIntensity: 'Med Band → Light Band',
    methodologyTag: 'Band-Assisted Full ROM',
    bandHint: 'Green (heavy) → Purple (med) → Red (light)',
    setupCues: ['Anchor loop band over bar straight down', 'Slip band snugly under sacrum/hips', 'Enter crisp full straight body line'],
    executionCues: ['Press straight arms down against bar tension', 'Lock quads, point toes, crush glutes flat (PPT)', 'Hold calm full horizontal silhouette'],
    formCues: ['Avoid sagging ribs or relying on hip sling bounce', 'Track hold strictly with level hips', 'Drop band thickness gradually across phases'],
    youtubeQuery: 'band assisted full front lever hold placement form',
    contraindications: ['elbows', 'shoulders'],
    altSwapIds: ["fl_half_lay", "fl_straddle"],
    props: {
      barY: 18,
      band: { anchor: { x: 82, y: 18 }, style: "waist" },
      annotations: [{ x: 116, y: 26, text: "0\u00b0 lock", color: "#38BDF8" }],
    },
    frames: [
      frame(
        'Set Line',
        poseFromWrist({
          wrist: pt(78, 18),
          foreDeg: 126,
          upperDeg: 128,
          torsoDeg: -16,
          neckDeg: 166,
          headDeg: 166,
          thighDeg: -14,
          shinDeg: -14,
          segs: HANG_SEGS,
        }),
        [arrow(pt(84, 34), pt(84, 42), 'amber')],
      ),
      frame(
        'Full Hold',
        poseFromWrist({
          wrist: pt(78, 18),
          foreDeg: 132,
          upperDeg: 135,
          torsoDeg: 0,
          neckDeg: 180,
          headDeg: 180,
          thighDeg: 0,
          shinDeg: 0,
          segs: HANG_SEGS,
        }),
        [arrow(pt(84, 42), pt(84, 30), 'cyan')],
        ['shoulder', 'hip', 'ankle'],
      ),
    ],
  }),

  pl_tuck_press: ex({
    id: 'pl_tuck_press',
    name: 'Low-Parallette Lean-to-Tuck Planche Press',
    shortName: 'Tuck PL Press',
    category: 'sa_push',
    isIsometric: false,
    equipment: ['parallettes'],
    defaultCue: 'Shift forward on straight locked arms until toes float seamlessly into tucked planche.',
    keyCue: 'Protract tall, keep 0° elbow lock, lean forward +8–12 cm until hips stack level to shoulders.',
    progressionTrigger: 'All 4×4 silent 2s tuck holds → slow 3s lower or advance toward Adv. Tuck press',
    defaultTempoOrHold: 'Tempo 2-2-3 · 0° Lock',
    defaultIntensity: 'RPE 8–8.5',
    methodologyTag: 'Sticking-Point Transfer',
    setupCues: ['Grip low parallettes firmly shoulder-width', 'Turn elbow pits forward locked 0°', 'Start on tiptoes behind handles'],
    executionCues: ['Lean shoulders past wrists until toes lighten', 'Float tucked knees straight upward to shoulder line', 'Pause 2s motionless, lower softly to tiptoes'],
    formCues: ['Zero jump takeoff or hip kick', 'Elbows remain rigidly straight', 'Dome upper back through every rep'],
    youtubeQuery: 'planche lean to tuck planche press parallettes tutorial',
    contraindications: ['wrists', 'elbows', 'shoulders'],
    altSwapIds: ["pl_tuck", "pl_planche_lean"],
    props: {
      parallettes: { leftX: 84 },
      comPlumb: true,
      annotations: [{ x: 116, y: 36, text: "2s hold", color: "#38BDF8" }],
    },
    frames: [
      frame(
        'Lean',
        poseFromWrist({
          wrist: pt(84, PARALLETTE_Y),
          foreDeg: -72,
          upperDeg: -70,
          torsoDeg: 152,
          neckDeg: -20,
          headDeg: -20,
          ankleTarget: pt(44, GROUND_Y),
          ankleBend: -1,
          segs: { torso: 29, upper: 16.5, fore: 16, thigh: 19.5, shin: 18.5 },
        }),
        [arrow(pt(46, 94), pt(68, 70), 'green', pt(46, 76))],
      ),
      frame(
        'Tuck Press',
        poseFromWrist({
          wrist: pt(84, PARALLETTE_Y),
          foreDeg: -66,
          upperDeg: -64,
          torsoDeg: 180,
          neckDeg: 0,
          headDeg: 0,
          thighDeg: 78,
          shinDeg: 170,
          segs: { torso: 29, upper: 16.5, fore: 16, thigh: 19.5, shin: 18.5 },
        }),
        [arrow(pt(96, 58), pt(110, 58), 'cyan')],
        ['shoulder', 'wrist', 'hip'],
      ),
    ],
  }),

  pl_zanetti_raise: ex({
    id: 'pl_zanetti_raise',
    name: 'Weighted Zanetti / Planche Raise',
    shortName: 'Zanetti Raise',
    category: 'sa_push',
    isIsometric: false,
    equipment: ['bench', 'dumbbell'],
    defaultCue: 'Sweep straight locked arms from behind bench straight up over chest mimicking planche torque.',
    keyCue: '0° locked elbows, slight external rotation, push scapulae tall toward ceiling at peak vertical hold.',
    progressionTrigger: 'All 3×8–10 clean @ 2s top hold zero elbow bend → add +1–2 kg per DB',
    defaultTempoOrHold: 'Tempo 3-2-1 · 0° Lock',
    defaultIntensity: 'RPE 8–8.5',
    methodologyTag: 'Weak-Link Tension',
    setupCues: ['Lie supine on flat bench, feet planted flat', 'Hold light DBs with straight locked arms overhead/wide', 'Keep ribs glued down against bench'],
    executionCues: ['Drive straight arms upward smoothly to vertical above shoulders', 'Reach tall into gentle protraction for 2s', 'Lower under strict 3s control to full stretch'],
    formCues: ['Zero elbow bending to cheat load', 'Never arch lower back off bench', 'Prioritize straight-arm deltoid/biceps-tendon tension'],
    youtubeQuery: 'zanetti press planche dumbbell raise straight arm form',
    contraindications: ['elbows', 'shoulders'],
    altSwapIds: ["pl_planche_lean", "scapula_pushup"],
    props: { bench: { x: 38, y: 76, w: 48, h: 26 }, dumbbell: true },
    frames: [
      frame(
        'Lower',
        poseFromHip({
          hip: pt(78, 76),
          torsoDeg: 180,
          neckDeg: 180,
          headDeg: 180,
          upperDeg: 170,
          foreDeg: 170,
          ankleTarget: pt(102, GROUND_Y),
          ankleBend: -1,
          segs: { torso: 29, upper: 16.5, fore: 15.5, thigh: 20, shin: 19, neck: 4.5, head: 5.5 },
        }),
        [arrow(pt(24, 72), pt(48, 46), 'cyan', pt(28, 52))],
      ),
      frame(
        'Raise',
        poseFromHip({
          hip: pt(78, 76),
          torsoDeg: 180,
          neckDeg: 180,
          headDeg: 180,
          upperDeg: -84,
          foreDeg: -86,
          ankleTarget: pt(102, GROUND_Y),
          ankleBend: -1,
          segs: { torso: 29, upper: 16.5, fore: 15.5, thigh: 20, shin: 19, neck: 4.5, head: 5.5 },
        }),
        [arrow(pt(54, 46), pt(26, 70), 'amber', pt(30, 50))],
        ['shoulder', 'elbow'],
      ),
    ],
  }),

  press_band_straddle_liftoff: ex({
    id: 'press_band_straddle_liftoff',
    name: 'Band-Assisted Straddle Press Liftoff',
    shortName: 'Band Press Lift',
    category: 'sa_skill',
    isIsometric: false,
    equipment: ['floor', 'wall', 'band'],
    defaultCue: 'Use band tension to learn pure hip-stack-over-wrist liftoff with zero jump.',
    keyCue: '0° locked elbows, stack pelvis over wrists BEFORE lifting wide toes; zero elbow soften.',
    progressionTrigger: 'All 4×4 quiet 2s liftoffs zero jump → drop 1 band thickness until unassisted box press',
    defaultTempoOrHold: 'Tempo 2-2-3 · 0° Lock',
    defaultIntensity: 'Med Band → Light Band',
    methodologyTag: 'Band-Assisted Full ROM',
    bandHint: 'Purple (med) → Red (light) anchored high/hip',
    setupCues: ['Anchor loop band overhead or around waist support', 'Hands flat 12–15 cm from wall, elbows locked 0°', 'Stand wide straddle on tiptoes'],
    executionCues: ['Shift shoulders gently forward until pelvis stacks above wrists', 'Peel straight straddled toes slowly off floor', 'Pause 2s hovering quietly before lowering under control'],
    formCues: ['Zero jump takeoff or knee bend', 'Elbows remain rigidly straight throughout', 'Keep gaze softly between thumbs'],
    neckSafetyCue: 'Mild inversion load; substitute seated straddle compression on cervical-safe days.',
    youtubeQuery: 'band assisted straddle press handstand liftoff tutorial',
    contraindications: ['wrists', 'shoulders', 'neck_c5c7'],
    cervicalSafeSwapId: 'lsit_parallettes',
    altSwapIds: ["press_wall_tiptoe_float", "press_box_straddle_press"],
    props: {
      wall: 'left',
      band: { anchor: { x: 30, y: 14 }, style: "waist" },
      comPlumb: true,
      annotations: [{ x: 116, y: 42, text: "Stack hips", color: "#38BDF8" }],
    },
    frames: [
      frame(
        'Load',
        poseFromWrist({
          wrist: pt(54, GROUND_Y),
          foreDeg: -92,
          upperDeg: -92,
          torsoDeg: 170,
          neckDeg: -20,
          headDeg: -20,
          ankleTarget: pt(48, GROUND_Y),
          ankleBend: -1,
          backHipOffset: pt(-2, -1),
          backAnkleTarget: pt(42, GROUND_Y),
          backAnkleBend: -1,
          segs: HS_SEGS,
        }),
        [arrow(pt(68, 94), pt(76, 70), 'green', pt(78, 84))],
      ),
      frame(
        'Liftoff',
        poseFromWrist({
          wrist: pt(54, GROUND_Y),
          foreDeg: -92,
          upperDeg: -92,
          torsoDeg: -116,
          neckDeg: 90,
          headDeg: 90,
          thighDeg: 32,
          shinDeg: 30,
          backHipOffset: pt(-3, -2),
          backThighDeg: 14,
          backShinDeg: 12,
          segs: HS_SEGS,
        }),
        [arrow(pt(76, 68), pt(74, 48), 'cyan')],
        ['hip', 'wrist'],
      ),
    ],
  }),

  sa_pulldown_straight_arm: ex({
    id: 'sa_pulldown_straight_arm',
    name: 'Heavy Straight-Arm Cable / Band Pulldown',
    shortName: 'SA Pulldown',
    category: 'sa_pull',
    isIsometric: false,
    equipment: ['band'],
    defaultCue: 'Drive straight locked arms from overhead stretch smoothly down into pockets squeezing lats.',
    keyCue: '0° elbow lock, depress scapulae fiercely at bottom, pause 1s glued to thighs—zero torso heave.',
    progressionTrigger: 'All 3×10 clean @ 1s thigh hold zero elbow bend → thicken band / +2.5 kg cable',
    defaultTempoOrHold: 'Tempo 3-1-1 · 0° Lock',
    defaultIntensity: 'RPE 8–9',
    methodologyTag: 'Weak-Link Tension',
    bandHint: 'Heavy cable or looped green/purple band overhead',
    setupCues: ['Stand hinged ~30° back from high anchor', 'Hands shoulder-width, locked elbows', 'Ribs tucked flat'],
    executionCues: ['Sweep straight arms downward in wide arc to hips', 'Pause 1s crushing lats backward and down', 'Return slowly 3s into active overhead stretch'],
    formCues: ['Never turn into triceps pushdown', 'Keep head neutral inline with spine', 'Avoid rocking hips on bottom pull'],
    youtubeQuery: 'heavy straight arm cable pulldown front lever carryover',
    altSwapIds: ["fl_raise_pull", "fl_tuck"],
    props: {
      band: { anchor: { x: 126, y: 18 }, style: "pull" },
      annotations: [{ x: 116, y: 76, text: "0\u00b0 lock", color: "#38BDF8" }],
    },
    frames: [
      frame(
        'Stretch',
        poseFromAnkle({
          ankle: pt(68, GROUND_Y),
          shinDeg: -86,
          thighDeg: -100,
          torsoDeg: -58,
          upperDeg: -14,
          foreDeg: -12,
          segs: { torso: 29, upper: 16.5, fore: 15.5, thigh: 20, shin: 19 },
        }),
        [arrow(pt(114, 34), pt(96, 68), 'cyan', pt(120, 56))],
      ),
      frame(
        'Finish',
        poseFromAnkle({
          ankle: pt(68, GROUND_Y),
          shinDeg: -86,
          thighDeg: -100,
          torsoDeg: -58,
          upperDeg: 92,
          foreDeg: 90,
          segs: { torso: 29, upper: 16.5, fore: 15.5, thigh: 20, shin: 19 },
        }),
        [arrow(pt(92, 68), pt(110, 38), 'amber', pt(116, 56))],
        ['shoulder'],
      ),
    ],
  }),

  hspu_parallette_box_pike: ex({
    id: 'hspu_parallette_box_pike',
    name: 'Parallette Deficit Box Pike Push-Up',
    shortName: 'Deficit Box Pike',
    category: 'ba_push',
    isIsometric: false,
    equipment: ['parallettes', 'box'],
    defaultCue: 'Feet elevated steeply on box, dip crown smoothly below parallettes for 1–2s dead-stop.',
    keyCue: 'Stack hips over handles, drive elbows forward at bottom, kill bounce with 1–2s dead-stop pause.',
    progressionTrigger: 'All 4×6 clean @ 2s dead-stop deep below rail → advance to Wall HSPU Negatives',
    defaultTempoOrHold: '1–2s Dead-Stop · 3-2-X',
    defaultIntensity: 'RPE 8–8.5',
    methodologyTag: 'Sticking-Point Transfer',
    setupCues: ['Low parallettes set shoulder-width in front of box', 'Plant toes high on box edge with straight legs', 'Stack hips tall over neutral wrists'],
    executionCues: ['Lower smoothly bending elbows back 45° until crown dips past handle level', 'Hold 1–2s dead-stop killing all stretch-reflex bounce', 'Drive elbows forward and press straight back to tall lockout'],
    formCues: ['Keep wrists strictly neutral stacked over forearms', 'Avoid flaring elbows or arching lower back', 'Control every lowering phase over 3s'],
    neckSafetyCue: 'Keep neutral neck looking back at box; never drop past active shoulder depth.',
    youtubeQuery: 'parallette deficit elevated box pike push up form',
    contraindications: ['wrists', 'shoulders', 'neck_c5c7'],
    cervicalSafeSwapId: 'db_overhead_press',
    altSwapIds: ["hspu_pike_elevated", "hspu_wall_eccentric"],
    props: { parallettes: { leftX: 94 }, box: { x: 28, y: 74, w: 30, h: 28 } },
    frames: [
      frame(
        'Top',
        poseFromWrist({
          wrist: pt(94, PARALLETTE_Y),
          foreDeg: -94,
          upperDeg: -96,
          torsoDeg: -138,
          neckDeg: 95,
          headDeg: 95,
          ankleTarget: pt(52, 74),
          ankleBend: -1,
          segs: { torso: 29, upper: 16.5, fore: 15.8, thigh: 20, shin: 19.5 },
        }),
        [arrow(pt(96, 62), pt(106, 82), 'amber')],
      ),
      frame(
        'Dead-Stop',
        poseFromShoulderIKWrist(pt(100, 79), pt(94, PARALLETTE_Y), 1, -130, 0, 0, {
          neckDeg: 68,
          headDeg: 86,
          ankleTarget: pt(52, 74),
          ankleBend: -1,
          segs: { torso: 28.08, upper: 16.08, fore: 15.5, thigh: 20, shin: 19.5 },
        }),
        [arrow(pt(106, 80), pt(96, 60), 'green')],
        ['shoulder', 'head'],
      ),
    ],
  }),

  // =========================================================================
  // 14. RINGS, CORE, TRANSFERS & PREHAB EXPANSION (12 entries -> 112 total)
  // =========================================================================
  ring_support_rto: ex({
    id: 'ring_support_rto',
    name: 'Ring Support Hold (RTO)',
    shortName: 'RTO Support',
    category: 'sa_skill',
    isIsometric: true,
    equipment: ['rings'],
    defaultCue: 'Press rings tall from depressed shoulders and turn palms forward (RTO) with 0° elbows.',
    keyCue: '0° locked elbows, depress scapulae fiercely away from ears, turn rings out 45–90° (RTO).',
    progressionTrigger: 'All 4×30s calm RTO holds zero wobble → advance to Ring Dip',
    defaultTempoOrHold: 'Strict Lock · RTO 45°+',
    defaultIntensity: '65% Max Hold',
    methodologyTag: 'Static Specificity',
    setupCues: ['Set rings hip-high hanging straight vertical', 'Press firmly onto handles, thumbs wrapped', 'Body hollow straight beneath straps'],
    executionCues: ['Depress shoulder blades completely down', 'Externally rotate hands outward facing forward', 'Hold quiet rock-solid balance'],
    formCues: ['Zero elbow soften or shrugging', 'Keep rings pinned tightly beside hips', 'Breathe calmly through braced core'],
    youtubeQuery: 'gymnastic rings support hold RTO turned out form',
    altSwapIds: ['bar_hang_hollow', 'pl_planche_lean'],
    props: {
      rings: { anchorY: 12, strapX: 78 },
      annotations: [{ x: 118, y: 38, text: 'RTO 45°', color: '#38BDF8' }],
    },
    frames: [
      frame(
        'Neutral',
        poseFromWrist({
          wrist: pt(78, 56),
          foreDeg: -90,
          upperDeg: -90,
          torsoDeg: 90,
          neckDeg: -90,
          headDeg: -90,
          thighDeg: 70,
          shinDeg: 148,
          segs: HANG_SEGS,
        }),
        [arrow(pt(92, 54), pt(106, 54), 'cyan')],
        ['shoulder', 'elbow', 'wrist'],
      ),
      frame(
        'RTO Hold',
        poseFromWrist({
          wrist: pt(78, 56),
          foreDeg: -86,
          upperDeg: -86,
          torsoDeg: 86,
          neckDeg: -90,
          headDeg: -90,
          thighDeg: 66,
          shinDeg: 146,
          segs: HANG_SEGS,
        }),
        [arrow(pt(78, 30), pt(78, 42), 'green')],
        ['shoulder', 'wrist'],
      ),
    ],
  }),

  ring_dip: ex({
    id: 'ring_dip',
    name: 'Gymnastic Ring Dip (RTO Top)',
    shortName: 'Ring Dip',
    category: 'ba_push',
    isIsometric: false,
    equipment: ['rings'],
    defaultCue: 'Control straight down hugging rings tightly against chest, finish tall with RTO lockout.',
    keyCue: 'Depressed shoulders, elbows tucked close to ribs, pause 1s turned-out (RTO) at top.',
    progressionTrigger: 'All 4×8 crisp deep RTO dips → add +5–10 kg belt or advance to Weighted Dip',
    defaultTempoOrHold: 'Tempo 3-1-X · RTO',
    defaultIntensity: 'RPE 8–8.5',
    methodologyTag: 'Weak-Link Tension',
    setupCues: ['Establish calm RTO ring support', 'Tuck feet smoothly behind hips', 'Slight athletic forward lean'],
    executionCues: ['Descend 3s hugging rings snugly near ribcage', 'Stop cleanly when biceps meet rings', 'Press powerfully up twisting smoothly back to RTO'],
    formCues: ['Do not let shoulders roll forward at bottom', 'No swinging straps', 'Pause every rep locked tall'],
    youtubeQuery: 'strict gymnastic ring dips RTO lockout form',
    altSwapIds: ['w_dip', 'mu_straight_bar_dip'],
    props: {
      rings: { anchorY: 12, strapX: 78 },
      annotations: [{ x: 118, y: 36, text: 'RTO top', color: '#F97316' }],
    },
    frames: [
      frame(
        'RTO Top',
        poseFromWrist({
          wrist: pt(78, 56),
          foreDeg: -88,
          upperDeg: -88,
          torsoDeg: 86,
          neckDeg: -92,
          headDeg: -92,
          thighDeg: 66,
          shinDeg: 148,
          segs: HANG_SEGS,
        }),
        [arrow(pt(96, 32), pt(96, 54), 'amber')],
        ['shoulder', 'wrist'],
      ),
      frame(
        'Deep Dip',
        poseFromShoulderIKWrist(pt(84, 54), pt(78, 56), -1, 118, 42, 158, {
          neckDeg: -60,
          headDeg: -60,
          segs: HANG_SEGS,
        }),
        [arrow(pt(98, 54), pt(98, 28), 'orange')],
        ['shoulder', 'elbow'],
      ),
    ],
  }),

  ring_pushup_rto: ex({
    id: 'ring_pushup_rto',
    name: 'Ring Push-Up (RTO Protracted Top)',
    shortName: 'RTO Ring PU',
    category: 'ba_push',
    isIsometric: false,
    equipment: ['rings'],
    defaultCue: 'Deep chest stretch between low rings, finish protracted tall with palms turned forward.',
    keyCue: 'Rigid PPT plank, lower chest past rings, press tall into 2s RTO + rounded protraction dome.',
    progressionTrigger: 'All 3×12 crisp RTO reps → elevate feet onto box or add dip vest',
    defaultTempoOrHold: '2s RTO Top · 3-1-X',
    defaultIntensity: 'RPE 8–8.5',
    methodologyTag: 'Weak-Link Tension',
    setupCues: ['Set rings 20–30 cm above floor', 'Lock rigid straight plank line', 'Keep thumbs wrapped securely'],
    executionCues: ['Lower smoothly dipping chest deep between rings', 'Press inward and up keeping rings close', 'Turn palms forward (RTO) dome-protracting upper back 2s'],
    formCues: ['Zero hip sag through core', 'Elbows track 45° close to sides', 'Control instability calmly'],
    youtubeQuery: 'ring push up RTO protraction strict form',
    altSwapIds: ['w_decline_pushup', 'pseudo_planche_pushup'],
    props: {
      rings: { anchorY: 22, strapX: 96 },
      annotations: [{ x: 118, y: 74, text: 'RTO + dome', color: '#F97316' }],
    },
    frames: [
      frame(
        'Bottom',
        poseFromShoulderIKWrist(pt(98, 86), pt(96, 84), 1, 172, 0, 0, {
          neckDeg: -10,
          headDeg: -10,
          ankleTarget: pt(38, GROUND_Y),
          ankleBend: 1,
          segs: { torso: 29, upper: 16.5, fore: 15.8, thigh: 20, shin: 19 },
        }),
        [arrow(pt(108, 84), pt(108, 56), 'orange')],
        ['shoulder', 'elbow'],
      ),
      frame(
        'RTO Top',
        poseFromWrist({
          wrist: pt(96, 84),
          foreDeg: -88,
          upperDeg: -88,
          torsoDeg: 162,
          neckDeg: -14,
          headDeg: -14,
          ankleTarget: pt(38, GROUND_Y),
          ankleBend: 1,
          segs: { torso: 29, upper: 16.5, fore: 15.8, thigh: 20, shin: 19 },
        }),
        [arrow(pt(96, 52), pt(96, 76), 'amber')],
        ['shoulder', 'wrist'],
      ),
    ],
  }),

  ring_pelican_neg: ex({
    id: 'ring_pelican_neg',
    name: 'Ring Pelican Curl Negative',
    shortName: 'Pelican Neg',
    category: 'sa_pull',
    isIsometric: false,
    equipment: ['rings'],
    defaultCue: 'Lower slowly behind supinated rings extending elbows to 0° for elite straight-arm biceps prep.',
    keyCue: 'Supinated palms facing forward, hollow PPT body, fight 4–5s slow lower into safe shoulder stretch.',
    progressionTrigger: 'All 3×4 clean @ 5s lowers pain-free elbows → step feet flatter / progress deeper angle',
    defaultTempoOrHold: 'Tempo 5-0-X (Neg)',
    defaultIntensity: 'RPE 8 · Tendon Safe',
    methodologyTag: 'Prehab / Tendon',
    setupCues: ['Set rings chest-high, stand angled forward', 'Grip rings firmly palms-up (supinated)', 'Keep elbows tucked straight back'],
    executionCues: ['Lean body forward allowing hips straight', 'Slowly straighten elbows behind torso over 4–5s', 'Step back cleanly or bend out at safe tension depth'],
    formCues: ['Stop immediately at sharp elbow ache', 'No sudden drop into bottom stretch', 'Build tendon capacity gradually over weeks'],
    youtubeQuery: 'pelican curl negative rings biceps tendon progression',
    altSwapIds: ['bl_german_hang', 'bl_skin_the_cat'],
    props: {
      rings: { anchorY: 16, strapX: 64 },
      annotations: [{ x: 112, y: 48, text: '5s slow neg', color: '#38BDF8' }],
    },
    frames: [
      frame(
        'Top Lean',
        poseFromShoulderIKWrist(pt(74, 58), pt(64, 62), -1, 16, 0, 0, {
          neckDeg: -164,
          headDeg: -164,
          ankleTarget: pt(124, GROUND_Y),
          ankleBend: -1,
          segs: { torso: 29, upper: 16.5, fore: 15.8, thigh: 20, shin: 19 },
        }),
        [arrow(pt(72, 62), pt(88, 74), 'amber')],
        ['elbow', 'shoulder'],
      ),
      frame(
        'Extend',
        poseFromWrist({
          wrist: pt(64, 62),
          foreDeg: 38,
          upperDeg: 34,
          torsoDeg: 28,
          neckDeg: -154,
          headDeg: -154,
          ankleTarget: pt(126, GROUND_Y),
          ankleBend: -1,
          segs: { torso: 29, upper: 16.5, fore: 15.8, thigh: 20, shin: 19 },
        }),
        [arrow(pt(90, 74), pt(74, 58), 'cyan')],
        ['elbow', 'shoulder'],
      ),
    ],
  }),

  scapula_pushup: ex({
    id: 'scapula_pushup',
    name: 'Scapula Push-Up (Serratus Protraction)',
    shortName: 'Scap Push-Up',
    category: 'prehab',
    isIsometric: false,
    equipment: ['floor'],
    defaultCue: 'Keep 0° elbows locked solid while gliding shoulder blades fully retracted ↔ domed apart.',
    keyCue: '0° straight locked elbows, PPT hollow hips, pause 2s at peak upper-back protraction dome.',
    progressionTrigger: 'All 3×12 clean @ 2s protraction dome → elevate feet or add light plate',
    defaultTempoOrHold: 'Tempo 2-2-2 · 0° Lock',
    defaultIntensity: 'RPE 6.5–7 · Primer',
    methodologyTag: 'Deload / Primer',
    setupCues: ['High plank hands stacked directly below shoulders', 'Lock elbows straight, elbow pits forward', 'Brace glutes and abs flat'],
    executionCues: ['Let chest sink softly squeezing blades together', 'Push floor away rounding upper back tall 2s', 'Repeat strictly via scapulae'],
    formCues: ['Zero elbow bending', 'No lower-back sagging or head bobbing', 'Core stays frozen horizontal'],
    youtubeQuery: 'scapula push up serratus anterior protraction planche prep',
    altSwapIds: ['wu_scap_shrugs', 'pl_planche_lean'],
    frames: [
      frame(
        'Retract',
        poseFromWrist({
          wrist: pt(98, GROUND_Y),
          foreDeg: -90,
          upperDeg: -90,
          torsoDeg: 156,
          neckDeg: -22,
          headDeg: -22,
          ankleTarget: pt(38, GROUND_Y),
          ankleBend: 1,
          segs: { torso: 29, upper: 16.5, fore: 15.8, thigh: 20, shin: 19 },
        }),
        [arrow(pt(94, 62), pt(94, 48), 'purple')],
        ['shoulder'],
      ),
      frame(
        'Protract',
        poseFromWrist({
          wrist: pt(98, GROUND_Y),
          foreDeg: -82,
          upperDeg: -82,
          torsoDeg: 152,
          neckDeg: -20,
          headDeg: -20,
          ankleTarget: pt(42, GROUND_Y),
          ankleBend: 1,
          segs: { torso: 29, upper: 16.5, fore: 15.8, thigh: 20, shin: 19 },
        }),
        [arrow(pt(102, 50), pt(102, 64), 'green')],
        ['shoulder', 'wrist'],
      ),
    ],
  }),

  lsit_parallettes: ex({
    id: 'lsit_parallettes',
    name: 'Parallettes L-Sit Hold',
    shortName: 'L-Sit Hold',
    category: 'core',
    isIsometric: true,
    equipment: ['parallettes'],
    defaultCue: 'Depress shoulders tall into handles, lock knees straight, and compress legs horizontal.',
    keyCue: '0° locked elbows, depress scapulae fiercely away from ears, lift heels above parallel.',
    progressionTrigger: 'All 4×20s clean straight-leg holds → progress hips behind hands toward V-sit',
    defaultTempoOrHold: 'Strict Lock · 0° Knee',
    defaultIntensity: '65% Max Hold',
    methodologyTag: 'Static Specificity',
    setupCues: ['Grip low parallettes firmly shoulder-width', 'Push hands straight down locking elbows', 'Squeeze legs dead straight together'],
    executionCues: ['Depress shoulder blades lifting hips clear of floor', 'Extend thighs strictly horizontal at 90°', 'Hold calm nasal breaths against quad fire'],
    formCues: ['Avoid hunching shoulders into ears', 'Keep knees 0° locked and toes pointed', 'Regress to tuck L if back rounds heavily'],
    youtubeQuery: 'parallettes L sit progression form compression cues',
    altSwapIds: ['press_seated_compression', 'mob_pike_compression'],
    props: {
      parallettes: { leftX: 66 },
      annotations: [{ x: 112, y: 66, text: '90° L-line', color: '#38BDF8' }],
    },
    frames: [
      frame(
        'Tuck L',
        poseFromWrist({
          wrist: pt(66, PARALLETTE_Y),
          foreDeg: -90,
          upperDeg: -90,
          torsoDeg: 94,
          neckDeg: -90,
          headDeg: -90,
          thighDeg: -24,
          shinDeg: 64,
          segs: HS_SEGS,
        }),
        [arrow(pt(96, 86), pt(120, 82), 'green')],
        ['shoulder', 'hip'],
      ),
      frame(
        'Full L-Sit',
        poseFromWrist({
          wrist: pt(66, PARALLETTE_Y),
          foreDeg: -90,
          upperDeg: -90,
          torsoDeg: 94,
          neckDeg: -90,
          headDeg: -90,
          thighDeg: -8,
          shinDeg: -8,
          segs: HS_SEGS,
        }),
        [arrow(pt(66, 72), pt(66, 58), 'cyan')],
        ['shoulder', 'hip', 'ankle'],
      ),
    ],
  }),

  hollow_body_rock: ex({
    id: 'hollow_body_rock',
    name: 'Hollow Body Hold / Rock',
    shortName: 'Hollow Rock',
    category: 'core',
    isIsometric: true,
    equipment: ['floor'],
    defaultCue: 'Glue lower back completely flat to floor while extending straight arms and pointed toes.',
    keyCue: 'Crush lower back flush into floor (zero gap!), PPT ribs down, gentle tight rock or rigid hold.',
    progressionTrigger: 'All 4×35s arms-overhead rigid holds zero lumbar gap → advance to Dragon Flag Neg',
    defaultTempoOrHold: 'Zero Gap · PPT Lock',
    defaultIntensity: '65–70% Max Hold',
    methodologyTag: 'Static Specificity',
    setupCues: ['Lie supine on mat, knees tucked to chest', 'Press lumbar spine hard into floor', 'Lift shoulder blades slightly clear'],
    executionCues: ['Extend straight legs and overhead arms low', 'Stop extension right before lower back arches', 'Hold steady or rock smoothly heel-to-shoulder'],
    formCues: ['Zero arching gap under lower back', 'Chin gently tucked keeping neck long', 'Point toes and squeeze inner thighs'],
    youtubeQuery: 'hollow body hold rock gymnastics core PPT form',
    altSwapIds: ['bar_hang_hollow', 'lsit_parallettes'],
    props: {
      annotations: [{ x: 80, y: 74, text: 'PPT flat', color: '#38BDF8' }],
    },
    frames: [
      frame(
        'Tuck Set',
        poseFromHip({
          hip: pt(76, 100),
          torsoDeg: -162,
          neckDeg: -146,
          headDeg: -146,
          upperDeg: -8,
          foreDeg: -4,
          thighDeg: -52,
          shinDeg: 26,
          segs: { torso: 28.5, upper: 16.5, fore: 15.5, thigh: 19.5, shin: 18.5, neck: 4.5, head: 5.5 },
        }),
        [arrow(pt(96, 86), pt(124, 92), 'green')],
        ['hip'],
      ),
      frame(
        'Full Hollow',
        poseFromHip({
          hip: pt(76, 100),
          torsoDeg: -164,
          neckDeg: -148,
          headDeg: -148,
          upperDeg: -162,
          foreDeg: -162,
          thighDeg: -18,
          shinDeg: -16,
          segs: { torso: 28.5, upper: 16.5, fore: 15.5, thigh: 19.5, shin: 18.5, neck: 4.5, head: 5.5 },
        }),
        [arrow(pt(42, 82), pt(118, 82), 'cyan', pt(80, 92), true)],
        ['hip', 'shoulder'],
      ),
    ],
  }),

  dragon_flag_neg: ex({
    id: 'dragon_flag_neg',
    name: 'Dragon Flag Negative',
    shortName: 'Dragon Flag Neg',
    category: 'core',
    isIsometric: false,
    equipment: ['bench'],
    defaultCue: 'Anchor hands behind head on bench, freeze body arrow-straight, lower 5s pivoting on upper back.',
    keyCue: 'Straight steel line shoulder-to-toe (zero hip pike!); keep weight strictly on upper thoracic, never neck.',
    progressionTrigger: 'All 4×4 clean @ 5s full lowers zero pike → progress to strict full reps',
    defaultTempoOrHold: 'Tempo 5-0-X (Neg)',
    defaultIntensity: 'RPE 8.5',
    methodologyTag: 'Sticking-Point Transfer',
    setupCues: ['Grip bench firmly behind ears/head', 'Kick body straight up vertically balancing on upper back', 'Squeeze glutes and quads into PPT hollow'],
    executionCues: ['Lower straight steel plank over 5s toward bench', 'Stop just shy of touching lower back/heels', 'Tuck knees cleanly back up to vertical reset'],
    formCues: ['Zero hip pike or lumbar break', 'Keep weight strictly off cervical spine', 'Control bottom hover cleanly'],
    neckSafetyCue: 'Weight rests strictly on upper traps/scapulae—never compress cervical spine.',
    youtubeQuery: 'dragon flag negative strict straight body bench tutorial',
    contraindications: ['lower_back', 'shoulders', 'neck_c5c7'],
    cervicalSafeSwapId: 'hollow_body_rock',
    altSwapIds: ['hollow_body_rock', 'fl_adv_tuck'],
    props: {
      bench: { x: 26, y: 78, w: 66, h: 24 },
      annotations: [{ x: 118, y: 58, text: '5s lower', color: '#EAB308' }],
    },
    frames: [
      frame(
        'Stack',
        poseFromShoulderIKWrist(pt(56, 76), pt(34, 78), 1, -76, -86, -88, {
          neckDeg: 176,
          headDeg: 176,
          segs: { torso: 28.5, upper: 16.08, fore: 15.5, thigh: 19.5, shin: 18.5, neck: 4.5, head: 5.5 },
        }),
        [arrow(pt(80, 26), pt(116, 62), 'amber', pt(110, 34))],
        ['hip', 'shoulder'],
      ),
      frame(
        'Lower',
        poseFromShoulderIKWrist(pt(56, 76), pt(34, 78), 1, -18, -16, -14, {
          neckDeg: 176,
          headDeg: 176,
          segs: { torso: 28.5, upper: 16.08, fore: 15.5, thigh: 19.5, shin: 18.5, neck: 4.5, head: 5.5 },
        }),
        [arrow(pt(118, 62), pt(118, 72), 'cyan')],
        ['hip', 'ankle'],
      ),
    ],
  }),

  pl_tuck_pushup: ex({
    id: 'pl_tuck_pushup',
    name: 'Tuck Planche Push-Up',
    shortName: 'Tuck PL PU',
    category: 'ba_push',
    isIsometric: false,
    equipment: ['parallettes'],
    defaultCue: 'Hold compact tuck flat over handles, dip chest forward between bars, press back to dome.',
    keyCue: 'Keep knees tucked high and lean forward throughout; press straight to 0° protracted top dome.',
    progressionTrigger: 'All 4×5 clean @ 2s top dome pause → advance toward Adv. Tuck Planche PU',
    defaultTempoOrHold: 'Tempo 3-1-X · Dome',
    defaultIntensity: 'RPE 8.5',
    methodologyTag: 'Sticking-Point Transfer',
    setupCues: ['Grip parallettes firmly shoulder-width', 'Enter rock-solid 0° Tuck Planche', 'Keep hips level with shoulders'],
    executionCues: ['Bend elbows backward lowering chest straight down', 'Hold 1s clear of handles keeping knees high', 'Drive back up into rounded protraction dome'],
    formCues: ['Never let toes touch floor between reps', 'Keep forward lean steady bottom-to-top', 'Controlled lowering speed'],
    youtubeQuery: 'tuck planche push up parallettes strict form',
    contraindications: ['wrists', 'elbows', 'shoulders'],
    altSwapIds: ['pseudo_planche_pushup', 'pl_tuck_press'],
    props: {
      parallettes: { leftX: 84 },
      comPlumb: true,
      annotations: [{ x: 118, y: 44, text: 'Dome top', color: '#F97316' }],
    },
    frames: [
      frame(
        'Top',
        poseFromWrist({
          wrist: pt(84, PARALLETTE_Y),
          foreDeg: -70,
          upperDeg: -68,
          torsoDeg: 180,
          neckDeg: 0,
          headDeg: 0,
          thighDeg: 70,
          shinDeg: 170,
          segs: { torso: 29, upper: 16.5, fore: 16, thigh: 19.5, shin: 18.5 },
        }),
        [arrow(pt(96, 62), pt(96, 78), 'amber')],
        ['shoulder', 'wrist'],
      ),
      frame(
        'Bottom',
        poseFromShoulderIKWrist(pt(96, 76), pt(84, PARALLETTE_Y), 1, 180, 74, 174, {
          neckDeg: 0,
          headDeg: 0,
          segs: { torso: 29, upper: 16.5, fore: 16, thigh: 19.5, shin: 18.5 },
        }),
        [arrow(pt(96, 78), pt(96, 58), 'orange')],
        ['elbow', 'shoulder'],
      ),
    ],
  }),

  hspu_banded: ex({
    id: 'hspu_banded',
    name: 'Band-Assisted Wall HSPU',
    shortName: 'Banded HSPU',
    category: 'ba_push',
    isIsometric: false,
    equipment: ['floor', 'wall', 'band'],
    defaultCue: 'Full nose-to-floor tripod HSPU ROM with high resistance band taking sticking-point slack.',
    keyCue: 'Hollow PPT ribs tucked, drive elbows forward past sticking point—drop 1 band thickness per phase.',
    progressionTrigger: 'All 4×6 clean @ Light Red band → advance to unassisted Wall HSPU Full ROM',
    defaultTempoOrHold: 'Tempo 3-1-X · Full ROM',
    defaultIntensity: 'Med → Light Band',
    methodologyTag: 'Band-Assisted Full ROM',
    bandHint: 'Green (heavy) → Purple (med) → Red (light) high anchor',
    setupCues: ['Loop band cleanly from overhead anchor around waist', 'Kick chest-to-wall with hands 15–20 cm out', 'Establish tripod gaze ahead'],
    executionCues: ['Lower 3s smoothly until crown kisses target softly', 'Pause briefly killing bounce', 'Drive smoothly up to locked overhead ears'],
    formCues: ['Keep elbows 45° tucked inside wrists', 'Avoid snapping band off bottom', 'Maintain hollow line throughout'],
    neckSafetyCue: 'Mild inverted axial load—swap to DB OHP on cervical-safe days.',
    youtubeQuery: 'band assisted wall handstand push up setup form',
    contraindications: ['wrists', 'shoulders', 'neck_c5c7'],
    cervicalSafeSwapId: 'db_overhead_press',
    altSwapIds: ['hspu_wall_partial', 'hspu_wall_eccentric'],
    props: {
      wall: 'left',
      band: { anchor: pt(30, 12), style: 'waist' },
      annotations: [{ x: 112, y: 24, text: 'Full ROM', color: '#F97316' }],
    },
    frames: [
      frame('Top', hsWallStacked(50), [arrow(pt(66, 44), pt(66, 80), 'amber')], ['shoulder', 'hip']),
      frame(
        'Bottom',
        poseFromShoulderIKWrist(pt(58, 84), pt(48, GROUND_Y), 1, -106, -106, -110, {
          neckDeg: 86,
          headDeg: 90,
          segs: HS_SEGS,
        }),
        [arrow(pt(66, 84), pt(60, 50), 'green')],
        ['shoulder', 'elbow'],
      ),
    ],
  }),

  thoracic_extension_bench: ex({
    id: 'thoracic_extension_bench',
    name: 'Bench Thoracic Extension Opener',
    shortName: 'T-Spine Bench',
    category: 'mobility',
    isIsometric: true,
    equipment: ['bench'],
    defaultCue: 'Rest elbows on bench edge, keep ribs knitted softly, melt mid-back open overhead.',
    keyCue: 'Open upper thoracic spine (not lower back arch!); exhale 6s dropping sternum smoothly toward mat.',
    progressionTrigger: '3×45s calm deep breaths → improves stacked handstand & press shoulder flexion',
    defaultTempoOrHold: '45s Active Open',
    defaultIntensity: '5–6/10 Stretch',
    methodologyTag: 'Prehab / Tendon',
    setupCues: ['Kneel back from flat bench with elbows resting on top edge', 'Keep palms together or holding light dowel', 'Tuck tailbone gently PPT'],
    executionCues: ['Shift hips smoothly back toward heels', 'Let chest melt downward opening armpits', 'Hold slow 4s inhale / 6s exhale breaths'],
    formCues: ['Avoid cranking lower back into arch', 'Zero pinching at front of shoulder', 'Relax jaw and neck'],
    youtubeQuery: 'bench thoracic extension elbow stretch overhead handstand mobility',
    altSwapIds: ['ph_lat_stretch', 'hs_wall_chest'],
    props: {
      bench: { x: 84, y: 74, w: 38, h: 28 },
      annotations: [{ x: 112, y: 54, text: 'Open T-spine', color: '#A855F7' }],
    },
    frames: [
      frame(
        'Setup',
        poseFromHip({
          hip: pt(62, 82),
          torsoDeg: -70,
          wristTarget: pt(100, 74),
          wristBend: 1,
          thighDeg: 90,
          shinDeg: 180,
          segs: { torso: 29, upper: 17, fore: 16.5, thigh: 20, shin: 19 },
        }),
        [arrow(pt(74, 62), pt(74, 80), 'purple')],
        ['shoulder'],
      ),
      frame(
        'Open',
        poseFromHip({
          hip: pt(58, 84),
          torsoDeg: -22,
          wristTarget: pt(108, 74),
          wristBend: -1,
          thighDeg: 120,
          shinDeg: 178,
          segs: { torso: 29, upper: 17, fore: 16.5, thigh: 19.5, shin: 18.5 },
        }),
        [arrow(pt(76, 84), pt(76, 94), 'emerald')],
        ['shoulder', 'neck'],
      ),
    ],
  }),

  jefferson_curl: ex({
    id: 'jefferson_curl',
    name: 'Light Jefferson Curl (Segmental Pike)',
    shortName: 'Jefferson Curl',
    category: 'mobility',
    isIsometric: false,
    equipment: ['box', 'dumbbell'],
    defaultCue: 'Stand tall atop box, peel spine down one vertebra at a time with ultra-light load.',
    keyCue: '0° locked knees, tuck chin first, curl slowly 4s down past toes—ultra-light 5–10% BW only.',
    progressionTrigger: '3×5 slow segmental reps wrists past toes → boosts floor pike/press compression',
    defaultTempoOrHold: 'Tempo 4-2-4',
    defaultIntensity: 'Light · 5–10% BW',
    methodologyTag: 'Prehab / Tendon',
    setupCues: ['Stand tall atop low box, feet hip-width', 'Hold ultra-light dumbbell/kettlebell straight down', 'Lock quads and knees at 0°'],
    executionCues: ['Tuck chin first, round upper-then-mid-then-lower spine over 4s', 'Pause 2s relaxed past toes breathing slow', 'Peel back up reverse-order finishing tall'],
    formCues: ['Never bend knees during descent', 'Use ultra-light load only (5–10% BW)', 'Stop short of sharp nerve pull'],
    neckSafetyCue: 'Zero heavy loading; tuck chin gently smoothly without forcing bottom depth.',
    youtubeQuery: 'light jefferson curl segmental spine hamstring mobility tutorial',
    contraindications: ['lower_back', 'hamstrings', 'neck_c5c7'],
    cervicalSafeSwapId: 'mob_pike_compression',
    altSwapIds: ['mob_pike_compression', 'mob_pancake_stretch'],
    props: {
      box: { x: 60, y: 84, w: 36, h: 18 },
      dumbbell: true,
      annotations: [{ x: 118, y: 58, text: '0° knees', color: '#A855F7' }],
    },
    frames: [
      frame(
        'Tall',
        poseFromAnkle({
          ankle: pt(76, 84),
          shinDeg: -90,
          thighDeg: -90,
          torsoDeg: -90,
          upperDeg: 86,
          foreDeg: 88,
          segs: { torso: 28.08, upper: 16.08, fore: 15.2, thigh: 19.2, shin: 18.2, neck: 4.2, head: 5.2 },
        }),
        [arrow(pt(96, 36), pt(106, 78), 'purple', pt(114, 52))],
        ['hip', 'neck'],
      ),
      frame(
        'Fold',
        poseFromAnkle({
          ankle: pt(76, 84),
          shinDeg: -90,
          thighDeg: -90,
          torsoDeg: 28,
          neckDeg: 68,
          headDeg: 78,
          upperDeg: 88,
          foreDeg: 88,
          segs: { torso: 28.08, upper: 16.08, fore: 15.2, thigh: 19.2, shin: 18.2, neck: 4.2, head: 5.2 },
        }),
        [arrow(pt(102, 86), pt(102, 98), 'emerald')],
        ['hip', 'wrist'],
      ),
    ],
  }),

  press_tuck_press: ex({
    id: 'press_tuck_press',
    name: 'Wall / Floor Tuck Press-to-HS',
    shortName: 'Tuck Press HS',
    category: 'sa_skill',
    skillId: 'press_hs',
    rung: 2,
    isIsometric: false,
    equipment: ['floor', 'wall'],
    defaultCue: 'Keep knees glued tight and push tall until hips float over wrists.',
    keyCue: '0° locked elbows, knees glued together, roll shoulders ahead of wrists until hips stack before unfolding.',
    progressionTrigger: '5×3 quiet tuck floats @ 0° arms → advance to Box-Elevated Pike Press',
    defaultTempoOrHold: 'Tempo 3-1-3',
    defaultIntensity: 'RPE 8',
    methodologyTag: 'Closed-Leg Press Bridge',
    setupCues: ['Hands flat shoulder-width ~15–20 cm off wall', 'Feet close together on toes, knees tucked', 'Protract and elevate shoulders with locked elbows'],
    executionCues: ['Shift weight smoothly forward over fingertips', 'Peel toes lightly keeping knees glued to chest', 'Stack hips above shoulders then extend cleanly'],
    formCues: ['Zero elbow bend during initiation', 'No jumping or knee splay', 'Silent controlled touch on lowering'],
    neckSafetyCue: 'Look calmly between wrists; swap to Active Seated Pike Compression in cervical-safe mode.',
    youtubeQuery: 'tuck press to handstand progression closed leg tutorial',
    contraindications: ['wrists', 'shoulders', 'neck_c5c7'],
    cervicalSafeSwapId: 'mob_pike_compression',
    altSwapIds: ['press_wall_tiptoe_float', 'press_box_pike_press'],
    props: {
      wall: 'right',
      comPlumb: true,
    },
    frames: [
      frame(
        'Tuck Start',
        poseFromWrist({
          wrist: pt(92, GROUND_Y),
          foreDeg: -92,
          upperDeg: -90,
          torsoDeg: -132,
          neckDeg: 90,
          headDeg: 90,
          ankleTarget: pt(60, GROUND_Y),
          ankleBend: -1,
          segs: HS_SEGS,
        }),
        [arrow(pt(64, 80), pt(78, 36), 'green', pt(58, 52))],
      ),
      frame(
        'Stacked Tuck',
        poseFromWrist({
          wrist: pt(92, GROUND_Y),
          foreDeg: -92,
          upperDeg: -92,
          torsoDeg: -92,
          neckDeg: 90,
          headDeg: 90,
          thighDeg: 28,
          shinDeg: 145,
          segs: HS_SEGS,
        }),
        [arrow(pt(80, 38), pt(84, 18), 'cyan')],
        ['hip', 'wrist'],
      ),
    ],
  }),

  press_box_pike_press: ex({
    id: 'press_box_pike_press',
    name: 'Box-Elevated Pike Press HS',
    shortName: 'Box Pike Press',
    category: 'sa_skill',
    skillId: 'press_hs',
    rung: 3,
    isIsometric: false,
    equipment: ['floor', 'box'],
    defaultCue: 'Feet glued in closed pike atop box; lean forward until hips stack and float.',
    keyCue: '0° locked elbows and knees, thighs pulled tight to ribs, peel closed toes straight overhead with zero hop.',
    progressionTrigger: '4×4 quiet pike float-offs off low plates → advance to Floor Pike Press',
    defaultTempoOrHold: 'Tempo 3-1-3',
    defaultIntensity: 'RPE 8',
    methodologyTag: 'Closed-Leg Pike Transfer',
    setupCues: ['Box right behind feet, palms flat on floor', 'Ankles glued together atop box with locked knees', 'Depress and push tall through straight arms'],
    executionCues: ['Lean shoulders past wrists until toes turn weightless', 'Lift closed legs smoothly through tight pike', 'Open hips vertically to straight handstand stack'],
    formCues: ['Zero knee bend or straddle cheat', 'Elbows remain locked 0° throughout', 'Slow controlled negative back to box'],
    neckSafetyCue: 'Keep neutral gaze at fingertips; swap to Active Seated Pike Compression in cervical-safe mode.',
    youtubeQuery: 'box elevated pike press to handstand closed leg form',
    contraindications: ['wrists', 'shoulders', 'neck_c5c7'],
    cervicalSafeSwapId: 'mob_pike_compression',
    altSwapIds: ['press_tuck_press', 'press_floor_pike_press'],
    props: {
      box: { x: 26, y: 74, w: 30, h: 28 },
      comPlumb: true,
    },
    frames: [
      frame(
        'Pike Start',
        poseFromWrist({
          wrist: pt(92, GROUND_Y),
          foreDeg: -92,
          upperDeg: -90,
          torsoDeg: -126,
          neckDeg: 90,
          headDeg: 90,
          ankleTarget: pt(48, 74),
          ankleBend: -1,
          segs: HS_SEGS,
        }),
        [arrow(pt(54, 68), pt(76, 28), 'green', pt(52, 42))],
      ),
      frame(
        'Stack Up',
        poseFromWrist({
          wrist: pt(92, GROUND_Y),
          foreDeg: -94,
          upperDeg: -94,
          torsoDeg: -92,
          neckDeg: 90,
          headDeg: 90,
          thighDeg: -130,
          shinDeg: -130,
          segs: HS_SEGS,
        }),
        [arrow(pt(80, 28), pt(84, 14), 'cyan')],
        ['hip', 'wrist'],
      ),
    ],
  }),

  pl_band_full: ex({
    id: 'pl_band_full',
    name: 'Band-Assisted Full Planche',
    shortName: 'Band Full PL',
    category: 'sa_push',
    skillId: 'planche',
    rung: 5,
    isIsometric: true,
    equipment: ['parallettes', 'band'],
    defaultCue: 'Loop overhead band under hips on neutral parallettes to build true closed-leg full planche.',
    keyCue: 'Neutral parallettes, 0° locked elbows (pits forward), glued ankles + full dome PPT—zero band bounce.',
    progressionTrigger: '5×6s micro-band flat horizontal → drop band for unassisted Full Planche',
    defaultTempoOrHold: 'Strict Lock · 0° Bend',
    defaultIntensity: 'Med Band → Light Band',
    methodologyTag: 'Closed-Leg Full ROM',
    bandHint: 'Green (heavy) → Purple (med) → Red (light) → Micro',
    setupCues: ['Anchor overhead resistance band above hips', 'Neutral grip on low wooden parallettes', 'Turn elbow pits forward and lock full protraction'],
    executionCues: ['Lean shoulders ahead until legs float horizontal', 'Glue ankles together, point toes, crush glutes (PPT)', 'Hold quiet horizontal line without bouncing band'],
    formCues: ['Avoid hip pike or lumbar sag', 'Never cheat with bent elbows or half-lay knees', 'Step down band thickness gradually across phases'],
    youtubeQuery: 'band assisted full planche parallette form neutral grip',
    contraindications: ['wrists', 'elbows', 'shoulders'],
    cervicalSafeSwapId: 'pl_planche_lean',
    altSwapIds: ['pl_one_leg', 'pl_planche_lean'],
    props: {
      parallettes: { leftX: 88 },
      band: { anchor: { x: 64, y: 24 }, style: 'waist' },
      comPlumb: true,
    },
    frames: [
      frame(
        'Lean In',
        poseFromWrist({
          wrist: pt(88, PARALLETTE_Y),
          foreDeg: -66,
          upperDeg: -64,
          torsoDeg: 170,
          neckDeg: -6,
          headDeg: -6,
          thighDeg: 92,
          shinDeg: 178,
          segs: { torso: 29, upper: 16.5, fore: 16, thigh: 19.5, shin: 18.5 },
        }),
        [arrow(pt(64, 72), pt(40, 62), 'green')],
        ['hip', 'knee'],
      ),
      frame(
        'Full Hold',
        poseFromWrist({
          wrist: pt(88, PARALLETTE_Y),
          foreDeg: -56,
          upperDeg: -54,
          torsoDeg: 180,
          neckDeg: 0,
          headDeg: 0,
          thighDeg: 180,
          shinDeg: 180,
          segs: { torso: 29, upper: 16.5, fore: 16, thigh: 19.5, shin: 18.5 },
        }),
        [arrow(pt(112, 58), pt(126, 58), 'cyan')],
        ['shoulder', 'hip', 'ankle'],
      ),
    ],
  }),

  bl_half_lay: ex({
    id: 'bl_half_lay',
    name: 'Half-Lay Back Lever',
    shortName: 'Half-Lay BL',
    category: 'sa_skill',
    skillId: 'back_lever',
    rung: 5,
    isIsometric: true,
    equipment: ['bar'],
    defaultCue: 'Open hips to pure 180° flat plane while keeping knees closed and shins tucked 90°.',
    keyCue: '0° locked elbows, flat lumbar PPT, knees glued together with vertical shins—no banana arch.',
    progressionTrigger: '4×10s level half-lay holds → advance to Band-Assisted / Full Back Lever',
    defaultTempoOrHold: 'Strict Lock · 0° Bend',
    defaultIntensity: '65–70% Max Hold',
    methodologyTag: 'Closed-Leg BL Extension',
    setupCues: ['Secure pronated or slight neutral bar grip', 'Pull into inverted hang with braced hollow core', 'Glue knees and ankles together'],
    executionCues: ['Lower hips smoothly until torso and thighs are flat', 'Keep knees bent at 90° (vertical shins) behind you', 'Hold calm horizontal extension with steady breathing'],
    formCues: ['Stop at first anterior elbow/biceps pinch', 'Zero lower-back hyperextension', 'Maintain straight locked arms'],
    youtubeQuery: 'half lay back lever progression form tutorial',
    contraindications: ['elbows', 'shoulders', 'wrists'],
    altSwapIds: ['bl_one_leg', 'bl_band_full'],
    props: {
      barY: 18,
      annotations: [{ x: 116, y: 58, text: '0° lock', color: '#38BDF8' }],
    },
    frames: [
      frame(
        'Lower In',
        poseFromWrist({
          wrist: pt(78, 18),
          foreDeg: 62,
          upperDeg: 60,
          torsoDeg: 158,
          neckDeg: 12,
          headDeg: 12,
          thighDeg: 158,
          shinDeg: 78,
          segs: HANG_SEGS,
        }),
        [arrow(pt(42, 62), pt(30, 46), 'amber')],
      ),
      frame(
        'Half-Lay',
        poseFromWrist({
          wrist: pt(78, 18),
          foreDeg: 58,
          upperDeg: 56,
          torsoDeg: 180,
          neckDeg: 4,
          headDeg: 4,
          thighDeg: 180,
          shinDeg: 90,
          segs: HANG_SEGS,
        }),
        [arrow(pt(78, 46), pt(78, 34), 'cyan')],
        ['shoulder', 'hip', 'knee'],
      ),
    ],
  }),

  bl_band_full: ex({
    id: 'bl_band_full',
    name: 'Band-Assisted Full Back Lever',
    shortName: 'Band Full BL',
    category: 'sa_pull',
    skillId: 'back_lever',
    rung: 5,
    isIsometric: true,
    equipment: ['bar', 'band'],
    defaultCue: 'Loop resistance band under hips so distal biceps and shoulders adapt cleanly to full BL.',
    keyCue: '0° locked elbows, glued straight legs, subtle hollow PPT—gradually shrink band thickness.',
    progressionTrigger: '4×10s micro-band straight holds → unlock unassisted Full Back Lever',
    defaultTempoOrHold: 'Strict Lock · 0° Bend',
    defaultIntensity: 'Med Band → Light Band',
    methodologyTag: 'Band-Assisted Full ROM',
    bandHint: 'Green (heavy) → Purple (med) → Red (light) → Micro',
    setupCues: ['Anchor loop band over bar directly above waist', 'Secure pronated bar grip and step hips into band', 'Keep legs tight and glutes braced'],
    executionCues: ['Lower smoothly into straight horizontal plane', 'Squeeze inner thighs and point toes together', 'Hold motionless without relying on band bounce'],
    formCues: ['Zero banana arch or rib flare', 'Pause immediately on elbow tendon tightness', 'Drop band thickness smoothly over weeks'],
    youtubeQuery: 'band assisted full back lever hold form tutorial',
    contraindications: ['elbows', 'shoulders', 'wrists'],
    altSwapIds: ['bl_half_lay', 'bl_one_leg'],
    props: {
      barY: 18,
      band: { anchor: { x: 64, y: 18 }, style: 'waist' },
      annotations: [{ x: 116, y: 58, text: '0° lock', color: '#38BDF8' }],
    },
    frames: [
      frame(
        'Lower In',
        poseFromWrist({
          wrist: pt(78, 18),
          foreDeg: 62,
          upperDeg: 60,
          torsoDeg: 160,
          neckDeg: 12,
          headDeg: 12,
          thighDeg: 160,
          shinDeg: 160,
          segs: HANG_SEGS,
        }),
        [arrow(pt(42, 62), pt(30, 46), 'amber')],
      ),
      frame(
        'Full Hold',
        poseFromWrist({
          wrist: pt(78, 18),
          foreDeg: 58,
          upperDeg: 56,
          torsoDeg: 180,
          neckDeg: 4,
          headDeg: 4,
          thighDeg: 180,
          shinDeg: 180,
          segs: HANG_SEGS,
        }),
        [arrow(pt(78, 46), pt(78, 34), 'cyan')],
        ['shoulder', 'hip', 'ankle'],
      ),
    ],
  }),
};

export const EXERCISE_LIST: ExerciseDef[] = Object.values(EXERCISE_DB);

export const EXERCISE_CATEGORIES: ExerciseCategory[] = [
  'sa_push',
  'sa_pull',
  'sa_skill',
  'ba_push',
  'ba_pull',
  'core',
  'mobility',
  'prehab',
  'football',
];

export function getExerciseById(id: string): ExerciseDef | undefined {
  return EXERCISE_DB[id];
}
