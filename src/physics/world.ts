import RAPIER from "@dimforge/rapier3d-compat";
import { FIXED_STEP_SECONDS } from "../core/loop";
import { ARENA_BOXES, GROUND_HALF_SIZE, arenaBoxRotation } from "./arena";

/** Loads the Rapier WASM module. Must resolve before any other physics call. */
export async function initPhysics(): Promise<void> {
  await RAPIER.init();
}

/** Creates the physics world with the flat ground and the static boxes of the test arena. */
export function createArenaWorld(): RAPIER.World {
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  world.timestep = FIXED_STEP_SECONDS;

  const groundThickness = 0.5;
  world.createCollider(
    RAPIER.ColliderDesc.cuboid(GROUND_HALF_SIZE, groundThickness, GROUND_HALF_SIZE)
      .setTranslation(0, -groundThickness, 0)
      .setFriction(1),
  );

  for (const box of ARENA_BOXES) {
    const { halfExtents, position } = box;
    world.createCollider(
      RAPIER.ColliderDesc.cuboid(halfExtents.x, halfExtents.y, halfExtents.z)
        .setTranslation(position.x, position.y, position.z)
        .setRotation(arenaBoxRotation(box))
        .setFriction(1),
    );
  }

  return world;
}
