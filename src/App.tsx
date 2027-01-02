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
import {
  SKILL_LADDERS,
  SKILL_LADDER_ORDER,
  getEffectiveLadderRungs,
} from './data/skillLadders';
import {
  analyzeWeeklySchedule,
  applyCuratedTrack,
  getLateralSwaps,
  getNextCycleRecommendation,
  graduateSkill,
  recommendSkillPriority,
  resolveTodaySlotType,
  type PriorityRecommendation,
} from './engine/analytics';
import {
  getActiveBottleneck,
  getActiveMicroStep,
  getBottleneckOption,
  getBottleneckRewire,
} from './engine/bottleneckEngine';
import {
  applyFormFault,
  deriveCoachPlan,
  getTrackedSkillIds,
  recordStrengthSignal,
  stepSkillRail,
} from './engine/coachIntelligence';
import { calculatePrilepin, evaluateReadiness } from './engine/prilepin';
import {
  compileProgram,
  compileSingleDay,
  compileSingleDayWithMeta,
  getEffectiveDaySlot,
  type AutoAdjustment,
} from './engine/programCompiler';
import {
  applyReadinessToDayPlan,
  applySkipDayPlan,
  buildSkipDayOptions,
  computeTendonFreshness,
  countSkippedInWeek,
  getSmartGtgRotation,
  undoSkipDay,
} from './engine/sessionCoach';
import type {
  AthleteBenchmarks,
  BandLevel,
  BottleneckId,
  CoachCheckIn,
  CoachPlan,
  CuratedTrack,
  DayIndex,
  DaySlotType,
  EquipmentProfileMode,
  EquipmentTag,
  ExercisePrescription,
  FootballTemplate,
  FormFaultId,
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

// Lazy-load secondary tabs & Library / GtG / Playbook modals for fast Android cold start
const PlanView = lazy(() => import('./views/PlanView'));
const SkillMapView = lazy(() => import('./views/SkillMapView'));
const ExerciseLibrarySheet = lazy(() => import('./components/ExerciseLibrarySheet'));
const GtGEditModal = lazy(() => import('./components/GtGEditModal'));
const PlaybookSheet = lazy(() => import('./components/PlaybookSheet'));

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

function formatAutoAdjustmentSuffix(adj: AutoAdjustment): string {
  const shortName = EXERCISE_DB[adj.toId]?.shortName ?? adj.toId;
  const tag = adj.reason.toLowerCase().includes('duplicate')
    ? 'to avoid duplicate'
    : 'to balance pair';
  return `Adjusted ${adj.slot} to ${shortName} ${tag}`;
}

function diffAutoAdjustments(
  prevAdjs: AutoAdjustment[],
  nextAdjs: AutoAdjustment[]
): AutoAdjustment[] {
  const prevKeys = new Set(prevAdjs.map((a) => `${a.slot}:${a.toId}`));
  return nextAdjs.filter((a) => !prevKeys.has(`${a.slot}:${a.toId}`));
}

function stripSkillOverrides(
  overrides: Record<string, string> | undefined,
  skillId: SkillId
): Record<string, string> {
  const next: Record<string, string> = {};
  for (const [key, exId] of Object.entries(overrides ?? {})) {
    if (EXERCISE_DB[exId]?.skillId !== skillId) {
      next[key] = exId;
    }
  }
  return next;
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
  const liveModalPrescriptionRef = useRef<ExercisePrescription | null>(null);
  const [applyScope, setApplyScope] = useState<'week' | 'phase'>('week');
  const [rungSwapScope, setRungSwapScope] = useState<'today' | 'path'>('path');
  const [swapperOpen, setSwapperOpen] = useState(false);
  const [skipSheetOpen, setSkipSheetOpen] = useState(false);
  const [sessionSetupOpen, setSessionSetupOpen] = useState(false);
  const [playbookOpen, setPlaybookOpen] = useState(false);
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

  // Memoized 24-week compiled program (with bottleneck rewiring + microStepIndex + skillStrength + Gym/Home mode)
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
          skillStrength: state.skillStrength,
        }
      ),
    [
      effectiveProfile,
      state.dayScheduleOverride,
      state.exerciseOverrides,
      state.slotOverrides,
      state.bandLevels,
      state.microStepIndex,
      state.skillStrength,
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
        skillStrength: state.skillStrength,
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
    state.skillStrength,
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
      !tempOverrideSlot && !needsNeckSafe && activeReadiness !== 'tendons_tender'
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
              skillStrength: state.skillStrength,
              readiness: activeReadiness,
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
    state.skillStrength,
    state.currentWeek,
    selectedDayIndex,
  ]);

  const getDayAutoAdjustments = useCallback(
    (candidateState: PersistedState): AutoAdjustment[] => {
      const mode: EquipmentProfileMode = candidateState.equipmentProfileMode ?? 'gym';
      const eq =
        mode === 'home'
          ? [...HOME_EQUIPMENT]
          : candidateState.profile.equipmentAvailable;
      const baseProfile =
        mode === 'home'
          ? { ...candidateState.profile, equipmentAvailable: eq }
          : candidateState.profile;
      const tempSlot =
        candidateState.currentWeek === activeTrainingWeek
          ? candidateState.tempDayOverrides?.[realDateKeyForSelected]
          : undefined;
      const dayOverride = tempSlot
        ? {
            ...(candidateState.dayScheduleOverride ?? {}),
            [selectedDayIndex]: tempSlot,
          }
        : candidateState.dayScheduleOverride;
      const readiness: ReadinessPreset =
        candidateState.readinessOverrides?.[realDateKeyForSelected] ?? 'fresh';
      const profile =
        readiness === 'neck_tight' && baseProfile.intensityMode !== 'cervical_safe'
          ? { ...baseProfile, intensityMode: 'cervical_safe' as const }
          : baseProfile;

      return compileSingleDayWithMeta(
        profile,
        candidateState.currentWeek,
        selectedDayIndex,
        dayOverride,
        candidateState.exerciseOverrides,
        {
          slotOverrides: candidateState.slotOverrides,
          bandLevels: candidateState.bandLevels,
          microStepIndex: candidateState.microStepIndex,
          skillStrength: candidateState.skillStrength,
        }
      ).autoAdjustments;
    },
    [activeTrainingWeek, realDateKeyForSelected, selectedDayIndex]
  );

  const allCoachPlans = useMemo<Partial<Record<SkillId, CoachPlan>>>(() => {
    const plans: Partial<Record<SkillId, CoachPlan>> = {};
    for (const skillId of getTrackedSkillIds()) {
      plans[skillId] = deriveCoachPlan(state, skillId);
    }
    return plans;
  }, [state]);

  const primaryCoachPlan = useMemo<CoachPlan>(
    () =>
      allCoachPlans[state.profile.primaryGoal] ??
      deriveCoachPlan(state, state.profile.primaryGoal),
    [allCoachPlans, state]
  );

  const todayCoachPlan = useMemo<CoachPlan>(() => {
    const slotPriority: Record<string, number> = {
      A1: 0,
      A2: 1,
      B1: 2,
      B2: 3,
      C1: 4,
      C2: 5,
    };
    const orderedSkills: SkillId[] = [];
    const seen = new Set<SkillId>();
    const sortedRx = [...effectiveDayPlan.prescriptions].sort(
      (a, b) => (slotPriority[a.blockLabel] ?? 99) - (slotPriority[b.blockLabel] ?? 99)
    );
    for (const rx of sortedRx) {
      if (rx.skillId && !seen.has(rx.skillId)) {
        seen.add(rx.skillId);
        orderedSkills.push(rx.skillId);
      }
    }
    const bridgePlan = orderedSkills
      .map((skillId) => allCoachPlans[skillId])
      .find((plan): plan is CoachPlan => plan?.mode === 'bridge');
    if (bridgePlan) return bridgePlan;

    const readyPlan = orderedSkills
      .map((skillId) => allCoachPlans[skillId])
      .find((plan): plan is CoachPlan => plan?.mode === 'ready_to_advance');
    if (readyPlan) return readyPlan;

    return primaryCoachPlan;
  }, [effectiveDayPlan.prescriptions, allCoachPlans, primaryCoachPlan]);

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

  const gtgIncludeItemIdsForSelectedDay = useMemo(() => {
    const prefix = `${realDateKeyForSelected}:`;
    return (state.gtgIncludeOverrideKeys ?? [])
      .filter((k) => k.startsWith(prefix))
      .map((k) => k.slice(prefix.length));
  }, [state.gtgIncludeOverrideKeys, realDateKeyForSelected]);

  const gtgIncludeItemIdsToday = useMemo(() => {
    const prefix = `${todayMeta.dateKey}:`;
    return (state.gtgIncludeOverrideKeys ?? [])
      .filter((k) => k.startsWith(prefix))
      .map((k) => k.slice(prefix.length));
  }, [state.gtgIncludeOverrideKeys, todayMeta.dateKey]);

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
          getSmartGtgRotation(
            i,
            todaySlotType,
            isDeload,
            isGtgFullOverrideToday,
            gtgIncludeItemIdsToday.includes(i.id)
          ).effectiveSets,
        0
      );
    const remaining = Math.max(0, effectiveTarget - todayGtgLogs.length);
    return {
      gtgBadgeCount: remaining,
      gtgComplete: effectiveTarget > 0 && todayGtgLogs.length >= effectiveTarget,
    };
  }, [
    state.gtgItems,
    currentWeekPlan.isDeload,
    todaySlotType,
    isGtgFullOverrideToday,
    gtgIncludeItemIdsToday,
    todayGtgLogs,
  ]);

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
  const handleToggleClosedLegMode = useCallback(() => {
    const snapshot = stateRef.current;
    const currentlyClosed = snapshot.profile.closedLegMode !== false;
    const nextClosed = !currentlyClosed;
    setState((prev) => ({
      ...prev,
      profile: {
        ...prev.profile,
        closedLegMode: nextClosed,
        updatedAt: new Date().toISOString(),
      },
    }));
    showToast(
      nextClosed
        ? 'Closed-Leg Path ON — straddle skipped'
        : 'Closed-Leg Path OFF — standard ladders',
      () => setState(snapshot)
    );
  }, [showToast]);

  const handleToggleGtgIncludeItem = useCallback(
    (itemId: string) => {
      const key = `${realDateKeyForSelected}:${itemId}`;
      setState((prev) => {
        const cur = prev.gtgIncludeOverrideKeys ?? [];
        const exists = cur.includes(key);
        const next = exists ? cur.filter((k) => k !== key) : [...cur, key];
        return { ...prev, gtgIncludeOverrideKeys: next };
      });
    },
    [realDateKeyForSelected]
  );

  const handleSelectFormFault = useCallback(
    (skillId: SkillId, fault: FormFaultId) => {
      const snapshot = stateRef.current;
      const { nextState, meta } = applyFormFault(snapshot, skillId, fault, {
        timestampMs: Date.now(),
        dateKey: todayMetaRef.current.dateKey,
      });
      setState(nextState);
      showToast(
        fault === 'wrists_tendons'
          ? 'Tendon rule cue pinned (strength score unchanged)'
          : `Focus cue pinned: ${meta.label}`,
        () => setState(snapshot)
      );
    },
    [showToast]
  );

  const handleClearFormCue = useCallback((skillId: SkillId) => {
    setState((prev) => {
      if (!prev.activeFormCue?.[skillId]) return prev;
      const next = { ...(prev.activeFormCue ?? {}) };
      delete next[skillId];
      return {
        ...prev,
        activeFormCue: Object.keys(next).length > 0 ? next : undefined,
      };
    });
  }, []);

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
      const nowMs = Date.now();
      setState((prev) => {
        const existingDay = prev.workoutLogs[selectedDayLogKey] ?? {
          dateKey: selectedDayLogKey,
          slotType: effectiveDayPlan.slotType,
          weekNumber: currentWeekPlan.weekNumber,
          phaseNumber: currentWeekPlan.phaseNumber,
          completed: false,
          sets: {},
          updatedAtMs: nowMs,
        };

        const existingEntries = existingDay.sets[rx.id] ?? [];
        const match = existingEntries.find((e) => e.setIndex === setIndex);
        const nextCompleted = !(match?.completed ?? false);

        let prevDoneCount = 0;
        for (let i = 0; i < rx.sets; i++) {
          if (existingEntries.find((e) => e.setIndex === i)?.completed) prevDoneCount++;
        }

        const nextEntry: SetLogEntry = {
          exerciseId: rx.exerciseId,
          prescriptionId: rx.id,
          setIndex,
          completed: nextCompleted,
          holdSec: rx.targetHoldSec,
          reps: rx.targetReps,
          timestampMs: nowMs,
        };

        const filtered = existingEntries.filter((e) => e.setIndex !== setIndex);
        const nextEntries = [...filtered, nextEntry].sort((a, b) => a.setIndex - b.setIndex);
        const updatedSets = {
          ...existingDay.sets,
          [rx.id]: nextEntries,
        };

        let nextDoneCount = 0;
        for (let i = 0; i < rx.sets; i++) {
          if (nextEntries.find((e) => e.setIndex === i)?.completed) nextDoneCount++;
        }

        const allDone = effectiveDayPlan.prescriptions.every((p) => {
          const list = updatedSets[p.id] ?? [];
          let count = 0;
          for (let i = 0; i < p.sets; i++) {
            if (list.find((e) => e.setIndex === i)?.completed) count++;
          }
          return count >= p.sets;
        });

        const nextState: PersistedState = {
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
              updatedAtMs: nowMs,
            },
          },
        };

        const alreadyRecorded = rx.skillId
          ? (prev.skillStrength?.[rx.skillId]?.recentSignals ?? []).some(
              (s) =>
                s.type === 'sets_complete' &&
                s.dateKey === selectedDayLogKey &&
                s.note === rx.id
            )
          : true;

        if (
          rx.skillId &&
          nextCompleted &&
          prevDoneCount < rx.sets &&
          nextDoneCount === rx.sets &&
          !alreadyRecorded
        ) {
          return recordStrengthSignal(nextState, rx.skillId, 'sets_complete', {
            timestampMs: nowMs,
            dateKey: selectedDayLogKey,
            note: rx.id,
          });
        }

        return nextState;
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
      const nowMs = Date.now();
      setState((prev) => {
        const prevCheckIn = prev.coachCheckIns?.[selectedDayLogKey];
        const nextState: PersistedState = {
          ...prev,
          coachCheckIns: {
            ...(prev.coachCheckIns ?? {}),
            [selectedDayLogKey]: checkIn,
          },
        };
        if (prevCheckIn === checkIn) {
          return nextState;
        }
        const signalType =
          checkIn === 'easy'
            ? 'easy'
            : checkIn === 'clean'
              ? 'clean_session'
              : checkIn === 'form_broke'
                ? 'form_broke'
                : checkIn === 'tight'
                  ? 'tissue_tight'
                  : null;
        if (!signalType) {
          return nextState;
        }
        return recordStrengthSignal(
          nextState,
          nextState.profile.primaryGoal,
          signalType,
          {
            timestampMs: nowMs,
            dateKey: selectedDayLogKey,
            note: `check_in:${checkIn}`,
          }
        );
      });
      const label =
        checkIn === 'easy'
          ? 'Too Easy'
          : checkIn === 'clean'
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

  const handleStepSkillRail = useCallback(
    (skillId: SkillId, direction: -1 | 1) => {
      const snapshot = stateRef.current;
      const result = stepSkillRail(snapshot, skillId, direction, {
        timestampMs: Date.now(),
        dateKey: todayMetaRef.current.dateKey,
      });

      if (!result.changed) {
        showToast(result.reason ?? 'At boundary');
        return;
      }

      const newAdjs = diffAutoAdjustments(
        getDayAutoAdjustments(snapshot),
        getDayAutoAdjustments(result.nextState)
      );

      setState(result.nextState);

      if (result.crossedRung) {
        const liveRx = liveModalPrescriptionRef.current;
        setModalTarget((prev) => {
          if (!prev) return null;
          const prevExSkill = EXERCISE_DB[prev.exerciseId]?.skillId;
          const matchesPrescription =
            prev.prescriptionId !== null &&
            (liveRx?.skillId === skillId || prevExSkill === skillId);
          const matchesDirect =
            prev.prescriptionId === null && prev.exerciseId === result.prevExerciseId;
          if (matchesPrescription || matchesDirect) {
            return { ...prev, exerciseId: result.nextExerciseId };
          }
          return prev;
        });
      }

      const msg =
        newAdjs.length > 0
          ? `${result.summary} · ${formatAutoAdjustmentSuffix(newAdjs[0])}`
          : result.summary;

      showToast(msg, () => {
        setState(snapshot);
        if (result.crossedRung) {
          setModalTarget((prev) =>
            prev && prev.exerciseId === result.nextExerciseId
              ? { ...prev, exerciseId: result.prevExerciseId }
              : prev
          );
        }
      });
    },
    [getDayAutoAdjustments, showToast]
  );

  const handleStepUpSkill = useCallback(
    (skillId: SkillId) => {
      handleStepSkillRail(skillId, 1);
    },
    [handleStepSkillRail]
  );

  const handleAdvanceMicroStep = useCallback(
    (skillId: SkillId, _rung: number) => {
      handleStepSkillRail(skillId, 1);
    },
    [handleStepSkillRail]
  );

  const handleStepDownMicroStep = useCallback(
    (skillId: SkillId, _rung: number) => {
      handleStepSkillRail(skillId, -1);
    },
    [handleStepSkillRail]
  );

  const handleStepDownPrimaryMicroStep = useCallback(() => {
    handleStepSkillRail(stateRef.current.profile.primaryGoal, -1);
  }, [handleStepSkillRail]);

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
      const nowMs = Date.now();
      setState((prev) => {
        const prevPreset = prev.readinessOverrides?.[realDateKeyForSelected] ?? 'fresh';
        const nextState: PersistedState = {
          ...prev,
          readinessOverrides: {
            ...(prev.readinessOverrides ?? {}),
            [realDateKeyForSelected]: preset,
          },
        };
        if (
          prevPreset !== preset &&
          (preset === 'tendons_tender' || preset === 'neck_tight')
        ) {
          return recordStrengthSignal(
            nextState,
            nextState.profile.primaryGoal,
            'tissue_tight',
            {
              timestampMs: nowMs,
              dateKey: realDateKeyForSelected,
              note: `readiness:${preset}`,
            }
          );
        }
        return nextState;
      });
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

  const handleCycleBandLevel = useCallback(
    (skillId: SkillId) => {
      const order: BandLevel[] = ['heavy', 'medium', 'light', 'none'];
      const nowMs = Date.now();
      const snapshot = stateRef.current;
      const existingEval = snapshot.profile.evaluations[skillId];
      const cur = snapshot.bandLevels?.[skillId] ?? existingEval?.bandLevel ?? 'medium';
      const curIdx = order.indexOf(cur);
      const nextIdx = (curIdx + 1) % order.length;
      const next = order[nextIdx];
      const signalType = nextIdx > curIdx ? 'band_decrease' : 'band_increase';

      setState((prev) => {
        const prevEval = prev.profile.evaluations[skillId];
        const updated: PersistedState = {
          ...prev,
          bandLevels: { ...(prev.bandLevels ?? {}), [skillId]: next },
          profile: prevEval
            ? {
                ...prev.profile,
                evaluations: {
                  ...prev.profile.evaluations,
                  [skillId]: {
                    ...prevEval,
                    bandLevel: next,
                  },
                },
                updatedAt: new Date(nowMs).toISOString(),
              }
            : prev.profile,
        };
        return recordStrengthSignal(updated, skillId, signalType, {
          timestampMs: nowMs,
          dateKey: todayMetaRef.current.dateKey,
          note: `Band ${cur} → ${next}`,
        });
      });
      showToast(`Band set to ${next}`);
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
  liveModalPrescriptionRef.current = liveModalPrescription;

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
    (targetExerciseId: string, label: string, overrideScope?: 'week' | 'phase') => {
      if (!modalTarget) return;
      const rx = liveModalPrescription;
      const rxId = modalTarget.prescriptionId;
      const slotKey = rx ? `${effectiveDayPlan.slotType}_${rx.blockLabel}` : null;
      const isBackToBase = Boolean(
        baseModalExerciseId && targetExerciseId === baseModalExerciseId
      );
      const scope = overrideScope ?? applyScope;

      if (rxId && !modalTarget.footballTemplateId) {
        const snapshot = stateRef.current;
        const prevExOv = { ...(snapshot.exerciseOverrides ?? {}) };
        const prevSlotOv = { ...(snapshot.slotOverrides ?? {}) };
        const nextExOv = { ...prevExOv };
        const nextSlotOv = { ...prevSlotOv };

        if (isBackToBase) {
          delete nextExOv[rxId];
          if (slotKey && scope === 'phase') {
            delete nextSlotOv[slotKey];
          }
        } else if (scope === 'phase' && slotKey) {
          delete nextExOv[rxId];
          nextSlotOv[slotKey] = targetExerciseId;
        } else {
          nextExOv[rxId] = targetExerciseId;
        }

        const nextState: PersistedState = {
          ...snapshot,
          exerciseOverrides: nextExOv,
          slotOverrides: nextSlotOv,
        };
        const newAdjs = diffAutoAdjustments(
          getDayAutoAdjustments(snapshot),
          getDayAutoAdjustments(nextState)
        );

        setState((prev) => ({
          ...prev,
          exerciseOverrides: nextExOv,
          slotOverrides: nextSlotOv,
        }));

        const baseMsg = isBackToBase
          ? 'Restored default exercise'
          : rx
            ? `Swapped ${rx.blockLabel} to ${label}`
            : `Swapped to ${label}`;
        const msg =
          newAdjs.length > 0
            ? `${baseMsg} · ${formatAutoAdjustmentSuffix(newAdjs[0])}`
            : baseMsg;

        showToast(msg, () => {
          setState((prev) => ({
            ...prev,
            exerciseOverrides: prevExOv,
            slotOverrides: prevSlotOv,
          }));
        });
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
      getDayAutoAdjustments,
      showToast,
    ]
  );

  const handleRungPathSwap = useCallback(
    (skillId: SkillId, targetIdx: number, direction: -1 | 1) => {
      const ladder = SKILL_LADDERS[skillId];
      const nextRungData = ladder?.rungs[targetIdx];
      if (!ladder || !nextRungData || !modalTarget) return;

      const snapshot = stateRef.current;
      const prevModalExerciseId = modalTarget.exerciseId;
      const nextRung = nextRungData.rung;
      const nextExerciseId = nextRungData.exerciseId;
      const nowMs = Date.now();
      const dateKey = todayMetaRef.current.dateKey;
      const currentEval = snapshot.profile.evaluations[skillId];
      const prevEvalRung = currentEval?.currentRung ?? 0;
      const rxId = modalTarget.prescriptionId;
      const slotKey = liveModalPrescription
        ? `${effectiveDayPlan.slotType}_${liveModalPrescription.blockLabel}`
        : null;

      let pathState: PersistedState;
      if (direction === 1 && nextRung > prevEvalRung) {
        const graduated = graduateSkill(snapshot, skillId, nextRung);
        pathState = {
          ...graduated,
          profile: {
            ...graduated.profile,
            evaluations: {
              ...graduated.profile.evaluations,
              [skillId]: {
                ...graduated.profile.evaluations[skillId]!,
                evaluatedAt: dateKey,
              },
            },
          },
        };
      } else {
        const nextEval: SkillEvaluation = {
          ...(currentEval ?? { skillId, currentRung: prevEvalRung, evaluatedAt: dateKey }),
          skillId,
          currentRung: nextRung,
          readyToGraduate: false,
          evaluatedAt: dateKey,
        };
        const updatedGtgItems = snapshot.gtgItems.map((item) => {
          if (item.skillId !== skillId) return item;
          const baseMax = nextRungData.isIsometric
            ? nextEval.maxHoldSec ??
              Math.max(6, Math.round((nextRungData.targetHoldSec ?? 12) * 0.65))
            : nextEval.maxReps ??
              Math.max(1, Math.round((nextRungData.targetReps ?? 4) * 0.7));
          const dosed = calculatePrilepin(
            baseMax,
            nextRungData.isIsometric,
            'grease_the_groove'
          );
          const keepKickupHold = nextRungData.exerciseId === 'hs_kickup_drill';
          return {
            ...item,
            exerciseId: nextRungData.exerciseId,
            label: nextRungData.label,
            isIsometric: nextRungData.isIsometric,
            targetHoldSec: nextRungData.isIsometric
              ? dosed.perSetTarget
              : keepKickupHold
                ? item.targetHoldSec ?? 5
                : undefined,
            targetReps: nextRungData.isIsometric ? undefined : dosed.perSetTarget,
            cue: nextRungData.isIsometric
              ? `${dosed.perSetTarget}s sub-max holds (RPE ≤ 6), crisp form.`
              : keepKickupHold
                ? `${dosed.perSetTarget} fresh kick-up${dosed.perSetTarget > 1 ? 's' : ''} aiming ~${item.targetHoldSec ?? 5}s quiet catch.`
                : `${dosed.perSetTarget} crisp rep(s) (RPE ≤ 6), stop fresh.`,
          };
        });
        pathState = {
          ...snapshot,
          profile: {
            ...snapshot.profile,
            evaluations: {
              ...snapshot.profile.evaluations,
              [skillId]: nextEval,
            },
            updatedAt: new Date(nowMs).toISOString(),
          },
          gtgItems: updatedGtgItems,
          exerciseOverrides: stripSkillOverrides(snapshot.exerciseOverrides, skillId),
          slotOverrides: stripSkillOverrides(snapshot.slotOverrides, skillId),
          updatedAt: new Date(nowMs).toISOString(),
        };
      }

      const nextExOv = { ...(pathState.exerciseOverrides ?? {}) };
      const nextSlotOv = { ...(pathState.slotOverrides ?? {}) };
      if (rxId) delete nextExOv[rxId];
      if (slotKey) delete nextSlotOv[slotKey];

      const cleanedState: PersistedState = {
        ...pathState,
        exerciseOverrides: nextExOv,
        slotOverrides: nextSlotOv,
      };

      const nextState = recordStrengthSignal(
        cleanedState,
        skillId,
        direction === -1 ? 'easier_rung' : 'harder_rung',
        {
          timestampMs: nowMs,
          dateKey,
          note: `R${prevEvalRung} → R${nextRung}`,
        }
      );

      const newAdjs = diffAutoAdjustments(
        getDayAutoAdjustments(snapshot),
        getDayAutoAdjustments(nextState)
      );

      setState(nextState);
      setModalTarget((prev) =>
        prev ? { ...prev, exerciseId: nextExerciseId } : null
      );

      const shortName = EXERCISE_DB[nextExerciseId]?.shortName ?? nextRungData.label;
      const baseMsg = `Path updated: ${ladder.shortName} R${nextRung} (${shortName})`;
      const msg =
        newAdjs.length > 0
          ? `${baseMsg} · ${formatAutoAdjustmentSuffix(newAdjs[0])}`
          : baseMsg;

      showToast(msg, () => {
        setState(snapshot);
        setModalTarget((prev) =>
          prev && prev.exerciseId === nextExerciseId
            ? { ...prev, exerciseId: prevModalExerciseId }
            : prev
        );
      });
    },
    [
      modalTarget,
      liveModalPrescription,
      effectiveDayPlan.slotType,
      getDayAutoAdjustments,
      showToast,
    ]
  );

  const modalLadderInfo: ExerciseLadderInfo | undefined = useMemo(() => {
    if (!modalExercise || !modalTarget) return undefined;
    const skillId = liveModalPrescription?.skillId ?? modalExercise.skillId;
    if (!skillId) return undefined;
    const ladder = SKILL_LADDERS[skillId];
    if (!ladder) return undefined;

    const modeRungs = getEffectiveLadderRungs(
      skillId,
      state.profile.closedLegMode !== false
    );
    const currentIdx = modeRungs.findIndex((r) => r.exerciseId === modalExercise.id);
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
      totalRungs: modeRungs.length - 1,
      canRegress: currentIdx > 0,
      canProgress: currentIdx < modeRungs.length - 1,
      onRegress: () => {
        tickHaptic(12);
        const nextRung = modeRungs[currentIdx - 1];
        if (!nextRung) return;
        if (rungSwapScope === 'path' && !modalTarget.footballTemplateId) {
          handleRungPathSwap(skillId, currentIdx - 1, -1);
        } else {
          applyPrescriptionSwap(
            nextRung.exerciseId,
            EXERCISE_DB[nextRung.exerciseId]?.shortName ?? nextRung.label,
            'week'
          );
        }
      },
      onProgress: () => {
        tickHaptic(12);
        const nextRung = modeRungs[currentIdx + 1];
        if (!nextRung) return;
        if (rungSwapScope === 'path' && !modalTarget.footballTemplateId) {
          handleRungPathSwap(skillId, currentIdx + 1, 1);
        } else {
          applyPrescriptionSwap(
            nextRung.exerciseId,
            EXERCISE_DB[nextRung.exerciseId]?.shortName ?? nextRung.label,
            'week'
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
    state.profile.closedLegMode,
    state.exerciseOverrides,
    state.slotOverrides,
    baseModalExerciseId,
    rungSwapScope,
    handleRungPathSwap,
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
    const info = getActiveMicroStep(state, modalSkillId, modalRung);
    const maxRung = Math.max(0, (SKILL_LADDERS[modalSkillId]?.rungs.length ?? 1) - 1);
    return {
      ...info,
      canCrossDown: modalRung > 0 || info.index > 0,
      canCrossUp: modalRung < maxRung || info.index < info.total - 1,
    };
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
          onOpenPlaybook={() => {
            tickHaptic(12);
            setPlaybookOpen(true);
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
              coachPlan={todayCoachPlan}
              onSelectDay={handleSelectDay}
              onOpenSwapper={() => setSwapperOpen(true)}
              onOpenSkipSheet={() => setSkipSheetOpen(true)}
              onUndoSkip={handleUndoSkip}
              onRepeatWeek={handleRepeatWeek}
              onDismissRepeatWeekPrompt={handleDismissRepeatWeekPrompt}
              onCycleBandLevel={handleCycleBandLevel}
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
              gtgIncludeItemIds={gtgIncludeItemIdsForSelectedDay}
              onToggleGtgIncludeItem={handleToggleGtgIncludeItem}
              onToggleGtgMicroSet={handleToggleMicroSetAt}
              onOpenEditGtg={() => setGtgEditOpen(true)}
              onOpenExercise={(exerciseId, prescription = null, accent) => {
                setReturnToLibrary(false);
                setApplyScope('week');
                setRungSwapScope('path');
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
                onToggleClosedLegMode={handleToggleClosedLegMode}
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
                  setRungSwapScope('path');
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
                coachPlans={allCoachPlans}
                onStepUpSkill={handleStepUpSkill}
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
                  setRungSwapScope('path');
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
          rungSwapScope={
            modalTarget && !modalTarget.footballTemplateId ? rungSwapScope : undefined
          }
          onChangeRungSwapScope={setRungSwapScope}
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
          onStepDownMicroStep={
            modalSkillId && modalRung !== undefined
              ? () => handleStepDownMicroStep(modalSkillId, modalRung)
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
          activeFormCue={modalSkillId ? state.activeFormCue?.[modalSkillId] : undefined}
          onSelectFormFault={handleSelectFormFault}
          onClearFormCue={handleClearFormCue}
          onSwitchTendonsReadiness={() => handleSelectReadiness('tendons_tender')}
        />

        {playbookOpen && (
          <Suspense fallback={null}>
            <PlaybookSheet
              open={playbookOpen}
              onClose={() => setPlaybookOpen(false)}
              onApplyBlueprint={handleApplyHspuBlueprint}
            />
          </Suspense>
        )}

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
                setRungSwapScope('path');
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
