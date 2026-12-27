import { afterEach, describe, expect, it } from 'vitest';
import { createDefaultState } from '../../data/defaults';
import { SCHEMA_VERSION, STORAGE_KEY } from '../../types/training';
import {
  downloadJsonFile,
  exportStateJson,
  importStateJson,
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
    base.currentWeek = 7;
    base.activeTab = 'gtg';
    base.selectedDayIndex = 3;
    base.footballTemplateId = 'football_b';
    base.gtgItems[0].spacingHint = 'Space 75m+ · fresh CNS';
    base.dayScheduleOverride = { 0: 'football_a' };
    base.exerciseOverrides = { w1_sa_a_A1: 'fl_tuck' };
    base.slotOverrides = { sa_a_B1: 'fl_straddle' };
    base.bandLevels = { front_lever: 'light', press_hs: 'heavy' };
    base.gateChecks = { gate_p1_press_hs: true };
    base.physioChecks = { '2026-12-26': { ph_1: true, ph_2: false } };
    base.gtgFullOverrideDates = ['2026-12-26', '2026-12-27'];
    base.ignoredInterferenceIds = ['sa_consec_0_1', 'no_rest_day'];
    base.workoutLogs = {
      '2026-12-26': {
        dateKey: '2026-12-26',
        slotType: 'sa_a',
        completed: true,
        weekNumber: 1,
        phaseNumber: 1,
        sessionFeel: 'crisp',
        sessionFeedback: 'dialed_in',
        sets: {},
        notes: 'Crisp lines',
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
    expect(imported.state.currentWeek).toBe(7);
    expect(imported.state.activeTab).toBe('gtg');
    expect(imported.state.selectedDayIndex).toBe(3);
    expect(imported.state.footballTemplateId).toBe('football_b');
    expect(imported.state.gtgItems[0].spacingHint).toBe('Space 75m+ · fresh CNS');
    expect(imported.state.dayScheduleOverride).toEqual({ 0: 'football_a' });
    expect(imported.state.exerciseOverrides).toEqual({ w1_sa_a_A1: 'fl_tuck' });
    expect(imported.state.slotOverrides).toEqual({ sa_a_B1: 'fl_straddle' });
    expect(imported.state.bandLevels).toMatchObject({ front_lever: 'light', press_hs: 'heavy' });
    expect(imported.state.gateChecks).toEqual({ gate_p1_press_hs: true });
    expect(imported.state.physioChecks).toEqual({ '2026-12-26': { ph_1: true, ph_2: false } });
    expect(imported.state.gtgFullOverrideDates).toEqual(['2026-12-26', '2026-12-27']);
    expect(imported.state.ignoredInterferenceIds).toEqual(['sa_consec_0_1', 'no_rest_day']);
    expect(imported.state.workoutLogs['2026-12-26']?.sessionFeel).toBe('crisp');
    expect(imported.state.workoutLogs['2026-12-26']?.sessionFeedback).toBe('dialed_in');
    expect(imported.state.gtgLogs['2026-12-26']?.[0]?.holdSec).toBe(6);

    expect('audioMuted' in imported.state).toBe(false);
    expect('wakeLockEnabled' in imported.state).toBe(false);
    expect('autoStartRestTimer' in imported.state).toBe(false);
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

  it('migrates legacy 5-tab IDs, minSpacingMinutes -> spacingHint, and strips removed timer fields', () => {
    const base = createDefaultState('2026-12-26');
    const tabMigrations: Array<[string, string]> = [
      ['today', 'workout'],
      ['roadmap', 'program'],
      ['football', 'program'],
      ['gtg', 'gtg'],
      ['evaluate', 'evaluate'],
    ];

    for (const [legacyTab, expectedTab] of tabMigrations) {
      const legacyPayload = {
        ...base,
        activeTab: legacyTab,
        audioMuted: true,
        wakeLockEnabled: true,
        autoStartRestTimer: true,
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
      expect(res.state.gtgItems[0].spacingHint).toBe('Space 75m+ · fresh CNS');
      expect('minSpacingMinutes' in res.state.gtgItems[0]).toBe(false);
      expect('audioMuted' in res.state).toBe(false);
      expect('wakeLockEnabled' in res.state).toBe(false);
      expect('autoStartRestTimer' in res.state).toBe(false);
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

  it('sanitizes nested dirty benchmarks, invalid gtgItems exerciseId, invalid equipment, slotOverrides, and bandLevels cleanly', () => {
    const valid = createDefaultState('2026-12-26');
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
      profile: {
        ...valid.profile,
        primaryGoal: 'hspu',
        secondaryGoal: 'hspu',
        equipmentAvailable: ['floor', 'bar', 'laser_sword', 123],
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
    expect(res.state.activeTab).toBe('workout');
    expect(res.state.gtgItems.map((g) => g.id)).toEqual(['good_ex']);
    expect(res.state.dayScheduleOverride).toEqual({ 0: 'football_a' });
    expect(res.state.exerciseOverrides).toEqual({ w1_sa_a_A1: 'fl_tuck' });
    expect(res.state.slotOverrides).toEqual({ sa_a_A1: 'fl_tuck' });
    expect(res.state.bandLevels?.front_lever).toBe('light');
    expect(res.state.bandLevels?.planche).toBe('none');
    expect('fake_skill' in (res.state.bandLevels ?? {})).toBe(false);
    expect(res.state.gateChecks).toEqual({ g1: true });
    expect(res.state.profile.secondaryGoal).toBe('press_hs');
    expect(res.state.profile.equipmentAvailable).toEqual(['floor', 'bar']);
    expect(res.state.profile.benchmarks.maxPushUps).toBe(22);
    expect(typeof res.state.profile.benchmarks.maxPullUps).toBe('number');
    expect(Number.isFinite(res.state.profile.benchmarks.maxDips)).toBe(true);
    expect(res.state.profile.benchmarks.hipFlexorTight).toBe(false);
    expect(typeof res.state.profile.benchmarks.canStraddlePressLift).toBe('boolean');
  });

  it('sanitizes gtgFullOverrideDates, ignoredInterferenceIds, and workoutLogs sessionFeedback cleanly', () => {
    const valid = createDefaultState('2026-12-27');
    const dirty = {
      ...valid,
      gtgFullOverrideDates: [
        '2026-12-26',
        ' 2026-12-27 ',
        '2026-12-26', // duplicate
        '2026-1-2', // bad format
        'not-a-date',
        '2026-12-27T10:00:00Z',
        '   ',
        123,
        null,
      ],
      ignoredInterferenceIds: [
        'sa_consec_0_1',
        ' no_rest_day ',
        'sa_consec_0_1', // duplicate
        '',
        '   ',
        42,
        false,
      ],
      workoutLogs: {
        '2026-12-24': {
          dateKey: '2026-12-24',
          slotType: 'sa_a',
          completed: true,
          sessionFeedback: 'too_easy',
          sets: {},
          updatedAtMs: 1,
        },
        '2026-12-25': {
          dateKey: '2026-12-25',
          slotType: 'ba_a',
          completed: true,
          sessionFeedback: 'too_hard',
          sets: {},
          updatedAtMs: 2,
        },
        '2026-12-26': {
          dateKey: '2026-12-26',
          slotType: 'sa_b',
          completed: true,
          sessionFeedback: 'tight',
          sets: {},
          updatedAtMs: 3,
        },
        '2026-12-27': {
          dateKey: '2026-12-27',
          slotType: 'ba_b',
          completed: true,
          sessionFeedback: 'bogus_feedback',
          sets: {},
          updatedAtMs: 4,
        },
        '2026-12-28': {
          dateKey: '2026-12-28',
          slotType: 'rest',
          completed: false,
          sessionFeedback: 99,
          sets: {},
          updatedAtMs: 5,
        },
      },
    };

    const res = importStateJson(JSON.stringify(dirty));
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    expect(res.state.gtgFullOverrideDates).toEqual(['2026-12-26', '2026-12-27']);
    expect(res.state.ignoredInterferenceIds).toEqual(['sa_consec_0_1', 'no_rest_day']);
    expect(res.state.workoutLogs['2026-12-24']?.sessionFeedback).toBe('too_easy');
    expect(res.state.workoutLogs['2026-12-25']?.sessionFeedback).toBe('too_hard');
    expect(res.state.workoutLogs['2026-12-26']?.sessionFeedback).toBe('tight');
    expect(res.state.workoutLogs['2026-12-27']?.sessionFeedback).toBeUndefined();
    expect(res.state.workoutLogs['2026-12-28']?.sessionFeedback).toBeUndefined();

    // Non-array values fall back to empty arrays
    const nonArrays = importStateJson(
      JSON.stringify({
        ...valid,
        gtgFullOverrideDates: '2026-12-27',
        ignoredInterferenceIds: { sa_consec_0_1: true },
      })
    );
    expect(nonArrays.ok).toBe(true);
    if (!nonArrays.ok) return;
    expect(nonArrays.state.gtgFullOverrideDates).toEqual([]);
    expect(nonArrays.state.ignoredInterferenceIds).toEqual([]);
  });

  it('returns valid default state with schemaVersion === 1 and activeTab === workout safely in Node', () => {
    delete (globalThis as { localStorage?: unknown }).localStorage;

    const loaded = loadState();
    expect(loaded.schemaVersion).toBe(SCHEMA_VERSION);
    expect(loaded.schemaVersion).toBe(1);
    expect(loaded.currentWeek).toBe(1);
    expect(loaded.activeTab).toBe('workout');
    expect(loaded.gtgItems.length).toBeGreaterThan(0);

    expect(() => saveState(loaded)).not.toThrow();
    expect(() => downloadJsonFile('backup.json', '{}')).not.toThrow();
    const reset = resetState();
    expect(reset.schemaVersion).toBe(1);
    expect(reset.activeTab).toBe('workout');
  });

  it('loads, saves, resets, and recovers gracefully with localStorage', () => {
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

    store.set(STORAGE_KEY, '{corrupt');
    expect(loadState().currentWeek).toBe(1);

    store.set(STORAGE_KEY, JSON.stringify({ schemaVersion: 1, profile: {} }));
    expect(loadState().currentWeek).toBe(1);

    const fresh = resetState();
    expect(fresh.currentWeek).toBe(1);
    expect(loadState().currentWeek).toBe(1);
  });
});
