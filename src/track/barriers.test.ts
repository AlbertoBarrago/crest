import RAPIER from "@dimforge/rapier3d-compat";
import { beforeAll, describe, expect, it } from "vitest";
import { NEUTRAL_INPUT, type DriveInput } from "../core/input";
import { FIXED_STEP_SECONDS } from "../core/loop";
import { createCircuitLevel } from "../level/level";
import { rotateVector } from "../physics/math";
import { createWorld, initPhysics } from "../physics/world";
import { DEFAULT_TUNING } from "../vehicle/tuning";
import { createVehicle } from "../vehicle/vehicle";
import type { Barrier } from "./trackside";

const RIDE_HEIGHT = 0.62;
/** Room between the car and the line of the barrier when it sets off, metres: clear of tyres in front of a rail. */
const ROOM = 1.6;
/** From the line of the barrier to a car on the road: room for the bank and the kerb to upset it on the way. */
const ON_THE_ROAD = 9;
const { halfWidth, halfLength } = DEFAULT_TUNING.chassis;
const radians = (degrees: number): number => (degrees * Math.PI) / 180;

beforeAll(initPhysics);

interface Impact {
  name: string;
  /** Furthest the car's centre got past the line of the barrier, metres. Negative: it stayed on the road's side. */
  past: number;
  /** Lowest Y of the car's up axis. */
  uprightness: number;
  /** Speed left one second after setting off, as a share of the speed before. */
  speedKept: number;
  /** Largest gain of speed in one tick, m/s. */
  kick: number;
  /** How far the car ends up from where it was at `LEAVE_TICK`, metres. */
  moved: number;
}

/** When a driver who crashed gives up on going forward and tries to reverse out. */
const LEAVE_TICK = 120;
/** What the driver does, tick by tick. `into` is the steering towards the barrier. */
type Driver = (tick: number, into: number) => Partial<DriveInput>;
interface CrashOptions {
  /** Beside the barrier, on the road well away from it, or before its beginning. */
  where?: "along" | "road" | "beginning";
  driver?: Driver;
  ticks?: number;
}

/**
 * Sends a car into every barrier of a kind, at every speed and angle given: at three places along it,
 * from the road, or into its beginning, driving along the line it stands on.
 */
function crash(kind: "guardrails" | "walls" | "tyres", speeds: number[], angles: number[], { where = "along", driver = () => ({}), ticks = 120 }: CrashOptions = {}): Impact[] {
  const level = createCircuitLevel();
  const world = createWorld(level);
  // Rays only find colliders that a step has indexed.
  world.step();
  const barriers: Barrier[] =
    kind === "tyres" ? level.trackside.tyres.map(({ side, stacks }) => ({ side, points: stacks })) : level.trackside[kind];
  const impacts: Impact[] = [];
  for (const { side, points } of barriers) {
    for (const share of where === "beginning" ? [0] : [0.3, 0.5, 0.7]) {
      const target = points[Math.floor(points.length * share)];
      if (!target) throw new Error("A barrier without points");
      for (const speed of speeds) {
        for (const angle of angles) {
          // Along the road, turned towards the barrier: left is a positive turn.
          const yaw = target.heading + side * radians(angle);
          const out = ROOM + halfWidth * Math.cos(radians(angle)) + halfLength * Math.sin(radians(angle));
          // For the beginning: far enough back to be clear of it, and on the outer half of the car.
          const [across, back] = where === "beginning" ? [0.6, 14] : [where === "road" ? ON_THE_ROAD : out, 0];
          const x = target.x + target.toRoad.x * across - Math.sin(target.heading) * back;
          const z = target.z + target.toRoad.z * across - Math.cos(target.heading) * back;
          const hit = world.castRay(new RAPIER.Ray({ x, y: 60, z }, { x: 0, y: -1, z: 0 }), 120, true);
          if (!hit) throw new Error("Nothing to stand on beside the barrier");
          const car = createVehicle(world, DEFAULT_TUNING, { x, y: 60 - hit.timeOfImpact + RIDE_HEIGHT, z });
          const bodies: RAPIER.RigidBody[] = [];
          world.forEachRigidBody((body) => bodies.push(body));
          const [body] = bodies;
          if (!body || bodies.length !== 1) throw new Error("Expected the car to be the only rigid body");
          body.setRotation({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) }, true);
          body.setLinvel({ x: Math.sin(yaw) * speed, y: 0, z: Math.cos(yaw) * speed }, true);

          let past = -Infinity;
          let uprightness = 1;
          let speedKept = 0;
          let kick = 0;
          let speedBefore = speed;
          let left = { x, z };
          for (let tick = 0; tick < ticks; tick++) {
            car.applyInput({ ...NEUTRAL_INPUT, ...driver(tick, -side) }, FIXED_STEP_SECONDS);
            world.step();
            car.capturePose();
            const { position, rotation } = car.currentPose;
            const nearest = points.reduce((best, point) =>
              Math.hypot(point.x - position.x, point.z - position.z) < Math.hypot(best.x - position.x, best.z - position.z) ? point : best,
            );
            // Beyond its end there is no barrier to get past.
            if (nearest !== points[points.length - 1]) past = Math.max(past, -((position.x - nearest.x) * nearest.toRoad.x + (position.z - nearest.z) * nearest.toRoad.z));
            uprightness = Math.min(uprightness, rotateVector(rotation, { x: 0, y: 1, z: 0 }).y);
            const velocity = body.linvel();
            const speedNow = Math.hypot(velocity.x, velocity.y, velocity.z);
            kick = Math.max(kick, speedNow - speedBefore);
            speedBefore = speedNow;
            if (tick === LEAVE_TICK) left = { x: position.x, z: position.z };
            if (tick === 60) speedKept = Math.hypot(velocity.x, velocity.z) / speed;
          }
          const end = car.currentPose.position;
          const moved = Math.hypot(end.x - left.x, end.z - left.z);
          impacts.push({ name: `${kind} side ${side} at ${share}: ${speed} m/s, ${angle}°`, past, uprightness, speedKept, kick, moved });
          world.removeRigidBody(body);
        }
      }
    }
  }
  return impacts;
}

const rolled = ({ uprightness }: Impact): boolean => uprightness < 0.2;

/** Hundreds of crashes per test: seconds of work, and more on a busy machine. */
const TIMEOUT_MS = 30_000;

describe("a car that leaves the road at speed", { timeout: TIMEOUT_MS }, () => {
  it("is seldom rolled over by the barrier it runs into, with the throttle down or braking", () => {
    const flatOut: Driver = () => ({ throttle: 1 });
    const saving: Driver = (tick, into) => (tick < 20 ? { throttle: 1 } : { brake: 1, steer: -into });
    const impacts = (["guardrails", "walls", "tyres"] as const).flatMap((kind) => [
      ...crash(kind, [50], [15, 35, 70], { where: "road", driver: flatOut, ticks: 150 }),
      ...crash(kind, [50, 58], [15, 35, 70], { where: "road", driver: saving, ticks: 150 }),
    ]);
    expect(impacts.length).toBeGreaterThan(200);
    expect(impacts.filter(rolled).length).toBeLessThan(impacts.length * 0.04);
  });
});

describe.each(["guardrails", "walls", "tyres"] as const)("%s", { timeout: TIMEOUT_MS }, (kind) => {
  it("let no car through, at any speed and angle, and rarely roll one over", () => {
    const impacts = crash(kind, [10, 30, 50, 70], [15, 45, 90]);
    expect(impacts.length).toBeGreaterThan(20);
    expect(impacts.filter(({ past }) => past > 0)).toEqual([]);
    // A crash at 180 km/h may end on the roof, one at 110 may not.
    expect(impacts.filter(rolled).length).toBeLessThanOrEqual(impacts.length * 0.05);
    expect(crash(kind, [10, 20, 30], [15, 45, 90]).filter(rolled)).toEqual([]);
  });

  it("let a car that brushes them slide on", () => {
    // Shares and not "never": over thousands of impacts a few in a thousand still catch on a seam.
    const impacts = crash(kind, [30, 45], [5, 10]);
    expect(impacts.filter(({ speedKept }) => speedKept < 0.45).length).toBeLessThanOrEqual(impacts.length * 0.05);
    expect(impacts.filter(({ speedKept }) => speedKept < 0.7).length).toBeLessThanOrEqual(impacts.length * 0.2);
  });

  it("turn aside a car that runs along the bank into their beginning", () => {
    const impacts = crash(kind, [15, 30, 45], [0], { where: "beginning" });
    expect(impacts.filter(({ speedKept }) => speedKept < 0.3)).toEqual([]);
    expect(impacts.filter(rolled)).toEqual([]);
  });

  it("do not throw off a car that is driven into them, nor let it climb them", () => {
    const impacts = crash(kind, [10, 30, 50], [15, 45, 90], { driver: (_, into) => ({ throttle: 1, steer: into }), ticks: 240 });
    expect(impacts.filter(({ past }) => past > 0)).toEqual([]);
    // The engine and a drift give about 0.3 m/s per tick; the rest is the car coming off its springs.
    expect(impacts.filter(({ kick }) => kick > 1)).toEqual([]);
    expect(crash(kind, [12], [90], { driver: () => ({ throttle: 1 }), ticks: 240 }).filter(rolled)).toEqual([]);
  });

  it("let a car that ran straight into them reverse out", () => {
    // Stops first: reverse engages only when the pedal is pressed again at a standstill.
    const reverseAt = LEAVE_TICK + 60;
    const driver: Driver = (tick) => (tick < LEAVE_TICK ? { throttle: 1 } : { brake: tick < reverseAt - 5 || tick >= reverseAt ? 1 : 0 });
    const impacts = crash(kind, [12, 25], [75, 90], { driver, ticks: reverseAt + 300 });
    expect(impacts.filter(({ moved }) => moved < 3)).toEqual([]);
  });
});
