import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { placeTag } from "./nameTags";

/** At the origin, 2 m up, looking along +Z like a car: +X is on the left of the picture. */
const camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 1000);
camera.position.set(0, 2, 0);
camera.lookAt(0, 2, 10);
camera.updateMatrixWorld();

describe("the place of a name", () => {
  it("is over the car, on its side of the picture", () => {
    const ahead = placeTag({ x: 0, y: 0.5, z: 20 }, camera)!;
    expect(ahead.x).toBeCloseTo(0.5);
    expect(placeTag({ x: 4, y: 0.5, z: 20 }, camera)!.x).toBeLessThan(0.45);
    // Higher up the picture than the car itself.
    const car = new THREE.Vector3(0, 0.5, 20).project(camera);
    expect(ahead.y).toBeLessThan((1 - car.y) / 2);
  });

  it("is nowhere for a car behind the camera or out of the picture", () => {
    expect(placeTag({ x: 0, y: 0.5, z: -20 }, camera)).toBeNull();
    expect(placeTag({ x: 60, y: 0.5, z: 20 }, camera)).toBeNull();
  });

  it("fades with the distance until it is gone", () => {
    const opacity = [20, 60, 120, 180].map((z) => placeTag({ x: 0, y: 0.5, z }, camera)!.opacity);
    expect(opacity[0]).toBe(1);
    expect(opacity[1]).toBe(1);
    expect(opacity[2]).toBeLessThan(1);
    expect(opacity[3]).toBeLessThan(opacity[2]!);
    expect(placeTag({ x: 0, y: 0.5, z: 220 }, camera)).toBeNull();
  });
});
