import { useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Plus, Trash2, X } from 'lucide-react';
import { SKILL_LADDERS, SKILL_LADDER_ORDER } from '../data/skillLadders';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock';
import type { GtGSkillItem, SkillId } from '../types/training';

export interface GtGEditModalProps {
  isOpen: boolean;
  onClose: () => void;
  items: GtGSkillItem[];
  onAddItem: (skillId: SkillId) => void;
  onRemoveItem: (itemId: string) => void;
  onToggleEnabled: (itemId: string) => void;
  onMoveItem: (itemId: string, direction: 'up' | 'down') => void;
  onRegressMuSingle?: (itemId: string) => void;
}

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  return Array.from(
    container.querySelectorAll<HTMLElement>(
      'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
    )
  ).filter((el) => el.offsetParent !== null);
}

export function GtGEditModal({
  isOpen,
  onClose,
  items,
  onAddItem,
  onRemoveItem,
  onToggleEnabled,
  onMoveItem,
  onRegressMuSingle,
}: GtGEditModalProps) {
  const [selectedSkill, setSelectedSkill] = useState<SkillId>('front_lever');
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  useBodyScrollLock(isOpen);

  useEffect(() => {
    if (!isOpen) return;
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

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 backdrop-blur-[2px]"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Edit daily practice GtG skills"
    >
      <div
        ref={sheetRef}
        className="matte-panel flex max-h-[85dvh] w-full max-w-[430px] flex-col rounded-t-3xl border-b-0"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="shrink-0 rounded-t-3xl border-b border-white/[0.06] px-4 pb-3 pt-3">
          <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-white/15" aria-hidden="true" />
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0 cursor-default select-none">
              <h2 className="text-base font-bold tracking-tight text-ink">
                Edit Daily Practice (GtG)
              </h2>
              <p className="text-xs text-ink-muted">
                Add, reorder, pause, or remove your daily sub-max skills.
              </p>
            </div>
            <button
              ref={closeBtnRef}
              type="button"
              onClick={onClose}
              aria-label="Close GtG editor"
              className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl border border-white/[0.10] bg-surface-raised text-ink-muted transition hover:text-ink active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sa/60"
            >
              <X className="h-5 w-5" strokeWidth={2} />
            </button>
          </div>
        </div>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-3">
          {/* Add skill row */}
          <section className="space-y-2 border-b border-white/[0.06] pb-4">
            <label
              htmlFor="gtg-add-skill-select"
              className="block text-xs font-semibold text-ink"
            >
              Add a skill to practice daily
            </label>
            <div className="flex items-center gap-2">
              <select
                id="gtg-add-skill-select"
                value={selectedSkill}
                onChange={(e) => setSelectedSkill(e.target.value as SkillId)}
                className="min-h-[44px] min-w-0 flex-1 rounded-xl border border-white/[0.10] bg-surface-raised px-3 text-xs font-semibold text-ink focus-visible:border-sa/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sa/60"
              >
                {SKILL_LADDER_ORDER.map((skillId) => {
                  const ladder = SKILL_LADDERS[skillId];
                  return (
                    <option key={ladder.skillId} value={ladder.skillId}>
                      {ladder.name}
                    </option>
                  );
                })}
              </select>
              <button
                type="button"
                onClick={() => onAddItem(selectedSkill)}
                className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-xl bg-sa px-3.5 text-xs font-bold text-canvas transition active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sa/60"
              >
                <Plus className="h-4 w-4" strokeWidth={2.5} />
                <span>Add</span>
              </button>
            </div>
          </section>

          {/* Existing items */}
          <section className="space-y-1">
            <h3 className="cursor-default select-none text-xs font-semibold uppercase tracking-wider text-ink-muted">
              Your GtG List ({items.length})
            </h3>
            {items.length === 0 ? (
              <p className="cursor-default select-none py-6 text-center text-xs text-ink-muted">
                No daily practice skills yet. Pick one above to add it.
              </p>
            ) : (
              <div className="divide-y divide-white/[0.06]">
                {items.map((item, idx) => {
                  const isMuSingle =
                    item.skillId === 'muscle_up' &&
                    item.exerciseId === 'mu_strict_single';
                  return (
                    <div
                      key={item.id}
                      className={`py-3 ${item.enabled ? '' : 'opacity-65'}`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1 cursor-default select-none">
                          <div className="truncate text-[13px] font-bold text-ink">
                            {item.label}
                          </div>
                          <div className="mt-0.5 text-xs text-ink-muted">
                            {item.dailyTargetSets} sets/day ·{' '}
                            {item.isIsometric
                              ? `${item.targetHoldSec ?? 6}s crisp hold`
                              : `${item.targetReps ?? 1} rep${(item.targetReps ?? 1) > 1 ? 's' : ''}`}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => onToggleEnabled(item.id)}
                          aria-pressed={item.enabled}
                          className={`min-h-[44px] shrink-0 rounded-xl border px-3 text-xs font-bold transition active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sa/60 ${
                            item.enabled
                              ? 'border-sa/50 bg-sa/12 text-sa'
                              : 'border-white/[0.10] bg-surface-raised text-ink-muted hover:text-ink'
                          }`}
                        >
                          {item.enabled ? 'On' : 'Paused'}
                        </button>
                      </div>

                      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-1.5">
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => onMoveItem(item.id, 'up')}
                            disabled={idx === 0}
                            aria-label={`Move ${item.label} up`}
                            className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-white/[0.10] bg-surface-raised text-ink-muted transition hover:text-ink active:scale-[0.97] disabled:opacity-35 disabled:active:scale-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sa/60"
                          >
                            <ArrowUp className="h-4 w-4" strokeWidth={2} />
                          </button>
                          <button
                            type="button"
                            onClick={() => onMoveItem(item.id, 'down')}
                            disabled={idx === items.length - 1}
                            aria-label={`Move ${item.label} down`}
                            className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-white/[0.10] bg-surface-raised text-ink-muted transition hover:text-ink active:scale-[0.97] disabled:opacity-35 disabled:active:scale-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sa/60"
                          >
                            <ArrowDown className="h-4 w-4" strokeWidth={2} />
                          </button>
                          {isMuSingle && onRegressMuSingle && (
                            <button
                              type="button"
                              onClick={() => onRegressMuSingle(item.id)}
                              className="min-h-[44px] rounded-xl border border-deload/40 bg-deload/10 px-3 text-xs font-semibold text-deload transition active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sa/60"
                            >
                              Switch to High Pulls
                            </button>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => onRemoveItem(item.id)}
                          aria-label={`Remove ${item.label}`}
                          className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-white/[0.10] bg-surface-raised text-ink-muted transition hover:border-red-400/50 hover:text-red-300 active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sa/60"
                        >
                          <Trash2 className="h-4 w-4" strokeWidth={2} />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          <button
            type="button"
            onClick={onClose}
            className="flex min-h-[44px] w-full items-center justify-center rounded-xl bg-sa px-4 text-[13px] font-bold text-canvas transition active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sa/60"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}

export default GtGEditModal;
