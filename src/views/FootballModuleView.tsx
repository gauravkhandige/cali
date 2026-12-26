import { useState } from 'react';
import {
  Activity,
  CalendarPlus,
  ChevronRight,
  Clock,
  Sparkles,
} from 'lucide-react';
import type { DiagramAccent } from '../components/ExerciseDiagram';
import { FOOTBALL_TEMPLATES } from '../data/defaults';
import { getExerciseById } from '../data/exerciseDb';
import type {
  DayIndex,
  DaySlotType,
  FootballTemplate,
  Prescription,
} from '../types/training';
import { DAY_NAMES_SHORT } from '../utils/dateUtils';

export interface FootballModuleViewProps {
  selectedTemplateId: string;
  todayIndex: DayIndex;
  schedule: Record<DayIndex, DaySlotType>;
  onInjectIntoDay: (dayIndex: DayIndex, template: FootballTemplate) => void;
  onOpenExercise: (
    exerciseId: string,
    prescription?: Prescription | null,
    accent?: DiagramAccent
  ) => void;
}

const DAY_INDICES: DayIndex[] = [0, 1, 2, 3, 4, 5, 6];

const SLOT_TINY_LABEL: Record<DaySlotType, string> = {
  sa_a: 'SA',
  sa_b: 'SA',
  ba_a: 'BA',
  ba_b: 'BA',
  football_match: 'Match',
  football_a: 'FB A',
  football_b: 'FB B',
  rest: 'Rest',
};

const INTENSITY_LABEL: Record<FootballTemplate['intensity'], string> = {
  low: 'Low Fatigue',
  moderate: 'Moderate',
  high: 'High Output',
};

export function FootballModuleView({
  selectedTemplateId,
  todayIndex,
  schedule,
  onInjectIntoDay,
  onOpenExercise,
}: FootballModuleViewProps) {
  const [activeId, setActiveId] = useState<string>(
    FOOTBALL_TEMPLATES.some((t) => t.id === selectedTemplateId)
      ? selectedTemplateId
      : FOOTBALL_TEMPLATES[0].id
  );

  const activeTemplate =
    FOOTBALL_TEMPLATES.find((t) => t.id === activeId) ?? FOOTBALL_TEMPLATES[0];

  return (
    <div className="space-y-3.5 pb-24">
      {/* Header */}
      <section className="rounded-2xl border border-football/35 bg-surface p-3.5">
        <div className="flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase tracking-wider text-football">
          <Activity className="h-3.5 w-3.5" strokeWidth={2.2} />
          <span>Decoupled Lower-Body Hub</span>
        </div>
        <h1 className="mt-1.5 text-[17px] font-bold tracking-tight text-ink">
          Football Conditioning & Prehab
        </h1>
        <p className="mt-0.5 text-[12px] leading-snug text-ink-muted">
          Standalone pitch elasticity, tendon stiffness, and match-day flush. Inject into any day
          in 1 tap.
        </p>

        {/* Template Tabs */}
        <div className="mt-3 grid grid-cols-3 gap-1.5">
          {FOOTBALL_TEMPLATES.map((tpl) => {
            const isSelected = tpl.id === activeTemplate.id;
            const shortTab =
              tpl.id === 'football_a'
                ? 'Option A'
                : tpl.id === 'football_b'
                  ? 'Option B'
                  : 'Match Day';
            return (
              <button
                key={tpl.id}
                type="button"
                onClick={() => setActiveId(tpl.id)}
                aria-pressed={isSelected}
                className={`flex min-h-[48px] flex-col items-center justify-center gap-0.5 rounded-xl border px-1.5 transition active:scale-[0.96] ${
                  isSelected
                    ? 'border-football bg-football/18 text-football'
                    : 'border-border-dim bg-canvas/70 text-ink-muted hover:text-ink'
                }`}
              >
                <span className="text-[12px] font-bold leading-none">{shortTab}</span>
                <span className="font-mono text-[10px] opacity-80 tabular-nums">
                  {tpl.durationMinutes}m
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Active Template Details & Interactive Exercise Rows */}
      <section className="rounded-2xl border border-border-dim bg-surface p-3.5">
        <div className="mb-3">
          <div className="mb-1.5 flex flex-wrap items-center gap-1.5">
            <span className="inline-flex items-center gap-1 rounded-md border border-football/40 bg-football/12 px-2 py-0.5 font-mono text-[10px] font-bold text-football tabular-nums">
              <Clock className="h-3 w-3" strokeWidth={2} />
              {activeTemplate.durationMinutes} min
            </span>
            <span className="rounded-md border border-border-dim bg-canvas/80 px-2 py-0.5 font-mono text-[10px] font-semibold text-ink-muted">
              {INTENSITY_LABEL[activeTemplate.intensity]}
            </span>
          </div>
          <h2 className="text-[15px] font-bold leading-snug text-ink">
            {activeTemplate.name}
          </h2>
          <p className="mt-0.5 text-[12px] leading-snug text-ink-muted">
            {activeTemplate.description}
          </p>
        </div>

        <div className="space-y-2">
          {activeTemplate.prescriptions.map((rx) => {
            const ex = getExerciseById(rx.exerciseId);
            return (
              <div
                key={rx.id}
                role="button"
                tabIndex={0}
                onClick={() => onOpenExercise(rx.exerciseId, rx, 'football')}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onOpenExercise(rx.exerciseId, rx, 'football');
                  }
                }}
                className="cursor-pointer rounded-xl border border-border-dim bg-canvas/75 p-3 transition hover:border-football/45 active:scale-[0.99]"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="rounded border border-football/40 bg-football/12 px-1.5 py-0.5 font-mono text-[10px] font-bold text-football">
                        {rx.blockLabel}
                      </span>
                      {rx.tempo && (
                        <span className="rounded border border-border-dim bg-surface px-1.5 py-0.5 font-mono text-[9.5px] text-ink-dim tabular-nums">
                          {rx.tempo}
                        </span>
                      )}
                    </div>
                    <h3 className="mt-1 text-[14px] font-bold leading-snug text-ink">
                      {ex?.name ?? rx.exerciseId}
                    </h3>
                    <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 font-mono text-[11.5px] text-ink-muted tabular-nums">
                      <span className="font-semibold text-ink">{rx.targetText}</span>
                      {rx.restSec > 0 && (
                        <span className="rounded border border-border-dim bg-surface px-1.5 py-0.5 text-[10px] leading-none text-ink-dim">
                          {rx.restSec}s rest
                        </span>
                      )}
                    </div>
                    {rx.rpeTarget && (
                      <div className="mt-1 font-mono text-[10.5px] text-ink-dim tabular-nums">
                        {rx.rpeTarget}
                      </div>
                    )}
                  </div>
                  <ChevronRight className="h-4 w-4 shrink-0 text-ink-dim" />
                </div>

                {rx.restMobilityNote && rx.restMobilityExerciseId && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onOpenExercise(rx.restMobilityExerciseId!, null, 'gtg');
                    }}
                    className="mt-2 flex min-h-[36px] w-full items-center justify-between gap-2 rounded-lg border border-gtg/30 bg-gtg/8 px-2.5 py-1 text-left text-[11px] font-medium text-gtg transition hover:bg-gtg/14 active:scale-[0.98]"
                  >
                    <span className="flex min-w-0 items-center gap-1.5">
                      <Sparkles className="h-3.5 w-3.5 shrink-0" strokeWidth={2} />
                      <span className="truncate">{rx.restMobilityNote}</span>
                    </span>
                    <ChevronRight className="h-3.5 w-3.5 shrink-0" />
                  </button>
                )}
              </div>
            );
          })}
        </div>

        {activeTemplate.notes && (
          <p className="mt-3 rounded-xl border border-border-dim bg-canvas/50 px-3 py-2 text-[11.5px] leading-snug text-ink-muted">
            {activeTemplate.notes}
          </p>
        )}
      </section>

      {/* 1-Tap Inject Into Day */}
      <section className="rounded-2xl border border-football/35 bg-surface p-3.5">
        <div className="mb-2.5 flex items-center gap-2">
          <CalendarPlus className="h-4 w-4 text-football" strokeWidth={2.2} />
          <h2 className="text-[14px] font-bold text-ink">1-Tap Inject Into Day</h2>
        </div>

        <button
          type="button"
          onClick={() => onInjectIntoDay(todayIndex, activeTemplate)}
          className="mb-2.5 flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-football px-4 text-[13px] font-bold text-canvas transition active:scale-[0.98]"
        >
          <CalendarPlus className="h-4 w-4 shrink-0" strokeWidth={2.2} />
          <span>
            Inject into Today ({DAY_NAMES_SHORT[todayIndex]}) &amp; Open
          </span>
        </button>

        <div className="grid grid-cols-7 gap-1">
          {DAY_INDICES.map((idx) => {
            const isToday = idx === todayIndex;
            const currentSlot = schedule[idx];
            const isAlreadyThis = currentSlot === activeTemplate.slotType;
            return (
              <button
                key={idx}
                type="button"
                onClick={() => onInjectIntoDay(idx, activeTemplate)}
                aria-label={`Inject ${activeTemplate.shortName} into ${DAY_NAMES_SHORT[idx]}`}
                className={`flex min-h-[52px] min-w-0 flex-col items-center justify-center gap-1 rounded-xl border px-0.5 transition active:scale-[0.96] ${
                  isAlreadyThis
                    ? 'border-football bg-football/18 text-football'
                    : isToday
                      ? 'border-football/50 bg-surface-raised text-ink'
                      : 'border-border-dim bg-canvas/75 text-ink-muted hover:border-football/40 hover:text-ink'
                }`}
              >
                <span className="text-[10px] font-bold uppercase leading-none">
                  {DAY_NAMES_SHORT[idx]}
                </span>
                <span className="truncate font-mono text-[8.5px] font-bold leading-none opacity-80">
                  {SLOT_TINY_LABEL[currentSlot]}
                </span>
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
}

export default FootballModuleView;
