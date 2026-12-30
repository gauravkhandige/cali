import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, ArrowLeftRight, RotateCcw, X } from 'lucide-react';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock';
import type { DayIndex, DaySlotType, ScheduleWarning } from '../types/training';
import { DAY_NAMES_FULL, DAY_NAMES_SHORT } from '../utils/dateUtils';

export interface DaySwapperSheetProps {
  isOpen: boolean;
  onClose: () => void;
  schedule: Record<DayIndex, DaySlotType>;
  selectedDayIndex?: DayIndex;
  onSwapDays: (dayA: DayIndex, dayB: DayIndex) => void;
  onAssignSlot: (dayIndex: DayIndex, slotType: DaySlotType) => void;
  onResetSchedule?: () => void;
  hasOverrides?: boolean;
  warnings?: ScheduleWarning[];
}

const DAY_INDICES: DayIndex[] = [0, 1, 2, 3, 4, 5, 6];

const SLOT_ORDER: DaySlotType[] = [
  'sa_a',
  'ba_a',
  'sa_b',
  'ba_b',
  'football_match',
  'football_a',
  'football_b',
  'rest',
];

const SLOT_META: Record<
  DaySlotType,
  { label: string; assignLabel: string; short: string; dotClass: string }
> = {
  sa_a: {
    label: 'Straight-Arm Skills A',
    assignLabel: 'SA Skills A',
    short: 'Holds A',
    dotClass: 'bg-sa',
  },
  ba_a: {
    label: 'Bent-Arm Strength A',
    assignLabel: 'BA Strength A',
    short: 'Str A',
    dotClass: 'bg-ba',
  },
  sa_b: {
    label: 'Straight-Arm Skills B',
    assignLabel: 'SA Skills B',
    short: 'Holds B',
    dotClass: 'bg-sa',
  },
  ba_b: {
    label: 'Bent-Arm Strength B',
    assignLabel: 'BA Strength B',
    short: 'Str B',
    dotClass: 'bg-ba',
  },
  football_match: {
    label: 'Football Match Day',
    assignLabel: 'Match Day',
    short: 'Match',
    dotClass: 'bg-football',
  },
  football_a: {
    label: 'Football Power (45m)',
    assignLabel: 'Power Legs 45m',
    short: 'Legs 45m',
    dotClass: 'bg-football',
  },
  football_b: {
    label: 'Express Leg Rehab (25m)',
    assignLabel: 'Leg Rehab 25m',
    short: 'Legs 25m',
    dotClass: 'bg-football',
  },
  rest: {
    label: 'Rest & Recovery',
    assignLabel: 'Rest Day',
    short: 'Rest',
    dotClass: 'bg-ink-dim',
  },
};

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  return Array.from(
    container.querySelectorAll<HTMLElement>(
      'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
    )
  ).filter((el) => el.offsetParent !== null);
}

export function DaySwapperSheet({
  isOpen,
  onClose,
  schedule,
  selectedDayIndex = 0,
  onSwapDays,
  onAssignSlot,
  onResetSchedule,
  hasOverrides = false,
  warnings = [],
}: DaySwapperSheetProps) {
  const [activeDay, setActiveDay] = useState<DayIndex>(selectedDayIndex);
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  useBodyScrollLock(isOpen);

  useEffect(() => {
    if (isOpen) {
      setActiveDay(selectedDayIndex);
    }
  }, [isOpen, selectedDayIndex]);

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

  if (!isOpen) {
    return null;
  }

  const activeSlot = schedule[activeDay];
  const activeMeta = SLOT_META[activeSlot];

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 backdrop-blur-[2px]"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Swap or reassign training days"
    >
      <div
        ref={sheetRef}
        className="matte-panel flex max-h-[85dvh] w-full max-w-[430px] flex-col rounded-t-3xl border-b-0"
        onClick={(event) => event.stopPropagation()}
      >
        {/* Pinned sheet header */}
        <div className="shrink-0 rounded-t-3xl border-b border-white/[0.06] px-4 pb-3 pt-3">
          <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-white/15" aria-hidden="true" />
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0 cursor-default select-none">
              <h2 className="text-base font-bold tracking-tight text-ink">
                Swap Training Days
              </h2>
              <p className="text-xs text-ink-muted">
                Tap a day, then swap with another or assign a slot.
              </p>
            </div>
            <button
              ref={closeBtnRef}
              type="button"
              onClick={onClose}
              aria-label="Close day swapper"
              className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl border border-white/[0.10] bg-surface-raised text-ink-muted transition hover:text-ink active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sa/60"
            >
              <X className="h-5 w-5" strokeWidth={2} />
            </button>
          </div>
        </div>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-3">
          {/* Live Recovery Guard notices (flat border-l-2 callouts) */}
          {warnings.length > 0 && (
            <div className="space-y-2.5">
              {warnings.map((w, idx) => (
                <div
                  key={`${w.title}-${idx}`}
                  role="status"
                  className={`flex cursor-default select-none items-start gap-2.5 border-l-2 py-0.5 pl-3 text-xs ${
                    w.severity === 'warn'
                      ? 'border-deload text-deload'
                      : 'border-sa text-sa'
                  }`}
                >
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={2} aria-hidden="true" />
                  <div className="min-w-0">
                    <div className="font-semibold leading-snug">{w.title}</div>
                    <div className="mt-0.5 text-xs leading-snug text-ink-muted">
                      {w.detail}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* 7-day selector + 1-tap swap */}
          <div className="divide-y divide-white/[0.06]">
            {DAY_INDICES.map((dayIdx) => {
              const slot = schedule[dayIdx];
              const meta = SLOT_META[slot];
              const isSelected = dayIdx === activeDay;

              return (
                <div
                  key={dayIdx}
                  className={`flex items-center gap-2 border-l-2 py-1.5 pl-2.5 pr-1 transition ${
                    isSelected
                      ? 'border-l-sa bg-sa/[0.06]'
                      : 'border-l-transparent'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setActiveDay(dayIdx)}
                    aria-pressed={isSelected}
                    className="flex min-h-[44px] min-w-0 flex-1 items-center gap-2.5 rounded-lg px-1.5 text-left transition hover:bg-white/[0.04] active:bg-white/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sa/60"
                  >
                    <span
                      className={`w-9 shrink-0 font-mono text-xs font-bold uppercase ${
                        isSelected ? 'text-sa' : 'text-ink-muted'
                      }`}
                    >
                      {DAY_NAMES_SHORT[dayIdx]}
                    </span>
                    <span className="inline-flex min-w-0 items-center gap-2 text-xs font-medium text-ink">
                      <span
                        className={`h-1.5 w-1.5 shrink-0 rounded-full ${meta.dotClass}`}
                        aria-hidden="true"
                      />
                      <span className="truncate">{meta.label}</span>
                    </span>
                  </button>

                  {isSelected ? (
                    <span className="shrink-0 cursor-default select-none px-2 font-mono text-xs font-bold uppercase tracking-wide text-sa">
                      Selected
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onSwapDays(activeDay, dayIdx)}
                      aria-label={`Swap ${DAY_NAMES_FULL[activeDay]} with ${DAY_NAMES_FULL[dayIdx]}`}
                      className="flex min-h-[44px] shrink-0 items-center gap-1 rounded-xl border border-white/[0.10] bg-surface-raised px-2.5 text-xs font-semibold text-ink transition hover:border-sa/40 hover:text-sa active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sa/60"
                    >
                      <ArrowLeftRight className="h-3.5 w-3.5" strokeWidth={2} />
                      <span>Swap</span>
                    </button>
                  )}
                </div>
              );
            })}
          </div>

          {/* Direct slot reassignment for the selected day (flat unboxed section) */}
          <section className="space-y-2.5 border-t border-white/[0.06] pt-4">
            <div className="flex cursor-default select-none items-center justify-between gap-2">
              <h3 className="text-xs font-semibold text-ink">
                Assign{' '}
                <span className="text-sa">{DAY_NAMES_FULL[activeDay]}</span>
              </h3>
              <span className="font-mono text-xs text-ink-dim">
                Current: {activeMeta.short}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2">
              {SLOT_ORDER.map((slotType) => {
                const meta = SLOT_META[slotType];
                const isCurrent = activeSlot === slotType;

                return (
                  <button
                    key={slotType}
                    type="button"
                    onClick={() => onAssignSlot(activeDay, slotType)}
                    aria-pressed={isCurrent}
                    className={`flex min-h-[44px] items-center gap-2 rounded-xl border px-3 py-2 text-left text-xs font-semibold leading-tight transition active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sa/60 ${
                      isCurrent
                        ? 'border-sa/50 bg-sa/12 text-ink'
                        : 'border-white/[0.10] bg-surface-raised text-ink-muted hover:text-ink'
                    }`}
                  >
                    <span
                      className={`h-1.5 w-1.5 shrink-0 rounded-full ${meta.dotClass}`}
                      aria-hidden="true"
                    />
                    <span className="min-w-0 leading-tight">{meta.assignLabel}</span>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Footer actions */}
          <div className="flex items-center gap-2 pt-1">
            {onResetSchedule && hasOverrides && (
              <button
                type="button"
                onClick={onResetSchedule}
                className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-white/[0.10] bg-surface-raised px-3.5 text-xs font-semibold text-ink-muted transition hover:text-ink active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sa/60"
              >
                <RotateCcw className="h-3.5 w-3.5" strokeWidth={2} />
                <span>Reset week</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="flex min-h-[44px] flex-1 items-center justify-center rounded-xl bg-sa px-4 text-[13px] font-bold text-canvas transition active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sa/60"
            >
              Done
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export default DaySwapperSheet;
