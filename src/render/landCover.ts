import { hash, planeNoise } from "../core/noise";
import type { TerrainGrid } from "../track/ground";
import type { Track } from "../track/track";

/** Metres from the edge of the road to where the land begins to look wooded, and to where it does altogether. */
const WOODED_FROM = 60;
const WOODED_FULL = 150;
/** The border between the two is ragged by this much either way, metres, in stretches this long. */
const RAGGED = 20;
const RAGGED_SCALE = 55;
/**
 * What the woods make of the colour of the grass: dark, and less yellow. Linear light, red, green
 * and blue. From as far as they are seen, woods are a colour: trees there would cost a lot.
 */
const WOODS = [0.27, 0.27, 0.42] as const;
/** From one vertex to the next, about the size of a crown, the woods are lighter and darker by this much. */
const MOTTLE = 0.3;
/** One station in so many is enough to tell how far the road is, and one vertex in so many each way. */
const SAMPLE_STRIDE = 4;
const COARSE = 4;

const smoothstep = (from: number, to: number, value: number): number => {
  const t = Math.min(1, Math.max(0, (value - from) / (to - from)));
  return t * t * (3 - 2 * t);
};

/** Colour of woods seen from afar, as a share of the grass. `seed` tells one crown from another. */
export function woodsTint(seed: number): [number, number, number] {
  const light = 1 - MOTTLE + 2 * MOTTLE * hash(seed);
  return [WOODS[0] * light, WOODS[1] * light, WOODS[2] * light];
}

/**
 * Colours of the land, three per vertex of its grid, by which those of the grass are multiplied:
 * nothing changes beside the road, where the grass is seen up close and meets that of the banks,
 * and the hills behind are wooded.
 */
export function colourLand(track: Track, { x0, z0, cell, columns, rows }: TerrainGrid): Float32Array {
  const samples = track.stations.filter((_, index) => index % SAMPLE_STRIDE === 0).map(({ position }) => position);
  const across = Math.ceil((columns - 1) / COARSE) + 1;
  const down = Math.ceil((rows - 1) / COARSE) + 1;
  const beside = new Float32Array(across * down);
  for (let row = 0; row < down; row++) {
    for (let column = 0; column < across; column++) {
      const [x, z] = [x0 + column * COARSE * cell, z0 + row * COARSE * cell];
      let nearest = Infinity;
      for (const sample of samples) nearest = Math.min(nearest, (sample.x - x) ** 2 + (sample.z - z) ** 2);
      beside[row * across + column] = Math.sqrt(nearest) - track.width / 2;
    }
  }
  /** Metres from the edge of the road to a vertex, from the nearest four places where it is known. */
  const distance = (column: number, row: number): number => {
    const [u, v] = [column / COARSE, row / COARSE];
    const [left, top] = [Math.min(across - 2, Math.floor(u)), Math.min(down - 2, Math.floor(v))];
    const at = (right: number, below: number): number => beside[(top + below) * across + left + right] ?? Infinity;
    const [s, t] = [u - left, v - top];
    return (at(0, 0) * (1 - s) + at(1, 0) * s) * (1 - t) + (at(0, 1) * (1 - s) + at(1, 1) * s) * t;
  };

  const colours = new Float32Array(columns * rows * 3);
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      const vertex = row * columns + column;
      const away = distance(column, row);
      // The noise is only worth working out near the border it makes ragged.
      const unsure = away > WOODED_FROM - RAGGED && away < WOODED_FULL + RAGGED;
      const ragged = unsure ? (planeNoise((column * cell) / RAGGED_SCALE, (row * cell) / RAGGED_SCALE, 31) - 0.5) * 2 * RAGGED : 0;
      const wooded = smoothstep(WOODED_FROM, WOODED_FULL, away + ragged);
      const tint = woodsTint(vertex);
      for (let channel = 0; channel < 3; channel++) colours[vertex * 3 + channel] = 1 + ((tint[channel] ?? 1) - 1) * wooded;
    }
  }
  return colours;
}
