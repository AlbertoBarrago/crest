import type RAPIER from "@dimforge/rapier3d-compat";
import { NEUTRAL_INPUT, type DriveInput } from "../core/input";
import { rotateVector, type Vec3 } from "../physics/math";
import type { Difficulty } from "../settings/settings";
import type { Track } from "../track/track";
import { DEFAULT_TUNING } from "../vehicle/tuning";
import { createVehicle, type Vehicle } from "../vehicle/vehicle";
import { foreseeCrashes } from "./crashes";
import { createDriver, offsetAt, surveyRoad, type Driver } from "./driver";
import { createRace, type Race } from "./race";

export interface Racer {
  readonly name: string;
  /** Paint, as 0xrrggbb. */
  readonly color: number;
  readonly vehicle: Vehicle;
}

export interface RaceSession {
  readonly race: Race;
  /** Every car, in the order of `race.cars`. The player's is the last: it starts from the back. */
  readonly racers: readonly Racer[];
  /** Index of the player's car in `racers`. */
  readonly player: number;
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

export const RACE_LAPS = 3;
export const PLAYER_COLOR = 0xa80f18;
const OPPONENTS = [
  { name: "Vega", color: 0x1f5fbf, pace: 0.05, bias: 0.4 },
  { name: "Moro", color: 0xe0a100, pace: 0.025, bias: -0.4 },
  { name: "Kestrel", color: 0x1c8c4e, pace: 0, bias: 0 },
  { name: "Dune", color: 0xd8dde2, pace: -0.025, bias: 0.6 },
  { name: "Falco", color: 0x7a35b0, pace: -0.05, bias: -0.6 },
] as const;
/** Pace of the middle of the field. 1 is the speed of the racing line painted on the road. */
const FIELD_PACE: Record<Difficulty, number> = { easy: 0.86, normal: 0.97, hard: 1.08 };

/** The first car's distance from the line, the gap to each next one, and how far off the centre, metres. */
const GRID_START = 6;
const GRID_GAP = 8;
const GRID_OFFSET = 3.4;
/** Dropped from here, a car settles on its springs in a moment. */
const DROP = 0.8;
/** An opponent that has not moved on for this long is put back on the road, seconds and stations. */
const STRANDED_SECONDS = 6;
const STRANDED_STATIONS = 3;
/** So is one that has been off the road or on its side for this long, even if it is still moving. */
const ASTRAY_SECONDS = 3;
const ASTRAY_MARGIN = 2;
const ON_ITS_WHEELS = 0.3;
/** Room a car needs to be put back on the road, metres, and seconds before the next one gets there. */
const CLEAR_ROOM = 9;
const CLEAR_SECONDS = 1.5;
/** How far back to look for it, in stations at a time. */
const CLEAR_STEP = 5;
const CLEAR_TRIES = 24;
const FALLEN = -5;
/** Pace of the driver who takes the player's car round once the race is over. */
const COOL_DOWN_PACE = 0.85;

/**
 * A race against opponents: their cars in the same world as the player's, their drivers, and the
 * rules. It knows nothing of how any of it is drawn.
 */
export function createRaceSession(world: RAPIER.World, track: Track, playerCar: Vehicle, difficulty: Difficulty): RaceSession {
  const count = track.stations.length;
  const road = surveyRoad(track);
  const field = FIELD_PACE[difficulty];
  const racers: Racer[] = [
    // The player's tuning carries the player's own steering response: the others have their own.
    ...OPPONENTS.map(({ name, color }) => ({
      name,
      color,
      vehicle: createVehicle(world, structuredClone(DEFAULT_TUNING), { x: 0, y: DROP, z: 0 }),
    })),
    { name: "You", color: PLAYER_COLOR, vehicle: playerCar },
  ];
  const player = racers.length - 1;
  const vehicles = racers.map(({ vehicle }) => vehicle);
  const drivers: Driver[] = [
    ...OPPONENTS.map(({ pace, bias }) => createDriver(road, { pace: field + pace, bias })),
    createDriver(road, { pace: COOL_DOWN_PACE, bias: 0 }),
  ];
  const grid = racers.map((_, slot) => Math.round((GRID_START + slot * GRID_GAP) / track.spacing));

  /** Stations are counted back past the start line in many places: this brings them round. */
  const wrap = (station: number): number => ((station % count) + count) % count;
  const lineOffset = (station: number): number => road.line[wrap(station)]?.offset ?? 0;
  /** A place on the road at a station, `offset` metres left of the centre line. */
  const spot = (station: number, offset: number): { position: Vec3; heading: number } => {
    const at = track.stations[wrap(station)];
    if (!at) throw new Error("A race needs a track with stations");
    return {
      position: {
        x: at.position.x + at.left.x * offset,
        y: at.position.y + at.left.y * offset + DROP,
        z: at.position.z + at.left.z * offset,
      },
      heading: Math.atan2(at.forward.x, at.forward.z),
    };
  };
  const putAt = (index: number, station: number, offset: number): void => {
    const { position, heading } = spot(station, offset);
    racers[index]?.vehicle.place(position, heading);
    drivers[index]?.reset(wrap(station));
  };
  racers.forEach((_, slot) => putAt(slot, -(grid[slot] ?? 0), slot % 2 === 0 ? GRID_OFFSET : -GRID_OFFSET));

  const race = createRace(track, grid, RACE_LAPS);
  const poses = racers.map(({ vehicle }) => vehicle.currentPose);
  const stranded = racers.map(() => ({ progress: -Infinity, seconds: 0, astray: 0 }));

  /** Seconds before another car gets to a station, 0 if one is already there. */
  const secondsAlone = (station: number, index: number): number => {
    const { position } = spot(station, lineOffset(station));
    return poses.reduce((least, pose, other) => {
      if (other === index) return least;
      if (Math.hypot(pose.position.x - position.x, pose.position.z - position.z) < CLEAR_ROOM) return 0;
      const behind = wrap(station - (race.cars[other]?.station ?? 0)) * track.spacing;
      // More than half a lap behind is ahead.
      if (behind > (count * track.spacing) / 2 || pose.speed <= 0) return least;
      return Math.min(least, (behind - CLEAR_ROOM) / pose.speed);
    }, Infinity);
  };

  /**
   * Puts a car back on the line where it left the road, or a little before if another is there or
   * about to be: behind the ones that are coming, if need be.
   */
  const recover = (index: number): void => {
    const from = race.cars[index]?.station ?? 0;
    let station = from;
    let best = secondsAlone(from, index);
    for (let attempt = 1; attempt < CLEAR_TRIES && best < CLEAR_SECONDS; attempt++) {
      const candidate = from - attempt * CLEAR_STEP;
      const seconds = secondsAlone(candidate, index);
      if (seconds <= best) continue;
      station = candidate;
      best = seconds;
    }
    putAt(index, station, lineOffset(station));
    race.putBack(index, wrap(station));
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
    applyInput(input, stepSeconds) {
      racers.forEach(({ vehicle }, index) => {
        const pose = poses[index];
        const driver = drivers[index];
        if (!pose || !driver) return;
        if (!race.started) {
          vehicle.applyInput({ ...NEUTRAL_INPUT, handbrake: true }, stepSeconds);
          return;
        }
        const playing = index === player && race.cars[player]?.finished === null;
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
