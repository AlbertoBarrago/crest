import { TRACKS } from "./catalogue";
import type { Relief, TrackDefinition } from "./track";

/**
 * A short lap over a hill, for the tests: a climb of a tenth, a hairpin at the top, a jump and an
 * S on the way down, a banked corner in the valley. Nobody can choose it in the game.
 */
export const TEST_HILLS: TrackDefinition & { relief: Relief } = {
  width: 14,
  points: [
    { x: 0, y: 16, z: 0 },
    { x: 0, y: 16.5, z: 50 },
    { x: 0, y: 20, z: 100 },
    { x: 0, y: 27, z: 160 },
    { x: 4, y: 34, z: 220 },
    { x: 25, y: 38, z: 268, bank: 0.1 },
    { x: 68, y: 40, z: 290, bank: 0.12 },
    { x: 112, y: 39, z: 270, bank: 0.1 },
    { x: 134, y: 36, z: 220 },
    { x: 138, y: 31, z: 165 },
    { x: 150, y: 26, z: 110 },
    { x: 176, y: 21, z: 60, bank: -0.06 },
    { x: 184, y: 16, z: 5 },
    { x: 172, y: 12, z: -55, bank: 0.14 },
    { x: 130, y: 10, z: -100, bank: 0.16 },
    { x: 72, y: 10.5, z: -108, bank: 0.14 },
    { x: 20, y: 13, z: -85, bank: 0.1 },
    { x: 1, y: 15.3, z: -42 },
  ],
  jumps: [{ point: 9, offset: -10, runUp: 12, rise: 0.8, fall: 32 }],
  relief: {
    rim: 20,
    hills: [
      { x: 72, z: 110, height: 24, radius: 45 },
      { x: -140, z: 180, height: 40, radius: 90 },
      { x: 300, z: 120, height: 30, radius: 80 },
    ],
  },
};

interface HillyTrack {
  name: string;
  definition: TrackDefinition & { relief: Relief };
}

/** What the tests of driving among hills judge: the lap above, and every track of the game with hills. */
export const HILLY_TRACKS: HillyTrack[] = [
  { name: "the test hills", definition: TEST_HILLS },
  ...TRACKS.flatMap(({ name, definition }) => (definition.relief ? [{ name, definition: { ...definition, relief: definition.relief } }] : [])),
];

/** The same lap with four jumps far higher than any of the game: the land around their lips is as creased as it gets. */
const HIGH_JUMPS = [9, 2, 6, 14].map((point) => ({ point, offset: 0, runUp: 14, rise: 3, fall: 20 }));

/** What the tests of the land itself judge. */
export const HILLY_LANDS: HillyTrack[] = [
  ...HILLY_TRACKS,
  { name: "the test hills with high jumps", definition: { ...TEST_HILLS, jumps: HIGH_JUMPS } },
];
