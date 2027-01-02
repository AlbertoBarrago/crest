import type { Quat, Vec3 } from "../physics/math";

export interface WheelPose {
  /** Current spring length: the wheel centre sits this far below its mount. */
  suspensionLength: number;
  /** Steering angle around the chassis up axis, radians. */
  steering: number;
  /** Accumulated rolling angle around the axle, radians. */
  spin: number;
  inContact: boolean;
}

/**
 * Everything needed to draw and hear the car at one tick. The renderer, the HUD, the effects and
 * the sound read only this, so a recorded list of poses is a complete replay.
 */
export interface VehiclePose {
  position: Vec3;
  rotation: Quat;
  /** Order: front left, front right, rear left, rear right. */
  wheels: WheelPose[];
  /** Signed speed along the car's forward axis, m/s. */
  speed: number;
  rpm: number;
  /** 1-based forward gear, 0 out of gear, or -1 in reverse. */
  gear: number;
  /** Pedal positions as applied to the car, 0..1. `braking` includes the handbrake. */
  throttle: number;
  braking: number;
  boosting: boolean;
  /** Boost tank level, 0..1. */
  boostCharge: number;
  /** Smoothed acceleration along the forward axis and toward the car's left, m/s^2. Fades to zero in the air. */
  longAccel: number;
  latAccel: number;
  /** Sideways sliding speed of the car while on the ground, m/s. */
  slip: number;
  /** The car is in a held slide (see `drift.ts`), not merely sliding. */
  drifting: boolean;
  /** Nothing touches the ground: neither the wheels nor the bodywork. */
  airborne: boolean;
  /** Number of landings since creation. A change means the car touched down on this tick. */
  landings: number;
  /** Downward speed at the latest landing, m/s. */
  landingImpact: number;
  /** Number of times the bodywork has run into a barrier or another car. Another player's car does not tell of its own. */
  hits: number;
  /** Speed the latest hit took off the car, m/s, and where it was on the bodywork, from the car's centre in its own axes. */
  hitImpact: number;
  hitPoint: Vec3;
}

/** What a pose says of hits when there are none to tell of. */
export const NO_HIT: Pick<VehiclePose, "hits" | "hitImpact" | "hitPoint"> = {
  hits: 0,
  hitImpact: 0,
  hitPoint: { x: 0, y: 0, z: 0 },
};
