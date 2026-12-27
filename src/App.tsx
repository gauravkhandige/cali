import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { RefreshCw, Undo2, X } from 'lucide-react';
import { BottomNav } from './components/BottomNav';
import { DaySwapperSheet } from './components/DaySwapperSheet';
import type { DiagramAccent } from './components/ExerciseDiagram';
import {
  ExerciseModal,
  type ExerciseLadderInfo,
  type ExerciseLateralSwap,
  type ExerciseSetLogInfo,
} from './components/ExerciseModal';
import { HeaderBar } from './components/HeaderBar';
import { DEFAULT_DAY_SCHEDULE, FOOTBALL_TEMPLATES } from './data/defaults';
import { EXERCISE_DB, EXERCISE_LIST } from './data/exerciseDb';
import { SKILL_LADDERS, SKILL_LADDER_ORDER } from './data/skillLadders';
import {
  analyzeWeeklySchedule,
  applyCuratedTrack,
  formatWorkoutSummaryText,
  getEffectiveGtgTarget,
  getExerciseBestLabel,
  getLateralSwaps,
  getNextCycleRecommendation,
  graduateSkill,
} from './engine/analytics';
import { evaluateReadiness } from './engine/prilepin';
import { compileProgram, getEffectiveDaySlot } from './engine/programCompiler';
import type {
  AthleteBenchmarks,
  BandLevel,
  CuratedTrack,
  DayIndex,
  DaySlotType,
  EquipmentTag,
  ExercisePrescription,
  FootballTemplate,
  GoalRole,
  GtGSkillItem,
  IntensityMode,
  PersistedState,
  PrimaryGoalId,
  ScheduleWarning,
  SessionFeedback,
  SessionFeel,
  SetLogEntry,
  SkillEvaluation,
  SkillId,
  SkillPrEntry,
  TabId,
} from './types/training';
import { DAY_NAMES_SHORT, getLocalDateKey, getLocalDayIndex } from './utils/dateUtils';
import { tickHaptic } from './utils/haptics';
import {
  exportStateJson,
  importStateJson,
  loadState,
  resetState,
  saveState,
} from './utils/storage';
import { WorkoutView } from './views/WorkoutView';

// Lazy-load secondary tabs & Library browser for faster Android cold start
const GtGHubView = lazy(() => import('./views/GtGHubView'));
const ProgramView = lazy(() => import('./views/ProgramView'));
const EvaluateView = lazy(() => import('./views/EvaluateView'));
const ExerciseLibrarySheet = lazy(() => import('./components/ExerciseLibrarySheet'));

const ALL_DAY_INDICES: DayIndex[] = [0, 1, 2, 3, 4, 5, 6];
const INTENSITY_CYCLE: IntensityMode[] = ['full', 'moderate', 'cervical_safe'];

const INTENSITY_TOAST: Record<IntensityMode, string> = {
  full: 'Intensity: 100% Full Send',
  moderate: 'Intensity: 85% Moderate',
  cervical_safe: 'Intensity: Cervical-Safe',
};

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

interface ModalTarget {
  exerciseId: string;
  prescriptionId: string | null;
  accent?: DiagramAccent;
  footballTemplateId?: string;
}

interface ToastState {
  message: string;
  onUndo?: () => void;
}

function getDateKeyForWeekday(
  targetDayIndex: DayIndex,
  todayIndex: DayIndex,
  todayDateKey: string
): string {
  const parts = todayDateKey.split('-').map(Number);
  const base =
    parts.length === 3
      ? new Date(parts[0], parts[1] - 1, parts[2], 12, 0, 0, 0)
      : new Date();
  const offset = targetDayIndex - todayIndex;
  const shifted = new Date(base.getFullYear(), base.getMonth(), base.getDate() + offset);
  return getLocalDateKey(shifted);
}

function computeActiveTrainingWeek(programStartDate: string, todayDateKey: string): number {
  const s = programStartDate.split('-').map(Number);
  const t = todayDateKey.split('-').map(Number);
  if (s.length !== 3 || t.length !== 3) return 1;
  const start = new Date(s[0], s[1] - 1, s[2], 12, 0, 0, 0).getTime();
  const today = new Date(t[0], t[1] - 1, t[2], 12, 0, 0, 0).getTime();
  const diffDays = Math.floor((today - start) / 86_400_000);
  if (!Number.isFinite(diffDays) || diffDays < 0) return 1;
  return Math.min(24, Math.floor(diffDays / 7) + 1);
}

function ViewFallback() {
  return (
    <div className="space-y-3 py-2" aria-hidden="true">
      <div className="h-24 animate-pulse rounded-2xl border border-border-dim bg-surface" />
      <div className="h-40 animate-pulse rounded-2xl border border-border-dim bg-surface" />
      <div className="h-40 animate-pulse rounded-2xl border border-border-dim bg-surface" />
    </div>
  );
}

export function App() {
  const [todayMeta, setTodayMeta] = useState<{ index: DayIndex; dateKey: string }>(() => ({
    index: getLocalDayIndex(),
    dateKey: getLocalDateKey(),
  }));

  const [state, setState] = useState<PersistedState>(() => {
    const loaded = loadState();
    return {
      ...loaded,
      selectedDayIndex: getLocalDayIndex(),
      lastOpenedDateKey: getLocalDateKey(),
    };
  });

  const [selectedDayIndex, setSelectedDayIndex] = useState<DayIndex>(todayMeta.index);
  const [modalTarget, setModalTarget] = useState<ModalTarget | null>(null);
  const [applyScope, setApplyScope] = useState<'week' | 'phase'>('week');
  const [swapperOpen, setSwapperOpen] = useState(false);
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [libraryMounted, setLibraryMounted] = useState(false);
  const [returnToLibrary, setReturnToLibrary] = useState(false);
  const [swUpdateReady, setSwUpdateReady] = useState(false);
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);

  const [toast, setToast] = useState<ToastState | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const showToast = useCallback((message: string, onUndo?: () => void) => {
    setToast({ message, onUndo });
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(
      () => {
        setToast(null);
        toastTimerRef.current = null;
      },
      onUndo ? 5000 : 2400
    );
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  // Refresh local wall-clock date/day when app wakes up across midnight
  useEffect(() => {
    const refreshClock = () => {
      const nextIndex = getLocalDayIndex();
      const nextKey = getLocalDateKey();
      setTodayMeta((prev) => {
        if (prev.index === nextIndex && prev.dateKey === nextKey) return prev;
        setSelectedDayIndex(nextIndex);
        setState((s) => ({ ...s, lastOpenedDateKey: nextKey, selectedDayIndex: nextIndex }));
        return { index: nextIndex, dateKey: nextKey };
      });
    };
    const onVis = () => {
      if (document.visibilityState === 'visible') refreshClock();
    };
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('focus', refreshClock);
    return () => {
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('focus', refreshClock);
    };
  }, []);

  // Listen for SW update event and Android PWA beforeinstallprompt
  useEffect(() => {
    const onSwUpdate = () => setSwUpdateReady(true);
    const onInstallPrompt = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as BeforeInstallPromptEvent);
    };
    const onInstalled = () => setInstallPrompt(null);

    window.addEventListener('calios:sw-update', onSwUpdate);
    window.addEventListener('beforeinstallprompt', onInstallPrompt);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('calios:sw-update', onSwUpdate);
      window.removeEventListener('beforeinstallprompt', onInstallPrompt);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  // Debounced localStorage persistence + flush on unload
  const stateRef = useRef(state);
  stateRef.current = state;

  useEffect(() => {
    const id = window.setTimeout(() => {
      saveState(state);
    }, 150);
    return () => window.clearTimeout(id);
  }, [state]);

  useEffect(() => {
    const flush = () => saveState(stateRef.current);
    window.addEventListener('beforeunload', flush);
    return () => window.removeEventListener('beforeunload', flush);
  }, []);

  // Memoized 24-week compiled program (with slotOverrides + bandLevels)
  const program = useMemo(
    () =>
      compileProgram(
        state.profile,
        state.dayScheduleOverride,
        state.exerciseOverrides,
        {
          slotOverrides: state.slotOverrides,
          bandLevels: state.bandLevels,
        }
      ),
    [
      state.profile,
      state.dayScheduleOverride,
      state.exerciseOverrides,
      state.slotOverrides,
      state.bandLevels,
    ]
  );

  const realDateKeyForSelected = useMemo(
    () => getDateKeyForWeekday(selectedDayIndex, todayMeta.index, todayMeta.dateKey),
    [selectedDayIndex, todayMeta.index, todayMeta.dateKey]
  );

  const activeTrainingWeek = useMemo(
    () => computeActiveTrainingWeek(state.profile.programStartDate, todayMeta.dateKey),
    [state.profile.programStartDate, todayMeta.dateKey]
  );

  const tempOverrideSlot =
    state.currentWeek === activeTrainingWeek
      ? state.tempDayOverrides?.[realDateKeyForSelected]
      : undefined;

  const effectiveDayScheduleOverride = useMemo(() => {
    if (!tempOverrideSlot) return state.dayScheduleOverride;
    return {
      ...(state.dayScheduleOverride ?? {}),
      [selectedDayIndex]: tempOverrideSlot,
    };
  }, [state.dayScheduleOverride, tempOverrideSlot, selectedDayIndex]);

  // Base un-overridden program computed lazily only when an exercise modal with a prescription is open
  const baseProgramForModal = useMemo(() => {
    if (!modalTarget?.prescriptionId || modalTarget.footballTemplateId) return null;
    return compileProgram(state.profile, effectiveDayScheduleOverride, {}, {
      bandLevels: state.bandLevels,
    });
  }, [
    modalTarget?.prescriptionId,
    modalTarget?.footballTemplateId,
    state.profile,
    effectiveDayScheduleOverride,
    state.bandLevels,
  ]);

  const schedule = useMemo(() => {
    const out = {} as Record<DayIndex, DaySlotType>;
    for (const d of ALL_DAY_INDICES) {
      out[d] = getEffectiveDaySlot(d, state.dayScheduleOverride);
    }
    return out;
  }, [state.dayScheduleOverride]);

  const scheduleWarnings = useMemo(() => analyzeWeeklySchedule(schedule), [schedule]);

  const hasScheduleOverride = useMemo(() => {
    const override = state.dayScheduleOverride;
    if (!override) return false;
    return ALL_DAY_INDICES.some(
      (d) => override[d] !== undefined && override[d] !== DEFAULT_DAY_SCHEDULE[d]
    );
  }, [state.dayScheduleOverride]);

  const currentWeekPlan = useMemo(() => {
    return (
      program.weeks.find((w) => w.weekNumber === state.currentWeek) ?? program.weeks[0]
    );
  }, [program, state.currentWeek]);

  const dayPlan = currentWeekPlan.days[selectedDayIndex];

  // One-day "Train Anyway" override compiles strictly for selected weekday without altering recurring split
  const effectiveDayPlan = useMemo(() => {
    if (!tempOverrideSlot) return dayPlan;
    const overriddenProgram = compileProgram(
      state.profile,
      effectiveDayScheduleOverride,
      state.exerciseOverrides,
      {
        slotOverrides: state.slotOverrides,
        bandLevels: state.bandLevels,
      }
    );
    const overriddenWeek =
      overriddenProgram.weeks.find((w) => w.weekNumber === state.currentWeek) ??
      overriddenProgram.weeks[0];
    return overriddenWeek.days[selectedDayIndex];
  }, [
    tempOverrideSlot,
    dayPlan,
    state.profile,
    effectiveDayScheduleOverride,
    state.exerciseOverrides,
    state.slotOverrides,
    state.bandLevels,
    state.currentWeek,
    selectedDayIndex,
  ]);

  const nextCycleRecommendation = useMemo(
    () => getNextCycleRecommendation(state),
    [state]
  );

  // Prevent cross-week collisions: real local YYYY-MM-DD for active calendar week, namespaced key for previewed weeks
  const selectedDayLogKey = useMemo(() => {
    if (state.currentWeek === activeTrainingWeek) {
      return realDateKeyForSelected;
    }
    return `p${currentWeekPlan.phaseNumber}w${state.currentWeek}_d${selectedDayIndex}`;
  }, [
    state.currentWeek,
    activeTrainingWeek,
    realDateKeyForSelected,
    currentWeekPlan.phaseNumber,
    selectedDayIndex,
  ]);

  const todaySlotType = schedule[todayMeta.index];
  const todayGtgLogs = state.gtgLogs[todayMeta.dateKey] ?? [];
  const isGtgFullOverrideToday = useMemo(
    () => (state.gtgFullOverrideDates ?? []).includes(todayMeta.dateKey),
    [state.gtgFullOverrideDates, todayMeta.dateKey]
  );

  const visibleScheduleWarnings = useMemo(() => {
    const ignored = state.ignoredInterferenceIds ?? [];
    return scheduleWarnings.filter((w) => !w.id || !ignored.includes(w.id));
  }, [scheduleWarnings, state.ignoredInterferenceIds]);

  const { gtgBadgeCount, gtgComplete } = useMemo(() => {
    const isDeload = currentWeekPlan.isDeload;
    const effectiveTarget = state.gtgItems
      .filter((i) => i.enabled)
      .reduce(
        (sum, i) =>
          sum +
          getEffectiveGtgTarget(i, isDeload, todaySlotType, isGtgFullOverrideToday)
            .effectiveSets,
        0
      );
    const remaining = Math.max(0, effectiveTarget - todayGtgLogs.length);
    return {
      gtgBadgeCount: remaining,
      gtgComplete: effectiveTarget > 0 && todayGtgLogs.length >= effectiveTarget,
    };
  }, [state.gtgItems, currentWeekPlan.isDeload, todaySlotType, isGtgFullOverrideToday, todayGtgLogs]);

  const evalReadyCount = useMemo(() => {
    return SKILL_LADDER_ORDER.filter((skillId) => {
      const ev = state.profile.evaluations[skillId];
      if (!ev) return false;
      return evaluateReadiness(
        skillId,
        ev.currentRung,
        ev.maxHoldSec,
        ev.maxReps,
        state.profile.benchmarks
      ).readyToGraduate;
    }).length;
  }, [state.profile.evaluations, state.profile.benchmarks]);

  // Handlers
  const handleSelectTab = useCallback((tab: TabId) => {
    setState((prev) => ({ ...prev, activeTab: tab }));
    window.scrollTo(0, 0);
  }, []);

  const handleInstallApp = useCallback(async () => {
    if (!installPrompt) return;
    try {
      await installPrompt.prompt();
      const choice = await installPrompt.userChoice;
      if (choice.outcome === 'accepted') {
        setInstallPrompt(null);
        showToast('App installed');
      }
    } catch {
      // Dismissed or unsupported
    }
  }, [installPrompt, showToast]);

  const handleCycleIntensityMode = useCallback(() => {
    tickHaptic(12);
    const idx = INTENSITY_CYCLE.indexOf(stateRef.current.profile.intensityMode);
    const nextMode = INTENSITY_CYCLE[(idx + 1) % INTENSITY_CYCLE.length];
    setState((prev) => ({
      ...prev,
      profile: {
        ...prev.profile,
        intensityMode: nextMode,
        updatedAt: new Date().toISOString(),
      },
    }));
    showToast(INTENSITY_TOAST[nextMode]);
  }, [showToast]);

  const handleApplyIntensityMode = useCallback(
    (mode: IntensityMode) => {
      setState((prev) => ({
        ...prev,
        profile: {
          ...prev.profile,
          intensityMode: mode,
          updatedAt: new Date().toISOString(),
        },
      }));
      showToast(INTENSITY_TOAST[mode]);
    },
    [showToast]
  );

  const handleToggleSet = useCallback(
    (rx: ExercisePrescription, setIndex: number) => {
      setState((prev) => {
        const existingDay = prev.workoutLogs[selectedDayLogKey] ?? {
          dateKey: selectedDayLogKey,
          slotType: effectiveDayPlan.slotType,
          weekNumber: currentWeekPlan.weekNumber,
          phaseNumber: currentWeekPlan.phaseNumber,
          completed: false,
          sets: {},
          updatedAtMs: Date.now(),
        };

        const existingEntries = existingDay.sets[rx.id] ?? [];
        const match = existingEntries.find((e) => e.setIndex === setIndex);
        const nextCompleted = !(match?.completed ?? false);

        const nextEntry: SetLogEntry = {
          exerciseId: rx.exerciseId,
          prescriptionId: rx.id,
          setIndex,
          completed: nextCompleted,
          holdSec: rx.targetHoldSec,
          reps: rx.targetReps,
          timestampMs: Date.now(),
        };

        const filtered = existingEntries.filter((e) => e.setIndex !== setIndex);
        const updatedSets = {
          ...existingDay.sets,
          [rx.id]: [...filtered, nextEntry].sort((a, b) => a.setIndex - b.setIndex),
        };

        const allDone = effectiveDayPlan.prescriptions.every((p) => {
          const list = updatedSets[p.id] ?? [];
          let count = 0;
          for (let i = 0; i < p.sets; i++) {
            if (list.find((e) => e.setIndex === i)?.completed) count++;
          }
          return count >= p.sets;
        });

        return {
          ...prev,
          workoutLogs: {
            ...prev.workoutLogs,
            [selectedDayLogKey]: {
              ...existingDay,
              slotType: effectiveDayPlan.slotType,
              weekNumber: currentWeekPlan.weekNumber,
              phaseNumber: currentWeekPlan.phaseNumber,
              completed: allDone,
              completedAtMs: allDone ? existingDay.completedAtMs ?? Date.now() : undefined,
              sets: updatedSets,
              updatedAtMs: Date.now(),
            },
          },
        };
      });
    },
    [
      selectedDayLogKey,
      effectiveDayPlan.slotType,
      effectiveDayPlan.prescriptions,
      currentWeekPlan.weekNumber,
      currentWeekPlan.phaseNumber,
    ]
  );

  const handleSetSessionFeel = useCallback(
    (feel: SessionFeel) => {
      setState((prev) => {
        const existing = prev.workoutLogs[selectedDayLogKey];
        if (!existing) return prev;
        return {
          ...prev,
          workoutLogs: {
            ...prev.workoutLogs,
            [selectedDayLogKey]: {
              ...existing,
              sessionFeel: feel,
              updatedAtMs: Date.now(),
            },
          },
        };
      });
      showToast(`Logged feel: ${feel.charAt(0).toUpperCase() + feel.slice(1)}`);
    },
    [selectedDayLogKey, showToast]
  );

  const handleSetSessionFeedback = useCallback(
    (feedback: SessionFeedback) => {
      setState((prev) => {
        const existing = prev.workoutLogs[selectedDayLogKey] ?? {
          dateKey: selectedDayLogKey,
          slotType: effectiveDayPlan.slotType,
          weekNumber: currentWeekPlan.weekNumber,
          phaseNumber: currentWeekPlan.phaseNumber,
          completed: false,
          sets: {},
          updatedAtMs: Date.now(),
        };
        return {
          ...prev,
          workoutLogs: {
            ...prev.workoutLogs,
            [selectedDayLogKey]: {
              ...existing,
              sessionFeedback: feedback,
              updatedAtMs: Date.now(),
            },
          },
        };
      });
      const label =
        feedback === 'too_easy'
          ? 'Too Easy'
          : feedback === 'dialed_in'
            ? 'Dialed In'
            : feedback === 'too_hard'
              ? 'Too Hard'
              : 'Tightness flagged';
      showToast(`Pulse: ${label}`);
    },
    [
      selectedDayLogKey,
      effectiveDayPlan.slotType,
      currentWeekPlan.weekNumber,
      currentWeekPlan.phaseNumber,
      showToast,
    ]
  );

  const handleToggleGtgFullOverride = useCallback(() => {
    const dateKey = todayMeta.dateKey;
    const currentlyActive = (stateRef.current.gtgFullOverrideDates ?? []).includes(
      dateKey
    );
    setState((prev) => {
      const current = prev.gtgFullOverrideDates ?? [];
      const next = current.includes(dateKey)
        ? current.filter((d) => d !== dateKey)
        : [...current, dateKey];
      return {
        ...prev,
        gtgFullOverrideDates: next,
      };
    });
    showToast(
      currentlyActive ? 'Using tapered GtG target' : 'Full GtG target active today'
    );
  }, [todayMeta.dateKey, showToast]);

  const handleCopySummary = useCallback(() => {
    const text = formatWorkoutSummaryText(
      effectiveDayPlan,
      stateRef.current.workoutLogs[selectedDayLogKey],
      currentWeekPlan.phaseNumber,
      currentWeekPlan.weekNumber,
      realDateKeyForSelected
    );
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      void navigator.clipboard.writeText(text).then(
        () => showToast('Workout summary copied'),
        () => showToast('Could not access clipboard')
      );
    } else {
      showToast('Clipboard unavailable');
    }
  }, [
    effectiveDayPlan,
    selectedDayLogKey,
    currentWeekPlan.phaseNumber,
    currentWeekPlan.weekNumber,
    realDateKeyForSelected,
    showToast,
  ]);

  const handleTogglePhysio = useCallback(
    (prescriptionId: string) => {
      setState((prev) => {
        const dayChecks = prev.physioChecks?.[selectedDayLogKey] ?? {};
        return {
          ...prev,
          physioChecks: {
            ...(prev.physioChecks ?? {}),
            [selectedDayLogKey]: {
              ...dayChecks,
              [prescriptionId]: !dayChecks[prescriptionId],
            },
          },
        };
      });
    },
    [selectedDayLogKey]
  );

  // Individually toggle any GtG micro-set bubble
  const handleToggleMicroSetAt = useCallback(
    (item: GtGSkillItem, setIndex: number) => {
      setState((prev) => {
        const existing = prev.gtgLogs[todayMeta.dateKey] ?? [];
        const itemEntryIndices: number[] = [];
        existing.forEach((entry, idx) => {
          if (entry.itemId === item.id) itemEntryIndices.push(idx);
        });

        if (setIndex < itemEntryIndices.length) {
          const removeIdx = itemEntryIndices[setIndex];
          return {
            ...prev,
            gtgLogs: {
              ...prev.gtgLogs,
              [todayMeta.dateKey]: existing.filter((_, idx) => idx !== removeIdx),
            },
          };
        }

        const nextEntry = {
          id: `gtg_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          itemId: item.id,
          exerciseId: item.exerciseId,
          dateKey: todayMeta.dateKey,
          timestampMs: Date.now(),
          holdSec: item.targetHoldSec,
          reps: item.targetReps,
          rpe: item.maxRpe,
          clean: true,
        };
        return {
          ...prev,
          gtgLogs: {
            ...prev.gtgLogs,
            [todayMeta.dateKey]: [...existing, nextEntry],
          },
        };
      });
    },
    [todayMeta.dateKey]
  );

  const handleToggleGtGEnabled = useCallback((itemId: string) => {
    setState((prev) => ({
      ...prev,
      gtgItems: prev.gtgItems.map((item) =>
        item.id === itemId ? { ...item, enabled: !item.enabled } : item
      ),
    }));
  }, []);

  const handleMoveGtGItem = useCallback((itemId: string, direction: 'up' | 'down') => {
    setState((prev) => {
      const idx = prev.gtgItems.findIndex((i) => i.id === itemId);
      if (idx === -1) return prev;
      const targetIdx = direction === 'up' ? idx - 1 : idx + 1;
      if (targetIdx < 0 || targetIdx >= prev.gtgItems.length) return prev;
      const next = [...prev.gtgItems];
      const [moved] = next.splice(idx, 1);
      next.splice(targetIdx, 0, moved);
      return { ...prev, gtgItems: next };
    });
  }, []);

  const handleRemoveGtGItem = useCallback(
    (itemId: string) => {
      const prevItems = stateRef.current.gtgItems;
      const removed = prevItems.find((i) => i.id === itemId);
      setState((prev) => ({
        ...prev,
        gtgItems: prev.gtgItems.filter((i) => i.id !== itemId),
      }));
      showToast(`Removed ${removed?.label ?? 'GtG skill'}`, () => {
        setState((prev) => ({ ...prev, gtgItems: prevItems }));
      });
    },
    [showToast]
  );

  const handleRegressGtGItem = useCallback(
    (itemId: string, targetExerciseId: string, targetLabel: string, targetReps: number) => {
      setState((prev) => ({
        ...prev,
        gtgItems: prev.gtgItems.map((item) =>
          item.id === itemId
            ? {
                ...item,
                exerciseId: targetExerciseId,
                label: targetLabel,
                targetReps,
                cue: `${targetReps} crisp sub-max reps (RPE ≤ 6), smooth transition.`,
              }
            : item
        ),
      }));
      showToast(`Regressed to ${targetLabel}`);
    },
    [showToast]
  );

  const handleAddGtGItem = useCallback(
    (
      skillId: SkillId,
      exerciseId: string,
      label: string,
      isIsometric: boolean,
      targetValue: number
    ) => {
      setState((prev) => {
        const newItem: GtGSkillItem = {
          id: `gtg_${exerciseId}_${Date.now()}`,
          skillId,
          exerciseId,
          label,
          isIsometric,
          dailyTargetSets: isIsometric ? 5 : 4,
          targetHoldSec: isIsometric ? targetValue : undefined,
          targetReps: isIsometric ? undefined : targetValue,
          spacingHint: 'Space 60m+ · fresh CNS',
          maxRpe: 6,
          cue: isIsometric
            ? `${targetValue}s sub-max hold (~55% effort), stop fresh.`
            : `${targetValue} crisp rep(s), RPE ≤ 6, zero grind.`,
          enabled: true,
        };
        return {
          ...prev,
          gtgItems: [...prev.gtgItems, newItem],
        };
      });
      showToast(`Added ${label}`);
    },
    [showToast]
  );

  const handleUpdateBenchmarks = useCallback((patch: Partial<AthleteBenchmarks>) => {
    setState((prev) => ({
      ...prev,
      profile: {
        ...prev.profile,
        benchmarks: {
          ...prev.profile.benchmarks,
          ...patch,
        },
        updatedAt: new Date().toISOString(),
      },
    }));
  }, []);

  const handleUpdateEvaluation = useCallback(
    (skillId: SkillId, patch: Partial<SkillEvaluation>) => {
      const currentSnap = stateRef.current;
      const existingSnap = currentSnap.profile.evaluations[skillId];
      const targetRung = patch.currentRung ?? existingSnap?.currentRung ?? 0;

      // Determine whether a benchmark metric strictly improved over prior best for this skill+rung
      const historySnap = currentSnap.evaluationHistory ?? [];
      let prevBestHold = existingSnap && existingSnap.currentRung === targetRung
        ? existingSnap.maxHoldSec ?? 0
        : 0;
      let prevBestReps = existingSnap && existingSnap.currentRung === targetRung
        ? existingSnap.maxReps ?? 0
        : 0;
      for (const entry of historySnap) {
        if (entry.skillId !== skillId || entry.rung !== targetRung) continue;
        if ((entry.maxHoldSec ?? 0) > prevBestHold) prevBestHold = entry.maxHoldSec ?? 0;
        if ((entry.maxReps ?? 0) > prevBestReps) prevBestReps = entry.maxReps ?? 0;
      }

      const holdImproved =
        typeof patch.maxHoldSec === 'number' &&
        patch.maxHoldSec > 0 &&
        patch.maxHoldSec > prevBestHold;
      const repsImproved =
        typeof patch.maxReps === 'number' &&
        patch.maxReps > 0 &&
        patch.maxReps > prevBestReps;
      const isNewPr = holdImproved || repsImproved;

      setState((prev) => {
        const existing = prev.profile.evaluations[skillId] ?? {
          skillId,
          currentRung: 0,
          evaluatedAt: todayMeta.dateKey,
        };
        const merged: SkillEvaluation = {
          ...existing,
          ...patch,
          skillId,
          evaluatedAt: todayMeta.dateKey,
        };
        const readiness = evaluateReadiness(
          skillId,
          merged.currentRung,
          merged.maxHoldSec,
          merged.maxReps,
          prev.profile.benchmarks
        );
        merged.readyToGraduate = readiness.readyToGraduate;
        if (readiness.readyToGraduate && !merged.dateUnlocked) {
          merged.dateUnlocked = todayMeta.dateKey;
        }

        let nextHistory = prev.evaluationHistory ?? [];
        if (isNewPr) {
          const sameDayIdx = nextHistory.findIndex(
            (e) =>
              e.skillId === skillId &&
              e.rung === merged.currentRung &&
              e.dateKey === todayMeta.dateKey &&
              e.isPR
          );
          const prEntry: SkillPrEntry = {
            id:
              sameDayIdx >= 0
                ? nextHistory[sameDayIdx].id
                : `pr_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            skillId,
            rung: merged.currentRung,
            maxHoldSec: merged.maxHoldSec,
            maxReps: merged.maxReps,
            dateKey: todayMeta.dateKey,
            isPR: true,
          };
          if (sameDayIdx >= 0) {
            nextHistory = nextHistory.map((e, idx) => (idx === sameDayIdx ? prEntry : e));
          } else {
            nextHistory = [...nextHistory, prEntry].slice(-500);
          }
        }

        return {
          ...prev,
          profile: {
            ...prev.profile,
            evaluations: {
              ...prev.profile.evaluations,
              [skillId]: merged,
            },
            updatedAt: new Date().toISOString(),
          },
          evaluationHistory: nextHistory,
        };
      });

      if (isNewPr) {
        showToast(`New PR · ${SKILL_LADDERS[skillId].shortName}!`);
      }
    },
    [todayMeta.dateKey, showToast]
  );

  const handleChangeBandLevel = useCallback(
    (skillId: SkillId, level: BandLevel) => {
      setState((prev) => ({
        ...prev,
        bandLevels: {
          ...(prev.bandLevels ?? {}),
          [skillId]: level,
        },
      }));
      showToast(`${SKILL_LADDERS[skillId].shortName} band → ${level}`);
    },
    [showToast]
  );

  const handleToggleGateCheck = useCallback((gateId: string) => {
    setState((prev) => ({
      ...prev,
      gateChecks: {
        ...(prev.gateChecks ?? {}),
        [gateId]: !(prev.gateChecks?.[gateId] ?? false),
      },
    }));
  }, []);

  const handleGraduateSkill = useCallback(
    (skillId: SkillId, toRung: number) => {
      const snapshot = stateRef.current;
      setState((prev) => {
        const graduated = graduateSkill(prev, skillId, toRung);
        const ev = graduated.profile.evaluations[skillId];
        const nextHistory = [
          ...(graduated.evaluationHistory ?? []),
          {
            id: `pr_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            skillId,
            rung: toRung,
            dateKey: todayMeta.dateKey,
            isPR: true,
          },
        ].slice(-500);
        return {
          ...graduated,
          profile: {
            ...graduated.profile,
            evaluations: {
              ...graduated.profile.evaluations,
              [skillId]: ev
                ? { ...ev, dateUnlocked: todayMeta.dateKey }
                : {
                    skillId,
                    currentRung: toRung,
                    evaluatedAt: todayMeta.dateKey,
                    dateUnlocked: todayMeta.dateKey,
                  },
            },
          },
          evaluationHistory: nextHistory,
        };
      });
      showToast(`${SKILL_LADDERS[skillId].shortName} graduated to R${toRung}`, () => {
        setState(snapshot);
      });
    },
    [todayMeta.dateKey, showToast]
  );

  const handleTogglePinExercise = useCallback(
    (exerciseId: string) => {
      const wasPinned = (stateRef.current.pinnedExerciseIds ?? []).includes(exerciseId);
      tickHaptic(12);
      setState((prev) => {
        const current = prev.pinnedExerciseIds ?? [];
        const next = current.includes(exerciseId)
          ? current.filter((id) => id !== exerciseId)
          : [...current, exerciseId].slice(-100);
        return {
          ...prev,
          pinnedExerciseIds: next,
        };
      });
      const label = EXERCISE_DB[exerciseId]?.shortName ?? 'Exercise';
      showToast(wasPinned ? `Unpinned ${label}` : `Pinned ${label}`);
    },
    [showToast]
  );

  const handleTrainAnyway = useCallback(
    (slotType: 'sa_a' | 'ba_a' | 'football_b') => {
      const dateKey = realDateKeyForSelected;
      setState((prev) => ({
        ...prev,
        tempDayOverrides: {
          ...(prev.tempDayOverrides ?? {}),
          [dateKey]: slotType,
        },
      }));
      const label =
        slotType === 'sa_a'
          ? 'SA-A'
          : slotType === 'ba_a'
            ? 'BA-A'
            : 'Football B (25m)';
      showToast(`1-day override: ${label}`);
    },
    [realDateKeyForSelected, showToast]
  );

  const handleClearTempDayOverride = useCallback(() => {
    const dateKey = realDateKeyForSelected;
    setState((prev) => {
      const next = { ...(prev.tempDayOverrides ?? {}) };
      delete next[dateKey];
      return {
        ...prev,
        tempDayOverrides: next,
      };
    });
    showToast('One-day override cleared');
  }, [realDateKeyForSelected, showToast]);

  const handleApplyCuratedTrack = useCallback(
    (track: CuratedTrack) => {
      const snapshot = stateRef.current;
      setState((prev) => applyCuratedTrack(prev, track));
      showToast(`Track: ${track.shortLabel}`, () => {
        setState(snapshot);
      });
    },
    [showToast]
  );

  const handleGetExerciseBest = useCallback(
    (exerciseId: string): string | null => getExerciseBestLabel(exerciseId, state),
    [state]
  );

  const handleChangePrimaryGoal = useCallback(
    (goal: PrimaryGoalId) => {
      setState((prev) => {
        const nextSecondary =
          prev.profile.secondaryGoal === goal ? null : prev.profile.secondaryGoal;
        const nextGoals = { ...prev.profile.goals };
        for (const skillId of SKILL_LADDER_ORDER) {
          if (skillId === goal) {
            nextGoals[skillId] = { skillId, role: 'primary', priority: 1 };
          } else if (nextSecondary && skillId === nextSecondary) {
            nextGoals[skillId] = { skillId, role: 'secondary', priority: 2 };
          } else if (nextGoals[skillId]?.role === 'primary') {
            nextGoals[skillId] = { skillId, role: 'maintenance', priority: 3 };
          }
        }
        return {
          ...prev,
          profile: {
            ...prev.profile,
            primaryGoal: goal,
            secondaryGoal: nextSecondary,
            goals: nextGoals,
            updatedAt: new Date().toISOString(),
          },
        };
      });
      showToast('Program recompiled');
    },
    [showToast]
  );

  const handleChangeSecondaryGoal = useCallback(
    (goal: PrimaryGoalId | undefined) => {
      setState((prev) => {
        // Store explicit null so JSON export/import never silently restores default 'press_hs'
        const safeGoal: PrimaryGoalId | null =
          !goal || goal === prev.profile.primaryGoal ? null : goal;
        const nextGoals = { ...prev.profile.goals };
        for (const skillId of SKILL_LADDER_ORDER) {
          if (skillId === prev.profile.primaryGoal) {
            nextGoals[skillId] = { skillId, role: 'primary', priority: 1 };
          } else if (safeGoal && skillId === safeGoal) {
            nextGoals[skillId] = { skillId, role: 'secondary', priority: 2 };
          } else if (nextGoals[skillId]?.role === 'secondary') {
            nextGoals[skillId] = { skillId, role: 'maintenance', priority: 3 };
          }
        }
        return {
          ...prev,
          profile: {
            ...prev.profile,
            secondaryGoal: safeGoal,
            goals: nextGoals,
            updatedAt: new Date().toISOString(),
          },
        };
      });
      showToast('Program recompiled');
    },
    [showToast]
  );

  const handleChangeSkillRole = useCallback(
    (skillId: SkillId, role: GoalRole) => {
      setState((prev) => ({
        ...prev,
        profile: {
          ...prev.profile,
          goals: {
            ...prev.profile.goals,
            [skillId]: {
              ...prev.profile.goals[skillId],
              skillId,
              role,
            },
          },
          updatedAt: new Date().toISOString(),
        },
      }));
      showToast('Program recompiled');
    },
    [showToast]
  );

  const handleToggleEquipment = useCallback(
    (eq: EquipmentTag) => {
      setState((prev) => {
        const exists = prev.profile.equipmentAvailable.includes(eq);
        const next = exists
          ? prev.profile.equipmentAvailable.filter((item) => item !== eq)
          : [...prev.profile.equipmentAvailable, eq];
        return {
          ...prev,
          profile: {
            ...prev.profile,
            equipmentAvailable: next,
            updatedAt: new Date().toISOString(),
          },
        };
      });
      showToast('Equipment updated');
    },
    [showToast]
  );

  const handleSwapDays = useCallback(
    (dayA: DayIndex, dayB: DayIndex) => {
      setState((prev) => {
        const slotA = getEffectiveDaySlot(dayA, prev.dayScheduleOverride);
        const slotB = getEffectiveDaySlot(dayB, prev.dayScheduleOverride);
        return {
          ...prev,
          dayScheduleOverride: {
            ...(prev.dayScheduleOverride ?? {}),
            [dayA]: slotB,
            [dayB]: slotA,
          },
        };
      });
      showToast(`Swapped ${DAY_NAMES_SHORT[dayA]} & ${DAY_NAMES_SHORT[dayB]}`);
    },
    [showToast]
  );

  const handleAssignSlot = useCallback(
    (dayIndex: DayIndex, slotType: DaySlotType) => {
      setState((prev) => ({
        ...prev,
        dayScheduleOverride: {
          ...(prev.dayScheduleOverride ?? {}),
          [dayIndex]: slotType,
        },
      }));
      showToast(`Updated ${DAY_NAMES_SHORT[dayIndex]}`);
    },
    [showToast]
  );

  const handleResetSchedule = useCallback(() => {
    const prevOverride = stateRef.current.dayScheduleOverride ?? {};
    setState((prev) => ({ ...prev, dayScheduleOverride: {} }));
    showToast('Weekly schedule reset', () => {
      setState((prev) => ({ ...prev, dayScheduleOverride: prevOverride }));
    });
  }, [showToast]);

  const handleIgnoreInterference = useCallback(
    (warningId: string) => {
      const prevIgnored = [...(stateRef.current.ignoredInterferenceIds ?? [])];
      setState((prev) => {
        const current = prev.ignoredInterferenceIds ?? [];
        if (current.includes(warningId)) return prev;
        return {
          ...prev,
          ignoredInterferenceIds: [...current, warningId],
        };
      });
      showToast('Notice dismissed', () => {
        setState((prev) => ({ ...prev, ignoredInterferenceIds: prevIgnored }));
      });
    },
    [showToast]
  );

  const handleRestoreIgnoredInterferences = useCallback(() => {
    setState((prev) => ({ ...prev, ignoredInterferenceIds: [] }));
    showToast('Schedule notices restored');
  }, [showToast]);

  const handleApplyInterferenceSuggestion = useCallback(
    (warning: ScheduleWarning) => {
      const action = warning.suggestedAction;
      if (!action) return;
      const prevOverride = { ...(stateRef.current.dayScheduleOverride ?? {}) };
      if (action.type === 'swap') {
        setState((prev) => {
          const slotA = getEffectiveDaySlot(action.dayA, prev.dayScheduleOverride);
          const slotB = getEffectiveDaySlot(action.dayB, prev.dayScheduleOverride);
          return {
            ...prev,
            dayScheduleOverride: {
              ...(prev.dayScheduleOverride ?? {}),
              [action.dayA]: slotB,
              [action.dayB]: slotA,
            },
          };
        });
        showToast(
          `Swapped ${DAY_NAMES_SHORT[action.dayA]} & ${DAY_NAMES_SHORT[action.dayB]}`,
          () => {
            setState((prev) => ({ ...prev, dayScheduleOverride: prevOverride }));
          }
        );
      } else {
        setState((prev) => ({
          ...prev,
          dayScheduleOverride: {
            ...(prev.dayScheduleOverride ?? {}),
            [action.dayIndex]: action.slotType,
          },
        }));
        showToast(`Updated ${DAY_NAMES_SHORT[action.dayIndex]}`, () => {
          setState((prev) => ({ ...prev, dayScheduleOverride: prevOverride }));
        });
      }
    },
    [showToast]
  );

  const handleInjectFootball = useCallback(
    (dayIndex: DayIndex, template: FootballTemplate) => {
      setState((prev) => ({
        ...prev,
        footballTemplateId: template.id,
        activeTab: 'workout',
        dayScheduleOverride: {
          ...(prev.dayScheduleOverride ?? {}),
          [dayIndex]: template.slotType,
        },
      }));
      setSelectedDayIndex(dayIndex);
      const shortLabel =
        template.id === 'football_a'
          ? 'Football A'
          : template.id === 'football_b'
            ? 'Football B'
            : 'Match Day';
      showToast(`Injected ${shortLabel} into ${DAY_NAMES_SHORT[dayIndex]}`);
      window.scrollTo(0, 0);
    },
    [showToast]
  );

  const handleExportJson = useCallback((): string => {
    const nowIso = new Date().toISOString();
    const snapshot: PersistedState = {
      ...stateRef.current,
      lastExportedAt: nowIso,
    };
    setState((prev) => ({ ...prev, lastExportedAt: nowIso }));
    showToast('Backup exported');
    return exportStateJson(snapshot);
  }, [showToast]);

  const handleImportJson = useCallback(
    (rawJson: string) => {
      const result = importStateJson(rawJson);
      if (!result.ok) {
        return { ok: false, message: result.error };
      }
      // Preserve today's local weekday on import instead of stale saved weekday
      const localToday = getLocalDayIndex();
      setState({
        ...result.state,
        selectedDayIndex: localToday,
        lastOpenedDateKey: getLocalDateKey(),
      });
      setSelectedDayIndex(localToday);
      showToast('Backup restored');
      return { ok: true, message: 'Backup restored & program recompiled.' };
    },
    [showToast]
  );

  const handleResetDefaults = useCallback(() => {
    const fresh = resetState();
    setState(fresh);
    setSelectedDayIndex(getLocalDayIndex());
    showToast('Reset to defaults');
  }, [showToast]);

  // Live-derived modal prescription (never stale after rung/lateral/cervical swap!)
  const liveModalPrescription = useMemo<ExercisePrescription | null>(() => {
    if (!modalTarget?.prescriptionId) return null;
    if (modalTarget.footballTemplateId) {
      const tpl = FOOTBALL_TEMPLATES.find((t) => t.id === modalTarget.footballTemplateId);
      return tpl?.prescriptions.find((p) => p.id === modalTarget.prescriptionId) ?? null;
    }
    return (
      effectiveDayPlan.prescriptions.find((p) => p.id === modalTarget.prescriptionId) ??
      effectiveDayPlan.warmup?.find((p) => p.id === modalTarget.prescriptionId) ??
      effectiveDayPlan.cooldown?.find((p) => p.id === modalTarget.prescriptionId) ??
      null
    );
  }, [modalTarget, effectiveDayPlan]);

  const baseModalExerciseId = useMemo<string | null>(() => {
    if (!modalTarget?.prescriptionId || !baseProgramForModal) return null;
    const baseWeek =
      baseProgramForModal.weeks.find((w) => w.weekNumber === state.currentWeek) ??
      baseProgramForModal.weeks[0];
    const baseDay = baseWeek.days[selectedDayIndex];
    return (
      baseDay.prescriptions.find((p) => p.id === modalTarget.prescriptionId)?.exerciseId ??
      baseDay.warmup?.find((p) => p.id === modalTarget.prescriptionId)?.exerciseId ??
      baseDay.cooldown?.find((p) => p.id === modalTarget.prescriptionId)?.exerciseId ??
      null
    );
  }, [modalTarget, baseProgramForModal, state.currentWeek, selectedDayIndex]);

  const activeModalExerciseId = liveModalPrescription?.exerciseId ?? modalTarget?.exerciseId ?? null;
  const modalExercise = activeModalExerciseId
    ? EXERCISE_DB[activeModalExerciseId] ?? null
    : null;

  const applyPrescriptionSwap = useCallback(
    (targetExerciseId: string, label: string) => {
      if (!modalTarget) return;
      const rx = liveModalPrescription;
      const rxId = modalTarget.prescriptionId;
      const slotKey = rx ? `${effectiveDayPlan.slotType}_${rx.blockLabel}` : null;
      const isBackToBase = Boolean(baseModalExerciseId && targetExerciseId === baseModalExerciseId);

      if (rxId && !modalTarget.footballTemplateId) {
        const prevExOv = { ...(stateRef.current.exerciseOverrides ?? {}) };
        const prevSlotOv = { ...(stateRef.current.slotOverrides ?? {}) };

        setState((prev) => {
          const nextExOv = { ...(prev.exerciseOverrides ?? {}) };
          const nextSlotOv = { ...(prev.slotOverrides ?? {}) };

          if (isBackToBase) {
            delete nextExOv[rxId];
            if (slotKey && applyScope === 'phase') {
              delete nextSlotOv[slotKey];
            }
          } else if (applyScope === 'phase' && slotKey) {
            delete nextExOv[rxId];
            nextSlotOv[slotKey] = targetExerciseId;
          } else {
            nextExOv[rxId] = targetExerciseId;
          }

          return {
            ...prev,
            exerciseOverrides: nextExOv,
            slotOverrides: nextSlotOv,
          };
        });

        showToast(
          isBackToBase ? 'Restored default exercise' : `Swapped to ${label}`,
          () => {
            setState((prev) => ({
              ...prev,
              exerciseOverrides: prevExOv,
              slotOverrides: prevSlotOv,
            }));
          }
        );
      }

      setModalTarget((prev) =>
        prev ? { ...prev, exerciseId: targetExerciseId } : null
      );
    },
    [modalTarget, liveModalPrescription, effectiveDayPlan.slotType, baseModalExerciseId, applyScope, showToast]
  );

  const modalLadderInfo: ExerciseLadderInfo | undefined = useMemo(() => {
    if (!modalExercise || !modalTarget) return undefined;
    const skillId = liveModalPrescription?.skillId ?? modalExercise.skillId;
    if (!skillId) return undefined;
    const ladder = SKILL_LADDERS[skillId];
    if (!ladder) return undefined;

    const currentIdx = ladder.rungs.findIndex((r) => r.exerciseId === modalExercise.id);
    if (currentIdx === -1) return undefined;

    const rxId = modalTarget.prescriptionId;
    const slotKey = liveModalPrescription
      ? `${effectiveDayPlan.slotType}_${liveModalPrescription.blockLabel}`
      : null;
    const isOverridden = Boolean(
      (rxId && state.exerciseOverrides?.[rxId]) ||
        (slotKey && state.slotOverrides?.[slotKey])
    );

    const resetOverride =
      rxId && !modalTarget.footballTemplateId && isOverridden
        ? () => {
            tickHaptic(12);
            const prevExOv = { ...(stateRef.current.exerciseOverrides ?? {}) };
            const prevSlotOv = { ...(stateRef.current.slotOverrides ?? {}) };
            setState((prev) => {
              const nextExOv = { ...(prev.exerciseOverrides ?? {}) };
              const nextSlotOv = { ...(prev.slotOverrides ?? {}) };
              delete nextExOv[rxId];
              if (slotKey) delete nextSlotOv[slotKey];
              return {
                ...prev,
                exerciseOverrides: nextExOv,
                slotOverrides: nextSlotOv,
              };
            });
            // Revert in-place without closing modal!
            if (baseModalExerciseId) {
              setModalTarget((prev) =>
                prev ? { ...prev, exerciseId: baseModalExerciseId } : null
              );
            }
            showToast('Override reset', () => {
              setState((prev) => ({
                ...prev,
                exerciseOverrides: prevExOv,
                slotOverrides: prevSlotOv,
              }));
            });
          }
        : undefined;

    return {
      skillName: ladder.name,
      rung: currentIdx,
      totalRungs: ladder.rungs.length - 1,
      canRegress: currentIdx > 0,
      canProgress: currentIdx < ladder.rungs.length - 1,
      onRegress: () => {
        tickHaptic(12);
        const nextRung = ladder.rungs[currentIdx - 1];
        if (nextRung) {
          applyPrescriptionSwap(
            nextRung.exerciseId,
            EXERCISE_DB[nextRung.exerciseId]?.shortName ?? nextRung.label
          );
        }
      },
      onProgress: () => {
        tickHaptic(12);
        const nextRung = ladder.rungs[currentIdx + 1];
        if (nextRung) {
          applyPrescriptionSwap(
            nextRung.exerciseId,
            EXERCISE_DB[nextRung.exerciseId]?.shortName ?? nextRung.label
          );
        }
      },
      onResetOverride: resetOverride,
      isOverridden,
    };
  }, [
    modalExercise,
    modalTarget,
    liveModalPrescription,
    effectiveDayPlan.slotType,
    state.exerciseOverrides,
    state.slotOverrides,
    baseModalExerciseId,
    applyPrescriptionSwap,
    showToast,
  ]);

  const lateralSwaps: ExerciseLateralSwap[] = useMemo(() => {
    if (!modalExercise || modalTarget?.footballTemplateId) return [];
    const ids = getLateralSwaps(modalExercise.id, state.profile.equipmentAvailable);
    return ids
      .filter((id) => id !== modalExercise.cervicalSafeSwapId)
      .slice(0, 4)
      .map((id) => ({
        id,
        name: EXERCISE_DB[id]?.shortName ?? id,
        onSwap: () => {
          tickHaptic(12);
          applyPrescriptionSwap(id, EXERCISE_DB[id]?.shortName ?? id);
        },
      }));
  }, [
    modalExercise,
    modalTarget?.footballTemplateId,
    state.profile.equipmentAvailable,
    applyPrescriptionSwap,
  ]);

  const modalSetLogInfo: ExerciseSetLogInfo | undefined = useMemo(() => {
    if (!liveModalPrescription || modalTarget?.footballTemplateId) return undefined;
    const entries = state.workoutLogs[selectedDayLogKey]?.sets?.[liveModalPrescription.id] ?? [];
    const completedIndices = entries
      .filter((e) => e.completed)
      .map((e) => e.setIndex);
    return {
      totalSets: liveModalPrescription.sets,
      completedIndices,
      onToggleSet: (setIdx: number) => {
        tickHaptic(12);
        handleToggleSet(liveModalPrescription, setIdx);
      },
    };
  }, [
    liveModalPrescription,
    modalTarget?.footballTemplateId,
    state.workoutLogs,
    selectedDayLogKey,
    handleToggleSet,
  ]);

  const cervicalSwapDef =
    modalExercise?.cervicalSafeSwapId
      ? EXERCISE_DB[modalExercise.cervicalSafeSwapId] ?? null
      : null;

  return (
    <div className="min-h-[100dvh] w-full bg-[#090B0E] text-slate-100">
      <div className="mx-auto flex min-h-[100dvh] w-full max-w-[430px] flex-col">
        <HeaderBar
          phaseNumber={currentWeekPlan.phaseNumber}
          weekNumber={currentWeekPlan.weekNumber}
          isDeload={currentWeekPlan.isDeload}
          onOpenProgram={() => {
            tickHaptic(12);
            handleSelectTab('program');
          }}
          intensityMode={state.profile.intensityMode}
          onCycleIntensityMode={handleCycleIntensityMode}
        />

        <main className="flex-1 px-4 pt-3 pb-28">
          {state.activeTab === 'workout' && (
            <WorkoutView
              weekPlan={currentWeekPlan}
              selectedDayIndex={selectedDayIndex}
              todayIndex={todayMeta.index}
              dayPlan={effectiveDayPlan}
              schedule={schedule}
              intensityMode={state.profile.intensityMode}
              workoutLog={state.workoutLogs[selectedDayLogKey]}
              physioChecks={state.physioChecks?.[selectedDayLogKey]}
              exerciseOverrides={state.exerciseOverrides}
              slotOverrides={state.slotOverrides}
              tempDayOverrideActive={Boolean(tempOverrideSlot)}
              getExerciseBest={handleGetExerciseBest}
              onSelectDay={setSelectedDayIndex}
              onOpenSwapper={() => setSwapperOpen(true)}
              onOpenGtG={() => handleSelectTab('gtg')}
              onTrainAnyway={
                state.currentWeek === activeTrainingWeek ? handleTrainAnyway : undefined
              }
              onClearTempDayOverride={handleClearTempDayOverride}
              onToggleSet={handleToggleSet}
              onTogglePhysio={handleTogglePhysio}
              onSetSessionFeel={handleSetSessionFeel}
              onSetSessionFeedback={handleSetSessionFeedback}
              onApplyIntensityMode={handleApplyIntensityMode}
              onCopySummary={handleCopySummary}
              onOpenExercise={(exerciseId, prescription = null, accent) => {
                setReturnToLibrary(false);
                setApplyScope('week');
                setModalTarget({
                  exerciseId,
                  prescriptionId: prescription?.id ?? null,
                  accent,
                });
              }}
            />
          )}

          {state.activeTab === 'gtg' && (
            <Suspense fallback={<ViewFallback />}>
              <GtGHubView
                dateKey={todayMeta.dateKey}
                items={state.gtgItems}
                logs={todayGtgLogs}
                evaluations={state.profile.evaluations}
                isDeload={currentWeekPlan.isDeload}
                todaySlotType={todaySlotType}
                overrideFull={isGtgFullOverrideToday}
                onToggleOverrideFull={handleToggleGtgFullOverride}
                onToggleMicroSetAt={handleToggleMicroSetAt}
                onToggleItemEnabled={handleToggleGtGEnabled}
                onMoveItem={handleMoveGtGItem}
                onRemoveItem={handleRemoveGtGItem}
                onRegressItem={handleRegressGtGItem}
                onAddItem={handleAddGtGItem}
                onOpenExercise={(exerciseId) => {
                  setReturnToLibrary(false);
                  setModalTarget({ exerciseId, prescriptionId: null, accent: 'gtg' });
                }}
              />
            </Suspense>
          )}

          {state.activeTab === 'program' && (
            <Suspense fallback={<ViewFallback />}>
              <ProgramView
                program={program}
                profile={state.profile}
                currentWeek={state.currentWeek}
                todayIndex={todayMeta.index}
                schedule={schedule}
                hasScheduleOverride={hasScheduleOverride}
                gateChecks={state.gateChecks ?? {}}
                ignoredInterferenceIds={state.ignoredInterferenceIds ?? []}
                libraryCount={EXERCISE_LIST.length}
                nextCycleRecommendation={nextCycleRecommendation}
                onApplyCuratedTrack={handleApplyCuratedTrack}
                onSelectWeek={(weekNum) => {
                  setState((prev) => ({ ...prev, currentWeek: weekNum }));
                  showToast(`Week ${weekNum} selected`);
                }}
                onOpenWeekInWorkout={(weekNum) => {
                  setState((prev) => ({
                    ...prev,
                    currentWeek: weekNum,
                    activeTab: 'workout',
                  }));
                  window.scrollTo(0, 0);
                }}
                onChangePrimaryGoal={handleChangePrimaryGoal}
                onChangeSecondaryGoal={handleChangeSecondaryGoal}
                onChangeSkillRole={handleChangeSkillRole}
                onToggleEquipment={handleToggleEquipment}
                onAssignSlot={handleAssignSlot}
                onOpenSwapper={() => setSwapperOpen(true)}
                onResetSchedule={handleResetSchedule}
                onIgnoreInterference={handleIgnoreInterference}
                onRestoreIgnoredInterferences={handleRestoreIgnoredInterferences}
                onApplyInterferenceSuggestion={handleApplyInterferenceSuggestion}
                onToggleGateCheck={handleToggleGateCheck}
                onGraduateSkill={handleGraduateSkill}
                onInjectFootball={handleInjectFootball}
                onOpenLibrary={() => {
                  setReturnToLibrary(false);
                  setLibraryMounted(true);
                  setLibraryOpen(true);
                }}
                onOpenExercise={(exerciseId, prescription = null, accent, footballTemplateId) => {
                  setReturnToLibrary(false);
                  setModalTarget({
                    exerciseId,
                    prescriptionId: prescription?.id ?? null,
                    accent,
                    footballTemplateId,
                  });
                }}
              />
            </Suspense>
          )}

          {state.activeTab === 'evaluate' && (
            <Suspense fallback={<ViewFallback />}>
              <EvaluateView
                state={state}
                todayDateKey={todayMeta.dateKey}
                program={program}
                libraryCount={EXERCISE_LIST.length}
                canInstall={Boolean(installPrompt)}
                onInstallApp={() => void handleInstallApp()}
                onOpenLibrary={() => {
                  setReturnToLibrary(false);
                  setLibraryMounted(true);
                  setLibraryOpen(true);
                }}
                onUpdateBenchmarks={handleUpdateBenchmarks}
                onUpdateEvaluation={handleUpdateEvaluation}
                onChangeBandLevel={handleChangeBandLevel}
                onGraduateSkill={handleGraduateSkill}
                onOpenExercise={(exerciseId) => {
                  setReturnToLibrary(false);
                  setModalTarget({ exerciseId, prescriptionId: null });
                }}
                onExportJson={handleExportJson}
                onImportJson={handleImportJson}
                onResetDefaults={handleResetDefaults}
              />
            </Suspense>
          )}
        </main>

        <BottomNav
          activeTab={state.activeTab}
          onChange={handleSelectTab}
          gtgBadgeCount={gtgBadgeCount}
          gtgComplete={gtgComplete}
          evalReadyCount={evalReadyCount}
        />

        <ExerciseModal
          exercise={modalExercise}
          prescription={liveModalPrescription}
          onClose={() => {
            setModalTarget(null);
            if (returnToLibrary) {
              setReturnToLibrary(false);
              setLibraryOpen(true);
            }
          }}
          accent={modalTarget?.accent}
          ladderInfo={modalLadderInfo}
          lateralSwaps={lateralSwaps}
          applyScope={
            modalTarget?.prescriptionId && !modalTarget.footballTemplateId
              ? applyScope
              : undefined
          }
          onChangeApplyScope={setApplyScope}
          setLogInfo={modalSetLogInfo}
          isPinned={Boolean(
            modalExercise && (state.pinnedExerciseIds ?? []).includes(modalExercise.id)
          )}
          onTogglePin={
            modalExercise
              ? () => handleTogglePinExercise(modalExercise.id)
              : undefined
          }
          returnLabel={returnToLibrary ? 'Back to Library' : undefined}
          onSwapCervicalSafe={
            cervicalSwapDef
              ? () => {
                  tickHaptic(12);
                  applyPrescriptionSwap(cervicalSwapDef.id, cervicalSwapDef.shortName);
                }
              : undefined
          }
          cervicalSwapName={cervicalSwapDef?.shortName}
        />

        <DaySwapperSheet
          isOpen={swapperOpen}
          onClose={() => setSwapperOpen(false)}
          schedule={schedule}
          selectedDayIndex={selectedDayIndex}
          onSwapDays={handleSwapDays}
          onAssignSlot={handleAssignSlot}
          onResetSchedule={handleResetSchedule}
          hasOverrides={hasScheduleOverride}
          warnings={visibleScheduleWarnings}
        />

        {libraryMounted && (
          <Suspense fallback={null}>
            <ExerciseLibrarySheet
              isOpen={libraryOpen && !modalTarget}
              onClose={() => {
                setLibraryOpen(false);
                setReturnToLibrary(false);
              }}
              exercises={EXERCISE_LIST}
              enabledEquipment={state.profile.equipmentAvailable}
              pinnedExerciseIds={state.pinnedExerciseIds ?? []}
              onSelectExercise={(id) => {
                setReturnToLibrary(true);
                setModalTarget({ exerciseId: id, prescriptionId: null });
              }}
            />
          </Suspense>
        )}

        {/* Non-intrusive SW Update Pill (never suppressed by top-anchored toast) */}
        {swUpdateReady && (
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="fixed bottom-20 left-1/2 z-40 flex min-h-[44px] -translate-x-1/2 items-center gap-2 whitespace-nowrap rounded-full border border-sa/50 bg-surface-raised/95 px-4 text-xs font-bold text-sa shadow-xl backdrop-blur-md active:scale-[0.97]"
          >
            <RefreshCw className="h-3.5 w-3.5 shrink-0" strokeWidth={2.2} />
            <span>Update ready — tap to reload</span>
          </button>
        )}

        {/* Interactive Toast anchored cleanly below HeaderBar with optional Undo & Dismiss */}
        {toast && (
          <div
            role="status"
            aria-live="polite"
            style={{ top: 'calc(env(safe-area-inset-top, 0px) + 58px)' }}
            className="pointer-events-auto fixed top-[58px] left-1/2 z-40 flex max-w-[92vw] -translate-x-1/2 items-center gap-1.5 rounded-full border border-sa/40 bg-surface-raised/95 py-1 pl-4 pr-1 text-xs font-semibold text-ink shadow-xl backdrop-blur-md"
          >
            <span className="min-w-0 truncate">{toast.message}</span>
            {toast.onUndo && (
              <button
                type="button"
                onClick={() => {
                  tickHaptic(12);
                  const undoFn = toast.onUndo;
                  setToast(null);
                  if (toastTimerRef.current !== null) {
                    window.clearTimeout(toastTimerRef.current);
                    toastTimerRef.current = null;
                  }
                  undoFn?.();
                }}
                className="flex min-h-[36px] shrink-0 items-center gap-1 rounded-full border border-sa/45 bg-sa/15 px-3 font-mono text-xs font-bold uppercase text-sa active:scale-[0.95]"
              >
                <Undo2 className="h-3.5 w-3.5" strokeWidth={2.4} />
                <span>Undo</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setToast(null);
                if (toastTimerRef.current !== null) {
                  window.clearTimeout(toastTimerRef.current);
                  toastTimerRef.current = null;
                }
              }}
              aria-label="Dismiss notification"
              className="flex h-9 w-9 min-h-[36px] min-w-[36px] shrink-0 items-center justify-center rounded-full text-ink-muted transition hover:bg-canvas/70 hover:text-ink active:scale-[0.94]"
            >
              <X className="h-4 w-4" strokeWidth={2.2} />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

export default App;
