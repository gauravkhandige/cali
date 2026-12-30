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

const EQUIPMENT_LABELS: Record<EquipmentTag, string> = {
  floor: 'Floor',
  wall: 'Wall',
  bar: 'Bar',
  rings: 'Rings',
  parallettes: 'Parallettes',
  box: 'Box',
  bench: 'Bench',
  band: 'Band',
  dumbbell: 'Dumbbell',
  none: 'Bodyweight',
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

const ACTIVE_CHIP_CLASS = 'border-sa/50 bg-sa/12 text-ink';
const INACTIVE_CHIP_CLASS =
  'border-white/[0.10] bg-surface-raised text-ink-muted hover:text-ink';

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
        className="matte-panel flex max-h-[85dvh] w-full max-w-[430px] flex-col rounded-t-3xl border-b-0"
        onClick={(event) => event.stopPropagation()}
      >
        {/* Pinned header + search & filters */}
        <div className="shrink-0 space-y-2.5 rounded-t-3xl border-b border-white/[0.06] px-4 pb-3 pt-3">
          <div className="mx-auto h-1 w-10 rounded-full bg-white/15" aria-hidden="true" />
          <div className="flex items-center justify-between gap-2">
            <div className="cursor-default select-none">
              <h2 className="text-base font-bold tracking-tight text-ink">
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
              className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl border border-white/[0.10] bg-surface-raised text-ink-muted transition hover:text-ink active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sa/60"
            >
              <X className="h-5 w-5" strokeWidth={2} />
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
              className="min-h-[44px] w-full rounded-xl border border-white/[0.10] bg-canvas pl-9 pr-11 text-[13px] text-ink placeholder:text-ink-dim focus-visible:border-sa/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sa/60"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                aria-label="Clear search"
                className="absolute right-0 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-xl text-ink-dim hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sa/60"
              >
                <X className="h-4 w-4" strokeWidth={2.2} />
              </button>
            )}
          </div>

          {/* Category filter chips */}
          <div className="relative -mx-4">
            <div className="flex gap-1.5 overflow-x-auto overscroll-x-contain px-4 pb-0.5 pr-10">
              <button
                type="button"
                onClick={() => setCategory('all')}
                aria-pressed={category === 'all'}
                className={`min-h-[44px] shrink-0 whitespace-nowrap rounded-full border px-3.5 text-xs font-semibold transition active:scale-[0.96] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sa/60 ${
                  category === 'all' ? ACTIVE_CHIP_CLASS : INACTIVE_CHIP_CLASS
                }`}
              >
                All
              </button>
              <button
                type="button"
                onClick={() => setPinnedOnly((prev) => !prev)}
                aria-pressed={pinnedOnly}
                className={`inline-flex min-h-[44px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3.5 text-xs font-semibold transition active:scale-[0.96] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sa/60 ${
                  pinnedOnly ? ACTIVE_CHIP_CLASS : INACTIVE_CHIP_CLASS
                }`}
              >
                <Bookmark
                  className={`h-3.5 w-3.5 shrink-0 ${pinnedOnly ? 'fill-sa text-sa' : ''}`}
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
                    className={`min-h-[44px] shrink-0 whitespace-nowrap rounded-full border px-3.5 text-xs font-semibold transition active:scale-[0.96] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sa/60 ${
                      active ? ACTIVE_CHIP_CLASS : INACTIVE_CHIP_CLASS
                    }`}
                  >
                    {chip.label}
                  </button>
                );
              })}
            </div>
            <div
              className="pointer-events-none absolute inset-y-0 right-0 w-10 bg-gradient-to-l from-surface via-surface/80 to-transparent"
              aria-hidden="true"
            />
          </div>

          {/* Equipment filter chips */}
          <div className="relative -mx-4">
            <div className="flex gap-1.5 overflow-x-auto overscroll-x-contain px-4 pb-0.5 pr-10">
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
                  className={`min-h-[44px] shrink-0 whitespace-nowrap rounded-md border px-3 font-mono text-xs font-bold transition active:scale-[0.96] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sa/60 ${
                    showRings
                      ? ACTIVE_CHIP_CLASS
                      : 'border-dashed border-white/[0.18] bg-surface-raised text-ink-muted hover:text-ink'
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
                    className={`min-h-[44px] shrink-0 whitespace-nowrap rounded-md border px-3 font-mono text-xs font-bold uppercase tracking-wide transition active:scale-[0.96] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sa/60 ${
                      active ? ACTIVE_CHIP_CLASS : INACTIVE_CHIP_CLASS
                    }`}
                  >
                    {eq.label}
                  </button>
                );
              })}
            </div>
            <div
              className="pointer-events-none absolute inset-y-0 right-0 w-10 bg-gradient-to-l from-surface via-surface/80 to-transparent"
              aria-hidden="true"
            />
          </div>
        </div>

        {/* Scrollable list */}
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain pb-[max(1.25rem,env(safe-area-inset-bottom))]">
          {filtered.length === 0 ? (
            <div className="px-4 py-10 text-center">
              <div className="cursor-default select-none">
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
              </div>
              <button
                type="button"
                onClick={() => {
                  setQuery('');
                  setCategory('all');
                  setEquipment(null);
                  setPinnedOnly(false);
                }}
                className="mt-4 inline-flex min-h-[44px] items-center justify-center rounded-xl border border-white/[0.10] bg-surface-raised px-4 text-xs font-semibold text-sa transition active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sa/60"
              >
                Reset filters
              </button>
            </div>
          ) : (
            <div className="divide-y divide-white/[0.06]">
              {filtered.map((ex) => {
                const isPinned = pinnedSet.has(ex.id);
                const metaParts: string[] = [CATEGORY_SHORT_LABEL[ex.category]];
                if (ex.methodologyTag) {
                  metaParts.push(ex.methodologyTag);
                }
                if (ex.gripTag === 'false_grip') {
                  metaParts.push('False Grip');
                }
                if (isPinned) {
                  metaParts.push('Pinned');
                }
                const equipSummary = ex.equipment
                  .slice(0, 3)
                  .map((eq) => EQUIPMENT_LABELS[eq] ?? eq)
                  .join(', ');
                if (equipSummary) {
                  metaParts.push(equipSummary);
                }

                return (
                  <button
                    key={ex.id}
                    type="button"
                    onClick={() => onSelectExercise(ex.id)}
                    className="flex min-h-[44px] w-full items-center gap-3 px-4 py-3 text-left transition hover:bg-white/[0.03] active:bg-white/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-sa/60"
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center gap-1.5">
                        {isPinned && (
                          <span
                            className="inline-flex h-2 w-2 shrink-0 rounded-full bg-deload"
                            aria-hidden="true"
                          />
                        )}
                        <span className="min-w-0 truncate text-[13.5px] font-bold leading-snug text-ink">
                          {ex.name}
                        </span>
                      </div>

                      <p className="text-xs leading-snug text-ink-dim">
                        {metaParts.join(' · ')}
                      </p>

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
                      aria-hidden="true"
                    />
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default ExerciseLibrarySheet;
