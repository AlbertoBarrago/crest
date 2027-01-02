import * as THREE from "three";
import type { CameraView } from "../settings/settings";

/** What the car is doing, as far as the camera cares. */
export interface CameraCue {
  /** Current speed over the engine's top speed. Above 1 under boost. */
  speedRatio: number;
  /** Acceleration along the car's forward axis, m/s^2. Negative under braking. */
  longAccel: number;
  boosting: boolean;
  airborne: boolean;
}

export interface ChaseCamera {
  readonly camera: THREE.PerspectiveCamera;
  /** Moves the camera behind `target`, reacting to what the car is doing. */
  update(target: THREE.Object3D, cue: CameraCue, frameSeconds: number): void;
  /** Jumps straight behind `target`, with no easing. Use after a teleport. */
  snap(target: THREE.Object3D): void;
  /** Shakes the view for a landing or a hit. `impact` is the speed it took off the car, m/s. */
  shake(impact: number): void;
  /** Changes where the player sees the car from. Takes effect at the next `update` or `snap`. */
  setView(view: CameraView): void;
  /** Turns the view to what is behind the car, or back to the road. Takes effect at the next `update` or `snap`. */
  setLookingBack(lookingBack: boolean): void;
}

/** Where a camera behind the car sits and what it looks at, metres. */
interface ChaseFrame {
  distance: number;
  distanceAtSpeed: number;
  height: number;
  lookAhead: number;
  lookHeight: number;
}

const CHASE_FRAMES: Record<Exclude<CameraView, "onboard">, ChaseFrame> = {
  chase: { distance: 6.2, distanceAtSpeed: 7.6, height: 2.3, lookAhead: 5, lookHeight: 0.9 },
  high: { distance: 7.6, distanceAtSpeed: 9, height: 4.1, lookAhead: 7, lookHeight: 0.6 },
};
const FOV = 58;
const FOV_AT_SPEED = 80;
/**
 * Metres. Short of the bonnet seen from on board, and no closer than needed: the nearer it is, the
 * sooner the dark body of the cars ahead shows through their paint (see `replayCamera.ts`).
 */
const NEAR = 0.3;

/** The on-board camera in the car's frame: over the bonnet, at the height of the driver's eyes. */
const ONBOARD_POSITION = new THREE.Vector3(0, 0.68, 0.7);
/** Looking back from on board: over the tail, clear of the bodywork. */
const ONBOARD_REAR_POSITION = new THREE.Vector3(0, 0.95, -1.9);
/** Wider than from behind at a standstill, and it widens less: everything is already close. */
const ONBOARD_FOV = 68;
const ONBOARD_FOV_AT_SPEED = 80;
const ONBOARD_BOOST_FOV = 7;
/** Share of the landing shake felt on board, where the car's own movement already shows it. */
const ONBOARD_SHAKE = 0.25;
/** A camera looks along its own -Z and the car drives along +Z. */
const FACE_FORWARD = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI);
/** Higher is snappier. Yaw lags so the car visibly rotates in frame when it turns or slides. */
const YAW_RESPONSE = 5;
/** Height lags more, so on a jump the car rises against the horizon instead of dragging the camera up. */
const HEIGHT_RESPONSE = 3.5;
const ZOOM_RESPONSE = 2.5;

/** Metres the car pulls away from (or closes on) the camera per m/s^2: the kick of a launch or a stop. */
const SURGE_PER_ACCEL = 0.075;
const MAX_SURGE = 1.3;
const SURGE_RESPONSE = 6;
/** Degrees of extra field of view per metre of surge: widens on a launch, tightens under braking. */
const FOV_PER_SURGE = 5;

const BOOST_FOV = 12;
const BOOST_DISTANCE = 1.1;
const BOOST_RESPONSE = 5;

/** In the air the camera drops and backs off, showing the gap between the car and the ground. */
const AIR_DROP = 0.9;
const AIR_DISTANCE = 1.6;
const AIR_RESPONSE = 4;

/** Shake amplitude per m/s of landing speed, metres, and how fast it dies away. */
const SHAKE_PER_IMPACT = 0.035;
const MAX_SHAKE = 0.45;
const SHAKE_DECAY = 7;
const SHAKE_FREQUENCY = 38;

/** Frame-rate independent exponential smoothing factor. */
const damping = (response: number, seconds: number): number => 1 - Math.exp(-response * seconds);

const shortestAngle = (from: number, to: number): number =>
  Math.atan2(Math.sin(to - from), Math.cos(to - from));

/**
 * The player's camera. From behind it follows the car's heading on the horizontal plane only:
 * pitch and roll of the chassis never tilt the view, so bumps and landings stay readable.
 * On board it is fixed to the car instead, and turns, pitches and leans with it.
 * Speed, acceleration, boost and air time each move it a little, which is most of what makes
 * the car feel fast from outside.
 */
export function createChaseCamera(aspect: number): ChaseCamera {
  const camera = new THREE.PerspectiveCamera(FOV, aspect, NEAR, 1200);
  const forward = new THREE.Vector3();
  const lookAt = new THREE.Vector3();
  let yaw = 0;
  let baseHeight = 0;
  let zoom = 0;
  let surge = 0;
  let boost = 0;
  let air = 0;
  let shakeAmplitude = 0;
  let shakeClock = 0;
  let view: CameraView = "chase";
  let lookingBack = false;

  const targetYaw = (target: THREE.Object3D): number => {
    forward.set(0, 0, 1).applyQuaternion(target.quaternion);
    // Pointing straight up or down has no heading: keep the current one.
    if (Math.hypot(forward.x, forward.z) < 0.2) return yaw;
    return Math.atan2(forward.x, forward.z);
  };

  const setFov = (fov: number): void => {
    if (Math.abs(camera.fov - fov) <= 0.01) return;
    camera.fov = fov;
    camera.updateProjectionMatrix();
  };

  const placeOnboard = (target: THREE.Object3D): void => {
    camera.position.copy(lookingBack ? ONBOARD_REAR_POSITION : ONBOARD_POSITION);
    // Upwards only: a landing pushes the bodywork up, and the view must not sink into it.
    camera.position.y += Math.abs(Math.sin(shakeClock * SHAKE_FREQUENCY * 0.7)) * shakeAmplitude * ONBOARD_SHAKE;
    camera.position.applyQuaternion(target.quaternion).add(target.position);
    camera.quaternion.copy(target.quaternion);
    if (!lookingBack) camera.quaternion.multiply(FACE_FORWARD);
    setFov(THREE.MathUtils.lerp(ONBOARD_FOV, ONBOARD_FOV_AT_SPEED, zoom) + boost * ONBOARD_BOOST_FOV);
  };

  const placeBehind = (target: THREE.Object3D, frame: ChaseFrame): void => {
    const distance =
      THREE.MathUtils.lerp(frame.distance, frame.distanceAtSpeed, zoom) + surge + boost * BOOST_DISTANCE + air * AIR_DISTANCE;
    // Looking back is the same view from the other end: ahead of the car, with the car still in it.
    const heading = lookingBack ? yaw + Math.PI : yaw;
    const headingX = Math.sin(heading);
    const headingZ = Math.cos(heading);
    // Two sines at unrelated rates: irregular enough to read as a jolt, with no random state.
    const shakeX = Math.sin(shakeClock * SHAKE_FREQUENCY) * shakeAmplitude * 0.4;
    const shakeY = Math.sin(shakeClock * SHAKE_FREQUENCY * 1.37) * shakeAmplitude;

    camera.position.set(
      target.position.x - headingX * distance + headingZ * shakeX,
      baseHeight + frame.height - air * AIR_DROP + shakeY,
      target.position.z - headingZ * distance - headingX * shakeX,
    );
    lookAt.set(
      target.position.x + headingX * frame.lookAhead,
      target.position.y + frame.lookHeight,
      target.position.z + headingZ * frame.lookAhead,
    );
    camera.lookAt(lookAt);

    setFov(THREE.MathUtils.lerp(FOV, FOV_AT_SPEED, zoom) + surge * FOV_PER_SURGE + boost * BOOST_FOV);
  };

  const place = (target: THREE.Object3D): void => {
    if (view === "onboard") placeOnboard(target);
    else placeBehind(target, CHASE_FRAMES[view]);
  };

  return {
    camera,
    update(target, cue, frameSeconds) {
      const surgeTarget = THREE.MathUtils.clamp(cue.longAccel * SURGE_PER_ACCEL, -MAX_SURGE, MAX_SURGE);

      yaw += shortestAngle(yaw, targetYaw(target)) * damping(YAW_RESPONSE, frameSeconds);
      baseHeight += (target.position.y - baseHeight) * damping(HEIGHT_RESPONSE, frameSeconds);
      zoom += (THREE.MathUtils.clamp(cue.speedRatio, 0, 1) - zoom) * damping(ZOOM_RESPONSE, frameSeconds);
      surge += (surgeTarget - surge) * damping(SURGE_RESPONSE, frameSeconds);
      boost += ((cue.boosting ? 1 : 0) - boost) * damping(BOOST_RESPONSE, frameSeconds);
      air += ((cue.airborne ? 1 : 0) - air) * damping(AIR_RESPONSE, frameSeconds);
      shakeAmplitude *= Math.exp(-SHAKE_DECAY * frameSeconds);
      shakeClock += frameSeconds;
      place(target);
    },
    snap(target) {
      yaw = targetYaw(target);
      baseHeight = target.position.y;
      zoom = 0;
      surge = 0;
      boost = 0;
      air = 0;
      shakeAmplitude = 0;
      place(target);
    },
    shake(impact) {
      shakeAmplitude = Math.min(MAX_SHAKE, Math.max(shakeAmplitude, impact * SHAKE_PER_IMPACT));
    },
    setView(next) {
      view = next;
    },
    setLookingBack(next) {
      lookingBack = next;
    },
  };
}
