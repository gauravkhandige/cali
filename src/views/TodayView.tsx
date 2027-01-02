import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  RefreshCw,
  RotateCcw,
  Settings2,
} from 'lucide-react';
import type { DiagramAccent } from '../components/ExerciseDiagram';
import { getExerciseById } from '../data/exerciseDb';
import { getCoachCheckInSuggestion } from '../engine/bottleneckEngine';
import {
  detectBicepsTendonClash,
  getSmartGtgRotation,
} from '../engine/sessionCoach';
import type {
  BandLevel,
  CoachCheckIn,
  CoachPlan,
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
  getPlainGtgDayLabel,
  getPlainSessionTitle,
  getPlainSlotBadge,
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
  skippedRecord?: SkippedDayRecord;
  weekSkippedCount?: number;
  repeatWeekPromptDismissed?: boolean;
  activeBandLevels?: Partial<Record<SkillId, BandLevel>>;
  workoutLog?: DayWorkoutLog;
  coachCheckIn?: CoachCheckIn;
  coachPlan?: CoachPlan;
  physioChecks?: Record<string, boolean>;
  exerciseOverrides?: Record<string, string>;
  slotOverrides?: Record<string, string>;
  tempDayOverrideActive?: boolean;
  gtgItems: GtGSkillItem[];
  gtgLogs: GtGLogEntry[];
  gtgOverrideFull: boolean;
  gtgIncludeItemIds?: string[];
  gtgHint?: string;
  onSelectDay: (dayIndex: DayIndex) => void;
  onOpenSwapper: () => void;
  onOpenSkipSheet?: () => void;
  onUndoSkip?: () => void;
  onRepeatWeek?: () => void;
  onDismissRepeatWeekPrompt?: () => void;
  onCycleBandLevel?: (skillId: SkillId) => void;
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
  onToggleGtgIncludeItem?: (itemId: string) => void;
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
  ba_a: 'bg-sa',
  ba_b: 'bg-sa',
  football_match: 'bg-football',
  football_a: 'bg-football',
  football_b: 'bg-football',
  rest: 'bg-white/20',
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

const BAND_LABEL: Record<BandLevel, string> = {
  heavy: 'Heavy',
  medium: 'Med',
  light: 'Light',
  none: 'Free',
};

function cleanStopRule(text: string): string {
  return text
    .replace(/^stop\s+(the\s+)?(set\s+)?(if|when|once|:)\s*/i, '')
    .replace(/^stop\s*[:—–-]\s*/i, '')
    .trim();
}

function compactRest(restCue: string): string {
  const plain = formatPlainRest(restCue);
  return plain
    .replace(/Alternate with /i, 'Alt ')
    .replace(/ · ~?/i, ' · ')
    .replace(/ rest$/i, '')
    .replace(/Rest ~/i, 'Rest ');
}

function compactTempo(tempoOrHold: string): string {
  const plain = formatPlainTempo(tempoOrHold);
  return plain
    .replace(' down · ', ' down, ')
    .replace(' pause · fast up', ' hold')
    .replace('Strict Lock · 0° Bend', '0° lock');
}

type TodayMode = 'gym' | 'gtg';
type CheckInChoice = 'easy' | 'dialed' | 'form_broke' | 'stuck_limiter' | 'tight';

export function TodayView({
  weekPlan,
  selectedDayIndex,
  todayIndex,
  dayPlan,
  schedule,
  primaryGoal,
  activeRungForPrimary,
  intensityMode,
  activeReadiness = 'fresh',
  skippedRecord,
  weekSkippedCount = 0,
  repeatWeekPromptDismissed = false,
  activeBandLevels = {},
  workoutLog,
  coachCheckIn,
  coachPlan,
  physioChecks = {},
  exerciseOverrides,
  slotOverrides,
  tempDayOverrideActive = false,
  gtgItems,
  gtgLogs,
  gtgOverrideFull,
  gtgIncludeItemIds = [],
  onSelectDay,
  onOpenSwapper,
  onOpenSkipSheet,
  onUndoSkip,
  onRepeatWeek,
  onDismissRepeatWeekPrompt,
  onCycleBandLevel,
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
  onToggleGtgIncludeItem,
  onToggleGtgMicroSet,
  onOpenEditGtg,
  onOpenExercise,
}: TodayViewProps) {
  const [mode, setMode] = useState<TodayMode>('gym');
  const [warmupOpen, setWarmupOpen] = useState(false);
  const [physioOpen, setPhysioOpen] = useState(false);
  const [spotlightRxId, setSpotlightRxId] = useState<string | null>(null);

  // Reset manual spotlight when changing days
  useEffect(() => {
    setSpotlightRxId(null);
  }, [selectedDayIndex, dayPlan.slotType, weekPlan.weekNumber]);

  const isFootballOrRest =
    dayPlan.slotType === 'football_match' ||
    dayPlan.slotType === 'football_a' ||
    dayPlan.slotType === 'football_b' ||
    dayPlan.slotType === 'rest';

  const isSpecialBannerDay =
    dayPlan.slotType === 'rest' || dayPlan.slotType === 'football_match';

  const effectiveAccent: DiagramAccent =
    weekPlan.isDeload && !isFootballOrRest ? 'deload' : SLOT_ACCENT[dayPlan.slotType];

  const bicepsClash = useMemo(() => detectBicepsTendonClash(dayPlan), [dayPlan]);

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

  const prescriptions = dayPlan.prescriptions;
  const firstIncompleteRxId = useMemo(
    () => prescriptions.find((rx) => countDone(rx) < rx.sets)?.id ?? null,
    [prescriptions, workoutLog]
  );

  // Active spotlight exercise: manual override if valid, otherwise auto first-incomplete
  const activeRxId = useMemo(() => {
    if (spotlightRxId && prescriptions.some((rx) => rx.id === spotlightRxId)) {
      return spotlightRxId;
    }
    return firstIncompleteRxId;
  }, [spotlightRxId, prescriptions, firstIncompleteRxId]);

  const totalMainSets = useMemo(
    () => prescriptions.reduce((sum, rx) => sum + rx.sets, 0),
    [prescriptions]
  );
  const completedMainSets = useMemo(
    () => prescriptions.reduce((sum, rx) => sum + countDone(rx), 0),
    [prescriptions, workoutLog]
  );

  // GtG data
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
          getSmartGtgRotation(
            item,
            dayPlan.slotType,
            weekPlan.isDeload,
            gtgOverrideFull,
            gtgIncludeItemIds.includes(item.id)
          ).effectiveSets,
        0
      ),
    [enabledGtgItems, weekPlan.isDeload, dayPlan.slotType, gtgOverrideFull, gtgIncludeItemIds]
  );
  const gtgDoneTotal = gtgLogs.length;

  const handleToggleMainSet = (rx: ExercisePrescription, setIdx: number) => {
    const wasDone = isSetDone(rx.id, setIdx);
    const doneBefore = countDone(rx);
    tickHaptic(12);
    onToggleSet(rx, setIdx);

    // Auto-advance spotlight when the last set of the active exercise is completed
    if (!wasDone && doneBefore + 1 >= rx.sets) {
      const currentIdx = prescriptions.findIndex((item) => item.id === rx.id);
      const nextIncomplete = prescriptions.find(
        (item, idx) => idx > currentIdx && countDone(item) < item.sets
      ) ?? prescriptions.find((item) => item.id !== rx.id && countDone(item) < item.sets);
      setSpotlightRxId(nextIncomplete?.id ?? null);
    } else if (!wasDone) {
      setSpotlightRxId(rx.id);
    }
  };

  const activeChoice: CheckInChoice | null = coachCheckIn
    ? coachCheckIn === 'easy'
      ? 'easy'
      : coachCheckIn === 'clean'
        ? 'dialed'
        : coachCheckIn === 'form_broke'
          ? 'form_broke'
          : coachCheckIn === 'tight'
            ? 'tight'
            : 'stuck_limiter'
    : null;

  const checkInSuggestion = coachCheckIn
    ? getCoachCheckInSuggestion(coachCheckIn, intensityMode)
    : null;

  const handlePickCheckIn = (choice: CheckInChoice) => {
    tickHaptic(12);
    if (choice === 'easy') {
      onSetCoachCheckIn('easy');
    } else if (choice === 'dialed') {
      onSetCoachCheckIn('clean');
    } else if (choice === 'form_broke') {
      onSetCoachCheckIn('form_broke');
    } else if (choice === 'stuck_limiter') {
      onSetCoachCheckIn('stuck_limiter');
    } else {
      onSetCoachCheckIn('tight');
    }
  };

  const sessionTitle = getPlainSessionTitle(dayPlan.slotType);

  return (
    <div className="space-y-3">
      {/* Slim Borderless Mon–Sun Day Strip */}
      <div className="grid grid-cols-7 gap-0.5">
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
                onSelectDay(idx);
              }}
              aria-pressed={isSelected}
              aria-label={`${DAY_NAMES_FULL[idx]}: ${getPlainSlotBadge(slot)}${
                isToday ? ' (Today)' : ''
              }`}
              className={`flex min-h-[44px] flex-col items-center justify-center gap-1 rounded-xl transition active:scale-[0.95] ${
                isSelected
                  ? 'bg-surface-raised text-ink ring-1 ring-white/15'
                  : 'text-ink-dim hover:text-ink-muted'
              }`}
            >
              <span
                className={`text-xs leading-none tracking-tight ${
                  isToday
                    ? 'font-bold text-sa underline decoration-sa/75 underline-offset-4'
                    : isSelected
                      ? 'font-bold text-ink'
                      : 'font-medium'
                }`}
              >
                {DAY_NAMES_SHORT[idx].slice(0, 2)}
              </span>
              <span
                aria-hidden="true"
                className={`h-1.5 w-1.5 rounded-full ${SLOT_DOT_CLASS[slot]}`}
              />
            </button>
          );
        })}
      </div>

      {/* Clean Gym | GtG Segmented Toggle */}
      <div
        role="tablist"
        aria-label="Today mode"
        className="grid grid-cols-2 rounded-xl bg-surface p-1"
      >
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'gym'}
          onClick={() => {
            tickHaptic(12);
            setMode('gym');
          }}
          className={`flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg text-xs font-bold transition active:scale-[0.98] ${
            mode === 'gym'
              ? 'bg-surface-raised text-ink ring-1 ring-white/10'
              : 'text-ink-dim hover:text-ink-muted'
          }`}
        >
          <span>Gym</span>
          {totalMainSets > 0 && (
            <span className="font-mono text-xs font-medium text-ink-dim tabular-nums">
              {completedMainSets}/{totalMainSets}
            </span>
          )}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'gtg'}
          onClick={() => {
            tickHaptic(12);
            setMode('gtg');
          }}
          className={`flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg text-xs font-bold transition active:scale-[0.98] ${
            mode === 'gtg'
              ? 'bg-surface-raised text-ink ring-1 ring-white/10'
              : 'text-ink-dim hover:text-ink-muted'
          }`}
        >
          <span>GtG</span>
          <span className="font-mono text-xs font-medium text-ink-dim tabular-nums">
            {gtgDoneTotal}/{gtgTargetTotal}
          </span>
        </button>
      </div>

      {/* ────────────────── GYM MODE (Zero GtG Clutter) ────────────────── */}
      {mode === 'gym' && (
        <div className="space-y-3">
          {/* Plain Title Line (zero glowing banner, zero subtitle prose) */}
          <div className="flex items-center justify-between gap-2 px-0.5 pt-1">
            <div className="min-w-0">
              <h1 className="static-meta truncate text-base font-bold tracking-tight text-ink">
                {sessionTitle}
              </h1>
              {activeReadiness !== 'fresh' && (
                <p className="static-meta text-xs font-medium text-deload">
                  {activeReadiness === 'tired'
                    ? 'Adjusted: −1 set today'
                    : activeReadiness === 'tendons_tender'
                      ? 'Adjusted: lighter holds today'
                      : 'Adjusted: C-Safe today'}
                </p>
              )}
            </div>

            <div className="flex shrink-0 items-center gap-1.5">
              {!isSpecialBannerDay && !skippedRecord && onOpenSkipSheet && (
                <button
                  type="button"
                  onClick={() => {
                    tickHaptic(12);
                    onOpenSkipSheet();
                  }}
                  className="inline-flex min-h-[44px] items-center rounded-xl border border-white/[0.08] bg-surface px-3 text-xs font-semibold text-ink-muted transition hover:border-white/[0.16] hover:text-ink active:scale-[0.96]"
                >
                  Skip
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  tickHaptic(12);
                  onOpenSwapper();
                }}
                aria-label="Swap day"
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-white/[0.10] bg-surface-raised px-3 text-xs font-semibold text-ink transition hover:border-white/[0.18] active:scale-[0.96]"
              >
                <ArrowLeftRight className="h-3.5 w-3.5" strokeWidth={2} aria-hidden="true" />
                <span>Swap</span>
              </button>
            </div>
          </div>

          {/* Minimal Actionable Alerts (distinct left-accent static callouts, zero card-button confusion) */}
          {tempDayOverrideActive && onClearTempDayOverride && (
            <div className="flex items-center justify-between gap-2 border-l-2 border-sa/60 py-1 pl-3 text-xs text-ink-muted">
              <span className="static-meta">Today-only override active</span>
              <button
                type="button"
                onClick={() => {
                  tickHaptic(12);
                  onClearTempDayOverride();
                }}
                className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl border border-white/[0.10] bg-surface-raised px-3 text-xs font-semibold text-sa transition hover:border-sa/40 active:scale-[0.96]"
              >
                Reset
              </button>
            </div>
          )}

          {skippedRecord && (
            <div className="flex items-center justify-between gap-2 rounded-r-xl border-l-2 border-white/25 bg-surface/40 py-2 pl-3 pr-2">
              <div className="static-meta min-w-0">
                <p className="text-xs font-bold text-ink">Skipped · Recovery</p>
                <p className="text-xs text-ink-muted">
                  {skippedRecord.mode === 'shift_forward' && skippedRecord.movedToDayIndex !== undefined
                    ? `Shifted to ${DAY_NAMES_SHORT[skippedRecord.movedToDayIndex]}`
                    : skippedRecord.mode === 'park_rest' && skippedRecord.movedToDayIndex !== undefined
                      ? `Parked on ${DAY_NAMES_SHORT[skippedRecord.movedToDayIndex]}`
                      : 'Tomorrow stays unchanged'}
                </p>
              </div>
              {onUndoSkip && (
                <button
                  type="button"
                  onClick={() => {
                    tickHaptic(12);
                    onUndoSkip();
                  }}
                  className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-xl border border-white/[0.10] bg-surface-raised px-3 text-xs font-bold text-sa transition hover:border-sa/40 active:scale-[0.96]"
                >
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Undo</span>
                </button>
              )}
            </div>
          )}

          {weekSkippedCount >= 2 && !repeatWeekPromptDismissed && onRepeatWeek && (
            <div className="flex items-center justify-between gap-2 rounded-r-xl border-l-2 border-deload/70 bg-deload/[0.04] py-2 pl-3 pr-2">
              <p className="static-meta min-w-0 text-xs text-ink-muted">
                <span className="font-semibold text-deload">{weekSkippedCount} skipped</span> · Repeat W{weekPlan.weekNumber}?
              </p>
              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    tickHaptic(12);
                    onRepeatWeek();
                  }}
                  className="inline-flex min-h-[44px] items-center rounded-xl border border-deload/45 bg-deload/10 px-3 text-xs font-bold text-deload transition active:scale-[0.96]"
                >
                  Repeat
                </button>
                {onDismissRepeatWeekPrompt && (
                  <button
                    type="button"
                    onClick={() => {
                      tickHaptic(12);
                      onDismissRepeatWeekPrompt();
                    }}
                    className="inline-flex min-h-[44px] items-center rounded-xl border border-white/[0.08] bg-surface px-3 text-xs font-semibold text-ink-muted transition hover:text-ink active:scale-[0.96]"
                  >
                    Skip
                  </button>
                )}
              </div>
            </div>
          )}

          {bicepsClash && (
            <p className="static-meta border-l-2 border-deload/65 pl-3 text-xs text-deload">
              {bicepsClash}
            </p>
          )}

          {coachPlan &&
            (coachPlan.mode === 'bridge' || coachPlan.mode === 'ready_to_advance') && (
              <div
                className={`flex items-center justify-between gap-2 border-l-2 py-0.5 pl-3 ${
                  coachPlan.mode === 'bridge' ? 'border-deload/55' : 'border-sa/55'
                }`}
              >
                <p className="static-meta min-w-0 truncate text-xs text-ink-muted">
                  <span
                    aria-hidden="true"
                    className={`mr-1.5 inline-block h-1.5 w-1.5 rounded-full align-middle ${
                      coachPlan.mode === 'bridge' ? 'bg-deload' : 'bg-sa'
                    }`}
                  />
                  <span
                    className={`font-semibold ${
                      coachPlan.mode === 'bridge' ? 'text-deload' : 'text-sa'
                    }`}
                  >
                    Coach:
                  </span>{' '}
                  {coachPlan.headline}
                </p>
                {coachPlan.mode === 'ready_to_advance' && (
                  <button
                    type="button"
                    onClick={() => {
                      tickHaptic(12);
                      onAdvanceMicroStep(coachPlan.skillId, coachPlan.currentRung);
                    }}
                    className="tap-control inline-flex min-h-[44px] shrink-0 items-center gap-1 rounded-xl px-3 text-xs font-bold text-sa"
                  >
                    <span>Step Up</span>
                    <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                )}
              </div>
            )}

          {/* Slim 1-Line Prime Row (collapsed default) */}
          {warmupItems.length > 0 && (
            <div className="border-y border-white/[0.06]">
              <button
                type="button"
                onClick={() => {
                  tickHaptic(12);
                  setWarmupOpen((v) => !v);
                }}
                aria-expanded={warmupOpen}
                className="flex min-h-[44px] w-full items-center justify-between px-0.5 text-left transition active:opacity-75"
              >
                <span className="flex items-center gap-2 text-xs font-semibold text-ink-muted">
                  <span>Prime</span>
                  <span className="font-mono tabular-nums text-ink-dim">
                    {warmupDone}/{warmupItems.length}
                  </span>
                </span>
                {warmupOpen ? (
                  <ChevronUp className="h-4 w-4 text-ink-dim" aria-hidden="true" />
                ) : (
                  <ChevronDown className="h-4 w-4 text-ink-dim" aria-hidden="true" />
                )}
              </button>

              {warmupOpen && (
                <div className="divide-y divide-white/[0.05] pb-1">
                  {warmupItems.map((rx, idx) => {
                    const ex = getExerciseById(rx.exerciseId);
                    const done = isSetDone(rx.id, 0);
                    return (
                      <div
                        key={rx.id}
                        className="flex min-h-[48px] items-center justify-between gap-2 py-1"
                      >
                        <button
                          type="button"
                          onClick={() => onOpenExercise(rx.exerciseId, rx, 'deload')}
                          className="flex min-h-[44px] min-w-0 flex-1 items-center justify-between gap-2 rounded-lg pr-1 text-left transition active:bg-white/[0.04]"
                        >
                          <div className="min-w-0">
                            <p
                              className={`truncate text-sm font-medium ${
                                done ? 'text-ink-dim line-through' : 'text-ink'
                              }`}
                            >
                              {rx.name || ex?.name || rx.exerciseId}
                            </p>
                            <p className="text-xs text-ink-dim">
                              {rx.setsReps} · {compactTempo(rx.tempoOrHold)}
                            </p>
                          </div>
                          <ChevronRight className="h-4 w-4 shrink-0 text-ink-dim" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            tickHaptic(12);
                            onToggleSet(rx, 0);
                          }}
                          aria-label={`Mark ${rx.name} warm-up ${done ? 'incomplete' : 'done'}`}
                          aria-pressed={done}
                          className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border transition active:scale-[0.94] ${
                            done
                              ? 'border-done/50 bg-done/15 text-done'
                              : 'border-white/[0.10] bg-surface-raised text-ink-muted'
                          }`}
                        >
                          {done ? (
                            <Check className="h-4 w-4" strokeWidth={2.5} />
                          ) : (
                            <span className="font-mono text-xs">{idx + 1}</span>
                          )}
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* Special Rest / Football Match Day (clean, spacious, zero clutter) */}
          {isSpecialBannerDay ? (
            <div className="space-y-3 py-2">
              <p className="text-sm text-ink-muted">
                {dayPlan.slotType === 'football_match'
                  ? 'Match priority today. Protect fresh legs.'
                  : 'Full recovery day. Tendons rebuild while you rest.'}
              </p>

              {onTrainAnyway && (
                <div className="grid grid-cols-2 gap-2">
                  {(
                    [
                      { slot: 'football_a', label: 'Football A · 45m' },
                      { slot: 'football_b', label: 'Football B · 25m' },
                      { slot: 'sa_a', label: 'Holds & Press' },
                      { slot: 'ba_a', label: 'HSPU & Pull' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.slot}
                      type="button"
                      onClick={() => {
                        tickHaptic(12);
                        onTrainAnyway(opt.slot);
                      }}
                      className="tap-control flex items-center justify-center rounded-xl px-3 text-xs font-semibold text-ink hover:border-sa/40"
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
          ) : (
            /* ─── 5 MED Exercises with Single-Focus Spotlight ─── */
            <div className="space-y-2">
              {prescriptions.map((rx) => {
                const ex = getExerciseById(rx.exerciseId);
                const doneCount = countDone(rx);
                const isComplete = doneCount >= rx.sets;
                const isActive = rx.id === activeRxId;
                const hasSwap = Boolean(
                  exerciseOverrides?.[rx.id] ||
                    slotOverrides?.[`${dayPlan.slotType}_${rx.blockLabel}`]
                );

                const stepParts = rx.microStepLabel?.match(/^(Step \d+\/\d+)\s*·\s*(.+)$/);
                const activeBand = rx.skillId ? activeBandLevels[rx.skillId] : undefined;
                const showBandBtn = Boolean(
                  rx.skillId &&
                    onCycleBandLevel &&
                    (rx.exerciseId.includes('band') ||
                      (activeBand && activeBand !== 'none'))
                );

                const punchySpecs = `${rx.setsReps} · ${compactTempo(rx.tempoOrHold)} · ${compactRest(rx.restCue)}`;
                const plainEffort = rx.intensity ? formatPlainEffort(rx.intensity) : '';

                if (isActive) {
                  // ONLY THIS EXERCISE GLOWS
                  return (
                    <article
                      key={rx.id}
                      className="active-focus-glow rounded-2xl p-3.5 transition"
                    >
                      <button
                        type="button"
                        onClick={() => onOpenExercise(rx.exerciseId, rx, effectiveAccent)}
                        aria-label={`Open diagram and details for ${rx.name || ex?.name || rx.exerciseId}`}
                        className="flex min-h-[44px] w-full items-start justify-between gap-2 rounded-xl text-left transition active:opacity-80"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span className="shrink-0 font-mono text-xs font-bold text-sa">
                              {rx.blockLabel}
                            </span>
                            <h2 className="truncate text-sm font-bold text-ink">
                              {rx.name || ex?.name || rx.exerciseId}
                            </h2>
                            {hasSwap && (
                              <span className="shrink-0 text-xs font-medium text-ink-dim">
                                Swapped
                              </span>
                            )}
                          </div>
                          <p className="mt-1 font-mono text-xs text-ink-muted tabular-nums">
                            {punchySpecs}
                          </p>
                          {plainEffort && (
                            <p className="mt-0.5 text-xs text-ink-dim">
                              {plainEffort}
                            </p>
                          )}
                        </div>
                        <ChevronRight
                          className="mt-0.5 h-4.5 w-4.5 shrink-0 text-ink-muted"
                          strokeWidth={2.2}
                          aria-hidden="true"
                        />
                      </button>

                      {/* Punchy 1-line stop cutoff */}
                      <p className="static-meta mt-2 truncate text-xs text-ink-dim">
                        Stop: <span className="text-ink-muted">{cleanStopRule(rx.stopRule)}</span>
                      </p>

                      {/* Concise live micro-step readout (adjust inside exercise modal) */}
                      {rx.microStepLabel && (
                        <p className="static-meta mt-1 truncate text-xs text-ink-dim">
                          {stepParts ? (
                            <>
                              <span className="font-mono font-medium text-ink-muted tabular-nums">
                                {stepParts[1]}
                              </span>
                              <span className="mx-1.5" aria-hidden="true">
                                ·
                              </span>
                              <span>{stepParts[2]}</span>
                            </>
                          ) : (
                            <span>{rx.microStepLabel}</span>
                          )}
                        </p>
                      )}

                      {/* Inline band toggle (only if applicable) */}
                      {showBandBtn && rx.skillId && onCycleBandLevel && (
                        <div className="mt-2.5 flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              tickHaptic(12);
                              onCycleBandLevel(rx.skillId!);
                            }}
                            aria-label={`Change band level, currently ${BAND_LABEL[activeBand ?? 'medium']}`}
                            className="tap-control inline-flex items-center gap-1.5 rounded-xl px-3 text-xs font-semibold text-ink"
                          >
                            <RefreshCw
                              className="h-3.5 w-3.5 shrink-0 text-ink-muted"
                              strokeWidth={2}
                              aria-hidden="true"
                            />
                            <span>Band: {BAND_LABEL[activeBand ?? 'medium']}</span>
                          </button>
                        </div>
                      )}

                      {/* Thumb-friendly ≥44×44px set bubbles */}
                      <div className="mt-3 flex flex-wrap gap-2">
                        {Array.from({ length: rx.sets }, (_, setIdx) => {
                          const done = isSetDone(rx.id, setIdx);
                          const isNext = !done && setIdx === doneCount;
                          return (
                            <button
                              key={setIdx}
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleToggleMainSet(rx, setIdx);
                              }}
                              aria-label={`${rx.blockLabel} set ${setIdx + 1} ${done ? 'done' : 'mark complete'}`}
                              aria-pressed={done}
                              className={`flex h-11 w-11 items-center justify-center rounded-xl border font-mono text-xs font-bold tabular-nums transition active:scale-[0.92] ${
                                done
                                  ? 'border-done/55 bg-done/16 text-done'
                                  : isNext
                                    ? 'border-sa/65 bg-sa/16 text-ink'
                                    : 'border-white/[0.10] bg-surface-raised text-ink-muted hover:text-ink'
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
                      </div>
                    </article>
                  );
                }

                // INACTIVE / COMPLETED: Flat matte row (zero glow, clear dual actions)
                return (
                  <div
                    key={rx.id}
                    className={`flex min-h-[56px] items-stretch overflow-hidden rounded-xl border border-white/[0.06] bg-surface/70 transition ${
                      isComplete ? 'opacity-60' : ''
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        tickHaptic(12);
                        setSpotlightRxId(rx.id);
                      }}
                      aria-label={`Focus ${rx.blockLabel} ${rx.name || ex?.name || rx.exerciseId}`}
                      className="flex min-h-[56px] min-w-0 flex-1 items-center gap-2 px-3 py-2 text-left transition active:bg-surface-raised"
                    >
                      <span className="w-6 shrink-0 font-mono text-xs font-semibold text-ink-dim">
                        {isComplete ? (
                          <Check className="inline h-3.5 w-3.5 text-done" strokeWidth={2.6} />
                        ) : (
                          rx.blockLabel
                        )}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span
                            className={`truncate text-sm font-medium ${
                              isComplete ? 'text-ink-dim line-through' : 'text-ink'
                            }`}
                          >
                            {rx.name || ex?.name || rx.exerciseId}
                          </span>
                          {hasSwap && (
                            <span className="shrink-0 text-xs font-medium text-ink-dim">
                              Swapped
                            </span>
                          )}
                        </div>
                        <p className="mt-0.5 truncate font-mono text-xs text-ink-dim tabular-nums">
                          {rx.setsReps}
                        </p>
                      </div>
                      <span className="shrink-0 font-mono text-xs font-semibold text-ink-muted tabular-nums">
                        {doneCount}/{rx.sets}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onOpenExercise(rx.exerciseId, rx, effectiveAccent)}
                      aria-label={`Open diagram for ${rx.name || ex?.name || rx.exerciseId}`}
                      className="flex w-11 shrink-0 items-center justify-center border-l border-white/[0.06] text-ink-muted transition hover:bg-white/[0.05] hover:text-ink active:bg-surface-raised"
                    >
                      <ChevronRight className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          {/* Slim 1-Line Physio Row (collapsed default) */}
          {physioItems.length > 0 && (
            <div className="border-t border-white/[0.06]">
              <button
                type="button"
                onClick={() => {
                  tickHaptic(12);
                  setPhysioOpen((v) => !v);
                }}
                aria-expanded={physioOpen}
                className="flex min-h-[44px] w-full items-center justify-between px-0.5 text-left transition active:opacity-75"
              >
                <span className="flex items-center gap-2 text-xs font-semibold text-ink-muted">
                  <span>Physio</span>
                  <span className="font-mono tabular-nums text-ink-dim">
                    {physioDone}/{physioItems.length}
                  </span>
                </span>
                {physioOpen ? (
                  <ChevronUp className="h-4 w-4 text-ink-dim" aria-hidden="true" />
                ) : (
                  <ChevronDown className="h-4 w-4 text-ink-dim" aria-hidden="true" />
                )}
              </button>

              {physioOpen && (
                <div className="divide-y divide-white/[0.05] pb-1">
                  {physioItems.map((rx, idx) => {
                    const ex = getExerciseById(rx.exerciseId);
                    const done = Boolean(physioChecks[rx.id]);
                    return (
                      <div
                        key={rx.id}
                        className="flex min-h-[48px] items-center justify-between gap-2 py-1"
                      >
                        <button
                          type="button"
                          onClick={() => onOpenExercise(rx.exerciseId, rx, 'gtg')}
                          className="flex min-h-[44px] min-w-0 flex-1 items-center justify-between gap-2 rounded-lg pr-1 text-left transition active:bg-white/[0.04]"
                        >
                          <div className="min-w-0">
                            <p
                              className={`truncate text-sm font-medium ${
                                done ? 'text-ink-dim line-through' : 'text-ink'
                              }`}
                            >
                              {rx.name || ex?.name || rx.exerciseId}
                            </p>
                            <p className="text-xs text-ink-dim">{rx.setsReps}</p>
                          </div>
                          <ChevronRight className="h-4 w-4 shrink-0 text-ink-dim" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            tickHaptic(12);
                            onTogglePhysio(rx.id);
                          }}
                          aria-label={`Mark ${rx.name} physio ${done ? 'incomplete' : 'done'}`}
                          aria-pressed={done}
                          className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border transition active:scale-[0.94] ${
                            done
                              ? 'border-done/50 bg-done/15 text-done'
                              : 'border-white/[0.10] bg-surface-raised text-ink-muted'
                          }`}
                        >
                          {done ? (
                            <Check className="h-4 w-4" strokeWidth={2.5} />
                          ) : (
                            <span className="font-mono text-xs">{idx + 1}</span>
                          )}
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* Quiet 1-Line Check-In Footer (no card box) */}
          <div className="border-t border-white/[0.06] pt-3">
            <p className="static-meta mb-2 px-0.5 text-xs font-medium text-ink-dim">
              How did it feel?
            </p>
            <div className="grid grid-cols-4 gap-1.5">
              {(
                [
                  { id: 'easy', label: 'Easy' },
                  { id: 'dialed', label: 'Dialed' },
                  { id: 'form_broke', label: 'Broke' },
                  { id: 'tight', label: 'Tight' },
                ] as const
              ).map((btn) => {
                const selected = activeChoice === btn.id;
                return (
                  <button
                    key={btn.id}
                    type="button"
                    onClick={() => handlePickCheckIn(btn.id)}
                    aria-pressed={selected}
                    className={`flex min-h-[44px] items-center justify-center rounded-xl border text-xs font-semibold transition active:scale-[0.96] ${
                      selected
                        ? 'border-sa/50 bg-sa/12 text-ink'
                        : 'border-white/[0.10] bg-surface-raised/60 text-ink-muted hover:text-ink'
                    }`}
                  >
                    {btn.label}
                  </button>
                );
              })}
            </div>

            {activeChoice && checkInSuggestion && (
              <div className="mt-2.5 flex items-center justify-between gap-2 px-0.5 text-xs text-ink-muted">
                <span className="static-meta min-w-0 truncate">
                  {activeChoice === 'easy'
                    ? 'Clean reps — bump next step?'
                    : activeChoice === 'dialed'
                      ? 'Wave stays on track.'
                      : activeChoice === 'stuck_limiter'
                        ? `Limiter flagged · ${checkInSuggestion.title}`
                        : checkInSuggestion.title}
                </span>
                {activeChoice === 'easy' && (
                  <button
                    type="button"
                    onClick={() => onAdvanceMicroStep(primaryGoal, activeRungForPrimary)}
                    className="inline-flex min-h-[44px] shrink-0 items-center gap-1 rounded-xl border border-done/40 bg-done/12 px-3 text-xs font-bold text-done transition active:scale-[0.96]"
                  >
                    <span>Level Up</span>
                    <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                )}
                {activeChoice === 'form_broke' && (
                  <button
                    type="button"
                    onClick={onStepDownMicroStep}
                    className="inline-flex min-h-[44px] shrink-0 items-center gap-1 rounded-xl border border-sa/40 bg-sa/12 px-3 text-xs font-bold text-sa transition active:scale-[0.96]"
                  >
                    <span>Step Down</span>
                    <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                )}
                {activeChoice === 'tight' && (
                  <button
                    type="button"
                    onClick={() => onApplyIntensityMode('cervical_safe')}
                    className="inline-flex min-h-[44px] shrink-0 items-center gap-1 rounded-xl border border-gtg/40 bg-gtg/12 px-3 text-xs font-bold text-gtg transition active:scale-[0.96]"
                  >
                    <span>C-Safe</span>
                    <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                )}
                {(activeChoice === 'dialed' || activeChoice === 'stuck_limiter') && (
                  <button
                    type="button"
                    onClick={() => onOpenSkillMap(primaryGoal)}
                    className="tap-control inline-flex shrink-0 items-center gap-1 rounded-xl px-3 text-xs font-semibold text-sa"
                  >
                    <span>Skills</span>
                    <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ────────────────── GTG MODE (Distraction-Free Daily Practice) ────────────────── */}
      {mode === 'gtg' && (
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2 px-0.5 pt-1">
            <div className="static-meta min-w-0">
              <h1 className="text-base font-bold tracking-tight text-ink">
                Daily Practice
              </h1>
              <p className="text-xs text-ink-dim">
                {gtgDayMeta.short} · ≤60% · stop fresh · 45–60m apart
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              {gtgDayMeta.tapered && (
                <button
                  type="button"
                  onClick={() => {
                    tickHaptic(12);
                    onToggleGtgOverrideFull();
                  }}
                  className="inline-flex min-h-[44px] items-center rounded-xl border border-white/[0.08] bg-surface px-3 text-xs font-semibold text-ink-muted transition hover:border-white/[0.16] hover:text-ink active:scale-[0.96]"
                >
                  {gtgOverrideFull ? 'Taper' : 'Full'}
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  tickHaptic(12);
                  onOpenEditGtg();
                }}
                aria-label="Edit daily practice skills"
                className="tap-control inline-flex items-center gap-1.5 rounded-xl px-3 text-xs font-semibold text-ink"
              >
                <Settings2 className="h-3.5 w-3.5 text-ink-muted" aria-hidden="true" />
                <span>Edit</span>
              </button>
            </div>
          </div>

          <div className="divide-y divide-white/[0.06] border-y border-white/[0.06]">
            {enabledGtgItems.map((item) => {
              const isIncluded = gtgIncludeItemIds.includes(item.id);
              const eff = getSmartGtgRotation(
                item,
                dayPlan.slotType,
                weekPlan.isDeload,
                gtgOverrideFull,
                isIncluded
              );
              const doneSets = gtgLogs.filter((l) => l.itemId === item.id).length;
              const dose = item.isIsometric
                ? `${item.targetHoldSec ?? 5}s hold`
                : `${item.targetReps ?? 1} rep${(item.targetReps ?? 1) > 1 ? 's' : ''}`;

              if (eff.paused) {
                return (
                  <div
                    key={item.id}
                    className="flex min-h-[56px] items-center justify-between gap-2 py-2.5 opacity-75"
                  >
                    <button
                      type="button"
                      onClick={() => onOpenExercise(item.exerciseId, null, 'sa')}
                      className="min-w-0 flex-1 text-left transition active:opacity-80"
                    >
                      <h2 className="text-sm font-semibold leading-snug text-ink-muted">
                        {item.label}
                      </h2>
                      <p className="mt-0.5 text-xs leading-snug text-ink-dim">
                        {eff.reason}
                      </p>
                    </button>
                    {onToggleGtgIncludeItem && (
                      <button
                        type="button"
                        onClick={() => {
                          tickHaptic(12);
                          onToggleGtgIncludeItem(item.id);
                        }}
                        className="tap-control inline-flex min-h-[44px] shrink-0 items-center rounded-xl px-3 text-xs font-semibold text-ink-muted hover:text-ink"
                      >
                        Include Anyway
                      </button>
                    )}
                  </div>
                );
              }

              return (
                <div key={item.id} className="py-3.5">
                  <button
                    type="button"
                    onClick={() => onOpenExercise(item.exerciseId, null, 'sa')}
                    aria-label={`Open diagram and cues for ${item.label}`}
                    className="flex min-h-[44px] w-full items-center justify-between gap-2 rounded-xl text-left transition active:opacity-80"
                  >
                    <div className="min-w-0 flex-1">
                      <h2 className="truncate text-sm font-bold text-ink">{item.label}</h2>
                      <p className="mt-0.5 font-mono text-xs text-ink-dim tabular-nums">
                        {eff.effectiveSets} × {dose} · Fresh
                      </p>
                    </div>
                    <ChevronRight
                      className="h-4 w-4 shrink-0 text-ink-muted"
                      strokeWidth={2}
                      aria-hidden="true"
                    />
                  </button>

                  {isIncluded && onToggleGtgIncludeItem && (
                    <div className="mt-1 flex items-center justify-between gap-2">
                      <span className="static-meta text-xs text-deload">
                        48h guard overridden — keep crisp
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          tickHaptic(12);
                          onToggleGtgIncludeItem(item.id);
                        }}
                        className="min-h-[44px] shrink-0 rounded-lg px-2 text-xs font-semibold text-ink-muted hover:text-ink"
                      >
                        Pause
                      </button>
                    </div>
                  )}

                  <div className="mt-2.5 flex flex-wrap gap-2">
                    {Array.from({ length: eff.effectiveSets }, (_, setIdx) => {
                      const done = setIdx < doneSets;
                      const isNext = !done && setIdx === doneSets;
                      return (
                        <button
                          key={setIdx}
                          type="button"
                          onClick={() => {
                            tickHaptic(12);
                            onToggleGtgMicroSet(item, setIdx);
                          }}
                          aria-label={`${item.label} practice set ${setIdx + 1}`}
                          aria-pressed={done}
                          className={`flex h-11 w-11 items-center justify-center rounded-xl border font-mono text-xs font-bold tabular-nums transition active:scale-[0.92] ${
                            done
                              ? 'border-done/55 bg-done/16 text-done'
                              : isNext
                                ? 'border-sa/55 bg-sa/12 text-ink'
                                : 'border-white/[0.10] bg-surface-raised text-ink-muted'
                          }`}
                        >
                          {done ? (
                            <Check className="h-4 w-4" strokeWidth={2.5} />
                          ) : (
                            setIdx + 1
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

export default TodayView;
