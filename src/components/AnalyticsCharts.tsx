import type {
  ClimbPoint,
  HeatmapDay,
  SkillId,
  WavePoint,
  WeeklyLoadMap,
} from '../types/training';

/* -------------------------------------------------------------------------- */
/* 1. WaveProgressionChart (24-week 3:1 sawtooth pure-SVG chart)              */
/* -------------------------------------------------------------------------- */

export interface WaveProgressionChartProps {
  data: WavePoint[];
  currentWeek: number;
  onSelectWeek?: (week: number) => void;
}

const WAVE_BAR_COLOR: Record<WavePoint['waveStage'], string> = {
  accumulation: '#38BDF8',
  volume: '#0EA5E9',
  peak: '#F97316',
  deload: '#EAB308',
};

export function WaveProgressionChart({
  data,
  currentWeek,
  onSelectWeek,
}: WaveProgressionChartProps) {
  if (data.length === 0) {
    return null;
  }

  const W = 336;
  const H = 132;
  const padL = 26;
  const padR = 6;
  const padT = 14;
  const padB = 22;
  const chartW = W - padL - padR;
  const chartH = H - padT - padB;
  const maxSets = Math.max(1, ...data.map((d) => d.totalSets));
  const slotW = chartW / data.length;
  const barW = Math.max(6, slotW * 0.72);

  return (
    <div className="space-y-2 rounded-xl border border-border-dim bg-canvas/70 p-3">
      <div className="flex items-center justify-between gap-2">
        <span className="font-mono text-xs font-bold uppercase tracking-wider text-ink-dim">
          24-Week 3:1 Wave Volume
        </span>
        <span className="font-mono text-xs font-semibold text-ink-muted tabular-nums">
          W{currentWeek} active
        </span>
      </div>

      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="block h-auto w-full"
        role="img"
        aria-label="24-week 3 to 1 sawtooth progression volume chart"
      >
        {/* Horizontal reference lines */}
        {[0, 0.5, 1].map((frac) => {
          const y = padT + chartH * (1 - frac);
          const val = Math.round(maxSets * frac);
          return (
            <g key={`grid-${frac}`}>
              <line
                x1={padL}
                y1={y}
                x2={W - padR}
                y2={y}
                stroke="#1E2530"
                strokeWidth="0.9"
                strokeDasharray={frac === 0 ? undefined : '2.5 2.5'}
              />
              <text
                x={padL - 4}
                y={y + 3}
                fill="#94A3B8"
                fontSize="9.5"
                textAnchor="end"
                fontFamily="ui-monospace, SFMono-Regular, monospace"
              >
                {val}
              </text>
            </g>
          );
        })}

        {/* Phase divider ticks every 4 weeks */}
        {[1, 2, 3, 4, 5, 6].map((phase) => {
          const startIdx = (phase - 1) * 4;
          if (startIdx >= data.length) return null;
          const xCenter = padL + (startIdx + 2) * slotW;
          return (
            <g key={`phase-${phase}`}>
              {phase > 1 && (
                <line
                  x1={padL + startIdx * slotW}
                  y1={padT - 2}
                  x2={padL + startIdx * slotW}
                  y2={padT + chartH + 2}
                  stroke="#334155"
                  strokeWidth="0.8"
                  strokeDasharray="2 2"
                />
              )}
              <text
                x={xCenter}
                y={H - 5}
                fill="#94A3B8"
                fontSize="10"
                fontWeight="700"
                textAnchor="middle"
                fontFamily="ui-monospace, SFMono-Regular, monospace"
              >
                P{phase}
              </text>
            </g>
          );
        })}

        {/* Sawtooth bars */}
        {data.map((pt, idx) => {
          const x = padL + idx * slotW + (slotW - barW) / 2;
          const barH = Math.max(4, (pt.totalSets / maxSets) * chartH);
          const y = padT + chartH - barH;
          const isCurrent = pt.weekNumber === currentWeek;
          const fill = WAVE_BAR_COLOR[pt.waveStage];
          const opacity = pt.isDeload ? 0.92 : pt.waveStage === 'accumulation' ? 0.72 : 0.95;

          return (
            <g
              key={pt.weekNumber}
              role={onSelectWeek ? 'button' : undefined}
              tabIndex={onSelectWeek ? 0 : undefined}
              aria-label={`Week ${pt.weekNumber}, Phase ${pt.phaseNumber} ${pt.waveStage}: ${pt.totalSets} sets`}
              onClick={onSelectWeek ? () => onSelectWeek(pt.weekNumber) : undefined}
              onKeyDown={
                onSelectWeek
                  ? (e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onSelectWeek(pt.weekNumber);
                      }
                    }
                  : undefined
              }
              className={onSelectWeek ? 'cursor-pointer outline-none focus-visible:opacity-100' : undefined}
            >
              {/* Wider invisible hit zone for thumbs */}
              {onSelectWeek && (
                <rect
                  x={padL + idx * slotW}
                  y={padT}
                  width={slotW}
                  height={chartH}
                  fill="transparent"
                />
              )}
              <rect
                x={x}
                y={y}
                width={barW}
                height={barH}
                rx={2}
                fill={fill}
                fillOpacity={opacity}
                stroke={isCurrent ? '#F1F5F9' : 'none'}
                strokeWidth={isCurrent ? 1.4 : 0}
              />
              {isCurrent && (
                <circle
                  cx={x + barW / 2}
                  cy={Math.max(5, y - 5)}
                  r={2.5}
                  fill="#F1F5F9"
                />
              )}
            </g>
          );
        })}
      </svg>

      {/* Legend */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-dim">
        <LegendDot color="#38BDF8" label="W1 Base" />
        <LegendDot color="#0EA5E9" label="W2 Vol" />
        <LegendDot color="#F97316" label="W3 Peak" />
        <LegendDot color="#EAB308" label="W4 Deload" />
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* 2. ConsistencyHeatmap (12-week OLED activity grid + streak KPIs)           */
/* -------------------------------------------------------------------------- */

export interface ConsistencyHeatmapProps {
  days: HeatmapDay[];
  streak: {
    currentDays: number;
    bestDays: number;
    totalSessions: number;
    totalGtgSets: number;
  };
}

const HEAT_LEVEL_CLASS: Record<HeatmapDay['level'], string> = {
  0: 'bg-surface-raised border-border-dim/70',
  1: 'bg-football/25 border-football/35',
  2: 'bg-football/45 border-football/55',
  3: 'bg-football/75 border-football/85',
  4: 'bg-sa border-sa',
};

export function ConsistencyHeatmap({ days, streak }: ConsistencyHeatmapProps) {
  const columns: HeatmapDay[][] = [];
  for (let i = 0; i < days.length; i += 7) {
    columns.push(days.slice(i, i + 7));
  }

  return (
    <div className="space-y-3 rounded-xl border border-border-dim bg-canvas/70 p-3">
      {/* Streak KPI strip */}
      <div className="grid grid-cols-4 gap-1.5">
        <KpiBox label="Streak" value={`${streak.currentDays}d`} accent="text-football" />
        <KpiBox label="Best" value={`${streak.bestDays}d`} accent="text-sa" />
        <KpiBox label="Sessions" value={String(streak.totalSessions)} accent="text-ink" />
        <KpiBox label="GtG Sets" value={String(streak.totalGtgSets)} accent="text-gtg" />
      </div>

      {/* 12-week grid */}
      <div className="overflow-x-auto overscroll-x-contain pb-0.5">
        <div
          className="inline-grid auto-cols-fr gap-1"
          style={{
            gridAutoFlow: 'column',
            minWidth: '100%',
          }}
          role="img"
          aria-label={`Consistency heatmap across ${days.length} days`}
        >
          {columns.map((week, wIdx) => (
            <div key={`wk-${wIdx}`} className="grid grid-rows-7 gap-1">
              {week.map((day) => (
                <div
                  key={day.dateKey}
                  title={`${day.dateKey}: ${day.count} logged`}
                  className={`aspect-square w-full min-w-[14px] rounded-[4px] border ${
                    HEAT_LEVEL_CLASS[day.level]
                  } ${day.isToday ? 'ring-[1.5px] ring-ink ring-offset-1 ring-offset-canvas' : ''}`}
                />
              ))}
            </div>
          ))}
        </div>
      </div>

      <div className="flex items-center justify-between text-xs text-ink-dim">
        <span>Past {Math.max(1, columns.length)} weeks</span>
        <div className="flex items-center gap-1">
          <span>Less</span>
          {([0, 1, 2, 3, 4] as const).map((lvl) => (
            <span
              key={lvl}
              className={`inline-block h-2.5 w-2.5 rounded-[2px] border ${HEAT_LEVEL_CLASS[lvl]}`}
              aria-hidden="true"
            />
          ))}
          <span>More</span>
        </div>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* 3. SkillMasteryRadar (7-axis pure-SVG spider chart)                        */
/* -------------------------------------------------------------------------- */

export interface SkillMasteryItem {
  skillId: SkillId;
  label: string;
  rung: number;
  maxRung: number;
  color: string;
}

export interface SkillMasteryRadarProps {
  skills: SkillMasteryItem[];
}

export function SkillMasteryRadar({ skills }: SkillMasteryRadarProps) {
  if (skills.length < 3) {
    return null;
  }

  const W = 360;
  const H = 248;
  const cx = W / 2;
  const cy = H / 2;
  const maxR = 68;
  const labelR = 86;
  const count = skills.length;

  const pointAt = (index: number, radius: number) => {
    const angle = -Math.PI / 2 + (index * Math.PI * 2) / count;
    return {
      x: cx + Math.cos(angle) * radius,
      y: cy + Math.sin(angle) * radius,
    };
  };

  const ringLevels = [0.25, 0.5, 0.75, 1];
  const polygonPoints = skills
    .map((skill, idx) => {
      const denom = Math.max(1, skill.maxRung);
      const ratio = Math.max(0.08, Math.min(1, skill.rung / denom));
      const pt = pointAt(idx, maxR * ratio);
      return `${pt.x.toFixed(1)},${pt.y.toFixed(1)}`;
    })
    .join(' ');

  return (
    <div className="rounded-xl border border-border-dim bg-canvas/70 p-3">
      <div className="mb-1 flex items-center justify-between gap-2">
        <span className="font-mono text-xs font-bold uppercase tracking-wider text-ink-dim">
          Skill Mastery Radar
        </span>
        <span className="font-mono text-xs text-ink-dim">Rung 0–7</span>
      </div>

      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="mx-auto block h-auto w-full max-w-[360px]"
        role="img"
        aria-label="7-axis skill mastery radar chart"
      >
        {/* Concentric rings */}
        {ringLevels.map((lvl) => {
          const pts = skills
            .map((_, idx) => {
              const pt = pointAt(idx, maxR * lvl);
              return `${pt.x.toFixed(1)},${pt.y.toFixed(1)}`;
            })
            .join(' ');
          return (
            <polygon
              key={`ring-${lvl}`}
              points={pts}
              fill="none"
              stroke="#1E2530"
              strokeWidth={lvl === 1 ? 1.2 : 0.8}
              strokeDasharray={lvl === 1 ? undefined : '2.5 2.5'}
            />
          );
        })}

        {/* Axis spokes */}
        {skills.map((skill, idx) => {
          const outer = pointAt(idx, maxR);
          return (
            <line
              key={`axis-${skill.skillId}`}
              x1={cx}
              y1={cy}
              x2={outer.x}
              y2={outer.y}
              stroke="#1E2530"
              strokeWidth="0.9"
            />
          );
        })}

        {/* Filled mastery polygon */}
        <polygon
          points={polygonPoints}
          fill="#38BDF8"
          fillOpacity="0.18"
          stroke="#38BDF8"
          strokeWidth="2"
          strokeLinejoin="round"
        />

        {/* Vertex dots + outer labels */}
        {skills.map((skill, idx) => {
          const denom = Math.max(1, skill.maxRung);
          const ratio = Math.max(0.08, Math.min(1, skill.rung / denom));
          const pt = pointAt(idx, maxR * ratio);
          const lbl = pointAt(idx, labelR);
          const anchor =
            lbl.x < cx - 16 ? 'end' : lbl.x > cx + 16 ? 'start' : 'middle';

          return (
            <g key={`node-${skill.skillId}`}>
              <circle
                cx={pt.x}
                cy={pt.y}
                r={4}
                fill="#090B0E"
                stroke={skill.color}
                strokeWidth="2"
              />
              <text
                x={lbl.x}
                y={lbl.y - 3}
                fill="#F1F5F9"
                fontSize="10"
                fontWeight="700"
                textAnchor={anchor}
              >
                {skill.label}
              </text>
              <text
                x={lbl.x}
                y={lbl.y + 9}
                fill={skill.color}
                fontSize="9.5"
                fontWeight="700"
                textAnchor={anchor}
                fontFamily="ui-monospace, SFMono-Regular, monospace"
              >
                R{skill.rung}/{skill.maxRung}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* 4. WeeklyTendonLoadMap (Stylized SVG load silhouette + balance bars)       */
/* -------------------------------------------------------------------------- */

export interface WeeklyTendonLoadMapProps {
  load: WeeklyLoadMap;
}

function intensityOpacity(sets: number, maxSets: number): number {
  if (sets <= 0) return 0.14;
  return 0.25 + Math.min(1, sets / Math.max(1, maxSets)) * 0.72;
}

export function WeeklyTendonLoadMap({ load }: WeeklyTendonLoadMapProps) {
  const maxBar = Math.max(
    1,
    load.straightArm,
    load.bentArm,
    load.core,
    load.lowerFootball,
    load.cervical
  );

  const saOp = intensityOpacity(load.straightArm, maxBar);
  const baOp = intensityOpacity(load.bentArm, maxBar);
  const coreOp = intensityOpacity(load.core, maxBar);
  const legOp = intensityOpacity(load.lowerFootball, maxBar);
  const neckOp = intensityOpacity(load.cervical, maxBar);

  const ratioFormatted = Number.isFinite(load.pushPullRatio)
    ? load.pushPullRatio.toFixed(2)
    : '—';
  const ratioBalanced = load.pushPullRatio >= 0.75 && load.pushPullRatio <= 1.35;

  const bars: Array<{ label: string; sets: number; color: string; bgClass: string }> = [
    { label: 'Straight-Arm', sets: load.straightArm, color: '#38BDF8', bgClass: 'bg-sa' },
    { label: 'Bent-Arm', sets: load.bentArm, color: '#F97316', bgClass: 'bg-ba' },
    { label: 'Core', sets: load.core, color: '#A855F7', bgClass: 'bg-gtg' },
    { label: 'Lower / Pitch', sets: load.lowerFootball, color: '#10B981', bgClass: 'bg-football' },
    { label: 'Cervical', sets: load.cervical, color: '#EAB308', bgClass: 'bg-deload' },
  ];

  return (
    <div className="rounded-xl border border-border-dim bg-canvas/70 p-3">
      <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
        <span className="font-mono text-xs font-bold uppercase tracking-wider text-ink-dim">
          Weekly Tendon & Load Map
        </span>
        <span
          className={`rounded-full border px-2 py-0.5 font-mono text-xs font-bold tabular-nums ${
            ratioBalanced
              ? 'border-done/40 bg-done/12 text-done'
              : 'border-deload/45 bg-deload/12 text-deload'
          }`}
        >
          Push:Pull {ratioFormatted}
        </span>
      </div>

      <div className="flex items-center gap-3">
        {/* Stylized body-region load silhouette */}
        <svg
          viewBox="0 0 92 126"
          className="h-[118px] w-[86px] shrink-0 rounded-lg border border-border-dim bg-[#0B0E14]"
          role="img"
          aria-label="Weekly body region tendon load map"
        >
          {/* Head */}
          <circle cx="46" cy="14" r="7" fill="#131922" stroke="#475569" strokeWidth="1.2" />
          {/* Cervical neck node */}
          <rect
            x="42.5"
            y="21"
            width="7"
            height="6"
            rx="2"
            fill="#EAB308"
            fillOpacity={neckOp}
          />
          {/* Shoulders & Straight-Arm outer chain */}
          <rect
            x="23"
            y="28"
            width="10"
            height="34"
            rx="5"
            fill="#38BDF8"
            fillOpacity={saOp}
          />
          <rect
            x="59"
            y="28"
            width="10"
            height="34"
            rx="5"
            fill="#38BDF8"
            fillOpacity={saOp}
          />
          {/* Upper torso / Bent-Arm */}
          <rect
            x="33"
            y="28"
            width="26"
            height="20"
            rx="4"
            fill="#F97316"
            fillOpacity={baOp}
          />
          {/* Core / trunk */}
          <rect
            x="34.5"
            y="50"
            width="23"
            height="19"
            rx="3.5"
            fill="#A855F7"
            fillOpacity={coreOp}
          />
          {/* Lower / Football */}
          <rect
            x="33"
            y="72"
            width="11.5"
            height="42"
            rx="4.5"
            fill="#10B981"
            fillOpacity={legOp}
          />
          <rect
            x="47.5"
            y="72"
            width="11.5"
            height="42"
            rx="4.5"
            fill="#10B981"
            fillOpacity={legOp}
          />
          {/* Subtle joint dots */}
          <circle cx="28" cy="33" r="2.1" fill="#090B0E" stroke="#38BDF8" strokeWidth="1" />
          <circle cx="64" cy="33" r="2.1" fill="#090B0E" stroke="#38BDF8" strokeWidth="1" />
          <circle cx="28" cy="48" r="1.9" fill="#090B0E" stroke="#38BDF8" strokeWidth="1" />
          <circle cx="64" cy="48" r="1.9" fill="#090B0E" stroke="#38BDF8" strokeWidth="1" />
        </svg>

        {/* Horizontal load balance bars */}
        <div className="min-w-0 flex-1 space-y-2">
          {bars.map((bar) => {
            const pct = Math.min(100, (bar.sets / maxBar) * 100);
            return (
              <div key={bar.label}>
                <div className="mb-0.5 flex items-center justify-between gap-2 text-xs">
                  <span className="truncate font-medium text-ink-muted">{bar.label}</span>
                  <span className="shrink-0 font-mono text-[11px] font-bold text-ink tabular-nums">
                    {bar.sets} sets
                  </span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-raised">
                  <div
                    className={`h-full rounded-full ${bar.bgClass}`}
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </div>
            );
          })}
          <div className="pt-0.5 font-mono text-xs text-ink-dim tabular-nums">
            Total weekly sets: {load.totalSets}
          </div>
        </div>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* 5. SkillClimbChart (Monotonic stepped pure-SVG progression line)           */
/* -------------------------------------------------------------------------- */

export interface SkillClimbChartProps {
  points: ClimbPoint[];
  skillName: string;
  maxRung?: number;
  color?: string;
}

export function SkillClimbChart({
  points,
  skillName,
  maxRung = 7,
  color = '#38BDF8',
}: SkillClimbChartProps) {
  if (points.length <= 1) {
    const single = points[0];
    return (
      <div className="space-y-2 rounded-xl border border-border-dim bg-canvas/70 p-3">
        <div className="flex items-center justify-between gap-2">
          <span className="font-mono text-xs font-bold uppercase tracking-wider text-ink-dim">
            {skillName} Climb
          </span>
          {single && (
            <span
              className="font-mono text-xs font-semibold tabular-nums"
              style={{ color }}
            >
              R{single.rung}
            </span>
          )}
        </div>
        <div className="flex min-h-[88px] items-center justify-center rounded-lg border border-dashed border-border-dim bg-surface/50 px-4 py-5 text-center">
          <p className="text-xs leading-relaxed text-ink-muted">
            Log evaluations to trace your monotonic skill climb.
          </p>
        </div>
      </div>
    );
  }

  const W = 320;
  const H = 130;
  const padL = 28;
  const padR = 14;
  const padT = 12;
  const padB = 12;
  const chartW = W - padL - padR;
  const chartH = H - padT - padB;
  const baselineY = padT + chartH;

  let runningMax = 0;
  const monotonic = points.map((pt) => {
    const clampedRung = Math.max(0, pt.rung);
    if (clampedRung > runningMax) {
      runningMax = clampedRung;
    }
    return {
      ...pt,
      plotRung: runningMax,
    };
  });

  const safeMaxRung = Math.max(1, maxRung, runningMax);
  const yForRung = (rung: number) =>
    padT + chartH - (Math.min(safeMaxRung, Math.max(0, rung)) / safeMaxRung) * chartH;
  const xForIndex = (idx: number) =>
    padL + (idx / (monotonic.length - 1)) * chartW;

  const coords = monotonic.map((pt, idx) => ({
    ...pt,
    x: xForIndex(idx),
    y: yForRung(pt.plotRung),
  }));

  const stepLinePath = coords
    .map((pt, idx) =>
      idx === 0
        ? `M ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`
        : `H ${pt.x.toFixed(1)} V ${pt.y.toFixed(1)}`
    )
    .join(' ');

  const areaPath = `${stepLinePath} V ${baselineY.toFixed(1)} H ${coords[0].x.toFixed(1)} Z`;

  const rungTicks: number[] = [];
  const tickStep = safeMaxRung <= 8 ? 1 : Math.ceil(safeMaxRung / 7);
  for (let r = 0; r <= safeMaxRung; r += tickStep) {
    rungTicks.push(r);
  }
  if (rungTicks[rungTicks.length - 1] !== safeMaxRung) {
    rungTicks.push(safeMaxRung);
  }

  const firstDate = monotonic[0].dateKey;
  const lastDate = monotonic[monotonic.length - 1].dateKey;
  const lastPoint = coords[coords.length - 1];

  return (
    <div className="space-y-2 rounded-xl border border-border-dim bg-canvas/70 p-3">
      <div className="flex items-center justify-between gap-2">
        <span className="truncate font-mono text-xs font-bold uppercase tracking-wider text-ink-dim">
          {skillName} Climb
        </span>
        <span
          className="shrink-0 font-mono text-xs font-bold tabular-nums"
          style={{ color }}
        >
          R{runningMax}/{safeMaxRung}
        </span>
      </div>

      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="block h-auto w-full"
        role="img"
        aria-label={`${skillName} monotonic skill climb from rung ${monotonic[0].plotRung} to rung ${runningMax}`}
      >
        {/* Horizontal rung ticks R0..R7 */}
        {rungTicks.map((r) => {
          const y = yForRung(r);
          return (
            <g key={`rung-${r}`}>
              <line
                x1={padL}
                y1={y}
                x2={W - padR}
                y2={y}
                stroke="#1E2530"
                strokeWidth={r === 0 ? '1' : '0.8'}
                strokeDasharray={r === 0 ? undefined : '2.5 2.5'}
              />
              <text
                x={padL - 5}
                y={y + 3}
                fill="#94A3B8"
                fontSize="9"
                textAnchor="end"
                fontFamily="ui-monospace, SFMono-Regular, monospace"
              >
                R{r}
              </text>
            </g>
          );
        })}

        {/* Subtle area wash under monotonic climb */}
        <path d={areaPath} fill={color} fillOpacity="0.10" />

        {/* Crisp stepped monotonic line */}
        <path
          d={stepLinePath}
          fill="none"
          stroke={color}
          strokeWidth="2.2"
          strokeLinejoin="round"
          strokeLinecap="round"
        />

        {/* Milestone dots: hollow/accent for started, solid emerald for met */}
        {coords.map((pt, idx) => (
          <g key={`${pt.dateKey}-${pt.rung}-${idx}`}>
            {idx === coords.length - 1 && pt.met && (
              <circle
                cx={pt.x}
                cy={pt.y}
                r={6.5}
                fill="#22C55E"
                fillOpacity="0.22"
              />
            )}
            <circle
              cx={pt.x}
              cy={pt.y}
              r={pt.met ? 4 : 3.5}
              fill={pt.met ? '#22C55E' : '#090B0E'}
              stroke={pt.met ? '#090B0E' : color}
              strokeWidth={pt.met ? 1.2 : 2}
            >
              <title>
                {`${pt.dateKey}: R${pt.rung} — ${pt.label}${pt.met ? ' (met)' : ' (started)'}`}
              </title>
            </circle>
          </g>
        ))}

        {/* Highlight vertical guide on latest evaluation */}
        <line
          x1={lastPoint.x}
          y1={lastPoint.y}
          x2={lastPoint.x}
          y2={baselineY}
          stroke={lastPoint.met ? '#22C55E' : color}
          strokeOpacity="0.25"
          strokeWidth="1"
          strokeDasharray="2 2"
        />
      </svg>

      {/* Date range footer + legend */}
      <div className="flex items-center justify-between gap-2 text-xs text-ink-dim">
        <span className="font-mono tabular-nums">{firstDate}</span>
        <div className="flex items-center gap-2.5">
          <span className="inline-flex items-center gap-1">
            <span
              aria-hidden="true"
              className="inline-block h-2 w-2 rounded-full border-2 bg-canvas"
              style={{ borderColor: color }}
            />
            <span>Started</span>
          </span>
          <span className="inline-flex items-center gap-1">
            <span
              aria-hidden="true"
              className="inline-block h-2 w-2 rounded-full bg-done"
            />
            <span>Met</span>
          </span>
        </div>
        <span className="font-mono tabular-nums">{lastDate}</span>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Tiny shared chart helpers                                                  */
/* -------------------------------------------------------------------------- */

function LegendDot({ color, label }: { color: string; label: string }) {
  return (
    <span className="inline-flex items-center gap-1">
      <span
        aria-hidden="true"
        className="h-2 w-2 rounded-[2px]"
        style={{ backgroundColor: color }}
      />
      <span>{label}</span>
    </span>
  );
}

function KpiBox({
  label,
  value,
  accent,
}: {
  label: string;
  value: string;
  accent: string;
}) {
  return (
    <div className="rounded-lg border border-border-dim bg-surface px-1.5 py-1.5 text-center">
      <div className={`font-mono text-[14px] font-bold leading-none tabular-nums ${accent}`}>
        {value}
      </div>
      <div className="mt-1 text-[11px] font-medium uppercase tracking-wide text-ink-dim">
        {label}
      </div>
    </div>
  );
}
