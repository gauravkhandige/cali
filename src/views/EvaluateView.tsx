import { useMemo, useRef, useState, type ChangeEvent } from 'react';
import {
  AlertCircle,
  BookOpen,
  Calculator,
  CheckCircle2,
  Download,
  Eye,
  Gauge,
  HardDrive,
  RotateCcw,
  Smartphone,
  Target,
  Upload,
} from 'lucide-react';
import { ConsistencyHeatmap, SkillMasteryRadar } from '../components/AnalyticsCharts';
import { SKILL_LADDERS, SKILL_LADDER_ORDER, getLadderRung } from '../data/skillLadders';
import { computeConsistencyHeatmap, computeCurrentStreak } from '../engine/analytics';
import { calculatePrilepin, evaluateReadiness } from '../engine/prilepin';
import type {
  AthleteBenchmarks,
  BandLevel,
  CompiledProgram,
  PersistedState,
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
  state: PersistedState;
  todayDateKey: string;
  program: CompiledProgram;
  libraryCount: number;
  canInstall: boolean;
  onInstallApp: () => void;
  onOpenLibrary: () => void;
  onUpdateBenchmarks: (patch: Partial<AthleteBenchmarks>) => void;
  onUpdateEvaluation: (skillId: SkillId, patch: Partial<SkillEvaluation>) => void;
  onChangeBandLevel: (skillId: SkillId, level: BandLevel) => void;
  onOpenExercise: (exerciseId: string) => void;
  onExportJson: () => string;
  onImportJson: (rawJson: string) => ImportOutcome;
  onResetDefaults: () => void;
}

const BAND_PROGRESSABLE_SKILLS = new Set<SkillId>([
  'front_lever',
  'press_hs',
  'hspu',
  'muscle_up',
  'planche',
]);

const BAND_LEVEL_OPTIONS: Array<{ level: BandLevel; label: string }> = [
  { level: 'heavy', label: 'Heavy' },
  { level: 'medium', label: 'Med' },
  { level: 'light', label: 'Light' },
  { level: 'none', label: 'None' },
];

const RADAR_COLORS: Record<SkillId, string> = {
  hspu: '#F97316',
  press_hs: '#38BDF8',
  front_lever: '#38BDF8',
  planche: '#38BDF8',
  back_lever: '#A855F7',
  handstand: '#EAB308',
  muscle_up: '#F97316',
};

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
        className="min-h-[44px] w-full rounded-xl border border-border-dim bg-canvas px-3 font-mono text-[13.5px] font-semibold text-ink tabular-nums outline-none transition focus:border-ba"
      />
    </label>
  );
}

interface ToggleRowProps {
  label: string;
  checked: boolean;
  tone?: 'positive' | 'caution';
  onToggle: () => void;
}

function ToggleRow({ label, checked, tone = 'positive', onToggle }: ToggleRowProps) {
  const activeBorder =
    tone === 'caution'
      ? 'border-deload/50 bg-deload/10 text-ink'
      : 'border-done/45 bg-done/10 text-ink';
  const activePill =
    tone === 'caution'
      ? 'border-deload/55 bg-deload/18 text-deload'
      : 'border-done/50 bg-done/18 text-done';

  return (
    <button
      type="button"
      onClick={() => {
        tickHaptic(12);
        onToggle();
      }}
      aria-pressed={checked}
      className={`flex min-h-[46px] w-full items-center justify-between gap-2 rounded-xl border px-3 text-left transition active:scale-[0.98] ${
        checked ? activeBorder : 'border-border-dim bg-canvas/75 text-ink-muted'
      }`}
    >
      <span className="text-[12px] font-semibold leading-snug">{label}</span>
      <span
        className={`rounded-full border px-2 py-0.5 font-mono text-[10px] font-bold uppercase ${
          checked
            ? activePill
            : 'border-border-dim bg-surface-raised text-ink-dim'
        }`}
      >
        {checked ? 'Yes' : 'No'}
      </span>
    </button>
  );
}

export function EvaluateView({
  state,
  todayDateKey,
  program,
  libraryCount,
  canInstall,
  onInstallApp,
  onOpenLibrary,
  onUpdateBenchmarks,
  onUpdateEvaluation,
  onChangeBandLevel,
  onOpenExercise,
  onExportJson,
  onImportJson,
  onResetDefaults,
}: EvaluateViewProps) {
  const profile = state.profile;
  const lastExportedAt = state.lastExportedAt;
  const bandLevels = state.bandLevels ?? {};

  // Seed Prilepin calculator from primary/weakest isometric evaluation
  const initialIsoMax = useMemo(() => {
    const primaryEval = profile.evaluations[profile.primaryGoal];
    if (primaryEval?.maxHoldSec && primaryEval.maxHoldSec > 0) {
      return primaryEval.maxHoldSec;
    }
    const isoValues = SKILL_LADDER_ORDER.map((id) => profile.evaluations[id]?.maxHoldSec)
      .filter((v): v is number => typeof v === 'number' && v > 0);
    return isoValues.length > 0 ? Math.min(...isoValues) : 10;
  }, []);

  const [prilepinMaxSec, setPrilepinMaxSec] = useState<number>(initialIsoMax);
  const [focusedSkillId, setFocusedSkillId] = useState<SkillId>(profile.primaryGoal);
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(
    null
  );
  const [confirmReset, setConfirmReset] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const prilepinRef = useMemo(
    () => calculatePrilepin(prilepinMaxSec, true, 'strength'),
    [prilepinMaxSec]
  );

  const heatmapDays = useMemo(
    () => computeConsistencyHeatmap(state, todayDateKey, 12),
    [state, todayDateKey]
  );

  const streak = useMemo(
    () => computeCurrentStreak(state, todayDateKey),
    [state, todayDateKey]
  );

  const radarSkills = useMemo(
    () =>
      SKILL_LADDER_ORDER.map((skillId) => ({
        skillId,
        label: SKILL_LADDERS[skillId].shortName,
        rung: profile.evaluations[skillId]?.currentRung ?? 0,
        maxRung: 7,
        color: RADAR_COLORS[skillId],
      })),
    [profile.evaluations]
  );

  // Dynamic Phase 1 Calibration Preview covering ALL 7 skills (focused skill + key W1 anchors)
  const phase1Preview = useMemo(() => {
    const week1 = program.weeks[0];
    if (!week1) return [];
    const items: Array<{
      key: string;
      tag: string;
      name: string;
      setsReps: string;
      exerciseId: string;
      highlight: boolean;
    }> = [];
    const seen = new Set<string>();

    // Always include focused skill's calibrated rung first
    const focusedEval = profile.evaluations[focusedSkillId];
    const focusedRung = getLadderRung(focusedSkillId, focusedEval?.currentRung ?? 0);
    if (focusedRung) {
      const val = focusedRung.isIsometric
        ? focusedEval?.maxHoldSec ?? 0
        : focusedEval?.maxReps ?? 0;
      const p = calculatePrilepin(val, focusedRung.isIsometric, 'strength');
      items.push({
        key: `focus_${focusedSkillId}`,
        tag: SKILL_LADDERS[focusedSkillId].shortName,
        name: `R${focusedRung.rung} · ${focusedRung.label}`,
        setsReps: p.label,
        exerciseId: focusedRung.exerciseId,
        highlight: true,
      });
      seen.add(focusedRung.exerciseId);
    }

    // Add actual Week 1 SA-A, BA-A, SA-B, BA-B anchor prescriptions
    for (const day of Object.values(week1.days)) {
      if (
        day.slotType === 'sa_a' ||
        day.slotType === 'ba_a' ||
        day.slotType === 'sa_b' ||
        day.slotType === 'ba_b'
      ) {
        const slotTag = day.slotType.toUpperCase().replace('_', '-');
        const rx = day.prescriptions[0];
        if (rx && !seen.has(rx.exerciseId)) {
          seen.add(rx.exerciseId);
          items.push({
            key: `${slotTag}_${rx.id}`,
            tag: `${slotTag} ${rx.blockLabel}`,
            name: rx.name,
            setsReps: rx.setsReps,
            exerciseId: rx.exerciseId,
            highlight: rx.skillId === focusedSkillId,
          });
        }
      }
    }

    return items;
  }, [program, profile.evaluations, focusedSkillId]);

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
      {/* Header + Library Trigger */}
      <section className="rounded-2xl border border-ba/35 bg-surface p-3.5">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase tracking-wider text-ba">
              <Target className="h-3.5 w-3.5 shrink-0" strokeWidth={2.2} />
              <span>Ladders · Analytics · Backup</span>
            </div>
            <h1 className="mt-1.5 text-[17px] font-bold tracking-tight text-ink">
              Evaluate &amp; Calibration
            </h1>
          </div>
          <button
            type="button"
            onClick={() => {
              tickHaptic(12);
              onOpenLibrary();
            }}
            className="flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-xl border border-sa/40 bg-sa/10 px-2.5 text-[11px] font-bold text-sa transition hover:bg-sa/18 active:scale-[0.96]"
          >
            <BookOpen className="h-3.5 w-3.5 shrink-0" strokeWidth={2.2} />
            <span>Library ({libraryCount})</span>
          </button>
        </div>
        <p className="mt-1 text-[12px] leading-snug text-ink-muted">
          Adjust verified rungs, band levels, and benchmarks to recalibrate Phases 1–6.
        </p>
      </section>

      {/* 7-Skill Mastery Radar */}
      <section className="rounded-2xl border border-border-dim bg-surface p-3.5">
        <h2 className="mb-2 text-[14px] font-bold text-ink">7-Skill Mastery Radar</h2>
        <SkillMasteryRadar skills={radarSkills} />
      </section>

      {/* 12-Week Consistency Heatmap */}
      <section className="rounded-2xl border border-border-dim bg-surface p-3.5">
        <h2 className="mb-2 text-[14px] font-bold text-ink">12-Week Consistency</h2>
        <ConsistencyHeatmap days={heatmapDays} streak={streak} />
      </section>

      {/* Dynamic Phase 1 Calibration Preview (zero truncation) */}
      {phase1Preview.length > 0 && (
        <section className="rounded-2xl border border-sa/35 bg-surface p-3.5">
          <div className="mb-2 flex items-center justify-between gap-2">
            <h2 className="font-mono text-[10.5px] font-bold uppercase tracking-wider text-sa">
              Phase 1 · Calibrated Start
            </h2>
            <span className="font-mono text-[10px] text-ink-dim">
              Focus: {SKILL_LADDERS[focusedSkillId].shortName}
            </span>
          </div>
          <div className="space-y-1.5">
            {phase1Preview.map((item) => (
              <button
                key={item.key}
                type="button"
                onClick={() => onOpenExercise(item.exerciseId)}
                className={`flex min-h-[46px] w-full items-start justify-between gap-2 rounded-xl border px-3 py-2 text-left transition active:scale-[0.98] ${
                  item.highlight
                    ? 'border-sa/50 bg-sa/10'
                    : 'border-border-dim bg-canvas/80 hover:border-sa/40'
                }`}
              >
                <div className="min-w-0 flex-1">
                  <div className="font-mono text-[9.5px] font-bold uppercase text-sa">
                    {item.tag}
                  </div>
                  <div className="text-[12.5px] font-semibold leading-snug text-ink">
                    {item.name}
                  </div>
                </div>
                <span className="mt-0.5 shrink-0 font-mono text-[10.5px] font-bold text-ink-muted tabular-nums">
                  {item.setsReps}
                </span>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* 7 Skill Ladder Selectors + Band Levels */}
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
          const hasBand = BAND_PROGRESSABLE_SKILLS.has(skillId);
          const currentBand: BandLevel = bandLevels[skillId] ?? 'none';

          const prilepin = calculatePrilepin(measuredVal, isIso, 'strength');
          const readiness = evaluateReadiness(
            skillId,
            currentRung,
            evalData?.maxHoldSec,
            evalData?.maxReps,
            profile.benchmarks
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
              className={`rounded-2xl border bg-surface p-3.5 transition ${
                focusedSkillId === skillId ? 'border-sa/45' : 'border-border-dim'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setFocusedSkillId(skillId)}
                  className="flex min-h-[44px] min-w-0 flex-1 flex-wrap items-center gap-1.5 text-left"
                >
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
                </button>
                <button
                  type="button"
                  onClick={() => onOpenExercise(rungInfo.exerciseId)}
                  aria-label={`Preview ${rungInfo.label}`}
                  className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl border border-border-dim bg-canvas/85 text-ink-muted transition hover:text-ink active:scale-[0.95]"
                >
                  <Eye className="h-4 w-4" strokeWidth={2} />
                </button>
              </div>

              {/* Interactive Rung 0-7 Tap Pills (40px height, crisp on 360px) */}
              <div className="mt-2 grid grid-cols-8 gap-1">
                {ladder.rungs.map((r) => {
                  const selected = r.rung === currentRung;
                  return (
                    <button
                      key={r.rung}
                      type="button"
                      onClick={() => {
                        tickHaptic(12);
                        setFocusedSkillId(skillId);
                        onUpdateEvaluation(skillId, { currentRung: r.rung });
                      }}
                      aria-pressed={selected}
                      aria-label={`${ladder.shortName} rung ${r.rung}: ${r.label}`}
                      className={`flex h-10 items-center justify-center rounded-lg border font-mono text-[11.5px] font-bold tabular-nums transition active:scale-[0.94] ${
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

              <div className="mt-2 flex items-start justify-between gap-2 text-[11.5px]">
                <span className="font-semibold leading-snug text-ink">
                  R{rungInfo.rung} · {rungInfo.label}
                </span>
                <span
                  className={`shrink-0 font-mono text-[10.5px] font-bold tabular-nums ${
                    readiness.readyToGraduate ? 'text-done' : 'text-ink-muted'
                  }`}
                >
                  {readiness.progressPct}%
                </span>
              </div>

              <div className="mt-2 grid grid-cols-[120px_1fr] items-end gap-2.5">
                <NumberField
                  id={`eval-${skillId}-val`}
                  label={isIso ? 'Max Hold' : 'Max Reps'}
                  unit={isIso ? 'sec' : 'reps'}
                  value={isIso ? evalData?.maxHoldSec : evalData?.maxReps}
                  onChange={(val) => {
                    setFocusedSkillId(skillId);
                    onUpdateEvaluation(
                      skillId,
                      isIso ? { maxHoldSec: val } : { maxReps: val }
                    );
                  }}
                />
                <div className="min-h-[44px] rounded-xl border border-border-dim bg-canvas/75 px-2.5 py-1.5">
                  <div className="font-mono text-[9.5px] uppercase tracking-wider text-ink-dim">
                    Prilepin Strength
                  </div>
                  <div className="font-mono text-[11.5px] font-bold leading-snug text-ink tabular-nums">
                    {prilepin.label} · {prilepin.restCue}
                  </div>
                </div>
              </div>

              {/* Band Level Selector */}
              {hasBand && (
                <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-border-dim pt-2.5">
                  <span className="font-mono text-[10px] font-bold uppercase tracking-wider text-ink-dim">
                    Band Level
                  </span>
                  <div className="flex items-center gap-1">
                    {BAND_LEVEL_OPTIONS.map((opt) => {
                      const active = currentBand === opt.level;
                      return (
                        <button
                          key={opt.level}
                          type="button"
                          onClick={() => {
                            tickHaptic(12);
                            setFocusedSkillId(skillId);
                            onChangeBandLevel(skillId, opt.level);
                          }}
                          aria-pressed={active}
                          className={`min-h-[38px] rounded-lg border px-2 font-mono text-[10px] font-bold transition active:scale-[0.95] ${
                            active
                              ? 'border-gtg/60 bg-gtg/18 text-gtg'
                              : 'border-border-dim bg-canvas/75 text-ink-dim hover:text-ink'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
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
            tone="positive"
            onToggle={() =>
              onUpdateBenchmarks({ canStraddlePressLift: !b.canStraddlePressLift })
            }
          />
          <ToggleRow
            label="Hip Flexors Tight"
            checked={Boolean(b.hipFlexorTight)}
            tone="caution"
            onToggle={() => onUpdateBenchmarks({ hipFlexorTight: !b.hipFlexorTight })}
          />
          <ToggleRow
            label="Hamstrings Flexible"
            checked={Boolean(b.hamstringsFlexible)}
            tone="positive"
            onToggle={() => onUpdateBenchmarks({ hamstringsFlexible: !b.hamstringsFlexible })}
          />
        </div>
      </section>

      {/* Prilepin Isometric Reference Calculator (seeded from eval!) */}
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
            value={Math.min(45, Math.max(4, prilepinMaxSec))}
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
            className="min-h-[44px] w-16 rounded-lg border border-border-dim bg-canvas px-2 text-center font-mono text-[13px] font-bold text-ink tabular-nums outline-none focus:border-sa"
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
            <div className="mt-0.5 font-mono text-[11px] font-bold text-ink-muted">
              {prilepinRef.restCue}
            </div>
          </div>
        </div>
      </section>

      {/* Local Data Backup + Optional Android PWA Install */}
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

        {canInstall && (
          <button
            type="button"
            onClick={() => {
              tickHaptic(12);
              onInstallApp();
            }}
            className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-sa/50 bg-sa/14 px-3 text-[12.5px] font-bold text-sa transition hover:bg-sa/22 active:scale-[0.98]"
          >
            <Smartphone className="h-4 w-4 shrink-0" strokeWidth={2.2} />
            <span>Install Calisthenics OS App</span>
          </button>
        )}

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
