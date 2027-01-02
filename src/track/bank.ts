import type { Vec3 } from "../physics/math";
import type { Ground, Terrain } from "./ground";
import type { Station, Track } from "./track";

/** Horizontal run of a shoulder per metre of drop: gentle enough to drive back up. */
const SHOULDER_RUN = 2.5;
/** Shoulders are at least this wide, even where the road sits at ground level. */
const MIN_SHOULDER_WIDTH = 1.5;

/**
 * On a track with hills the bank goes from the road to the land in this many metres, up or down,
 * and then lies on the land for a while: the grid of the land comes up from under it there, out of
 * the way of whoever runs wide.
 */
const BLEND = 10;
/** Metres from the edge of the road to where such a bank stops lying on the land and dips under it. */
export const LAID_TO = 16.5;
/** And to where it ends, buried. */
export const BANK_END = 18.5;
/** Where a bank with hills around has its vertices, metres from the edge of the road. */
const COLUMNS = [0, 2.5, 5, 7.5, BLEND, 13.25, LAID_TO, BANK_END] as const;
/** How much higher than the land it lies, metres, so that it is the bank that one drives on and sees. */
const OVER_LAND = 0.04;
/** How deep it ends: deeper than the land is sunk there, or its end would stand in the air. */
const UNDER_LAND = 0.25;

const mix = (from: number, to: number, share: number): number => from + (to - from) * share;
const between = (a: Vec3, b: Vec3, share: number): Vec3 => ({ x: mix(a.x, b.x, share), y: mix(a.y, b.y, share), z: mix(a.z, b.z, share) });

/** The edge of the road at a station. `side` is +1 for the left edge, -1 for the right. */
function roadEdge(track: Track, { position, left }: Station, side: 1 | -1): Vec3 {
  const out = side * (track.width / 2);
  return { x: position.x + left.x * out, y: position.y + left.y * out, z: position.z + left.z * out };
}

/** Point of a bank with hills around, in the column `metres` from the edge of the road. */
function columnPoint(track: Track, station: Station, side: 1 | -1, metres: number, ground: Ground): Vec3 {
  const edge = roadEdge(track, station, side);
  const out = (side * metres) / Math.hypot(station.left.x, station.left.z);
  const [x, z] = [edge.x + station.left.x * out, edge.z + station.left.z * out];
  const land = ground.heightAt(x, z);
  if (metres > LAID_TO) return { x, y: land - UNDER_LAND, z };
  const share = Math.min(1, metres / BLEND);
  return { x, y: mix(edge.y, land + OVER_LAND, share * share * (3 - 2 * share)), z };
}

/**
 * How wide the strip beside the road is that scenery stays off, metres: the whole bank on flat
 * ground. With hills the bank is as good as land, and only its first stretch is kept clear.
 */
export function shoulderWidth(track: Track, station: Station, side: 1 | -1, ground: Ground): number {
  if (ground.terrain) return COLUMNS[1];
  const edge = roadEdge(track, station, side);
  return Math.max(MIN_SHOULDER_WIDTH, (edge.y - ground.heightAt(edge.x, edge.z)) * SHOULDER_RUN);
}

/** That strip at a station, straight from the edge of the road to its foot. */
export function shoulderLine(track: Track, station: Station, side: 1 | -1, ground: Ground): { edge: Vec3; foot: Vec3 } {
  const edge = roadEdge(track, station, side);
  const width = shoulderWidth(track, station, side, ground);
  if (ground.terrain) return { edge, foot: columnPoint(track, station, side, width, ground) };
  const [x, z] = [edge.x + station.left.x * side * width, edge.z + station.left.z * side * width];
  return { edge, foot: { x, y: ground.heightAt(x, z), z } };
}

/** The whole bank at a station, as the mesh has it: points from the edge of the road outwards. */
export function bankLine(track: Track, station: Station, side: 1 | -1, ground: Ground): Vec3[] {
  if (ground.terrain) return COLUMNS.map((metres) => columnPoint(track, station, side, metres, ground));
  const { edge, foot } = shoulderLine(track, station, side, ground);
  return [edge, foot];
}

/** The bank beside one place of the road, from its edge outwards. */
export interface Bank {
  edge: Vec3;
  /** Horizontal unit vector away from the road. */
  outward: { x: number; z: number };
  /** From the edge to where the bank has reached the land, metres. */
  width: number;
  /** Height of the surface `out` metres from the edge, on the bank or on the land beyond it. */
  heightAt(out: number): number;
}

/**
 * The bank `share` of the way from station `index` to the next one, as the mesh draws it: straight
 * from one station's to the other's.
 */
export function bankBeside(track: Track, index: number, share: number, side: 1 | -1, ground: Ground): Bank {
  const from = track.stations[index];
  const to = track.stations[(index + 1) % track.stations.length];
  if (!from || !to) throw new Error("A track needs stations to have anything beside it");
  if (ground.terrain) return hillBank(track, from, to, share, side, ground, ground.terrain);

  const [here, there] = [shoulderLine(track, from, side, ground), shoulderLine(track, to, side, ground)];
  const [edge, foot] = [between(here.edge, there.edge, share), between(here.foot, there.foot, share)];
  const width = Math.hypot(foot.x - edge.x, foot.z - edge.z);
  return {
    edge,
    outward: { x: (foot.x - edge.x) / width, z: (foot.z - edge.z) / width },
    width,
    heightAt: (out) => foot.y + (edge.y - foot.y) * Math.max(0, 1 - out / width),
  };
}

function hillBank(track: Track, from: Station, to: Station, share: number, side: 1 | -1, ground: Ground, terrain: Terrain): Bank {
  const edge = between(roadEdge(track, from, side), roadEdge(track, to, side), share);
  const across = { x: mix(from.left.x, to.left.x, share) * side, z: mix(from.left.z, to.left.z, share) * side };
  const length = Math.hypot(across.x, across.z);
  const outward = { x: across.x / length, z: across.z / length };
  /** Only the columns asked for are worked out: most callers want one height. */
  const column = (metres: number): number =>
    mix(columnPoint(track, from, side, metres, ground).y, columnPoint(track, to, side, metres, ground).y, share);
  return {
    edge,
    outward,
    width: BLEND,
    heightAt: (out) => {
      const land = (): number => terrain.solidAt(edge.x + outward.x * out, edge.z + outward.z * out);
      if (out >= BANK_END) return land();
      const next = Math.max(1, COLUMNS.findIndex((metres) => metres > out));
      const [inner, outer] = [COLUMNS[next - 1] ?? 0, COLUMNS[next] ?? BANK_END];
      const bank = mix(column(inner), column(outer), (out - inner) / (outer - inner));
      // Where the bank lies on the land, a crease of the land can come up through it.
      return out > BLEND ? Math.max(bank, land()) : bank;
    },
  };
}
