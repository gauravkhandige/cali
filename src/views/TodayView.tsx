import { useState, useMemo } from 'react';
import {
  ArrowLeftRight,
  ArrowUpRight,
  Calendar,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Dumbbell,
  Flame,
  HeartPulse,
  RotateCcw,
  ShieldAlert,
  Sparkles,
  Target,
  Zap,
} from 'lucide-react';
import type { DiagramAccent } from '../components/ExerciseDiagram';
import { getExerciseById } from '../data/exerciseDb';
import { SKILL_LADDERS } from '../data/skillLadders';
import {
  BOTTLENECK_OPTIONS,
  getCoachCheckInSuggestion,
} from '../engine/bottleneckEngine';
import type {
  BottleneckId,
  CoachCheckIn,
  DayIndex,
  DaySlotType,
  DayWorkoutLog,
  ExercisePrescription,
  IntensityMode,
  PrimaryGoalId,
  SkillId,
  WeekPlan,
  WorkoutDayPlan,
} from '../types/training';
import { DAY_NAMES_FULL, DAY_NAMES_SHORT } from '../utils/dateUtils';
import { tickHaptic } from '../utils/haptics';

export interface TodayViewProps {
  weekPlan: WeekPlan;
  selectedDayIndex: DayIndex;
  todayIndex: DayIndex;
  dayPlan: WorkoutDayPlan;
  schedule: Record<DayIndex, DaySlotType>;
  primaryGoal: PrimaryGoalId;
  activeBottleneckId: BottleneckId;
  intensityMode: IntensityMode;
  workoutLog?: DayWorkoutLog;
  coachCheckIn?: CoachCheckIn;
  physioChecks?: Record<string, boolean>;
  exerciseOverrides?: Record<string, string>;
  slotOverrides?: Record<string, string>;
  tempDayOverrideActive?: boolean;
  onSelectDay: (dayIndex: DayIndex) => void;
  onOpenSwapper: () => void;
  onOpenGtG?: () => void;
  onTrainAnyway?: (slotType: 'sa_a' | 'ba_a' | 'football_b') => void;
  onClearTempDayOverride?: () => void;
  onToggleSet: (prescription: ExercisePrescription, setIndex: number) => void;
  onTogglePhysio: (prescriptionId: string) => void;
  onSetCoachCheckIn: (checkIn: CoachCheckIn) => void;
  onSelectBottleneck: (skillId: PrimaryGoalId, bottleneckId: BottleneckId) => void;
  onAdvanceMicroStep: (skillId: SkillId, rung: number) => void;
  onStepDownMicroStep: () => void;
  onApplyIntensityMode: (mode: IntensityMode) => void;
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

const CHECKIN_OPTIONS: Array<{
  id: CoachCheckIn;
  label: string;
  activeClass: string;
}> = [
  {
    id: 'clean',
    label: 'Clean & Controlled',
    activeClass: 'border-done bg-done/18 text-done',
  },
  {
    id: 'form_broke',
    label: 'Form Broke Early',
    activeClass: 'border-ba bg-ba/18 text-ba',
  },
  {
    id: 'stuck_limiter',
    label: 'Stuck on Limiter',
    activeClass: 'border-sa bg-sa/18 text-sa',
  },
  {
    id: 'tight',
    label: 'Neck / Shoulder Tight',
    activeClass: 'border-deload bg-deload/18 text-deload',
  },
];

function getConnectorColorClass(
  groupKey: string,
  dayAccent: WorkoutDayPlan['accent']
): {
  rail: string;
  node: string;
  leftRail: string;
  badge: string;
  glowBorder: string;
  nextDot: string;
} {
  if (dayAccent === 'football') {
    return {
      rail: 'bg-football/45',
      node: 'bg-football',
      leftRail: 'border-l-football',
      badge: 'border-football/40 bg-football/12 text-football',
      glowBorder: 'border-football/65 ring-1 ring-football/30',
      nextDot: 'border-football/70 bg-football/15 text-football',
    };
  }
  if (dayAccent === 'deload') {
    return {
      rail: 'bg-deload/50',
      node: 'bg-deload',
      leftRail: 'border-l-deload',
      badge: 'border-deload/45 bg-deload/12 text-deload',
      glowBorder: 'border-deload/65 ring-1 ring-deload/30',
      nextDot: 'border-deload/70 bg-deload/15 text-deload',
    };
  }
  if (dayAccent === 'muted') {
    return {
      rail: 'bg-border-dim',
      node: 'bg-ink-dim',
      leftRail: 'border-l-ink-dim/60',
      badge: 'border-border-dim bg-surface-raised text-ink-muted',
      glowBorder: 'border-ink-muted/60',
      nextDot: 'border-ink-muted bg-surface-raised text-ink',
    };
  }
  if (groupKey === 'C') {
    return {
      rail: 'bg-gtg/45',
      node: 'bg-gtg',
      leftRail: 'border-l-gtg',
      badge: 'border-gtg/40 bg-gtg/12 text-gtg',
      glowBorder: 'border-gtg/65 ring-1 ring-gtg/30',
      nextDot: 'border-gtg/70 bg-gtg/15 text-gtg',
    };
  }
  if (dayAccent === 'ba') {
    return {
      rail: 'bg-ba/55',
      node: 'bg-ba',
      leftRail: 'border-l-ba',
      badge: 'border-ba/40 bg-ba/12 text-ba',
      glowBorder: 'border-ba/65 ring-1 ring-ba/30',
      nextDot: 'border-ba/70 bg-ba/15 text-ba',
    };
  }
  return {
    rail: 'bg-sa/55',
    node: 'bg-sa',
    leftRail: 'border-l-sa',
    badge: 'border-sa/40 bg-sa/12 text-sa',
    glowBorder: 'border-sa/65 ring-1 ring-sa/30',
    nextDot: 'border-sa/70 bg-sa/15 text-sa',
  };
}

function splitMobilityNote(note: string): { title: string; cue: string | null } {
  const parts = note.split(/\s+[—-]\s+/);
  if (parts.length >= 2) {
    return { title: parts[0], cue: parts.slice(1).join(' · ') };
  }
  return { title: note, cue: null };
}

export function TodayView({
  weekPlan,
  selectedDayIndex,
  todayIndex,
  dayPlan,
  schedule,
  primaryGoal,
  activeBottleneckId,
  intensityMode,
  workoutLog,
  coachCheckIn,
  physioChecks = {},
  exerciseOverrides = {},
  slotOverrides = {},
  tempDayOverrideActive = false,
  onSelectDay,
  onOpenSwapper,
  onOpenGtG,
  onTrainAnyway,
  onClearTempDayOverride,
  onToggleSet,
  onTogglePhysio,
  onSetCoachCheckIn,
  onSelectBottleneck,
  onAdvanceMicroStep,
  onStepDownMicroStep,
  onApplyIntensityMode,
  onOpenExercise,
}: TodayViewProps) {
  const [warmupOpen, setWarmupOpen] = useState(false);
  const [physioOpen, setPhysioOpen] = useState(false);
  const [trainAnywayOpen, setTrainAnywayOpen] = useState(false);
  const [upNextRxId, setUpNextRxId] = useState<string | null>(null);
  const [expandedUnlock, setExpandedUnlock] = useState<Record<string, boolean>>({});
  const [bottleneckPickerOpen, setBottleneckPickerOpen] = useState(false);

  const slotMeta = SLOT_META[dayPlan.slotType];
  const waveInfo = WAVE_BADGE[weekPlan.waveStage];

  const isFootballOrRest =
    dayPlan.slotType === 'football_match' ||
    dayPlan.slotType === 'football_a' ||
    dayPlan.slotType === 'football_b' ||
    dayPlan.slotType === 'rest';

  const isSpecialBannerDay =
    dayPlan.slotType === 'rest' || dayPlan.slotType === 'football_match';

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

  const isSessionComplete = totalMainSets > 0 && completedMainSets === totalMainSets;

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

  const handleMainSetToggle = (
    rx: ExercisePrescription,
    setIdx: number,
    groupItems: ExercisePrescription[]
  ) => {
    const wasDone = isSetDone(rx.id, setIdx);
    tickHaptic(12);
    onToggleSet(rx, setIdx);

    if (!wasDone && groupItems.length > 1) {
      const peer = groupItems.find((item) => item.id !== rx.id);
      if (peer && countDone(peer) < peer.sets) {
        setUpNextRxId(peer.id);
      } else {
        setUpNextRxId(null);
      }
    } else if (upNextRxId === rx.id) {
      setUpNextRxId(null);
    }
  };

  const checkInSuggestion = coachCheckIn
    ? getCoachCheckInSuggestion(coachCheckIn, intensityMode)
    : null;
  const primaryBottleneckOptions = BOTTLENECK_OPTIONS[primaryGoal] ?? [];

  return (
    <div className="space-y-2.5">
      {/* Compact Mon–Sun Day Strip */}
      <div className="grid grid-cols-7 gap-1">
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
                setUpNextRxId(null);
                setTrainAnywayOpen(false);
                onSelectDay(idx);
              }}
              aria-pressed={isSelected}
              aria-label={`${DAY_NAMES_FULL[idx]}: ${meta.badge}${isToday ? ' (Today)' : ''}`}
              className={`relative flex min-h-[46px] flex-col items-center justify-center gap-1 rounded-xl border px-0.5 transition active:scale-[0.96] ${
                isSelected
                  ? 'border-sa/80 bg-sa/14 text-ink ring-1 ring-sa/35'
                  : isToday
                    ? 'border-ink-dim/75 bg-surface-raised text-ink'
                    : 'border-border-dim bg-surface text-ink-muted hover:text-ink'
              }`}
            >
              <span className="text-xs font-bold leading-none tracking-tight">
                {DAY_NAMES_SHORT[idx]}
              </span>
              <span className="flex items-center gap-1">
                <span
                  aria-hidden="true"
                  className={`h-1.5 w-1.5 rounded-full ${meta.dotClass}`}
                />
                {isToday && (
                  <span aria-label="Today" className="h-1 w-1 rounded-full bg-ink" />
                )}
              </span>
            </button>
          );
        })}
      </div>

      {/* Compact Session Intent Banner */}
      <section className="space-y-1.5 rounded-xl border border-border-dim bg-surface px-3.5 py-2.5">
        <div className="flex items-start justify-between gap-2">
          <h1 className="min-w-0 flex-1 break-words text-[15px] font-bold leading-snug tracking-tight text-ink">
            {dayPlan.title}
          </h1>
          <button
            type="button"
            onClick={() => {
              tickHaptic(12);
              onOpenSwapper();
            }}
            className="flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-xl border border-border-dim bg-surface-raised px-2.5 text-xs font-semibold text-ink transition hover:border-sa/40 hover:text-sa active:scale-[0.96]"
          >
            <ArrowLeftRight className="h-3.5 w-3.5 shrink-0" strokeWidth={2} />
            <span>Swap Day</span>
          </button>
        </div>

        <p className="text-xs leading-snug text-ink-muted">{dayPlan.sessionIntent}</p>

        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
          <span
            className={`shrink-0 rounded border px-1.5 py-0.5 font-mono text-xs font-bold leading-none ${waveInfo.className}`}
          >
            {waveInfo.label}
          </span>
          <span className="font-mono text-xs font-medium text-ink-muted tabular-nums">
            {dayPlan.slotType === 'football_match'
              ? `~90m · ${completedMainSets}/${totalMainSets} rec`
              : `${completedMainSets}/${totalMainSets} sets · ~${dayPlan.estimatedMinutes}m`}
          </span>
        </div>

        {tempDayOverrideActive && onClearTempDayOverride && (
          <div className="flex items-center justify-between gap-2 rounded-lg border border-deload/40 bg-deload/10 px-2.5 py-1.5">
            <span className="font-mono text-xs font-semibold text-deload">
              1-day override active
            </span>
            <button
              type="button"
              onClick={() => {
                tickHaptic(12);
                onClearTempDayOverride();
              }}
              className="flex min-h-[44px] shrink-0 items-center gap-1 rounded-lg border border-deload/50 bg-canvas/85 px-2.5 text-xs font-bold text-deload transition hover:bg-deload/15 active:scale-[0.96]"
            >
              <RotateCcw className="h-3.5 w-3.5 shrink-0" strokeWidth={2.2} />
              <span>Clear one-day override</span>
            </button>
          </div>
        )}
      </section>

      {/* Slim Completion Confirmation Banner */}
      {isSessionComplete && (
        <section className="flex items-center gap-2 rounded-xl border border-done/45 bg-done/10 px-3.5 py-2.5">
          <CheckCircle2 className="h-5 w-5 shrink-0 text-done" strokeWidth={2.2} />
          <div className="min-w-0">
            <h2 className="text-sm font-bold text-done">All Session Sets Checked</h2>
            <p className="text-xs text-ink-muted">
              Complete the Coach Check-In below to confirm tomorrow&apos;s step.
            </p>
          </div>
        </section>
      )}

      {/* Slim 1-Row Expandable 5-Min Activation Prime (collapsed by default) */}
      {warmupItems.length > 0 && (
        <section className="overflow-hidden rounded-xl border border-border-dim bg-surface">
          <button
            type="button"
            onClick={() => {
              tickHaptic(12);
              setWarmupOpen((prev) => !prev);
            }}
            aria-expanded={warmupOpen}
            className="flex min-h-[44px] w-full items-center justify-between gap-2 px-3.5 text-left transition active:bg-surface-raised"
          >
            <div className="flex min-w-0 items-center gap-2">
              <Flame className="h-4 w-4 shrink-0 text-deload" strokeWidth={2} />
              <span className="text-xs font-bold text-ink">5-Min Activation Prime</span>
              <span className="shrink-0 font-mono text-xs font-semibold text-ink-dim tabular-nums">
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
                    className="flex min-h-[52px] items-center justify-between gap-2.5 px-3.5 py-1.5"
                  >
                    <button
                      type="button"
                      onClick={() => onOpenExercise(rx.exerciseId, rx, 'deload')}
                      className="min-w-0 flex-1 py-1 text-left transition active:opacity-80"
                    >
                      <div className="flex items-center gap-1.5">
                        <span className="shrink-0 font-mono text-xs font-bold text-deload">
                          {rx.blockLabel}
                        </span>
                        <span
                          className={`truncate text-sm font-semibold ${
                            done ? 'text-ink-muted line-through' : 'text-ink'
                          }`}
                        >
                          {rx.name || ex?.name || rx.exerciseId}
                        </span>
                      </div>
                      <div className="truncate font-mono text-xs text-ink-dim tabular-nums">
                        {rx.setsReps} · {rx.tempoOrHold}
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        tickHaptic(12);
                        onToggleSet(rx, 0);
                      }}
                      aria-label={`Toggle ${rx.name} warm-up`}
                      aria-pressed={done}
                      className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border transition active:scale-[0.94] ${
                        done
                          ? 'border-done/60 bg-done/18 text-done'
                          : 'border-border-dim bg-surface text-ink-muted hover:border-deload/50'
                      }`}
                    >
                      {done ? (
                        <Check className="h-4 w-4" strokeWidth={2.6} />
                      ) : (
                        <span className="font-mono text-xs font-bold">1</span>
                      )}
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Spacious Rest / Football Match Card */}
      {isSpecialBannerDay && (
        <section
          className={`rounded-xl border border-l-[3px] p-4 ${
            dayPlan.slotType === 'football_match'
              ? 'border-football/35 border-l-football bg-football/[0.06]'
              : 'border-border-dim border-l-sa bg-surface'
          }`}
        >
          <div className="flex items-start gap-2.5">
            <Calendar
              className={`mt-0.5 h-5 w-5 shrink-0 ${
                dayPlan.slotType === 'football_match' ? 'text-football' : 'text-sa'
              }`}
              strokeWidth={2}
            />
            <div className="min-w-0 flex-1">
              <h2 className="text-[15px] font-bold text-ink">
                {dayPlan.slotType === 'football_match'
                  ? 'Match Day Priority'
                  : 'Recovery & Neural Consolidation'}
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-ink-muted">
                {dayPlan.notes ??
                  (dayPlan.slotType === 'football_match'
                    ? 'Protect legs and CNS before and after kickoff. Optional recovery drills below.'
                    : 'Allow elbow/shoulder tendons to adapt between high-tension SA and BA sessions.')}
              </p>
            </div>
          </div>

          <div className="mt-3.5 grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => {
                tickHaptic(12);
                onOpenSwapper();
              }}
              className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-border-dim bg-canvas/85 px-3 text-xs font-bold text-ink transition hover:border-sa/45 hover:text-sa active:scale-[0.97]"
            >
              <ArrowLeftRight className="h-3.5 w-3.5 shrink-0" strokeWidth={2} />
              <span>Swap Day</span>
            </button>
            {onOpenGtG && (
              <button
                type="button"
                onClick={() => {
                  tickHaptic(12);
                  onOpenGtG();
                }}
                className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-gtg/45 bg-gtg/12 px-3 text-xs font-bold text-gtg transition hover:bg-gtg/18 active:scale-[0.97]"
              >
                <Zap className="h-3.5 w-3.5 shrink-0" strokeWidth={2.2} />
                <span>Open GtG</span>
              </button>
            )}
          </div>

          {onTrainAnyway && (
            <div className="mt-2.5 border-t border-border-dim/80 pt-2.5">
              <button
                type="button"
                onClick={() => {
                  tickHaptic(12);
                  setTrainAnywayOpen((prev) => !prev);
                }}
                aria-expanded={trainAnywayOpen}
                className="flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl border border-sa/40 bg-sa/10 px-3 text-xs font-bold text-sa transition hover:bg-sa/18 active:scale-[0.98]"
              >
                <Dumbbell className="h-3.5 w-3.5 shrink-0" strokeWidth={2.2} />
                <span>Train Anyway</span>
                {trainAnywayOpen ? (
                  <ChevronUp className="h-3.5 w-3.5 shrink-0" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5 shrink-0" />
                )}
              </button>

              {trainAnywayOpen && (
                <div className="mt-2 space-y-1.5">
                  <p className="font-mono text-xs text-ink-muted">
                    One-day override only — recurring split stays unchanged.
                  </p>
                  <div className="grid grid-cols-3 gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        tickHaptic(12);
                        setTrainAnywayOpen(false);
                        onTrainAnyway('sa_a');
                      }}
                      className="flex min-h-[44px] items-center justify-center rounded-xl border border-sa/45 bg-sa/14 px-2 text-xs font-bold text-sa transition hover:bg-sa/22 active:scale-[0.96]"
                    >
                      SA-A
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        tickHaptic(12);
                        setTrainAnywayOpen(false);
                        onTrainAnyway('ba_a');
                      }}
                      className="flex min-h-[44px] items-center justify-center rounded-xl border border-ba/45 bg-ba/14 px-2 text-xs font-bold text-ba transition hover:bg-ba/22 active:scale-[0.96]"
                    >
                      BA-A
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        tickHaptic(12);
                        setTrainAnywayOpen(false);
                        onTrainAnyway('football_b');
                      }}
                      className="flex min-h-[44px] items-center justify-center rounded-xl border border-football/45 bg-football/14 px-1 text-center text-xs font-bold leading-tight text-football transition hover:bg-football/22 active:scale-[0.96]"
                    >
                      Football B (25m)
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </section>
      )}

      {/* Paired Workout Cards (Active Programming Card Grammar) */}
      <div className="space-y-3.5">
        {pairedGroups.map((group) => {
          const colors = getConnectorColorClass(group.key, dayPlan.accent);

          return (
            <section key={group.key} className="space-y-2">
              {group.isPaired && (
                <div className="flex items-center justify-between px-1">
                  <span className="font-mono text-xs font-bold uppercase tracking-wider text-ink-muted">
                    {group.pairTitle}
                  </span>
                  <span className="font-mono text-xs text-ink-dim">Alternate sets</span>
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
                  const slotKey = `${dayPlan.slotType}_${rx.blockLabel}`;
                  const isOverridden = Boolean(
                    exerciseOverrides[rx.id] || slotOverrides[slotKey]
                  );
                  const doneCount = countDone(rx);
                  const allDone = rx.sets > 0 && doneCount === rx.sets;
                  const isUpNext = upNextRxId === rx.id && !allDone;
                  const nextUndoneIdx = !allDone
                    ? Array.from({ length: rx.sets }).findIndex(
                        (_, i) => !isSetDone(rx.id, i)
                      )
                    : -1;
                  const unlockOpen = Boolean(expandedUnlock[rx.id]);
                  const mobilityParts = rx.restMobilityNote
                    ? splitMobilityNote(rx.restMobilityNote)
                    : null;
                  const canAdvanceStep =
                    rx.skillId !== undefined && rx.rung !== undefined;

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

                      <article
                        className={`flex flex-col gap-2.5 rounded-xl border border-l-[3px] p-3.5 transition ${colors.leftRail} ${
                          isUpNext
                            ? `${colors.glowBorder} bg-surface-raised/85`
                            : allDone
                              ? 'border-done/40 bg-done/[0.04]'
                              : 'border-border-dim bg-surface'
                        }`}
                      >
                        {/* 1. Slot badge + Exercise Name + Swap > button */}
                        <div className="flex items-start justify-between gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              onOpenExercise(rx.exerciseId, rx, effectiveAccent)
                            }
                            className="flex min-h-[44px] min-w-0 flex-1 items-start gap-2 text-left transition active:opacity-80"
                          >
                            <span
                              className={`mt-0.5 shrink-0 rounded border px-1.5 py-0.5 font-mono text-xs font-bold leading-none ${colors.badge}`}
                            >
                              {rx.blockLabel}
                            </span>
                            <div className="min-w-0 flex-1">
                              <h2 className="text-[15px] font-bold leading-snug text-ink">
                                {rx.name || ex?.name || rx.exerciseId}
                              </h2>
                              {(isOverridden || isUpNext || rx.bandAssistance) && (
                                <div className="mt-1 flex flex-wrap items-center gap-1.5">
                                  {isUpNext && (
                                    <span className="rounded border border-sa/60 bg-sa/18 px-1.5 py-0.5 font-mono text-xs font-bold uppercase leading-none text-sa">
                                      Up Next
                                    </span>
                                  )}
                                  {isOverridden && (
                                    <span className="rounded border border-deload/45 bg-deload/12 px-1.5 py-0.5 font-mono text-xs font-bold uppercase leading-none text-deload">
                                      {slotOverrides[slotKey] ? 'Phase Swap' : 'Swapped'}
                                    </span>
                                  )}
                                  {rx.bandAssistance && (
                                    <span className="rounded border border-gtg/40 bg-gtg/10 px-1.5 py-0.5 font-mono text-xs font-bold leading-none text-gtg">
                                      {rx.bandAssistance}
                                    </span>
                                  )}
                                </div>
                              )}
                            </div>
                          </button>

                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              tickHaptic(12);
                              onOpenExercise(rx.exerciseId, rx, effectiveAccent);
                            }}
                            aria-label={`Swap or inspect ${rx.name || ex?.name || rx.exerciseId}`}
                            className="flex min-h-[44px] shrink-0 items-center gap-1 rounded-lg border border-border-dim bg-canvas/75 px-2.5 text-xs font-semibold text-ink-muted transition hover:border-sa/40 hover:text-sa active:scale-[0.95]"
                          >
                            <span>Swap</span>
                            <ChevronRight className="h-3.5 w-3.5 shrink-0 text-ink-dim" />
                          </button>
                        </div>

                        {/* 2. Role badge (why it is in today's session) */}
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="inline-flex items-start gap-1.5 rounded-lg border border-border-dim bg-surface-raised/85 px-2.5 py-1 text-xs leading-snug text-ink-muted">
                            <span className="shrink-0 font-mono font-bold uppercase text-sa">
                              Role:
                            </span>
                            <span className="text-ink">{rx.role}</span>
                          </span>
                        </div>

                        {/* 3. Spec strip (+ active microStepLabel pill if present) */}
                        <div className="flex flex-wrap items-center gap-1.5 font-mono text-xs font-semibold tabular-nums">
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
                          {rx.microStepLabel && (
                            <span className="rounded-md border border-gtg/40 bg-gtg/10 px-2 py-0.5 font-sans text-xs font-semibold text-gtg">
                              {rx.microStepLabel}
                            </span>
                          )}
                        </div>

                        {/* 4. Stop Rule + Advance / Unlock gate */}
                        <div className="space-y-1.5 rounded-xl border border-border-dim bg-canvas/65 p-2.5">
                          <div className="flex items-start gap-1.5 text-xs leading-snug">
                            <ShieldAlert
                              className="mt-0.5 h-3.5 w-3.5 shrink-0 text-deload"
                              strokeWidth={2.2}
                            />
                            <span className="min-w-0 flex-1 text-ink-muted">
                              <span className="font-mono font-bold uppercase text-deload">
                                Stop:{' '}
                              </span>
                              {rx.stopRule}
                            </span>
                          </div>

                          <button
                            type="button"
                            onClick={() =>
                              setExpandedUnlock((prev) => ({
                                ...prev,
                                [rx.id]: !prev[rx.id],
                              }))
                            }
                            aria-expanded={unlockOpen}
                            className="flex w-full items-start gap-1.5 text-left text-xs leading-snug transition hover:text-ink"
                          >
                            <Target
                              className="mt-0.5 h-3.5 w-3.5 shrink-0 text-done"
                              strokeWidth={2.2}
                            />
                            <span
                              className={`min-w-0 flex-1 text-ink-muted ${
                                unlockOpen ? '' : 'line-clamp-2'
                              }`}
                            >
                              <span className="font-mono font-bold uppercase text-done">
                                Advance:{' '}
                              </span>
                              {rx.unlockRule}
                            </span>
                          </button>

                          {canAdvanceStep && (
                            <button
                              type="button"
                              onClick={() => {
                                tickHaptic(12);
                                onAdvanceMicroStep(rx.skillId!, rx.rung!);
                              }}
                              className="mt-1 flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-lg border border-done/45 bg-done/10 px-3 text-xs font-bold text-done transition hover:bg-done/18 active:scale-[0.98]"
                            >
                              <ArrowUpRight className="h-3.5 w-3.5 shrink-0" strokeWidth={2.3} />
                              <span>I Hit This Gate · Advance Micro-Step</span>
                            </button>
                          )}
                        </div>

                        {/* 5. Numbered 44x44px set dots (pure session position markers) */}
                        <div className="flex flex-wrap items-center gap-2 pt-0.5">
                          {Array.from({ length: rx.sets }).map((_, setIdx) => {
                            const done = isSetDone(rx.id, setIdx);
                            const isActiveNext = isUpNext && setIdx === nextUndoneIdx;
                            return (
                              <button
                                key={setIdx}
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleMainSetToggle(rx, setIdx, group.items);
                                }}
                                aria-label={`${rx.name} set ${setIdx + 1} ${done ? 'completed' : 'incomplete'}`}
                                aria-pressed={done}
                                className={`flex h-11 w-11 items-center justify-center rounded-xl border font-mono text-sm font-bold tabular-nums transition active:scale-[0.94] ${
                                  done
                                    ? 'border-done/70 bg-done/20 text-done'
                                    : isActiveNext
                                      ? colors.nextDot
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
                          <span className="ml-auto font-mono text-xs font-semibold text-ink-dim tabular-nums">
                            {doneCount}/{rx.sets}
                          </span>
                        </div>

                        {/* Rest-period mobility chip (untruncated stacked layout) */}
                        {mobilityParts && rx.restMobilityExerciseId && (
                          <button
                            type="button"
                            onClick={() => {
                              tickHaptic(12);
                              onOpenExercise(rx.restMobilityExerciseId!, null, 'gtg');
                            }}
                            className="flex min-h-[44px] w-full items-center justify-between gap-2.5 rounded-xl border border-gtg/30 bg-gtg/8 px-3 py-2 text-left text-xs font-medium text-gtg transition hover:bg-gtg/14 active:scale-[0.98]"
                          >
                            <span className="flex min-w-0 flex-1 flex-col gap-1">
                              <span className="flex items-start gap-1.5 leading-snug text-gtg">
                                <Sparkles
                                  className="mt-0.5 h-3.5 w-3.5 shrink-0"
                                  strokeWidth={2}
                                />
                                <span className="break-words font-semibold">
                                  {mobilityParts.title}
                                </span>
                              </span>
                              {mobilityParts.cue && (
                                <span className="ml-5 inline-flex w-fit rounded-md border border-gtg/35 bg-canvas/70 px-1.5 py-0.5 font-mono text-xs font-semibold leading-none text-gtg">
                                  {mobilityParts.cue}
                                </span>
                              )}
                            </span>
                            <ChevronRight className="h-4 w-4 shrink-0 text-gtg/80" />
                          </button>
                        )}
                      </article>
                    </div>
                  );
                })}
              </div>
            </section>
          );
        })}
      </div>

      {/* End-of-Session Coach Check-In (1-tap diagnostic replacing numeric logging) */}
      <section className="rounded-xl border border-border-dim bg-surface p-3.5">
        <div className="mb-2.5 flex items-center justify-between gap-2">
          <h2 className="text-sm font-bold text-ink">Coach Check-In</h2>
          <span className="font-mono text-xs text-ink-dim">1-tap diagnostic</span>
        </div>

        <div className="grid grid-cols-2 gap-2">
          {CHECKIN_OPTIONS.map((opt) => {
            const active = coachCheckIn === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  tickHaptic(12);
                  onSetCoachCheckIn(opt.id);
                  setBottleneckPickerOpen(opt.id === 'stuck_limiter');
                }}
                aria-pressed={active}
                className={`flex min-h-[44px] items-center justify-center rounded-xl border px-2.5 text-center text-xs font-bold leading-tight transition active:scale-[0.97] ${
                  active
                    ? opt.activeClass
                    : 'border-border-dim bg-canvas/80 text-ink-muted hover:text-ink'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>

        {checkInSuggestion && (
          <div
            role="status"
            className={`mt-2.5 space-y-2 rounded-xl border p-3 ${
              coachCheckIn === 'tight'
                ? 'border-deload/50 bg-deload/10'
                : coachCheckIn === 'form_broke'
                  ? 'border-ba/45 bg-ba/10'
                  : coachCheckIn === 'stuck_limiter'
                    ? 'border-sa/45 bg-sa/10'
                    : 'border-done/45 bg-done/10'
            }`}
          >
            <div>
              <div className="text-xs font-bold text-ink">{checkInSuggestion.title}</div>
              <p className="mt-1 text-xs leading-snug text-ink-muted">
                {checkInSuggestion.detail}
              </p>
            </div>

            {coachCheckIn === 'form_broke' && (
              <button
                type="button"
                onClick={() => {
                  tickHaptic(12);
                  onStepDownMicroStep();
                }}
                className="flex min-h-[44px] w-full items-center justify-center rounded-xl border border-ba/60 bg-ba/18 px-3 text-xs font-bold text-ba transition hover:bg-ba/25 active:scale-[0.97]"
              >
                Step Down 1 Micro-Step for Next Session
              </button>
            )}

            {coachCheckIn === 'tight' && (
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    tickHaptic(12);
                    onApplyIntensityMode('moderate');
                  }}
                  className="flex min-h-[44px] items-center justify-center rounded-xl border border-deload/55 bg-canvas/85 px-2.5 text-xs font-bold text-deload transition hover:bg-deload/15 active:scale-[0.97]"
                >
                  Switch to 85%
                </button>
                <button
                  type="button"
                  onClick={() => {
                    tickHaptic(12);
                    onApplyIntensityMode('cervical_safe');
                  }}
                  className="flex min-h-[44px] items-center justify-center rounded-xl border border-gtg/55 bg-gtg/14 px-2.5 text-xs font-bold text-gtg transition hover:bg-gtg/22 active:scale-[0.97]"
                >
                  Switch to C-Safe
                </button>
              </div>
            )}

            {coachCheckIn === 'stuck_limiter' && (
              <div className="space-y-2 border-t border-sa/30 pt-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-xs font-bold uppercase tracking-wider text-sa">
                    Rewire {SKILL_LADDERS[primaryGoal].shortName} Limiter
                  </span>
                  <button
                    type="button"
                    onClick={() => setBottleneckPickerOpen((prev) => !prev)}
                    className="min-h-[36px] px-2 text-xs font-semibold text-ink-muted hover:text-ink"
                  >
                    {bottleneckPickerOpen ? 'Hide' : 'Change'}
                  </button>
                </div>

                {bottleneckPickerOpen && (
                  <div className="space-y-1.5">
                    {primaryBottleneckOptions.map((opt) => {
                      const active = opt.id === activeBottleneckId;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => {
                            tickHaptic(12);
                            onSelectBottleneck(primaryGoal, opt.id);
                          }}
                          aria-pressed={active}
                          className={`flex min-h-[44px] w-full flex-col items-start justify-center rounded-xl border px-3 py-2 text-left transition active:scale-[0.98] ${
                            active
                              ? 'border-sa bg-sa/18 text-sa'
                              : 'border-border-dim bg-canvas/85 text-ink hover:border-sa/45'
                          }`}
                        >
                          <span className="text-xs font-bold leading-snug">
                            {opt.label}
                          </span>
                          <span className="mt-0.5 text-xs font-normal leading-snug text-ink-muted">
                            B: {opt.blockBFocus} · C: {opt.blockCFocus}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </section>

      {/* Slim 1-Row Expandable PM Physio Bar (collapsed by default) */}
      {physioItems.length > 0 && (
        <section className="overflow-hidden rounded-xl border border-border-dim bg-surface">
          <button
            type="button"
            onClick={() => {
              tickHaptic(12);
              setPhysioOpen((prev) => !prev);
            }}
            aria-expanded={physioOpen}
            className="flex min-h-[44px] w-full items-center justify-between gap-2 px-3.5 text-left transition active:bg-surface-raised"
          >
            <div className="flex min-w-0 items-center gap-2">
              <HeartPulse className="h-4 w-4 shrink-0 text-gtg" strokeWidth={2} />
              <span className="text-xs font-bold text-ink">PM Physio</span>
              <span className="shrink-0 font-mono text-xs font-semibold text-ink-dim tabular-nums">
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
                    className="flex min-h-[52px] items-center justify-between gap-2.5 px-3.5 py-1.5"
                  >
                    <button
                      type="button"
                      onClick={() => onOpenExercise(rx.exerciseId, rx, 'gtg')}
                      className="min-w-0 flex-1 py-1 text-left transition active:opacity-80"
                    >
                      <div className="flex items-center gap-1.5">
                        <span className="shrink-0 font-mono text-xs font-bold text-gtg">
                          {rx.blockLabel}
                        </span>
                        <span
                          className={`truncate text-sm font-semibold ${
                            checked ? 'text-ink-muted line-through' : 'text-ink'
                          }`}
                        >
                          {rx.name || ex?.name || rx.exerciseId}
                        </span>
                      </div>
                      <div className="truncate font-mono text-xs text-ink-dim tabular-nums">
                        {rx.setsReps} · {rx.tempoOrHold}
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        tickHaptic(12);
                        onTogglePhysio(rx.id);
                      }}
                      aria-label={`Toggle ${rx.name} physio item`}
                      aria-pressed={checked}
                      className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border transition active:scale-[0.94] ${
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

export default TodayView;
