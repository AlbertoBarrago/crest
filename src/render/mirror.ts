import * as THREE from "three";

/** A rectangle of the canvas, in CSS pixels from its top left corner. */
export interface CanvasArea {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface RearMirror {
  /** Draws what is behind `car` over a part of the finished picture, flipped as a mirror does. */
  render(car: THREE.Object3D, area: CanvasArea): void;
}

/** Above the tail in the car's frame, so that no part of the car itself stands in the way. */
const MIRROR_POSITION = new THREE.Vector3(0, 0.95, -1.9);
/** Tilted down a little: the road and the cars on it, not the sky. */
const MIRROR_TILT = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), THREE.MathUtils.degToRad(-2.5));
/** Vertical, degrees. The mirror is wide and low: across, it shows about four times as much. */
const MIRROR_FOV = 17;
const MSAA_SAMPLES = 2;

/** Puts a camera where the mirror looks from. A camera looks along its own -Z, which is the car's rear. */
export function placeMirrorCamera(camera: THREE.PerspectiveCamera, car: THREE.Object3D): void {
  camera.position.copy(MIRROR_POSITION).applyQuaternion(car.quaternion).add(car.position);
  camera.quaternion.multiplyQuaternions(car.quaternion, MIRROR_TILT);
}

/**
 * The mirror of the first-person view. The scene is drawn a second time, small, into a float
 * target like the one of the main picture, so that the same shaders serve both; the copy to the
 * canvas then applies the tone mapping. Shadows are the ones already drawn for this frame.
 * `far` is how far it has to see, metres.
 */
export function createRearMirror(renderer: THREE.WebGLRenderer, scene: THREE.Scene, far: number): RearMirror {
  const camera = new THREE.PerspectiveCamera(MIRROR_FOV, 1, 0.1, far);
  const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: MSAA_SAMPLES });

  const glass = new THREE.PlaneGeometry(2, 2);
  const uv = glass.getAttribute("uv");
  for (let index = 0; index < uv.count; index++) uv.setX(index, 1 - uv.getX(index));
  const picture = new THREE.Scene().add(
    new THREE.Mesh(glass, new THREE.MeshBasicMaterial({ map: target.texture, depthTest: false, depthWrite: false })),
  );
  const flat = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const canvasSize = new THREE.Vector2();

  return {
    render(car, area) {
      if (area.width < 1 || area.height < 1) return;
      const ratio = renderer.getPixelRatio();
      target.setSize(Math.round(area.width * ratio), Math.round(area.height * ratio));
      camera.aspect = area.width / area.height;
      camera.updateProjectionMatrix();
      placeMirrorCamera(camera, car);

      const { autoClear } = renderer;
      const { autoUpdate } = renderer.shadowMap;
      renderer.shadowMap.autoUpdate = false;
      renderer.autoClear = true;
      renderer.setRenderTarget(target);
      renderer.render(scene, camera);

      renderer.setRenderTarget(null);
      renderer.autoClear = false;
      renderer.getSize(canvasSize);
      renderer.setViewport(area.left, canvasSize.y - area.top - area.height, area.width, area.height);
      renderer.render(picture, flat);

      renderer.setViewport(0, 0, canvasSize.x, canvasSize.y);
      renderer.autoClear = autoClear;
      renderer.shadowMap.autoUpdate = autoUpdate;
    },
  };
}
