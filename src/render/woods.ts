import { shoulderWidth } from "../track/mesh";
import type { RoadsideWoods, Track } from "../track/track";
import { hash, planeNoise } from "./noise";
import { TREE_BOX, type TreeSpecies } from "./treeBox";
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
/** Noise above which a stretch is of firs, on a track that does not say how many it wants. */
const FIRS_FROM = 0.42;
/** Share of the squares with a tree in a wood that follows the road. */
const ROADSIDE_SHARE = 0.92;
/** The smallest tree worth drawing, as a share of a middling one. */
const SMALLEST = 0.5;
/** Size of a clearing in it, metres. */
const CLEARING_SCALE = 90;
/** From the edge of the road to where its crowns may begin: the signs and the cameras of the replay are nearer, metres. */
export const CROWN_MARGIN = 5;

/**
 * Chooses where the trees stand: woods with clearings between them and a few lone trees, on the
 * flat ground around the track. On a track with `woods` of its own they follow the road instead,
 * close on both sides, and the ground away from it is left nearly bare: trees nobody sees cost as
 * much as the others. They are visual only: the car drives through them.
 */
export function placeTrees(track: Track): TreePlacement[] {
  const { woods } = track;
  // How far from each point of the centre line the ground is taken, on its left and on its right.
  const road = track.stations.map((station) => ({
    x: station.position.x,
    z: station.position.z,
    left: station.left,
    open: (woods?.clearings ?? []).some(([from, to]) => station.distance >= from && station.distance <= to),
    clearLeft: track.width / 2 + shoulderWidth(track, station, 1) + TREE_MARGIN,
    clearRight: track.width / 2 + shoulderWidth(track, station, -1) + TREE_MARGIN,
  }));
  /** How far a place is from the road and from the first place for a tree, and whether the road there asks for a clearing, or null if no tree may stand there. */
  const survey = (x: number, z: number): { nearest: number; behind: number; open: boolean } | null => {
    let nearest = Infinity;
    let behind = Infinity;
    let open = false;
    for (const point of road) {
      const [dx, dz] = [x - point.x, z - point.z];
      // Not `Math.hypot`, which is several times slower: this runs tens of millions of times.
      const distance = Math.sqrt(dx * dx + dz * dz);
      const onLeft = dx * point.left.x + dz * point.left.z > 0;
      const clear = onLeft ? point.clearLeft : point.clearRight;
      if (distance < clear) return null;
      if (distance < nearest) {
        nearest = distance;
        open = point.open;
      }
      behind = Math.min(behind, distance - clear);
    }
    return nearest < REACH ? { nearest, behind, open } : null;
  };
  /** Share of the squares around a place that hold a tree, in a wood that follows the road. */
  const roadsideShare = (x: number, z: number, { behind, open }: { behind: number; open: boolean }, { cover, depth }: RoadsideWoods): number =>
    !open && behind < depth && planeNoise(x / CLEARING_SCALE, z / CLEARING_SCALE, 5) > 1 - cover ? ROADSIDE_SHARE : LONE_TREES;
  const firsFrom = woods ? 1 - woods.firs : FIRS_FROM;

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
      const openShare = wood > WOOD_FROM ? Math.min(0.85, 0.3 + (wood - WOOD_FROM) * 4) : LONE_TREES;
      const chance = hash(seed + 0.9);
      if (chance > (woods ? ROADSIDE_SHARE : openShare)) continue;
      const place = survey(x, z);
      if (!place || (woods && chance > roadsideShare(x, z, place, woods))) continue;
      const firs = planeNoise(x / SPECIES_SCALE, z / SPECIES_SCALE, 11);
      // Woods are mostly of one kind, with some of the other mixed in.
      const species: TreeSpecies = firs + (hash(seed + 0.3) - 0.5) * 0.45 > firsFrom ? "fir" : "broadleaf";
      let size = 0.75 + hash(seed + 0.7) * 0.75;
      if (woods) {
        // The nearest trees to a low road are smaller, and those with no room at all are left out.
        size = Math.min(size, (place.nearest - track.width / 2 - CROWN_MARGIN) / (TREE_BOX[species].width / 2));
        if (size < SMALLEST) continue;
      }
      trees.push({ species, x, z, size, seed });
    }
  }
  return trees;
}
