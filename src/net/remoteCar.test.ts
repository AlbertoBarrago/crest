import { describe, expect, it } from "vitest";
import { FIXED_STEP_SECONDS } from "../core/loop";
import type { VehiclePose } from "../vehicle/vehicle";
import { createRoomClock, createTickClock } from "./clock";
import { MAX_PREDICTION, REPORT_TICKS, createRemoteCar, type CarReport } from "./remoteCar";
import { drivingPose } from "./testPose";

/** The same sequence at every run, 0 to 1. */
function createRandom(): () => number {
  let seed = 12345;
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 0x100000000;
  };
}

describe("room clock", () => {
  /** The room's clock is this far ahead of the player's. */
  const AHEAD = 1000;

  it("finds the room's time through an uneven connection", () => {
    const random = createRandom();
    const clock = createRoomClock();
    expect(clock.synced).toBe(false);
    let previous = -Infinity;
    for (let local = 0; local < 20; local += 0.5) {
      const there = 0.02 + random() * 0.1;
      const back = 0.02 + random() * 0.1;
      clock.answer(local, local + there + back, local + there + AHEAD);
      const now = clock.now(local + there + back);
      expect(now).toBeGreaterThan(previous);
      previous = now;
    }
    expect(clock.synced).toBe(true);
    expect(Math.abs(clock.now(20) - 20 - AHEAD)).toBeLessThan(0.03);
  });

  it("corrects a small error without a jump and a large one at once", () => {
    const clock = createRoomClock();
    clock.answer(0, 0.2, 5.1);
    expect(clock.now(0.2)).toBeCloseTo(5.2);
    // A quicker answer: the first was 80 ms out.
    clock.answer(1, 1.02, 5.93);
    expect(clock.now(1.02)).toBeGreaterThan(5.94);
    expect(clock.now(4)).toBeCloseTo(8.92);
    clock.answer(5, 5.01, 100);
    expect(clock.now(5.01)).toBeCloseTo(100.005);
  });
});

describe("tick clock", () => {
  it("gives even ticks from an uneven frame rate, and stays with the room", () => {
    const random = createRandom();
    const next = createTickClock();
    let room = 100;
    let owed = 0;
    let previous: number | null = null;
    for (let frame = 0; frame < 600; frame++) {
      const length = 0.008 + random() * 0.03;
      room += length;
      owed += length;
      while (owed >= FIXED_STEP_SECONDS) {
        owed -= FIXED_STEP_SECONDS;
        const time = next(room, FIXED_STEP_SECONDS);
        if (previous !== null) expect(Math.abs(time - previous - FIXED_STEP_SECONDS)).toBeLessThan(0.0004);
        previous = time;
      }
    }
    expect(Math.abs((previous ?? 0) - room)).toBeLessThan(0.04);
    // After standing still the ticks are at once where the room is.
    expect(next(room + 30, FIXED_STEP_SECONDS)).toBe(room + 30);
  });
});

describe("remote car", () => {
  const RADIUS = 90;
  const SPEED = 45;
  const STEP = FIXED_STEP_SECONDS;
  /** Driving round a bend: at any time it is known where the car really is. */
  const truth = (time: number): CarReport => {
    const angle = (time * SPEED) / RADIUS;
    return {
      time,
      progress: (time * SPEED) / 2,
      pose: drivingPose({
        position: { x: Math.cos(angle) * RADIUS, y: 1, z: Math.sin(angle) * RADIUS },
        rotation: { x: 0, y: Math.sin(-angle / 2), z: 0, w: Math.cos(-angle / 2) },
      }),
    };
  };
  const apart = (a: VehiclePose, b: VehiclePose): number =>
    Math.hypot(a.position.x - b.position.x, a.position.y - b.position.y, a.position.z - b.position.z);
  const along = (time: number, z: number): CarReport => ({ time, progress: z / 2, pose: drivingPose({ position: { x: 0, y: 0, z } }) });

  /** Drives for 20 s through a connection. Returns the worst error in what is drawn and the worst jump, metres. */
  function drive(network: { delay: number; jitter: number; loss: number }): { error: number; jump: number } {
    const random = createRandom();
    const car = createRemoteCar();
    const travelling: { arrives: number; time: number }[] = [];
    let error = 0;
    let jump = 0;
    let previous: VehiclePose | null = null;
    for (let tick = 0; tick < 1200; tick++) {
      const now = tick * STEP;
      if (tick % REPORT_TICKS === 0 && random() >= network.loss) {
        travelling.push({ arrives: now + network.delay + random() * network.jitter, time: now });
      }
      // Looked through from the newest, so that reports arriving together come in the wrong order.
      for (let index = travelling.length - 1; index >= 0; index--) {
        const report = travelling[index]!;
        if (report.arrives > now) continue;
        car.add(truth(report.time), now);
        travelling.splice(index, 1);
      }
      const drawn = car.advance(now, STEP);
      if (!drawn) continue;
      if (now > 1) {
        error = Math.max(error, apart(drawn.pose, truth(now).pose));
        // Beyond the distance the car drives in a tick anyway.
        if (previous) jump = Math.max(jump, apart(drawn.pose, previous) - SPEED * STEP);
      }
      previous = drawn.pose;
    }
    return { error, jump };
  }

  it("is drawn where it is now on a good connection", () => {
    const { error, jump } = drive({ delay: 0.03, jitter: 0.02, loss: 0 });
    expect(error).toBeLessThan(0.15);
    expect(jump).toBeLessThan(0.05);
  });

  it("stays near it, with no jumps, when reports come late, lost and out of order", () => {
    const { error, jump } = drive({ delay: 0.06, jitter: 0.06, loss: 0.1 });
    expect(error).toBeLessThan(1);
    expect(jump).toBeLessThan(0.3);
  });

  it("goes on for a moment when nothing arrives, and then stops", () => {
    const car = createRemoteCar();
    expect(car.advance(0, STEP)).toBeNull();
    car.add(along(1, 0), 1);
    car.add(along(1.05, 2), 1.05);
    expect(car.advance(1.1, STEP)?.pose.position.z).toBeCloseTo(4);
    expect(car.advance(1.1, STEP)?.progress).toBeCloseTo(2);
    const stopped = 2 + (MAX_PREDICTION / 0.05) * 2;
    expect(car.advance(3, STEP)?.pose.position.z).toBeCloseTo(stopped);
    expect(car.advance(9, STEP)?.pose.position.z).toBeCloseTo(stopped);
  });

  it("does not sweep a car that was put back on the road", () => {
    const car = createRemoteCar();
    car.add(along(1, 0), 1);
    car.advance(1, STEP);
    car.add(along(1.05, 80), 1.05);
    expect(car.advance(1.05, STEP)?.pose.position.z).toBe(80);
    expect(car.advance(1.1, STEP)?.pose.position.z).toBe(80);
  });

  it("is not thrown off by a report from the future", () => {
    const car = createRemoteCar();
    car.add(along(1, 5), 1);
    car.add(along(5000, 9), 1.01);
    expect(car.advance(1.02, STEP)?.pose.position.z).toBe(5);
  });

  it("turns the short way round", () => {
    const car = createRemoteCar();
    const half = Math.SQRT1_2;
    const turned = (time: number, sign: number): CarReport => ({
      time,
      progress: 0,
      pose: drivingPose({ rotation: { x: 0, y: half * sign, z: 0, w: half * sign } }),
    });
    car.add(turned(1, 1), 1);
    car.add(turned(1.05, -1), 1.05);
    expect(Math.abs(car.advance(1.025, STEP)?.pose.rotation.y ?? 0)).toBeCloseTo(half);
  });
});
