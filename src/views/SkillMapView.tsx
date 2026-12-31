import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import {
  AlertCircle,
  ArrowRight,
  BookOpen,
  Calculator,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Crosshair,
  Download,
  Gauge,
  HardDrive,
  Lock,
  Minus,
  Plus,
  RotateCcw,
  Smartphone,
  Upload,
} from 'lucide-react';
import { ConstellationSkillMap } from '../components/ConstellationSkillMap';
import { SKILL_LADDERS, SKILL_LADDER_ORDER } from '../data/skillLadders';
import {
  getSkillPrerequisites,
  type PriorityRecommendation,
} from '../engine/analytics';
import {
  BOTTLENECK_OPTIONS,
  getActiveBottleneck,
  getActiveMicroStep,
} from '../engine/bottleneckEngine';
import { calculatePrilepin, evaluateReadiness } from '../engine/prilepin';
import type {
  AthleteBenchmarks,
  BackupPreview,
  BandLevel,
  BottleneckId,
  CoachPlan,
  PersistedState,
  PrimaryGoalId,
  SkillEvaluation,
  SkillId,
} from '../types/training';
import { formatShortDate, getLocalDateKey } from '../utils/dateUtils';
import { tickHaptic } from '../utils/haptics';
import { formatPlainRest, formatPlainText } from '../utils/plainEnglish';
import { downloadJsonFile, inspectBackupJson } from '../utils/storage';

export interface ImportOutcome {
  ok: boolean;
  message?: string;
}

export interface SkillMapViewProps {
  state: PersistedState;
  initialFocusSkillId?: SkillId;
  libraryCount: number;
  canInstall: boolean;
  priorityRecommendation?: PriorityRecommendation | null;
  coachPlans?: Partial<Record<SkillId, CoachPlan>>;
  onStepUpSkill?: (skillId: SkillId) => void;
  onOpenGoals?: () => void;
  onInstallApp: () => void;
  onOpenLibrary: () => void;
  onSelectBottleneck: (skillId: PrimaryGoalId, bottleneckId: BottleneckId) => void;
  onAdvanceMicroStep: (skillId: SkillId, rung: number) => void;
  onStepDownMicroStep: (skillId: SkillId, rung: number) => void;
  onUpdateBenchmarks: (patch: Partial<AthleteBenchmarks>) => void;
  onUpdateEvaluation: (skillId: SkillId, patch: Partial<SkillEvaluation>) => void;
  onChangeBandLevel: (skillId: SkillId, level: BandLevel) => void;
  onGraduateSkill?: (skillId: SkillId, toRung: number) => void;
  onOpenExercise: (exerciseId: string) => void;
  onExportJson: () => string;
  onImportJson: (rawJson: string) => ImportOutcome;
  onResetDefaults: () => void;
}

const FLAGSHIP_SKILLS = new Set<SkillId>([
  'hspu',
  'press_hs',
  'front_lever',
  'planche',
  'muscle_up',
]);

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

const DOMAIN_LABELS: Record<'sa' | 'ba' | 'hybrid', string> = {
  sa: 'Straight-Arm',
  ba: 'Bent-Arm',
  hybrid: 'Mixed',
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
      <span className="flex items-center justify-between gap-1 text-xs font-semibold text-ink-muted">
        <span className="truncate">{label}</span>
        {unit && <span className="font-mono text-xs text-ink-dim">{unit}</span>}
      </span>
      <input
        id={id}
        type="number"
        inputMode="decimal"
        min={0}
        step={step}
        value={value ?? ''}
        onChange={(e) => onChange(parseOptionalNumber(e.target.value))}
        className="min-h-[44px] w-full rounded-xl border border-white/[0.10] bg-canvas px-3 font-mono text-sm font-semibold text-ink tabular-nums focus-visible:border-sa/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sa/60"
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
  const activeStyle =
    tone === 'caution'
      ? 'border-deload/50 bg-deload/12 text-deload'
      : 'border-done/45 bg-done/12 text-ink';
  const activeText = tone === 'caution' ? 'text-deload' : 'text-done';

  return (
    <button
      type="button"
      onClick={() => {
        tickHaptic(12);
        onToggle();
      }}
      aria-pressed={checked}
      className={`flex min-h-[46px] w-full items-center justify-between gap-2 rounded-xl border px-3 text-left transition active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sa/60 ${
        checked ? activeStyle : 'border-white/[0.10] bg-surface-raised text-ink-muted hover:text-ink'
      }`}
    >
      <span className="text-xs font-semibold leading-snug">{label}</span>
      <span
        className={`shrink-0 font-mono text-xs font-bold uppercase ${
          checked ? activeText : 'text-ink-dim'
        }`}
      >
        {checked ? 'YES' : 'NO'}
      </span>
    </button>
  );
}

export function SkillMapView({
  state,
  initialFocusSkillId,
  libraryCount,
  canInstall,
  priorityRecommendation,
  coachPlans,
  onStepUpSkill,
  onOpenGoals,
  onInstallApp,
  onOpenLibrary,
  onSelectBottleneck,
  onAdvanceMicroStep,
  onStepDownMicroStep,
  onUpdateBenchmarks,
  onUpdateEvaluation,
  onChangeBandLevel,
  onGraduateSkill,
  onOpenExercise,
  onExportJson,
  onImportJson,
  onResetDefaults,
}: SkillMapViewProps) {
  const profile = state.profile;
  const lastExportedAt = state.lastExportedAt;
  const bandLevels = state.bandLevels ?? {};

  const [focusedSkillId, setFocusedSkillId] = useState<SkillId>(
    initialFocusSkillId ?? profile.primaryGoal
  );

  const initialIsoMax = useMemo(() => {
    const startId = initialFocusSkillId ?? profile.primaryGoal;
    const startEval = profile.evaluations[startId];
    if (startEval?.maxHoldSec && startEval.maxHoldSec > 0) {
      return startEval.maxHoldSec;
    }
    const isoValues = SKILL_LADDER_ORDER.map((id) => profile.evaluations[id]?.maxHoldSec)
      .filter((v): v is number => typeof v === 'number' && v > 0);
    return isoValues.length > 0 ? Math.min(...isoValues) : 10;
  }, [initialFocusSkillId, profile.primaryGoal, profile.evaluations]);

  const [holdMaxSec, setHoldMaxSec] = useState<number>(initialIsoMax);
  const [plateauOpen, setPlateauOpen] = useState(false);
  const [calibratorOpen, setCalibratorOpen] = useState(false);
  const [benchmarksOpen, setBenchmarksOpen] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(
    null
  );
  const [pendingImport, setPendingImport] = useState<{
    raw: string;
    filename: string;
    preview: BackupPreview;
  } | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (initialFocusSkillId) {
      setFocusedSkillId(initialFocusSkillId);
    }
  }, [initialFocusSkillId]);

  const focusedMaxHold = profile.evaluations[focusedSkillId]?.maxHoldSec;
  useEffect(() => {
    if (typeof focusedMaxHold === 'number' && focusedMaxHold > 0) {
      setHoldMaxSec(focusedMaxHold);
    }
  }, [focusedSkillId, focusedMaxHold]);

  const holdCalc = useMemo(
    () => calculatePrilepin(holdMaxSec, true, 'strength'),
    [holdMaxSec]
  );

  const focusedLadder = SKILL_LADDERS[focusedSkillId];
  const totalRungs = focusedLadder.rungs.length;
  const focusedEval = profile.evaluations[focusedSkillId];
  const focusedRungNum = focusedEval?.currentRung ?? 0;
  const coachPlan = coachPlans?.[focusedSkillId];
  const focusedHasBand = BAND_PROGRESSABLE_SKILLS.has(focusedSkillId);
  const focusedBand: BandLevel = bandLevels[focusedSkillId] ?? 'none';
  const isFlagshipSkill = FLAGSHIP_SKILLS.has(focusedSkillId);
  const focusedPrimaryId = isFlagshipSkill ? (focusedSkillId as PrimaryGoalId) : null;
  const activeBottleneckId = focusedPrimaryId
    ? getActiveBottleneck(profile, focusedPrimaryId)
    : null;
  const bottleneckOptions = focusedPrimaryId
    ? BOTTLENECK_OPTIONS[focusedPrimaryId] ?? []
    : [];
  const activeBottleneckOpt = bottleneckOptions.find((o) => o.id === activeBottleneckId);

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
      const inspected = inspectBackupJson(raw);
      if (!inspected.ok) {
        setPendingImport(null);
        setFeedback({ kind: 'err', text: inspected.error });
        return;
      }
      setFeedback(null);
      setPendingImport({
        raw,
        filename: file.name,
        preview: inspected.preview,
      });
    } catch {
      setPendingImport(null);
      setFeedback({
        kind: 'err',
        text: 'Could not read JSON file. Choose a valid Calisthenics OS backup.',
      });
    }
  };

  const handleConfirmImport = () => {
    if (!pendingImport) return;
    tickHaptic(12);
    const result = onImportJson(pendingImport.raw);
    setPendingImport(null);
    if (!result.ok) {
      setFeedback({ kind: 'err', text: result.message ?? 'Invalid backup file.' });
    } else {
      setFeedback({
        kind: 'ok',
        text: result.message ?? 'Backup restored and plan updated.',
      });
    }
  };

  const handleCancelImport = () => {
    tickHaptic(12);
    setPendingImport(null);
  };

  const handleReset = () => {
    tickHaptic(12);
    if (!confirmReset) {
      setConfirmReset(true);
      return;
    }
    onResetDefaults();
    setConfirmReset(false);
    setPendingImport(null);
    setFeedback({ kind: 'ok', text: 'Reset to default profile.' });
  };

  return (
    <div className="space-y-4">
      {/* Minimal Header + Library Trigger */}
      <div className="flex items-center justify-between gap-2 px-0.5 pt-1">
        <div className="min-w-0 cursor-default select-none">
          <h1 className="text-base font-bold tracking-tight text-ink">
            Skills &amp; Bottlenecks
          </h1>
        </div>
        <button
          type="button"
          onClick={() => {
            tickHaptic(12);
            onOpenLibrary();
          }}
          className="flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-xl border border-white/[0.10] bg-surface-raised px-3 text-xs font-semibold text-ink-muted transition hover:text-ink active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sa/60"
        >
          <BookOpen className="h-3.5 w-3.5 shrink-0" strokeWidth={2} />
          <span>Library ({libraryCount})</span>
        </button>
      </div>

      {/* Unified Branching RPG / Constellation SVG Map */}
      <ConstellationSkillMap
        profile={profile}
        selectedSkillId={focusedSkillId}
        onSelectSkill={(skillId) => setFocusedSkillId(skillId)}
      />

      {/* Quiet hairline whisper link to Coach Priority in Goals */}
      {priorityRecommendation?.shouldSuggestChange && onOpenGoals && (
        <button
          type="button"
          onClick={() => {
            tickHaptic(12);
            onOpenGoals();
          }}
          className="flex min-h-[44px] w-full items-center justify-between gap-2 border-y border-white/[0.06] px-1 text-left text-xs text-ink-muted transition hover:text-ink active:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sa/60"
        >
          <span className="min-w-0 truncate">
            Coach suggests{' '}
            <span className="font-semibold text-ink">
              {SKILL_LADDERS[priorityRecommendation.recommendedPrimary]?.shortName ??
                priorityRecommendation.recommendedPrimary}
            </span>{' '}
            first · Review in Goals
          </span>
          <ChevronRight className="h-4 w-4 shrink-0 text-ink-dim" aria-hidden="true" />
        </button>
      )}

      {/* 1. Collapsible "I'm Stuck Here" Plateau Solver (collapsed by default) */}
      {focusedPrimaryId && bottleneckOptions.length > 0 && (
        <section className="matte-panel overflow-hidden rounded-2xl">
          <button
            type="button"
            onClick={() => {
              tickHaptic(12);
              setPlateauOpen((prev) => !prev);
            }}
            aria-expanded={plateauOpen}
            className="flex min-h-[48px] w-full items-center justify-between gap-2 px-3.5 py-2.5 text-left transition hover:bg-white/[0.02] active:bg-white/[0.04] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-sa/60"
          >
            <div className="flex min-w-0 items-center gap-2">
              <Crosshair className="h-4 w-4 shrink-0 text-ink-muted" strokeWidth={2} aria-hidden="true" />
              <div className="min-w-0">
                <h2 className="text-sm font-bold text-ink">
                  “I’m Stuck Here” · {focusedLadder.shortName}
                </h2>
                {activeBottleneckOpt && (
                  <p className="truncate text-xs text-ink-dim">
                    Active: {activeBottleneckOpt.shortLabel}
                  </p>
                )}
              </div>
            </div>
            {plateauOpen ? (
              <ChevronUp className="h-4 w-4 shrink-0 text-ink-muted" aria-hidden="true" />
            ) : (
              <ChevronDown className="h-4 w-4 shrink-0 text-ink-muted" aria-hidden="true" />
            )}
          </button>

          {plateauOpen && (
            <div className="space-y-3 border-t border-white/[0.06] px-3.5 pb-3.5 pt-3">
              <p className="cursor-default select-none text-xs leading-snug text-ink-muted">
                Pick what fails first so your program rewires Block B, Block C, and rest-period mobility automatically.
              </p>

              <div className="divide-y divide-white/[0.06]">
                {bottleneckOptions.map((opt) => {
                  const active = opt.id === activeBottleneckId;
                  return (
                    <div
                      key={opt.id}
                      className="space-y-2 py-3 first:pt-1 last:pb-0"
                    >
                      <div className="cursor-default select-none space-y-1">
                        <div className="flex flex-wrap items-baseline gap-x-1.5">
                          <span className="text-sm font-bold leading-snug text-ink">
                            {opt.label}
                          </span>
                          {active && (
                            <>
                              <span className="text-xs text-ink-dim" aria-hidden="true">·</span>
                              <span className="text-xs font-semibold text-sa">
                                Active Fix
                              </span>
                            </>
                          )}
                        </div>

                        <p className="text-xs leading-snug text-ink-muted">
                          {formatPlainText(opt.summary)}
                        </p>

                        <div className="space-y-0.5 pt-1 text-xs leading-snug text-ink-dim">
                          <p>
                            <span className="font-semibold text-ink-muted">Block B:</span>{' '}
                            {formatPlainText(opt.blockBFocus)}
                          </p>
                          <p>
                            <span className="font-semibold text-ink-muted">Block C:</span>{' '}
                            {formatPlainText(opt.blockCFocus)}
                          </p>
                          <p>
                            <span className="font-semibold text-ink-muted">Mobility:</span>{' '}
                            {formatPlainText(opt.mobilityFocus)}
                          </p>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          tickHaptic(12);
                          onSelectBottleneck(focusedPrimaryId, opt.id);
                        }}
                        aria-pressed={active}
                        className={`flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl border px-3 text-xs font-bold transition active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sa/60 ${
                          active
                            ? 'border-sa/50 bg-sa/12 text-sa'
                            : 'border-white/[0.10] bg-surface-raised text-ink hover:border-sa/40'
                        }`}
                      >
                        {active ? (
                          <>
                            <Check className="h-3.5 w-3.5 shrink-0" strokeWidth={2.8} />
                            <span>Applied to My Program</span>
                          </>
                        ) : (
                          <span>Apply Fix to My Program</span>
                        )}
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </section>
      )}

      {/* 2. Visual Vertical Skill Tree */}
      <section className="space-y-3">
        <div className="flex cursor-default select-none items-baseline justify-between gap-2 px-0.5">
          <div className="flex min-w-0 flex-wrap items-baseline gap-x-1.5">
            <h2 className="text-[15px] font-bold text-ink">{focusedLadder.name}</h2>
            <span className="text-xs text-ink-dim" aria-hidden="true">·</span>
            <span className="text-xs font-medium text-ink-muted">
              {DOMAIN_LABELS[focusedLadder.domain]}
            </span>
          </div>
          <span className="shrink-0 font-mono text-xs text-ink-dim tabular-nums">
            Step {focusedRungNum + 1} of {totalRungs}
          </span>
        </div>

        {coachPlan && (
          <div className="space-y-2 border-y border-white/[0.06] py-2.5">
            <div className="static-meta grid cursor-default select-none grid-cols-2 divide-x divide-white/[0.06]">
              <div className="min-w-0 pr-3">
                <div className="text-xs text-ink-dim">Hard (Verified)</div>
                <div className="mt-0.5 flex flex-wrap items-baseline gap-x-1.5 font-mono text-xs tabular-nums">
                  <span className="font-semibold text-ink">
                    Step {coachPlan.microStepIndex + 1}/{coachPlan.microStepTotal}
                  </span>
                  <span className="text-ink-dim">{coachPlan.hardScore}/100</span>
                </div>
              </div>
              <div className="min-w-0 pl-3">
                <div className="text-xs text-ink-dim">Soft (Live Feel)</div>
                <div className="mt-0.5 flex flex-wrap items-baseline gap-x-1.5 text-xs">
                  <span
                    className={`font-semibold ${
                      coachPlan.mode === 'ready_to_advance'
                        ? 'text-done'
                        : coachPlan.mode === 'bridge'
                          ? 'text-deload'
                          : 'text-ink'
                    }`}
                  >
                    {coachPlan.mode === 'bridge'
                      ? 'Bridging'
                      : coachPlan.mode === 'ready_to_advance'
                        ? 'Ready to Step Up'
                        : 'Dialed In'}
                  </span>
                  <span className="font-mono text-ink-dim tabular-nums">
                    {coachPlan.softScore}/100
                  </span>
                </div>
              </div>
            </div>

            <p className="static-meta cursor-default select-none text-xs leading-snug text-ink-muted">
              <span className="font-medium text-ink-dim">Best path:</span>{' '}
              {formatPlainText(coachPlan.bestPathSummary)}
            </p>

            {coachPlan.mode === 'ready_to_advance' && onStepUpSkill && (
              <button
                type="button"
                onClick={() => {
                  tickHaptic(12);
                  onStepUpSkill(focusedSkillId);
                }}
                className="flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl border border-done/45 bg-done/12 px-3 text-xs font-bold text-done transition hover:bg-done/20 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sa/60"
              >
                <span>Step Up Now</span>
                <ArrowRight className="h-3.5 w-3.5" strokeWidth={2.4} aria-hidden="true" />
              </button>
            )}
          </div>
        )}

        <ol className="relative space-y-2.5">
          {focusedLadder.rungs.map((rung, idx) => {
            const status: 'mastered' | 'active' | 'locked' =
              rung.rung < focusedRungNum
                ? 'mastered'
                : rung.rung === focusedRungNum
                  ? 'active'
                  : 'locked';
            const isLast = idx === focusedLadder.rungs.length - 1;
            const prereqs = getSkillPrerequisites(focusedSkillId, rung.rung, profile);
            const strengthPrereqs = prereqs.filter((p) => p.kind === 'strength');
            const mobilityPrereqs = prereqs.filter((p) => p.kind === 'mobility');

            const isIso = rung.isIsometric;
            const measuredVal = isIso
              ? focusedEval?.maxHoldSec ?? 0
              : focusedEval?.maxReps ?? 0;
            const holdTarget =
              status === 'active'
                ? calculatePrilepin(measuredVal, isIso, 'strength')
                : null;
            const readiness =
              status === 'active'
                ? evaluateReadiness(
                    focusedSkillId,
                    rung.rung,
                    focusedEval?.maxHoldSec,
                    focusedEval?.maxReps,
                    profile.benchmarks
                  )
                : null;
            const microStep =
              status === 'active'
                ? getActiveMicroStep(state, focusedSkillId, rung.rung)
                : null;

            return (
              <li key={rung.exerciseId} className="relative pl-9">
                {!isLast && (
                  <span
                    aria-hidden="true"
                    className={`absolute bottom-[-12px] left-[11px] top-8 w-[2px] ${
                      status === 'mastered'
                        ? 'bg-done/55'
                        : status === 'active'
                          ? 'bg-sa/55'
                          : 'bg-white/[0.08]'
                    }`}
                  />
                )}

                <span
                  aria-hidden="true"
                  className={`absolute left-0 top-3 flex h-6 w-6 items-center justify-center rounded-full border ${
                    status === 'mastered'
                      ? 'border-done bg-done/20 text-done'
                      : status === 'active'
                        ? 'border-sa bg-sa/18 text-sa ring-2 ring-sa/30'
                        : 'border-white/[0.10] bg-surface text-ink-dim'
                  }`}
                >
                  {status === 'mastered' ? (
                    <Check className="h-3.5 w-3.5" strokeWidth={2.8} />
                  ) : status === 'active' ? (
                    <span className="font-mono text-xs font-bold">{rung.rung + 1}</span>
                  ) : (
                    <Lock className="h-3 w-3" strokeWidth={2.2} />
                  )}
                </span>

                <div
                  className={`rounded-2xl p-3.5 transition ${
                    status === 'active'
                      ? 'active-focus-glow'
                      : status === 'mastered'
                        ? 'matte-panel border-done/30'
                        : 'border border-dashed border-white/[0.08] bg-transparent'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        tickHaptic(12);
                        onOpenExercise(rung.exerciseId);
                      }}
                      className="flex min-h-[44px] min-w-0 flex-1 items-start justify-between gap-2 rounded-lg text-left transition hover:opacity-90 active:opacity-75 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sa/60"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-baseline gap-x-1.5 text-xs">
                          <span
                            className={`font-mono font-semibold uppercase ${
                              status === 'mastered'
                                ? 'text-done'
                                : status === 'active'
                                  ? 'text-sa'
                                  : 'text-ink-dim'
                            }`}
                          >
                            {status === 'mastered'
                              ? 'Mastered'
                              : status === 'active'
                                ? 'Current Focus'
                                : 'Next Locked'}
                          </span>
                          {readiness?.readyToGraduate && (
                            <>
                              <span className="text-ink-dim" aria-hidden="true">·</span>
                              <span className="font-mono font-semibold uppercase text-done">
                                Ready
                              </span>
                            </>
                          )}
                        </div>
                        <div className="mt-0.5 text-sm font-bold leading-snug text-ink">
                          {rung.label}
                        </div>
                      </div>
                      <ChevronRight
                        className="mt-2 h-4 w-4 shrink-0 text-ink-dim"
                        aria-hidden="true"
                      />
                    </button>
                  </div>

                  {/* Unboxed Strength & Mobility Prerequisites (detail visible inline) */}
                  {(strengthPrereqs.length > 0 || mobilityPrereqs.length > 0) && (
                    <div className="mt-2 cursor-default select-none space-y-1 text-xs leading-snug">
                      {strengthPrereqs.map((chip) => (
                        <p key={`${rung.rung}-s-${chip.label}`} className="flex items-baseline gap-2">
                          <span
                            aria-hidden="true"
                            className={`h-1.5 w-1.5 shrink-0 translate-y-[-1px] rounded-full ${
                              chip.met ? 'bg-done' : 'bg-ink-dim'
                            }`}
                          />
                          <span className="min-w-0 text-ink-dim">
                            <span className="text-ink-muted">Strength:</span>{' '}
                            <span className={chip.met ? 'font-medium text-done' : 'font-medium text-ink'}>
                              {chip.label}
                            </span>
                            {chip.detail && (
                              <>
                                <span className="mx-1.5" aria-hidden="true">·</span>
                                <span>{chip.detail}</span>
                              </>
                            )}
                          </span>
                        </p>
                      ))}
                      {mobilityPrereqs.map((chip) => (
                        <p key={`${rung.rung}-m-${chip.label}`} className="flex items-baseline gap-2">
                          <span
                            aria-hidden="true"
                            className={`h-1.5 w-1.5 shrink-0 translate-y-[-1px] rounded-full ${
                              chip.met ? 'bg-done' : 'bg-ink-dim'
                            }`}
                          />
                          <span className="min-w-0 text-ink-dim">
                            <span className="text-ink-muted">Mobility:</span>{' '}
                            <span className={chip.met ? 'font-medium text-done' : 'font-medium text-ink'}>
                              {chip.label}
                            </span>
                            {chip.detail && (
                              <>
                                <span className="mx-1.5" aria-hidden="true">·</span>
                                <span>{chip.detail}</span>
                              </>
                            )}
                          </span>
                        </p>
                      ))}
                    </div>
                  )}

                  <p className="mt-2 cursor-default select-none text-xs leading-snug text-ink-muted">
                    To unlock next: {formatPlainText(rung.graduationTarget)}
                  </p>

                  {status !== 'active' && (
                    <div className="mt-2.5 flex justify-end">
                      <button
                        type="button"
                        onClick={() => {
                          tickHaptic(12);
                          onUpdateEvaluation(focusedSkillId, { currentRung: rung.rung });
                        }}
                        aria-label={`Set ${focusedLadder.shortName} current step to ${rung.rung + 1} of ${totalRungs}: ${rung.label}`}
                        className="inline-flex min-h-[44px] items-center justify-center rounded-xl border border-white/[0.10] bg-surface-raised px-3.5 text-xs font-semibold text-ink-muted transition hover:border-sa/40 hover:text-ink active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sa/60"
                      >
                        Set Current
                      </button>
                    </div>
                  )}

                  {/* Active Rung Micro-Step Stepper + Calibration */}
                  {status === 'active' && holdTarget && readiness && (
                    <div className="mt-3 space-y-3 border-t border-white/[0.06] pt-3">
                      {microStep && (
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="cursor-default select-none font-mono text-xs font-semibold uppercase tracking-wider text-sa">
                              Micro-Step {microStep.index + 1}/{microStep.total}
                            </span>
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={microStep.index <= 0}
                                onClick={() => {
                                  tickHaptic(12);
                                  onStepDownMicroStep(focusedSkillId, rung.rung);
                                }}
                                aria-label="Previous micro-step"
                                className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-white/[0.10] bg-surface-raised text-ink transition hover:border-sa/40 active:scale-[0.96] disabled:opacity-35 disabled:active:scale-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sa/60"
                              >
                                <Minus className="h-4 w-4" strokeWidth={2.4} />
                              </button>
                              <button
                                type="button"
                                disabled={microStep.index >= microStep.total - 1}
                                onClick={() => {
                                  tickHaptic(12);
                                  onAdvanceMicroStep(focusedSkillId, rung.rung);
                                }}
                                aria-label="Next micro-step"
                                className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-white/[0.10] bg-surface-raised text-ink transition hover:border-sa/40 active:scale-[0.96] disabled:opacity-35 disabled:active:scale-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sa/60"
                              >
                                <Plus className="h-4 w-4" strokeWidth={2.4} />
                              </button>
                            </div>
                          </div>
                          <p className="cursor-default select-none text-xs font-semibold leading-snug text-ink">
                            {formatPlainText(microStep.label)}
                          </p>
                        </div>
                      )}

                      <div className="space-y-2 border-t border-white/[0.06] pt-3">
                        <NumberField
                          id={`diag-${focusedSkillId}-val`}
                          label={isIso ? 'Your max clean hold today' : 'Your max clean reps today'}
                          unit={isIso ? 'sec' : 'reps'}
                          value={isIso ? focusedEval?.maxHoldSec : focusedEval?.maxReps}
                          onChange={(val) =>
                            onUpdateEvaluation(
                              focusedSkillId,
                              isIso ? { maxHoldSec: val } : { maxReps: val }
                            )
                          }
                        />
                        {/* Static unboxed training dose readout */}
                        <div className="cursor-default select-none space-y-0.5 pt-1 text-xs">
                          <div className="flex items-center justify-between gap-2 text-ink-dim">
                            <span>Suggested crisp training dose</span>
                            <span
                              className={`font-mono font-bold tabular-nums ${
                                readiness.readyToGraduate ? 'text-done' : 'text-ink-muted'
                              }`}
                            >
                              {readiness.progressPct}% to next
                            </span>
                          </div>
                          <div className="font-mono font-bold leading-snug text-ink tabular-nums">
                            {holdTarget.label} · {formatPlainRest(holdTarget.restCue)}
                          </div>
                        </div>
                      </div>

                      {focusedHasBand && (
                        <div className="space-y-1.5 border-t border-white/[0.06] pt-3">
                          <span className="block cursor-default select-none font-mono text-xs font-bold uppercase tracking-wider text-ink-dim">
                            Band Help
                          </span>
                          <div className="grid grid-cols-4 gap-1.5">
                            {BAND_LEVEL_OPTIONS.map((opt) => {
                              const active = focusedBand === opt.level;
                              return (
                                <button
                                  key={opt.level}
                                  type="button"
                                  onClick={() => {
                                    tickHaptic(12);
                                    onChangeBandLevel(focusedSkillId, opt.level);
                                  }}
                                  aria-pressed={active}
                                  className={`min-h-[44px] rounded-xl border px-1.5 font-mono text-xs font-bold transition active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sa/60 ${
                                    active
                                      ? 'border-sa/50 bg-sa/12 text-ink'
                                      : 'border-white/[0.10] bg-surface-raised text-ink-muted hover:text-ink'
                                  }`}
                                >
                                  {opt.label}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      {readiness.readyToGraduate &&
                        rung.rung < totalRungs - 1 &&
                        onGraduateSkill && (
                          <button
                            type="button"
                            onClick={() => {
                              tickHaptic(12);
                              onGraduateSkill(focusedSkillId, rung.rung + 1);
                            }}
                            className="flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl border border-done/45 bg-done/12 px-3 text-xs font-bold text-done transition hover:bg-done/20 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sa/60"
                          >
                            <span>
                              Level Up {focusedLadder.shortName} → Step {rung.rung + 2} of {totalRungs}
                            </span>
                            <ArrowRight className="h-3.5 w-3.5" strokeWidth={2.4} aria-hidden="true" />
                          </button>
                        )}
                    </div>
                  )}
                </div>
              </li>
            );
          })}
        </ol>
      </section>

      {/* 3. Collapsible Plain-English Hold & Strength Calibrator (collapsed by default) */}
      <section className="matte-panel overflow-hidden rounded-2xl">
        <button
          type="button"
          onClick={() => {
            tickHaptic(12);
            setCalibratorOpen((prev) => !prev);
          }}
          aria-expanded={calibratorOpen}
          className="flex min-h-[48px] w-full items-center justify-between gap-2 px-3.5 py-2.5 text-left transition hover:bg-white/[0.02] active:bg-white/[0.04] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-sa/60"
        >
          <div className="flex min-w-0 items-center gap-2">
            <Calculator className="h-4 w-4 shrink-0 text-ink-muted" strokeWidth={2} aria-hidden="true" />
            <span className="truncate text-sm font-bold text-ink">
              Hold &amp; Strength Calibrator
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <span className="font-mono text-xs font-semibold text-ink-muted tabular-nums">
              Max {holdMaxSec}s
            </span>
            {calibratorOpen ? (
              <ChevronUp className="h-4 w-4 text-ink-muted" aria-hidden="true" />
            ) : (
              <ChevronDown className="h-4 w-4 text-ink-muted" aria-hidden="true" />
            )}
          </div>
        </button>

        {calibratorOpen && (
          <div className="space-y-3 border-t border-white/[0.06] px-3.5 pb-3.5 pt-3">
            <p className="cursor-default select-none text-xs text-ink-muted">
              What is your max clean hold today? Use the sets below to build fast without stalling.
            </p>

            <div className="flex items-center gap-3">
              <input
                type="range"
                min={4}
                max={45}
                step={1}
                value={Math.min(45, Math.max(4, holdMaxSec))}
                aria-label="Max clean hold seconds"
                onChange={(e) => setHoldMaxSec(Number(e.target.value))}
                className="h-2 flex-1 cursor-pointer accent-[#38BDF8]"
              />
              <input
                type="number"
                inputMode="numeric"
                min={1}
                max={90}
                value={holdMaxSec}
                aria-label="Max clean hold seconds input"
                onChange={(e) => {
                  const v = Number(e.target.value);
                  if (Number.isFinite(v) && v >= 1 && v <= 90)
                    setHoldMaxSec(Math.round(v));
                }}
                className="min-h-[44px] w-16 rounded-xl border border-white/[0.10] bg-canvas px-2 text-center font-mono text-sm font-bold text-ink tabular-nums focus-visible:border-sa/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sa/60"
              />
            </div>

            {/* Unboxed hairline 3-col static readout */}
            <div className="grid cursor-default select-none grid-cols-3 divide-x divide-white/[0.06] border-t border-white/[0.06] pt-3 text-center">
              <div className="px-1">
                <div className="text-xs text-ink-dim">Crisp Hold</div>
                <div className="mt-0.5 font-mono text-sm font-bold text-sa tabular-nums">
                  {holdCalc.perSetTarget}s
                </div>
                <div className="text-xs text-ink-dim tabular-nums">
                  ~{Math.round(holdCalc.targetPct * 100)}% max
                </div>
              </div>
              <div className="px-1">
                <div className="text-xs text-ink-dim">Work Sets</div>
                <div className="mt-0.5 font-mono text-sm font-bold text-ink tabular-nums">
                  {holdCalc.sets} × {holdCalc.perSetTarget}s
                </div>
                <div className="text-xs text-ink-dim tabular-nums">
                  {holdCalc.totalVolume}s total
                </div>
              </div>
              <div className="px-1">
                <div className="text-xs text-ink-dim">Rest</div>
                <div className="mt-0.5 font-mono text-xs font-bold text-ink-muted">
                  {formatPlainRest(holdCalc.restCue)}
                </div>
              </div>
            </div>
          </div>
        )}
      </section>

      {/* 4. Collapsible Core Strength Benchmarks */}
      <section className="matte-panel overflow-hidden rounded-2xl">
        <button
          type="button"
          onClick={() => {
            tickHaptic(12);
            setBenchmarksOpen((prev) => !prev);
          }}
          aria-expanded={benchmarksOpen}
          className="flex min-h-[48px] w-full items-center justify-between gap-2 px-3.5 text-left transition hover:bg-white/[0.02] active:bg-white/[0.04] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-sa/60"
        >
          <div className="flex items-center gap-2">
            <Gauge className="h-4 w-4 text-ink-muted" strokeWidth={2} aria-hidden="true" />
            <span className="text-sm font-bold text-ink">Base Strength Numbers</span>
          </div>
          {benchmarksOpen ? (
            <ChevronUp className="h-4 w-4 shrink-0 text-ink-muted" aria-hidden="true" />
          ) : (
            <ChevronDown className="h-4 w-4 shrink-0 text-ink-muted" aria-hidden="true" />
          )}
        </button>

        {benchmarksOpen && (
          <div className="border-t border-white/[0.06] p-3.5">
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
                onChange={(val) =>
                  onUpdateBenchmarks({ freestandingHandstandSec: val })
                }
              />
            </div>

            <div className="mt-3 space-y-2 border-t border-white/[0.06] pt-3">
              <ToggleRow
                label="Unassisted Straddle Press Lift"
                checked={Boolean(b.canStraddlePressLift)}
                tone="positive"
                onToggle={() =>
                  onUpdateBenchmarks({
                    canStraddlePressLift: !b.canStraddlePressLift,
                  })
                }
              />
              <ToggleRow
                label="Hip Flexors Tight"
                checked={Boolean(b.hipFlexorTight)}
                tone="caution"
                onToggle={() =>
                  onUpdateBenchmarks({ hipFlexorTight: !b.hipFlexorTight })
                }
              />
              <ToggleRow
                label="Hamstrings Flexible"
                checked={Boolean(b.hamstringsFlexible)}
                tone="positive"
                onToggle={() =>
                  onUpdateBenchmarks({ hamstringsFlexible: !b.hamstringsFlexible })
                }
              />
            </div>
          </div>
        )}
      </section>

      {/* 5. Backup & Restore */}
      <section className="matte-panel space-y-2.5 rounded-2xl p-3.5">
        <div className="flex cursor-default select-none items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <HardDrive className="h-4 w-4 text-ink-muted" strokeWidth={2} aria-hidden="true" />
            <h2 className="text-sm font-bold text-ink">Backup &amp; Restore</h2>
          </div>
          {lastExportedAt && (
            <span className="font-mono text-xs text-ink-dim">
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
            className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-sa/45 bg-sa/12 px-3 text-xs font-bold text-sa transition hover:bg-sa/20 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sa/60"
          >
            <Smartphone className="h-4 w-4 shrink-0" strokeWidth={2.2} aria-hidden="true" />
            <span>Install Calisthenics OS App</span>
          </button>
        )}

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={handleExport}
            className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-white/[0.10] bg-surface-raised px-3 text-xs font-semibold text-ink transition hover:border-sa/40 active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sa/60"
          >
            <Download className="h-4 w-4 text-sa" strokeWidth={2} aria-hidden="true" />
            <span>Export JSON</span>
          </button>

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-white/[0.10] bg-surface-raised px-3 text-xs font-semibold text-ink transition hover:border-sa/40 active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sa/60"
          >
            <Upload className="h-4 w-4 text-ink-muted" strokeWidth={2} aria-hidden="true" />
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

        {pendingImport && (
          <div className="space-y-2.5 border-l-2 border-l-deload py-1 pl-3">
            <div className="cursor-default select-none space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-xs font-bold uppercase tracking-wider text-deload">
                  Restore Preview
                </span>
                <span className="truncate font-mono text-xs text-ink-dim">
                  {pendingImport.filename}
                </span>
              </div>
              <p className="font-mono text-xs font-semibold leading-snug text-ink tabular-nums">
                v{pendingImport.preview.schemaVersion} ·{' '}
                {pendingImport.preview.skillsEvaluated} skills ·{' '}
                {pendingImport.preview.workoutLogs} sessions ·{' '}
                {pendingImport.preview.gtgEntries} GtG
              </p>
              <p className="text-xs text-ink-muted">
                Review counts before replacing your saved setup.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleCancelImport}
                className="flex min-h-[44px] items-center justify-center rounded-xl border border-white/[0.10] bg-surface-raised px-4 text-xs font-semibold text-ink-muted transition hover:text-ink active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sa/60"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmImport}
                className="flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-deload px-4 text-xs font-bold text-canvas transition hover:opacity-95 active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sa/60"
              >
                <Check className="h-4 w-4" strokeWidth={2.5} aria-hidden="true" />
                <span>Confirm Restore</span>
              </button>
            </div>
          </div>
        )}

        {feedback && (
          <div
            role="status"
            className={`flex cursor-default select-none items-center gap-2 border-l-2 py-1 pl-3 text-xs font-medium ${
              feedback.kind === 'ok'
                ? 'border-l-done text-done'
                : 'border-l-ba text-ba'
            }`}
          >
            {feedback.kind === 'ok' ? (
              <CheckCircle2 className="h-4 w-4 shrink-0" strokeWidth={2} aria-hidden="true" />
            ) : (
              <AlertCircle className="h-4 w-4 shrink-0" strokeWidth={2} aria-hidden="true" />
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
                className="flex min-h-[44px] items-center justify-center rounded-xl border border-white/[0.10] bg-surface-raised px-4 text-xs font-semibold text-ink-muted active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sa/60"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleReset}
                className="flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-ba px-4 text-xs font-bold text-canvas active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sa/60"
              >
                <RotateCcw className="h-4 w-4" strokeWidth={2.2} aria-hidden="true" />
                <span>Tap again to reset</span>
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={handleReset}
              className="flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl border border-white/[0.10] bg-surface-raised px-4 text-xs font-semibold text-ink-muted transition hover:border-ba/45 hover:text-ba active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sa/60"
            >
              <RotateCcw className="h-3.5 w-3.5" strokeWidth={2} aria-hidden="true" />
              <span>Reset to Defaults</span>
            </button>
          )}
        </div>
      </section>
    </div>
  );
}

export default SkillMapView;
