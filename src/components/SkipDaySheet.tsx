import { CalendarClock, CalendarPlus, PauseCircle, X } from 'lucide-react';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock';
import type { SkipDayMode } from '../types/training';
import type { SkipDayOption } from '../engine/sessionCoach';
import { tickHaptic } from '../utils/haptics';

export interface SkipDaySheetProps {
  open: boolean;
  dayName: string;
  sessionTitle: string;
  options: SkipDayOption[];
  onClose: () => void;
  onSelectMode: (mode: SkipDayMode) => void;
}

const MODE_ICON: Record<SkipDayMode, typeof CalendarClock> = {
  shift_forward: CalendarClock,
  park_rest: CalendarPlus,
  clean_skip: PauseCircle,
};

export function SkipDaySheet({
  open,
  dayName,
  sessionTitle,
  options,
  onClose,
  onSelectMode,
}: SkipDaySheetProps) {
  useBodyScrollLock(open);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 p-0 backdrop-blur-[2px] sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="skip-day-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="matte-panel max-h-[85dvh] w-full max-w-[430px] overflow-y-auto overscroll-contain rounded-t-3xl p-4 pb-[calc(1rem+env(safe-area-inset-bottom,0px))] sm:rounded-3xl">
        <div className="mb-3 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="font-mono text-xs font-semibold uppercase tracking-wider text-ink-dim">
              Skip {dayName}
            </p>
            <h2
              id="skip-day-title"
              className="mt-0.5 text-base font-bold text-ink"
            >
              Rebalance {sessionTitle}
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-ink-muted">
              No guilt or lost progress — pick how the coach adjusts this week. Always undoable.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              tickHaptic(12);
              onClose();
            }}
            aria-label="Close skip options"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-border-dim bg-canvas/80 text-ink-muted transition hover:text-ink active:scale-[0.96]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-2.5">
          {options.map((opt) => {
            const Icon = MODE_ICON[opt.mode];
            return (
              <button
                key={opt.mode}
                type="button"
                onClick={() => {
                  tickHaptic(12);
                  onSelectMode(opt.mode);
                }}
                className={`flex min-h-[60px] w-full items-start gap-3 rounded-2xl border p-3.5 text-left transition active:scale-[0.98] ${
                  opt.recommended
                    ? 'border-sa/45 bg-sa/10 hover:bg-sa/14'
                    : 'border-border-dim bg-canvas/70 hover:bg-surface-raised'
                }`}
              >
                <span
                  className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                    opt.recommended
                      ? 'bg-sa/15 text-sa'
                      : 'bg-surface-raised text-ink-muted'
                  }`}
                >
                  <Icon className="h-4.5 w-4.5" strokeWidth={2} />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-sm font-bold text-ink">{opt.title}</span>
                    {opt.recommended && (
                      <span className="rounded-md bg-sa/20 px-1.5 py-0.5 font-mono text-xs font-bold text-sa">
                        Recommended
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-ink-muted">
                    {opt.description}
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

export default SkipDaySheet;
