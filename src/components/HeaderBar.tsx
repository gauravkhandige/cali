import { Clock, Settings, Smartphone } from 'lucide-react';
import type { IntensityMode } from '../types/training';
import { formatShortDate } from '../utils/dateUtils';

export interface HeaderBarProps {
  dateLabel?: string;
  phaseNumber: number;
  weekNumber: number;
  totalWeeks?: number;
  isDeload?: boolean;
  wakeLockEnabled: boolean;
  wakeLockSupported?: boolean;
  wakeLockActive?: boolean;
  onToggleWakeLock: () => void;
  intensityMode: IntensityMode;
  onCycleIntensityMode: () => void;
  onOpenTimer: () => void;
  onOpenSettings: () => void;
  restRemaining?: number | null;
  sessionRunning?: boolean;
  sessionRemaining?: number;
}

const INTENSITY_META: Record<
  IntensityMode,
  { short: string; aria: string; className: string }
> = {
  full: {
    short: 'Full',
    aria: 'Intensity mode: 100% Full Send. Tap to cycle.',
    className: 'border-sa/40 bg-sa/10 text-sa',
  },
  moderate: {
    short: '85%',
    aria: 'Intensity mode: 85% Moderate. Tap to cycle.',
    className: 'border-deload/45 bg-deload/10 text-deload',
  },
  cervical_safe: {
    short: 'Safe',
    aria: 'Intensity mode: Cervical-Safe. Tap to cycle.',
    className: 'border-gtg/45 bg-gtg/12 text-gtg',
  },
};

function formatCompactSeconds(totalSec: number): string {
  const clamped = Math.max(0, Math.ceil(totalSec));
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function HeaderBar({
  dateLabel,
  phaseNumber,
  weekNumber,
  totalWeeks,
  isDeload = false,
  wakeLockEnabled,
  wakeLockSupported = true,
  wakeLockActive,
  onToggleWakeLock,
  intensityMode,
  onCycleIntensityMode,
  onOpenTimer,
  onOpenSettings,
  restRemaining = null,
  sessionRunning = false,
}: HeaderBarProps) {
  const displayDate = dateLabel ?? formatShortDate();
  const intensity = INTENSITY_META[intensityMode];
  const isLockOn = wakeLockActive ?? wakeLockEnabled;
  const hasActiveRest = restRemaining !== null && restRemaining > 0;

  return (
    <header className="pt-safe sticky top-0 z-30 border-b border-border-dim bg-canvas/95 backdrop-blur-md">
      <div className="mx-auto flex h-14 w-full max-w-[460px] items-center justify-between gap-1.5 px-2.5">
        {/* Left: Date + Phase/Week pill */}
        <div className="flex min-w-0 flex-col justify-center gap-0.5">
          <span className="truncate whitespace-nowrap text-[13px] font-semibold leading-none tracking-tight text-ink">
            {displayDate}
          </span>
          <div className="flex items-center gap-1.5">
            <span
              className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-1.5 py-0.5 font-mono text-[10px] font-semibold leading-none tabular-nums ${
                isDeload
                  ? 'border-deload/50 bg-deload/15 text-deload'
                  : 'border-border-dim bg-surface text-ink-muted'
              }`}
            >
              {isDeload && (
                <span className="h-1.5 w-1.5 rounded-full bg-deload" aria-hidden="true" />
              )}
              <span>
                P{phaseNumber} · W{weekNumber}
                {totalWeeks ? `/${totalWeeks}` : ''}
              </span>
              {isDeload && <span className="tracking-wide">DELOAD</span>}
            </span>
          </div>
        </div>

        {/* Right: Quick gym controls */}
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={onToggleWakeLock}
            disabled={!wakeLockSupported}
            aria-label={
              !wakeLockSupported
                ? 'Screen wake lock unavailable on this browser'
                : isLockOn
                  ? 'Keep screen awake: ON. Tap to turn off.'
                  : 'Keep screen awake: OFF. Tap to keep screen awake.'
            }
            aria-pressed={isLockOn}
            title={
              !wakeLockSupported
                ? 'Wake lock unsupported'
                : isLockOn
                  ? 'Screen awake ON'
                  : 'Keep screen awake'
            }
            className={`flex min-h-[44px] min-w-[38px] items-center justify-center rounded-xl border transition active:scale-[0.96] disabled:opacity-40 ${
              isLockOn
                ? 'border-sa/50 bg-sa/12 text-sa shadow-[0_0_12px_rgba(56,189,248,0.18)]'
                : 'border-border-dim bg-surface text-ink-muted hover:text-ink'
            }`}
          >
            <Smartphone className="h-4 w-4" strokeWidth={2} />
          </button>

          <button
            type="button"
            onClick={onCycleIntensityMode}
            aria-label={intensity.aria}
            className={`flex min-h-[44px] min-w-[48px] items-center justify-center rounded-xl border px-2 font-mono text-[11px] font-bold tracking-tight transition active:scale-[0.96] ${intensity.className}`}
          >
            {intensity.short}
          </button>

          <button
            type="button"
            onClick={onOpenTimer}
            aria-label={
              hasActiveRest
                ? `Open timer drawer. Rest remaining ${formatCompactSeconds(restRemaining)}.`
                : 'Open timer and stopwatch drawer'
            }
            className={`relative flex min-h-[44px] items-center justify-center gap-1 rounded-xl border px-2.5 transition active:scale-[0.96] ${
              hasActiveRest
                ? 'border-done/50 bg-done/12 text-done'
                : sessionRunning
                  ? 'border-sa/45 bg-sa/10 text-sa'
                  : 'border-border-dim bg-surface text-ink-muted hover:text-ink'
            }`}
          >
            <Clock className="h-4 w-4 shrink-0" strokeWidth={2} />
            {hasActiveRest ? (
              <span className="font-mono text-[11px] font-bold leading-none tabular-nums">
                {formatCompactSeconds(restRemaining)}
              </span>
            ) : (
              sessionRunning && (
                <span
                  className="absolute right-1.5 top-2 h-1.5 w-1.5 rounded-full bg-sa"
                  aria-hidden="true"
                />
              )
            )}
          </button>

          <button
            type="button"
            onClick={onOpenSettings}
            aria-label="Open settings"
            className="flex min-h-[44px] min-w-[38px] items-center justify-center rounded-xl border border-border-dim bg-surface text-ink-muted transition hover:text-ink active:scale-[0.96]"
          >
            <Settings className="h-4 w-4" strokeWidth={2} />
          </button>
        </div>
      </div>
    </header>
  );
}

export default HeaderBar;
