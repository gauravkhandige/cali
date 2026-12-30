import { useMemo, useState } from 'react';
import { SKILL_LADDERS, SKILL_LADDER_ORDER } from '../data/skillLadders';
import type { AthleteProfile, SkillId } from '../types/training';
import { tickHaptic } from '../utils/haptics';

export interface ConstellationSkillMapProps {
  profile: AthleteProfile;
  selectedSkillId: SkillId;
  onSelectSkill: (skillId: SkillId) => void;
}

interface StarNode {
  skillId: SkillId;
  label: string;
  shortLabel: string;
  x: number;
  y: number;
  accent: string;
  cluster: 'push' | 'pull' | 'balance';
}

const STAR_NODES: StarNode[] = [
  {
    skillId: 'handstand',
    label: 'Handstand',
    shortLabel: 'HS',
    x: 180,
    y: 66,
    accent: '#38BDF8',
    cluster: 'balance',
  },
  {
    skillId: 'hspu',
    label: 'HSPU',
    shortLabel: 'HSPU',
    x: 78,
    y: 128,
    accent: '#F97316',
    cluster: 'push',
  },
  {
    skillId: 'press_hs',
    label: 'Press-to-HS',
    shortLabel: 'Press',
    x: 180,
    y: 168,
    accent: '#38BDF8',
    cluster: 'push',
  },
  {
    skillId: 'planche',
    label: 'Planche',
    shortLabel: 'Planche',
    x: 74,
    y: 238,
    accent: '#38BDF8',
    cluster: 'push',
  },
  {
    skillId: 'front_lever',
    label: 'Front Lever',
    shortLabel: 'FL',
    x: 282,
    y: 128,
    accent: '#38BDF8',
    cluster: 'pull',
  },
  {
    skillId: 'muscle_up',
    label: 'Muscle-Up',
    shortLabel: 'MU',
    x: 286,
    y: 238,
    accent: '#F97316',
    cluster: 'pull',
  },
  {
    skillId: 'back_lever',
    label: 'Back Lever',
    shortLabel: 'BL',
    x: 180,
    y: 266,
    accent: '#A855F7',
    cluster: 'pull',
  },
];

const NODE_BY_ID: Record<SkillId, StarNode> = STAR_NODES.reduce(
  (acc, node) => {
    acc[node.skillId] = node;
    return acc;
  },
  {} as Record<SkillId, StarNode>
);

const DEPENDENCY_BRIDGES: Array<{
  from: SkillId;
  to: SkillId;
  curveX: number;
  curveY: number;
  bridgeLabel: string;
}> = [
  { from: 'handstand', to: 'hspu', curveX: 112, curveY: 78, bridgeLabel: 'Balance line' },
  { from: 'handstand', to: 'press_hs', curveX: 180, curveY: 118, bridgeLabel: 'Stack + control' },
  { from: 'planche', to: 'press_hs', curveX: 112, curveY: 205, bridgeLabel: 'Shoulder lean' },
  { from: 'planche', to: 'hspu', curveX: 50, curveY: 182, bridgeLabel: 'Pressing torque' },
  { from: 'front_lever', to: 'muscle_up', curveX: 310, curveY: 182, bridgeLabel: 'High pull' },
  { from: 'back_lever', to: 'muscle_up', curveX: 244, curveY: 268, bridgeLabel: 'Extension' },
  { from: 'back_lever', to: 'planche', curveX: 118, curveY: 268, bridgeLabel: 'Tendon base' },
  { from: 'handstand', to: 'front_lever', curveX: 248, curveY: 78, bridgeLabel: 'Core tension' },
];

const STATIC_STARS: Array<{ x: number; y: number; r: number; o: number }> = [
  { x: 24, y: 34, r: 0.9, o: 0.45 },
  { x: 58, y: 20, r: 1.1, o: 0.35 },
  { x: 118, y: 26, r: 0.8, o: 0.5 },
  { x: 238, y: 22, r: 1.0, o: 0.4 },
  { x: 312, y: 40, r: 1.2, o: 0.38 },
  { x: 338, y: 92, r: 0.8, o: 0.4 },
  { x: 34, y: 170, r: 0.9, o: 0.32 },
  { x: 138, y: 214, r: 0.8, o: 0.35 },
  { x: 226, y: 206, r: 1.0, o: 0.42 },
  { x: 336, y: 208, r: 0.9, o: 0.34 },
  { x: 46, y: 288, r: 1.0, o: 0.4 },
  { x: 122, y: 294, r: 0.8, o: 0.32 },
  { x: 256, y: 296, r: 0.9, o: 0.44 },
  { x: 328, y: 284, r: 1.1, o: 0.36 },
];

export function ConstellationSkillMap({
  profile,
  selectedSkillId,
  onSelectSkill,
}: ConstellationSkillMapProps) {
  const [zoomToBranch, setZoomToBranch] = useState(false);

  const selectedNode = NODE_BY_ID[selectedSkillId];

  const connectedSkillIds = useMemo(() => {
    const set = new Set<SkillId>([selectedSkillId]);
    for (const edge of DEPENDENCY_BRIDGES) {
      if (edge.from === selectedSkillId) set.add(edge.to);
      if (edge.to === selectedSkillId) set.add(edge.from);
    }
    return set;
  }, [selectedSkillId]);

  // Smooth zoom transform focusing on the selected node without clipping neighbors
  const svgTransform = useMemo(() => {
    if (!zoomToBranch) return 'translate(0px, 0px) scale(1)';
    const scale = 1.22;
    const tx = Math.max(-44, Math.min(44, (180 - selectedNode.x) * 0.34));
    const ty = Math.max(-36, Math.min(36, (160 - selectedNode.y) * 0.32));
    return `translate(${tx.toFixed(1)}px, ${ty.toFixed(1)}px) scale(${scale})`;
  }, [zoomToBranch, selectedNode.x, selectedNode.y]);

  const activeSkillsCount = SKILL_LADDER_ORDER.filter(
    (s) => (profile.evaluations[s]?.currentRung ?? 0) >= 7
  ).length;

  return (
    <section
      className="glass-card overflow-hidden rounded-3xl p-3.5"
      aria-label="Skill constellation map"
    >
      <div className="mb-2.5 flex items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="font-mono text-xs font-semibold uppercase tracking-wider text-sa">
            Skill Constellation
          </p>
          <p className="mt-0.5 text-xs text-ink-muted">
            Tap any star to focus its branch &amp; bridges
          </p>
        </div>
        <span className="shrink-0 rounded-full border border-border-dim bg-canvas/90 px-2.5 py-1 font-mono text-xs font-semibold text-ink-muted tabular-nums">
          {activeSkillsCount}/7 Mastered
        </span>
      </div>

      {/* Quick Focus & Zoom Pills (all 8 visible in a crisp 4×2 grid) */}
      <div className="mb-2.5 grid grid-cols-4 gap-1.5">
        <button
          type="button"
          onClick={() => {
            tickHaptic(12);
            setZoomToBranch(false);
          }}
          aria-pressed={!zoomToBranch}
          className={`flex min-h-[44px] items-center justify-center rounded-xl border px-1.5 text-xs font-bold transition active:scale-[0.97] ${
            !zoomToBranch
              ? 'border-border-dim bg-surface-raised text-ink'
              : 'border-border-dim bg-canvas/70 text-ink-muted hover:text-ink'
          }`}
        >
          All
        </button>
        {STAR_NODES.map((node) => {
          const isSelected = node.skillId === selectedSkillId;
          const isPrimary = profile.primaryGoal === node.skillId;
          return (
            <button
              key={node.skillId}
              type="button"
              onClick={() => {
                tickHaptic(12);
                onSelectSkill(node.skillId);
                setZoomToBranch(true);
              }}
              aria-pressed={isSelected && zoomToBranch}
              className={`flex min-h-[44px] items-center justify-center gap-1 whitespace-nowrap rounded-xl border px-1 text-xs font-bold transition active:scale-[0.97] ${
                isSelected
                  ? 'border-sa/60 bg-sa/15 text-ink'
                  : 'border-border-dim bg-canvas/70 text-ink-muted hover:text-ink'
              }`}
            >
              <span>{node.shortLabel}</span>
              {isPrimary && (
                <span className="inline-block h-1.5 w-1.5 shrink-0 rounded-full bg-sa" />
              )}
            </button>
          );
        })}
      </div>

      {/* Cosmic OLED SVG Map */}
      <div className="relative overflow-hidden rounded-2xl border border-border-dim/90 bg-[#06080C]">
        <svg
          viewBox="0 0 360 320"
          className="block h-auto w-full select-none"
          role="img"
          aria-label="Unified constellation dependency map of all 7 calisthenics skills"
        >
          <g
            style={{
              transformOrigin: '180px 160px',
              transform: svgTransform,
              transition: 'transform 380ms cubic-bezier(0.22, 1, 0.36, 1)',
            }}
          >
          <defs>
            <radialGradient id="csm-nebula-active" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor={selectedNode.accent} stopOpacity="0.28" />
              <stop offset="100%" stopColor={selectedNode.accent} stopOpacity="0" />
            </radialGradient>
            <radialGradient id="csm-nebula-bg" cx="50%" cy="46%" r="58%">
              <stop offset="0%" stopColor="#1E293B" stopOpacity="0.26" />
              <stop offset="100%" stopColor="#06080C" stopOpacity="0" />
            </radialGradient>
            <filter id="csm-glow" x="-60%" y="-60%" width="220%" height="220%">
              <feGaussianBlur stdDeviation="3.2" result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
          </defs>

          <rect x="0" y="0" width="360" height="320" fill="url(#csm-nebula-bg)" />

          {/* Ambient static starfield */}
          <g aria-hidden="true">
            {STATIC_STARS.map((st, idx) => (
              <circle
                key={`st-${idx}`}
                cx={st.x}
                cy={st.y}
                r={st.r}
                fill="#CBD5E1"
                opacity={st.o}
              />
            ))}
          </g>

          {/* Subtle ambient halo on selected node */}
          <circle
            cx={selectedNode.x}
            cy={selectedNode.y}
            r="58"
            fill="url(#csm-nebula-active)"
            aria-hidden="true"
          />

          {/* Dependency Bridges */}
          <g aria-hidden="true">
            {DEPENDENCY_BRIDGES.map((edge) => {
              const a = NODE_BY_ID[edge.from];
              const b = NODE_BY_ID[edge.to];
              const isHighlighted =
                edge.from === selectedSkillId || edge.to === selectedSkillId;
              const fromRung = profile.evaluations[edge.from]?.currentRung ?? 0;
              const bridgeActive = fromRung >= 2;
              const strokeColor = isHighlighted
                ? selectedNode.accent
                : bridgeActive
                  ? '#38BDF8'
                  : '#334155';
              return (
                <path
                  key={`${edge.from}-${edge.to}`}
                  d={`M ${a.x} ${a.y} Q ${edge.curveX} ${edge.curveY} ${b.x} ${b.y}`}
                  fill="none"
                  stroke={strokeColor}
                  strokeWidth={isHighlighted ? 2.1 : 1.15}
                  strokeDasharray={bridgeActive ? undefined : '3.5 3.5'}
                  opacity={isHighlighted ? 0.92 : bridgeActive ? 0.34 : 0.25}
                />
              );
            })}
          </g>

          {/* Mini orbiting rung stars + Main Skill Nodes */}
          {STAR_NODES.map((node) => {
            const ev = profile.evaluations[node.skillId];
            const currentRung = ev?.currentRung ?? 0;
            const totalRungs = SKILL_LADDERS[node.skillId]?.rungs.length ?? 8;
            const isSelected = node.skillId === selectedSkillId;
            const isConnected = connectedSkillIds.has(node.skillId);
            const isPrimary = profile.primaryGoal === node.skillId;
            const isMastered = currentRung >= totalRungs - 1;
            const pct = Math.min(1, Math.max(0, currentRung / (totalRungs - 1)));
            const ringRadius = 23;
            const circumference = 2 * Math.PI * ringRadius;
            const strokeColor = isMastered
              ? '#22C55E'
              : isSelected || isPrimary
                ? node.accent
                : '#64748B';

            // 8 mini orbital progression dots (mastered = green, active = accent, locked = slate)
            const orbitR = 31;
            const orbitDots = Array.from({ length: totalRungs }, (_, idx) => {
              const angle = (-90 + (idx * 360) / totalRungs) * (Math.PI / 180);
              return {
                cx: node.x + Math.cos(angle) * orbitR,
                cy: node.y + Math.sin(angle) * orbitR,
                state: idx < currentRung ? 'done' : idx === currentRung ? 'active' : 'locked',
              };
            });

            return (
              <g
                key={node.skillId}
                role="button"
                tabIndex={0}
                aria-label={`${node.label}, Step ${currentRung + 1} of ${totalRungs}${isPrimary ? ', Primary Goal' : ''}`}
                onClick={() => {
                  tickHaptic(12);
                  onSelectSkill(node.skillId);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    tickHaptic(12);
                    onSelectSkill(node.skillId);
                  }
                }}
                className="cursor-pointer outline-none"
                opacity={isConnected || isSelected ? 1 : 0.62}
              >
                {/* Orbital rung dots */}
                {orbitDots.map((dot, idx) => (
                  <circle
                    key={`${node.skillId}-o${idx}`}
                    cx={dot.cx}
                    cy={dot.cy}
                    r={dot.state === 'active' ? 2.4 : 1.5}
                    fill={
                      dot.state === 'done'
                        ? '#22C55E'
                        : dot.state === 'active'
                          ? node.accent
                          : '#2A3444'
                    }
                  />
                ))}

                {/* Progress ring background */}
                <circle
                  cx={node.x}
                  cy={node.y}
                  r={ringRadius}
                  fill="#0D121B"
                  stroke="#1E293B"
                  strokeWidth="2.4"
                />
                {/* Progress arc */}
                <circle
                  cx={node.x}
                  cy={node.y}
                  r={ringRadius}
                  fill="none"
                  stroke={strokeColor}
                  strokeWidth="2.6"
                  strokeLinecap="round"
                  strokeDasharray={circumference}
                  strokeDashoffset={circumference * (1 - Math.max(0.08, pct))}
                  transform={`rotate(-90 ${node.x} ${node.y})`}
                  filter={isSelected || isPrimary ? 'url(#csm-glow)' : undefined}
                />

                {/* Core label inside star */}
                <text
                  x={node.x}
                  y={node.y - 1}
                  textAnchor="middle"
                  fill="#F1F5F9"
                  fontSize={node.shortLabel.length > 5 ? '7.8' : '9.5'}
                  fontWeight="800"
                  fontFamily="system-ui, sans-serif"
                >
                  {node.shortLabel}
                </text>
                <text
                  x={node.x}
                  y={node.y + 10.5}
                  textAnchor="middle"
                  fill={isMastered ? '#22C55E' : '#94A3B8'}
                  fontSize="7.5"
                  fontWeight="700"
                  fontFamily="ui-monospace, monospace"
                >
                  {currentRung + 1}/{totalRungs}
                </text>

                {/* Primary star tag with opaque pill backing so arcs never bleed through */}
                {isPrimary && (
                  <g aria-hidden="true">
                    <rect
                      x={node.x - 19}
                      y={node.y + 34}
                      width="38"
                      height="11.5"
                      rx="5.75"
                      fill="#06080C"
                      stroke={node.accent}
                      strokeOpacity="0.65"
                      strokeWidth="0.9"
                    />
                    <text
                      x={node.x}
                      y={node.y + 42}
                      textAnchor="middle"
                      fill={node.accent}
                      fontSize="6.6"
                      fontWeight="800"
                      letterSpacing="0.8"
                    >
                      FOCUS
                    </text>
                  </g>
                )}
              </g>
            );
          })}
          </g>
        </svg>
      </div>

      {/* Minimal Legend */}
      <div className="mt-2.5 flex items-center justify-between gap-2 px-1 text-xs text-ink-dim">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-done" />
          Mastered
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-sa" />
          Active
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-border-dim ring-1 ring-ink-dim/40" />
          Locked
        </span>
      </div>
    </section>
  );
}

export default ConstellationSkillMap;
