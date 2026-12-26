import { shoulderLine, shoulderWidth } from "../track/mesh";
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
/**
 * Added to the margin when measuring from the stations: the nearest one can be half a spacing away
 * along the road, which makes the road look narrower than it is.
 */
const STATION_SLACK = 0.3;

const mix = (from: number, to: number, share: number): number => from + (to - from) * share;

/** Chooses where tufts of grass stand along the road: on the banks and on the ground just beyond them. */
export function placeTufts(track: Track): Tuft[] {
  const { stations } = track;
  const clearance = track.width / 2 + TUFT_MARGIN + STATION_SLACK;
  const tufts: Tuft[] = [];
  stations.forEach((station, index) => {
    const next = stations[(index + 1) % stations.length];
    if (!next) return;
    for (const side of [1, -1] as const) {
      // The bank between two stations, as the mesh draws it: straight from one line to the next.
      const here = shoulderLine(track, station, side);
      const there = shoulderLine(track, next, side);
      const reach = track.width + shoulderWidth(track, station, side) + REACH + track.spacing;
      // Any road within reach, this stretch included: in a hairpin the other side is close by too.
      const roads = stations.filter(
        ({ position }) =>
          Math.hypot(position.x - station.position.x, position.z - station.position.z) < reach + clearance,
      );
      for (let tuft = 0; tuft < PER_STATION; tuft++) {
        const seed = index * 61.7 + tuft * 3.1 + side * 0.41;
        const along = hash(seed + 0.3);
        const edge = { x: mix(here.edge.x, there.edge.x, along), y: mix(here.edge.y, there.edge.y, along), z: mix(here.edge.z, there.edge.z, along) };
        const foot = { x: mix(here.foot.x, there.foot.x, along), z: mix(here.foot.z, there.foot.z, along) };
        const bank = Math.hypot(foot.x - edge.x, foot.z - edge.z);
        // Thicker towards the road, where they are seen best.
        const out = TUFT_MARGIN + hash(seed) ** 1.5 * (bank + REACH - TUFT_MARGIN);
        const x = edge.x + ((foot.x - edge.x) / bank) * out;
        const z = edge.z + ((foot.z - edge.z) / bank) * out;
        // Bare patches, so that the verge is not an even hedge.
        if (planeNoise(x / 7, z / 7, 5) < 0.3 + hash(seed + 0.6) * 0.3) continue;
        if (roads.some(({ position }) => Math.hypot(position.x - x, position.z - z) < clearance)) continue;
        tufts.push({ x, y: edge.y * Math.max(0, 1 - out / bank), z, size: 0.55 + hash(seed + 0.8) * 0.75, seed });
      }
    }
  });
  return tufts;
}
