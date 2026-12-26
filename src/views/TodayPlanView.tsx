import { useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Clock,
  Flame,
  HeartPulse,
  Sparkles,
  Timer,
  Zap,
} from 'lucide-react';
import type { DiagramAccent } from '../components/ExerciseDiagram';
import { getExerciseById } from '../data/exerciseDb';
import type {
  DayIndex,
  DaySlotType,
  DayWorkoutLog,
  GtGLogEntry,
  GtGSkillItem,
  Prescription,
  WeekPlan,
  WorkoutDayPlan,
} from '../types/training';
import { DAY_NAMES_FULL, DAY_NAMES_SHORT, formatElapsedAgo } from '../utils/dateUtils';

export interface TodayPlanViewProps {
  weekPlan: WeekPlan;
  selectedDayIndex: DayIndex;
  todayIndex: DayIndex;
  dateKey: string;
  dayPlan: WorkoutDayPlan;
  schedule: Record<DayIndex, DaySlotType>;
  workoutLog?: DayWorkoutLog;
  physioChecks?: Record<string, boolean>;
  exerciseOverrides?: Record<string, string>;
  gtgItems: GtGSkillItem[];
  gtgLogs: GtGLogEntry[];
  onSelectDay: (dayIndex: DayIndex) => void;
  onOpenSwapper: () => void;
  onOpenTimer: () => void;
  onJumpToGtG: () => void;
  onToggleSet: (prescription: Prescription, setIndex: number) => void;
  onTogglePhysio: (prescriptionId: string) => void;
  onLogGtGMicroSet: (item: GtGSkillItem) => void;
  onOpenExercise: (
    exerciseId: string,
    prescription?: Prescription | null,
    accent?: DiagramAccent
  ) => void;
  onStartHoldTimer?: (targetSec: number, label: string) => void;
  onResetWeekSchedule?: () => void;
  hasScheduleOverride?: boolean;
}

const DAY_INDICES: DayIndex[] = [0, 1, 2, 3, 4, 5, 6];

const SLOT_SHORT_META: Record<
  DaySlotType,
  { badge: string; dotClass: string; badgeClass: string; accent: DiagramAccent }
> = {
  sa_a: {
    badge: 'SA',
    dotClass: 'bg-sa',
    badgeClass: 'border-sa/40 bg-sa/12 text-sa',
    accent: 'sa',
  },
  sa_b: {
    badge: 'SA',
    dotClass: 'bg-sa',
    badgeClass: 'border-sa/40 bg-sa/12 text-sa',
    accent: 'sa',
  },
  ba_a: {
    badge: 'BA',
    dotClass: 'bg-ba',
    badgeClass: 'border-ba/40 bg-ba/12 text-ba',
    accent: 'ba',
  },
  ba_b: {
    badge: 'BA',
    dotClass: 'bg-ba',
    badgeClass: 'border-ba/40 bg-ba/12 text-ba',
    accent: 'ba',
  },
  football_match: {
    badge: 'Match',
    dotClass: 'bg-football',
    badgeClass: 'border-football/45 bg-football/15 text-football',
    accent: 'football',
  },
  football_a: {
    badge: 'Football',
    dotClass: 'bg-football',
    badgeClass: 'border-football/40 bg-football/12 text-football',
    accent: 'football',
  },
  football_b: {
    badge: 'Football',
    dotClass: 'bg-football',
    badgeClass: 'border-football/40 bg-football/12 text-football',
    accent: 'football',
  },
  rest: {
    badge: 'Rest',
    dotClass: 'bg-ink-dim',
    badgeClass: 'border-border-dim bg-surface-raised text-ink-muted',
    accent: 'gtg',
  },
};

function formatRestShort(seconds: number): string {
  if (seconds <= 0) return 'No rest';
  if (seconds % 60 === 0) return `${seconds / 60}m rest`;
  if (seconds > 60) return `${Math.floor(seconds / 60)}m ${seconds % 60}s rest`;
  return `${seconds}s rest`;
}

function getPairRailClass(group: string, dayAccent: WorkoutDayPlan['accent']): string {
  if (dayAccent === 'football') return 'border-l-football/60';
  if (dayAccent === 'deload') return 'border-l-deload/65';
  if (dayAccent === 'muted') return 'border-l-border-dim';
  if (group === 'A') {
    return dayAccent === 'sa' ? 'border-l-sa/80' : 'border-l-ba/80';
  }
  if (group === 'B') {
    return dayAccent === 'sa' ? 'border-l-sa/45' : 'border-l-ba/45';
  }
  return 'border-l-gtg/55';
}

export function TodayPlanView({
  weekPlan,
  selectedDayIndex,
  todayIndex,
  dayPlan,
  schedule,
  workoutLog,
  physioChecks = {},
  exerciseOverrides = {},
  gtgItems,
  gtgLogs,
  onSelectDay,
  onOpenSwapper,
  onOpenTimer,
  onJumpToGtG,
  onToggleSet,
  onTogglePhysio,
  onLogGtGMicroSet,
  onOpenExercise,
  onStartHoldTimer,
}: TodayPlanViewProps) {
  const [warmupOpen, setWarmupOpen] = useState(false);
  const [physioOpen, setPhysioOpen] = useState(false);

  const slotMeta = SLOT_SHORT_META[dayPlan.slotType];
  const effectiveAccent: DiagramAccent =
    weekPlan.isDeload &&
    dayPlan.slotType !== 'football_match' &&
    dayPlan.slotType !== 'football_a' &&
    dayPlan.slotType !== 'football_b' &&
    dayPlan.slotType !== 'rest'
      ? 'deload'
      : slotMeta.accent;

  const isSetCompleted = (prescriptionId: string, setIndex: number): boolean => {
    const entries = workoutLog?.sets?.[prescriptionId];
    if (!entries) return false;
    return Boolean(entries.find((e) => e.setIndex === setIndex)?.completed);
  };

  const countCompletedForRx = (rx: Prescription): number => {
    const entries = workoutLog?.sets?.[rx.id];
    if (!entries) return 0;
    let count = 0;
    for (let i = 0; i < rx.sets; i++) {
      if (entries.find((e) => e.setIndex === i)?.completed) count++;
    }
    return count;
  };

  const totalMainSets = useMemo(
    () => dayPlan.prescriptions.reduce((sum, rx) => sum + rx.sets, 0),
    [dayPlan.prescriptions]
  );

  const completedMainSets = useMemo(
    () => dayPlan.prescriptions.reduce((sum, rx) => sum + countCompletedForRx(rx), 0),
    [dayPlan.prescriptions, workoutLog]
  );

  const progressPct =
    totalMainSets > 0 ? Math.min(100, Math.round((completedMainSets / totalMainSets) * 100)) : 0;

  const warmupItems = dayPlan.warmup ?? [];
  const warmupDoneCount = warmupItems.filter((rx) => countCompletedForRx(rx) >= rx.sets).length;

  const physioItems = dayPlan.cooldown ?? [];
  const physioDoneCount = physioItems.filter((rx) => Boolean(physioChecks[rx.id])).length;

  const enabledGtgItems = useMemo(
    () => gtgItems.filter((item) => item.enabled),
    [gtgItems]
  );

  const groupedBlocks = useMemo(() => {
    const groups: Array<{ key: string; label: string; isPaired: boolean; items: Prescription[] }> =
      [];
    for (const rx of dayPlan.prescriptions) {
      const groupKey = rx.pairGroup ?? `single_${rx.id}`;
      const existing = groups.find((g) => g.key === groupKey);
      if (existing) {
        existing.items.push(rx);
        existing.isPaired = existing.items.length > 1;
      } else {
        groups.push({
          key: groupKey,
          label: rx.pairGroup ? `Pair ${rx.pairGroup}` : rx.blockLabel,
          isPaired: false,
          items: [rx],
        });
      }
    }
    return groups;
  }, [dayPlan.prescriptions]);

  const isFootballDay =
    dayPlan.slotType === 'football_match' ||
    dayPlan.slotType === 'football_a' ||
    dayPlan.slotType === 'football_b';
  const isRestDay = dayPlan.slotType === 'rest';

  return (
    <div className="space-y-3 pb-24">
      {/* 7-day selector strip + 1-tap Swap Days */}
      <section className="rounded-2xl border border-border-dim bg-surface p-2.5">
        <div className="mb-2 flex items-center justify-between gap-2 px-0.5">
          <div className="flex min-w-0 items-center gap-1.5">
            <span className="text-[12px] font-bold tracking-tight text-ink">
              {DAY_NAMES_FULL[selectedDayIndex]}
            </span>
            {selectedDayIndex === todayIndex && (
              <span className="rounded-full border border-sa/40 bg-sa/12 px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase tracking-wider text-sa">
                Today
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={onOpenSwapper}
            className="flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-xl border border-border-dim bg-surface-raised px-3 text-[11.5px] font-semibold text-ink transition hover:border-sa/40 hover:text-sa active:scale-[0.97]"
          >
            <ArrowLeftRight className="h-3.5 w-3.5 shrink-0" strokeWidth={2} />
            <span>Swap Days</span>
          </button>
        </div>

        <div className="grid grid-cols-7 gap-1">
          {DAY_INDICES.map((idx) => {
            const slot = schedule[idx];
            const meta = SLOT_SHORT_META[slot];
            const isSelected = idx === selectedDayIndex;
            const isToday = idx === todayIndex;

            return (
              <button
                key={idx}
                type="button"
                onClick={() => onSelectDay(idx)}
                aria-pressed={isSelected}
                aria-label={`${DAY_NAMES_FULL[idx]}: ${meta.badge}${isToday ? ' (Today)' : ''}`}
                className={`relative flex min-h-[48px] min-w-0 flex-col items-center justify-center gap-1 rounded-xl border px-0.5 transition active:scale-[0.96] ${
                  isSelected
                    ? 'border-sa/70 bg-sa/12 text-ink ring-1 ring-sa/40'
                    : isToday
                      ? 'border-ink-dim/60 bg-surface-raised text-ink'
                      : 'border-border-dim bg-canvas/70 text-ink-muted hover:text-ink'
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
      </section>

      {/* Compact Daily GtG Strip */}
      {enabledGtgItems.length > 0 && (
        <section className="rounded-2xl border border-gtg/30 bg-surface p-2.5">
          <div className="mb-2 flex items-center justify-between gap-2 px-0.5">
            <div className="flex min-w-0 items-center gap-1.5">
              <Zap className="h-3.5 w-3.5 shrink-0 text-gtg" strokeWidth={2.2} />
              <span className="truncate font-mono text-[10px] font-bold uppercase tracking-wider text-gtg">
                Daily GtG · RPE ≤ 6
              </span>
            </div>
            <button
              type="button"
              onClick={onJumpToGtG}
              className="flex min-h-[36px] shrink-0 items-center gap-0.5 rounded-lg px-2 text-[11px] font-semibold text-gtg transition hover:bg-gtg/10 active:scale-[0.97]"
            >
              <span>Open Hub</span>
              <ChevronRight className="h-3.5 w-3.5" strokeWidth={2.2} />
            </button>
          </div>

          <div className="space-y-1.5">
            {enabledGtgItems.map((item) => {
              const itemLogs = gtgLogs.filter((entry) => entry.itemId === item.id);
              const doneCount = itemLogs.length;
              const lastTs =
                itemLogs.length > 0
                  ? Math.max(...itemLogs.map((entry) => entry.timestampMs))
                  : null;
              const shortName = getExerciseById(item.exerciseId)?.shortName ?? item.label;

              return (
                <div
                  key={item.id}
                  className="flex flex-col gap-1.5 rounded-xl border border-border-dim bg-canvas/70 px-2.5 py-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => onOpenExercise(item.exerciseId, null, 'gtg')}
                      className="min-w-0 truncate text-left text-[12px] font-semibold text-ink transition hover:text-gtg"
                    >
                      {shortName}
                    </button>
                    <span className="shrink-0 font-mono text-[10px] text-ink-dim tabular-nums">
                      {formatElapsedAgo(lastTs)}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {Array.from({ length: item.dailyTargetSets }).map((_, idx) => {
                      const filled = idx < doneCount;
                      return (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => onLogGtGMicroSet(item)}
                          disabled={filled}
                          aria-label={`${shortName} micro-set ${idx + 1}${filled ? ' completed' : ' tap to log'}`}
                          className={`flex h-8 min-w-[34px] items-center justify-center rounded-lg border font-mono text-[11px] font-bold tabular-nums transition active:scale-[0.94] ${
                            filled
                              ? 'border-done/60 bg-done/18 text-done'
                              : 'border-gtg/35 bg-surface text-ink-muted hover:border-gtg hover:text-gtg'
                          }`}
                        >
                          {filled ? <Check className="h-3.5 w-3.5" strokeWidth={2.6} /> : idx + 1}
                        </button>
                      );
                    })}
                    <span className="ml-auto font-mono text-[10px] text-ink-dim tabular-nums">
                      {doneCount}/{item.dailyTargetSets}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Workout Header Card */}
      <section className="rounded-2xl border border-border-dim bg-surface p-3.5">
        <div className="flex items-start justify-between gap-2.5">
          <div className="min-w-0">
            <div className="mb-1.5 flex flex-wrap items-center gap-1.5">
              <span
                className={`rounded-md border px-2 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wider ${slotMeta.badgeClass}`}
              >
                {slotMeta.badge}
              </span>
              <span className="inline-flex items-center gap-1 rounded-md border border-border-dim bg-canvas/80 px-2 py-0.5 font-mono text-[10px] font-semibold text-ink-muted tabular-nums">
                <Clock className="h-3 w-3" strokeWidth={2} />~{dayPlan.estimatedMinutes}m
              </span>
              {weekPlan.isDeload && (
                <span className="rounded-md border border-deload/50 bg-deload/15 px-2 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wider text-deload">
                  DELOAD
                </span>
              )}
            </div>
            <h1 className="text-[17px] font-bold leading-snug tracking-tight text-ink">
              {dayPlan.title}
            </h1>
            {dayPlan.subtitle && (
              <p className="mt-0.5 text-[12px] leading-snug text-ink-muted">
                {dayPlan.subtitle}
              </p>
            )}
          </div>

          <button
            type="button"
            onClick={onOpenTimer}
            className="flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-xl border border-sa/40 bg-sa/10 px-3 text-[11.5px] font-bold text-sa transition hover:bg-sa/18 active:scale-[0.96]"
          >
            <Timer className="h-4 w-4 shrink-0" strokeWidth={2.2} />
            <span>Timer</span>
          </button>
        </div>

        {/* Progress Bar */}
        {totalMainSets > 0 && (
          <div className="mt-3">
            <div className="mb-1 flex items-center justify-between text-[11px]">
              <span className="font-medium text-ink-muted">Session progress</span>
              <span
                className={`font-mono font-bold tabular-nums ${
                  progressPct === 100 ? 'text-done' : 'text-ink'
                }`}
              >
                {completedMainSets}/{totalMainSets} sets ({progressPct}%)
              </span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-surface-raised">
              <div
                className={`h-full rounded-full transition-[width] duration-200 ${
                  progressPct === 100
                    ? 'bg-done'
                    : isFootballDay
                      ? 'bg-football'
                      : weekPlan.isDeload
                        ? 'bg-deload'
                        : dayPlan.slotType === 'ba_a' || dayPlan.slotType === 'ba_b'
                          ? 'bg-ba'
                          : 'bg-sa'
                }`}
                style={{ width: `${progressPct}%` }}
              />
            </div>
          </div>
        )}

        {(isRestDay || dayPlan.slotType === 'football_match') && (
          <div className="mt-3 flex items-center justify-between gap-2 rounded-xl border border-border-dim bg-canvas/70 px-3 py-2">
            <p className="min-w-0 text-[11.5px] leading-snug text-ink-muted">
              {dayPlan.notes}
            </p>
            <button
              type="button"
              onClick={onOpenSwapper}
              className="flex min-h-[44px] shrink-0 items-center gap-1 rounded-lg border border-border-dim bg-surface-raised px-2.5 text-[11px] font-semibold text-ink active:scale-[0.97]"
            >
              <ArrowLeftRight className="h-3.5 w-3.5" strokeWidth={2} />
              <span>Swap</span>
            </button>
          </div>
        )}
      </section>

      {/* Pre-Workout 5-min Activation Prime */}
      {warmupItems.length > 0 && (
        <section className="overflow-hidden rounded-2xl border border-border-dim bg-surface">
          <button
            type="button"
            onClick={() => setWarmupOpen((prev) => !prev)}
            aria-expanded={warmupOpen}
            className="flex min-h-[48px] w-full items-center justify-between gap-2 px-3.5 py-2.5 text-left transition active:bg-surface-raised"
          >
            <div className="flex min-w-0 items-center gap-2">
              <Flame className="h-4 w-4 shrink-0 text-deload" strokeWidth={2} />
              <span className="truncate text-[13px] font-bold text-ink">
                5-Min Activation Prime
              </span>
              <span className="shrink-0 font-mono text-[10.5px] font-semibold text-ink-dim tabular-nums">
                {warmupDoneCount}/{warmupItems.length}
              </span>
            </div>
            {warmupOpen ? (
              <ChevronUp className="h-4 w-4 shrink-0 text-ink-muted" />
            ) : (
              <ChevronDown className="h-4 w-4 shrink-0 text-ink-muted" />
            )}
          </button>

          {warmupOpen && (
            <div className="divide-y divide-border-dim border-t border-border-dim bg-canvas/50">
              {warmupItems.map((rx) => {
                const ex = getExerciseById(rx.exerciseId);
                const done = isSetCompleted(rx.id, 0);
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
                          {ex?.name ?? rx.exerciseId}
                        </span>
                      </div>
                      <div className="font-mono text-[11px] text-ink-dim tabular-nums">
                        {rx.targetText}
                        {rx.rpeTarget ? ` · ${rx.rpeTarget}` : ''}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggleSet(rx, 0);
                      }}
                      aria-label={`Mark ${ex?.shortName ?? rx.exerciseId} warm-up ${done ? 'incomplete' : 'complete'}`}
                      aria-pressed={done}
                      className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border transition active:scale-[0.94] ${
                        done
                          ? 'border-done/60 bg-done/18 text-done'
                          : 'border-border-dim bg-surface text-ink-muted hover:border-deload/50'
                      }`}
                    >
                      {done ? (
                        <Check className="h-4.5 w-4.5" strokeWidth={2.6} />
                      ) : (
                        <span className="font-mono text-[11px] font-bold">1</span>
                      )}
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Main Paired Blocks */}
      <div className="space-y-2.5">
        {groupedBlocks.map((group) => (
          <section
            key={group.key}
            className={`space-y-2 rounded-2xl border border-border-dim border-l-[3px] bg-surface/65 p-2 ${getPairRailClass(
              group.key,
              dayPlan.accent
            )}`}
          >
            {group.isPaired && (
              <div className="flex items-center justify-between px-1.5 pt-0.5">
                <span className="font-mono text-[10px] font-bold uppercase tracking-wider text-ink-dim">
                  Paired Block {group.key} · Alternate sets
                </span>
                <span className="font-mono text-[10px] text-ink-dim tabular-nums">
                  {formatRestShort(group.items[0]?.restSec ?? 90)}
                </span>
              </div>
            )}

            {group.items.map((rx) => {
              const ex = getExerciseById(rx.exerciseId);
              const isOverridden = Boolean(exerciseOverrides[rx.id]);
              const doneCount = countCompletedForRx(rx);
              const allDone = rx.sets > 0 && doneCount === rx.sets;

              return (
                <div
                  key={rx.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => onOpenExercise(rx.exerciseId, rx, effectiveAccent)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onOpenExercise(rx.exerciseId, rx, effectiveAccent);
                    }
                  }}
                  className={`cursor-pointer rounded-xl border p-3 transition active:scale-[0.99] ${
                    allDone
                      ? 'border-done/35 bg-done/[0.04]'
                      : 'border-border-dim bg-surface hover:border-ink-dim/60'
                  }`}
                >
                  {/* Row Header */}
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-bold leading-none ${
                            isFootballDay
                              ? 'border-football/40 bg-football/12 text-football'
                              : isRestDay
                                ? 'border-border-dim bg-surface-raised text-ink-muted'
                                : effectiveAccent === 'deload'
                                  ? 'border-deload/45 bg-deload/12 text-deload'
                                  : effectiveAccent === 'ba'
                                    ? 'border-ba/40 bg-ba/12 text-ba'
                                    : 'border-sa/40 bg-sa/12 text-sa'
                          }`}
                        >
                          {rx.blockLabel}
                        </span>
                        {isOverridden && (
                          <span className="rounded border border-deload/45 bg-deload/12 px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase tracking-wide text-deload">
                            Swapped
                          </span>
                        )}
                        {rx.tempo && (
                          <span className="rounded border border-border-dim bg-canvas/80 px-1.5 py-0.5 font-mono text-[9.5px] font-medium text-ink-dim tabular-nums">
                            {rx.tempo}
                          </span>
                        )}
                      </div>

                      <h3 className="mt-1.5 text-[14.5px] font-bold leading-snug text-ink">
                        {ex?.name ?? rx.exerciseId}
                      </h3>

                      <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-[11.5px] text-ink-muted tabular-nums">
                        <span className="font-semibold text-ink">{rx.targetText}</span>
                        {rx.restSec > 0 && (
                          <span className="text-ink-dim">· {formatRestShort(rx.restSec)}</span>
                        )}
                        {rx.rpeTarget && (
                          <span className="text-ink-dim">· {rx.rpeTarget}</span>
                        )}
                      </div>
                    </div>

                    {rx.isIsometric && onStartHoldTimer && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onStartHoldTimer(rx.targetHoldSec ?? 15, ex?.shortName ?? rx.blockLabel);
                        }}
                        aria-label={`Start ${rx.targetHoldSec ?? 15}s hold timer for ${ex?.shortName ?? rx.exerciseId}`}
                        className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl border border-gtg/35 bg-gtg/10 text-gtg transition hover:bg-gtg/18 active:scale-[0.95]"
                      >
                        <Timer className="h-4 w-4" strokeWidth={2.2} />
                      </button>
                    )}
                  </div>

                  {/* Numbered Set Dots */}
                  <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                    {Array.from({ length: rx.sets }).map((_, setIdx) => {
                      const done = isSetCompleted(rx.id, setIdx);
                      return (
                        <button
                          key={setIdx}
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onToggleSet(rx, setIdx);
                          }}
                          aria-label={`${ex?.shortName ?? rx.exerciseId} set ${setIdx + 1} ${done ? 'completed' : 'incomplete'}`}
                          aria-pressed={done}
                          className={`flex h-11 min-w-[44px] items-center justify-center rounded-xl border font-mono text-[13px] font-bold tabular-nums transition active:scale-[0.94] ${
                            done
                              ? 'border-done/60 bg-done/18 text-done'
                              : 'border-border-dim bg-canvas/80 text-ink-muted hover:border-ink-dim'
                          }`}
                        >
                          {done ? <Check className="h-4 w-4" strokeWidth={2.6} /> : setIdx + 1}
                        </button>
                      );
                    })}

                    <span className="ml-auto font-mono text-[11px] font-semibold text-ink-dim tabular-nums">
                      {doneCount}/{rx.sets}
                    </span>
                  </div>

                  {/* Rest-period mobility chip */}
                  {rx.restMobilityNote && rx.restMobilityExerciseId && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpenExercise(rx.restMobilityExerciseId!, null, 'gtg');
                      }}
                      className="mt-2.5 flex min-h-[38px] w-full items-center justify-between gap-2 rounded-lg border border-gtg/30 bg-gtg/8 px-2.5 py-1.5 text-left text-[11.5px] font-medium text-gtg transition hover:bg-gtg/14 active:scale-[0.98]"
                    >
                      <span className="flex min-w-0 items-center gap-1.5">
                        <Sparkles className="h-3.5 w-3.5 shrink-0" strokeWidth={2} />
                        <span className="truncate">{rx.restMobilityNote}</span>
                      </span>
                      <ChevronRight className="h-3.5 w-3.5 shrink-0 opacity-80" />
                    </button>
                  )}
                </div>
              );
            })}
          </section>
        ))}
      </div>

      {/* PM Physio Checklist */}
      {physioItems.length > 0 && (
        <section className="overflow-hidden rounded-2xl border border-border-dim bg-surface">
          <button
            type="button"
            onClick={() => setPhysioOpen((prev) => !prev)}
            aria-expanded={physioOpen}
            className="flex min-h-[48px] w-full items-center justify-between gap-2 px-3.5 py-2.5 text-left transition active:bg-surface-raised"
          >
            <div className="flex min-w-0 items-center gap-2">
              <HeartPulse className="h-4 w-4 shrink-0 text-gtg" strokeWidth={2} />
              <span className="truncate text-[13px] font-bold text-ink">
                PM Physio Checklist
              </span>
              <span className="shrink-0 font-mono text-[10.5px] font-semibold text-ink-dim tabular-nums">
                {physioDoneCount}/{physioItems.length}
              </span>
            </div>
            {physioOpen ? (
              <ChevronUp className="h-4 w-4 shrink-0 text-ink-muted" />
            ) : (
              <ChevronDown className="h-4 w-4 shrink-0 text-ink-muted" />
            )}
          </button>

          {physioOpen && (
            <div className="divide-y divide-border-dim border-t border-border-dim bg-canvas/50">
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
                          {ex?.name ?? rx.exerciseId}
                        </span>
                      </div>
                      <div className="font-mono text-[11px] text-ink-dim tabular-nums">
                        {rx.targetText}
                        {rx.rpeTarget ? ` · ${rx.rpeTarget}` : ''}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onTogglePhysio(rx.id);
                      }}
                      aria-label={`Toggle ${ex?.shortName ?? rx.exerciseId} physio item`}
                      aria-pressed={checked}
                      className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border transition active:scale-[0.94] ${
                        checked
                          ? 'border-done/60 bg-done/18 text-done'
                          : 'border-border-dim bg-surface text-ink-dim hover:border-gtg/50'
                      }`}
                    >
                      {checked ? (
                        <Check className="h-4.5 w-4.5" strokeWidth={2.6} />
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

export default TodayPlanView;
