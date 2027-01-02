import * as THREE from "three";
import type { Framing } from "../replay/director";
import type { Ground } from "../track/ground";
import { drawDistance } from "./drawDistance";

export interface ReplayCamera {
  readonly camera: THREE.PerspectiveCamera;
  /** Films `car` as the shot says, `shotSeconds` of recorded time into it. */
  update(car: THREE.Object3D, framing: Framing, shotSeconds: number): void;
}

/** Height of the picture where the car is, metres: a trackside camera zooms to keep it, within its lens. */
const PICTURE_HEIGHT = 7;
const MIN_FOV = 9;
const MAX_FOV = 50;
const MOUNTED_FOV = 62;
const AERIAL_FOV = 42;
/** The aerial view goes round the car at this distance and height, metres, and speed, radians per second. */
const AERIAL_DISTANCE = 17;
const AERIAL_HEIGHT = 9;
const AERIAL_TURN = 0.16;
/**
 * Near planes, metres. The paint of the car model lies 1 mm above a dark body, and what the depth
 * buffer can tell apart grows with the square of the distance over the near plane: at 0.1 the body
 * shows through the paint from about 40 m. Whatever stands closer than the near plane is cut open,
 * so none is further out than it has to be: the mounted cameras have bodywork a metre away.
 */
const MOUNTED_NEAR = 0.3;
/** Among hills it stays this far above what is under it, metres: a slope may rise higher than the view does. */
const AERIAL_ABOVE_LAND = 3;
/** Leaves are cut when it flies through a tree. */
const AERIAL_NEAR = 2;
const TRACKSIDE_NEAR = { perMetre: 1 / 25, min: 0.3, max: 4 } as const;
/** Point of the car that is kept in the middle, above its centre, metres. */
const AIM_HEIGHT = 0.3;

/**
 * Near plane of a trackside camera filming a car at `distance`, metres. A barrier stands about a
 * metre from the camera. When the car passes by, the wide lens has it in the picture, and so close
 * a car needs little depth precision. Far away the car needs all of it, and the long lens looks
 * past the barrier.
 */
export const tracksideNear = (distance: number): number =>
  THREE.MathUtils.clamp(distance * TRACKSIDE_NEAR.perMetre, TRACKSIDE_NEAR.min, TRACKSIDE_NEAR.max);

/**
 * The camera of the replay. It holds no state from one frame to the next: where it is depends only
 * on the car, the land and the moment, so jumping about in a recording always shows the same picture.
 */
export function createReplayCamera(aspect: number, land?: Ground): ReplayCamera {
  const camera = new THREE.PerspectiveCamera(AERIAL_FOV, aspect, AERIAL_NEAR, drawDistance(land));
  const lookAt = new THREE.Vector3();

  const aim = (fov: number, near: number): void => {
    camera.lookAt(lookAt);
    if (camera.fov === fov && camera.near === near) return;
    camera.fov = fov;
    camera.near = near;
    camera.updateProjectionMatrix();
  };

  return {
    camera,
    update(car, framing, shotSeconds) {
      camera.up.set(0, 1, 0);
      lookAt.copy(car.position);
      lookAt.y += AIM_HEIGHT;
      if (framing.kind === "trackside") {
        const { x, y, z } = framing.position;
        camera.position.set(x, y, z);
        const distance = camera.position.distanceTo(lookAt);
        const fov = 2 * Math.atan(PICTURE_HEIGHT / 2 / Math.max(distance, 1));
        aim(THREE.MathUtils.clamp(THREE.MathUtils.radToDeg(fov), MIN_FOV, MAX_FOV), tracksideNear(distance));
      } else if (framing.kind === "mounted") {
        const { position, lookAt: target } = framing;
        camera.position.set(position.x, position.y, position.z).applyQuaternion(car.quaternion).add(car.position);
        lookAt.set(target.x, target.y, target.z).applyQuaternion(car.quaternion).add(car.position);
        // It leans with the car it is fixed to.
        camera.up.applyQuaternion(car.quaternion);
        aim(MOUNTED_FOV, MOUNTED_NEAR);
      } else {
        const heading = framing.heading + shotSeconds * AERIAL_TURN;
        camera.position.set(
          car.position.x + Math.sin(heading) * AERIAL_DISTANCE,
          car.position.y + AERIAL_HEIGHT,
          car.position.z + Math.cos(heading) * AERIAL_DISTANCE,
        );
        const { x, y, z } = camera.position;
        if (land?.terrain) camera.position.y = Math.max(y, land.terrain.surfaceAt(x, z) + AERIAL_ABOVE_LAND);
        aim(AERIAL_FOV, AERIAL_NEAR);
      }
    },
  };
}
