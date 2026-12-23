import type { VehicleTuning } from "./tuning";

/** What the car did during the tick, as far as the boost tank cares. */
export interface BoostConditions {
  /** The driver asks for boost and the car is in a state where it can fire. */
  requested: boolean;
  airborne: boolean;
  drifting: boolean;
  /** True on the single tick where the car touches down upright after a real jump. */
  cleanLanding: boolean;
}

export interface BoostStep {
  /** Tank level, 0..1. */
  charge: number;
  active: boolean;
}

/**
 * Advances the boost tank by one tick: it drains while firing and refills from the things the
 * game wants to reward, which are air time, slides and clean landings.
 */
export function stepBoost(
  charge: number,
  conditions: BoostConditions,
  tuning: VehicleTuning["boost"],
  stepSeconds: number,
): BoostStep {
  // A tick of boost must be paid in full. Firing on any positive level would let the trickle
  // from a drift fund a permanent boost on an empty tank; the dregs are burnt off without thrust.
  const cost = stepSeconds / tuning.fullBurnSeconds;
  const active = conditions.requested && charge >= cost;

  let next = charge;
  if (conditions.requested) next = Math.max(0, next - cost);
  if (conditions.airborne) next += tuning.airGainPerSecond * stepSeconds;
  if (conditions.drifting) next += tuning.driftGainPerSecond * stepSeconds;
  if (conditions.cleanLanding) next += tuning.cleanLandingGain;

  return { charge: Math.min(1, Math.max(0, next)), active };
}
