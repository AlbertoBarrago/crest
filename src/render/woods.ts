import { shoulderWidth } from "../track/mesh";
import type { Track } from "../track/track";
import { hash, planeNoise } from "./noise";
import type { TreePlacement } from "./trees";

/** One tree at most per square of this side, metres. */
const CELL = 7.5;
/** Woods reach this far from the road, metres. */
const REACH = 150;
/** No tree closer than this to the foot of the bank of any stretch of road, metres. */
export const TREE_MARGIN = 5;
/** Size of a wood or a clearing, metres. */
const WOOD_SCALE = 75;
/** Noise above which there is a wood. Higher leaves more open ground. */
const WOOD_FROM = 0.5;
/** Share of the squares outside the woods that hold a lone tree: they mark speed where there is no wood. */
const LONE_TREES = 0.035;
/** Size of a stretch of wood of one species, metres. */
const SPECIES_SCALE = 110;

/**
 * Chooses where the trees stand: woods with clearings between them and a few lone trees, on the
 * flat ground around the track. They are visual only: the car drives through them.
 */
export function placeTrees(track: Track): TreePlacement[] {
  // How far from each point of the centre line the ground is taken, on its left and on its right.
  const road = track.stations.map((station) => ({
    x: station.position.x,
    z: station.position.z,
    left: station.left,
    clearLeft: track.width / 2 + shoulderWidth(track, station, 1) + TREE_MARGIN,
    clearRight: track.width / 2 + shoulderWidth(track, station, -1) + TREE_MARGIN,
  }));
  const isPlantable = (x: number, z: number): boolean => {
    let nearest = Infinity;
    for (const point of road) {
      const [dx, dz] = [x - point.x, z - point.z];
      const distance = Math.hypot(dx, dz);
      const onLeft = dx * point.left.x + dz * point.left.z > 0;
      if (distance < (onLeft ? point.clearLeft : point.clearRight)) return false;
      nearest = Math.min(nearest, distance);
    }
    return nearest < REACH;
  };

  const xs = road.map(({ x }) => x);
  const zs = road.map(({ z }) => z);
  const columns = [Math.floor((Math.min(...xs) - REACH) / CELL), Math.ceil((Math.max(...xs) + REACH) / CELL)] as const;
  const rows = [Math.floor((Math.min(...zs) - REACH) / CELL), Math.ceil((Math.max(...zs) + REACH) / CELL)] as const;

  const trees: TreePlacement[] = [];
  for (let column = columns[0]; column < columns[1]; column++) {
    for (let row = rows[0]; row < rows[1]; row++) {
      const seed = column * 1.618 + row * 73.31;
      const x = (column + 0.1 + hash(seed) * 0.8) * CELL;
      const z = (row + 0.1 + hash(seed + 0.5) * 0.8) * CELL;
      const wood = planeNoise(x / WOOD_SCALE, z / WOOD_SCALE, 3);
      // Thick in the middle of a wood, thinning out towards its edge.
      const share = wood > WOOD_FROM ? Math.min(0.85, 0.3 + (wood - WOOD_FROM) * 4) : LONE_TREES;
      if (hash(seed + 0.9) > share || !isPlantable(x, z)) continue;
      const firs = planeNoise(x / SPECIES_SCALE, z / SPECIES_SCALE, 11);
      trees.push({
        // Woods are mostly of one kind, with some of the other mixed in.
        species: firs + (hash(seed + 0.3) - 0.5) * 0.45 > 0.42 ? "fir" : "broadleaf",
        x,
        z,
        size: 0.75 + hash(seed + 0.7) * 0.75,
        seed,
      });
    }
  }
  return trees;
}
