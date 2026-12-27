import { useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowLeftRight,
  ArrowRight,
  BookOpen,
  CalendarPlus,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Info,
  Milestone,
  RotateCcw,
  SlidersHorizontal,
  Wrench,
} from 'lucide-react';
import { WaveProgressionChart, WeeklyTendonLoadMap } from '../components/AnalyticsCharts';
import type { DiagramAccent } from '../components/ExerciseDiagram';
import { FOOTBALL_TEMPLATES } from '../data/defaults';
import { getExerciseById } from '../data/exerciseDb';
import { SKILL_LADDERS, SKILL_LADDER_ORDER } from '../data/skillLadders';
import {
  analyzeWeeklySchedule,
  buildWaveChartSeries,
  computeWeeklyLoadMap,
} from '../engine/analytics';
import { isGateMet } from '../engine/prilepin';
import type {
  AthleteProfile,
  CompiledProgram,
  DayIndex,
  DaySlotType,
  EquipmentTag,
  ExercisePrescription,
  FootballTemplate,
  GoalRole,
  PrimaryGoalId,
  SkillId,
} from '../types/training';
import { DAY_NAMES_FULL, DAY_NAMES_SHORT } from '../utils/dateUtils';
import { tickHaptic } from '../utils/haptics';

export interface ProgramViewProps {
  program: CompiledProgram;
  profile: AthleteProfile;
  currentWeek: number;
  todayIndex: DayIndex;
  schedule: Record<DayIndex, DaySlotType>;
  hasScheduleOverride: boolean;
  gateChecks: Record<string, boolean>;
  libraryCount: number;
  onSelectWeek: (weekNumber: number) => void;
  onOpenWeekInWorkout: (weekNumber: number) => void;
  onChangePrimaryGoal: (goal: PrimaryGoalId) => void;
  onChangeSecondaryGoal: (goal: PrimaryGoalId | undefined) => void;
  onChangeSkillRole: (skillId: SkillId, role: GoalRole) => void;
  onToggleEquipment: (eq: EquipmentTag) => void;
  onAssignSlot: (dayIndex: DayIndex, slotType: DaySlotType) => void;
  onOpenSwapper: () => void;
  onResetSchedule: () => void;
  onToggleGateCheck: (gateId: string) => void;
  onGraduateSkill: (skillId: SkillId, toRung: number) => void;
  onInjectFootball: (dayIndex: DayIndex, template: FootballTemplate) => void;
  onOpenLibrary: () => void;
  onOpenExercise: (
    exerciseId: string,
    prescription?: ExercisePrescription | null,
    accent?: DiagramAccent,
    footballTemplateId?: string
  ) => void;
}

const PRIMARY_GOALS: Array<{ id: PrimaryGoalId; label: string }> = [
  { id: 'hspu', label: 'HSPU' },
  { id: 'press_hs', label: 'Press-to-HS' },
  { id: 'front_lever', label: 'Front Lever' },
  { id: 'planche', label: 'Planche' },
  { id: 'muscle_up', label: 'Muscle-Up' },
];

const ROLE_OPTIONS: Array<{ role: GoalRole; label: string }> = [
  { role: 'maintenance', label: 'Maint' },
  { role: 'gtg', label: 'GtG' },
  { role: 'off', label: 'Off' },
];

const EQUIPMENT_TOGGLES: Array<{ tag: EquipmentTag; label: string }> = [
  { tag: 'floor', label: 'Floor' },
  { tag: 'wall', label: 'Wall' },
  { tag: 'bar', label: 'Bar' },
  { tag: 'rings', label: 'Rings' },
  { tag: 'parallettes', label: 'Parallettes' },
  { tag: 'box', label: 'Box' },
  { tag: 'bench', label: 'Bench' },
  { tag: 'band', label: 'Band' },
  { tag: 'dumbbell', label: 'Dumbbell' },
];

const DAY_INDICES: DayIndex[] = [0, 1, 2, 3, 4, 5, 6];

const SLOT_OPTIONS: Array<{ value: DaySlotType; label: string }> = [
  { value: 'sa_a', label: 'SA-A' },
  { value: 'ba_a', label: 'BA-A' },
  { value: 'sa_b', label: 'SA-B' },
  { value: 'ba_b', label: 'BA-B' },
  { value: 'football_match', label: 'Football Match' },
  { value: 'football_a', label: 'Football Gym A (45m)' },
  { value: 'football_b', label: 'Football Gym B (25m)' },
  { value: 'rest', label: 'Rest' },
];

type WaveCompareTab = 'sa_a' | 'ba_a' | 'sa_b' | 'ba_b' | 'c_block';

const WAVE_COMPARE_TABS: Array<{ id: WaveCompareTab; label: string }> = [
  { id: 'sa_a', label: 'SA-A' },
  { id: 'ba_a', label: 'BA-A' },
  { id: 'sa_b', label: 'SA-B' },
  { id: 'ba_b', label: 'BA-B' },
  { id: 'c_block', label: 'C-Block' },
];

const WAVE_STYLE: Record<
  'accumulation' | 'volume' | 'peak' | 'deload',
  { short: string; badgeClass: string }
> = {
  accumulation: { short: 'Base', badgeClass: 'border-sa/40 bg-sa/12 text-sa' },
  volume: { short: 'Vol', badgeClass: 'border-ba/45 bg-ba/12 text-ba' },
  peak: { short: 'Peak', badgeClass: 'border-gtg/45 bg-gtg/15 text-gtg' },
  deload: { short: 'Deload', badgeClass: 'border-deload/50 bg-deload/15 text-deload' },
};

export function ProgramView({
  program,
  profile,
  currentWeek,
  todayIndex,
  schedule,
  hasScheduleOverride,
  gateChecks,
  libraryCount,
  onSelectWeek,
  onOpenWeekInWorkout,
  onChangePrimaryGoal,
  onChangeSecondaryGoal,
  onChangeSkillRole,
  onToggleEquipment,
  onAssignSlot,
  onOpenSwapper,
  onResetSchedule,
  onToggleGateCheck,
  onGraduateSkill,
  onInjectFootball,
  onOpenLibrary,
  onOpenExercise,
}: ProgramViewProps) {
  const activePhaseNum = Math.ceil(currentWeek / 4);
  const [expandedPhase, setExpandedPhase] = useState<number>(activePhaseNum);
  const [waveTab, setWaveTab] = useState<WaveCompareTab>('sa_a');
  const [openFootballId, setOpenFootballId] = useState<string | null>(null);

  const remainingSkills = SKILL_LADDER_ORDER.filter(
    (skillId) => skillId !== profile.primaryGoal && skillId !== profile.secondaryGoal
  );

  const currentWeekPlan = useMemo(
    () => program.weeks.find((w) => w.weekNumber === currentWeek) ?? program.weeks[0],
    [program, currentWeek]
  );

  const waveSeries = useMemo(() => buildWaveChartSeries(program), [program]);
  const weeklyLoad = useMemo(() => computeWeeklyLoadMap(currentWeekPlan), [currentWeekPlan]);
  const scheduleWarnings = useMemo(() => analyzeWeeklySchedule(schedule), [schedule]);

  const footballModules = FOOTBALL_TEMPLATES;

  return (
    <div className="space-y-4">
      {/* Header + Library trigger */}
      <section className="rounded-2xl border border-border-dim bg-surface p-3.5">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase tracking-wider text-deload">
              <Milestone className="h-3.5 w-3.5 shrink-0" strokeWidth={2.2} />
              <span>24-Week Waves · Split · Football</span>
            </div>
            <h1 className="mt-1.5 text-[17px] font-bold tracking-tight text-ink">
              Program &amp; Weekly Split
            </h1>
          </div>
          <button
            type="button"
            onClick={() => {
              tickHaptic(12);
              onOpenLibrary();
            }}
            className="flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-xl border border-sa/40 bg-sa/10 px-2.5 text-[11px] font-bold text-sa transition hover:bg-sa/18 active:scale-[0.96]"
          >
            <BookOpen className="h-3.5 w-3.5 shrink-0" strokeWidth={2.2} />
            <span>Library ({libraryCount})</span>
          </button>
        </div>
        <p className="mt-1 text-[12px] leading-snug text-ink-muted">
          Goal and gear changes recompile all 6 phases instantly without wiping history.
        </p>
      </section>

      {/* 24-Week Wave Progression Chart */}
      <section className="rounded-2xl border border-border-dim bg-surface p-3.5">
        <div className="mb-2 flex items-center justify-between gap-2">
          <h2 className="text-[14px] font-bold text-ink">24-Week Wave Volume</h2>
          <button
            type="button"
            onClick={() => {
              tickHaptic(12);
              onOpenWeekInWorkout(currentWeek);
            }}
            className="flex min-h-[44px] shrink-0 items-center gap-1 rounded-xl border border-sa/40 bg-sa/12 px-2.5 text-[11px] font-bold text-sa transition active:scale-[0.96]"
          >
            <span>Open W{currentWeek}</span>
            <ArrowRight className="h-3.5 w-3.5" strokeWidth={2.2} />
          </button>
        </div>
        <WaveProgressionChart
          data={waveSeries}
          currentWeek={currentWeek}
          onSelectWeek={(w) => {
            tickHaptic(12);
            onSelectWeek(w);
            setExpandedPhase(Math.ceil(w / 4));
          }}
        />
      </section>

      {/* Tendon & Muscle Load Map */}
      <section className="rounded-2xl border border-border-dim bg-surface p-3.5">
        <h2 className="mb-2 text-[14px] font-bold text-ink">
          Week {currentWeek} Tendon &amp; Load Map
        </h2>
        <WeeklyTendonLoadMap load={weeklyLoad} />
      </section>

      {/* Goal Configurator Card */}
      <section className="rounded-2xl border border-border-dim bg-surface p-3.5">
        <div className="mb-3 flex items-center gap-2">
          <SlidersHorizontal className="h-4 w-4 text-sa" strokeWidth={2} />
          <h2 className="text-[14px] font-bold text-ink">Goal Configurator</h2>
        </div>

        <div>
          <div className="mb-1.5 font-mono text-[10px] font-bold uppercase tracking-wider text-ink-dim">
            Primary Goal
          </div>
          <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
            {PRIMARY_GOALS.map((g) => {
              const active = profile.primaryGoal === g.id;
              return (
                <button
                  key={g.id}
                  type="button"
                  onClick={() => {
                    tickHaptic(12);
                    onChangePrimaryGoal(g.id);
                  }}
                  aria-pressed={active}
                  className={`min-h-[44px] rounded-xl border px-2 text-[12px] font-bold transition active:scale-[0.97] ${
                    active
                      ? 'border-sa bg-sa/18 text-sa'
                      : 'border-border-dim bg-canvas/80 text-ink-muted hover:text-ink'
                  }`}
                >
                  {g.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="mt-3.5">
          <div className="mb-1.5 font-mono text-[10px] font-bold uppercase tracking-wider text-ink-dim">
            Secondary Goal
          </div>
          <div className="grid grid-cols-3 gap-1.5">
            <button
              type="button"
              onClick={() => {
                tickHaptic(12);
                onChangeSecondaryGoal(undefined);
              }}
              aria-pressed={!profile.secondaryGoal}
              className={`min-h-[44px] rounded-xl border px-2 text-[11.5px] font-semibold transition active:scale-[0.97] ${
                !profile.secondaryGoal
                  ? 'border-ba bg-ba/18 text-ba'
                  : 'border-border-dim bg-canvas/80 text-ink-muted hover:text-ink'
              }`}
            >
              None
            </button>
            {PRIMARY_GOALS.map((g) => {
              const isPrimary = profile.primaryGoal === g.id;
              const active = profile.secondaryGoal === g.id;
              return (
                <button
                  key={g.id}
                  type="button"
                  disabled={isPrimary}
                  onClick={() => {
                    tickHaptic(12);
                    onChangeSecondaryGoal(g.id);
                  }}
                  aria-pressed={active}
                  className={`min-h-[44px] rounded-xl border px-2 text-[11.5px] font-semibold transition active:scale-[0.97] disabled:opacity-30 ${
                    active
                      ? 'border-ba bg-ba/18 text-ba'
                      : 'border-border-dim bg-canvas/80 text-ink-muted hover:text-ink'
                  }`}
                >
                  {g.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="mt-3.5 border-t border-border-dim pt-3">
          <div className="mb-2 font-mono text-[10px] font-bold uppercase tracking-wider text-ink-dim">
            Supporting Skill Roles
          </div>
          <div className="space-y-1.5">
            {remainingSkills.map((skillId) => {
              const ladder = SKILL_LADDERS[skillId];
              const currentRole = profile.goals[skillId]?.role ?? 'off';
              return (
                <div
                  key={skillId}
                  className="flex items-center justify-between gap-2 rounded-xl border border-border-dim bg-canvas/65 px-3 py-1.5"
                >
                  <span className="min-w-0 truncate text-[12.5px] font-semibold text-ink">
                    {ladder.shortName}
                  </span>
                  <div className="flex shrink-0 items-center gap-1">
                    {ROLE_OPTIONS.map((opt) => {
                      const active = currentRole === opt.role;
                      return (
                        <button
                          key={opt.role}
                          type="button"
                          onClick={() => {
                            tickHaptic(12);
                            onChangeSkillRole(skillId, opt.role);
                          }}
                          aria-pressed={active}
                          className={`min-h-[44px] min-w-[46px] rounded-lg border px-2 text-[10.5px] font-bold transition active:scale-[0.96] ${
                            active
                              ? opt.role === 'gtg'
                                ? 'border-gtg/60 bg-gtg/18 text-gtg'
                                : opt.role === 'maintenance'
                                  ? 'border-sa/55 bg-sa/15 text-sa'
                                  : 'border-ink-dim/70 bg-surface-raised text-ink'
                              : 'border-border-dim bg-surface text-ink-dim hover:text-ink-muted'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* Equipment Profile Toggles */}
      <section className="rounded-2xl border border-border-dim bg-surface p-3.5">
        <div className="mb-2.5 flex items-center gap-2">
          <Wrench className="h-4 w-4 text-ink-muted" strokeWidth={2} />
          <div>
            <h2 className="text-[14px] font-bold text-ink">Available Equipment</h2>
            <p className="text-[11px] text-ink-dim">
              Uncheck gear to swap exercises automatically.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {EQUIPMENT_TOGGLES.map((eq) => {
            const active = profile.equipmentAvailable.includes(eq.tag);
            return (
              <button
                key={eq.tag}
                type="button"
                onClick={() => {
                  tickHaptic(12);
                  onToggleEquipment(eq.tag);
                }}
                aria-pressed={active}
                className={`min-h-[44px] rounded-xl border px-3 text-[11.5px] font-semibold transition active:scale-[0.96] ${
                  active
                    ? 'border-done/45 bg-done/12 text-done'
                    : 'border-border-dim bg-canvas/80 text-ink-dim line-through'
                }`}
              >
                {eq.label}
              </button>
            );
          })}
        </div>
      </section>

      {/* Weekly Split Editor + Live Tendon Warnings */}
      <section className="rounded-2xl border border-border-dim bg-surface p-3.5">
        <div className="mb-3 flex items-center justify-between gap-2">
          <div>
            <h2 className="text-[14px] font-bold text-ink">Weekly Split Editor</h2>
            <p className="text-[11px] text-ink-dim">Assign any slot or swap two days.</p>
          </div>
          <div className="flex items-center gap-1.5">
            {hasScheduleOverride && (
              <button
                type="button"
                onClick={() => {
                  tickHaptic(12);
                  onResetSchedule();
                }}
                aria-label="Reset weekly schedule"
                className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-border-dim bg-canvas/80 text-ink-muted transition hover:text-ink active:scale-[0.96]"
              >
                <RotateCcw className="h-4 w-4" strokeWidth={2} />
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                tickHaptic(12);
                onOpenSwapper();
              }}
              className="flex min-h-[44px] shrink-0 items-center gap-1 rounded-xl border border-border-dim bg-surface-raised px-3 text-[11.5px] font-semibold text-ink transition hover:border-sa/40 hover:text-sa active:scale-[0.96]"
            >
              <ArrowLeftRight className="h-3.5 w-3.5" strokeWidth={2} />
              <span>Swap</span>
            </button>
          </div>
        </div>

        {/* Live Interference Warning Pills */}
        {scheduleWarnings.length > 0 && (
          <div className="mb-3 space-y-1.5">
            {scheduleWarnings.map((w, idx) => (
              <div
                key={`${w.title}-${idx}`}
                className={`flex items-start gap-2 rounded-xl border px-3 py-2 text-[11.5px] leading-snug ${
                  w.severity === 'warn'
                    ? 'border-deload/45 bg-deload/10 text-deload'
                    : 'border-sa/35 bg-sa/8 text-sa'
                }`}
              >
                {w.severity === 'warn' ? (
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" strokeWidth={2.2} />
                ) : (
                  <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" strokeWidth={2.2} />
                )}
                <div className="min-w-0">
                  <div className="font-bold">{w.title}</div>
                  <div className="text-[11px] opacity-90">{w.detail}</div>
                </div>
              </div>
            ))}
          </div>
        )}

        <div className="space-y-1.5">
          {DAY_INDICES.map((dayIdx) => (
            <div
              key={dayIdx}
              className="flex items-center gap-2 rounded-xl border border-border-dim bg-canvas/70 px-2.5 py-1.5"
            >
              <span
                className={`w-11 shrink-0 font-mono text-[11.5px] font-bold uppercase ${
                  dayIdx === todayIndex ? 'text-sa' : 'text-ink-muted'
                }`}
              >
                {DAY_NAMES_SHORT[dayIdx]}
              </span>
              <select
                aria-label={`Schedule slot for ${DAY_NAMES_FULL[dayIdx]}`}
                value={schedule[dayIdx]}
                onChange={(e) => {
                  tickHaptic(12);
                  onAssignSlot(dayIdx, e.target.value as DaySlotType);
                }}
                className="min-h-[44px] min-w-0 flex-1 rounded-lg border border-border-dim bg-surface px-2.5 text-[12px] font-semibold text-ink outline-none focus:border-sa"
              >
                {SLOT_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          ))}
        </div>
      </section>

      {/* Expandable Football Lower-Body Modules (zero title truncation) */}
      <section className="rounded-2xl border border-football/35 bg-surface p-3.5">
        <div className="mb-2.5 flex items-center gap-2">
          <Activity className="h-4 w-4 text-football" strokeWidth={2.2} />
          <h2 className="text-[14px] font-bold text-ink">Football Lower-Body Modules</h2>
        </div>

        <div className="space-y-2">
          {footballModules.map((tpl) => {
            const isOpen = openFootballId === tpl.id;
            return (
              <div
                key={tpl.id}
                className="overflow-hidden rounded-xl border border-border-dim bg-canvas/70"
              >
                <button
                  type="button"
                  onClick={() => {
                    tickHaptic(12);
                    setOpenFootballId((prev) => (prev === tpl.id ? null : tpl.id));
                  }}
                  aria-expanded={isOpen}
                  className="flex min-h-[54px] w-full items-start justify-between gap-2 px-3 py-2.5 text-left transition active:bg-surface-raised"
                >
                  <div className="min-w-0">
                    <div className="text-[13px] font-bold leading-snug text-ink">
                      {tpl.name}
                    </div>
                    <div className="mt-0.5 font-mono text-[10.5px] text-football tabular-nums">
                      {tpl.slotType === 'football_match'
                        ? `Match (~90m) · ${tpl.prescriptions.length} recovery drills (~${tpl.durationMinutes}m)`
                        : `${tpl.durationMinutes} min · ${tpl.prescriptions.length} drills`}
                    </div>
                  </div>
                  {isOpen ? (
                    <ChevronUp className="mt-0.5 h-4 w-4 shrink-0 text-ink-muted" />
                  ) : (
                    <ChevronDown className="mt-0.5 h-4 w-4 shrink-0 text-ink-muted" />
                  )}
                </button>

                {isOpen && (
                  <div className="space-y-2 border-t border-border-dim p-3">
                    <p className="text-[11.5px] leading-snug text-ink-muted">
                      {tpl.description}
                    </p>

                    <div className="space-y-1.5">
                      {tpl.prescriptions.map((rx) => {
                        const ex = getExerciseById(rx.exerciseId);
                        return (
                          <button
                            key={rx.id}
                            type="button"
                            onClick={() =>
                              onOpenExercise(rx.exerciseId, rx, 'football', tpl.id)
                            }
                            className="flex min-h-[48px] w-full items-center justify-between gap-2 rounded-lg border border-border-dim bg-surface px-2.5 py-2 text-left transition hover:border-football/45 active:scale-[0.98]"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="text-[12.5px] font-bold leading-snug text-ink">
                                {rx.blockLabel} · {rx.name || ex?.name || rx.exerciseId}
                              </div>
                              <div className="font-mono text-[10px] text-ink-dim tabular-nums">
                                {rx.setsReps} · {rx.tempoOrHold} · {rx.restCue}
                              </div>
                            </div>
                            <ChevronRight className="h-3.5 w-3.5 shrink-0 text-ink-dim" />
                          </button>
                        );
                      })}
                    </div>

                    <div className="pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          tickHaptic(12);
                          onInjectFootball(todayIndex, tpl);
                        }}
                        className="mb-1.5 flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl bg-football px-3 text-[12px] font-bold text-canvas transition active:scale-[0.98]"
                      >
                        <CalendarPlus className="h-4 w-4" strokeWidth={2.2} />
                        <span>Inject into Today ({DAY_NAMES_SHORT[todayIndex]})</span>
                      </button>
                      <div className="grid grid-cols-7 gap-1">
                        {DAY_INDICES.map((d) => (
                          <button
                            key={d}
                            type="button"
                            onClick={() => {
                              tickHaptic(12);
                              onInjectFootball(d, tpl);
                            }}
                            className={`flex min-h-[40px] items-center justify-center rounded-lg border font-mono text-[10px] font-bold transition active:scale-[0.95] ${
                              schedule[d] === tpl.slotType
                                ? 'border-football bg-football/18 text-football'
                                : 'border-border-dim bg-surface text-ink-muted hover:text-ink'
                            }`}
                          >
                            {DAY_NAMES_SHORT[d]}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* 6-Phase 24-Week Roadmap with Slot Switcher & Gate Graduation */}
      <section className="space-y-2.5">
        <h2 className="px-0.5 font-mono text-[11px] font-bold uppercase tracking-wider text-ink-muted">
          6-Phase 3:1 Wave Roadmap
        </h2>

        {program.phases.map((phase) => {
          const isExpanded = expandedPhase === phase.phaseNumber;
          const phaseWeeks = program.weeks.filter(
            (w) => w.phaseNumber === phase.phaseNumber
          );
          const containsCurrent =
            currentWeek >= phase.weekStart && currentWeek <= phase.weekEnd;
          const isFuturePhase = phase.phaseNumber > activePhaseNum;

          const gatesDone = phase.graduationGates.filter((g) => {
            const manual = Boolean(gateChecks[g.id]);
            const auto =
              !isFuturePhase &&
              isGateMet(g, profile.evaluations[g.skillId], profile.benchmarks);
            return manual || auto;
          }).length;

          const getComparedRx = (weekIdx: number): ExercisePrescription | undefined => {
            const w = phaseWeeks[weekIdx];
            if (!w) return undefined;
            if (waveTab === 'c_block') {
              const baDay = Object.values(w.days).find(
                (d) => d.slotType === 'ba_a' || d.slotType === 'ba_b'
              );
              return baDay?.prescriptions.find((p) => p.pairGroup === 'C');
            }
            const day = Object.values(w.days).find((d) => d.slotType === waveTab);
            return day?.prescriptions[0];
          };

          const anchorLabel = getComparedRx(0)?.name ?? 'Primary Pattern';

          return (
            <article
              key={phase.phaseNumber}
              className={`overflow-hidden rounded-2xl border transition ${
                containsCurrent
                  ? 'border-deload/45 bg-surface'
                  : 'border-border-dim bg-surface'
              }`}
            >
              <button
                type="button"
                onClick={() => {
                  tickHaptic(12);
                  setExpandedPhase((prev) =>
                    prev === phase.phaseNumber ? -1 : phase.phaseNumber
                  );
                }}
                aria-expanded={isExpanded}
                className="flex min-h-[58px] w-full items-center justify-between gap-2 px-3.5 py-2.5 text-left transition active:bg-surface-raised"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[13.5px] font-bold leading-snug text-ink">
                      {phase.title}
                    </span>
                    {containsCurrent && (
                      <span className="rounded border border-deload/50 bg-deload/15 px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase text-deload">
                        Active
                      </span>
                    )}
                  </div>
                  <div className="mt-0.5 font-mono text-[10.5px] text-ink-dim tabular-nums">
                    W{phase.weekStart}–W{phase.weekEnd} · Gates {gatesDone}/
                    {phase.graduationGates.length}
                  </div>
                </div>
                {isExpanded ? (
                  <ChevronUp className="h-4 w-4 shrink-0 text-ink-muted" />
                ) : (
                  <ChevronDown className="h-4 w-4 shrink-0 text-ink-muted" />
                )}
              </button>

              {isExpanded && (
                <div className="space-y-3 border-t border-border-dim bg-canvas/55 p-3.5">
                  <p className="text-[12px] leading-snug text-ink-muted">
                    {phase.focusSummary}
                  </p>

                  {/* Week Selector Pills */}
                  <div className="grid grid-cols-4 gap-1.5">
                    {phaseWeeks.map((week) => {
                      const isCurrent = week.weekNumber === currentWeek;
                      const style = WAVE_STYLE[week.waveStage];
                      return (
                        <button
                          key={week.weekNumber}
                          type="button"
                          onClick={() => {
                            tickHaptic(12);
                            onSelectWeek(week.weekNumber);
                          }}
                          aria-pressed={isCurrent}
                          className={`flex min-h-[50px] flex-col items-center justify-center gap-0.5 rounded-xl border px-1 font-mono transition active:scale-[0.96] ${
                            isCurrent
                              ? week.isDeload
                                ? 'border-deload bg-deload/22 text-deload ring-1 ring-deload/50'
                                : 'border-sa bg-sa/18 text-sa ring-1 ring-sa/40'
                              : style.badgeClass
                          }`}
                        >
                          <span className="text-[12px] font-bold tabular-nums">
                            W{week.weekNumber}
                          </span>
                          <span className="text-[8.5px] font-bold uppercase tracking-wider">
                            {style.short}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  {/* Full Wave Comparison Slot Switcher */}
                  <div className="rounded-xl border border-border-dim bg-surface/85 p-2.5">
                    <div className="mb-2 flex flex-wrap items-center gap-1">
                      {WAVE_COMPARE_TABS.map((tab) => {
                        const active = waveTab === tab.id;
                        return (
                          <button
                            key={tab.id}
                            type="button"
                            onClick={() => {
                              tickHaptic(12);
                              setWaveTab(tab.id);
                            }}
                            aria-pressed={active}
                            className={`min-h-[38px] rounded-lg border px-2 font-mono text-[10px] font-bold uppercase transition active:scale-[0.96] ${
                              active
                                ? 'border-sa bg-sa/18 text-sa'
                                : 'border-border-dim bg-canvas/75 text-ink-dim hover:text-ink'
                            }`}
                          >
                            {tab.label}
                          </button>
                        );
                      })}
                    </div>

                    <div className="mb-2 font-mono text-[10px] font-bold uppercase tracking-wider text-ink-muted">
                      {anchorLabel}
                    </div>
                    <div className="space-y-1.5">
                      {phaseWeeks.map((week, idx) => {
                        const rx = getComparedRx(idx);
                        const style = WAVE_STYLE[week.waveStage];
                        return (
                          <div
                            key={week.weekNumber}
                            className="rounded-lg border border-border-dim bg-canvas/75 px-2.5 py-1.5"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span
                                className={`rounded border px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase leading-none ${style.badgeClass}`}
                              >
                                W{week.weekNumber} · {style.short}
                              </span>
                              <span className="truncate font-mono text-[10.5px] font-bold text-ink tabular-nums">
                                {rx?.setsReps ??
                                  `${Math.round(week.volumeMultiplier * 100)}% vol`}
                              </span>
                            </div>
                            <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-[10px] text-ink-dim">
                              <span>{rx?.tempoOrHold ?? week.waveTitle}</span>
                              {rx?.intensity && <span>· {rx.intensity}</span>}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Interactive Graduation Gate Checkboxes + 1-Tap Graduate */}
                  {phase.graduationGates.length > 0 && (
                    <div className="space-y-1.5 rounded-xl border border-border-dim bg-surface/85 p-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-[9.5px] font-bold uppercase tracking-wider text-ink-dim">
                          Graduation Gates
                        </span>
                        {isFuturePhase && (
                          <span className="font-mono text-[9px] text-ink-dim">
                            Locked until P{phase.phaseNumber}
                          </span>
                        )}
                      </div>
                      {phase.graduationGates.map((gate) => {
                        const autoMet =
                          !isFuturePhase &&
                          isGateMet(
                            gate,
                            profile.evaluations[gate.skillId],
                            profile.benchmarks
                          );
                        const manualChecked = Boolean(gateChecks[gate.id]);
                        const resolved = autoMet || manualChecked;
                        const currentRung =
                          profile.evaluations[gate.skillId]?.currentRung ?? 0;
                        const canGraduate = !isFuturePhase && resolved && currentRung < gate.toRung;

                        return (
                          <div
                            key={gate.id}
                            className={`space-y-1.5 rounded-lg border px-2.5 py-2 ${
                              resolved
                                ? 'border-done/45 bg-done/10'
                                : 'border-border-dim bg-canvas/70'
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() => {
                                tickHaptic(12);
                                onToggleGateCheck(gate.id);
                              }}
                              aria-pressed={manualChecked}
                              className="flex min-h-[40px] w-full items-start gap-2.5 text-left active:opacity-80"
                            >
                              <span
                                className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded border ${
                                  resolved
                                    ? 'border-done bg-done/25 text-done'
                                    : 'border-border-dim bg-surface text-transparent'
                                }`}
                              >
                                <Check className="h-3 w-3" strokeWidth={2.8} />
                              </span>
                              <span
                                className={`min-w-0 flex-1 text-[11.5px] leading-snug ${
                                  resolved ? 'text-done' : 'text-ink-muted'
                                }`}
                              >
                                {gate.criterion}
                                {autoMet ? ' (Auto-met)' : ''}
                              </span>
                            </button>

                            {canGraduate && (
                              <button
                                type="button"
                                onClick={() => {
                                  tickHaptic(12);
                                  onGraduateSkill(gate.skillId, gate.toRung);
                                }}
                                className="flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-lg border border-done/50 bg-canvas/85 px-3 text-[11.5px] font-bold text-done transition hover:bg-done/15 active:scale-[0.98]"
                              >
                                <span>
                                  Graduate {SKILL_LADDERS[gate.skillId]?.shortName} → R
                                  {gate.toRung}
                                </span>
                                <ArrowRight className="h-3.5 w-3.5" strokeWidth={2.3} />
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </article>
          );
        })}
      </section>
    </div>
  );
}

export default ProgramView;
