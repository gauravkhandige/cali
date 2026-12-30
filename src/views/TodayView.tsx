import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Minus,
  Plus,
  RotateCcw,
  Settings2,
} from 'lucide-react';
import type { DiagramAccent } from '../components/ExerciseDiagram';
import { getExerciseById } from '../data/exerciseDb';
import { SKILL_LADDERS } from '../data/skillLadders';
import { getEffectiveGtgTarget } from '../engine/analytics';
import { getCoachCheckInSuggestion } from '../engine/bottleneckEngine';
import { detectBicepsTendonClash } from '../engine/sessionCoach';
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

function shortTag(text: string, maxLen = 48): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= maxLen) return clean;
  const cut = clean.slice(0, maxLen).replace(/[.,;:\s—–-]+[^.,;:\s—–-]*$/, '');
  return `${cut || clean.slice(0, maxLen)}…`;
}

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
type CheckInChoice = 'easy' | 'dialed' | 'form_broke' | 'tight';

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
  physioChecks = {},
  exerciseOverrides,
  slotOverrides,
  tempDayOverrideActive = false,
  gtgItems,
  gtgLogs,
  gtgOverrideFull,
  onSelectDay,
  onOpenSwapper,
  onOpenSkipSheet,
  onUndoSkip,
  onRepeatWeek,
  onDismissRepeatWeekPrompt,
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
  const [mode, setMode] = useState<TodayMode>('gym');
  const [warmupOpen, setWarmupOpen] = useState(false);
  const [physioOpen, setPhysioOpen] = useState(false);
  const [spotlightRxId, setSpotlightRxId] = useState<string | null>(null);
  const [easyPicked, setEasyPicked] = useState(false);

  // Reset manual spotlight when changing days so focus lands on the first incomplete exercise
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
          getEffectiveGtgTarget(item, weekPlan.isDeload, dayPlan.slotType, gtgOverrideFull)
            .effectiveSets,
        0
      ),
    [enabledGtgItems, weekPlan.isDeload, dayPlan.slotType, gtgOverrideFull]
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
                  isSelected || isToday ? 'font-bold text-ink' : 'font-medium'
                }`}
              >
                {DAY_NAMES_SHORT[idx].slice(0, 2)}
              </span>
              <span className="flex items-center gap-0.5">
                <span
                  aria-hidden="true"
                  className={`h-1.5 w-1.5 rounded-full ${SLOT_DOT_CLASS[slot]}`}
                />
                {isToday && (
                  <span
                    aria-label="Today"
                    className="h-1 w-1 rounded-full bg-sa"
                  />
                )}
              </span>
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
          className={`flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg text-xs font-bold transition active:scale-[0.98] ${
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
          className={`flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg text-xs font-bold transition active:scale-[0.98] ${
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
              <h1 className="truncate text-base font-bold tracking-tight text-ink">
                {sessionTitle}
              </h1>
              {activeReadiness !== 'fresh' && (
                <p className="text-xs font-medium text-deload">
                  {activeReadiness === 'tired'
                    ? 'Adjusted: −1 set today'
                    : activeReadiness === 'tendons_tender'
                      ? 'Adjusted: lighter holds today'
                      : 'Adjusted: C-Safe today'}
                </p>
              )}
            </div>

            <div className="flex shrink-0 items-center gap-1">
              {!isSpecialBannerDay && !skippedRecord && onOpenSkipSheet && (
                <button
                  type="button"
                  onClick={() => {
                    tickHaptic(12);
                    onOpenSkipSheet();
                  }}
                  className="min-h-[40px] rounded-lg px-2.5 text-xs font-semibold text-ink-dim transition hover:bg-surface hover:text-ink active:scale-[0.96]"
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
                className="flex min-h-[40px] items-center gap-1 rounded-lg px-2.5 text-xs font-semibold text-ink-muted transition hover:bg-surface hover:text-ink active:scale-[0.96]"
              >
                <ArrowLeftRight className="h-3.5 w-3.5" strokeWidth={2} />
                <span>Swap</span>
              </button>
            </div>
          </div>

          {/* Minimal Actionable Alerts (only shown when triggered) */}
          {tempDayOverrideActive && onClearTempDayOverride && (
            <div className="flex items-center justify-between gap-2 border-y border-white/[0.06] py-2 text-xs text-ink-muted">
              <span>Today-only override active</span>
              <button
                type="button"
                onClick={() => {
                  tickHaptic(12);
                  onClearTempDayOverride();
                }}
                className="font-semibold text-sa"
              >
                Reset
              </button>
            </div>
          )}

          {skippedRecord && (
            <div className="matte-panel flex items-center justify-between gap-2 rounded-2xl px-3.5 py-2.5">
              <div className="min-w-0">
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
                  className="flex min-h-[40px] shrink-0 items-center gap-1 rounded-lg bg-surface-raised px-2.5 text-xs font-bold text-sa active:scale-[0.96]"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>Undo</span>
                </button>
              )}
            </div>
          )}

          {weekSkippedCount >= 2 && !repeatWeekPromptDismissed && onRepeatWeek && (
            <div className="matte-panel flex items-center justify-between gap-2 rounded-2xl px-3.5 py-2.5">
              <p className="min-w-0 text-xs text-ink-muted">
                <span className="font-semibold text-deload">{weekSkippedCount} skipped</span> · Repeat W{weekPlan.weekNumber}?
              </p>
              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    tickHaptic(12);
                    onRepeatWeek();
                  }}
                  className="min-h-[36px] rounded-lg border border-deload/40 px-2.5 text-xs font-bold text-deload"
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
                    className="min-h-[36px] rounded-lg px-2 text-xs text-ink-dim"
                  >
                    Skip
                  </button>
                )}
              </div>
            </div>
          )}

          {bicepsClash && (
            <p className="px-0.5 text-xs text-deload">{bicepsClash}</p>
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
                  <ChevronUp className="h-4 w-4 text-ink-dim" />
                ) : (
                  <ChevronDown className="h-4 w-4 text-ink-dim" />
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
                          className="min-w-0 flex-1 text-left"
                        >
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
                              : 'border-white/[0.08] bg-surface text-ink-dim'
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
                      className="matte-panel flex min-h-[44px] items-center justify-center rounded-xl px-3 text-xs font-semibold text-ink transition hover:border-sa/40 active:scale-[0.97]"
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
                  exerciseOverrides?.[rx.id] || slotOverrides?.[rx.id]
                );

                const ladder = rx.skillId ? SKILL_LADDERS[rx.skillId] : undefined;
                const rungObj =
                  ladder && rx.rung !== undefined
                    ? ladder.rungs.find((r) => r.rung === rx.rung)
                    : undefined;
                const totalMicroSteps = rungObj?.microSteps?.length ?? 0;
                const activeBand = rx.skillId ? activeBandLevels[rx.skillId] : undefined;
                const showBandBtn = Boolean(
                  rx.skillId &&
                    onCycleBandLevel &&
                    (rx.exerciseId.includes('band') ||
                      (activeBand && activeBand !== 'none'))
                );

                const punchySpecs = `${rx.setsReps} · ${compactTempo(rx.tempoOrHold)} · ${compactRest(rx.restCue)}`;

                if (isActive) {
                  // ONLY THIS EXERCISE GLOWS
                  return (
                    <article
                      key={rx.id}
                      className="active-focus-glow rounded-2xl p-3.5 transition"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => onOpenExercise(rx.exerciseId, rx, effectiveAccent)}
                          className="min-w-0 flex-1 text-left"
                        >
                          <div className="flex items-center gap-2">
                            <span className="shrink-0 font-mono text-xs font-bold text-sa">
                              {rx.blockLabel}
                            </span>
                            <h2 className="truncate text-sm font-bold text-ink">
                              {rx.name || ex?.name || rx.exerciseId}
                            </h2>
                            {hasSwap && (
                              <span className="shrink-0 text-xs font-medium text-sa">•</span>
                            )}
                          </div>
                          <p className="mt-1 font-mono text-xs text-ink-muted tabular-nums">
                            {punchySpecs}
                          </p>
                        </button>
                        <button
                          type="button"
                          onClick={() => onOpenExercise(rx.exerciseId, rx, effectiveAccent)}
                          aria-label={`Open diagram and details for ${rx.name}`}
                          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-ink-muted transition hover:bg-white/[0.06] hover:text-ink active:scale-[0.94]"
                        >
                          <ChevronRight className="h-4.5 w-4.5" strokeWidth={2.2} />
                        </button>
                      </div>

                      {/* Punchy 1-line stop cutoff */}
                      <p className="mt-2 truncate text-xs text-ink-dim">
                        Stop: <span className="text-ink-muted">{cleanStopRule(rx.stopRule)}</span>
                      </p>

                      {/* Inline step / band dial (only if applicable) */}
                      {(totalMicroSteps > 0 || showBandBtn) && (
                        <div className="mt-2.5 flex flex-wrap items-center gap-2">
                          {totalMicroSteps > 0 && rx.skillId && rx.rung !== undefined && (
                            <div className="inline-flex items-center gap-1 rounded-xl bg-canvas px-1 py-0.5 ring-1 ring-white/[0.06]">
                              {onStepDownMicroStepForSkill && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    tickHaptic(12);
                                    onStepDownMicroStepForSkill(rx.skillId!, rx.rung!);
                                  }}
                                  aria-label="Step down difficulty"
                                  className="flex h-9 w-9 items-center justify-center rounded-lg text-ink-muted hover:text-ink active:scale-[0.94]"
                                >
                                  <Minus className="h-3.5 w-3.5" />
                                </button>
                              )}
                              <span className="max-w-[165px] truncate px-1.5 font-mono text-xs font-semibold text-ink tabular-nums">
                                {rx.microStepLabel ? shortTag(rx.microStepLabel, 30) : `Step 1/${totalMicroSteps}`}
                              </span>
                              <button
                                type="button"
                                onClick={() => {
                                  tickHaptic(12);
                                  onAdvanceMicroStep(rx.skillId!, rx.rung!);
                                }}
                                aria-label="Step up difficulty"
                                className="flex h-9 w-9 items-center justify-center rounded-lg text-sa hover:bg-sa/10 active:scale-[0.94]"
                              >
                                <Plus className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          )}

                          {showBandBtn && rx.skillId && onCycleBandLevel && (
                            <button
                              type="button"
                              onClick={() => {
                                tickHaptic(12);
                                onCycleBandLevel(rx.skillId!);
                              }}
                              className="min-h-[38px] rounded-xl bg-canvas px-3 text-xs font-semibold text-ink ring-1 ring-white/[0.06] active:scale-[0.96]"
                            >
                              Band: {BAND_LABEL[activeBand ?? 'medium']}
                            </button>
                          )}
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
                                    : 'border-white/[0.1] bg-canvas text-ink-muted hover:text-ink'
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

                // INACTIVE / COMPLETED: Flat matte hairline row (zero glow!)
                return (
                  <div
                    key={rx.id}
                    className={`flex min-h-[54px] items-center justify-between gap-2 rounded-xl border border-transparent px-2.5 py-2 transition ${
                      isComplete ? 'opacity-55' : 'border-b-white/[0.06] bg-surface/60'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        tickHaptic(12);
                        setSpotlightRxId(rx.id);
                      }}
                      className="min-w-0 flex-1 text-left"
                    >
                      <div className="flex items-center gap-2">
                        <span className="shrink-0 font-mono text-xs font-semibold text-ink-dim">
                          {isComplete ? (
                            <Check className="inline h-3.5 w-3.5 text-done" strokeWidth={2.6} />
                          ) : (
                            rx.blockLabel
                          )}
                        </span>
                        <span
                          className={`truncate text-sm font-medium ${
                            isComplete ? 'text-ink-dim line-through' : 'text-ink'
                          }`}
                        >
                          {rx.name || ex?.name || rx.exerciseId}
                        </span>
                      </div>
                      <p className="mt-0.5 truncate pl-6 font-mono text-xs text-ink-dim tabular-nums">
                        {rx.setsReps} · {doneCount}/{rx.sets}
                      </p>
                    </button>
                    <button
                      type="button"
                      onClick={() => onOpenExercise(rx.exerciseId, rx, effectiveAccent)}
                      aria-label={`Open diagram for ${rx.name}`}
                      className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-ink-dim transition hover:text-ink active:scale-[0.94]"
                    >
                      <ChevronRight className="h-4 w-4" strokeWidth={2} />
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
                  <ChevronUp className="h-4 w-4 text-ink-dim" />
                ) : (
                  <ChevronDown className="h-4 w-4 text-ink-dim" />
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
                          className="min-w-0 flex-1 text-left"
                        >
                          <p
                            className={`truncate text-sm font-medium ${
                              done ? 'text-ink-dim line-through' : 'text-ink'
                            }`}
                          >
                            {rx.name || ex?.name || rx.exerciseId}
                          </p>
                          <p className="text-xs text-ink-dim">{rx.setsReps}</p>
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
                              : 'border-white/[0.08] bg-surface text-ink-dim'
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
                        : 'border-white/[0.06] bg-surface/50 text-ink-dim hover:text-ink-muted'
                    }`}
                  >
                    {btn.label}
                  </button>
                );
              })}
            </div>

            {activeChoice && checkInSuggestion && (
              <div className="mt-2.5 flex items-center justify-between gap-2 px-0.5 text-xs text-ink-muted">
                <span className="min-w-0 truncate">
                  {activeChoice === 'easy'
                    ? 'Clean reps — bump next step?'
                    : activeChoice === 'dialed'
                      ? 'Wave stays on track.'
                      : checkInSuggestion.title}
                </span>
                {activeChoice === 'easy' && (
                  <button
                    type="button"
                    onClick={() => onAdvanceMicroStep(primaryGoal, activeRungForPrimary)}
                    className="shrink-0 font-bold text-done"
                  >
                    Level Up
                  </button>
                )}
                {activeChoice === 'form_broke' && (
                  <button
                    type="button"
                    onClick={onStepDownMicroStep}
                    className="shrink-0 font-bold text-sa"
                  >
                    Step Down
                  </button>
                )}
                {activeChoice === 'tight' && (
                  <button
                    type="button"
                    onClick={() => onApplyIntensityMode('cervical_safe')}
                    className="shrink-0 font-bold text-gtg"
                  >
                    C-Safe
                  </button>
                )}
                {activeChoice === 'dialed' && (
                  <button
                    type="button"
                    onClick={() => onOpenSkillMap(primaryGoal)}
                    className="shrink-0 font-semibold text-sa"
                  >
                    Skills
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
            <div>
              <h1 className="text-base font-bold tracking-tight text-ink">
                Daily Practice
              </h1>
              <p className="text-xs text-ink-dim">
                {gtgDayMeta.short} · 50–60% · stop fresh · 45–60m apart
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
                  className="min-h-[40px] rounded-lg border border-white/[0.08] px-2.5 text-xs font-semibold text-ink-muted"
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
                className="flex min-h-[40px] items-center gap-1 rounded-lg border border-white/[0.08] bg-surface px-2.5 text-xs font-semibold text-ink active:scale-[0.96]"
              >
                <Settings2 className="h-3.5 w-3.5" />
                <span>Edit</span>
              </button>
            </div>
          </div>

          <div className="divide-y divide-white/[0.06] border-y border-white/[0.06]">
            {enabledGtgItems.map((item) => {
              const eff = getEffectiveGtgTarget(
                item,
                weekPlan.isDeload,
                dayPlan.slotType,
                gtgOverrideFull
              );
              const doneSets = gtgLogs.filter((l) => l.itemId === item.id).length;
              const dose = item.isIsometric
                ? `${item.targetHoldSec ?? 5}s hold`
                : `${item.targetReps ?? 1} rep${(item.targetReps ?? 1) > 1 ? 's' : ''}`;

              return (
                <div key={item.id} className="py-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => onOpenExercise(item.exerciseId, null, 'sa')}
                      className="min-w-0 flex-1 text-left"
                    >
                      <h2 className="truncate text-sm font-bold text-ink">{item.label}</h2>
                      <p className="mt-0.5 font-mono text-xs text-ink-dim tabular-nums">
                        {eff.effectiveSets} × {dose} · Fresh
                      </p>
                    </button>
                    <button
                      type="button"
                      onClick={() => onOpenExercise(item.exerciseId, null, 'sa')}
                      aria-label={`Open diagram for ${item.label}`}
                      className="flex h-10 w-10 items-center justify-center rounded-xl text-ink-dim hover:text-ink"
                    >
                      <ChevronRight className="h-4 w-4" />
                    </button>
                  </div>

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
                                : 'border-white/[0.08] bg-surface text-ink-muted'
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
