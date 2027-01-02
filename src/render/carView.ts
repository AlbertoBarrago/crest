import * as THREE from "three";
import type { VehicleTuning } from "../vehicle/tuning";
import { wheelMounts, type VehiclePose } from "../vehicle/vehicle";
import type { CarParts } from "./carBody";

export interface CarView {
  /** Root object, placed at the interpolated chassis pose. */
  readonly group: THREE.Group;
  /** Draws the car `alpha` of the way from the previous simulation tick to the current one. */
  update(previous: VehiclePose, current: VehiclePose, alpha: number): void;
  /** Changes the colour of the bodywork, as 0xrrggbb. */
  setPaint(color: number): void;
}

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

export function createCarView(tuning: VehicleTuning, parts: CarParts): CarView {
  const { group, body, brakeLight } = parts;
  // Wheel geometry is baked into the vehicle at creation, so the mounts never move.
  const mounts = wheelMounts(tuning);

  const from = new THREE.Quaternion();
  const to = new THREE.Quaternion();

  return {
    group,
    setPaint(color) {
      parts.paint.color.set(color);
      parts.wearNumber?.(color);
    },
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
      body.rotation.x = clampLean(-longAccel * PITCH_PER_ACCEL);
      body.rotation.z = clampLean(latAccel * ROLL_PER_ACCEL);
      brakeLight.emissiveIntensity = current.braking > 0 ? BRAKE_LIGHT_ON : BRAKE_LIGHT_OFF;

      let bodyLift = 0;
      mounts.forEach((mount, index) => {
        const wheel = parts.wheels[index];
        const before = previous.wheels[index];
        const now = current.wheels[index];
        if (!wheel || !before || !now) return;

        const length = lerp(before.suspensionLength, now.suspensionLength, alpha);
        bodyLift = Math.max(bodyLift, wheel.minLength - length);
        const height = mount.y - length + wheel.lift;
        wheel.mount.position.set(wheel.anchor.x, height, wheel.anchor.z);
        wheel.mount.quaternion.setFromAxisAngle(UP, lerp(before.steering, now.steering, alpha));
        wheel.spinner.quaternion.setFromAxisAngle(AXLE, lerp(before.spin, now.spin, alpha));
      });
      body.position.y = bodyLift;
    },
  };
}
