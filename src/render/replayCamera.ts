import * as THREE from "three";
import type { Framing } from "../replay/director";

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
/** Point of the car that is kept in the middle, above its centre, metres. */
const AIM_HEIGHT = 0.3;

/**
 * The camera of the replay. It holds no state from one frame to the next: where it is depends only
 * on the car and on the moment, so jumping about in a recording always shows the same picture.
 */
export function createReplayCamera(aspect: number): ReplayCamera {
  const camera = new THREE.PerspectiveCamera(AERIAL_FOV, aspect, 0.1, 1200);
  const lookAt = new THREE.Vector3();

  const aim = (fov: number): void => {
    camera.lookAt(lookAt);
    if (camera.fov === fov) return;
    camera.fov = fov;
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
        const fov = 2 * Math.atan(PICTURE_HEIGHT / 2 / Math.max(camera.position.distanceTo(lookAt), 1));
        aim(THREE.MathUtils.clamp(THREE.MathUtils.radToDeg(fov), MIN_FOV, MAX_FOV));
      } else if (framing.kind === "mounted") {
        const { position, lookAt: target } = framing;
        camera.position.set(position.x, position.y, position.z).applyQuaternion(car.quaternion).add(car.position);
        lookAt.set(target.x, target.y, target.z).applyQuaternion(car.quaternion).add(car.position);
        // It leans with the car it is fixed to.
        camera.up.applyQuaternion(car.quaternion);
        aim(MOUNTED_FOV);
      } else {
        const heading = framing.heading + shotSeconds * AERIAL_TURN;
        camera.position.set(
          car.position.x + Math.sin(heading) * AERIAL_DISTANCE,
          car.position.y + AERIAL_HEIGHT,
          car.position.z + Math.cos(heading) * AERIAL_DISTANCE,
        );
        aim(AERIAL_FOV);
      }
    },
  };
}
