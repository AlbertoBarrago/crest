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

  it("follow the light up and down the hills: the strip it covers leans with it", () => {
    // As the shadow map sees it: how far a place is from the viewer along the light.
    const depth = (along: number, up: number): number => along * shadows.direction.z + up * shadows.direction.y;
    for (const up of [-60, -30, 30, 60]) {
      for (let along = -200; along <= 200; along += 5) {
        if (Math.abs(depth(along, up)) < shadows.halfLength) expect(needsFullTree(0, along, shadows, up)).toBe(true);
      }
    }
  });
});
