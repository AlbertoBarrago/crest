/**
 * Every number that shapes how the car feels. The debug panel edits this object live,
 * so the vehicle reads it on each tick instead of caching values.
 *
 * Axes: +Y up, +Z forward, which makes -X the car's right side.
 */
export interface VehicleTuning {
  chassis: {
    /** kg */
    mass: number;
    /** Half extents of the collision box, metres. */
    halfWidth: number;
    halfHeight: number;
    halfLength: number;
    /** Centre of mass offset below the box centre. Lower resists rolling over. */
    centerOfMassDrop: number;
  };
  wheels: {
    radius: number;
    /** Lateral distance of each wheel from the centre line. */
    halfTrack: number;
    /** Distance of each axle from the chassis centre along Z. */
    halfWheelbase: number;
    /** Height of the suspension mount relative to the chassis centre. */
    mountHeight: number;
  };
  suspension: {
    restLength: number;
    maxTravel: number;
    /** Spring rate per unit of chassis mass (1/s^2). ~40 gives a firm 2 Hz ride. */
    stiffness: number;
    /** Damping while compressing, per unit of chassis mass. Lower lets the car absorb landings. */
    compressionDamping: number;
    /** Damping while extending. Higher stops the car bouncing after a landing. */
    relaxationDamping: number;
  };
  grip: {
    /** Friction limit of each axle along the car: what the tyres can take of drive and braking. */
    front: number;
    rear: number;
    /** Sideways grip of the rear tyres while the handbrake is pulled: low enough to start a slide. */
    rearHandbrake: number;
  };
  /** Sideways grip: the tyre model of `tyres.ts`. */
  tyres: {
    /** Sideways friction coefficient of each axle. Rear above front gives stable understeer. */
    frontGrip: number;
    rearGrip: number;
    /** Slip angle, radians, at which a tyre gives all its grip. */
    peakSlipAngle: number;
    /** Share of the peak grip left once the tyre is sliding, 0..1. */
    slideGrip: number;
    /** How many peak angles past the peak the grip takes to fall to `slideGrip`. */
    slideFadeAngles: number;
    /** Share of sideways grip a tyre keeps while braking or driving at its limit, 0..1. */
    minGripUnderLoad: number;
    /** Share of the engine's drive that still reaches the road once the rear tyres are fully sideways, 0..1. */
    minDriveWhileSliding: number;
    /**
     * Extra load the air puts on the tyres for sideways grip, N per (m/s)^2 for the whole car.
     * It is what keeps a corner from opening up as the car gathers speed. Unlike `aero.downforce`
     * it does not press on the suspension, so it can be large without the car bottoming out.
     */
    speedLoad: number;
  };
  engine: {
    /** Peak drive force in first gear, N at the rear wheels. Higher gears scale it down by their ratio. */
    maxForce: number;
    /** m/s reached at the redline of the last gear. */
    topSpeed: number;
    /** Top speed of each gear as a fraction of `topSpeed`, ascending, ending at 1. */
    gearRatios: number[];
    idleRpm: number;
    redlineRpm: number;
    /** Engine speed held at full throttle from standstill, while the clutch slips. */
    launchRpm: number;
    /** Power cut on every upshift, seconds. Long enough to feel, short enough not to stall the pull. */
    shiftSeconds: number;
    reverseForce: number;
    reverseTopSpeed: number;
  };
  brakes: {
    /** Total N across the four wheels at full pedal. */
    force: number;
    /** Share of the brake force sent to the front axle, 0..1. */
    frontBias: number;
    /** N applied by the engine and drivetrain when coasting. */
    coastForce: number;
    /** N on the rear axle while the handbrake is pulled. */
    handbrakeForce: number;
  };
  boost: {
    /** Extra push along the car's forward axis while boost fires, N. */
    force: number;
    /** Boost keeps pushing up to this multiple of the engine's top speed. */
    topSpeedFactor: number;
    /** Seconds to burn a full tank. */
    fullBurnSeconds: number;
    /** Tank level at the start and after a reset, 0..1. */
    startCharge: number;
    /** Tank refill per second in the air, 0..1. */
    airGainPerSecond: number;
    /** Tank refill per second while drifting. */
    driftGainPerSecond: number;
    /** One-off refill for landing upright after a jump. */
    cleanLandingGain: number;
  };
  air: {
    /** N·m of nose up/down authority while airborne. */
    pitchTorque: number;
    /** N·m of left/right authority while airborne. */
    yawTorque: number;
  };
  drift: {
    /** A drift can only begin above this forward speed, m/s. */
    minSpeed: number;
    /** Slip angle, radians, at which a slide becomes a drift without the handbrake. */
    entryAngle: number;
    /** Slip angle, radians, below which the car has straightened and the drift ends. */
    exitAngle: number;
    /** Seconds after the flick during which a small angle does not end the drift. */
    settleSeconds: number;
    /** Sideways grip of the rear tyres in a drift at full throttle: lower slides wider. */
    rearGripPower: number;
    /** Sideways grip of the rear tyres in a drift with the throttle lifted: higher straightens faster. */
    rearGripLift: number;
    /** Sideways grip of the front tyres in a drift. Below the normal one, so the nose does not hook into the corner. */
    frontGrip: number;
    /** Push along the car's nose at full throttle, N. Spinning tyres give little drive: this keeps the speed up. */
    push: number;
    /** Extra share of `push` at the maximum angle, where the tyres scrub off the most speed. */
    pushAtAngle: number;
    /** Steering lock multiplier in a drift: room to counter-steer at speed. */
    steerLock: number;
    /** Slip angle, radians, of a drift at full throttle with the steering turned fully into the corner. */
    maxAngle: number;
    /** Share of `maxAngle` held at full throttle with the steering centred, 0..1. */
    neutralAngle: number;
    /** How firmly the car is turned toward the angle the driver is asking for, N·m per radian. */
    angleStiffness: number;
    /** Resistance to the angle changing, N·m per rad/s. Stops the tail from swinging past the target. */
    angleDamping: number;
  };
  steering: {
    /** Lock at standstill, radians. */
    maxAngle: number;
    /**
     * Full lock at speed is what the front tyres can use, plus their peak slip angle times this.
     * Above 1 the driver can push the fronts a little past their peak; far above it they only scrub.
     */
    lockMargin: number;
    /** Seconds the wheels take to reach full lock at standstill: smooths keyboard input. */
    secondsToLock: number;
    /** Extra seconds to full lock per m/s of speed, so a tap at speed is a nudge and not a lane change. */
    secondsToLockPerSpeed: number;
    /** How much faster the wheels come back toward centre than they turn in. */
    returnFactor: number;
  };
  aero: {
    /** Drag force = drag * speed^2. */
    drag: number;
    /** Downforce = downforce * speed^2, pressing the car down at speed. */
    downforce: number;
    /** Angular damping while no wheel touches the ground, so jumps do not turn into tumbles. */
    airAngularDamping: number;
  };
}

export const DEFAULT_TUNING: VehicleTuning = {
  chassis: { mass: 1200, halfWidth: 0.85, halfHeight: 0.38, halfLength: 2.1, centerOfMassDrop: 0.3 },
  wheels: { radius: 0.34, halfTrack: 0.8, halfWheelbase: 1.35, mountHeight: -0.05 },
  suspension: {
    restLength: 0.28,
    maxTravel: 0.22,
    stiffness: 42,
    compressionDamping: 3.2,
    relaxationDamping: 4.6,
  },
  grip: { front: 1.9, rear: 2.1, rearHandbrake: 0.6 },
  tyres: {
    frontGrip: 1.75,
    rearGrip: 2.05,
    peakSlipAngle: 0.07,
    slideGrip: 0.7,
    slideFadeAngles: 2,
    minGripUnderLoad: 0.5,
    minDriveWhileSliding: 0.1,
    speedLoad: 3,
  },
  engine: {
    maxForce: 14000,
    topSpeed: 68,
    gearRatios: [0.2, 0.33, 0.48, 0.64, 0.82, 1],
    idleRpm: 1000,
    redlineRpm: 7800,
    launchRpm: 4800,
    shiftSeconds: 0.14,
    reverseForce: 4200,
    reverseTopSpeed: 12,
  },
  brakes: { force: 18000, frontBias: 0.85, coastForce: 900, handbrakeForce: 7000 },
  boost: {
    force: 9000,
    topSpeedFactor: 1.2,
    fullBurnSeconds: 3,
    startCharge: 0.35,
    airGainPerSecond: 0.2,
    driftGainPerSecond: 0.15,
    cleanLandingGain: 0.15,
  },
  air: { pitchTorque: 3000, yawTorque: 2500 },
  drift: {
    minSpeed: 12,
    entryAngle: 0.3,
    exitAngle: 0.07,
    settleSeconds: 0.5,
    rearGripPower: 0.75,
    rearGripLift: 1.9,
    frontGrip: 1.25,
    push: 7500,
    pushAtAngle: 0.8,
    steerLock: 2.1,
    maxAngle: 0.65,
    neutralAngle: 0.45,
    angleStiffness: 32000,
    angleDamping: 14000,
  },
  steering: { maxAngle: 0.56, lockMargin: 1.15, secondsToLock: 0.25, secondsToLockPerSpeed: 0.006, returnFactor: 2 },
  aero: { drag: 0.42, downforce: 1.1, airAngularDamping: 1.2 },
};
