import * as THREE from "three";
import type { GhostSample } from "../race/ghost";
import type { VehicleTuning } from "../vehicle/tuning";
import type { CarParts } from "./carBody";
import { createCarView } from "./carView";

export interface GhostView {
  /** Root object, hidden while there is no ghost to show. */
  readonly object: THREE.Object3D;
  /** Draws the ghost at the given moment of its lap. `null` hides it. */
  update(sample: GhostSample | null): void;
}

/** The player's own, and the one of somebody else's lap. */
export const GHOST_COLOR = 0x9fd8ff;
export const RIVAL_COLOR = 0xffb347;
const GHOST_OPACITY = 0.35;

/**
 * The player's car again, driven by recorded poses through the same code, in one see-through
 * material. It is not solid and casts no shadow: the ghost is a reference, not an opponent.
 */
export function createGhostView(tuning: VehicleTuning, parts: CarParts, color = GHOST_COLOR): GhostView {
  const car = createCarView(tuning, parts);
  const material = new THREE.MeshStandardMaterial({
    color,
    emissive: color,
    emissiveIntensity: 0.4,
    transparent: true,
    opacity: GHOST_OPACITY,
    // The player's car is seen through the ghost when they overlap: it must not hide it.
    depthWrite: false,
  });

  // The materials it replaces are left alone: the player's car may be drawn with the very same ones.
  car.group.traverse((part) => {
    if (!(part instanceof THREE.Mesh)) return;
    part.material = material;
    part.castShadow = false;
  });
  car.group.visible = false;

  return {
    object: car.group,
    update(sample) {
      car.group.visible = sample !== null;
      if (sample) car.update(sample.previous, sample.current, sample.alpha);
    },
  };
}
