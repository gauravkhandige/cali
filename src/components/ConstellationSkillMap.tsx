import { useMemo, useState } from 'react';
import { SKILL_LADDERS, SKILL_LADDER_ORDER } from '../data/skillLadders';
import type { AthleteProfile, SkillId } from '../types/training';
import { tickHaptic } from '../utils/haptics';

export interface ConstellationSkillMapProps {
  profile: AthleteProfile;
  selectedSkillId: SkillId;
  onSelectSkill: (skillId: SkillId) => void;
}

type LaneFilter = 'all' | 'push' | 'pull';
type BaseNodeId = 'base_push' | 'base_core' | 'base_pull';
type NodeId = SkillId | BaseNodeId;

interface BaseNodeDef {
  id: BaseNodeId;
  label: string;
  subLabel: string;
  lane: 'push' | 'core' | 'pull';
}

interface SkillNodeMeta {
  skillId: SkillId;
  label: string;
  shortLabel: string;
  lane: 'push' | 'pull';
}

interface Point {
  x: number;
  y: number;
}

interface HierarchyEdge {
  id: string;
  from: NodeId;
  to: NodeId;
  kind: 'prereq' | 'carryover' | 'cross';
  label?: string;
  /** Visible only when either endpoint is selected (used for cross-lane bridges). */
  focusOnly?: boolean;
}

const BASE_NODES: Record<BaseNodeId, BaseNodeDef> = {
  base_push: {
    id: 'base_push',
    label: 'Push Base',
    subLabel: 'Support · Wrists',
    lane: 'push',
  },
  base_core: {
    id: 'base_core',
    label: 'Core / Hollow',
    subLabel: 'PPT · Comp.',
    lane: 'core',
  },
  base_pull: {
    id: 'base_pull',
    label: 'Pull Base',
    subLabel: 'Hang · Scap',
    lane: 'pull',
  },
};

export const SKILL_NODE_META: Record<SkillId, SkillNodeMeta> = {
  handstand: { skillId: 'handstand', label: 'Handstand', shortLabel: 'HS', lane: 'push' },
  hspu: { skillId: 'hspu', label: 'HSPU', shortLabel: 'HSPU', lane: 'push' },
  press_hs: { skillId: 'press_hs', label: 'Press-to-HS', shortLabel: 'Press', lane: 'push' },
  planche: { skillId: 'planche', label: 'Planche', shortLabel: 'Planche', lane: 'push' },
  muscle_up: { skillId: 'muscle_up', label: 'Muscle-Up', shortLabel: 'MU', lane: 'pull' },
  back_lever: { skillId: 'back_lever', label: 'Back Lever', shortLabel: 'BL', lane: 'pull' },
  front_lever: { skillId: 'front_lever', label: 'Front Lever', shortLabel: 'FL', lane: 'pull' },
};

/**
 * OG2 5-Tier Biomechanical Hierarchy (matte OLED, zero boxed tier pills):
 *   T1 Foundation: Push Base · Core / Hollow · Pull Base (unboxed anchors)
 *   T2 Entry:      Handstand
 *   T3 Unlocks:    HSPU · Press-to-HS (Pike/Tuck) · Back Lever · Muscle-Up
 *   T4 Torque:     Front Lever
 *   T5 Apex:       Planche (upstream HSPU + Press carryover)
 */
export const HIERARCHY_EDGES: HierarchyEdge[] = [
  // Push lane
  { id: 'bp_hs', from: 'base_push', to: 'handstand', kind: 'prereq', label: 'Balance' },
  { id: 'bp_press', from: 'base_push', to: 'press_hs', kind: 'prereq', label: 'Push stack' },
  { id: 'bp_pl', from: 'base_push', to: 'planche', kind: 'prereq', label: 'SA lean' },
  { id: 'bc_press', from: 'base_core', to: 'press_hs', kind: 'prereq', label: 'Compression' },
  { id: 'bc_pl', from: 'base_core', to: 'planche', kind: 'prereq', label: 'Hollow PPT' },
  { id: 'hs_hspu', from: 'handstand', to: 'hspu', kind: 'prereq', label: 'Vertical press' },
  { id: 'hs_press', from: 'handstand', to: 'press_hs', kind: 'prereq', label: 'Stacked line' },
  { id: 'hspu_pl', from: 'hspu', to: 'planche', kind: 'carryover', label: 'Delt armor' },
  { id: 'press_pl', from: 'press_hs', to: 'planche', kind: 'carryover', label: 'SA carryover' },

  // Pull lane
  { id: 'bpl_mu', from: 'base_pull', to: 'muscle_up', kind: 'prereq', label: 'High pull' },
  { id: 'bpl_bl', from: 'base_pull', to: 'back_lever', kind: 'prereq', label: 'Shoulder ext.' },
  { id: 'bpl_fl', from: 'base_pull', to: 'front_lever', kind: 'prereq', label: 'Scap pull' },
  { id: 'bc_bl', from: 'base_core', to: 'back_lever', kind: 'prereq', label: 'Bodyline' },
  { id: 'bc_fl', from: 'base_core', to: 'front_lever', kind: 'prereq', label: 'Hollow tension' },
  { id: 'bl_fl', from: 'back_lever', to: 'front_lever', kind: 'carryover', label: 'Tendon + line' },

  // Cross-lane focused hints
  { id: 'bl_pl_cross', from: 'back_lever', to: 'planche', kind: 'cross', label: 'Tendon gate', focusOnly: true },
  { id: 'mu_bp_cross', from: 'muscle_up', to: 'base_push', kind: 'cross', label: 'Dip lockout', focusOnly: true },
];

export const UPSTREAM_PREREQS: Record<SkillId, NodeId[]> = {
  handstand: ['base_push'],
  hspu: ['handstand'],
  press_hs: ['handstand', 'base_core', 'base_push'],
  planche: ['base_push', 'base_core', 'hspu', 'press_hs'],
  muscle_up: ['base_pull'],
  back_lever: ['base_pull', 'base_core'],
  front_lever: ['base_pull', 'base_core', 'back_lever'],
};

interface LayoutConfig {
  viewWidth: number;
  viewHeight: number;
  baseWidth: number;
  baseHeight: number;
  nodeRadius: number;
  orbitRadius: number;
  baseCoords: Partial<Record<BaseNodeId, Point>>;
  skillCoords: Partial<Record<SkillId, Point>>;
  edgeRoutes: Record<string, Point[]>;
  edgeLabelPos?: Record<string, Point>;
}

const ALL_LAYOUT: LayoutConfig = {
  viewWidth: 360,
  viewHeight: 382,
  baseWidth: 88,
  baseHeight: 30,
  nodeRadius: 21,
  orbitRadius: 27,
  baseCoords: {
    base_push: { x: 74, y: 46 },
    base_core: { x: 186, y: 46 },
    base_pull: { x: 294, y: 46 },
  },
  skillCoords: {
    handstand: { x: 64, y: 114 },
    hspu: { x: 52, y: 188 },
    press_hs: { x: 128, y: 188 },
    back_lever: { x: 236, y: 188 },
    muscle_up: { x: 306, y: 188 },
    front_lever: { x: 264, y: 262 },
    planche: { x: 96, y: 334 },
  },
  edgeRoutes: {
    // Push lane
    bp_hs: [
      { x: 64, y: 61 },
      { x: 64, y: 91 },
    ],
    bp_press: [
      { x: 88, y: 61 },
      { x: 128, y: 108 },
      { x: 128, y: 165 },
    ],
    bp_pl: [
      { x: 76, y: 61 },
      { x: 92, y: 104 },
      { x: 92, y: 288 },
      { x: 92, y: 311 },
    ],
    bc_press: [
      { x: 168, y: 61 },
      { x: 168, y: 146 },
      { x: 143, y: 171 },
    ],
    bc_pl: [
      { x: 174, y: 61 },
      { x: 174, y: 298 },
      { x: 118, y: 330 },
    ],
    hs_hspu: [
      { x: 56, y: 136 },
      { x: 54, y: 165 },
    ],
    hs_press: [
      { x: 78, y: 130 },
      { x: 112, y: 172 },
    ],
    hspu_pl: [
      { x: 56, y: 210 },
      { x: 84, y: 314 },
    ],
    press_pl: [
      { x: 122, y: 210 },
      { x: 102, y: 312 },
    ],

    // Pull lane
    bpl_mu: [
      { x: 306, y: 61 },
      { x: 306, y: 165 },
    ],
    bpl_bl: [
      { x: 278, y: 61 },
      { x: 236, y: 108 },
      { x: 236, y: 165 },
    ],
    bpl_fl: [
      { x: 294, y: 61 },
      { x: 272, y: 104 },
      { x: 272, y: 220 },
      { x: 268, y: 239 },
    ],
    bc_bl: [
      { x: 202, y: 61 },
      { x: 202, y: 146 },
      { x: 221, y: 171 },
    ],
    bc_fl: [
      { x: 194, y: 61 },
      { x: 194, y: 242 },
      { x: 241, y: 260 },
    ],
    bl_fl: [
      { x: 242, y: 210 },
      { x: 256, y: 240 },
    ],

    // Cross-lane focused links
    bl_pl_cross: [
      { x: 219, y: 201 },
      { x: 184, y: 280 },
      { x: 118, y: 325 },
    ],
    mu_bp_cross: [
      { x: 306, y: 165 },
      { x: 306, y: 18 },
      { x: 74, y: 18 },
      { x: 74, y: 31 },
    ],
  },
  edgeLabelPos: {
    bl_pl_cross: { x: 184, y: 276 },
    mu_bp_cross: { x: 186, y: 18 },
  },
};

const PUSH_LAYOUT: LayoutConfig = {
  viewWidth: 360,
  viewHeight: 374,
  baseWidth: 112,
  baseHeight: 32,
  nodeRadius: 24,
  orbitRadius: 31,
  baseCoords: {
    base_push: { x: 104, y: 40 },
    base_core: { x: 256, y: 40 },
  },
  skillCoords: {
    handstand: { x: 104, y: 112 },
    hspu: { x: 76, y: 196 },
    press_hs: { x: 248, y: 196 },
    planche: { x: 176, y: 322 },
  },
  edgeRoutes: {
    bp_hs: [
      { x: 104, y: 56 },
      { x: 104, y: 86 },
    ],
    bp_press: [
      { x: 132, y: 56 },
      { x: 220, y: 118 },
      { x: 236, y: 173 },
    ],
    bp_pl: [
      { x: 74, y: 56 },
      { x: 26, y: 104 },
      { x: 26, y: 288 },
      { x: 150, y: 320 },
    ],
    bc_press: [
      { x: 268, y: 56 },
      { x: 268, y: 170 },
    ],
    bc_pl: [
      { x: 288, y: 56 },
      { x: 328, y: 104 },
      { x: 328, y: 288 },
      { x: 202, y: 320 },
    ],
    hs_hspu: [
      { x: 96, y: 136 },
      { x: 82, y: 170 },
    ],
    hs_press: [
      { x: 126, y: 126 },
      { x: 226, y: 184 },
    ],
    hspu_pl: [
      { x: 90, y: 218 },
      { x: 158, y: 304 },
    ],
    press_pl: [
      { x: 232, y: 216 },
      { x: 192, y: 302 },
    ],
  },
  edgeLabelPos: {
    bp_hs: { x: 104, y: 74 },
    hs_hspu: { x: 88, y: 154 },
    hs_press: { x: 180, y: 152 },
    bc_press: { x: 268, y: 118 },
    hspu_pl: { x: 108, y: 270 },
    press_pl: { x: 238, y: 268 },
    bp_pl: { x: 70, y: 308 },
  },
};

const PULL_LAYOUT: LayoutConfig = {
  viewWidth: 360,
  viewHeight: 332,
  baseWidth: 112,
  baseHeight: 32,
  nodeRadius: 24,
  orbitRadius: 31,
  baseCoords: {
    base_core: { x: 104, y: 40 },
    base_pull: { x: 256, y: 40 },
  },
  skillCoords: {
    back_lever: { x: 118, y: 186 },
    muscle_up: { x: 270, y: 186 },
    front_lever: { x: 228, y: 274 },
  },
  edgeRoutes: {
    bpl_mu: [
      { x: 270, y: 56 },
      { x: 270, y: 160 },
    ],
    bpl_bl: [
      { x: 226, y: 56 },
      { x: 138, y: 122 },
      { x: 126, y: 161 },
    ],
    bpl_fl: [
      { x: 244, y: 56 },
      { x: 214, y: 112 },
      { x: 214, y: 222 },
      { x: 224, y: 248 },
    ],
    bc_bl: [
      { x: 96, y: 56 },
      { x: 96, y: 160 },
    ],
    bc_fl: [
      { x: 74, y: 56 },
      { x: 40, y: 106 },
      { x: 40, y: 244 },
      { x: 202, y: 274 },
    ],
    bl_fl: [
      { x: 138, y: 202 },
      { x: 208, y: 260 },
    ],
  },
  edgeLabelPos: {
    bpl_mu: { x: 270, y: 112 },
    bc_bl: { x: 96, y: 112 },
    bpl_bl: { x: 162, y: 98 },
    bpl_fl: { x: 240, y: 196 },
    bc_fl: { x: 98, y: 262 },
    bl_fl: { x: 158, y: 242 },
  },
};

function pointsToSvgPath(points: Point[]): string {
  if (points.length === 0) return '';
  return points.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x} ${p.y}`).join(' ');
}

function getPolylineMidpoint(points: Point[]): { x: number; y: number; angleDeg: number } | null {
  if (points.length < 2) return null;
  let total = 0;
  const segLens: number[] = [];
  for (let i = 0; i < points.length - 1; i++) {
    const len = Math.hypot(points[i + 1].x - points[i].x, points[i + 1].y - points[i].y);
    segLens.push(len);
    total += len;
  }
  if (total < 1) return null;
  const half = total / 2;
  let walked = 0;
  for (let i = 0; i < segLens.length; i++) {
    const len = segLens[i];
    if (walked + len >= half) {
      const t = len > 0 ? (half - walked) / len : 0;
      const a = points[i];
      const b = points[i + 1];
      return {
        x: a.x + (b.x - a.x) * t,
        y: a.y + (b.y - a.y) * t,
        angleDeg: (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI,
      };
    }
    walked += len;
  }
  return null;
}

function getUpstreamChain(skillId: SkillId): {
  nodes: Set<NodeId>;
  edges: Set<string>;
} {
  const nodes = new Set<NodeId>([skillId]);
  const edges = new Set<string>();
  const queue: NodeId[] = [skillId];

  while (queue.length > 0) {
    const cur = queue.shift()!;
    if (cur in UPSTREAM_PREREQS) {
      const parents = UPSTREAM_PREREQS[cur as SkillId];
      for (const parent of parents) {
        for (const e of HIERARCHY_EDGES) {
          if (e.from === parent && e.to === cur && e.kind === 'prereq') {
            edges.add(e.id);
          }
        }
        if (!nodes.has(parent)) {
          nodes.add(parent);
          if (parent in UPSTREAM_PREREQS) {
            queue.push(parent);
          }
        }
      }
    }
  }

  // Also subtly highlight direct carryover edge feeding the selected skill
  for (const e of HIERARCHY_EDGES) {
    if (e.kind === 'carryover' && e.to === skillId) {
      edges.add(e.id);
      nodes.add(e.from);
    }
  }

  return { nodes, edges };
}

export function ConstellationSkillMap({
  profile,
  selectedSkillId,
  onSelectSkill,
}: ConstellationSkillMapProps) {
  const [laneFilter, setLaneFilter] = useState<LaneFilter>('all');

  const layout =
    laneFilter === 'push' ? PUSH_LAYOUT : laneFilter === 'pull' ? PULL_LAYOUT : ALL_LAYOUT;

  const { nodes: activeNodes, edges: activeEdges } = useMemo(
    () => getUpstreamChain(selectedSkillId),
    [selectedSkillId]
  );

  const visibleEdges = useMemo(() => {
    return HIERARCHY_EDGES.filter((edge) => {
      if (!layout.edgeRoutes[edge.id]) return false;
      if (edge.focusOnly) {
        return laneFilter === 'all' && (edge.from === selectedSkillId || edge.to === selectedSkillId);
      }
      return true;
    });
  }, [layout, laneFilter, selectedSkillId]);

  const masteredCount = SKILL_LADDER_ORDER.filter(
    (s) => (profile.evaluations[s]?.currentRung ?? 0) >= 7
  ).length;

  const handleSetLane = (next: LaneFilter) => {
    tickHaptic(12);
    setLaneFilter(next);
    if (next === 'push' && SKILL_NODE_META[selectedSkillId].lane !== 'push') {
      const target: SkillId =
        SKILL_NODE_META[profile.primaryGoal].lane === 'push' ? profile.primaryGoal : 'hspu';
      onSelectSkill(target);
    } else if (next === 'pull' && SKILL_NODE_META[selectedSkillId].lane !== 'pull') {
      const target: SkillId =
        SKILL_NODE_META[profile.primaryGoal].lane === 'pull' ? profile.primaryGoal : 'front_lever';
      onSelectSkill(target);
    }
  };

  const selectedPoint = layout.skillCoords[selectedSkillId];

  return (
    <section
      className="matte-panel overflow-hidden rounded-3xl p-3.5"
      aria-label="Skill progression hierarchy"
    >
      <div className="static-meta mb-2.5 flex items-center justify-between gap-2">
        <span className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
          Skill Tree
        </span>
        <span className="shrink-0 font-mono text-xs font-medium text-ink-dim tabular-nums">
          Tap a skill · {masteredCount}/7
        </span>
      </div>

      {/* All | Push | Pull Filter Pills */}
      <div
        role="tablist"
        aria-label="Filter skill tree by lane"
        className="mb-2.5 grid grid-cols-3 rounded-xl bg-canvas p-1 ring-1 ring-white/[0.06]"
      >
        {(
          [
            { id: 'all', label: 'All' },
            { id: 'push', label: 'Push' },
            { id: 'pull', label: 'Pull' },
          ] as Array<{ id: LaneFilter; label: string }>
        ).map((tab) => {
          const active = laneFilter === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => handleSetLane(tab.id)}
              className={`min-h-[44px] rounded-lg text-xs font-bold transition active:scale-[0.97] ${
                active
                  ? 'bg-surface-raised text-ink ring-1 ring-white/10'
                  : 'text-ink-dim hover:text-ink-muted'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Matte OLED Top-Down Hierarchy SVG */}
      <div className="overflow-hidden rounded-2xl border border-white/[0.06] bg-[#06080C]">
        <svg
          viewBox={`0 0 ${layout.viewWidth} ${layout.viewHeight}`}
          className="block h-auto w-full select-none"
          role="img"
          aria-label={
            laneFilter === 'all'
              ? 'Top-down calisthenics skill tree separating Push and Pull lanes'
              : `Expanded ${laneFilter} skill progression tree`
          }
        >
          <defs>
            <radialGradient id="csm-focus-halo" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#38BDF8" stopOpacity="0.24" />
              <stop offset="100%" stopColor="#38BDF8" stopOpacity="0" />
            </radialGradient>
            <filter id="csm-glow" x="-60%" y="-60%" width="220%" height="220%">
              <feGaussianBlur stdDeviation="2.8" result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
          </defs>

          {/* Subtle Push / Pull Split Eyebrows, T1–T5 Tier Guides & Divider in All View */}
          {laneFilter === 'all' && (
            <g aria-hidden="true">
              <text
                x="74"
                y="14"
                textAnchor="middle"
                fill="#64748B"
                fontSize="8.5"
                fontWeight="800"
                letterSpacing="1.6"
              >
                PUSH
              </text>
              <text
                x="294"
                y="14"
                textAnchor="middle"
                fill="#64748B"
                fontSize="8.5"
                fontWeight="800"
                letterSpacing="1.6"
              >
                PULL
              </text>
              {[
                { y: 76, label: 'T1' },
                { y: 148, label: 'T2' },
                { y: 224, label: 'T3' },
                { y: 298, label: 'T4' },
              ].map((tier) => (
                <g key={tier.label}>
                  <line
                    x1="20"
                    y1={tier.y}
                    x2="352"
                    y2={tier.y}
                    stroke="#FFFFFF"
                    strokeOpacity="0.035"
                    strokeWidth="1"
                  />
                  <text
                    x="10"
                    y={tier.y - 6}
                    textAnchor="start"
                    fill="#475569"
                    fontSize="7"
                    fontWeight="700"
                    letterSpacing="0.6"
                  >
                    {tier.label}
                  </text>
                </g>
              ))}
              <text
                x="10"
                y="350"
                textAnchor="start"
                fill="#475569"
                fontSize="7"
                fontWeight="700"
                letterSpacing="0.6"
              >
                T5
              </text>
              <line
                x1="186"
                y1="72"
                x2="186"
                y2="366"
                stroke="#1E2530"
                strokeWidth="1"
                strokeDasharray="3 5"
              />
            </g>
          )}

          {/* Soft glow halo strictly behind the selected skill node */}
          {selectedPoint && (
            <circle
              cx={selectedPoint.x}
              cy={selectedPoint.y}
              r={laneFilter === 'all' ? 48 : 56}
              fill="url(#csm-focus-halo)"
              aria-hidden="true"
            />
          )}

          {/* Straight / Geometric Prerequisite Edges with Midpoint Arrowheads */}
          <g aria-hidden="true">
            {visibleEdges.map((edge) => {
              const pts = layout.edgeRoutes[edge.id];
              const isHighlighted = activeEdges.has(edge.id) || Boolean(edge.focusOnly);
              const strokeColor = edge.focusOnly
                ? '#7DD3FC'
                : activeEdges.has(edge.id)
                  ? '#38BDF8'
                  : '#334155';
              const mid = getPolylineMidpoint(pts);

              return (
                <g key={edge.id}>
                  <path
                    d={pointsToSvgPath(pts)}
                    fill="none"
                    stroke={strokeColor}
                    strokeWidth={edge.focusOnly ? 1.4 : isHighlighted ? 2 : 1.15}
                    strokeDasharray={
                      edge.kind === 'cross'
                        ? '2.5 3.5'
                        : edge.kind === 'carryover'
                          ? '4 3.5'
                          : undefined
                    }
                    strokeLinejoin="round"
                    strokeLinecap="round"
                    opacity={edge.focusOnly ? 0.78 : isHighlighted ? 0.92 : 0.45}
                  />
                  {mid && edge.kind !== 'cross' && (
                    <polygon
                      points="-3.4,-2.6 4,0 -3.4,2.6"
                      fill={strokeColor}
                      opacity={isHighlighted ? 0.95 : 0.55}
                      transform={`translate(${mid.x.toFixed(1)}, ${mid.y.toFixed(1)}) rotate(${mid.angleDeg.toFixed(1)})`}
                    />
                  )}
                </g>
              );
            })}
          </g>

          {/* Borderless Edge Annotation Masks (non-clickable diagram labels) */}
          <g aria-hidden="true" style={{ cursor: 'default' }}>
            {visibleEdges.map((edge) => {
              const labelPt = layout.edgeLabelPos?.[edge.id];
              if (!labelPt || !edge.label || (laneFilter === 'all' && !edge.focusOnly)) {
                return null;
              }
              const isHighlighted = activeEdges.has(edge.id) || Boolean(edge.focusOnly);
              return (
                <g key={`${edge.id}-lbl`}>
                  <rect
                    x={labelPt.x - edge.label.length * 2.5 - 3}
                    y={labelPt.y - 5.5}
                    width={edge.label.length * 5 + 6}
                    height="11"
                    rx="2"
                    fill="#06080C"
                    stroke="none"
                  />
                  <text
                    x={labelPt.x}
                    y={labelPt.y + 2.5}
                    textAnchor="middle"
                    fill={isHighlighted || edge.focusOnly ? '#94A3B8' : '#64748B'}
                    fontSize="7"
                    fontWeight="600"
                    fontFamily="system-ui, sans-serif"
                  >
                    {edge.label}
                  </text>
                </g>
              );
            })}
          </g>

          {/* Non-Clickable Foundation Root Anchors (plain typography + baseline rule, zero button box) */}
          <g aria-hidden="true" style={{ cursor: 'default' }}>
            {(Object.keys(layout.baseCoords) as BaseNodeId[]).map((baseId) => {
              const pt = layout.baseCoords[baseId]!;
              const def = BASE_NODES[baseId];
              const isActive = activeNodes.has(baseId);
              const w = layout.baseWidth;
              const h = layout.baseHeight;
              const baseY = pt.y + h / 2 - 0.5;
              return (
                <g key={baseId} opacity={isActive ? 1 : 0.72}>
                  <line
                    x1={pt.x - w / 2 + 8}
                    y1={baseY}
                    x2={pt.x + w / 2 - 8}
                    y2={baseY}
                    stroke={isActive ? '#38BDF8' : '#263041'}
                    strokeOpacity={isActive ? 0.55 : 0.9}
                    strokeWidth={isActive ? 1.2 : 1}
                    strokeDasharray={isActive ? undefined : '2.5 3'}
                    strokeLinecap="round"
                  />
                  {isActive && (
                    <circle
                      cx={pt.x}
                      cy={baseY}
                      r="1.9"
                      fill="#38BDF8"
                    />
                  )}
                  <text
                    x={pt.x}
                    y={pt.y - 3}
                    textAnchor="middle"
                    fill={isActive ? '#CBD5E1' : '#7C8B9E'}
                    fontSize={laneFilter === 'all' ? '8.5' : '9.5'}
                    fontWeight="700"
                    letterSpacing="0.2"
                    fontFamily="system-ui, sans-serif"
                  >
                    {def.label}
                  </text>
                  <text
                    x={pt.x}
                    y={pt.y + 7.5}
                    textAnchor="middle"
                    fill="#64748B"
                    fontSize={laneFilter === 'all' ? '6.6' : '7.4'}
                    fontWeight="500"
                    fontFamily="system-ui, sans-serif"
                  >
                    {def.subLabel}
                  </text>
                </g>
              );
            })}
          </g>

          {/* Clickable Skill Nodes with Orbital Rung Dots (Zero Tier Tags) */}
          {(Object.keys(layout.skillCoords) as SkillId[]).map((skillId) => {
            const pt = layout.skillCoords[skillId]!;
            const meta = SKILL_NODE_META[skillId];
            const ev = profile.evaluations[skillId];
            const currentRung = ev?.currentRung ?? 0;
            const totalRungs = SKILL_LADDERS[skillId]?.rungs.length ?? 8;
            const isSelected = skillId === selectedSkillId;
            const isUpstream = activeNodes.has(skillId);
            const isPrimary = profile.primaryGoal === skillId;
            const isMastered = currentRung >= totalRungs - 1;
            const pct = Math.min(1, Math.max(0, currentRung / (totalRungs - 1)));
            const r = layout.nodeRadius;
            const circumference = 2 * Math.PI * r;
            const strokeColor = isMastered
              ? '#22C55E'
              : isSelected || isUpstream
                ? '#38BDF8'
                : '#475569';

            const orbitDots = Array.from({ length: totalRungs }, (_, idx) => {
              const angle = (-90 + (idx * 360) / totalRungs) * (Math.PI / 180);
              return {
                cx: pt.x + Math.cos(angle) * layout.orbitRadius,
                cy: pt.y + Math.sin(angle) * layout.orbitRadius,
                state: idx < currentRung ? 'done' : idx === currentRung ? 'active' : 'locked',
              };
            });

            return (
              <g
                key={skillId}
                role="button"
                tabIndex={0}
                aria-label={`${meta.label}, Step ${currentRung + 1} of ${totalRungs}${
                  isPrimary ? ', Primary Goal' : ''
                }`}
                onClick={() => {
                  tickHaptic(12);
                  onSelectSkill(skillId);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    tickHaptic(12);
                    onSelectSkill(skillId);
                  }
                }}
                className="csm-node group cursor-pointer"
                opacity={isSelected ? 1 : isUpstream ? 0.94 : 0.8}
              >
                {/* Keyboard focus-visible circular ring */}
                <circle
                  cx={pt.x}
                  cy={pt.y}
                  r={layout.orbitRadius + 5}
                  fill="none"
                  stroke="#38BDF8"
                  strokeWidth="1.6"
                  strokeDasharray="3 3"
                  className="pointer-events-none opacity-0 transition-opacity group-focus-visible:opacity-95"
                  aria-hidden="true"
                />

                {/* Orbital progression dots */}
                {orbitDots.map((dot, idx) => (
                  <circle
                    key={`${skillId}-o${idx}`}
                    cx={dot.cx}
                    cy={dot.cy}
                    r={dot.state === 'active' && isSelected ? 2.4 : 1.4}
                    fill={
                      dot.state === 'done'
                        ? isSelected
                          ? '#22C55E'
                          : '#334155'
                        : dot.state === 'active'
                          ? isSelected || isUpstream
                            ? '#38BDF8'
                            : '#475569'
                          : '#1E2530'
                    }
                  />
                ))}

                {/* Circle backing */}
                <circle
                  cx={pt.x}
                  cy={pt.y}
                  r={r}
                  fill={isSelected ? '#0F1622' : '#111824'}
                  stroke={isSelected ? '#1E2A3A' : '#263143'}
                  strokeWidth="2"
                />
                {/* Progress arc (glow strictly on selected node) */}
                <circle
                  cx={pt.x}
                  cy={pt.y}
                  r={r}
                  fill="none"
                  stroke={strokeColor}
                  strokeWidth={isSelected ? '2.6' : isUpstream ? '2.2' : '1.8'}
                  strokeLinecap="round"
                  strokeDasharray={circumference}
                  strokeDashoffset={circumference * (1 - Math.max(0.08, pct))}
                  transform={`rotate(-90 ${pt.x} ${pt.y})`}
                  filter={isSelected ? 'url(#csm-glow)' : undefined}
                />

                {/* Label inside star */}
                <text
                  x={pt.x}
                  y={pt.y - 1}
                  textAnchor="middle"
                  fill={isSelected ? '#F1F5F9' : '#CBD5E1'}
                  fontSize={
                    meta.shortLabel.length > 5
                      ? laneFilter === 'all'
                        ? '7.2'
                        : '8.4'
                      : laneFilter === 'all'
                        ? '9'
                        : '10.5'
                  }
                  fontWeight="800"
                  fontFamily="system-ui, sans-serif"
                >
                  {meta.shortLabel}
                </text>
                <text
                  x={pt.x}
                  y={pt.y + 10}
                  textAnchor="middle"
                  fill={isMastered ? '#22C55E' : isSelected ? '#38BDF8' : '#7C8B9E'}
                  fontSize="7.4"
                  fontWeight="700"
                  fontFamily="ui-monospace, monospace"
                >
                  {currentRung + 1}/{totalRungs}
                </text>

                {/* Primary goal label (unboxed plain micro-text) */}
                {isPrimary && (
                  <text
                    x={pt.x}
                    y={pt.y + layout.orbitRadius + 11}
                    textAnchor="middle"
                    fill={isSelected ? '#38BDF8' : '#94A3B8'}
                    fontSize="6.6"
                    fontWeight="800"
                    letterSpacing="1"
                    fontFamily="system-ui, sans-serif"
                    aria-hidden="true"
                  >
                    FOCUS
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      </div>

      {/* Minimal Static Legend */}
      <div className="static-meta mt-2.5 flex items-center justify-between gap-2 border-t border-white/[0.06] px-1 pt-2.5 text-xs text-ink-dim">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-done" aria-hidden="true" />
          Mastered
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-sa" aria-hidden="true" />
          Active Path
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-[#334155]" aria-hidden="true" />
          Locked
        </span>
      </div>
    </section>
  );
}

export default ConstellationSkillMap;
