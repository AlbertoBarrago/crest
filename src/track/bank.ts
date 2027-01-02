import type { Vec3 } from "../physics/math";
import { FLAT_GROUND, type Ground } from "./ground";
import type { Station, Track } from "./track";

/** Horizontal run of a shoulder per metre of drop: gentle enough to drive back up. */
const SHOULDER_RUN = 2.5;
/** Shoulders are at least this wide, even where the road sits at ground level. */
const MIN_SHOULDER_WIDTH = 1.5;

const mix = (from: number, to: number, share: number): number => from + (to - from) * share;

/** The edge of the road at a station. `side` is +1 for the left edge, -1 for the right. */
function roadEdge(track: Track, { position, left }: Station, side: 1 | -1): Vec3 {
  const out = side * (track.width / 2);
  return { x: position.x + left.x * out, y: position.y + left.y * out, z: position.z + left.z * out };
}

/**
 * Horizontal width of the shoulder beside `station`. `side` is +1 for the left edge, -1 for the
 * right. Scenery uses it to stay off the bank.
 */
export function shoulderWidth(track: Track, station: Station, side: 1 | -1, ground: Ground = FLAT_GROUND): number {
  const edge = roadEdge(track, station, side);
  return Math.max(MIN_SHOULDER_WIDTH, (edge.y - ground.heightAt(edge.x, edge.z)) * SHOULDER_RUN);
}

/** The shoulder beside a station: from the road's edge out to where it meets the ground. */
export function shoulderLine(track: Track, station: Station, side: 1 | -1, ground: Ground = FLAT_GROUND): { edge: Vec3; foot: Vec3 } {
  const edge = roadEdge(track, station, side);
  const width = shoulderWidth(track, station, side, ground);
  const [x, z] = [edge.x + station.left.x * side * width, edge.z + station.left.z * side * width];
  return { edge, foot: { x, y: ground.heightAt(x, z), z } };
}

/** The bank beside one place of the road, from its edge outwards. */
export interface Bank {
  edge: Vec3;
  /** Horizontal unit vector away from the road. */
  outward: { x: number; z: number };
  /** From the edge to the foot, metres. */
  width: number;
  /** Height of the surface `out` metres from the edge, on the bank or on the ground beyond it. */
  heightAt(out: number): number;
}

/**
 * The bank `share` of the way from station `index` to the next one, as the mesh draws it: straight
 * from one station's to the other's.
 */
export function bankBeside(track: Track, index: number, share: number, side: 1 | -1, ground: Ground = FLAT_GROUND): Bank {
  const from = track.stations[index];
  const to = track.stations[(index + 1) % track.stations.length];
  if (!from || !to) throw new Error("A track needs stations to have anything beside it");
  const [here, there] = [shoulderLine(track, from, side, ground), shoulderLine(track, to, side, ground)];
  const between = (a: Vec3, b: Vec3): Vec3 => ({ x: mix(a.x, b.x, share), y: mix(a.y, b.y, share), z: mix(a.z, b.z, share) });
  const [edge, foot] = [between(here.edge, there.edge), between(here.foot, there.foot)];
  const width = Math.hypot(foot.x - edge.x, foot.z - edge.z);
  return {
    edge,
    outward: { x: (foot.x - edge.x) / width, z: (foot.z - edge.z) / width },
    width,
    heightAt: (out) => foot.y + (edge.y - foot.y) * Math.max(0, 1 - out / width),
  };
}
