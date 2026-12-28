import type { Vec3 } from "../physics/math";
import type { VehiclePose } from "../vehicle/vehicle";

/** What is known of a car at a moment of the room's clock, seconds. */
export interface CarReport {
  time: number;
  /** As in `RaceCar.progress`. */
  progress: number;
  pose: VehiclePose;
}

/**
 * Another player's car, put together from the reports that arrive. It is drawn where it should be
 * now, not where it was last heard to be: at 200 km/h a tenth of a second is over a car's length,
 * and of two players side by side each would see themselves ahead.
 */
export interface RemoteCar {
  /** Room time of the latest report, or null before the first. */
  readonly latest: number | null;
  /** Takes a report that has just arrived, in any order. `now` is the time it arrives at. */
  add(report: CarReport, now: number): void;
  /** The car at `time`, or null before the first report. Call once per tick, with the tick's length. */
  advance(time: number, stepSeconds: number): CarReport | null;
}

/** Simulation ticks from one report to the next: twenty a second. */
export const REPORT_TICKS = 3;
/** With no newer report a car goes on as it was going for this long, and then stops, seconds. */
export const MAX_PREDICTION = 0.25;
/** Reports older than the latest by more than this are of no more use, seconds. */
const KEPT_SECONDS = 1;
/** A report from this far in the future is wrong, seconds. Kept, it would push out all the good ones. */
const MAX_AHEAD = 0.5;
/** No car is faster, m/s, and some room for reports close in time, metres. Beyond it the car was put somewhere else. */
const MAX_SPEED = 130;
const TELEPORT_SLACK = 2;
/** More than tyres can do, m/s^2: a bump is over by the time it is heard of, and must not be prolonged. */
const MAX_ACCELERATION = 25;
/** When a report shows the prediction was wrong, the car is brought to the right place at this rate, 1/s. */
const CORRECTION_RATE = 12;
/** An error larger than this is no longer a prediction slightly off, metres: the car goes there at once. */
const MAX_CORRECTION = 6;

const mix = (from: number, to: number, share: number): number => from + (to - from) * share;
const add = (a: Vec3, b: Vec3, factor: number): Vec3 => ({ x: a.x + b.x * factor, y: a.y + b.y * factor, z: a.z + b.z * factor });
const size = (v: Vec3): number => Math.hypot(v.x, v.y, v.z);
const NOWHERE: Vec3 = { x: 0, y: 0, z: 0 };

/**
 * The pose `share` of the way between two, or beyond the second with a share above 1. Only what
 * moves is worked out: pedals, gear and the like stay as in the latest pose reached.
 */
function mixPoses(from: VehiclePose, to: VehiclePose, share: number): VehiclePose {
  const [a, b] = [from.rotation, to.rotation];
  // Opposite quaternions are the same rotation: the shorter way round is between those that agree.
  const sign = a.x * b.x + a.y * b.y + a.z * b.z + a.w * b.w < 0 ? -1 : 1;
  const turn = {
    x: mix(a.x, b.x * sign, share),
    y: mix(a.y, b.y * sign, share),
    z: mix(a.z, b.z * sign, share),
    w: mix(a.w, b.w * sign, share),
  };
  const norm = Math.hypot(turn.x, turn.y, turn.z, turn.w);
  return {
    ...(share < 1 ? from : to),
    position: add(from.position, add(to.position, from.position, -1), share),
    rotation: { x: turn.x / norm, y: turn.y / norm, z: turn.z / norm, w: turn.w / norm },
    wheels: to.wheels.map((wheel, index) => ({ ...wheel, spin: mix(from.wheels[index]?.spin ?? wheel.spin, wheel.spin, share) })),
  };
}

const speedBetween = (from: CarReport, to: CarReport): Vec3 =>
  add(NOWHERE, add(to.pose.position, from.pose.position, -1), 1 / (to.time - from.time));

const isTeleport = (from: CarReport, to: CarReport): boolean =>
  size(add(to.pose.position, from.pose.position, -1)) > MAX_SPEED * (to.time - from.time) + TELEPORT_SLACK;

export function createRemoteCar(): RemoteCar {
  /** In order of time, whatever the order they came in. */
  let reports: CarReport[] = [];
  /** What is still drawn out of place after the last correction, metres. */
  let error = NOWHERE;
  let lastTime: number | null = null;

  /** Index of the latest report not after `time`, -1 if there is none. */
  const lastBy = (time: number): number => {
    let index = reports.length - 1;
    while (index >= 0 && (reports[index]?.time ?? 0) > time) index--;
    return index;
  };

  /** Beyond the latest report: on along the bend the last three were on. */
  const predict = (index: number, time: number): CarReport | null => {
    const [first, second, last] = [reports[index - 2], reports[index - 1], reports[index]];
    if (!last) return null;
    if (!second || isTeleport(second, last)) return { ...last, time };
    const ahead = Math.min(time - last.time, MAX_PREDICTION);
    const between = last.time - second.time;
    let velocity = speedBetween(second, last);
    let position = add(last.pose.position, velocity, ahead);
    if (first && !isTeleport(first, second)) {
      const change = add(velocity, speedBetween(first, second), -1);
      const acceleration = add(NOWHERE, change, 2 / (last.time - first.time));
      const limit = Math.min(1, MAX_ACCELERATION / Math.max(size(acceleration), 0.001));
      // The speed between two reports is that of the moment halfway: half the gap has gone by since.
      velocity = add(velocity, acceleration, (limit * between) / 2);
      position = add(add(last.pose.position, velocity, ahead), acceleration, (limit * ahead ** 2) / 2);
    }
    const share = 1 + ahead / between;
    return { time, progress: mix(second.progress, last.progress, share), pose: { ...mixPoses(second.pose, last.pose, share), position } };
  };

  const at = (time: number): CarReport | null => {
    const index = lastBy(time);
    const before = reports[index];
    const after = reports[index + 1];
    if (!before) return after ? { ...after, time } : null;
    if (!after) return predict(index, time);
    // It waits where it was: drawn between the two places it would fly across.
    if (isTeleport(before, after)) return { ...before, time };
    const share = (time - before.time) / (after.time - before.time);
    return { time, progress: mix(before.progress, after.progress, share), pose: mixPoses(before.pose, after.pose, share) };
  };

  return {
    get latest() {
      return reports.at(-1)?.time ?? null;
    },
    add(report, now) {
      if (report.time > now + MAX_AHEAD) return;
      const after = lastBy(report.time);
      if (reports[after]?.time === report.time) return;
      const drawnBefore = lastTime === null ? null : at(lastTime);
      reports.splice(after + 1, 0, report);
      const oldest = (reports.at(-1)?.time ?? report.time) - KEPT_SECONDS;
      reports = reports.filter(({ time }) => time >= oldest);
      if (!drawnBefore || lastTime === null) return;
      // The car stays where it is drawn, and the difference then goes away a little at a time.
      const drawnNow = at(lastTime);
      if (drawnNow) error = add(add(error, drawnBefore.pose.position, 1), drawnNow.pose.position, -1);
      if (size(error) > MAX_CORRECTION) error = NOWHERE;
    },
    advance(time, stepSeconds) {
      lastTime = time;
      const report = at(time);
      if (!report) return null;
      error = add(NOWHERE, error, Math.exp(-CORRECTION_RATE * stepSeconds));
      return { ...report, pose: { ...report.pose, position: add(report.pose.position, error, 1) } };
    },
  };
}
