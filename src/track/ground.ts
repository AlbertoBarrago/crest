/**
 * The land a track lies in. Whatever stands beside the road asks it for its height, and the physics
 * and the picture are built from the same one.
 */
export interface Ground {
  /** Height of the land as if there were no road, metres. Near the road the bank is what one stands on: see `bank.ts`. */
  heightAt(x: number, z: number): number;
}

/** A plain at height 0: what every track without hills lies on. */
export const FLAT_GROUND: Ground = { heightAt: () => 0 };
