import { ChevronRight, HelpCircle, SlidersHorizontal } from 'lucide-react';
import type { EquipmentProfileMode, IntensityMode, ReadinessPreset } from '../types/training';

export interface HeaderBarProps {
  phaseNumber: number;
  weekNumber: number;
  isDeload?: boolean;
  onOpenProgram: () => void;
  intensityMode: IntensityMode;
  activeReadiness: ReadinessPreset;
  equipmentProfileMode: EquipmentProfileMode;
  onOpenSessionSetup: () => void;
  onOpenPlaybook?: () => void;
}

const INTENSITY_SHORT: Record<IntensityMode, string> = {
  full: '100%',
  moderate: '85%',
  cervical_safe: 'C-Safe',
};

export function HeaderBar({
  phaseNumber,
  weekNumber,
  isDeload = false,
  onOpenProgram,
  intensityMode,
  activeReadiness,
  equipmentProfileMode,
  onOpenSessionSetup,
  onOpenPlaybook,
}: HeaderBarProps) {
  const isHome = equipmentProfileMode === 'home';
  const dotColor =
    activeReadiness === 'neck_tight' || intensityMode === 'cervical_safe'
      ? 'bg-gtg'
      : activeReadiness === 'tired' ||
          activeReadiness === 'tendons_tender' ||
          intensityMode === 'moderate'
        ? 'bg-deload'
        : 'bg-done';

  const statusLabel = `${INTENSITY_SHORT[intensityMode]}${isHome ? ' · Home' : ''}`;

  return (
    <header className="pt-safe sticky top-0 z-30 border-b border-white/[0.06] bg-canvas/95 backdrop-blur-md">
      <div className="mx-auto flex h-[50px] w-full max-w-[430px] items-center justify-between gap-2 px-4">
        <button
          type="button"
          onClick={onOpenProgram}
          aria-label={`Phase ${phaseNumber}, Week ${weekNumber}${
            isDeload ? ', Deload' : ''
          }. Open Plan.`}
          className="inline-flex min-h-[44px] items-center gap-1.5 whitespace-nowrap rounded-xl border border-white/[0.08] bg-surface px-2.5 font-mono text-xs font-bold leading-none text-ink tabular-nums transition hover:border-white/[0.16] hover:bg-surface-raised active:scale-[0.97]"
        >
          {isDeload && (
            <span className="h-1.5 w-1.5 rounded-full bg-deload" aria-hidden="true" />
          )}
          <span className={isDeload ? 'text-deload' : 'text-ink'}>
            P{phaseNumber} · W{weekNumber}
          </span>
          {isDeload && (
            <span className="text-xs font-semibold uppercase tracking-wide text-deload">
              Test
            </span>
          )}
          <ChevronRight
            className="h-3.5 w-3.5 shrink-0 text-ink-muted"
            strokeWidth={2.2}
            aria-hidden="true"
          />
        </button>

        <div className="flex shrink-0 items-center gap-1.5">
          {onOpenPlaybook && (
            <button
              type="button"
              onClick={onOpenPlaybook}
              aria-label="Open training playbook and walkthrough"
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-white/[0.08] bg-surface text-ink-muted transition hover:border-white/[0.16] hover:text-ink active:scale-[0.96] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sa/60"
            >
              <HelpCircle className="h-4.5 w-4.5" strokeWidth={2} aria-hidden="true" />
            </button>
          )}

          <button
            type="button"
            onClick={onOpenSessionSetup}
            aria-label={`Session setup: ${statusLabel}, readiness ${activeReadiness}. Tap to adjust.`}
            className="inline-flex min-h-[44px] items-center gap-2 whitespace-nowrap rounded-full border border-white/[0.10] bg-surface-raised px-3 font-mono text-xs font-semibold leading-none text-ink-muted tabular-nums transition hover:border-white/[0.18] hover:text-ink active:scale-[0.97]"
          >
            <span className={`h-2 w-2 shrink-0 rounded-full ${dotColor}`} aria-hidden="true" />
            <span className="text-ink">{statusLabel}</span>
            <SlidersHorizontal
              className="h-3.5 w-3.5 shrink-0 text-ink-muted"
              strokeWidth={2}
              aria-hidden="true"
            />
          </button>
        </div>
      </div>
    </header>
  );
}

export default HeaderBar;
