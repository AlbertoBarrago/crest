import { hash, loopNoise } from "../core/noise";

/** A colour in linear light: red, green and blue. */
export type Colour = readonly [number, number, number];

/** A ridge that closes the view all around: one mesh, its colours as the eye gets them, haze included. */
export interface Ridge {
  positions: Float32Array;
  colours: Float32Array;
  indices: Uint32Array;
}

interface RidgeShape {
  /** From the circle that holds the track to the foot of the ridge, and from there to its crest, metres. */
  distance: number;
  run: number;
  /** Highest it gets, metres. */
  height: number;
  /** How much of its colour the haze takes at the crest: at the foot it takes it all. */
  haze: number;
  seed: number;
}

/** What is beyond the land of the track: the circle that holds its road, and the height of the land out there. */
export interface Horizon {
  centre: { x: number; z: number };
  radius: number;
  rim: number;
  /** Height of the highest place of the road. */
  summit: number;
}

/**
 * Woods in the evening light. Not the grass that the sun paints yellow: the face of a wood is
 * mostly the shade between its trees.
 */
const WOODS: Colour = [0.05, 0.062, 0.03];
const SEGMENTS = 720;
/** Heights of the rows of a ridge, as shares of the way up. Behind the crest a last one falls away. */
const ROWS = [0, 0.14, 0.32, 0.54, 0.78, 1] as const;
/** The crest is never lower than this share of the highest. */
const LOWEST_CREST = 0.35;
/** The tops of the trees along the crest stand out by up to this much, metres. */
const TREETOPS = 6;
/** The ridges stand a little in the ground, which is not perfectly level near the border of the land. */
const BURIED = 2;

/**
 * How high the farther ridge has to be, metres above the rim: from the summit one must look up at
 * it, all around, or the sky would begin below the land.
 */
const closingHeight = ({ rim, summit }: Horizon): number => Math.max(120, (Math.max(0, summit - rim) + 15) / LOWEST_CREST);

function buildRidge({ centre, radius, rim }: Horizon, shape: RidgeShape, hazeColour: Colour): Ridge {
  const rowCount = ROWS.length + 1;
  const positions = new Float32Array((SEGMENTS + 1) * rowCount * 3);
  const colours = new Float32Array(positions.length);
  const indices = new Uint32Array(SEGMENTS * (rowCount - 1) * 6);
  let cursor = 0;
  for (let segment = 0; segment <= SEGMENTS; segment++) {
    const turn = (segment / SEGMENTS) * Math.PI * 2;
    const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
    const along = (segment / SEGMENTS) * 24;
    // The last segment is the first again.
    const tree = hash((segment % SEGMENTS) + shape.seed * 1000);
    const rolling = 0.6 * loopNoise(along, 24, shape.seed) + 0.4 * loopNoise(along * 3, 72, shape.seed + 1);
    const crest = shape.height * (LOWEST_CREST + (1 - LOWEST_CREST) * rolling) + TREETOPS * tree;
    for (let row = 0; row < rowCount; row++) {
      const up = ROWS[row];
      // Spurs and hollows come down from the crest: halfway up the slope is now nearer and now farther.
      const spur = up === undefined ? 0 : (loopNoise(along * 4, 96, shape.seed + 2) - 0.5) * Math.sin(up * Math.PI) * 0.5;
      const out = radius + shape.distance + shape.run * (up === undefined ? 1.4 : up + spur * 0.5);
      const height = up === undefined ? crest * 0.5 : crest * up;
      const vertex = segment * rowCount + row;
      positions.set([centre.x + cos * out, rim - BURIED + height, centre.z + sin * out], vertex * 3);

      // The haze lies in the valleys.
      const haze = shape.haze + (1 - shape.haze) * (1 - (up ?? 1)) ** 2;
      const light = (0.75 + spur) * (0.8 + 0.4 * hash(tree * 977 + row));
      WOODS.forEach((wood, channel) => {
        colours[vertex * 3 + channel] = wood * light * (1 - haze) + (hazeColour[channel] ?? 0) * haze;
      });
      if (segment === SEGMENTS || row === rowCount - 1) continue;
      // Facing up and inwards, as the hills of the flat tracks.
      const next = vertex + rowCount;
      indices.set([vertex, next, vertex + 1, vertex + 1, next, next + 1], cursor);
      cursor += 6;
    }
  }
  return { positions, colours, indices };
}

/** Two wooded ridges beyond the land of a track with hills, the farther one higher and deeper in the haze. */
export function buildBackdrop(horizon: Horizon, haze: Colour): Ridge[] {
  const height = closingHeight(horizon);
  return [
    buildRidge(horizon, { distance: 560, run: 220, height: height * 0.55, haze: 0.3, seed: 1 }, haze),
    buildRidge(horizon, { distance: 800, run: 260, height, haze: 0.55, seed: 2 }, haze),
  ];
}
