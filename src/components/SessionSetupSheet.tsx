import { useEffect } from 'react';
import { Dumbbell, Home, X } from 'lucide-react';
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
  useBodyScrollLock(isOpen);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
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
        className="matte-panel max-h-[85dvh] w-full max-w-[430px] overflow-y-auto overscroll-contain rounded-t-3xl border-b-0 px-4 pb-[calc(env(safe-area-inset-bottom,0px)+20px)] pt-3"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Drag handle & Header */}
        <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-white/15" aria-hidden="true" />
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-base font-bold tracking-tight text-ink">Session Setup</h2>
          <button
            type="button"
            onClick={() => {
              tickHaptic(12);
              onClose();
            }}
            aria-label="Close session setup"
            className="flex h-11 w-11 items-center justify-center rounded-xl text-ink-muted transition hover:bg-surface-raised hover:text-ink active:scale-[0.95]"
          >
            <X className="h-5 w-5" strokeWidth={2} />
          </button>
        </div>

        <div className="space-y-5">
          {/* Today's Readiness */}
          {onSelectReadiness && (
            <section className="space-y-2">
              <div className="flex items-center justify-between">
                <p className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
                  Readiness Today
                </p>
                {activeReadiness !== 'fresh' && (
                  <span className="text-xs font-semibold text-deload">Adjusted</span>
                )}
              </div>
              <div className="grid grid-cols-4 gap-1.5">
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
                      className={`flex min-h-[50px] flex-col items-center justify-center rounded-xl border px-1 text-center transition active:scale-[0.96] ${
                        active
                          ? 'border-sa/50 bg-sa/12 text-ink'
                          : 'border-white/[0.07] bg-canvas text-ink-muted hover:text-ink'
                      }`}
                    >
                      <span className="text-xs font-bold">{opt.label}</span>
                      <span className="text-xs leading-tight text-ink-dim">{opt.hint}</span>
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          {/* Tendon Freshness Dots */}
          <section className="border-t border-white/[0.07] pt-4">
            <div className="mb-2 flex items-center justify-between gap-2">
              <p className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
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
                  className="min-h-[36px] rounded-lg border border-deload/45 bg-deload/10 px-2.5 text-xs font-bold text-deload active:scale-[0.96]"
                >
                  Fix Split
                </button>
              )}
            </div>
            <div className="grid grid-cols-2 gap-2">
              {tendonDots.map((dot) => {
                const dotColor =
                  dot.status === 'fresh'
                    ? 'bg-done'
                    : dot.status === 'moderate'
                      ? 'bg-deload'
                      : 'bg-ba';
                return (
                  <div
                    key={dot.area}
                    title={dot.note}
                    className="flex items-center gap-2 rounded-lg bg-canvas px-3 py-2 text-xs font-medium text-ink"
                  >
                    <span className={`h-2 w-2 shrink-0 rounded-full ${dotColor}`} aria-hidden="true" />
                    <span>{dot.label}</span>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Effort Mode */}
          <section className="space-y-2 border-t border-white/[0.07] pt-4">
            <p className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
              Base Effort Mode
            </p>
            <div className="grid grid-cols-3 gap-1.5">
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
                    className={`flex min-h-[52px] flex-col items-center justify-center rounded-xl border px-2 text-center transition active:scale-[0.96] ${
                      active
                        ? 'border-sa/50 bg-sa/12 text-ink'
                        : 'border-white/[0.07] bg-canvas text-ink-muted hover:text-ink'
                    }`}
                  >
                    <span className="font-mono text-xs font-bold">{opt.label}</span>
                    <span className="text-xs leading-tight text-ink-dim">{opt.hint}</span>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Equipment Profile */}
          <section className="space-y-2 border-t border-white/[0.07] pt-4">
            <p className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
              Equipment
            </p>
            <div className="grid grid-cols-2 gap-1.5">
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
                    className={`flex min-h-[48px] items-center justify-center gap-2 rounded-xl border px-2.5 text-xs font-bold transition active:scale-[0.96] ${
                      active
                        ? 'border-sa/50 bg-sa/12 text-ink'
                        : 'border-white/[0.07] bg-canvas text-ink-muted hover:text-ink'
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
