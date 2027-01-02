import type RAPIER from "@dimforge/rapier3d-compat";
import { beforeAll, describe, expect, it } from "vitest";
import { NEUTRAL_INPUT, type DriveInput } from "../core/input";
import { FIXED_STEP_SECONDS } from "../core/loop";
import { ARENA_LEVEL, withCar } from "../level/level";
import { rotateVector } from "../physics/math";
import { createWorld, initPhysics } from "../physics/world";
import { TRACKS } from "../track/catalogue";
import { CARS, CAR_IDS, type Car } from "./cars";
import { DEFAULT_TUNING, type VehicleTuning } from "./tuning";
import { createVehicle, type Vehicle } from "./vehicle";

interface Rig {
  world: RAPIER.World;
  vehicle: Vehicle;
}

beforeAll(initPhysics);

/** Flat ground with room for any of them to get to its top speed. */
function onOpenGround({ tuning }: Car, change: Partial<VehicleTuning> = {}): Rig {
  const world = createWorld({ ...ARENA_LEVEL, ground: { halfSize: 9000, surface: "tarmac" }, boxes: [] });
  return { world, vehicle: createVehicle(world, { ...structuredClone(tuning), ...change }, { x: 0, y: 0.8, z: -8000 }) };
}

const uprightness = ({ vehicle }: Rig): number => rotateVector(vehicle.currentPose.rotation, { x: 0, y: 1, z: 0 }).y;
/** Radians from +Z toward +X. */
const heading = ({ vehicle }: Rig): number => {
  const nose = rotateVector(vehicle.currentPose.rotation, { x: 0, y: 0, z: 1 });
  return Math.atan2(nose.x, nose.z);
};

function drive({ world, vehicle }: Rig, input: Partial<DriveInput>, seconds: number, onTick?: () => void): void {
  for (let tick = 0; tick < Math.round(seconds / FIXED_STEP_SECONDS); tick++) {
    vehicle.applyInput({ ...NEUTRAL_INPUT, ...input }, FIXED_STEP_SECONDS);
    world.step();
    vehicle.capturePose();
    onTick?.();
  }
}

/** Flat out until it does `speed`, m/s. Returns the seconds it took. */
function reach(rig: Rig, speed: number): number {
  let seconds = 0;
  for (; rig.vehicle.forwardSpeed < speed; seconds += FIXED_STEP_SECONDS) {
    if (seconds > 60) throw new Error(`Never got to ${speed} m/s`);
    drive(rig, { throttle: 1 }, FIXED_STEP_SECONDS);
  }
  return seconds;
}

/** The hardest it turns at full lock without sliding away, from `speed`, m/s^2. */
function cornering(car: Car, speed: number): number {
  const rig = onOpenGround(car);
  reach(rig, speed);
  let hardest = 0;
  drive(rig, { throttle: 0.4, steer: 1 }, 1, () => (hardest = Math.max(hardest, Math.abs(rig.vehicle.currentPose.latAccel))));
  expect(rig.vehicle.currentPose.drifting).toBe(false);
  return hardest;
}

/** Metres to stop from 50 m/s. */
function stopping(car: Car): number {
  const rig = onOpenGround(car);
  reach(rig, 50);
  const from = rig.vehicle.currentPose.position.z;
  while (rig.vehicle.forwardSpeed > 0.5) drive(rig, { brake: 1 }, FIXED_STEP_SECONDS);
  return rig.vehicle.currentPose.position.z - from;
}

it("the tracks there were before the other cars are driven with the car of always", () => {
  for (const { id, car } of TRACKS) {
    if (["circuit", "galewind", "thornknot"].includes(id)) expect(CARS[car].tuning).toBe(DEFAULT_TUNING);
  }
});

describe.each(CAR_IDS.map((id) => CARS[id]))("the $name", (car) => {
  const { engine, boost, steering } = car.tuning;

  it("stands still where the level puts it, clear of the ground", () => {
    const level = withCar({ ...ARENA_LEVEL, boxes: [] }, car);
    const world = createWorld(level);
    const rig = { world, vehicle: createVehicle(world, structuredClone(car.tuning), level.spawn) };
    drive(rig, {}, 2, () => expect(rig.vehicle.wheelsInContact).toBe(4));
    expect(Math.abs(rig.vehicle.currentPose.position.y - level.spawn.y)).toBeLessThan(0.01);
    expect(rig.vehicle.currentPose.position.y - car.tuning.chassis.halfHeight).toBeGreaterThan(0.15);
  });

  it("gets to its top speed, and with the boost never to what the server takes for a made-up lap", () => {
    const rig = onOpenGround(car, { boost: { ...boost, startCharge: 1, fullBurnSeconds: 1000 } });
    reach(rig, engine.topSpeed * 0.97);
    drive(rig, { throttle: 1, boost: true }, 20);
    expect(rig.vehicle.forwardSpeed).toBeGreaterThan(engine.topSpeed * 1.08);
    // `TOP_SPEED` in `net/lapCheck.ts` is 110: room for a long way downhill.
    expect(rig.vehicle.forwardSpeed).toBeLessThan(100);
  });

  it("brakes from its top speed to a stop without coming round, even with the wheels turned", () => {
    for (const steer of [0, 0.15, 0.4]) {
      const rig = onOpenGround(car);
      reach(rig, engine.topSpeed * 0.95);
      let widestSlip = 0;
      let lowest = 1;
      // In a corner first, and hard on the brakes in the middle of it.
      drive(rig, { throttle: 0.5, steer }, 0.5);
      for (let seconds = 0; rig.vehicle.forwardSpeed > 1 && seconds < 15; seconds += FIXED_STEP_SECONDS) {
        drive(rig, { brake: 1, steer }, FIXED_STEP_SECONDS);
        const { slip, speed } = rig.vehicle.currentPose;
        if (speed > 8) widestSlip = Math.max(widestSlip, Math.atan2(slip, speed));
        lowest = Math.min(lowest, uprightness(rig));
      }
      expect(rig.vehicle.forwardSpeed).toBeLessThanOrEqual(1);
      expect(widestSlip, `steering ${steer}`).toBeLessThan(0.2);
      expect(lowest).toBeGreaterThan(0.95);
      if (steer === 0) expect(Math.abs(heading(rig))).toBeLessThan(0.02);
    }
  });

  it("keeps its wheels down through the hardest change of direction", () => {
    for (const speed of [25, 45, engine.topSpeed * 0.9]) {
      const rig = onOpenGround(car);
      reach(rig, speed);
      let lowest = 1;
      for (const steer of [1, -1, 1, -1]) drive(rig, { throttle: 0.6, steer }, 0.7, () => (lowest = Math.min(lowest, uprightness(rig))));
      expect(lowest, `${speed} m/s`).toBeGreaterThan(0.95);
      expect(rig.vehicle.currentPose.drifting).toBe(false);
    }
  });

  it.each([20, 32])("drifts on the throttle from a flick at %i m/s, and straightens when it is lifted", (speed) => {
    const rig = onOpenGround(car);
    reach(rig, speed);
    drive(rig, { throttle: 1, steer: 1, handbrake: true }, 0.35);
    drive(rig, { throttle: 1, steer: 0.5 }, 1.2);
    const angles: number[] = [];
    drive(rig, { throttle: 1, steer: 0.5 }, 1.5, () => {
      const { slip, speed: along } = rig.vehicle.currentPose;
      angles.push(Math.atan2(slip, along));
    });
    expect(rig.vehicle.currentPose.drifting).toBe(true);
    expect(Math.min(...angles)).toBeGreaterThan(0.2);
    expect(Math.max(...angles)).toBeLessThan(0.75);
    expect(Math.hypot(rig.vehicle.forwardSpeed, rig.vehicle.currentPose.slip)).toBeGreaterThan(speed * 0.6);
    drive(rig, {}, 1.2);
    expect(rig.vehicle.currentPose.drifting).toBe(false);
    expect(rig.vehicle.currentPose.slip).toBeLessThan(1);
    expect(uprightness(rig)).toBeGreaterThan(0.98);
  });

  it("flies off the first ramp of the arena and lands on its wheels", () => {
    const world = createWorld(ARENA_LEVEL);
    const rig = { world, vehicle: createVehicle(world, structuredClone(car.tuning), ARENA_LEVEL.spawn) };
    let lowest = 1;
    drive(rig, { throttle: 1 }, 5, () => (lowest = Math.min(lowest, uprightness(rig))));
    drive(rig, {}, 2, () => (lowest = Math.min(lowest, uprightness(rig))));
    expect(rig.vehicle.currentPose.landings).toBeGreaterThanOrEqual(1);
    expect(lowest).toBeGreaterThan(0.8);
    expect(rig.vehicle.wheelsInContact).toBe(4);
  });

  it("can do in a corner and on the brakes what its racing line asks, with something left", () => {
    const { brakingRate, topSpeed } = car.racingLine;
    for (const speed of [25, 45]) expect(cornering(car, speed), `${speed} m/s`).toBeGreaterThan(car.racingLine.cornering);
    expect(50 ** 2 / (2 * stopping(car))).toBeGreaterThan(brakingRate * 1.15);
    expect(topSpeed).toBeGreaterThan(engine.topSpeed * boost.topSpeedFactor * 0.97);
    expect(steering.maxAngle).toBeGreaterThan(0.4);
  });
});

it("each car is good at something else", () => {
  const { emberline, skylance, grimwald } = CARS;
  const sixty = [emberline, skylance, grimwald].map((car) => reach(onOpenGround(car), 60));
  expect(sixty[1]).toBeLessThan(sixty[0]!);
  for (const speed of [20, 45]) {
    const [supercar, prototype, gt] = [emberline, skylance, grimwald].map((car) => cornering(car, speed));
    expect(gt).toBeGreaterThan(supercar! * 1.05);
    expect(prototype).toBeLessThan(supercar! * 0.97);
  }
  expect(stopping(grimwald)).toBeLessThan(stopping(emberline) * 0.9);
});
