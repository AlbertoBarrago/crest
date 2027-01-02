import { NO_HIT } from "../vehicle/pose";
import type { VehiclePose } from "../vehicle/vehicle";

/** For the tests: a car driving, with a different value in every field that a mix-up would show. */
export function drivingPose(changes: Partial<VehiclePose> = {}): VehiclePose {
  return {
    position: { x: 251.37, y: 4.62, z: -174.91 },
    rotation: { x: 0.1, y: -0.7, z: 0.1, w: 0.7 },
    wheels: [0.31, 0.32, 0.33, 0.34].map((suspensionLength, index) => ({
      suspensionLength,
      steering: index < 2 ? -0.21 : 0,
      spin: 4321.5 + index,
      inContact: index !== 1,
    })),
    speed: 43.21,
    rpm: 6543,
    gear: 4,
    throttle: 1,
    braking: 0.4,
    boosting: true,
    boostCharge: 0.6,
    longAccel: -7.25,
    latAccel: 11.5,
    slip: 2.75,
    drifting: false,
    airborne: true,
    landings: 3,
    landingImpact: 5.5,
    // As they come out of the codec, which does not send them.
    ...NO_HIT,
    ...changes,
  };
}
