import { describe, expect, it } from "vitest";
import { FIXED_STEP_SECONDS } from "../core/loop";
import type { Quat } from "../physics/math";
import { createGhostRecorder, decodeGhost, encodeGhost, ghostMatchesLap, sampleGhost, type GhostLap, type GhostRecorder } from "./ghost";
import type { LapTimes } from "./lapTimer";

const UPRIGHT: Quat = { x: 0, y: 0, z: 0, w: 1 };
const yaw = (angle: number): Quat => ({ x: 0, y: Math.sin(angle / 2), z: 0, w: Math.cos(angle / 2) });

/**
 * Plays the lap timer's part: a car moving along +Z at `speed`, whose lap clock runs for
 * `lapSeconds` and then restarts. `counts` says whether that lap is recorded as valid, `best`
 * whether it sets the best time.
 */
function runLap(
  recorder: GhostRecorder,
  times: LapTimes,
  speed: number,
  lapSeconds: number,
  outcome: { counts: boolean; best: boolean },
): void {
  times.running = true;
  const ticks = Math.round(lapSeconds / FIXED_STEP_SECONDS);
  for (let tick = 1; tick <= ticks; tick++) {
    times.current += FIXED_STEP_SECONDS;
    recorder.step({ position: { x: 0, y: 0, z: speed * times.current }, rotation: UPRIGHT }, times);
  }
  // The tick that crosses the line: the clock restarts a little way into the next lap.
  const afterLine = FIXED_STEP_SECONDS / 2;
  if (outcome.counts) {
    times.last = times.current + FIXED_STEP_SECONDS - afterLine;
    times.lastWasBest = outcome.best;
    if (outcome.best) times.best = times.last;
    times.laps += 1;
  }
  const z = speed * (times.current + FIXED_STEP_SECONDS);
  times.current = afterLine;
  recorder.step({ position: { x: 0, y: 0, z }, rotation: UPRIGHT }, times);
}

const freshTimes = (): LapTimes => ({ running: false, current: 0, last: null, best: null, laps: 0, lastWasBest: false });

describe("ghost recorder", () => {
  it("has no ghost until a lap is completed", () => {
    const recorder = createGhostRecorder();
    const times = freshTimes();
    recorder.step({ position: { x: 0, y: 0, z: 0 }, rotation: UPRIGHT }, times);
    expect(recorder.best).toBeNull();
    runLap(recorder, times, 40, 10, { counts: false, best: false });
    expect(recorder.best).toBeNull();
  });

  it("keeps the lap that set the best time, from the line to just past it", () => {
    const recorder = createGhostRecorder();
    const times = freshTimes();
    runLap(recorder, times, 40, 10, { counts: true, best: true });

    const lap = recorder.best;
    if (!lap) throw new Error("No ghost was recorded");
    expect(lap[0]?.time).toBeCloseTo(FIXED_STEP_SECONDS);
    expect(lap[lap.length - 1]?.time).toBeGreaterThanOrEqual(times.last ?? Infinity);
    // 20 samples a second, not one per tick and not one every four.
    expect(lap.length).toBeGreaterThan(195);
    expect(lap.length).toBeLessThan(205);
    expect(ghostMatchesLap(lap, times.last ?? 0)).toBe(true);
    expect(ghostMatchesLap(lap, (times.last ?? 0) - 0.5)).toBe(false);
    expect(ghostMatchesLap(lap, (times.last ?? 0) + 0.5)).toBe(false);
    // Half way through the lap the ghost is half way down the road.
    expect(sampleGhost(lap, 5)?.position.z).toBeCloseTo(200, 1);
  });

  it("is not replaced by a slower lap or by one that did not count", () => {
    const recorder = createGhostRecorder();
    const times = freshTimes();
    runLap(recorder, times, 40, 10, { counts: true, best: true });
    const fast = recorder.best;
    runLap(recorder, times, 30, 12, { counts: true, best: false });
    runLap(recorder, times, 60, 6, { counts: false, best: false });
    expect(recorder.best).toBe(fast);

    runLap(recorder, times, 50, 8, { counts: true, best: true });
    expect(recorder.best).not.toBe(fast);
    expect(sampleGhost(recorder.best ?? [], 4)?.position.z).toBeCloseTo(200, 0);
  });

  it("does not keep a lap that went on for too long", () => {
    const recorder = createGhostRecorder();
    const times = freshTimes();
    runLap(recorder, times, 1, 700, { counts: true, best: true });
    expect(recorder.best).toBeNull();
    // The next lap is recorded normally.
    runLap(recorder, times, 40, 10, { counts: true, best: true });
    expect(recorder.best).not.toBeNull();
  });

  it("drops the lap in progress on a reset", () => {
    const recorder = createGhostRecorder();
    const times = freshTimes();
    runLap(recorder, times, 40, 10, { counts: true, best: true });
    const kept = recorder.best;

    // Half a lap, then back to the grid.
    for (let tick = 0; tick < 200; tick++) {
      times.current += FIXED_STEP_SECONDS;
      recorder.step({ position: { x: 99, y: 0, z: 0 }, rotation: UPRIGHT }, times);
    }
    times.running = false;
    times.current = 0;
    recorder.reset();
    expect(recorder.best).toBe(kept);

    runLap(recorder, times, 50, 8, { counts: true, best: true });
    const lap = recorder.best ?? [];
    expect(lap.every((sample) => sample.position.x === 0)).toBe(true);
    expect(lap[0]?.time).toBeCloseTo(FIXED_STEP_SECONDS);
  });
});

describe("sampleGhost", () => {
  const lap: GhostLap = [
    { time: 0, position: { x: 0, y: 0, z: 0 }, rotation: yaw(0) },
    { time: 1, position: { x: 10, y: 2, z: 0 }, rotation: yaw(0.4) },
    { time: 2, position: { x: 10, y: 2, z: 20 }, rotation: { x: -0, y: -Math.sin(0.4), z: -0, w: -Math.cos(0.4) } },
  ];

  it("interpolates position and heading between samples", () => {
    const placement = sampleGhost(lap, 0.5);
    expect(placement?.position).toEqual({ x: 5, y: 1, z: 0 });
    expect(placement?.rotation.y).toBeCloseTo(Math.sin(0.1), 3);
    expect(placement?.rotation.w).toBeCloseTo(Math.cos(0.1), 3);
  });

  it("turns the short way when a sample stores the opposite quaternion", () => {
    // yaw(0.4) to yaw(0.8) written as its negation: half way is yaw(0.6), not a flip.
    const rotation = sampleGhost(lap, 1.5)?.rotation;
    expect(Math.abs(rotation?.y ?? 0)).toBeCloseTo(Math.sin(0.3), 3);
    expect(Math.hypot(rotation?.x ?? 0, rotation?.y ?? 0, rotation?.z ?? 0, rotation?.w ?? 0)).toBeCloseTo(1);
  });

  it("waits at the first sample and disappears after the last", () => {
    expect(sampleGhost(lap, -0.2)?.position).toEqual({ x: 0, y: 0, z: 0 });
    expect(sampleGhost(lap, 2)?.position.z).toBeCloseTo(20);
    expect(sampleGhost(lap, 2.01)).toBeNull();
    expect(sampleGhost([], 0)).toBeNull();
  });
});

describe("ghost storage format", () => {
  it("survives a round trip to within a centimetre", () => {
    const recorder = createGhostRecorder();
    runLap(recorder, freshTimes(), 43.21, 10, { counts: true, best: true });
    const lap = recorder.best ?? [];
    const restored = decodeGhost(encodeGhost(lap));
    expect(restored).toHaveLength(lap.length);
    expect(sampleGhost(restored ?? [], 7.123)?.position.z).toBeCloseTo(sampleGhost(lap, 7.123)?.position.z ?? 0, 2);
  });

  it("rejects anything that is not a stored lap", () => {
    const row = [0, 0, 0, 0, 0, 0, 0, 1];
    const later = [1, 0, 0, 0, 0, 0, 0, 1];
    expect(decodeGhost(JSON.stringify({ version: 1, samples: [row, later] }))).toHaveLength(2);
    expect(decodeGhost("not json")).toBeNull();
    expect(decodeGhost("null")).toBeNull();
    expect(decodeGhost(JSON.stringify({ version: 2, samples: [row, later] }))).toBeNull();
    expect(decodeGhost(JSON.stringify({ version: 1, samples: [row] }))).toBeNull();
    expect(decodeGhost(JSON.stringify({ version: 1, samples: [row, [1, 2, 3]] }))).toBeNull();
    expect(decodeGhost(JSON.stringify({ version: 1, samples: [row, [1, 0, 0, null, 0, 0, 0, 1]] }))).toBeNull();
    expect(decodeGhost(JSON.stringify({ version: 1, samples: [row, [1, 0, 0, 0, 0, 0, 0, 0]] }))).toBeNull();
    // Time must move forward, or interpolation divides by zero.
    expect(decodeGhost(JSON.stringify({ version: 1, samples: [later, row] }))).toBeNull();
  });
});
