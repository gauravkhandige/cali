import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowLeftRight,
  ArrowRight,
  Bookmark,
  Check,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Minus,
  PlayCircle,
  Plus,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Target,
  WifiOff,
  X,
} from 'lucide-react';
import {
  FORM_FAULT_OPTIONS,
  FORM_FAULT_ORDER,
} from '../engine/coachIntelligence';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock';
import type {
  ActiveFormCue,
  EquipmentTag,
  ExerciseCategory,
  ExerciseDef,
  ExercisePrescription,
  FormFaultId,
  SkillId,
} from '../types/training';
import { tickHaptic } from '../utils/haptics';
import {
  formatPlainEffort,
  formatPlainRest,
  formatPlainTempo,
  formatPlainText,
} from '../utils/plainEnglish';
import type { DiagramAccent } from './ExerciseDiagram';
import { ExerciseVisual } from './ExerciseVisual';

export interface ExerciseLadderInfo {
  skillName: string;
  rung: number;
  totalRungs: number;
  canRegress: boolean;
  canProgress: boolean;
  onRegress: () => void;
  onProgress: () => void;
  onResetOverride?: () => void;
  isOverridden?: boolean;
}

export interface ExerciseLateralSwap {
  id: string;
  name: string;
  onSwap: () => void;
}

export interface ExerciseMicroStepInfo {
  index: number;
  total: number;
  label: string;
  steps?: string[];
  canCrossDown?: boolean;
  canCrossUp?: boolean;
}

export interface ExerciseModalProps {
  exercise: ExerciseDef | null;
  prescription?: ExercisePrescription | null;
  onClose: () => void;
  accent?: DiagramAccent;
  ladderInfo?: ExerciseLadderInfo;
  lateralSwaps?: ExerciseLateralSwap[];
  applyScope?: 'week' | 'phase';
  onChangeApplyScope?: (scope: 'week' | 'phase') => void;
  rungSwapScope?: 'today' | 'path';
  onChangeRungSwapScope?: (scope: 'today' | 'path') => void;
  onSwapCervicalSafe?: () => void;
  cervicalSwapName?: string;
  isPinned?: boolean;
  onTogglePin?: () => void;
  returnLabel?: string;
  microStepInfo?: ExerciseMicroStepInfo;
  onAdvanceMicroStep?: () => void;
  onStepDownMicroStep?: () => void;
  onGraduateSkill?: (skillId: SkillId, toRung: number) => void;
  activeFormCue?: ActiveFormCue;
  onSelectFormFault?: (skillId: SkillId, fault: FormFaultId) => void;
  onClearFormCue?: (skillId: SkillId) => void;
  onSwitchTendonsReadiness?: () => void;
}

const CATEGORY_LABELS: Record<ExerciseCategory, string> = {
  sa_push: 'Straight-Arm Push',
  sa_pull: 'Straight-Arm Pull',
  sa_skill: 'Straight-Arm Skill',
  ba_push: 'Bent-Arm Push',
  ba_pull: 'Bent-Arm Pull',
  ba_legs: 'Legs & Strength',
  core: 'Core',
  mobility: 'Mobility',
  prehab: 'Prehab',
  football: 'Football',
  gtg: 'Daily Practice (GtG)',
};

const EQUIPMENT_LABELS: Record<EquipmentTag, string> = {
  floor: 'Floor',
  wall: 'Wall',
  bar: 'Bar',
  rings: 'Rings',
  parallettes: 'Parallettes',
  box: 'Box',
  bench: 'Bench',
  band: 'Band',
  dumbbell: 'Dumbbell',
  none: 'Bodyweight',
};

const CONTRAINDICATION_LABELS: Record<string, string> = {
  wrists: 'Wrists',
  elbows: 'Elbows',
  shoulders: 'Shoulders',
  neck_c5c7: 'C5–C7',
  lower_back: 'Lower Back',
  hamstrings: 'Hamstrings',
  knees: 'Knees',
};

function formatContraindication(tag: string): string {
  return (
    CONTRAINDICATION_LABELS[tag] ??
    tag.replace(/_/g, ' ').replace(/\b\w/g, (ch) => ch.toUpperCase())
  );
}

const ACCENT_TEXT_CLASS: Record<DiagramAccent, string> = {
  sa: 'text-sa',
  cyan: 'text-sa',
  ba: 'text-ba',
  orange: 'text-ba',
  football: 'text-football',
  emerald: 'text-football',
  gtg: 'text-gtg',
  purple: 'text-gtg',
  deload: 'text-deload',
  amber: 'text-deload',
};

function inferAccent(category: ExerciseCategory): DiagramAccent {
  switch (category) {
    case 'sa_push':
    case 'sa_pull':
    case 'sa_skill':
      return 'sa';
    case 'ba_push':
    case 'ba_pull':
    case 'ba_legs':
    case 'core':
      return 'ba';
    case 'football':
      return 'football';
    case 'gtg':
    case 'mobility':
    case 'prehab':
      return 'gtg';
  }
}

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  return Array.from(
    container.querySelectorAll<HTMLElement>(
      'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
    )
  ).filter((el) => el.offsetParent !== null);
}

export function ExerciseModal({
  exercise,
  prescription = null,
  onClose,
  accent,
  ladderInfo,
  lateralSwaps = [],
  applyScope,
  onChangeApplyScope,
  rungSwapScope,
  onChangeRungSwapScope,
  onSwapCervicalSafe,
  cervicalSwapName,
  isPinned = false,
  onTogglePin,
  returnLabel,
  microStepInfo,
  onAdvanceMicroStep,
  onStepDownMicroStep,
  onGraduateSkill,
  activeFormCue,
  onSelectFormFault,
  onClearFormCue,
  onSwitchTendonsReadiness,
}: ExerciseModalProps) {
  const [neckCueOpen, setNeckCueOpen] = useState(false);
  const [formDemoOpen, setFormDemoOpen] = useState(false);
  const [formFixOpen, setFormFixOpen] = useState(false);
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator === 'undefined' ? true : navigator.onLine
  );
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const isOpen = Boolean(exercise);

  useBodyScrollLock(isOpen);

  useEffect(() => {
    setFormFixOpen(false);
  }, [exercise?.id]);

  useEffect(() => {
    setNeckCueOpen(false);
    setFormDemoOpen(false);
  }, [exercise?.id]);

  useEffect(() => {
    const syncOnline = () => setIsOnline(navigator.onLine);
    window.addEventListener('online', syncOnline);
    window.addEventListener('offline', syncOnline);
    return () => {
      window.removeEventListener('online', syncOnline);
      window.removeEventListener('offline', syncOnline);
    };
  }, []);

  useEffect(() => {
    if (!isOpen) {
      return;
    }

    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    closeBtnRef.current?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
        return;
      }

      if (event.key === 'Tab' && sheetRef.current) {
        const focusable = getFocusableElements(sheetRef.current);
        if (focusable.length === 0) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      previousFocusRef.current?.focus();
    };
  }, [isOpen, onClose]);

  if (!exercise) {
    return null;
  }

  const resolvedAccent = accent ?? inferAccent(exercise.category);
  const accentTextClass = ACCENT_TEXT_CLASS[resolvedAccent];
  const isIso = exercise.isIsometric || Boolean(prescription?.isIsometric);
  const youtubeUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(
    exercise.youtubeQuery
  )}`;

  const keyCueText = formatPlainText(prescription?.keyCue ?? exercise.keyCue);
  const roleText = formatPlainText(prescription?.role ?? exercise.defaultRole);
  const stopRuleText = formatPlainText(prescription?.stopRule ?? exercise.stopRule);
  const unlockRuleText = formatPlainText(prescription?.unlockRule ?? exercise.unlockRule);
  const bandText = prescription?.bandAssistance ?? exercise.bandHint;
  const hasNeckSection = Boolean(exercise.neckSafetyCue || onSwapCervicalSafe);
  const showRungSwapScope = Boolean(
    ladderInfo && rungSwapScope && onChangeRungSwapScope
  );
  const hasManualSwaps = lateralSwaps.length > 0 || Boolean(onSwapCervicalSafe);
  const showSwapScope = Boolean(
    onChangeApplyScope &&
      applyScope &&
      (hasManualSwaps || (ladderInfo && !showRungSwapScope))
  );
  const hasFalseGrip = exercise.gripTag === 'false_grip';
  const contraindications = exercise.contraindications ?? [];
  const stepNumber =
    microStepInfo && microStepInfo.total > 0
      ? Math.min(microStepInfo.total, Math.max(1, microStepInfo.index + 1))
      : 0;
  const isFinalMicroStep = Boolean(
    microStepInfo && microStepInfo.total > 0 && stepNumber >= microStepInfo.total
  );
  const canCrossDown = Boolean(microStepInfo?.canCrossDown);
  const canCrossUp = Boolean(microStepInfo?.canCrossUp);
  const disableStepDown = !canCrossDown && stepNumber <= 1;
  const disableStepUp = !canCrossUp && isFinalMicroStep;
  const willCrossDown = Boolean(
    microStepInfo && stepNumber <= 1 && canCrossDown && onStepDownMicroStep
  );
  const willCrossUp = Boolean(
    microStepInfo && isFinalMicroStep && canCrossUp && onAdvanceMicroStep
  );
  const activeStepLabel = microStepInfo?.label ?? prescription?.microStepLabel;
  const microStepsList =
    microStepInfo?.steps && microStepInfo.steps.length > 0
      ? microStepInfo.steps
      : activeStepLabel
        ? [activeStepLabel]
        : [];
  const hasStepperControls = Boolean(
    microStepInfo &&
      (microStepInfo.total > 1 || microStepInfo.canCrossDown || microStepInfo.canCrossUp) &&
      (onStepDownMicroStep || onAdvanceMicroStep)
  );

  const resolvedSkillId = prescription?.skillId ?? exercise.skillId;
  const resolvedRung = prescription?.rung ?? exercise.rung ?? ladderInfo?.rung;
  const canUseDirectGraduate = Boolean(
    onGraduateSkill &&
      resolvedSkillId &&
      resolvedRung !== undefined &&
      (!ladderInfo || resolvedRung < ladderInfo.totalRungs)
  );
  const canGraduateNextRung = Boolean(
    isFinalMicroStep && (canUseDirectGraduate || (canCrossUp && onAdvanceMicroStep))
  );
  const showGateButton = Boolean(
    canGraduateNextRung || (!hasStepperControls && onAdvanceMicroStep && !isFinalMicroStep)
  );

  const primaryMetaParts: string[] = [CATEGORY_LABELS[exercise.category]];
  if (exercise.methodologyTag) {
    primaryMetaParts.push(exercise.methodologyTag);
  }
  primaryMetaParts.push(isIso ? 'Hold' : 'Reps');
  if (exercise.equipment.length > 0) {
    primaryMetaParts.push(
      exercise.equipment.map((eq) => EQUIPMENT_LABELS[eq] ?? eq).join(', ')
    );
  }

  const secondaryMetaParts: string[] = [];
  if (hasFalseGrip) {
    secondaryMetaParts.push('False Grip');
  }
  if (contraindications.length > 0) {
    secondaryMetaParts.push(
      `Load: ${contraindications.map(formatContraindication).join(', ')}`
    );
  }

  const headerActions = (
    <div className="flex shrink-0 items-center gap-1.5">
      {onTogglePin && (
        <button
          type="button"
          onClick={onTogglePin}
          aria-pressed={isPinned}
          aria-label={isPinned ? 'Unpin exercise' : 'Pin exercise'}
          className={`flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl border transition active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sa/60 ${
            isPinned
              ? 'border-deload/50 bg-deload/15 text-deload'
              : 'border-white/[0.10] bg-surface-raised text-ink-muted hover:text-ink'
          }`}
        >
          <Bookmark
            className={`h-4.5 w-4.5 ${isPinned ? 'fill-deload' : ''}`}
            strokeWidth={2}
          />
        </button>
      )}
      <button
        ref={closeBtnRef}
        type="button"
        onClick={onClose}
        aria-label={returnLabel ?? 'Close exercise modal'}
        className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl border border-white/[0.10] bg-surface-raised text-ink-muted transition hover:text-ink active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sa/60"
      >
        <X className="h-5 w-5" strokeWidth={2} />
      </button>
    </div>
  );

  const swapScopeBlock =
    showSwapScope && applyScope && onChangeApplyScope ? (
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.06] pt-3">
        <span className="static-meta font-mono text-xs font-bold uppercase tracking-wider text-ink-dim">
          Apply Swap To
        </span>
        <div className="inline-flex gap-1.5">
          <button
            type="button"
            onClick={() => onChangeApplyScope('week')}
            aria-pressed={applyScope === 'week'}
            className={`min-h-[44px] rounded-xl border px-3 text-xs font-semibold transition active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sa/60 ${
              applyScope === 'week'
                ? 'border-sa/50 bg-sa/12 text-ink'
                : 'border-white/[0.10] bg-surface-raised text-ink-muted hover:text-ink'
            }`}
          >
            This week
          </button>
          <button
            type="button"
            onClick={() => onChangeApplyScope('phase')}
            aria-pressed={applyScope === 'phase'}
            className={`min-h-[44px] rounded-xl border px-3 text-xs font-semibold transition active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sa/60 ${
              applyScope === 'phase'
                ? 'border-sa/50 bg-sa/12 text-ink'
                : 'border-white/[0.10] bg-surface-raised text-ink-muted hover:text-ink'
            }`}
          >
            Full phase
          </button>
        </div>
      </div>
    ) : null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 backdrop-blur-[2px]"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={`${exercise.name} details`}
    >
      <div
        ref={sheetRef}
        className="matte-panel flex max-h-[85dvh] w-full max-w-[430px] flex-col rounded-t-3xl border-b-0"
        onClick={(event) => event.stopPropagation()}
      >
        {/* Pinned modal header */}
        <div className="shrink-0 rounded-t-3xl border-b border-white/[0.06] px-4 pb-3 pt-3">
          <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-white/15" aria-hidden="true" />
          {returnLabel ? (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl px-2 text-xs font-semibold text-ink-muted transition hover:text-sa active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sa/60"
                >
                  <ArrowLeft className="h-3.5 w-3.5 shrink-0" strokeWidth={2.2} />
                  <span>{returnLabel}</span>
                </button>
                {headerActions}
              </div>
              <div className="min-w-0 cursor-default select-none">
                <h2 className="text-[17px] font-bold leading-snug tracking-tight text-ink">
                  {exercise.name}
                </h2>
                <p className="mt-0.5 text-xs leading-snug text-ink-muted">
                  {exercise.defaultCue}
                </p>
              </div>
            </div>
          ) : (
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0 cursor-default select-none">
                <h2 className="text-[17px] font-bold leading-snug tracking-tight text-ink">
                  {exercise.name}
                </h2>
                <p className="mt-0.5 text-xs leading-snug text-ink-muted">
                  {exercise.defaultCue}
                </p>
              </div>
              {headerActions}
            </div>
          )}
        </div>

        {/* Scrollable sheet body */}
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-3">
          {/* Plain unbordered metadata lines */}
          <div className="cursor-default select-none space-y-1">
            <p className="text-xs leading-snug text-ink-muted">
              {primaryMetaParts.join(' · ')}
            </p>
            {secondaryMetaParts.length > 0 && (
              <p className="text-xs leading-snug text-ink-dim">
                {secondaryMetaParts.join(' · ')}
              </p>
            )}
            {roleText && (
              <p className="pt-1 text-xs leading-snug text-ink-muted">
                <span
                  className={`mr-1.5 font-mono text-xs font-bold uppercase tracking-wider ${accentTextClass}`}
                >
                  Why
                </span>
                <span>{roleText}</span>
              </p>
            )}
          </div>

          {/* Verified local GIF/WebP loop with guaranteed 2-frame SVG fallback */}
          <ExerciseVisual exercise={exercise} accent={resolvedAccent} />

          {/* Unboxed hairline prescription grid */}
          {prescription ? (
            <div className="grid cursor-default select-none grid-cols-2 gap-x-4 gap-y-3 border-y border-white/[0.06] py-3">
              <SpecCell label="Sets & Reps" value={prescription.setsReps} emphasize />
              <SpecCell label="Tempo / Hold" value={formatPlainTempo(prescription.tempoOrHold)} />
              <SpecCell label="Effort" value={formatPlainEffort(prescription.intensity)} />
              <SpecCell label="Rest" value={formatPlainRest(prescription.restCue)} />
            </div>
          ) : (
            <div className="grid cursor-default select-none grid-cols-2 gap-x-4 gap-y-3 border-y border-white/[0.06] py-3">
              <SpecCell label="Tempo / Hold" value={formatPlainTempo(exercise.defaultTempoOrHold)} emphasize />
              <SpecCell label="Effort" value={formatPlainEffort(exercise.defaultIntensity)} />
            </div>
          )}

          {bandText && (
            <p className="cursor-default select-none text-xs leading-snug text-ink-muted">
              <span className="mr-1.5 font-mono text-xs font-bold uppercase tracking-wider text-ink-dim">
                Band Step
              </span>
              <span className="text-ink">{formatPlainText(bandText)}</span>
            </p>
          )}

          {prescription?.gripCue && (
            <p className="cursor-default select-none text-xs leading-snug text-ink-muted">
              <span className="mr-1.5 font-mono text-xs font-bold uppercase tracking-wider text-ink-dim">
                Grip
              </span>
              <span className="text-ink">{prescription.gripCue}</span>
            </p>
          )}

          {prescription?.comboBreakdown && prescription.comboBreakdown.length > 0 && (
            <section
              className="static-meta space-y-1.5 border-t border-white/[0.06] pt-3"
              aria-label="Combo sequence"
            >
              <div className={`font-mono text-xs font-bold uppercase tracking-wider ${accentTextClass}`}>
                Combo Sequence (no break between steps)
              </div>
              <ol className="divide-y divide-white/[0.06]">
                {prescription.comboBreakdown.map((stepText, idx) => (
                  <li key={`${idx}-${stepText}`} className="flex items-start gap-2 py-1.5 text-xs leading-snug text-ink">
                    <span className="shrink-0 font-mono text-xs font-bold text-sa tabular-nums">
                      {idx + 1}.
                    </span>
                    <span className="min-w-0 flex-1">{stepText}</span>
                  </li>
                ))}
              </ol>
            </section>
          )}

          {/* Key Cue + Active Single Focus Cue + Fix Form Break + Stop if + To level up */}
          <section className="space-y-3">
            {activeFormCue && (
              <div className="rounded-xl border border-sa/40 bg-sa/10 px-3 py-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1 cursor-default select-none">
                    <div className="font-mono text-xs font-bold uppercase tracking-wider text-sa">
                      Focus Cue · {FORM_FAULT_OPTIONS[activeFormCue.fault].label}
                    </div>
                    <p className="mt-0.5 text-[12.5px] font-semibold leading-snug text-ink">
                      {activeFormCue.cue}
                    </p>
                  </div>
                  {resolvedSkillId && onClearFormCue && (
                    <button
                      type="button"
                      onClick={() => {
                        tickHaptic(12);
                        onClearFormCue(resolvedSkillId);
                      }}
                      className="min-h-[44px] shrink-0 rounded-lg px-2 text-xs font-semibold text-ink-muted transition hover:text-ink active:scale-[0.96]"
                    >
                      Clear
                    </button>
                  )}
                </div>
                {activeFormCue.fault === 'wrists_tendons' && onSwitchTendonsReadiness && (
                  <button
                    type="button"
                    onClick={() => {
                      tickHaptic(12);
                      onSwitchTendonsReadiness();
                    }}
                    className="mt-2 inline-flex min-h-[44px] items-center rounded-xl border border-deload/45 bg-deload/12 px-3 text-xs font-bold text-deload transition hover:bg-deload/20 active:scale-[0.97]"
                  >
                    Switch Today to Tendons Readiness
                  </button>
                )}
              </div>
            )}

            <div className="cursor-default select-none">
              <div
                className={`mb-0.5 font-mono text-xs font-bold uppercase tracking-wider ${accentTextClass}`}
              >
                Main Cue
              </div>
              <p className="text-[13px] font-semibold leading-snug text-ink">{keyCueText}</p>
            </div>

            {resolvedSkillId && onSelectFormFault && (
              <div className="border-t border-white/[0.06] pt-2.5">
                <button
                  type="button"
                  onClick={() => {
                    tickHaptic(12);
                    setFormFixOpen((prev) => !prev);
                  }}
                  aria-expanded={formFixOpen}
                  className="flex min-h-[44px] w-full items-center justify-between gap-2 rounded-xl border border-white/[0.10] bg-surface-raised px-3.5 text-left text-xs font-semibold text-ink transition hover:border-white/[0.18] active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sa/60"
                >
                  <span>Fix Form Break</span>
                  {formFixOpen ? (
                    <ChevronUp className="h-4 w-4 shrink-0 text-ink-dim" aria-hidden="true" />
                  ) : (
                    <ChevronDown className="h-4 w-4 shrink-0 text-ink-dim" aria-hidden="true" />
                  )}
                </button>
                {formFixOpen && (
                  <div className="mt-2 grid grid-cols-2 gap-1.5">
                    {FORM_FAULT_ORDER.map((faultId) => {
                      const opt = FORM_FAULT_OPTIONS[faultId];
                      const selected = activeFormCue?.fault === faultId;
                      return (
                        <button
                          key={faultId}
                          type="button"
                          aria-pressed={selected}
                          onClick={() => {
                            tickHaptic(12);
                            onSelectFormFault(resolvedSkillId, faultId);
                            setFormFixOpen(false);
                          }}
                          className={`min-h-[44px] rounded-xl border px-2.5 py-2 text-left text-xs font-semibold leading-tight transition active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sa/60 ${
                            selected
                              ? 'border-sa/50 bg-sa/12 text-ink'
                              : faultId === 'wrists_tendons'
                                ? 'border-deload/30 bg-surface text-deload hover:border-deload/50'
                                : 'border-white/[0.10] bg-surface text-ink-muted hover:text-ink'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {stopRuleText && (
              <div className="cursor-default select-none border-t border-white/[0.06] pt-3">
                <div className="mb-0.5 flex items-center gap-1.5 font-mono text-xs font-bold uppercase tracking-wider text-deload">
                  <ShieldAlert className="h-3.5 w-3.5 shrink-0" strokeWidth={2.2} aria-hidden="true" />
                  <span>Stop if</span>
                </div>
                <p className="text-[12.5px] leading-snug text-ink-muted">{stopRuleText}</p>
              </div>
            )}

            {(unlockRuleText || activeStepLabel || hasStepperControls || showGateButton) && (
              <div className="space-y-3 border-t border-white/[0.06] pt-3">
                <div className="cursor-default select-none">
                  <div className="mb-0.5 flex items-center gap-1.5 font-mono text-xs font-bold uppercase tracking-wider text-done">
                    <Target className="h-3.5 w-3.5 shrink-0" strokeWidth={2.3} aria-hidden="true" />
                    <span>To level up</span>
                  </div>
                  {unlockRuleText && (
                    <p className="text-[12.5px] leading-snug text-ink-muted">
                      {unlockRuleText}
                    </p>
                  )}
                </div>

                {hasStepperControls && microStepInfo && (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      {onStepDownMicroStep ? (
                        <button
                          type="button"
                          disabled={disableStepDown}
                          onClick={() => {
                            tickHaptic(12);
                            onStepDownMicroStep();
                          }}
                          aria-label={
                            willCrossDown
                              ? 'Previous micro-step (crosses to easier rung)'
                              : 'Previous micro-step'
                          }
                          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-white/[0.10] bg-surface-raised text-ink transition hover:border-white/[0.20] active:scale-[0.94] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sa/60 disabled:cursor-not-allowed disabled:opacity-30 disabled:active:scale-100"
                        >
                          <Minus className="h-4 w-4" aria-hidden="true" />
                        </button>
                      ) : (
                        <span className="h-11 w-11 shrink-0" aria-hidden="true" />
                      )}

                      <div className="static-meta min-w-0 flex-1 text-center">
                        <span className="font-mono text-xs font-bold text-sa tabular-nums">
                          Step {stepNumber} of {microStepInfo.total}
                        </span>
                        <span className="mt-0.5 block text-xs text-ink-dim">
                          Adjust micro-step
                        </span>
                      </div>

                      {onAdvanceMicroStep ? (
                        <button
                          type="button"
                          disabled={disableStepUp}
                          onClick={() => {
                            tickHaptic(12);
                            onAdvanceMicroStep();
                          }}
                          aria-label={
                            willCrossUp
                              ? 'Next micro-step (graduates to next rung)'
                              : 'Next micro-step'
                          }
                          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-sa/40 bg-surface-raised text-sa transition hover:border-sa/60 hover:bg-sa/10 active:scale-[0.94] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sa/60 disabled:cursor-not-allowed disabled:opacity-30 disabled:active:scale-100"
                        >
                          <Plus className="h-4 w-4" aria-hidden="true" />
                        </button>
                      ) : (
                        <span className="h-11 w-11 shrink-0" aria-hidden="true" />
                      )}
                    </div>
                    {willCrossDown && (
                      <p className="static-meta text-center text-xs text-ink-dim">
                        − drops to easier rung
                      </p>
                    )}
                  </div>
                )}

                {activeStepLabel && (
                  <p className="static-meta text-[12.5px] leading-snug text-ink-muted">
                    {microStepInfo && microStepInfo.total > 0 ? (
                      hasStepperControls ? (
                        <>
                          <span className="font-mono font-semibold text-sa">Now:</span>{' '}
                          <span className="text-ink">{formatPlainText(activeStepLabel)}</span>
                        </>
                      ) : (
                        <>
                          <span className="font-mono font-semibold text-sa">
                            Step {stepNumber}/{microStepInfo.total}
                          </span>
                          <span className="mx-1.5 text-ink-dim" aria-hidden="true">
                            ·
                          </span>
                          <span className="text-ink">{formatPlainText(activeStepLabel)}</span>
                        </>
                      )
                    ) : (
                      <span className="text-ink">{formatPlainText(activeStepLabel)}</span>
                    )}
                  </p>
                )}

                {microStepsList.length > 1 && microStepInfo && (
                  <ol
                    className="static-meta divide-y divide-white/[0.06] border-t border-white/[0.06]"
                    aria-label="Micro-step ladder"
                  >
                    {microStepsList.map((stepText, idx) => {
                      const isDone = idx < microStepInfo.index;
                      const isCurrent = idx === microStepInfo.index;
                      return (
                        <li
                          key={`${idx}-${stepText}`}
                          aria-current={isCurrent ? 'step' : undefined}
                          className="flex items-start gap-2.5 py-2"
                        >
                          <span className="mt-0.5 flex h-4 w-5 shrink-0 items-center justify-center">
                            {isDone ? (
                              <Check
                                className="h-3.5 w-3.5 text-done"
                                strokeWidth={2.6}
                                aria-hidden="true"
                              />
                            ) : isCurrent ? (
                              <span
                                className="h-2 w-2 rounded-full bg-sa shadow-[0_0_8px_rgba(56,189,248,0.85)]"
                                aria-hidden="true"
                              />
                            ) : (
                              <span className="font-mono text-xs text-ink-dim tabular-nums">
                                {idx + 1}
                              </span>
                            )}
                          </span>
                          <span
                            className={`min-w-0 flex-1 text-xs leading-snug ${
                              isCurrent
                                ? 'font-semibold text-ink'
                                : isDone
                                  ? 'text-ink-dim'
                                  : 'text-ink-muted'
                            }`}
                          >
                            {formatPlainText(stepText)}
                          </span>
                        </li>
                      );
                    })}
                  </ol>
                )}

                {showGateButton && (
                  <button
                    type="button"
                    onClick={() => {
                      if (
                        canGraduateNextRung &&
                        canUseDirectGraduate &&
                        onGraduateSkill &&
                        resolvedSkillId &&
                        resolvedRung !== undefined
                      ) {
                        onGraduateSkill(resolvedSkillId, resolvedRung + 1);
                        return;
                      }
                      onAdvanceMicroStep?.();
                    }}
                    className="flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl border border-done/45 bg-done/12 px-3 text-xs font-bold text-done transition hover:bg-done/20 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sa/60"
                  >
                    <span>
                      {isFinalMicroStep
                        ? 'I Hit This Gate → Unlock Next Rung'
                        : 'I Hit This Gate → Advance Micro-Step'}
                    </span>
                  </button>
                )}
              </div>
            )}
          </section>

          {/* Optional Apply Scope selector for legacy rung/manual swaps */}
          {!showRungSwapScope && swapScopeBlock}

          {/* 1-Tap Difficulty Adjuster */}
          {ladderInfo && (
            <section className="space-y-2.5 border-t border-white/[0.06] pt-3">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0 cursor-default select-none">
                  <div className="flex flex-wrap items-baseline gap-x-1.5">
                    <span className="truncate text-xs font-semibold text-ink">
                      {ladderInfo.skillName}
                    </span>
                    {ladderInfo.isOverridden && (
                      <>
                        <span className="text-xs text-ink-dim" aria-hidden="true">
                          ·
                        </span>
                        <span className="shrink-0 text-xs font-semibold text-deload">
                          Swapped
                        </span>
                      </>
                    )}
                  </div>
                  <div className="font-mono text-xs text-ink-muted tabular-nums">
                    Step {ladderInfo.rung + 1} of {ladderInfo.totalRungs + 1}
                  </div>
                </div>
                {ladderInfo.isOverridden && ladderInfo.onResetOverride && (
                  <button
                    type="button"
                    onClick={ladderInfo.onResetOverride}
                    className="flex min-h-[44px] shrink-0 items-center gap-1 rounded-xl border border-white/[0.10] bg-surface-raised px-3 text-xs font-semibold text-ink-muted transition hover:text-ink active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sa/60"
                  >
                    <RotateCcw className="h-3.5 w-3.5" strokeWidth={2} />
                    <span>Default</span>
                  </button>
                )}
              </div>

              {showRungSwapScope && onChangeRungSwapScope && (
                <div className="space-y-1.5">
                  <span className="static-meta block font-mono text-xs font-bold uppercase tracking-wider text-ink-dim">
                    Rung change scope
                  </span>
                  <div
                    role="group"
                    aria-label="Rung change scope"
                    className="grid grid-cols-2 gap-1 rounded-xl border border-white/[0.08] bg-surface p-1"
                  >
                    <button
                      type="button"
                      onClick={() => onChangeRungSwapScope('today')}
                      aria-pressed={rungSwapScope === 'today'}
                      className={`min-h-[44px] rounded-lg border px-2.5 text-xs font-semibold transition active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sa/60 ${
                        rungSwapScope === 'today'
                          ? 'border-sa/45 bg-surface-raised text-ink'
                          : 'border-transparent bg-transparent text-ink-muted hover:text-ink'
                      }`}
                    >
                      Just today
                    </button>
                    <button
                      type="button"
                      onClick={() => onChangeRungSwapScope('path')}
                      aria-pressed={rungSwapScope === 'path'}
                      className={`min-h-[44px] rounded-lg border px-2.5 text-xs font-semibold transition active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sa/60 ${
                        rungSwapScope === 'path'
                          ? 'border-sa/45 bg-surface-raised text-ink'
                          : 'border-transparent bg-transparent text-ink-muted hover:text-ink'
                      }`}
                    >
                      Update my path
                    </button>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={ladderInfo.onRegress}
                  disabled={!ladderInfo.canRegress}
                  className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-white/[0.10] bg-surface-raised px-3 text-xs font-semibold text-ink transition hover:border-white/[0.18] active:scale-[0.97] disabled:opacity-35 disabled:active:scale-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sa/60"
                >
                  <ArrowLeft className="h-4 w-4 shrink-0" strokeWidth={2} />
                  <span>Easier Rung</span>
                </button>
                <button
                  type="button"
                  onClick={ladderInfo.onProgress}
                  disabled={!ladderInfo.canProgress}
                  className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-white/[0.10] bg-surface-raised px-3 text-xs font-semibold text-ink transition hover:border-white/[0.18] active:scale-[0.97] disabled:opacity-35 disabled:active:scale-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sa/60"
                >
                  <span>Harder Rung</span>
                  <ArrowRight className="h-4 w-4 shrink-0" strokeWidth={2} />
                </button>
              </div>
            </section>
          )}

          {/* Optional Apply Scope selector strictly for lateral / cervical manual swaps */}
          {showRungSwapScope && lateralSwaps.length > 0 && swapScopeBlock}

          {/* Lateral gym / equipment swaps */}
          {lateralSwaps.length > 0 && (
            <section className="space-y-2 border-t border-white/[0.06] pt-3">
              <div className="flex cursor-default select-none items-center gap-1.5 font-mono text-xs font-bold uppercase tracking-wider text-ink-dim">
                <ArrowLeftRight className="h-3.5 w-3.5" strokeWidth={2} aria-hidden="true" />
                <span>Equipment / Lateral Swaps</span>
              </div>
              <div className="space-y-1.5">
                {lateralSwaps.map((swap) => (
                  <button
                    key={swap.id}
                    type="button"
                    onClick={swap.onSwap}
                    className="flex min-h-[44px] w-full items-center justify-between gap-2 rounded-xl border border-white/[0.10] bg-surface-raised px-3 text-left text-xs font-semibold text-ink transition hover:border-sa/45 hover:text-sa active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sa/60"
                  >
                    <span className="min-w-0 truncate">{swap.name}</span>
                    <span className="shrink-0 font-mono text-xs uppercase tracking-wider text-ink-dim">
                      Swap
                    </span>
                  </button>
                ))}
              </div>
            </section>
          )}

          {/* Setup / Execution / Form cues (collapsible 1-line accordions) */}
          {exercise.setupCues.length > 0 && (
            <CueSection
              title="Setup"
              items={exercise.setupCues}
              defaultOpen={!activeFormCue}
              resetKey={`${exercise.id}-${activeFormCue?.fault ?? 'none'}`}
            />
          )}
          {exercise.executionCues.length > 0 && (
            <CueSection
              title="Execution"
              items={exercise.executionCues}
              defaultOpen={!activeFormCue}
              resetKey={`${exercise.id}-${activeFormCue?.fault ?? 'none'}`}
            />
          )}
          {exercise.formCues.length > 0 && (
            <CueSection
              title="Form Cues"
              items={exercise.formCues}
              defaultOpen={!activeFormCue}
              resetKey={`${exercise.id}-${activeFormCue?.fault ?? 'none'}`}
            />
          )}

          {/* Apply Scope selector for cervical-safe swap when no lateral swaps exist */}
          {showRungSwapScope && lateralSwaps.length === 0 && onSwapCervicalSafe && swapScopeBlock}

          {/* Collapsible cervical / joint alignment cue + 1-tap swap */}
          {hasNeckSection && (
            <section className="space-y-2 border-t border-white/[0.06] pt-3">
              {exercise.neckSafetyCue && (
                <div>
                  <button
                    type="button"
                    onClick={() => setNeckCueOpen((prev) => !prev)}
                    aria-expanded={neckCueOpen}
                    className="flex min-h-[44px] w-full items-center justify-between gap-2 rounded-xl border border-white/[0.10] bg-surface-raised px-3.5 text-left transition active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sa/60"
                  >
                    <span className="flex items-center gap-2 text-xs font-semibold text-ink">
                      <ShieldCheck className="h-4 w-4 shrink-0 text-gtg" strokeWidth={2} aria-hidden="true" />
                      <span>Cervical / joint alignment cue</span>
                    </span>
                    {neckCueOpen ? (
                      <ChevronUp className="h-4 w-4 shrink-0 text-ink-dim" aria-hidden="true" />
                    ) : (
                      <ChevronDown className="h-4 w-4 shrink-0 text-ink-dim" aria-hidden="true" />
                    )}
                  </button>
                  {neckCueOpen && (
                    <p className="cursor-default select-none px-1 pt-2.5 text-xs leading-relaxed text-ink-muted">
                      {exercise.neckSafetyCue}
                    </p>
                  )}
                </div>
              )}

              {onSwapCervicalSafe && (
                <button
                  type="button"
                  onClick={onSwapCervicalSafe}
                  className="flex min-h-[44px] w-full items-center justify-between gap-2 rounded-xl border border-white/[0.10] bg-surface-raised px-3.5 text-left text-xs font-semibold text-ink transition hover:border-sa/45 hover:text-sa active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sa/60"
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <ArrowLeftRight className="h-3.5 w-3.5 shrink-0 text-gtg" strokeWidth={2} aria-hidden="true" />
                    <span className="truncate">
                      {cervicalSwapName
                        ? `Swap: ${cervicalSwapName}`
                        : 'Use cervical-safe variation'}
                    </span>
                  </span>
                  <span className="shrink-0 font-mono text-xs uppercase tracking-wider text-ink-dim">
                    1-Tap
                  </span>
                </button>
              )}
            </section>
          )}

          {/* Tier 3: On-demand Tap-to-Play Real Form Demo (zero background iframes / autoplay) */}
          <div className="border-t border-white/[0.06] pt-3">
            <button
              type="button"
              onClick={() => setFormDemoOpen((prev) => !prev)}
              aria-expanded={formDemoOpen}
              className="flex min-h-[46px] w-full items-center justify-between gap-2 rounded-xl border border-white/[0.10] bg-surface-raised px-4 text-left text-[13px] font-semibold text-ink transition hover:border-white/[0.18] active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sa/60"
            >
              <span className="flex items-center gap-2">
                {isOnline ? (
                  <PlayCircle className="h-4 w-4 shrink-0 text-sa" strokeWidth={2} aria-hidden="true" />
                ) : (
                  <WifiOff className="h-4 w-4 shrink-0 text-ink-dim" strokeWidth={2} aria-hidden="true" />
                )}
                <span>Watch Real Form Demo</span>
              </span>
              <span className="flex shrink-0 items-center gap-1.5 text-xs font-medium text-ink-dim">
                {!isOnline && <span>Requires internet</span>}
                {formDemoOpen ? (
                  <ChevronUp className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <ChevronDown className="h-4 w-4" aria-hidden="true" />
                )}
              </span>
            </button>

            {formDemoOpen && (
              <div className="space-y-2.5 px-1 pt-2.5">
                <p className="cursor-default select-none text-xs leading-relaxed text-ink-muted">
                  {isOnline
                    ? `Opens a curated high-signal form search for "${exercise.youtubeQuery}" only when you tap below — nothing loads in the background.`
                    : 'You appear to be offline. Real human video search requires internet; use the local Clip or animated FK Diagram above meanwhile.'}
                </p>
                {isOnline && (
                  <a
                    href={youtubeUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-sa/45 bg-sa/12 px-3.5 text-xs font-bold text-sa transition hover:bg-sa/20 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sa/60"
                  >
                    <ExternalLink className="h-3.5 w-3.5 shrink-0" strokeWidth={2.2} aria-hidden="true" />
                    <span>Open Curated Form Search on YouTube</span>
                  </a>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function SpecCell({
  label,
  value,
  emphasize = false,
}: {
  label: string;
  value: string;
  emphasize?: boolean;
}) {
  return (
    <div>
      <div className="text-xs font-medium uppercase tracking-wider text-ink-dim">
        {label}
      </div>
      <div
        className={`mt-0.5 font-mono text-[13px] leading-snug tabular-nums ${
          emphasize ? 'font-bold text-ink' : 'font-semibold text-ink-muted'
        }`}
      >
        {value}
      </div>
    </div>
  );
}

function CueSection({
  title,
  items,
  defaultOpen = true,
  resetKey,
}: {
  title: string;
  items: string[];
  defaultOpen?: boolean;
  resetKey?: string;
}) {
  const [open, setOpen] = useState(defaultOpen);

  useEffect(() => {
    setOpen(defaultOpen);
  }, [defaultOpen, resetKey]);

  return (
    <section className="border-t border-white/[0.06] pt-1">
      <button
        type="button"
        onClick={() => {
          tickHaptic(12);
          setOpen((prev) => !prev);
        }}
        aria-expanded={open}
        className="flex min-h-[44px] w-full items-center justify-between gap-2 text-left transition active:opacity-75 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sa/60"
      >
        <h3 className="font-mono text-xs font-bold uppercase tracking-wider text-ink-dim">
          {title}
        </h3>
        {open ? (
          <ChevronUp className="h-4 w-4 shrink-0 text-ink-dim" aria-hidden="true" />
        ) : (
          <ChevronDown className="h-4 w-4 shrink-0 text-ink-dim" aria-hidden="true" />
        )}
      </button>
      {open && (
        <ul className="cursor-default select-none space-y-1.5 pb-2">
          {items.map((item, idx) => (
            <li
              key={`${title}-${idx}`}
              className="flex items-start gap-2 text-[12.5px] leading-snug text-ink-muted"
            >
              <span
                aria-hidden="true"
                className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-ink-dim"
              />
              <span>{item}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export default ExerciseModal;
