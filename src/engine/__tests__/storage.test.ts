import { afterEach, describe, expect, it, vi } from 'vitest';
import { createDefaultState, DEFAULT_BOTTLENECKS } from '../../data/defaults';
import { EXERCISE_DB } from '../../data/exerciseDb';
import { SCHEMA_VERSION, STORAGE_KEY, type DaySlotType } from '../../types/training';
import {
  downloadJsonFile,
  exportStateJson,
  importStateJson,
  inspectBackupJson,
  loadState,
  resetState,
  saveState,
} from '../../utils/storage';

const originalLocalStorageDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');

function installMockLocalStorage(initial?: Record<string, string>) {
  const store = new Map<string, string>(Object.entries(initial ?? {}));
  const mock: Storage = {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, value);
    },
  };
  Object.defineProperty(globalThis, 'localStorage', {
    value: mock,
    configurable: true,
    writable: true,
  });
  return { mock, store };
}

afterEach(() => {
  if (originalLocalStorageDescriptor) {
    Object.defineProperty(globalThis, 'localStorage', originalLocalStorageDescriptor);
  } else {
    delete (globalThis as { localStorage?: unknown }).localStorage;
  }
});

describe('storage', () => {
  it('round-trips PersistedState cleanly through exportStateJson and importStateJson', () => {
    const base = createDefaultState('2026-12-26');
    base.profile.name = 'Alex';
    base.profile.primaryGoal = 'press_hs';
    base.profile.secondaryGoal = 'front_lever';
    base.profile.intensityMode = 'moderate';
    base.profile.benchmarks.canStraddlePressLift = true;
    base.profile.bottlenecks = {
      ...DEFAULT_BOTTLENECKS,
      press_hs: 'shoulder_protraction_lean',
      hspu: 'freestanding_balance',
    };
    base.currentWeek = 7;
    base.activeTab = 'guide';
    base.equipmentProfileMode = 'home';
    base.selectedDayIndex = 3;
    base.footballTemplateId = 'football_b';
    base.gtgItems[0].spacingHint = 'Space sets ≥ 45–60 min apart';
    base.dayScheduleOverride = { 0: 'football_a' };
    base.exerciseOverrides = { w1_sa_a_A1: 'fl_tuck' };
    base.slotOverrides = { sa_a_B1: 'fl_straddle' };
    base.bandLevels = { front_lever: 'light', press_hs: 'heavy' };
    base.gateChecks = { gate_p1_press_hs: true };
    base.physioChecks = { '2026-12-26': { ph_1: true, ph_2: false } };
    base.gtgFullOverrideDates = ['2026-12-26', '2026-12-27'];
    base.ignoredInterferenceIds = ['sa_consec_0_1', 'no_rest_day'];
    base.microStepIndex = { hspu_r1: 2, press_hs_r1: 1 };
    base.coachCheckIns = { '2026-12-26': 'clean', '2026-12-27': 'stuck_limiter' };
    base.workoutLogs = {
      '2026-12-26': {
        dateKey: '2026-12-26',
        slotType: 'sa_a',
        completed: true,
        weekNumber: 1,
        phaseNumber: 1,
        sets: {},
        updatedAtMs: 1766750000000,
      },
    };
    base.gtgLogs = {
      '2026-12-26': [
        {
          id: 'g1',
          itemId: 'gtg_pl_tuck',
          exerciseId: 'pl_tuck',
          dateKey: '2026-12-26',
          timestampMs: 1766750000000,
          holdSec: 6,
          rpe: 6,
          clean: true,
        },
      ],
    };

    const json = exportStateJson(base);
    const parsed = JSON.parse(json) as { schemaVersion: number; lastExportedAt?: string };
    expect(parsed.schemaVersion).toBe(SCHEMA_VERSION);
    expect(typeof parsed.lastExportedAt).toBe('string');

    const imported = importStateJson(json);
    expect(imported.ok).toBe(true);
    if (!imported.ok) return;

    expect(imported.state.schemaVersion).toBe(SCHEMA_VERSION);
    expect(imported.state.profile.name).toBe('Alex');
    expect(imported.state.profile.primaryGoal).toBe('press_hs');
    expect(imported.state.profile.secondaryGoal).toBe('front_lever');
    expect(imported.state.profile.intensityMode).toBe('moderate');
    expect(imported.state.profile.benchmarks.canStraddlePressLift).toBe(true);
    expect(imported.state.profile.bottlenecks?.press_hs).toBe('shoulder_protraction_lean');
    expect(imported.state.profile.bottlenecks?.hspu).toBe('freestanding_balance');
    expect(imported.state.currentWeek).toBe(7);
    expect(imported.state.activeTab).toBe('guide');
    expect(imported.state.equipmentProfileMode).toBe('home');
    expect(imported.state.selectedDayIndex).toBe(3);
    expect(imported.state.footballTemplateId).toBe('football_b');
    expect(imported.state.gtgItems[0].spacingHint).toBe('Space sets ≥ 45–60 min apart');
    expect(imported.state.dayScheduleOverride).toEqual({ 0: 'football_a' });
    expect(imported.state.exerciseOverrides).toEqual({ w1_sa_a_A1: 'fl_tuck' });
    expect(imported.state.slotOverrides).toEqual({ sa_a_B1: 'fl_straddle' });
    expect(imported.state.bandLevels).toMatchObject({ front_lever: 'light', press_hs: 'heavy' });
    expect(imported.state.gateChecks).toEqual({ gate_p1_press_hs: true });
    expect(imported.state.physioChecks).toEqual({ '2026-12-26': { ph_1: true, ph_2: false } });
    expect(imported.state.gtgFullOverrideDates).toEqual(['2026-12-26', '2026-12-27']);
    expect(imported.state.ignoredInterferenceIds).toEqual(['sa_consec_0_1', 'no_rest_day']);
    expect(imported.state.microStepIndex).toEqual({ hspu_r1: 2, press_hs_r1: 1 });
    expect(imported.state.coachCheckIns).toEqual({
      '2026-12-26': 'clean',
      '2026-12-27': 'stuck_limiter',
    });
    expect(imported.state.gtgLogs['2026-12-26']?.[0]?.holdSec).toBe(6);

    expect('audioMuted' in imported.state).toBe(false);
    expect('wakeLockEnabled' in imported.state).toBe(false);
    expect('autoStartRestTimer' in imported.state).toBe(false);
    expect('evaluationHistory' in imported.state).toBe(false);
  });

  it('preserves explicit secondaryGoal: null across export/import round-trip (does not restore press_hs)', () => {
    const base = createDefaultState('2026-12-27');
    base.profile.primaryGoal = 'hspu';
    base.profile.secondaryGoal = null;

    const json = exportStateJson(base);
    const imported = importStateJson(json);
    expect(imported.ok).toBe(true);
    if (!imported.ok) return;

    expect(imported.state.profile.secondaryGoal).toBeNull();
  });

  it('rejects future schemaVersion backups (e.g. schemaVersion: 99)', () => {
    const valid = createDefaultState('2026-12-27');
    const res = importStateJson(JSON.stringify({ ...valid, schemaVersion: 99 }));
    expect(res.ok).toBe(false);
  });

  it('migrates legacy tab IDs to Today/Week & Plan/Skill Map/Guide, minSpacingMinutes -> spacingHint, and safely ignores dropped legacy fields', () => {
    const base = createDefaultState('2026-12-26');
    const tabMigrations: Array<[string, string]> = [
      ['workout', 'today'],
      ['today', 'today'],
      ['gtg', 'today'],
      ['program', 'plan'],
      ['roadmap', 'plan'],
      ['football', 'plan'],
      ['blueprint', 'plan'],
      ['plan', 'plan'],
      ['evaluate', 'skills'],
      ['diagnose', 'skills'],
      ['skills', 'skills'],
      ['guide', 'guide'],
    ];

    for (const [legacyTab, expectedTab] of tabMigrations) {
      const legacyPayload = {
        ...base,
        activeTab: legacyTab,
        audioMuted: true,
        wakeLockEnabled: true,
        autoStartRestTimer: true,
        evaluationHistory: [{ id: 'old', skillId: 'hspu', rung: 1, dateKey: '2026-12-01', isPR: true }],
        profile: {
          ...base.profile,
          evaluations: {
            ...base.profile.evaluations,
            handstand: {
              ...base.profile.evaluations.handstand!,
              dateUnlocked: '2026-12-01',
              wristComfort: 4,
              hsWobble: 'low',
              notes: 'old note',
            },
          },
        },
        workoutLogs: {
          '2026-12-26': {
            dateKey: '2026-12-26',
            slotType: 'sa_a',
            completed: true,
            sessionFeel: 'crisp',
            sessionFeedback: 'dialed_in',
            completedAtMs: 123,
            notes: 'legacy log note',
            sets: {},
            updatedAtMs: 1,
          },
        },
        gtgItems: [
          {
            id: 'gtg_legacy',
            skillId: 'planche',
            exerciseId: 'pl_tuck',
            label: 'Legacy Tuck Planche',
            isIsometric: true,
            dailyTargetSets: 5,
            targetHoldSec: 6,
            minSpacingMinutes: 75,
            maxRpe: 6,
            enabled: true,
          },
        ],
      };

      const res = importStateJson(JSON.stringify(legacyPayload));
      expect(res.ok, `migration for ${legacyTab}`).toBe(true);
      if (!res.ok) continue;

      expect(res.state.activeTab).toBe(expectedTab);
      expect(res.state.equipmentProfileMode).toBe('gym');
      expect(res.state.gtgItems[0].spacingHint).toBe('Space sets ≥ 75 min apart');
      expect('minSpacingMinutes' in res.state.gtgItems[0]).toBe(false);
      expect('audioMuted' in res.state).toBe(false);
      expect('wakeLockEnabled' in res.state).toBe(false);
      expect('autoStartRestTimer' in res.state).toBe(false);
      expect('evaluationHistory' in res.state).toBe(false);

      const hsEval = res.state.profile.evaluations.handstand as unknown as Record<string, unknown>;
      expect('dateUnlocked' in hsEval).toBe(false);
      expect('wristComfort' in hsEval).toBe(false);
      expect('hsWobble' in hsEval).toBe(false);
      expect('notes' in hsEval).toBe(false);

      const log = res.state.workoutLogs['2026-12-26'] as unknown as Record<string, unknown>;
      expect('sessionFeel' in log).toBe(false);
      expect('sessionFeedback' in log).toBe(false);
      expect('completedAtMs' in log).toBe(false);
      expect('notes' in log).toBe(false);
    }
  });

  it('rejects empty strings, invalid JSON syntax, non-objects, and invalid schema fields', () => {
    const valid = createDefaultState('2026-12-26');

    expect(importStateJson('').ok).toBe(false);
    expect(importStateJson('   ').ok).toBe(false);
    expect(importStateJson('{bad json').ok).toBe(false);
    expect(importStateJson('[]').ok).toBe(false);
    expect(importStateJson('null').ok).toBe(false);
    expect(importStateJson('"hello"').ok).toBe(false);
    expect(importStateJson('42').ok).toBe(false);

    expect(importStateJson(JSON.stringify({ ...valid, schemaVersion: undefined })).ok).toBe(false);
    expect(importStateJson(JSON.stringify({ ...valid, schemaVersion: '1' })).ok).toBe(false);
    expect(importStateJson(JSON.stringify({ ...valid, profile: null })).ok).toBe(false);
    expect(
      importStateJson(JSON.stringify({ ...valid, profile: { ...valid.profile, primaryGoal: 'invalid_goal' } })).ok
    ).toBe(false);
    expect(
      importStateJson(JSON.stringify({ ...valid, profile: { ...valid.profile, intensityMode: 'beast_mode' } })).ok
    ).toBe(false);
    expect(
      importStateJson(JSON.stringify({ ...valid, profile: { ...valid.profile, goals: [] } })).ok
    ).toBe(false);
  });

  it('sanitizes nested dirty benchmarks, invalid gtgItems, equipment, overrides, bandLevels, bottlenecks, microStepIndex, coachCheckIns, pinnedExerciseIds, and tempDayOverrides', () => {
    const valid = createDefaultState('2026-12-26');
    const allExerciseIds = Object.keys(EXERCISE_DB);
    expect(allExerciseIds.length).toBeGreaterThanOrEqual(112);

    const dirty = {
      ...valid,
      currentWeek: 99,
      activeTab: 'bogus_tab',
      gtgItems: [
        {
          id: 'bad_ex',
          skillId: 'planche',
          exerciseId: 'totally_fake_exercise',
          label: 'Bad',
          isIsometric: true,
          dailyTargetSets: 5,
          spacingHint: 'Space 60m+',
          maxRpe: 6,
          enabled: true,
        },
        {
          id: 'good_ex',
          skillId: 'front_lever',
          exerciseId: 'fl_tuck',
          label: 'Valid FL',
          isIsometric: true,
          dailyTargetSets: 4,
          targetHoldSec: 10,
          spacingHint: 'Space 60m+',
          maxRpe: 6,
          enabled: true,
        },
      ],
      dayScheduleOverride: { 0: 'football_a', 9: 'rest', 1: 'invalid_slot' },
      exerciseOverrides: { w1_sa_a_A1: 'fl_tuck', bad: 123 },
      slotOverrides: { sa_a_A1: 'fl_tuck', invalid_override: 42 },
      bandLevels: { front_lever: 'light', planche: 'titanium_band', fake_skill: 'heavy' },
      gateChecks: { g1: true, g2: 'yes' },
      gtgFullOverrideDates: ['2026-12-26', ' 2026-12-27 ', '2026-12-26', 'bad', 123],
      ignoredInterferenceIds: ['sa_consec_0_1', ' no_rest_day ', 'sa_consec_0_1', '', 42],
      microStepIndex: {
        hspu_r1: 2.6, // rounds to 3
        fl_r2: -1, // dropped
        pl_r2: 'abc', // dropped
        'bad key!': 1, // dropped
      },
      coachCheckIns: {
        '2026-12-24': 'clean',
        '2026-12-25': 'form_broke',
        '2026-12-26': 'stuck_limiter',
        '2026-12-27': 'tight',
        '2026-12-28': 'bogus', // dropped
        'bad key!': 'clean', // dropped
      },
      pinnedExerciseIds: [
        '  fl_tuck  ',
        'fl_tuck', // duplicate
        'not_a_real_exercise',
        123,
        ...allExerciseIds,
      ],
      tempDayOverrides: {
        '2026-12-27': 'ba_a' as DaySlotType,
        'bad-date': 'sa_a',
        '2026-12-28': 'bogus_slot',
      },
      profile: {
        ...valid.profile,
        primaryGoal: 'hspu',
        secondaryGoal: 'hspu',
        equipmentAvailable: ['floor', 'bar', 'laser_sword', 123],
        bottlenecks: {
          hspu: 'overhead_pressing_force',
          planche: 'explosive_high_pull', // mismatched -> fallback default
          front_lever: 'invalid_limiter', // invalid -> fallback default
        },
        benchmarks: {
          maxPullUps: 'abc',
          maxDips: Number.NaN,
          maxPushUps: 22,
          canStraddlePressLift: 'yes',
          hipFlexorTight: false,
        },
      },
    };

    const res = importStateJson(JSON.stringify(dirty));
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    expect(res.state.currentWeek).toBe(24);
    expect(res.state.activeTab).toBe('today');
    expect(res.state.gtgItems.map((g) => g.id)).toEqual(['good_ex']);
    expect(res.state.dayScheduleOverride).toEqual({ 0: 'football_a' });
    expect(res.state.exerciseOverrides).toEqual({ w1_sa_a_A1: 'fl_tuck' });
    expect(res.state.slotOverrides).toEqual({ sa_a_A1: 'fl_tuck' });
    expect(res.state.bandLevels?.front_lever).toBe('light');
    expect(res.state.bandLevels?.planche).toBe('none');
    expect('fake_skill' in (res.state.bandLevels ?? {})).toBe(false);
    expect(res.state.gateChecks).toEqual({ g1: true });
    expect(res.state.gtgFullOverrideDates).toEqual(['2026-12-26', '2026-12-27']);
    expect(res.state.ignoredInterferenceIds).toEqual(['sa_consec_0_1', 'no_rest_day']);
    expect(res.state.microStepIndex).toEqual({ hspu_r1: 3 });
    expect(res.state.coachCheckIns).toEqual({
      '2026-12-24': 'clean',
      '2026-12-25': 'form_broke',
      '2026-12-26': 'stuck_limiter',
      '2026-12-27': 'tight',
    });
    expect(res.state.pinnedExerciseIds).toHaveLength(100);
    expect(res.state.pinnedExerciseIds?.[0]).toBe('fl_tuck');
    expect(new Set(res.state.pinnedExerciseIds).size).toBe(100);
    expect(res.state.pinnedExerciseIds).not.toContain('not_a_real_exercise');
    expect(res.state.tempDayOverrides).toEqual({ '2026-12-27': 'ba_a' });
    expect(res.state.profile.secondaryGoal).toBe('press_hs');
    expect(res.state.profile.equipmentAvailable).toEqual(['floor', 'bar']);
    expect(res.state.profile.bottlenecks).toEqual({
      ...DEFAULT_BOTTLENECKS,
      hspu: 'overhead_pressing_force',
    });
    expect(res.state.profile.benchmarks.maxPushUps).toBe(22);
    expect(typeof res.state.profile.benchmarks.maxPullUps).toBe('number');
    expect(Number.isFinite(res.state.profile.benchmarks.maxDips)).toBe(true);
    expect(res.state.profile.benchmarks.hipFlexorTight).toBe(false);
    expect(typeof res.state.profile.benchmarks.canStraddlePressLift).toBe('boolean');
  });

  it('supports inspectBackupJson preview counts (without prEntries) and rejects bad backups', () => {
    const state = createDefaultState('2026-12-27');
    state.workoutLogs['2026-12-26'] = {
      dateKey: '2026-12-26',
      slotType: 'sa_a',
      completed: true,
      sets: {},
      updatedAtMs: 1,
    };
    state.gtgLogs['2026-12-26'] = [
      { id: 'g1', itemId: 'gtg_pl', exerciseId: 'pl_tuck', dateKey: '2026-12-26', timestampMs: 1 },
      { id: 'g2', itemId: 'gtg_hs', exerciseId: 'hs_wall_chest', dateKey: '2026-12-26', timestampMs: 2 },
    ];

    const inspected = inspectBackupJson(exportStateJson(state));
    expect(inspected.ok).toBe(true);
    if (!inspected.ok) return;

    expect(inspected.preview.schemaVersion).toBe(SCHEMA_VERSION);
    expect(inspected.preview.skillsEvaluated).toBe(Object.keys(state.profile.evaluations).length);
    expect(inspected.preview.workoutLogs).toBe(1);
    expect(inspected.preview.gtgEntries).toBe(2);
    expect('prEntries' in inspected.preview).toBe(false);
    expect(typeof inspected.preview.updatedAt).toBe('string');

    expect(inspectBackupJson('{bad').ok).toBe(false);
    expect(inspectBackupJson(JSON.stringify({ ...state, schemaVersion: 99 })).ok).toBe(false);
  });

  it('returns valid default state with schemaVersion === 1 and activeTab === today safely in Node', () => {
    delete (globalThis as { localStorage?: unknown }).localStorage;

    const loaded = loadState();
    expect(loaded.schemaVersion).toBe(SCHEMA_VERSION);
    expect(loaded.schemaVersion).toBe(1);
    expect(loaded.currentWeek).toBe(1);
    expect(loaded.activeTab).toBe('today');
    expect(loaded.gtgItems.length).toBeGreaterThan(0);

    expect(() => saveState(loaded)).not.toThrow();
    expect(() => downloadJsonFile('backup.json', '{}')).not.toThrow();
    const reset = resetState();
    expect(reset.schemaVersion).toBe(1);
    expect(reset.activeTab).toBe('today');
  });

  it('loads, saves (with byte-verified read-back), resets, and recovers gracefully with localStorage', () => {
    const { store } = installMockLocalStorage();

    expect(loadState().schemaVersion).toBe(1);

    const custom = createDefaultState('2026-12-26');
    custom.currentWeek = 12;
    custom.profile.primaryGoal = 'planche';
    saveState(custom);
    expect(store.has(STORAGE_KEY)).toBe(true);

    const loaded = loadState();
    expect(loaded.currentWeek).toBe(12);
    expect(loaded.profile.primaryGoal).toBe('planche');

    // Read-back mismatch triggers dev warning cleanly without throwing
    const origGetItem = globalThis.localStorage.getItem.bind(globalThis.localStorage);
    Object.defineProperty(globalThis.localStorage, 'getItem', {
      value: (k: string) => (k === STORAGE_KEY ? 'corrupted_readback' : origGetItem(k)),
      configurable: true,
    });
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      expect(() => saveState(custom)).not.toThrow();
      expect(warnSpy).toHaveBeenCalledTimes(1);
    } finally {
      warnSpy.mockRestore();
      Object.defineProperty(globalThis.localStorage, 'getItem', {
        value: origGetItem,
        configurable: true,
      });
    }

    store.set(STORAGE_KEY, '{corrupt');
    expect(loadState().currentWeek).toBe(1);

    store.set(STORAGE_KEY, JSON.stringify({ schemaVersion: 1, profile: {} }));
    expect(loadState().currentWeek).toBe(1);

    const fresh = resetState();
    expect(fresh.currentWeek).toBe(1);
    expect(loadState().currentWeek).toBe(1);
  });
});
