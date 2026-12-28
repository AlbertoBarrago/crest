import { describe, expect, it } from "vitest";
import { FIXED_STEP_SECONDS } from "../core/loop";
import type { Vec3 } from "../physics/math";
import { CIRCUIT } from "../track/circuit";
import { buildTrack, type Track } from "../track/track";
import { createLapTimer, formatLapTime, type LapTimer } from "./lapTimer";

const track = buildTrack(CIRCUIT);
const SPEED = 50;

/** Point on the centre line `distance` metres from the start line, wrapping around the lap. */
function pointAt(source: Track, distance: number): Vec3 {
  const count = source.stations.length;
  const along = (((distance % source.length) + source.length) % source.length) / source.spacing;
  const index = Math.floor(along) % count;
  const here = source.stations[index];
  const next = source.stations[(index + 1) % count];
  if (!here || !next) throw new Error("The track has no stations");
  const t = along - Math.floor(along);
  return {
    x: here.position.x + (next.position.x - here.position.x) * t,
    y: here.position.y + (next.position.y - here.position.y) * t,
    z: here.position.z + (next.position.z - here.position.z) * t,
  };
}

/** Moves along the centre line from `from` to `to` metres at a steady speed, one tick at a time. */
function drive(timer: LapTimer, from: number, to: number, speed = SPEED): number {
  const direction = Math.sign(to - from);
  let distance = from;
  while ((to - distance) * direction > 0) {
    distance += direction * speed * FIXED_STEP_SECONDS;
    timer.step(pointAt(track, distance), direction * speed, FIXED_STEP_SECONDS);
  }
  return distance;
}

describe("formatLapTime", () => {
  it("writes minutes, seconds and milliseconds", () => {
    expect(formatLapTime(83.4567)).toBe("1:23.457");
    expect(formatLapTime(5.02)).toBe("0:05.020");
    expect(formatLapTime(59.9996)).toBe("1:00.000");
  });
});

describe("lap timer", () => {
  it("waits on the grid until the car moves", () => {
    const timer = createLapTimer(track);
    for (let tick = 0; tick < 120; tick++) timer.step(pointAt(track, 0), 0, FIXED_STEP_SECONDS);
    expect(timer.times.running).toBe(false);
    expect(timer.times.current).toBe(0);

    timer.step(pointAt(track, 0.1), 3, FIXED_STEP_SECONDS);
    expect(timer.times.running).toBe(true);
    expect(timer.times.current).toBeCloseTo(FIXED_STEP_SECONDS);
  });

  it("times a lap to the millisecond, not to the tick", () => {
    const timer = createLapTimer(track);
    drive(timer, 0, track.length + 20);
    expect(timer.times.laps).toBe(1);
    expect(timer.times.last).toBeCloseTo(track.length / SPEED, 2);
    expect(timer.times.lastWasBest).toBe(true);
    expect(timer.times.best).toBe(timer.times.last);
    // The clock of the next lap already holds the time since the line.
    expect(timer.times.current).toBeGreaterThan(0);
    expect(timer.times.current).toBeLessThan(1);
  });

  it("keeps the best of several laps", () => {
    const timer = createLapTimer(track);
    const afterFirst = drive(timer, 0, track.length + 20);
    const afterSecond = drive(timer, afterFirst, 2 * track.length + 20, 70);
    expect(timer.times.laps).toBe(2);
    expect(timer.times.lastWasBest).toBe(true);
    const fast = timer.times.best;

    drive(timer, afterSecond, 3 * track.length + 20, 40);
    expect(timer.times.laps).toBe(3);
    expect(timer.times.lastWasBest).toBe(false);
    expect(timer.times.best).toBe(fast);
    expect(timer.times.last).toBeGreaterThan(fast ?? Infinity);
  });

  it("does not count a lap that skipped part of the track", () => {
    const timer = createLapTimer(track);
    drive(timer, 0, track.length * 0.1);
    // Rejoin far ahead, as after a cut across the infield.
    drive(timer, track.length * 0.9, track.length + 20);
    expect(timer.times.laps).toBe(0);
    expect(timer.times.last).toBeNull();
    // The line still starts a fresh lap, and that one counts.
    expect(timer.times.current).toBeLessThan(1);
    drive(timer, 20, track.length + 20);
    expect(timer.times.laps).toBe(1);
  });

  it("does not count a lap with a short cut in it", () => {
    for (const [leave, rejoin] of [[0.4, 0.6], [0.05, 0.3], [0.7, 0.97]] as const) {
      const timer = createLapTimer(track);
      drive(timer, 0, track.length * leave);
      drive(timer, track.length * rejoin, track.length + 20);
      expect(timer.times.laps, `cut from ${leave} to ${rejoin}`).toBe(0);
    }
  });

  it("does not count reaching the line backwards from part way round", () => {
    const timer = createLapTimer(track);
    const out = drive(timer, 0, track.length * 0.35);
    const back = drive(timer, out, -track.length * 0.35);
    drive(timer, back, 20);
    expect(timer.times.laps).toBe(0);
  });

  it("counts a lap with a spin that loses ground", () => {
    const timer = createLapTimer(track);
    const out = drive(timer, 0, track.length * 0.5);
    const back = drive(timer, out, track.length * 0.5 - 30);
    drive(timer, back, track.length + 20);
    expect(timer.times.laps).toBe(1);
  });

  it("does not count backing over the line and crossing it again", () => {
    const timer = createLapTimer(track);
    const ahead = drive(timer, 0, 30);
    const behind = drive(timer, ahead, -30);
    drive(timer, behind, 30);
    expect(timer.times.laps).toBe(0);
    expect(timer.times.best).toBeNull();
  });

  it("keeps the best time through a reset and waits on the grid again", () => {
    const timer = createLapTimer(track);
    drive(timer, 0, track.length + 200);
    const best = timer.times.best;
    timer.reset();
    expect(timer.times.running).toBe(false);
    expect(timer.times.current).toBe(0);
    expect(timer.times.best).toBe(best);

    // Back on the grid, a lap needs the whole track again.
    drive(timer, 0, track.length + 20, 80);
    expect(timer.times.laps).toBe(2);
    expect(timer.times.best).toBeLessThan(best ?? 0);
  });

  it("counts every lap begun, counted or not", () => {
    const timer = createLapTimer(track);
    timer.step(pointAt(track, 0), 0, FIXED_STEP_SECONDS);
    expect(timer.times.starts).toBe(0);

    // From the grid, then over the line at the end of a lap that counts.
    const afterFirst = drive(timer, 0, track.length * 0.1);
    expect(timer.times.starts).toBe(1);
    drive(timer, afterFirst, track.length + 20);
    expect(timer.times.starts).toBe(2);

    // A lap with a cut in it does not count, but the line still begins the next one.
    drive(timer, 20, track.length * 0.1);
    drive(timer, track.length * 0.9, track.length + 20);
    expect(timer.times.laps).toBe(1);
    expect(timer.times.starts).toBe(3);

    // A reset is not a lap begun: the next one begins when the car leaves the grid.
    timer.reset();
    expect(timer.times.starts).toBe(3);
    drive(timer, 0, 20);
    expect(timer.times.starts).toBe(4);
  });

  it("times the first lap from the grid, over the line and all the way round", () => {
    const timer = createLapTimer(track);
    drive(timer, -6, 20);
    expect(timer.times.starts).toBe(1);
    expect(timer.times.current).toBeCloseTo(26 / SPEED, 1);
    drive(timer, 20, track.length + 20);
    expect(timer.times.laps).toBe(1);
    expect(timer.times.last).toBeCloseTo((track.length + 6) / SPEED, 1);
    expect(timer.times.starts).toBe(2);
  });

  it("starts the clock for a car that leaves the grid in reverse", () => {
    const timer = createLapTimer(track);
    timer.step(pointAt(track, -6.1), -3, FIXED_STEP_SECONDS);
    expect(timer.times.running).toBe(true);
  });

  it("does not count a lap for a car that crept down the road before the clock started", () => {
    const timer = createLapTimer(track);
    for (let distance = -6; distance < 100; distance += 0.1) timer.step(pointAt(track, distance), 0.4, FIXED_STEP_SECONDS);
    expect(timer.times.running).toBe(false);
    drive(timer, 100, track.length + 20);
    expect(timer.times.laps).toBe(0);
  });

  it("does not count a cut on the lap that began on the grid", () => {
    const timer = createLapTimer(track);
    drive(timer, -6, track.length * 0.3);
    drive(timer, track.length * 0.6, track.length + 20);
    expect(timer.times.laps).toBe(0);
  });

  it("starts from a stored best time", () => {
    const timer = createLapTimer(track, 10);
    drive(timer, 0, track.length + 20);
    expect(timer.times.lastWasBest).toBe(false);
    expect(timer.times.best).toBe(10);
  });
});
