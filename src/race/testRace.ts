import type RAPIER from "@dimforge/rapier3d-compat";
import { NEUTRAL_INPUT, type DriveInput } from "../core/input";
import { FIXED_STEP_SECONDS } from "../core/loop";
import { createTrackLevel, withCar, type Level } from "../level/level";
import { rotateVector } from "../physics/math";
import { createWorld } from "../physics/world";
import type { Difficulty } from "../settings/settings";
import { DEFAULT_TRACK, trackEntry, type TrackId } from "../track/catalogue";
import type { Track } from "../track/track";
import { CARS, type CarId } from "../vehicle/cars";
import { createVehicle } from "../vehicle/vehicle";
import { offsetAt, surveyRoad } from "./driver";
import { createRaceSession, unqualifiedGrid, type Entrant, type RaceSession } from "./raceSession";

/** Whole races of six cars: seconds of work on a busy machine. */
export const TIMEOUT_MS = 60_000;
export const TIME_LIMIT_SECONDS = 200;
/** The average speed of the slowest field, m/s: a race too long for the limit at this speed has longer. */
const SLOWEST_AVERAGE = 32;
export const timeLimit = (track: Track, laps: number): number => Math.max(TIME_LIMIT_SECONDS, (track.length * laps) / SLOWEST_AVERAGE);

export interface Paddock {
  world: RAPIER.World;
  session: RaceSession;
  tick(input?: DriveInput): boolean;
}

/** A track with its own car, or with another one. */
const levelWith = (id: TrackId, car?: CarId): Level => (car ? withCar(createTrackLevel(id), CARS[car]) : createTrackLevel(id));

/** Cars on the grid, headless: the opponents and the player behind them unless said otherwise. */
export function lineUp(
  difficulty: Difficulty = "normal",
  id: TrackId = DEFAULT_TRACK,
  grid: readonly Entrant[] = unqualifiedGrid(difficulty),
  laps: number = trackEntry(id).laps,
  car?: CarId,
): Paddock {
  const level = levelWith(id, car);
  if (!level.track) throw new Error("The level has no track");
  const world = createWorld(level);
  const player = createVehicle(world, structuredClone(level.car.tuning), level.spawn);
  const session = createRaceSession(world, surveyRoad(level.track, level.car), player, grid, laps);
  return {
    world,
    session,
    tick(input = NEUTRAL_INPUT) {
      session.applyInput(input, FIXED_STEP_SECONDS);
      world.step();
      return session.afterStep(FIXED_STEP_SECONDS);
    },
  };
}

/** Races until every opponent has finished. The player stays where the grid put it. */
export function race(difficulty: Difficulty, id: TrackId = DEFAULT_TRACK, car?: CarId) {
  const { track } = levelWith(id, car);
  if (!track) throw new Error("The level has no track");
  const { session, tick } = lineUp(difficulty, id, undefined, undefined, car);
  const opponents = session.racers.slice(0, session.player);
  const limit = timeLimit(track, session.race.laps);
  let offRoadSeconds = 0;
  let rolledSeconds = 0;
  let teleports = 0;
  let previous = opponents.map(({ vehicle }) => vehicle.currentPose.position);
  while (
    session.race.seconds < limit &&
    opponents.some((_, index) => session.race.cars[index]?.finished === null)
  ) {
    tick();
    previous = opponents.map(({ vehicle }, index) => {
      const { position, rotation } = vehicle.currentPose;
      const before = previous[index] ?? position;
      if (Math.hypot(position.x - before.x, position.z - before.z) > 3) teleports++;
      const station = session.race.cars[index]?.station ?? 0;
      if (Math.abs(offsetAt(track, station, position)) > track.width / 2 + 1) offRoadSeconds += FIXED_STEP_SECONDS;
      if (rotateVector(rotation, { x: 0, y: 1, z: 0 }).y < 0.5) rolledSeconds += FIXED_STEP_SECONDS;
      return position;
    });
  }
  const finishes = opponents.map((_, index) => session.race.cars[index]?.finished ?? Infinity);
  const bestLaps = opponents.map((_, index) => session.race.cars[index]?.times.best ?? Infinity);
  return { limit, finishes, bestLaps, offRoadSeconds, rolledSeconds, teleports };
}
