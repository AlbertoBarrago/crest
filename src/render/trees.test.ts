import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { needsFullTree } from "./trees";

describe("full trees", () => {
  // A low sun straight ahead, along +Z.
  const shadows = { direction: new THREE.Vector3(0, 0.2, 1).normalize(), halfWidth: 55, halfLength: 140 };

  it("cover every tree that can throw a shadow into the map, seen from a camera behind the car", () => {
    const cameraBehind = 8;
    for (let across = -55; across <= 55; across += 5) {
      for (let along = -140; along <= 140; along += 5) {
        for (const [x, z] of [[0, -cameraBehind], [cameraBehind, 0], [-cameraBehind, 0], [0, cameraBehind]] as const) {
          expect(needsFullTree(across - x, along - z, shadows)).toBe(true);
        }
      }
    }
  });

  it("leave far trees outside the map as pictures", () => {
    expect(needsFullTree(120, 0, shadows)).toBe(false);
    expect(needsFullTree(0, 200, shadows)).toBe(false);
    expect(needsFullTree(0, -200, shadows)).toBe(false);
  });
});
