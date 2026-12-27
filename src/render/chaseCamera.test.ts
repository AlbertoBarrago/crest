import * as THREE from "three";
import { describe, expect, it } from "vitest";
import type { CameraView } from "../settings/settings";
import { createChaseCamera } from "./chaseCamera";

/** The camera settled on a car at the given attitude, from one of the views. */
function lookAtCar(view: CameraView, attitude = new THREE.Euler(), lookingBack = false): THREE.PerspectiveCamera {
  const car = new THREE.Object3D();
  car.position.set(10, 0.6, 20);
  car.quaternion.setFromEuler(attitude);
  const chase = createChaseCamera(16 / 9);
  chase.setView(view);
  chase.setLookingBack(lookingBack);
  chase.snap(car);
  return chase.camera;
}

const facing = (camera: THREE.Camera): THREE.Vector3 => camera.getWorldDirection(new THREE.Vector3());

describe("camera views", () => {
  it("sit behind the car and look ahead, one higher than the other", () => {
    const chase = lookAtCar("chase");
    const high = lookAtCar("high");
    for (const camera of [chase, high]) {
      expect(camera.position.z).toBeLessThan(15);
      expect(facing(camera).z).toBeGreaterThan(0.8);
    }
    expect(high.position.y).toBeGreaterThan(chase.position.y + 1);
  });

  it("look behind the car on request, from every view, and level from outside", () => {
    for (const view of ["chase", "high", "onboard"] as const) {
      const camera = lookAtCar(view, new THREE.Euler(), true);
      expect(facing(camera).z).toBeLessThan(-0.8);
    }
    // From outside the car stays in the picture: the camera stands ahead of it.
    expect(lookAtCar("chase", new THREE.Euler(), true).position.z).toBeGreaterThan(25);
    const leaning = lookAtCar("chase", new THREE.Euler(0, 1, 0.3, "YXZ"), true);
    expect(new THREE.Vector3(1, 0, 0).applyQuaternion(leaning.quaternion).y).toBeCloseTo(0);
  });

  it("on board, sit in the car and look down the road", () => {
    const camera = lookAtCar("onboard");
    expect(camera.position.distanceTo(new THREE.Vector3(10, 0.6, 20))).toBeLessThan(1.2);
    expect(facing(camera).z).toBeCloseTo(1);
  });

  it("lean and turn with the car on board, and stay level from behind", () => {
    const attitude = new THREE.Euler(0, Math.PI / 2, 0.3, "YXZ");
    const up = (camera: THREE.Camera): number => new THREE.Vector3(0, 1, 0).applyQuaternion(camera.quaternion).y;
    const onboard = lookAtCar("onboard", attitude);
    expect(facing(onboard).x).toBeCloseTo(1);
    expect(up(onboard)).toBeCloseTo(Math.cos(0.3));
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(lookAtCar("chase", attitude).quaternion);
    expect(right.y).toBeCloseTo(0);
  });
});
