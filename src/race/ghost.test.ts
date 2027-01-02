import { describe, expect, it } from "vitest";
import { FIXED_STEP_SECONDS } from "../core/loop";
import { NO_HIT } from "../vehicle/pose";
import type { VehiclePose } from "../vehicle/vehicle";
import { createGhost, type Ghost } from "./ghost";
import type { LapTimes } from "./lapTimer";

const STEP = FIXED_STEP_SECONDS;
/** The line is at z = 0 and the lap is this long, so a pose's `z` says where on the lap it is. */
const LAP_LENGTH = 600;

/** A pose `z` metres past the line. Nothing else about it matters to the ghost. */
function poseAt(z: number): VehiclePose {
  return {
    position: { x: 0, y: 0, z },
    rotation: { x: 0, y: 0, z: 0, w: 1 },
    wheels: [],
    speed: 0,
    rpm: 0,
    gear: 1,
    throttle: 0,
    braking: 0,
    boosting: false,
    boostCharge: 0,
    longAccel: 0,
    latAccel: 0,
    slip: 0,
    drifting: false,
    airborne: false,
    landings: 0,
    landingImpact: 0,
    ...NO_HIT,
  };
}

/**
 * A car on a straight "lap" with the clock a lap timer would keep for it: it drives, and the
 * times follow the rules of `lapTimer.ts` (standing start, flying laps, split of the crossing tick).
 */
function createRun(ghost: Ghost) {
  const times: LapTimes = { running: false, current: 0, last: null, best: null, laps: 0, starts: 0, lastWasBest: false };
  let z = 0;

  /** One simulation tick at `speed`. Returns whether the car crossed the line in it. */
  const tick = (speed: number, counts: boolean): boolean => {
    const before = z;
    z += speed * STEP;
    if (!times.running) {
      times.running = true;
      times.starts += 1;
    }
    times.current += STEP;
    const crossed = z >= LAP_LENGTH;
    if (crossed) {
      z -= LAP_LENGTH;
      const afterLine = STEP * (z / (z + LAP_LENGTH - before));
      if (counts) {
        times.last = times.current - afterLine;
        times.lastWasBest = times.best === null || times.last < times.best;
        if (times.lastWasBest) times.best = times.last;
        times.laps += 1;
      }
      times.current = afterLine;
      times.starts += 1;
    }
    ghost.step(poseAt(z), times, STEP);
    return crossed;
  };

  return {
    times,
    /** Waits on the grid for a tick, as before the start. */
    wait(): void {
      ghost.step(poseAt(z), times, STEP);
    },
    /** Puts the car back on the grid, as the game does: timer and ghost reset, no tick in between. */
    reset(): void {
      times.running = false;
      times.current = 0;
      z = 0;
      ghost.reset(poseAt(z));
    },
    /** Drives from wherever the car is to just past the next crossing of the line. */
    lap(speed: number, counts = true): void {
      while (!tick(speed, counts));
    },
    /** Drives part of a lap. */
    drive(speed: number, metres: number): void {
      for (let covered = 0; covered < metres; covered += speed * STEP) tick(speed, true);
    },
  };
}

/**
 * Digits for laps driven at a speed other than the lap before: the car changes speed on a tick,
 * not on the line, so such a lap is off its round time by a fraction of a tick.
 */
const AFTER_SPEED_CHANGE = { seconds: 1, metres: 0 };

/** Where the ghost is drawn at a moment of its lap, metres past the line. */
function ghostZ(ghost: Ghost, lapSeconds: number): number | null {
  const sample = ghost.sample(lapSeconds);
  if (!sample) return null;
  let from = sample.previous.position.z;
  let to = sample.current.position.z;
  // `z` wraps at the line, which the first pair of frames and the last one straddle.
  if (to < from) {
    if (lapSeconds < 1) from -= LAP_LENGTH;
    else to += LAP_LENGTH;
  }
  return from + (to - from) * sample.alpha;
}

describe("ghost", () => {
  it("has nothing to show before the first counted lap", () => {
    const ghost = createGhost();
    const run = createRun(ghost);
    run.wait();
    run.drive(50, 300);
    expect(ghost.lapSeconds).toBeNull();
    expect(ghost.sample(1)).toBeNull();
  });

  it("replays the lap where the car was at each moment of it", () => {
    const ghost = createGhost();
    const run = createRun(ghost);
    run.wait();
    run.lap(50);
    expect(ghost.lapSeconds).toBeCloseTo(LAP_LENGTH / 50, 6);

    // Not only on the ticks: any moment of the lap, from the line to the line.
    for (const seconds of [0, 0.004, 1, 3.3333, 7.77, 11.99, 12]) {
      expect(ghostZ(ghost, seconds), `at ${seconds} s`).toBeCloseTo(50 * seconds, 6);
    }
  });

  it("places a flying lap from the line, though the lap began partway through a tick", () => {
    const ghost = createGhost();
    const run = createRun(ghost);
    run.wait();
    // A lap that does not count first, so the one recorded is flying and at one steady speed.
    run.lap(53, false);
    run.lap(53);
    expect(ghost.lapSeconds).toBeCloseTo(LAP_LENGTH / 53, 6);
    expect(ghostZ(ghost, 0)).toBeCloseTo(0, 6);
    expect(ghostZ(ghost, 0.001)).toBeCloseTo(0.053, 6);
    expect(ghostZ(ghost, 5)).toBeCloseTo(265, 6);
    // And to the line: the lap ends partway through a tick too.
    const lapSeconds = ghost.lapSeconds ?? Number.NaN;
    expect(ghostZ(ghost, lapSeconds - 0.003)).toBeCloseTo(LAP_LENGTH - 0.159, 6);
    expect(ghostZ(ghost, lapSeconds)).toBeCloseTo(LAP_LENGTH, 6);
    expect(ghost.sample(lapSeconds + 0.003)).toBeNull();
  });

  it("disappears once its lap is over", () => {
    const ghost = createGhost();
    const run = createRun(ghost);
    run.wait();
    run.lap(50);
    expect(ghost.sample(12)).not.toBeNull();
    expect(ghost.sample(12.01)).toBeNull();
  });

  it("keeps the fastest lap, whatever comes after", () => {
    const ghost = createGhost();
    const run = createRun(ghost);
    run.wait();
    run.lap(50);
    run.lap(60);
    const fastest = ghost.lapSeconds;
    expect(fastest).toBeCloseTo(10, AFTER_SPEED_CHANGE.seconds);
    run.lap(40);
    expect(ghost.lapSeconds).toBe(fastest);
    expect(ghostZ(ghost, 5)).toBeCloseTo(300, AFTER_SPEED_CHANGE.metres);
  });

  it("ignores a lap the timer did not count", () => {
    const ghost = createGhost();
    const run = createRun(ghost);
    run.wait();
    run.lap(50);
    run.lap(90, false);
    expect(ghost.lapSeconds).toBeCloseTo(12, 6);
    // The lap after the void one is recorded from its own line, not from the void one.
    run.lap(60);
    expect(ghost.lapSeconds).toBeCloseTo(10, AFTER_SPEED_CHANGE.seconds);
    expect(ghostZ(ghost, 2)).toBeCloseTo(120, AFTER_SPEED_CHANGE.metres);
  });

  it("drops the lap in progress on a reset and keeps the ghost", () => {
    const ghost = createGhost();
    const run = createRun(ghost);
    run.wait();
    run.lap(50);
    run.drive(80, 400);
    run.reset();
    run.wait();
    expect(ghost.lapSeconds).toBeCloseTo(12, 6);

    // From the grid again: the lap is the one driven after the reset, with nothing of the one before.
    run.lap(60);
    expect(ghost.lapSeconds).toBeCloseTo(10, 6);
    expect(ghostZ(ghost, 0)).toBeCloseTo(0, 6);
    expect(ghostZ(ghost, 4)).toBeCloseTo(240, 6);
  });

  it("starts the lap after a reset on the grid, even with no tick spent waiting there", () => {
    const ghost = createGhost();
    const run = createRun(ghost);
    run.wait();
    run.drive(50, 400);
    run.reset();
    run.lap(50);
    // The car was 400 m round the lap before the reset: the ghost starts from the grid all the same.
    expect(ghostZ(ghost, 0)).toBeCloseTo(0, 6);
    expect(ghostZ(ghost, STEP / 2)).toBeCloseTo((50 * STEP) / 2, 6);
  });

  it("does not record a lap longer than it is willing to keep, and records the next one", () => {
    const ghost = createGhost();
    const run = createRun(ghost);
    run.wait();
    // Eleven minutes round the lap.
    run.lap(LAP_LENGTH / 660);
    expect(ghost.lapSeconds).toBeNull();
    run.lap(50);
    expect(ghost.lapSeconds).toBeCloseTo(12, AFTER_SPEED_CHANGE.seconds);
    expect(ghost.sample(6)).not.toBeNull();
  });
});
