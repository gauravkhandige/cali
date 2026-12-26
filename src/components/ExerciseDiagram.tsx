import { Fragment, useId, type ReactNode } from 'react';
import type {
  DiagramFrame,
  DiagramProps,
  ExerciseDiagramSpec,
  MotionArrow,
  Point,
  PoseJoints,
} from '../types/training';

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

function renderProps(props: DiagramProps | undefined, groundY: number, joints: PoseJoints) {
  if (!props) {
    return null;
  }

  const elements: ReactNode[] = [];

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
    const legTopY = y + h;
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
          height={h}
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
            fontSize="7"
            fontWeight="700"
            textAnchor="middle"
            style={{ paintOrder: 'stroke', stroke: '#0B0E14', strokeWidth: 2.5 }}
          >
            {arrow.label}
          </text>
        )}
      </g>
    );
  });
}

function renderSkeleton(
  frame: DiagramFrame,
  accentHex: string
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

  return (
    <g>
      {/* Back limbs for 3/4 depth */}
      <g
        opacity="0.55"
        stroke={accentHex}
        strokeWidth="2.8"
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      >
        {hasBackArm && (
          <polyline
            points={[
              `${backShoulder.x},${backShoulder.y}`,
              j.backElbow ? `${j.backElbow.x},${j.backElbow.y}` : '',
              j.backWrist ? `${j.backWrist.x},${j.backWrist.y}` : '',
            ]
              .filter(Boolean)
              .join(' ')}
          />
        )}
        {hasBackLeg && (
          <polyline
            points={[
              `${backHip.x},${backHip.y}`,
              j.backKnee ? `${j.backKnee.x},${j.backKnee.y}` : '',
              j.backAnkle ? `${j.backAnkle.x},${j.backAnkle.y}` : '',
            ]
              .filter(Boolean)
              .join(' ')}
          />
        )}
      </g>

      {backDots.map((pt, i) => (
        <circle
          key={`bd-${i}`}
          cx={pt.x}
          cy={pt.y}
          r={1.7}
          fill="#0B0E14"
          stroke={accentHex}
          strokeWidth="1.2"
          opacity="0.55"
        />
      ))}

      {/* Primary skeleton limbs */}
      <g
        stroke={accentHex}
        strokeWidth="3.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      >
        <line x1={j.shoulder.x} y1={j.shoulder.y} x2={j.hip.x} y2={j.hip.y} />
        <line
          x1={j.shoulder.x}
          y1={j.shoulder.y}
          x2={j.neck.x}
          y2={j.neck.y}
          strokeWidth="2.8"
        />
        <polyline
          points={`${j.shoulder.x},${j.shoulder.y} ${j.elbow.x},${j.elbow.y} ${j.wrist.x},${j.wrist.y}`}
        />
        <polyline
          points={`${j.hip.x},${j.hip.y} ${j.knee.x},${j.knee.y} ${j.ankle.x},${j.ankle.y}`}
        />
      </g>

      {/* Optional highlight rings */}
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
            r={key === 'head' ? 8.5 : 5}
            fill={accentHex}
            fillOpacity="0.2"
            stroke={accentHex}
            strokeWidth="1.2"
            strokeOpacity="0.85"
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
            r={2.2}
            fill="#090B0E"
            stroke={accentHex}
            strokeWidth="1.35"
          />
        );
      })}

      {/* Head */}
      <circle
        cx={j.head.x}
        cy={j.head.y}
        r={5.5}
        fill="#0B0E14"
        stroke={accentHex}
        strokeWidth="2.1"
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
}

function FramePanel({
  frame,
  defaultLabel,
  spec,
  accentHex,
  markerPrefix,
  compact,
}: FramePanelProps) {
  const label = frame.label ?? defaultLabel;
  const arrows = frame.arrows ?? [];

  return (
    <div className="overflow-hidden rounded-lg border border-border-dim bg-[#0B0E14]">
      <div
        className={`flex items-center justify-between border-b border-border-dim/80 bg-canvas/90 font-mono font-semibold uppercase tracking-wider text-ink-muted ${
          compact ? 'px-1.5 py-0.5 text-[9px]' : 'px-2 py-1 text-[10px]'
        }`}
      >
        <span className="truncate">{label}</span>
        <span
          aria-hidden="true"
          className="ml-1.5 h-1.5 w-1.5 shrink-0 rounded-full opacity-80"
          style={{ backgroundColor: accentHex }}
        />
      </div>

      <svg
        viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
        className={`block w-full ${compact ? 'h-auto max-h-[104px]' : 'h-auto'}`}
        role="img"
        aria-label={`${label} form diagram`}
      >
        <defs>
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

        {renderProps(spec.props, spec.groundY, frame.joints)}
        {renderSkeleton(frame, accentHex)}
        {renderArrows(frame.arrows, markerPrefix, accentHex)}
      </svg>
    </div>
  );
}

export function ExerciseDiagram({
  spec,
  accent = 'sa',
  compact = false,
  className = '',
}: ExerciseDiagramProps) {
  const reactId = useId();
  const safeId = reactId.replace(/[^a-zA-Z0-9_-]/g, '');
  const accentHex = ACCENT_HEX[accent];

  return (
    <div
      className={`relative grid grid-cols-2 items-stretch ${
        compact ? 'gap-1.5' : 'gap-2'
      } ${className}`}
    >
      <FramePanel
        frame={spec.frames[0]}
        defaultLabel="Start"
        spec={spec}
        accentHex={accentHex}
        markerPrefix={`ed-${safeId}-f0`}
        compact={compact}
      />

      <span
        aria-hidden="true"
        className={`pointer-events-none absolute left-1/2 z-10 flex h-5 w-5 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-border-dim bg-surface text-[11px] font-bold text-ink-muted shadow-sm ${
          compact ? 'top-[calc(50%+8px)]' : 'top-[calc(50%+11px)]'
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
      />
    </div>
  );
}

export default ExerciseDiagram;
