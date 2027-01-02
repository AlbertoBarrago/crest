import { planeNoise } from "../core/noise";
import { BANK_END, LAID_TO, bankBeside } from "./bank";
import type { Ground, Terrain, TerrainGrid } from "./ground";
import type { Relief, Track } from "./track";

const CELL = 4;
/** The natural land has nothing small in it: it is worked out on every other vertex, and the rest follow. */
const COARSE = CELL * 2;
/** The grid goes on this far past the track, metres, and comes to the height of the rim over the last of it. */
const MARGIN = 400;
const RIM_FADE = 160;

/** One station in so many gives the land its height. */
const SAMPLE_STRIDE = 8;
/** Softens the land near the road, metres: bumps of the road shorter than this become cuttings and embankments. */
const BLEND_SOFTNESS = 32;
/** From the edge of the road to where hills begin, and to where they have their full height, metres. */
const HILLS_FROM = 12;
const HILLS_FULL = 130;
/** The same for the unevenness of the land. */
const ROUGH_FULL = 50;
/** Its waves: how long they are and how high, from bottom to top, metres. */
const ROUGHNESS = [
  { size: 95, height: 13, seed: 21 },
  { size: 37, height: 3.5, seed: 22 },
] as const;

/** How far the land beside the road may be above or below it, metres, and how much more per metre past the bank. */
const CORRIDOR = 3.4;
const CORRIDOR_GROWTH = 0.5;
/** From the centre line to where the road has nothing more to say about the land, metres past its edge. */
const ROAD_REACH = 60;
/** Steepest the land goes along either axis of the grid, metres per metre. */
export const MAX_SLOPE = 0.55;
/** How far under the road and its banks the grid is, metres. */
const SINK = 1;
/** Vertices nearer than this to the edge of the road are sunk: no triangle with one of them gets past the bank. */
const SUNK_TO = LAID_TO - CELL * Math.SQRT2;
/**
 * From there to where the bank stops lying on the land it is sunk by this much, metres. The bank
 * is straight between its vertices and the land creases between: it would come up through the bank.
 */
const SINK_UNDER_BANK = 0.2;

const smoothstep = (from: number, to: number, value: number): number => {
  const t = Math.min(1, Math.max(0, (value - from) / (to - from)));
  return t * t * (3 - 2 * t);
};

/** Reading a typed array inside its bounds never gives undefined, which the compiler cannot know. */
const read = (values: Float32Array | Float64Array | Int32Array, index: number): number => values[index] as number;

type Layout = Omit<TerrainGrid, "heights">;

/** A grid around the track, with an even number of cells each way. */
function layOut({ stations }: Track): Layout {
  const range = (values: number[]): { start: number; vertices: number } => {
    const start = Math.floor((Math.min(...values) - MARGIN) / COARSE) * COARSE;
    return { start, vertices: Math.ceil((Math.max(...values) + MARGIN - start) / COARSE) * 2 + 1 };
  };
  const [x, z] = [range(stations.map(({ position }) => position.x)), range(stations.map(({ position }) => position.z))];
  return { x0: x.start, z0: z.start, cell: CELL, columns: x.vertices, rows: z.vertices };
}

/**
 * The land as if the road were not there, except that it goes up and down with it: near a stretch
 * it has the height of that stretch, and between two it goes from one to the other. Hills and
 * unevenness are added away from the road.
 */
function naturalLand(track: Track, relief: Relief, { x0, z0, columns, rows }: Layout): Float32Array {
  const half = track.width / 2;
  const samples = track.stations.filter((_, index) => index % SAMPLE_STRIDE === 0);
  const sampleX = Float64Array.from(samples, ({ position }) => position.x);
  const sampleY = Float64Array.from(samples, ({ position }) => position.y);
  const sampleZ = Float64Array.from(samples, ({ position }) => position.z);
  const count = samples.length;
  const soft = BLEND_SOFTNESS ** 2;

  const heights = new Float32Array(columns * rows);
  for (let row = 0; row < rows; row += 2) {
    const z = z0 + row * CELL;
    for (let column = 0; column < columns; column += 2) {
      const x = x0 + column * CELL;
      let sum = 0;
      let weights = 0;
      let nearest = Infinity;
      for (let sample = 0; sample < count; sample++) {
        const dx = x - read(sampleX, sample);
        const dz = z - read(sampleZ, sample);
        const squared = dx * dx + dz * dz;
        if (squared < nearest) nearest = squared;
        const closeness = 1 / (squared + soft);
        const weight = closeness * closeness;
        sum += weight * read(sampleY, sample);
        weights += weight;
      }
      let height = sum / weights;
      const beside = Math.sqrt(nearest) - half;
      const hilly = smoothstep(HILLS_FROM, HILLS_FULL, beside);
      if (hilly > 0) {
        for (const hill of relief.hills) {
          const squared = ((x - hill.x) ** 2 + (z - hill.z) ** 2) / hill.radius ** 2;
          height += hilly * hill.height * Math.exp(-squared);
        }
        const rough = smoothstep(HILLS_FROM, ROUGH_FULL, beside);
        for (const wave of ROUGHNESS) height += rough * wave.height * (planeNoise(x / wave.size, z / wave.size, wave.seed) - 0.5);
      }
      heights[row * columns + column] = height;
    }
  }
  fillBetween(heights, columns, rows);
  return heights;
}

/** Gives a height to the vertices between those of every other row and column, on a smooth curve through them. */
function fillBetween(heights: Float32Array, columns: number, rows: number): void {
  /** The one at `index`, from two each side of it, `step` apart. At the border, where one is missing, from the nearest two. */
  const fill = (index: number, step: number, place: number, last: number): void => {
    const near = read(heights, index - step) + read(heights, index + step);
    const inside = place >= 3 && place <= last - 3;
    heights[index] = inside ? (9 * near - read(heights, index - 3 * step) - read(heights, index + 3 * step)) / 16 : near / 2;
  };
  for (let row = 0; row < rows; row += 2) {
    for (let column = 1; column < columns; column += 2) fill(row * columns + column, 1, column, columns - 1);
  }
  for (let row = 1; row < rows; row += 2) {
    for (let column = 0; column < columns; column++) fill(row * columns + column, columns, row, rows - 1);
  }
}

/** The station nearest to every vertex within reach of the road, and how far it is. */
interface Nearest {
  /** -1 where the road is out of reach. */
  station: Int32Array;
  /** From the centre line, metres. */
  distance: Float32Array;
}

function nearestStations(track: Track, { x0, z0, columns, rows }: Layout): Nearest {
  const station = new Int32Array(columns * rows).fill(-1);
  const distance = new Float32Array(columns * rows).fill(Infinity);
  const reach = track.width / 2 + ROAD_REACH;
  // The grid goes on for much longer than this past every station: no need to look for its border.
  track.stations.forEach(({ position }, index) => {
    const [fromColumn, toColumn] = [Math.ceil((position.x - reach - x0) / CELL), Math.floor((position.x + reach - x0) / CELL)];
    const [fromRow, toRow] = [Math.ceil((position.z - reach - z0) / CELL), Math.floor((position.z + reach - z0) / CELL)];
    for (let row = fromRow; row <= toRow; row++) {
      const dz = z0 + row * CELL - position.z;
      for (let column = fromColumn; column <= toColumn; column++) {
        const dx = x0 + column * CELL - position.x;
        const away = Math.sqrt(dx * dx + dz * dz);
        const vertex = row * columns + column;
        if (away >= read(distance, vertex)) continue;
        distance[vertex] = away;
        station[vertex] = index;
      }
    }
  });
  return { station, distance };
}

/** Lowers and raises the land until no two neighbours differ by more than the limit, halfway between the two ways of doing it. */
function limitSlope(heights: Float32Array, columns: number, rows: number): Float32Array {
  const straight = MAX_SLOPE * CELL;
  const diagonal = straight * Math.SQRT2;
  /** With +1, the highest land under this one that is not too steep. With -1, the lowest above it, upside down. */
  const sweep = (sign: 1 | -1): Float32Array => {
    const out = heights.map((height) => height * sign);
    // Forwards and then backwards: each vertex against the neighbours already dealt with.
    for (const way of [1, -1]) {
      for (let down = 0; down < rows; down++) {
        const row = way === 1 ? down : rows - 1 - down;
        for (let across = 0; across < columns; across++) {
          const index = row * columns + (way === 1 ? across : columns - 1 - across);
          const behind = index - way * columns;
          let height = read(out, index);
          if (across > 0) height = Math.min(height, read(out, index - way) + straight);
          if (down > 0) {
            height = Math.min(height, read(out, behind) + straight);
            if (across > 0) height = Math.min(height, read(out, behind - way) + diagonal);
            if (across < columns - 1) height = Math.min(height, read(out, behind + way) + diagonal);
          }
          out[index] = height;
        }
      }
    }
    return out;
  };
  const [under, over] = [sweep(1), sweep(-1)];
  return under.map((height, index) => (height - read(over, index)) / 2);
}

/** Height of the very triangles of a grid, `rim` outside it: see `Terrain.grid` for how its cells are split. */
function heightOn({ x0, z0, cell, columns, rows, heights }: TerrainGrid, rim: number): Ground["heightAt"] {
  return (x, z) => {
    const [u, v] = [(x - x0) / cell, (z - z0) / cell];
    const [column, row] = [Math.floor(u), Math.floor(v)];
    if (!(column >= 0 && row >= 0 && column < columns - 1 && row < rows - 1)) return rim;
    const [s, t] = [u - column, v - row];
    const at = row * columns + column;
    const [right, back] = [read(heights, at + 1), read(heights, at + columns)];
    if (s + t <= 1) {
      const corner = read(heights, at);
      return corner + (right - corner) * s + (back - corner) * t;
    }
    const corner = read(heights, at + columns + 1);
    return corner + (back - corner) * (1 - s) + (right - corner) * (1 - t);
  };
}

/** Height of the road, of its banks or of the land beyond them. */
function surfaceOn(track: Track, ground: Ground, solidAt: Terrain["solidAt"], { x0, z0, columns, rows }: Layout, near: Nearest): Terrain["surfaceAt"] {
  const { stations } = track;
  const count = stations.length;
  const half = track.width / 2;
  /**
   * Metres from the line across the road at a station to a place, forwards. That line is along
   * `left`, which on the map is not square to `forward` where the road is banked and climbs.
   */
  const past = (index: number, x: number, z: number): number => {
    const station = stations[index];
    return station ? (z - station.position.z) * station.left.x - (x - station.position.x) * station.left.z : 0;
  };
  return (x, z) => {
    const [column, row] = [Math.round((x - x0) / CELL), Math.round((z - z0) / CELL)];
    if (!(column >= 0 && row >= 0 && column < columns && row < rows)) return ground.heightAt(x, z);
    const around = read(near.station, row * columns + column);
    if (around < 0) return ground.heightAt(x, z);

    // The nearest to the vertex is a few stations away at most from the nearest to the place.
    let nearest = around;
    let closest = Infinity;
    for (let step = -4; step <= 4; step++) {
      const index = (around + step + count) % count;
      const station = stations[index];
      const away = station ? Math.hypot(station.position.x - x, station.position.z - z) : Infinity;
      if (away >= closest) continue;
      closest = away;
      nearest = index;
    }
    if (closest - half >= BANK_END) return solidAt(x, z);

    const from = past(nearest, x, z) >= 0 ? nearest : (nearest - 1 + count) % count;
    const to = (from + 1) % count;
    const [behind, ahead] = [Math.max(0, past(from, x, z)), Math.max(0, -past(to, x, z))];
    const share = behind + ahead > 0 ? behind / (behind + ahead) : 0;
    const [here, there] = [stations[from], stations[to]];
    if (!here || !there) return ground.heightAt(x, z);
    const centre = {
      x: here.position.x + (there.position.x - here.position.x) * share,
      y: here.position.y + (there.position.y - here.position.y) * share,
      z: here.position.z + (there.position.z - here.position.z) * share,
    };
    const side = (x - centre.x) * here.left.x + (z - centre.z) * here.left.z >= 0 ? 1 : -1;
    const { edge, outward, heightAt } = bankBeside(track, from, share, side, ground);
    const out = (x - edge.x) * outward.x + (z - edge.z) * outward.z;
    if (out >= 0) return heightAt(out);
    return edge.y + (centre.y - edge.y) * Math.min(1, -out / Math.hypot(edge.x - centre.x, edge.z - centre.z));
  };
}

/**
 * Builds the land around a track from the heights of the road itself, so that the two belong
 * together, and sinks it under the road and its banks. All of it is a function of the track.
 */
export function buildTerrain(track: Track, relief: Relief): Ground {
  const layout = layOut(track);
  const { columns, rows } = layout;
  const half = track.width / 2;
  const heights = naturalLand(track, relief, layout);
  const near = nearestStations(track, layout);

  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      const vertex = row * columns + column;
      const station = track.stations[read(near.station, vertex)];
      if (station) {
        const room = CORRIDOR + Math.max(0, read(near.distance, vertex) - half - LAID_TO) * CORRIDOR_GROWTH;
        heights[vertex] = station.position.y + room * Math.tanh((read(heights, vertex) - station.position.y) / room);
      }
      const border = Math.min(column, row, columns - 1 - column, rows - 1 - row) * CELL;
      if (border < RIM_FADE) heights[vertex] = relief.rim + (read(heights, vertex) - relief.rim) * smoothstep(0, RIM_FADE, border);
    }
  }

  const land: TerrainGrid = { ...layout, heights: limitSlope(heights, columns, rows) };
  const grid: TerrainGrid = { ...layout, heights: land.heights.slice() };
  const ground: Ground = { heightAt: heightOn(land, relief.rim), terrain: null };
  const solidAt = heightOn(grid, relief.rim);
  const surfaceAt = surfaceOn(track, ground, solidAt, layout, near);
  ground.terrain = { grid, rim: relief.rim, solidAt, surfaceAt };

  for (let vertex = 0; vertex < grid.heights.length; vertex++) {
    const out = read(near.distance, vertex) - half;
    if (out >= LAID_TO) continue;
    if (out >= SUNK_TO) {
      grid.heights[vertex] = read(land.heights, vertex) - SINK_UNDER_BANK;
      continue;
    }
    const column = vertex % columns;
    const [x, z] = [layout.x0 + column * CELL, layout.z0 + ((vertex - column) / columns) * CELL];
    grid.heights[vertex] = Math.min(surfaceAt(x, z), read(land.heights, vertex)) - SINK;
  }
  return ground;
}
