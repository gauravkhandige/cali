import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  CURATED_TRACKS,
  DEFAULT_ATHLETE_PROFILE,
  DEFAULT_GTG_ITEMS,
  FOOTBALL_TEMPLATES,
  PM_PHYSIO_CHECKLIST,
  WARMUP_PRIME,
} from '../../data/defaults';
import { EXERCISE_DB } from '../../data/exerciseDb';
import { SKILL_LADDERS, SKILL_LADDER_ORDER } from '../../data/skillLadders';
import {
  HOW_TO_USE_SECTIONS,
  HSPU_24WEEK_LADDER,
  HSPU_ADJUSTMENT_EXAMPLES,
  HSPU_PHASE1_WAVE,
  HSPU_WEEK_BLUEPRINT,
} from '../../data/guideData';
import {
  formatPlainEffort,
  formatPlainTempo,
  formatPlainText,
  getPlainSessionTitle,
} from '../../utils/plainEnglish';
import { compileProgram } from '../programCompiler';
import type {
  AthleteProfile,
  DayIndex,
  DaySlotType,
  DiagramFrame,
  EquipmentTag,
  ExerciseDef,
  GoalRole,
  IntensityMode,
  Point,
  PrimaryGoalId,
  SkillId,
} from '../../types/training';

const ROOT_DIR = resolve(process.cwd());
const SRC_DIR = resolve(ROOT_DIR, 'src');

const ALL_GOALS: PrimaryGoalId[] = ['hspu', 'press_hs', 'front_lever', 'planche', 'muscle_up'];
const ALL_INTENSITY_MODES: IntensityMode[] = ['full', 'moderate', 'cervical_safe'];
const ALL_DAYS: DayIndex[] = [0, 1, 2, 3, 4, 5, 6];

const NEW_12_IDS = [
  'ring_support_rto',
  'ring_dip',
  'ring_pushup_rto',
  'ring_pelican_neg',
  'scapula_pushup',
  'lsit_parallettes',
  'hollow_body_rock',
  'dragon_flag_neg',
  'pl_tuck_pushup',
  'hspu_banded',
  'thoracic_extension_bench',
  'jefferson_curl',
];

const AIRBORNE_FRAME_ALLOWLIST = new Set(['fb_pogo_hops:0']);
const CONTACT_EPS = 1.0;
const PARALLETTE_Y = 92;

const FORBIDDEN_SOURCE_PATTERNS: Array<{ label: string; regex: RegExp }> = [
  { label: 'TimerDrawer', regex: /\bTimerDrawer\b/ },
  { label: 'SettingsModal', regex: /\bSettingsModal\b/ },
  { label: 'audioHaptics', regex: /\baudioHaptics\b/ },
  { label: 'AudioContext', regex: /\bAudioContext\b/ },
  { label: 'webkitAudioContext', regex: /\bwebkitAudioContext\b/ },
  { label: 'wakeLock', regex: /\bwakeLock\b/ },
  { label: 'requestWakeLock', regex: /\brequestWakeLock\b/ },
  { label: 'releaseWakeLock', regex: /\breleaseWakeLock\b/ },
  { label: 'playCountdown', regex: /\bplayCountdown/ },
  { label: 'playHoldTick', regex: /\bplayHoldTick/ },
  { label: 'playRestComplete', regex: /\bplayRestComplete/ },
  { label: 'autoStartRestTimer', regex: /\bautoStartRestTimer\b/ },
  { label: 'audioMuted', regex: /\baudioMuted\b/ },
  { label: 'restSec', regex: /\brestSec\b/ },
  { label: 'stopwatch', regex: /\bstopwatch\b/i },
  { label: 'setInterval', regex: /\bsetInterval\b/ },
  { label: 'AnalyticsCharts', regex: /\bAnalyticsCharts\b/ },
  { label: 'Heatmap', regex: /\bHeatmap\b/ },
  { label: 'SkillRadar', regex: /\bSkillRadar\b/ },
  { label: 'SkillClimbChart', regex: /\bSkillClimbChart\b/ },
  { label: 'setLogInfo', regex: /\bsetLogInfo\b/ },
  { label: 'evaluationHistory', regex: /\bevaluationHistory\b/ },
  { label: 'sessionFeel', regex: /\bsessionFeel\b/ },
  { label: 'sessionFeedback', regex: /\bsessionFeedback\b/ },
  { label: 'exportLogsCsv', regex: /\bexportLogsCsv\b/ },
  { label: 'exportProgramMarkdown', regex: /\bexportProgramMarkdown\b/ },
];

const REMOVED_FILES = [
  'src/components/TimerDrawer.tsx',
  'src/components/SettingsModal.tsx',
  'src/components/AnalyticsCharts.tsx',
  'src/utils/audioHaptics.ts',
  'src/views/WorkoutView.tsx',
  'src/views/ProgramView.tsx',
  'src/views/EvaluateView.tsx',
  'src/views/GtGHubView.tsx',
  'src/views/BlueprintView.tsx',
  'src/views/DiagnoseView.tsx',
  'src/views/TodayPlanView.tsx',
  'src/views/EvaluateGatesView.tsx',
  'src/views/RoadmapConfigView.tsx',
  'src/views/FootballModuleView.tsx',
];

function dist(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function makeProfile(primaryGoal: PrimaryGoalId, intensityMode: IntensityMode): AthleteProfile {
  return {
    ...DEFAULT_ATHLETE_PROFILE,
    primaryGoal,
    intensityMode,
    goals: { ...DEFAULT_ATHLETE_PROFILE.goals },
    equipmentAvailable: [...DEFAULT_ATHLETE_PROFILE.equipmentAvailable],
    footballDays: [...DEFAULT_ATHLETE_PROFILE.footballDays],
    benchmarks: { ...DEFAULT_ATHLETE_PROFILE.benchmarks },
    evaluations: { ...DEFAULT_ATHLETE_PROFILE.evaluations },
  };
}

function isOnRectTop(p: Point, rect: { x: number; y: number; w: number; h: number }): boolean {
  return (
    Math.abs(p.y - rect.y) <= CONTACT_EPS &&
    p.x >= rect.x - 2 &&
    p.x <= rect.x + rect.w + 2
  );
}

function isOnSupportSurface(ex: ExerciseDef, p: Point, isWrist = false): boolean {
  const groundY = ex.diagram.groundY;
  const props = ex.diagram.props;

  if (Math.abs(p.y - groundY) <= CONTACT_EPS) return true;
  if (props?.barY !== undefined && Math.abs(p.y - props.barY) <= CONTACT_EPS) return true;
  if (props?.parallettes && Math.abs(p.y - PARALLETTE_Y) <= CONTACT_EPS) return true;
  if (props?.rings && isWrist && p.y > (props.rings.anchorY ?? 0) && p.y < groundY) return true;
  if (props?.box && isOnRectTop(p, props.box)) return true;
  if (props?.bench && isOnRectTop(p, props.bench)) return true;
  return false;
}

function frameHasContact(ex: ExerciseDef, frame: DiagramFrame): boolean {
  const j = frame.joints;
  if (ex.id === 'hollow_body_rock' && j.hip.y >= 99.5 && j.hip.y <= 102) return true;
  const wrists: Point[] = [j.wrist, ...(j.backWrist ? [j.backWrist] : [])];
  if (wrists.some((pt) => isOnSupportSurface(ex, pt, true))) return true;
  const others: Point[] = [
    j.ankle,
    j.hip,
    j.knee,
    ...(j.backAnkle ? [j.backAnkle] : []),
    ...(j.backHip ? [j.backHip] : []),
    ...(j.backKnee ? [j.backKnee] : []),
  ];
  return others.some((pt) => isOnSupportSurface(ex, pt, false));
}

function maxJointDelta(f0: DiagramFrame, f1: DiagramFrame): number {
  const keys: Array<keyof DiagramFrame['joints']> = [
    'head',
    'neck',
    'shoulder',
    'elbow',
    'wrist',
    'hip',
    'knee',
    'ankle',
    'backShoulder',
    'backElbow',
    'backWrist',
    'backHip',
    'backKnee',
    'backAnkle',
  ];
  let best = 0;
  for (const k of keys) {
    const a = f0.joints[k];
    const b = f1.joints[k];
    if (a && b) {
      best = Math.max(best, dist(a, b));
    }
  }
  return best;
}

function collectNonTestSourceFiles(dir: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(dir)) {
    const fullPath = join(dir, entry);
    const st = statSync(fullPath);
    if (st.isDirectory()) {
      if (entry === '__tests__') continue;
      files.push(...collectNonTestSourceFiles(fullPath));
    } else if ((entry.endsWith('.ts') || entry.endsWith('.tsx')) && !entry.endsWith('.test.ts')) {
      files.push(fullPath);
    }
  }
  return files;
}

describe('referential, biomechanical, and zero-timer architecture integrity', () => {
  it('contains all 112 canonical exercises (incl. the 12 new Wave 2 upgrades) in EXERCISE_DB', () => {
    expect(Object.keys(EXERCISE_DB).length).toBe(112);
    for (const id of NEW_12_IDS) {
      expect(EXERCISE_DB[id], `missing canonical exercise ${id}`).toBeDefined();
    }
  });

  it('resolves 100% of exerciseId, restMobilityExerciseId, cervicalSafeSwapId, and altSwapIds references (no self-refs)', () => {
    const missing: string[] = [];
    const selfRefs: string[] = [];

    const check = (id: string | undefined, source: string) => {
      if (!id) return;
      if (!EXERCISE_DB[id]) {
        missing.push(`${source} -> ${id}`);
      }
    };

    for (const goal of ALL_GOALS) {
      for (const mode of ALL_INTENSITY_MODES) {
        const program = compileProgram(makeProfile(goal, mode));
        for (const week of program.weeks) {
          for (const dayIndex of ALL_DAYS) {
            const day = week.days[dayIndex];
            const sections = [
              { name: 'warmup', items: day.warmup ?? [] },
              { name: 'prescriptions', items: day.prescriptions },
              { name: 'cooldown', items: day.cooldown ?? [] },
            ];
            for (const sec of sections) {
              for (const rx of sec.items) {
                const ctx = `${goal}/${mode}/w${week.weekNumber}/d${dayIndex}/${sec.name}/${rx.id}`;
                check(rx.exerciseId, `${ctx}.exerciseId`);
                check(rx.restMobilityExerciseId, `${ctx}.restMobilityExerciseId`);
              }
            }
          }
        }
      }
    }

    for (const item of DEFAULT_GTG_ITEMS) {
      check(item.exerciseId, `DEFAULT_GTG_ITEMS.${item.id}`);
    }
    for (const item of WARMUP_PRIME) {
      check(item.exerciseId, `WARMUP_PRIME.${item.id}`);
      check(item.restMobilityExerciseId, `WARMUP_PRIME.${item.id}.restMob`);
    }
    for (const item of PM_PHYSIO_CHECKLIST) {
      check(item.exerciseId, `PM_PHYSIO_CHECKLIST.${item.id}`);
      check(item.restMobilityExerciseId, `PM_PHYSIO_CHECKLIST.${item.id}.restMob`);
    }
    for (const tpl of FOOTBALL_TEMPLATES) {
      for (const item of tpl.warmup ?? []) {
        check(item.exerciseId, `FOOTBALL_TEMPLATES.${tpl.id}.warmup.${item.id}`);
        check(item.restMobilityExerciseId, `FOOTBALL_TEMPLATES.${tpl.id}.warmup.${item.id}.restMob`);
      }
      for (const item of tpl.prescriptions) {
        check(item.exerciseId, `FOOTBALL_TEMPLATES.${tpl.id}.${item.id}`);
        check(item.restMobilityExerciseId, `FOOTBALL_TEMPLATES.${tpl.id}.${item.id}.restMob`);
      }
    }

    expect(SKILL_LADDER_ORDER).toHaveLength(7);
    for (const skillId of SKILL_LADDER_ORDER) {
      const ladder = SKILL_LADDERS[skillId];
      expect(ladder.rungs).toHaveLength(8);
      for (let r = 0; r <= 7; r++) {
        const rung = ladder.rungs[r];
        expect(rung.rung).toBe(r);
        check(rung.exerciseId, `SKILL_LADDERS.${skillId}[${r}]`);
      }
    }

    for (const [id, ex] of Object.entries(EXERCISE_DB)) {
      if (ex.cervicalSafeSwapId) {
        if (ex.cervicalSafeSwapId === id) selfRefs.push(`${id}.cervicalSafeSwapId`);
        check(ex.cervicalSafeSwapId, `EXERCISE_DB.${id}.cervicalSafeSwapId`);
      }
      for (const altId of ex.altSwapIds ?? []) {
        if (altId === id) selfRefs.push(`${id}.altSwapIds`);
        check(altId, `EXERCISE_DB.${id}.altSwapIds`);
      }
    }

    expect(missing).toEqual([]);
    expect(selfRefs).toEqual([]);
  });

  it('passes strict zero-epsilon metadata, bounds, segments, contact, highlightJoints, and pose delta checks on all 112 exercises (224 frames)', () => {
    const violations: string[] = [];

    for (const [id, ex] of Object.entries(EXERCISE_DB)) {
      if (ex.id !== id) violations.push(`${id}: key mismatch (${ex.id})`);
      if (!ex.name.trim()) violations.push(`${id}: empty name`);
      if (!ex.shortName.trim()) violations.push(`${id}: empty shortName`);
      if (!ex.defaultCue.trim()) violations.push(`${id}: empty defaultCue`);
      if (!ex.keyCue.trim()) violations.push(`${id}: empty keyCue`);
      if (!ex.progressionTrigger.trim()) violations.push(`${id}: empty progressionTrigger`);
      if (!ex.defaultTempoOrHold.trim()) violations.push(`${id}: empty defaultTempoOrHold`);
      if (!ex.defaultIntensity.trim()) violations.push(`${id}: empty defaultIntensity`);
      if (!ex.youtubeQuery.trim()) violations.push(`${id}: empty youtubeQuery`);
      if (ex.setupCues.length === 0 || ex.setupCues.some((c) => !c.trim())) {
        violations.push(`${id}: empty setupCues`);
      }
      if (ex.executionCues.length === 0 || ex.executionCues.some((c) => !c.trim())) {
        violations.push(`${id}: empty executionCues`);
      }
      if (ex.formCues.length === 0 || ex.formCues.some((c) => !c.trim())) {
        violations.push(`${id}: empty formCues`);
      }

      if (ex.diagram.groundY !== 102) {
        violations.push(`${id}: groundY=${ex.diagram.groundY} (expected 102)`);
      }
      if (ex.diagram.frames.length !== 2) {
        violations.push(`${id}: frames.length=${ex.diagram.frames.length} (expected 2)`);
      }

      const [f0, f1] = ex.diagram.frames;
      const hasHighlight =
        (f0.highlightJoints?.length ?? 0) > 0 || (f1.highlightJoints?.length ?? 0) > 0;
      if (!hasHighlight) {
        violations.push(`${id}: empty highlightJoints on both frames`);
      }

      const moveDelta = maxJointDelta(f0, f1);
      if (moveDelta < 4.5) {
        violations.push(`${id}: low pose delta=${moveDelta.toFixed(2)}px (< 4.5px)`);
      }

      for (let fi = 0; fi < ex.diagram.frames.length; fi++) {
        const frame = ex.diagram.frames[fi];
        const j = frame.joints;
        const tag = `${id}[f${fi}]`;

        for (const [jointName, pt] of Object.entries(j)) {
          if (!pt) continue;
          if (!Number.isFinite(pt.x) || !Number.isFinite(pt.y)) {
            violations.push(`${tag}.${jointName}: non-finite (${pt.x}, ${pt.y})`);
            continue;
          }
          if (pt.x < 8 || pt.x > 152 || pt.y < 8 || pt.y > 112) {
            violations.push(`${tag}.${jointName}: out of safe bounds (${pt.x}, ${pt.y})`);
          }
        }

        const checkLen = (name: string, a: Point, b: Point, min: number, max: number) => {
          const d = dist(a, b);
          if (d < min || d > max) {
            violations.push(`${tag}.${name}: len=${d.toFixed(3)} outside [${min}, ${max}]`);
          }
        };

        checkLen('torso', j.shoulder, j.hip, 28, 32);
        checkLen('upperArm', j.shoulder, j.elbow, 16, 18);
        checkLen('forearm', j.elbow, j.wrist, 15, 17);
        checkLen('thigh', j.hip, j.knee, 19, 22);
        checkLen('shin', j.knee, j.ankle, 18, 21);
        checkLen('neck', j.shoulder, j.neck, 4, 6);
        checkLen('head', j.neck, j.head, 5, 7);

        if (j.backElbow) {
          checkLen('backUpperArm', j.backShoulder ?? j.shoulder, j.backElbow, 16, 18);
          if (j.backWrist) {
            checkLen('backForearm', j.backElbow, j.backWrist, 15, 17);
          }
        }
        if (j.backKnee) {
          checkLen('backThigh', j.backHip ?? j.hip, j.backKnee, 19, 22);
          if (j.backAnkle) {
            checkLen('backShin', j.backKnee, j.backAnkle, 18, 21);
          }
        }

        if (!AIRBORNE_FRAME_ALLOWLIST.has(`${id}:${fi}`) && !frameHasContact(ex, frame)) {
          violations.push(
            `${tag}: no limb contact on ground/bar/parallettes/box/bench (wrist=${j.wrist.x},${j.wrist.y}; ankle=${j.ankle.x},${j.ankle.y})`
          );
        }
      }
    }

    expect(violations).toEqual([]);
  });

  it('enforces zero timers, audio, Wake Lock, removed files, PWA safety config, ErrorBoundary, scroll locks, ring fallbacks, and native document scrolling', () => {
    const existingRemoved = REMOVED_FILES.filter((rel) => existsSync(resolve(ROOT_DIR, rel)));
    expect(existingRemoved, 'deleted legacy files must stay removed').toEqual([]);
    expect(existsSync(resolve(ROOT_DIR, 'src/components/ErrorBoundary.tsx'))).toBe(true);

    const viteConfig = readFileSync(resolve(ROOT_DIR, 'vite.config.ts'), 'utf8');
    expect(viteConfig).toContain('navigateFallbackDenylist');
    expect(viteConfig).toContain('sw');
    expect(viteConfig).toMatch(/clientsClaim\s*:\s*true/);
    expect(viteConfig).toMatch(/skipWaiting\s*:\s*true/);
    expect(viteConfig).toMatch(/cleanupOutdatedCaches\s*:\s*true/);
    expect(viteConfig).toMatch(/includeManifestIcons\s*:\s*false/);

    const diagramTsx = readFileSync(resolve(ROOT_DIR, 'src/components/ExerciseDiagram.tsx'), 'utf8');
    expect(diagramTsx).toMatch(/\bbuildFkFrame\b/);
    expect(diagramTsx).toMatch(/\brequestAnimationFrame\b/);
    expect(diagramTsx).not.toMatch(/\blerpJoints\b/);
    expect(diagramTsx).not.toMatch(/\blerpPoint\b/);
    expect(diagramTsx).not.toMatch(/\blerpOptionalPoint\b/);

    const scrollLockSheets = [
      'src/components/ExerciseModal.tsx',
      'src/components/DaySwapperSheet.tsx',
      'src/components/ExerciseLibrarySheet.tsx',
    ];
    for (const rel of scrollLockSheets) {
      const sheetSource = readFileSync(resolve(ROOT_DIR, rel), 'utf8');
      expect(sheetSource, `${rel} must use useBodyScrollLock`).toMatch(/\buseBodyScrollLock\s*\(/);
      expect(sheetSource, `${rel} must have zero ad-hoc style.overflow`).not.toMatch(/style\.overflow\b/);
    }

    const ringExercises = Object.values(EXERCISE_DB).filter((ex) =>
      ex.equipment.includes('rings')
    );
    expect(ringExercises).toHaveLength(5);
    for (const ex of ringExercises) {
      const nonRingFallbacks = (ex.altSwapIds ?? []).filter((altId) => {
        const alt = EXERCISE_DB[altId];
        return alt !== undefined && !alt.equipment.includes('rings');
      });
      expect(
        nonRingFallbacks.length,
        `${ex.id} must have at least one non-ring altSwapIds fallback`
      ).toBeGreaterThanOrEqual(1);
    }

    const sourceFiles = [...collectNonTestSourceFiles(SRC_DIR), resolve(ROOT_DIR, 'index.html')];
    const hits: string[] = [];

    for (const file of sourceFiles) {
      const rel = file.slice(ROOT_DIR.length + 1);
      const content = readFileSync(file, 'utf8');

      for (const rule of FORBIDDEN_SOURCE_PATTERNS) {
        if (rule.regex.test(content)) {
          hits.push(`${rel}: matched forbidden token ${rule.label}`);
        }
      }

      if (rel !== 'src/utils/storage.ts' && /\bminSpacingMinutes\b/.test(content)) {
        hits.push(`${rel}: matched forbidden token minSpacingMinutes`);
      }

      if (
        rel !== 'src/components/ExerciseDiagram.tsx' &&
        /\brequestAnimationFrame\b/.test(content)
      ) {
        hits.push(`${rel}: unexpected requestAnimationFrame`);
      }
    }

    expect(hits).toEqual([]);

    const css = readFileSync(resolve(ROOT_DIR, 'src/index.css'), 'utf8');
    expect(css).toContain('overflow-x: clip');
    expect(css).not.toMatch(/overflow-x\s*:\s*hidden/);
    expect(css).not.toMatch(/overscroll-behavior-y\s*:\s*none/);

    const appTsx = readFileSync(resolve(ROOT_DIR, 'src/App.tsx'), 'utf8');
    expect(appTsx).not.toMatch(/(?<!min-)h-screen\b/);
    expect(appTsx).not.toMatch(/(?<!min-)h-\[100dvh\]/);
    expect(appTsx).not.toMatch(/\bmax-h-screen\b/);
    expect(appTsx).not.toMatch(/\boverflow-x-hidden\b/);
    expect(appTsx).not.toMatch(/\boverflow-hidden\b/);
  });

  describe('useBodyScrollLock', () => {
    const originalDocumentDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'document');

    afterEach(() => {
      vi.doUnmock('react');
      vi.resetModules();
      if (originalDocumentDescriptor) {
        Object.defineProperty(globalThis, 'document', originalDocumentDescriptor);
      } else {
        delete (globalThis as { document?: unknown }).document;
      }
    });

    it('is safe in Node SSR and reference-counts nested locks with resetBodyScrollLock recovery', async () => {
      // Node SSR check (no document)
      delete (globalThis as { document?: unknown }).document;
      const ssrMod = await import('../../hooks/useBodyScrollLock');
      expect(ssrMod.getScrollLockCount()).toBe(0);
      expect(() => ssrMod.resetBodyScrollLock()).not.toThrow();

      // Mocked DOM + synchronous useEffect harness
      const cleanups: Array<() => void> = [];
      vi.resetModules();
      vi.doMock('react', () => ({
        useEffect(effect: () => void | (() => void)) {
          const cleanup = effect();
          if (typeof cleanup === 'function') cleanups.push(cleanup);
        },
      }));

      const mockDoc = {
        documentElement: { style: { overflow: 'auto' } },
        body: { style: { overflow: 'clip' } },
      };
      Object.defineProperty(globalThis, 'document', {
        value: mockDoc,
        configurable: true,
        writable: true,
      });

      const { useBodyScrollLock, getScrollLockCount, resetBodyScrollLock } = await import(
        '../../hooks/useBodyScrollLock'
      );

      // Unlocked call is a no-op
      useBodyScrollLock(false);
      expect(getScrollLockCount()).toBe(0);
      expect(mockDoc.body.style.overflow).toBe('clip');

      // 0 -> 1 -> 2 lock acquisitions capture original values once
      useBodyScrollLock(true);
      expect(getScrollLockCount()).toBe(1);
      expect(mockDoc.documentElement.style.overflow).toBe('hidden');
      expect(mockDoc.body.style.overflow).toBe('hidden');

      useBodyScrollLock(true);
      expect(getScrollLockCount()).toBe(2);

      // Out-of-order release 2 -> 1 stays locked
      const releaseSecond = cleanups.pop()!;
      releaseSecond();
      expect(getScrollLockCount()).toBe(1);
      expect(mockDoc.body.style.overflow).toBe('hidden');

      // Final release 1 -> 0 restores original overflows
      const releaseFirst = cleanups.pop()!;
      releaseFirst();
      expect(getScrollLockCount()).toBe(0);
      expect(mockDoc.documentElement.style.overflow).toBe('auto');
      expect(mockDoc.body.style.overflow).toBe('clip');

      // Over-release clamps at 0
      releaseFirst();
      expect(getScrollLockCount()).toBe(0);

      // resetBodyScrollLock clears leaked nested locks and restores originals
      mockDoc.documentElement.style.overflow = 'visible';
      mockDoc.body.style.overflow = '';
      useBodyScrollLock(true);
      useBodyScrollLock(true);
      expect(getScrollLockCount()).toBe(2);
      expect(mockDoc.body.style.overflow).toBe('hidden');

      resetBodyScrollLock();
      expect(getScrollLockCount()).toBe(0);
      expect(mockDoc.documentElement.style.overflow).toBe('visible');
      expect(mockDoc.body.style.overflow).toBe('');
    });
  });

  describe('Wave 1/2 curated tracks and exercise metadata', () => {
    it('defines 6 valid CURATED_TRACKS presets with valid goals, roles, equipment, and schedule overrides', () => {
      const validPrimaryGoals = new Set<PrimaryGoalId>([
        'hspu',
        'press_hs',
        'front_lever',
        'planche',
        'muscle_up',
      ]);
      const validSkills = new Set<SkillId>(SKILL_LADDER_ORDER);
      const validRoles = new Set<GoalRole>(['primary', 'secondary', 'maintenance', 'gtg', 'off']);
      const validEquipment = new Set<EquipmentTag>([
        'floor',
        'wall',
        'bar',
        'rings',
        'parallettes',
        'box',
        'bench',
        'band',
        'dumbbell',
        'none',
      ]);
      const validDaySlots = new Set<DaySlotType>([
        'sa_a',
        'ba_a',
        'sa_b',
        'ba_b',
        'football_match',
        'football_a',
        'football_b',
        'rest',
      ]);

      expect(CURATED_TRACKS).toHaveLength(6);
      const ids = new Set<string>();
      for (const track of CURATED_TRACKS) {
        expect(ids.has(track.id), `duplicate track id ${track.id}`).toBe(false);
        ids.add(track.id);
        expect(track.name.trim().length).toBeGreaterThan(0);
        expect(track.shortLabel.trim().length).toBeGreaterThan(0);
        expect(track.description.trim().length).toBeGreaterThan(0);
        expect(validPrimaryGoals.has(track.primaryGoal)).toBe(true);
        if (track.secondaryGoal !== null) {
          expect(validPrimaryGoals.has(track.secondaryGoal)).toBe(true);
          expect(track.secondaryGoal).not.toBe(track.primaryGoal);
          expect(track.roles[track.secondaryGoal]).toBe('secondary');
        }
        expect(track.roles[track.primaryGoal]).toBe('primary');

        for (const [skillId, role] of Object.entries(track.roles)) {
          expect(validSkills.has(skillId as SkillId)).toBe(true);
          expect(validRoles.has(role as GoalRole)).toBe(true);
        }
        for (const eq of track.equipmentOverride ?? []) {
          expect(validEquipment.has(eq)).toBe(true);
        }
        for (const [dayKey, slot] of Object.entries(track.scheduleOverride ?? {})) {
          const d = Number(dayKey);
          expect(Number.isInteger(d) && d >= 0 && d <= 6).toBe(true);
          expect(validDaySlots.has(slot as DaySlotType)).toBe(true);
        }
      }

      const pressBalance = CURATED_TRACKS.find((t) => t.id === 'press_hs_balance');
      expect(pressBalance?.secondaryGoal).toBeNull();
      expect(pressBalance?.roles.handstand).toBe('secondary');
    });

    it('uses only valid contraindications tags and marks mu_slow_false_grip as false_grip', () => {
      const validContraindications = new Set([
        'wrists',
        'elbows',
        'shoulders',
        'neck_c5c7',
        'lower_back',
        'hamstrings',
        'knees',
      ]);
      const validGripTags = new Set([
        'false_grip',
        'pronated',
        'supinated',
        'neutral',
        'floor_palms',
        'parallettes',
      ]);

      let taggedCount = 0;
      for (const [id, ex] of Object.entries(EXERCISE_DB)) {
        if (ex.contraindications !== undefined) {
          taggedCount++;
          expect(ex.contraindications.length, `${id} contraindications empty`).toBeGreaterThan(0);
          expect(
            new Set(ex.contraindications).size,
            `${id} duplicate contraindications`
          ).toBe(ex.contraindications.length);
          for (const tag of ex.contraindications) {
            expect(
              validContraindications.has(tag),
              `${id} invalid contraindication tag "${tag}"`
            ).toBe(true);
          }
        }
        if (ex.gripTag !== undefined) {
          expect(validGripTags.has(ex.gripTag), `${id} invalid gripTag "${ex.gripTag}"`).toBe(true);
        }
      }

      expect(taggedCount).toBe(74);
      expect(EXERCISE_DB.mu_slow_false_grip.gripTag).toBe('false_grip');
    });

    it('populates defaultRole, stopRule, unlockRule, and 3–4 concrete microSteps across all 112 exercises and 56 ladder rungs', () => {
      const violations: string[] = [];

      for (const [id, ex] of Object.entries(EXERCISE_DB)) {
        if (!ex.defaultRole.trim()) violations.push(`${id}: empty defaultRole`);
        if (!ex.stopRule.trim()) violations.push(`${id}: empty stopRule`);
        if (!ex.unlockRule.trim()) violations.push(`${id}: empty unlockRule`);
        const steps = ex.microSteps ?? [];
        if (steps.length < 3 || steps.length > 4 || steps.some((s) => !s.trim())) {
          violations.push(`${id}: invalid microSteps count=${steps.length}`);
        }
      }

      let rungCount = 0;
      for (const skillId of SKILL_LADDER_ORDER) {
        const ladder = SKILL_LADDERS[skillId];
        for (const rung of ladder.rungs) {
          rungCount++;
          const steps = rung.microSteps ?? [];
          if (steps.length < 3 || steps.length > 4 || steps.some((s) => !s.trim())) {
            violations.push(`SKILL_LADDERS.${skillId}[${rung.rung}]: invalid microSteps count=${steps.length}`);
          }
        }
      }

      expect(rungCount).toBe(56);
      expect(violations).toEqual([]);
    });

    it('provides complete How to Use playbook, HSPU Walkthrough data, and zero-jargon plainEnglish formatters', () => {
      expect(HOW_TO_USE_SECTIONS).toHaveLength(5);
      for (const sec of HOW_TO_USE_SECTIONS) {
        expect(sec.title.trim().length).toBeGreaterThan(0);
        expect(sec.summary.trim().length).toBeGreaterThan(0);
        expect(sec.bullets.length).toBeGreaterThanOrEqual(4);
      }
      expect(HSPU_WEEK_BLUEPRINT).toHaveLength(7);
      expect(HSPU_PHASE1_WAVE).toHaveLength(4);
      expect(HSPU_24WEEK_LADDER).toHaveLength(6);
      expect(HSPU_ADJUSTMENT_EXAMPLES).toHaveLength(2);

      expect(getPlainSessionTitle('sa_a')).toBe('Straight-Arm Skills');
      expect(getPlainSessionTitle('ba_a')).toBe('Bent-Arm Strength');
      expect(formatPlainTempo('Tempo 4-1-X')).toBe('4s down · 1s pause · fast up');
      expect(formatPlainEffort('RPE 8.5')).toBe('Hard (1–2 reps left)');
      expect(formatPlainEffort('RPE ≤ 6')).toBe('Fresh (never struggle)');
      expect(formatPlainEffort('65% Max Hold')).toBe('Crisp hold (~65% max)');
      expect(formatPlainText('CTW float-offs @ 3-1-3')).toBe(
        'Chest-to-Wall float-offs (3s down · 1s pause · 3s up)'
      );
      expect(formatPlainText('0° Lock · PPT')).toBe('Straight elbows · tucked hips');
    });
  });

  describe('verified local exercise media, FK animated SVGs & Tap-to-Play integrity', () => {
    it('preserves the original 7 WebPs and validates every local media file (<=450KB, WebP/GIF magic bytes, no orphans)', async () => {
      const mediaDir = resolve(ROOT_DIR, 'public/media/exercises');
      const referencedFiles = new Set<string>();
      const violations: string[] = [];
      let mediaCount = 0;

      const ORIGINAL_7 = [
        'hspu_pike_floor',
        'ph_shoulder_press',
        'ph_lateral_raises',
        'ph_shoulder_shrugs',
        'ph_rhomboid_rows',
        'sa_pulldown_straight_arm',
        'fb_bulgarian_split_squat',
      ];
      for (const id of ORIGINAL_7) {
        expect(EXERCISE_DB[id]?.media?.url, `original clip ${id} missing`).toBe(
          `media/exercises/${id}.webp`
        );
      }
      expect(EXERCISE_DB.wu_scap_shrugs?.media).toEqual({
        url: 'media/exercises/wu_scap_shrugs.webp',
        type: 'webp',
        source: 'workout-motion-gifs (CC0)',
        verified: true,
      });

      for (const [id, ex] of Object.entries(EXERCISE_DB)) {
        // Every exercise must keep a valid 2-frame pose spec regardless of media
        expect(ex.diagram.frames, `${id} must retain 2 pose frames`).toHaveLength(2);
        if (!ex.media) continue;
        mediaCount++;
        if (!ex.media.verified) {
          violations.push(`${id}: media.verified must be true`);
        }
        if (/^https?:\/\//i.test(ex.media.url) || /^data:/i.test(ex.media.url)) {
          violations.push(`${id}: external or data URL forbidden (${ex.media.url})`);
        }
        const match = /^media\/exercises\/([a-z0-9_-]+\.(gif|webp))$/i.exec(ex.media.url);
        if (!match) {
          violations.push(`${id}: invalid local media path (${ex.media.url})`);
          continue;
        }
        const fileName = match[1];
        referencedFiles.add(fileName);
        if (ex.media.type !== match[2].toLowerCase()) {
          violations.push(`${id}: media.type (${ex.media.type}) does not match extension (${match[2]})`);
        }
        const fullPath = join(mediaDir, fileName);
        if (!existsSync(fullPath)) {
          violations.push(`${id}: missing file ${fullPath}`);
          continue;
        }
        const buf = readFileSync(fullPath);
        if (buf.length > 450 * 1024) {
          violations.push(`${id}: file exceeds 450 KB (${buf.length} bytes)`);
        }
        if (ex.media.type === 'webp') {
          const isRiffWebp =
            buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
            buf.subarray(8, 12).toString('ascii') === 'WEBP';
          const isAnimated = buf.includes(Buffer.from('ANIM')) && buf.includes(Buffer.from('ANMF'));
          if (!isRiffWebp || !isAnimated) {
            violations.push(`${id}: not a valid animated WebP file`);
          }
        } else {
          const header = buf.subarray(0, 6).toString('ascii');
          if (header !== 'GIF87a' && header !== 'GIF89a') {
            violations.push(`${id}: invalid GIF header (${header})`);
          }
        }
        if (!ex.media.source.trim()) {
          violations.push(`${id}: missing attribution source`);
        }
      }

      if (existsSync(mediaDir)) {
        for (const entry of readdirSync(mediaDir)) {
          if (!referencedFiles.has(entry)) {
            violations.push(`orphan file in public/media/exercises/: ${entry}`);
          }
        }
      }

      expect(mediaCount).toBe(8);
      expect(violations).toEqual([]);
    });

    it('keeps bone lengths constant (<=1px) and joints in-bounds across curved FK arcs at t=0.25, 0.5, 0.75', async () => {
      const { PRIMARY_BONE_SEGMENTS, interpolatePoseFK, dist: fkDist } = await import(
        '../../utils/poseFk'
      );
      const curvedFocusIds = [
        'press_ctw_straddle_neg',
        'press_box_straddle_press',
        'press_wall_straddle_press',
        'press_floor_straddle_press',
        'fl_raise_pull',
        'fl_adv_tuck',
        'fl_ice_cream_maker',
        'pl_tuck',
        'pl_tuck_press',
        'hspu_wall_eccentric',
        'hspu_wall_full',
        'mu_strict_single',
        'mu_transition_neg',
      ];
      const violations: string[] = [];

      // Strict check against both start/peak lengths on curved exercises
      for (const id of curvedFocusIds) {
        const spec = EXERCISE_DB[id].diagram;
        const f0 = spec.frames[0].joints;
        const f1 = spec.frames[1].joints;
        for (const t of [0.25, 0.5, 0.75]) {
          const j = interpolatePoseFK(spec, t);
          for (const seg of PRIMARY_BONE_SEGMENTS) {
            const p0 = f0[seg.a];
            const c0 = f0[seg.b];
            const p1 = f1[seg.a];
            const c1 = f1[seg.b];
            const pn = j[seg.a];
            const cn = j[seg.b];
            if (!p0 || !c0 || !p1 || !c1 || !pn || !cn) continue;
            const lt = fkDist(pn, cn);
            const l0 = fkDist(p0, c0);
            const l1 = fkDist(p1, c1);
            if (Math.abs(lt - l0) > 1 || Math.abs(lt - l1) > 1) {
              violations.push(
                `${id} t=${t} ${seg.name}: lt=${lt.toFixed(2)} l0=${l0.toFixed(2)} l1=${l1.toFixed(2)}`
              );
            }
          }
          for (const [key, pt] of Object.entries(j)) {
            if (!pt) continue;
            if (pt.x < 0 || pt.x > 160 || pt.y < 0 || pt.y > 120) {
              violations.push(`${id} t=${t} ${key} out of bounds (${pt.x.toFixed(1)}, ${pt.y.toFixed(1)})`);
            }
          }
        }
      }

      // Check all 112 exercises stay rigidly invariant relative to mean bone length & inside viewport
      for (const [id, ex] of Object.entries(EXERCISE_DB)) {
        const f0 = ex.diagram.frames[0].joints;
        const f1 = ex.diagram.frames[1].joints;
        for (const t of [0.25, 0.5, 0.75]) {
          const j = interpolatePoseFK(ex.diagram, t);
          for (const seg of PRIMARY_BONE_SEGMENTS) {
            const p0 = f0[seg.a];
            const c0 = f0[seg.b];
            const p1 = f1[seg.a];
            const c1 = f1[seg.b];
            const pn = j[seg.a];
            const cn = j[seg.b];
            if (!p0 || !c0 || !p1 || !c1 || !pn || !cn) continue;
            const ref = (fkDist(p0, c0) + fkDist(p1, c1)) * 0.5;
            const lt = fkDist(pn, cn);
            if (Math.abs(lt - ref) > 1) {
              violations.push(`${id} t=${t} ${seg.name}: drift=${Math.abs(lt - ref).toFixed(2)}px`);
            }
          }
          for (const [key, pt] of Object.entries(j)) {
            if (!pt) continue;
            if (pt.x < 0 || pt.x > 160 || pt.y < 0 || pt.y > 120) {
              violations.push(`${id} t=${t} ${key} OOB (${pt.x.toFixed(1)}, ${pt.y.toFixed(1)})`);
            }
          }
        }
      }

      expect(violations).toEqual([]);
    });

    it('enforces ExerciseVisual silent SVG fallback, no invert(), Clip|Diagram toggle, FK controls, and Tap-to-Play demo', async () => {
      const { hasVerifiedLocalMedia, resolveVisualDisplay } = await import(
        '../../components/ExerciseVisual'
      );
      const validMedia = {
        url: 'media/exercises/hspu_pike_floor.webp',
        type: 'webp' as const,
        source: 'Wikimedia Commons · CC BY-SA 4.0',
        verified: true,
      };

      expect(hasVerifiedLocalMedia(validMedia)).toBe(true);
      expect(hasVerifiedLocalMedia({ ...validMedia, verified: false })).toBe(false);
      expect(
        hasVerifiedLocalMedia({ ...validMedia, url: 'https://example.com/a.gif' })
      ).toBe(false);
      expect(
        hasVerifiedLocalMedia({ ...validMedia, url: 'data:image/gif;base64,R0lGOD' })
      ).toBe(false);

      // Missing media -> SVG only, no toggle
      expect(resolveVisualDisplay(undefined, 'error', 'media')).toEqual({
        showToggle: false,
        showMediaImg: false,
        showDiagramFallback: true,
      });
      // Loading -> keep SVG fallback underneath while img loads
      expect(resolveVisualDisplay(validMedia, 'loading', 'media')).toEqual({
        showToggle: true,
        showMediaImg: true,
        showDiagramFallback: true,
      });
      // Loaded -> show animated clip inline with toggle
      expect(resolveVisualDisplay(validMedia, 'loaded', 'media')).toEqual({
        showToggle: true,
        showMediaImg: true,
        showDiagramFallback: false,
      });
      // User switches to Diagram tab
      expect(resolveVisualDisplay(validMedia, 'loaded', 'diagram')).toEqual({
        showToggle: true,
        showMediaImg: false,
        showDiagramFallback: true,
      });
      // Error / naturalWidth === 0 / offline uncached -> hide toggle & permanently show SVG
      expect(resolveVisualDisplay(validMedia, 'error', 'media')).toEqual({
        showToggle: false,
        showMediaImg: false,
        showDiagramFallback: true,
      });

      const visualSource = readFileSync(
        resolve(SRC_DIR, 'components/ExerciseVisual.tsx'),
        'utf8'
      );
      expect(visualSource).not.toMatch(/<a\s/i);
      expect(visualSource).not.toMatch(/\binvert\(/i);
      expect(visualSource).toContain('Clip');
      expect(visualSource).toContain('import.meta.env.BASE_URL');
      expect(visualSource).toContain('onError={handleError}');

      const diagramSource = readFileSync(
        resolve(SRC_DIR, 'components/ExerciseDiagram.tsx'),
        'utf8'
      );
      expect(diagramSource).toContain("label: 'Animate'");
      expect(diagramSource).toContain('prefers-reduced-motion: reduce');
      expect(diagramSource).toContain('IntersectionObserver');
      expect(diagramSource).toContain('buildFkFrame');

      const modalSource = readFileSync(
        resolve(SRC_DIR, 'components/ExerciseModal.tsx'),
        'utf8'
      );
      expect(modalSource).not.toMatch(/<iframe\b/i);
      expect(modalSource).toContain('Watch Real Form Demo');
      expect(modalSource).toContain('Requires internet');

      const viteConfig = readFileSync(resolve(ROOT_DIR, 'vite.config.ts'), 'utf8');
      expect(viteConfig).toContain("globIgnores: ['**/media/exercises/**']");
      expect(viteConfig).toContain("handler: 'CacheFirst'");
      expect(viteConfig).toContain("cacheName: 'exercise-media-v1'");
    });
  });
});

