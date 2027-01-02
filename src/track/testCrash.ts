import RAPIER from "@dimforge/rapier3d-compat";
import { NEUTRAL_INPUT, type DriveInput } from "../core/input";
import { FIXED_STEP_SECONDS } from "../core/loop";
import { createLevel, createTrackLevel, withCar } from "../level/level";
import { rotateVector, type Quat } from "../physics/math";
import { createWorld } from "../physics/world";
import { CARS, type CarId } from "../vehicle/cars";
import { createVehicle } from "../vehicle/vehicle";
import { DEFAULT_TRACK, type TrackId } from "./catalogue";
import type { Terrain } from "./ground";
import type { TrackDefinition } from "./track";
import type { Barrier } from "./trackside";

const RIDE_HEIGHT = 0.62;
/** Room between the car and the line of the barrier when it sets off, metres: clear of tyres in front of a rail. */
const ROOM = 1.6;
/** From the line of the barrier to a car on the road: room for the bank and the kerb to upset it on the way. */
const ON_THE_ROAD = 9;
/** A car nearer than this to a barrier is measured against its foot, metres. */
const BESIDE_BARRIER = 5;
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
  /** Highest the car's centre gets above the foot of the barrier beside it, metres. */
  height: number;
}

/** When a driver who crashed gives up on going forward and tries to reverse out. */
export const LEAVE_TICK = 120;
/** What the driver does, tick by tick. `into` is the steering towards the barrier. */
export type Driver = (tick: number, into: number) => Partial<DriveInput>;
interface CrashOptions {
  /** One of the game's, or one made for a test. */
  track?: TrackId | TrackDefinition;
  /** Beside the barrier, on the road well away from it, or before its beginning. */
  where?: "along" | "road" | "beginning";
  driver?: Driver;
  ticks?: number;
  /** The track's own unless given. */
  car?: CarId;
}

/** From how high the rays that look for the ground set off, metres: above any track on flat ground. */
const SKY_HEIGHT = 60;
/** And where they find none, metres: above any land with hills, which a ray from inside it goes through. */
const HIGH_SKY = 300;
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
  const heightFrom = (sky: number, atX: number, atZ: number): number => {
    const hit = world.castRay(new RAPIER.Ray({ x: atX, y: sky, z: atZ }, { x: 0, y: -1, z: 0 }), sky * 2, true);
    return hit ? sky - hit.timeOfImpact : -Infinity;
  };
  const heightAt = (atX: number, atZ: number): number => {
    const height = heightFrom(SKY_HEIGHT, atX, atZ);
    return Number.isFinite(height) ? height : heightFrom(HIGH_SKY, atX, atZ);
  };
  const here = heightAt(x, z);
  const around = Math.min(...AROUND.map((angle) => heightAt(x + Math.cos(angle) * BESIDE, z + Math.sin(angle) * BESIDE)));
  const height = around > here + SLIPPED ? around : here;
  if (!Number.isFinite(height)) throw new Error("Nothing to stand on here");
  return height;
}

/**
 * How a car stands that faces `yaw`: level on a flat track, whose roads and banks it has always been
 * dropped on, and along the slope on land with hills, where its nose would begin in the ground.
 */
function stance(terrain: Terrain | null | undefined, x: number, z: number, yaw: number): { rotation: Quat; climb: number } {
  const [ahead, half] = [{ x: Math.sin(yaw), z: Math.cos(yaw) }, yaw / 2];
  const level: Quat = { x: 0, y: Math.sin(half), z: 0, w: Math.cos(half) };
  if (!terrain) return { rotation: level, climb: 0 };
  const rise = (dx: number, dz: number): number => (terrain.surfaceAt(x + dx, z + dz) - terrain.surfaceAt(x - dx, z - dz)) / 2;
  const [climb, lean] = [rise(ahead.x, ahead.z), rise(ahead.z, -ahead.x)];
  // Nose up is a negative turn around the car's left, and its left side up a positive one around its nose.
  const [pitch, roll] = [-Math.atan(climb) / 2, Math.atan(lean) / 2];
  const [sp, cp, sr, cr] = [Math.sin(pitch), Math.cos(pitch), Math.sin(roll), Math.cos(roll)];
  const tilt: Quat = { x: sp * cr, y: -sp * sr, z: cp * sr, w: cp * cr };
  return {
    rotation: {
      x: level.w * tilt.x + level.y * tilt.z,
      y: level.w * tilt.y + level.y * tilt.w,
      z: level.w * tilt.z - level.y * tilt.x,
      w: level.w * tilt.w - level.y * tilt.y,
    },
    climb,
  };
}

/**
 * Sends a car into every barrier of a kind, at every speed and angle given: at three places along it,
 * from the road, or into its beginning, driving along the line it stands on.
 */
export function crash(kind: "guardrails" | "walls" | "tyres", speeds: number[], angles: number[], { track = DEFAULT_TRACK, where = "along", driver = () => ({}), ticks = 120, car: type }: CrashOptions = {}): Impact[] {
  const ownLevel = typeof track === "string" ? createTrackLevel(track) : createLevel("test", track);
  const level = type ? withCar(ownLevel, CARS[type]) : ownLevel;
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
          const { rotation: start, climb } = stance(level.land?.terrain, x, z, yaw);
          const car = createVehicle(world, tuning, { x, y: standingHeight(world, x, z) + RIDE_HEIGHT, z });
          const bodies: RAPIER.RigidBody[] = [];
          world.forEachRigidBody((body) => bodies.push(body));
          const [body] = bodies;
          if (!body || bodies.length !== 1) throw new Error("Expected the car to be the only rigid body");
          body.setRotation(start, true);
          const flat = speed / Math.hypot(1, climb);
          body.setLinvel({ x: Math.sin(yaw) * flat, y: climb * flat, z: Math.cos(yaw) * flat }, true);

          let past = -Infinity;
          let uprightness = 1;
          let speedKept = 0;
          let kick = 0;
          let height = -Infinity;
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
            if (nearest !== points[points.length - 1]) {
              past = Math.max(past, -((position.x - nearest.x) * nearest.toRoad.x + (position.z - nearest.z) * nearest.toRoad.z));
              // Farther away it is the height of a slope, or of another stretch of road.
              const isBeside = Math.hypot(position.x - nearest.x, position.z - nearest.z) < BESIDE_BARRIER;
              if (isBeside) height = Math.max(height, position.y - nearest.y);
            }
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
          impacts.push({ name: `${kind} side ${side} at ${share}: ${speed} m/s, ${angle}°`, past, uprightness, speedKept, kick, moved, height });
          world.removeRigidBody(body);
        }
      }
    }
  }
  return impacts;
}

export const rolled = ({ uprightness }: Impact): boolean => uprightness < 0.2;
