import type { TrackDefinition } from "./track";

/**
 * The fast one, about 2 km and mostly right-handers: two long straights and a third along the
 * bottom, sweepers both ways up a gentle hill, a jump down the back straight and a
 * chicane to brake for at the end of it.
 */
export const GALEWIND: TrackDefinition = {
  width: 16,
  points: [
    // Start straight, long before the line and after it.
    { x: 0, y: 0.3, z: 0 },
    { x: 0, y: 0.3, z: 50 },
    { x: 0, y: 0.4, z: 100 },
    { x: 0, y: 0.4, z: 150 },
    { x: 0, y: 0.5, z: 200 },
    // Long right-hander, climbing.
    { x: -3, y: 1.8, z: 275, bank: -0.12 },
    { x: -25, y: 2.2, z: 320, bank: -0.12 },
    { x: -65, y: 3.2, z: 350, bank: -0.12 },
    { x: -114, y: 4.5, z: 360, bank: -0.12 },
    { x: -160, y: 5.8, z: 350 },
    // Left sweeper.
    { x: -205, y: 6.6, z: 341, bank: 0.1 },
    { x: -252, y: 7, z: 345, bank: 0.1 },
    { x: -294, y: 7.6, z: 364, bank: 0.1 },
    { x: -325, y: 8.4, z: 392 },
    // Right-hander at the top of the hill.
    { x: -353, y: 8.6, z: 417, bank: -0.15 },
    { x: -391, y: 8.8, z: 429, bank: -0.15 },
    { x: -430, y: 9, z: 423, bank: -0.15 },
    { x: -462, y: 9, z: 399, bank: -0.15 },
    { x: -480, y: 9, z: 364, bank: -0.15 },
    // Back straight, downhill: the jump is at its top.
    { x: -482, y: 9, z: 320 },
    { x: -482, y: 8.6, z: 273 },
    { x: -482, y: 7.4, z: 225 },
    { x: -482, y: 5.8, z: 177 },
    { x: -482, y: 4.3, z: 130 },
    { x: -482, y: 3.2, z: 82 },
    { x: -482, y: 3, z: 34 },
    // Chicane, right and left.
    { x: -480, y: 2.8, z: -5, bank: -0.05 },
    { x: -467, y: 2.6, z: -34, bank: -0.05 },
    { x: -446, y: 2.3, z: -56, bank: 0.05 },
    { x: -432, y: 2.1, z: -84, bank: 0.05 },
    // Right-hander at the bottom.
    { x: -431, y: 1.9, z: -127 },
    { x: -428, y: 1.8, z: -176, bank: -0.13 },
    { x: -407, y: 1.9, z: -212, bank: -0.13 },
    { x: -371, y: 1.9, z: -232, bank: -0.13 },
    // Bottom straight.
    { x: -329, y: 2, z: -235 },
    { x: -284, y: 2.1, z: -235 },
    { x: -240, y: 2.2, z: -235 },
    { x: -196, y: 2.2, z: -235 },
    { x: -151, y: 2.1, z: -235 },
    { x: -107, y: 1.9, z: -235 },
    // Right-hander onto the start straight.
    { x: -63, y: 1.8, z: -232, bank: -0.13 },
    { x: -25, y: 1.6, z: -210, bank: -0.13 },
    { x: -3, y: 1.5, z: -172, bank: -0.13 },
    // Straight behind the start line: the car spawns facing +Z, so the track must too.
    { x: 0, y: 1.3, z: -125 },
    { x: 0, y: 0.8, z: -75 },
    { x: 0, y: 0.4, z: -25 },
  ],
  // Taken at around 155 km/h, with the length of the straight to land and to brake for the chicane.
  jumps: [{ point: 19, offset: 55, runUp: 24, rise: 2.2, fall: 70 }],
};
