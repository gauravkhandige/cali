import { describe, expect, it } from 'vitest';
import { calculatePrilepin, evaluateReadiness, isGateMet } from '../prilepin';
import type { GraduationGate, SkillEvaluation } from '../../types/training';

describe('calculatePrilepin', () => {
  describe('isometric strength mode', () => {
    const holds = [8, 10, 12, 15, 20, 30, 45];

    it.each(holds)('computes 60–70%% hold target and static restCue for %is max hold', (maxHold) => {
      const res = calculatePrilepin(maxHold, true, 'strength');
      expect(res.isIsometric).toBe(true);
      expect(res.intensityZone).toBe('strength');
      expect(res.maxValue).toBe(maxHold);
      expect(res.totalVolume).toBe(res.sets * res.perSetTarget);
      expect(res.sets).toBeGreaterThanOrEqual(maxHold >= 25 ? 2 : 3);
      expect(res.sets).toBeLessThanOrEqual(6);
      expect(res.restCue.trim().length).toBeGreaterThan(0);
      expect('restSec' in res).toBe(false);

      const ratio = res.perSetTarget / maxHold;
      expect(ratio).toBeGreaterThanOrEqual(0.6);
      expect(ratio).toBeLessThanOrEqual(0.7);
      expect(res.targetPct).toBe(Number(ratio.toFixed(2)));
      expect(res.label).toBe(`${res.sets} × ${res.perSetTarget}s`);
    });

    it('hits tiered OG2 isometric quality volume across 8s–45s holds (including 45s -> 2 × 27s = 54s)', () => {
      for (const maxHold of [10, 12, 15, 20, 30, 45]) {
        const res = calculatePrilepin(maxHold, true, 'strength');
        const minVol = maxHold >= 21 ? 52 : 40;
        const maxVol = maxHold >= 21 ? 65 : 60;
        expect(
          res.totalVolume,
          `totalVolume for ${maxHold}s max hold (${res.sets} × ${res.perSetTarget}s = ${res.totalVolume}s)`
        ).toBeGreaterThanOrEqual(minVol);
        expect(
          res.totalVolume,
          `totalVolume for ${maxHold}s max hold (${res.sets} × ${res.perSetTarget}s = ${res.totalVolume}s)`
        ).toBeLessThanOrEqual(maxVol);
      }

      const longHold = calculatePrilepin(45, true, 'strength');
      expect(longHold.sets).toBe(2);
      expect(longHold.perSetTarget).toBe(27);
      expect(longHold.totalVolume).toBe(54);

      const shortHold = calculatePrilepin(8, true, 'strength');
      expect(shortHold.sets).toBe(6);
      expect(shortHold.perSetTarget).toBe(5);
      expect(shortHold.totalVolume).toBe(30);
    });

    it('applies tiered isometric strength ranges for <=8s, 9–20s, and >=21s max holds', () => {
      // Short high-torque holds (<= 8s): floor(0.70 * max) strictly < max (except 1s -> 1s), [30,44]s target, Rest 3m
      for (const maxHold of [1, 4, 5, 8]) {
        const res = calculatePrilepin(maxHold, true, 'strength');
        expect(res.restCue).toBe('Rest 3m');
        if (maxHold > 1) {
          expect(res.perSetTarget).toBeLessThan(maxHold);
          expect(res.perSetTarget).toBe(Math.max(1, Math.min(maxHold - 1, Math.floor(maxHold * 0.7))));
        } else {
          expect(res.perSetTarget).toBe(1);
        }
        expect(res.sets).toBeGreaterThanOrEqual(3);
        expect(res.sets).toBeLessThanOrEqual(6);
      }

      // Mid holds (9–20s): ~65% (10–20s hit [40, 60]s; 9s caps at 6 × 6s = 36s)
      for (const maxHold of [9, 10, 12, 15, 20]) {
        const res = calculatePrilepin(maxHold, true, 'strength');
        expect(res.perSetTarget).toBe(Math.max(4, Math.round(maxHold * 0.65)));
        if (maxHold === 9) {
          expect(res.sets).toBe(6);
          expect(res.perSetTarget).toBe(6);
          expect(res.totalVolume).toBe(36);
        } else {
          expect(res.totalVolume).toBeGreaterThanOrEqual(40);
          expect(res.totalVolume).toBeLessThanOrEqual(60);
        }
        expect(['Rest 2m', 'Rest 2–3m']).toContain(res.restCue);
      }

      // Long holds (>= 21s): ~60% targeting [52, 65]s
      for (const maxHold of [21, 30, 45]) {
        const res = calculatePrilepin(maxHold, true, 'strength');
        expect(res.perSetTarget).toBe(Math.max(10, Math.round(maxHold * 0.6)));
        expect(res.totalVolume).toBeGreaterThanOrEqual(52);
        expect(res.totalVolume).toBeLessThanOrEqual(65);
        expect(res.restCue).toBe('Rest 2m');
      }
    });
  });

  describe('OG2 eccentric cluster negative mode', () => {
    it('prescribes dynamic cluster negatives (2–3 sets × 2–3 reps, Rest 3m+)', () => {
      for (const maxReps of [1, 2, 3, 4, 6, 10]) {
        const res = calculatePrilepin(maxReps, false, 'eccentric');
        expect(res.intensityZone).toBe('eccentric');
        expect(res.isIsometric).toBe(false);
        expect(res.sets).toBeGreaterThanOrEqual(2);
        expect(res.sets).toBeLessThanOrEqual(3);
        expect(res.perSetTarget).toBeGreaterThanOrEqual(2);
        expect(res.perSetTarget).toBeLessThanOrEqual(3);
        expect(res.totalVolume).toBe(res.sets * res.perSetTarget);
        expect(res.restCue).toBe('Rest 3m+');
        expect(res.label).toContain('cluster neg');
        expect('restSec' in res).toBe(false);
      }
      expect(calculatePrilepin(2, false, 'eccentric').sets).toBe(2);
      expect(calculatePrilepin(4, false, 'eccentric').sets).toBe(3);
    });

    it('prescribes isometric eccentric lowers (2–3 sets × 3–10s, Rest 3m+)', () => {
      for (const maxHold of [3, 6, 10, 15, 25]) {
        const res = calculatePrilepin(maxHold, true, 'eccentric');
        expect(res.intensityZone).toBe('eccentric');
        expect(res.isIsometric).toBe(true);
        expect(res.sets).toBeGreaterThanOrEqual(2);
        expect(res.sets).toBeLessThanOrEqual(3);
        expect(res.perSetTarget).toBeGreaterThanOrEqual(3);
        expect(res.perSetTarget).toBeLessThanOrEqual(10);
        expect(res.totalVolume).toBe(res.sets * res.perSetTarget);
        expect(res.restCue).toBe('Rest 3m+');
        expect(res.label).toContain('neg');
        expect('restSec' in res).toBe(false);
      }
    });
  });

  describe('isometric grease_the_groove mode', () => {
    it.each([8, 10, 12, 15, 20, 30, 45])(
      'computes 50–60%% sub-max holds, 4–6 sets, and spacing restCue for %is max hold',
      (maxHold) => {
        const res = calculatePrilepin(maxHold, true, 'grease_the_groove');
        expect(res.isIsometric).toBe(true);
        expect(res.intensityZone).toBe('grease_the_groove');
        expect(res.sets).toBeGreaterThanOrEqual(4);
        expect(res.sets).toBeLessThanOrEqual(6);
        expect(res.totalVolume).toBe(res.sets * res.perSetTarget);
        expect(res.restCue).toContain('60m+');
        expect('restSec' in res).toBe(false);
        expect(res.label).toContain('GtG');

        const ratio = res.perSetTarget / maxHold;
        expect(ratio).toBeGreaterThanOrEqual(0.5);
        expect(ratio).toBeLessThanOrEqual(0.6);
      }
    );

    it('caps tiny GtG isometric holds (4s, 5s) strictly at <= 60%', () => {
      for (const maxHold of [4, 5, 6]) {
        const res = calculatePrilepin(maxHold, true, 'grease_the_groove');
        expect(res.perSetTarget / maxHold, `${maxHold}s GtG pct`).toBeLessThanOrEqual(0.6);
        expect(res.perSetTarget).toBeGreaterThanOrEqual(1);
        expect(res.sets).toBeGreaterThanOrEqual(4);
        expect(res.sets).toBeLessThanOrEqual(6);
      }
    });
  });

  describe('isometric power and endurance modes', () => {
    it('supports power mode with lower per-set hold than strength', () => {
      const power = calculatePrilepin(20, true, 'power');
      const strength = calculatePrilepin(20, true, 'strength');
      expect(power.intensityZone).toBe('power');
      expect(power.perSetTarget).toBeLessThan(strength.perSetTarget);
      expect(power.totalVolume).toBe(power.sets * power.perSetTarget);
      expect(power.totalVolume).toBeGreaterThanOrEqual(28);
      expect(power.totalVolume).toBeLessThanOrEqual(44);
      expect(power.restCue.trim().length).toBeGreaterThan(0);
    });

    it('supports endurance mode with higher hold and total volume than strength', () => {
      const endurance = calculatePrilepin(20, true, 'endurance');
      const strength = calculatePrilepin(20, true, 'strength');
      expect(endurance.intensityZone).toBe('endurance');
      expect(endurance.perSetTarget).toBeGreaterThan(strength.perSetTarget);
      expect(endurance.totalVolume).toBe(endurance.sets * endurance.perSetTarget);
      expect(endurance.totalVolume).toBeGreaterThanOrEqual(65);
      expect(endurance.totalVolume).toBeLessThanOrEqual(105);
      expect(endurance.restCue.trim().length).toBeGreaterThan(0);
    });
  });

  describe('dynamic rep modes', () => {
    it('prescribes dynamic strength reps around 65% across 3–5 sets', () => {
      const res = calculatePrilepin(10, false, 'strength');
      expect(res.isIsometric).toBe(false);
      expect(res.intensityZone).toBe('strength');
      expect(res.sets).toBeGreaterThanOrEqual(3);
      expect(res.sets).toBeLessThanOrEqual(5);
      expect(res.perSetTarget).toBe(7);
      expect(res.totalVolume).toBe(res.sets * res.perSetTarget);
      expect(res.restCue.trim().length).toBeGreaterThan(0);
      expect(res.label).toBe(`${res.sets} × ${res.perSetTarget}`);
    });

    it('prescribes strictly sub-max dynamic grease_the_groove reps', () => {
      for (const maxReps of [2, 3, 5, 8, 12, 20]) {
        const res = calculatePrilepin(maxReps, false, 'grease_the_groove');
        expect(res.isIsometric).toBe(false);
        expect(res.intensityZone).toBe('grease_the_groove');
        expect(res.perSetTarget).toBeLessThan(maxReps);
        expect(res.perSetTarget).toBeGreaterThanOrEqual(1);
        expect(res.sets).toBeGreaterThanOrEqual(4);
        expect(res.sets).toBeLessThanOrEqual(6);
        expect(res.restCue).toContain('60m+');
        expect(res.label).toContain('GtG');
      }

      const oneRm = calculatePrilepin(1, false, 'grease_the_groove');
      expect(oneRm.perSetTarget).toBe(1);
      expect(oneRm.sets).toBe(4);
    });

    it('prescribes dynamic power and endurance zones properly', () => {
      const power = calculatePrilepin(10, false, 'power');
      const endurance = calculatePrilepin(12, false, 'endurance');

      expect(power.perSetTarget).toBe(5);
      expect(power.sets).toBeGreaterThanOrEqual(4);
      expect(power.sets).toBeLessThanOrEqual(5);
      expect(power.totalVolume).toBe(power.sets * power.perSetTarget);
      expect(power.restCue.trim().length).toBeGreaterThan(0);

      expect(endurance.perSetTarget).toBe(9);
      expect(endurance.sets).toBeGreaterThanOrEqual(3);
      expect(endurance.sets).toBeLessThanOrEqual(4);
      expect(endurance.totalVolume).toBe(endurance.sets * endurance.perSetTarget);
      expect(endurance.restCue.trim().length).toBeGreaterThan(0);
    });
  });

  describe('maxValue <= 0 and non-finite edge cases', () => {
    const zones = ['strength', 'power', 'endurance', 'grease_the_groove', 'eccentric'] as const;
    const badValues = [0, -1, -20, Number.NaN, Number.NEGATIVE_INFINITY, Number.POSITIVE_INFINITY];

    it('returns safe positive fallback prescriptions and restCue for all isometric zones', () => {
      for (const zone of zones) {
        for (const bad of badValues) {
          const res = calculatePrilepin(bad, true, zone);
          expect(res.maxValue).toBe(0);
          expect(res.isIsometric).toBe(true);
          expect(res.intensityZone).toBe(zone);
          expect(res.sets).toBeGreaterThan(0);
          expect(res.perSetTarget).toBeGreaterThan(0);
          expect(res.totalVolume).toBe(res.sets * res.perSetTarget);
          expect(res.targetPct).toBeGreaterThan(0);
          expect(res.restCue.trim().length).toBeGreaterThan(0);
          expect('restSec' in res).toBe(false);
          expect(res.label.length).toBeGreaterThan(0);
        }
      }
    });

    it('returns safe positive fallback prescriptions and restCue for all dynamic zones', () => {
      for (const zone of zones) {
        for (const bad of badValues) {
          const res = calculatePrilepin(bad, false, zone);
          expect(res.maxValue).toBe(0);
          expect(res.isIsometric).toBe(false);
          expect(res.intensityZone).toBe(zone);
          expect(res.sets).toBeGreaterThan(0);
          expect(res.perSetTarget).toBeGreaterThan(0);
          expect(res.totalVolume).toBe(res.sets * res.perSetTarget);
          expect(res.targetPct).toBeGreaterThan(0);
          expect(res.restCue.trim().length).toBeGreaterThan(0);
          expect('restSec' in res).toBe(false);
          expect(res.label.length).toBeGreaterThan(0);
        }
      }
    });
  });
});

describe('isGateMet', () => {
  const isoGate: GraduationGate = {
    id: 'gate_fl',
    skillId: 'front_lever',
    fromRung: 2,
    toRung: 3,
    criterion: 'Adv Tuck FL 4 × 15s',
    targetHoldSec: 15,
  };

  const repGate: GraduationGate = {
    id: 'gate_hspu',
    skillId: 'hspu',
    fromRung: 0,
    toRung: 1,
    criterion: 'Floor Pike 4 × 10',
    targetReps: 10,
  };

  const baseEval = (overrides: Partial<SkillEvaluation>): SkillEvaluation => ({
    skillId: 'front_lever',
    currentRung: 2,
    evaluatedAt: '2026-12-26',
    ...overrides,
  });

  it('rejects mismatched skill evaluations', () => {
    expect(isGateMet(isoGate, baseEval({ skillId: 'planche', currentRung: 5 }))).toBe(false);
  });

  it('passes when evaluation rung has already surpassed toRung', () => {
    expect(isGateMet(isoGate, baseEval({ currentRung: 3, maxHoldSec: 0 }))).toBe(true);
    expect(isGateMet(isoGate, baseEval({ currentRung: 5, cleanForm: false }))).toBe(true);
  });

  it('unlocks P1 press_hs gate from currentRung 1 once lift or target threshold is met', () => {
    const pressGate: GraduationGate = {
      id: 'gate_p1_press_hs',
      skillId: 'press_hs',
      fromRung: 2,
      toRung: 3,
      criterion: 'CTW straddle negatives',
      targetReps: 3,
    };

    expect(
      isGateMet(
        pressGate,
        { skillId: 'press_hs', currentRung: 1, maxReps: 1, cleanForm: true, evaluatedAt: '2026-12-27' },
        { canStraddlePressLift: false }
      )
    ).toBe(false);

    expect(
      isGateMet(
        pressGate,
        { skillId: 'press_hs', currentRung: 1, maxReps: 1, cleanForm: true, evaluatedAt: '2026-12-27' },
        { canStraddlePressLift: true }
      )
    ).toBe(true);

    expect(
      isGateMet(
        pressGate,
        { skillId: 'press_hs', currentRung: 1, maxReps: 3, cleanForm: true, evaluatedAt: '2026-12-27' },
        { canStraddlePressLift: false }
      )
    ).toBe(true);
  });

  it('fails when evaluation rung is below fromRung or form is not clean', () => {
    expect(isGateMet(isoGate, baseEval({ currentRung: 1, maxHoldSec: 30 }))).toBe(false);
    expect(isGateMet(isoGate, baseEval({ currentRung: 2, maxHoldSec: 20, cleanForm: false }))).toBe(
      false
    );
  });

  it('evaluates hold and rep thresholds when on fromRung with clean form', () => {
    expect(isGateMet(isoGate, baseEval({ currentRung: 2, maxHoldSec: 14, cleanForm: true }))).toBe(
      false
    );
    expect(isGateMet(isoGate, baseEval({ currentRung: 2, maxHoldSec: 15, cleanForm: true }))).toBe(
      true
    );

    expect(
      isGateMet(repGate, {
        skillId: 'hspu',
        currentRung: 0,
        maxReps: 9,
        cleanForm: true,
        evaluatedAt: '2026-12-26',
      })
    ).toBe(false);
    expect(
      isGateMet(repGate, {
        skillId: 'hspu',
        currentRung: 0,
        maxReps: 10,
        cleanForm: true,
        evaluatedAt: '2026-12-26',
      })
    ).toBe(true);
  });

  it('falls back to readyToGraduate / gate.met when no numeric target is set', () => {
    const manualGate: GraduationGate = {
      id: 'gate_manual',
      skillId: 'front_lever',
      fromRung: 2,
      toRung: 3,
      criterion: 'Coach check',
      met: false,
    };
    expect(isGateMet(manualGate, baseEval({ currentRung: 2, readyToGraduate: false }))).toBe(false);
    expect(isGateMet(manualGate, baseEval({ currentRung: 2, readyToGraduate: true }))).toBe(true);
    expect(
      isGateMet({ ...manualGate, met: true }, baseEval({ currentRung: 2, readyToGraduate: false }))
    ).toBe(true);
  });

  it('uses benchmark fallbacks when no evaluation is recorded yet', () => {
    const pressGate: GraduationGate = {
      id: 'gate_press',
      skillId: 'press_hs',
      fromRung: 2,
      toRung: 3,
      criterion: 'CTW straddle negatives',
    };
    expect(isGateMet(pressGate, undefined, { canStraddlePressLift: false })).toBe(false);
    expect(isGateMet(pressGate, undefined, { canStraddlePressLift: true })).toBe(true);
    expect(isGateMet(repGate, undefined, { pikePushUpReps: 9 })).toBe(false);
    expect(isGateMet(repGate, undefined, { pikePushUpReps: 10 })).toBe(true);

    const hsGate: GraduationGate = {
      id: 'gate_hs',
      skillId: 'handstand',
      fromRung: 4,
      toRung: 5,
      criterion: 'Freestanding HS 20s',
      targetHoldSec: 20,
    };
    expect(isGateMet(hsGate, undefined, { freestandingHandstandSec: 15 })).toBe(false);
    expect(isGateMet(hsGate, undefined, { freestandingHandstandSec: 20 })).toBe(true);
  });

  it('returns gate.met when neither evaluation nor matching benchmark exists', () => {
    expect(isGateMet({ ...isoGate, met: false })).toBe(false);
    expect(isGateMet({ ...isoGate, met: true })).toBe(true);
  });
});

describe('evaluateReadiness', () => {
  it('evaluates isometric ladder rungs accurately', () => {
    const unmeasured = evaluateReadiness('front_lever', 2);
    expect(unmeasured.readyToGraduate).toBe(false);
    expect(unmeasured.progressPct).toBe(0);

    const halfway = evaluateReadiness('front_lever', 2, 8);
    expect(halfway.readyToGraduate).toBe(false);
    expect(halfway.progressPct).toBe(53);
    expect(halfway.nextTargetLabel).toContain('8s / 15s');

    const ready = evaluateReadiness('front_lever', 2, 15);
    expect(ready.readyToGraduate).toBe(true);
    expect(ready.progressPct).toBe(100);
    expect(ready.nextTargetLabel).toContain('One-Leg Front Lever');
  });

  it('evaluates dynamic ladder rungs accurately', () => {
    const partial = evaluateReadiness('hspu', 1, undefined, 4);
    expect(partial.readyToGraduate).toBe(false);
    expect(partial.progressPct).toBe(50);
    expect(partial.nextTargetLabel).toContain('4 / 8 reps');

    const ready = evaluateReadiness('hspu', 1, undefined, 10);
    expect(ready.readyToGraduate).toBe(true);
    expect(ready.progressPct).toBe(100);
    expect(ready.nextTargetLabel).toContain('Wall HSPU Eccentric');
  });

  it('evaluates handstand R3 kick-up drill via hsCatchRatePct / freestandingHandstandSec benchmarks', () => {
    const res = evaluateReadiness('handstand', 3, undefined, undefined, {
      hsCatchRatePct: 75,
      freestandingHandstandSec: 5,
    });
    expect(res.progressPct).toBeGreaterThan(0);
    expect(res.progressPct).toBe(94); // 75 / 80 = 93.75% -> 94%
  });

  it('marks peak rung 7 mastery and clamps out-of-range rungs', () => {
    const peak = evaluateReadiness('hspu', 7, undefined, 3);
    expect(peak.readyToGraduate).toBe(true);
    expect(peak.progressPct).toBe(100);
    expect(peak.nextTargetLabel).toBe('Mastered (Peak Rung)');

    const lowClamp = evaluateReadiness('front_lever', -3, 12);
    expect(lowClamp.progressPct).toBe(48);

    const highClamp = evaluateReadiness('hspu', 99, undefined, 3);
    expect(highClamp.readyToGraduate).toBe(true);
    expect(highClamp.nextTargetLabel).toBe('Mastered (Peak Rung)');
  });
});
