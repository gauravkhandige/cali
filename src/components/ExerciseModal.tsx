import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowLeftRight,
  ArrowRight,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  RotateCcw,
  ShieldCheck,
  Timer,
  X,
} from 'lucide-react';
import type {
  EquipmentTag,
  ExerciseCategory,
  ExerciseDef,
  Prescription,
} from '../types/training';
import { ExerciseDiagram, type DiagramAccent } from './ExerciseDiagram';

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

export interface ExerciseModalProps {
  exercise: ExerciseDef | null;
  prescription?: Prescription | null;
  onClose: () => void;
  accent?: DiagramAccent;
  ladderInfo?: ExerciseLadderInfo;
  onStartHoldTimer?: (targetSec: number, label: string) => void;
  onSwapCervicalSafe?: () => void;
  cervicalSwapName?: string;
}

const CATEGORY_LABELS: Record<ExerciseCategory, string> = {
  sa_push: 'SA Push',
  sa_pull: 'SA Pull',
  sa_skill: 'SA Skill',
  ba_push: 'BA Push',
  ba_pull: 'BA Pull',
  ba_legs: 'BA Legs',
  core: 'Core',
  mobility: 'Mobility',
  prehab: 'Prehab',
  football: 'Football',
  gtg: 'GtG',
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

const ACCENT_PRIMARY_BTN_CLASS: Record<DiagramAccent, string> = {
  sa: 'bg-sa text-canvas',
  cyan: 'bg-sa text-canvas',
  ba: 'bg-ba text-canvas',
  orange: 'bg-ba text-canvas',
  football: 'bg-football text-canvas',
  emerald: 'bg-football text-canvas',
  gtg: 'bg-gtg text-canvas',
  purple: 'bg-gtg text-canvas',
  deload: 'bg-deload text-canvas',
  amber: 'bg-deload text-canvas',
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

function formatRestDuration(seconds: number): string {
  if (seconds >= 60 && seconds % 60 === 0) {
    return `${seconds / 60}m`;
  }
  if (seconds >= 60) {
    return `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
  }
  return `${seconds}s`;
}

export function ExerciseModal({
  exercise,
  prescription = null,
  onClose,
  accent,
  ladderInfo,
  onStartHoldTimer,
  onSwapCervicalSafe,
  cervicalSwapName,
}: ExerciseModalProps) {
  const [neckCueOpen, setNeckCueOpen] = useState(false);

  useEffect(() => {
    setNeckCueOpen(false);
  }, [exercise?.id]);

  useEffect(() => {
    if (!exercise) {
      return;
    }

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [exercise, onClose]);

  if (!exercise) {
    return null;
  }

  const resolvedAccent = accent ?? inferAccent(exercise.category);
  const badgeClass = ACCENT_BADGE_CLASS[resolvedAccent];
  const primaryBtnClass = ACCENT_PRIMARY_BTN_CLASS[resolvedAccent];
  const isIso = exercise.isIsometric || Boolean(prescription?.isIsometric);
  const holdTargetSec = prescription?.targetHoldSec ?? 15;
  const youtubeUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(
    exercise.youtubeQuery
  )}`;

  const hasNeckSection = Boolean(exercise.neckSafetyCue || onSwapCervicalSafe);

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 backdrop-blur-[2px]"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={`${exercise.name} details`}
    >
      <div
        className="pb-safe max-h-[90dvh] w-full max-w-[460px] overflow-y-auto rounded-t-2xl border border-border-dim bg-surface shadow-2xl"
        onClick={(event) => event.stopPropagation()}
      >
        {/* Sticky sheet header */}
        <div className="sticky top-0 z-20 border-b border-border-dim bg-surface/95 px-4 pb-3 pt-2.5 backdrop-blur-md">
          <div className="mx-auto mb-2.5 h-1 w-10 rounded-full bg-border-dim" aria-hidden="true" />
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <h2 className="text-[17px] font-bold leading-snug tracking-tight text-ink">
                {exercise.name}
              </h2>
              <p className="mt-0.5 text-[12px] leading-snug text-ink-muted">
                {exercise.defaultCue}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close exercise modal"
              className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl border border-border-dim bg-surface-raised text-ink-muted transition hover:text-ink active:scale-[0.96]"
            >
              <X className="h-4.5 w-4.5" strokeWidth={2} />
            </button>
          </div>
        </div>

        <div className="space-y-4 p-4">
          {/* Category, modality, and equipment badges */}
          <div className="flex flex-wrap items-center gap-1.5">
            <span
              className={`rounded-md border px-2 py-0.5 text-[11px] font-semibold ${badgeClass}`}
            >
              {CATEGORY_LABELS[exercise.category]}
            </span>
            <span className="rounded-md border border-border-dim bg-surface-raised px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wide text-ink-muted">
              {isIso ? 'Isometric Hold' : 'Dynamic Reps'}
            </span>
            {exercise.equipment.map((eq) => (
              <span
                key={eq}
                className="rounded-md border border-border-dim bg-canvas px-2 py-0.5 text-[10px] font-medium text-ink-dim"
              >
                {EQUIPMENT_LABELS[eq]}
              </span>
            ))}
          </div>

          {/* 2-frame biomechanical diagram */}
          <ExerciseDiagram spec={exercise.diagram} accent={resolvedAccent} />

          {/* Prescription readout strip */}
          {prescription && (
            <div className="grid grid-cols-3 gap-1.5 rounded-xl border border-border-dim bg-canvas/70 p-2.5">
              <div className="min-w-0">
                <div className="text-[10px] font-medium uppercase tracking-wider text-ink-dim">
                  Prescription
                </div>
                <div className="mt-0.5 truncate font-mono text-[13px] font-bold text-ink tabular-nums">
                  {/^\d+\s*[×x]\s*/i.test(prescription.targetText.trim())
                    ? prescription.targetText.trim()
                    : `${prescription.sets} × ${prescription.targetText.trim()}`}
                </div>
              </div>
              <div className="min-w-0 border-l border-border-dim pl-2.5">
                <div className="text-[10px] font-medium uppercase tracking-wider text-ink-dim">
                  Rest
                </div>
                <div className="mt-0.5 font-mono text-[13px] font-bold text-ink tabular-nums">
                  {formatRestDuration(prescription.restSec)}
                </div>
              </div>
              <div className="min-w-0 border-l border-border-dim pl-2.5">
                <div className="text-[10px] font-medium uppercase tracking-wider text-ink-dim">
                  {prescription.tempo ? 'Tempo' : prescription.rpeTarget ? 'RPE' : 'Block'}
                </div>
                <div className="mt-0.5 truncate font-mono text-[13px] font-bold text-ink tabular-nums">
                  {prescription.tempo ??
                    (prescription.rpeTarget
                      ? prescription.rpeTarget.replace(/^RPE\s*/i, '')
                      : prescription.blockLabel)}
                </div>
              </div>
            </div>
          )}

          {/* 1-tap Ladder Rung Override */}
          {ladderInfo && (
            <section className="rounded-xl border border-border-dim bg-canvas/70 p-3">
              <div className="mb-2 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="truncate text-[12px] font-semibold text-ink">
                      {ladderInfo.skillName}
                    </span>
                    {ladderInfo.isOverridden && (
                      <span className="shrink-0 rounded border border-deload/40 bg-deload/15 px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase text-deload">
                        Swapped
                      </span>
                    )}
                  </div>
                  <div className="font-mono text-[11px] text-ink-muted tabular-nums">
                    Rung {ladderInfo.rung} / {ladderInfo.totalRungs}
                  </div>
                </div>
                {ladderInfo.isOverridden && ladderInfo.onResetOverride && (
                  <button
                    type="button"
                    onClick={ladderInfo.onResetOverride}
                    className="flex min-h-[36px] shrink-0 items-center gap-1 rounded-lg border border-border-dim bg-surface px-2.5 text-[11px] font-semibold text-ink-muted transition hover:text-ink active:scale-[0.96]"
                  >
                    <RotateCcw className="h-3 w-3" strokeWidth={2} />
                    <span>Default</span>
                  </button>
                )}
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={ladderInfo.onRegress}
                  disabled={!ladderInfo.canRegress}
                  className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-border-dim bg-surface-raised px-3 text-[12px] font-semibold text-ink transition hover:border-ink-dim active:scale-[0.98] disabled:opacity-35 disabled:active:scale-100"
                >
                  <ArrowLeft className="h-4 w-4 shrink-0" strokeWidth={2} />
                  <span>Easier Rung</span>
                </button>
                <button
                  type="button"
                  onClick={ladderInfo.onProgress}
                  disabled={!ladderInfo.canProgress}
                  className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-border-dim bg-surface-raised px-3 text-[12px] font-semibold text-ink transition hover:border-ink-dim active:scale-[0.98] disabled:opacity-35 disabled:active:scale-100"
                >
                  <span>Harder Rung</span>
                  <ArrowRight className="h-4 w-4 shrink-0" strokeWidth={2} />
                </button>
              </div>
            </section>
          )}

          {/* Action buttons */}
          <div className="flex flex-col gap-2 sm:flex-row">
            {isIso && onStartHoldTimer && (
              <button
                type="button"
                onClick={() => onStartHoldTimer(holdTargetSec, exercise.shortName)}
                className={`flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl px-4 text-[13px] font-bold transition active:scale-[0.98] ${primaryBtnClass}`}
              >
                <Timer className="h-4 w-4 shrink-0" strokeWidth={2.2} />
                <span className="tabular-nums">Start {holdTargetSec}s Hold Timer</span>
              </button>
            )}

            <a
              href={youtubeUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl border border-border-dim bg-surface-raised px-4 text-[13px] font-semibold text-ink transition hover:border-ink-dim active:scale-[0.98]"
            >
              <ExternalLink className="h-4 w-4 shrink-0 text-ink-muted" strokeWidth={2} />
              <span>Watch Form on YouTube</span>
            </a>
          </div>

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

          {/* Concise collapsible neck alignment cue + optional 1-tap swap */}
          {hasNeckSection && (
            <div className="rounded-xl border border-gtg/30 bg-gtg/6">
              {exercise.neckSafetyCue && (
                <button
                  type="button"
                  onClick={() => setNeckCueOpen((prev) => !prev)}
                  aria-expanded={neckCueOpen}
                  className="flex min-h-[44px] w-full items-center justify-between gap-2 px-3.5 text-left transition active:scale-[0.99]"
                >
                  <span className="flex items-center gap-2 text-[12px] font-semibold text-gtg">
                    <ShieldCheck className="h-4 w-4 shrink-0" strokeWidth={2} />
                    <span>Neck alignment cue</span>
                  </span>
                  {neckCueOpen ? (
                    <ChevronUp className="h-4 w-4 shrink-0 text-gtg/80" />
                  ) : (
                    <ChevronDown className="h-4 w-4 shrink-0 text-gtg/80" />
                  )}
                </button>
              )}

              {exercise.neckSafetyCue && neckCueOpen && (
                <p className="border-t border-gtg/20 px-3.5 py-2.5 text-[12px] leading-relaxed text-ink-muted">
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
                    className="flex min-h-[44px] w-full items-center justify-between gap-2 rounded-lg border border-gtg/40 bg-canvas/80 px-3 text-left text-[12px] font-semibold text-gtg transition hover:bg-gtg/12 active:scale-[0.98]"
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <ArrowLeftRight className="h-3.5 w-3.5 shrink-0" strokeWidth={2} />
                      <span className="truncate">
                        {cervicalSwapName
                          ? `Swap: ${cervicalSwapName}`
                          : 'Use cervical-safe variation'}
                      </span>
                    </span>
                    <span className="shrink-0 font-mono text-[10px] uppercase tracking-wider text-gtg/80">
                      1-Tap
                    </span>
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

interface CueSectionProps {
  title: string;
  items: string[];
}

function CueSection({ title, items }: CueSectionProps) {
  return (
    <section className="rounded-xl border border-border-dim bg-canvas/60 p-3">
      <h3 className="mb-1.5 font-mono text-[10px] font-bold uppercase tracking-wider text-ink-dim">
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
