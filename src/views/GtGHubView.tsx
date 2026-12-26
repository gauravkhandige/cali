import { useEffect, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  Eye,
  EyeOff,
  Plus,
  RotateCcw,
  Timer,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import { getExerciseById } from '../data/exerciseDb';
import { SKILL_LADDERS, SKILL_LADDER_ORDER } from '../data/skillLadders';
import { calculatePrilepin } from '../engine/prilepin';
import type {
  AthleteProfile,
  GtGLogEntry,
  GtGSkillItem,
  SkillId,
} from '../types/training';
import { formatElapsedAgo } from '../utils/dateUtils';

export interface GtGHubViewProps {
  dateKey: string;
  items: GtGSkillItem[];
  logs: GtGLogEntry[];
  evaluations: AthleteProfile['evaluations'];
  onLogMicroSet: (item: GtGSkillItem) => void;
  onUndoLastMicroSet: (itemId: string) => void;
  onToggleItemEnabled: (itemId: string) => void;
  onMoveItem: (itemId: string, direction: 'up' | 'down') => void;
  onRemoveItem: (itemId: string) => void;
  onAddItem: (
    skillId: SkillId,
    exerciseId: string,
    label: string,
    isIsometric: boolean,
    targetValue: number
  ) => void;
  onOpenExercise: (exerciseId: string) => void;
  onStartHoldTimer: (targetSec: number, label: string) => void;
}

export function GtGHubView({
  items,
  logs,
  evaluations,
  onLogMicroSet,
  onUndoLastMicroSet,
  onToggleItemEnabled,
  onMoveItem,
  onRemoveItem,
  onAddItem,
  onOpenExercise,
  onStartHoldTimer,
}: GtGHubViewProps) {
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerSkillId, setPickerSkillId] = useState<SkillId>('front_lever');

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 30_000);
    return () => window.clearInterval(id);
  }, []);

  const totalDone = logs.length;
  const totalTarget = items
    .filter((i) => i.enabled)
    .reduce((sum, i) => sum + i.dailyTargetSets, 0);

  const selectedLadder = SKILL_LADDERS[pickerSkillId];

  return (
    <div className="space-y-3 pb-24">
      {/* Physiology Header */}
      <section className="rounded-2xl border border-gtg/35 bg-surface p-3.5">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="inline-flex items-center gap-1 rounded-md border border-gtg/45 bg-gtg/15 px-2 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wider text-gtg">
                <Zap className="h-3 w-3" strokeWidth={2.2} />
                RPE ≤ 6 · Never to Failure
              </span>
              <span className="rounded-md border border-border-dim bg-canvas/80 px-2 py-0.5 font-mono text-[10px] font-semibold text-ink-muted">
                50–60% Sub-Max Volume
              </span>
            </div>
            <h1 className="mt-2 text-[17px] font-bold tracking-tight text-ink">
              Grease the Groove Hub
            </h1>
            <p className="mt-0.5 text-[12px] leading-snug text-ink-muted">
              High-frequency neural practice spaced across the day. End every set fresh.
            </p>
          </div>
          <div className="shrink-0 rounded-xl border border-border-dim bg-canvas/80 px-2.5 py-2 text-center">
            <div className="font-mono text-[17px] font-bold leading-none text-gtg tabular-nums">
              {totalDone}/{totalTarget}
            </div>
            <div className="mt-1 font-mono text-[9.5px] uppercase tracking-wider text-ink-dim">
              Today
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setPickerOpen((prev) => !prev)}
          className="mt-3 flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl border border-gtg/45 bg-gtg/12 px-4 text-[12.5px] font-bold text-gtg transition hover:bg-gtg/18 active:scale-[0.98]"
        >
          {pickerOpen ? (
            <>
              <X className="h-4 w-4" strokeWidth={2.2} />
              <span>Close Skill Picker</span>
            </>
          ) : (
            <>
              <Plus className="h-4 w-4" strokeWidth={2.2} />
              <span>Add Skill from Ladders</span>
            </>
          )}
        </button>
      </section>

      {/* Inline Add Skill Picker */}
      {pickerOpen && (
        <section className="rounded-2xl border border-gtg/40 bg-surface p-3">
          <h2 className="mb-2 font-mono text-[10px] font-bold uppercase tracking-wider text-gtg">
            Pick a Skill Ladder
          </h2>
          <div className="mb-3 flex flex-wrap gap-1.5">
            {SKILL_LADDER_ORDER.map((skillId) => {
              const ladder = SKILL_LADDERS[skillId];
              const active = skillId === pickerSkillId;
              return (
                <button
                  key={skillId}
                  type="button"
                  onClick={() => setPickerSkillId(skillId)}
                  className={`min-h-[38px] rounded-lg border px-2.5 text-[11.5px] font-semibold transition active:scale-[0.97] ${
                    active
                      ? 'border-gtg bg-gtg/18 text-gtg'
                      : 'border-border-dim bg-canvas/70 text-ink-muted hover:text-ink'
                  }`}
                >
                  {ladder.shortName}
                </button>
              );
            })}
          </div>

          <div className="max-h-[260px] space-y-1.5 overflow-y-auto pr-0.5">
            {selectedLadder.rungs.map((rung) => {
              const alreadyAdded = items.some((i) => i.exerciseId === rung.exerciseId);
              const evalData = evaluations[pickerSkillId];
              const evalVal = rung.isIsometric
                ? evalData?.currentRung === rung.rung && evalData.maxHoldSec
                  ? evalData.maxHoldSec
                  : rung.targetHoldSec ?? 10
                : evalData?.currentRung === rung.rung && evalData.maxReps
                  ? evalData.maxReps
                  : rung.targetReps ?? 4;
              const prilepin = calculatePrilepin(
                evalVal,
                rung.isIsometric,
                'grease_the_groove'
              );

              return (
                <button
                  key={rung.exerciseId}
                  type="button"
                  onClick={() => {
                    onAddItem(
                      pickerSkillId,
                      rung.exerciseId,
                      rung.label,
                      rung.isIsometric,
                      prilepin.perSetTarget
                    );
                    setPickerOpen(false);
                  }}
                  className="flex min-h-[48px] w-full items-center justify-between gap-2 rounded-xl border border-border-dim bg-canvas/80 px-3 py-2 text-left transition hover:border-gtg/50 active:scale-[0.98]"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono text-[10px] font-bold text-ink-dim">
                        R{rung.rung}
                      </span>
                      <span className="truncate text-[12.5px] font-semibold text-ink">
                        {rung.label}
                      </span>
                      {alreadyAdded && (
                        <span className="shrink-0 rounded bg-surface-raised px-1.5 py-0.5 font-mono text-[9px] text-ink-dim">
                          Added
                        </span>
                      )}
                    </div>
                    <div className="font-mono text-[10.5px] text-gtg tabular-nums">
                      GtG: {prilepin.sets} × {prilepin.perSetTarget}
                      {rung.isIsometric ? 's' : ' reps'}
                    </div>
                  </div>
                  <Plus className="h-4 w-4 shrink-0 text-gtg" strokeWidth={2.2} />
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* GtG Cards */}
      {items.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border-dim bg-surface/50 p-6 text-center">
          <p className="text-[13px] font-semibold text-ink-muted">No GtG skills added yet.</p>
          <p className="mt-1 text-[12px] text-ink-dim">
            Tap &ldquo;Add Skill from Ladders&rdquo; above to build your daily micro-dose list.
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {items.map((item, idx) => {
            const ex = getExerciseById(item.exerciseId);
            const evalData = evaluations[item.skillId];
            const itemLogs = logs.filter((entry) => entry.itemId === item.id);
            const doneCount = itemLogs.length;
            const lastTs =
              itemLogs.length > 0
                ? Math.max(...itemLogs.map((entry) => entry.timestampMs))
                : null;

            const elapsedMin =
              lastTs === null ? null : Math.max(0, Math.floor((nowMs - lastTs) / 60_000));
            const remainingMin =
              elapsedMin === null ? 0 : Math.max(0, item.minSpacingMinutes - elapsedMin);
            const isReady = lastTs === null || remainingMin === 0;

            const ladderRung = SKILL_LADDERS[item.skillId]?.rungs.find(
              (r) => r.exerciseId === item.exerciseId
            );
            const matchesEval =
              evalData !== undefined &&
              (ladderRung ? evalData.currentRung === ladderRung.rung : true);
            const rawMax = matchesEval
              ? item.isIsometric
                ? evalData?.maxHoldSec
                : evalData?.maxReps
              : undefined;
            const prilepin =
              rawMax && rawMax > 0
                ? calculatePrilepin(rawMax, item.isIsometric, 'grease_the_groove')
                : null;

            const recommendedText =
              item.exerciseId === 'hs_kickup_drill'
                ? `${item.targetReps ?? 3} kick-ups (~${item.targetHoldSec ?? 5}s catch)`
                : prilepin
                  ? `${prilepin.perSetTarget}${item.isIsometric ? 's hold' : ' rep(s)'} · ${Math.round(prilepin.targetPct * 100)}% of ${rawMax}${item.isIsometric ? 's' : ''}`
                  : item.isIsometric
                    ? `${item.targetHoldSec ?? 6}s sub-max hold`
                    : `${item.targetReps ?? 1} crisp rep${(item.targetReps ?? 1) === 1 ? '' : 's'}`;

            const timerTargetSec = prilepin?.isIsometric
              ? prilepin.perSetTarget
              : item.targetHoldSec ?? 10;

            return (
              <article
                key={item.id}
                className={`rounded-2xl border p-3.5 transition ${
                  item.enabled
                    ? 'border-border-dim bg-surface'
                    : 'border-border-dim/60 bg-surface/40 opacity-65'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => onOpenExercise(item.exerciseId)}
                    className="min-w-0 flex-1 text-left"
                  >
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="rounded border border-gtg/40 bg-gtg/12 px-1.5 py-0.5 font-mono text-[9.5px] font-bold uppercase text-gtg">
                        {SKILL_LADDERS[item.skillId]?.shortName ?? item.skillId}
                      </span>
                      <span
                        className={`rounded border px-1.5 py-0.5 font-mono text-[9.5px] font-bold uppercase ${
                          isReady
                            ? 'border-done/45 bg-done/12 text-done'
                            : 'border-deload/45 bg-deload/12 text-deload'
                        }`}
                      >
                        {isReady ? 'Ready' : `Wait ${remainingMin}m`}
                      </span>
                    </div>
                    <h2 className="mt-1.5 text-[15px] font-bold leading-snug text-ink hover:text-gtg">
                      {item.label}
                    </h2>
                    <p className="mt-0.5 font-mono text-[11.5px] font-semibold text-gtg tabular-nums">
                      Target: {recommendedText} · {item.minSpacingMinutes}m spacing
                    </p>
                  </button>

                  {(item.isIsometric || item.targetHoldSec) && (
                    <button
                      type="button"
                      onClick={() => onStartHoldTimer(timerTargetSec, ex?.shortName ?? item.label)}
                      className="flex min-h-[44px] shrink-0 items-center gap-1 rounded-xl border border-gtg/40 bg-gtg/12 px-2.5 text-[11px] font-bold text-gtg transition hover:bg-gtg/20 active:scale-[0.96]"
                    >
                      <Timer className="h-3.5 w-3.5 shrink-0" strokeWidth={2.2} />
                      <span className="tabular-nums">{timerTargetSec}s</span>
                    </button>
                  )}
                </div>

                {item.cue && (
                  <p className="mt-1.5 text-[11.5px] leading-snug text-ink-muted">{item.cue}</p>
                )}

                <div className="mt-2.5 flex items-center justify-between gap-2 text-[11px] text-ink-dim">
                  <span className="font-mono tabular-nums">
                    Last set: {formatElapsedAgo(lastTs, nowMs)}
                  </span>
                  <span className="font-mono font-bold text-ink-muted tabular-nums">
                    {doneCount}/{item.dailyTargetSets} sets
                  </span>
                </div>

                {/* Micro-set pills */}
                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  {Array.from({ length: item.dailyTargetSets }).map((_, setIdx) => {
                    const filled = setIdx < doneCount;
                    return (
                      <button
                        key={setIdx}
                        type="button"
                        disabled={filled || !item.enabled}
                        onClick={() => onLogMicroSet(item)}
                        aria-label={`${item.label} micro-set ${setIdx + 1}${filled ? ' completed' : ' tap to log'}`}
                        className={`flex h-11 min-w-[44px] items-center justify-center rounded-xl border font-mono text-[13px] font-bold tabular-nums transition active:scale-[0.94] disabled:active:scale-100 ${
                          filled
                            ? 'border-done/60 bg-done/18 text-done'
                            : 'border-gtg/35 bg-canvas/80 text-ink-muted hover:border-gtg hover:text-gtg'
                        }`}
                      >
                        {filled ? (
                          <Check className="h-4 w-4" strokeWidth={2.6} />
                        ) : (
                          setIdx + 1
                        )}
                      </button>
                    );
                  })}
                  {doneCount > 0 && (
                    <button
                      type="button"
                      onClick={() => onUndoLastMicroSet(item.id)}
                      aria-label={`Undo last logged set for ${item.label}`}
                      className="flex h-11 items-center gap-1 rounded-xl border border-border-dim bg-surface-raised px-2.5 text-[11px] font-semibold text-ink-muted transition hover:text-ink active:scale-[0.95]"
                    >
                      <RotateCcw className="h-3.5 w-3.5" strokeWidth={2} />
                      <span>Undo</span>
                    </button>
                  )}
                </div>

                {/* Reorder / Enable / Remove Controls */}
                <div className="mt-3 flex items-center justify-between gap-1.5 border-t border-border-dim pt-2.5">
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => onMoveItem(item.id, 'up')}
                      aria-label={`Move ${item.label} up`}
                      className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-border-dim bg-canvas/70 text-ink-muted transition hover:text-ink active:scale-[0.95] disabled:opacity-35"
                    >
                      <ArrowUp className="h-4 w-4" strokeWidth={2} />
                    </button>
                    <button
                      type="button"
                      disabled={idx === items.length - 1}
                      onClick={() => onMoveItem(item.id, 'down')}
                      aria-label={`Move ${item.label} down`}
                      className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-border-dim bg-canvas/70 text-ink-muted transition hover:text-ink active:scale-[0.95] disabled:opacity-35"
                    >
                      <ArrowDown className="h-4 w-4" strokeWidth={2} />
                    </button>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onToggleItemEnabled(item.id)}
                      className={`flex min-h-[44px] items-center gap-1.5 rounded-xl border px-3 text-[11.5px] font-semibold transition active:scale-[0.96] ${
                        item.enabled
                          ? 'border-border-dim bg-canvas/70 text-ink-muted hover:text-ink'
                          : 'border-gtg/45 bg-gtg/12 text-gtg'
                      }`}
                    >
                      {item.enabled ? (
                        <>
                          <EyeOff className="h-3.5 w-3.5" strokeWidth={2} />
                          <span>Disable</span>
                        </>
                      ) : (
                        <>
                          <Eye className="h-3.5 w-3.5" strokeWidth={2} />
                          <span>Enable</span>
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => onRemoveItem(item.id)}
                      aria-label={`Remove ${item.label}`}
                      className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-border-dim bg-canvas/70 text-ink-dim transition hover:border-ba/50 hover:text-ba active:scale-[0.95]"
                    >
                      <Trash2 className="h-4 w-4" strokeWidth={2} />
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}

export default GtGHubView;
