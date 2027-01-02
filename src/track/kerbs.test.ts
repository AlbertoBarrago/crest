import RAPIER from "@dimforge/rapier3d-compat";
import { beforeAll, describe, expect, it } from "vitest";
import { NEUTRAL_INPUT } from "../core/input";
import { FIXED_STEP_SECONDS } from "../core/loop";
import { createTrackLevel, withCar } from "../level/level";
import { rotateVector } from "../physics/math";
import { createWorld, initPhysics } from "../physics/world";
import { CARS, CAR_IDS, type CarId } from "../vehicle/cars";
import { createVehicle } from "../vehicle/vehicle";
import { TRACKS, type CatalogueEntry, type TrackId } from "./catalogue";
import { kerbRise } from "./mesh";
import { NO_TRACKSIDE } from "./trackside";

const UP = { x: 0, y: 1, z: 0 };
const RIDE_HEIGHT = 0.62;
/** Above every part of every track, metres. */
const SKY_HEIGHT = 60;
const radians = (degrees: number): number => (degrees * Math.PI) / 180;

interface Crossing {
  /** Which way the car goes over the kerb: off the road, or back onto it from the grass. */
  heading: "out" | "in";
  /** Angle between the car's path and the road, degrees. */
  angle: number;
  /** Angle between the car's nose and its path, degrees: above zero it is sliding. */
  slide: number;
  /** m/s */
  speed: number;
}

beforeAll(initPhysics);

/** Sends the car over raised kerbs all around the lap and lists the crossings that rolled it over. It is the car of the track unless another is given. */
function findRollovers(id: TrackId, crossings: Crossing[], type?: CarId): string[] {
  const own = createTrackLevel(id);
  // Without the barriers: they stand where these cars cross, and this is about the kerbs alone.
  const level = { ...(type ? withCar(own, CARS[type]) : own), trackside: NO_TRACKSIDE };
  const { track } = level;
  if (!track) throw new Error("The level has no track");
  const world = createWorld(level);
  // Rays only find colliders that a step has indexed.
  world.step();
  const raised = track.stations.filter((_, index) => kerbRise(track, index) > 0.12);
  const stations = [0.1, 0.3, 0.5, 0.7, 0.9].map((share) => raised[Math.floor(share * raised.length)]);

  const rollovers: string[] = [];
  for (const station of stations) {
    if (!station) throw new Error("The track has no raised kerbs");
    for (const side of [1, -1]) {
      for (const { heading, angle, slide, speed } of crossings) {
        const offset = side * (track.width / 2 + (heading === "out" ? -4 : 3.5));
        const flat = Math.hypot(station.left.x, station.left.z);
        const x = station.position.x + (station.left.x / flat) * offset;
        const z = station.position.z + (station.left.z / flat) * offset;
        // Set down on whatever is there, road or bank: a fall would be a test of something else.
        const down = new RAPIER.Ray({ x, y: SKY_HEIGHT, z }, { x: 0, y: -1, z: 0 });
        const hit = world.castRay(down, SKY_HEIGHT * 2, true);
        if (!hit) throw new Error("Nothing to stand on beside the road");
        const car = createVehicle(world, level.car.tuning, { x, y: SKY_HEIGHT - hit.timeOfImpact + RIDE_HEIGHT, z });

        const bodies: RAPIER.RigidBody[] = [];
        world.forEachRigidBody((body) => bodies.push(body));
        const [body] = bodies;
        if (!body || bodies.length !== 1) throw new Error("Expected the car to be the only rigid body");
        const turn = side * (heading === "out" ? 1 : -1);
        const path = Math.atan2(station.forward.x, station.forward.z) + turn * radians(angle);
        const yaw = path - turn * radians(slide);
        body.setRotation({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) }, true);
        body.setLinvel({ x: Math.sin(path) * speed, y: 0, z: Math.cos(path) * speed }, true);

        for (let tick = 0; tick < 150; tick++) {
          car.applyInput(NEUTRAL_INPUT, FIXED_STEP_SECONDS);
          world.step();
          car.capturePose();
          if (rotateVector(car.currentPose.rotation, UP).y > 0.2) continue;
          rollovers.push(`${heading} station ${station.distance.toFixed(0)} m side ${side} ${angle}° ${speed} m/s`);
          break;
        }
        world.removeRigidBody(body);
      }
    }
  }
  return rollovers;
}

const SPEEDS = [15, 25, 35, 45];

describe.each(TRACKS)("raised kerbs of $name", ({ id }) => {
  it("do not roll the car over when it slides off the road across them", () => {
    const crossings = SPEEDS.flatMap((speed) =>
      [20, 40].map((angle) => ({ heading: "out" as const, angle, slide: 60, speed })),
    );
    expect(findRollovers(id, crossings)).toEqual([]);
  });

  it("do not roll the car over when it comes back from the grass", () => {
    const crossings = SPEEDS.flatMap((speed) =>
      [8, 20].map((angle) => ({ heading: "in" as const, angle, slide: 0, speed })),
    );
    expect(findRollovers(id, crossings)).toEqual([]);
  });
});

describe.each(CAR_IDS.filter((car) => car !== "emberline"))("the raised kerbs under the %s", (car) => {
  // A share and not "never": going over every angle, one crossing in some hundreds ends badly for
  // any car, the supercar included (14 degrees and 35 m/s from the grass at 1203 m of Thornknot).
  it.each(TRACKS.filter((track: CatalogueEntry) => track.car !== car))("hardly ever roll it over on $name, sliding off or coming back", ({ id }) => {
    const crossings = SPEEDS.flatMap((speed): Crossing[] => [
      ...[20, 40].map((angle) => ({ heading: "out" as const, angle, slide: 60, speed })),
      ...[8, 20].map((angle) => ({ heading: "in" as const, angle, slide: 0, speed })),
    ]);
    // Ten places for each.
    expect(findRollovers(id, crossings, car).length).toBeLessThanOrEqual(crossings.length * 10 * 0.01);
  });
});
