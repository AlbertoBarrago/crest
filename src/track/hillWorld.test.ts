import RAPIER from "@dimforge/rapier3d-compat";
import { beforeAll, describe, expect, it } from "vitest";
import { NEUTRAL_INPUT } from "../core/input";
import { FIXED_STEP_SECONDS } from "../core/loop";
import { createLevel, type Level } from "../level/level";
import { rotateVector, type Quat, type Vec3 } from "../physics/math";
import { createWorld, initPhysics } from "../physics/world";
import { createDriver, surveyRoad } from "../race/driver";
import { DEFAULT_TUNING } from "../vehicle/tuning";
import { createVehicle, type Vehicle } from "../vehicle/vehicle";
import { LAID_TO } from "./bank";
import { HILLY_TRACKS, TEST_HILLS } from "./testHills";
import type { Station, Track } from "./track";
import { NO_TRACKSIDE } from "./trackside";

const SKY = 300;
const SIDES = [1, -1] as const;

beforeAll(initPhysics);

const normalize = ({ x, y, z }: Vec3): Vec3 => {
  const length = Math.hypot(x, y, z);
  return { x: x / length, y: y / length, z: z / length };
};
const cross = (a: Vec3, b: Vec3): Vec3 => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x });

/** Height of the ground, not of a car on it. Off the edges between triangles, where a ray can slip through. */
function solidAt(world: RAPIER.World, x: number, z: number): number {
  const heights = [0.0013, 0.0031].map((nudge) => {
    const ray = new RAPIER.Ray({ x: x + nudge, y: SKY, z: z + nudge * 0.7 }, { x: 0, y: -1, z: 0 });
    const hit = world.castRay(ray, SKY * 2, true, RAPIER.QueryFilterFlags.ONLY_FIXED);
    return hit ? SKY - hit.timeOfImpact : -Infinity;
  });
  return Math.max(...heights);
}

const horizontal = ({ forward, left }: Station): { ahead: Vec3; toLeft: Vec3 } => ({
  ahead: normalize({ ...forward, y: 0 }),
  toLeft: normalize({ ...left, y: 0 }),
});

/** Metres from the edge of the road, negative on it. */
function besideRoad(track: Track, x: number, z: number): number {
  let closest = Infinity;
  for (const { position } of track.stations) closest = Math.min(closest, (position.x - x) ** 2 + (position.z - z) ** 2);
  return Math.sqrt(closest) - track.width / 2;
}

describe.each(HILLY_TRACKS)("the world of $name", ({ name, definition }) => {
  const level = { ...createLevel(name, definition), trackside: NO_TRACKSIDE };
  const { track, land } = level;
  const { grid, rim, surfaceAt } = land!.terrain!;

  it("is solid where the land, the banks and the road say they are", () => {
    const world = createWorld(level);
    const size = { x: (grid.columns - 1) * grid.cell, z: (grid.rows - 1) * grid.cell };
    const gaps: number[] = [];
    const check = (x: number, z: number): void => {
      // The kerbs stand on the road and are no part of its surface.
      if (Math.abs(besideRoad(track!, x, z)) < 1.5) return;
      gaps.push(Math.abs(solidAt(world, x, z) - surfaceAt(x, z)));
    };
    // All over the land, and a little beyond its border.
    for (let across = -0.05; across < 1.05; across += 0.0137) {
      for (let along = -0.05; along < 1.05; along += 0.0171) {
        check(grid.x0 + across * size.x, grid.z0 + along * size.z);
      }
    }
    for (const station of track!.stations) {
      const { toLeft } = horizontal(station);
      for (let out = -track!.width / 2 - 24; out <= track!.width / 2 + 24; out += 1.7) {
        check(station.position.x + toLeft.x * out, station.position.z + toLeft.z * out);
      }
    }
    expect(gaps.length).toBeGreaterThan(5000);
    expect(Math.max(...gaps)).toBeLessThan(0.05);
    expect(solidAt(world, grid.x0 - 500, grid.z0 - 500)).toBeCloseTo(rim, 3);
  });
});

/** Rotation of a car with its roof along `up`, its nose as near `ahead` as that allows. */
function standing(up: Vec3, ahead: Vec3): Quat {
  const x = normalize(cross(up, ahead));
  const z = cross(x, up);
  const quat = { x: up.z - z.y, y: z.x - x.z, z: x.y - up.x, w: 1 + x.x + up.y + z.z };
  const length = Math.hypot(quat.x, quat.y, quat.z, quat.w);
  return { x: quat.x / length, y: quat.y / length, z: quat.z / length, w: quat.w / length };
}

/** Puts a car down on the slope at a place, and sets it going along it. */
function sendOff(world: RAPIER.World, x: number, z: number, heading: Vec3, speed: number): { car: Vehicle; body: RAPIER.RigidBody } {
  const up = normalize({
    x: solidAt(world, x - 1, z) - solidAt(world, x + 1, z),
    y: 2,
    z: solidAt(world, x, z - 1) - solidAt(world, x, z + 1),
  });
  const car = createVehicle(world, DEFAULT_TUNING, { x: x + up.x * 0.56, y: solidAt(world, x, z) + up.y * 0.56, z: z + up.z * 0.56 });
  const bodies: RAPIER.RigidBody[] = [];
  world.forEachRigidBody((body) => bodies.push(body));
  const body = bodies[0]!;
  const along = cross(normalize(cross(up, heading)), up);
  body.setRotation(standing(up, heading), true);
  body.setLinvel({ x: along.x * speed, y: along.y * speed, z: along.z * speed }, true);
  return { car, body };
}

/** The same land as if it had no road: no bank, and nothing sunk. */
function withoutRoad(level: Level): Level {
  const { heightAt, terrain } = level.land!;
  const { grid, rim } = terrain!;
  const heights = grid.heights.map((_, vertex) => {
    const column = vertex % grid.columns;
    const row = (vertex - column) / grid.columns;
    const atBorder = column === grid.columns - 1 || row === grid.rows - 1;
    return atBorder ? rim : heightAt(grid.x0 + column * grid.cell, grid.z0 + row * grid.cell);
  });
  // No level of the game is like this, land without a track: the type rightly knows of none.
  return { ...level, track: null, land: { heightAt, terrain: { ...terrain!, grid: { ...grid, heights } } } } as unknown as Level;
}

describe.each(HILLY_TRACKS)("the edge of the banks of $name, where they give way to the land", ({ name, definition }) => {
  const level = { ...createLevel(name, definition), trackside: NO_TRACKSIDE };
  const track = level.track!;

  it("does not throw a car that crosses it, out or back in, at any angle", () => {
    const PLACES = 12;
    const seam = track.width / 2 + LAID_TO;
    const [world, bare] = [createWorld(level), createWorld(withoutRoad(level))];
    /** The hardest a car is pushed up near the edge, m/s in one tick, and whether it stayed on its wheels. */
    const drive = (on: RAPIER.World, x: number, z: number, heading: Vec3, speed: number): { kick: number; rolled: boolean } => {
      const { car, body } = sendOff(on, x, z, heading, speed);
      let kick = 0;
      let uprightness = 1;
      let rising = body.linvel().y;
      for (let tick = 0; tick < 60; tick++) {
        car.applyInput({ ...NEUTRAL_INPUT, throttle: 0.5 }, FIXED_STEP_SECONDS);
        on.step();
        car.capturePose();
        const now = body.linvel().y;
        const { position, rotation } = car.currentPose;
        // The first ticks are the springs taking the weight. Elsewhere it may meet a banked road, or a jump.
        if (tick > 5 && Math.abs(besideRoad(track, position.x, position.z) - LAID_TO) < 3) kick = Math.max(kick, now - rising);
        rising = now;
        uprightness = Math.min(uprightness, rotateVector(rotation, { x: 0, y: 1, z: 0 }).y);
      }
      on.removeRigidBody(body);
      return { kick, rolled: uprightness < 0.3 };
    };

    /** What the edge adds to what the hillside itself does to the same car: at speed a hollow alone can give two metres a second. */
    const added: number[] = [];
    const rolled: string[] = [];
    for (let place = 0; place < PLACES; place++) {
      const station = track.stations[Math.floor(((place + 0.5) / PLACES) * track.stations.length)]!;
      const { ahead, toLeft } = horizontal(station);
      for (const side of SIDES) {
        for (const way of [1, -1]) {
          for (const speed of [20, 35, 50]) {
            for (const degrees of [5, 15, 40]) {
              const angle = (degrees * Math.PI) / 180;
              const sideways = side * way * Math.sin(angle);
              const heading = { x: ahead.x * Math.cos(angle) + toLeft.x * sideways, y: 0, z: ahead.z * Math.cos(angle) + toLeft.z * sideways };
              // Less than half a second away from the edge.
              const from = side * (seam - way * Math.min(14, Math.max(1.2, Math.sin(angle) * speed * 0.4)));
              const [x, z] = [station.position.x + toLeft.x * from, station.position.z + toLeft.z * from];
              const crossing = drive(world, x, z, heading, speed);
              if (crossing.rolled) rolled.push(`${Math.round(station.distance)} m, side ${side}, way ${way}, ${speed} m/s, ${degrees} degrees`);
              added.push(crossing.kick - drive(bare, x, z, heading, speed).kick);
            }
          }
        }
      }
    }
    expect(rolled).toEqual([]);
    expect(Math.max(...added)).toBeLessThan(1);
  });
});

describe("the test hills", () => {
  const level = { ...createLevel("test hills", TEST_HILLS), trackside: NO_TRACKSIDE };
  const track = level.track!;

  it("are a lap that the driver of the game can drive, up and down the hill", () => {
    const world = createWorld(level);
    const car = createVehicle(world, level.car.tuning, level.spawn);
    const driver = createDriver(surveyRoad(track, level.car), { pace: 1, bias: 0 });
    driver.reset(track.stations.length - 3);
    const seen = new Set<number>();
    let furthest = 0;
    for (let tick = 0; tick < 60 * 60 && seen.size < track.stations.length * 0.98; tick++) {
      car.applyInput(driver.drive(car.currentPose, [], FIXED_STEP_SECONDS), FIXED_STEP_SECONDS);
      world.step();
      car.capturePose();
      const { x, z } = car.currentPose.position;
      let closest = Infinity;
      track.stations.forEach(({ position }, index) => {
        const away = Math.hypot(position.x - x, position.z - z);
        if (away < 3 + track.width / 2) seen.add(index);
        closest = Math.min(closest, away);
      });
      furthest = Math.max(furthest, closest);
    }
    expect(seen.size).toBeGreaterThanOrEqual(track.stations.length * 0.98);
    expect(furthest).toBeLessThan(track.width / 2 + 2);
  });
});
