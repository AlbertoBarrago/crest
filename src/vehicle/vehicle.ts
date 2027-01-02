import RAPIER from "@dimforge/rapier3d-compat";
import type { DriveInput } from "../core/input";
import { dot, rotateVector, type Quat, type Vec3 } from "../physics/math";
import { CAR_AGAINST_OBSTACLES_GROUPS, CAR_GROUPS, WHEEL_RAY_GROUPS } from "../physics/world";
import { stepBoost } from "./boost";
import { EXIT_SPEED_FACTOR, NO_DRIFT, driftTargetAngle, slipAngle, stepDrift, type DriftState } from "./drift";
import { createEngineState, stepEngine, stepOutOfGear } from "./engine";
import { NO_HITS, stepHits, type Knock } from "./hits";
import type { VehicleTuning } from "./tuning";
import { NO_HIT, type VehiclePose, type WheelPose } from "./pose";

export type { VehiclePose, WheelPose };

export interface Vehicle {
  /** Turns the driving command into wheel forces. Call before stepping the world. */
  applyInput(input: DriveInput, stepSeconds: number): void;
  /** Records the pose produced by the world step. Call right after stepping the world. */
  capturePose(): void;
  /** Puts the car back on its wheels at the spawn point. */
  reset(): void;
  /** Puts the car on its wheels somewhere else, at a standstill. `heading` is in radians from +Z toward +X. */
  place(position: Vec3, heading: number): void;
  /**
   * Whether a crash into something that moves is a few ticks away. The physics then looks for the
   * contact ahead of time instead of finding the two bodies already inside each other. Not to be
   * left on: looking ahead, the floor of the car catches on kerbs and road edges.
   */
  expectCrash(expected: boolean): void;
  /** Takes the car out of the world. It must not be used afterwards. */
  dispose(): void;
  /** Pose at the previous and at the latest tick, for render interpolation. */
  readonly previousPose: VehiclePose;
  readonly currentPose: VehiclePose;
  /** Signed speed along the car's forward axis, m/s. */
  readonly forwardSpeed: number;
  /** Number of wheels touching the ground at the latest tick. */
  readonly wheelsInContact: number;
}

const WHEEL_COUNT = 4;
/**
 * How much higher than the bodywork's its floor is as far as the ground is concerned, metres. The edge
 * of the road and the kerbs on it are ridges that a car crosses with a wheel on either side. A flat
 * floor that brushes one catches on the seams of the ground, and at speed that turns the way forward
 * into a leap.
 */
const FLOOR_RAISE = 0.12;
/**
 * Turning moment that lines the body up with its path once a drift has ended, N·m per radian and
 * per rad/s. Far stiffer than the hold of a drift: here the tyres are gripping, and a few degrees
 * left over are enough for them to shove the car sideways at full grip.
 */
const SETTLE_STIFFNESS = 150_000;
const SETTLE_DAMPING = 40_000;
/**
 * Fastest swing of the slip angle that is answered with damping, rad/s: about the most a slide does.
 * A crash turns the path, not the car, by a radian in one tick, and damping that would spin the car up.
 */
const MAX_SWING = 15;
/**
 * Push that drags a stranded car off what its floor rests on, N, and the share of its weight taken
 * off meanwhile. The lift matters as much: a floor balanced on the edge of the road has to climb
 * off it, which a push alone does not manage. Both fade out by `DRAG_FREE_SPEED`, m/s, and are no
 * help to a car that is under way.
 */
const DRAG_FREE_FORCE = 13_000;
const DRAG_FREE_LIFT = 0.75;
const DRAG_FREE_SPEED = 4;
/** Y of the car's up axis below which it lies on its side or roof: the pedals do not move it then. */
const DRAG_FREE_UPRIGHTNESS = 0.5;
/** How squarely, as a cosine, a surface must face the push to count as standing in its way. */
const FACING = 0.6;
/** Y of its normal, either way, up to which a surface is a wall and not ground: a bank, however steep, can be climbed. */
const WALL_NORMAL = 0.3;
/** m/s^2, as in the physics world. Only used to turn a friction limit into an acceleration. */
const GRAVITY = 9.81;
/** Share of the full drift angle below which the rear tyres start to bite again. */
const DRIFT_BITE_BELOW = 0.05;
const FRONT_WHEELS = [0, 1] as const;
const REAR_WHEELS = [2, 3] as const;

const LOCAL_FORWARD: Vec3 = { x: 0, y: 0, z: 1 };
const LOCAL_UP: Vec3 = { x: 0, y: 1, z: 0 };
const LOCAL_LEFT: Vec3 = { x: 1, y: 0, z: 0 };
const IDENTITY: Quat = { x: 0, y: 0, z: 0, w: 1 };
const REVERSE_GEAR = -1;
const OUT_OF_GEAR = 0;

/** Rapier turns the wheels counter-clockwise (seen from above) for positive angles: that is a left turn. */
const STEER_RIGHT_SIGN = -1;
/** Below this forward speed the car counts as stopped for engaging reverse. */
const REVERSE_ENGAGE_SPEED = 1;
/** Rapier clamps each spring to this force. The default is too low for a 1200 kg car landing a jump. */
const MAX_SUSPENSION_FORCE = 200_000;
/** Shorter hops than this are bumps, not jumps: they earn no boost and no landing bonus. */
const MIN_JUMP_SECONDS = 0.3;
/** Y of the car's up axis above which a landing counts as clean (about 23 degrees of tilt). */
const CLEAN_LANDING_UPRIGHTNESS = 0.92;
/** Y of the car's up axis below which it counts as rolled over: the roll assist does not pick it up again. */
const ROLL_ASSIST_UPRIGHTNESS = 0.2;
/** Engine speed at full reverse speed, as a fraction of redline. */
const REVERSE_RPM_FRACTION = 0.6;
/** Boost force tapers to zero over this last fraction of its speed limit, instead of cutting out. */
const BOOST_TAPER = 0.05;
/** Per-tick blend of the acceleration read-outs, which are too noisy to show raw. */
const ACCEL_SMOOTHING = 0.15;

/** Wheel mount points in chassis space. +X is the car's left because +Z is forward. */
export function wheelMounts(tuning: VehicleTuning): Vec3[] {
  const { halfTrack, halfWheelbase, mountHeight } = tuning.wheels;
  return [
    { x: halfTrack, y: mountHeight, z: halfWheelbase },
    { x: -halfTrack, y: mountHeight, z: halfWheelbase },
    { x: halfTrack, y: mountHeight, z: -halfWheelbase },
    { x: -halfTrack, y: mountHeight, z: -halfWheelbase },
  ];
}

/**
 * Length of the suspension with the car standing still on flat ground: the springs, whose rate is
 * per unit of chassis mass, share the weight between the four wheels.
 */
export function staticSuspensionLength(tuning: VehicleTuning): number {
  const { restLength, maxTravel, stiffness } = tuning.suspension;
  return Math.max(restLength - maxTravel, restLength - GRAVITY / (4 * stiffness));
}

/** Height of the chassis centre above flat ground with the car standing still: put there, it does not drop. */
export const rideHeight = (tuning: VehicleTuning): number =>
  tuning.wheels.radius + staticSuspensionLength(tuning) - tuning.wheels.mountHeight;

const moveToward = (current: number, target: number, maxDelta: number): number =>
  current + Math.max(-maxDelta, Math.min(maxDelta, target - current));

/** Fraction of a force still available at `speed`, fading to zero at `limit`. */
const speedFade = (speed: number, limit: number): number => Math.max(0, 1 - (speed / limit) ** 2);

const scale = (v: Vec3, factor: number): Vec3 => ({ x: v.x * factor, y: v.y * factor, z: v.z * factor });

const minus = (a: Vec3, b: Vec3): Vec3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });

/** Which of the two shapes of the body (see `createChassis`) meets the barriers and the other cars. */
const OBSTACLE_SHAPE = 1;

/** Friction of the bodywork, low so that it slides along what it touches. */
const BODYWORK_FRICTION = 0.3;
/** How far ahead contacts are looked for when a crash is expected, metres: more than a tick at any speed. */
const CRASH_FORESIGHT = 3;

/**
 * The body of the car, with two shapes. What the car drives on meets a box with a raised floor.
 * Barriers and other cars meet the whole box: a barrier pushes the car below its centre of mass
 * too, and without that a hard crash into one rolls it over.
 */
function createChassis(world: RAPIER.World, tuning: VehicleTuning, spawn: Vec3): RAPIER.RigidBody {
  const { mass, halfWidth, halfHeight, halfLength, centerOfMassDrop } = tuning.chassis;
  const body = world.createRigidBody(
    RAPIER.RigidBodyDesc.dynamic().setTranslation(spawn.x, spawn.y, spawn.z).setCanSleep(false),
  );

  // Inertia of a solid box. The height is padded to a full car body: the collision box is only
  // the floor pan, and its real inertia would make the car roll and pitch far too eagerly.
  const width = halfWidth * 2;
  const height = Math.max(halfHeight * 2, 1.2);
  const length = halfLength * 2;
  const inertia = {
    x: (mass / 12) * (height ** 2 + length ** 2),
    y: (mass / 12) * (width ** 2 + length ** 2),
    z: (mass / 12) * (width ** 2 + height ** 2),
  };

  world.createCollider(
    // The top stays where it was, and so does the centre of mass, which is given from the box's centre.
    RAPIER.ColliderDesc.cuboid(halfWidth, halfHeight - FLOOR_RAISE / 2, halfLength)
      .setTranslation(0, FLOOR_RAISE / 2, 0)
      .setMassProperties(mass, { x: 0, y: -centerOfMassDrop - FLOOR_RAISE / 2, z: 0 }, inertia, IDENTITY)
      .setFriction(BODYWORK_FRICTION)
      .setRestitution(0)
      .setCollisionGroups(CAR_GROUPS),
    body,
  );
  world.createCollider(
    RAPIER.ColliderDesc.cuboid(halfWidth, halfHeight, halfLength)
      // The other shape carries all the weight.
      .setMass(0)
      .setFriction(BODYWORK_FRICTION)
      .setRestitution(0)
      .setCollisionGroups(CAR_AGAINST_OBSTACLES_GROUPS),
    body,
  );
  return body;
}

function restingPose(tuning: VehicleTuning, position: Vec3): VehiclePose {
  return {
    position: { ...position },
    rotation: { ...IDENTITY },
    wheels: Array.from({ length: WHEEL_COUNT }, () => ({
      suspensionLength: staticSuspensionLength(tuning),
      steering: 0,
      spin: 0,
      inContact: false,
    })),
    speed: 0,
    rpm: tuning.engine.idleRpm,
    gear: 1,
    throttle: 0,
    braking: 0,
    boosting: false,
    boostCharge: tuning.boost.startCharge,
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
 * Creates a rear-wheel-drive car on Rapier's raycast vehicle controller: the chassis is one rigid
 * body and each wheel is a ray with a spring, which keeps the car stable at speed and over jumps.
 */
export function createVehicle(world: RAPIER.World, tuning: VehicleTuning, spawn: Vec3): Vehicle {
  const chassis = createChassis(world, tuning, spawn);
  const controller = world.createVehicleController(chassis);
  controller.indexUpAxis = 1;
  controller.setIndexForwardAxis = 2;

  const suspensionDirection = { x: 0, y: -1, z: 0 };
  // The axle must point to the car's right for a positive engine force to push the car forward
  // (covered by the "accelerates forward along +Z" test).
  const axle = { x: -1, y: 0, z: 0 };
  for (const mount of wheelMounts(tuning)) {
    controller.addWheel(mount, suspensionDirection, axle, tuning.suspension.restLength, tuning.wheels.radius);
  }

  /**
   * Calls `visit` for every surface one of the body's shapes touches, with its normal, which points
   * toward the car, and the middle of the touch in the car's own axes.
   */
  const forEachTouchOf = (shapeIndex: number, visit: (towardsCar: Vec3, middle: () => Vec3) => void): void => {
    const shape = chassis.collider(shapeIndex);
    world.contactPairsWith(shape, (other) => {
      world.contactPair(shape, other, (manifold, flipped) => {
        const contacts = manifold.numContacts();
        if (contacts === 0) return;
        const middle = (): Vec3 => {
          const sum = { x: 0, y: 0, z: 0 };
          for (let index = 0; index < contacts; index++) {
            const point = flipped ? manifold.localContactPoint2(index) : manifold.localContactPoint1(index);
            sum.x += point?.x ?? 0;
            sum.y += point?.y ?? 0;
            sum.z += point?.z ?? 0;
          }
          return scale(sum, 1 / contacts);
        };
        // The normal points away from the first collider of the pair, which is the chassis unless flipped.
        visit(scale(manifold.normal(), flipped ? 1 : -1), middle);
      });
    });
  };

  /** The same for every shape of the body. */
  const forEachTouch = (visit: (towardsCar: Vec3) => void): void => {
    for (let index = 0; index < chassis.numColliders(); index++) forEachTouchOf(index, visit);
  };

  /** The hardest of the knocks that a change of speed came from, if the car touches a barrier or another car. */
  const knockBehind = (change: Vec3): Knock | null => {
    let hardest: Knock | null = null;
    forEachTouchOf(OBSTACLE_SHAPE, (towardsCar, middle) => {
      const impact = dot(change, towardsCar);
      if (impact > (hardest?.impact ?? 0)) hardest = { impact, point: middle() };
    });
    return hardest;
  };

  /** True when the bodywork itself rests on something: a car on its roof is not flying. */
  const bodyworkTouching = (): boolean => {
    let touching = false;
    forEachTouch(() => (touching = true));
    return touching;
  };

  /** True when the bodywork leans on a wall that stands in the way of a push in this direction. */
  const wallAgainst = (direction: Vec3): boolean => {
    let against = false;
    forEachTouch((towardsCar) => {
      const isWall = Math.abs(towardsCar.y) < WALL_NORMAL;
      if (isWall && dot(towardsCar, direction) < -FACING) against = true;
    });
    return against;
  };

  let previousPose = restingPose(tuning, spawn);
  let currentPose = restingPose(tuning, spawn);

  // Motion read back from the physics after each step.
  let forwardSpeed = 0;
  let lateralSpeed = 0;
  let verticalSpeed = 0;
  let uprightness = 1;
  let wheelsInContact = 0;
  let airborne = false;
  let airSeconds = 0;
  let longAccel = 0;
  let latAccel = 0;
  let landings = 0;
  let landingImpact = 0;
  let cleanLandingPending = false;
  let velocityBefore: Vec3 = { x: 0, y: 0, z: 0 };
  let hits = NO_HITS;

  // Driver-side state carried between ticks.
  let steerAngle = 0;
  let engine = createEngineState(tuning.engine);
  let rpm = tuning.engine.idleRpm;
  let boostCharge = tuning.boost.startCharge;
  let boosting = false;
  let gear = 1;
  let throttleApplied = 0;
  let brakingApplied = 0;
  /** True from the moment the brake is pressed while rolling until it is released. */
  let brakingToStop = false;
  let drift: DriftState = NO_DRIFT;
  let driftAngle = 0;

  /** Pushes the live-tunable wheel parameters to Rapier. Cheap enough to do every tick. */
  const syncWheelTuning = (input: DriveInput, brakePedal: number): void => {
    const { suspension, grip, brakes } = tuning;
    for (let wheel = 0; wheel < WHEEL_COUNT; wheel++) {
      controller.setWheelSuspensionRestLength(wheel, suspension.restLength);
      controller.setWheelMaxSuspensionTravel(wheel, suspension.maxTravel);
      controller.setWheelSuspensionStiffness(wheel, suspension.stiffness);
      controller.setWheelSuspensionCompression(wheel, suspension.compressionDamping);
      controller.setWheelSuspensionRelaxation(wheel, suspension.relaxationDamping);
      controller.setWheelMaxSuspensionForce(wheel, MAX_SUSPENSION_FORCE);
      controller.setWheelSideFrictionStiffness(wheel, grip.sideStiffness);
    }
    // In a drift the throttle is the grip control: power spins the rear tyres and widens the
    // slide, lifting lets them bite and brings the tail back.
    const { rearGripLift, rearGripPower, frontGrip, maxAngle } = tuning.drift;
    // Opposite lock asks for a straight car as much as lifting does: the tyres bite then too,
    // or at speed the slide would hang on a few degrees short of ending.
    const asked = Math.abs(driftTargetAngle(drift, 1, input.steer, tuning.drift)) / maxAngle;
    const power = input.throttle * Math.min(1, asked / DRIFT_BITE_BELOW);
    const driftRearGrip = rearGripLift + (rearGripPower - rearGripLift) * power;
    const gripRearGrip = grip.rear * (1 - brakes.rearGripLoss * brakePedal);
    const rearGrip = input.handbrake ? grip.rearHandbrake : drift.active ? driftRearGrip : gripRearGrip;
    const frontDrifting = drift.active && !input.handbrake;
    const atSpeed = 1 + grip.speedGain * Math.abs(forwardSpeed);
    for (const wheel of FRONT_WHEELS) {
      controller.setWheelFrictionSlip(wheel, (frontDrifting ? frontGrip : grip.front) * atSpeed);
    }
    for (const wheel of REAR_WHEELS) controller.setWheelFrictionSlip(wheel, rearGrip * atSpeed);
  };

  const applySteering = (steer: number, stepSeconds: number): void => {
    const { maxAngle, speedSensitivity, gripMargin, rate, lockSeconds } = tuning.steering;
    const speed = Math.abs(forwardSpeed);
    const speedLock = maxAngle / (1 + speed * speedSensitivity);
    // Angle at which the turn the wheels ask for, speed^2 / radius, is what the front tyres can give.
    const gripAccel = GRAVITY * tuning.grip.front * (1 + tuning.grip.speedGain * speed) * gripMargin;
    const gripLock = Math.atan((2 * tuning.wheels.halfWheelbase * gripAccel) / Math.max(speed * speed, 1));
    const lock = drift.active ? Math.min(maxAngle, speedLock * tuning.drift.steerLock) : Math.min(speedLock, gripLock);
    // Wheels beyond the lock (a drift just ended, and its wider lock with it) come back at the
    // full rate: the slow rate is for building a turn up, not for holding on to an old one.
    const turnRate = Math.abs(steerAngle) > lock ? rate : Math.min(rate, lock / lockSeconds);
    steerAngle = moveToward(steerAngle, STEER_RIGHT_SIGN * steer * lock, turnRate * stepSeconds);
    for (const wheel of FRONT_WHEELS) controller.setWheelSteering(wheel, steerAngle);
  };

  /**
   * Decides what the brake pedal means on this tick. A stop under braking holds the car still:
   * reverse only engages once the pedal has been released and pressed again, so a hard stop
   * never ends with the car lurching backwards.
   */
  const readPedals = (input: DriveInput): { brakePedal: number; reversing: boolean } => {
    if (input.brake === 0) brakingToStop = false;
    else if (forwardSpeed >= REVERSE_ENGAGE_SPEED) brakingToStop = true;

    const stopped = forwardSpeed < REVERSE_ENGAGE_SPEED;
    const reversing = input.brake > 0 && input.throttle === 0 && stopped && !brakingToStop;
    return { brakePedal: reversing ? 0 : input.brake, reversing };
  };

  const applyDrivetrain = (input: DriveInput, brakePedal: number, reversing: boolean, stepSeconds: number): void => {
    const { brakes } = tuning;
    // Rapier ignores the brake on a wheel with engine force, so the handbrake cannot brake and
    // drive at once. In a drift it only breaks the rear tyres loose and the engine keeps pulling;
    // anywhere else it brakes the rear axle and cuts the drive.
    const handbraking = input.handbrake && !drift.active;
    const outOfGear = input.outOfGear === true;
    const throttle = brakePedal > 0 || handbraking || reversing ? 0 : input.throttle;
    const step = outOfGear
      ? { state: stepOutOfGear(engine, input.throttle, tuning.engine, stepSeconds), force: 0 }
      : stepEngine(engine, forwardSpeed, throttle, tuning.engine, stepSeconds);
    engine = step.state;

    const { reverseForce, reverseTopSpeed, idleRpm, redlineRpm } = tuning.engine;
    const reverseDrive = input.handbrake ? 0 : -reverseForce * input.brake * speedFade(forwardSpeed, reverseTopSpeed);
    const driveForce = reversing ? reverseDrive : step.force;
    // The gearbox only models forward gears: reverse gets its own rev read-out from road speed.
    const reverseRevs = Math.min(1, Math.abs(forwardSpeed) / reverseTopSpeed) * REVERSE_RPM_FRACTION;
    rpm = reversing ? idleRpm + (redlineRpm - idleRpm) * reverseRevs : engine.rpm;
    gear = reversing ? REVERSE_GEAR : outOfGear ? OUT_OF_GEAR : engine.gear + 1;
    // With the spark cut the engine is heard off the throttle: that is the stutter of the limiter.
    throttleApplied = reversing ? input.brake : outOfGear ? (engine.cut ? 0 : input.throttle) : throttle;
    brakingApplied = handbraking ? 1 : brakePedal;

    // Rapier takes brakes as an impulse per step and ignores them on a wheel with engine force.
    const pedalForce = brakes.force * brakePedal;
    // Engine braking belongs to a lifted throttle only: on the limiter or during a shift cut the
    // drive force is also zero, and braking there would hold the car below its top speed.
    const coasting = throttle === 0 && !reversing && pedalForce === 0 && !handbraking;
    const coastImpulse = coasting ? (brakes.coastForce * stepSeconds) / WHEEL_COUNT : 0;
    const frontImpulse = (pedalForce * brakes.frontBias * stepSeconds) / 2 + coastImpulse;
    const rearPedalImpulse = (pedalForce * (1 - brakes.frontBias) * stepSeconds) / 2 + coastImpulse;
    const rearImpulse = handbraking ? (brakes.handbrakeForce * stepSeconds) / 2 : rearPedalImpulse;

    for (const wheel of FRONT_WHEELS) {
      controller.setWheelEngineForce(wheel, 0);
      controller.setWheelBrake(wheel, frontImpulse);
    }
    for (const wheel of REAR_WHEELS) {
      controller.setWheelEngineForce(wheel, driveForce / 2);
      controller.setWheelBrake(wheel, rearImpulse);
    }
  };

  const applyBoost = (input: DriveInput, brakePedal: number, reversing: boolean, stepSeconds: number): void => {
    const grounded = wheelsInContact > 0;
    const limit = tuning.engine.topSpeed * tuning.boost.topSpeedFactor;
    const handbraking = input.handbrake && !drift.active;
    const canPush = grounded && forwardSpeed < limit && brakePedal === 0 && !reversing && !handbraking;
    const step = stepBoost(
      boostCharge,
      {
        requested: input.boost && canPush,
        airborne: airborne && airSeconds >= MIN_JUMP_SECONDS,
        drifting: grounded && drift.active,
        cleanLanding: cleanLandingPending,
      },
      tuning.boost,
      stepSeconds,
    );
    cleanLandingPending = false;
    boostCharge = step.charge;
    boosting = step.active;
    if (!boosting) return;

    // Pushes the body directly instead of going through the tyres: boost must not turn into wheelspin.
    const taper = Math.min(1, Math.max(0, (limit - forwardSpeed) / (limit * BOOST_TAPER)));
    const push = tuning.boost.force * taper * stepSeconds;
    chassis.applyImpulse(scale(rotateVector(chassis.rotation(), LOCAL_FORWARD), push), true);
  };

  /**
   * Holds a drift together. Tyres that are sliding give little drive and no stability, so the
   * body gets both directly: a push along the nose that the throttle meters, and a turning
   * moment toward the angle the driver is asking for with throttle and steering.
   */
  const applyDrift = (input: DriveInput, brakePedal: number, stepSeconds: number): void => {
    const wasDrifting = drift.active;
    const grounded = wheelsInContact > 0;
    const throttle = brakePedal > 0 ? 0 : input.throttle;
    drift = stepDrift(
      drift,
      { handbrake: input.handbrake, steer: input.steer, throttle, forwardSpeed, lateralSpeed, grounded },
      tuning.drift,
      stepSeconds,
    );
    const angle = slipAngle(forwardSpeed, lateralSpeed);
    // At a crawl, or stopped by a barrier, there is no path to line up with: the angle is noise.
    // Speed over the ground and not along the nose, which is slow in a deep slide at any speed.
    const fastEnough = Math.hypot(forwardSpeed, lateralSpeed) > tuning.drift.minSpeed * EXIT_SPEED_FACTOR;
    const settling = !drift.active && (drift.rest ?? 0) > 0 && fastEnough;
    const swing = wasDrifting || settling ? (angle - driftAngle) / stepSeconds : 0;
    const angleRate = Math.max(-MAX_SWING, Math.min(MAX_SWING, swing));
    driftAngle = angle;
    if (!grounded) return;

    const { push, pushAtAngle, maxAngle, angleStiffness, angleDamping } = tuning.drift;
    const rotation = chassis.rotation();
    // Not with the handbrake held: that is the driver swinging the tail on purpose.
    if (settling && !input.handbrake) {
      // The drift is over but the body still carries the swing that ended it: without this the
      // tail goes straight through centre and the car spins the other way.
      const moment = -angle * SETTLE_STIFFNESS - angleRate * SETTLE_DAMPING;
      chassis.applyTorqueImpulse(scale(rotateVector(rotation, LOCAL_UP), moment * stepSeconds), true);
    }
    if (!drift.active) return;
    if (forwardSpeed < tuning.engine.topSpeed) {
      const forward = rotateVector(rotation, LOCAL_FORWARD);
      // The wider the angle, the more speed the tyres scrub off, and the more push it takes to carry it.
      const force = push * throttle * (1 + pushAtAngle * Math.min(1, Math.abs(angle) / maxAngle));
      chassis.applyImpulse(scale(forward, force * stepSeconds), true);
    }

    // While the handbrake is held it is the handbrake that swings the tail: steering the angle
    // would fight it.
    if (input.handbrake) return;
    // Turning left (positive yaw) moves the nose left of the path, which is a positive angle.
    const target = driftTargetAngle(drift, throttle, input.steer, tuning.drift);
    const moment = (target - angle) * angleStiffness - angleRate * angleDamping;
    chassis.applyTorqueImpulse(scale(rotateVector(rotation, LOCAL_UP), moment * stepSeconds), true);
  };

  /**
   * Gets a car off the edge of the road or a barrier it has stopped against. With the floor on the
   * ground the wheels carry no weight and only spin, so the pedals push the body itself.
   */
  const applyDragFree = (input: DriveInput, brakePedal: number, reversing: boolean, stepSeconds: number): void => {
    if (input.outOfGear) return;
    const direction = reversing ? -input.brake : brakePedal > 0 ? 0 : input.throttle;
    const fade = 1 - Math.abs(forwardSpeed) / DRAG_FREE_SPEED;
    if (direction === 0 || fade <= 0 || uprightness < DRAG_FREE_UPRIGHTNESS || !bodyworkTouching()) return;
    const forward = rotateVector(chassis.rotation(), LOCAL_FORWARD);
    // Pushed into a barrier, a car this light would climb it and fall on its roof.
    if (wallAgainst(scale(forward, Math.sign(direction)))) return;
    const push = scale(forward, DRAG_FREE_FORCE * direction);
    const lift = chassis.mass() * GRAVITY * DRAG_FREE_LIFT * Math.abs(direction);
    chassis.applyImpulse(scale({ x: push.x, y: push.y + lift, z: push.z }, fade * stepSeconds), true);
  };

  /** Lets the driver trim the car's attitude in the air to set up the landing. */
  const applyAirControl = (input: DriveInput, stepSeconds: number): void => {
    if (!airborne) return;
    const { pitchTorque, yawTorque } = tuning.air;
    // Positive rotation around +X (the car's left) lowers the nose; around +Y it turns left.
    const local = { x: input.pitch * pitchTorque, y: -input.steer * yawTorque, z: 0 };
    chassis.applyTorqueImpulse(scale(rotateVector(chassis.rotation(), local), stepSeconds), true);
  };

  /**
   * Keeps a bump on one side from rolling the car over. A kerb taken at speed compresses the
   * springs it hits, the tyres on that side grip harder and the car trips over them. Only while a
   * wheel is off the ground: with all four down, banking and body lean are left to the suspension.
   */
  const applyRollAssist = (stepSeconds: number): void => {
    if (wheelsInContact === WHEEL_COUNT || uprightness < ROLL_ASSIST_UPRIGHTNESS) return;
    const { stiffness, damping } = tuning.rollAssist;
    const rotation = chassis.rotation();
    const forward = rotateVector(rotation, LOCAL_FORWARD);
    // Positive rotation around the forward axis lifts the car's left side.
    const lean = Math.asin(Math.max(-1, Math.min(1, rotateVector(rotation, LOCAL_LEFT).y)));
    const moment = -lean * stiffness - dot(chassis.angvel(), forward) * damping;
    chassis.applyTorqueImpulse(scale(forward, moment * stepSeconds), true);
  };

  const applyAero = (stepSeconds: number): void => {
    const { drag, downforce, airAngularDamping } = tuning.aero;
    const velocity = chassis.linvel();
    const speed = Math.hypot(velocity.x, velocity.y, velocity.z);
    chassis.applyImpulse(scale(velocity, -drag * speed * stepSeconds), true);

    const grounded = wheelsInContact > 0;
    if (grounded) {
      const up = rotateVector(chassis.rotation(), LOCAL_UP);
      chassis.applyImpulse(scale(up, -downforce * forwardSpeed ** 2 * stepSeconds), true);
    }
    chassis.setAngularDamping(grounded ? 0 : airAngularDamping);
  };

  /** Reads the body's motion after a step and tracks jumps and landings. */
  const readMotion = (rotation: Quat, contacts: number): void => {
    const stepSeconds = world.timestep;
    const velocity = chassis.linvel();
    const speedBefore = forwardSpeed;
    const fallSpeedBefore = -verticalSpeed;
    hits = stepHits(hits, knockBehind(minus(velocity, velocityBefore)), stepSeconds);
    velocityBefore = velocity;

    forwardSpeed = dot(velocity, rotateVector(rotation, LOCAL_FORWARD));
    lateralSpeed = dot(velocity, rotateVector(rotation, LOCAL_LEFT));
    verticalSpeed = velocity.y;
    const up = rotateVector(rotation, LOCAL_UP);
    uprightness = up.y;

    const wasAirborne = airborne;
    wheelsInContact = contacts;
    airborne = contacts === 0 && !bodyworkTouching();
    if (airborne) {
      airSeconds += stepSeconds;
    } else {
      if (wasAirborne && airSeconds >= MIN_JUMP_SECONDS) {
        landings += 1;
        landingImpact = Math.max(0, fallSpeedBefore);
        // Wheels first: hitting a wall with the bodywork ends the jump but earns nothing.
        cleanLandingPending = contacts > 0 && uprightness > CLEAN_LANDING_UPRIGHTNESS;
      }
      airSeconds = 0;
    }

    const grounded = contacts > 0;
    const yawRate = dot(chassis.angvel(), up);
    const rawLong = grounded ? (forwardSpeed - speedBefore) / stepSeconds : 0;
    const rawLat = grounded ? yawRate * forwardSpeed : 0;
    longAccel += (rawLong - longAccel) * ACCEL_SMOOTHING;
    latAccel += (rawLat - latAccel) * ACCEL_SMOOTHING;
  };

  const readPose = (): VehiclePose => {
    const position = chassis.translation();
    const rotation = chassis.rotation();
    const wheels = Array.from({ length: WHEEL_COUNT }, (_, wheel) => ({
      suspensionLength: controller.wheelSuspensionLength(wheel) ?? tuning.suspension.restLength,
      steering: controller.wheelSteering(wheel) ?? 0,
      spin: controller.wheelRotation(wheel) ?? 0,
      inContact: controller.wheelIsInContact(wheel),
    }));
    readMotion(rotation, wheels.filter((wheel) => wheel.inContact).length);

    return {
      position: { x: position.x, y: position.y, z: position.z },
      rotation: { x: rotation.x, y: rotation.y, z: rotation.z, w: rotation.w },
      wheels,
      speed: forwardSpeed,
      rpm,
      gear,
      throttle: throttleApplied,
      braking: brakingApplied,
      boosting,
      boostCharge,
      longAccel,
      latAccel,
      slip: wheelsInContact > 0 ? Math.abs(lateralSpeed) : 0,
      drifting: drift.active,
      airborne,
      landings,
      landingImpact,
      hits: hits.count,
      hitImpact: hits.impact,
      hitPoint: hits.point,
    };
  };

  const place = (position: Vec3, heading: number): void => {
    const rotation = { x: 0, y: Math.sin(heading / 2), z: 0, w: Math.cos(heading / 2) };
    chassis.setTranslation(position, true);
    chassis.setRotation(rotation, true);
    chassis.setLinvel({ x: 0, y: 0, z: 0 }, true);
    chassis.setAngvel({ x: 0, y: 0, z: 0 }, true);
    steerAngle = 0;
    engine = createEngineState(tuning.engine);
    rpm = tuning.engine.idleRpm;
    boostCharge = tuning.boost.startCharge;
    boosting = false;
    gear = 1;
    throttleApplied = 0;
    brakingApplied = 0;
    brakingToStop = false;
    drift = NO_DRIFT;
    driftAngle = 0;
    cleanLandingPending = false;
    // Forget the motion before the teleport, so it is not read as a fall, a landing or a jolt.
    forwardSpeed = 0;
    verticalSpeed = 0;
    airborne = false;
    airSeconds = 0;
    longAccel = 0;
    latAccel = 0;
    lateralSpeed = 0;
    velocityBefore = { x: 0, y: 0, z: 0 };
    hits = { ...hits, rest: 0, pending: null };
    wheelsInContact = 0;
    for (const wheel of FRONT_WHEELS) controller.setWheelSteering(wheel, 0);
    // The controller still holds wheel contacts from the old position until its next update, so
    // the pose is rebuilt at rest instead of read back. Both poses jump together, otherwise the
    // renderer would sweep the car across the arena. Landings and hits are running counts and survive.
    const counts = { landings, landingImpact, hits: hits.count, hitImpact: hits.impact, hitPoint: hits.point };
    currentPose = { ...restingPose(tuning, position), rotation, ...counts };
    previousPose = currentPose;
  };

  return {
    applyInput(input, stepSeconds) {
      const { brakePedal, reversing } = readPedals(input);
      applyDrift(input, brakePedal, stepSeconds);
      applyDragFree(input, brakePedal, reversing, stepSeconds);
      syncWheelTuning(input, brakePedal);
      applySteering(input.steer, stepSeconds);
      applyDrivetrain(input, brakePedal, reversing, stepSeconds);
      applyBoost(input, brakePedal, reversing, stepSeconds);
      applyAirControl(input, stepSeconds);
      applyRollAssist(stepSeconds);
      applyAero(stepSeconds);
      controller.updateVehicle(stepSeconds, undefined, WHEEL_RAY_GROUPS);
    },
    capturePose() {
      previousPose = currentPose;
      currentPose = readPose();
    },
    reset() {
      place(spawn, 0);
    },
    place,
    expectCrash(expected) {
      chassis.setSoftCcdPrediction(expected ? CRASH_FORESIGHT : 0);
    },
    dispose() {
      world.removeVehicleController(controller);
      world.removeRigidBody(chassis);
    },
    get previousPose() {
      return previousPose;
    },
    get currentPose() {
      return currentPose;
    },
    get forwardSpeed() {
      return forwardSpeed;
    },
    get wheelsInContact() {
      return wheelsInContact;
    },
  };
}
