import { Fragment, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import type {
  DiagramFrame,
  DiagramProps,
  ExerciseDiagramSpec,
  MotionArrow,
  Point,
  PoseJoints,
} from '../types/training';
import { buildFkFrame, pingPongPhase } from '../utils/poseFk';

export type DiagramAccent =
  | 'sa'
  | 'ba'
  | 'football'
  | 'gtg'
  | 'deload'
  | 'cyan'
  | 'orange'
  | 'emerald'
  | 'purple'
  | 'amber';

export interface ExerciseDiagramProps {
  spec: ExerciseDiagramSpec;
  accent?: DiagramAccent;
  compact?: boolean;
  interactive?: boolean;
  className?: string;
}

const ACCENT_HEX: Record<DiagramAccent, string> = {
  sa: '#38BDF8',
  cyan: '#38BDF8',
  ba: '#F97316',
  orange: '#F97316',
  football: '#10B981',
  emerald: '#10B981',
  gtg: '#A855F7',
  purple: '#A855F7',
  deload: '#EAB308',
  amber: '#EAB308',
};

const ARROW_NAMED_COLORS: Record<string, string> = {
  green: '#22C55E',
  amber: '#EAB308',
  cyan: '#38BDF8',
  orange: '#F97316',
  purple: '#A855F7',
  emerald: '#10B981',
};

const VIEW_W = 160;
const VIEW_H = 120;
const GRID_STEP = 16;

function resolveArrowColor(color: string | undefined, fallback: string): string {
  if (!color) {
    return fallback;
  }
  return ARROW_NAMED_COLORS[color] ?? color;
}

function renderBlueprintGrid() {
  const verticalLines: number[] = [];
  const horizontalLines: number[] = [];
  for (let x = GRID_STEP; x < VIEW_W; x += GRID_STEP) {
    verticalLines.push(x);
  }
  for (let y = GRID_STEP; y < VIEW_H; y += GRID_STEP) {
    horizontalLines.push(y);
  }

  return (
    <g opacity="0.45" aria-hidden="true">
      {verticalLines.map((x) => (
        <line
          key={`vg-${x}`}
          x1={x}
          y1={0}
          x2={x}
          y2={VIEW_H}
          stroke="#1E2530"
          strokeWidth="0.6"
        />
      ))}
      {horizontalLines.map((y) => (
        <line
          key={`hg-${y}`}
          x1={0}
          y1={y}
          x2={VIEW_W}
          y2={y}
          stroke="#1E2530"
          strokeWidth="0.6"
        />
      ))}
    </g>
  );
}

function renderParalletteHandle(centerX: number, groundY: number, key: string, dimmed?: boolean) {
  const railY = groundY - 10;
  const halfRail = 9;
  const legInset = 6.5;
  return (
    <g key={key} opacity={dimmed ? 0.55 : 1}>
      <line
        x1={centerX - legInset}
        y1={railY}
        x2={centerX - legInset}
        y2={groundY}
        stroke="#64748B"
        strokeWidth="2"
        strokeLinecap="round"
      />
      <line
        x1={centerX + legInset}
        y1={railY}
        x2={centerX + legInset}
        y2={groundY}
        stroke="#64748B"
        strokeWidth="2"
        strokeLinecap="round"
      />
      <line
        x1={centerX - legInset - 2.5}
        y1={groundY}
        x2={centerX - legInset + 2.5}
        y2={groundY}
        stroke="#475569"
        strokeWidth="2"
        strokeLinecap="round"
      />
      <line
        x1={centerX + legInset - 2.5}
        y1={groundY}
        x2={centerX + legInset + 2.5}
        y2={groundY}
        stroke="#475569"
        strokeWidth="2"
        strokeLinecap="round"
      />
      <line
        x1={centerX - halfRail}
        y1={railY}
        x2={centerX + halfRail}
        y2={railY}
        stroke="#94A3B8"
        strokeWidth="2.8"
        strokeLinecap="round"
      />
    </g>
  );
}

function renderDumbbell(center: Point, key: string, dimmed?: boolean) {
  return (
    <g key={key} opacity={dimmed ? 0.55 : 1}>
      <line
        x1={center.x - 5.5}
        y1={center.y}
        x2={center.x + 5.5}
        y2={center.y}
        stroke="#94A3B8"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
      <rect
        x={center.x - 7.5}
        y={center.y - 3.6}
        width={3.2}
        height={7.2}
        rx={0.9}
        fill="#334155"
        stroke="#94A3B8"
        strokeWidth="0.9"
      />
      <rect
        x={center.x + 4.3}
        y={center.y - 3.6}
        width={3.2}
        height={7.2}
        rx={0.9}
        fill="#334155"
        stroke="#94A3B8"
        strokeWidth="0.9"
      />
    </g>
  );
}

function renderRingHandle(
  anchorX: number,
  anchorY: number,
  wrist: Point,
  key: string,
  dimmed?: boolean
) {
  return (
    <g key={key} opacity={dimmed ? 0.55 : 1}>
      <line
        x1={anchorX}
        y1={anchorY}
        x2={wrist.x}
        y2={wrist.y - 4.2}
        stroke="#64748B"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
      <circle
        cx={wrist.x}
        cy={wrist.y}
        r={4.2}
        fill="none"
        stroke="#CBD5E1"
        strokeWidth="1.7"
      />
      <circle
        cx={anchorX}
        cy={anchorY}
        r={1.5}
        fill="#475569"
      />
    </g>
  );
}

function renderProps(
  props: DiagramProps | undefined,
  groundY: number,
  joints: PoseJoints,
  showGuides: boolean
) {
  if (!props) {
    return null;
  }

  const elements: ReactNode[] = [];

  if (showGuides && props.comPlumb) {
    const plumbX =
      typeof props.comPlumb === 'object' && props.comPlumb.x !== undefined
        ? props.comPlumb.x
        : joints.wrist.x;
    elements.push(
      <g key="com-plumb" opacity="0.72" aria-hidden="true">
        <line
          x1={plumbX}
          y1={10}
          x2={plumbX}
          y2={groundY}
          stroke="#94A3B8"
          strokeWidth="0.95"
          strokeDasharray="2.5 2.5"
        />
        <polygon
          points={`${plumbX},${groundY - 2.6} ${plumbX + 2.2},${groundY} ${plumbX},${groundY + 2.6} ${plumbX - 2.2},${groundY}`}
          fill="#94A3B8"
        />
        <text
          x={plumbX}
          y={Math.min(VIEW_H - 3, groundY + 10)}
          fill="#CBD5E1"
          fontSize="6.6"
          fontWeight="700"
          textAnchor="middle"
          letterSpacing="0.4"
          style={{ paintOrder: 'stroke', stroke: '#0B0E14', strokeWidth: 2.2 }}
        >
          COM
        </text>
      </g>
    );
  }

  if (props.wall === 'left' || props.wall === 'right') {
    const isLeft = props.wall === 'left';
    const wallX = isLeft ? 18 : 142;
    const hatchDir = isLeft ? -8 : 8;
    const hatchYs: number[] = [];
    for (let y = 16; y <= groundY; y += 8) {
      hatchYs.push(y);
    }

    elements.push(
      <g key="wall" aria-hidden="true">
        <rect
          x={isLeft ? wallX - 8 : wallX}
          y={10}
          width={8}
          height={groundY - 10}
          fill="#131922"
        />
        {hatchYs.map((y) => (
          <line
            key={`wh-${y}`}
            x1={wallX}
            y1={y}
            x2={wallX + hatchDir}
            y2={y - 5}
            stroke="#334155"
            strokeWidth="1"
            opacity="0.7"
          />
        ))}
        <line
          x1={wallX}
          y1={10}
          x2={wallX}
          y2={groundY}
          stroke="#64748B"
          strokeWidth="2"
        />
      </g>
    );
  }

  if (props.box) {
    const { x, y, w, h } = props.box;
    elements.push(
      <g key="box" aria-hidden="true">
        <rect
          x={x}
          y={y}
          width={w}
          height={h}
          rx={1.5}
          fill="#171E29"
          stroke="#475569"
          strokeWidth="1.4"
        />
        <line
          x1={x + 1}
          y1={y + 1.5}
          x2={x + w - 1}
          y2={y + 1.5}
          stroke="#64748B"
          strokeWidth="1.5"
        />
        <line
          x1={x + 4}
          y1={y + h - 4}
          x2={x + w - 4}
          y2={y + 4}
          stroke="#273244"
          strokeWidth="1"
          strokeDasharray="3 3"
        />
      </g>
    );
  }

  if (props.bench) {
    const { x, y, w, h } = props.bench;
    const padH = Math.min(h, 6.5);
    const legTopY = y + padH;
    const legLeftX = x + Math.min(8, w * 0.2);
    const legRightX = x + w - Math.min(8, w * 0.2);
    elements.push(
      <g key="bench" aria-hidden="true">
        <line
          x1={legLeftX}
          y1={legTopY}
          x2={legLeftX}
          y2={groundY}
          stroke="#475569"
          strokeWidth="2.4"
          strokeLinecap="round"
        />
        <line
          x1={legRightX}
          y1={legTopY}
          x2={legRightX}
          y2={groundY}
          stroke="#475569"
          strokeWidth="2.4"
          strokeLinecap="round"
        />
        <line
          x1={legLeftX - 4}
          y1={groundY}
          x2={legLeftX + 4}
          y2={groundY}
          stroke="#64748B"
          strokeWidth="2"
          strokeLinecap="round"
        />
        <line
          x1={legRightX - 4}
          y1={groundY}
          x2={legRightX + 4}
          y2={groundY}
          stroke="#64748B"
          strokeWidth="2"
          strokeLinecap="round"
        />
        <rect
          x={x}
          y={y}
          width={w}
          height={padH}
          rx={2}
          fill="#1B2330"
          stroke="#64748B"
          strokeWidth="1.4"
        />
      </g>
    );
  }

  if (props.barY !== undefined) {
    const y = props.barY;
    elements.push(
      <g key="bar" aria-hidden="true">
        <line
          x1={22}
          y1={y - 7}
          x2={22}
          y2={y + 4}
          stroke="#475569"
          strokeWidth="2"
          strokeLinecap="round"
        />
        <line
          x1={138}
          y1={y - 7}
          x2={138}
          y2={y + 4}
          stroke="#475569"
          strokeWidth="2"
          strokeLinecap="round"
        />
        <line
          x1={20}
          y1={y}
          x2={140}
          y2={y}
          stroke="#94A3B8"
          strokeWidth="3"
          strokeLinecap="round"
        />
        <circle cx={22} cy={y} r={1.8} fill="#64748B" />
        <circle cx={138} cy={y} r={1.8} fill="#64748B" />
      </g>
    );
  }

  if (props.rings) {
    const anchorY = props.rings.anchorY ?? 6;
    const frontAnchorX = props.rings.strapX ?? joints.wrist.x;
    const backAnchorX =
      props.rings.rightStrapX ?? (joints.backWrist ? joints.backWrist.x : undefined);

    if (joints.backWrist) {
      elements.push(
        renderRingHandle(
          backAnchorX ?? joints.backWrist.x,
          anchorY,
          joints.backWrist,
          'ring-back',
          true
        )
      );
    }
    elements.push(
      renderRingHandle(frontAnchorX, anchorY, joints.wrist, 'ring-front')
    );
  }

  if (props.parallettes) {
    if (props.parallettes === true) {
      elements.push(renderParalletteHandle(joints.wrist.x, groundY, 'pl-front'));
      if (joints.backWrist && Math.abs(joints.backWrist.x - joints.wrist.x) > 12) {
        elements.push(renderParalletteHandle(joints.backWrist.x, groundY, 'pl-back', true));
      }
    } else {
      elements.push(renderParalletteHandle(props.parallettes.leftX, groundY, 'pl-left'));
      if (props.parallettes.rightX !== undefined) {
        elements.push(renderParalletteHandle(props.parallettes.rightX, groundY, 'pl-right'));
      }
    }
  }

  if (props.band) {
    const { anchor, style = 'pull' } = props.band;
    const target =
      props.band.target ??
      (style === 'pull' || style === 'push' ? joints.wrist : joints.hip);
    const bandColor = style === 'push' || style === 'lateral' ? '#EAB308' : '#A855F7';
    const dx = target.x - anchor.x;
    const dy = target.y - anchor.y;
    const len = Math.hypot(dx, dy) || 1;
    const nx = (-dy / len) * 2.2;
    const ny = (dx / len) * 2.2;

    elements.push(
      <g key="band" aria-hidden="true">
        <line
          x1={anchor.x + nx}
          y1={anchor.y + ny}
          x2={target.x + nx}
          y2={target.y + ny}
          stroke={bandColor}
          strokeWidth="1.6"
          strokeDasharray="3 2"
          strokeLinecap="round"
          opacity="0.9"
        />
        <line
          x1={anchor.x - nx}
          y1={anchor.y - ny}
          x2={target.x - nx}
          y2={target.y - ny}
          stroke={bandColor}
          strokeWidth="1.1"
          strokeDasharray="3 2"
          strokeLinecap="round"
          opacity="0.55"
        />
        <circle cx={anchor.x} cy={anchor.y} r={2.2} fill="#1E2530" stroke={bandColor} strokeWidth="1.2" />
        <circle cx={target.x} cy={target.y} r={1.8} fill={bandColor} opacity="0.85" />
      </g>
    );
  }

  if (props.weightBelt) {
    const plateY = Math.min(groundY - 9.5, joints.hip.y + 8);
    const kg = typeof props.weightBelt === 'object' ? props.weightBelt.kg : undefined;
    elements.push(
      <g key="weight-belt" aria-hidden="true">
        <line
          x1={joints.hip.x - 4}
          y1={joints.hip.y}
          x2={joints.hip.x + 4}
          y2={joints.hip.y}
          stroke="#F97316"
          strokeWidth="2.4"
          strokeLinecap="round"
        />
        <line
          x1={joints.hip.x}
          y1={joints.hip.y}
          x2={joints.hip.x}
          y2={plateY}
          stroke="#94A3B8"
          strokeWidth="1.2"
          strokeDasharray="2 1.5"
        />
        <rect
          x={joints.hip.x - 5.5}
          y={plateY}
          width={11}
          height={8.5}
          rx={1.5}
          fill="#1E2530"
          stroke="#F97316"
          strokeWidth="1.2"
        />
        {kg !== undefined && (
          <text
            x={joints.hip.x}
            y={plateY + 6.2}
            fill="#F1F5F9"
            fontSize="5.6"
            fontWeight="700"
            textAnchor="middle"
          >
            {kg}
          </text>
        )}
      </g>
    );
  }

  if (props.dumbbell) {
    if (joints.backWrist) {
      elements.push(renderDumbbell(joints.backWrist, 'db-back', true));
    }
    elements.push(renderDumbbell(joints.wrist, 'db-front'));
  }

  return elements;
}

function renderArrows(
  arrows: MotionArrow[] | undefined,
  markerPrefix: string,
  fallbackColor: string
) {
  if (!arrows || arrows.length === 0) {
    return null;
  }

  return arrows.map((arrow, idx) => {
    const color = resolveArrowColor(arrow.color, fallbackColor);
    const markerId = `${markerPrefix}-${idx}`;
    const d = arrow.curve
      ? `M ${arrow.from.x} ${arrow.from.y} Q ${arrow.curve.x} ${arrow.curve.y} ${arrow.to.x} ${arrow.to.y}`
      : `M ${arrow.from.x} ${arrow.from.y} L ${arrow.to.x} ${arrow.to.y}`;

    const midX = arrow.curve
      ? 0.25 * arrow.from.x + 0.5 * arrow.curve.x + 0.25 * arrow.to.x
      : (arrow.from.x + arrow.to.x) / 2;
    const midY = arrow.curve
      ? 0.25 * arrow.from.y + 0.5 * arrow.curve.y + 0.25 * arrow.to.y
      : (arrow.from.y + arrow.to.y) / 2;

    return (
      <g key={`arrow-${idx}`} aria-hidden="true">
        <path
          d={d}
          fill="none"
          stroke={color}
          strokeWidth="1.75"
          strokeDasharray="3.2 2.4"
          strokeLinecap="round"
          markerEnd={`url(#${markerId})`}
          markerStart={arrow.bidirectional ? `url(#${markerId}-start)` : undefined}
        />
        {arrow.label && (
          <text
            x={midX}
            y={midY - 4}
            fill={color}
            fontSize="7.4"
            fontWeight="700"
            textAnchor="middle"
            style={{ paintOrder: 'stroke', stroke: '#0B0E14', strokeWidth: 2.6 }}
          >
            {arrow.label}
          </text>
        )}
      </g>
    );
  });
}

function renderAnnotations(annotations: DiagramProps['annotations']) {
  if (!annotations || annotations.length === 0) {
    return null;
  }

  return annotations.map((ann, idx) => (
    <text
      key={`ann-${idx}`}
      x={ann.x}
      y={ann.y}
      fill={resolveArrowColor(ann.color, '#CBD5E1')}
      fontSize="7.4"
      fontWeight="700"
      textAnchor="middle"
      style={{ paintOrder: 'stroke', stroke: '#0B0E14', strokeWidth: 2.8 }}
      aria-hidden="true"
    >
      {ann.text}
    </text>
  ));
}

function renderFootSegment(
  ankle: Point,
  angleDeg: number,
  color: string,
  dimmed?: boolean
) {
  const rad = (angleDeg * Math.PI) / 180;
  const toeX = ankle.x + Math.cos(rad) * 8.5;
  const toeY = ankle.y + Math.sin(rad) * 8.5;
  return renderCapsule(
    ankle,
    { x: toeX, y: toeY },
    dimmed ? 1.8 : 2.1,
    dimmed ? 1.1 : 1.3,
    dimmed ? '#1B2533' : color,
    dimmed ? color : '#0B0E14',
    dimmed ? 0.5 : 0.92,
    dimmed ? 'foot-b' : 'foot-f'
  );
}

/**
 * Builds a smooth tapered anatomical capsule polygon path between points a -> b
 * with rounded semicircular caps at rStart (proximal) and rEnd (distal).
 */
function buildTaperedCapsulePath(a: Point, b: Point, rStart: number, rEnd: number): string {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy);
  if (len < 0.01) {
    const r = Math.max(rStart, rEnd);
    return `M ${a.x - r} ${a.y} A ${r} ${r} 0 1 0 ${a.x + r} ${a.y} A ${r} ${r} 0 1 0 ${a.x - r} ${a.y} Z`;
  }
  const ux = dx / len;
  const uy = dy / len;
  const nx = -uy;
  const ny = ux;
  const p1x = a.x + nx * rStart;
  const p1y = a.y + ny * rStart;
  const p2x = b.x + nx * rEnd;
  const p2y = b.y + ny * rEnd;
  const p3x = b.x - nx * rEnd;
  const p3y = b.y - ny * rEnd;
  const p4x = a.x - nx * rStart;
  const p4y = a.y - ny * rStart;
  return [
    `M ${p1x.toFixed(2)} ${p1y.toFixed(2)}`,
    `L ${p2x.toFixed(2)} ${p2y.toFixed(2)}`,
    `A ${rEnd.toFixed(2)} ${rEnd.toFixed(2)} 0 0 1 ${p3x.toFixed(2)} ${p3y.toFixed(2)}`,
    `L ${p4x.toFixed(2)} ${p4y.toFixed(2)}`,
    `A ${rStart.toFixed(2)} ${rStart.toFixed(2)} 0 0 1 ${p1x.toFixed(2)} ${p1y.toFixed(2)}`,
    'Z',
  ].join(' ');
}

function renderCapsule(
  a: Point,
  b: Point,
  rStart: number,
  rEnd: number,
  fill: string,
  stroke: string,
  opacity = 1,
  key?: string,
  strokeWidth = 1.0
) {
  return (
    <path
      key={key}
      d={buildTaperedCapsulePath(a, b, rStart, rEnd)}
      fill={fill}
      stroke={stroke}
      strokeWidth={strokeWidth}
      strokeLinejoin="round"
      opacity={opacity}
    />
  );
}

function renderGhostPose(joints: PoseJoints, accentHex: string) {
  return (
    <g opacity="0.16" stroke={accentHex} strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" fill="none" aria-hidden="true">
      <line x1={joints.shoulder.x} y1={joints.shoulder.y} x2={joints.hip.x} y2={joints.hip.y} strokeWidth="5.2" />
      <polyline points={`${joints.shoulder.x},${joints.shoulder.y} ${joints.elbow.x},${joints.elbow.y} ${joints.wrist.x},${joints.wrist.y}`} />
      <polyline points={`${joints.hip.x},${joints.hip.y} ${joints.knee.x},${joints.knee.y} ${joints.ankle.x},${joints.ankle.y}`} />
      <circle cx={joints.head.x} cy={joints.head.y} r={5.1} fill={accentHex} fillOpacity="0.25" />
    </g>
  );
}

function renderSkeleton(
  frame: DiagramFrame,
  accentHex: string,
  footSpec: DiagramProps['foot'] | undefined,
  animateHighlights: boolean,
  glowFilterId?: string
) {
  const j = frame.joints;
  const highlights = new Set(frame.highlightJoints ?? []);

  const hasBackArm = Boolean(j.backElbow || j.backWrist);
  const backShoulder = j.backShoulder ?? j.shoulder;
  const hasBackLeg = Boolean(j.backKnee || j.backAnkle);
  const backHip = j.backHip ?? j.hip;

  const backDots: Point[] = [];
  if (j.backShoulder) backDots.push(j.backShoulder);
  if (j.backElbow) backDots.push(j.backElbow);
  if (j.backWrist) backDots.push(j.backWrist);
  if (j.backHip) backDots.push(j.backHip);
  if (j.backKnee) backDots.push(j.backKnee);
  if (j.backAnkle) backDots.push(j.backAnkle);

  const primaryJointKeys: Array<keyof PoseJoints> = [
    'shoulder',
    'elbow',
    'wrist',
    'hip',
    'knee',
    'ankle',
  ];

  const backFill = '#172030';
  const backStroke = accentHex;

  return (
    <g>
      {/* Back limbs for crisp 3/4 depth */}
      <g opacity="0.58">
        {hasBackLeg && j.backKnee &&
          renderCapsule(backHip, j.backKnee, 3.4, 2.3, backFill, backStroke, 0.85, 'b-thigh', 0.85)}
        {hasBackLeg && j.backKnee && j.backAnkle &&
          renderCapsule(j.backKnee, j.backAnkle, 2.3, 1.5, backFill, backStroke, 0.85, 'b-shin', 0.85)}
        {hasBackArm && j.backElbow &&
          renderCapsule(backShoulder, j.backElbow, 2.7, 2.0, backFill, backStroke, 0.85, 'b-uarm', 0.85)}
        {hasBackArm && j.backElbow && j.backWrist &&
          renderCapsule(j.backElbow, j.backWrist, 2.0, 1.4, backFill, backStroke, 0.85, 'b-farm', 0.85)}
      </g>

      {footSpec && j.backAnkle && footSpec.backAngleDeg !== undefined &&
        renderFootSegment(j.backAnkle, footSpec.backAngleDeg, accentHex, true)}

      {backDots.map((pt, i) => (
        <circle
          key={`bd-${i}`}
          cx={pt.x}
          cy={pt.y}
          r={1.4}
          fill="#0B0E14"
          stroke={accentHex}
          strokeWidth="0.9"
          opacity="0.5"
        />
      ))}

      {/* Subtle accent muscle glow under primary silhouette */}
      {glowFilterId && (
        <g filter={`url(#${glowFilterId})`} opacity="0.34" aria-hidden="true">
          {renderCapsule(j.shoulder, j.hip, 5.8, 4.1, accentHex, 'none', 1, 'glow-torso', 0)}
          {renderCapsule(j.hip, j.knee, 3.9, 2.7, accentHex, 'none', 0.85, 'glow-thigh', 0)}
          {renderCapsule(j.shoulder, j.elbow, 3.3, 2.4, accentHex, 'none', 0.85, 'glow-uarm', 0)}
        </g>
      )}

      {/* Primary anatomical tapered capsule limbs & torso */}
      <g>
        {renderCapsule(j.hip, j.knee, 3.9, 2.7, '#1B2432', accentHex, 0.98, 'f-thigh', 1.1)}
        {renderCapsule(j.knee, j.ankle, 2.7, 1.8, '#1B2432', accentHex, 0.98, 'f-shin', 1.1)}
        {renderCapsule(j.shoulder, j.hip, 5.6, 3.9, accentHex, '#0B0E14', 0.24, 'f-torso-tint', 0)}
        {renderCapsule(j.shoulder, j.hip, 5.6, 3.9, '#16202E', accentHex, 0.96, 'f-torso', 1.25)}
        {renderCapsule(j.shoulder, j.hip, 4.0, 2.5, accentHex, 'none', 0.22, 'f-torso-muscle', 0)}
        {renderCapsule(j.shoulder, j.neck, 2.3, 1.9, '#16202E', accentHex, 0.95, 'f-neck', 0.9)}
        {renderCapsule(j.shoulder, j.elbow, 3.2, 2.3, '#1B2432', accentHex, 0.98, 'f-uarm', 1.1)}
        {renderCapsule(j.elbow, j.wrist, 2.3, 1.6, '#1B2432', accentHex, 0.98, 'f-farm', 1.1)}
        {/* Subtle inner anatomical highlight lines */}
        <line
          x1={j.shoulder.x}
          y1={j.shoulder.y}
          x2={j.hip.x}
          y2={j.hip.y}
          stroke={accentHex}
          strokeWidth="1.2"
          strokeLinecap="round"
          opacity="0.65"
        />
        <line
          x1={j.shoulder.x}
          y1={j.shoulder.y}
          x2={j.elbow.x}
          y2={j.elbow.y}
          stroke={accentHex}
          strokeWidth="0.95"
          strokeLinecap="round"
          opacity="0.55"
        />
        <line
          x1={j.hip.x}
          y1={j.hip.y}
          x2={j.knee.x}
          y2={j.knee.y}
          stroke={accentHex}
          strokeWidth="0.95"
          strokeLinecap="round"
          opacity="0.55"
        />
      </g>

      {footSpec && footSpec.angleDeg !== undefined &&
        renderFootSegment(j.ankle, footSpec.angleDeg, accentHex)}

      {/* Optional highlight rings (subtle pulse respecting reduced motion) */}
      {Array.from(highlights).map((key) => {
        const pt = j[key];
        if (!pt) {
          return null;
        }
        return (
          <circle
            key={`hl-${key}`}
            cx={pt.x}
            cy={pt.y}
            r={key === 'head' ? 8.5 : 5.4}
            fill={accentHex}
            fillOpacity="0.18"
            stroke={accentHex}
            strokeWidth="1.15"
            strokeOpacity="0.85"
            className={animateHighlights ? 'animate-pulse motion-reduce:animate-none' : undefined}
          />
        );
      })}

      {/* Joint pivot dots */}
      {primaryJointKeys.map((key) => {
        const pt = j[key];
        if (!pt) {
          return null;
        }
        return (
          <circle
            key={`jt-${key}`}
            cx={pt.x}
            cy={pt.y}
            r={key === 'shoulder' || key === 'hip' ? 2.1 : 1.75}
            fill="#090B0E"
            stroke={accentHex}
            strokeWidth="1.15"
          />
        );
      })}

      {/* Head */}
      <circle
        cx={j.head.x}
        cy={j.head.y}
        r={5.5}
        fill="#131B26"
        stroke={accentHex}
        strokeWidth="1.7"
      />
      <circle
        cx={j.head.x - 1.4}
        cy={j.head.y - 1.6}
        r={1.7}
        fill={accentHex}
        opacity="0.22"
        aria-hidden="true"
      />
    </g>
  );
}

interface FramePanelProps {
  frame: DiagramFrame;
  defaultLabel: string;
  spec: ExerciseDiagramSpec;
  accentHex: string;
  markerPrefix: string;
  compact: boolean;
  showArrows?: boolean;
  showGuides?: boolean;
  progressT?: number;
  ghostJoints?: PoseJoints;
}

function FramePanel({
  frame,
  defaultLabel,
  spec,
  accentHex,
  markerPrefix,
  compact,
  showArrows = true,
  showGuides = false,
  progressT,
  ghostJoints,
}: FramePanelProps) {
  const label = frame.label ?? defaultLabel;
  const arrows = showArrows ? frame.arrows ?? [] : [];
  const glowFilterId = `glow-${markerPrefix}`;

  return (
    <div className="overflow-hidden rounded-xl border border-border-dim bg-[#0B0E14]">
      <div
        className={`flex items-center justify-between border-b border-border-dim/80 bg-canvas/95 font-mono font-semibold uppercase tracking-wider text-ink-muted ${
          compact ? 'px-2 py-1 text-xs' : 'px-3 py-1.5 text-xs'
        }`}
      >
        <span className="truncate">{label}</span>
        {progressT !== undefined ? (
          <div className="ml-2 flex items-center gap-1.5" aria-hidden="true">
            <div className="relative h-1 w-12 overflow-hidden rounded-full bg-border-dim">
              <div
                className="h-full rounded-full"
                style={{
                  width: `${Math.round(progressT * 100)}%`,
                  backgroundColor: accentHex,
                }}
              />
            </div>
          </div>
        ) : (
          <span
            aria-hidden="true"
            className="ml-1.5 h-1.5 w-1.5 shrink-0 rounded-full opacity-85"
            style={{ backgroundColor: accentHex }}
          />
        )}
      </div>

      <svg
        viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
        className={`block w-full ${compact ? 'h-auto max-h-[112px]' : 'h-auto'}`}
        role="img"
        aria-label={`${label} biomechanical diagram`}
      >
        <defs>
          <filter id={glowFilterId} x="-35%" y="-35%" width="170%" height="170%">
            <feGaussianBlur stdDeviation="2.0" />
          </filter>
          {arrows.map((arrow, idx) => {
            const color = resolveArrowColor(arrow.color, accentHex);
            const markerId = `${markerPrefix}-${idx}`;
            return (
              <Fragment key={`defs-${markerId}`}>
                <marker
                  id={markerId}
                  viewBox="0 0 8 8"
                  refX="6.5"
                  refY="4"
                  markerWidth="5.2"
                  markerHeight="5.2"
                  orient="auto"
                >
                  <path d="M 1 1.2 L 6.8 4 L 1 6.8 z" fill={color} />
                </marker>
                {arrow.bidirectional && (
                  <marker
                    id={`${markerId}-start`}
                    viewBox="0 0 8 8"
                    refX="1.5"
                    refY="4"
                    markerWidth="5.2"
                    markerHeight="5.2"
                    orient="auto"
                  >
                    <path d="M 7 1.2 L 1.2 4 L 7 6.8 z" fill={color} />
                  </marker>
                )}
              </Fragment>
            );
          })}
        </defs>

        {renderBlueprintGrid()}

        {/* Floor line at groundY = 102 */}
        <line
          x1={6}
          y1={spec.groundY}
          x2={VIEW_W - 6}
          y2={spec.groundY}
          stroke="#334155"
          strokeWidth="1.2"
          strokeDasharray="4 3"
        />

        {renderProps(spec.props, spec.groundY, frame.joints, showGuides)}
        {ghostJoints && renderGhostPose(ghostJoints, accentHex)}
        {renderSkeleton(frame, accentHex, spec.props?.foot, false, glowFilterId)}
        {showArrows && renderArrows(frame.arrows, markerPrefix, accentHex)}
        {showGuides && renderAnnotations(spec.props?.annotations)}
      </svg>
    </div>
  );
}

type PoseViewMode = 'animate' | 'start' | 'peak';

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function ExerciseDiagram({
  spec,
  accent = 'sa',
  compact = false,
  interactive = false,
  className = '',
}: ExerciseDiagramProps) {
  const reactId = useId();
  const safeId = reactId.replace(/[^a-zA-Z0-9_-]/g, '');
  const accentHex = ACCENT_HEX[accent];
  const containerRef = useRef<HTMLDivElement | null>(null);

  const [viewMode, setViewMode] = useState<PoseViewMode>(() =>
    interactive && !prefersReducedMotion() ? 'animate' : 'start'
  );
  const [showGuides, setShowGuides] = useState(false);
  const [isVisible, setIsVisible] = useState(true);
  const [animT, setAnimT] = useState(0);

  const hasGuides = Boolean(
    spec.props?.comPlumb || (spec.props?.annotations && spec.props.annotations.length > 0)
  );

  useEffect(() => {
    setViewMode(interactive && !prefersReducedMotion() ? 'animate' : 'start');
    setShowGuides(false);
    setAnimT(0);
  }, [spec, interactive]);

  // Pause rAF loop automatically when off-screen
  useEffect(() => {
    if (!interactive || typeof IntersectionObserver === 'undefined') {
      return;
    }
    const el = containerRef.current;
    if (!el) return;
    const observer = new IntersectionObserver(
      (entries) => {
        setIsVisible(entries.some((entry) => entry.isIntersecting));
      },
      { threshold: 0.05 }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [interactive]);

  // Rigid-bone FK ping-pong loop (respects prefers-reduced-motion & hidden tabs)
  useEffect(() => {
    if (!interactive || viewMode !== 'animate' || !isVisible || prefersReducedMotion()) {
      return;
    }
    let rafId = 0;
    let startMs: number | null = null;
    let disposed = false;

    const tick = (nowMs: number) => {
      if (disposed) return;
      if (document.visibilityState === 'hidden') {
        startMs = null;
        return;
      }
      if (startMs === null) startMs = nowMs;
      setAnimT(pingPongPhase(nowMs - startMs, 2800));
      rafId = window.requestAnimationFrame(tick);
    };

    const onVis = () => {
      if (document.visibilityState === 'visible' && !disposed) {
        startMs = null;
        window.cancelAnimationFrame(rafId);
        rafId = window.requestAnimationFrame(tick);
      }
    };

    rafId = window.requestAnimationFrame(tick);
    document.addEventListener('visibilitychange', onVis);
    return () => {
      disposed = true;
      window.cancelAnimationFrame(rafId);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [interactive, viewMode, isVisible, spec]);

  const effectiveGuides = interactive ? showGuides : false;

  const viewModes: Array<{ id: PoseViewMode; label: string }> = [
    { id: 'animate', label: 'Animate' },
    { id: 'start', label: 'Start' },
    { id: 'peak', label: 'Peak' },
  ];

  const activeFrame =
    viewMode === 'animate'
      ? buildFkFrame(spec, animT)
      : viewMode === 'start'
        ? spec.frames[0]
        : spec.frames[1];

  const ghostJoints =
    viewMode === 'animate'
      ? animT >= 0.5
        ? spec.frames[0].joints
        : spec.frames[1].joints
      : undefined;

  return (
    <div ref={containerRef} className={className}>
      {interactive && (
        <div className="mb-2 flex items-center justify-between gap-2">
          <div
            role="group"
            aria-label="Diagram pose view"
            className="inline-flex rounded-xl border border-border-dim bg-canvas p-0.5"
          >
            {viewModes.map((mode) => {
              const active = viewMode === mode.id;
              return (
                <button
                  key={mode.id}
                  type="button"
                  onClick={() => setViewMode(mode.id)}
                  aria-pressed={active}
                  className={`min-h-[44px] rounded-lg px-2.5 text-xs font-bold transition active:scale-[0.97] ${
                    active
                      ? 'bg-surface-raised text-ink'
                      : 'text-ink-dim hover:text-ink-muted'
                  }`}
                >
                  {mode.label}
                </button>
              );
            })}
          </div>

          {hasGuides && (
            <button
              type="button"
              onClick={() => setShowGuides((prev) => !prev)}
              aria-pressed={showGuides}
              className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border px-3 text-xs font-bold transition active:scale-[0.97] ${
                showGuides
                  ? 'border-border-dim bg-surface-raised text-ink'
                  : 'border-border-dim/80 bg-canvas text-ink-dim hover:text-ink-muted'
              }`}
              style={showGuides ? { borderColor: `${accentHex}88` } : undefined}
            >
              <span
                aria-hidden="true"
                className="h-1.5 w-1.5 shrink-0 rounded-full transition"
                style={{
                  backgroundColor: showGuides ? accentHex : '#64748B',
                }}
              />
              <span>Guides</span>
            </button>
          )}
        </div>
      )}

      {interactive ? (
        <div className="mx-auto max-w-[344px]">
          <FramePanel
            frame={activeFrame}
            defaultLabel={
              viewMode === 'animate'
                ? animT >= 0.5
                  ? spec.frames[1].label ?? 'Peak'
                  : spec.frames[0].label ?? 'Start'
                : viewMode === 'start'
                  ? 'Start'
                  : 'Peak'
            }
            spec={spec}
            accentHex={accentHex}
            markerPrefix={`ed-${safeId}-${viewMode}`}
            compact={false}
            showArrows
            showGuides={effectiveGuides}
            progressT={viewMode === 'animate' ? animT : undefined}
            ghostJoints={ghostJoints}
          />
        </div>
      ) : (
        <div
          className={`relative grid grid-cols-2 items-stretch ${
            compact ? 'gap-1.5' : 'gap-2'
          }`}
        >
          <FramePanel
            frame={spec.frames[0]}
            defaultLabel="Start"
            spec={spec}
            accentHex={accentHex}
            markerPrefix={`ed-${safeId}-f0`}
            compact={compact}
            showGuides={effectiveGuides}
          />

          <span
            aria-hidden="true"
            className={`pointer-events-none absolute left-1/2 z-10 flex h-5 w-5 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-border-dim bg-surface text-xs font-bold text-ink-muted shadow-sm ${
              compact ? 'top-[calc(50%+10px)]' : 'top-[calc(50%+12px)]'
            }`}
          >
            →
          </span>

          <FramePanel
            frame={spec.frames[1]}
            defaultLabel="Hold"
            spec={spec}
            accentHex={accentHex}
            markerPrefix={`ed-${safeId}-f1`}
            compact={compact}
            showGuides={effectiveGuides}
          />
        </div>
      )}
    </div>
  );
}

export default ExerciseDiagram;

