import { useMemo, useRef, useState, type ChangeEvent } from 'react';
import {
  AlertCircle,
  Calculator,
  CheckCircle2,
  Download,
  Eye,
  Gauge,
  HardDrive,
  RotateCcw,
  Target,
  Upload,
} from 'lucide-react';
import { SKILL_LADDERS, SKILL_LADDER_ORDER, getLadderRung } from '../data/skillLadders';
import { calculatePrilepin, evaluateReadiness } from '../engine/prilepin';
import type {
  AthleteBenchmarks,
  AthleteProfile,
  CompiledProgram,
  SkillEvaluation,
  SkillId,
} from '../types/training';
import { formatShortDate, getLocalDateKey } from '../utils/dateUtils';
import { tickHaptic } from '../utils/haptics';
import { downloadJsonFile } from '../utils/storage';

export interface ImportOutcome {
  ok: boolean;
  message?: string;
}

export interface EvaluateViewProps {
  program: CompiledProgram;
  profile: AthleteProfile;
  lastExportedAt?: string;
  onUpdateBenchmarks: (patch: Partial<AthleteBenchmarks>) => void;
  onUpdateEvaluation: (skillId: SkillId, patch: Partial<SkillEvaluation>) => void;
  onOpenExercise: (exerciseId: string) => void;
  onExportJson: () => string;
  onImportJson: (rawJson: string) => ImportOutcome;
  onResetDefaults: () => void;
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
        className="min-h-[42px] w-full rounded-xl border border-border-dim bg-canvas px-3 font-mono text-[13.5px] font-semibold text-ink tabular-nums outline-none transition focus:border-ba"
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
      onClick={() => {
        tickHaptic(12);
        onToggle();
      }}
      aria-pressed={checked}
      className={`flex min-h-[44px] w-full items-center justify-between gap-2 rounded-xl border px-3 text-left transition active:scale-[0.98] ${
        checked
          ? 'border-done/45 bg-done/10 text-ink'
          : 'border-border-dim bg-canvas/75 text-ink-muted'
      }`}
    >
      <span className="text-[12px] font-semibold leading-snug">{label}</span>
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

export function EvaluateView({
  program,
  profile,
  lastExportedAt,
  onUpdateBenchmarks,
  onUpdateEvaluation,
  onOpenExercise,
  onExportJson,
  onImportJson,
  onResetDefaults,
}: EvaluateViewProps) {
  const [prilepinMaxSec, setPrilepinMaxSec] = useState<number>(12);
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(
    null
  );
  const [confirmReset, setConfirmReset] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const prilepinRef = useMemo(
    () => calculatePrilepin(prilepinMaxSec, true, 'strength'),
    [prilepinMaxSec]
  );

  // Immediate preview of Phase 1 calibrated starting exercises
  const phase1Preview = useMemo(() => {
    const week1 = program.weeks[0];
    if (!week1) return [];
    const seen = new Set<string>();
    const items: Array<{ blockLabel: string; slotLabel: string; name: string; setsReps: string; exerciseId: string }> = [];
    for (const day of Object.values(week1.days)) {
      if (day.slotType === 'sa_a' || day.slotType === 'ba_a') {
        const slotLabel = day.slotType === 'sa_a' ? 'SA-A' : 'BA-A';
        for (const rx of day.prescriptions.slice(0, 2)) {
          const key = `${slotLabel}_${rx.exerciseId}`;
          if (!seen.has(key)) {
            seen.add(key);
            items.push({
              blockLabel: rx.blockLabel,
              slotLabel,
              name: rx.name,
              setsReps: rx.setsReps,
              exerciseId: rx.exerciseId,
            });
          }
        }
      }
    }
    return items;
  }, [program]);

  const b = profile.benchmarks;

  const handleExport = () => {
    try {
      tickHaptic(12);
      const json = onExportJson();
      const filename = `calisthenics-os-backup-${getLocalDateKey()}.json`;
      downloadJsonFile(filename, json);
      setFeedback({ kind: 'ok', text: `Downloaded ${filename}` });
    } catch {
      setFeedback({ kind: 'err', text: 'Failed to export backup JSON.' });
    }
  };

  const handleFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    try {
      const raw = await file.text();
      const result = onImportJson(raw);
      if (!result.ok) {
        setFeedback({ kind: 'err', text: result.message ?? 'Invalid backup file.' });
      } else {
        setFeedback({
          kind: 'ok',
          text: result.message ?? 'Backup restored and program recompiled.',
        });
      }
    } catch {
      setFeedback({
        kind: 'err',
        text: 'Could not read JSON file. Choose a valid Calisthenics OS backup.',
      });
    }
  };

  const handleReset = () => {
    tickHaptic(12);
    if (!confirmReset) {
      setConfirmReset(true);
      return;
    }
    onResetDefaults();
    setConfirmReset(false);
    setFeedback({ kind: 'ok', text: 'Reset to default baseline.' });
  };

  return (
    <div className="space-y-4">
      {/* Header */}
      <section className="rounded-2xl border border-ba/35 bg-surface p-3.5">
        <div className="flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase tracking-wider text-ba">
          <Target className="h-3.5 w-3.5" strokeWidth={2.2} />
          <span>Skill Ladders · Benchmarks · Backup</span>
        </div>
        <h1 className="mt-1.5 text-[17px] font-bold tracking-tight text-ink">
          Evaluate & Calibration
        </h1>
        <p className="mt-0.5 text-[12px] leading-snug text-ink-muted">
          Adjust verified rungs and benchmarks below to recalibrate Phase 1–6 prescriptions.
        </p>
      </section>

      {/* Immediate Phase 1 Calibration Preview */}
      {phase1Preview.length > 0 && (
        <section className="rounded-2xl border border-sa/35 bg-surface p-3.5">
          <div className="mb-2 flex items-center justify-between gap-2">
            <h2 className="font-mono text-[10.5px] font-bold uppercase tracking-wider text-sa">
              Phase 1 · Calibrated Start
            </h2>
            <span className="font-mono text-[10px] text-ink-dim">
              {program.phases[0]?.title.split('·')[1]?.trim() ?? 'Week 1'}
            </span>
          </div>
          <div className="grid grid-cols-1 gap-1.5">
            {phase1Preview.map((item) => (
              <button
                key={`${item.slotLabel}-${item.blockLabel}-${item.exerciseId}`}
                type="button"
                onClick={() => onOpenExercise(item.exerciseId)}
                className="flex min-h-[42px] items-center justify-between gap-2 rounded-xl border border-border-dim bg-canvas/80 px-3 py-1.5 text-left transition hover:border-sa/40 active:scale-[0.98]"
              >
                <div className="min-w-0">
                  <div className="truncate text-[12.5px] font-semibold text-ink">
                    <span className="mr-1.5 font-mono text-[10px] font-bold text-sa">
                      {item.slotLabel} {item.blockLabel}
                    </span>
                    {item.name}
                  </div>
                </div>
                <span className="shrink-0 font-mono text-[10.5px] font-bold text-ink-muted tabular-nums">
                  {item.setsReps}
                </span>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* 7 Skill Ladder Selectors */}
      <section className="space-y-2.5">
        <h2 className="px-0.5 font-mono text-[11px] font-bold uppercase tracking-wider text-ink-muted">
          7 Skill Ladders (Rung 0–7)
        </h2>

        {SKILL_LADDER_ORDER.map((skillId) => {
          const ladder = SKILL_LADDERS[skillId];
          const evalData = profile.evaluations[skillId];
          const currentRung = evalData?.currentRung ?? 0;
          const rungInfo = getLadderRung(skillId, currentRung) ?? ladder.rungs[0];
          const isIso = rungInfo.isIsometric;
          const measuredVal = isIso ? evalData?.maxHoldSec ?? 0 : evalData?.maxReps ?? 0;

          const prilepin = calculatePrilepin(measuredVal, isIso, 'strength');
          const readiness = evaluateReadiness(
            skillId,
            currentRung,
            evalData?.maxHoldSec,
            evalData?.maxReps
          );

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
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 flex-wrap items-center gap-1.5">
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
                <button
                  type="button"
                  onClick={() => onOpenExercise(rungInfo.exerciseId)}
                  aria-label={`Preview ${rungInfo.label}`}
                  className="flex min-h-[38px] min-w-[38px] shrink-0 items-center justify-center rounded-xl border border-border-dim bg-canvas/85 text-ink-muted transition hover:text-ink active:scale-[0.95]"
                >
                  <Eye className="h-4 w-4" strokeWidth={2} />
                </button>
              </div>

              {/* Interactive Rung 0-7 Tap Pills */}
              <div className="mt-2.5 grid grid-cols-8 gap-1">
                {ladder.rungs.map((r) => {
                  const selected = r.rung === currentRung;
                  return (
                    <button
                      key={r.rung}
                      type="button"
                      onClick={() => {
                        tickHaptic(12);
                        onUpdateEvaluation(skillId, { currentRung: r.rung });
                      }}
                      aria-pressed={selected}
                      aria-label={`${ladder.shortName} rung ${r.rung}: ${r.label}`}
                      className={`flex h-9 items-center justify-center rounded-lg border font-mono text-[11px] font-bold tabular-nums transition active:scale-[0.94] ${
                        selected
                          ? ladder.domain === 'sa'
                            ? 'border-sa bg-sa/20 text-sa'
                            : ladder.domain === 'ba'
                              ? 'border-ba bg-ba/20 text-ba'
                              : 'border-gtg bg-gtg/20 text-gtg'
                          : 'border-border-dim bg-canvas/80 text-ink-dim hover:text-ink'
                      }`}
                    >
                      {r.rung}
                    </button>
                  );
                })}
              </div>

              <div className="mt-2 flex items-center justify-between gap-2 text-[11.5px]">
                <span className="truncate font-semibold text-ink">
                  R{rungInfo.rung} · {rungInfo.label}
                </span>
                <span className="shrink-0 font-mono text-[10.5px] font-bold text-ink-muted tabular-nums">
                  {readiness.progressPct}%
                </span>
              </div>

              <div className="mt-2 grid grid-cols-[120px_1fr] items-end gap-2.5">
                <NumberField
                  id={`eval-${skillId}-val`}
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
                <div className="rounded-xl border border-border-dim bg-canvas/75 px-2.5 py-2">
                  <div className="font-mono text-[9.5px] uppercase tracking-wider text-ink-dim">
                    Prilepin Strength
                  </div>
                  <div className="truncate font-mono text-[11.5px] font-bold text-ink tabular-nums">
                    {prilepin.label} · {prilepin.restCue}
                  </div>
                </div>
              </div>
            </article>
          );
        })}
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
            id="bm-w-dec-kg"
            label="Decline Push-Up"
            unit="kg"
            value={b.weightedDeclinePushUpKg}
            step={2.5}
            onChange={(val) => onUpdateBenchmarks({ weightedDeclinePushUpKg: val })}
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
        </div>

        <div className="mt-3 space-y-2 border-t border-border-dim pt-3">
          <ToggleRow
            label="Unassisted Straddle Press Lift"
            checked={Boolean(b.canStraddlePressLift)}
            onToggle={() =>
              onUpdateBenchmarks({ canStraddlePressLift: !b.canStraddlePressLift })
            }
          />
          <ToggleRow
            label="Hip Flexors Tight"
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

      {/* Prilepin Isometric Reference Calculator (Zero Timers) */}
      <section className="rounded-2xl border border-sa/30 bg-surface p-3.5">
        <div className="mb-2.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Calculator className="h-4 w-4 text-sa" strokeWidth={2} />
            <h2 className="text-[14px] font-bold text-ink">Prilepin Iso Reference</h2>
          </div>
          <span className="font-mono text-[11px] font-bold text-sa tabular-nums">
            Max {prilepinMaxSec}s
          </span>
        </div>

        <div className="flex items-center gap-3">
          <input
            type="range"
            min={4}
            max={45}
            step={1}
            value={prilepinMaxSec}
            aria-label="Max isometric hold seconds"
            onChange={(e) => setPrilepinMaxSec(Number(e.target.value))}
            className="h-2 flex-1 cursor-pointer accent-[#38BDF8]"
          />
          <input
            type="number"
            inputMode="numeric"
            min={1}
            max={90}
            value={prilepinMaxSec}
            aria-label="Max isometric hold seconds input"
            onChange={(e) => {
              const v = Number(e.target.value);
              if (Number.isFinite(v) && v >= 1 && v <= 90) setPrilepinMaxSec(Math.round(v));
            }}
            className="min-h-[38px] w-16 rounded-lg border border-border-dim bg-canvas px-2 text-center font-mono text-[13px] font-bold text-ink tabular-nums outline-none focus:border-sa"
          />
        </div>

        <div className="mt-3 grid grid-cols-3 gap-1.5 rounded-xl border border-border-dim bg-canvas/80 p-2.5 text-center">
          <div>
            <div className="font-mono text-[9.5px] uppercase text-ink-dim">Target Hold</div>
            <div className="mt-0.5 font-mono text-[14px] font-bold text-sa tabular-nums">
              {prilepinRef.perSetTarget}s
            </div>
            <div className="font-mono text-[9.5px] text-ink-dim tabular-nums">
              {Math.round(prilepinRef.targetPct * 100)}%
            </div>
          </div>
          <div className="border-x border-border-dim">
            <div className="font-mono text-[9.5px] uppercase text-ink-dim">Sets × Hold</div>
            <div className="mt-0.5 font-mono text-[14px] font-bold text-ink tabular-nums">
              {prilepinRef.sets} × {prilepinRef.perSetTarget}s
            </div>
            <div className="font-mono text-[9.5px] text-ink-dim tabular-nums">
              Vol {prilepinRef.totalVolume}s
            </div>
          </div>
          <div>
            <div className="font-mono text-[9.5px] uppercase text-ink-dim">Rest Cue</div>
            <div className="mt-0.5 font-mono text-[11.5px] font-bold text-ink-muted">
              {prilepinRef.restCue}
            </div>
          </div>
        </div>
      </section>

      {/* Data Backup Card */}
      <section className="space-y-2.5 rounded-2xl border border-border-dim bg-surface p-3.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <HardDrive className="h-4 w-4 text-done" strokeWidth={2} />
            <h2 className="text-[14px] font-bold text-ink">Local Data Backup</h2>
          </div>
          {lastExportedAt && (
            <span className="font-mono text-[10px] text-ink-dim">
              {(() => {
                const d = new Date(lastExportedAt);
                return Number.isNaN(d.getTime()) ? '' : `Saved ${formatShortDate(d)}`;
              })()}
            </span>
          )}
        </div>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={handleExport}
            className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-border-dim bg-surface-raised px-3 text-[12px] font-semibold text-ink transition hover:border-sa/50 active:scale-[0.98]"
          >
            <Download className="h-4 w-4 text-sa" strokeWidth={2} />
            <span>Export JSON</span>
          </button>

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-border-dim bg-surface-raised px-3 text-[12px] font-semibold text-ink transition hover:border-sa/50 active:scale-[0.98]"
          >
            <Upload className="h-4 w-4 text-ink-muted" strokeWidth={2} />
            <span>Import JSON</span>
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="application/json,.json"
            onChange={handleFileChange}
            className="hidden"
          />
        </div>

        {feedback && (
          <div
            role="status"
            className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-[12px] font-medium ${
              feedback.kind === 'ok'
                ? 'border-done/40 bg-done/10 text-done'
                : 'border-ba/45 bg-ba/10 text-ba'
            }`}
          >
            {feedback.kind === 'ok' ? (
              <CheckCircle2 className="h-4 w-4 shrink-0" strokeWidth={2} />
            ) : (
              <AlertCircle className="h-4 w-4 shrink-0" strokeWidth={2} />
            )}
            <span className="min-w-0 break-words">{feedback.text}</span>
          </div>
        )}

        <div className="flex items-center gap-2">
          {confirmReset ? (
            <>
              <button
                type="button"
                onClick={() => setConfirmReset(false)}
                className="flex min-h-[44px] items-center justify-center rounded-xl border border-border-dim bg-surface-raised px-4 text-[12px] font-semibold text-ink-muted active:scale-[0.98]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleReset}
                className="flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-ba px-4 text-[12px] font-bold text-canvas active:scale-[0.98]"
              >
                <RotateCcw className="h-4 w-4" strokeWidth={2.2} />
                <span>Tap again to reset</span>
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={handleReset}
              className="flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl border border-border-dim bg-canvas/75 px-4 text-[12px] font-semibold text-ink-muted transition hover:border-ba/50 hover:text-ba active:scale-[0.98]"
            >
              <RotateCcw className="h-3.5 w-3.5" strokeWidth={2} />
              <span>Reset to Defaults</span>
            </button>
          )}
        </div>
      </section>
    </div>
  );
}

export default EvaluateView;
