/**
 * The land a track lies in. Whatever stands beside the road asks it for its height, and the physics
 * and the picture are built from the same one.
 */
export interface Ground {
  /** Height of the land as if there were no road, metres. Near the road the bank is what one stands on: see `bank.ts`. */
  heightAt(x: number, z: number): number;
  /** The land of a track with hills. Without it the ground is a plain at height 0. */
  terrain: Terrain | null;
}

/** Heights on a square grid of vertices, row by row: a row runs along +X, and rows follow each other along +Z. */
export interface TerrainGrid {
  /** Where the first vertex is. */
  x0: number;
  z0: number;
  /** Distance between two vertices, metres. */
  cell: number;
  /** Vertices, not cells. */
  columns: number;
  rows: number;
  heights: Float32Array;
}

export interface Terrain {
  /**
   * The land as it is solid, and as it must be drawn: sunk under the road and its banks, which
   * cover it. Each cell is two triangles, split from its (-x, +z) corner to its (+x, -z) one.
   */
  grid: TerrainGrid;
  /** Height of the land at the border of the grid and beyond it, metres. */
  rim: number;
  /** Height of the grid's own triangles, `rim` outside it: under the road and its banks, the sunken land. */
  solidAt(x: number, z: number): number;
  /** Height of what one stands on: the road, its banks, or the land. */
  surfaceAt(x: number, z: number): number;
}

/** A plain at height 0: what every track without hills lies on. */
export const FLAT_GROUND: Ground = { heightAt: () => 0, terrain: null };
