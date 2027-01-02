import type RAPIER from "@dimforge/rapier3d-compat";
import { NEUTRAL_INPUT, heldOnGrid, type DriveInput } from "../core/input";
import { rotateVector } from "../physics/math";
import type { Difficulty } from "../settings/settings";
import { DEFAULT_TUNING } from "../vehicle/tuning";
import { createVehicle, type Vehicle } from "../vehicle/vehicle";
import { foreseeCrashes } from "./crashes";
import { createDriver, offsetAt, type Driver, type DriverStyle, type Road } from "./driver";
import { createPlacing, type Spot } from "./placing";
import { createRace, type Race } from "./race";

/** Who takes part in a race: a name, a paint, and how their car is driven when it is not by the player. */
export interface Entrant extends DriverStyle {
  readonly name: string;
  /** Paint, as 0xrrggbb. */
  readonly color: number;
}

/** A car in a race, as it is drawn and recorded: driven here or elsewhere. */
export type RacingCar = Pick<Vehicle, "previousPose" | "currentPose" | "expectCrash">;

export interface Racer<Car extends RacingCar = Vehicle> {
  readonly name: string;
  /** Paint, as 0xrrggbb. */
  readonly color: number;
  readonly vehicle: Car;
}

export interface RaceSession<Car extends RacingCar = Vehicle> {
  readonly race: Race;
  /** Every car, in the order of `race.cars`, which is that of the grid. */
  readonly racers: readonly Racer<Car>[];
  /** Index of the player's car in `racers`. */
  readonly player: number;
  /** Against other players: it cannot be paused or started over by one of them. */
  readonly online: boolean;
  /** Whether the driver of a car has left the race for good, and the car with them. */
  hasLeft(index: number): boolean;
  /** Whether the race is over for those who have not finished it. */
  readonly closed: boolean;
  /** Whether a car is not to be seen: its driver has left, or has not been heard of for a while. */
  isAway(index: number): boolean;
  /** Drives the cars for one tick, the player's from `input`. Call before stepping the world. */
  applyInput(input: DriveInput, stepSeconds: number): void;
  /**
   * Reads the result of the world step and keeps the score. Returns true if the player's car was
   * put back on the road, which is a teleport for whoever draws it.
   */
  afterStep(stepSeconds: number): boolean;
  /** Puts the player's car back on the road where it left it. Does nothing before the start. */
  recoverPlayer(): boolean;
  /** Takes the opponents out of the world. The player's car stays. */
  dispose(): void;
}

export const PLAYER_COLOR = 0xa80f18;
const OPPONENTS = [
  { name: "Vega", color: 0x1f5fbf, pace: 0.05, bias: 0.4 },
  { name: "Moro", color: 0xe0a100, pace: 0.025, bias: -0.4 },
  { name: "Kestrel", color: 0x1c8c4e, pace: 0, bias: 0 },
  { name: "Dune", color: 0xd8dde2, pace: -0.025, bias: 0.6 },
  { name: "Falco", color: 0x7a35b0, pace: -0.05, bias: -0.6 },
] as const;
/**
 * Pace of the middle of the field. 1 is the speed of the racing line painted on the road. Much above
 * the hard one, cars fighting for a place in a fast corner end up in the barriers and on their side.
 */
const FIELD_PACE: Record<Difficulty, number> = { easy: 0.86, normal: 0.97, hard: 1.13 };

/** An opponent that has not moved on for this long is put back on the road, seconds and stations. */
const STRANDED_SECONDS = 6;
const STRANDED_STATIONS = 3;
/** So is one that has been off the road or on its side for this long, even if it is still moving. */
const ASTRAY_SECONDS = 3;
const ASTRAY_MARGIN = 2;
const ON_ITS_WHEELS = 0.3;
export const FALLEN = -5;
/** Pace of the driver who takes the player's car round once the race is over. */
export const COOL_DOWN_PACE = 0.85;

/** The player. Its style is that of the driver who takes over after the flag. */
export const PLAYER: Entrant = { name: "You", color: PLAYER_COLOR, pace: COOL_DOWN_PACE, bias: 0 };

/** The opponents, the fastest first. */
export const opponentsAt = (difficulty: Difficulty): Entrant[] =>
  OPPONENTS.map((opponent) => ({ ...opponent, pace: FIELD_PACE[difficulty] + opponent.pace }));

/** The grid of a race nobody has qualified for: the player starts from the back. */
export const unqualifiedGrid = (difficulty: Difficulty): Entrant[] => [...opponentsAt(difficulty), PLAYER];

/**
 * A race against opponents: their cars in the same world as the player's, their drivers, and the
 * rules. It knows nothing of how any of it is drawn.
 *
 * @param entrants Who races, the first of the grid first. `PLAYER` is one of them, and may be the only one.
 * @param laps Of the race: those of the track in the catalogue, unless it is qualifying.
 */
export function createRaceSession(
  world: RAPIER.World,
  road: Road,
  playerCar: Vehicle,
  entrants: readonly Entrant[],
  laps: number,
): RaceSession {
  const { track } = road;
  const placing = createPlacing(track, road);
  const player = entrants.indexOf(PLAYER);
  if (player < 0) throw new Error("A race needs the player on its grid");
  const racers = entrants.map(({ name, color }, index): Racer => ({
    name,
    color,
    // The player's tuning carries the player's own steering response: the others have their own.
    vehicle: index === player ? playerCar : createVehicle(world, structuredClone(DEFAULT_TUNING), { x: 0, y: 0, z: 0 }),
  }));
  const vehicles = racers.map(({ vehicle }) => vehicle);
  const drivers = entrants.map((entrant): Driver => createDriver(road, entrant));
  const grid = placing.grid(racers.length);

  const putAt = (index: number, station: number, { position, heading }: Spot): void => {
    racers[index]?.vehicle.place(position, heading);
    drivers[index]?.reset(placing.wrap(station));
  };
  racers.forEach((_, slot) => putAt(slot, -(grid[slot] ?? 0), placing.gridSpot(slot)));

  const race = createRace(track, grid, laps);
  const poses = racers.map(({ vehicle }) => vehicle.currentPose);
  const stranded = racers.map(() => ({ progress: -Infinity, seconds: 0, astray: 0 }));

  /**
   * Puts a car back on the line where it left the road, or a little before if another is there or
   * about to be: behind the ones that are coming, if need be.
   */
  const recover = (index: number): void => {
    const station = placing.clearStation(index, race.cars, poses);
    putAt(index, station, placing.onLine(station));
    race.putBack(index, station);
    const car = racers[index];
    if (car) poses[index] = car.vehicle.currentPose;
    stranded[index] = { progress: -Infinity, seconds: 0, astray: 0 };
  };

  /** Off the road, or not on its wheels. */
  const isAstray = (index: number): boolean => {
    const pose = poses[index];
    if (!pose) return false;
    const offRoad = Math.abs(offsetAt(track, race.cars[index]?.station ?? 0, pose.position)) > track.width / 2 + ASTRAY_MARGIN;
    return offRoad || rotateVector(pose.rotation, { x: 0, y: 1, z: 0 }).y < ON_ITS_WHEELS;
  };

  return {
    race,
    racers,
    player,
    online: false,
    hasLeft: () => false,
    closed: false,
    isAway: () => false,
    applyInput(input, stepSeconds) {
      racers.forEach(({ vehicle }, index) => {
        const pose = poses[index];
        const driver = drivers[index];
        if (!pose || !driver) return;
        if (!race.started) {
          vehicle.applyInput(heldOnGrid(index === player ? input : NEUTRAL_INPUT), stepSeconds);
          return;
        }
        const playing = index === player && race.cars[player]?.finished === null;
        // Whoever takes the car over has to know where it is: it may be anywhere if the player gives up.
        if (playing) driver.reset(race.cars[player]?.station ?? 0);
        const command = playing ? input : driver.drive(pose, poses.filter((_, other) => other !== index), stepSeconds);
        vehicle.applyInput(command, stepSeconds);
      });
      foreseeCrashes(vehicles, stepSeconds);
    },
    afterStep(stepSeconds) {
      racers.forEach(({ vehicle }, index) => {
        vehicle.capturePose();
        poses[index] = vehicle.currentPose;
      });
      race.step(poses.map(({ position }) => position), stepSeconds);
      if (!race.started) return false;

      let playerMoved = false;
      race.cars.forEach((car, index) => {
        const watch = stranded[index];
        if (!watch) return;
        watch.seconds += stepSeconds;
        if (car.progress > watch.progress + STRANDED_STATIONS) {
          watch.progress = car.progress;
          watch.seconds = 0;
        }
        const gone = car.lost || (poses[index]?.position.y ?? 0) < FALLEN;
        // The player may stand still, or turn round, for as long as they like.
        const drivenByUs = index !== player || car.finished !== null;
        watch.astray = isAstray(index) ? watch.astray + stepSeconds : 0;
        const stuck = watch.seconds > STRANDED_SECONDS || watch.astray > ASTRAY_SECONDS;
        if (!gone && !(drivenByUs && stuck)) return;
        recover(index);
        if (index === player) playerMoved = true;
      });
      return playerMoved;
    },
    recoverPlayer() {
      if (!race.started) return false;
      recover(player);
      return true;
    },
    dispose() {
      playerCar.expectCrash(false);
      racers.forEach(({ vehicle }, index) => {
        if (index !== player) vehicle.dispose();
      });
    },
  };
}
