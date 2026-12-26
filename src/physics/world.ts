import RAPIER from "@dimforge/rapier3d-compat";
import { FIXED_STEP_SECONDS } from "../core/loop";
import type { Level } from "../level/level";
import { buildBarrierBlocks } from "../track/barrierBlocks";
import { buildTrackMesh, mergeMeshes, type MeshData } from "../track/mesh";
import { arenaBoxRotation } from "./arena";

/** Loads the Rapier WASM module. Must resolve before any other physics call. */
export async function initPhysics(): Promise<void> {
  await RAPIER.init();
}

/** Rapier's collision groups: what a collider is in the upper 16 bits, what it meets in the lower. */
const EVERYTHING = 0xffff;
const BARRIER = 0x0002;
const groups = (is: number, meets: number): number => ((is << 16) | meets) >>> 0;
const BARRIER_GROUPS = groups(BARRIER, EVERYTHING);
/**
 * What the wheels' rays may stand on: anything but a barrier. The bodywork leaning on one sinks
 * into it a little, and a ray starting inside a block would read as a spring crushed flat.
 */
export const WHEEL_RAY_GROUPS = groups(EVERYTHING, EVERYTHING & ~BARRIER);

/** Low, so that a car leaning on a barrier slides along it instead of being spun round by it. */
const BARRIER_FRICTION = 0.1;

function addTriangleMesh(world: RAPIER.World, mesh: MeshData): void {
  // The car's wheels are rays, but its bodywork is a box: unless internal edges are fixed, a box
  // sliding over the seam between two triangles can catch on it as if it were a step. The flag
  // also merges vertices at the same position, so the seams between strips (road to shoulder,
  // end of lap to start) are internal too, as long as the strips are in one mesh.
  const flags = RAPIER.TriMeshFlags.FIX_INTERNAL_EDGES;
  world.createCollider(RAPIER.ColliderDesc.trimesh(mesh.positions, mesh.indices, flags).setFriction(1));
}

/** Creates the physics world for a level: its ground, its static boxes, its track and the barriers beside it, if any. */
export function createWorld(level: Level): RAPIER.World {
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  world.timestep = FIXED_STEP_SECONDS;

  const groundThickness = 0.5;
  const { halfSize } = level.ground;
  world.createCollider(
    RAPIER.ColliderDesc.cuboid(halfSize, groundThickness, halfSize)
      .setTranslation(0, -groundThickness, 0)
      .setFriction(1),
  );

  for (const box of level.boxes) {
    const { halfExtents, position } = box;
    world.createCollider(
      RAPIER.ColliderDesc.cuboid(halfExtents.x, halfExtents.y, halfExtents.z)
        .setTranslation(position.x, position.y, position.z)
        .setRotation(arenaBoxRotation(box))
        .setFriction(1),
    );
  }

  if (level.track) {
    const mesh = buildTrackMesh(level.track);
    addTriangleMesh(world, mergeMeshes(mergeMeshes(mesh.road, mesh.shoulders), mesh.kerbs));
  }

  for (const block of buildBarrierBlocks(level.trackside)) {
    const shape = RAPIER.ColliderDesc.convexHull(new Float32Array(block.flatMap(({ x, y, z }) => [x, y, z])));
    if (!shape) throw new Error("A barrier block has no volume");
    world.createCollider(shape.setFriction(BARRIER_FRICTION).setCollisionGroups(BARRIER_GROUPS));
  }

  return world;
}
