import { useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Flame,
  HeartPulse,
  Sparkles,
} from 'lucide-react';
import type { DiagramAccent } from '../components/ExerciseDiagram';
import { getExerciseById } from '../data/exerciseDb';
import type {
  DayIndex,
  DaySlotType,
  DayWorkoutLog,
  ExercisePrescription,
  WeekPlan,
  WorkoutDayPlan,
} from '../types/training';
import { DAY_NAMES_FULL, DAY_NAMES_SHORT } from '../utils/dateUtils';
import { tickHaptic } from '../utils/haptics';

export interface WorkoutViewProps {
  weekPlan: WeekPlan;
  selectedDayIndex: DayIndex;
  todayIndex: DayIndex;
  dayPlan: WorkoutDayPlan;
  schedule: Record<DayIndex, DaySlotType>;
  workoutLog?: DayWorkoutLog;
  physioChecks?: Record<string, boolean>;
  exerciseOverrides?: Record<string, string>;
  onSelectDay: (dayIndex: DayIndex) => void;
  onOpenSwapper: () => void;
  onToggleSet: (prescription: ExercisePrescription, setIndex: number) => void;
  onTogglePhysio: (prescriptionId: string) => void;
  onOpenExercise: (
    exerciseId: string,
    prescription?: ExercisePrescription | null,
    accent?: DiagramAccent
  ) => void;
}

const DAY_INDICES: DayIndex[] = [0, 1, 2, 3, 4, 5, 6];

const SLOT_META: Record<
  DaySlotType,
  { badge: string; dotClass: string; accent: DiagramAccent }
> = {
  sa_a: { badge: 'SA', dotClass: 'bg-sa', accent: 'sa' },
  sa_b: { badge: 'SA', dotClass: 'bg-sa', accent: 'sa' },
  ba_a: { badge: 'BA', dotClass: 'bg-ba', accent: 'ba' },
  ba_b: { badge: 'BA', dotClass: 'bg-ba', accent: 'ba' },
  football_match: { badge: 'Match', dotClass: 'bg-football', accent: 'football' },
  football_a: { badge: 'FB A', dotClass: 'bg-football', accent: 'football' },
  football_b: { badge: 'FB B', dotClass: 'bg-football', accent: 'football' },
  rest: { badge: 'Rest', dotClass: 'bg-ink-dim', accent: 'gtg' },
};

const WAVE_BADGE: Record<
  WeekPlan['waveStage'],
  { label: string; className: string }
> = {
  accumulation: {
    label: 'W1 Base',
    className: 'border-sa/40 bg-sa/12 text-sa',
  },
  volume: {
    label: 'W2 Vol',
    className: 'border-ba/45 bg-ba/12 text-ba',
  },
  peak: {
    label: 'W3 Peak',
    className: 'border-gtg/45 bg-gtg/15 text-gtg',
  },
  deload: {
    label: 'W4 Deload',
    className: 'border-deload/50 bg-deload/15 text-deload',
  },
};

function getConnectorColorClass(
  groupKey: string,
  dayAccent: WorkoutDayPlan['accent']
): { rail: string; node: string; badge: string } {
  if (dayAccent === 'football') {
    return {
      rail: 'bg-football/45',
      node: 'bg-football',
      badge: 'border-football/40 bg-football/12 text-football',
    };
  }
  if (dayAccent === 'deload') {
    return {
      rail: 'bg-deload/50',
      node: 'bg-deload',
      badge: 'border-deload/45 bg-deload/12 text-deload',
    };
  }
  if (dayAccent === 'muted') {
    return {
      rail: 'bg-border-dim',
      node: 'bg-ink-dim',
      badge: 'border-border-dim bg-surface-raised text-ink-muted',
    };
  }
  if (groupKey === 'C') {
    return {
      rail: 'bg-gtg/45',
      node: 'bg-gtg',
      badge: 'border-gtg/40 bg-gtg/12 text-gtg',
    };
  }
  if (dayAccent === 'ba') {
    return {
      rail: 'bg-ba/55',
      node: 'bg-ba',
      badge: 'border-ba/40 bg-ba/12 text-ba',
    };
  }
  return {
    rail: 'bg-sa/55',
    node: 'bg-sa',
    badge: 'border-sa/40 bg-sa/12 text-sa',
  };
}

export function WorkoutView({
  weekPlan,
  selectedDayIndex,
  todayIndex,
  dayPlan,
  schedule,
  workoutLog,
  physioChecks = {},
  exerciseOverrides = {},
  onSelectDay,
  onOpenSwapper,
  onToggleSet,
  onTogglePhysio,
  onOpenExercise,
}: WorkoutViewProps) {
  const [warmupOpen, setWarmupOpen] = useState(false);
  const [physioOpen, setPhysioOpen] = useState(false);

  const slotMeta = SLOT_META[dayPlan.slotType];
  const waveInfo = WAVE_BADGE[weekPlan.waveStage];

  const isFootballOrRest =
    dayPlan.slotType === 'football_match' ||
    dayPlan.slotType === 'football_a' ||
    dayPlan.slotType === 'football_b' ||
    dayPlan.slotType === 'rest';

  const effectiveAccent: DiagramAccent =
    weekPlan.isDeload && !isFootballOrRest ? 'deload' : slotMeta.accent;

  const isSetDone = (prescriptionId: string, setIndex: number): boolean => {
    const entries = workoutLog?.sets?.[prescriptionId];
    if (!entries) return false;
    return Boolean(entries.find((e) => e.setIndex === setIndex)?.completed);
  };

  const countDone = (rx: ExercisePrescription): number => {
    const entries = workoutLog?.sets?.[rx.id];
    if (!entries) return 0;
    let total = 0;
    for (let i = 0; i < rx.sets; i++) {
      if (entries.find((e) => e.setIndex === i)?.completed) total++;
    }
    return total;
  };

  const warmupItems = dayPlan.warmup ?? [];
  const warmupDone = warmupItems.filter((rx) => countDone(rx) >= rx.sets).length;

  const physioItems = dayPlan.cooldown ?? [];
  const physioDone = physioItems.filter((rx) => Boolean(physioChecks[rx.id])).length;

  const totalMainSets = useMemo(
    () => dayPlan.prescriptions.reduce((sum, rx) => sum + rx.sets, 0),
    [dayPlan.prescriptions]
  );

  const completedMainSets = useMemo(
    () => dayPlan.prescriptions.reduce((sum, rx) => sum + countDone(rx), 0),
    [dayPlan.prescriptions, workoutLog]
  );

  const pairedGroups = useMemo(() => {
    const groups: Array<{
      key: string;
      pairTitle: string;
      isPaired: boolean;
      items: ExercisePrescription[];
    }> = [];

    for (const rx of dayPlan.prescriptions) {
      const groupKey = rx.pairGroup ?? `single_${rx.id}`;
      const existing = groups.find((g) => g.key === groupKey);
      if (existing) {
        existing.items.push(rx);
        existing.isPaired = existing.items.length > 1;
      } else {
        groups.push({
          key: groupKey,
          pairTitle: rx.pairGroup ? `PAIR ${rx.pairGroup}` : rx.blockLabel,
          isPaired: false,
          items: [rx],
        });
      }
    }

    return groups;
  }, [dayPlan.prescriptions]);

  return (
    <div className="space-y-3">
      {/* Interactive Mon-Sun Day Strip */}
      <div className="overflow-x-auto overscroll-x-contain pb-0.5">
        <div className="grid min-w-[320px] grid-cols-7 gap-1">
          {DAY_INDICES.map((idx) => {
            const meta = SLOT_META[schedule[idx]];
            const isSelected = idx === selectedDayIndex;
            const isToday = idx === todayIndex;

            return (
              <button
                key={idx}
                type="button"
                onClick={() => {
                  tickHaptic(12);
                  onSelectDay(idx);
                }}
                aria-pressed={isSelected}
                aria-label={`${DAY_NAMES_FULL[idx]}: ${meta.badge}${isToday ? ' (Today)' : ''}`}
                className={`relative flex min-h-[48px] flex-col items-center justify-center gap-1 rounded-xl border px-0.5 transition active:scale-[0.96] ${
                  isSelected
                    ? 'border-sa/70 bg-sa/12 text-ink ring-1 ring-sa/35'
                    : isToday
                      ? 'border-ink-dim/60 bg-surface-raised text-ink'
                      : 'border-border-dim bg-surface text-ink-muted hover:text-ink'
                }`}
              >
                <span className="text-[10.5px] font-bold leading-none tracking-tight">
                  {DAY_NAMES_SHORT[idx]}
                </span>
                <span
                  aria-hidden="true"
                  className={`h-1.5 w-1.5 rounded-full ${meta.dotClass}`}
                />
                {isToday && (
                  <span
                    aria-hidden="true"
                    className="absolute inset-x-2.5 bottom-1 h-[2px] rounded-full bg-sa"
                  />
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Compact Session Summary Banner (2 lines max) */}
      <section className="flex items-center justify-between gap-2.5 rounded-2xl border border-border-dim bg-surface px-3.5 py-2.5">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <h1 className="truncate text-[15px] font-bold leading-tight tracking-tight text-ink">
              {dayPlan.title}
            </h1>
          </div>
          <div className="mt-1 flex items-center gap-1.5">
            <span
              className={`shrink-0 rounded border px-1.5 py-0.5 font-mono text-[9.5px] font-bold uppercase leading-none ${waveInfo.className}`}
            >
              {waveInfo.label}
            </span>
            <span className="truncate font-mono text-[11px] font-medium text-ink-muted tabular-nums">
              {completedMainSets}/{totalMainSets} sets · ~{dayPlan.estimatedMinutes}m
            </span>
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            tickHaptic(12);
            onOpenSwapper();
          }}
          className="flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-xl border border-border-dim bg-surface-raised px-2.5 text-[11.5px] font-semibold text-ink transition hover:border-sa/40 hover:text-sa active:scale-[0.96]"
        >
          <ArrowLeftRight className="h-3.5 w-3.5 shrink-0" strokeWidth={2} />
          <span>Swap Day</span>
        </button>
      </section>

      {/* Collapsible 5-Min Prime (default collapsed) */}
      {warmupItems.length > 0 && (
        <section className="overflow-hidden rounded-2xl border border-border-dim bg-surface">
          <button
            type="button"
            onClick={() => {
              tickHaptic(12);
              setWarmupOpen((prev) => !prev);
            }}
            aria-expanded={warmupOpen}
            className="flex min-h-[46px] w-full items-center justify-between gap-2 px-3.5 py-2 text-left transition active:bg-surface-raised"
          >
            <div className="flex min-w-0 items-center gap-2">
              <Flame className="h-4 w-4 shrink-0 text-deload" strokeWidth={2} />
              <span className="truncate text-[13px] font-bold text-ink">5-Min Prime</span>
              <span className="shrink-0 font-mono text-[11px] font-semibold text-ink-dim tabular-nums">
                {warmupDone}/{warmupItems.length}
              </span>
            </div>
            {warmupOpen ? (
              <ChevronUp className="h-4 w-4 shrink-0 text-ink-muted" />
            ) : (
              <ChevronDown className="h-4 w-4 shrink-0 text-ink-muted" />
            )}
          </button>

          {warmupOpen && (
            <div className="divide-y divide-border-dim border-t border-border-dim bg-canvas/55">
              {warmupItems.map((rx) => {
                const ex = getExerciseById(rx.exerciseId);
                const done = isSetDone(rx.id, 0);
                return (
                  <div
                    key={rx.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => onOpenExercise(rx.exerciseId, rx, 'deload')}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onOpenExercise(rx.exerciseId, rx, 'deload');
                      }
                    }}
                    className="flex min-h-[52px] cursor-pointer items-center justify-between gap-2.5 px-3.5 py-2 transition active:bg-surface-raised"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono text-[10px] font-bold text-deload">
                          {rx.blockLabel}
                        </span>
                        <span
                          className={`truncate text-[13px] font-semibold ${
                            done ? 'text-ink-muted line-through' : 'text-ink'
                          }`}
                        >
                          {rx.name || ex?.name || rx.exerciseId}
                        </span>
                      </div>
                      <div className="truncate font-mono text-[10.5px] text-ink-dim tabular-nums">
                        {rx.setsReps} · {rx.tempoOrHold}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        tickHaptic(12);
                        onToggleSet(rx, 0);
                      }}
                      aria-label={`Toggle ${rx.name} warm-up`}
                      aria-pressed={done}
                      className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border transition active:scale-[0.94] ${
                        done
                          ? 'border-done/60 bg-done/18 text-done'
                          : 'border-border-dim bg-surface text-ink-muted hover:border-deload/50'
                      }`}
                    >
                      {done ? (
                        <Check className="h-4 w-4" strokeWidth={2.6} />
                      ) : (
                        <span className="font-mono text-[12px] font-bold">1</span>
                      )}
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Rest / Match Calm Context Note */}
      {(dayPlan.slotType === 'rest' || dayPlan.slotType === 'football_match') &&
        dayPlan.notes && (
          <p className="rounded-xl border border-border-dim bg-surface/75 px-3.5 py-2.5 text-[12px] leading-snug text-ink-muted">
            {dayPlan.notes}
          </p>
        )}

      {/* Paired Workout Cards (PAIR A, PAIR B, PAIR C) */}
      <div className="space-y-4">
        {pairedGroups.map((group) => {
          const colors = getConnectorColorClass(group.key, dayPlan.accent);

          return (
            <section key={group.key} className="space-y-2">
              {group.isPaired && (
                <div className="flex items-center justify-between px-1">
                  <span className="font-mono text-[10.5px] font-bold uppercase tracking-wider text-ink-muted">
                    {group.pairTitle}
                  </span>
                  <span className="font-mono text-[10px] text-ink-dim">
                    Alternate sets
                  </span>
                </div>
              )}

              <div className="relative space-y-2.5">
                {group.isPaired && (
                  <span
                    aria-hidden="true"
                    className={`absolute bottom-6 left-[11px] top-6 w-[2px] rounded-full ${colors.rail}`}
                  />
                )}

                {group.items.map((rx) => {
                  const ex = getExerciseById(rx.exerciseId);
                  const isOverridden = Boolean(exerciseOverrides[rx.id]);
                  const doneCount = countDone(rx);
                  const allDone = rx.sets > 0 && doneCount === rx.sets;

                  return (
                    <div
                      key={rx.id}
                      className={group.isPaired ? 'relative pl-6' : 'relative'}
                    >
                      {group.isPaired && (
                        <span
                          aria-hidden="true"
                          className={`absolute left-[7px] top-5 h-2.5 w-2.5 rounded-full ring-2 ring-canvas ${colors.node}`}
                        />
                      )}

                      <div
                        role="button"
                        tabIndex={0}
                        onClick={() => onOpenExercise(rx.exerciseId, rx, effectiveAccent)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            onOpenExercise(rx.exerciseId, rx, effectiveAccent);
                          }
                        }}
                        className={`cursor-pointer rounded-2xl border p-3.5 transition active:scale-[0.99] ${
                          allDone
                            ? 'border-done/40 bg-done/[0.04]'
                            : 'border-border-dim bg-surface hover:border-ink-dim/60'
                        }`}
                      >
                        {/* Top row: block tag + name + Swapped + chevron */}
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex min-w-0 flex-1 items-start gap-2">
                            <span
                              className={`mt-0.5 shrink-0 rounded border px-1.5 py-0.5 font-mono text-[10px] font-bold leading-none ${colors.badge}`}
                            >
                              {rx.blockLabel}
                            </span>
                            <div className="min-w-0 flex-1">
                              <h2 className="text-[14.5px] font-bold leading-snug text-ink">
                                {rx.name || ex?.name || rx.exerciseId}
                              </h2>
                              {isOverridden && (
                                <span className="mt-1 inline-block rounded border border-deload/45 bg-deload/12 px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase leading-none text-deload">
                                  Swapped
                                </span>
                              )}
                            </div>
                          </div>
                          <ChevronRight className="mt-0.5 h-4 w-4 shrink-0 text-ink-dim" />
                        </div>

                        {/* Middle row: High-contrast scannable spec pills */}
                        <div className="mt-2.5 flex flex-wrap items-center gap-1.5 font-mono text-[10.5px] font-semibold tabular-nums">
                          <span className="rounded-md border border-border-dim bg-surface-raised px-2 py-0.5 text-ink">
                            {rx.setsReps}
                          </span>
                          <span className="rounded-md border border-border-dim bg-canvas/85 px-2 py-0.5 text-ink-muted">
                            {rx.tempoOrHold}
                          </span>
                          <span className="rounded-md border border-border-dim bg-canvas/85 px-2 py-0.5 text-ink-muted">
                            {rx.intensity}
                          </span>
                          <span className="rounded-md border border-border-dim bg-canvas/85 px-2 py-0.5 text-ink-dim">
                            {rx.restCue}
                          </span>
                        </div>

                        {/* Technical Cue + Progression Trigger */}
                        <div className="mt-2.5 space-y-0.5">
                          <p className="text-[12px] leading-snug text-slate-300">
                            {rx.keyCue}
                          </p>
                          <p className="text-[11px] leading-snug text-ink-dim">
                            <span className="font-mono font-bold uppercase text-ink-muted">
                              Next:{' '}
                            </span>
                            {rx.progressionTrigger}
                          </p>
                        </div>

                        {/* Bottom row: Large 40x40px numbered set dots */}
                        <div className="mt-3 flex flex-wrap items-center gap-2">
                          {Array.from({ length: rx.sets }).map((_, setIdx) => {
                            const done = isSetDone(rx.id, setIdx);
                            return (
                              <button
                                key={setIdx}
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  tickHaptic(12);
                                  onToggleSet(rx, setIdx);
                                }}
                                aria-label={`${rx.name} set ${setIdx + 1} ${done ? 'completed' : 'incomplete'}`}
                                aria-pressed={done}
                                className={`flex h-10 w-10 items-center justify-center rounded-xl border font-mono text-[13px] font-bold tabular-nums transition active:scale-[0.94] ${
                                  done
                                    ? 'border-done/60 bg-done/18 text-done'
                                    : 'border-border-dim bg-canvas/85 text-ink-muted hover:border-ink-dim'
                                }`}
                              >
                                {done ? (
                                  <Check className="h-4 w-4" strokeWidth={2.6} />
                                ) : (
                                  setIdx + 1
                                )}
                              </button>
                            );
                          })}
                          <span className="ml-auto font-mono text-[11px] font-semibold text-ink-dim tabular-nums">
                            {doneCount}/{rx.sets}
                          </span>
                        </div>

                        {/* Optional rest-period mobility chip */}
                        {rx.restMobilityNote && rx.restMobilityExerciseId && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              tickHaptic(12);
                              onOpenExercise(rx.restMobilityExerciseId!, null, 'gtg');
                            }}
                            className="mt-2.5 flex min-h-[38px] w-full items-center justify-between gap-2 rounded-lg border border-gtg/30 bg-gtg/8 px-2.5 py-1.5 text-left text-[11px] font-medium text-gtg transition hover:bg-gtg/14 active:scale-[0.98]"
                          >
                            <span className="flex min-w-0 items-center gap-1.5">
                              <Sparkles className="h-3.5 w-3.5 shrink-0" strokeWidth={2} />
                              <span className="truncate">{rx.restMobilityNote}</span>
                            </span>
                            <ChevronRight className="h-3.5 w-3.5 shrink-0 opacity-80" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          );
        })}
      </div>

      {/* Collapsible PM Physio Bar (default collapsed) */}
      {physioItems.length > 0 && (
        <section className="overflow-hidden rounded-2xl border border-border-dim bg-surface">
          <button
            type="button"
            onClick={() => {
              tickHaptic(12);
              setPhysioOpen((prev) => !prev);
            }}
            aria-expanded={physioOpen}
            className="flex min-h-[46px] w-full items-center justify-between gap-2 px-3.5 py-2 text-left transition active:bg-surface-raised"
          >
            <div className="flex min-w-0 items-center gap-2">
              <HeartPulse className="h-4 w-4 shrink-0 text-gtg" strokeWidth={2} />
              <span className="truncate text-[13px] font-bold text-ink">PM Physio</span>
              <span className="shrink-0 font-mono text-[11px] font-semibold text-ink-dim tabular-nums">
                {physioDone}/{physioItems.length}
              </span>
            </div>
            {physioOpen ? (
              <ChevronUp className="h-4 w-4 shrink-0 text-ink-muted" />
            ) : (
              <ChevronDown className="h-4 w-4 shrink-0 text-ink-muted" />
            )}
          </button>

          {physioOpen && (
            <div className="divide-y divide-border-dim border-t border-border-dim bg-canvas/55">
              {physioItems.map((rx) => {
                const ex = getExerciseById(rx.exerciseId);
                const checked = Boolean(physioChecks[rx.id]);
                return (
                  <div
                    key={rx.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => onOpenExercise(rx.exerciseId, rx, 'gtg')}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onOpenExercise(rx.exerciseId, rx, 'gtg');
                      }
                    }}
                    className="flex min-h-[52px] cursor-pointer items-center justify-between gap-2.5 px-3.5 py-2 transition active:bg-surface-raised"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono text-[10px] font-bold text-gtg">
                          {rx.blockLabel}
                        </span>
                        <span
                          className={`truncate text-[13px] font-semibold ${
                            checked ? 'text-ink-muted line-through' : 'text-ink'
                          }`}
                        >
                          {rx.name || ex?.name || rx.exerciseId}
                        </span>
                      </div>
                      <div className="truncate font-mono text-[10.5px] text-ink-dim tabular-nums">
                        {rx.setsReps} · {rx.tempoOrHold}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        tickHaptic(12);
                        onTogglePhysio(rx.id);
                      }}
                      aria-label={`Toggle ${rx.name} physio item`}
                      aria-pressed={checked}
                      className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border transition active:scale-[0.94] ${
                        checked
                          ? 'border-done/60 bg-done/18 text-done'
                          : 'border-border-dim bg-surface text-ink-dim hover:border-gtg/50'
                      }`}
                    >
                      {checked ? (
                        <Check className="h-4 w-4" strokeWidth={2.6} />
                      ) : (
                        <span className="h-2.5 w-2.5 rounded-full border border-ink-dim" />
                      )}
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}
    </div>
  );
}

export default WorkoutView;
