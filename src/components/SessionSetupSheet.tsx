import { useEffect, useRef } from 'react';
import { ChevronRight, Dumbbell, Home, X } from 'lucide-react';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock';
import type {
  EquipmentProfileMode,
  IntensityMode,
  ReadinessPreset,
  TendonFreshnessItem,
} from '../types/training';
import { tickHaptic } from '../utils/haptics';

export interface SessionSetupSheetProps {
  isOpen: boolean;
  onClose: () => void;
  activeReadiness: ReadinessPreset;
  onSelectReadiness?: (preset: ReadinessPreset) => void;
  tendonDots: TendonFreshnessItem[];
  hasCaution: boolean;
  onOpenSwapper: () => void;
  intensityMode: IntensityMode;
  onSelectIntensityMode: (mode: IntensityMode) => void;
  equipmentProfileMode: EquipmentProfileMode;
  onSetEquipmentProfileMode: (mode: EquipmentProfileMode) => void;
}

const READINESS_OPTS: Array<{ id: ReadinessPreset; label: string; hint: string }> = [
  { id: 'fresh', label: 'Fresh', hint: 'Full plan' },
  { id: 'tired', label: 'Tired', hint: '−1 set today' },
  { id: 'tendons_tender', label: 'Tendons', hint: 'Lighter holds' },
  { id: 'neck_tight', label: 'Neck', hint: 'C-Safe today' },
];

const EFFORT_OPTS: Array<{ id: IntensityMode; label: string; hint: string }> = [
  { id: 'full', label: '100%', hint: 'Full progression' },
  { id: 'moderate', label: '85%', hint: '−1 working set' },
  { id: 'cervical_safe', label: 'C-Safe', hint: 'Non-inverted swaps' },
];

const TENDON_STATUS_META: Record<
  TendonFreshnessItem['status'],
  { label: string; dotClass: string; textClass: string }
> = {
  fresh: { label: 'Fresh', dotClass: 'bg-done', textClass: 'text-done' },
  moderate: { label: 'Moderate', dotClass: 'bg-deload', textClass: 'text-deload' },
  loaded: { label: 'Loaded', dotClass: 'bg-ba', textClass: 'text-ba' },
};

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  return Array.from(
    container.querySelectorAll<HTMLElement>(
      'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
    )
  ).filter((el) => el.offsetParent !== null);
}

export function SessionSetupSheet({
  isOpen,
  onClose,
  activeReadiness,
  onSelectReadiness,
  tendonDots,
  hasCaution,
  onOpenSwapper,
  intensityMode,
  onSelectIntensityMode,
  equipmentProfileMode,
  onSetEquipmentProfileMode,
}: SessionSetupSheetProps) {
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  useBodyScrollLock(isOpen);

  useEffect(() => {
    if (!isOpen) return;

    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeBtnRef.current?.focus();

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
        return;
      }

      if (e.key === 'Tab' && sheetRef.current) {
        const focusable = getFocusableElements(sheetRef.current);
        if (focusable.length === 0) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      previousFocusRef.current?.focus();
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 backdrop-blur-[2px]"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Session setup and readiness"
    >
      <div
        ref={sheetRef}
        className="matte-panel max-h-[85dvh] w-full max-w-[430px] overflow-y-auto overscroll-contain rounded-t-3xl border-b-0 px-4 pb-[calc(env(safe-area-inset-bottom,0px)+20px)] pt-3"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Drag handle & Header */}
        <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-white/15" aria-hidden="true" />
        <div className="mb-4 flex items-center justify-between gap-2">
          <h2 className="text-base font-bold tracking-tight text-ink">Session Setup</h2>
          <button
            ref={closeBtnRef}
            type="button"
            onClick={() => {
              tickHaptic(12);
              onClose();
            }}
            aria-label="Close session setup"
            className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-white/[0.10] bg-surface-raised text-ink-muted transition hover:text-ink active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sa/60"
          >
            <X className="h-5 w-5" strokeWidth={2} />
          </button>
        </div>

        <div className="space-y-5">
          {/* Today's Readiness */}
          {onSelectReadiness && (
            <section className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <p className="cursor-default select-none text-xs font-semibold uppercase tracking-wider text-ink-muted">
                  Readiness Today
                </p>
                {activeReadiness !== 'fresh' && (
                  <span className="cursor-default select-none text-xs font-semibold text-deload">
                    Adjusted
                  </span>
                )}
              </div>
              <div className="grid grid-cols-2 gap-2">
                {READINESS_OPTS.map((opt) => {
                  const active = activeReadiness === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => {
                        tickHaptic(12);
                        onSelectReadiness(opt.id);
                      }}
                      aria-pressed={active}
                      className={`flex min-h-[52px] flex-col items-center justify-center rounded-xl border px-3 py-2 text-center transition active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sa/60 ${
                        active
                          ? 'border-sa/50 bg-sa/12 text-ink'
                          : 'border-white/[0.10] bg-surface-raised text-ink-muted hover:text-ink'
                      }`}
                    >
                      <span className="text-xs font-bold leading-tight">{opt.label}</span>
                      <span
                        className={`mt-0.5 text-xs leading-tight ${
                          active ? 'text-ink-muted' : 'text-ink-dim'
                        }`}
                      >
                        {opt.hint}
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          {/* Tendon Freshness Rows (static read-only, unboxed) */}
          <section className="border-t border-white/[0.06] pt-4">
            <div className="mb-1.5 flex items-center justify-between gap-2">
              <p className="cursor-default select-none text-xs font-semibold uppercase tracking-wider text-ink-muted">
                Joint &amp; Tendon Load
              </p>
              {hasCaution && (
                <button
                  type="button"
                  onClick={() => {
                    tickHaptic(12);
                    onClose();
                    onOpenSwapper();
                  }}
                  className="inline-flex min-h-[44px] items-center gap-1 rounded-xl border border-deload/45 bg-deload/10 px-3 text-xs font-bold text-deload transition active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sa/60"
                >
                  <span>Fix Split</span>
                  <ChevronRight className="h-3.5 w-3.5 shrink-0" strokeWidth={2.2} />
                </button>
              )}
            </div>
            <div className="divide-y divide-white/[0.06]">
              {tendonDots.map((dot) => {
                const statusMeta = TENDON_STATUS_META[dot.status];
                return (
                  <div
                    key={dot.area}
                    className="flex cursor-default select-none items-baseline gap-2.5 py-2.5 text-xs leading-snug"
                  >
                    <span
                      className={`h-2 w-2 shrink-0 translate-y-[-1px] rounded-full ${statusMeta.dotClass}`}
                      aria-hidden="true"
                    />
                    <p className="min-w-0 flex-1 text-ink-dim">
                      <span className="font-semibold text-ink">{dot.label}</span>
                      <span className="mx-1.5 text-ink-dim" aria-hidden="true">
                        ·
                      </span>
                      <span className={`font-medium ${statusMeta.textClass}`}>
                        {statusMeta.label}
                      </span>
                      {dot.note && (
                        <>
                          <span className="mx-1.5 text-ink-dim" aria-hidden="true">
                            ·
                          </span>
                          <span className="text-ink-muted">{dot.note}</span>
                        </>
                      )}
                    </p>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Effort Mode */}
          <section className="space-y-2 border-t border-white/[0.06] pt-4">
            <p className="cursor-default select-none text-xs font-semibold uppercase tracking-wider text-ink-muted">
              Base Effort Mode
            </p>
            <div className="grid grid-cols-3 gap-2">
              {EFFORT_OPTS.map((opt) => {
                const active = intensityMode === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      tickHaptic(12);
                      onSelectIntensityMode(opt.id);
                    }}
                    aria-pressed={active}
                    className={`flex min-h-[54px] flex-col items-center justify-center rounded-xl border px-2 py-2 text-center transition active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sa/60 ${
                      active
                        ? 'border-sa/50 bg-sa/12 text-ink'
                        : 'border-white/[0.10] bg-surface-raised text-ink-muted hover:text-ink'
                    }`}
                  >
                    <span className="font-mono text-xs font-bold">{opt.label}</span>
                    <span
                      className={`mt-0.5 text-xs leading-tight ${
                        active ? 'text-ink-muted' : 'text-ink-dim'
                      }`}
                    >
                      {opt.hint}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Equipment Profile */}
          <section className="space-y-2 border-t border-white/[0.06] pt-4">
            <p className="cursor-default select-none text-xs font-semibold uppercase tracking-wider text-ink-muted">
              Equipment
            </p>
            <div className="grid grid-cols-2 gap-2">
              {(
                [
                  { id: 'gym', label: 'Gym + Parallettes', Icon: Dumbbell },
                  { id: 'home', label: 'Home Parallettes', Icon: Home },
                ] as const
              ).map(({ id, label, Icon }) => {
                const active = equipmentProfileMode === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => {
                      tickHaptic(12);
                      onSetEquipmentProfileMode(id);
                    }}
                    aria-pressed={active}
                    className={`flex min-h-[48px] items-center justify-center gap-2 rounded-xl border px-2.5 text-xs font-bold transition active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sa/60 ${
                      active
                        ? 'border-sa/50 bg-sa/12 text-ink'
                        : 'border-white/[0.10] bg-surface-raised text-ink-muted hover:text-ink'
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" strokeWidth={2} />
                    <span>{label}</span>
                  </button>
                );
              })}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}

export default SessionSetupSheet;
