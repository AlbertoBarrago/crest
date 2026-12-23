import type { VehicleTuning } from "./tuning";

export interface EngineState {
  /** Zero-based index into `gearRatios`. */
  gear: number;
  rpm: number;
  /** Seconds left in the current upshift, during which no power reaches the wheels. */
  shiftRemaining: number;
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

export const createEngineState = (tuning: VehicleTuning["engine"]): EngineState => ({
  gear: 0,
  rpm: tuning.idleRpm,
  shiftRemaining: 0,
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
 * and each gear trades force for speed by its ratio. What it buys over a flat force curve is
 * rhythm: a hard first gear, a power cut on every upshift and a rev counter worth listening to.
 */
export function stepEngine(
  previous: EngineState,
  forwardSpeed: number,
  throttle: number,
  tuning: VehicleTuning["engine"],
  stepSeconds: number,
): EngineStep {
  const { gearRatios, topSpeed, maxForce, idleRpm, redlineRpm, launchRpm, shiftSeconds } = tuning;
  const lastGear = gearRatios.length - 1;
  const gearTopSpeed = (gear: number): number => (gearRatios[gear] ?? 1) * topSpeed;
  const speed = Math.max(forwardSpeed, 0);

  let gear = Math.min(previous.gear, lastGear);
  let shiftRemaining = Math.max(0, previous.shiftRemaining - stepSeconds);
  if (shiftRemaining === 0) {
    if (gear < lastGear && speed >= gearTopSpeed(gear) * SHIFT_UP_AT) {
      gear += 1;
      shiftRemaining = shiftSeconds;
    } else if (gear > 0 && speed < gearTopSpeed(gear - 1) * SHIFT_DOWN_AT) {
      gear -= 1;
    }
  }

  const roadRpm = (redlineRpm * speed) / gearTopSpeed(gear);
  // In first gear the clutch slips, so the engine can rev for a launch while the car is still slow.
  const slipRpm = gear === 0 ? idleRpm + throttle * (launchRpm - idleRpm) : idleRpm;
  const rpm = Math.min(redlineRpm, Math.max(roadRpm, slipRpm));

  const onLimiter = roadRpm >= redlineRpm;
  const gearMultiplier = (gearRatios[0] ?? 1) / (gearRatios[gear] ?? 1);
  const force =
    shiftRemaining > 0 || onLimiter ? 0 : maxForce * gearMultiplier * torqueCurve(rpm / redlineRpm) * throttle;

  return { state: { gear, rpm, shiftRemaining }, force };
}
