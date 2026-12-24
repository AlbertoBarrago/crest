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
}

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

  /** One shoulder: from a road edge outwards and down to the ground. `side` is +1 left, -1 right. */
  const shoulder = (side: 1 | -1): MeshData =>
    buildStrip(track, (index) => {
      const here = station(index);
      const { position, left } = here;
      const edge = offset(position, left, side * halfWidth);
      const outward = { x: left.x * side, y: 0, z: left.z * side };
      const foot = { ...offset(edge, outward, shoulderWidth(track, here, side)), y: GROUND_HEIGHT };
      // Left to right across the strip: the left shoulder runs foot to edge, the right one edge to foot.
      return side === 1 ? [foot, edge] : [edge, foot];
    });

  return { road, shoulders: mergeMeshes(shoulder(1), shoulder(-1)) };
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
