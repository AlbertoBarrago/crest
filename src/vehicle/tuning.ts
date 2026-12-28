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
    /** Friction limit of each axle. Rear above front gives stable understeer. */
    front: number;
    rear: number;
    /** Rear friction limit while the handbrake is pulled: low enough to start a slide. */
    rearHandbrake: number;
    /** How strongly tyres resist sliding sideways, 0..1. */
    sideStiffness: number;
    /**
     * Extra friction per m/s of speed, on every tyre. It stands in for aero load without pressing
     * on the springs: without it the tightest line the car can hold widens with the square of speed.
     */
    speedGain: number;
  };
  engine: {
    /** Peak drive force in first gear, N at the rear wheels. */
    maxForce: number;
    /** m/s reached at the redline of the last gear. */
    topSpeed: number;
    /** Top speed of each gear as a fraction of `topSpeed`, ascending, ending at 1. */
    gearRatios: number[];
    /**
     * How much of the pull a higher gear gives up for its speed, as an exponent of the ratio. 1 is what
     * a real gearbox does, and leaves the car slow to pick up again after a lift at speed.
     */
    gearFalloff: number;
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
    /**
     * Share of rear grip lost at full brake pedal: lets the tail step out when braking into a corner.
     * Small on purpose: rear grip falling toward the front's turns the step into a spin.
     */
    rearGripLoss: number;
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
    /** Rear friction limit in a drift at full throttle: lower slides wider. */
    rearGripPower: number;
    /** Rear friction limit in a drift when the driver asks for no angle (throttle lifted, or opposite lock): higher straightens faster. */
    rearGripLift: number;
    /** Front friction limit in a drift. Below the normal one, so the nose does not hook into the corner. */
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
    /** Lock shrinks as 1 / (1 + speed * sensitivity), so the car is not twitchy when fast. */
    speedSensitivity: number;
    /**
     * Lock at speed stops at the angle that asks the front tyres for this multiple of their grip.
     * Past that angle the tyres only saturate: the car turns no tighter, and a key press jumps
     * from nothing to everything. Above 1 so that full lock still reaches the limit.
     */
    gripMargin: number;
    /** rad/s the wheels turn toward the requested angle: smooths keyboard input. */
    rate: number;
    /**
     * Shortest time from centre to full lock and back, seconds. The lock shrinks with speed, and at a fixed
     * rate a key press would reach it at once: every tap at speed would be a jolt at full grip.
     */
    lockSeconds: number;
  };
  rollAssist: {
    /** Moment that levels the car sideways while a wheel is off the ground, N·m per radian of lean. */
    stiffness: number;
    /** Resistance to rolling while a wheel is off the ground, N·m per rad/s. */
    damping: number;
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
  grip: { front: 1.9, rear: 2.1, rearHandbrake: 0.9, sideStiffness: 1, speedGain: 0.006 },
  engine: {
    maxForce: 14000,
    topSpeed: 68,
    gearRatios: [0.2, 0.33, 0.48, 0.64, 0.82, 1],
    gearFalloff: 0.8,
    idleRpm: 1000,
    redlineRpm: 7800,
    launchRpm: 4800,
    shiftSeconds: 0.14,
    reverseForce: 4200,
    reverseTopSpeed: 12,
  },
  brakes: { force: 18000, frontBias: 0.62, coastForce: 2600, handbrakeForce: 7000, rearGripLoss: 0.02 },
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
    steerLock: 1.6,
    maxAngle: 0.65,
    neutralAngle: 0.45,
    angleStiffness: 32000,
    angleDamping: 14000,
  },
  steering: { maxAngle: 0.56, speedSensitivity: 0.055, gripMargin: 1.4, rate: 2.6, lockSeconds: 0.2 },
  rollAssist: { stiffness: 10_800, damping: 4_300 },
  aero: { drag: 0.42, downforce: 1.1, airAngularDamping: 1.2 },
};
