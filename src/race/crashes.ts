import type { Vec3 } from "../physics/math";
import type { Vehicle } from "../vehicle/vehicle";

/** Closing speed from which a car can end up inside another between two ticks, with some margin, m/s. */
const FAST = 30;
/** Two cars nose to tail or nose to nose touch at a little less than this between their centres, metres. */
const TOUCHING = 5;
/** Ticks before the contact at which the cars are told of it. */
const NOTICE_TICKS = 3;

/**
 * Tells the cars about to run into each other at speed, so that they collide instead of passing
 * through. Only those and only then: see `Vehicle.expectCrash`. Call before stepping the world.
 */
export function foreseeCrashes(
  vehicles: readonly Pick<Vehicle, "previousPose" | "currentPose" | "expectCrash">[],
  stepSeconds: number,
): void {
  const travel = vehicles.map(({ previousPose, currentPose }): Vec3 => ({
    x: currentPose.position.x - previousPose.position.x,
    y: 0,
    z: currentPose.position.z - previousPose.position.z,
  }));
  const expected = vehicles.map(() => false);
  vehicles.forEach((one, first) => {
    vehicles.forEach((other, second) => {
      const [mine, theirs] = [travel[first], travel[second]];
      if (second <= first || !mine || !theirs) return;
      const [here, there] = [one.currentPose.position, other.currentPose.position];
      const away = { x: there.x - here.x, y: there.y - here.y, z: there.z - here.z };
      const apart = Math.hypot(away.x, away.y, away.z);
      // Metres nearer to each other per tick: next to nothing for a car that is already alongside.
      const closing = ((mine.x - theirs.x) * away.x + (mine.z - theirs.z) * away.z) / Math.max(apart, 0.001);
      if (closing < FAST * stepSeconds) return;
      if (apart < TOUCHING + closing * NOTICE_TICKS) expected[first] = expected[second] = true;
    });
  });
  vehicles.forEach((vehicle, index) => vehicle.expectCrash(expected[index] ?? false));
}
