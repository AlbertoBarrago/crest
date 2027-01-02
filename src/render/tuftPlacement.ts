import { bankBeside } from "../track/bank";
import type { Ground, Terrain } from "../track/ground";
import type { Track } from "../track/track";
import { hash, planeNoise } from "../core/noise";

export interface Tuft {
  x: number;
  y: number;
  z: number;
  size: number;
  /** How much the land rises here per metre along +X and +Z: the tuft leans with it. Only on land with hills. */
  slope?: { x: number; z: number };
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

/** Half the width of a tuft, metres: the slope it stands on is taken over this, each way. */
const HALF_TUFT = 0.45;

const slopeAt = ({ surfaceAt }: Terrain, x: number, z: number): { x: number; z: number } => ({
  x: (surfaceAt(x + HALF_TUFT, z) - surfaceAt(x - HALF_TUFT, z)) / (2 * HALF_TUFT),
  z: (surfaceAt(x, z + HALF_TUFT) - surfaceAt(x, z - HALF_TUFT)) / (2 * HALF_TUFT),
});

/** Chooses where tufts of grass stand along the road: on the banks and on the ground just beyond them. */
export function placeTufts(track: Track, ground: Ground): Tuft[] {
  const { stations } = track;
  const { terrain } = ground;
  const clearance = track.width / 2 + TUFT_MARGIN + STATION_SLACK;
  const tufts: Tuft[] = [];
  stations.forEach((station, index) => {
    for (const side of [1, -1] as const) {
      const { width: bank } = bankBeside(track, index, 0, side, ground);
      const reach = track.width + bank + REACH + track.spacing;
      // Any road within reach, this stretch included: in a hairpin the other side is close by too.
      const roads = stations.filter(
        ({ position }) =>
          Math.hypot(position.x - station.position.x, position.z - station.position.z) < reach + clearance,
      );
      for (let nth = 0; nth < PER_STATION; nth++) {
        const seed = index * 61.7 + nth * 3.1 + side * 0.41;
        const { edge, outward, width, heightAt } = bankBeside(track, index, hash(seed + 0.3), side, ground);
        // Thicker towards the road, where they are seen best.
        const out = TUFT_MARGIN + hash(seed) ** 1.5 * (width + REACH - TUFT_MARGIN);
        const x = edge.x + outward.x * out;
        const z = edge.z + outward.z * out;
        // Bare patches, so that the verge is not an even hedge.
        if (planeNoise(x / 7, z / 7, 5) < 0.3 + hash(seed + 0.6) * 0.3) continue;
        if (roads.some(({ position }) => Math.hypot(position.x - x, position.z - z) < clearance)) continue;
        const tuft: Tuft = { x, y: heightAt(out), z, size: 0.55 + hash(seed + 0.8) * 0.75, seed };
        tufts.push(terrain ? { ...tuft, slope: slopeAt(terrain, x, z) } : tuft);
      }
    }
  });
  return tufts;
}
