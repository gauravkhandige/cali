import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { RefreshCw, Undo2, X } from 'lucide-react';
import { BottomNav } from './components/BottomNav';
import { DaySwapperSheet } from './components/DaySwapperSheet';
import type { DiagramAccent } from './components/ExerciseDiagram';
import {
  ExerciseModal,
  type ExerciseLadderInfo,
  type ExerciseLateralSwap,
} from './components/ExerciseModal';
import { HeaderBar } from './components/HeaderBar';
import { SessionSetupSheet } from './components/SessionSetupSheet';
import { SkipDaySheet } from './components/SkipDaySheet';
import {
  DEFAULT_DAY_SCHEDULE,
  DEFAULT_GTG_ITEMS,
  FOOTBALL_TEMPLATES,
} from './data/defaults';
import { EXERCISE_DB, EXERCISE_LIST } from './data/exerciseDb';
import { SKILL_LADDERS, SKILL_LADDER_ORDER } from './data/skillLadders';
import {
  analyzeWeeklySchedule,
  applyCuratedTrack,
  getEffectiveGtgTarget,
  getLateralSwaps,
  getNextCycleRecommendation,
  graduateSkill,
  recommendSkillPriority,
  resolveTodaySlotType,
  type PriorityRecommendation,
} from './engine/analytics';
import {
  formatMicroStepKey,
  getActiveBottleneck,
  getActiveMicroStep,
  getBottleneckOption,
  getBottleneckRewire,
} from './engine/bottleneckEngine';
import { calculatePrilepin, evaluateReadiness } from './engine/prilepin';
import { compileProgram, compileSingleDay, getEffectiveDaySlot } from './engine/programCompiler';
import {
  applyReadinessToDayPlan,
  applySkipDayPlan,
  buildSkipDayOptions,
  computeTendonFreshness,
  countSkippedInWeek,
  undoSkipDay,
} from './engine/sessionCoach';
import type {
  AthleteBenchmarks,
  BandLevel,
  BottleneckId,
  CoachCheckIn,
  CuratedTrack,
  DayIndex,
  DaySlotType,
  EquipmentProfileMode,
  EquipmentTag,
  ExercisePrescription,
  FootballTemplate,
  GoalRole,
  GtGSkillItem,
  IntensityMode,
  PersistedState,
  PrimaryGoalId,
  ReadinessPreset,
  ScheduleWarning,
  SetLogEntry,
  SkillEvaluation,
  SkillId,
  SkipDayMode,
  TabId,
} from './types/training';
import {
  DAY_NAMES_SHORT,
  computeActiveTrainingWeek,
  getClockRolloverUpdate,
  getLocalDateKey,
  getLocalDayIndex,
} from './utils/dateUtils';
import { tickHaptic } from './utils/haptics';
import { HOME_EQUIPMENT, getTendonReadiness } from './utils/plainEnglish';
import {
  exportStateJson,
  importStateJson,
  loadState,
  resetState,
  saveState,
} from './utils/storage';
import { TodayView } from './views/TodayView';

// Lazy-load secondary tabs & Library / GtG modals for fast Android cold start
const PlanView = lazy(() => import('./views/PlanView'));
const SkillMapView = lazy(() => import('./views/SkillMapView'));
const ExerciseLibrarySheet = lazy(() => import('./components/ExerciseLibrarySheet'));
const GtGEditModal = lazy(() => import('./components/GtGEditModal'));

const ALL_DAY_INDICES: DayIndex[] = [0, 1, 2, 3, 4, 5, 6];

const INTENSITY_TOAST: Record<IntensityMode, string> = {
  full: 'Effort: 100% Full Send',
  moderate: 'Effort: 85% Moderate',
  cervical_safe: 'Effort: Cervical-Safe',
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
  const todayMetaRef = useRef(todayMeta);
  todayMetaRef.current = todayMeta;

  const [state, setState] = useState<PersistedState>(() => {
    const loaded = loadState();
    return {
      ...loaded,
      selectedDayIndex: getLocalDayIndex(),
      lastOpenedDateKey: getLocalDateKey(),
    };
  });

  const selectedDayIndex: DayIndex = state.selectedDayIndex ?? todayMeta.index;
  const handleSelectDay = useCallback((dayIndex: DayIndex) => {
    setState((prev) =>
      prev.selectedDayIndex === dayIndex ? prev : { ...prev, selectedDayIndex: dayIndex }
    );
  }, []);
  const [diagnoseFocusSkillId, setDiagnoseFocusSkillId] = useState<SkillId | undefined>(
    undefined
  );
  const [modalTarget, setModalTarget] = useState<ModalTarget | null>(null);
  const [applyScope, setApplyScope] = useState<'week' | 'phase'>('week');
  const [swapperOpen, setSwapperOpen] = useState(false);
  const [skipSheetOpen, setSkipSheetOpen] = useState(false);
  const [sessionSetupOpen, setSessionSetupOpen] = useState(false);
  const [gtgEditOpen, setGtgEditOpen] = useState(false);
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [libraryMounted, setLibraryMounted] = useState(false);
  const [returnToLibrary, setReturnToLibrary] = useState(false);
  const [priorityDismissed, setPriorityDismissed] = useState(false);
  const [requestedSubTab, setRequestedSubTab] = useState<{
    tab: 'schedule' | 'roadmap' | 'goals';
    seq: number;
  } | null>(null);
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

  // Refresh local wall-clock date/day when app wakes up across midnight (pure updaters)
  useEffect(() => {
    const refreshClock = () => {
      const next = getClockRolloverUpdate(todayMetaRef.current);
      if (!next) return;
      todayMetaRef.current = next;
      setTodayMeta(next);
      setState((s) => ({
        ...s,
        lastOpenedDateKey: next.dateKey,
        selectedDayIndex: next.index,
      }));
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

  const equipmentProfileMode: EquipmentProfileMode = state.equipmentProfileMode ?? 'gym';
  const effectiveEquipment = useMemo<EquipmentTag[]>(
    () =>
      equipmentProfileMode === 'home'
        ? [...HOME_EQUIPMENT]
        : state.profile.equipmentAvailable,
    [equipmentProfileMode, state.profile.equipmentAvailable]
  );
  const effectiveProfile = useMemo(
    () =>
      equipmentProfileMode === 'home'
        ? { ...state.profile, equipmentAvailable: effectiveEquipment }
        : state.profile,
    [equipmentProfileMode, state.profile, effectiveEquipment]
  );
  const visibleLibraryCount = useMemo(
    () =>
      effectiveEquipment.includes('rings')
        ? EXERCISE_LIST.length
        : EXERCISE_LIST.filter((ex) => !ex.equipment.includes('rings')).length,
    [effectiveEquipment]
  );

  // Memoized 24-week compiled program (with bottleneck rewiring + microStepIndex + Gym/Home mode)
  const program = useMemo(
    () =>
      compileProgram(
        effectiveProfile,
        state.dayScheduleOverride,
        state.exerciseOverrides,
        {
          slotOverrides: state.slotOverrides,
          bandLevels: state.bandLevels,
          microStepIndex: state.microStepIndex,
        }
      ),
    [
      effectiveProfile,
      state.dayScheduleOverride,
      state.exerciseOverrides,
      state.slotOverrides,
      state.bandLevels,
      state.microStepIndex,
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

  const activeReadiness: ReadinessPreset =
    state.readinessOverrides?.[realDateKeyForSelected] ?? 'fresh';
  const needsNeckSafe =
    activeReadiness === 'neck_tight' && effectiveProfile.intensityMode !== 'cervical_safe';
  const dayProfile = useMemo(
    () =>
      needsNeckSafe
        ? { ...effectiveProfile, intensityMode: 'cervical_safe' as const }
        : effectiveProfile,
    [needsNeckSafe, effectiveProfile]
  );

  // Base un-overridden single day computed lazily only when an exercise modal with a prescription is open
  const baseDayForModal = useMemo(() => {
    if (!modalTarget?.prescriptionId || modalTarget.footballTemplateId) return null;
    return compileSingleDay(
      dayProfile,
      state.currentWeek,
      selectedDayIndex,
      effectiveDayScheduleOverride,
      {},
      {
        bandLevels: state.bandLevels,
        microStepIndex: state.microStepIndex,
      }
    );
  }, [
    modalTarget?.prescriptionId,
    modalTarget?.footballTemplateId,
    dayProfile,
    state.currentWeek,
    selectedDayIndex,
    effectiveDayScheduleOverride,
    state.bandLevels,
    state.microStepIndex,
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

  const prevWeekPlan = useMemo(() => {
    if (state.currentWeek <= 1) return null;
    return program.weeks.find((w) => w.weekNumber === state.currentWeek - 1) ?? null;
  }, [program, state.currentWeek]);

  const skippedRecord = state.skippedDays?.[realDateKeyForSelected];
  const weekSkippedCount = useMemo(
    () => countSkippedInWeek(state.skippedDays, state.currentWeek),
    [state.skippedDays, state.currentWeek]
  );
  const repeatWeekKey = `w${state.currentWeek}`;
  const repeatWeekPromptDismissed = (state.dismissedRepeatWeekKeys ?? []).includes(
    repeatWeekKey
  );
  const skipDayOptions = useMemo(
    () => buildSkipDayOptions(schedule, selectedDayIndex, realDateKeyForSelected),
    [schedule, selectedDayIndex, realDateKeyForSelected]
  );

  const dayPlan = currentWeekPlan.days[selectedDayIndex];

  // One-day override & today-only readiness preset compile strictly for the selected weekday
  const effectiveDayPlan = useMemo(() => {
    const baseDay =
      !tempOverrideSlot && !needsNeckSafe
        ? dayPlan
        : compileSingleDay(
            dayProfile,
            state.currentWeek,
            selectedDayIndex,
            effectiveDayScheduleOverride,
            state.exerciseOverrides,
            {
              slotOverrides: state.slotOverrides,
              bandLevels: state.bandLevels,
              microStepIndex: state.microStepIndex,
            }
          );

    return applyReadinessToDayPlan(baseDay, activeReadiness);
  }, [
    tempOverrideSlot,
    dayPlan,
    needsNeckSafe,
    activeReadiness,
    dayProfile,
    effectiveDayScheduleOverride,
    state.exerciseOverrides,
    state.slotOverrides,
    state.bandLevels,
    state.microStepIndex,
    state.currentWeek,
    selectedDayIndex,
  ]);

  const activePrimaryBottleneckId = getActiveBottleneck(
    state.profile,
    state.profile.primaryGoal
  );
  const activePrimaryRung =
    state.profile.evaluations[state.profile.primaryGoal]?.currentRung ?? 0;
  const activePrimaryRewire = useMemo(
    () => getBottleneckRewire(state.profile.primaryGoal, activePrimaryBottleneckId),
    [state.profile.primaryGoal, activePrimaryBottleneckId]
  );

  const rawPriorityRecommendation = useMemo(
    () => recommendSkillPriority(effectiveProfile),
    [effectiveProfile]
  );

  useEffect(() => {
    setPriorityDismissed(false);
  }, [state.profile.primaryGoal]);

  const priorityRecommendation: PriorityRecommendation | null =
    priorityDismissed ? null : rawPriorityRecommendation;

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

  const todaySlotType = resolveTodaySlotType(
    schedule,
    todayMeta.index,
    todayMeta.dateKey,
    state.tempDayOverrides
  );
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

  const handleJumpToSkillMap = useCallback((skillId?: SkillId) => {
    if (skillId) {
      setDiagnoseFocusSkillId(skillId);
    }
    setState((prev) => ({ ...prev, activeTab: 'skills' }));
    window.scrollTo(0, 0);
  }, []);

  const handleSetEquipmentProfileMode = useCallback(
    (mode: EquipmentProfileMode) => {
      setState((prev) => ({ ...prev, equipmentProfileMode: mode }));
      showToast(
        mode === 'home' ? 'Home mode: Low Parallettes' : 'Gym mode: Full setup'
      );
    },
    [showToast]
  );

  const handleApplyHspuBlueprint = useCallback(() => {
    const snapshot = stateRef.current;
    setState((prev) => ({
      ...prev,
      currentWeek: 1,
      activeTab: 'today',
      profile: {
        ...prev.profile,
        primaryGoal: 'hspu',
        secondaryGoal: 'press_hs',
        goals: {
          ...prev.profile.goals,
          hspu: { skillId: 'hspu', role: 'primary', priority: 1 },
          press_hs: { skillId: 'press_hs', role: 'secondary', priority: 2 },
          front_lever: { skillId: 'front_lever', role: 'maintenance', priority: 3 },
          back_lever: { skillId: 'back_lever', role: 'maintenance', priority: 4 },
          handstand: { skillId: 'handstand', role: 'gtg', priority: 5 },
          planche: { skillId: 'planche', role: 'gtg', priority: 6 },
          muscle_up: { skillId: 'muscle_up', role: 'gtg', priority: 7 },
        },
        updatedAt: new Date().toISOString(),
      },
      gtgItems: DEFAULT_GTG_ITEMS.map((item) => ({ ...item })),
    }));
    window.scrollTo(0, 0);
    showToast('HSPU Plan applied (Week 1)', () => {
      setState(snapshot);
    });
  }, [showToast]);

  const handleApplyPriority = useCallback(
    (rec: PriorityRecommendation) => {
      const snapshot = stateRef.current;
      setState((prev) => {
        const nextGoals = { ...prev.profile.goals };
        for (const skillId of SKILL_LADDER_ORDER) {
          if (skillId === rec.recommendedPrimary) {
            nextGoals[skillId] = { skillId, role: 'primary', priority: 1 };
          } else if (skillId === rec.recommendedSecondary) {
            nextGoals[skillId] = { skillId, role: 'secondary', priority: 2 };
          } else if (skillId === 'handstand') {
            nextGoals[skillId] = { skillId, role: 'gtg', priority: 5 };
          } else if (
            nextGoals[skillId]?.role === 'primary' ||
            nextGoals[skillId]?.role === 'secondary'
          ) {
            nextGoals[skillId] = { skillId, role: 'maintenance', priority: 3 };
          }
        }
        return {
          ...prev,
          profile: {
            ...prev.profile,
            primaryGoal: rec.recommendedPrimary,
            secondaryGoal: rec.recommendedSecondary,
            goals: nextGoals,
            updatedAt: new Date().toISOString(),
          },
          gtgItems: DEFAULT_GTG_ITEMS.map((item) => ({ ...item })),
        };
      });
      setPriorityDismissed(true);
      showToast(
        `Priority applied: ${SKILL_LADDERS[rec.recommendedPrimary].shortName} + ${SKILL_LADDERS[rec.recommendedSecondary].shortName}`,
        () => {
          setState(snapshot);
          setPriorityDismissed(false);
        }
      );
    },
    [showToast]
  );

  const handleDismissPriority = useCallback(() => {
    setPriorityDismissed(true);
  }, []);

  const handleOpenGoals = useCallback(() => {
    setRequestedSubTab((prev) => ({ tab: 'goals', seq: (prev?.seq ?? 0) + 1 }));
    setState((prev) => ({ ...prev, activeTab: 'plan' }));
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

  // Lightweight session position markers (set-completion bubbles)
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

  const handleSetCoachCheckIn = useCallback(
    (checkIn: CoachCheckIn) => {
      setState((prev) => ({
        ...prev,
        coachCheckIns: {
          ...(prev.coachCheckIns ?? {}),
          [selectedDayLogKey]: checkIn,
        },
      }));
      const label =
        checkIn === 'clean'
          ? 'Clean & Controlled'
          : checkIn === 'form_broke'
            ? 'Form Broke Early'
            : checkIn === 'stuck_limiter'
              ? 'Stuck on Limiter'
              : 'Tightness flagged';
      showToast(`Check-in: ${label}`);
    },
    [selectedDayLogKey, showToast]
  );

  const handleSelectBottleneck = useCallback(
    (skillId: PrimaryGoalId, bottleneckId: BottleneckId) => {
      const snapshot = stateRef.current;
      const opt = getBottleneckOption(skillId, bottleneckId);
      setState((prev) => ({
        ...prev,
        profile: {
          ...prev.profile,
          bottlenecks: {
            ...(prev.profile.bottlenecks ?? {}),
            [skillId]: bottleneckId,
          },
          updatedAt: new Date().toISOString(),
        },
      }));
      showToast(
        `Rewired ${SKILL_LADDERS[skillId].shortName}: ${opt?.shortLabel ?? bottleneckId}`,
        () => {
          setState(snapshot);
        }
      );
    },
    [showToast]
  );

  const handleAdvanceMicroStep = useCallback(
    (skillId: SkillId, rung: number) => {
      const snapshot = stateRef.current;
      const rungData = SKILL_LADDERS[skillId]?.rungs.find((r) => r.rung === rung);
      const maxIndex = Math.max(0, (rungData?.microSteps.length ?? 1) - 1);
      const key = formatMicroStepKey(skillId, rung);
      const currentIdx = Math.min(maxIndex, snapshot.microStepIndex?.[key] ?? 0);

      if (currentIdx >= maxIndex) {
        showToast('Final micro-step reached — ready for Gate test!');
        return;
      }

      const nextIdx = currentIdx + 1;
      setState((prev) => ({
        ...prev,
        microStepIndex: {
          ...(prev.microStepIndex ?? {}),
          [key]: nextIdx,
        },
      }));
      showToast(
        `${SKILL_LADDERS[skillId].shortName} R${rung} → Step ${nextIdx + 1}/${maxIndex + 1}`,
        () => {
          setState(snapshot);
        }
      );
    },
    [showToast]
  );

  const handleStepDownMicroStep = useCallback(
    (skillId: SkillId, rung: number) => {
      const snapshot = stateRef.current;
      const key = formatMicroStepKey(skillId, rung);
      const currentIdx = Math.max(0, snapshot.microStepIndex?.[key] ?? 0);
      const rungData = SKILL_LADDERS[skillId]?.rungs.find((r) => r.rung === rung);
      const total = rungData?.microSteps.length ?? 1;

      if (currentIdx <= 0) {
        showToast('Already on Step 1 — hold leverage or check prerequisites');
        return;
      }

      const nextIdx = currentIdx - 1;
      setState((prev) => ({
        ...prev,
        microStepIndex: {
          ...(prev.microStepIndex ?? {}),
          [key]: nextIdx,
        },
      }));
      showToast(
        `${SKILL_LADDERS[skillId].shortName} R${rung} → Step ${nextIdx + 1}/${total}`,
        () => {
          setState(snapshot);
        }
      );
    },
    [showToast]
  );

  const handleStepDownPrimaryMicroStep = useCallback(() => {
    const primarySkill = stateRef.current.profile.primaryGoal;
    const primaryRung =
      stateRef.current.profile.evaluations[primarySkill]?.currentRung ?? 0;
    handleStepDownMicroStep(primarySkill, primaryRung);
  }, [handleStepDownMicroStep]);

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

  const handleAddGtGItemBySkill = useCallback(
    (skillId: SkillId) => {
      const ladder = SKILL_LADDERS[skillId];
      if (!ladder) return;
      const curRung = stateRef.current.profile.evaluations[skillId]?.currentRung ?? 0;
      const rungData =
        ladder.rungs.find((r) => r.rung === curRung) ?? ladder.rungs[0];
      if (!rungData) return;

      const ev = stateRef.current.profile.evaluations[skillId];
      const baseMax = rungData.isIsometric
        ? ev?.maxHoldSec && ev.maxHoldSec > 0
          ? ev.maxHoldSec
          : Math.max(6, Math.round((rungData.targetHoldSec ?? 12) * 0.65))
        : ev?.maxReps && ev.maxReps > 0
          ? ev.maxReps
          : Math.max(1, Math.round((rungData.targetReps ?? 4) * 0.7));
      const dosed = calculatePrilepin(
        baseMax,
        rungData.isIsometric,
        'grease_the_groove'
      );
      const targetValue = dosed.perSetTarget;

      setState((prev) => {
        const newItem: GtGSkillItem = {
          id: `gtg_${rungData.exerciseId}_${Date.now()}`,
          skillId,
          exerciseId: rungData.exerciseId,
          label: rungData.label,
          isIsometric: rungData.isIsometric,
          dailyTargetSets: rungData.isIsometric ? 5 : 4,
          targetHoldSec: rungData.isIsometric ? targetValue : undefined,
          targetReps: rungData.isIsometric ? undefined : targetValue,
          spacingHint: 'Space sets ≥ 45–60 min apart',
          maxRpe: 6,
          cue: rungData.isIsometric
            ? `${targetValue}s crisp hold (~55% max) — stop fresh.`
            : `${targetValue} smooth rep${targetValue > 1 ? 's' : ''} — never struggle.`,
          enabled: true,
        };
        return {
          ...prev,
          gtgItems: [...prev.gtgItems, newItem],
        };
      });
      showToast(`Added ${rungData.label}`);
    },
    [showToast]
  );

  const handleRegressMuSingle = useCallback(
    (itemId: string) => {
      handleRegressGtGItem(
        itemId,
        'mu_high_pull',
        'Explosive Chest-to-Bar High Pulls',
        2
      );
    },
    [handleRegressGtGItem]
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
        merged.readyToGraduate = evaluateReadiness(
          skillId,
          merged.currentRung,
          merged.maxHoldSec,
          merged.maxReps,
          prev.profile.benchmarks
        ).readyToGraduate;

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
        };
      });
    },
    [todayMeta.dateKey]
  );

  const handleChangeBandLevel = useCallback(
    (skillId: SkillId, level: BandLevel) => {
      setState((prev) => {
        const existingEval = prev.profile.evaluations[skillId];
        return {
          ...prev,
          bandLevels: {
            ...(prev.bandLevels ?? {}),
            [skillId]: level,
          },
          profile: existingEval
            ? {
                ...prev.profile,
                evaluations: {
                  ...prev.profile.evaluations,
                  [skillId]: {
                    ...existingEval,
                    bandLevel: level,
                  },
                },
                updatedAt: new Date().toISOString(),
              }
            : prev.profile,
        };
      });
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
      setState((prev) => graduateSkill(prev, skillId, toRung));
      showToast(`${SKILL_LADDERS[skillId].shortName} graduated to R${toRung}`, () => {
        setState(snapshot);
      });
    },
    [showToast]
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
    (slotType: 'sa_a' | 'ba_a' | 'football_a' | 'football_b') => {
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
          ? 'Straight-Arm Skills'
          : slotType === 'ba_a'
            ? 'Bent-Arm Strength'
            : slotType === 'football_a'
              ? 'Football Power (45m)'
              : 'Express Leg Rehab (25m)';
      showToast(`1-day change: ${label}`);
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
      showToast('Plan updated');
    },
    [showToast]
  );

  const handleChangeSecondaryGoal = useCallback(
    (goal: PrimaryGoalId | undefined) => {
      setState((prev) => {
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
      showToast('Plan updated');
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
      showToast('Plan updated');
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
        activeTab: 'today',
        selectedDayIndex: dayIndex,
        dayScheduleOverride: {
          ...(prev.dayScheduleOverride ?? {}),
          [dayIndex]: template.slotType,
        },
      }));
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
      const localToday = getLocalDayIndex();
      setState({
        ...result.state,
        selectedDayIndex: localToday,
        lastOpenedDateKey: getLocalDateKey(),
      });
      showToast('Backup restored');
      return { ok: true, message: 'Backup restored & program recompiled.' };
    },
    [showToast]
  );

  const handleResetDefaults = useCallback(() => {
    const fresh = resetState();
    setState({
      ...fresh,
      selectedDayIndex: getLocalDayIndex(),
    });
    showToast('Reset to defaults');
  }, [showToast]);

  const handleSelectReadiness = useCallback(
    (preset: ReadinessPreset) => {
      setState((prev) => ({
        ...prev,
        readinessOverrides: {
          ...(prev.readinessOverrides ?? {}),
          [realDateKeyForSelected]: preset,
        },
      }));
      const msg =
        preset === 'fresh'
          ? 'Readiness: Fresh (100%)'
          : preset === 'tired'
            ? 'Readiness: Tired (-1 set today)'
            : preset === 'tendons_tender'
              ? 'Readiness: Tendon-Easy (-20% SA holds)'
              : 'Readiness: Neck-Safe today';
      showToast(msg);
    },
    [realDateKeyForSelected, showToast]
  );

  const handleUndoSkip = useCallback(() => {
    setState((prev) => undoSkipDay(prev, realDateKeyForSelected));
    showToast('Skip undone — session restored');
  }, [realDateKeyForSelected, showToast]);

  const handleSkipDayMode = useCallback(
    (mode: SkipDayMode) => {
      const snapshot = stateRef.current;
      const dateKey = realDateKeyForSelected;
      setState((prev) =>
        applySkipDayPlan(prev, selectedDayIndex, dateKey, prev.currentWeek, mode)
      );
      setSkipSheetOpen(false);
      showToast(
        mode === 'shift_forward'
          ? 'Shifted week forward (Match days anchored)'
          : mode === 'park_rest'
            ? 'Parked session onto rest day'
            : 'Marked skipped · recovery',
        () => {
          setState(snapshot);
        }
      );
    },
    [realDateKeyForSelected, selectedDayIndex, showToast]
  );

  const handleRepeatWeek = useCallback(() => {
    setState((prev) => {
      const parts = prev.profile.programStartDate.split('-').map(Number);
      const nextStart =
        parts.length === 3 && parts.every((n) => Number.isFinite(n))
          ? getLocalDateKey(new Date(parts[0], parts[1] - 1, parts[2] + 7, 12, 0, 0, 0))
          : prev.profile.programStartDate;
      const dismissed = prev.dismissedRepeatWeekKeys ?? [];
      return {
        ...prev,
        profile: { ...prev.profile, programStartDate: nextStart },
        dismissedRepeatWeekKeys: dismissed.includes(`w${prev.currentWeek}`)
          ? dismissed
          : [...dismissed, `w${prev.currentWeek}`],
      };
    });
    showToast(`Repeating Week ${stateRef.current.currentWeek}`);
  }, [showToast]);

  const handleDismissRepeatWeekPrompt = useCallback(() => {
    setState((prev) => {
      const key = `w${prev.currentWeek}`;
      const existing = prev.dismissedRepeatWeekKeys ?? [];
      if (existing.includes(key)) return prev;
      return {
        ...prev,
        dismissedRepeatWeekKeys: [...existing, key],
      };
    });
  }, []);

  const handleStepDownMicroStepForSkill = useCallback(
    (skillId: SkillId, rung: number) => {
      const key = formatMicroStepKey(skillId, rung);
      setState((prev) => {
        const cur = prev.microStepIndex?.[key] ?? 0;
        const next = Math.max(0, cur - 1);
        return {
          ...prev,
          microStepIndex: { ...(prev.microStepIndex ?? {}), [key]: next },
        };
      });
      showToast('Stepped down 1 micro-step');
    },
    [showToast]
  );

  const handleCycleBandLevel = useCallback(
    (skillId: SkillId) => {
      const order: BandLevel[] = ['heavy', 'medium', 'light', 'none'];
      let nextLabel = 'medium';
      setState((prev) => {
        const existingEval = prev.profile.evaluations[skillId];
        const cur = prev.bandLevels?.[skillId] ?? existingEval?.bandLevel ?? 'medium';
        const next = order[(order.indexOf(cur) + 1) % order.length];
        nextLabel = next;
        return {
          ...prev,
          bandLevels: { ...(prev.bandLevels ?? {}), [skillId]: next },
          profile: existingEval
            ? {
                ...prev.profile,
                evaluations: {
                  ...prev.profile.evaluations,
                  [skillId]: {
                    ...existingEval,
                    bandLevel: next,
                  },
                },
                updatedAt: new Date().toISOString(),
              }
            : prev.profile,
        };
      });
      showToast(`Band set to ${nextLabel}`);
    },
    [showToast]
  );

  // Live-derived modal prescription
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
    if (!modalTarget?.prescriptionId || !baseDayForModal) return null;
    return (
      baseDayForModal.prescriptions.find((p) => p.id === modalTarget.prescriptionId)?.exerciseId ??
      baseDayForModal.warmup?.find((p) => p.id === modalTarget.prescriptionId)?.exerciseId ??
      baseDayForModal.cooldown?.find((p) => p.id === modalTarget.prescriptionId)?.exerciseId ??
      null
    );
  }, [modalTarget, baseDayForModal]);

  const activeModalExerciseId =
    liveModalPrescription?.exerciseId ?? modalTarget?.exerciseId ?? null;
  const modalExercise = activeModalExerciseId
    ? EXERCISE_DB[activeModalExerciseId] ?? null
    : null;

  const applyPrescriptionSwap = useCallback(
    (targetExerciseId: string, label: string) => {
      if (!modalTarget) return;
      const rx = liveModalPrescription;
      const rxId = modalTarget.prescriptionId;
      const slotKey = rx ? `${effectiveDayPlan.slotType}_${rx.blockLabel}` : null;
      const isBackToBase = Boolean(
        baseModalExerciseId && targetExerciseId === baseModalExerciseId
      );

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
    [
      modalTarget,
      liveModalPrescription,
      effectiveDayPlan.slotType,
      baseModalExerciseId,
      applyScope,
      showToast,
    ]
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

  const modalSkillId = liveModalPrescription?.skillId ?? modalExercise?.skillId;
  const modalRung =
    liveModalPrescription?.rung ??
    (modalSkillId && modalExercise
      ? SKILL_LADDERS[modalSkillId]?.rungs.find(
          (r) => r.exerciseId === modalExercise.id
        )?.rung
      : undefined);

  const modalMicroStepInfo = useMemo(() => {
    if (!modalSkillId || modalRung === undefined) return undefined;
    return getActiveMicroStep(state, modalSkillId, modalRung);
  }, [state, modalSkillId, modalRung]);

  const lateralSwaps: ExerciseLateralSwap[] = useMemo(() => {
    if (!modalExercise || modalTarget?.footballTemplateId) return [];
    const ids = getLateralSwaps(modalExercise.id, effectiveEquipment);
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
    effectiveEquipment,
    applyPrescriptionSwap,
  ]);

  const cervicalSwapDef =
    modalExercise?.cervicalSafeSwapId
      ? EXERCISE_DB[modalExercise.cervicalSafeSwapId] ?? null
      : null;

  const tendonDots = useMemo(
    () =>
      computeTendonFreshness(
        schedule,
        selectedDayIndex,
        effectiveDayPlan,
        activeReadiness,
        state.gtgItems
      ),
    [schedule, selectedDayIndex, effectiveDayPlan, activeReadiness, state.gtgItems]
  );

  const tendonReadinessSummary = useMemo(
    () => getTendonReadiness(schedule, selectedDayIndex, currentWeekPlan.isDeload),
    [schedule, selectedDayIndex, currentWeekPlan.isDeload]
  );
  const hasTendonCaution =
    tendonReadinessSummary.tendonsTone === 'caution' ||
    tendonReadinessSummary.freshnessTone === 'caution';

  return (
    <div className="min-h-[100dvh] w-full bg-[#080A0D] text-slate-100">
      <div className="mx-auto flex min-h-[100dvh] w-full max-w-[430px] flex-col">
        <HeaderBar
          phaseNumber={currentWeekPlan.phaseNumber}
          weekNumber={currentWeekPlan.weekNumber}
          isDeload={currentWeekPlan.isDeload}
          onOpenProgram={() => {
            tickHaptic(12);
            handleSelectTab('plan');
          }}
          intensityMode={state.profile.intensityMode}
          activeReadiness={activeReadiness}
          equipmentProfileMode={equipmentProfileMode}
          onOpenSessionSetup={() => {
            tickHaptic(12);
            setSessionSetupOpen(true);
          }}
        />

        <main className="flex-1 px-4 pt-3 pb-28">
          {state.activeTab === 'today' && (
            <TodayView
              weekPlan={currentWeekPlan}
              prevWeekPlan={prevWeekPlan}
              selectedDayIndex={selectedDayIndex}
              todayIndex={todayMeta.index}
              dayPlan={effectiveDayPlan}
              schedule={schedule}
              primaryGoal={state.profile.primaryGoal}
              activeRungForPrimary={activePrimaryRung}
              intensityMode={state.profile.intensityMode}
              activeReadiness={activeReadiness}
              skippedRecord={skippedRecord}
              weekSkippedCount={weekSkippedCount}
              repeatWeekPromptDismissed={repeatWeekPromptDismissed}
              activeBandLevels={state.bandLevels}
              workoutLog={state.workoutLogs[selectedDayLogKey]}
              coachCheckIn={state.coachCheckIns?.[selectedDayLogKey]}
              physioChecks={state.physioChecks?.[selectedDayLogKey]}
              exerciseOverrides={state.exerciseOverrides}
              slotOverrides={state.slotOverrides}
              tempDayOverrideActive={Boolean(tempOverrideSlot)}
              gtgItems={state.gtgItems}
              gtgLogs={todayGtgLogs}
              gtgOverrideFull={isGtgFullOverrideToday}
              gtgHint={activePrimaryRewire.gtgHint}
              onSelectDay={handleSelectDay}
              onOpenSwapper={() => setSwapperOpen(true)}
              onOpenSkipSheet={() => setSkipSheetOpen(true)}
              onUndoSkip={handleUndoSkip}
              onRepeatWeek={handleRepeatWeek}
              onDismissRepeatWeekPrompt={handleDismissRepeatWeekPrompt}
              onCycleBandLevel={handleCycleBandLevel}
              onStepDownMicroStepForSkill={handleStepDownMicroStepForSkill}
              onTrainAnyway={
                state.currentWeek === activeTrainingWeek ? handleTrainAnyway : undefined
              }
              onClearTempDayOverride={handleClearTempDayOverride}
              onToggleSet={handleToggleSet}
              onTogglePhysio={handleTogglePhysio}
              onSetCoachCheckIn={handleSetCoachCheckIn}
              onOpenSkillMap={handleJumpToSkillMap}
              onAdvanceMicroStep={handleAdvanceMicroStep}
              onStepDownMicroStep={handleStepDownPrimaryMicroStep}
              onApplyIntensityMode={handleApplyIntensityMode}
              onToggleGtgOverrideFull={handleToggleGtgFullOverride}
              onToggleGtgMicroSet={handleToggleMicroSetAt}
              onOpenEditGtg={() => setGtgEditOpen(true)}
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

          {state.activeTab === 'plan' && (
            <Suspense fallback={<ViewFallback />}>
              <PlanView
                program={program}
                profile={state.profile}
                equipmentProfileMode={equipmentProfileMode}
                currentWeek={state.currentWeek}
                todayIndex={todayMeta.index}
                schedule={schedule}
                hasScheduleOverride={hasScheduleOverride}
                gateChecks={state.gateChecks ?? {}}
                ignoredInterferenceIds={state.ignoredInterferenceIds ?? []}
                libraryCount={visibleLibraryCount}
                nextCycleRecommendation={nextCycleRecommendation}
                priorityRecommendation={priorityRecommendation}
                onApplyPriority={handleApplyPriority}
                onDismissPriority={handleDismissPriority}
                onUpdateEvaluation={handleUpdateEvaluation}
                requestedSubTab={requestedSubTab}
                onSetEquipmentProfileMode={handleSetEquipmentProfileMode}
                onApplyCuratedTrack={handleApplyCuratedTrack}
                onApplyHspuBlueprint={handleApplyHspuBlueprint}
                onSelectWeek={(weekNum) => {
                  setState((prev) => ({ ...prev, currentWeek: weekNum }));
                  showToast(`Week ${weekNum} selected`);
                }}
                onOpenWeekInToday={(weekNum) => {
                  setState((prev) => ({
                    ...prev,
                    currentWeek: weekNum,
                    activeTab: 'today',
                  }));
                  window.scrollTo(0, 0);
                }}
                onJumpToSkillMap={handleJumpToSkillMap}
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
                onOpenExercise={(
                  exerciseId,
                  prescription = null,
                  accent,
                  footballTemplateId
                ) => {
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

          {state.activeTab === 'skills' && (
            <Suspense fallback={<ViewFallback />}>
              <SkillMapView
                state={state}
                initialFocusSkillId={diagnoseFocusSkillId}
                libraryCount={visibleLibraryCount}
                canInstall={Boolean(installPrompt)}
                priorityRecommendation={priorityRecommendation}
                onOpenGoals={handleOpenGoals}
                onInstallApp={() => void handleInstallApp()}
                onOpenLibrary={() => {
                  setReturnToLibrary(false);
                  setLibraryMounted(true);
                  setLibraryOpen(true);
                }}
                onSelectBottleneck={handleSelectBottleneck}
                onAdvanceMicroStep={handleAdvanceMicroStep}
                onStepDownMicroStep={handleStepDownMicroStep}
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

        <SessionSetupSheet
          isOpen={sessionSetupOpen}
          onClose={() => setSessionSetupOpen(false)}
          activeReadiness={activeReadiness}
          onSelectReadiness={handleSelectReadiness}
          tendonDots={tendonDots}
          hasCaution={hasTendonCaution}
          onOpenSwapper={() => setSwapperOpen(true)}
          intensityMode={state.profile.intensityMode}
          onSelectIntensityMode={handleApplyIntensityMode}
          equipmentProfileMode={equipmentProfileMode}
          onSetEquipmentProfileMode={handleSetEquipmentProfileMode}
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
          microStepInfo={modalMicroStepInfo}
          onAdvanceMicroStep={
            modalSkillId && modalRung !== undefined
              ? () => handleAdvanceMicroStep(modalSkillId, modalRung)
              : undefined
          }
          onGraduateSkill={handleGraduateSkill}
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

        <SkipDaySheet
          open={skipSheetOpen}
          dayName={DAY_NAMES_SHORT[selectedDayIndex]}
          sessionTitle={effectiveDayPlan.title}
          options={skipDayOptions}
          onClose={() => setSkipSheetOpen(false)}
          onSelectMode={handleSkipDayMode}
        />

        {gtgEditOpen && (
          <Suspense fallback={null}>
            <GtGEditModal
              isOpen={gtgEditOpen}
              onClose={() => setGtgEditOpen(false)}
              items={state.gtgItems}
              onAddItem={handleAddGtGItemBySkill}
              onRemoveItem={handleRemoveGtGItem}
              onToggleEnabled={handleToggleGtGEnabled}
              onMoveItem={handleMoveGtGItem}
              onRegressMuSingle={handleRegressMuSingle}
            />
          </Suspense>
        )}

        {libraryMounted && (
          <Suspense fallback={null}>
            <ExerciseLibrarySheet
              isOpen={libraryOpen && !modalTarget}
              onClose={() => {
                setLibraryOpen(false);
                setReturnToLibrary(false);
              }}
              exercises={EXERCISE_LIST}
              enabledEquipment={effectiveEquipment}
              pinnedExerciseIds={state.pinnedExerciseIds ?? []}
              onSelectExercise={(id) => {
                setReturnToLibrary(true);
                setModalTarget({ exerciseId: id, prescriptionId: null });
              }}
            />
          </Suspense>
        )}

        {/* Non-intrusive SW Update Pill */}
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

        {/* Interactive Toast anchored cleanly above BottomNav so it never occludes the Mon–Sun strip */}
        {toast && (
          <div
            role="status"
            aria-live="polite"
            style={{
              bottom: `calc(env(safe-area-inset-bottom, 0px) + ${swUpdateReady ? 126 : 76}px)`,
            }}
            className="pointer-events-auto fixed left-1/2 z-40 flex max-w-[92vw] -translate-x-1/2 items-center gap-1.5 rounded-full border border-sa/40 bg-surface-raised/95 py-1 pl-4 pr-1 text-xs font-semibold text-ink shadow-xl backdrop-blur-md"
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
