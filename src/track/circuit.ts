import type { TrackDefinition } from "./track";

/** Lowest point of the road above the ground: keeps the surface clear of the grass plane. */
const BASE = 0.3;

/**
 * First circuit, about 1.4 km, all left-handers, driven with the start straight heading +Z.
 * In order: start straight with a kicker jump, a long banked left-hander climbing to the top of
 * the hill, the back straight with a big crest, a banked left at the bottom, and a last
 * long left back onto the start straight. Banked points sit high enough for their lower edge to clear the ground.
 */
export const CIRCUIT: TrackDefinition = {
  // Room for two cars side by side and a third to pass them.
  width: 16,
  points: [
    { x: 0, y: BASE, z: 0 },
    { x: 0, y: BASE, z: 120 },
    { x: 0, y: BASE + 2, z: 240 },
    { x: 30, y: BASE + 6, z: 330, bank: 0.1 },
    { x: 110, y: BASE + 10, z: 380, bank: 0.16 },
    { x: 200, y: BASE + 10, z: 360, bank: 0.16 },
    { x: 250, y: BASE + 7, z: 280, bank: 0.08 },
    { x: 250, y: BASE + 4, z: 180 },
    { x: 250, y: BASE + 4, z: 90 },
    { x: 250, y: BASE + 1, z: 0 },
    { x: 245, y: BASE + 1.5, z: -90, bank: 0.12 },
    { x: 200, y: BASE + 1.5, z: -160, bank: 0.16 },
    { x: 130, y: BASE + 1.5, z: -175, bank: 0.08 },
    { x: 65, y: BASE + 2, z: -168, bank: 0.1 },
    { x: 18, y: BASE + 2, z: -135, bank: 0.14 },
    { x: 0, y: BASE + 1, z: -85, bank: 0.06 },
    // Straight behind the start line: the car spawns facing +Z, so the track must too.
    { x: 0, y: BASE + 0.4, z: -40 },
  ],
  jumps: [
    // Kicker on the start straight, taken at around 150 km/h.
    { point: 1, offset: 15, runUp: 14, rise: 1.5, fall: 45 },
    // Crest on the back straight: a longer, higher flight onto a downhill landing.
    { point: 8, offset: -40, runUp: 32, rise: 3.2, fall: 70 },
  ],
};
