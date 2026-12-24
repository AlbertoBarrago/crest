import * as THREE from "three";
import type { GhostPlacement } from "../race/ghost";
import type { VehicleTuning } from "../vehicle/tuning";
import type { VehiclePose } from "../vehicle/vehicle";
import { createCarView } from "./carView";

export interface GhostView {
  readonly group: THREE.Group;
  /** Places the ghost, or hides it when there is nothing to show. */
  show(placement: GhostPlacement | null): void;
}

const GHOST_COLOR = 0x9fd8ff;
const GHOST_OPACITY = 0.3;

/**
 * The best lap's car, see-through and not solid. It is the player's car model frozen in the pose
 * of a car at rest: a ghost only records where the body was, not its wheels or its lean.
 */
export function createGhostView(tuning: VehicleTuning, restPose: VehiclePose): GhostView {
  const car = createCarView(tuning);
  car.update(restPose, restPose, 1);

  const material = new THREE.MeshBasicMaterial({
    color: GHOST_COLOR,
    transparent: true,
    opacity: GHOST_OPACITY,
    depthWrite: false,
  });
  car.group.traverse((part) => {
    if (!(part instanceof THREE.Mesh)) return;
    part.material = material;
    part.castShadow = false;
  });
  car.group.visible = false;

  return {
    group: car.group,
    show(placement) {
      car.group.visible = placement !== null;
      if (!placement) return;
      const { position, rotation } = placement;
      car.group.position.set(position.x, position.y, position.z);
      car.group.quaternion.set(rotation.x, rotation.y, rotation.z, rotation.w);
    },
  };
}
