import { describe, expect, it } from "vitest";
import { FIXED_STEP_SECONDS } from "../core/loop";
import { createEngineState, stepEngine, stepOutOfGear, type EngineState } from "./engine";
import { DEFAULT_TUNING } from "./tuning";

const engine = DEFAULT_TUNING.engine;
const step = (state: EngineState, speed: number, throttle = 1) =>
  stepEngine(state, speed, throttle, engine, FIXED_STEP_SECONDS);

/** Lets the gearbox settle at a constant road speed. */
const settleAt = (speed: number, throttle = 1) => {
  let result = step(createEngineState(engine), speed, throttle);
  for (let tick = 0; tick < 120; tick++) result = step(result.state, speed, throttle);
  return result;
};

describe("stepEngine", () => {
  it("pulls hardest in first gear and progressively less in the higher ones", () => {
    const forces = [0.1, 0.3, 0.5, 0.7, 0.9].map((fraction) => settleAt(engine.topSpeed * fraction).force);

    expect(forces[0]).toBeGreaterThan(engine.maxForce * 0.7);
    for (let index = 1; index < forces.length; index++) {
      expect(forces[index]).toBeLessThan(forces[index - 1] ?? 0);
    }
  });

  it("revs up for a launch from standstill and idles without throttle", () => {
    expect(settleAt(0, 1).state.rpm).toBeCloseTo(engine.launchRpm);
    expect(settleAt(0, 0).state.rpm).toBeCloseTo(engine.idleRpm);
    expect(settleAt(0, 0).force).toBe(0);
  });

  it("cuts power for the duration of an upshift, then drops the revs", () => {
    const firstGearTop = (engine.gearRatios[0] ?? 0) * engine.topSpeed;
    const before = settleAt(firstGearTop * 0.9);
    const shifting = step(before.state, firstGearTop * 0.99);
    const after = settleAt(firstGearTop * 0.99);

    expect(before.state.gear).toBe(0);
    expect(before.force).toBeGreaterThan(0);
    expect(shifting.state.gear).toBe(1);
    expect(shifting.force).toBe(0);
    expect(after.force).toBeGreaterThan(0);
    expect(after.state.rpm).toBeLessThan(before.state.rpm);
  });

  it("keeps the power cut for the whole shift time, then pulls again in the new gear", () => {
    const speed = (engine.gearRatios[0] ?? 0) * engine.topSpeed * 0.99;
    let result = step(createEngineState(engine), speed);
    let cutTicks = 0;
    while (result.force === 0 && cutTicks < 600) {
      cutTicks++;
      result = step(result.state, speed);
    }

    expect(cutTicks * FIXED_STEP_SECONDS).toBeGreaterThanOrEqual(engine.shiftSeconds - FIXED_STEP_SECONDS);
    expect(cutTicks * FIXED_STEP_SECONDS).toBeLessThanOrEqual(engine.shiftSeconds + 2 * FIXED_STEP_SECONDS);
    expect(result.state.gear).toBe(1);
    expect(result.force).toBeGreaterThan(0);
  });

  it("sweeps the revs up over a fraction of a second, with the full pull from the first tick", () => {
    const first = step(createEngineState(engine), 0);
    let result = first;
    let ticks = 1;
    while (result.state.rpm < engine.launchRpm - 1 && ticks < 600) {
      result = step(result.state, 0);
      ticks++;
    }

    expect(first.state.rpm).toBeLessThan(engine.idleRpm + 600);
    expect(first.force).toBeCloseTo(settleAt(0).force);
    expect(ticks * FIXED_STEP_SECONDS).toBeGreaterThan(0.1);
    expect(ticks * FIXED_STEP_SECONDS).toBeLessThan(0.6);
  });

  it("uses every gear on the way to top speed and gives no force beyond it", () => {
    const gears = new Set<number>();
    for (let speed = 0; speed <= engine.topSpeed; speed += 0.5) gears.add(settleAt(speed).state.gear);

    expect(gears.size).toBe(engine.gearRatios.length);
    expect(settleAt(engine.topSpeed * 1.01).force).toBe(0);
  });

  it("shifts back down when the car slows", () => {
    const fast = settleAt(engine.topSpeed * 0.9);
    let result = fast;
    for (let tick = 0; tick < 120; tick++) result = step(result.state, engine.topSpeed * 0.1, 0);

    expect(result.state.gear).toBeLessThan(fast.state.gear);
    expect(result.state.gear).toBe(0);
  });

  it("goes down through the gears one at a time while coasting, with the revs up at each", () => {
    const seconds = (from: number, to: number) => (from - to) / 3;
    let result = settleAt(engine.topSpeed * 0.6);
    const shifts: { gear: number; before: number; peak: number; tick: number }[] = [];
    for (let tick = 0; tick < seconds(engine.topSpeed * 0.6, 0) / FIXED_STEP_SECONDS; tick++) {
      const before = result.state;
      result = step(before, engine.topSpeed * 0.6 - 3 * tick * FIXED_STEP_SECONDS, 0);
      expect(result.state.rpm).toBeLessThanOrEqual(engine.redlineRpm);
      if (result.state.gear !== before.gear) {
        shifts.push({ gear: result.state.gear, before: before.rpm, peak: 0, tick });
      }
      const last = shifts.at(-1);
      if (last) last.peak = Math.max(last.peak, result.state.rpm);
    }
    expect(shifts.map(({ gear }) => gear)).toEqual([2, 1, 0]);
    for (const { before, peak } of shifts) expect(peak).toBeGreaterThan(before + 1000);
    // The first one soon after the lift, not when the revs are nearly gone.
    expect(shifts[0]!.tick * FIXED_STEP_SECONDS).toBeLessThan(5);
  });

  it("keeps the gear through a brief lift", () => {
    const speed = (engine.gearRatios[2] ?? 0) * engine.topSpeed * 0.8;
    let result = settleAt(engine.topSpeed * 0.6);
    const { gear } = result.state;
    for (let tick = 0; tick < 10; tick++) result = step(result.state, speed, 0);
    expect(result.state.gear).toBe(gear);
  });

  it("does not hunt between two gears at a steady speed", () => {
    const speed = (engine.gearRatios[1] ?? 0) * engine.topSpeed * 0.8;
    let result = settleAt(speed);
    const gear = result.state.gear;
    for (let tick = 0; tick < 240; tick++) {
      result = step(result.state, speed);
      expect(result.state.gear).toBe(gear);
    }
  });
});

describe("stepOutOfGear", () => {
  const revs = (throttle: number, ticks: number, from = createEngineState(engine)) => {
    const states = [from];
    for (let tick = 0; tick < ticks; tick++) states.push(stepOutOfGear(states.at(-1) ?? from, throttle, engine, FIXED_STEP_SECONDS));
    return states;
  };

  it("holds the revs the throttle asks for, and goes back to idle without", () => {
    const half = revs(0.5, 120);
    expect(half.at(-1)?.rpm).toBeCloseTo((engine.idleRpm + engine.redlineRpm) / 2);
    expect(revs(0, 120, half.at(-1)).at(-1)?.rpm).toBeCloseTo(engine.idleRpm);
  });

  it("bounces on the limiter at full throttle, never past the redline", () => {
    const late = revs(1, 240).slice(120);
    const rpms = late.map(({ rpm }) => rpm);
    expect(Math.max(...rpms)).toBeLessThanOrEqual(engine.redlineRpm);
    expect(Math.min(...rpms)).toBeGreaterThan(engine.redlineRpm * 0.85);
    expect(late.some(({ cut }) => cut)).toBe(true);
    expect(late.some(({ cut }) => !cut)).toBe(true);
  });
});
