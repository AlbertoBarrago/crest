import type { Vec3 } from "../physics/math";
import type { Track } from "./track";

export interface Nearest {
  /** Index of the station. */
  index: number;
  /** How far it is, seen from above, metres. */
  distance: number;
}

/**
 * The station nearest to a position among those from `back` before `from` to `ahead` after it.
 * Searching only around the last known one is cheap, and keeps a car on its own stretch where two
 * run close to each other.
 */
export function nearestStation(track: Track, position: Vec3, from: number, back: number, ahead: number): Nearest {
  const count = track.stations.length;
  let best: Nearest = { index: from, distance: Infinity };
  for (let step = -back; step < ahead; step++) {
    const index = (((from + step) % count) + count) % count;
    const station = track.stations[index];
    if (!station) continue;
    const distance = Math.hypot(station.position.x - position.x, station.position.z - position.z);
    if (distance < best.distance) best = { index, distance };
  }
  return best;
}
