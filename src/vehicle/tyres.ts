import type { VehicleTuning } from "./tuning";

/** What one tyre is doing on this tick. Speeds are those of its contact patch over the ground. */
export interface TyreConditions {
  /** Speed along the direction the wheel points, m/s. */
  forwardSpeed: number;
  /** Speed toward the wheel's left, m/s: the part of the motion the tyre resists. */
  lateralSpeed: number;
  /** Force pressing the tyre on the ground, N. */
  load: number;
  /** Friction coefficient of this tyre right now. */
  grip: number;
  /** Drive or brake force the wheel is asked for, N: grip spent along the car is not there across it. */
  longForce: number;
  /** Mass the tyre has to stop from sliding, kg: its share of the car. */
  carriedMass: number;
}

/**
 * Below this speed the slip angle means nothing (any drift of a parked car would read as 90
 * degrees), so the angle is taken as if the wheel rolled at least this fast.
 */
const MIN_ROLLING_SPEED = 3;

/** Angle between where the wheel points and where it goes, radians: positive sliding to its left. */
export const tyreSlipAngle = (forwardSpeed: number, lateralSpeed: number): number =>
  Math.atan2(lateralSpeed, Math.max(Math.abs(forwardSpeed), MIN_ROLLING_SPEED));

/**
 * Share of the tyre's grip in use at a slip angle, 0..1. It builds almost in proportion at small
 * angles, rounds off into the peak, and past it gives a little back: the tyre says it is near the
 * limit before it lets go, and letting go is not falling off a cliff.
 */
export function gripShare(slipAngle: number, tuning: VehicleTuning["tyres"]): number {
  const x = Math.abs(slipAngle) / tuning.peakSlipAngle;
  if (x <= 1) return (x * (3 - x * x)) / 2;
  const fade = Math.min(1, (x - 1) / tuning.slideFadeAngles);
  return 1 - (1 - tuning.slideGrip) * fade;
}

/**
 * Share of the engine's drive a tyre still puts on the road at a slip angle, from 1 down to
 * `minDriveWhileSliding`. Up to its peak the tyre drives in full: cornering hard is not sliding.
 * Past the peak it lets go of the drive over the same angles it lets go of its grip, and a tyre
 * that is fully sideways spins instead of pushing.
 */
export function driveShare(slipAngle: number, tuning: VehicleTuning["tyres"]): number {
  const x = Math.abs(slipAngle) / tuning.peakSlipAngle;
  const letGo = Math.min(1, Math.max(0, (x - 1) / tuning.slideFadeAngles));
  return 1 - (1 - tuning.minDriveWhileSliding) * letGo;
}

/**
 * Sideways force of one tyre along the wheel's left axis, N. It always opposes the slide.
 * The force is also held to what would stop the slide within this step: anything more would
 * throw the tyre back the other way, and a parked car would shiver on its wheels.
 */
export function lateralTyreForce(
  conditions: TyreConditions,
  tuning: VehicleTuning["tyres"],
  stepSeconds: number,
): number {
  const { forwardSpeed, lateralSpeed, load, grip, longForce, carriedMass } = conditions;
  const limit = grip * load;
  // A tyre in the air, on ice or not sliding has nothing to give: also keeps 0 / 0 out of the car.
  if (!(limit > 0) || lateralSpeed === 0) return 0;
  // Friction circle, softened: a tyre braking at its limit still steers a little.
  const spent = Math.min(1, Math.abs(longForce) / limit);
  const acrossShare = Math.max(tuning.minGripUnderLoad, Math.sqrt(1 - spent * spent));

  const wanted = limit * acrossShare * gripShare(tyreSlipAngle(forwardSpeed, lateralSpeed), tuning);
  const stopsTheSlide = (carriedMass * Math.abs(lateralSpeed)) / stepSeconds;
  return -Math.sign(lateralSpeed) * Math.min(wanted, stopsTheSlide);
}
