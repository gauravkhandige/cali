import { useEffect, useMemo, useRef, useState } from 'react';
import { Bookmark, ChevronRight, Search, X } from 'lucide-react';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock';
import type { EquipmentTag, ExerciseCategory, ExerciseDef } from '../types/training';

export interface ExerciseLibrarySheetProps {
  isOpen: boolean;
  onClose: () => void;
  exercises: ExerciseDef[];
  onSelectExercise: (id: string) => void;
  enabledEquipment?: EquipmentTag[];
  pinnedExerciseIds?: string[];
}

type CategoryFilter =
  | 'all'
  | 'sa_push'
  | 'sa_pull'
  | 'sa_skill'
  | 'ba_push'
  | 'ba_pull'
  | 'core'
  | 'football'
  | 'mobility'
  | 'prehab';

const CATEGORY_CHIPS: Array<{ id: CategoryFilter; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'sa_push', label: 'SA Push' },
  { id: 'sa_pull', label: 'SA Pull' },
  { id: 'sa_skill', label: 'SA Skill' },
  { id: 'ba_push', label: 'BA Push' },
  { id: 'ba_pull', label: 'BA Pull' },
  { id: 'core', label: 'Core' },
  { id: 'football', label: 'Football' },
  { id: 'mobility', label: 'Mobility' },
  { id: 'prehab', label: 'Prehab' },
];

const EQUIPMENT_CHIPS: Array<{ id: EquipmentTag; label: string }> = [
  { id: 'rings', label: 'Rings' },
  { id: 'parallettes', label: 'Parallettes' },
  { id: 'bar', label: 'Bar' },
  { id: 'band', label: 'Band' },
  { id: 'box', label: 'Box' },
  { id: 'floor', label: 'Floor' },
  { id: 'dumbbell', label: 'Dumbbell' },
];

const CATEGORY_BADGE_CLASS: Record<ExerciseCategory, string> = {
  sa_push: 'border-sa/40 bg-sa/12 text-sa',
  sa_pull: 'border-sa/40 bg-sa/12 text-sa',
  sa_skill: 'border-sa/40 bg-sa/12 text-sa',
  ba_push: 'border-ba/40 bg-ba/12 text-ba',
  ba_pull: 'border-ba/40 bg-ba/12 text-ba',
  ba_legs: 'border-ba/40 bg-ba/12 text-ba',
  core: 'border-gtg/40 bg-gtg/12 text-gtg',
  mobility: 'border-gtg/35 bg-gtg/10 text-gtg',
  prehab: 'border-deload/40 bg-deload/10 text-deload',
  football: 'border-football/40 bg-football/12 text-football',
  gtg: 'border-gtg/40 bg-gtg/12 text-gtg',
};

const CATEGORY_SHORT_LABEL: Record<ExerciseCategory, string> = {
  sa_push: 'SA Push',
  sa_pull: 'SA Pull',
  sa_skill: 'SA Skill',
  ba_push: 'BA Push',
  ba_pull: 'BA Pull',
  ba_legs: 'BA Legs',
  core: 'Core',
  mobility: 'Mobility',
  prehab: 'Prehab',
  football: 'Football',
  gtg: 'GtG',
};

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  return Array.from(
    container.querySelectorAll<HTMLElement>(
      'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
    )
  ).filter((el) => el.offsetParent !== null);
}

export function ExerciseLibrarySheet({
  isOpen,
  onClose,
  exercises,
  onSelectExercise,
  enabledEquipment,
  pinnedExerciseIds,
}: ExerciseLibrarySheetProps) {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<CategoryFilter>('all');
  const [equipment, setEquipment] = useState<EquipmentTag | null>(null);
  const [showRings, setShowRings] = useState(false);
  const [pinnedOnly, setPinnedOnly] = useState(false);

  const pinnedSet = useMemo(() => new Set(pinnedExerciseIds ?? []), [pinnedExerciseIds]);
  const ringsEnabled = Boolean(enabledEquipment?.includes('rings'));
  const ringsVisible = ringsEnabled || showRings;

  const sheetRef = useRef<HTMLDivElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  useBodyScrollLock(isOpen);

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

  const availableExercises = useMemo(() => {
    if (ringsVisible) {
      return exercises;
    }
    return exercises.filter((ex) => !ex.equipment.includes('rings'));
  }, [exercises, ringsVisible]);

  const pinnedAvailableCount = useMemo(
    () => availableExercises.reduce((acc, ex) => acc + (pinnedSet.has(ex.id) ? 1 : 0), 0),
    [availableExercises, pinnedSet]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return availableExercises.filter((ex) => {
      if (pinnedOnly && !pinnedSet.has(ex.id)) {
        return false;
      }
      if (category !== 'all' && ex.category !== category) {
        return false;
      }
      if (equipment && !ex.equipment.includes(equipment)) {
        return false;
      }
      if (!q) {
        return true;
      }
      return (
        ex.name.toLowerCase().includes(q) ||
        ex.shortName.toLowerCase().includes(q) ||
        ex.keyCue.toLowerCase().includes(q) ||
        (ex.methodologyTag?.toLowerCase().includes(q) ?? false) ||
        ex.id.toLowerCase().includes(q)
      );
    });
  }, [availableExercises, pinnedOnly, pinnedSet, query, category, equipment]);

  if (!isOpen) {
    return null;
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 backdrop-blur-[2px]"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Exercise library"
    >
      <div
        ref={sheetRef}
        className="flex max-h-[85dvh] w-full max-w-[430px] flex-col rounded-t-2xl border border-border-dim bg-surface shadow-2xl"
        onClick={(event) => event.stopPropagation()}
      >
        {/* Pinned header + search & filters */}
        <div className="shrink-0 space-y-2.5 rounded-t-2xl border-b border-border-dim bg-surface px-4 pb-3 pt-2.5">
          <div className="mx-auto h-1 w-10 rounded-full bg-border-dim" aria-hidden="true" />
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-[16px] font-bold tracking-tight text-ink">
                Exercise Library
              </h2>
              <p className="font-mono text-xs text-ink-dim tabular-nums">
                {filtered.length} of {availableExercises.length} exercises
              </p>
            </div>
            <button
              ref={closeBtnRef}
              type="button"
              onClick={onClose}
              aria-label="Close exercise library"
              className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl border border-border-dim bg-surface-raised text-ink-muted transition hover:text-ink active:scale-[0.96]"
            >
              <X className="h-4.5 w-4.5" strokeWidth={2} />
            </button>
          </div>

          {/* Search input */}
          <div className="relative">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-dim"
              strokeWidth={2}
            />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search skill, cue, or movement..."
              aria-label="Search exercises"
              className="min-h-[44px] w-full rounded-xl border border-border-dim bg-canvas pl-9 pr-11 text-[13px] text-ink placeholder:text-ink-dim focus:border-sa/60 focus:outline-none"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                aria-label="Clear search"
                className="absolute right-0 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-xl text-ink-dim hover:text-ink"
              >
                <X className="h-4 w-4" strokeWidth={2.2} />
              </button>
            )}
          </div>

          {/* Category filter chips */}
          <div className="-mx-4 flex gap-1.5 overflow-x-auto overscroll-x-contain px-4 pb-0.5">
            <button
              type="button"
              onClick={() => setCategory('all')}
              aria-pressed={category === 'all'}
              className={`min-h-[44px] shrink-0 whitespace-nowrap rounded-full border px-3.5 text-xs font-semibold transition active:scale-[0.96] ${
                category === 'all'
                  ? 'border-sa/60 bg-sa/15 text-sa'
                  : 'border-border-dim bg-canvas text-ink-muted hover:text-ink'
              }`}
            >
              All
            </button>
            <button
              type="button"
              onClick={() => setPinnedOnly((prev) => !prev)}
              aria-pressed={pinnedOnly}
              className={`inline-flex min-h-[44px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3.5 text-xs font-semibold transition active:scale-[0.96] ${
                pinnedOnly
                  ? 'border-deload/60 bg-deload/15 text-deload'
                  : 'border-border-dim bg-canvas text-ink-muted hover:text-ink'
              }`}
            >
              <Bookmark
                className={`h-3.5 w-3.5 shrink-0 ${pinnedOnly ? 'fill-deload' : ''}`}
                strokeWidth={2}
                aria-hidden="true"
              />
              <span>Pinned</span>
              {pinnedAvailableCount > 0 && (
                <span className="font-mono text-xs tabular-nums opacity-85">
                  {pinnedAvailableCount}
                </span>
              )}
            </button>
            {CATEGORY_CHIPS.filter((chip) => chip.id !== 'all').map((chip) => {
              const active = category === chip.id;
              return (
                <button
                  key={chip.id}
                  type="button"
                  onClick={() => setCategory(chip.id)}
                  aria-pressed={active}
                  className={`min-h-[44px] shrink-0 whitespace-nowrap rounded-full border px-3.5 text-xs font-semibold transition active:scale-[0.96] ${
                    active
                      ? 'border-sa/60 bg-sa/15 text-sa'
                      : 'border-border-dim bg-canvas text-ink-muted hover:text-ink'
                  }`}
                >
                  {chip.label}
                </button>
              );
            })}
          </div>

          {/* Equipment filter pills */}
          <div className="-mx-4 flex gap-1.5 overflow-x-auto overscroll-x-contain px-4 pb-0.5">
            {!ringsEnabled && (
              <button
                type="button"
                onClick={() =>
                  setShowRings((prev) => {
                    const next = !prev;
                    if (!next && equipment === 'rings') {
                      setEquipment(null);
                    }
                    return next;
                  })
                }
                aria-pressed={showRings}
                className={`min-h-[44px] shrink-0 whitespace-nowrap rounded-md border px-3 font-mono text-xs font-bold transition active:scale-[0.96] ${
                  showRings
                    ? 'border-deload/60 bg-deload/15 text-deload'
                    : 'border-dashed border-border-dim bg-canvas text-ink-dim hover:text-ink-muted'
                }`}
              >
                Show Rings
              </button>
            )}
            {EQUIPMENT_CHIPS.filter((eq) => eq.id !== 'rings' || ringsVisible).map((eq) => {
              const active = equipment === eq.id;
              return (
                <button
                  key={eq.id}
                  type="button"
                  onClick={() => setEquipment((prev) => (prev === eq.id ? null : eq.id))}
                  aria-pressed={active}
                  className={`min-h-[44px] shrink-0 whitespace-nowrap rounded-md border px-3 font-mono text-xs font-bold uppercase tracking-wide transition active:scale-[0.96] ${
                    active
                      ? 'border-gtg/60 bg-gtg/15 text-gtg'
                      : 'border-border-dim bg-surface-raised text-ink-dim hover:text-ink-muted'
                  }`}
                >
                  {eq.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Scrollable list */}
        <div className="min-h-0 flex-1 space-y-2 overflow-y-auto overscroll-contain p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
          {filtered.length === 0 ? (
            <div className="rounded-xl border border-border-dim bg-canvas/70 px-4 py-8 text-center">
              <p className="text-[13px] font-semibold text-ink">
                {pinnedOnly && pinnedSet.size === 0
                  ? 'No pinned exercises yet'
                  : 'No matching exercises'}
              </p>
              <p className="mt-1 text-xs text-ink-dim">
                {pinnedOnly && pinnedSet.size === 0
                  ? 'Open any exercise and tap the bookmark icon to pin it.'
                  : 'Try clearing search or toggling off a filter chip.'}
              </p>
              <button
                type="button"
                onClick={() => {
                  setQuery('');
                  setCategory('all');
                  setEquipment(null);
                  setPinnedOnly(false);
                }}
                className="mt-3 inline-flex min-h-[44px] items-center justify-center rounded-xl border border-border-dim bg-surface-raised px-4 text-xs font-semibold text-sa active:scale-[0.97]"
              >
                Reset filters
              </button>
            </div>
          ) : (
            filtered.map((ex) => {
              const isPinned = pinnedSet.has(ex.id);
              return (
                <button
                  key={ex.id}
                  type="button"
                  onClick={() => onSelectExercise(ex.id)}
                  className="flex min-h-[44px] w-full items-center gap-3 rounded-xl border border-border-dim bg-canvas/75 p-3 text-left transition hover:border-sa/45 active:scale-[0.99]"
                >
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex items-center gap-1.5">
                      {isPinned && (
                        <span
                          className="inline-flex h-2 w-2 shrink-0 rounded-full bg-deload"
                          role="img"
                          aria-label="Pinned"
                          title="Pinned"
                        />
                      )}
                      <span className="min-w-0 truncate text-[13.5px] font-bold leading-snug text-ink">
                        {ex.name}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-1">
                      <span
                        className={`rounded border px-1.5 py-0.5 text-xs font-bold uppercase tracking-wide ${CATEGORY_BADGE_CLASS[ex.category]}`}
                      >
                        {CATEGORY_SHORT_LABEL[ex.category]}
                      </span>
                      {ex.methodologyTag && (
                        <span className="rounded border border-border-dim bg-surface-raised px-1.5 py-0.5 text-xs font-semibold text-ink-muted">
                          {ex.methodologyTag}
                        </span>
                      )}
                      {ex.gripTag === 'false_grip' && (
                        <span className="rounded border border-sa/30 bg-sa/10 px-1.5 py-0.5 text-xs font-semibold text-sa">
                          False Grip
                        </span>
                      )}
                      {ex.equipment.slice(0, 3).map((eq) => (
                        <span
                          key={eq}
                          className="rounded border border-border-dim bg-surface px-1.5 py-0.5 font-mono text-xs uppercase text-ink-dim"
                        >
                          {eq}
                        </span>
                      ))}
                    </div>

                    {ex.defaultRole && (
                      <p className="line-clamp-1 text-xs font-medium text-ink-dim">
                        {ex.defaultRole}
                      </p>
                    )}

                    <p className="line-clamp-2 text-xs leading-snug text-ink-muted">
                      {ex.keyCue}
                    </p>
                  </div>

                  <ChevronRight
                    className="h-4 w-4 shrink-0 text-ink-dim"
                    strokeWidth={2}
                  />
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}

export default ExerciseLibrarySheet;
