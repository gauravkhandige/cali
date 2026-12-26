import { useState } from 'react';
import {
  ArrowLeftRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Milestone,
  SlidersHorizontal,
} from 'lucide-react';
import { SKILL_LADDERS, SKILL_LADDER_ORDER } from '../data/skillLadders';
import { isGateMet } from '../engine/prilepin';
import type {
  AthleteProfile,
  CompiledProgram,
  DayIndex,
  DaySlotType,
  GoalRole,
  PrimaryGoalId,
  SkillId,
} from '../types/training';
import { DAY_NAMES_SHORT } from '../utils/dateUtils';

export interface RoadmapConfigViewProps {
  program: CompiledProgram;
  profile: AthleteProfile;
  currentWeek: number;
  selectedDayIndex: DayIndex;
  schedule: Record<DayIndex, DaySlotType>;
  gateChecks: Record<string, boolean>;
  onSelectWeek: (weekNumber: number) => void;
  onChangePrimaryGoal: (goal: PrimaryGoalId) => void;
  onChangeSecondaryGoal: (goal: PrimaryGoalId | undefined) => void;
  onChangeSkillRole: (skillId: SkillId, role: GoalRole) => void;
  onOpenSwapper: () => void;
  onJumpToTodayWithDay: (dayIndex: DayIndex) => void;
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

const DAY_INDICES: DayIndex[] = [0, 1, 2, 3, 4, 5, 6];

const SLOT_PILL_META: Record<DaySlotType, { short: string; className: string }> = {
  sa_a: { short: 'SA A', className: 'border-sa/40 bg-sa/12 text-sa' },
  sa_b: { short: 'SA B', className: 'border-sa/40 bg-sa/12 text-sa' },
  ba_a: { short: 'BA A', className: 'border-ba/40 bg-ba/12 text-ba' },
  ba_b: { short: 'BA B', className: 'border-ba/40 bg-ba/12 text-ba' },
  football_match: {
    short: 'Match',
    className: 'border-football/45 bg-football/15 text-football',
  },
  football_a: {
    short: 'FB A',
    className: 'border-football/40 bg-football/12 text-football',
  },
  football_b: {
    short: 'FB B',
    className: 'border-football/40 bg-football/12 text-football',
  },
  rest: {
    short: 'Rest',
    className: 'border-border-dim bg-canvas/70 text-ink-dim',
  },
};

export function RoadmapConfigView({
  program,
  profile,
  currentWeek,
  selectedDayIndex,
  schedule,
  gateChecks,
  onSelectWeek,
  onChangePrimaryGoal,
  onChangeSecondaryGoal,
  onChangeSkillRole,
  onOpenSwapper,
  onJumpToTodayWithDay,
}: RoadmapConfigViewProps) {
  const activePhaseNum = Math.ceil(currentWeek / 4);
  const [expandedPhase, setExpandedPhase] = useState<number>(activePhaseNum);

  const remainingSkills = SKILL_LADDER_ORDER.filter(
    (skillId) => skillId !== profile.primaryGoal && skillId !== profile.secondaryGoal
  );

  return (
    <div className="space-y-3.5 pb-24">
      {/* Header */}
      <section className="rounded-2xl border border-deload/35 bg-surface p-3.5">
        <div className="flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase tracking-wider text-deload">
          <Milestone className="h-3.5 w-3.5" strokeWidth={2.2} />
          <span>24-Week Architecture</span>
        </div>
        <h1 className="mt-1.5 text-[17px] font-bold tracking-tight text-ink">
          Roadmap & Goal Configurator
        </h1>
        <p className="mt-0.5 text-[12px] leading-snug text-ink-muted">
          Switching goals recompiles all 6 phases instantly without wiping logged workouts.
        </p>
      </section>

      {/* Goal Configurator */}
      <section className="rounded-2xl border border-border-dim bg-surface p-3.5">
        <div className="mb-3 flex items-center gap-2">
          <SlidersHorizontal className="h-4 w-4 text-sa" strokeWidth={2} />
          <h2 className="text-[14px] font-bold text-ink">Goal Priority</h2>
        </div>

        {/* Primary Goal */}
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
                  onClick={() => onChangePrimaryGoal(g.id)}
                  aria-pressed={active}
                  className={`min-h-[44px] rounded-xl border px-2.5 text-[12px] font-bold transition active:scale-[0.97] ${
                    active
                      ? 'border-sa bg-sa/18 text-sa'
                      : 'border-border-dim bg-canvas/70 text-ink-muted hover:text-ink'
                  }`}
                >
                  {g.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Secondary Goal */}
        <div className="mt-3.5">
          <div className="mb-1.5 font-mono text-[10px] font-bold uppercase tracking-wider text-ink-dim">
            Secondary Goal
          </div>
          <div className="grid grid-cols-3 gap-1.5">
            <button
              type="button"
              onClick={() => onChangeSecondaryGoal(undefined)}
              aria-pressed={!profile.secondaryGoal}
              className={`min-h-[44px] rounded-xl border px-2 text-[11.5px] font-semibold transition active:scale-[0.97] ${
                !profile.secondaryGoal
                  ? 'border-ba bg-ba/18 text-ba'
                  : 'border-border-dim bg-canvas/70 text-ink-muted hover:text-ink'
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
                  onClick={() => onChangeSecondaryGoal(g.id)}
                  aria-pressed={active}
                  className={`min-h-[44px] rounded-xl border px-2 text-[11.5px] font-semibold transition active:scale-[0.97] disabled:opacity-30 ${
                    active
                      ? 'border-ba bg-ba/18 text-ba'
                      : 'border-border-dim bg-canvas/70 text-ink-muted hover:text-ink'
                  }`}
                >
                  {g.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Remaining skill roles */}
        <div className="mt-3.5 border-t border-border-dim pt-3">
          <div className="mb-2 font-mono text-[10px] font-bold uppercase tracking-wider text-ink-dim">
            Supporting Skill Roles
          </div>
          <div className="space-y-2">
            {remainingSkills.map((skillId) => {
              const ladder = SKILL_LADDERS[skillId];
              const currentRole = profile.goals[skillId]?.role ?? 'off';
              return (
                <div
                  key={skillId}
                  className="flex items-center justify-between gap-2 rounded-xl border border-border-dim bg-canvas/60 px-3 py-1.5"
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
                          onClick={() => onChangeSkillRole(skillId, opt.role)}
                          aria-pressed={active}
                          className={`min-h-[38px] min-w-[46px] rounded-lg border px-2 text-[10.5px] font-bold transition active:scale-[0.96] ${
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

      {/* Weekly Schedule Preview + Quick Swap */}
      <section className="rounded-2xl border border-border-dim bg-surface p-3.5">
        <div className="mb-2.5 flex items-center justify-between gap-2">
          <div>
            <h2 className="text-[13.5px] font-bold text-ink">
              Week {currentWeek} Split Preview
            </h2>
            <p className="text-[11px] text-ink-dim">Tap any day to open it in Today.</p>
          </div>
          <button
            type="button"
            onClick={onOpenSwapper}
            className="flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-xl border border-border-dim bg-surface-raised px-3 text-[11.5px] font-semibold text-ink transition hover:border-sa/40 hover:text-sa active:scale-[0.97]"
          >
            <ArrowLeftRight className="h-3.5 w-3.5" strokeWidth={2} />
            <span>Swap Days</span>
          </button>
        </div>
        <div className="grid grid-cols-7 gap-1">
          {DAY_INDICES.map((idx) => {
            const slotMeta = SLOT_PILL_META[schedule[idx]];
            const isSelected = idx === selectedDayIndex;
            return (
              <button
                key={idx}
                type="button"
                onClick={() => onJumpToTodayWithDay(idx)}
                className={`flex min-h-[50px] min-w-0 flex-col items-center justify-center gap-1 rounded-xl border px-0.5 transition active:scale-[0.96] ${
                  isSelected
                    ? 'border-sa/70 bg-sa/10 ring-1 ring-sa/40'
                    : slotMeta.className
                }`}
              >
                <span className="text-[9.5px] font-bold uppercase tracking-tight text-ink">
                  {DAY_NAMES_SHORT[idx]}
                </span>
                <span className="truncate font-mono text-[8.5px] font-bold leading-none">
                  {slotMeta.short}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {/* 6 Expandable Phase Accordions */}
      <section className="space-y-2.5">
        <h2 className="px-0.5 font-mono text-[11px] font-bold uppercase tracking-wider text-ink-muted">
          6 Phases · 24 Weeks (Auto-Deload Every W4)
        </h2>

        {program.phases.map((phase) => {
          const isExpanded = expandedPhase === phase.phaseNumber;
          const phaseWeeks = program.weeks.filter(
            (w) => w.phaseNumber === phase.phaseNumber
          );
          const containsCurrent =
            currentWeek >= phase.weekStart && currentWeek <= phase.weekEnd;
          const gatesDone = phase.graduationGates.filter(
            (g) =>
              Boolean(gateChecks[g.id]) ||
              isGateMet(g, profile.evaluations[g.skillId], profile.benchmarks)
          ).length;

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
                onClick={() =>
                  setExpandedPhase((prev) =>
                    prev === phase.phaseNumber ? -1 : phase.phaseNumber
                  )
                }
                aria-expanded={isExpanded}
                className="flex min-h-[60px] w-full items-center justify-between gap-2 px-3.5 py-2.5 text-left transition active:bg-surface-raised"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="truncate text-[13.5px] font-bold text-ink">
                      {phase.title}
                    </span>
                    {containsCurrent && (
                      <span className="rounded border border-deload/50 bg-deload/15 px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase text-deload">
                        Active
                      </span>
                    )}
                  </div>
                  <div className="mt-0.5 flex items-center gap-2 font-mono text-[10.5px] text-ink-dim tabular-nums">
                    <span>
                      W{phase.weekStart}–W{phase.weekEnd}
                    </span>
                    <span>
                      · Gates {gatesDone}/{phase.graduationGates.length}
                    </span>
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

                  {/* 4 Week Pills */}
                  <div className="grid grid-cols-4 gap-1.5">
                    {phaseWeeks.map((week, idx) => {
                      const isCurrent = week.weekNumber === currentWeek;
                      return (
                        <button
                          key={week.weekNumber}
                          type="button"
                          onClick={() => onSelectWeek(week.weekNumber)}
                          aria-pressed={isCurrent}
                          className={`flex min-h-[54px] flex-col items-center justify-center gap-0.5 rounded-xl border px-1 font-mono transition active:scale-[0.96] ${
                            isCurrent
                              ? week.isDeload
                                ? 'border-deload bg-deload/22 text-deload ring-1 ring-deload/50'
                                : 'border-sa bg-sa/18 text-sa ring-1 ring-sa/40'
                              : week.isDeload
                                ? 'border-deload/45 bg-deload/10 text-deload'
                                : 'border-border-dim bg-surface text-ink-muted hover:text-ink'
                          }`}
                        >
                          <span className="text-[12px] font-bold tabular-nums">
                            W{week.weekNumber}
                          </span>
                          <span className="text-[8.5px] font-bold uppercase tracking-wider">
                            {week.isDeload ? 'DELOAD' : `P${phase.phaseNumber}W${idx + 1}`}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  {/* Phase Graduation Gates Summary */}
                  {phase.graduationGates.length > 0 && (
                    <div className="space-y-1.5 rounded-xl border border-border-dim bg-surface/80 p-2.5">
                      <div className="font-mono text-[9.5px] font-bold uppercase tracking-wider text-ink-dim">
                        Graduation Gates
                      </div>
                      {phase.graduationGates.map((gate) => {
                        const met =
                          Boolean(gateChecks[gate.id]) ||
                          isGateMet(
                            gate,
                            profile.evaluations[gate.skillId],
                            profile.benchmarks
                          );
                        return (
                          <div
                            key={gate.id}
                            className="flex items-start gap-2 text-[11.5px] leading-snug"
                          >
                            <CheckCircle2
                              className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${
                                met ? 'text-done' : 'text-ink-dim'
                              }`}
                              strokeWidth={2.2}
                            />
                            <span className={met ? 'text-done' : 'text-ink-muted'}>
                              {gate.criterion}
                            </span>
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

export default RoadmapConfigView;
