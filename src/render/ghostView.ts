import * as THREE from "three";
import type { GhostSample } from "../race/ghost";
import type { VehicleTuning } from "../vehicle/tuning";
import { createCarView } from "./carView";

export interface GhostView {
  /** Root object, hidden while there is no ghost to show. */
  readonly object: THREE.Object3D;
  /** Draws the ghost at the given moment of its lap. `null` hides it. */
  update(sample: GhostSample | null): void;
}

const GHOST_COLOR = 0x9fd8ff;
const GHOST_OPACITY = 0.35;

/**
 * The player's car again, driven by recorded poses through the same code, in one see-through
 * material. It is not solid and casts no shadow: the ghost is a reference, not an opponent.
 */
export function createGhostView(tuning: VehicleTuning): GhostView {
  const car = createCarView(tuning);
  const material = new THREE.MeshStandardMaterial({
    color: GHOST_COLOR,
    emissive: GHOST_COLOR,
    emissiveIntensity: 0.4,
    transparent: true,
    opacity: GHOST_OPACITY,
    // The player's car is seen through the ghost when they overlap: it must not hide it.
    depthWrite: false,
  });

  const replaced = new Set<THREE.Material>();
  car.group.traverse((part) => {
    if (!(part instanceof THREE.Mesh)) return;
    for (const original of [part.material].flat()) replaced.add(original);
    part.material = material;
    part.castShadow = false;
  });
  for (const original of replaced) original.dispose();
  car.group.visible = false;

  return {
    object: car.group,
    update(sample) {
      car.group.visible = sample !== null;
      if (sample) car.update(sample.previous, sample.current, sample.alpha);
    },
  };
}
