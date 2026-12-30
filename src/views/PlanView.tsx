import { useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowLeftRight,
  ArrowRight,
  BookOpen,
  CalendarPlus,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Crosshair,
  Dumbbell,
  Home,
  Info,
  Lock,
  Milestone,
  RotateCcw,
  Sparkles,
  Wrench,
} from 'lucide-react';
import type { DiagramAccent } from '../components/ExerciseDiagram';
import { CURATED_TRACKS, FOOTBALL_TEMPLATES } from '../data/defaults';
import { getExerciseById } from '../data/exerciseDb';
import { SKILL_LADDERS, SKILL_LADDER_ORDER } from '../data/skillLadders';
import { analyzeWeeklySchedule } from '../engine/analytics';
import { getActiveBottleneck, getBottleneckOption } from '../engine/bottleneckEngine';
import { isGateMet } from '../engine/prilepin';
import type {
  AthleteProfile,
  CompiledProgram,
  CuratedTrack,
  CuratedTrackId,
  DayIndex,
  DaySlotType,
  EquipmentProfileMode,
  EquipmentTag,
  ExercisePrescription,
  FootballTemplate,
  GoalRole,
  PrimaryGoalId,
  ScheduleWarning,
  SkillId,
} from '../types/training';
import { DAY_NAMES_FULL, DAY_NAMES_SHORT } from '../utils/dateUtils';
import { tickHaptic } from '../utils/haptics';
import {
  formatPlainEffort,
  formatPlainRest,
  formatPlainTempo,
  formatPlainText,
  getPlainGtgDayLabel,
  getPlainSessionTitle,
  getPlainWaveLabel,
} from '../utils/plainEnglish';

export interface NextCycleRecommendation {
  title: string;
  detail: string;
  suggestedTrackId: CuratedTrackId;
  suggestedPrimaryGoal: PrimaryGoalId;
}

export interface PlanViewProps {
  program: CompiledProgram;
  profile: AthleteProfile;
  equipmentProfileMode: EquipmentProfileMode;
  currentWeek: number;
  todayIndex: DayIndex;
  schedule: Record<DayIndex, DaySlotType>;
  hasScheduleOverride: boolean;
  gateChecks: Record<string, boolean>;
  ignoredInterferenceIds: string[];
  libraryCount: number;
  nextCycleRecommendation?: NextCycleRecommendation;
  onSetEquipmentProfileMode: (mode: EquipmentProfileMode) => void;
  onApplyCuratedTrack: (track: CuratedTrack) => void;
  onSelectWeek: (weekNumber: number) => void;
  onOpenWeekInToday: (weekNumber: number) => void;
  onJumpToSkillMap: (skillId: SkillId) => void;
  onChangePrimaryGoal: (goal: PrimaryGoalId) => void;
  onChangeSecondaryGoal: (goal: PrimaryGoalId | undefined) => void;
  onChangeSkillRole: (skillId: SkillId, role: GoalRole) => void;
  onToggleEquipment: (eq: EquipmentTag) => void;
  onAssignSlot: (dayIndex: DayIndex, slotType: DaySlotType) => void;
  onOpenSwapper: () => void;
  onResetSchedule: () => void;
  onIgnoreInterference: (warningId: string) => void;
  onRestoreIgnoredInterferences?: () => void;
  onApplyInterferenceSuggestion: (warning: ScheduleWarning) => void;
  onToggleGateCheck: (gateId: string) => void;
  onGraduateSkill: (skillId: SkillId, toRung: number) => void;
  onInjectFootball: (dayIndex: DayIndex, template: FootballTemplate) => void;
  onOpenLibrary: () => void;
  onApplyHspuBlueprint?: () => void;
  onOpenExercise: (
    exerciseId: string,
    prescription?: ExercisePrescription | null,
    accent?: DiagramAccent,
    footballTemplateId?: string
  ) => void;
}

type PlanSubTab = 'schedule' | 'roadmap' | 'goals';

const SUB_TABS: Array<{ id: PlanSubTab; label: string }> = [
  { id: 'schedule', label: 'Schedule' },
  { id: 'roadmap', label: 'Roadmap' },
  { id: 'goals', label: 'Goals' },
];

const PRIMARY_GOALS: Array<{ id: PrimaryGoalId; label: string }> = [
  { id: 'hspu', label: 'HSPU' },
  { id: 'press_hs', label: 'Press-to-HS' },
  { id: 'front_lever', label: 'Front Lever' },
  { id: 'planche', label: 'Planche' },
  { id: 'muscle_up', label: 'Muscle-Up' },
];

const ROLE_OPTIONS: Array<{ role: GoalRole; label: string }> = [
  { role: 'maintenance', label: 'Maint' },
  { role: 'gtg', label: 'GtG' },
  { role: 'off', label: 'Off' },
];

const EQUIPMENT_TOGGLES: Array<{ tag: EquipmentTag; label: string }> = [
  { tag: 'floor', label: 'Floor' },
  { tag: 'wall', label: 'Wall' },
  { tag: 'bar', label: 'Bar' },
  { tag: 'parallettes', label: 'Parallettes' },
  { tag: 'box', label: 'Box' },
  { tag: 'bench', label: 'Bench' },
  { tag: 'band', label: 'Band' },
  { tag: 'dumbbell', label: 'Dumbbell' },
];

const DAY_INDICES: DayIndex[] = [0, 1, 2, 3, 4, 5, 6];

const SLOT_OPTIONS: Array<{ value: DaySlotType; label: string }> = [
  { value: 'sa_a', label: 'Straight-Arm Skills A' },
  { value: 'ba_a', label: 'Bent-Arm Strength A' },
  { value: 'sa_b', label: 'Straight-Arm Skills B' },
  { value: 'ba_b', label: 'Bent-Arm Strength B' },
  { value: 'football_match', label: 'Football Match Day' },
  { value: 'football_a', label: 'Football Power (45m)' },
  { value: 'football_b', label: 'Express Leg Rehab (25m)' },
  { value: 'rest', label: 'Rest & Recovery' },
];

type WaveCompareTab = 'sa_a' | 'ba_a' | 'sa_b' | 'ba_b' | 'c_block';

const WAVE_COMPARE_TABS: Array<{ id: WaveCompareTab; label: string }> = [
  { id: 'sa_a', label: 'Holds A' },
  { id: 'ba_a', label: 'Str A' },
  { id: 'sa_b', label: 'Holds B' },
  { id: 'ba_b', label: 'Str B' },
  { id: 'c_block', label: 'Block C' },
];

const WAVE_STYLE: Record<
  'accumulation' | 'volume' | 'peak' | 'deload',
  { badgeClass: string }
> = {
  accumulation: { badgeClass: 'border-sa/40 bg-sa/12 text-sa' },
  volume: { badgeClass: 'border-ba/45 bg-ba/12 text-ba' },
  peak: { badgeClass: 'border-gtg/45 bg-gtg/15 text-gtg' },
  deload: { badgeClass: 'border-deload/50 bg-deload/15 text-deload' },
};

function isCuratedTrackActive(
  track: CuratedTrack,
  profile: AthleteProfile,
  schedule: Record<DayIndex, DaySlotType>
): boolean {
  if (track.equipmentOverride) {
    const hasExactEq =
      profile.equipmentAvailable.length === track.equipmentOverride.length &&
      track.equipmentOverride.every((e) => profile.equipmentAvailable.includes(e));
    if (!hasExactEq) return false;
  }
  if (track.scheduleOverride) {
    const matchesSchedule = Object.entries(track.scheduleOverride).every(
      ([d, slot]) => schedule[Number(d) as DayIndex] === slot
    );
    if (!matchesSchedule) return false;
  }
  return (
    profile.primaryGoal === track.primaryGoal &&
    (profile.secondaryGoal ?? null) === (track.secondaryGoal ?? null)
  );
}

function getSlotDotClass(slot: DaySlotType): string {
  if (slot === 'sa_a' || slot === 'sa_b') return 'bg-sa';
  if (slot === 'ba_a' || slot === 'ba_b') return 'bg-ba';
  if (slot === 'football_match' || slot === 'football_a' || slot === 'football_b') {
    return 'bg-football';
  }
  return 'bg-ink-dim';
}

export function PlanView({
  program,
  profile,
  equipmentProfileMode,
  currentWeek,
  todayIndex,
  schedule,
  hasScheduleOverride,
  gateChecks,
  ignoredInterferenceIds,
  libraryCount,
  nextCycleRecommendation,
  onSetEquipmentProfileMode,
  onApplyCuratedTrack,
  onSelectWeek,
  onOpenWeekInToday,
  onJumpToSkillMap,
  onChangePrimaryGoal,
  onChangeSecondaryGoal,
  onChangeSkillRole,
  onToggleEquipment,
  onAssignSlot,
  onOpenSwapper,
  onResetSchedule,
  onIgnoreInterference,
  onRestoreIgnoredInterferences,
  onApplyInterferenceSuggestion,
  onToggleGateCheck,
  onGraduateSkill,
  onInjectFootball,
  onOpenLibrary,
  onApplyHspuBlueprint,
  onOpenExercise,
}: PlanViewProps) {
  const activePhaseNum = Math.ceil(currentWeek / 4);
  const [subTab, setSubTab] = useState<PlanSubTab>('schedule');
  const [expandedPhase, setExpandedPhase] = useState<number>(activePhaseNum);
  const [waveTab, setWaveTab] = useState<WaveCompareTab>('sa_a');
  const [cycleRecOpen, setCycleRecOpen] = useState(false);
  const [openFootballId, setOpenFootballId] = useState<string | null>(null);

  const remainingSkills = SKILL_LADDER_ORDER.filter(
    (skillId) => skillId !== profile.primaryGoal && skillId !== profile.secondaryGoal
  );

  const currentWeekPlan = useMemo(
    () => program.weeks.find((w) => w.weekNumber === currentWeek) ?? program.weeks[0],
    [program, currentWeek]
  );

  const allScheduleWarnings = useMemo(() => analyzeWeeklySchedule(schedule), [schedule]);
  const activeWarnings = useMemo(
    () =>
      allScheduleWarnings.filter(
        (w) => !w.id || !ignoredInterferenceIds.includes(w.id)
      ),
    [allScheduleWarnings, ignoredInterferenceIds]
  );
  const dismissedCount = allScheduleWarnings.length - activeWarnings.length;

  const hasRings = profile.equipmentAvailable.includes('rings');
  const footballModules = FOOTBALL_TEMPLATES;

  const primaryBottleneckId = getActiveBottleneck(profile, profile.primaryGoal);
  const primaryBottleneckOpt = getBottleneckOption(
    profile.primaryGoal,
    primaryBottleneckId
  );

  const activeTrack =
    CURATED_TRACKS.find(
      (t) =>
        (t.equipmentOverride || t.scheduleOverride) &&
        isCuratedTrackActive(t, profile, schedule)
    ) ?? CURATED_TRACKS.find((t) => isCuratedTrackActive(t, profile, schedule));

  return (
    <div className="space-y-3.5">
      {/* Minimal Header + Library Trigger */}
      <div className="flex items-center justify-between gap-2 px-0.5 pt-1">
        <div className="min-w-0">
          <h1 className="text-base font-bold tracking-tight text-ink">
            Plan &amp; Roadmap
          </h1>
          <p className="text-xs text-ink-dim">
            {SKILL_LADDERS[profile.primaryGoal].shortName}
            {profile.secondaryGoal
              ? ` · ${SKILL_LADDERS[profile.secondaryGoal].shortName}`
              : ''}
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            tickHaptic(12);
            onOpenLibrary();
          }}
          className="flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-xl border border-white/[0.08] bg-surface px-3 text-xs font-semibold text-ink-muted transition hover:text-ink active:scale-[0.96]"
        >
          <BookOpen className="h-3.5 w-3.5 shrink-0" strokeWidth={2} />
          <span>Library ({libraryCount})</span>
        </button>
      </div>

      {/* Segmented Sub-Pills */}
      <div
        role="tablist"
        aria-label="Plan sections"
        className="grid grid-cols-3 rounded-xl bg-surface p-1"
      >
        {SUB_TABS.map((tab) => {
          const active = subTab === tab.id;
          const showWarnDot = tab.id === 'schedule' && activeWarnings.length > 0;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => {
                tickHaptic(12);
                setSubTab(tab.id);
              }}
              className={`relative flex min-h-[40px] items-center justify-center gap-1 rounded-lg px-1.5 text-center text-xs font-bold leading-tight transition active:scale-[0.97] ${
                active
                  ? 'bg-surface-raised text-ink ring-1 ring-white/10'
                  : 'text-ink-dim hover:text-ink-muted'
              }`}
            >
              <span>{tab.label}</span>
              {showWarnDot && (
                <span
                  aria-label={`${activeWarnings.length} recovery guard notice${
                    activeWarnings.length === 1 ? '' : 's'
                  }`}
                  className="h-1.5 w-1.5 shrink-0 rounded-full bg-deload"
                />
              )}
            </button>
          );
        })}
      </div>

      {/* ─── WEEKLY SCHEDULE TAB ─── */}
      {subTab === 'schedule' && (
        <div className="space-y-3.5">
          {/* Skill Focus Allocation (Pure Programming Summary — Zero Logs) */}
          <section className="rounded-xl border border-sa/30 bg-surface p-3.5">
            <div className="mb-2 flex items-center justify-between gap-2">
              <h2 className="text-xs font-bold uppercase tracking-wider text-sa">
                Skill Speed Summary · W{currentWeek}
              </h2>
              <span
                className={`rounded border px-1.5 py-0.5 text-xs font-bold ${
                  activeWarnings.length === 0
                    ? 'border-done/45 bg-done/12 text-done'
                    : 'border-deload/45 bg-deload/12 text-deload'
                }`}
              >
                {activeWarnings.length === 0
                  ? 'Tendon gap OK'
                  : `${activeWarnings.length} split notice`}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-1.5 text-xs">
              <div className="rounded-lg border border-border-dim bg-canvas/75 px-2.5 py-2">
                <div className="font-semibold text-ink">
                  {SKILL_LADDERS[profile.primaryGoal].shortName} (Main)
                </div>
                <div className="mt-0.5 text-ink-muted">
                  Fix: {primaryBottleneckOpt?.shortLabel ?? 'Balanced'}
                </div>
              </div>
              <div className="rounded-lg border border-border-dim bg-canvas/75 px-2.5 py-2">
                <div className="font-semibold text-ink">
                  {profile.secondaryGoal
                    ? `${SKILL_LADDERS[profile.secondaryGoal].shortName} (2nd)`
                    : 'No 2nd Goal'}
                </div>
                <div className="mt-0.5 text-ink-muted">
                  {(() => {
                    const saCount = DAY_INDICES.filter(
                      (d) => schedule[d] === 'sa_a' || schedule[d] === 'sa_b'
                    ).length;
                    const baCount = DAY_INDICES.filter(
                      (d) => schedule[d] === 'ba_a' || schedule[d] === 'ba_b'
                    ).length;
                    return `${saCount} Holds · ${baCount} Strength`;
                  })()}
                </div>
              </div>
            </div>
          </section>

          <section className="rounded-xl border border-border-dim bg-surface p-3.5">
            <div className="mb-3 flex items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold text-ink">7-Day Schedule</h2>
                <p className="text-xs text-ink-muted">
                  Morning Gym, GtG, Football &amp; PM Physio at a glance.
                </p>
              </div>
              <div className="flex items-center gap-1.5">
                {hasScheduleOverride && (
                  <button
                    type="button"
                    onClick={() => {
                      tickHaptic(12);
                      onResetSchedule();
                    }}
                    aria-label="Reset weekly schedule"
                    className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-border-dim bg-canvas/80 text-ink-muted transition hover:text-ink active:scale-[0.96]"
                  >
                    <RotateCcw className="h-4 w-4" strokeWidth={2} />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    tickHaptic(12);
                    onOpenSwapper();
                  }}
                  className="flex min-h-[44px] shrink-0 items-center gap-1 rounded-xl border border-border-dim bg-surface-raised px-3 text-xs font-semibold text-ink transition hover:border-sa/40 hover:text-sa active:scale-[0.96]"
                >
                  <ArrowLeftRight className="h-3.5 w-3.5" strokeWidth={2} />
                  <span>Swap</span>
                </button>
              </div>
            </div>

            {/* Recovery Guard Notices */}
            {activeWarnings.length > 0 && (
              <div className="mb-3 space-y-2">
                {activeWarnings.map((w, idx) => (
                  <div
                    key={w.id ?? `${w.title}-${idx}`}
                    className={`rounded-xl border p-3 ${
                      w.severity === 'warn'
                        ? 'border-deload/45 bg-deload/10'
                        : 'border-sa/40 bg-sa/8'
                    }`}
                  >
                    <div
                      className={`flex items-start gap-2 text-xs leading-snug ${
                        w.severity === 'warn' ? 'text-deload' : 'text-sa'
                      }`}
                    >
                      {w.severity === 'warn' ? (
                        <AlertTriangle
                          className="mt-0.5 h-4 w-4 shrink-0"
                          strokeWidth={2.2}
                        />
                      ) : (
                        <Info className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={2.2} />
                      )}
                      <div className="min-w-0 flex-1">
                        <span className="font-bold">Recovery Guard:</span>{' '}
                        <span className="text-ink">{formatPlainText(w.detail)}</span>
                      </div>
                    </div>

                    <div className="mt-2.5 flex items-center gap-2">
                      {w.suggestedAction && (
                        <button
                          type="button"
                          onClick={() => {
                            tickHaptic(12);
                            onApplyInterferenceSuggestion(w);
                          }}
                          className={`flex min-h-[44px] flex-1 items-center justify-center rounded-xl border px-3 text-xs font-bold transition active:scale-[0.97] ${
                            w.severity === 'warn'
                              ? 'border-deload/60 bg-deload/20 text-deload hover:bg-deload/28'
                              : 'border-sa/60 bg-sa/20 text-sa hover:bg-sa/28'
                          }`}
                        >
                          Apply
                        </button>
                      )}
                      {w.id && (
                        <button
                          type="button"
                          onClick={() => {
                            tickHaptic(12);
                            onIgnoreInterference(w.id!);
                          }}
                          className="flex min-h-[44px] flex-1 items-center justify-center rounded-xl border border-border-dim bg-canvas/85 px-3 text-xs font-semibold text-ink-muted transition hover:text-ink active:scale-[0.97]"
                        >
                          Ignore
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {dismissedCount > 0 && onRestoreIgnoredInterferences && (
              <button
                type="button"
                onClick={() => {
                  tickHaptic(12);
                  onRestoreIgnoredInterferences();
                }}
                className="mb-3 flex min-h-[44px] w-full items-center justify-center rounded-xl border border-dashed border-border-dim bg-canvas/50 px-3 text-xs font-semibold text-ink-muted transition hover:text-ink active:scale-[0.98]"
              >
                Show {dismissedCount} dismissed Recovery Guard notice
                {dismissedCount === 1 ? '' : 's'}
              </button>
            )}

            {/* 7-Row Visual Calendar */}
            <div className="space-y-2">
              {DAY_INDICES.map((dayIdx) => {
                const slot = schedule[dayIdx];
                const isToday = dayIdx === todayIndex;
                const gtgMeta = getPlainGtgDayLabel(slot, currentWeekPlan.isDeload, false);
                const footballLabel =
                  slot === 'football_match'
                    ? 'Match (~90m)'
                    : slot === 'football_a'
                      ? 'Power (45m)'
                      : slot === 'football_b'
                        ? 'Rehab (25m)'
                        : '—';
                const physioLabel =
                  slot === 'football_match' ? 'Light flush + stretch' : 'Full PM care';

                return (
                  <div
                    key={dayIdx}
                    className={`rounded-xl border p-2.5 ${
                      isToday
                        ? 'border-sa/50 bg-sa/[0.06]'
                        : 'border-border-dim bg-canvas/70'
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <div className="flex w-14 shrink-0 items-center gap-1.5">
                        <span
                          aria-hidden="true"
                          className={`h-2 w-2 rounded-full ${getSlotDotClass(slot)}`}
                        />
                        <span
                          className={`font-mono text-xs font-bold uppercase ${
                            isToday ? 'text-sa' : 'text-ink'
                          }`}
                        >
                          {DAY_NAMES_SHORT[dayIdx]}
                        </span>
                      </div>
                      <select
                        aria-label={`Schedule slot for ${DAY_NAMES_FULL[dayIdx]}`}
                        value={slot}
                        onChange={(e) => {
                          tickHaptic(12);
                          onAssignSlot(dayIdx, e.target.value as DaySlotType);
                        }}
                        className="min-h-[44px] min-w-0 flex-1 rounded-lg border border-border-dim bg-surface px-2.5 text-xs font-semibold text-ink outline-none focus:border-sa"
                      >
                        {SLOT_OPTIONS.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="mt-2 grid grid-cols-2 gap-1.5 text-xs">
                      <div className="rounded-lg bg-surface/80 px-2 py-1 text-ink-muted">
                        <span className="font-semibold text-ink">Gym: </span>
                        {getPlainSessionTitle(slot)}
                      </div>
                      <div className="rounded-lg bg-surface/80 px-2 py-1 text-ink-muted">
                        <span className="font-semibold text-gtg">GtG: </span>
                        {gtgMeta.short}
                      </div>
                      <div className="rounded-lg bg-surface/80 px-2 py-1 text-ink-muted">
                        <span className="font-semibold text-football">Football: </span>
                        {footballLabel}
                      </div>
                      <div className="rounded-lg bg-surface/80 px-2 py-1 text-ink-muted">
                        <span className="font-semibold text-ink">PM: </span>
                        {physioLabel}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Football Lower-Body Modules (Option A 45m / Option B 25m / Match) */}
          <section className="rounded-xl border border-football/35 bg-surface p-3.5">
            <div className="mb-2.5 flex items-center gap-2">
              <Activity className="h-4 w-4 text-football" strokeWidth={2.2} />
              <h2 className="text-sm font-bold text-ink">Football Lower-Body Modules</h2>
            </div>

            <div className="space-y-2">
              {footballModules.map((tpl) => {
                const isOpen = openFootballId === tpl.id;
                return (
                  <div
                    key={tpl.id}
                    className="overflow-hidden rounded-xl border border-border-dim bg-canvas/70"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        tickHaptic(12);
                        setOpenFootballId((prev) => (prev === tpl.id ? null : tpl.id));
                      }}
                      aria-expanded={isOpen}
                      className="flex min-h-[54px] w-full items-start justify-between gap-2 px-3 py-2.5 text-left transition active:bg-surface-raised"
                    >
                      <div className="min-w-0">
                        <div className="text-sm font-bold leading-snug text-ink">
                          {tpl.name}
                        </div>
                        <div className="mt-0.5 font-mono text-xs text-football tabular-nums">
                          {tpl.slotType === 'football_match'
                            ? `Match (~90m) · ${tpl.prescriptions.length} flush drills (~${tpl.durationMinutes}m)`
                            : `${tpl.durationMinutes} min · ${tpl.prescriptions.length} drills`}
                        </div>
                      </div>
                      {isOpen ? (
                        <ChevronUp className="mt-0.5 h-4 w-4 shrink-0 text-ink-muted" />
                      ) : (
                        <ChevronDown className="mt-0.5 h-4 w-4 shrink-0 text-ink-muted" />
                      )}
                    </button>

                    {isOpen && (
                      <div className="space-y-2 border-t border-border-dim p-3">
                        <p className="text-xs leading-snug text-ink-muted">
                          {tpl.description}
                        </p>

                        <div className="space-y-1.5">
                          {tpl.prescriptions.map((rx) => {
                            const ex = getExerciseById(rx.exerciseId);
                            return (
                              <button
                                key={rx.id}
                                type="button"
                                onClick={() =>
                                  onOpenExercise(rx.exerciseId, rx, 'football', tpl.id)
                                }
                                className="flex min-h-[48px] w-full items-center justify-between gap-2 rounded-lg border border-border-dim bg-surface px-2.5 py-2 text-left transition hover:border-football/45 active:scale-[0.98]"
                              >
                                <div className="min-w-0 flex-1">
                                  <div className="text-xs font-bold leading-snug text-ink">
                                    {rx.blockLabel} · {rx.name || ex?.name || rx.exerciseId}
                                  </div>
                                  <div className="text-xs text-ink-dim">
                                    {rx.setsReps} · {formatPlainTempo(rx.tempoOrHold)} ·{' '}
                                    {formatPlainRest(rx.restCue)}
                                  </div>
                                </div>
                                <ChevronRight className="h-3.5 w-3.5 shrink-0 text-ink-dim" />
                              </button>
                            );
                          })}
                        </div>

                        <div className="pt-1">
                          <button
                            type="button"
                            onClick={() => {
                              tickHaptic(12);
                              onInjectFootball(todayIndex, tpl);
                            }}
                            className="mb-2 flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl bg-football px-3 text-xs font-bold text-canvas transition active:scale-[0.98]"
                          >
                            <CalendarPlus className="h-4 w-4" strokeWidth={2.2} />
                            <span>Plug into Today ({DAY_NAMES_SHORT[todayIndex]})</span>
                          </button>
                          <div className="grid grid-cols-7 gap-1">
                            {DAY_INDICES.map((d) => (
                              <button
                                key={d}
                                type="button"
                                onClick={() => {
                                  tickHaptic(12);
                                  onInjectFootball(d, tpl);
                                }}
                                className={`flex min-h-[44px] items-center justify-center rounded-lg border font-mono text-xs font-bold transition active:scale-[0.95] ${
                                  schedule[d] === tpl.slotType
                                    ? 'border-football bg-football/18 text-football'
                                    : 'border-border-dim bg-surface text-ink-muted hover:text-ink'
                                }`}
                              >
                                {DAY_NAMES_SHORT[d]}
                              </button>
                            ))}
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      )}

      {/* ─── 24-WEEK ROADMAP TAB ─── */}
      {subTab === 'roadmap' && (
        <div className="space-y-3.5">
          {/* Quick Active Week Jump + Active Limiter */}
          <section className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border-dim bg-surface p-3">
            <button
              type="button"
              onClick={() => {
                tickHaptic(12);
                onJumpToSkillMap(profile.primaryGoal);
              }}
              className="flex min-h-[44px] min-w-0 flex-1 items-center gap-2 rounded-xl border border-ba/40 bg-ba/10 px-3 py-1.5 text-left transition hover:bg-ba/16 active:scale-[0.98]"
            >
              <Crosshair className="h-4 w-4 shrink-0 text-ba" strokeWidth={2.2} />
              <div className="min-w-0 flex-1">
                <div className="font-mono text-xs font-bold uppercase leading-none text-ba">
                  Current Focus
                </div>
                <div className="mt-0.5 truncate text-xs font-bold text-ink">
                  {primaryBottleneckOpt?.shortLabel ?? primaryBottleneckId}
                </div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => {
                tickHaptic(12);
                onOpenWeekInToday(currentWeek);
              }}
              className="flex min-h-[44px] shrink-0 items-center gap-1 rounded-xl border border-sa/45 bg-sa/14 px-3.5 text-xs font-bold text-sa transition hover:bg-sa/22 active:scale-[0.96]"
            >
              <span>Open W{currentWeek}</span>
              <ArrowRight className="h-3.5 w-3.5" strokeWidth={2.2} />
            </button>
          </section>

          {/* End-of-Cycle (W24) or Deload Re-Test Card */}
          {nextCycleRecommendation &&
            (currentWeek === 24 || currentWeekPlan.isDeload) &&
            (() => {
              const suggestedTrack = CURATED_TRACKS.find(
                (t) => t.id === nextCycleRecommendation.suggestedTrackId
              );
              const suggestedLabel =
                suggestedTrack?.shortLabel ??
                SKILL_LADDERS[nextCycleRecommendation.suggestedPrimaryGoal]?.shortName ??
                'Next Track';
              const isEndOfCycle = currentWeek === 24;
              const expanded = isEndOfCycle || cycleRecOpen;

              const handleSwitch = () => {
                tickHaptic(12);
                if (suggestedTrack) {
                  onApplyCuratedTrack(suggestedTrack);
                } else {
                  onChangePrimaryGoal(nextCycleRecommendation.suggestedPrimaryGoal);
                }
              };

              return (
                <section
                  className={`overflow-hidden rounded-xl border ${
                    isEndOfCycle
                      ? 'border-done/50 bg-done/10'
                      : 'border-deload/45 bg-deload/[0.08]'
                  }`}
                >
                  {isEndOfCycle ? (
                    <div className="space-y-2.5 p-3.5">
                      <div className="flex items-center gap-2">
                        <Milestone className="h-4 w-4 shrink-0 text-done" strokeWidth={2.2} />
                        <span className="font-mono text-xs font-bold uppercase tracking-wider text-done">
                          W24 Cycle Complete · Next Route
                        </span>
                      </div>
                      <div>
                        <h2 className="text-sm font-bold text-ink">
                          {nextCycleRecommendation.title}
                        </h2>
                        <p className="mt-1 text-xs leading-snug text-ink-muted">
                          {nextCycleRecommendation.detail}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={handleSwitch}
                        className="flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl border border-done/55 bg-canvas/85 px-3 text-xs font-bold text-done transition hover:bg-done/15 active:scale-[0.98]"
                      >
                        <span>Switch to {suggestedLabel}</span>
                        <ArrowRight className="h-3.5 w-3.5 shrink-0" strokeWidth={2.2} />
                      </button>
                    </div>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          tickHaptic(12);
                          setCycleRecOpen((prev) => !prev);
                        }}
                        aria-expanded={expanded}
                        className="flex min-h-[48px] w-full items-center justify-between gap-2 px-3.5 text-left transition active:bg-deload/10"
                      >
                        <div className="flex min-w-0 items-center gap-2">
                          <Milestone
                            className="h-4 w-4 shrink-0 text-deload"
                            strokeWidth={2.2}
                          />
                          <span className="text-xs font-bold text-deload">
                            W{currentWeek} Deload &amp; Test · Next Route
                          </span>
                        </div>
                        {expanded ? (
                          <ChevronUp className="h-4 w-4 shrink-0 text-deload" />
                        ) : (
                          <ChevronDown className="h-4 w-4 shrink-0 text-deload" />
                        )}
                      </button>

                      {expanded && (
                        <div className="space-y-2.5 border-t border-deload/30 bg-canvas/55 p-3.5">
                          <div>
                            <h2 className="text-sm font-bold text-ink">
                              {nextCycleRecommendation.title}
                            </h2>
                            <p className="mt-1 text-xs leading-snug text-ink-muted">
                              {nextCycleRecommendation.detail}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={handleSwitch}
                            className="flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl border border-deload/55 bg-deload/14 px-3 text-xs font-bold text-deload transition hover:bg-deload/22 active:scale-[0.98]"
                          >
                            <span>Switch to {suggestedLabel}</span>
                            <ArrowRight className="h-3.5 w-3.5 shrink-0" strokeWidth={2.2} />
                          </button>
                        </div>
                      )}
                    </>
                  )}
                </section>
              );
            })()}

          {/* Phase 1 → Phase 6 Roadmap */}
          <section className="space-y-2">
            <h2 className="px-0.5 font-mono text-xs font-bold uppercase tracking-wider text-ink-muted">
              Phase 1 → Phase 6
            </h2>

            <ol className="relative space-y-2.5">
              {program.phases.map((phase, idx) => {
                const isLast = idx === program.phases.length - 1;
                const isExpanded = expandedPhase === phase.phaseNumber;
                const phaseWeeks = program.weeks.filter(
                  (w) => w.phaseNumber === phase.phaseNumber
                );
                const containsCurrent =
                  currentWeek >= phase.weekStart && currentWeek <= phase.weekEnd;
                const isFuturePhase = phase.phaseNumber > activePhaseNum;

                const gatesDone = phase.graduationGates.filter((g) => {
                  const manual = Boolean(gateChecks[g.id]);
                  const auto =
                    !isFuturePhase &&
                    isGateMet(g, profile.evaluations[g.skillId], profile.benchmarks);
                  return manual || auto;
                }).length;

                const phaseSkillId: SkillId =
                  phase.graduationGates[0]?.skillId ?? profile.primaryGoal;
                const isFlagshipSkill =
                  phaseSkillId === 'hspu' ||
                  phaseSkillId === 'press_hs' ||
                  phaseSkillId === 'front_lever' ||
                  phaseSkillId === 'planche' ||
                  phaseSkillId === 'muscle_up';
                const phaseBottleneck = isFlagshipSkill
                  ? getBottleneckOption(
                      phaseSkillId,
                      getActiveBottleneck(profile, phaseSkillId)
                    )
                  : null;
                const targetSkillRung =
                  profile.evaluations[phaseSkillId]?.currentRung ?? 0;

                const getComparedRx = (
                  weekIdx: number
                ): ExercisePrescription | undefined => {
                  const w = phaseWeeks[weekIdx];
                  if (!w) return undefined;
                  if (waveTab === 'c_block') {
                    const baDay = Object.values(w.days).find(
                      (d) => d.slotType === 'ba_a' || d.slotType === 'ba_b'
                    );
                    return baDay?.prescriptions.find((p) => p.pairGroup === 'C');
                  }
                  const day = Object.values(w.days).find((d) => d.slotType === waveTab);
                  return day?.prescriptions[0];
                };

                const anchorLabel = getComparedRx(0)?.name ?? 'Primary Pattern';

                return (
                  <li key={phase.phaseNumber} className="relative pl-8">
                    {!isLast && (
                      <span
                        aria-hidden="true"
                        className={`absolute bottom-[-12px] left-[11px] top-8 w-[2px] ${
                          phase.phaseNumber < activePhaseNum
                            ? 'bg-done/55'
                            : containsCurrent
                              ? 'bg-deload/65'
                              : 'bg-border-dim'
                        }`}
                      />
                    )}

                    <span
                      aria-hidden="true"
                      className={`absolute left-0 top-3 flex h-6 w-6 items-center justify-center rounded-full border font-mono text-xs font-bold ${
                        phase.phaseNumber < activePhaseNum
                          ? 'border-done bg-done/20 text-done'
                          : containsCurrent
                            ? 'border-deload bg-deload/20 text-deload ring-2 ring-deload/30'
                            : 'border-border-dim bg-surface text-ink-dim'
                      }`}
                    >
                      {phase.phaseNumber < activePhaseNum ? (
                        <Check className="h-3.5 w-3.5" strokeWidth={2.8} />
                      ) : isFuturePhase ? (
                        <Lock className="h-3 w-3" strokeWidth={2.4} />
                      ) : (
                        phase.phaseNumber
                      )}
                    </span>

                    {isFuturePhase ? (
                      <article
                        aria-label={`${phase.title} locked`}
                        className="rounded-2xl border border-dashed border-border-dim bg-surface/55 px-3.5 py-3 opacity-80"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <Lock className="h-3.5 w-3.5 shrink-0 text-ink-dim" />
                              <span className="truncate text-sm font-bold text-ink-muted">
                                Phase {phase.phaseNumber} · Locked
                              </span>
                            </div>
                            <p className="mt-1 text-xs text-ink-dim">
                              Pass Phase {phase.phaseNumber - 1} Graduation Gates to unlock Weeks {phase.weekStart}–{phase.weekEnd}
                            </p>
                          </div>
                          <span className="shrink-0 rounded-md border border-border-dim bg-canvas/70 px-2 py-0.5 font-mono text-xs text-ink-dim">
                            W{phase.weekStart}–W{phase.weekEnd}
                          </span>
                        </div>
                      </article>
                    ) : (
                    <article
                      className={`overflow-hidden rounded-2xl transition ${
                        containsCurrent
                          ? 'active-focus-glow'
                          : 'matte-panel'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          tickHaptic(12);
                          setExpandedPhase((prev) =>
                            prev === phase.phaseNumber ? -1 : phase.phaseNumber
                          );
                        }}
                        aria-expanded={isExpanded}
                        className="flex min-h-[60px] w-full items-start justify-between gap-2 px-3.5 py-2.5 text-left transition active:bg-surface-raised"
                      >
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-sm font-bold leading-snug text-ink">
                              {phase.title}
                            </span>
                            {containsCurrent && (
                              <span className="rounded border border-sa/45 bg-sa/14 px-1.5 py-0.5 font-mono text-xs font-bold uppercase leading-none text-sa">
                                Active
                              </span>
                            )}
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5 font-mono text-xs text-ink-dim tabular-nums">
                            <span>
                              W{phase.weekStart}–W{phase.weekEnd}
                            </span>
                            <span>·</span>
                            <span className="text-sa">
                              {SKILL_LADDERS[phaseSkillId]?.shortName} R{targetSkillRung}
                            </span>
                            <span>·</span>
                            <span>
                              Gates {gatesDone}/{phase.graduationGates.length}
                            </span>
                          </div>
                        </div>
                        {isExpanded ? (
                          <ChevronUp className="mt-1 h-4 w-4 shrink-0 text-ink-muted" />
                        ) : (
                          <ChevronDown className="mt-1 h-4 w-4 shrink-0 text-ink-muted" />
                        )}
                      </button>

                      {phaseBottleneck && (
                        <div className="border-t border-border-dim/70 bg-canvas/35 px-3.5 py-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              tickHaptic(12);
                              onJumpToSkillMap(phaseSkillId);
                            }}
                            className="flex min-h-[44px] w-full items-center justify-between gap-2 rounded-lg border border-ba/35 bg-ba/10 px-2.5 text-left text-xs font-semibold text-ba transition hover:bg-ba/16 active:scale-[0.98]"
                          >
                            <span className="flex min-w-0 items-center gap-1.5">
                              <Crosshair className="h-3.5 w-3.5 shrink-0" strokeWidth={2.2} />
                              <span className="truncate">
                                Fix focus: {phaseBottleneck.shortLabel}
                              </span>
                            </span>
                            <ChevronRight className="h-3.5 w-3.5 shrink-0" />
                          </button>
                        </div>
                      )}

                      {isExpanded && (
                        <div className="space-y-3 border-t border-border-dim bg-canvas/55 p-3.5">
                          <p className="text-xs leading-snug text-ink-muted">
                            {formatPlainText(phase.focusSummary)}
                          </p>

                          {/* Week Selector Pills */}
                          <div className="grid grid-cols-4 gap-1.5">
                            {phaseWeeks.map((week) => {
                              const isCurrent = week.weekNumber === currentWeek;
                              const style = WAVE_STYLE[week.waveStage];
                              const shortLabel =
                                week.waveStage === 'deload'
                                  ? 'Deload'
                                  : getPlainWaveLabel(week.waveStage);
                              return (
                                <button
                                  key={week.weekNumber}
                                  type="button"
                                  onClick={() => {
                                    tickHaptic(12);
                                    onSelectWeek(week.weekNumber);
                                  }}
                                  aria-pressed={isCurrent}
                                  className={`flex min-h-[50px] flex-col items-center justify-center gap-0.5 rounded-xl border px-1 font-mono transition active:scale-[0.96] ${
                                    isCurrent
                                      ? week.isDeload
                                        ? 'border-deload bg-deload/22 text-deload ring-1 ring-deload/50'
                                        : 'border-sa bg-sa/18 text-sa ring-1 ring-sa/40'
                                      : style.badgeClass
                                  }`}
                                >
                                  <span className="text-xs font-bold tabular-nums">
                                    W{week.weekNumber}
                                  </span>
                                  <span className="text-xs font-semibold leading-none opacity-90">
                                    {shortLabel}
                                  </span>
                                </button>
                              );
                            })}
                          </div>

                          {/* W1 → W2 → W3 → W4 Wave Table */}
                          <div className="rounded-xl border border-border-dim bg-surface/85 p-2.5">
                            <div className="mb-2 flex flex-wrap items-center gap-1.5">
                              {WAVE_COMPARE_TABS.map((tab) => {
                                const active = waveTab === tab.id;
                                return (
                                  <button
                                    key={tab.id}
                                    type="button"
                                    onClick={() => {
                                      tickHaptic(12);
                                      setWaveTab(tab.id);
                                    }}
                                    aria-pressed={active}
                                    className={`min-h-[44px] rounded-lg border px-2.5 text-xs font-bold transition active:scale-[0.96] ${
                                      active
                                        ? 'border-sa bg-sa/18 text-sa'
                                        : 'border-border-dim bg-canvas/75 text-ink-dim hover:text-ink'
                                    }`}
                                  >
                                    {tab.label}
                                  </button>
                                );
                              })}
                            </div>

                            <div className="mb-2 text-xs font-bold text-ink-muted">
                              {anchorLabel}
                            </div>
                            <div className="space-y-1.5">
                              {phaseWeeks.map((week, wIdx) => {
                                const rx = getComparedRx(wIdx);
                                const style = WAVE_STYLE[week.waveStage];
                                return (
                                  <div
                                    key={week.weekNumber}
                                    className="rounded-lg border border-border-dim bg-canvas/75 px-2.5 py-2"
                                  >
                                    <div className="flex items-center justify-between gap-2">
                                      <span
                                        className={`rounded border px-1.5 py-0.5 font-mono text-xs font-bold leading-none ${style.badgeClass}`}
                                      >
                                        W{week.weekNumber} · {getPlainWaveLabel(week.waveStage)}
                                      </span>
                                      <span className="truncate font-mono text-xs font-bold text-ink tabular-nums">
                                        {rx?.setsReps ??
                                          `${Math.round(week.volumeMultiplier * 100)}% sets`}
                                      </span>
                                    </div>
                                    <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-ink-dim">
                                      <span>
                                        {rx?.tempoOrHold
                                          ? formatPlainTempo(rx.tempoOrHold)
                                          : week.waveTitle}
                                      </span>
                                      {rx?.intensity && (
                                        <span>· {formatPlainEffort(rx.intensity)}</span>
                                      )}
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          </div>

                          {/* Week 4 Deload & Gate Test Mode + Pass/Fail Criteria */}
                          {phase.graduationGates.length > 0 && (
                            <div
                              className={`space-y-2 rounded-xl border p-2.5 ${
                                currentWeek === phase.weekEnd
                                  ? 'border-deload/55 bg-deload/8'
                                  : 'border-border-dim bg-surface/85'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span
                                  className={`font-mono text-xs font-bold uppercase tracking-wider ${
                                    currentWeek === phase.weekEnd ? 'text-deload' : 'text-ink-dim'
                                  }`}
                                >
                                  {currentWeek === phase.weekEnd
                                    ? 'Week 4 Gate Test Mode'
                                    : 'Pass Gates'}
                                </span>
                                <span className="font-mono text-xs font-semibold text-ink-muted tabular-nums">
                                  {gatesDone}/{phase.graduationGates.length} Passed
                                </span>
                              </div>
                              {phase.graduationGates.map((gate) => {
                                const autoMet = isGateMet(
                                  gate,
                                  profile.evaluations[gate.skillId],
                                  profile.benchmarks
                                );
                                const manualChecked = Boolean(gateChecks[gate.id]);
                                const resolved = autoMet || manualChecked;
                                const currentRung =
                                  profile.evaluations[gate.skillId]?.currentRung ?? 0;
                                const canGraduate = resolved && currentRung < gate.toRung;

                                return (
                                  <div
                                    key={gate.id}
                                    className={`space-y-1.5 rounded-lg border px-2.5 py-2 ${
                                      resolved
                                        ? 'border-done/45 bg-done/10'
                                        : 'border-border-dim bg-canvas/70'
                                    }`}
                                  >
                                    <button
                                      type="button"
                                      onClick={() => {
                                        tickHaptic(12);
                                        onToggleGateCheck(gate.id);
                                      }}
                                      aria-pressed={manualChecked}
                                      className="flex min-h-[44px] w-full items-start justify-between gap-2.5 py-1 text-left active:opacity-80"
                                    >
                                      <span className="flex min-w-0 flex-1 items-start gap-2.5">
                                        <span
                                          className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded border ${
                                            resolved
                                              ? 'border-done bg-done/25 text-done'
                                              : 'border-border-dim bg-surface text-transparent'
                                          }`}
                                        >
                                          <Check className="h-3.5 w-3.5" strokeWidth={2.8} />
                                        </span>
                                        <span
                                          className={`min-w-0 flex-1 text-xs leading-snug ${
                                            resolved ? 'text-done' : 'text-ink-muted'
                                          }`}
                                        >
                                          {formatPlainText(gate.criterion)}
                                          {autoMet ? ' (Auto-met)' : ''}
                                        </span>
                                      </span>
                                      <span
                                        className={`shrink-0 rounded px-1.5 py-0.5 font-mono text-xs font-bold ${
                                          resolved
                                            ? 'bg-done/20 text-done'
                                            : 'bg-surface-raised text-ink-dim'
                                        }`}
                                      >
                                        {resolved ? 'PASS' : 'TEST'}
                                      </span>
                                    </button>

                                    {canGraduate && (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          tickHaptic(12);
                                          onGraduateSkill(gate.skillId, gate.toRung);
                                        }}
                                        className="flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-lg border border-done/50 bg-canvas/85 px-3 text-xs font-bold text-done transition hover:bg-done/15 active:scale-[0.98]"
                                      >
                                        <span>
                                          Mark Gate Passed → Upgrade{' '}
                                          {SKILL_LADDERS[gate.skillId]?.shortName}
                                        </span>
                                        <ArrowRight
                                          className="h-3.5 w-3.5"
                                          strokeWidth={2.3}
                                        />
                                      </button>
                                    )}
                                  </div>
                                );
                              })}

                              {/* Glowing Unlock Button when ALL active-phase gates pass */}
                              {phase.phaseNumber === activePhaseNum &&
                                phase.phaseNumber < 6 &&
                                gatesDone === phase.graduationGates.length && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      tickHaptic(12);
                                      onOpenWeekInToday(phase.weekEnd + 1);
                                    }}
                                    className="gate-unlock-glow flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-done/20 px-4 text-sm font-bold text-done transition hover:bg-done/28 active:scale-[0.98]"
                                  >
                                    <Sparkles className="h-4 w-4" strokeWidth={2.3} />
                                    <span>Start Phase {phase.phaseNumber + 1}</span>
                                    <ArrowRight className="h-4 w-4" strokeWidth={2.3} />
                                  </button>
                                )}
                            </div>
                          )}
                        </div>
                      )}
                    </article>
                    )}
                  </li>
                );
              })}
            </ol>
          </section>
        </div>
      )}

      {/* ─── GOALS & SETUP TAB ─── */}
      {subTab === 'goals' && (
        <div className="space-y-3.5">
          {onApplyHspuBlueprint && (
            <button
              type="button"
              onClick={() => {
                tickHaptic(12);
                onApplyHspuBlueprint();
              }}
              className="matte-panel flex min-h-[48px] w-full items-center justify-between rounded-2xl px-3.5 py-2.5 text-left transition hover:border-sa/40 active:scale-[0.98]"
            >
              <div className="min-w-0">
                <p className="text-sm font-bold text-ink">HSPU + Press Blueprint</p>
                <p className="text-xs text-ink-dim">1-tap reset to recommended 24-week setup</p>
              </div>
              <span className="shrink-0 font-mono text-xs font-bold text-sa">Apply</span>
            </button>
          )}
          {/* Quick Equipment Profile Switch */}
          <section className="space-y-2.5 rounded-xl border border-border-dim bg-surface p-3.5">
            <div>
              <h2 className="text-sm font-bold text-ink">Training Location</h2>
              <p className="text-xs text-ink-muted">
                Switch anytime (also in the top header bar).
              </p>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  tickHaptic(12);
                  onSetEquipmentProfileMode('gym');
                }}
                aria-pressed={equipmentProfileMode === 'gym'}
                className={`flex min-h-[52px] flex-col items-center justify-center gap-1 rounded-xl border px-2 text-xs font-bold transition active:scale-[0.97] ${
                  equipmentProfileMode === 'gym'
                    ? 'border-sa bg-sa/18 text-sa'
                    : 'border-border-dim bg-canvas/80 text-ink-muted hover:text-ink'
                }`}
              >
                <Dumbbell className="h-4 w-4" strokeWidth={2.2} />
                <span>Gym + Low Parallettes</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  tickHaptic(12);
                  onSetEquipmentProfileMode('home');
                }}
                aria-pressed={equipmentProfileMode === 'home'}
                className={`flex min-h-[52px] flex-col items-center justify-center gap-1 rounded-xl border px-2 text-xs font-bold transition active:scale-[0.97] ${
                  equipmentProfileMode === 'home'
                    ? 'border-football bg-football/18 text-football'
                    : 'border-border-dim bg-canvas/80 text-ink-muted hover:text-ink'
                }`}
              >
                <Home className="h-4 w-4" strokeWidth={2.2} />
                <span>Home Parallettes Only</span>
              </button>
            </div>
          </section>

          {/* Curated Tracks */}
          <section className="rounded-xl border border-border-dim bg-surface p-3.5">
            <div className="mb-2 flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <Sparkles className="h-3.5 w-3.5 shrink-0 text-sa" strokeWidth={2.2} />
                <h2 className="font-mono text-xs font-bold uppercase tracking-wider text-ink-muted">
                  Starter Presets
                </h2>
              </div>
              <span className="text-xs text-ink-dim">1-tap setup</span>
            </div>

            <div className="flex gap-2 overflow-x-auto pb-1 overscroll-x-contain">
              {CURATED_TRACKS.map((track) => {
                const isActive = activeTrack?.id === track.id;
                return (
                  <button
                    key={track.id}
                    type="button"
                    onClick={() => {
                      tickHaptic(12);
                      onApplyCuratedTrack(track);
                    }}
                    aria-pressed={isActive}
                    className={`flex min-h-[44px] shrink-0 items-center whitespace-nowrap rounded-xl border px-3 text-xs font-bold transition active:scale-[0.96] ${
                      isActive
                        ? 'border-sa bg-sa/18 text-sa'
                        : 'border-border-dim bg-canvas/80 text-ink-muted hover:border-sa/40 hover:text-ink'
                    }`}
                  >
                    {track.shortLabel}
                  </button>
                );
              })}
            </div>
            {activeTrack && (
              <p className="mt-2 text-xs leading-snug text-ink-muted">
                <span className="font-semibold text-ink">{activeTrack.name}:</span>{' '}
                {activeTrack.description}
              </p>
            )}
          </section>

          {/* Primary / Secondary / Supporting Roles */}
          <section className="space-y-3.5 rounded-xl border border-border-dim bg-surface p-3.5">
            <div>
              <div className="mb-1.5 font-mono text-xs font-bold uppercase tracking-wider text-ink-dim">
                Primary Goal
              </div>
              <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
                {PRIMARY_GOALS.map((g) => {
                  const active = profile.primaryGoal === g.id;
                  return (
                    <button
                      key={g.id}
                      type="button"
                      onClick={() => {
                        tickHaptic(12);
                        onChangePrimaryGoal(g.id);
                      }}
                      aria-pressed={active}
                      className={`min-h-[44px] rounded-xl border px-2 text-xs font-bold transition active:scale-[0.97] ${
                        active
                          ? 'border-sa bg-sa/18 text-sa'
                          : 'border-border-dim bg-canvas/80 text-ink-muted hover:text-ink'
                      }`}
                    >
                      {g.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <div className="mb-1.5 font-mono text-xs font-bold uppercase tracking-wider text-ink-dim">
                Secondary Goal
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    tickHaptic(12);
                    onChangeSecondaryGoal(undefined);
                  }}
                  aria-pressed={!profile.secondaryGoal}
                  className={`min-h-[44px] rounded-xl border px-2 text-xs font-semibold transition active:scale-[0.97] ${
                    !profile.secondaryGoal
                      ? 'border-ba bg-ba/18 text-ba'
                      : 'border-border-dim bg-canvas/80 text-ink-muted hover:text-ink'
                  }`}
                >
                  None
                </button>
                {PRIMARY_GOALS.map((g) => {
                  const isPrimary = profile.primaryGoal === g.id;
                  const active = profile.secondaryGoal === g.id;
                  return (
                    <button
                      key={g.id}
                      type="button"
                      disabled={isPrimary}
                      onClick={() => {
                        tickHaptic(12);
                        onChangeSecondaryGoal(g.id);
                      }}
                      aria-pressed={active}
                      className={`min-h-[44px] rounded-xl border px-2 text-xs font-semibold transition active:scale-[0.97] disabled:opacity-30 ${
                        active
                          ? 'border-ba bg-ba/18 text-ba'
                          : 'border-border-dim bg-canvas/80 text-ink-muted hover:text-ink'
                      }`}
                    >
                      {g.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="border-t border-border-dim pt-3">
              <div className="mb-2 font-mono text-xs font-bold uppercase tracking-wider text-ink-dim">
                Other Skills (Maintenance / GtG)
              </div>
              <div className="space-y-1.5">
                {remainingSkills.map((skillId) => {
                  const ladder = SKILL_LADDERS[skillId];
                  const currentRole = profile.goals[skillId]?.role ?? 'off';
                  return (
                    <div
                      key={skillId}
                      className="flex items-center justify-between gap-2 rounded-xl border border-border-dim bg-canvas/75 px-3 py-1.5"
                    >
                      <span className="min-w-0 truncate text-xs font-semibold text-ink">
                        {ladder.shortName}
                      </span>
                      <div className="flex shrink-0 items-center gap-1">
                        {ROLE_OPTIONS.map((opt) => {
                          const active = currentRole === opt.role;
                          return (
                            <button
                              key={opt.role}
                              type="button"
                              onClick={() => {
                                tickHaptic(12);
                                onChangeSkillRole(skillId, opt.role);
                              }}
                              aria-pressed={active}
                              className={`min-h-[44px] min-w-[48px] rounded-lg border px-2 text-xs font-bold transition active:scale-[0.96] ${
                                active
                                  ? opt.role === 'gtg'
                                    ? 'border-gtg/60 bg-gtg/18 text-gtg'
                                    : opt.role === 'maintenance'
                                      ? 'border-sa/55 bg-sa/15 text-sa'
                                      : 'border-ink-dim/70 bg-surface-raised text-ink'
                                  : 'border-border-dim bg-surface text-ink-dim hover:text-ink-muted'
                              }`}
                            >
                              {opt.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </section>

          {/* Equipment Toggles (Rings excluded by default) */}
          <section className="rounded-xl border border-border-dim bg-surface p-3.5">
            <div className="mb-3 flex items-center gap-2">
              <Wrench className="h-4 w-4 text-sa" strokeWidth={2} />
              <div>
                <h2 className="text-sm font-bold text-ink">Gym Equipment Checklist</h2>
                <p className="text-xs text-ink-dim">
                  Changes rebuild all 6 phases right away.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              {EQUIPMENT_TOGGLES.map((eq) => {
                const active = profile.equipmentAvailable.includes(eq.tag);
                return (
                  <button
                    key={eq.tag}
                    type="button"
                    onClick={() => {
                      tickHaptic(12);
                      onToggleEquipment(eq.tag);
                    }}
                    aria-pressed={active}
                    className={`flex min-h-[44px] items-center justify-between gap-2 rounded-xl border px-3 text-xs font-semibold transition active:scale-[0.97] ${
                      active
                        ? 'border-done/50 bg-done/12 text-done'
                        : 'border-border-dim bg-canvas/80 text-ink-dim hover:text-ink-muted'
                    }`}
                  >
                    <span>{eq.label}</span>
                    {active ? (
                      <Check className="h-4 w-4 shrink-0" strokeWidth={2.5} />
                    ) : (
                      <span className="h-3.5 w-3.5 rounded-sm border border-ink-dim/60" />
                    )}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => {
                tickHaptic(12);
                onToggleEquipment('rings');
              }}
              aria-pressed={hasRings}
              className={`mt-3 flex min-h-[56px] w-full items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-left transition active:scale-[0.98] ${
                hasRings
                  ? 'border-done/50 bg-done/12 text-done'
                  : 'border-deload/40 bg-canvas/85 text-ink hover:border-sa/50'
              }`}
            >
              <div className="min-w-0">
                <div className="text-sm font-bold leading-snug">Rings (optional)</div>
                <div
                  className={`text-xs leading-snug ${
                    hasRings ? 'text-done/90' : 'text-ink-muted'
                  }`}
                >
                  {hasRings
                    ? 'On — ring exercises unlocked'
                    : 'Off by default — turn on if you own rings'}
                </div>
              </div>
              <span
                className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md border ${
                  hasRings
                    ? 'border-done bg-done/25 text-done'
                    : 'border-ink-dim/70 bg-surface text-transparent'
                }`}
              >
                <Check className="h-4 w-4" strokeWidth={2.6} />
              </span>
            </button>
          </section>
        </div>
      )}
    </div>
  );
}

export default PlanView;
