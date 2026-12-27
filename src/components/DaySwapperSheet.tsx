import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, ArrowLeftRight, RotateCcw, X } from 'lucide-react';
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
  { label: string; short: string; pillClass: string; activeClass: string }
> = {
  sa_a: {
    label: 'Straight-Arm A',
    short: 'SA A',
    pillClass: 'border-sa/40 bg-sa/12 text-sa',
    activeClass: 'border-sa bg-sa/20 text-sa',
  },
  ba_a: {
    label: 'Bent-Arm A',
    short: 'BA A',
    pillClass: 'border-ba/40 bg-ba/12 text-ba',
    activeClass: 'border-ba bg-ba/20 text-ba',
  },
  sa_b: {
    label: 'Straight-Arm B',
    short: 'SA B',
    pillClass: 'border-sa/40 bg-sa/12 text-sa',
    activeClass: 'border-sa bg-sa/20 text-sa',
  },
  ba_b: {
    label: 'Bent-Arm B',
    short: 'BA B',
    pillClass: 'border-ba/40 bg-ba/12 text-ba',
    activeClass: 'border-ba bg-ba/20 text-ba',
  },
  football_match: {
    label: 'Football Match',
    short: 'Match',
    pillClass: 'border-football/45 bg-football/15 text-football',
    activeClass: 'border-football bg-football/22 text-football',
  },
  football_a: {
    label: 'Football A',
    short: 'Pitch A',
    pillClass: 'border-football/35 bg-football/10 text-football',
    activeClass: 'border-football bg-football/20 text-football',
  },
  football_b: {
    label: 'Football B',
    short: 'Pitch B',
    pillClass: 'border-football/35 bg-football/10 text-football',
    activeClass: 'border-football bg-football/20 text-football',
  },
  rest: {
    label: 'Rest / Recovery',
    short: 'Rest',
    pillClass: 'border-border-dim bg-surface-raised text-ink-muted',
    activeClass: 'border-ink-muted bg-surface-raised text-ink',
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

    const prevHtmlOverflow = document.documentElement.style.overflow;
    const prevBodyOverflow = document.body.style.overflow;
    document.documentElement.style.overflow = 'hidden';
    document.body.style.overflow = 'hidden';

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
      document.documentElement.style.overflow = prevHtmlOverflow;
      document.body.style.overflow = prevBodyOverflow;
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
        className="flex max-h-[85dvh] w-full max-w-[430px] flex-col rounded-t-2xl border border-border-dim bg-surface shadow-2xl"
        onClick={(event) => event.stopPropagation()}
      >
        {/* Pinned sheet header */}
        <div className="shrink-0 rounded-t-2xl border-b border-border-dim bg-surface px-4 pb-3 pt-2.5">
          <div className="mx-auto mb-2.5 h-1 w-10 rounded-full bg-border-dim" aria-hidden="true" />
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <h2 className="text-[16px] font-bold tracking-tight text-ink">
                Swap Training Days
              </h2>
              <p className="text-[12px] text-ink-muted">
                Tap a day, then swap with another or assign a slot.
              </p>
            </div>
            <button
              ref={closeBtnRef}
              type="button"
              onClick={onClose}
              aria-label="Close day swapper"
              className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl border border-border-dim bg-surface-raised text-ink-muted transition hover:text-ink active:scale-[0.96]"
            >
              <X className="h-4.5 w-4.5" strokeWidth={2} />
            </button>
          </div>
        </div>

        <div className="pb-safe min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain p-4">
          {/* Live schedule interference warnings */}
          {warnings.length > 0 && (
            <div className="space-y-1.5">
              {warnings.map((w, idx) => (
                <div
                  key={`${w.title}-${idx}`}
                  role="status"
                  className={`flex items-start gap-2 rounded-xl border px-3 py-2 text-[12px] ${
                    w.severity === 'warn'
                      ? 'border-deload/45 bg-deload/10 text-deload'
                      : 'border-sa/35 bg-sa/10 text-sa'
                  }`}
                >
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={2} />
                  <div className="min-w-0">
                    <div className="font-semibold leading-snug">{w.title}</div>
                    <div className="mt-0.5 text-[11px] leading-snug text-ink-muted">
                      {w.detail}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* 7-day selector + 1-tap swap */}
          <div className="space-y-1.5">
            {DAY_INDICES.map((dayIdx) => {
              const slot = schedule[dayIdx];
              const meta = SLOT_META[slot];
              const isSelected = dayIdx === activeDay;

              return (
                <div
                  key={dayIdx}
                  className={`flex items-center gap-2 rounded-xl border p-1.5 transition ${
                    isSelected
                      ? 'border-sa/50 bg-sa/8'
                      : 'border-border-dim bg-canvas/70'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setActiveDay(dayIdx)}
                    className="flex min-h-[44px] min-w-0 flex-1 items-center gap-2.5 rounded-lg px-2 text-left active:scale-[0.98]"
                  >
                    <span
                      className={`w-9 shrink-0 font-mono text-[12px] font-bold uppercase ${
                        isSelected ? 'text-sa' : 'text-ink-muted'
                      }`}
                    >
                      {DAY_NAMES_SHORT[dayIdx]}
                    </span>
                    <span
                      className={`inline-flex truncate rounded-md border px-2 py-0.5 text-[11px] font-semibold ${meta.pillClass}`}
                    >
                      {meta.label}
                    </span>
                  </button>

                  {isSelected ? (
                    <span className="shrink-0 px-2.5 font-mono text-[10px] font-bold uppercase tracking-wider text-sa">
                      Selected
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onSwapDays(activeDay, dayIdx)}
                      aria-label={`Swap ${DAY_NAMES_FULL[activeDay]} with ${DAY_NAMES_FULL[dayIdx]}`}
                      className="flex min-h-[44px] shrink-0 items-center gap-1 rounded-lg border border-border-dim bg-surface-raised px-2.5 text-[11px] font-semibold text-ink transition hover:border-sa/40 hover:text-sa active:scale-[0.96]"
                    >
                      <ArrowLeftRight className="h-3.5 w-3.5" strokeWidth={2} />
                      <span>Swap</span>
                    </button>
                  )}
                </div>
              );
            })}
          </div>

          {/* Direct slot reassignment for the selected day */}
          <section className="rounded-xl border border-border-dim bg-canvas/60 p-3">
            <div className="mb-2.5 flex items-center justify-between gap-2">
              <h3 className="text-[12px] font-semibold text-ink">
                Assign{' '}
                <span className="text-sa">{DAY_NAMES_FULL[activeDay]}</span>
              </h3>
              <span className="font-mono text-[10px] text-ink-dim">
                Current: {activeMeta.short}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              {SLOT_ORDER.map((slotType) => {
                const meta = SLOT_META[slotType];
                const isCurrent = activeSlot === slotType;

                return (
                  <button
                    key={slotType}
                    type="button"
                    onClick={() => onAssignSlot(activeDay, slotType)}
                    aria-pressed={isCurrent}
                    className={`flex min-h-[44px] items-center justify-between rounded-xl border px-3 text-left text-[12px] font-semibold transition active:scale-[0.98] ${
                      isCurrent
                        ? meta.activeClass
                        : 'border-border-dim bg-surface text-ink-muted hover:text-ink'
                    }`}
                  >
                    <span className="truncate">{meta.label}</span>
                    {isCurrent && (
                      <span
                        className="ml-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-current"
                        aria-hidden="true"
                      />
                    )}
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
                className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-border-dim bg-surface-raised px-3.5 text-[12px] font-semibold text-ink-muted transition hover:text-ink active:scale-[0.98]"
              >
                <RotateCcw className="h-3.5 w-3.5" strokeWidth={2} />
                <span>Reset week</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="flex min-h-[44px] flex-1 items-center justify-center rounded-xl bg-sa px-4 text-[13px] font-bold text-canvas transition active:scale-[0.98]"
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
