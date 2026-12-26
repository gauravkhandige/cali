import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BottomNav } from './components/BottomNav';
import { DaySwapperSheet } from './components/DaySwapperSheet';
import type { DiagramAccent } from './components/ExerciseDiagram';
import { ExerciseModal, type ExerciseLadderInfo } from './components/ExerciseModal';
import { HeaderBar } from './components/HeaderBar';
import { DEFAULT_DAY_SCHEDULE } from './data/defaults';
import { EXERCISE_DB } from './data/exerciseDb';
import { SKILL_LADDERS, SKILL_LADDER_ORDER } from './data/skillLadders';
import { evaluateReadiness } from './engine/prilepin';
import { compileProgram, getEffectiveDaySlot } from './engine/programCompiler';
import type {
  AthleteBenchmarks,
  DayIndex,
  DaySlotType,
  ExercisePrescription,
  FootballTemplate,
  GoalRole,
  GtGSkillItem,
  IntensityMode,
  PersistedState,
  PrimaryGoalId,
  SetLogEntry,
  SkillEvaluation,
  SkillId,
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
import { EvaluateView } from './views/EvaluateView';
import { GtGHubView } from './views/GtGHubView';
import { ProgramView } from './views/ProgramView';
import { WorkoutView } from './views/WorkoutView';

const ALL_DAY_INDICES: DayIndex[] = [0, 1, 2, 3, 4, 5, 6];

const INTENSITY_CYCLE: IntensityMode[] = ['full', 'moderate', 'cervical_safe'];

const INTENSITY_TOAST: Record<IntensityMode, string> = {
  full: 'Intensity: 100% Full Send',
  moderate: 'Intensity: 85% Moderate',
  cervical_safe: 'Intensity: Cervical-Safe',
};

function getDateKeyForWeekday(targetDayIndex: DayIndex, todayIndex: DayIndex): string {
  const now = new Date();
  const offset = targetDayIndex - todayIndex;
  const shifted = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset);
  return getLocalDateKey(shifted);
}

interface ModalTarget {
  exerciseId: string;
  prescription: ExercisePrescription | null;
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
  const [swapperOpen, setSwapperOpen] = useState(false);

  const [toast, setToast] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
      toastTimerRef.current = null;
    }, 2400);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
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

  const handleToggleSet = useCallback(
    (rx: ExercisePrescription, setIndex: number) => {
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
    },
    [selectedDayDateKey, dayPlan.slotType, dayPlan.prescriptions]
  );

  const handleTogglePhysio = useCallback(
    (prescriptionId: string) => {
      setState((prev) => {
        const dayChecks = prev.physioChecks?.[selectedDayDateKey] ?? {};
        return {
          ...prev,
          physioChecks: {
            ...(prev.physioChecks ?? {}),
            [selectedDayDateKey]: {
              ...dayChecks,
              [prescriptionId]: !dayChecks[prescriptionId],
            },
          },
        };
      });
    },
    [selectedDayDateKey]
  );

  const handleLogGtGMicroSet = useCallback(
    (item: GtGSkillItem) => {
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
    },
    [todayDateKey]
  );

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
        merged.readyToGraduate = evaluateReadiness(
          skillId,
          merged.currentRung,
          merged.maxHoldSec,
          merged.maxReps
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

  // ExerciseModal wiring (ladder rung overrides + cervical-safe swap)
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
      tickHaptic(12);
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
                ? {
                    ...prev.prescription,
                    exerciseId: nextRung.exerciseId,
                    name: EXERCISE_DB[nextRung.exerciseId]?.name ?? nextRung.label,
                    rung: nextRung.rung,
                  }
                : null,
            }
          : null
      );
    };

    const resetOverride = rxId
      ? () => {
          tickHaptic(12);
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
    tickHaptic(12);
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
              ? {
                  ...prev.prescription,
                  exerciseId: cervicalSwapDef.id,
                  name: cervicalSwapDef.name,
                }
              : null,
          }
        : null
    );
  }, [cervicalSwapDef, modalTarget, showToast]);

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
              todayIndex={todayIndex}
              dayPlan={dayPlan}
              schedule={schedule}
              workoutLog={state.workoutLogs[selectedDayDateKey]}
              physioChecks={state.physioChecks?.[selectedDayDateKey]}
              exerciseOverrides={state.exerciseOverrides}
              onSelectDay={setSelectedDayIndex}
              onOpenSwapper={() => setSwapperOpen(true)}
              onToggleSet={handleToggleSet}
              onTogglePhysio={handleTogglePhysio}
              onOpenExercise={(exerciseId, prescription = null, accent) =>
                setModalTarget({ exerciseId, prescription, accent })
              }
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
            />
          )}

          {state.activeTab === 'program' && (
            <ProgramView
              program={program}
              profile={state.profile}
              currentWeek={state.currentWeek}
              todayIndex={todayIndex}
              schedule={schedule}
              hasScheduleOverride={hasScheduleOverride}
              gateChecks={state.gateChecks ?? {}}
              onSelectWeek={(weekNum) => {
                setState((prev) => ({ ...prev, currentWeek: weekNum }));
                showToast(`Week ${weekNum} active`);
              }}
              onChangePrimaryGoal={handleChangePrimaryGoal}
              onChangeSecondaryGoal={handleChangeSecondaryGoal}
              onChangeSkillRole={handleChangeSkillRole}
              onAssignSlot={handleAssignSlot}
              onOpenSwapper={() => setSwapperOpen(true)}
              onResetSchedule={handleResetSchedule}
              onToggleGateCheck={handleToggleGateCheck}
              onInjectFootball={handleInjectFootball}
              onOpenExercise={(exerciseId, prescription = null, accent) =>
                setModalTarget({ exerciseId, prescription, accent })
              }
            />
          )}

          {state.activeTab === 'evaluate' && (
            <EvaluateView
              program={program}
              profile={state.profile}
              lastExportedAt={state.lastExportedAt}
              onUpdateBenchmarks={handleUpdateBenchmarks}
              onUpdateEvaluation={handleUpdateEvaluation}
              onOpenExercise={(exerciseId) =>
                setModalTarget({ exerciseId, prescription: null })
              }
              onExportJson={handleExportJson}
              onImportJson={handleImportJson}
              onResetDefaults={handleResetDefaults}
            />
          )}
        </main>

        <BottomNav
          activeTab={state.activeTab}
          onChange={handleSelectTab}
          gtgBadgeCount={gtgBadgeCount}
          evalReadyCount={evalReadyCount}
        />

        <ExerciseModal
          exercise={modalExercise}
          prescription={modalTarget?.prescription}
          onClose={() => setModalTarget(null)}
          accent={modalTarget?.accent}
          ladderInfo={modalLadderInfo}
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
    </div>
  );
}

export default App;
