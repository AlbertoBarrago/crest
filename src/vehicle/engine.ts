import type { VehicleTuning } from "./tuning";

export interface EngineState {
  /** Zero-based index into `gearRatios`. */
  gear: number;
  /** Engine speed as shown and heard, lagging the instantaneous one by the engine's inertia. */
  rpm: number;
  /** Seconds left in the current upshift, during which no power reaches the wheels. */
  shiftRemaining: number;
  /** Seconds since the throttle was shut, or since the last downshift after that. */
  coastSeconds: number;
  /** Out of gear only: the limiter has cut the spark and waits for the revs to drop. */
  cut?: boolean;
}

export interface EngineStep {
  state: EngineState;
  /** Drive force at the wheels, N. */
  force: number;
}

/** Fraction of redline where the engine pulls hardest. */
const PEAK_TORQUE_AT = 0.72;
/** Share of peak torque still available at idle. */
const MIN_TORQUE = 0.45;
/** Upshift just before the limiter, downshift once the lower gear would sit mid-range. */
const SHIFT_UP_AT = 0.96;
const SHIFT_DOWN_AT = 0.6;
/**
 * With the throttle shut the gearbox goes down as soon as the lower gear can take the speed, so that
 * the engine is heard and felt holding the car back. The wait keeps a brief lift from changing gear,
 * and one downshift apart from the next.
 */
const COAST_DOWN_AT = 0.9;
const COAST_SECONDS = 0.3;
/**
 * rpm per second the rev counter can climb and fall. The engine speed implied by the road and the
 * clutch jumps instantly at a launch or a gear change; a real engine has inertia, and without it
 * the rev bar and the engine note would step instead of sweep.
 */
const REV_UP_RATE = 14000;
const REV_DOWN_RATE = 18000;

/** The same out of gear, where the engine has nothing but itself to turn, and nothing but itself to slow it. */
const FREE_REV_DOWN_RATE = 9000;
/** The limiter cuts the spark at the redline and gives it back this much lower, as a share of it: the revs bounce there. */
const LIMITER_DROP = 0.07;

export const createEngineState = (tuning: VehicleTuning["engine"]): EngineState => ({
  gear: 0,
  rpm: tuning.idleRpm,
  shiftRemaining: 0,
  coastSeconds: 0,
});

/** Torque multiplier in [MIN_TORQUE, 1] for an engine speed given as a fraction of redline. */
function torqueCurve(rpmFraction: number): number {
  const offset = (rpmFraction - PEAK_TORQUE_AT) / PEAK_TORQUE_AT;
  return Math.max(MIN_TORQUE, 1 - (1 - MIN_TORQUE) * offset * offset);
}

/**
 * Advances a simulated automatic gearbox by one tick.
 *
 * There is no drivetrain model behind it: engine speed is derived from road speed and the gear,
 * and a higher gear trades force for speed, by `gearFalloff`. What it buys over a flat force curve is
 * rhythm: a hard first gear, a power cut on every upshift and a rev counter worth listening to.
 */
export function stepEngine(
  previous: EngineState,
  forwardSpeed: number,
  throttle: number,
  tuning: VehicleTuning["engine"],
  stepSeconds: number,
): EngineStep {
  const { gearRatios, gearFalloff, topSpeed, maxForce, idleRpm, redlineRpm, launchRpm, shiftSeconds } = tuning;
  const lastGear = gearRatios.length - 1;
  const gearTopSpeed = (gear: number): number => (gearRatios[gear] ?? 1) * topSpeed;
  const speed = Math.max(forwardSpeed, 0);

  let gear = Math.min(previous.gear, lastGear);
  let shiftRemaining = Math.max(0, previous.shiftRemaining - stepSeconds);
  let coastSeconds = throttle > 0 ? 0 : previous.coastSeconds + stepSeconds;
  const shiftDownAt = coastSeconds >= COAST_SECONDS ? COAST_DOWN_AT : SHIFT_DOWN_AT;
  if (shiftRemaining === 0) {
    if (gear < lastGear && speed >= gearTopSpeed(gear) * SHIFT_UP_AT) {
      gear += 1;
      shiftRemaining = shiftSeconds;
    } else if (gear > 0 && speed < gearTopSpeed(gear - 1) * shiftDownAt) {
      gear -= 1;
      coastSeconds = 0;
    }
  }

  const roadRpm = (redlineRpm * speed) / gearTopSpeed(gear);
  // In first gear the clutch slips, so the engine can rev for a launch while the car is still slow.
  const slipRpm = gear === 0 ? idleRpm + throttle * (launchRpm - idleRpm) : idleRpm;
  const targetRpm = Math.min(redlineRpm, Math.max(roadRpm, slipRpm));

  const onLimiter = roadRpm >= redlineRpm;
  const gearMultiplier = ((gearRatios[0] ?? 1) / (gearRatios[gear] ?? 1)) ** gearFalloff;
  // The pull follows the instantaneous engine speed: the lag below is for the eyes and the ears,
  // and must not soften the launch.
  const force =
    shiftRemaining > 0 || onLimiter ? 0 : maxForce * gearMultiplier * torqueCurve(targetRpm / redlineRpm) * throttle;

  const change = targetRpm - previous.rpm;
  const rpm = previous.rpm + Math.max(-REV_DOWN_RATE * stepSeconds, Math.min(REV_UP_RATE * stepSeconds, change));
  return { state: { gear, rpm, shiftRemaining, coastSeconds }, force };
}

/** Advances the engine by one tick with no gear in: it revs with the throttle, up to the limiter, and drives nothing. */
export function stepOutOfGear(previous: EngineState, throttle: number, tuning: VehicleTuning["engine"], stepSeconds: number): EngineState {
  const { idleRpm, redlineRpm } = tuning;
  const cut = previous.rpm >= redlineRpm || (previous.cut === true && previous.rpm > redlineRpm * (1 - LIMITER_DROP));
  const target = cut ? idleRpm : idleRpm + throttle * (redlineRpm - idleRpm);
  const change = target - previous.rpm;
  const rpm = previous.rpm + Math.max(-FREE_REV_DOWN_RATE * stepSeconds, Math.min(REV_UP_RATE * stepSeconds, change));
  return { gear: 0, rpm, shiftRemaining: 0, coastSeconds: 0, cut };
}
