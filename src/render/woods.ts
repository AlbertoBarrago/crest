import { shoulderWidth } from "../track/bank";
import type { Ground } from "../track/ground";
import type { RoadsideWoods, Track } from "../track/track";
import { hash, planeNoise } from "../core/noise";
import { createSlopeView } from "./hillsides";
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

/** On land with hills trees stand on the slopes one sees from the road too, this far from it, metres. */
const HILLSIDE_REACH = 360;
/** Noise above which there is a wood on such a slope, and the share of its squares with a tree in the middle and at its edge. */
const HILLSIDE_WOOD_FROM = 0.42;
const HILLSIDE_SHARE = { edge: 0.25, middle: 0.7 } as const;
/** All the trees of a track with hills, at most. */
const MOST_TREES = 5800;
/** Those nearer to the road than this all stand, metres. The others take what is left: first the slopes one sees, and the middle of a wood before its edge. */
const ROADSIDE = 50;
/** Widest a trunk is at its foot, metres, of a tree of size 1. On a slope it goes into the land by as much as that needs. */
const TRUNK_RADIUS = 0.3;

/** Height of the foot of a tree: of the lowest land under its trunk. */
function footHeight({ terrain }: Ground, x: number, z: number, size: number): number {
  if (!terrain) return 0;
  const radius = TRUNK_RADIUS * size;
  const around = [[0, 0], [radius, 0], [-radius, 0], [0, radius], [0, -radius]] as const;
  return Math.min(...around.map(([dx, dz]) => terrain.surfaceAt(x + dx, z + dz)));
}

/**
 * Chooses where the trees stand: woods with clearings between them and a few lone trees, on the
 * ground around the track. On a track with `woods` of its own they follow the road instead,
 * close on both sides, and the ground away from it is left nearly bare: trees nobody sees cost as
 * much as the others. On land with hills there are woods on the slopes one sees from the road as
 * well. They are visual only: the car drives through them.
 */
export function placeTrees(track: Track, ground: Ground): TreePlacement[] {
  const { woods } = track;
  // How far from each point of the centre line the ground is taken, on its left and on its right.
  const road = track.stations.map((station) => ({
    x: station.position.x,
    z: station.position.z,
    left: station.left,
    open: (woods?.clearings ?? []).some(([from, to]) => station.distance >= from && station.distance <= to),
    clearLeft: track.width / 2 + shoulderWidth(track, station, 1, ground) + TREE_MARGIN,
    clearRight: track.width / 2 + shoulderWidth(track, station, -1, ground) + TREE_MARGIN,
  }));
  /** How far a place is from the road and from the first place for a tree, and whether the road there asks for a clearing, or null if no tree may stand there. */
  const survey = (x: number, z: number, reach: number): { nearest: number; behind: number; open: boolean } | null => {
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
    return nearest < reach ? { nearest, behind, open } : null;
  };
  /** Share of the squares around a place that hold a tree, in a wood that follows the road. */
  const roadsideShare = (x: number, z: number, { behind, open }: { behind: number; open: boolean }, { cover, depth }: RoadsideWoods): number =>
    !open && behind < depth && planeNoise(x / CLEARING_SCALE, z / CLEARING_SCALE, 5) > 1 - cover ? ROADSIDE_SHARE : LONE_TREES;
  const firsFrom = woods ? 1 - woods.firs : FIRS_FROM;

  /** The place for a tree in a square of the ground, and the number its looks are decided by. */
  const placeIn = (column: number, row: number): { x: number; z: number; seed: number } => {
    const seed = column * 1.618 + row * 73.31;
    return { x: (column + 0.1 + hash(seed) * 0.8) * CELL, z: (row + 0.1 + hash(seed + 0.5) * 0.8) * CELL, seed };
  };
  const speciesAt = (x: number, z: number, seed: number): TreeSpecies => {
    const firs = planeNoise(x / SPECIES_SCALE, z / SPECIES_SCALE, 11);
    // Woods are mostly of one kind, with some of the other mixed in.
    return firs + (hash(seed + 0.3) - 0.5) * 0.45 > firsFrom ? "fir" : "broadleaf";
  };
  const sizeOf = (seed: number): number => 0.75 + hash(seed + 0.7) * 0.75;

  const xs = road.map(({ x }) => x);
  const zs = road.map(({ z }) => z);
  /** Every square that may be within `reach` of the road. */
  const eachSquare = (reach: number, visit: (column: number, row: number) => void): void => {
    const columns = [Math.floor((Math.min(...xs) - reach) / CELL), Math.ceil((Math.max(...xs) + reach) / CELL)] as const;
    const rows = [Math.floor((Math.min(...zs) - reach) / CELL), Math.ceil((Math.max(...zs) + reach) / CELL)] as const;
    for (let column = columns[0]; column < columns[1]; column++) {
      for (let row = rows[0]; row < rows[1]; row++) visit(column, row);
    }
  };

  const trees: TreePlacement[] = [];
  /** On land with hills, the trees there may be no room for. The highest rank comes first. */
  const spare: { tree: TreePlacement; rank: number }[] = [];
  const isSeen = createSlopeView(track, ground);
  eachSquare(REACH, (column, row) => {
    const { x, z, seed } = placeIn(column, row);
    const wood = planeNoise(x / WOOD_SCALE, z / WOOD_SCALE, 3);
    // Thick in the middle of a wood, thinning out towards its edge.
    const openShare = wood > WOOD_FROM ? Math.min(0.85, 0.3 + (wood - WOOD_FROM) * 4) : LONE_TREES;
    const chance = hash(seed + 0.9);
    if (chance > (woods ? ROADSIDE_SHARE : openShare)) return;
    const place = survey(x, z, REACH);
    if (!place || (woods && chance > roadsideShare(x, z, place, woods))) return;
    const species = speciesAt(x, z, seed);
    let size = sizeOf(seed);
    if (woods) {
      // The nearest trees to a low road are smaller, and those with no room at all are left out.
      size = Math.min(size, (place.nearest - track.width / 2 - CROWN_MARGIN) / (TREE_BOX[species].width / 2));
      if (size < SMALLEST) return;
    }
    const tree: TreePlacement = { species, x, y: footHeight(ground, x, z, size), z, size, seed };
    if (!ground.terrain || place.nearest - track.width / 2 < ROADSIDE) trees.push(tree);
    else spare.push({ tree, rank: wood + (isSeen(x, z) ? 1 : 0) });
  });
  if (!ground.terrain) return trees;

  eachSquare(HILLSIDE_REACH, (column, row) => {
    const { x, z, seed } = placeIn(column, row);
    const wood = planeNoise(x / WOOD_SCALE, z / WOOD_SCALE, 3);
    if (wood < HILLSIDE_WOOD_FROM) return;
    const share = Math.min(HILLSIDE_SHARE.middle, HILLSIDE_SHARE.edge + (wood - HILLSIDE_WOOD_FROM) * 4);
    const chance = hash(seed + 0.9);
    // The squares of lone trees are taken already, wherever those may stand.
    if (chance > share || chance <= LONE_TREES) return;
    const place = survey(x, z, HILLSIDE_REACH);
    // Nearer than this the woods above have had their say.
    if (!place || (woods ? place.behind < woods.depth : place.nearest < REACH) || !isSeen(x, z)) return;
    const size = sizeOf(seed);
    spare.push({ tree: { species: speciesAt(x, z, seed), x, y: footHeight(ground, x, z, size), z, size, seed }, rank: wood + 1 });
  });
  spare.sort((a, b) => b.rank - a.rank);
  return trees.concat(spare.slice(0, Math.max(0, MOST_TREES - trees.length)).map(({ tree }) => tree));
}
