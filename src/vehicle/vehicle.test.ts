import type RAPIER from "@dimforge/rapier3d-compat";
import { beforeAll, describe, expect, it } from "vitest";
import { NEUTRAL_INPUT, type DriveInput } from "../core/input";
import { FIXED_STEP_SECONDS } from "../core/loop";
import { rotateVector } from "../physics/math";
import { ARENA_LEVEL } from "../level/level";
import { createWorld, initPhysics } from "../physics/world";
import { DEFAULT_TUNING } from "./tuning";
import { createVehicle, type Vehicle, type VehiclePose } from "./vehicle";

const SPAWN = { x: 0, y: 0.8, z: 0 };

interface Rig {
  world: RAPIER.World;
  vehicle: Vehicle;
}

const createRig = (): Rig => {
  const world = createWorld(ARENA_LEVEL);
  return { world, vehicle: createVehicle(world, structuredClone(DEFAULT_TUNING), SPAWN) };
};

type Command = Partial<DriveInput> | (() => Partial<DriveInput>);

/** Drives for `seconds` with a constant input, or one chosen per tick, and calls `onTick` after every step. */
const drive = ({ world, vehicle }: Rig, input: Command, seconds: number, onTick?: () => void): void => {
  for (let tick = 0; tick < Math.round(seconds / FIXED_STEP_SECONDS); tick++) {
    const command = { ...NEUTRAL_INPUT, ...(typeof input === "function" ? input() : input) };
    vehicle.applyInput(command, FIXED_STEP_SECONDS);
    world.step();
    vehicle.capturePose();
    onTick?.();
  }
};

/** Y component of the car's up axis: 1 upright, 0 on its side, -1 on its roof. */
const uprightness = (vehicle: Vehicle): number => rotateVector(vehicle.currentPose.rotation, { x: 0, y: 1, z: 0 }).y;

beforeAll(initPhysics);

describe("vehicle handling", () => {
  it("settles on its four wheels with the floor clear of the ground", () => {
    const rig = createRig();
    drive(rig, {}, 3);

    const { chassis, wheels } = DEFAULT_TUNING;
    const floorHeight = rig.vehicle.currentPose.position.y - chassis.halfHeight;
    expect(rig.vehicle.wheelsInContact).toBe(4);
    expect(floorHeight).toBeGreaterThan(0.08);
    expect(floorHeight).toBeLessThan(wheels.radius);
    expect(Math.abs(rig.vehicle.forwardSpeed)).toBeLessThan(0.1);
  });

  it("accelerates forward along +Z to motorway speed in a few seconds", () => {
    const rig = createRig();
    drive(rig, { throttle: 1 }, 6);

    const { position } = rig.vehicle.currentPose;
    expect(rig.vehicle.forwardSpeed * 3.6).toBeGreaterThan(100);
    expect(position.z).toBeGreaterThan(50);
    expect(Math.abs(position.x)).toBeLessThan(1);
  });

  it("runs up to its top speed in the last gear and never exceeds it", () => {
    // A low top speed, so the limiter is reached well inside the arena.
    const tuning = structuredClone(DEFAULT_TUNING);
    tuning.engine.topSpeed = 40;
    const world = createWorld(ARENA_LEVEL);
    const rig: Rig = { world, vehicle: createVehicle(world, tuning, { x: -200, y: SPAWN.y, z: -390 }) };
    let fastest = 0;
    drive(rig, { throttle: 1 }, 14, () => {
      fastest = Math.max(fastest, rig.vehicle.forwardSpeed);
    });

    // One tick of acceleration can carry the car a hair past the limiter.
    expect(fastest).toBeLessThan(tuning.engine.topSpeed + 0.1);
    expect(fastest).toBeGreaterThan(tuning.engine.topSpeed * 0.95);
    expect(rig.vehicle.currentPose.gear).toBe(tuning.engine.gearRatios.length);
  });

  it("turns toward -X (the car's right) on positive steering, without rolling over", () => {
    const rig = createRig();
    drive(rig, { throttle: 1 }, 2);
    drive(rig, { throttle: 0.4, steer: 1 }, 1.5);

    expect(rig.vehicle.currentPose.position.x).toBeLessThan(-2);
    expect(uprightness(rig.vehicle)).toBeGreaterThan(0.95);
  });

  it("sheds more than 8 m/s per second under full braking, staying straight", () => {
    const rig = createRig();
    drive(rig, { throttle: 1 }, 3);
    const speedBeforeBraking = rig.vehicle.forwardSpeed;
    drive(rig, { brake: 1 }, 1);

    expect(speedBeforeBraking - rig.vehicle.forwardSpeed).toBeGreaterThan(8);
    expect(rig.vehicle.forwardSpeed).toBeGreaterThan(0);
    expect(Math.abs(rig.vehicle.currentPose.position.x)).toBeLessThan(0.5);
  });

  it("coasts to a stop and stays put when the pedals are released", () => {
    const rig = createRig();
    drive(rig, { throttle: 1 }, 1);
    drive(rig, {}, 20);

    expect(Math.abs(rig.vehicle.forwardSpeed)).toBeLessThan(0.1);
  });

  it("reverses when the brake is held from standstill", () => {
    const rig = createRig();
    drive(rig, {}, 1);
    drive(rig, { brake: 1 }, 2);

    expect(rig.vehicle.forwardSpeed).toBeLessThan(-2);
    expect(rig.vehicle.currentPose.position.z).toBeLessThan(-1);
  });

  it("takes off from the first ramp and lands upright on its wheels", () => {
    const rig = createRig();
    let airborneTicks = 0;
    let peakHeight = 0;
    // 7.5 s is past the landing of the first ramp and short of the second one.
    drive(rig, { throttle: 1 }, 7.5, () => {
      if (rig.vehicle.wheelsInContact === 0) airborneTicks++;
      peakHeight = Math.max(peakHeight, rig.vehicle.currentPose.position.y);
    });

    expect(airborneTicks * FIXED_STEP_SECONDS).toBeGreaterThan(0.4);
    expect(peakHeight).toBeGreaterThan(2);
    expect(rig.vehicle.currentPose.position.z).toBeGreaterThan(120);
    expect(rig.vehicle.wheelsInContact).toBe(4);
    expect(uprightness(rig.vehicle)).toBeGreaterThan(0.95);
  });

  it("holds the car on the brakes when both pedals are pressed at standstill", () => {
    const rig = createRig();
    drive(rig, {}, 1);
    drive(rig, { throttle: 1, brake: 1 }, 2);

    expect(Math.abs(rig.vehicle.forwardSpeed)).toBeLessThan(0.1);
    expect(Math.abs(rig.vehicle.currentPose.position.z)).toBeLessThan(0.2);
  });

  it("loses rear grip and yaws more with the handbrake than without it", () => {
    const headingChange = (handbrake: boolean): number => {
      const rig = createRig();
      drive(rig, { throttle: 1 }, 3);
      drive(rig, { steer: 1, handbrake }, 1);
      const forward = rotateVector(rig.vehicle.currentPose.rotation, { x: 0, y: 0, z: 1 });
      return Math.abs(Math.atan2(forward.x, forward.z));
    };

    expect(headingChange(true)).toBeGreaterThan(headingChange(false) * 1.2);
  });

  it("applies a tuning change made while driving", () => {
    const rig = createRig();
    const tuning = structuredClone(DEFAULT_TUNING);
    rig.vehicle = createVehicle(rig.world, tuning, { x: 30, y: SPAWN.y, z: -300 });
    drive(rig, {}, 2);
    const heightBefore = rig.vehicle.currentPose.position.y;

    tuning.suspension.restLength += 0.15;
    drive(rig, {}, 2);

    expect(rig.vehicle.currentPose.position.y - heightBefore).toBeGreaterThan(0.1);
  });

  it("holds still after braking to a stop, and reverses only on a fresh press of the brake", () => {
    const rig = createRig();
    drive(rig, { throttle: 1 }, 2);
    drive(rig, { brake: 1 }, 6);

    expect(Math.abs(rig.vehicle.forwardSpeed)).toBeLessThan(0.3);
    expect(rig.vehicle.currentPose.gear).toBeGreaterThan(0);

    drive(rig, {}, 0.2);
    drive(rig, { brake: 1 }, 2);

    expect(rig.vehicle.forwardSpeed).toBeLessThan(-2);
    expect(rig.vehicle.currentPose.gear).toBe(-1);
  });

  it("launches harder than it pulls at speed, shifting up through the gears", () => {
    const rig = createRig();
    drive(rig, {}, 1);
    drive(rig, { throttle: 1 }, 1);
    const speedAfterFirstSecond = rig.vehicle.forwardSpeed;
    const gears = new Set<number>();
    drive(rig, { throttle: 1 }, 3, () => gears.add(rig.vehicle.currentPose.gear));
    const speedBeforeLastSecond = rig.vehicle.forwardSpeed;
    drive(rig, { throttle: 1 }, 1);

    expect(speedAfterFirstSecond).toBeGreaterThan(7);
    expect(rig.vehicle.forwardSpeed - speedBeforeLastSecond).toBeLessThan(speedAfterFirstSecond);
    expect(gears.size).toBeGreaterThanOrEqual(3);
    expect(Math.abs(rig.vehicle.currentPose.position.x)).toBeLessThan(1);
  });

  it("goes faster with boost, draining the tank while it fires", () => {
    const distanceAfter = (boost: boolean): Rig => {
      const rig = createRig();
      drive(rig, {}, 1);
      drive(rig, { throttle: 1, boost }, 1);
      return rig;
    };
    const plain = distanceAfter(false);
    const boosted = distanceAfter(true);

    expect(boosted.vehicle.forwardSpeed).toBeGreaterThan(plain.vehicle.forwardSpeed + 3);
    expect(boosted.vehicle.currentPose.boostCharge).toBeLessThan(DEFAULT_TUNING.boost.startCharge - 0.2);
    expect(plain.vehicle.currentPose.boostCharge).toBeCloseTo(DEFAULT_TUNING.boost.startCharge);
  });

  it("stops boosting when the tank is empty", () => {
    const rig = createRig();
    drive(rig, { throttle: 1, boost: true }, 3);

    expect(rig.vehicle.currentPose.boostCharge).toBe(0);
    expect(rig.vehicle.currentPose.boosting).toBe(false);
  });

  /** Charge after the first jump with only the listed refill sources enabled. */
  const chargeAfterJump = (sources: { air: boolean; landing: boolean }): Rig => {
    const tuning = structuredClone(DEFAULT_TUNING);
    if (!sources.air) tuning.boost.airGainPerSecond = 0;
    if (!sources.landing) tuning.boost.cleanLandingGain = 0;
    const world = createWorld(ARENA_LEVEL);
    const rig: Rig = { world, vehicle: createVehicle(world, tuning, SPAWN) };
    drive(rig, { throttle: 1 }, 7.5);
    return rig;
  };

  it("counts the jump as one landing with a real impact", () => {
    const { landings, landingImpact } = chargeAfterJump({ air: true, landing: true }).vehicle.currentPose;

    expect(landings).toBe(1);
    expect(landingImpact).toBeGreaterThan(3);
  });

  it("refills the tank for air time and, separately, for the clean touchdown", () => {
    const { startCharge, cleanLandingGain } = DEFAULT_TUNING.boost;
    const none = chargeAfterJump({ air: false, landing: false }).vehicle.currentPose.boostCharge;
    const airOnly = chargeAfterJump({ air: true, landing: false }).vehicle.currentPose.boostCharge;
    const landingOnly = chargeAfterJump({ air: false, landing: true }).vehicle.currentPose.boostCharge;

    expect(none).toBeCloseTo(startCharge);
    expect(airOnly).toBeGreaterThan(startCharge + 0.1);
    expect(landingOnly).toBeCloseTo(startCharge + cleanLandingGain);
  });

  it("lets the driver lower or raise the nose in the air", () => {
    const pitchInFlight = (pitch: number): number => {
      const rig = createRig();
      // Sampled at a fixed moment of the flight: the last airborne tick would depend on how the
      // car lands, and a nose-up car touches down earlier, tail first.
      const sampleAtAirTick = 45;
      let airTicks = 0;
      let nose = 0;
      drive(rig, { throttle: 1, pitch }, 7.5, () => {
        const { airborne, rotation } = rig.vehicle.currentPose;
        if (!airborne) return;
        airTicks++;
        if (airTicks === sampleAtAirTick) nose = rotateVector(rotation, { x: 0, y: 0, z: 1 }).y;
      });
      expect(airTicks).toBeGreaterThanOrEqual(sampleAtAirTick);
      return nose;
    };

    expect(pitchInFlight(1)).toBeLessThan(pitchInFlight(0) - 0.2);
    expect(pitchInFlight(-1)).toBeGreaterThan(pitchInFlight(0) + 0.2);
  });

  it("pushes past the engine's top speed under boost, up to the boost limit", () => {
    const tuning = structuredClone(DEFAULT_TUNING);
    // A tank that lasts the whole run, so the test measures the speed limit and not the tank size.
    tuning.boost.startCharge = 1;
    tuning.boost.fullBurnSeconds = 60;
    const world = createWorld(ARENA_LEVEL);
    // Far from the ramps: the arena ground is 400 m in each direction.
    const rig: Rig = { world, vehicle: createVehicle(world, tuning, { x: -200, y: SPAWN.y, z: -390 }) };
    let fastest = 0;
    drive(rig, { throttle: 1, boost: true }, 10, () => {
      fastest = Math.max(fastest, rig.vehicle.forwardSpeed);
    });

    expect(rig.vehicle.currentPose.position.z).toBeLessThan(390);
    expect(fastest).toBeGreaterThan(tuning.engine.topSpeed * 1.1);
    expect(fastest).toBeLessThanOrEqual(tuning.engine.topSpeed * tuning.boost.topSpeedFactor);
  });

  it("refuses to boost under braking and in the air", () => {
    const braking = createRig();
    drive(braking, { throttle: 1 }, 2);
    drive(braking, { brake: 1, boost: true }, 0.5);
    expect(braking.vehicle.currentPose.boostCharge).toBeCloseTo(DEFAULT_TUNING.boost.startCharge);

    const flying = createRig();
    let airTicks = 0;
    let boostedAirTicks = 0;
    let chargeAtTakeOff = 0;
    // Boost is requested only once the car is seen in the air, so the tank is still full of what
    // it had at take-off and a refusal cannot be explained by an empty tank.
    drive(flying, () => ({ throttle: 1, boost: flying.vehicle.currentPose.airborne }), 6.5, () => {
      const pose = flying.vehicle.currentPose;
      if (!pose.airborne) return;
      if (airTicks === 0) chargeAtTakeOff = pose.boostCharge;
      airTicks++;
      if (pose.boosting) boostedAirTicks++;
    });
    expect(airTicks).toBeGreaterThan(30);
    expect(chargeAtTakeOff).toBeGreaterThan(0.2);
    expect(boostedAirTicks).toBe(0);
  });

  it("does not treat a car lying on its roof as flying", () => {
    const rig = createRig();
    drive(rig, {}, 1);
    // Half a turn around the forward axis puts the car on its roof.
    rig.world.bodies.forEach((body) => body.setRotation({ x: 0, y: 0, z: 1, w: 0 }, true));
    drive(rig, {}, 4);

    const pose = rig.vehicle.currentPose;
    expect(rig.vehicle.wheelsInContact).toBe(0);
    expect(pose.airborne).toBe(false);
    expect(pose.boostCharge).toBeCloseTo(DEFAULT_TUNING.boost.startCharge);
    expect(pose.landings).toBe(0);
  });

  it("turns in the air on steering input", () => {
    const headingAfterFlight = (steer: number): number => {
      const rig = createRig();
      const sampleAtAirTick = 45;
      let airTicks = 0;
      let heading = 0;
      // Steering only while airborne: on the ground it would turn the car through the tyres.
      const command = () => ({ throttle: 1, steer: rig.vehicle.currentPose.airborne ? steer : 0 });
      drive(rig, command, 6.6, () => {
        const { airborne, rotation } = rig.vehicle.currentPose;
        if (!airborne) return;
        airTicks++;
        if (airTicks === sampleAtAirTick) heading = rotateVector(rotation, { x: 0, y: 0, z: 1 }).x;
      });
      expect(airTicks).toBeGreaterThanOrEqual(sampleAtAirTick);
      return heading;
    };

    // +X is the car's left, so steering right in the air must swing the nose toward -X.
    expect(headingAfterFlight(1)).toBeLessThan(headingAfterFlight(0) - 0.1);
    expect(headingAfterFlight(-1)).toBeGreaterThan(headingAfterFlight(0) + 0.1);
  });

  it("does not count a reset in mid-air as a landing or as a jolt", () => {
    const rig = createRig();
    let poseAtReset: VehiclePose | null = null;
    let strongestJolt = 0;
    // The wheels are turned in flight, so the reset has stale steering to clear. After the reset
    // the pedals are released: any acceleration seen from then on is the reset's own doing.
    const command = () => {
      if (poseAtReset) return {};
      return { throttle: 1, steer: rig.vehicle.currentPose.airborne ? 1 : 0 };
    };
    drive(rig, command, 8, () => {
      const pose = rig.vehicle.currentPose;
      if (poseAtReset) {
        strongestJolt = Math.max(strongestJolt, Math.abs(pose.longAccel), Math.abs(pose.latAccel));
        return;
      }
      if (!pose.airborne || pose.position.y < 3) return;
      rig.vehicle.reset();
      poseAtReset = rig.vehicle.currentPose;
    });

    expect(poseAtReset).toMatchObject({ longAccel: 0, latAccel: 0, airborne: false, speed: 0 });
    expect(poseAtReset!.wheels.every((wheel) => wheel.steering === 0 && !wheel.inContact)).toBe(true);
    expect(strongestJolt).toBeLessThan(2);
    expect(rig.vehicle.currentPose.landings).toBe(0);
    expect(rig.vehicle.wheelsInContact).toBe(4);
  });

  it("revs with road speed in reverse", () => {
    const rig = createRig();
    drive(rig, {}, 1);
    drive(rig, { brake: 1 }, 2);

    expect(rig.vehicle.currentPose.rpm).toBeGreaterThan(DEFAULT_TUNING.engine.idleRpm + 500);
  });

  it("reports its speed in the pose and no slip while flying", () => {
    const rig = createRig();
    let checked = 0;
    drive(rig, { throttle: 1 }, 7.5, () => {
      const pose = rig.vehicle.currentPose;
      if (!pose.airborne) return;
      checked++;
      expect(pose.slip).toBe(0);
      expect(pose.speed).toBe(rig.vehicle.forwardSpeed);
    });

    expect(checked).toBeGreaterThan(30);
  });

  it("stays at the spawn point, upright and at rest, after a reset", () => {
    const rig = createRig();
    drive(rig, { throttle: 1, steer: -1 }, 3);
    rig.vehicle.reset();
    expect(rig.vehicle.previousPose).toBe(rig.vehicle.currentPose);
    drive(rig, {}, 2);

    expect(Math.abs(rig.vehicle.forwardSpeed)).toBeLessThan(0.1);
    expect(uprightness(rig.vehicle)).toBeGreaterThan(0.99);
    expect(rig.vehicle.wheelsInContact).toBe(4);

    const { position } = rig.vehicle.currentPose;
    expect(position.x).toBeCloseTo(SPAWN.x, 1);
    expect(position.y).toBeLessThan(SPAWN.y);
    expect(position.z).toBeCloseTo(SPAWN.z, 1);
  });
});

describe("drifting", () => {
  /** Open ground well short of the arena's ramps: a drift needs room. */
  const OPEN_GROUND = { x: 0, y: 0.8, z: -300 };
  const createOpenRig = (): Rig => {
    const world = createWorld(ARENA_LEVEL);
    return { world, vehicle: createVehicle(world, structuredClone(DEFAULT_TUNING), OPEN_GROUND) };
  };

  /** Heading of the car seen from above, radians: 0 along +Z, positive toward +X (a left turn from the start). */
  const heading = (pose: VehiclePose): number => {
    const forward = rotateVector(pose.rotation, { x: 0, y: 0, z: 1 });
    return Math.atan2(forward.x, forward.z);
  };

  /**
   * Drives like `drive` and returns the angle from the car's path to its nose at the end, in
   * degrees, positive with the nose left of the path. Measured from where the car actually went,
   * not from the pose's own slip read-out.
   */
  const driveAndReadAngle = (rig: Rig, input: Command, seconds: number): number => {
    let before = rig.vehicle.currentPose.position;
    let path = 0;
    drive(rig, input, seconds, () => {
      const now = rig.vehicle.currentPose.position;
      path = Math.atan2(now.x - before.x, now.z - before.z);
      before = now;
    });
    const angle = heading(rig.vehicle.currentPose) - path;
    return (Math.atan2(Math.sin(angle), Math.cos(angle)) * 180) / Math.PI;
  };

  /** Speed over the ground whichever way the car points, m/s. */
  const groundSpeed = (pose: VehiclePose): number => Math.hypot(pose.speed, pose.slip);

  /** Gets up to speed and flicks the car into a drift: `steer` -1 for a left-hand one. */
  const startDrift = (steer = -1): Rig => {
    const rig = createOpenRig();
    drive(rig, { throttle: 1 }, 4);
    drive(rig, { throttle: 1, steer, handbrake: true }, 0.35);
    return rig;
  };

  it("holds a big angle on the throttle, nose into the corner, without swinging", () => {
    const rig = startDrift();
    drive(rig, { throttle: 1, steer: -1 }, 0.8);
    const angles: number[] = [];
    for (let sample = 0; sample < 12; sample++) angles.push(driveAndReadAngle(rig, { throttle: 1, steer: -1 }, 0.1));

    expect(rig.vehicle.currentPose.drifting).toBe(true);
    expect(Math.min(...angles)).toBeGreaterThan(30);
    expect(Math.max(...angles)).toBeLessThan(50);
    expect(Math.max(...angles) - Math.min(...angles)).toBeLessThan(6);
    expect(uprightness(rig.vehicle)).toBeGreaterThan(0.95);
  });

  it("mirrors for a right-hand drift", () => {
    const rig = startDrift(1);
    const angle = driveAndReadAngle(rig, { throttle: 1, steer: 1 }, 2);

    expect(angle).toBeLessThan(-30);
    expect(angle).toBeGreaterThan(-50);
    expect(heading(rig.vehicle.currentPose)).toBeLessThan(-0.8);
  });

  it("carries its speed through a long drift at full lock instead of scrubbing to a stop", () => {
    const rig = startDrift();
    const entrySpeed = groundSpeed(rig.vehicle.currentPose);
    drive(rig, { throttle: 1, steer: -1 }, 6);

    expect(rig.vehicle.currentPose.drifting).toBe(true);
    expect(groundSpeed(rig.vehicle.currentPose)).toBeGreaterThan(entrySpeed * 0.7);
  });

  it("slides at a smaller angle on less throttle", () => {
    const settledAngle = (throttle: number): number => driveAndReadAngle(startDrift(), { throttle, steer: -1 }, 2);
    const half = settledAngle(0.5);

    expect(half).toBeGreaterThan(8);
    expect(half).toBeLessThan(settledAngle(1) - 12);
  });

  it("opens the angle with steering into the corner and closes it on opposite lock", () => {
    const settledAngle = (steer: number): number => {
      const rig = startDrift();
      drive(rig, { throttle: 1, steer: -1 }, 0.8);
      const angle = driveAndReadAngle(rig, { throttle: 1, steer }, 1.5);
      expect(rig.vehicle.currentPose.drifting).toBe(true);
      return angle;
    };
    const centred = settledAngle(0);

    expect(settledAngle(-1)).toBeGreaterThan(centred + 8);
    expect(settledAngle(0.4)).toBeLessThan(centred - 5);
    expect(settledAngle(0.4)).toBeGreaterThan(3);
  });

  it("straightens and stops drifting within a second of lifting the throttle", () => {
    const rig = startDrift();
    drive(rig, { throttle: 1, steer: -1 }, 1);
    const angle = driveAndReadAngle(rig, {}, 1);

    expect(rig.vehicle.currentPose.drifting).toBe(false);
    expect(Math.abs(angle)).toBeLessThan(3);
  });

  it("ends the drift on full opposite lock, and links into one the other way if the lock is held", () => {
    const rig = startDrift();
    drive(rig, { throttle: 1, steer: -1 }, 1);
    let ended = false;
    drive(rig, { throttle: 1, steer: 1 }, 1.2, () => {
      ended ||= !rig.vehicle.currentPose.drifting;
    });
    const angle = driveAndReadAngle(rig, { throttle: 1, steer: 1 }, 1.3);

    expect(ended).toBe(true);
    expect(rig.vehicle.currentPose.drifting).toBe(true);
    expect(angle).toBeLessThan(-30);
  });

  it("does not start a drift from cornering hard, with or without the brake", () => {
    const everDrifts = (corner: Partial<DriveInput>): boolean => {
      const rig = createOpenRig();
      drive(rig, { throttle: 1 }, 5);
      let drifted = false;
      drive(rig, corner, 2, () => {
        drifted ||= rig.vehicle.currentPose.drifting;
      });
      return drifted;
    };

    expect(everDrifts({ throttle: 1, steer: -1 })).toBe(false);
    expect(everDrifts({ brake: 1, steer: -1 })).toBe(false);
  });

  it("leaves the handbrake turn alone: without throttle the car comes right round", () => {
    const rig = createOpenRig();
    drive(rig, { throttle: 1 }, 4);
    let drifted = false;
    drive(rig, { steer: -1, handbrake: true }, 0.6, () => {
      drifted ||= rig.vehicle.currentPose.drifting;
    });
    drive(rig, { steer: -1 }, 1.5);

    expect(drifted).toBe(false);
    expect(Math.abs(heading(rig.vehicle.currentPose))).toBeGreaterThan(2);
  });

  it("still brakes on the handbrake in a straight line with the throttle down", () => {
    const rig = createOpenRig();
    drive(rig, { throttle: 1 }, 4);
    const before = rig.vehicle.forwardSpeed;
    drive(rig, { throttle: 1, handbrake: true }, 2);

    expect(rig.vehicle.currentPose.braking).toBe(1);
    expect(rig.vehicle.forwardSpeed).toBeLessThan(before * 0.7);
  });

  it("refills the boost tank while drifting", () => {
    const rig = startDrift();
    const before = rig.vehicle.currentPose.boostCharge;
    drive(rig, { throttle: 1, steer: -1 }, 1);

    expect(rig.vehicle.currentPose.boostCharge).toBeGreaterThan(before + 0.1);
  });

  it("is over after a reset", () => {
    const rig = startDrift();
    drive(rig, { throttle: 1, steer: -1 }, 0.5);
    rig.vehicle.reset();

    expect(rig.vehicle.currentPose.drifting).toBe(false);
    drive(rig, {}, 0.2);
    expect(rig.vehicle.currentPose.drifting).toBe(false);
  });
});
