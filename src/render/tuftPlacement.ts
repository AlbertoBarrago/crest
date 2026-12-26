import { shoulderWidth } from "../track/mesh";
import type { Track } from "../track/track";
import { hash, planeNoise } from "./noise";

export interface Tuft {
  x: number;
  y: number;
  z: number;
  size: number;
  /** Any number: decides the turn and the shade of this tuft. */
  seed: number;
}

/** Tufts tried beside each station, on each side of the road. */
const PER_STATION = 26;
/** Tufts start this far from the road's edge, metres: beyond the outer slope of a raised kerb. */
export const TUFT_MARGIN = 1;
/** And reach this far beyond the foot of the bank. */
const REACH = 9;

/** Chooses where tufts of grass stand along the road: on the banks and on the ground just beyond them. */
export function placeTufts(track: Track): Tuft[] {
  const halfWidth = track.width / 2;
  // Every few stations is enough to notice another stretch of road close by.
  const others = track.stations.filter((_, index) => index % 4 === 0);
  const tufts: Tuft[] = [];
  track.stations.forEach((station, index) => {
    const { position, left, forward } = station;
    const flat = Math.hypot(left.x, left.z);
    for (const side of [1, -1] as const) {
      const bank = shoulderWidth(track, station, side);
      const edgeHeight = position.y + left.y * side * halfWidth;
      // Both measured on the flat, like the bank.
      const edge = halfWidth * flat;
      const limit = bank + REACH;
      const rivals = others.filter(
        (other) => Math.hypot(other.position.x - position.x, other.position.z - position.z) < 2 * halfWidth + limit + 10,
      );
      for (let tuft = 0; tuft < PER_STATION; tuft++) {
        const seed = index * 61.7 + tuft * 3.1 + side * 0.41;
        // Thicker towards the road, where they are seen best.
        const out = TUFT_MARGIN + hash(seed) ** 1.5 * (limit - TUFT_MARGIN);
        const along = (hash(seed + 0.3) - 0.5) * track.spacing;
        const x = position.x + (left.x / flat) * side * (edge + out) + forward.x * along;
        const z = position.z + (left.z / flat) * side * (edge + out) + forward.z * along;
        // Bare patches, so that the verge is not an even hedge.
        if (planeNoise(x / 7, z / 7, 5) < 0.3 + hash(seed + 0.6) * 0.3) continue;
        const onRoad = rivals.some(
          (other) => Math.hypot(other.position.x - x, other.position.z - z) < halfWidth + TUFT_MARGIN * 0.5,
        );
        if (onRoad) continue;
        const y = edgeHeight * Math.max(0, 1 - out / bank);
        tufts.push({ x, y, z, size: 0.55 + hash(seed + 0.8) * 0.75, seed });
      }
    }
  });
  return tufts;
}
