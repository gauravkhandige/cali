import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import {
  AlertCircle,
  ArrowRight,
  BookOpen,
  Calculator,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Crosshair,
  Download,
  Eye,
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
import { getSkillPrerequisites } from '../engine/analytics';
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
        className="min-h-[44px] w-full rounded-xl border border-border-dim bg-canvas px-3 font-mono text-sm font-semibold text-ink tabular-nums outline-none transition focus:border-ba"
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
      ? 'border-deload/55 bg-deload/12 text-deload'
      : 'border-done/45 bg-done/10 text-ink';
  const activePill =
    tone === 'caution'
      ? 'border-deload/60 bg-deload/20 text-deload'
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
      <span className="text-xs font-semibold leading-snug">{label}</span>
      <span
        className={`rounded-full border px-2.5 py-0.5 font-mono text-xs font-bold uppercase ${
          checked
            ? activePill
            : 'border-border-dim bg-surface-raised text-ink-dim'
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

  const initialIsoMax = useMemo(() => {
    const primaryEval = profile.evaluations[profile.primaryGoal];
    if (primaryEval?.maxHoldSec && primaryEval.maxHoldSec > 0) {
      return primaryEval.maxHoldSec;
    }
    const isoValues = SKILL_LADDER_ORDER.map((id) => profile.evaluations[id]?.maxHoldSec)
      .filter((v): v is number => typeof v === 'number' && v > 0);
    return isoValues.length > 0 ? Math.min(...isoValues) : 10;
  }, []);

  const [holdMaxSec, setHoldMaxSec] = useState<number>(initialIsoMax);
  const [focusedSkillId, setFocusedSkillId] = useState<SkillId>(
    initialFocusSkillId ?? profile.primaryGoal
  );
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

  const holdCalc = useMemo(
    () => calculatePrilepin(holdMaxSec, true, 'strength'),
    [holdMaxSec]
  );

  const focusedLadder = SKILL_LADDERS[focusedSkillId];
  const focusedEval = profile.evaluations[focusedSkillId];
  const focusedRungNum = focusedEval?.currentRung ?? 0;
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

  const focusedDomainAccent =
    focusedLadder.domain === 'sa'
      ? {
          badge: 'border-sa/45 bg-sa/14 text-sa',
          node: 'border-sa bg-sa/20 text-sa ring-2 ring-sa/30',
          border: 'border-sa/50',
          rail: 'bg-sa/45',
          label: 'Straight-Arm',
        }
      : focusedLadder.domain === 'ba'
        ? {
            badge: 'border-ba/45 bg-ba/14 text-ba',
            node: 'border-ba bg-ba/20 text-ba ring-2 ring-ba/30',
            border: 'border-ba/50',
            rail: 'bg-ba/45',
            label: 'Bent-Arm',
          }
        : {
            badge: 'border-gtg/45 bg-gtg/14 text-gtg',
            node: 'border-gtg bg-gtg/20 text-gtg ring-2 ring-gtg/30',
            border: 'border-gtg/50',
            rail: 'bg-gtg/45',
            label: 'Mixed',
          };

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
      {/* Header + Library Trigger */}
      <section className="rounded-xl border border-ba/35 bg-surface p-3.5">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 font-mono text-xs font-bold uppercase tracking-wider text-ba">
              <Crosshair className="h-3.5 w-3.5 shrink-0" strokeWidth={2.2} />
              <span>Skill Map &amp; Fixes</span>
            </div>
            <h1 className="mt-1 text-[17px] font-bold tracking-tight text-ink">
              Where am I &amp; what breaks my plateau?
            </h1>
          </div>
          <button
            type="button"
            onClick={() => {
              tickHaptic(12);
              onOpenLibrary();
            }}
            className="flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-xl border border-sa/40 bg-sa/10 px-3 text-xs font-bold text-sa transition hover:bg-sa/18 active:scale-[0.96]"
          >
            <BookOpen className="h-3.5 w-3.5 shrink-0" strokeWidth={2.2} />
            <span>Library ({libraryCount})</span>
          </button>
        </div>
        <p className="mt-1 text-xs leading-snug text-ink-muted">
          See every skill ladder, pick what stops you first, and dial in exact training holds.
        </p>
      </section>

      {/* Unified Branching RPG / Constellation SVG Map */}
      <ConstellationSkillMap
        profile={profile}
        selectedSkillId={focusedSkillId}
        onSelectSkill={(skillId) => setFocusedSkillId(skillId)}
      />

      {/* Skill Switcher Pills */}
      <div className="flex flex-wrap gap-1.5">
        {SKILL_LADDER_ORDER.map((skillId) => {
          const ladder = SKILL_LADDERS[skillId];
          const ev = profile.evaluations[skillId];
          const curRung = ev?.currentRung ?? 0;
          const readiness = evaluateReadiness(
            skillId,
            curRung,
            ev?.maxHoldSec,
            ev?.maxReps,
            profile.benchmarks
          );
          const active = skillId === focusedSkillId;
          const dotColor =
            ladder.domain === 'sa'
              ? 'bg-sa'
              : ladder.domain === 'ba'
                ? 'bg-ba'
                : 'bg-gtg';

          return (
            <button
              key={skillId}
              type="button"
              onClick={() => {
                tickHaptic(12);
                setFocusedSkillId(skillId);
              }}
              aria-pressed={active}
              className={`flex min-h-[44px] items-center gap-1.5 rounded-xl border px-3 text-xs font-bold transition active:scale-[0.97] ${
                active
                  ? ladder.domain === 'sa'
                    ? 'border-sa bg-sa/16 text-sa'
                    : ladder.domain === 'ba'
                      ? 'border-ba bg-ba/16 text-ba'
                      : 'border-gtg bg-gtg/16 text-gtg'
                  : 'border-border-dim bg-surface text-ink-muted hover:text-ink'
              }`}
            >
              <span aria-hidden="true" className={`h-2 w-2 rounded-full ${dotColor}`} />
              <span>{ladder.shortName}</span>
              <span className="font-mono text-xs opacity-85 tabular-nums">
                R{curRung}
              </span>
              {readiness.readyToGraduate && (
                <span
                  aria-label="Ready to level up"
                  className="h-2 w-2 rounded-full bg-done"
                />
              )}
            </button>
          );
        })}
      </div>

      {/* 1. Interactive "I'm Stuck Here" Plateau Solver */}
      {focusedPrimaryId && bottleneckOptions.length > 0 && (
        <section className="space-y-2.5 rounded-xl border border-ba/40 bg-surface p-3.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Crosshair className="h-4 w-4 text-ba" strokeWidth={2.2} />
              <h2 className="text-sm font-bold text-ink">
                “I’m Stuck Here” · {focusedLadder.shortName}
              </h2>
            </div>
            <span className="text-xs text-ink-dim">Pick limiter</span>
          </div>

          <p className="text-xs leading-snug text-ink-muted">
            Tap what fails first so your program rewires Block B, Block C, and rest-period mobility automatically.
          </p>

          <div className="space-y-2.5">
            {bottleneckOptions.map((opt) => {
              const active = opt.id === activeBottleneckId;
              return (
                <div
                  key={opt.id}
                  className={`space-y-2 rounded-xl border p-3 transition ${
                    active
                      ? 'border-ba bg-ba/12 ring-1 ring-ba/25'
                      : 'border-border-dim bg-canvas/75'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <span
                      className={`text-sm font-bold leading-snug ${
                        active ? 'text-ba' : 'text-ink'
                      }`}
                    >
                      {opt.label}
                    </span>
                    {active && (
                      <span className="shrink-0 rounded border border-ba/50 bg-ba/20 px-1.5 py-0.5 font-mono text-xs font-bold uppercase leading-none text-ba">
                        Active Fix
                      </span>
                    )}
                  </div>

                  <p className="text-xs leading-snug text-ink-muted">
                    {formatPlainText(opt.summary)}
                  </p>

                  {/* Clean stacked lines (zero orphaned dot separators) */}
                  <div className="space-y-1 rounded-lg border border-border-dim/80 bg-surface/75 p-2 text-xs text-ink-muted">
                    <div>
                      <span className="font-semibold text-ink">Block B: </span>
                      {formatPlainText(opt.blockBFocus)}
                    </div>
                    <div>
                      <span className="font-semibold text-ink">Block C: </span>
                      {formatPlainText(opt.blockCFocus)}
                    </div>
                    <div>
                      <span className="font-semibold text-gtg">Mobility: </span>
                      {formatPlainText(opt.mobilityFocus)}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      tickHaptic(12);
                      onSelectBottleneck(focusedPrimaryId, opt.id);
                    }}
                    aria-pressed={active}
                    className={`flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl border px-3 text-xs font-bold transition active:scale-[0.97] ${
                      active
                        ? 'border-ba/50 bg-canvas/85 text-ba'
                        : 'border-ba bg-ba text-canvas hover:opacity-95'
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
        </section>
      )}

      {/* 2. Visual Vertical Skill Tree */}
      <section className="space-y-3 rounded-xl border border-border-dim bg-surface p-3.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <h2 className="text-[15px] font-bold text-ink">{focusedLadder.name}</h2>
            <span
              className={`rounded border px-1.5 py-0.5 text-xs font-semibold ${focusedDomainAccent.badge}`}
            >
              {focusedDomainAccent.label}
            </span>
          </div>
          <span className="shrink-0 font-mono text-xs text-ink-dim tabular-nums">
            Step {focusedRungNum}/7
          </span>
        </div>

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
              <li key={rung.exerciseId} className="relative pl-10">
                {!isLast && (
                  <span
                    aria-hidden="true"
                    className={`absolute bottom-[-12px] left-[13px] top-8 w-[2px] ${
                      status === 'mastered'
                        ? 'bg-done/60'
                        : status === 'active'
                          ? focusedDomainAccent.rail
                          : 'bg-border-dim'
                    }`}
                  />
                )}

                <button
                  type="button"
                  onClick={() => {
                    tickHaptic(12);
                    onUpdateEvaluation(focusedSkillId, { currentRung: rung.rung });
                  }}
                  aria-label={`Set ${focusedLadder.shortName} current step to ${rung.rung}: ${rung.label}`}
                  className={`absolute left-0 top-2.5 flex h-7 w-7 items-center justify-center rounded-full border transition active:scale-[0.94] ${
                    status === 'mastered'
                      ? 'border-done bg-done/20 text-done'
                      : status === 'active'
                        ? focusedDomainAccent.node
                        : 'border-border-dim bg-canvas text-ink-dim'
                  }`}
                >
                  {status === 'mastered' ? (
                    <Check className="h-3.5 w-3.5" strokeWidth={2.8} />
                  ) : status === 'active' ? (
                    <span className="font-mono text-xs font-bold">{rung.rung}</span>
                  ) : (
                    <Lock className="h-3 w-3" strokeWidth={2.2} />
                  )}
                </button>

                <div
                  className={`rounded-xl border p-3 transition ${
                    status === 'active'
                      ? `${focusedDomainAccent.border} bg-surface-raised/85`
                      : status === 'mastered'
                        ? 'border-done/35 bg-done/[0.04]'
                        : 'border-border-dim bg-canvas/65'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        tickHaptic(12);
                        onUpdateEvaluation(focusedSkillId, { currentRung: rung.rung });
                      }}
                      className="min-h-[44px] min-w-0 flex-1 text-left transition active:opacity-80"
                    >
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`rounded border px-1.5 py-0.5 font-mono text-xs font-bold uppercase leading-none ${
                            status === 'mastered'
                              ? 'border-done/45 bg-done/15 text-done'
                              : status === 'active'
                                ? focusedDomainAccent.badge
                                : 'border-border-dim bg-surface text-ink-dim'
                          }`}
                        >
                          {status === 'mastered'
                            ? 'Mastered'
                            : status === 'active'
                              ? 'Current Focus'
                              : 'Next Locked'}
                        </span>
                        {readiness?.readyToGraduate && (
                          <span className="rounded border border-done/50 bg-done/15 px-1.5 py-0.5 font-mono text-xs font-bold uppercase leading-none text-done">
                            Ready
                          </span>
                        )}
                      </div>
                      <div className="mt-1 text-sm font-bold leading-snug text-ink">
                        {rung.label}
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => onOpenExercise(rung.exerciseId)}
                      aria-label={`Preview ${rung.label}`}
                      className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-border-dim bg-canvas/85 text-ink-muted transition hover:text-ink active:scale-[0.95]"
                    >
                      <Eye className="h-4 w-4" strokeWidth={2} />
                    </button>
                  </div>

                  {/* Strength & Mobility Prerequisite Chips */}
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {strengthPrereqs.map((chip) => (
                      <span
                        key={`${rung.rung}-s-${chip.label}`}
                        title={chip.detail}
                        className={`inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 text-xs font-semibold ${
                          chip.met
                            ? 'border-done/45 bg-done/12 text-done'
                            : 'border-sa/35 bg-sa/10 text-sa'
                        }`}
                      >
                        <span className="opacity-85">Strength:</span>
                        <span>{chip.label}</span>
                        {chip.met && (
                          <Check className="h-3 w-3 shrink-0" strokeWidth={2.8} />
                        )}
                      </span>
                    ))}
                    {mobilityPrereqs.map((chip) => (
                      <span
                        key={`${rung.rung}-m-${chip.label}`}
                        title={chip.detail}
                        className={`inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 text-xs font-semibold ${
                          chip.met
                            ? 'border-done/45 bg-done/12 text-done'
                            : 'border-gtg/35 bg-gtg/10 text-gtg'
                        }`}
                      >
                        <span className="opacity-85">Mobility:</span>
                        <span>{chip.label}</span>
                        {chip.met && (
                          <Check className="h-3 w-3 shrink-0" strokeWidth={2.8} />
                        )}
                      </span>
                    ))}
                  </div>

                  <p className="mt-2 line-clamp-1 text-xs text-ink-muted">
                    To unlock next: {formatPlainText(rung.graduationTarget)}
                  </p>

                  {/* Active Rung Micro-Step Stepper + Calibration */}
                  {status === 'active' && holdTarget && readiness && (
                    <div className="mt-3 space-y-2.5 border-t border-border-dim pt-2.5">
                      {microStep && (
                        <div className="rounded-xl border border-gtg/40 bg-gtg/10 p-2.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono text-xs font-bold uppercase tracking-wider text-gtg">
                              Micro-Step {microStep.index + 1}/{microStep.total}
                            </span>
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                disabled={microStep.index <= 0}
                                onClick={() => {
                                  tickHaptic(12);
                                  onStepDownMicroStep(focusedSkillId, rung.rung);
                                }}
                                aria-label="Previous micro-step"
                                className="flex h-11 w-11 items-center justify-center rounded-lg border border-gtg/45 bg-canvas/85 text-gtg transition hover:bg-gtg/15 active:scale-[0.94] disabled:opacity-35"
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
                                className="flex h-11 w-11 items-center justify-center rounded-lg border border-gtg/45 bg-canvas/85 text-gtg transition hover:bg-gtg/15 active:scale-[0.94] disabled:opacity-35"
                              >
                                <Plus className="h-4 w-4" strokeWidth={2.4} />
                              </button>
                            </div>
                          </div>
                          <p className="mt-1.5 text-xs font-semibold leading-snug text-ink">
                            {formatPlainText(microStep.label)}
                          </p>
                        </div>
                      )}

                      <div className="grid grid-cols-1 gap-2">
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
                        <div className="min-h-[44px] rounded-xl border border-border-dim bg-canvas/75 px-3 py-2">
                          <div className="flex items-center justify-between gap-1 text-xs text-ink-dim">
                            <span>Suggested crisp training dose</span>
                            <span
                              className={`font-mono font-bold tabular-nums ${
                                readiness.readyToGraduate ? 'text-done' : 'text-ink-muted'
                              }`}
                            >
                              {readiness.progressPct}% to next
                            </span>
                          </div>
                          <div className="font-mono text-xs font-bold leading-snug text-ink tabular-nums">
                            {holdTarget.label} · {formatPlainRest(holdTarget.restCue)}
                          </div>
                        </div>
                      </div>

                      {focusedHasBand && (
                        <div className="space-y-1.5">
                          <span className="block font-mono text-xs font-bold uppercase tracking-wider text-ink-dim">
                            Band Help
                          </span>
                          <div className="grid grid-cols-4 gap-1">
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
                                  className={`min-h-[44px] rounded-lg border px-1.5 font-mono text-xs font-bold transition active:scale-[0.95] ${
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

                      {readiness.readyToGraduate &&
                        rung.rung < 7 &&
                        onGraduateSkill && (
                          <button
                            type="button"
                            onClick={() => {
                              tickHaptic(12);
                              onGraduateSkill(focusedSkillId, rung.rung + 1);
                            }}
                            className="flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl border border-done/55 bg-done/16 px-3 text-xs font-bold text-done transition hover:bg-done/24 active:scale-[0.98]"
                          >
                            <span>
                              Level Up {focusedLadder.shortName} → Step {rung.rung + 1}
                            </span>
                            <ArrowRight className="h-3.5 w-3.5" strokeWidth={2.4} />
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

      {/* 3. Plain-English Hold & Strength Calibrator */}
      <section className="rounded-xl border border-sa/30 bg-surface p-3.5">
        <div className="mb-1.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Calculator className="h-4 w-4 text-sa" strokeWidth={2} />
            <h2 className="text-sm font-bold text-ink">Hold &amp; Strength Calibrator</h2>
          </div>
          <span className="font-mono text-xs font-bold text-sa tabular-nums">
            Max {holdMaxSec}s
          </span>
        </div>
        <p className="mb-2.5 text-xs text-ink-muted">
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
            className="min-h-[44px] w-16 rounded-lg border border-border-dim bg-canvas px-2 text-center font-mono text-sm font-bold text-ink tabular-nums outline-none focus:border-sa"
          />
        </div>

        <div className="mt-3 grid grid-cols-3 gap-1.5 rounded-xl border border-border-dim bg-canvas/80 p-2.5 text-center">
          <div>
            <div className="text-xs text-ink-dim">Crisp Hold</div>
            <div className="mt-0.5 font-mono text-sm font-bold text-sa tabular-nums">
              {holdCalc.perSetTarget}s
            </div>
            <div className="text-xs text-ink-dim tabular-nums">
              ~{Math.round(holdCalc.targetPct * 100)}% max
            </div>
          </div>
          <div className="border-x border-border-dim">
            <div className="text-xs text-ink-dim">Work Sets</div>
            <div className="mt-0.5 font-mono text-sm font-bold text-ink tabular-nums">
              {holdCalc.sets} × {holdCalc.perSetTarget}s
            </div>
            <div className="text-xs text-ink-dim tabular-nums">
              {holdCalc.totalVolume}s total
            </div>
          </div>
          <div>
            <div className="text-xs text-ink-dim">Rest</div>
            <div className="mt-0.5 font-mono text-xs font-bold text-ink-muted">
              {formatPlainRest(holdCalc.restCue)}
            </div>
          </div>
        </div>
      </section>

      {/* 4. Collapsible Core Strength Benchmarks */}
      <section className="overflow-hidden rounded-xl border border-border-dim bg-surface">
        <button
          type="button"
          onClick={() => {
            tickHaptic(12);
            setBenchmarksOpen((prev) => !prev);
          }}
          aria-expanded={benchmarksOpen}
          className="flex min-h-[48px] w-full items-center justify-between gap-2 px-3.5 text-left transition active:bg-surface-raised"
        >
          <div className="flex items-center gap-2">
            <Gauge className="h-4 w-4 text-ba" strokeWidth={2} />
            <span className="text-sm font-bold text-ink">Base Strength Numbers</span>
          </div>
          {benchmarksOpen ? (
            <ChevronUp className="h-4 w-4 shrink-0 text-ink-muted" />
          ) : (
            <ChevronDown className="h-4 w-4 shrink-0 text-ink-muted" />
          )}
        </button>

        {benchmarksOpen && (
          <div className="border-t border-border-dim bg-canvas/55 p-3.5">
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

            <div className="mt-3 space-y-2 border-t border-border-dim pt-3">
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
      <section className="space-y-2.5 rounded-xl border border-border-dim bg-surface p-3.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <HardDrive className="h-4 w-4 text-done" strokeWidth={2} />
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
            className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-sa/50 bg-sa/14 px-3 text-xs font-bold text-sa transition hover:bg-sa/22 active:scale-[0.98]"
          >
            <Smartphone className="h-4 w-4 shrink-0" strokeWidth={2.2} />
            <span>Install Calisthenics OS App</span>
          </button>
        )}

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={handleExport}
            className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-border-dim bg-surface-raised px-3 text-xs font-semibold text-ink transition hover:border-sa/50 active:scale-[0.98]"
          >
            <Download className="h-4 w-4 text-sa" strokeWidth={2} />
            <span>Export JSON</span>
          </button>

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-border-dim bg-surface-raised px-3 text-xs font-semibold text-ink transition hover:border-sa/50 active:scale-[0.98]"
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

        {pendingImport && (
          <div className="space-y-2.5 rounded-xl border border-deload/50 bg-deload/[0.08] p-3">
            <div className="space-y-1">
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
                className="flex min-h-[44px] items-center justify-center rounded-xl border border-border-dim bg-canvas/85 px-4 text-xs font-semibold text-ink-muted transition hover:text-ink active:scale-[0.98]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmImport}
                className="flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-deload px-4 text-xs font-bold text-canvas transition hover:opacity-95 active:scale-[0.98]"
              >
                <Check className="h-4 w-4" strokeWidth={2.5} />
                <span>Confirm Restore</span>
              </button>
            </div>
          </div>
        )}

        {feedback && (
          <div
            role="status"
            className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-medium ${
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
                className="flex min-h-[44px] items-center justify-center rounded-xl border border-border-dim bg-surface-raised px-4 text-xs font-semibold text-ink-muted active:scale-[0.98]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleReset}
                className="flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-ba px-4 text-xs font-bold text-canvas active:scale-[0.98]"
              >
                <RotateCcw className="h-4 w-4" strokeWidth={2.2} />
                <span>Tap again to reset</span>
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={handleReset}
              className="flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl border border-border-dim bg-canvas/75 px-4 text-xs font-semibold text-ink-muted transition hover:border-ba/50 hover:text-ba active:scale-[0.98]"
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

export default SkillMapView;
