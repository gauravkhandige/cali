import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BottomNav } from './components/BottomNav';
import { DaySwapperSheet } from './components/DaySwapperSheet';
import type { DiagramAccent } from './components/ExerciseDiagram';
import { ExerciseModal, type ExerciseLadderInfo } from './components/ExerciseModal';
import { HeaderBar } from './components/HeaderBar';
import { SettingsModal } from './components/SettingsModal';
import {
  ActiveTimerPill,
  TimerDrawer,
  type ActiveHoldSignal,
  type ActiveRestSignal,
  type TimerSummary,
} from './components/TimerDrawer';
import { DEFAULT_DAY_SCHEDULE } from './data/defaults';
import { EXERCISE_DB, getExerciseById } from './data/exerciseDb';
import { SKILL_LADDERS, SKILL_LADDER_ORDER } from './data/skillLadders';
import { evaluateReadiness } from './engine/prilepin';
import { compileProgram, getEffectiveDaySlot } from './engine/programCompiler';
import type {
  AthleteBenchmarks,
  DayIndex,
  DaySlotType,
  FootballTemplate,
  GoalRole,
  GtGSkillItem,
  IntensityMode,
  PersistedState,
  Prescription,
  PrimaryGoalId,
  SetLogEntry,
  SkillEvaluation,
  SkillId,
  TabId,
} from './types/training';
import {
  isWakeLockSupported,
  playSetCompleteFeedback,
  releaseWakeLock,
  requestWakeLock,
  setAudioMuted,
  unlockAudio,
} from './utils/audioHaptics';
import {
  DAY_NAMES_SHORT,
  formatShortDate,
  getLocalDateKey,
  getLocalDayIndex,
} from './utils/dateUtils';
import {
  exportStateJson,
  importStateJson,
  loadState,
  resetState,
  saveState,
} from './utils/storage';
import { EvaluateGatesView } from './views/EvaluateGatesView';
import { FootballModuleView } from './views/FootballModuleView';
import { GtGHubView } from './views/GtGHubView';
import { RoadmapConfigView } from './views/RoadmapConfigView';
import { TodayPlanView } from './views/TodayPlanView';

const ALL_DAY_INDICES: DayIndex[] = [0, 1, 2, 3, 4, 5, 6];

const INTENSITY_CYCLE: IntensityMode[] = ['full', 'moderate', 'cervical_safe'];

const INTENSITY_TOAST: Record<IntensityMode, string> = {
  full: 'Intensity: 100% Full Send',
  moderate: 'Intensity: 85% Moderate',
  cervical_safe: 'Intensity: Cervical-Safe Mode',
};

function getDateKeyForWeekday(targetDayIndex: DayIndex, todayIndex: DayIndex): string {
  const now = new Date();
  const offset = targetDayIndex - todayIndex;
  const shifted = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset);
  return getLocalDateKey(shifted);
}

interface ModalTarget {
  exerciseId: string;
  prescription: Prescription | null;
  accent?: DiagramAccent;
}

export function App() {
  const todayIndexRef = useRef<DayIndex>(getLocalDayIndex());
  const todayIndex = todayIndexRef.current;
  const todayDateKey = getLocalDateKey();

  const [state, setState] = useState<PersistedState>(() => {
    const loaded = loadState();
    return {
      ...loaded,
      selectedDayIndex: getLocalDayIndex(),
      lastOpenedDateKey: getLocalDateKey(),
    };
  });

  const [selectedDayIndex, setSelectedDayIndex] = useState<DayIndex>(todayIndex);
  const [modalTarget, setModalTarget] = useState<ModalTarget | null>(null);
  const [timerOpen, setTimerOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [swapperOpen, setSwapperOpen] = useState(false);
  const [wakeLockActive, setWakeLockActive] = useState(false);
  const wakeLockSentinelRef = useRef<WakeLockSentinel | null>(null);
  const wakeLockSupported = useMemo(() => isWakeLockSupported(), []);

  const [activeRestSignal, setActiveRestSignal] = useState<ActiveRestSignal | null>(null);
  const [activeHoldSignal, setActiveHoldSignal] = useState<ActiveHoldSignal | null>(null);
  const signalNonceRef = useRef(1);

  const [timerSummary, setTimerSummary] = useState<TimerSummary>({
    restRemaining: null,
    sessionRunning: false,
    sessionRemaining: 3600,
    holdRunning: false,
    holdPhase: 'idle',
    holdElapsed: 0,
  });

  const [toast, setToast] = useState<string | null>(null);
  const toastTimeoutRef = useRef<number | null>(null);

  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimeoutRef.current !== null) {
      window.clearTimeout(toastTimeoutRef.current);
    }
    toastTimeoutRef.current = window.setTimeout(() => {
      setToast(null);
      toastTimeoutRef.current = null;
    }, 2600);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimeoutRef.current !== null) {
        window.clearTimeout(toastTimeoutRef.current);
      }
    };
  }, []);

  // Sync audio mute state
  useEffect(() => {
    setAudioMuted(state.audioMuted);
  }, [state.audioMuted]);

  // Debounced persistence to localStorage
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

  // Screen Wake Lock lifecycle
  const acquireWakeLock = useCallback(async () => {
    if (!wakeLockSupported) return;
    if (wakeLockSentinelRef.current && !wakeLockSentinelRef.current.released) {
      setWakeLockActive(true);
      return;
    }
    const sentinel = await requestWakeLock();
    if (sentinel) {
      wakeLockSentinelRef.current = sentinel;
      setWakeLockActive(true);
      sentinel.addEventListener('release', () => {
        if (wakeLockSentinelRef.current === sentinel) {
          wakeLockSentinelRef.current = null;
          setWakeLockActive(false);
        }
      });
    } else {
      setWakeLockActive(false);
    }
  }, [wakeLockSupported]);

  const dropWakeLock = useCallback(async () => {
    const current = wakeLockSentinelRef.current;
    wakeLockSentinelRef.current = null;
    await releaseWakeLock(current);
    setWakeLockActive(false);
  }, []);

  useEffect(() => {
    if (state.wakeLockEnabled) {
      void acquireWakeLock();
    } else {
      void dropWakeLock();
    }
  }, [state.wakeLockEnabled, acquireWakeLock, dropWakeLock]);

  useEffect(() => {
    const handleVisibility = () => {
      if (document.visibilityState === 'visible' && stateRef.current.wakeLockEnabled) {
        void acquireWakeLock();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      void dropWakeLock();
    };
  }, [acquireWakeLock, dropWakeLock]);

  // Memoized 24-week compiled program
  const program = useMemo(
    () =>
      compileProgram(
        state.profile,
        state.dayScheduleOverride,
        state.exerciseOverrides
      ),
    [state.profile, state.dayScheduleOverride, state.exerciseOverrides]
  );

  const schedule = useMemo(() => {
    const out = {} as Record<DayIndex, DaySlotType>;
    for (const d of ALL_DAY_INDICES) {
      out[d] = getEffectiveDaySlot(d, state.dayScheduleOverride);
    }
    return out;
  }, [state.dayScheduleOverride]);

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

  const activePhase = useMemo(() => {
    return (
      program.phases.find((p) => p.phaseNumber === currentWeekPlan.phaseNumber) ??
      program.phases[0]
    );
  }, [program, currentWeekPlan.phaseNumber]);

  const dayPlan = currentWeekPlan.days[selectedDayIndex];
  const selectedDayDateKey = useMemo(
    () => getDateKeyForWeekday(selectedDayIndex, todayIndex),
    [selectedDayIndex, todayIndex]
  );

  const todayGtgLogs = state.gtgLogs[todayDateKey] ?? [];

  const gtgBadgeCount = useMemo(() => {
    const target = state.gtgItems
      .filter((i) => i.enabled)
      .reduce((sum, i) => sum + i.dailyTargetSets, 0);
    return Math.max(0, target - todayGtgLogs.length);
  }, [state.gtgItems, todayGtgLogs]);

  const evalReadyCount = useMemo(() => {
    return SKILL_LADDER_ORDER.filter((skillId) => {
      const ev = state.profile.evaluations[skillId];
      if (!ev) return false;
      return evaluateReadiness(skillId, ev.currentRung, ev.maxHoldSec, ev.maxReps)
        .readyToGraduate;
    }).length;
  }, [state.profile.evaluations]);

  // Handlers
  const handleSelectTab = useCallback((tab: TabId) => {
    setState((prev) => ({ ...prev, activeTab: tab }));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const handleToggleWakeLock = useCallback(() => {
    if (!wakeLockSupported) {
      showToast('Wake Lock not supported on this browser');
      return;
    }
    setState((prev) => {
      const next = !prev.wakeLockEnabled;
      showToast(next ? 'Screen wake lock ON' : 'Screen wake lock OFF');
      return { ...prev, wakeLockEnabled: next };
    });
  }, [wakeLockSupported, showToast]);

  const handleChangeIntensityMode = useCallback(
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

  const handleCycleIntensityMode = useCallback(() => {
    const idx = INTENSITY_CYCLE.indexOf(state.profile.intensityMode);
    const nextMode = INTENSITY_CYCLE[(idx + 1) % INTENSITY_CYCLE.length];
    handleChangeIntensityMode(nextMode);
  }, [state.profile.intensityMode, handleChangeIntensityMode]);

  const handleToggleAudioMuted = useCallback(() => {
    setState((prev) => {
      const next = !prev.audioMuted;
      setAudioMuted(next);
      return { ...prev, audioMuted: next };
    });
  }, []);

  const handleStartHoldTimer = useCallback((targetSec: number, label: string) => {
    unlockAudio();
    signalNonceRef.current += 1;
    setModalTarget(null);
    setActiveHoldSignal({
      targetSec,
      label,
      nonce: signalNonceRef.current,
    });
    setTimerOpen(true);
  }, []);

  const handleToggleSet = useCallback(
    (rx: Prescription, setIndex: number) => {
      unlockAudio();
      let markedComplete = false;

      setState((prev) => {
        const existingDay = prev.workoutLogs[selectedDayDateKey] ?? {
          dateKey: selectedDayDateKey,
          slotType: dayPlan.slotType,
          completed: false,
          sets: {},
          updatedAtMs: Date.now(),
        };

        const existingEntries = existingDay.sets[rx.id] ?? [];
        const match = existingEntries.find((e) => e.setIndex === setIndex);
        const nextCompleted = !(match?.completed ?? false);
        markedComplete = nextCompleted;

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

        const allDone = dayPlan.prescriptions.every((p) => {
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
            [selectedDayDateKey]: {
              ...existingDay,
              slotType: dayPlan.slotType,
              completed: allDone,
              sets: updatedSets,
              updatedAtMs: Date.now(),
            },
          },
        };
      });

      if (markedComplete) {
        playSetCompleteFeedback();
        if (stateRef.current.autoStartRestTimer !== false && rx.restSec > 0) {
          const exShort = getExerciseById(rx.exerciseId)?.shortName ?? rx.blockLabel;
          signalNonceRef.current += 1;
          setActiveRestSignal({
            seconds: rx.restSec,
            label: exShort,
            nonce: signalNonceRef.current,
          });
        }
      }
    },
    [selectedDayDateKey, dayPlan.slotType, dayPlan.prescriptions]
  );

  const handleTogglePhysio = useCallback(
    (prescriptionId: string) => {
      unlockAudio();
      let nowChecked = false;
      setState((prev) => {
        const dayChecks = prev.physioChecks?.[selectedDayDateKey] ?? {};
        nowChecked = !dayChecks[prescriptionId];
        return {
          ...prev,
          physioChecks: {
            ...(prev.physioChecks ?? {}),
            [selectedDayDateKey]: {
              ...dayChecks,
              [prescriptionId]: nowChecked,
            },
          },
        };
      });
      if (nowChecked) {
        playSetCompleteFeedback();
      }
    },
    [selectedDayDateKey]
  );

  const handleLogGtGMicroSet = useCallback((item: GtGSkillItem) => {
    unlockAudio();
    playSetCompleteFeedback();
    setState((prev) => {
      const existing = prev.gtgLogs[todayDateKey] ?? [];
      const nextEntry = {
        id: `gtg_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        itemId: item.id,
        exerciseId: item.exerciseId,
        dateKey: todayDateKey,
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
          [todayDateKey]: [...existing, nextEntry],
        },
      };
    });
  }, [todayDateKey]);

  const handleUndoLastGtGMicroSet = useCallback(
    (itemId: string) => {
      setState((prev) => {
        const existing = prev.gtgLogs[todayDateKey] ?? [];
        const reverseIdx = [...existing].reverse().findIndex((e) => e.itemId === itemId);
        if (reverseIdx === -1) return prev;
        const removeAt = existing.length - 1 - reverseIdx;
        return {
          ...prev,
          gtgLogs: {
            ...prev.gtgLogs,
            [todayDateKey]: existing.filter((_, idx) => idx !== removeAt),
          },
        };
      });
    },
    [todayDateKey]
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
      setState((prev) => ({
        ...prev,
        gtgItems: prev.gtgItems.filter((i) => i.id !== itemId),
      }));
      showToast('Removed GtG skill');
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
          minSpacingMinutes: 60,
          maxRpe: 6,
          cue: isIsometric
            ? `${targetValue}s crisp sub-max hold (~55% effort), stop fresh.`
            : `${targetValue} clean rep(s), RPE ≤ 6, full reset between sets.`,
          enabled: true,
        };
        return {
          ...prev,
          gtgItems: [...prev.gtgItems, newItem],
        };
      });
      showToast(`Added ${label} to GtG`);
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
      setState((prev) => {
        const existing = prev.profile.evaluations[skillId] ?? {
          skillId,
          currentRung: 0,
          evaluatedAt: todayDateKey,
        };
        const merged: SkillEvaluation = {
          ...existing,
          ...patch,
          skillId,
          evaluatedAt: todayDateKey,
        };
        const readiness = evaluateReadiness(
          skillId,
          merged.currentRung,
          merged.maxHoldSec,
          merged.maxReps
        );
        merged.readyToGraduate = readiness.readyToGraduate;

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
    [todayDateKey]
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

  const handleChangePrimaryGoal = useCallback(
    (goal: PrimaryGoalId) => {
      setState((prev) => {
        const nextSecondary =
          prev.profile.secondaryGoal === goal ? undefined : prev.profile.secondaryGoal;
        const nextGoals = { ...prev.profile.goals };
        for (const skillId of SKILL_LADDER_ORDER) {
          if (skillId === goal) {
            nextGoals[skillId] = { skillId, role: 'primary', priority: 1 };
          } else if (skillId === nextSecondary) {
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
        const safeGoal = goal === prev.profile.primaryGoal ? undefined : goal;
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
    setState((prev) => ({ ...prev, dayScheduleOverride: {} }));
    showToast('Reset weekly schedule');
  }, [showToast]);

  const handleInjectFootball = useCallback(
    (dayIndex: DayIndex, template: FootballTemplate) => {
      setState((prev) => ({
        ...prev,
        footballTemplateId: template.id,
        activeTab: 'today',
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
      window.scrollTo({ top: 0, behavior: 'smooth' });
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
      setState(result.state);
      if (result.state.selectedDayIndex !== undefined) {
        setSelectedDayIndex(result.state.selectedDayIndex);
      }
      showToast('Backup imported');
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

  // ExerciseModal wiring (ladder overrides + cervical-safe swap)
  const modalExercise = modalTarget ? EXERCISE_DB[modalTarget.exerciseId] ?? null : null;

  const modalLadderInfo: ExerciseLadderInfo | undefined = useMemo(() => {
    if (!modalExercise || !modalTarget) return undefined;
    const skillId = modalTarget.prescription?.skillId ?? modalExercise.skillId;
    if (!skillId) return undefined;
    const ladder = SKILL_LADDERS[skillId];
    if (!ladder) return undefined;

    const currentIdx = ladder.rungs.findIndex((r) => r.exerciseId === modalExercise.id);
    if (currentIdx === -1) return undefined;

    const rxId = modalTarget.prescription?.id;
    const isOverridden = Boolean(rxId && state.exerciseOverrides?.[rxId]);

    const applyRung = (targetIdx: number) => {
      const nextRung = ladder.rungs[targetIdx];
      if (!nextRung) return;
      if (rxId) {
        setState((prev) => ({
          ...prev,
          exerciseOverrides: {
            ...(prev.exerciseOverrides ?? {}),
            [rxId]: nextRung.exerciseId,
          },
        }));
        showToast('Rung swapped');
      }
      setModalTarget((prev) =>
        prev
          ? {
              ...prev,
              exerciseId: nextRung.exerciseId,
              prescription: prev.prescription
                ? { ...prev.prescription, exerciseId: nextRung.exerciseId, rung: nextRung.rung }
                : null,
            }
          : null
      );
    };

    const resetOverride = rxId
      ? () => {
          setState((prev) => {
            const nextOverrides = { ...(prev.exerciseOverrides ?? {}) };
            delete nextOverrides[rxId];
            return { ...prev, exerciseOverrides: nextOverrides };
          });
          showToast('Override reset');
          setModalTarget(null);
        }
      : undefined;

    return {
      skillName: ladder.name,
      rung: currentIdx,
      totalRungs: ladder.rungs.length - 1,
      canRegress: currentIdx > 0,
      canProgress: currentIdx < ladder.rungs.length - 1,
      onRegress: () => applyRung(currentIdx - 1),
      onProgress: () => applyRung(currentIdx + 1),
      onResetOverride: resetOverride,
      isOverridden,
    };
  }, [modalExercise, modalTarget, state.exerciseOverrides, showToast]);

  const cervicalSwapDef =
    modalExercise?.cervicalSafeSwapId
      ? EXERCISE_DB[modalExercise.cervicalSafeSwapId] ?? null
      : null;

  const handleSwapCervicalSafe = useCallback(() => {
    if (!cervicalSwapDef || !modalTarget) return;
    const rxId = modalTarget.prescription?.id;
    if (rxId) {
      setState((prev) => ({
        ...prev,
        exerciseOverrides: {
          ...(prev.exerciseOverrides ?? {}),
          [rxId]: cervicalSwapDef.id,
        },
      }));
      showToast(`Swapped to ${cervicalSwapDef.shortName}`);
    }
    setModalTarget((prev) =>
      prev
        ? {
            ...prev,
            exerciseId: cervicalSwapDef.id,
            prescription: prev.prescription
              ? { ...prev.prescription, exerciseId: cervicalSwapDef.id }
              : null,
          }
        : null
    );
  }, [cervicalSwapDef, modalTarget, showToast]);

  const showFloatingTimerPill =
    !timerOpen &&
    ((timerSummary.restRemaining !== null && timerSummary.restRemaining > 0) ||
      timerSummary.sessionRunning);

  return (
    <div className="mx-auto min-h-dvh w-full max-w-[460px] overflow-x-hidden bg-canvas text-ink">
      <HeaderBar
        dateLabel={formatShortDate()}
        phaseNumber={currentWeekPlan.phaseNumber}
        weekNumber={currentWeekPlan.weekNumber}
        totalWeeks={program.totalWeeks}
        isDeload={currentWeekPlan.isDeload}
        wakeLockEnabled={Boolean(state.wakeLockEnabled)}
        wakeLockSupported={wakeLockSupported}
        wakeLockActive={wakeLockActive}
        onToggleWakeLock={handleToggleWakeLock}
        intensityMode={state.profile.intensityMode}
        onCycleIntensityMode={handleCycleIntensityMode}
        onOpenTimer={() => setTimerOpen(true)}
        onOpenSettings={() => setSettingsOpen(true)}
        restRemaining={timerSummary.restRemaining}
        sessionRunning={timerSummary.sessionRunning}
        sessionRemaining={timerSummary.sessionRemaining}
      />

      {showFloatingTimerPill && (
        <div className="sticky top-[58px] z-20 flex justify-center pt-1.5 pointer-events-none">
          <div className="pointer-events-auto">
            <ActiveTimerPill
              restRemaining={timerSummary.restRemaining}
              sessionRunning={timerSummary.sessionRunning}
              sessionRemaining={timerSummary.sessionRemaining}
              onOpen={() => setTimerOpen(true)}
            />
          </div>
        </div>
      )}

      <main className="px-3 pt-3">
        {state.activeTab === 'today' && (
          <TodayPlanView
            weekPlan={currentWeekPlan}
            selectedDayIndex={selectedDayIndex}
            todayIndex={todayIndex}
            dateKey={selectedDayDateKey}
            dayPlan={dayPlan}
            schedule={schedule}
            workoutLog={state.workoutLogs[selectedDayDateKey]}
            physioChecks={state.physioChecks?.[selectedDayDateKey]}
            exerciseOverrides={state.exerciseOverrides}
            gtgItems={state.gtgItems}
            gtgLogs={todayGtgLogs}
            onSelectDay={setSelectedDayIndex}
            onOpenSwapper={() => setSwapperOpen(true)}
            onOpenTimer={() => setTimerOpen(true)}
            onJumpToGtG={() => handleSelectTab('gtg')}
            onToggleSet={handleToggleSet}
            onTogglePhysio={handleTogglePhysio}
            onLogGtGMicroSet={handleLogGtGMicroSet}
            onOpenExercise={(exerciseId, prescription = null, accent) =>
              setModalTarget({ exerciseId, prescription, accent })
            }
            onStartHoldTimer={handleStartHoldTimer}
            onResetWeekSchedule={handleResetSchedule}
            hasScheduleOverride={hasScheduleOverride}
          />
        )}

        {state.activeTab === 'gtg' && (
          <GtGHubView
            dateKey={todayDateKey}
            items={state.gtgItems}
            logs={todayGtgLogs}
            evaluations={state.profile.evaluations}
            onLogMicroSet={handleLogGtGMicroSet}
            onUndoLastMicroSet={handleUndoLastGtGMicroSet}
            onToggleItemEnabled={handleToggleGtGEnabled}
            onMoveItem={handleMoveGtGItem}
            onRemoveItem={handleRemoveGtGItem}
            onAddItem={handleAddGtGItem}
            onOpenExercise={(exerciseId) =>
              setModalTarget({ exerciseId, prescription: null, accent: 'gtg' })
            }
            onStartHoldTimer={handleStartHoldTimer}
          />
        )}

        {state.activeTab === 'evaluate' && (
          <EvaluateGatesView
            profile={state.profile}
            activePhase={activePhase}
            gateChecks={state.gateChecks ?? {}}
            onUpdateBenchmarks={handleUpdateBenchmarks}
            onUpdateEvaluation={handleUpdateEvaluation}
            onToggleGateCheck={handleToggleGateCheck}
            onOpenExercise={(exerciseId) =>
              setModalTarget({ exerciseId, prescription: null })
            }
          />
        )}

        {state.activeTab === 'roadmap' && (
          <RoadmapConfigView
            program={program}
            profile={state.profile}
            currentWeek={state.currentWeek}
            selectedDayIndex={selectedDayIndex}
            schedule={schedule}
            gateChecks={state.gateChecks ?? {}}
            onSelectWeek={(weekNum) => {
              setState((prev) => ({ ...prev, currentWeek: weekNum }));
              showToast(`Viewing Week ${weekNum}`);
            }}
            onChangePrimaryGoal={handleChangePrimaryGoal}
            onChangeSecondaryGoal={handleChangeSecondaryGoal}
            onChangeSkillRole={handleChangeSkillRole}
            onOpenSwapper={() => setSwapperOpen(true)}
            onJumpToTodayWithDay={(dayIdx) => {
              setSelectedDayIndex(dayIdx);
              handleSelectTab('today');
            }}
          />
        )}

        {state.activeTab === 'football' && (
          <FootballModuleView
            selectedTemplateId={state.footballTemplateId}
            todayIndex={todayIndex}
            schedule={schedule}
            onInjectIntoDay={handleInjectFootball}
            onOpenExercise={(exerciseId, prescription = null, accent = 'football') =>
              setModalTarget({ exerciseId, prescription, accent })
            }
          />
        )}
      </main>

      <BottomNav
        activeTab={state.activeTab}
        onChange={handleSelectTab}
        gtgBadgeCount={gtgBadgeCount}
        evalReadyCount={evalReadyCount}
      />

      {/* Persistent mounted TimerDrawer so intervals keep ticking across tabs */}
      <TimerDrawer
        isOpen={timerOpen}
        onClose={() => setTimerOpen(false)}
        sessionCapMinutes={60}
        activeRestSignal={activeRestSignal}
        activeHoldSignal={activeHoldSignal}
        audioMuted={state.audioMuted}
        onToggleMute={handleToggleAudioMuted}
        onTimerSummaryChange={setTimerSummary}
      />

      <ExerciseModal
        exercise={modalExercise}
        prescription={modalTarget?.prescription}
        onClose={() => setModalTarget(null)}
        accent={modalTarget?.accent}
        ladderInfo={modalLadderInfo}
        onStartHoldTimer={
          modalExercise?.isIsometric || modalTarget?.prescription?.isIsometric
            ? handleStartHoldTimer
            : undefined
        }
        onSwapCervicalSafe={cervicalSwapDef ? handleSwapCervicalSafe : undefined}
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
      />

      <SettingsModal
        isOpen={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        intensityMode={state.profile.intensityMode}
        onChangeIntensityMode={handleChangeIntensityMode}
        audioMuted={state.audioMuted}
        onToggleAudioMuted={handleToggleAudioMuted}
        autoStartRestTimer={state.autoStartRestTimer !== false}
        onToggleAutoStartRestTimer={() =>
          setState((prev) => ({
            ...prev,
            autoStartRestTimer: !(prev.autoStartRestTimer !== false),
          }))
        }
        wakeLockEnabled={Boolean(state.wakeLockEnabled)}
        wakeLockSupported={wakeLockSupported}
        wakeLockActive={wakeLockActive}
        onToggleWakeLock={handleToggleWakeLock}
        onExportJson={handleExportJson}
        onImportJson={handleImportJson}
        onResetDefaults={handleResetDefaults}
        lastExportedAt={state.lastExportedAt}
      />

      {/* Minimal Toast Notification */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="pointer-events-none fixed bottom-20 left-1/2 z-40 w-max max-w-[90vw] -translate-x-1/2 rounded-full border border-sa/40 bg-surface-raised/95 px-4 py-2 text-center text-[12px] font-semibold text-ink shadow-xl backdrop-blur-md"
        >
          {toast}
        </div>
      )}
    </div>
  );
}

export default App;
