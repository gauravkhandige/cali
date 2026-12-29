import { Home, Dumbbell } from 'lucide-react';
import type { EquipmentProfileMode, IntensityMode } from '../types/training';

export interface HeaderBarProps {
  phaseNumber: number;
  weekNumber: number;
  isDeload?: boolean;
  onOpenProgram: () => void;
  intensityMode: IntensityMode;
  onCycleIntensityMode: () => void;
  equipmentProfileMode: EquipmentProfileMode;
  onToggleEquipmentProfile: () => void;
}

const INTENSITY_META: Record<
  IntensityMode,
  { label: string; aria: string; className: string }
> = {
  full: {
    label: '100%',
    aria: 'Effort mode: 100% Full Send. Tap to cycle.',
    className: 'border-sa/45 bg-sa/12 text-sa',
  },
  moderate: {
    label: '85%',
    aria: 'Effort mode: 85% Moderate. Tap to cycle.',
    className: 'border-deload/50 bg-deload/12 text-deload',
  },
  cervical_safe: {
    label: 'C-Safe',
    aria: 'Effort mode: Cervical-Safe. Tap to cycle.',
    className: 'border-gtg/50 bg-gtg/14 text-gtg',
  },
};

export function HeaderBar({
  phaseNumber,
  weekNumber,
  isDeload = false,
  onOpenProgram,
  intensityMode,
  onCycleIntensityMode,
  equipmentProfileMode,
  onToggleEquipmentProfile,
}: HeaderBarProps) {
  const intensity = INTENSITY_META[intensityMode];
  const isHome = equipmentProfileMode === 'home';

  return (
    <header className="pt-safe sticky top-0 z-30 border-b border-border-dim bg-canvas/95 backdrop-blur-md">
      <div className="mx-auto flex h-[51px] w-full max-w-[430px] items-center justify-between gap-1.5 px-3">
        <button
          type="button"
          onClick={onOpenProgram}
          aria-label={`Phase ${phaseNumber}, Week ${weekNumber}${
            isDeload ? ', Deload' : ''
          }. Open Week & Plan.`}
          className={`relative inline-flex min-h-[40px] items-center gap-1.5 whitespace-nowrap rounded-full border px-3 font-mono text-xs font-bold leading-none tabular-nums transition after:absolute after:-inset-y-1 after:inset-x-0 after:content-[''] active:scale-[0.96] ${
            isDeload
              ? 'border-deload/55 bg-deload/15 text-deload'
              : 'border-border-dim bg-surface text-ink hover:border-sa/40'
          }`}
        >
          {isDeload && (
            <span className="h-1.5 w-1.5 rounded-full bg-deload" aria-hidden="true" />
          )}
          <span>
            P{phaseNumber} · W{weekNumber}
          </span>
          {isDeload && (
            <span className="text-xs font-semibold uppercase tracking-wide">
              DL
            </span>
          )}
        </button>

        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={onToggleEquipmentProfile}
            aria-label={`Equipment mode: ${
              isHome ? 'Home Low Parallettes' : 'Gym + Low Parallettes'
            }. Tap to switch.`}
            aria-pressed={isHome}
            className={`relative inline-flex min-h-[40px] items-center gap-1 whitespace-nowrap rounded-full border px-2.5 text-xs font-bold leading-none transition after:absolute after:-inset-y-1 after:inset-x-0 after:content-[''] active:scale-[0.96] ${
              isHome
                ? 'border-football/50 bg-football/14 text-football'
                : 'border-border-dim bg-surface text-ink-muted hover:text-ink'
            }`}
          >
            {isHome ? (
              <Home className="h-3.5 w-3.5 shrink-0" strokeWidth={2.2} />
            ) : (
              <Dumbbell className="h-3.5 w-3.5 shrink-0" strokeWidth={2.2} />
            )}
            <span>{isHome ? 'Home' : 'Gym'}</span>
          </button>

          <button
            type="button"
            onClick={onCycleIntensityMode}
            aria-label={intensity.aria}
            className={`relative inline-flex min-h-[40px] min-w-[66px] items-center justify-center whitespace-nowrap rounded-full border px-3 font-mono text-xs font-bold leading-none tracking-tight tabular-nums transition after:absolute after:-inset-y-1 after:inset-x-0 after:content-[''] active:scale-[0.96] ${intensity.className}`}
          >
            {intensity.label}
          </button>
        </div>
      </div>
    </header>
  );
}

export default HeaderBar;
