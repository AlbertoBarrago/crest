import RAPIER from "@dimforge/rapier3d-compat";
import { NEUTRAL_INPUT, type DriveInput } from "../core/input";
import { FIXED_STEP_SECONDS } from "../core/loop";
import { createTrackLevel, withCar } from "../level/level";
import { rotateVector } from "../physics/math";
import { createWorld } from "../physics/world";
import { CARS, type CarId } from "../vehicle/cars";
import { createVehicle } from "../vehicle/vehicle";
import { DEFAULT_TRACK, type TrackId } from "./catalogue";
import type { Barrier } from "./trackside";

const RIDE_HEIGHT = 0.62;
/** Room between the car and the line of the barrier when it sets off, metres: clear of tyres in front of a rail. */
const ROOM = 1.6;
/** From the line of the barrier to a car on the road: room for the bank and the kerb to upset it on the way. */
const ON_THE_ROAD = 9;
const radians = (degrees: number): number => (degrees * Math.PI) / 180;

export interface Impact {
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
export const LEAVE_TICK = 120;
/** What the driver does, tick by tick. `into` is the steering towards the barrier. */
export type Driver = (tick: number, into: number) => Partial<DriveInput>;
interface CrashOptions {
  track?: TrackId;
  /** Beside the barrier, on the road well away from it, or before its beginning. */
  where?: "along" | "road" | "beginning";
  driver?: Driver;
  ticks?: number;
  /** The track's own unless given. */
  car?: CarId;
}

/** From how high the rays that look for the ground set off, metres: above any track. */
const SKY_HEIGHT = 60;
/** How far from a place its height is checked, metres: much wider than the slit between two triangles. */
const BESIDE = 0.001;
/** And how much higher the ground beside it has to be for the ray to have slipped through, metres: more than any slope or step makes. */
const SLIPPED = 0.05;
/** Where it is checked, radians: three directions, none of them along an axis, as the edges of a mesh often are. */
const AROUND = [0.5, 0.5 + (2 * Math.PI) / 3, 0.5 + (4 * Math.PI) / 3];

/**
 * Height of what a car put down at this place stands on. A ray that falls within a few millionths of a
 * metre of the edge between two triangles can slip through the mesh and land on the flat ground
 * underneath: the car would then drive under the road and the bank, and under the barrier too. So
 * where the ground all around is higher than the ray says, the ground around it is right.
 */
export function standingHeight(world: RAPIER.World, x: number, z: number): number {
  const heightAt = (atX: number, atZ: number): number => {
    const hit = world.castRay(new RAPIER.Ray({ x: atX, y: SKY_HEIGHT, z: atZ }, { x: 0, y: -1, z: 0 }), SKY_HEIGHT * 2, true);
    if (!hit) throw new Error("Nothing to stand on here");
    return SKY_HEIGHT - hit.timeOfImpact;
  };
  const here = heightAt(x, z);
  const around = Math.min(...AROUND.map((angle) => heightAt(x + Math.cos(angle) * BESIDE, z + Math.sin(angle) * BESIDE)));
  return around > here + SLIPPED ? around : here;
}

/**
 * Sends a car into every barrier of a kind, at every speed and angle given: at three places along it,
 * from the road, or into its beginning, driving along the line it stands on.
 */
export function crash(kind: "guardrails" | "walls" | "tyres", speeds: number[], angles: number[], { track = DEFAULT_TRACK, where = "along", driver = () => ({}), ticks = 120, car: type }: CrashOptions = {}): Impact[] {
  const level = type ? withCar(createTrackLevel(track), CARS[type]) : createTrackLevel(track);
  const { tuning } = level.car;
  const { halfWidth, halfLength } = tuning.chassis;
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
          const car = createVehicle(world, tuning, { x, y: standingHeight(world, x, z) + RIDE_HEIGHT, z });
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

export const rolled = ({ uprightness }: Impact): boolean => uprightness < 0.2;
