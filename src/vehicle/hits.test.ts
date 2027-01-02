import type RAPIER from "@dimforge/rapier3d-compat";
import { beforeAll, describe, expect, it } from "vitest";
import { NEUTRAL_INPUT } from "../core/input";
import { FIXED_STEP_SECONDS } from "../core/loop";
import { ARENA_LEVEL, createTrackLevel } from "../level/level";
import { createWorld, initPhysics } from "../physics/world";
import { NO_HITS, stepHits } from "./hits";
import { DEFAULT_TUNING } from "./tuning";
import { createVehicle } from "./vehicle";

const point = { x: 1, y: 0, z: 2 };
const TICK = FIXED_STEP_SECONDS;

/** The state after these knocks, one per tick, 0 for a tick without one. */
const after = (impacts: number[], from = NO_HITS) =>
  impacts.reduce((state, impact) => stepHits(state, impact > 0 ? { impact, point } : null, TICK), from);

describe("hits", () => {
  it("do not count leaning on a barrier", () => {
    expect(after([0.5, 0.5, 0.5, 0]).count).toBe(0);
  });

  it("are one, with its whole strength, for a crash spread over some ticks", () => {
    expect(after([3, 4, 8, 0, 0])).toMatchObject({ count: 1, impact: 15 });
    expect(after([8, 0])).toMatchObject({ count: 1, impact: 8 });
  });

  it("are not repeated by the rattle that follows, but are by a harder one", () => {
    const crash = after([9, 0]);
    expect(after([0, 4, 0], crash).count).toBe(1);
    expect(after([0, 12, 0], crash)).toMatchObject({ count: 2, impact: 12 });
  });

  it("count again after a moment, however light", () => {
    const calm = after(Array<number>(20).fill(0), after([9, 0]));
    expect(after([2, 0], calm)).toMatchObject({ count: 2, impact: 2 });
  });
});

describe("the car", () => {
  beforeAll(initPhysics);

  const bodiesOf = (world: RAPIER.World): RAPIER.RigidBody[] => {
    const bodies: RAPIER.RigidBody[] = [];
    world.forEachRigidBody((body) => bodies.push(body));
    return bodies;
  };

  it("feels a crash into another car at its nose, and the other at its tail", () => {
    const world = createWorld({ ...ARENA_LEVEL, boxes: [] });
    const cars = [0, 1].map(() => createVehicle(world, structuredClone(DEFAULT_TUNING), ARENA_LEVEL.spawn));
    cars[0]?.place({ x: 0, y: 0.7, z: -60 }, 0);
    cars[1]?.place({ x: 0, y: 0.7, z: -50 }, 0);
    bodiesOf(world)[0]?.setLinvel({ x: 0, y: 0, z: 20 }, true);
    for (let tick = 0; tick < 60; tick++) {
      for (const car of cars) car.applyInput(NEUTRAL_INPUT, TICK);
      world.step();
      for (const car of cars) car.capturePose();
    }
    const [rammer, rammed] = cars.map((car) => car.currentPose);
    expect(rammer?.hits).toBeGreaterThan(0);
    expect(rammed?.hits).toBeGreaterThan(0);
    // Two cars of the same weight share the speed between them.
    expect(rammer?.hitImpact).toBeGreaterThan(5);
    expect(rammer?.hitImpact).toBeLessThan(15);
    expect(rammer?.hitPoint.z).toBeGreaterThan(1.5);
    expect(rammed?.hitPoint.z).toBeLessThan(-1.5);
    world.free();
  });

  it.each([false, true])("feels a wall once, on the side it is on and as hard as it is (looking ahead: %s)", (lookingAhead) => {
    const level = createTrackLevel("circuit");
    const world = createWorld(level);
    const wall = level.trackside.walls[0];
    const target = wall?.points[Math.floor(wall.points.length / 2)];
    if (!wall || !target) throw new Error("The circuit has no walls");
    const car = createVehicle(world, structuredClone(DEFAULT_TUNING), level.spawn);
    car.expectCrash(lookingAhead);
    const [body] = bodiesOf(world);
    // Where a tick leaves the car just before the contact decides how the physics shares it out.
    for (const [attempt, distance] of [1.6, 1.8, 2, 2.2, 2.5].entries()) {
      const { toRoad } = target;
      car.place({ x: target.x + toRoad.x * distance, y: target.y + 0.8, z: target.z + toRoad.z * distance }, target.heading);
      body?.setLinvel({ x: -toRoad.x * 15, y: 0, z: -toRoad.z * 15 }, true);
      for (let tick = 0; tick < 40; tick++) {
        car.applyInput(NEUTRAL_INPUT, TICK);
        world.step();
        car.capturePose();
      }
      const { hits, hitImpact, hitPoint } = car.currentPose;
      expect(hits, `from ${distance} m`).toBe(attempt + 1);
      expect(hitImpact, `from ${distance} m`).toBeGreaterThan(8);
      // A barrier on the left of the road is on the car's left, +X.
      expect(Math.sign(hitPoint.x)).toBe(wall.side);
    }
    world.free();
  });

  it("takes driving, a jump and the landing for no hit", () => {
    const world = createWorld(ARENA_LEVEL);
    const car = createVehicle(world, structuredClone(DEFAULT_TUNING), ARENA_LEVEL.spawn);
    for (let tick = 0; tick < 420; tick++) {
      car.applyInput({ ...NEUTRAL_INPUT, throttle: tick < 300 ? 1 : 0, brake: tick < 300 ? 0 : 1 }, TICK);
      world.step();
      car.capturePose();
    }
    expect(car.currentPose.landings).toBeGreaterThan(0);
    expect(car.currentPose.hits).toBe(0);
    world.free();
  });
});
