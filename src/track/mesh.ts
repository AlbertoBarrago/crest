import type { Vec3 } from "../physics/math";
import type { Station, Track } from "./track";

/** Indexed triangle mesh in plain arrays, usable by both the physics engine and the renderer. */
export interface MeshData {
  positions: Float32Array;
  indices: Uint32Array;
  /** Two texture coordinates per vertex: across the strip, then metres along the track. */
  uvs: Float32Array;
}

export interface TrackMesh {
  /** The driving surface. */
  road: MeshData;
  /** Banks falling from both road edges to the ground, so a car that runs wide can rejoin. */
  shoulders: MeshData;
  /**
   * Striped bands along both road edges, lying on the outer part of the road. Flat on the
   * straights and raised into a ramp through the corners, where a car can lean on them; a raised
   * kerb slopes down onto the shoulder on its outer side.
   */
  kerbs: MeshData;
}

/** Width of a kerb, metres, measured inward from the road edge. */
export const KERB_WIDTH = 1.2;
/** Height of a kerb's outer edge above the road in a tight corner, metres. */
const KERB_HEIGHT = 0.14;
/**
 * Horizontal run of a full-height kerb's outer face, metres, from its top out to the shoulder.
 * Lower kerbs have a proportionally shorter one. A vertical face here is a step the wheels meet
 * in a single tick when the car comes back from the grass, and it throws the car on its side.
 */
const KERB_OUTER_RUN = 0.8;
/** Height of a flat kerb above the road: just enough for it to be drawn over the tarmac. */
const KERB_PAINT_HEIGHT = 0.01;
/** Corner radius, metres, where kerbs start to rise, and the one where they reach full height. */
const KERB_RISE_FROM_RADIUS = 220;
const KERB_FULL_AT_RADIUS = 90;
/** Stations each side over which the turn is measured: long enough to ramp a kerb in and out gently. */
const KERB_WINDOW = 8;

/** Height of the ground the shoulders fall to. */
const GROUND_HEIGHT = 0;
/** Horizontal run of a shoulder per metre of drop: gentle enough to drive back up. */
const SHOULDER_RUN = 2.5;
/** Shoulders are at least this wide, even where the road sits at ground level. */
const MIN_SHOULDER_WIDTH = 1.5;

/**
 * Horizontal width of the shoulder beside `station`. `side` is +1 for the left edge, -1 for the
 * right. Scenery uses it to stay off the bank.
 */
export function shoulderWidth(track: Track, station: Station, side: 1 | -1): number {
  const edgeHeight = station.position.y + station.left.y * side * (track.width / 2);
  return Math.max(MIN_SHOULDER_WIDTH, (edgeHeight - GROUND_HEIGHT) * SHOULDER_RUN);
}

/** Height of the kerbs' outer edge above the road at station `index`: none on a straight, full in a tight corner. */
export function kerbRise(track: Track, index: number): number {
  const count = track.stations.length;
  const before = track.stations[(index - KERB_WINDOW + count) % count];
  const after = track.stations[(index + KERB_WINDOW) % count];
  if (!before || !after) return 0;

  const turn = Math.atan2(after.forward.x, after.forward.z) - Math.atan2(before.forward.x, before.forward.z);
  const curvature = Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn))) / (2 * KERB_WINDOW * track.spacing);
  const from = 1 / KERB_RISE_FROM_RADIUS;
  const full = 1 / KERB_FULL_AT_RADIUS;
  const amount = Math.min(1, Math.max(0, (curvature - from) / (full - from)));
  return KERB_HEIGHT * amount * amount * (3 - 2 * amount);
}

const offset = (origin: Vec3, direction: Vec3, amount: number): Vec3 => ({
  x: origin.x + direction.x * amount,
  y: origin.y + direction.y * amount,
  z: origin.z + direction.z * amount,
});

/**
 * Builds a closed strip from one row of vertices per station.
 * `row` returns the cross-section, left to right. Triangles wind counter-clockwise seen from
 * above, so their normals point up.
 *
 * The loop is closed with a copy of the first row instead of by indexing back to it: the copy
 * carries the full lap length as its distance, where the first row carries zero. Sharing the
 * vertices would make the texture run a whole lap backwards across the last two metres.
 */
function buildStrip(track: Track, row: (stationIndex: number) => Vec3[]): MeshData {
  const stationCount = track.stations.length;
  const rows = [...track.stations.map((_, index) => row(index)), row(0)];
  const columns = rows[0]?.length ?? 0;

  const positions = new Float32Array(rows.length * columns * 3);
  const uvs = new Float32Array(rows.length * columns * 2);
  rows.forEach((vertices, rowIndex) => {
    const distance = rowIndex === stationCount ? track.length : (track.stations[rowIndex]?.distance ?? 0);
    vertices.forEach((vertex, column) => {
      const vertexIndex = rowIndex * columns + column;
      positions.set([vertex.x, vertex.y, vertex.z], vertexIndex * 3);
      uvs.set([column / (columns - 1), distance], vertexIndex * 2);
    });
  });

  const indices = new Uint32Array(stationCount * (columns - 1) * 6);
  let cursor = 0;
  for (let stationIndex = 0; stationIndex < stationCount; stationIndex++) {
    const here = stationIndex * columns;
    const next = (stationIndex + 1) * columns;
    for (let column = 0; column < columns - 1; column++) {
      const [a, b, c, d] = [here + column, here + column + 1, next + column, next + column + 1];
      indices.set([a, b, c, b, d, c], cursor);
      cursor += 6;
    }
  }
  return { positions, indices, uvs };
}

/** Builds the road surface and its shoulders from the track's stations. */
export function buildTrackMesh(track: Track): TrackMesh {
  const halfWidth = track.width / 2;
  const station = (index: number) => {
    const found = track.stations[index];
    if (!found) throw new Error(`Track has no station ${index}`);
    return found;
  };

  const road = buildStrip(track, (index) => {
    const { position, left } = station(index);
    return [offset(position, left, halfWidth), position, offset(position, left, -halfWidth)];
  });

  /** Where the shoulder beside a station meets the ground. */
  const shoulderFoot = (here: Station, side: 1 | -1): Vec3 => {
    const edge = offset(here.position, here.left, side * halfWidth);
    const outward = { x: here.left.x * side, y: 0, z: here.left.z * side };
    return { ...offset(edge, outward, shoulderWidth(track, here, side)), y: GROUND_HEIGHT };
  };

  /** One shoulder: from a road edge outwards and down to the ground. `side` is +1 left, -1 right. */
  const shoulder = (side: 1 | -1): MeshData =>
    buildStrip(track, (index) => {
      const here = station(index);
      const edge = offset(here.position, here.left, side * halfWidth);
      const foot = shoulderFoot(here, side);
      // Left to right across the strip: the left shoulder runs foot to edge, the right one edge to foot.
      return side === 1 ? [foot, edge] : [edge, foot];
    });

  const kerb = (side: 1 | -1): MeshData =>
    buildStrip(track, (index) => {
      const here = station(index);
      const { position, left, up } = here;
      const edge = offset(position, left, side * halfWidth);
      const rise = kerbRise(track, index);
      const foot = shoulderFoot(here, side);
      const outerShare = (KERB_OUTER_RUN * (rise / KERB_HEIGHT)) / shoulderWidth(track, here, side);
      const outer = {
        x: edge.x + (foot.x - edge.x) * outerShare,
        y: edge.y + (foot.y - edge.y) * outerShare,
        z: edge.z + (foot.z - edge.z) * outerShare,
      };
      const inner = offset(offset(position, left, side * (halfWidth - KERB_WIDTH)), up, KERB_PAINT_HEIGHT);
      const top = offset(edge, up, KERB_PAINT_HEIGHT + rise);
      // A ramp from the road up to the top, above the road edge, and another down to the shoulder.
      return side === 1 ? [outer, top, inner] : [inner, top, outer];
    });

  return {
    road,
    shoulders: mergeMeshes(shoulder(1), shoulder(-1)),
    kerbs: mergeMeshes(kerb(1), kerb(-1)),
  };
}

/** Joins two meshes into one, keeping every vertex. */
export function mergeMeshes(a: MeshData, b: MeshData): MeshData {
  const positions = new Float32Array(a.positions.length + b.positions.length);
  positions.set(a.positions);
  positions.set(b.positions, a.positions.length);

  const uvs = new Float32Array(a.uvs.length + b.uvs.length);
  uvs.set(a.uvs);
  uvs.set(b.uvs, a.uvs.length);

  const vertexOffset = a.positions.length / 3;
  const indices = new Uint32Array(a.indices.length + b.indices.length);
  indices.set(a.indices);
  indices.set(
    b.indices.map((index) => index + vertexOffset),
    a.indices.length,
  );
  return { positions, indices, uvs };
}
