import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { createHills } from "./scenery";

describe("hills", () => {
  it("show their near slope from inside the ring, down to the ground", () => {
    const hills = createHills({ x: 40, z: -25 }, 300);
    hills.updateMatrixWorld(true);
    // Just above the ground: only the foot of the near slope is this low. Rays skip culled faces.
    const eye = new THREE.Vector3(40, 1, -25);
    for (let step = 0; step < 32; step++) {
      const turn = ((step + 0.3) / 32) * Math.PI * 2;
      const ray = new THREE.Raycaster(eye, new THREE.Vector3(Math.cos(turn), 0, Math.sin(turn)));
      const hit = ray.intersectObject(hills)[0];
      expect(hit?.distance).toBeGreaterThan(500);
      expect(hit?.distance).toBeLessThan(560);
    }
  });
});
