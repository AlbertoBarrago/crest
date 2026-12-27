import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { placeMirrorCamera } from "./mirror";

describe("the rear-view mirror", () => {
  it("looks back along the road from the tail of the car, whichever way it is heading", () => {
    for (const heading of [0, 1, Math.PI, -2]) {
      const car = new THREE.Object3D();
      car.position.set(10, 0.6, 20);
      car.quaternion.setFromAxisAngle(new THREE.Vector3(0, 1, 0), heading);
      const camera = new THREE.PerspectiveCamera();
      placeMirrorCamera(camera, car);

      const ahead = new THREE.Vector3(0, 0, 1).applyQuaternion(car.quaternion);
      expect(camera.getWorldDirection(new THREE.Vector3()).dot(ahead)).toBeLessThan(-0.99);
      expect(camera.position.clone().sub(car.position).dot(ahead)).toBeLessThan(-1.5);
    }
  });

  it("leans and pitches with the car it is fixed to", () => {
    const car = new THREE.Object3D();
    car.quaternion.setFromEuler(new THREE.Euler(0.2, 1, 0.3, "YXZ"));
    const camera = new THREE.PerspectiveCamera();
    placeMirrorCamera(camera, car);
    const across = (object: THREE.Object3D): THREE.Vector3 => new THREE.Vector3(1, 0, 0).applyQuaternion(object.quaternion);
    expect(across(camera).dot(across(car))).toBeCloseTo(1);
  });
});
