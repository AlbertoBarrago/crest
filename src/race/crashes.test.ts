import RAPIER from "@dimforge/rapier3d-compat";
import { beforeAll, expect, it } from "vitest";
import { NEUTRAL_INPUT } from "../core/input";
import { FIXED_STEP_SECONDS } from "../core/loop";
import { ARENA_LEVEL } from "../level/level";
import { createWorld, initPhysics } from "../physics/world";
import { DEFAULT_TUNING } from "../vehicle/tuning";
import { createVehicle } from "../vehicle/vehicle";
import { foreseeCrashes } from "./crashes";

beforeAll(initPhysics);

/** Drives one car into another from several distances. Returns how many times it came out on the far side. */
function passedThrough(speed: number, otherSpeed: number, otherHeading: number): number {
  const world = createWorld({ ...ARENA_LEVEL, boxes: [] });
  const cars = [0, 1].map(() => createVehicle(world, structuredClone(DEFAULT_TUNING), ARENA_LEVEL.spawn));
  const bodies: RAPIER.RigidBody[] = [];
  world.forEachRigidBody((body) => bodies.push(body));
  const [rammer, rammed] = bodies;
  if (!rammer || !rammed || bodies.length !== 2) throw new Error("Expected two cars and nothing else");
  let passed = 0;
  // Where a tick leaves the cars just before the contact decides how deep the next one puts them.
  for (let attempt = 0; attempt < 12; attempt++) {
    cars[0]?.place({ x: 0, y: 0.7, z: -60 }, 0);
    cars[1]?.place({ x: 0.4, y: 0.7, z: -40 + attempt * 0.11 }, otherHeading);
    rammer.setLinvel({ x: 0, y: 0, z: speed }, true);
    rammed.setLinvel({ x: 0, y: 0, z: otherSpeed }, true);
    for (let tick = 0; tick < 50; tick++) {
      foreseeCrashes(cars, FIXED_STEP_SECONDS);
      for (const car of cars) car.applyInput(NEUTRAL_INPUT, FIXED_STEP_SECONDS);
      world.step();
      for (const car of cars) car.capturePose();
      const [a, b] = [rammer.translation(), rammed.translation()];
      if (a.z > b.z && Math.abs(a.x - b.x) < 1.3 && Math.abs(a.y - b.y) < 0.6) {
        passed++;
        break;
      }
    }
  }
  world.free();
  return passed;
}

it.each([
  ["into a parked car", 60, 0, 0],
  ["into the side of one", 80, 0, Math.PI / 2],
  ["head on", 60, -60, Math.PI],
])("no car passes through another: %s", (_, speed, otherSpeed, heading) => {
  expect(passedThrough(speed, otherSpeed, heading)).toBe(0);
});
