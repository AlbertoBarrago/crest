import { describe, expect, it } from "vitest";
import { stepBoost, type BoostConditions } from "./boost";
import { DEFAULT_TUNING } from "./tuning";

const tuning = DEFAULT_TUNING.boost;
const IDLE: BoostConditions = { requested: false, airborne: false, drifting: false, cleanLanding: false };

/** Runs `seconds` of ticks under constant conditions and returns the final tank level. */
const run = (charge: number, conditions: Partial<BoostConditions>, seconds: number): number => {
  const stepSeconds = 1 / 60;
  let level = charge;
  for (let tick = 0; tick < Math.round(seconds / stepSeconds); tick++) {
    level = stepBoost(level, { ...IDLE, ...conditions }, tuning, stepSeconds).charge;
  }
  return level;
};

describe("stepBoost", () => {
  it("empties a full tank in the configured burn time", () => {
    expect(run(1, { requested: true }, tuning.fullBurnSeconds * 0.5)).toBeCloseTo(0.5, 1);
    expect(run(1, { requested: true }, tuning.fullBurnSeconds + 0.1)).toBe(0);
  });

  it("does not fire on an empty tank", () => {
    expect(stepBoost(0, { ...IDLE, requested: true }, tuning, 1 / 60).active).toBe(false);
  });

  it("cannot be kept firing by the trickle from a drift", () => {
    const stepSeconds = 1 / 60;
    let level = 0;
    let firedTicks = 0;
    for (let tick = 0; tick < 600; tick++) {
      const step = stepBoost(level, { ...IDLE, requested: true, drifting: true }, tuning, stepSeconds);
      level = step.charge;
      if (step.active) firedTicks++;
    }

    expect(firedTicks).toBe(0);
  });

  it("keeps its level when nothing happens", () => {
    expect(run(0.4, {}, 5)).toBeCloseTo(0.4);
  });

  it("refills in the air and while drifting", () => {
    expect(run(0, { airborne: true }, 1)).toBeCloseTo(tuning.airGainPerSecond);
    expect(run(0, { drifting: true }, 1)).toBeCloseTo(tuning.driftGainPerSecond);
  });

  it("pays a one-off bonus for a clean landing", () => {
    expect(stepBoost(0.2, { ...IDLE, cleanLanding: true }, tuning, 1 / 60).charge).toBeCloseTo(
      0.2 + tuning.cleanLandingGain,
    );
  });

  it("never exceeds a full tank", () => {
    expect(run(0.9, { airborne: true, drifting: true }, 30)).toBe(1);
  });
});
