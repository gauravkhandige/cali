import { useEffect, useRef } from 'react';
import { CalendarClock, CalendarPlus, ChevronRight, PauseCircle, X } from 'lucide-react';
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

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  return Array.from(
    container.querySelectorAll<HTMLElement>(
      'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
    )
  ).filter((el) => el.offsetParent !== null);
}

export function SkipDaySheet({
  open,
  dayName,
  sessionTitle,
  options,
  onClose,
  onSelectMode,
}: SkipDaySheetProps) {
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  useBodyScrollLock(open);

  useEffect(() => {
    if (!open) return;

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
  }, [open, onClose]);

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
      <div
        ref={sheetRef}
        className="matte-panel max-h-[85dvh] w-full max-w-[430px] overflow-y-auto overscroll-contain rounded-t-3xl border-b-0 px-4 pb-[calc(1rem+env(safe-area-inset-bottom,0px))] pt-3 sm:rounded-3xl sm:border-b"
      >
        <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-white/15" aria-hidden="true" />
        <div className="mb-4 flex items-start justify-between gap-3">
          <div className="min-w-0 cursor-default select-none">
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
            ref={closeBtnRef}
            type="button"
            onClick={() => {
              tickHaptic(12);
              onClose();
            }}
            aria-label="Close skip options"
            className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl border border-white/[0.10] bg-surface-raised text-ink-muted transition hover:text-ink active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sa/60"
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
                className={`flex min-h-[60px] w-full items-center gap-3 rounded-2xl border p-3.5 text-left transition active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sa/60 ${
                  opt.recommended
                    ? 'border-sa/45 bg-sa/10 hover:bg-sa/14'
                    : 'border-white/[0.10] bg-surface-raised hover:border-white/[0.18]'
                }`}
              >
                <span
                  className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                    opt.recommended
                      ? 'bg-sa/15 text-sa'
                      : 'bg-white/[0.06] text-ink-muted'
                  }`}
                  aria-hidden="true"
                >
                  <Icon className="h-4.5 w-4.5" strokeWidth={2} />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5">
                    <span className="text-sm font-bold text-ink">{opt.title}</span>
                    {opt.recommended && (
                      <>
                        <span className="text-xs text-ink-dim" aria-hidden="true">
                          ·
                        </span>
                        <span className="text-xs font-semibold text-sa">
                          Recommended
                        </span>
                      </>
                    )}
                  </div>
                  <p className="mt-0.5 text-xs leading-relaxed text-ink-muted">
                    {opt.description}
                  </p>
                </div>
                <ChevronRight
                  className="h-4 w-4 shrink-0 text-ink-dim"
                  strokeWidth={2}
                  aria-hidden="true"
                />
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

export default SkipDaySheet;
