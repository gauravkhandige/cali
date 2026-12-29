import type { DiagramFrame, ExerciseDiagramSpec, Point, PoseJoints } from '../types/training';

export type FkAnchorJoint = 'wrist' | 'ankle' | 'knee' | 'hip' | 'shoulder';

export interface BoneSegmentCheck {
  name: 'torso' | 'upperArm' | 'forearm' | 'thigh' | 'shin' | 'neck';
  a: keyof PoseJoints;
  b: keyof PoseJoints;
}

export const PRIMARY_BONE_SEGMENTS: readonly BoneSegmentCheck[] = [
  { name: 'torso', a: 'shoulder', b: 'hip' },
  { name: 'upperArm', a: 'shoulder', b: 'elbow' },
  { name: 'forearm', a: 'elbow', b: 'wrist' },
  { name: 'thigh', a: 'hip', b: 'knee' },
  { name: 'shin', a: 'knee', b: 'ankle' },
  { name: 'neck', a: 'shoulder', b: 'neck' },
] as const;

const VIEW_W = 160;
const VIEW_H = 120;
const CONTACT_EPS = 1.5;
const PARALLETTE_OFFSET = 10;

export function dist(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/**
 * Shortest signed angular difference from a0 to a1 in [-PI, PI].
 */
export function shortestAngleDelta(a0: number, a1: number): number {
  const raw = a1 - a0;
  return Math.atan2(Math.sin(raw), Math.cos(raw));
}

/**
 * Smooth cosine ease-in-out curve for natural calisthenics rep tempo.
 */
export function easeInOutSine(t: number): number {
  const clamped = Math.max(0, Math.min(1, t));
  return 0.5 - 0.5 * Math.cos(Math.PI * clamped);
}

/**
 * Ping-pong phase in [0, 1] with brief holds at start (0) and peak (1)
 * over a cycle duration (default ~2.8s).
 */
export function pingPongPhase(elapsedMs: number, cycleMs = 2800): number {
  const period = Math.max(400, cycleMs);
  const u = (((elapsedMs % period) + period) % period) / period;
  // 0..0.12 hold start | 0.12..0.44 move to peak | 0.44..0.60 hold peak | 0.60..0.92 return | 0.92..1.0 hold start
  if (u < 0.12 || u >= 0.92) return 0;
  if (u < 0.44) return easeInOutSine((u - 0.12) / 0.32);
  if (u < 0.60) return 1;
  return easeInOutSine(1 - (u - 0.60) / 0.32);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function lerpPoint(a: Point, b: Point, t: number): Point {
  return { x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t) };
}

function clampPoint(p: Point, margin = 0): Point {
  return {
    x: Math.max(margin, Math.min(VIEW_W - margin, p.x)),
    y: Math.max(margin, Math.min(VIEW_H - margin, p.y)),
  };
}

function isOnSupport(spec: ExerciseDiagramSpec, p: Point, isWrist: boolean): boolean {
  const gy = spec.groundY;
  const props = spec.props;
  if (Math.abs(p.y - gy) <= CONTACT_EPS) return true;
  if (props?.barY !== undefined && Math.abs(p.y - props.barY) <= CONTACT_EPS) return true;
  if (props?.parallettes && Math.abs(p.y - (gy - PARALLETTE_OFFSET)) <= CONTACT_EPS) return true;
  if (props?.box && Math.abs(p.y - props.box.y) <= CONTACT_EPS && p.x >= props.box.x - 2 && p.x <= props.box.x + props.box.w + 2) return true;
  if (props?.bench && Math.abs(p.y - props.bench.y) <= CONTACT_EPS && p.x >= props.bench.x - 2 && p.x <= props.bench.x + props.bench.w + 2) return true;
  if (isWrist && props?.rings && p.y > (props.rings.anchorY ?? 0) && p.y < gy) return true;
  return false;
}

/**
 * Picks the primary contact anchor joint whose position stays locked on the
 * support surface between frame 0 (start) and frame 1 (peak).
 */
export function resolveFkAnchor(spec: ExerciseDiagramSpec): FkAnchorJoint {
  const f0 = spec.frames[0].joints;
  const f1 = spec.frames[1].joints;

  const dw = dist(f0.wrist, f1.wrist);
  const da = dist(f0.ankle, f1.ankle);
  const dk = dist(f0.knee, f1.knee);
  const dh = dist(f0.hip, f1.hip);
  const ds = dist(f0.shoulder, f1.shoulder);

  const wristSupported = isOnSupport(spec, f0.wrist, true) && isOnSupport(spec, f1.wrist, true);
  const ankleSupported = isOnSupport(spec, f0.ankle, false) && isOnSupport(spec, f1.ankle, false);

  if (wristSupported && dw <= 4) return 'wrist';
  if (ankleSupported && da <= 8) return 'ankle';
  if (dw < 1.5) return 'wrist';
  if (da < 1.5) return 'ankle';
  if (dk < 1.5) return 'knee';
  if (dh < 1.5) return 'hip';
  if (ds < 1.5) return 'shoulder';

  const candidates: Array<{ joint: FkAnchorJoint; delta: number }> = [
    { joint: 'wrist', delta: dw },
    { joint: 'ankle', delta: da },
    { joint: 'knee', delta: dk },
    { joint: 'hip', delta: dh },
    { joint: 'shoulder', delta: ds },
  ];
  candidates.sort((a, b) => a.delta - b.delta);
  return candidates[0].joint;
}

/**
 * Reconstructs one rigid child joint from its parent using shortest-arc angle
 * interpolation and constant bone length (average of start and peak when they
 * match, keeping rigid length throughout the entire arc).
 */
function stepFk(
  parentNow: Point,
  parent0: Point,
  child0: Point,
  parent1: Point,
  child1: Point,
  t: number
): Point {
  const l0 = dist(parent0, child0);
  const l1 = dist(parent1, child1);
  const a0 = Math.atan2(child0.y - parent0.y, child0.x - parent0.x);
  const a1 = Math.atan2(child1.y - parent1.y, child1.x - parent1.x);
  const len = (l0 + l1) * 0.5;
  const ang = a0 + shortestAngleDelta(a0, a1) * t;
  return {
    x: parentNow.x + Math.cos(ang) * len,
    y: parentNow.y + Math.sin(ang) * len,
  };
}

function resolveBackAnchorOffset(
  f0: PoseJoints,
  f1: PoseJoints,
  jointKey: 'backShoulder' | 'backHip',
  fallbackKey: 'shoulder' | 'hip',
  fallbackNow: Point,
  t: number
): Point {
  const p0 = f0[jointKey];
  const p1 = f1[jointKey];
  if (p0 && p1) {
    const off0 = { x: p0.x - f0[fallbackKey].x, y: p0.y - f0[fallbackKey].y };
    const off1 = { x: p1.x - f1[fallbackKey].x, y: p1.y - f1[fallbackKey].y };
    return {
      x: fallbackNow.x + lerp(off0.x, off1.x, t),
      y: fallbackNow.y + lerp(off0.y, off1.y, t),
    };
  }
  return fallbackNow;
}

/**
 * Interpolates between frame 0 and frame 1 using rigid-bone forward kinematics
 * rooted at the primary contact anchor. Bone lengths remain invariant across
 * curved trajectories (Press-to-HS, Front Lever raises, Muscle-Up, HSPU).
 */
export function interpolatePoseFK(spec: ExerciseDiagramSpec, rawT: number): PoseJoints {
  const t = Math.max(0, Math.min(1, rawT));
  const f0 = spec.frames[0].joints;
  const f1 = spec.frames[1].joints;

  if (t === 0) return { ...f0 };
  if (t === 1) return { ...f1 };

  const anchor = resolveFkAnchor(spec);

  let wrist: Point;
  let elbow: Point;
  let shoulder: Point;
  let neck: Point;
  let head: Point;
  let hip: Point;
  let knee: Point;
  let ankle: Point;

  if (anchor === 'wrist') {
    wrist = lerpPoint(f0.wrist, f1.wrist, t);
    elbow = stepFk(wrist, f0.wrist, f0.elbow, f1.wrist, f1.elbow, t);
    shoulder = stepFk(elbow, f0.elbow, f0.shoulder, f1.elbow, f1.shoulder, t);
    neck = stepFk(shoulder, f0.shoulder, f0.neck, f1.shoulder, f1.neck, t);
    head = stepFk(neck, f0.neck, f0.head, f1.neck, f1.head, t);
    hip = stepFk(shoulder, f0.shoulder, f0.hip, f1.shoulder, f1.hip, t);
    knee = stepFk(hip, f0.hip, f0.knee, f1.hip, f1.knee, t);
    ankle = stepFk(knee, f0.knee, f0.ankle, f1.knee, f1.ankle, t);
  } else if (anchor === 'ankle') {
    ankle = lerpPoint(f0.ankle, f1.ankle, t);
    knee = stepFk(ankle, f0.ankle, f0.knee, f1.ankle, f1.knee, t);
    hip = stepFk(knee, f0.knee, f0.hip, f1.knee, f1.hip, t);
    shoulder = stepFk(hip, f0.hip, f0.shoulder, f1.hip, f1.shoulder, t);
    neck = stepFk(shoulder, f0.shoulder, f0.neck, f1.shoulder, f1.neck, t);
    head = stepFk(neck, f0.neck, f0.head, f1.neck, f1.head, t);
    elbow = stepFk(shoulder, f0.shoulder, f0.elbow, f1.shoulder, f1.elbow, t);
    wrist = stepFk(elbow, f0.elbow, f0.wrist, f1.elbow, f1.wrist, t);
  } else if (anchor === 'knee') {
    knee = lerpPoint(f0.knee, f1.knee, t);
    ankle = stepFk(knee, f0.knee, f0.ankle, f1.knee, f1.ankle, t);
    hip = stepFk(knee, f0.knee, f0.hip, f1.knee, f1.hip, t);
    shoulder = stepFk(hip, f0.hip, f0.shoulder, f1.hip, f1.shoulder, t);
    neck = stepFk(shoulder, f0.shoulder, f0.neck, f1.shoulder, f1.neck, t);
    head = stepFk(neck, f0.neck, f0.head, f1.neck, f1.head, t);
    elbow = stepFk(shoulder, f0.shoulder, f0.elbow, f1.shoulder, f1.elbow, t);
    wrist = stepFk(elbow, f0.elbow, f0.wrist, f1.elbow, f1.wrist, t);
  } else if (anchor === 'hip') {
    hip = lerpPoint(f0.hip, f1.hip, t);
    knee = stepFk(hip, f0.hip, f0.knee, f1.hip, f1.knee, t);
    ankle = stepFk(knee, f0.knee, f0.ankle, f1.knee, f1.ankle, t);
    shoulder = stepFk(hip, f0.hip, f0.shoulder, f1.hip, f1.shoulder, t);
    neck = stepFk(shoulder, f0.shoulder, f0.neck, f1.shoulder, f1.neck, t);
    head = stepFk(neck, f0.neck, f0.head, f1.neck, f1.head, t);
    elbow = stepFk(shoulder, f0.shoulder, f0.elbow, f1.shoulder, f1.elbow, t);
    wrist = stepFk(elbow, f0.elbow, f0.wrist, f1.elbow, f1.wrist, t);
  } else {
    shoulder = lerpPoint(f0.shoulder, f1.shoulder, t);
    neck = stepFk(shoulder, f0.shoulder, f0.neck, f1.shoulder, f1.neck, t);
    head = stepFk(neck, f0.neck, f0.head, f1.neck, f1.head, t);
    elbow = stepFk(shoulder, f0.shoulder, f0.elbow, f1.shoulder, f1.elbow, t);
    wrist = stepFk(elbow, f0.elbow, f0.wrist, f1.elbow, f1.wrist, t);
    hip = stepFk(shoulder, f0.shoulder, f0.hip, f1.shoulder, f1.hip, t);
    knee = stepFk(hip, f0.hip, f0.knee, f1.hip, f1.knee, t);
    ankle = stepFk(knee, f0.knee, f0.ankle, f1.knee, f1.ankle, t);
  }

  // Keep primary joints inside the SVG viewport only if a huge swing ever grazes an edge
  // (measured across all 112 exercises in tests so shifts remain near-zero).
  const out: PoseJoints = {
    head: clampPoint(head, 5.5),
    neck: clampPoint(neck, 1),
    shoulder: clampPoint(shoulder, 1),
    elbow: clampPoint(elbow, 1),
    wrist: clampPoint(wrist, 0.5),
    hip: clampPoint(hip, 1),
    knee: clampPoint(knee, 1),
    ankle: clampPoint(ankle, 0.5),
  };

  // Optional 3/4 back arm
  if (f0.backShoulder && f1.backShoulder) {
    out.backShoulder = resolveBackAnchorOffset(f0, f1, 'backShoulder', 'shoulder', shoulder, t);
  }
  const backSh0 = f0.backShoulder ?? f0.shoulder;
  const backSh1 = f1.backShoulder ?? f1.shoulder;
  const backShNow = out.backShoulder ?? shoulder;
  if (f0.backElbow && f1.backElbow) {
    out.backElbow = stepFk(backShNow, backSh0, f0.backElbow, backSh1, f1.backElbow, t);
    if (f0.backWrist && f1.backWrist) {
      out.backWrist = stepFk(out.backElbow, f0.backElbow, f0.backWrist, f1.backElbow, f1.backWrist, t);
    }
  } else if (f0.backWrist && f1.backWrist) {
    out.backWrist = lerpPoint(f0.backWrist, f1.backWrist, t);
  }

  // Optional 3/4 back leg
  if (f0.backHip && f1.backHip) {
    out.backHip = resolveBackAnchorOffset(f0, f1, 'backHip', 'hip', hip, t);
  }
  const backHp0 = f0.backHip ?? f0.hip;
  const backHp1 = f1.backHip ?? f1.hip;
  const backHpNow = out.backHip ?? hip;
  if (f0.backKnee && f1.backKnee) {
    out.backKnee = stepFk(backHpNow, backHp0, f0.backKnee, backHp1, f1.backKnee, t);
    if (f0.backAnkle && f1.backAnkle) {
      out.backAnkle = stepFk(out.backKnee, f0.backKnee, f0.backAnkle, f1.backKnee, f1.backAnkle, t);
    }
  } else if (f0.backAnkle && f1.backAnkle) {
    out.backAnkle = lerpPoint(f0.backAnkle, f1.backAnkle, t);
  }

  return out;
}

/**
 * Helper building an interpolated DiagramFrame suitable for direct SVG rendering.
 */
export function buildFkFrame(spec: ExerciseDiagramSpec, t: number): DiagramFrame {
  const f0 = spec.frames[0];
  const f1 = spec.frames[1];
  const usePeakMeta = t >= 0.5;
  return {
    label: usePeakMeta ? (f1.label ?? 'Peak') : (f0.label ?? 'Start'),
    joints: interpolatePoseFK(spec, t),
    highlightJoints: usePeakMeta ? f1.highlightJoints : f0.highlightJoints,
    arrows: usePeakMeta ? f1.arrows : f0.arrows,
  };
}
