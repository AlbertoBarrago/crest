import type { TrackDefinition } from "./track";

/**
 * The technical one, about 1.6 km: two hairpins, right and left, up the side of a hill, a descent
 * with a rise in the middle, and a run of short corners back to the line. No jumps.
 * The stretches either side of a hairpin have room between them for the banks of both.
 */
export const THORNKNOT: TrackDefinition = {
  width: 16,
  points: [
    // Start straight.
    { x: 0, y: 0.3, z: 0 },
    { x: 0, y: 0.4, z: 35.5 },
    { x: 0, y: 0.5, z: 77.5 },
    // Left, away from the start.
    { x: 1, y: 1.5, z: 122, bank: 0.1 },
    { x: 13.5, y: 1.8, z: 147.5, bank: 0.1 },
    { x: 39, y: 2.1, z: 160.5, bank: 0.1 },
    { x: 80.5, y: 3, z: 160 },
    // Right-hand hairpin.
    { x: 112.5, y: 4.2, z: 164, bank: -0.12 },
    { x: 132.5, y: 4.8, z: 178.5, bank: -0.12 },
    { x: 140, y: 5, z: 201.5, bank: -0.12 },
    { x: 132.5, y: 5.2, z: 225.5, bank: -0.12 },
    { x: 113.5, y: 5.7, z: 240, bank: -0.12 },
    { x: 83.5, y: 6.5, z: 243.5 },
    { x: 47.5, y: 7.5, z: 240.5 },
    // Left-hand hairpin, still climbing.
    { x: 16.5, y: 8.3, z: 244, bank: 0.12 },
    { x: -2.5, y: 8.8, z: 258.5, bank: 0.12 },
    { x: -10, y: 9, z: 282.5, bank: 0.12 },
    { x: -2.5, y: 9.2, z: 305.5, bank: 0.12 },
    { x: 17.5, y: 9.6, z: 320, bank: 0.12 },
    // Along the top of the hill.
    { x: 50.5, y: 10.4, z: 325 },
    { x: 96, y: 11.6, z: 324.5 },
    { x: 140, y: 12.4, z: 324 },
    // Left at the summit.
    { x: 173, y: 12.5, z: 319.5, bank: 0.12 },
    { x: 194, y: 12.5, z: 307.5, bank: 0.12 },
    { x: 206.5, y: 12, z: 286, bank: 0.12 },
    // Down the hill, over a rise halfway.
    { x: 211.5, y: 10.5, z: 253 },
    { x: 211.5, y: 8.7, z: 206 },
    { x: 210.5, y: 9.1, z: 164.5 },
    { x: 209, y: 9.9, z: 122 },
    { x: 207, y: 8.1, z: 78.5 },
    { x: 208.5, y: 5.9, z: 35.5 },
    // Right and left through a hollow.
    { x: 215.5, y: 4.9, z: -13, bank: -0.06 },
    { x: 245.5, y: 3, z: -58.5, bank: 0.06 },
    { x: 252.5, y: 4.8, z: -113.5 },
    // Tight left at the end of the descent.
    { x: 249.5, y: 5.4, z: -152.5, bank: 0.12 },
    { x: 237.5, y: 5, z: -177.5, bank: 0.12 },
    { x: 217, y: 4.3, z: -191.5, bank: 0.12 },
    { x: 186.5, y: 3.7, z: -195.5 },
    // Quick left and right.
    { x: 148.5, y: 2.9, z: -187.5, bank: 0.05 },
    { x: 116, y: 2, z: -166, bank: -0.05 },
    { x: 81, y: 2.1, z: -159 },
    // Left onto the start straight.
    { x: 39, y: 2.1, z: -158, bank: 0.12 },
    { x: 15, y: 1.8, z: -147, bank: 0.12 },
    { x: 2, y: 1.5, z: -126, bank: 0.12 },
    // Straight behind the start line: the car spawns facing +Z, so the track must too.
    { x: 0, y: 1.1, z: -90 },
    { x: 0, y: 0.4, z: -51.5 },
    { x: 0, y: 0.3, z: -18.5 },
  ],
  jumps: [],
};
