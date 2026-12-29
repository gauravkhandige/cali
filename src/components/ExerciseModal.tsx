import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowLeftRight,
  ArrowRight,
  Bookmark,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  PlayCircle,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Target,
  WifiOff,
  X,
} from 'lucide-react';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock';
import type {
  EquipmentTag,
  ExerciseCategory,
  ExerciseDef,
  ExercisePrescription,
} from '../types/training';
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
  onSwapCervicalSafe?: () => void;
  cervicalSwapName?: string;
  isPinned?: boolean;
  onTogglePin?: () => void;
  returnLabel?: string;
  microStepInfo?: ExerciseMicroStepInfo;
  onAdvanceMicroStep?: () => void;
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

const ACCENT_BADGE_CLASS: Record<DiagramAccent, string> = {
  sa: 'border-sa/40 bg-sa/12 text-sa',
  cyan: 'border-sa/40 bg-sa/12 text-sa',
  ba: 'border-ba/40 bg-ba/12 text-ba',
  orange: 'border-ba/40 bg-ba/12 text-ba',
  football: 'border-football/40 bg-football/12 text-football',
  emerald: 'border-football/40 bg-football/12 text-football',
  gtg: 'border-gtg/40 bg-gtg/12 text-gtg',
  purple: 'border-gtg/40 bg-gtg/12 text-gtg',
  deload: 'border-deload/40 bg-deload/12 text-deload',
  amber: 'border-deload/40 bg-deload/12 text-deload',
};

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
  onSwapCervicalSafe,
  cervicalSwapName,
  isPinned = false,
  onTogglePin,
  returnLabel,
  microStepInfo,
  onAdvanceMicroStep,
}: ExerciseModalProps) {
  const [neckCueOpen, setNeckCueOpen] = useState(false);
  const [formDemoOpen, setFormDemoOpen] = useState(false);
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator === 'undefined' ? true : navigator.onLine
  );
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const isOpen = Boolean(exercise);

  useBodyScrollLock(isOpen);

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
  const badgeClass = ACCENT_BADGE_CLASS[resolvedAccent];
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
  const showSwapScope = Boolean(
    onChangeApplyScope && applyScope && (ladderInfo || lateralSwaps.length > 0 || onSwapCervicalSafe)
  );
  const hasFalseGrip = exercise.gripTag === 'false_grip';
  const contraindications = exercise.contraindications ?? [];
  const hasLoadMetaRow = hasFalseGrip || contraindications.length > 0;
  const stepNumber =
    microStepInfo && microStepInfo.total > 0
      ? Math.min(microStepInfo.total, Math.max(1, microStepInfo.index + 1))
      : 0;
  const isFinalMicroStep = Boolean(
    microStepInfo && microStepInfo.total > 0 && stepNumber >= microStepInfo.total
  );
  const activeStepLabel = microStepInfo?.label ?? prescription?.microStepLabel;

  const headerActions = (
    <div className="flex shrink-0 items-center gap-1.5">
      {onTogglePin && (
        <button
          type="button"
          onClick={onTogglePin}
          aria-pressed={isPinned}
          aria-label={isPinned ? 'Unpin exercise' : 'Pin exercise'}
          title={isPinned ? 'Pinned in Library' : 'Pin to Library'}
          className={`flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl border transition active:scale-[0.96] ${
            isPinned
              ? 'border-deload/50 bg-deload/15 text-deload'
              : 'border-border-dim bg-surface-raised text-ink-muted hover:text-ink'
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
        title={returnLabel ?? 'Close'}
        className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl border border-border-dim bg-surface-raised text-ink-muted transition hover:text-ink active:scale-[0.96]"
      >
        <X className="h-4.5 w-4.5" strokeWidth={2} />
      </button>
    </div>
  );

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
        className="flex max-h-[85dvh] w-full max-w-[430px] flex-col rounded-t-2xl border border-border-dim bg-surface shadow-2xl"
        onClick={(event) => event.stopPropagation()}
      >
        {/* Pinned modal header */}
        <div className="shrink-0 rounded-t-2xl border-b border-border-dim bg-surface px-4 pb-3 pt-2.5">
          <div className="mx-auto mb-2.5 h-1 w-10 rounded-full bg-border-dim" aria-hidden="true" />
          {returnLabel ? (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg px-1 text-xs font-semibold text-ink-muted transition hover:text-sa active:scale-[0.98]"
                >
                  <ArrowLeft className="h-3.5 w-3.5 shrink-0" strokeWidth={2.2} />
                  <span>{returnLabel}</span>
                </button>
                {headerActions}
              </div>
              <div className="min-w-0">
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
              <div className="min-w-0">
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
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
          {/* Badges */}
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <span
                className={`rounded-md border px-2 py-0.5 text-xs font-semibold ${badgeClass}`}
              >
                {CATEGORY_LABELS[exercise.category]}
              </span>
              {exercise.methodologyTag && (
                <span className="rounded-md border border-border-dim bg-surface-raised px-2 py-0.5 text-xs font-semibold text-ink">
                  {exercise.methodologyTag}
                </span>
              )}
              <span className="rounded-md border border-border-dim bg-surface-raised px-2 py-0.5 font-mono text-xs font-semibold uppercase tracking-wide text-ink-muted">
                {isIso ? 'Hold' : 'Reps'}
              </span>
              {exercise.equipment.map((eq) => (
                <span
                  key={eq}
                  className="rounded-md border border-border-dim bg-canvas px-2 py-0.5 text-xs font-medium text-ink-dim"
                >
                  {EQUIPMENT_LABELS[eq]}
                </span>
              ))}
            </div>

            {hasLoadMetaRow && (
              <div className="flex flex-wrap items-center gap-1.5">
                {hasFalseGrip && (
                  <span className="rounded-md border border-sa/30 bg-sa/10 px-2 py-0.5 text-xs font-semibold text-sa">
                    False Grip
                  </span>
                )}
                {contraindications.length > 0 && (
                  <>
                    <span className="font-mono text-xs text-ink-dim">Load:</span>
                    {contraindications.map((tag) => (
                      <span
                        key={tag}
                        className="rounded-md border border-deload/25 bg-deload/8 px-2 py-0.5 text-xs font-medium text-ink-muted"
                      >
                        {formatContraindication(tag)}
                      </span>
                    ))}
                  </>
                )}
              </div>
            )}

            {roleText && (
              <div className="rounded-lg border border-border-dim bg-canvas/80 px-2.5 py-1.5 text-xs leading-snug text-ink">
                <span
                  className={`mr-1.5 font-mono text-xs font-bold uppercase tracking-wider ${accentTextClass}`}
                >
                  Why:
                </span>
                <span>{roleText}</span>
              </div>
            )}
          </div>

          {/* Verified local GIF/WebP loop with guaranteed 2-frame SVG fallback */}
          <ExerciseVisual exercise={exercise} accent={resolvedAccent} />

          {/* High-contrast 4-field prescription grid */}
          {prescription ? (
            <div className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-border-dim bg-border-dim">
              <SpecCell label="Sets & Reps" value={prescription.setsReps} emphasize />
              <SpecCell label="Tempo / Hold" value={formatPlainTempo(prescription.tempoOrHold)} />
              <SpecCell label="Effort" value={formatPlainEffort(prescription.intensity)} />
              <SpecCell label="Rest" value={formatPlainRest(prescription.restCue)} />
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-border-dim bg-border-dim">
              <SpecCell label="Tempo / Hold" value={formatPlainTempo(exercise.defaultTempoOrHold)} emphasize />
              <SpecCell label="Effort" value={formatPlainEffort(exercise.defaultIntensity)} />
            </div>
          )}

          {bandText && (
            <div className="rounded-xl border border-border-dim bg-canvas/70 px-3 py-2 text-xs text-ink-muted">
              <span className="mr-1.5 font-mono text-xs font-bold uppercase tracking-wider text-ink-dim">
                Band Step:
              </span>
              <span className="text-ink">{formatPlainText(bandText)}</span>
            </div>
          )}

          {/* Key Cue + Stop if + To level up */}
          <section className="space-y-2.5 rounded-xl border border-border-dim bg-canvas/80 p-3">
            <div>
              <div
                className={`mb-0.5 font-mono text-xs font-bold uppercase tracking-wider ${accentTextClass}`}
              >
                Main Cue
              </div>
              <p className="text-[13px] font-semibold leading-snug text-ink">{keyCueText}</p>
            </div>

            {stopRuleText && (
              <div className="border-t border-border-dim pt-2">
                <div className="mb-0.5 flex items-center gap-1.5 font-mono text-xs font-bold uppercase tracking-wider text-deload">
                  <ShieldAlert className="h-3.5 w-3.5 shrink-0" strokeWidth={2.2} />
                  <span>Stop if</span>
                </div>
                <p className="text-[12.5px] leading-snug text-ink-muted">{stopRuleText}</p>
              </div>
            )}

            {(unlockRuleText || activeStepLabel || onAdvanceMicroStep) && (
              <div className="space-y-2 border-t border-border-dim pt-2">
                <div>
                  <div className="mb-0.5 flex items-center gap-1.5 font-mono text-xs font-bold uppercase tracking-wider text-done">
                    <Target className="h-3.5 w-3.5 shrink-0" strokeWidth={2.3} />
                    <span>To level up</span>
                  </div>
                  {unlockRuleText && (
                    <p className="text-[12.5px] leading-snug text-ink-muted">
                      {unlockRuleText}
                    </p>
                  )}
                </div>

                {activeStepLabel && (
                  <div className="rounded-lg border border-done/25 bg-done/8 px-2.5 py-1.5 font-mono text-xs font-semibold leading-snug text-ink">
                    {microStepInfo && microStepInfo.total > 0
                      ? `Step ${stepNumber}/${microStepInfo.total} · ${formatPlainText(activeStepLabel)}`
                      : formatPlainText(activeStepLabel)}
                  </div>
                )}

                {onAdvanceMicroStep && (
                  <button
                    type="button"
                    onClick={onAdvanceMicroStep}
                    className="flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl border border-done/45 bg-done/15 px-3 text-xs font-bold text-done transition hover:bg-done/20 active:scale-[0.98]"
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

          {/* Optional Apply Scope chip for swaps */}
          {showSwapScope && applyScope && onChangeApplyScope && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border-dim bg-canvas/60 px-3 py-2">
              <span className="font-mono text-xs font-bold uppercase tracking-wider text-ink-dim">
                Apply Swap To
              </span>
              <div className="inline-flex rounded-lg border border-border-dim bg-surface p-0.5">
                <button
                  type="button"
                  onClick={() => onChangeApplyScope('week')}
                  aria-pressed={applyScope === 'week'}
                  className={`min-h-[44px] rounded-md px-3 text-xs font-semibold transition ${
                    applyScope === 'week'
                      ? 'bg-sa text-canvas'
                      : 'text-ink-dim hover:text-ink-muted'
                  }`}
                >
                  This week
                </button>
                <button
                  type="button"
                  onClick={() => onChangeApplyScope('phase')}
                  aria-pressed={applyScope === 'phase'}
                  className={`min-h-[44px] rounded-md px-3 text-xs font-semibold transition ${
                    applyScope === 'phase'
                      ? 'bg-sa text-canvas'
                      : 'text-ink-dim hover:text-ink-muted'
                  }`}
                >
                  Full phase
                </button>
              </div>
            </div>
          )}

          {/* 1-Tap Difficulty Adjuster */}
          {ladderInfo && (
            <section className="rounded-xl border border-border-dim bg-canvas/70 p-3">
              <div className="mb-2 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="truncate text-xs font-semibold text-ink">
                      {ladderInfo.skillName}
                    </span>
                    {ladderInfo.isOverridden && (
                      <span className="shrink-0 rounded border border-deload/40 bg-deload/15 px-1.5 py-0.5 font-mono text-xs font-bold uppercase text-deload">
                        Swapped
                      </span>
                    )}
                  </div>
                  <div className="font-mono text-xs text-ink-muted tabular-nums">
                    Rung {ladderInfo.rung} / {ladderInfo.totalRungs}
                  </div>
                </div>
                {ladderInfo.isOverridden && ladderInfo.onResetOverride && (
                  <button
                    type="button"
                    onClick={ladderInfo.onResetOverride}
                    className="flex min-h-[44px] shrink-0 items-center gap-1 rounded-lg border border-border-dim bg-surface px-3 text-xs font-semibold text-ink-muted transition hover:text-ink active:scale-[0.96]"
                  >
                    <RotateCcw className="h-3.5 w-3.5" strokeWidth={2} />
                    <span>Default</span>
                  </button>
                )}
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={ladderInfo.onRegress}
                  disabled={!ladderInfo.canRegress}
                  className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-border-dim bg-surface-raised px-3 text-xs font-semibold text-ink transition hover:border-ink-dim active:scale-[0.98] disabled:opacity-35 disabled:active:scale-100"
                >
                  <ArrowLeft className="h-4 w-4 shrink-0" strokeWidth={2} />
                  <span>Easier Rung</span>
                </button>
                <button
                  type="button"
                  onClick={ladderInfo.onProgress}
                  disabled={!ladderInfo.canProgress}
                  className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-border-dim bg-surface-raised px-3 text-xs font-semibold text-ink transition hover:border-ink-dim active:scale-[0.98] disabled:opacity-35 disabled:active:scale-100"
                >
                  <span>Harder Rung</span>
                  <ArrowRight className="h-4 w-4 shrink-0" strokeWidth={2} />
                </button>
              </div>
            </section>
          )}

          {/* Lateral gym / equipment swaps */}
          {lateralSwaps.length > 0 && (
            <section className="rounded-xl border border-border-dim bg-canvas/70 p-3">
              <div className="mb-2 flex items-center gap-1.5 font-mono text-xs font-bold uppercase tracking-wider text-ink-dim">
                <ArrowLeftRight className="h-3.5 w-3.5" strokeWidth={2} />
                <span>Equipment / Lateral Swaps</span>
              </div>
              <div className="space-y-1.5">
                {lateralSwaps.map((swap) => (
                  <button
                    key={swap.id}
                    type="button"
                    onClick={swap.onSwap}
                    className="flex min-h-[44px] w-full items-center justify-between gap-2 rounded-xl border border-border-dim bg-surface-raised px-3 text-left text-xs font-semibold text-ink transition hover:border-sa/45 hover:text-sa active:scale-[0.98]"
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

          {/* Setup / Execution / Form cues */}
          <div className="space-y-2.5">
            {exercise.setupCues.length > 0 && (
              <CueSection title="Setup" items={exercise.setupCues} />
            )}
            {exercise.executionCues.length > 0 && (
              <CueSection title="Execution" items={exercise.executionCues} />
            )}
            {exercise.formCues.length > 0 && (
              <CueSection title="Form Cues" items={exercise.formCues} />
            )}
          </div>

          {/* Concise collapsible cervical / joint alignment cue + 1-tap swap */}
          {hasNeckSection && (
            <div className="rounded-xl border border-gtg/30 bg-gtg/6">
              {exercise.neckSafetyCue && (
                <button
                  type="button"
                  onClick={() => setNeckCueOpen((prev) => !prev)}
                  aria-expanded={neckCueOpen}
                  className="flex min-h-[44px] w-full items-center justify-between gap-2 px-3.5 text-left transition active:scale-[0.99]"
                >
                  <span className="flex items-center gap-2 text-xs font-semibold text-gtg">
                    <ShieldCheck className="h-4 w-4 shrink-0" strokeWidth={2} />
                    <span>Cervical / joint alignment cue</span>
                  </span>
                  {neckCueOpen ? (
                    <ChevronUp className="h-4 w-4 shrink-0 text-gtg/80" />
                  ) : (
                    <ChevronDown className="h-4 w-4 shrink-0 text-gtg/80" />
                  )}
                </button>
              )}

              {exercise.neckSafetyCue && neckCueOpen && (
                <p className="border-t border-gtg/20 px-3.5 py-2.5 text-xs leading-relaxed text-ink-muted">
                  {exercise.neckSafetyCue}
                </p>
              )}

              {onSwapCervicalSafe && (
                <div
                  className={
                    exercise.neckSafetyCue ? 'border-t border-gtg/20 p-2.5' : 'p-2.5'
                  }
                >
                  <button
                    type="button"
                    onClick={onSwapCervicalSafe}
                    className="flex min-h-[44px] w-full items-center justify-between gap-2 rounded-lg border border-gtg/40 bg-canvas/80 px-3 text-left text-xs font-semibold text-gtg transition hover:bg-gtg/12 active:scale-[0.98]"
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <ArrowLeftRight className="h-3.5 w-3.5 shrink-0" strokeWidth={2} />
                      <span className="truncate">
                        {cervicalSwapName
                          ? `Swap: ${cervicalSwapName}`
                          : 'Use cervical-safe variation'}
                      </span>
                    </span>
                    <span className="shrink-0 font-mono text-xs uppercase tracking-wider text-gtg/80">
                      1-Tap
                    </span>
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Tier 3: On-demand Tap-to-Play Real Form Demo (zero background iframes / autoplay) */}
          <div className="rounded-xl border border-border-dim bg-surface-raised">
            <button
              type="button"
              onClick={() => setFormDemoOpen((prev) => !prev)}
              aria-expanded={formDemoOpen}
              className="flex min-h-[46px] w-full items-center justify-between gap-2 px-4 text-left text-[13px] font-semibold text-ink transition hover:bg-canvas/40 active:scale-[0.98]"
            >
              <span className="flex items-center gap-2">
                {isOnline ? (
                  <PlayCircle className="h-4 w-4 shrink-0 text-sa" strokeWidth={2} />
                ) : (
                  <WifiOff className="h-4 w-4 shrink-0 text-ink-dim" strokeWidth={2} />
                )}
                <span>Watch Real Form Demo</span>
              </span>
              <span className="flex shrink-0 items-center gap-1.5 text-xs font-medium text-ink-dim">
                {!isOnline && <span>Requires internet</span>}
                {formDemoOpen ? (
                  <ChevronUp className="h-4 w-4" />
                ) : (
                  <ChevronDown className="h-4 w-4" />
                )}
              </span>
            </button>

            {formDemoOpen && (
              <div className="space-y-2.5 border-t border-border-dim/80 bg-canvas/60 px-3.5 py-3">
                <p className="text-xs leading-relaxed text-ink-muted">
                  {isOnline
                    ? `Opens a curated high-signal form search for "${exercise.youtubeQuery}" only when you tap below — nothing loads in the background.`
                    : 'You appear to be offline. Real human video search requires internet; use the local Clip or animated FK Diagram above meanwhile.'}
                </p>
                {isOnline && (
                  <a
                    href={youtubeUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg border border-sa/40 bg-sa/12 px-3.5 text-xs font-bold text-sa transition hover:bg-sa/20 active:scale-[0.98]"
                  >
                    <ExternalLink className="h-3.5 w-3.5 shrink-0" strokeWidth={2.2} />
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
    <div className="bg-canvas/85 px-3 py-2">
      <div className="text-xs font-medium uppercase tracking-wider text-ink-dim">
        {label}
      </div>
      <div
        className={`mt-0.5 font-mono text-[12.5px] leading-snug tabular-nums ${
          emphasize ? 'font-bold text-ink' : 'font-semibold text-ink-muted'
        }`}
      >
        {value}
      </div>
    </div>
  );
}

function CueSection({ title, items }: { title: string; items: string[] }) {
  return (
    <section className="rounded-xl border border-border-dim bg-canvas/60 p-3">
      <h3 className="mb-1.5 font-mono text-xs font-bold uppercase tracking-wider text-ink-dim">
        {title}
      </h3>
      <ul className="space-y-1.5">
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
    </section>
  );
}

export default ExerciseModal;
