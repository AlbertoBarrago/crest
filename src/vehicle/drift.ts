import type { VehicleTuning } from "./tuning";

export interface DriftState {
  active: boolean;
  /** Which way the corner goes: +1 left (the nose points left of the path), -1 right, 0 while not drifting. */
  direction: number;
  /** Seconds since the drift began. Zero while not drifting. */
  seconds: number;
  /**
   * Seconds left, after a drift has ended, during which a slide alone cannot begin another: the
   * tail swinging back through centre must not flick the car into a drift the other way that the
   * driver did not ask for. The handbrake still begins one at any time.
   */
  rest?: number;
}

/** What the car is doing on this tick, as far as the drift rule cares. */
export interface DriftConditions {
  handbrake: boolean;
  /** -1..1. */
  steer: number;
  /** Throttle as it reaches the wheels, 0..1: zero under braking. */
  throttle: number;
  /** Signed speed along the car's forward axis, m/s. */
  forwardSpeed: number;
  /** Signed speed along the car's left axis, m/s. */
  lateralSpeed: number;
  grounded: boolean;
}

export const NO_DRIFT: DriftState = { active: false, direction: 0, seconds: 0 };

/** Steering below this is a straight line: pulling the handbrake there is braking, not a drift. */
const MIN_ENTRY_STEER = 0.15;
/** Long enough for the car to settle after a drift, short enough not to be felt when linking corners by hand. */
const REST_SECONDS = 1.2;
/** A drift survives down to this fraction of its entry speed, so it does not flicker at the threshold. */
export const EXIT_SPEED_FACTOR = 0.7;
/**
 * How far the steering moves the angle, relative to the span between the neutral angle and the
 * maximum. Above 1 so that full lock reaches both ends with margin: all the way in is the
 * maximum angle, all the way out is straight.
 */
const STEER_TRIM = 1.6;

/**
 * Angle from where the car goes to where it points, radians: positive when the nose is left of
 * the path. +X is the car's left, so a car sliding toward its right has its nose to the left.
 */
export const slipAngle = (forwardSpeed: number, lateralSpeed: number): number =>
  Math.atan2(-lateralSpeed, Math.max(forwardSpeed, 0.1));

/**
 * The angle a drift settles at, radians, signed like `slipAngle`. The throttle sets how far the
 * tail hangs out and the steering trims it: turning into the corner opens the angle, opposite
 * lock closes it, and full opposite lock or a lifted throttle brings the car straight.
 */
export function driftTargetAngle(
  state: DriftState,
  throttle: number,
  steer: number,
  tuning: VehicleTuning["drift"],
): number {
  // Positive steering is to the right, so it turns into a right-hand (negative) drift.
  const steerInto = -steer * state.direction;
  const trim = Math.min(1, Math.max(0, tuning.neutralAngle + (1 - tuning.neutralAngle) * steerInto * STEER_TRIM));
  return state.direction * tuning.maxAngle * throttle * trim;
}

/**
 * Decides whether the car is in a drift. A drift is a state, not a reading of the slide: once
 * begun (handbrake in a corner, or a slide that is already big, in both cases with the throttle
 * down) it lasts until the car is pointing where it goes again. Without throttle there is no
 * drift: a handbrake turn and a slide under braking are left to the tyres. While it lasts the vehicle trades rear grip for throttle
 * control, which is what makes the slide something the driver holds instead of something that
 * happens to them.
 */
export function stepDrift(
  state: DriftState,
  conditions: DriftConditions,
  tuning: VehicleTuning["drift"],
  stepSeconds: number,
): DriftState {
  const { handbrake, steer, throttle, forwardSpeed, lateralSpeed, grounded } = conditions;
  const angle = slipAngle(forwardSpeed, lateralSpeed);

  if (!state.active) {
    const rest = Math.max(0, (state.rest ?? 0) - stepSeconds);
    const fastEnough = grounded && throttle > 0 && forwardSpeed > tuning.minSpeed;
    const flicked = handbrake && Math.abs(steer) > MIN_ENTRY_STEER;
    const sliding = rest === 0 && Math.abs(angle) > tuning.entryAngle;
    if (!fastEnough || !(flicked || sliding)) return rest > 0 ? { ...NO_DRIFT, rest } : NO_DRIFT;
    return { active: true, direction: flicked ? -Math.sign(steer) : Math.sign(angle), seconds: 0 };
  }

  // A hop over a crest is not the end of the drift: it is judged again once the car is down.
  if (!grounded) return state;
  const seconds = state.seconds + stepSeconds;
  // The slide needs a moment to build after the flick: until then a small angle is not the end.
  const straightened = seconds > tuning.settleSeconds && !handbrake && angle * state.direction < tuning.exitAngle;
  const tooSlow = forwardSpeed < tuning.minSpeed * EXIT_SPEED_FACTOR;
  return straightened || tooSlow ? { ...NO_DRIFT, rest: REST_SECONDS } : { ...state, seconds };
}
