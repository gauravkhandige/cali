import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  ArrowUpRight,
  Calendar,
  CalendarOff,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Dumbbell,
  Eye,
  Flame,
  HeartPulse,
  Minus,
  Plus,
  RotateCcw,
  Settings2,
  ShieldAlert,
  Sparkles,
  Target,
  X,
  Zap,
} from 'lucide-react';
import type { DiagramAccent } from '../components/ExerciseDiagram';
import { getExerciseById } from '../data/exerciseDb';
import { SKILL_LADDERS } from '../data/skillLadders';
import { getEffectiveGtgTarget } from '../engine/analytics';
import { getCoachCheckInSuggestion } from '../engine/bottleneckEngine';
import {
  computeTendonFreshness,
  detectBicepsTendonClash,
  getWeekChangeBrief,
} from '../engine/sessionCoach';
import type {
  BandLevel,
  CoachCheckIn,
  DayIndex,
  DaySlotType,
  DayWorkoutLog,
  ExercisePrescription,
  GtGLogEntry,
  GtGSkillItem,
  IntensityMode,
  PrimaryGoalId,
  ReadinessPreset,
  SkillId,
  SkippedDayRecord,
  WeekPlan,
  WorkoutDayPlan,
} from '../types/training';
import { DAY_NAMES_FULL, DAY_NAMES_SHORT } from '../utils/dateUtils';
import { tickHaptic } from '../utils/haptics';
import {
  formatPlainEffort,
  formatPlainRest,
  formatPlainTempo,
  formatPlainText,
  getPlainGtgDayLabel,
  getPlainSessionSubtitle,
  getPlainSessionTitle,
  getPlainSlotBadge,
  getPlainWaveLabel,
  getTendonReadiness,
} from '../utils/plainEnglish';

export interface TodayViewProps {
  weekPlan: WeekPlan;
  prevWeekPlan?: WeekPlan | null;
  selectedDayIndex: DayIndex;
  todayIndex: DayIndex;
  dayPlan: WorkoutDayPlan;
  schedule: Record<DayIndex, DaySlotType>;
  primaryGoal: PrimaryGoalId;
  activeRungForPrimary: number;
  intensityMode: IntensityMode;
  activeReadiness?: ReadinessPreset;
  readinessDismissed?: boolean;
  skippedRecord?: SkippedDayRecord;
  weekSkippedCount?: number;
  repeatWeekPromptDismissed?: boolean;
  activeBandLevels?: Partial<Record<SkillId, BandLevel>>;
  workoutLog?: DayWorkoutLog;
  coachCheckIn?: CoachCheckIn;
  physioChecks?: Record<string, boolean>;
  exerciseOverrides?: Record<string, string>;
  slotOverrides?: Record<string, string>;
  tempDayOverrideActive?: boolean;
  gtgItems: GtGSkillItem[];
  gtgLogs: GtGLogEntry[];
  gtgOverrideFull: boolean;
  gtgHint?: string;
  onSelectDay: (dayIndex: DayIndex) => void;
  onOpenSwapper: () => void;
  onOpenSkipSheet?: () => void;
  onUndoSkip?: () => void;
  onRepeatWeek?: () => void;
  onDismissRepeatWeekPrompt?: () => void;
  onSelectReadiness?: (preset: ReadinessPreset) => void;
  onDismissReadiness?: () => void;
  onCycleBandLevel?: (skillId: SkillId) => void;
  onStepDownMicroStepForSkill?: (skillId: SkillId, rung: number) => void;
  onTrainAnyway?: (slotType: 'sa_a' | 'ba_a' | 'football_a' | 'football_b') => void;
  onClearTempDayOverride?: () => void;
  onToggleSet: (prescription: ExercisePrescription, setIndex: number) => void;
  onTogglePhysio: (prescriptionId: string) => void;
  onSetCoachCheckIn: (checkIn: CoachCheckIn) => void;
  onOpenSkillMap: (skillId?: SkillId) => void;
  onAdvanceMicroStep: (skillId: SkillId, rung: number) => void;
  onStepDownMicroStep: () => void;
  onApplyIntensityMode: (mode: IntensityMode) => void;
  onToggleGtgOverrideFull: () => void;
  onToggleGtgMicroSet: (item: GtGSkillItem, setIndex: number) => void;
  onOpenEditGtg: () => void;
  onOpenExercise: (
    exerciseId: string,
    prescription?: ExercisePrescription | null,
    accent?: DiagramAccent
  ) => void;
}

const DAY_INDICES: DayIndex[] = [0, 1, 2, 3, 4, 5, 6];

const SLOT_DOT_CLASS: Record<DaySlotType, string> = {
  sa_a: 'bg-sa',
  sa_b: 'bg-sa',
  ba_a: 'bg-ba',
  ba_b: 'bg-ba',
  football_match: 'bg-football',
  football_a: 'bg-football',
  football_b: 'bg-football',
  rest: 'bg-ink-dim',
};

const SLOT_ACCENT: Record<DaySlotType, DiagramAccent> = {
  sa_a: 'sa',
  sa_b: 'sa',
  ba_a: 'ba',
  ba_b: 'ba',
  football_match: 'football',
  football_a: 'football',
  football_b: 'football',
  rest: 'gtg',
};

const WAVE_BADGE_CLASS: Record<WeekPlan['waveStage'], string> = {
  accumulation: 'border-sa/40 bg-sa/12 text-sa',
  volume: 'border-ba/45 bg-ba/12 text-ba',
  peak: 'border-gtg/45 bg-gtg/15 text-gtg',
  deload: 'border-deload/50 bg-deload/15 text-deload',
};

const QUICK_JUMP_ITEMS = [
  { id: 'today-step-prime', label: '1. Prime' },
  { id: 'today-step-gym', label: '2. Gym' },
  { id: 'today-step-gtg', label: '3. GtG' },
  { id: 'today-step-physio', label: '4. Physio' },
] as const;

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

type CheckInChoice = 'easy' | 'dialed' | 'form_broke' | 'tight';

export function TodayView({
  weekPlan,
  prevWeekPlan = null,
  selectedDayIndex,
  todayIndex,
  dayPlan,
  schedule,
  primaryGoal,
  activeRungForPrimary,
  intensityMode,
  activeReadiness = 'fresh',
  readinessDismissed = false,
  skippedRecord,
  weekSkippedCount = 0,
  repeatWeekPromptDismissed = false,
  activeBandLevels = {},
  workoutLog,
  coachCheckIn,
  physioChecks = {},
  exerciseOverrides = {},
  slotOverrides = {},
  tempDayOverrideActive = false,
  gtgItems,
  gtgLogs,
  gtgOverrideFull,
  gtgHint,
  onSelectDay,
  onOpenSwapper,
  onOpenSkipSheet,
  onUndoSkip,
  onRepeatWeek,
  onDismissRepeatWeekPrompt,
  onSelectReadiness,
  onDismissReadiness,
  onCycleBandLevel,
  onStepDownMicroStepForSkill,
  onTrainAnyway,
  onClearTempDayOverride,
  onToggleSet,
  onTogglePhysio,
  onSetCoachCheckIn,
  onOpenSkillMap,
  onAdvanceMicroStep,
  onStepDownMicroStep,
  onApplyIntensityMode,
  onToggleGtgOverrideFull,
  onToggleGtgMicroSet,
  onOpenEditGtg,
  onOpenExercise,
}: TodayViewProps) {
  const [warmupOpen, setWarmupOpen] = useState(false);
  const [physioOpen, setPhysioOpen] = useState(false);
  const [upNextRxId, setUpNextRxId] = useState<string | null>(null);
  const [expandedCards, setExpandedCards] = useState<Record<string, boolean>>({});
  const [expandedUnlock, setExpandedUnlock] = useState<Record<string, boolean>>({});
  const [easyPicked, setEasyPicked] = useState(false);
  const [pendingJumpId, setPendingJumpId] = useState<string | null>(null);

  useEffect(() => {
    if (!pendingJumpId || typeof document === 'undefined') return;
    document.getElementById(pendingJumpId)?.scrollIntoView({
      behavior: 'smooth',
      block: 'start',
    });
    setPendingJumpId(null);
  }, [pendingJumpId]);

  const isFootballOrRest =
    dayPlan.slotType === 'football_match' ||
    dayPlan.slotType === 'football_a' ||
    dayPlan.slotType === 'football_b' ||
    dayPlan.slotType === 'rest';

  const isSpecialBannerDay =
    dayPlan.slotType === 'rest' || dayPlan.slotType === 'football_match';

  const effectiveAccent: DiagramAccent =
    weekPlan.isDeload && !isFootballOrRest ? 'deload' : SLOT_ACCENT[dayPlan.slotType];

  const readiness = useMemo(
    () => getTendonReadiness(schedule, selectedDayIndex, weekPlan.isDeload),
    [schedule, selectedDayIndex, weekPlan.isDeload]
  );

  const tendonDots = useMemo(
    () => computeTendonFreshness(schedule, selectedDayIndex, dayPlan, activeReadiness),
    [schedule, selectedDayIndex, dayPlan, activeReadiness]
  );

  const weekChangeBrief = useMemo(
    () => getWeekChangeBrief(weekPlan, prevWeekPlan),
    [weekPlan, prevWeekPlan]
  );

  const bicepsClash = useMemo(
    () => detectBicepsTendonClash(dayPlan),
    [dayPlan]
  );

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

  // Integrated GtG stats
  const enabledGtgItems = useMemo(() => gtgItems.filter((i) => i.enabled), [gtgItems]);
  const gtgDayMeta = getPlainGtgDayLabel(
    dayPlan.slotType,
    weekPlan.isDeload,
    gtgOverrideFull
  );
  const gtgTargetTotal = useMemo(
    () =>
      enabledGtgItems.reduce(
        (sum, item) =>
          sum +
          getEffectiveGtgTarget(item, weekPlan.isDeload, dayPlan.slotType, gtgOverrideFull)
            .effectiveSets,
        0
      ),
    [enabledGtgItems, weekPlan.isDeload, dayPlan.slotType, gtgOverrideFull]
  );
  const gtgDoneTotal = gtgLogs.length;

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
          pairTitle: rx.pairGroup ? `Pair ${rx.pairGroup}` : rx.blockLabel,
          isPaired: false,
          items: [rx],
        });
      }
    }

    return groups;
  }, [dayPlan.prescriptions]);

  const handleQuickJump = (sectionId: string) => {
    tickHaptic(12);
    if (sectionId === 'today-step-prime') setWarmupOpen(true);
    if (sectionId === 'today-step-physio') setPhysioOpen(true);
    setPendingJumpId(sectionId);
  };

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

  const activeChoice: CheckInChoice | null = coachCheckIn
    ? coachCheckIn === 'clean'
      ? easyPicked
        ? 'easy'
        : 'dialed'
      : coachCheckIn === 'form_broke'
        ? 'form_broke'
        : coachCheckIn === 'tight'
          ? 'tight'
          : 'form_broke'
    : null;

  const checkInSuggestion = coachCheckIn
    ? getCoachCheckInSuggestion(coachCheckIn, intensityMode)
    : null;

  const handlePickCheckIn = (choice: CheckInChoice) => {
    tickHaptic(12);
    if (choice === 'easy') {
      setEasyPicked(true);
      onSetCoachCheckIn('clean');
    } else if (choice === 'dialed') {
      setEasyPicked(false);
      onSetCoachCheckIn('clean');
    } else if (choice === 'form_broke') {
      setEasyPicked(false);
      onSetCoachCheckIn('form_broke');
    } else {
      setEasyPicked(false);
      onSetCoachCheckIn('tight');
    }
  };

  return (
    <div className="space-y-3">
      {/* Interactive Mon–Sun Day Strip */}
      <div className="grid grid-cols-7 gap-1">
        {DAY_INDICES.map((idx) => {
          const slot = schedule[idx];
          const isSelected = idx === selectedDayIndex;
          const isToday = idx === todayIndex;

          return (
            <button
              key={idx}
              type="button"
              onClick={() => {
                tickHaptic(12);
                setUpNextRxId(null);
                onSelectDay(idx);
              }}
              aria-pressed={isSelected}
              aria-label={`${DAY_NAMES_FULL[idx]}: ${getPlainSlotBadge(slot)}${
                isToday ? ' (Today)' : ''
              }`}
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
                  className={`h-1.5 w-1.5 rounded-full ${SLOT_DOT_CLASS[slot]}`}
                />
                {isToday && (
                  <span aria-label="Today" className="h-1 w-1 rounded-full bg-ink" />
                )}
              </span>
            </button>
          );
        })}
      </div>

      {/* Quick-Jump Section Strip */}
      <div
        aria-label="Jump to today's steps"
        className="grid grid-cols-4 gap-1.5"
      >
        {QUICK_JUMP_ITEMS.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => handleQuickJump(item.id)}
            className="flex min-h-[44px] items-center justify-center whitespace-nowrap rounded-xl border border-border-dim bg-surface px-1.5 text-xs font-semibold text-ink-muted transition hover:border-sa/45 hover:text-ink active:scale-[0.96]"
          >
            {item.label}
          </button>
        ))}
      </div>

      {/* Dismissible 1-Row Session Readiness Auto-Adjust Bar */}
      {onSelectReadiness && !readinessDismissed && (
        <div
          aria-label="Session readiness check"
          className="glass-card rounded-2xl p-2.5"
        >
          <div className="mb-1.5 flex items-center justify-between gap-2 px-0.5">
            <span className="text-xs font-semibold text-ink">
              Today&apos;s Readiness
              {activeReadiness !== 'fresh' && (
                <span className="ml-1.5 text-deload">· Adjusted</span>
              )}
            </span>
            {onDismissReadiness && (
              <button
                type="button"
                onClick={() => {
                  tickHaptic(12);
                  onDismissReadiness();
                }}
                aria-label="Dismiss readiness bar"
                className="flex h-8 w-8 items-center justify-center rounded-lg text-ink-dim transition hover:bg-surface-raised hover:text-ink"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
          <div className="grid grid-cols-4 gap-1.5">
            {(
              [
                { id: 'fresh', label: 'Fresh' },
                { id: 'tired', label: 'Tired' },
                { id: 'tendons_tender', label: 'Tendons' },
                { id: 'neck_tight', label: 'Neck' },
              ] as Array<{ id: ReadinessPreset; label: string }>
            ).map((opt) => {
              const active = activeReadiness === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    tickHaptic(12);
                    onSelectReadiness(opt.id);
                  }}
                  aria-pressed={active}
                  className={`flex min-h-[44px] items-center justify-center rounded-xl border px-1.5 text-xs font-bold transition active:scale-[0.96] ${
                    active
                      ? opt.id === 'fresh'
                        ? 'border-done/60 bg-done/15 text-done'
                        : opt.id === 'neck_tight'
                          ? 'border-gtg/60 bg-gtg/15 text-gtg'
                          : 'border-deload/60 bg-deload/15 text-deload'
                      : 'border-border-dim bg-canvas/75 text-ink-muted hover:text-ink'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Minimal Tendon Freshness Dots (no body silhouettes) */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border-dim bg-surface/80 px-3 py-2">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          {tendonDots.map((dot) => {
            const dotClass =
              dot.status === 'fresh'
                ? 'bg-done'
                : dot.status === 'moderate'
                  ? 'bg-deload'
                  : 'bg-ba';
            return (
              <span
                key={dot.area}
                title={dot.note}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-ink-muted"
              >
                <span aria-hidden="true" className={`h-2 w-2 rounded-full ${dotClass}`} />
                <span>{dot.label}</span>
              </span>
            );
          })}
        </div>
        {(readiness.tendonsTone === 'caution' || readiness.freshnessTone === 'caution') && (
          <button
            type="button"
            onClick={() => {
              tickHaptic(12);
              onOpenSwapper();
            }}
            className="shrink-0 rounded-lg border border-deload/55 bg-canvas/85 px-2.5 py-1 text-xs font-bold text-deload active:scale-[0.96]"
          >
            Fix Split
          </button>
        )}
      </div>

      {/* Wave-Safety Prompt when >= 2 workouts skipped this week */}
      {weekSkippedCount >= 2 && !repeatWeekPromptDismissed && onRepeatWeek && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-deload/45 bg-deload/10 px-3 py-2.5">
          <p className="min-w-0 flex-1 text-xs leading-snug text-ink">
            <span className="font-bold text-deload">{weekSkippedCount} sessions skipped this week</span> — repeat Week {weekPlan.weekNumber} before stepping up to keep base volume solid?
          </p>
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                tickHaptic(12);
                onRepeatWeek();
              }}
              className="min-h-[44px] rounded-lg border border-deload/60 bg-deload/20 px-2.5 text-xs font-bold text-deload active:scale-[0.96]"
            >
              Repeat W{weekPlan.weekNumber}
            </button>
            {onDismissRepeatWeekPrompt && (
              <button
                type="button"
                onClick={() => {
                  tickHaptic(12);
                  onDismissRepeatWeekPrompt();
                }}
                className="min-h-[44px] rounded-lg border border-border-dim bg-canvas/80 px-2.5 text-xs font-semibold text-ink-muted active:scale-[0.96]"
              >
                Continue
              </button>
            )}
          </div>
        </div>
      )}

      {/* Skipped Day Calm Banner with Undo Skip */}
      {skippedRecord && (
        <div className="flex items-center justify-between gap-2.5 rounded-xl border border-border-dim bg-surface-raised/80 px-3.5 py-2.5">
          <div className="min-w-0 flex-1">
            <p className="text-xs font-bold text-ink">Skipped · Recovery</p>
            <p className="mt-0.5 text-xs text-ink-muted">
              {skippedRecord.mode === 'shift_forward' && skippedRecord.movedToDayIndex !== undefined
                ? `Shifted forward into ${DAY_NAMES_SHORT[skippedRecord.movedToDayIndex]} (match days anchored).`
                : skippedRecord.mode === 'park_rest' && skippedRecord.movedToDayIndex !== undefined
                  ? `Parked onto ${DAY_NAMES_SHORT[skippedRecord.movedToDayIndex]} rest day.`
                  : 'Kept tomorrow unchanged. Light GtG stays optional.'}
            </p>
          </div>
          {onUndoSkip && (
            <button
              type="button"
              onClick={() => {
                tickHaptic(12);
                onUndoSkip();
              }}
              className="flex min-h-[44px] shrink-0 items-center gap-1 rounded-xl border border-sa/45 bg-sa/12 px-3 text-xs font-bold text-sa active:scale-[0.96]"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Undo Skip</span>
            </button>
          )}
        </div>
      )}

      {/* ─── STEP 1 · MORNING WARM-UP (5 MINS) — ACTIVATION PRIME ─── */}
      {warmupItems.length > 0 && (
        <section
          id="today-step-prime"
          className="glass-card scroll-mt-[64px] overflow-hidden rounded-2xl"
        >
          <button
            type="button"
            onClick={() => {
              tickHaptic(12);
              setWarmupOpen((prev) => !prev);
            }}
            aria-expanded={warmupOpen}
            className="flex min-h-[50px] w-full items-center justify-between gap-2 px-3.5 py-2 text-left transition active:bg-surface-raised"
          >
            <div className="flex min-w-0 items-center gap-2">
              <Flame className="h-4 w-4 shrink-0 text-deload" strokeWidth={2} />
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-bold text-ink">
                    Step 1 · Morning Warm-Up (5 mins)
                  </span>
                  <span className="shrink-0 font-mono text-xs font-semibold text-ink-dim tabular-nums">
                    {warmupDone}/{warmupItems.length}
                  </span>
                </div>
                <p className="truncate text-xs text-ink-muted">
                  Activation Prime — wakes up stabilizers without fatiguing them
                </p>
              </div>
            </div>
            {warmupOpen ? (
              <ChevronUp className="h-4 w-4 shrink-0 text-ink-muted" />
            ) : (
              <ChevronDown className="h-4 w-4 shrink-0 text-ink-muted" />
            )}
          </button>

          {warmupOpen && (
            <div className="divide-y divide-border-dim border-t border-border-dim bg-canvas/55">
              {warmupItems.map((rx, idx) => {
                const ex = getExerciseById(rx.exerciseId);
                const done = isSetDone(rx.id, 0);
                return (
                  <div
                    key={rx.id}
                    className="flex min-h-[54px] items-center justify-between gap-2.5 px-3.5 py-1.5"
                  >
                    <button
                      type="button"
                      onClick={() => onOpenExercise(rx.exerciseId, rx, 'deload')}
                      className="min-w-0 flex-1 py-1 text-left transition active:opacity-80"
                    >
                      <div className="flex items-center gap-1.5">
                        <span className="shrink-0 font-mono text-xs font-bold text-deload">
                          {idx + 1}.
                        </span>
                        <span
                          className={`truncate text-sm font-semibold ${
                            done ? 'text-ink-muted line-through' : 'text-ink'
                          }`}
                        >
                          {rx.name || ex?.name || rx.exerciseId}
                        </span>
                      </div>
                      <div className="truncate text-xs text-ink-dim">
                        {rx.setsReps} · {formatPlainTempo(rx.tempoOrHold)}
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        tickHaptic(12);
                        onToggleSet(rx, 0);
                      }}
                      aria-label={`Mark ${rx.name} warm-up ${done ? 'incomplete' : 'done'}`}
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
                        <span className="font-mono text-xs font-bold">{idx + 1}</span>
                      )}
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* ─── STEP 2 · MORNING GYM (≤ 55 MINS) — MAIN SKILL SESSION ─── */}
      <section id="today-step-gym" className="scroll-mt-[64px] space-y-2.5">
        <div
          className={`space-y-2 rounded-2xl px-3.5 py-3 ${
            dayPlan.accent === 'deload'
              ? 'glass-card-deload'
              : dayPlan.accent === 'ba'
                ? 'glass-card-ba'
                : dayPlan.accent === 'football'
                  ? 'glass-card-football'
                  : dayPlan.accent === 'sa'
                    ? 'glass-card-sa'
                    : 'glass-card'
          }`}
        >
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0 flex-1">
              <div className="font-mono text-xs font-bold uppercase tracking-wider text-sa">
                Step 2 · Morning Gym (≤ 55 mins)
              </div>
              <h1 className="mt-0.5 break-words text-[16px] font-bold leading-snug tracking-tight text-ink">
                {getPlainSessionTitle(dayPlan.slotType)}
              </h1>
              <p className="text-xs text-ink-muted">
                {getPlainSessionSubtitle(dayPlan.slotType)}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              {!isSpecialBannerDay && !skippedRecord && onOpenSkipSheet && (
                <button
                  type="button"
                  onClick={() => {
                    tickHaptic(12);
                    onOpenSkipSheet();
                  }}
                  aria-label="Skip today's workout"
                  className="flex min-h-[44px] items-center gap-1 rounded-xl border border-border-dim bg-canvas/80 px-2.5 text-xs font-semibold text-ink-muted transition hover:border-deload/45 hover:text-deload active:scale-[0.96]"
                >
                  <CalendarOff className="h-3.5 w-3.5 shrink-0" />
                  <span>Skip</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  tickHaptic(12);
                  onOpenSwapper();
                }}
                className="flex min-h-[44px] shrink-0 items-center gap-1 rounded-xl border border-border-dim bg-surface-raised px-2.5 text-xs font-semibold text-ink transition hover:border-sa/40 hover:text-sa active:scale-[0.96]"
              >
                <ArrowLeftRight className="h-3.5 w-3.5 shrink-0" strokeWidth={2} />
                <span>Swap</span>
              </button>
            </div>
          </div>

          {/* Why This Week Changed — 1 crisp sentence */}
          <p className="rounded-lg border border-border-dim/70 bg-canvas/55 px-2.5 py-1.5 text-xs leading-snug text-ink-muted">
            <span className="font-bold text-ink">Week {weekPlan.weekNumber}: </span>
            {weekChangeBrief}
          </p>

          {bicepsClash && (
            <div className="flex items-start gap-2 rounded-lg border border-deload/45 bg-deload/10 px-2.5 py-1.5 text-xs leading-snug text-deload">
              <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>{bicepsClash}</span>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
            <span
              className={`shrink-0 rounded border px-1.5 py-0.5 font-mono text-xs font-bold leading-none ${
                WAVE_BADGE_CLASS[weekPlan.waveStage]
              }`}
            >
              Week {weekPlan.weekNumber} · {getPlainWaveLabel(weekPlan.waveStage)}
            </span>
            <span className="font-mono text-xs font-medium text-ink-muted tabular-nums">
              {dayPlan.slotType === 'football_match'
                ? `~90m match · ${completedMainSets}/${totalMainSets} flush`
                : `${completedMainSets}/${totalMainSets} sets · ~${dayPlan.estimatedMinutes}m`}
            </span>
          </div>

          {!isSpecialBannerDay && dayPlan.prescriptions.length > 1 && (
            <div className="rounded-lg border border-sa/25 bg-sa/8 px-2.5 py-1.5 text-xs text-ink">
              <span className="font-bold text-sa">Paired sets: </span>
              Do A1 → Rest ~90s → Do A2 → Rest ~90s → Repeat all rounds.
            </div>
          )}

          {(() => {
            const ladder = SKILL_LADDERS[primaryGoal];
            const cur = ladder.rungs.find((r) => r.rung === activeRungForPrimary) ?? ladder.rungs[0];
            const next = ladder.rungs.find((r) => r.rung === activeRungForPrimary + 1);
            return (
              <button
                type="button"
                onClick={() => {
                  tickHaptic(12);
                  onOpenSkillMap(primaryGoal);
                }}
                className="flex min-h-[44px] w-full items-center justify-between gap-2 rounded-lg border border-border-dim bg-canvas/75 px-2.5 py-1.5 text-left text-xs transition hover:border-ba/45 active:scale-[0.98]"
              >
                <div className="min-w-0 flex-1 leading-snug">
                  <span className="font-bold text-ba">{ladder.shortName} Path: </span>
                  <span className="text-ink">{cur?.label}</span>
                  {next ? (
                    <span className="text-ink-muted"> → {next.label}</span>
                  ) : (
                    <span className="text-done"> (Top step)</span>
                  )}
                </div>
                <ChevronRight className="h-4 w-4 shrink-0 text-ink-dim" />
              </button>
            );
          })()}

          {tempDayOverrideActive && onClearTempDayOverride && (
            <div className="flex items-center justify-between gap-2 rounded-lg border border-deload/40 bg-deload/10 px-2.5 py-1.5">
              <span className="font-mono text-xs font-semibold text-deload">
                1-day change active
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
                <span>Restore Day</span>
              </button>
            </div>
          )}
        </div>

        {/* Completion Confirmation */}
        {isSessionComplete && (
          <div className="flex items-center gap-2 rounded-xl border border-done/45 bg-done/10 px-3.5 py-2.5">
            <CheckCircle2 className="h-5 w-5 shrink-0 text-done" strokeWidth={2.2} />
            <div className="min-w-0">
              <h2 className="text-sm font-bold text-done">Main Session Done</h2>
              <p className="text-xs text-ink-muted">
                Knock out your GtG sets below, then finish with the 1-tap Check-In.
              </p>
            </div>
          </div>
        )}

        {/* Rest / Match Day Plug-In Options */}
        {isSpecialBannerDay && (
          <div
            className={`space-y-3 rounded-xl border border-l-[3px] p-4 ${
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
                    : 'Recovery & Adaptation Day'}
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-ink-muted">
                  {dayPlan.slotType === 'football_match'
                    ? 'Save leg power for kickoff. Keep GtG light below or plug in an optional quick workout if the match is off.'
                    : 'Elbows and shoulders adapt on rest days. Stick to light GtG and evening physio, or plug in a session below.'}
                </p>
              </div>
            </div>

            {onTrainAnyway && (
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    tickHaptic(12);
                    onTrainAnyway('football_a');
                  }}
                  className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-football/45 bg-football/14 px-2.5 text-center text-xs font-bold text-football transition hover:bg-football/22 active:scale-[0.97]"
                >
                  <Dumbbell className="h-3.5 w-3.5 shrink-0" strokeWidth={2.2} />
                  <span>Football A (45m)</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    tickHaptic(12);
                    onTrainAnyway('football_b');
                  }}
                  className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-football/45 bg-football/10 px-2.5 text-center text-xs font-bold text-football transition hover:bg-football/18 active:scale-[0.97]"
                >
                  <Dumbbell className="h-3.5 w-3.5 shrink-0" strokeWidth={2.2} />
                  <span>Football B (25m)</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    tickHaptic(12);
                    onTrainAnyway('sa_a');
                  }}
                  className="flex min-h-[44px] items-center justify-center rounded-xl border border-sa/40 bg-sa/10 px-2.5 text-xs font-bold text-sa transition hover:bg-sa/18 active:scale-[0.97]"
                >
                  Holds &amp; Press
                </button>
                <button
                  type="button"
                  onClick={() => {
                    tickHaptic(12);
                    onTrainAnyway('ba_a');
                  }}
                  className="flex min-h-[44px] items-center justify-center rounded-xl border border-ba/40 bg-ba/10 px-2.5 text-xs font-bold text-ba transition hover:bg-ba/18 active:scale-[0.97]"
                >
                  HSPU &amp; Pull
                </button>
              </div>
            )}
          </div>
        )}

        {/* Paired Workout Cards (4 Clean Essential Lines per Card) */}
        <div className="space-y-3.5">
          {pairedGroups.map((group) => {
            const colors = getConnectorColorClass(group.key, dayPlan.accent);

            return (
              <div key={group.key} className="space-y-2">
                {group.isPaired && (
                  <div className="flex items-center justify-between px-1">
                    <span className="font-mono text-xs font-bold uppercase tracking-wider text-ink-muted">
                      {group.pairTitle}
                    </span>
                    <span className="text-xs text-ink-dim">Alternate sets</span>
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
                          className={`flex flex-col gap-2 rounded-2xl border-l-[3px] p-3.5 transition ${colors.leftRail} ${
                            isUpNext
                              ? `${colors.glowBorder} bg-surface-raised/90`
                              : allDone
                                ? 'border border-done/40 bg-done/[0.04]'
                                : dayPlan.accent === 'deload'
                                  ? 'glass-card-deload'
                                  : dayPlan.accent === 'ba'
                                    ? 'glass-card-ba'
                                    : dayPlan.accent === 'football'
                                      ? 'glass-card-football'
                                      : 'glass-card-sa'
                          }`}
                        >
                          {/* Line 1: Slot + Name + Expand Chevron */}
                          <div className="flex items-center justify-between gap-2">
                            <button
                              type="button"
                              onClick={() =>
                                onOpenExercise(rx.exerciseId, rx, effectiveAccent)
                              }
                              className="flex min-h-[44px] min-w-0 flex-1 items-center gap-2 text-left transition active:opacity-80"
                            >
                              <span
                                className={`shrink-0 rounded-md border px-1.5 py-0.5 font-mono text-xs font-bold leading-none ${colors.badge}`}
                              >
                                {rx.blockLabel}
                              </span>
                              <div className="min-w-0 flex-1">
                                <h2 className="truncate text-[15px] font-bold leading-snug text-ink">
                                  {rx.name || ex?.name || rx.exerciseId}
                                </h2>
                                <p className="truncate text-xs font-medium text-ink-muted tabular-nums">
                                  <span className="font-mono font-bold text-ink">
                                    {rx.setsReps}
                                  </span>
                                  {' · '}
                                  {formatPlainTempo(rx.tempoOrHold)}
                                  {' · '}
                                  {formatPlainEffort(rx.intensity)}
                                </p>
                              </div>
                            </button>

                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                tickHaptic(12);
                                setExpandedCards((prev) => ({
                                  ...prev,
                                  [rx.id]: !prev[rx.id],
                                }));
                              }}
                              aria-expanded={Boolean(expandedCards[rx.id])}
                              aria-label={`${expandedCards[rx.id] ? 'Hide' : 'Show'} details for ${rx.name || ex?.name || rx.exerciseId}`}
                              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-border-dim bg-canvas/70 text-ink-muted transition hover:border-sa/40 hover:text-ink active:scale-[0.95]"
                            >
                              {expandedCards[rx.id] ? (
                                <ChevronUp className="h-4 w-4" />
                              ) : (
                                <ChevronDown className="h-4 w-4" />
                              )}
                            </button>
                          </div>

                          {/* Line 2: Clean 44x44px set bubbles */}
                          <div className="flex flex-wrap items-center gap-2">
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
                                  aria-label={`${rx.name} set ${setIdx + 1} ${
                                    done ? 'completed' : 'incomplete'
                                  }`}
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
                            <span className="ml-auto flex items-center gap-1.5 font-mono text-xs font-semibold text-ink-dim tabular-nums">
                              {isUpNext && (
                                <span className="rounded bg-sa/18 px-1.5 py-0.5 text-xs font-bold text-sa">
                                  Next
                                </span>
                              )}
                              {isOverridden && (
                                <span className="rounded bg-deload/15 px-1.5 py-0.5 text-xs font-bold text-deload">
                                  {slotOverrides[slotKey] ? 'Phase Swap' : 'Swapped'}
                                </span>
                              )}
                              <span>
                                {doneCount}/{rx.sets}
                              </span>
                            </span>
                          </div>

                          {/* Expandable Coaching Details, Stop/Gate Rules & Inline Step Selector */}
                          {expandedCards[rx.id] && (
                            <div className="space-y-2 border-t border-border-dim/80 pt-2.5">
                              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                                <span className="rounded-md border border-border-dim bg-canvas/80 px-2 py-0.5 text-ink-muted">
                                  {formatPlainRest(rx.restCue)}
                                </span>
                                {rx.bandAssistance && (
                                  <span className="rounded-md border border-gtg/40 bg-gtg/10 px-2 py-0.5 font-mono text-gtg">
                                    {rx.bandAssistance}
                                  </span>
                                )}
                              </div>

                              <p className="text-xs leading-snug text-ink-muted">
                                <span className="font-bold text-sa">Why: </span>
                                <span className="text-ink">{formatPlainText(rx.role)}</span>
                              </p>

                              {/* Inline Equipment / Pad / Band Step Selector */}
                              {(rx.microStepLabel || (rx.skillId && rx.bandAssistance)) && (
                                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-gtg/35 bg-gtg/8 px-2.5 py-2">
                                  <div className="min-w-0 flex-1 text-xs leading-snug text-gtg">
                                    {rx.microStepLabel
                                      ? formatPlainText(rx.microStepLabel)
                                      : `Band: ${activeBandLevels[rx.skillId!] ?? 'medium'}`}
                                  </div>
                                  <div className="flex shrink-0 items-center gap-1">
                                    {canAdvanceStep && onStepDownMicroStepForSkill && (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          tickHaptic(12);
                                          onStepDownMicroStepForSkill(rx.skillId!, rx.rung!);
                                        }}
                                        aria-label="Easier micro-step"
                                        className="flex h-10 w-10 items-center justify-center rounded-lg border border-gtg/40 bg-canvas/80 text-gtg active:scale-[0.95]"
                                      >
                                        <Minus className="h-3.5 w-3.5" />
                                      </button>
                                    )}
                                    {canAdvanceStep && (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          tickHaptic(12);
                                          onAdvanceMicroStep(rx.skillId!, rx.rung!);
                                        }}
                                        aria-label="Harder micro-step"
                                        className="flex h-10 w-10 items-center justify-center rounded-lg border border-done/45 bg-done/12 text-done active:scale-[0.95]"
                                      >
                                        <Plus className="h-3.5 w-3.5" />
                                      </button>
                                    )}
                                    {rx.skillId && onCycleBandLevel && rx.bandAssistance && (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          tickHaptic(12);
                                          onCycleBandLevel(rx.skillId!);
                                        }}
                                        className="min-h-[40px] rounded-lg border border-gtg/45 bg-canvas/80 px-2.5 text-xs font-bold text-gtg active:scale-[0.95]"
                                      >
                                        Band ▾
                                      </button>
                                    )}
                                  </div>
                                </div>
                              )}

                              <div className="space-y-1.5 rounded-xl border border-border-dim bg-canvas/65 p-2.5">
                                <div className="flex items-start gap-1.5 text-xs leading-snug">
                                  <ShieldAlert
                                    className="mt-0.5 h-3.5 w-3.5 shrink-0 text-deload"
                                    strokeWidth={2.2}
                                  />
                                  <span className="min-w-0 flex-1 text-ink-muted">
                                    <span className="font-bold text-deload">Stop if: </span>
                                    {formatPlainText(rx.stopRule)}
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
                                    <span className="font-bold text-done">To level up: </span>
                                    {formatPlainText(rx.unlockRule)}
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
                                    <span>I Hit This Gate → Level Up</span>
                                  </button>
                                )}
                              </div>

                              <button
                                type="button"
                                onClick={() => {
                                  tickHaptic(12);
                                  onOpenExercise(rx.exerciseId, rx, effectiveAccent);
                                }}
                                className="flex min-h-[44px] w-full items-center justify-between gap-2 rounded-xl border border-border-dim bg-surface-raised/85 px-3 text-xs font-semibold text-ink transition hover:border-sa/40 hover:text-sa active:scale-[0.98]"
                              >
                                <span>Open Diagram, Clip &amp; Swap</span>
                                <ChevronRight className="h-4 w-4 shrink-0 text-ink-dim" />
                              </button>
                            </div>
                          )}

                          {/* Rest-period mobility chip */}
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
              </div>
            );
          })}
        </div>
      </section>

      {/* ─── STEP 3 · THROUGHOUT THE DAY (5–10 MINS TOTAL) — GTG ─── */}
      <section
        id="today-step-gtg"
        className="scroll-mt-[64px] space-y-2.5 rounded-xl border border-gtg/40 bg-surface p-3.5"
      >
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 font-mono text-xs font-bold uppercase tracking-wider text-gtg">
              <Zap className="h-3.5 w-3.5 shrink-0" strokeWidth={2.3} />
              <span>Step 3 · All-Day Practice (GtG)</span>
            </div>
            <h2 className="mt-0.5 text-[15px] font-bold text-ink">
              Grease the Groove · {gtgDayMeta.short}
            </h2>
            <p className="mt-0.5 text-xs leading-snug text-ink-muted">
              Spread 4–6 fresh sets across the day (at least 45–60 min apart). Stop well before fatigue — never grind.
            </p>
          </div>
          <div className="shrink-0 rounded-xl border border-border-dim bg-canvas/80 px-2.5 py-1.5 text-center">
            <div className="font-mono text-sm font-bold leading-none text-gtg tabular-nums">
              {gtgDoneTotal}/{gtgTargetTotal}
            </div>
            <div className="mt-0.5 text-xs text-ink-dim">Today</div>
          </div>
        </div>

        {(dayPlan.slotType === 'football_match' || weekPlan.isDeload) && (
          <div className="flex items-center justify-between gap-2 rounded-lg border border-deload/40 bg-deload/10 px-2.5 py-2 text-xs">
            <span className="min-w-0 flex-1 font-medium text-ink">
              {gtgDayMeta.detail}
            </span>
            <button
              type="button"
              onClick={() => {
                tickHaptic(12);
                onToggleGtgOverrideFull();
              }}
              aria-pressed={gtgOverrideFull}
              className="flex min-h-[44px] shrink-0 items-center justify-center rounded-lg border border-gtg/50 bg-canvas/85 px-2.5 text-xs font-bold text-gtg transition active:scale-[0.96]"
            >
              {gtgOverrideFull ? 'Use Light Taper' : 'Override to Full'}
            </button>
          </div>
        )}

        {gtgHint && (
          <div className="rounded-lg border border-sa/35 bg-sa/8 px-2.5 py-2 text-xs leading-snug text-ink">
            <span className="font-bold text-sa">Focus today: </span>
            {formatPlainText(gtgHint)}
          </div>
        )}

        <div className="space-y-2">
          {enabledGtgItems.map((item) => {
            const dosing = getEffectiveGtgTarget(
              item,
              weekPlan.isDeload,
              dayPlan.slotType,
              gtgOverrideFull
            );
            const itemDoneCount = gtgLogs.filter((l) => l.itemId === item.id).length;
            const targetText = item.isIsometric
              ? `${item.targetHoldSec ?? 6}s crisp hold (~55% max)`
              : `${item.targetReps ?? 1} fresh rep${(item.targetReps ?? 1) > 1 ? 's' : ''}`;

            return (
              <div
                key={item.id}
                className="rounded-xl border border-border-dim bg-canvas/75 p-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => onOpenExercise(item.exerciseId, null, 'gtg')}
                    className="min-w-0 flex-1 text-left transition active:opacity-80"
                  >
                    <div className="flex items-center gap-1.5">
                      <span className="text-sm font-bold leading-snug text-ink">
                        {item.label}
                      </span>
                    </div>
                    <div className="mt-0.5 text-xs font-semibold text-gtg">
                      {targetText} · Fresh (never struggle)
                    </div>
                    {item.cue && (
                      <p className="mt-1 text-xs leading-snug text-ink-muted">
                        {formatPlainText(item.cue)}
                      </p>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenExercise(item.exerciseId, null, 'gtg')}
                    aria-label={`View diagram for ${item.label}`}
                    className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-border-dim bg-surface text-ink-muted transition hover:text-ink active:scale-[0.95]"
                  >
                    <Eye className="h-4 w-4" strokeWidth={2} />
                  </button>
                </div>

                <div className="mt-2.5 flex flex-wrap items-center gap-2">
                  {Array.from({ length: dosing.effectiveSets }).map((_, idx) => {
                    const done = idx < itemDoneCount;
                    return (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => {
                          tickHaptic(12);
                          onToggleGtgMicroSet(item, idx);
                        }}
                        aria-label={`${item.label} practice set ${idx + 1} ${
                          done ? 'completed' : 'incomplete'
                        }`}
                        aria-pressed={done}
                        className={`flex h-11 w-11 items-center justify-center rounded-xl border font-mono text-sm font-bold tabular-nums transition active:scale-[0.94] ${
                          done
                            ? 'border-done/70 bg-done/20 text-done'
                            : 'border-gtg/35 bg-surface text-gtg hover:border-gtg/70'
                        }`}
                      >
                        {done ? (
                          <Check className="h-4 w-4" strokeWidth={2.6} />
                        ) : (
                          idx + 1
                        )}
                      </button>
                    );
                  })}
                  <span className="ml-auto font-mono text-xs font-semibold text-ink-dim tabular-nums">
                    {itemDoneCount}/{dosing.effectiveSets}
                  </span>
                </div>
              </div>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => {
            tickHaptic(12);
            onOpenEditGtg();
          }}
          className="flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl border border-gtg/40 bg-gtg/10 px-3 text-xs font-bold text-gtg transition hover:bg-gtg/16 active:scale-[0.98]"
        >
          <Settings2 className="h-3.5 w-3.5 shrink-0" strokeWidth={2.2} />
          <span>+ Edit GtG Skills</span>
        </button>
      </section>

      {/* ─── STEP 4 · EVENING / POST-WORKOUT (10–15 MINS) — PM PHYSIO ─── */}
      {physioItems.length > 0 && (
        <section
          id="today-step-physio"
          className="scroll-mt-[64px] overflow-hidden rounded-xl border border-border-dim bg-surface"
        >
          <button
            type="button"
            onClick={() => {
              tickHaptic(12);
              setPhysioOpen((prev) => !prev);
            }}
            aria-expanded={physioOpen}
            className="flex min-h-[54px] w-full items-center justify-between gap-2 px-3.5 py-2.5 text-left transition active:bg-surface-raised"
          >
            <div className="flex min-w-0 items-center gap-2">
              <HeartPulse className="h-4 w-4 shrink-0 text-gtg" strokeWidth={2} />
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-bold text-ink">
                    Step 4 · Evening Physio (10–15 mins)
                  </span>
                  <span className="shrink-0 font-mono text-xs font-semibold text-ink-dim tabular-nums">
                    {physioDone}/{physioItems.length}
                  </span>
                </div>
                <p className="truncate text-xs text-ink-muted">
                  Heat → Neck 3×30s → Rows &amp; Cuff → Raises → Stretch → Cold
                </p>
              </div>
            </div>
            {physioOpen ? (
              <ChevronUp className="h-4 w-4 shrink-0 text-ink-muted" />
            ) : (
              <ChevronDown className="h-4 w-4 shrink-0 text-ink-muted" />
            )}
          </button>

          {physioOpen && (
            <div className="border-t border-border-dim bg-canvas/55">
              <p className="border-b border-border-dim/70 px-3.5 py-2 text-xs leading-snug text-ink-muted">
                Why evening? Doing full neck work and light rehab later keeps your deep stabilizers fresh for morning skills while protecting C5–C7.
              </p>
              <div className="divide-y divide-border-dim">
                {physioItems.map((rx, idx) => {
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
                            {idx + 1}.
                          </span>
                          <span
                            className={`truncate text-sm font-semibold ${
                              checked ? 'text-ink-muted line-through' : 'text-ink'
                            }`}
                          >
                            {rx.name || ex?.name || rx.exerciseId}
                          </span>
                        </div>
                        <div className="truncate text-xs text-ink-dim">
                          {rx.setsReps} · {formatPlainTempo(rx.tempoOrHold)}
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          tickHaptic(12);
                          onTogglePhysio(rx.id);
                        }}
                        aria-label={`Mark ${rx.name} ${checked ? 'incomplete' : 'done'}`}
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
            </div>
          )}
        </section>
      )}

      {/* ─── STEP 5 · END OF SESSION — 1-TAP COACH CHECK-IN ─── */}
      <section className="rounded-xl border border-border-dim bg-surface p-3.5">
        <div className="mb-2.5 flex items-center justify-between gap-2">
          <h2 className="min-w-0 truncate text-sm font-bold text-ink">Step 5 · Coach Check-In</h2>
          <span className="shrink-0 whitespace-nowrap text-xs text-ink-dim">1-tap coach</span>
        </div>

        <div className="grid grid-cols-2 gap-2">
          {(
            [
              {
                id: 'easy',
                label: 'Felt Easy',
                activeClass: 'border-done bg-done/18 text-done',
              },
              {
                id: 'dialed',
                label: 'Felt Dialed In',
                activeClass: 'border-sa bg-sa/18 text-sa',
              },
              {
                id: 'form_broke',
                label: 'Form Broke Early',
                activeClass: 'border-ba bg-ba/18 text-ba',
              },
              {
                id: 'tight',
                label: 'Neck / Shoulder Tight',
                activeClass: 'border-deload bg-deload/18 text-deload',
              },
            ] as Array<{ id: CheckInChoice; label: string; activeClass: string }>
          ).map((opt) => {
            const active = activeChoice === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => handlePickCheckIn(opt.id)}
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

        {activeChoice && (
          <div
            role="status"
            className={`mt-2.5 space-y-2 rounded-xl border p-3 ${
              activeChoice === 'tight'
                ? 'border-deload/50 bg-deload/10'
                : activeChoice === 'form_broke'
                  ? 'border-ba/45 bg-ba/10'
                  : activeChoice === 'easy'
                    ? 'border-done/45 bg-done/10'
                    : 'border-sa/45 bg-sa/10'
            }`}
          >
            <div>
              <div className="text-xs font-bold text-ink">
                {activeChoice === 'easy'
                  ? 'Ready to bump up a micro-step'
                  : activeChoice === 'dialed'
                    ? 'Right on track — keep the wave moving'
                    : checkInSuggestion?.title}
              </div>
              <p className="mt-1 text-xs leading-snug text-ink-muted">
                {activeChoice === 'easy'
                  ? 'If every rep stayed crisp with 2+ reps left, bump one micro-step forward for next session.'
                  : activeChoice === 'dialed'
                    ? `Nice work. Stay with Week ${weekPlan.weekNumber} (${getPlainWaveLabel(
                        weekPlan.waveStage
                      )}) and step up next week.`
                    : formatPlainText(checkInSuggestion?.detail ?? '')}
              </p>
            </div>

            {activeChoice === 'easy' && (
              <button
                type="button"
                onClick={() => {
                  tickHaptic(12);
                  onAdvanceMicroStep(primaryGoal, activeRungForPrimary);
                }}
                className="flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl border border-done/55 bg-done/18 px-3 text-xs font-bold text-done transition hover:bg-done/25 active:scale-[0.97]"
              >
                <ArrowUpRight className="h-3.5 w-3.5 shrink-0" strokeWidth={2.4} />
                <span>Bump Next Micro-Step</span>
              </button>
            )}

            {activeChoice === 'form_broke' && (
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={() => {
                    tickHaptic(12);
                    onStepDownMicroStep();
                  }}
                  className="flex min-h-[44px] w-full items-center justify-center rounded-xl border border-ba/60 bg-ba/18 px-3 text-xs font-bold text-ba transition hover:bg-ba/25 active:scale-[0.97]"
                >
                  Step Down 1 Micro-Step
                </button>
                <button
                  type="button"
                  onClick={() => {
                    tickHaptic(12);
                    onOpenSkillMap(primaryGoal);
                  }}
                  className="flex min-h-[44px] w-full items-center justify-center rounded-xl border border-sa/50 bg-sa/12 px-3 text-xs font-bold text-sa transition hover:bg-sa/18 active:scale-[0.97]"
                >
                  I’m Stuck — Open Skill Map
                </button>
              </div>
            )}

            {activeChoice === 'tight' && (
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
          </div>
        )}
      </section>
    </div>
  );
}

export default TodayView;
