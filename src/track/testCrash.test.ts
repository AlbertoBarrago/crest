import RAPIER from "@dimforge/rapier3d-compat";
import { beforeAll, describe, expect, it } from "vitest";
import { initPhysics } from "../physics/world";
import { standingHeight } from "./testCrash";

beforeAll(initPhysics);

const BANK_HEIGHT = 5;

/** A sloping sheet of triangles, skewed and far from the origin like a stretch of track, over flat ground at 0. */
function bankOverGround(): { world: RAPIER.World; onEdges: { x: number; z: number }[] } {
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  world.createCollider(RAPIER.ColliderDesc.cuboid(1000, 0.5, 1000).setTranslation(0, -0.5, 0));
  const SIDE = 30;
  const corner = (row: number, column: number): { x: number; y: number; z: number } => ({
    x: 240.13 + column * 7.913 + row * 0.377,
    y: BANK_HEIGHT + row * 0.061 + column * 0.217,
    z: 210.57 + row * 2.071 - column * 0.611,
  });
  const vertices: number[] = [];
  const indices: number[] = [];
  const onEdges: { x: number; z: number }[] = [];
  for (let row = 0; row < SIDE; row++) {
    for (let column = 0; column < SIDE; column++) {
      const { x, y, z } = corner(row, column);
      vertices.push(x, y, z);
      if (row === SIDE - 1 || column === SIDE - 1) continue;
      const first = row * SIDE + column;
      indices.push(first, first + SIDE, first + 1, first + 1, first + SIDE, first + SIDE + 1);
      // The diagonal the two triangles share.
      const [from, to] = [corner(row, column + 1), corner(row + 1, column)];
      for (let share = 0.01; share < 1; share += 0.01) {
        onEdges.push({ x: from.x + (to.x - from.x) * share, z: from.z + (to.z - from.z) * share });
      }
    }
  }
  world.createCollider(RAPIER.ColliderDesc.trimesh(new Float32Array(vertices), new Uint32Array(indices), RAPIER.TriMeshFlags.FIX_INTERNAL_EDGES));
  // Rays only find colliders that a step has indexed.
  world.step();
  return { world, onEdges };
}

describe("where a test puts a car down", () => {
  it("is on top of the bank, also where a single ray slips between two of its triangles", () => {
    const { world, onEdges } = bankOverGround();
    const slipped = onEdges.filter(({ x, z }) => {
      const hit = world.castRay(new RAPIER.Ray({ x, y: 60, z }, { x: 0, y: -1, z: 0 }), 120, true);
      return !hit || 60 - hit.timeOfImpact < BANK_HEIGHT - 1;
    });
    // Without any, this test would show nothing.
    expect(slipped.length).toBeGreaterThan(0);
    const under = onEdges.filter(({ x, z }) => standingHeight(world, x, z) < BANK_HEIGHT - 0.01);
    expect(under).toEqual([]);
  });
});
