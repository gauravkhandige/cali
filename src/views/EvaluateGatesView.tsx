import { Check, CheckCircle2, Eye, Gauge, ShieldCheck, Target } from 'lucide-react';
import { SKILL_LADDERS, SKILL_LADDER_ORDER, getLadderRung } from '../data/skillLadders';
import { calculatePrilepin, evaluateReadiness, isGateMet } from '../engine/prilepin';
import type {
  AthleteBenchmarks,
  AthleteProfile,
  PhasePlan,
  SkillEvaluation,
  SkillId,
} from '../types/training';

export interface EvaluateGatesViewProps {
  profile: AthleteProfile;
  activePhase: PhasePlan;
  gateChecks: Record<string, boolean>;
  onUpdateBenchmarks: (patch: Partial<AthleteBenchmarks>) => void;
  onUpdateEvaluation: (skillId: SkillId, patch: Partial<SkillEvaluation>) => void;
  onToggleGateCheck: (gateId: string) => void;
  onOpenExercise: (exerciseId: string) => void;
}

function parseOptionalNumber(raw: string): number | undefined {
  if (raw.trim() === '') return undefined;
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : undefined;
}

interface NumberFieldProps {
  id: string;
  label: string;
  unit?: string;
  value?: number;
  step?: number;
  onChange: (val: number | undefined) => void;
}

function NumberField({ id, label, unit, value, step = 1, onChange }: NumberFieldProps) {
  return (
    <label htmlFor={id} className="flex flex-col gap-1">
      <span className="flex items-center justify-between gap-1 text-[10.5px] font-semibold text-ink-muted">
        <span className="truncate">{label}</span>
        {unit && <span className="font-mono text-[9.5px] text-ink-dim">{unit}</span>}
      </span>
      <input
        id={id}
        type="number"
        inputMode="decimal"
        min={0}
        step={step}
        value={value ?? ''}
        onChange={(e) => onChange(parseOptionalNumber(e.target.value))}
        className="min-h-[44px] w-full rounded-xl border border-border-dim bg-canvas px-3 font-mono text-[14px] font-semibold text-ink tabular-nums outline-none transition focus:border-ba"
      />
    </label>
  );
}

interface ToggleRowProps {
  label: string;
  checked: boolean;
  onToggle: () => void;
}

function ToggleRow({ label, checked, onToggle }: ToggleRowProps) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-pressed={checked}
      className={`flex min-h-[46px] w-full items-center justify-between gap-2 rounded-xl border px-3 text-left transition active:scale-[0.98] ${
        checked
          ? 'border-done/45 bg-done/10 text-ink'
          : 'border-border-dim bg-canvas/70 text-ink-muted'
      }`}
    >
      <span className="text-[12.5px] font-semibold leading-snug">{label}</span>
      <span
        className={`rounded-full border px-2 py-0.5 font-mono text-[10px] font-bold uppercase ${
          checked
            ? 'border-done/50 bg-done/18 text-done'
            : 'border-border-dim bg-surface-raised text-ink-dim'
        }`}
      >
        {checked ? 'Yes' : 'No'}
      </span>
    </button>
  );
}

export function EvaluateGatesView({
  profile,
  activePhase,
  gateChecks,
  onUpdateBenchmarks,
  onUpdateEvaluation,
  onToggleGateCheck,
  onOpenExercise,
}: EvaluateGatesViewProps) {
  const b = profile.benchmarks;

  return (
    <div className="space-y-3.5 pb-24">
      {/* Header */}
      <section className="rounded-2xl border border-ba/35 bg-surface p-3.5">
        <div className="flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase tracking-wider text-ba">
          <Target className="h-3.5 w-3.5" strokeWidth={2.2} />
          <span>Numeric Testing & Calibration</span>
        </div>
        <h1 className="mt-1.5 text-[17px] font-bold tracking-tight text-ink">
          Evaluate & Graduation Gates
        </h1>
        <p className="mt-0.5 text-[12px] leading-snug text-ink-muted">
          Updating rungs, holds, or reps immediately recalibrates Prilepin dosing across all 24
          weeks.
        </p>
      </section>

      {/* Core Strength Benchmarks */}
      <section className="rounded-2xl border border-border-dim bg-surface p-3.5">
        <div className="mb-3 flex items-center gap-2">
          <Gauge className="h-4 w-4 text-ba" strokeWidth={2} />
          <h2 className="text-[14px] font-bold text-ink">Core Strength Benchmarks</h2>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <NumberField
            id="bm-pullups"
            label="Pull-Ups"
            unit="reps"
            value={b.maxPullUps}
            onChange={(val) => onUpdateBenchmarks({ maxPullUps: val })}
          />
          <NumberField
            id="bm-pushups"
            label="Push-Ups"
            unit="reps"
            value={b.maxPushUps}
            onChange={(val) => onUpdateBenchmarks({ maxPushUps: val })}
          />
          <NumberField
            id="bm-dips"
            label="Dips"
            unit="reps"
            value={b.maxDips}
            onChange={(val) => onUpdateBenchmarks({ maxDips: val })}
          />
          <NumberField
            id="bm-w-pullup-kg"
            label="Weighted Pull-Up"
            unit="kg"
            value={b.weightedPullUpKg}
            step={2.5}
            onChange={(val) => onUpdateBenchmarks({ weightedPullUpKg: val })}
          />
          <NumberField
            id="bm-w-pullup-reps"
            label="Weighted Pull Reps"
            unit="reps"
            value={b.weightedPullUpReps}
            onChange={(val) => onUpdateBenchmarks({ weightedPullUpReps: val })}
          />
          <NumberField
            id="bm-w-decline-kg"
            label="Weighted Dec. Push"
            unit="kg"
            value={b.weightedDeclinePushUpKg}
            step={2.5}
            onChange={(val) => onUpdateBenchmarks({ weightedDeclinePushUpKg: val })}
          />
          <NumberField
            id="bm-w-dip-kg"
            label="Weighted Dip"
            unit="kg"
            value={b.weightedDipKg}
            step={2.5}
            onChange={(val) => onUpdateBenchmarks({ weightedDipKg: val })}
          />
          <NumberField
            id="bm-w-dip-reps"
            label="Weighted Dip Reps"
            unit="reps"
            value={b.weightedDipReps}
            onChange={(val) => onUpdateBenchmarks({ weightedDipReps: val })}
          />
          <NumberField
            id="bm-hs-catch"
            label="HS Catch Rate"
            unit="%"
            value={b.hsCatchRatePct}
            onChange={(val) =>
              onUpdateBenchmarks({
                hsCatchRatePct: val === undefined ? undefined : Math.min(100, val),
              })
            }
          />
          <NumberField
            id="bm-free-hs"
            label="Freestanding HS"
            unit="sec"
            value={b.freestandingHandstandSec}
            onChange={(val) => onUpdateBenchmarks({ freestandingHandstandSec: val })}
          />
          <NumberField
            id="bm-wall-hs"
            label="Wall HS"
            unit="sec"
            value={b.wallHandstandSec}
            onChange={(val) => onUpdateBenchmarks({ wallHandstandSec: val })}
          />
        </div>

        <div className="mt-3 space-y-2 border-t border-border-dim pt-3">
          <ToggleRow
            label="Can Perform Unassisted Straddle Press"
            checked={Boolean(b.canStraddlePressLift)}
            onToggle={() =>
              onUpdateBenchmarks({ canStraddlePressLift: !b.canStraddlePressLift })
            }
          />
          <ToggleRow
            label="Hip Flexor Tight"
            checked={Boolean(b.hipFlexorTight)}
            onToggle={() => onUpdateBenchmarks({ hipFlexorTight: !b.hipFlexorTight })}
          />
          <ToggleRow
            label="Hamstrings Flexible"
            checked={Boolean(b.hamstringsFlexible)}
            onToggle={() => onUpdateBenchmarks({ hamstringsFlexible: !b.hamstringsFlexible })}
          />
        </div>
      </section>

      {/* 7 Skill Ladder Evaluators */}
      <section className="space-y-2.5">
        <h2 className="px-0.5 font-mono text-[11px] font-bold uppercase tracking-wider text-ink-muted">
          7 Skill Ladder Evaluators
        </h2>

        {SKILL_LADDER_ORDER.map((skillId) => {
          const ladder = SKILL_LADDERS[skillId];
          const evalData = profile.evaluations[skillId];
          const currentRung = evalData?.currentRung ?? 0;
          const rungInfo = getLadderRung(skillId, currentRung) ?? ladder.rungs[0];
          const isIso = rungInfo.isIsometric;
          const measuredValue = isIso ? evalData?.maxHoldSec ?? 0 : evalData?.maxReps ?? 0;

          const prilepin = calculatePrilepin(measuredValue, isIso, 'strength');
          const prilepinGtg = calculatePrilepin(measuredValue, isIso, 'grease_the_groove');
          const readiness = evaluateReadiness(
            skillId,
            currentRung,
            evalData?.maxHoldSec,
            evalData?.maxReps
          );

          const accentText =
            ladder.domain === 'sa'
              ? 'text-sa'
              : ladder.domain === 'ba'
                ? 'text-ba'
                : 'text-gtg';
          const accentBadge =
            ladder.domain === 'sa'
              ? 'border-sa/40 bg-sa/12 text-sa'
              : ladder.domain === 'ba'
                ? 'border-ba/40 bg-ba/12 text-ba'
                : 'border-gtg/40 bg-gtg/12 text-gtg';

          return (
            <article
              key={skillId}
              className="rounded-2xl border border-border-dim bg-surface p-3.5"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <h3 className="text-[14.5px] font-bold text-ink">{ladder.name}</h3>
                    <span
                      className={`rounded border px-1.5 py-0.5 font-mono text-[9.5px] font-bold uppercase ${accentBadge}`}
                    >
                      {ladder.domain}
                    </span>
                    {readiness.readyToGraduate && (
                      <span className="rounded border border-done/50 bg-done/15 px-1.5 py-0.5 font-mono text-[9.5px] font-bold uppercase text-done">
                        Ready
                      </span>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onOpenExercise(rungInfo.exerciseId)}
                  aria-label={`Preview ${rungInfo.label} diagram`}
                  className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl border border-border-dim bg-canvas/80 text-ink-muted transition hover:text-ink active:scale-[0.95]"
                >
                  <Eye className="h-4 w-4" strokeWidth={2} />
                </button>
              </div>

              <div className="mt-2.5 grid grid-cols-1 gap-2.5 sm:grid-cols-[1fr_112px]">
                <label className="flex flex-col gap-1">
                  <span className="text-[10.5px] font-semibold text-ink-muted">
                    Current Rung (0–7)
                  </span>
                  <select
                    value={currentRung}
                    onChange={(e) =>
                      onUpdateEvaluation(skillId, {
                        currentRung: Number(e.target.value),
                      })
                    }
                    className="min-h-[44px] w-full rounded-xl border border-border-dim bg-canvas px-2.5 text-[12.5px] font-semibold text-ink outline-none focus:border-sa"
                  >
                    {ladder.rungs.map((r) => (
                      <option key={r.rung} value={r.rung}>
                        R{r.rung} — {r.label}
                      </option>
                    ))}
                  </select>
                </label>

                <NumberField
                  id={`eval-${skillId}-max`}
                  label={isIso ? 'Max Hold' : 'Max Reps'}
                  unit={isIso ? 'sec' : 'reps'}
                  value={isIso ? evalData?.maxHoldSec : evalData?.maxReps}
                  onChange={(val) =>
                    onUpdateEvaluation(
                      skillId,
                      isIso ? { maxHoldSec: val } : { maxReps: val }
                    )
                  }
                />
              </div>

              {/* Readiness Progress */}
              <div className="mt-3">
                <div className="mb-1 flex items-center justify-between gap-2 text-[11px]">
                  <span className="truncate text-ink-muted">{readiness.nextTargetLabel}</span>
                  <span
                    className={`shrink-0 font-mono font-bold tabular-nums ${
                      readiness.readyToGraduate ? 'text-done' : accentText
                    }`}
                  >
                    {readiness.progressPct}%
                  </span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-raised">
                  <div
                    className={`h-full rounded-full transition-[width] duration-200 ${
                      readiness.readyToGraduate
                        ? 'bg-done'
                        : ladder.domain === 'sa'
                          ? 'bg-sa'
                          : ladder.domain === 'ba'
                            ? 'bg-ba'
                            : 'bg-gtg'
                    }`}
                    style={{ width: `${readiness.progressPct}%` }}
                  />
                </div>
              </div>

              {/* Live Prilepin Summary */}
              <div className="mt-2.5 grid grid-cols-2 gap-1.5 rounded-xl border border-border-dim bg-canvas/70 p-2.5">
                <div className="min-w-0">
                  <div className="font-mono text-[9.5px] uppercase tracking-wider text-ink-dim">
                    Strength (Prilepin)
                  </div>
                  <div className="mt-0.5 truncate font-mono text-[12px] font-bold text-ink tabular-nums">
                    {prilepin.label}
                  </div>
                  <div className="font-mono text-[10px] text-ink-dim tabular-nums">
                    Vol {prilepin.totalVolume}
                    {isIso ? 's' : 'r'} · {Math.round(prilepin.targetPct * 100)}%
                  </div>
                </div>
                <div className="min-w-0 border-l border-border-dim pl-2.5">
                  <div className="font-mono text-[9.5px] uppercase tracking-wider text-gtg">
                    GtG Sub-Max
                  </div>
                  <div className="mt-0.5 truncate font-mono text-[12px] font-bold text-gtg tabular-nums">
                    {prilepinGtg.sets} × {prilepinGtg.perSetTarget}
                    {isIso ? 's' : ''}
                  </div>
                  <div className="font-mono text-[10px] text-ink-dim tabular-nums">
                    ~{Math.round(prilepinGtg.targetPct * 100)}% · RPE ≤ 6
                  </div>
                </div>
              </div>
            </article>
          );
        })}
      </section>

      {/* Active Phase Graduation Gates */}
      <section className="rounded-2xl border border-border-dim bg-surface p-3.5">
        <div className="mb-2.5 flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <ShieldCheck className="h-4 w-4 shrink-0 text-done" strokeWidth={2} />
            <h2 className="truncate text-[14px] font-bold text-ink">
              Phase {activePhase.phaseNumber} Graduation Gates
            </h2>
          </div>
          <span className="shrink-0 font-mono text-[10px] text-ink-dim tabular-nums">
            W{activePhase.weekStart}–W{activePhase.weekEnd}
          </span>
        </div>

        <div className="space-y-2">
          {activePhase.graduationGates.map((gate) => {
            const autoMet = isGateMet(
              gate,
              profile.evaluations[gate.skillId],
              profile.benchmarks
            );
            const manualChecked = Boolean(gateChecks[gate.id]);
            const resolved = autoMet || manualChecked;

            return (
              <button
                key={gate.id}
                type="button"
                onClick={() => onToggleGateCheck(gate.id)}
                aria-pressed={manualChecked}
                className={`flex min-h-[52px] w-full items-start gap-3 rounded-xl border p-3 text-left transition active:scale-[0.98] ${
                  resolved
                    ? 'border-done/45 bg-done/10'
                    : 'border-border-dim bg-canvas/70 hover:border-ink-dim'
                }`}
              >
                <span
                  className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-lg border ${
                    resolved
                      ? 'border-done bg-done/25 text-done'
                      : 'border-border-dim bg-surface text-transparent'
                  }`}
                >
                  <Check className="h-3.5 w-3.5" strokeWidth={2.8} />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[12.5px] font-semibold leading-snug text-ink">
                      {gate.criterion}
                    </span>
                    {autoMet && (
                      <span className="inline-flex items-center gap-0.5 rounded border border-done/50 bg-done/15 px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase text-done">
                        <CheckCircle2 className="h-2.5 w-2.5" strokeWidth={2.4} />
                        Auto-Met
                      </span>
                    )}
                  </div>
                  <div className="mt-0.5 font-mono text-[10px] text-ink-dim tabular-nums">
                    R{gate.fromRung} → R{gate.toRung}
                    {manualChecked && !autoMet ? ' · Manually checked' : ''}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
}

export default EvaluateGatesView;
