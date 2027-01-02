import * as THREE from "three";
import type { Ground, Terrain } from "../track/ground";
import { trackCircle, type Track } from "../track/track";
import { buildBackdrop, type Ridge } from "./backdrop";
import { colourLand, woodsTint } from "./landCover";
import { createGrassMaterial } from "./surfaces";

/** Cells along the side of a chunk of land: each is drawn only when the camera, or the light, can see it. */
const CHUNK = 32;
/** The level land beyond the grid goes on this far, metres: the backdrop stands on it. */
const FRAME = 1500;
/** Distance over which the slope of the land is read, metres. */
const SLOPE_REACH = 4;
/** A bank this much above or below the land, metres, has nothing of its slope. */
const ON_LAND = 0.4;

type HeightAt = Ground["heightAt"];

/** Upward direction of the land as it is without the road, so that the sinking under it does not show in the light. */
const landNormal = (heightAt: HeightAt, x: number, z: number, into: THREE.Vector3): THREE.Vector3 =>
  into
    .set(
      heightAt(x - SLOPE_REACH, z) - heightAt(x + SLOPE_REACH, z),
      2 * SLOPE_REACH,
      heightAt(x, z - SLOPE_REACH) - heightAt(x, z + SLOPE_REACH),
    )
    .normalize();

/** Lights the banks like the land where they lie on it, or nearly: otherwise a line would show where the two meet. */
export function lightBanksAsLand(banks: THREE.BufferGeometry, heightAt: HeightAt): void {
  const [position, normal] = [banks.getAttribute("position"), banks.getAttribute("normal")];
  const [own, land] = [new THREE.Vector3(), new THREE.Vector3()];
  for (let index = 0; index < position.count; index++) {
    const [x, z] = [position.getX(index), position.getZ(index)];
    const share = 1 - Math.abs(position.getY(index) - heightAt(x, z)) / ON_LAND;
    if (share <= 0) continue;
    own.fromBufferAttribute(normal, index).lerp(landNormal(heightAt, x, z, land), Math.min(1, share * 1.5)).normalize();
    normal.setXYZ(index, own.x, own.y, own.z);
  }
}

/** One chunk of the grid, with the very triangles that are solid. */
function createChunk(heightAt: HeightAt, { grid }: Terrain, landColours: Float32Array, fromColumn: number, fromRow: number): THREE.BufferGeometry {
  const { x0, z0, cell, columns, rows, heights } = grid;
  const across = Math.min(CHUNK, columns - 1 - fromColumn);
  const down = Math.min(CHUNK, rows - 1 - fromRow);
  const positions = new Float32Array((across + 1) * (down + 1) * 3);
  const normals = new Float32Array(positions.length);
  const colours = new Float32Array(positions.length);
  const indices = new Uint16Array(across * down * 6);
  const up = new THREE.Vector3();
  let cursor = 0;
  for (let row = 0; row <= down; row++) {
    for (let column = 0; column <= across; column++) {
      const vertex = row * (across + 1) + column;
      const onGrid = (fromRow + row) * columns + fromColumn + column;
      const [x, z] = [x0 + (fromColumn + column) * cell, z0 + (fromRow + row) * cell];
      positions.set([x, heights[onGrid] ?? 0, z], vertex * 3);
      landNormal(heightAt, x, z, up).toArray(normals, vertex * 3);
      colours.set(landColours.subarray(onGrid * 3, onGrid * 3 + 3), vertex * 3);
      if (row === down || column === across) continue;
      const [right, back] = [vertex + 1, vertex + across + 1];
      indices.set([vertex, back, right, right, back, back + 1], cursor);
      cursor += 6;
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute("normal", new THREE.BufferAttribute(normals, 3));
  geometry.setAttribute("color", new THREE.BufferAttribute(colours, 3));
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  return geometry;
}

/** The land of the grid, chunk by chunk. */
export function buildChunks(track: Track, heightAt: HeightAt, terrain: Terrain): THREE.BufferGeometry[] {
  const { columns, rows } = terrain.grid;
  const colours = colourLand(track, terrain.grid);
  const chunks: THREE.BufferGeometry[] = [];
  for (let row = 0; row < rows - 1; row += CHUNK) {
    for (let column = 0; column < columns - 1; column += CHUNK) chunks.push(createChunk(heightAt, terrain, colours, column, row));
  }
  return chunks;
}

/** The level land around the grid: four rectangles, wooded. */
function createFrame({ grid, rim }: Terrain): THREE.BufferGeometry[] {
  const [x0, z0] = [grid.x0, grid.z0];
  const [x1, z1] = [x0 + (grid.columns - 1) * grid.cell, z0 + (grid.rows - 1) * grid.cell];
  const sides = [
    [x0 - FRAME, x0, z0 - FRAME, z1 + FRAME],
    [x1, x1 + FRAME, z0 - FRAME, z1 + FRAME],
    [x0, x1, z0 - FRAME, z0],
    [x0, x1, z1, z1 + FRAME],
  ] as const;
  return sides.map(([fromX, toX, fromZ, toZ]) => {
    const side = new THREE.PlaneGeometry(toX - fromX, toZ - fromZ).rotateX(-Math.PI / 2).translate((fromX + toX) / 2, rim, (fromZ + toZ) / 2);
    const colours = Array.from({ length: side.getAttribute("position").count }, (_, corner) => woodsTint(corner)).flat();
    return side.setAttribute("color", new THREE.Float32BufferAttribute(colours, 3));
  });
}

function createRidge({ positions, colours, indices }: Ridge, material: THREE.Material): THREE.Mesh {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute("color", new THREE.BufferAttribute(colours, 3));
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  return new THREE.Mesh(geometry, material);
}

/** The land of a track with hills, out to the ridges that close the view. `haze` is the colour of the fog. */
export function createLandView(track: Track, heightAt: HeightAt, terrain: Terrain, haze: THREE.Color): THREE.Group {
  const view = new THREE.Group();
  const grass = createGrassMaterial();
  grass.vertexColors = true;
  // An open surface, like the banks: both of its faces go into the shadow map.
  grass.shadowSide = THREE.DoubleSide;

  for (const geometry of buildChunks(track, heightAt, terrain)) {
    const chunk = new THREE.Mesh(geometry, grass);
    chunk.receiveShadow = true;
    // A hill shades the road behind it. The chunks out of reach of the light's own camera are left out of its map.
    chunk.castShadow = true;
    view.add(chunk);
  }
  // Level and far away: no shadow falls on it or from it.
  for (const side of createFrame(terrain)) view.add(new THREE.Mesh(side, grass));

  const summit = Math.max(...track.stations.map(({ position }) => position.y));
  // The light and the haze are in the colours already: the fog would paint them flat, so far away.
  const painted = new THREE.MeshBasicMaterial({ vertexColors: true, fog: false });
  for (const ridge of buildBackdrop({ ...trackCircle(track), rim: terrain.rim, summit }, [haze.r, haze.g, haze.b])) {
    view.add(createRidge(ridge, painted));
  }
  return view;
}
