import * as THREE from "three";
import type { VehicleTuning } from "../vehicle/tuning";
import { wheelMounts, type VehiclePose } from "../vehicle/vehicle";

export interface CarView {
  /** Root object, placed at the interpolated chassis pose. */
  readonly group: THREE.Group;
  /** Draws the car `alpha` of the way from the previous simulation tick to the current one. */
  update(previous: VehiclePose, current: VehiclePose, alpha: number): void;
}

const TYRE_WIDTH = 0.26;
const UP = new THREE.Vector3(0, 1, 0);
/** Wheels roll around the axle given to the physics controller, which points to the car's right. */
const AXLE = new THREE.Vector3(-1, 0, 0);

/**
 * Radians of body lean per m/s^2. The physics chassis is deliberately stiff, so squat, dive and
 * roll are added to the bodywork alone: the car reads as heavy without becoming unstable.
 */
const PITCH_PER_ACCEL = 0.0045;
const ROLL_PER_ACCEL = 0.004;
const MAX_LEAN = 0.09;

const BRAKE_LIGHT_OFF = 0.25;
/** Bright enough to bloom, not so bright that tone mapping bleaches the red to orange. */
const BRAKE_LIGHT_ON = 2.2;

const lerp = (from: number, to: number, alpha: number): number => from + (to - from) * alpha;
const clampLean = (angle: number): number => THREE.MathUtils.clamp(angle, -MAX_LEAN, MAX_LEAN);

interface Body {
  group: THREE.Group;
  brakeLight: THREE.MeshStandardMaterial;
}

/** Placeholder low-poly body sized on the collision box: floor pan, cabin, rear wing and tail lights. */
function createBody(tuning: VehicleTuning): Body {
  const { halfWidth, halfHeight, halfLength } = tuning.chassis;
  const paint = new THREE.MeshStandardMaterial({ color: 0xd22b2b, roughness: 0.35, metalness: 0.4 });
  const glass = new THREE.MeshStandardMaterial({ color: 0x15202b, roughness: 0.15, metalness: 0.6 });
  const brakeLight = new THREE.MeshStandardMaterial({
    color: 0x3a0606,
    emissive: 0xff1a12,
    emissiveIntensity: BRAKE_LIGHT_OFF,
  });

  const hull = new THREE.Mesh(new THREE.BoxGeometry(halfWidth * 2, halfHeight * 1.5, halfLength * 2), paint);
  hull.position.y = halfHeight * 0.25;

  const cabin = new THREE.Mesh(new THREE.BoxGeometry(halfWidth * 1.6, 0.42, halfLength * 0.85), glass);
  cabin.position.set(0, halfHeight + 0.21, -halfLength * 0.12);

  const wing = new THREE.Mesh(new THREE.BoxGeometry(halfWidth * 2, 0.05, 0.32), paint);
  wing.position.set(0, halfHeight + 0.38, -halfLength + 0.2);

  const group = new THREE.Group();
  group.add(hull, cabin, wing);
  group.traverse((part) => {
    part.castShadow = true;
  });

  for (const side of [1, -1]) {
    const light = new THREE.Mesh(new THREE.BoxGeometry(halfWidth * 0.5, 0.12, 0.04), brakeLight);
    light.position.set(side * halfWidth * 0.6, halfHeight * 0.55, -halfLength - 0.01);
    group.add(light);
  }
  return { group, brakeLight };
}

function createWheel(radius: number): THREE.Group {
  const tyre = new THREE.Mesh(
    new THREE.CylinderGeometry(radius, radius, TYRE_WIDTH, 24),
    new THREE.MeshStandardMaterial({ color: 0x17181a, roughness: 0.9 }),
  );
  // A cylinder's axis is Y: lay it along the axle.
  tyre.rotation.z = Math.PI / 2;
  tyre.castShadow = true;

  // A bar across the rim, so wheel spin is visible.
  const spoke = new THREE.Mesh(
    new THREE.BoxGeometry(TYRE_WIDTH + 0.02, radius * 1.3, radius * 0.3),
    new THREE.MeshStandardMaterial({ color: 0xc9ced6, roughness: 0.4, metalness: 0.7 }),
  );

  const wheel = new THREE.Group();
  wheel.add(tyre, spoke);
  return wheel;
}

export function createCarView(tuning: VehicleTuning): CarView {
  const group = new THREE.Group();
  const body = createBody(tuning);
  group.add(body.group);

  // Wheel geometry is baked into the vehicle at creation, so the mounts never move.
  const mounts = wheelMounts(tuning);
  const wheels = mounts.map(() => createWheel(tuning.wheels.radius));
  group.add(...wheels);

  const from = new THREE.Quaternion();
  const to = new THREE.Quaternion();
  const steer = new THREE.Quaternion();
  const spin = new THREE.Quaternion();

  return {
    group,
    update(previous, current, alpha) {
      group.position.set(
        lerp(previous.position.x, current.position.x, alpha),
        lerp(previous.position.y, current.position.y, alpha),
        lerp(previous.position.z, current.position.z, alpha),
      );
      from.set(previous.rotation.x, previous.rotation.y, previous.rotation.z, previous.rotation.w);
      to.set(current.rotation.x, current.rotation.y, current.rotation.z, current.rotation.w);
      group.quaternion.slerpQuaternions(from, to, alpha);

      // Around +X a positive angle lowers the nose: accelerating must raise it. Around +Z a
      // positive angle lifts the left side: turning left must lean the body to the right.
      const longAccel = lerp(previous.longAccel, current.longAccel, alpha);
      const latAccel = lerp(previous.latAccel, current.latAccel, alpha);
      body.group.rotation.x = clampLean(-longAccel * PITCH_PER_ACCEL);
      body.group.rotation.z = clampLean(latAccel * ROLL_PER_ACCEL);
      body.brakeLight.emissiveIntensity = current.braking > 0 ? BRAKE_LIGHT_ON : BRAKE_LIGHT_OFF;

      mounts.forEach((mount, index) => {
        const wheel = wheels[index];
        const before = previous.wheels[index];
        const now = current.wheels[index];
        if (!wheel || !before || !now) return;

        wheel.position.set(mount.x, mount.y - lerp(before.suspensionLength, now.suspensionLength, alpha), mount.z);
        steer.setFromAxisAngle(UP, lerp(before.steering, now.steering, alpha));
        spin.setFromAxisAngle(AXLE, lerp(before.spin, now.spin, alpha));
        wheel.quaternion.multiplyQuaternions(steer, spin);
      });
    },
  };
}
