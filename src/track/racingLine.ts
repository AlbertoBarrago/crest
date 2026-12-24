import type { Vec3 } from "../physics/math";
import type { Track } from "./track";

export interface RacingLinePoint {
  /** On the road surface, beside the station of the same index. */
  position: Vec3;
  /** Metres from the centre line, positive toward the left edge. */
  offset: number;
  /** Speed a car on the line can carry here, m/s. */
  speed: number;
  /** True where that speed is falling: the car has to be on the brakes. */
  braking: boolean;
}

export interface RacingLineOptions {
  /** Room left between the line and the edge of the tarmac, metres: half a car and a little more. */
  edgeMargin: number;
  /** What the car is taken to manage in a corner, under braking and on the throttle, m/s^2. */
  cornering: number;
  brakingRate: number;
  acceleration: number;
  /** m/s. */
  topSpeed: number;
}

/**
 * Deliberately inside what the car can do: the line is shown to a driver, and a mark that says
 * "brake here" must leave them room to be late.
 */
export const DEFAULT_RACING_LINE: RacingLineOptions = {
  edgeMargin: 1.6,
  cornering: 15,
  brakingRate: 11,
  acceleration: 5,
  topSpeed: 80,
};

/** Distances between the stations compared while smoothing, in stations, from whole corners down to neighbours. */
const SMOOTHING_STRIDES = [48, 24, 12, 6, 3, 1];
/** Passes over the whole lap at each of those distances. More changes the line by centimetres. */
const SMOOTHING_PASSES = 120;
/** A speed is "falling" when it drops by more than this from one station to the next, m/s. */
const BRAKING_THRESHOLD = 0.02;

/**
 * The racing line of a track, one point per station.
 *
 * The line is the smoothest path that stays on the tarmac: each point is moved across the road
 * until the path bends as little as it can, which is what a driver does by using the whole width
 * (out, in to the apex, out). It is worked out seen from above; height comes from the road.
 *
 * Speeds come from the bends of that path: the cornering limit at every point, then lowered where
 * the car could not brake in time for what follows or accelerate in time from what came before.
 */
export function buildRacingLine(track: Track, options: RacingLineOptions = DEFAULT_RACING_LINE): RacingLinePoint[] {
  const { stations } = track;
  const count = stations.length;
  const reach = Math.max(0, track.width / 2 - options.edgeMargin);
  const station = (index: number): (typeof stations)[number] => {
    const found = stations[((index % count) + count) % count];
    if (!found) throw new Error("A track needs stations to have a racing line");
    return found;
  };

  // Across the road, flat: the banking tilts `left`, and the line is laid out on the map.
  const across = stations.map(({ left }) => {
    const length = Math.hypot(left.x, left.z);
    return { x: left.x / length, z: left.z / length };
  });
  const offsets = new Array<number>(count).fill(0);
  const at = (index: number): { x: number; z: number } => {
    const wrapped = ((index % count) + count) % count;
    const side = across[wrapped] ?? { x: 0, z: 0 };
    const offset = offsets[wrapped] ?? 0;
    const { position } = station(wrapped);
    return { x: position.x + side.x * offset, z: position.z + side.z * offset };
  };

  /** Moves one point across the road to where the path through its four neighbours bends the least. */
  const relax = (index: number, stride: number): void => {
    const [a, b, c, d] = [at(index - 2 * stride), at(index - stride), at(index + stride), at(index + 2 * stride)];
    const targetX = (4 * (b.x + c.x) - (a.x + d.x)) / 6;
    const targetZ = (4 * (b.z + c.z) - (a.z + d.z)) / 6;
    const side = across[index] ?? { x: 0, z: 0 };
    const { position } = station(index);
    const wanted = (targetX - position.x) * side.x + (targetZ - position.z) * side.z;
    offsets[index] = Math.max(-reach, Math.min(reach, wanted));
  };
  // Coarse to fine: neighbours far apart settle the shape of whole corners in a few passes, which
  // adjacent stations alone would take millions of passes to work out. Close ones then smooth it.
  for (const stride of SMOOTHING_STRIDES) {
    if (stride * 4 >= count) continue;
    for (let pass = 0; pass < SMOOTHING_PASSES; pass++) {
      for (let index = 0; index < count; index++) relax(index, stride);
    }
  }

  const limits = offsets.map((_, index) => {
    const bend = curvature(at(index - 1), at(index), at(index + 1));
    return Math.min(options.topSpeed, bend > 1e-6 ? Math.sqrt(options.cornering / bend) : options.topSpeed);
  });
  const speeds = [...limits];
  // Twice around, so that what happens after the start line reaches back before it.
  for (let step = 2 * count; step >= 0; step--) {
    const [here, next] = [step % count, (step + 1) % count];
    speeds[here] = Math.min(speeds[here] ?? 0, Math.sqrt((speeds[next] ?? 0) ** 2 + 2 * options.brakingRate * track.spacing));
  }
  for (let step = 0; step < 2 * count; step++) {
    const [here, next] = [step % count, (step + 1) % count];
    speeds[next] = Math.min(speeds[next] ?? 0, Math.sqrt((speeds[here] ?? 0) ** 2 + 2 * options.acceleration * track.spacing));
  }

  return stations.map(({ position, left }, index) => {
    const offset = offsets[index] ?? 0;
    const speed = speeds[index] ?? 0;
    return {
      position: { x: position.x + left.x * offset, y: position.y + left.y * offset, z: position.z + left.z * offset },
      offset,
      speed,
      braking: speed - (speeds[(index + 1) % count] ?? speed) > BRAKING_THRESHOLD,
    };
  });
}

/** How sharply a path bends at `b`, in 1/m: the inverse of the radius of the circle through the three points. */
function curvature(a: { x: number; z: number }, b: { x: number; z: number }, c: { x: number; z: number }): number {
  const cross = (b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x);
  const sides = Math.hypot(b.x - a.x, b.z - a.z) * Math.hypot(c.x - b.x, c.z - b.z) * Math.hypot(c.x - a.x, c.z - a.z);
  return sides > 1e-9 ? (2 * Math.abs(cross)) / sides : 0;
}
