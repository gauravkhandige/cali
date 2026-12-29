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
        className="flex max-h-[85dvh] w-full max-w-[430px] flex-col rounded-t-2xl border border-border-dim bg-surface shadow-2xl"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="shrink-0 rounded-t-2xl border-b border-border-dim bg-surface px-4 pb-3 pt-2.5">
          <div className="mx-auto mb-2.5 h-1 w-10 rounded-full bg-border-dim" aria-hidden="true" />
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <h2 className="text-[16px] font-bold tracking-tight text-ink">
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
              className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl border border-border-dim bg-surface-raised text-ink-muted transition hover:text-ink active:scale-[0.96]"
            >
              <X className="h-4.5 w-4.5" strokeWidth={2} />
            </button>
          </div>
        </div>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
          {/* Add skill row */}
          <section className="space-y-2 rounded-xl border border-border-dim bg-canvas/70 p-3">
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
                className="min-h-[44px] min-w-0 flex-1 rounded-xl border border-border-dim bg-surface px-3 text-xs font-semibold text-ink focus:border-gtg focus:outline-none"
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
                className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-xl bg-gtg px-3.5 text-xs font-bold text-canvas transition active:scale-[0.96]"
              >
                <Plus className="h-4 w-4" strokeWidth={2.5} />
                <span>Add</span>
              </button>
            </div>
          </section>

          {/* Existing items */}
          <section className="space-y-2">
            <h3 className="text-xs font-semibold text-ink-muted">
              Your GtG List ({items.length})
            </h3>
            {items.length === 0 ? (
              <div className="rounded-xl border border-border-dim bg-canvas/60 p-4 text-center text-xs text-ink-muted">
                No daily practice skills yet. Pick one above to add it.
              </div>
            ) : (
              items.map((item, idx) => {
                const isMuSingle =
                  item.skillId === 'muscle_up' &&
                  item.exerciseId === 'mu_strict_single';
                return (
                  <div
                    key={item.id}
                    className={`rounded-xl border p-3 ${
                      item.enabled
                        ? 'border-border-dim bg-canvas/80'
                        : 'border-border-dim/60 bg-canvas/40 opacity-75'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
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
                        className={`min-h-[44px] shrink-0 rounded-lg border px-3 text-xs font-bold transition active:scale-[0.96] ${
                          item.enabled
                            ? 'border-gtg/45 bg-gtg/15 text-gtg'
                            : 'border-border-dim bg-surface text-ink-muted'
                        }`}
                      >
                        {item.enabled ? 'On' : 'Paused'}
                      </button>
                    </div>

                    <div className="mt-2.5 flex flex-wrap items-center justify-between gap-1.5 border-t border-border-dim/70 pt-2">
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => onMoveItem(item.id, 'up')}
                          disabled={idx === 0}
                          aria-label={`Move ${item.label} up`}
                          className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-border-dim bg-surface-raised text-ink-muted transition hover:text-ink disabled:opacity-30"
                        >
                          <ArrowUp className="h-4 w-4" strokeWidth={2} />
                        </button>
                        <button
                          type="button"
                          onClick={() => onMoveItem(item.id, 'down')}
                          disabled={idx === items.length - 1}
                          aria-label={`Move ${item.label} down`}
                          className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-border-dim bg-surface-raised text-ink-muted transition hover:text-ink disabled:opacity-30"
                        >
                          <ArrowDown className="h-4 w-4" strokeWidth={2} />
                        </button>
                        {isMuSingle && onRegressMuSingle && (
                          <button
                            type="button"
                            onClick={() => onRegressMuSingle(item.id)}
                            className="min-h-[44px] rounded-lg border border-deload/40 bg-deload/10 px-2.5 text-xs font-semibold text-deload transition active:scale-[0.96]"
                          >
                            Switch to High Pulls
                          </button>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => onRemoveItem(item.id)}
                        aria-label={`Remove ${item.label}`}
                        className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-border-dim bg-surface text-ink-muted transition hover:border-red-400/50 hover:text-red-300"
                      >
                        <Trash2 className="h-4 w-4" strokeWidth={2} />
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </section>

          <button
            type="button"
            onClick={onClose}
            className="flex min-h-[44px] w-full items-center justify-center rounded-xl bg-gtg px-4 text-[13px] font-bold text-canvas transition active:scale-[0.98]"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}

export default GtGEditModal;
