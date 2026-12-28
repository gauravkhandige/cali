import { useState } from 'react';
import {
  ArrowDown,
  ArrowLeftRight,
  ArrowUp,
  Check,
  Eye,
  EyeOff,
  Plus,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import { SKILL_LADDERS, SKILL_LADDER_ORDER } from '../data/skillLadders';
import { getEffectiveGtgTarget } from '../engine/analytics';
import { calculatePrilepin } from '../engine/prilepin';
import type {
  AthleteProfile,
  DaySlotType,
  GtGLogEntry,
  GtGSkillItem,
  SkillId,
} from '../types/training';
import { tickHaptic } from '../utils/haptics';

export interface GtGHubViewProps {
  dateKey: string;
  items: GtGSkillItem[];
  logs: GtGLogEntry[];
  evaluations: AthleteProfile['evaluations'];
  isDeload: boolean;
  todaySlotType: DaySlotType;
  overrideFull: boolean;
  gtgHint?: string;
  onToggleOverrideFull: () => void;
  onToggleMicroSetAt: (item: GtGSkillItem, setIndex: number) => void;
  onToggleItemEnabled: (itemId: string) => void;
  onMoveItem: (itemId: string, direction: 'up' | 'down') => void;
  onRemoveItem: (itemId: string) => void;
  onRegressItem: (
    itemId: string,
    targetExerciseId: string,
    targetLabel: string,
    targetReps: number
  ) => void;
  onAddItem: (
    skillId: SkillId,
    exerciseId: string,
    label: string,
    isIsometric: boolean,
    targetValue: number
  ) => void;
  onOpenExercise: (exerciseId: string) => void;
}

export function GtGHubView({
  items,
  logs,
  evaluations,
  isDeload,
  todaySlotType,
  overrideFull,
  gtgHint,
  onToggleOverrideFull,
  onToggleMicroSetAt,
  onToggleItemEnabled,
  onMoveItem,
  onRemoveItem,
  onRegressItem,
  onAddItem,
  onOpenExercise,
}: GtGHubViewProps) {
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerSkillId, setPickerSkillId] = useState<SkillId>('front_lever');

  const isMatchDay = todaySlotType === 'football_match';
  const isTaperedDay = isMatchDay || isDeload;

  const totalDone = logs.length;
  const enabledItems = items.filter((i) => i.enabled);
  const fullTotalTarget = enabledItems.reduce(
    (sum, i) => sum + getEffectiveGtgTarget(i, false, 'sa_a', false).effectiveSets,
    0
  );
  const totalTarget = enabledItems.reduce(
    (sum, i) =>
      sum + getEffectiveGtgTarget(i, isDeload, todaySlotType, overrideFull).effectiveSets,
    0
  );
  const taperedTotalTarget = enabledItems.reduce(
    (sum, i) => sum + getEffectiveGtgTarget(i, isDeload, todaySlotType, false).effectiveSets,
    0
  );

  const selectedLadder = SKILL_LADDERS[pickerSkillId];

  return (
    <div className="space-y-3.5">
      {/* Taper / Match-day status banner with 1-tap override */}
      {isTaperedDay && (
        <div
          className={`flex items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 ${
            isMatchDay
              ? 'border-football/45 bg-football/10 text-football'
              : 'border-deload/50 bg-deload/12 text-deload'
          }`}
        >
          <div className="min-w-0 flex-1 text-xs font-semibold leading-snug">
            {overrideFull ? (
              <span>
                Full GtG override active ({totalTarget} sets today, keep RPE ≤ 6).
              </span>
            ) : isMatchDay ? (
              <span>
                Match Day taper: {taperedTotalTarget} light feeler sets (down from{' '}
                {fullTotalTarget}). Stop fresh.
              </span>
            ) : (
              <span>
                W4 Deload taper: {taperedTotalTarget} micro-sets (down from{' '}
                {fullTotalTarget}) to absorb W1–W3 gains.
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={() => {
              tickHaptic(12);
              onToggleOverrideFull();
            }}
            aria-pressed={overrideFull}
            className={`flex min-h-[44px] shrink-0 items-center justify-center rounded-xl border px-3 text-xs font-bold transition active:scale-[0.96] ${
              overrideFull
                ? 'border-border-dim bg-canvas/90 text-ink'
                : isMatchDay
                  ? 'border-football/60 bg-canvas/85 text-football hover:bg-football/15'
                  : 'border-deload/60 bg-canvas/85 text-deload hover:bg-deload/15'
            }`}
          >
            {overrideFull ? 'Use Taper' : 'Do Full GtG'}
          </button>
        </div>
      )}

      {/* Dynamic Bottleneck GtG Guidance Banner */}
      {gtgHint && (
        <div className="flex items-start gap-2.5 rounded-xl border border-sa/40 bg-sa/10 px-3.5 py-2.5">
          <Zap className="mt-0.5 h-4 w-4 shrink-0 text-sa" strokeWidth={2.2} />
          <div className="min-w-0 flex-1 text-xs leading-snug">
            <span className="font-mono font-bold uppercase tracking-wide text-sa">
              Bottleneck Cue:{' '}
            </span>
            <span className="font-medium text-ink">{gtgHint}</span>
          </div>
        </div>
      )}

      {/* Sub-max Habit Header */}
      <section className="rounded-xl border border-gtg/35 bg-surface p-3.5">
        <div className="flex items-start justify-between gap-2.5">
          <div className="min-w-0">
            <span className="inline-flex flex-wrap items-center gap-1 rounded-md border border-gtg/45 bg-gtg/15 px-2 py-0.5 font-mono text-xs font-bold uppercase tracking-wide text-gtg">
              <Zap className="h-3.5 w-3.5 shrink-0" strokeWidth={2.2} />
              <span>50–60% max · RPE ≤ 6 · Never to Failure</span>
            </span>
            <h1 className="mt-2 text-[17px] font-bold tracking-tight text-ink">
              Grease the Groove
            </h1>
            <p className="mt-0.5 font-mono text-xs font-semibold text-gtg/95">
              Space sets ≥ 45–60 min apart
            </p>
            <p className="mt-0.5 text-xs leading-snug text-ink-muted">
              Crisp neural practice across the day. Tap any bubble to mark done or toggle off.
            </p>
          </div>
          <div className="shrink-0 rounded-xl border border-border-dim bg-canvas/80 px-3 py-2 text-center">
            <div className="font-mono text-base font-bold leading-none text-gtg tabular-nums">
              {totalDone}/{totalTarget}
            </div>
            <div className="mt-1 font-mono text-xs uppercase tracking-wider text-ink-dim">
              {isMatchDay && !overrideFull ? 'Opt' : 'Sets'}
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            tickHaptic(12);
            setPickerOpen((prev) => !prev);
          }}
          className="mt-3 flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl border border-gtg/45 bg-gtg/12 px-4 text-xs font-bold text-gtg transition hover:bg-gtg/18 active:scale-[0.98]"
        >
          {pickerOpen ? (
            <>
              <X className="h-4 w-4" strokeWidth={2.2} />
              <span>Close Skill Picker</span>
            </>
          ) : (
            <>
              <Plus className="h-4 w-4" strokeWidth={2.2} />
              <span>Add GtG Skill</span>
            </>
          )}
        </button>
      </section>

      {/* Inline Add GtG Skill Picker */}
      {pickerOpen && (
        <section className="rounded-xl border border-gtg/40 bg-surface p-3.5">
          <h2 className="mb-2 font-mono text-xs font-bold uppercase tracking-wider text-gtg">
            Pick from Skill Ladders
          </h2>
          <div className="mb-3 flex flex-wrap gap-1.5">
            {SKILL_LADDER_ORDER.map((skillId) => {
              const ladder = SKILL_LADDERS[skillId];
              const active = skillId === pickerSkillId;
              return (
                <button
                  key={skillId}
                  type="button"
                  onClick={() => {
                    tickHaptic(12);
                    setPickerSkillId(skillId);
                  }}
                  className={`min-h-[44px] rounded-xl border px-3 text-xs font-semibold transition active:scale-[0.97] ${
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

          <div className="max-h-[260px] space-y-1.5 overflow-y-auto overscroll-contain pr-0.5">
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
                    tickHaptic(12);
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
                      <span className="font-mono text-xs font-bold text-ink-dim">
                        R{rung.rung}
                      </span>
                      <span className="truncate text-xs font-semibold text-ink">
                        {rung.label}
                      </span>
                      {alreadyAdded && (
                        <span className="shrink-0 rounded bg-surface-raised px-1.5 py-0.5 font-mono text-xs text-ink-dim">
                          Added
                        </span>
                      )}
                    </div>
                    <div className="font-mono text-xs text-gtg tabular-nums">
                      {prilepin.sets} × {prilepin.perSetTarget}
                      {rung.isIsometric ? 's' : ' reps'} · {prilepin.restCue}
                    </div>
                  </div>
                  <Plus className="h-4 w-4 shrink-0 text-gtg" strokeWidth={2.2} />
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* Habit Cards */}
      {items.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border-dim bg-surface/50 p-6 text-center">
          <p className="text-sm font-semibold text-ink-muted">No GtG skills active.</p>
          <p className="mt-1 text-xs text-ink-dim">
            Tap &ldquo;Add GtG Skill&rdquo; above to build your sub-max daily board.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {items.map((item, idx) => {
            const evalData = evaluations[item.skillId];
            const effective = getEffectiveGtgTarget(
              item,
              isDeload,
              todaySlotType,
              overrideFull
            );
            const renderBubbleCount = effective.effectiveSets;
            const doneCount = logs.filter((entry) => entry.itemId === item.id).length;
            const barDenom = Math.max(1, renderBubbleCount);
            const pct = Math.min(100, Math.round((doneCount / barDenom) * 100));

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

            const isOneRmDynamic = !item.isIsometric && rawMax === 1;
            const recommendedText =
              item.exerciseId === 'hs_kickup_drill'
                ? `${item.targetReps ?? 3} kick-ups (~${item.targetHoldSec ?? 5}s catch)`
                : isOneRmDynamic
                  ? '1 crisp single · sub-max neural groove · stop if any grind'
                  : prilepin
                    ? `${prilepin.perSetTarget}${item.isIsometric ? 's hold' : ' rep(s)'} · ${Math.round(prilepin.targetPct * 100)}% of ${rawMax}${item.isIsometric ? 's' : ''}`
                    : item.isIsometric
                      ? `${item.targetHoldSec ?? 6}s sub-max hold`
                      : `${item.targetReps ?? 1} crisp rep${(item.targetReps ?? 1) === 1 ? '' : 's'}`;

            return (
              <article
                key={item.id}
                className={`rounded-xl border border-l-[3px] border-l-gtg p-3.5 transition ${
                  item.enabled
                    ? 'border-border-dim bg-surface'
                    : 'border-border-dim/60 bg-surface/40 opacity-65'
                }`}
              >
                <button
                  type="button"
                  onClick={() => onOpenExercise(item.exerciseId)}
                  className="block w-full text-left transition active:opacity-80"
                >
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="rounded border border-gtg/40 bg-gtg/12 px-1.5 py-0.5 font-mono text-xs font-bold uppercase text-gtg">
                      {SKILL_LADDERS[item.skillId]?.shortName ?? item.skillId}
                    </span>
                    <span
                      className={`rounded border px-1.5 py-0.5 font-mono text-xs font-medium ${
                        overrideFull && isTaperedDay
                          ? 'border-gtg/45 bg-gtg/12 text-gtg'
                          : effective.mode === 'deload'
                            ? 'border-deload/45 bg-deload/12 text-deload'
                            : effective.mode === 'match_optional'
                              ? 'border-football/45 bg-football/12 text-football'
                              : 'border-border-dim bg-canvas/85 text-ink-muted'
                      }`}
                    >
                      {overrideFull && isTaperedDay
                        ? 'Full Override'
                        : effective.mode === 'deload'
                          ? 'Deload ~50%'
                          : effective.mode === 'match_optional'
                            ? 'Light Feeler'
                            : item.spacingHint}
                    </span>
                  </div>
                  <h2 className="mt-1.5 text-[15px] font-bold leading-snug text-ink">
                    {item.label}
                  </h2>
                  <p className="mt-0.5 font-mono text-xs font-semibold text-gtg tabular-nums">
                    {recommendedText}
                  </p>
                  {item.cue && (
                    <p className="mt-1 text-xs leading-snug text-ink-muted">
                      {item.cue}
                    </p>
                  )}
                </button>

                {/* 1-tap regress option for 1RM dynamic skills (e.g. strict MU single) */}
                {isOneRmDynamic && item.skillId === 'muscle_up' && (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        tickHaptic(12);
                        onRegressItem(
                          item.id,
                          'mu_banded',
                          'Banded Bar Muscle-Up',
                          2
                        );
                      }}
                      className="flex min-h-[44px] items-center gap-1.5 rounded-xl border border-sa/40 bg-sa/10 px-3 text-xs font-semibold text-sa transition hover:bg-sa/16 active:scale-[0.97]"
                    >
                      <ArrowLeftRight className="h-3.5 w-3.5 shrink-0" strokeWidth={2} />
                      <span>Regress to Banded / High Pull</span>
                    </button>
                  </div>
                )}

                {/* Daily Progress Bar */}
                <div className="mt-3">
                  <div className="mb-1 flex items-center justify-between text-xs">
                    <span className="font-mono font-semibold text-ink-muted tabular-nums">
                      {doneCount} / {effective.effectiveSets}{' '}
                      {effective.mode === 'match_optional'
                        ? 'feeler sets'
                        : 'micro-sets'}
                    </span>
                    <span
                      className={`font-mono font-bold tabular-nums ${
                        pct === 100 ? 'text-done' : 'text-gtg'
                      }`}
                    >
                      {pct}%
                    </span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-raised">
                    <div
                      className={`h-full rounded-full transition-[width] duration-200 ${
                        pct === 100 ? 'bg-done' : 'bg-gtg'
                      }`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>

                {/* Individually toggleable 44x44px set bubbles */}
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  {Array.from({ length: Math.max(renderBubbleCount, doneCount) }).map(
                    (_, setIdx) => {
                      const filled = setIdx < doneCount;
                      return (
                        <button
                          key={setIdx}
                          type="button"
                          disabled={!item.enabled}
                          onClick={(e) => {
                            e.stopPropagation();
                            tickHaptic(12);
                            onToggleMicroSetAt(item, setIdx);
                          }}
                          aria-pressed={filled}
                          aria-label={`${item.label} micro-set ${setIdx + 1} ${filled ? 'completed, tap to remove' : 'tap to log'}`}
                          className={`flex h-11 w-11 items-center justify-center rounded-xl border font-mono text-sm font-bold tabular-nums transition active:scale-[0.94] disabled:opacity-50 ${
                            filled
                              ? 'border-done/60 bg-done/18 text-done hover:border-ba/50'
                              : 'border-gtg/40 bg-canvas/85 text-ink-muted hover:border-gtg hover:text-gtg'
                          }`}
                        >
                          {filled ? (
                            <Check className="h-4 w-4" strokeWidth={2.6} />
                          ) : (
                            setIdx + 1
                          )}
                        </button>
                      );
                    }
                  )}
                </div>

                {/* Reorder / Pause / Remove Controls (>= 44px) */}
                <div className="mt-3 flex items-center justify-between gap-1.5 border-t border-border-dim pt-2.5">
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => {
                        tickHaptic(12);
                        onMoveItem(item.id, 'up');
                      }}
                      aria-label={`Move ${item.label} up`}
                      className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-border-dim bg-canvas/75 text-ink-muted transition hover:text-ink active:scale-[0.95] disabled:opacity-35"
                    >
                      <ArrowUp className="h-4 w-4" strokeWidth={2} />
                    </button>
                    <button
                      type="button"
                      disabled={idx === items.length - 1}
                      onClick={() => {
                        tickHaptic(12);
                        onMoveItem(item.id, 'down');
                      }}
                      aria-label={`Move ${item.label} down`}
                      className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-border-dim bg-canvas/75 text-ink-muted transition hover:text-ink active:scale-[0.95] disabled:opacity-35"
                    >
                      <ArrowDown className="h-4 w-4" strokeWidth={2} />
                    </button>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        tickHaptic(12);
                        onToggleItemEnabled(item.id);
                      }}
                      className={`flex min-h-[44px] items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold transition active:scale-[0.96] ${
                        item.enabled
                          ? 'border-border-dim bg-canvas/75 text-ink-muted hover:text-ink'
                          : 'border-gtg/45 bg-gtg/12 text-gtg'
                      }`}
                    >
                      {item.enabled ? (
                        <>
                          <EyeOff className="h-3.5 w-3.5" strokeWidth={2} />
                          <span>Pause</span>
                        </>
                      ) : (
                        <>
                          <Eye className="h-3.5 w-3.5" strokeWidth={2} />
                          <span>Resume</span>
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        tickHaptic(12);
                        onRemoveItem(item.id);
                      }}
                      aria-label={`Remove ${item.label}`}
                      className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-border-dim bg-canvas/75 text-ink-dim transition hover:border-ba/50 hover:text-ba active:scale-[0.95]"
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
