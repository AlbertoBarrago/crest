import { beforeAll, describe, expect, it } from "vitest";
import { NEUTRAL_INPUT, type DriveInput } from "../core/input";
import { FIXED_STEP_SECONDS } from "../core/loop";
import { createTrackLevel } from "../level/level";
import { dot, rotateVector, type Quat, type Vec3 } from "../physics/math";
import { createWorld, initPhysics } from "../physics/world";
import { DEFAULT_TUNING } from "../vehicle/tuning";
import { createVehicle, type VehiclePose } from "../vehicle/vehicle";
import { TRACKS } from "./catalogue";
import type { Track } from "./track";

/** Lateral acceleration the test driver is willing to corner at, m/s^2. Well inside the car's grip. */
const CORNERING_ACCEL = 9;
/** Seconds for a lap, and the average speed, m/s, that earns a longer one more than that. */
const TIME_LIMIT_SECONDS = 150;
const SLOWEST_AVERAGE = 20;
/** Half the car's width over the wheels, metres: the centre must stay this far inside the edge. */
const HALF_CAR_WIDTH = 1;
/** A jump counts as landed if the car touches down within this distance past its lip, metres. */
const LANDING_ZONE = 130;

const conjugate = (q: Quat): Quat => ({ x: -q.x, y: -q.y, z: -q.z, w: q.w });

/** Index of the station nearest to `position`, searched forward from the last known one. */
function nearestStation(track: Track, position: Vec3, from: number): number {
  let best = from;
  let bestDistance = Infinity;
  for (let step = -5; step < 60; step++) {
    const index = (from + step + track.stations.length) % track.stations.length;
    const station = track.stations[index];
    if (!station) continue;
    const distance = Math.hypot(station.position.x - position.x, station.position.z - position.z);
    if (distance < bestDistance) {
      bestDistance = distance;
      best = index;
    }
  }
  return best;
}

/** Fastest speed the driver allows over the next stretch, from the tightest corner in it. */
function speedLimit(track: Track, from: number, lookAheadMetres: number): number {
  const count = track.stations.length;
  let limit = Infinity;
  for (let step = 0; step * track.spacing < lookAheadMetres; step += 3) {
    const here = track.stations[(from + step) % count];
    const ahead = track.stations[(from + step + 5) % count];
    if (!here || !ahead) continue;
    const delta = Math.atan2(ahead.forward.x, ahead.forward.z) - Math.atan2(here.forward.x, here.forward.z);
    const turn = Math.abs(Math.atan2(Math.sin(delta), Math.cos(delta)));
    if (turn > 1e-4) limit = Math.min(limit, Math.sqrt((CORNERING_ACCEL * 5 * track.spacing) / turn));
  }
  return limit;
}

/** A minimal driver: aims at a point ahead on the centre line and brakes for the corners. */
function driveCommand(track: Track, pose: VehiclePose, station: number): DriveInput {
  const speed = Math.max(pose.speed, 0);
  const aimAhead = Math.ceil((10 + speed * 0.45) / track.spacing);
  const aim = track.stations[(station + aimAhead) % track.stations.length];
  if (!aim) return NEUTRAL_INPUT;

  const toAim = { x: aim.position.x - pose.position.x, y: 0, z: aim.position.z - pose.position.z };
  // In the car's frame +X is left, and positive steering is right.
  const local = rotateVector(conjugate(pose.rotation), toAim);
  const steer = Math.max(-1, Math.min(1, -Math.atan2(local.x, local.z) * 2.5));

  const limit = speedLimit(track, station, 30 + speed * 2.2);
  return {
    ...NEUTRAL_INPUT,
    steer: pose.airborne ? 0 : steer,
    throttle: speed < limit ? 1 : 0,
    brake: speed > limit + 2 ? 1 : 0,
  };
}

beforeAll(initPhysics);

/** Minutes of driving on a long track: seconds of work on a busy machine. */
const TIMEOUT_MS = 30_000;

describe.each(TRACKS)("a lap of $name", { timeout: TIMEOUT_MS }, ({ id, definition }) => {
  it("can be completed on the road, flying every jump and landing it upright", () => {
    const level = createTrackLevel(id);
    const track = level.track;
    if (!track) throw new Error("The level has no track");
    const world = createWorld(level);
    const vehicle = createVehicle(world, structuredClone(DEFAULT_TUNING), level.spawn);

    const count = track.stations.length;
    const timeLimit = Math.max(TIME_LIMIT_SECONDS, track.length / SLOWEST_AVERAGE);
    const lips = definition.jumps.map((jump) => (track.pointDistances[jump.point] ?? 0) + jump.offset);
    const landedAt: number[] = [];
    let landings = 0;
    let station = 0;
    let stationsCovered = 0;
    let widestOffRoad = 0;
    let lowestUprightness = 1;
    let longestFlight = 0;
    let flight = 0;
    let topSpeed = 0;
    let seconds = 0;

    while (stationsCovered < count && seconds < timeLimit) {
      const pose = vehicle.currentPose;
      vehicle.applyInput(driveCommand(track, pose, station), FIXED_STEP_SECONDS);
      world.step();
      vehicle.capturePose();
      seconds += FIXED_STEP_SECONDS;

      const now = vehicle.currentPose;
      const next = nearestStation(track, now.position, station);
      // Signed, so sliding back a station is lost progress and not almost a whole lap gained.
      const advance = (next - station + count) % count;
      stationsCovered += advance > count / 2 ? advance - count : advance;
      station = next;
      if (now.landings !== landings) landedAt.push(station * track.spacing);
      landings = now.landings;

      const here = track.stations[station];
      if (!here) throw new Error("The car is at a station that does not exist");
      const fromCentre = {
        x: now.position.x - here.position.x,
        y: now.position.y - here.position.y,
        z: now.position.z - here.position.z,
      };
      widestOffRoad = Math.max(widestOffRoad, Math.abs(dot(fromCentre, here.left)));
      lowestUprightness = Math.min(lowestUprightness, rotateVector(now.rotation, { x: 0, y: 1, z: 0 }).y);
      flight = now.airborne ? flight + FIXED_STEP_SECONDS : 0;
      longestFlight = Math.max(longestFlight, flight);
      topSpeed = Math.max(topSpeed, now.speed);
    }

    const summary = {
      lapSeconds: Math.round(seconds),
      topSpeedKmh: Math.round(topSpeed * 3.6),
      landedAt: landedAt.map(Math.round),
      lips: lips.map(Math.round),
      longestFlight: Number(longestFlight.toFixed(2)),
      widestOffRoad: Number(widestOffRoad.toFixed(1)),
      lowestUprightness: Number(lowestUprightness.toFixed(2)),
    };
    // Reported on failure, so a broken lap says how it went wrong.
    expect(stationsCovered, JSON.stringify(summary)).toBeGreaterThanOrEqual(count);
    expect(seconds, JSON.stringify(summary)).toBeLessThan(timeLimit);
    for (const lip of lips) {
      const landed = landedAt.some((distance) => distance > lip && distance < lip + LANDING_ZONE);
      expect(landed, `no landing after the jump at ${Math.round(lip)} m: ${JSON.stringify(summary)}`).toBe(true);
    }
    if (lips.length > 0) expect(longestFlight, JSON.stringify(summary)).toBeGreaterThan(0.6);
    // In the air too: a car that flies off the side of the road has left it.
    expect(widestOffRoad + HALF_CAR_WIDTH, JSON.stringify(summary)).toBeLessThan(track.width / 2);
    expect(lowestUprightness, JSON.stringify(summary)).toBeGreaterThan(0.8);
    expect(topSpeed * 3.6, JSON.stringify(summary)).toBeGreaterThan(130);
  });
});
