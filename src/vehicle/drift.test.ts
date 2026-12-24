import { describe, expect, it } from "vitest";
import { FIXED_STEP_SECONDS } from "../core/loop";
import { NO_DRIFT, driftTargetAngle, slipAngle, stepDrift, type DriftConditions, type DriftState } from "./drift";
import { DEFAULT_TUNING } from "./tuning";

const drift = DEFAULT_TUNING.drift;
const FAST = drift.minSpeed + 10;

const CRUISING: DriftConditions = {
  handbrake: false,
  steer: 0,
  throttle: 1,
  forwardSpeed: FAST,
  lateralSpeed: 0,
  grounded: true,
};
const step = (state: DriftState, conditions: Partial<DriftConditions>): DriftState =>
  stepDrift(state, { ...CRUISING, ...conditions }, drift, FIXED_STEP_SECONDS);
/** Lateral speed that gives `angle` radians of slip at the cruising speed, nose to the left. */
const sliding = (angle: number): number => -Math.tan(angle) * FAST;

const LEFT_DRIFT: DriftState = { active: true, direction: 1, seconds: drift.settleSeconds + 1 };

describe("slipAngle", () => {
  it("is positive when the car slides toward its right, nose left of the path", () => {
    expect(slipAngle(20, -20)).toBeCloseTo(Math.PI / 4);
    expect(slipAngle(20, 20)).toBeCloseTo(-Math.PI / 4);
    expect(slipAngle(20, 0)).toBeCloseTo(0);
  });
});

describe("stepDrift", () => {
  it("begins on a handbrake flick in a corner, toward the side being steered", () => {
    expect(step(NO_DRIFT, { handbrake: true, steer: 1 })).toMatchObject({ active: true, direction: -1 });
    expect(step(NO_DRIFT, { handbrake: true, steer: -1 })).toMatchObject({ active: true, direction: 1 });
  });

  it("does not begin without throttle: a handbrake turn or a slide under braking is not a drift", () => {
    expect(step(NO_DRIFT, { handbrake: true, steer: 1, throttle: 0 }).active).toBe(false);
    expect(step(NO_DRIFT, { lateralSpeed: sliding(drift.entryAngle + 0.3), throttle: 0 }).active).toBe(false);
  });

  it("does not begin from the handbrake in a straight line, at low speed or in the air", () => {
    expect(step(NO_DRIFT, { handbrake: true }).active).toBe(false);
    expect(step(NO_DRIFT, { handbrake: true, steer: 1, forwardSpeed: drift.minSpeed - 1 }).active).toBe(false);
    expect(step(NO_DRIFT, { handbrake: true, steer: 1, grounded: false }).active).toBe(false);
  });

  it("begins without the handbrake once a slide is big enough, on the side of the slide", () => {
    expect(step(NO_DRIFT, { lateralSpeed: sliding(drift.entryAngle - 0.05) }).active).toBe(false);
    expect(step(NO_DRIFT, { lateralSpeed: sliding(drift.entryAngle + 0.05) })).toMatchObject({
      active: true,
      direction: 1,
    });
    expect(step(NO_DRIFT, { lateralSpeed: -sliding(drift.entryAngle + 0.05) }).direction).toBe(-1);
  });

  it("gives the slide time to build after the flick, then ends once the car is straight", () => {
    const fresh = step(NO_DRIFT, { handbrake: true, steer: -1 });

    expect(step(fresh, {}).active).toBe(true);
    expect(step(LEFT_DRIFT, {}).active).toBe(false);
    expect(step(LEFT_DRIFT, { lateralSpeed: sliding(drift.exitAngle + 0.05) }).active).toBe(true);
  });

  it("ends when the car swings through to the other side", () => {
    expect(step(LEFT_DRIFT, { lateralSpeed: -sliding(0.4) }).active).toBe(false);
  });

  it("ends when the car has slowed right down", () => {
    const held = { lateralSpeed: sliding(0.4) };

    expect(step(LEFT_DRIFT, held).active).toBe(true);
    expect(step(LEFT_DRIFT, { ...held, forwardSpeed: drift.minSpeed * 0.5 }).active).toBe(false);
  });

  it("does not begin from a slide alone just after a drift has ended, but still does on the handbrake", () => {
    const ended = step(LEFT_DRIFT, {});
    const bigSlide = { lateralSpeed: -sliding(drift.entryAngle + 0.2) };

    expect(ended.active).toBe(false);
    expect(step(ended, bigSlide).active).toBe(false);
    expect(step(ended, { handbrake: true, steer: 1 }).active).toBe(true);

    // The rest runs out: the same slide is a drift again.
    let state = ended;
    for (let tick = 0; tick < 90 && !state.active; tick++) state = step(state, bigSlide);
    expect(state).toMatchObject({ active: true, direction: -1 });
  });

  it("survives a hop over a crest, whatever the car does in the air", () => {
    expect(step(LEFT_DRIFT, { grounded: false })).toEqual(LEFT_DRIFT);
    expect(step(LEFT_DRIFT, { grounded: false, forwardSpeed: 1 })).toEqual(LEFT_DRIFT);
  });
});

describe("driftTargetAngle", () => {
  const target = (throttle: number, steer: number, state = LEFT_DRIFT): number =>
    driftTargetAngle(state, throttle, steer, drift);

  it("opens with the throttle and is straight with the throttle lifted", () => {
    expect(target(0, 0)).toBeCloseTo(0);
    expect(target(0.5, 0)).toBeCloseTo(target(1, 0) / 2);
    expect(target(1, 0)).toBeCloseTo(drift.maxAngle * drift.neutralAngle);
  });

  it("opens when steering into the corner and closes on opposite lock", () => {
    // A left-hand drift: negative steering turns in, positive steering is opposite lock.
    expect(target(1, -1)).toBeCloseTo(drift.maxAngle);
    expect(target(1, 0.5)).toBeLessThan(target(1, 0));
    expect(target(1, 0.5)).toBeGreaterThan(0);
    expect(target(1, 1)).toBeCloseTo(0);
  });

  it("mirrors for a right-hand drift", () => {
    const right: DriftState = { ...LEFT_DRIFT, direction: -1 };

    expect(target(1, 1, right)).toBeCloseTo(-drift.maxAngle);
    expect(target(1, -1, right)).toBeCloseTo(0);
  });
});
