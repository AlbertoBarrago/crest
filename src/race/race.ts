import { dot, type Vec3 } from "../physics/math";
import { nearestStation } from "../track/nearest";
import type { Track } from "../track/track";
import type { LapTimes } from "./lapTimer";

export interface RaceCar {
  /** Stations covered since the start line. Below zero on the grid, which is behind it. */
  readonly progress: number;
  /** Index of the station the car is at, or was at when it left the road. */
  readonly station: number;
  /** Too far from the road to be racing: its progress stands still until it is put back. */
  readonly lost: boolean;
  /** Race time at the flag, seconds, or null while still racing. */
  readonly finished: number | null;
  /** The car's laps. The first is timed from the start of the race. */
  readonly times: Readonly<LapTimes>;
}

export interface Race {
  readonly laps: number;
  /** Red lights lit before the start, 0 to `START_LIGHTS`. They all go out at the start. */
  readonly lights: number;
  /** False until the lights go out. The cars must be held until then. */
  readonly started: boolean;
  /** Since the start, seconds. */
  readonly seconds: number;
  readonly cars: readonly RaceCar[];
  /** Indices of the cars from the first to the last. */
  readonly order: readonly number[];
  /** Says that a car has been put on the road at a station, at or behind the one it was at. */
  putBack(car: number, station: number): void;
  /**
   * Advances the race by one simulation step, given where each car is after it. A car driven
   * elsewhere comes with its progress as counted there, in `reported`: what is seen of it here may
   * have gaps. Such a car only finishes through `finish`, whatever its progress says.
   */
  step(positions: readonly Vec3[], stepSeconds: number, reported?: readonly (number | null)[]): void;
  /** Sets the race time of a car that has crossed the line, when someone else is the judge of it. */
  finish(car: number, seconds: number): void;
}

export const START_LIGHTS = 5;
const LIGHT_SECONDS = 0.6;
/** From the last light to the start. */
const HOLD_SECONDS = 0.8;
/** From the first light to the start. */
export const START_SECONDS = START_LIGHTS * LIGHT_SECONDS + HOLD_SECONDS;
/** Stations searched behind and ahead of a car's last known one. Ahead covers 80 m: over a step at any speed. */
const SEARCH_BACK = 10;
const SEARCH_AHEAD = 40;
/** As for lap times: farther than this from the road the car has left the track. */
const LOST_DISTANCE = 40;

type Mutable<T> = { -readonly [K in keyof T]: T[K] };

/**
 * The rules of a race, from the positions of the cars alone: the start, laps, order and finish.
 *
 * A car's progress is counted station by station along the road, so cutting across to another
 * stretch of it gains nothing, and reversing takes progress back.
 *
 * @param grid Stations behind the start line of each car, in the order the positions will be given.
 */
export function createRace(track: Track, grid: readonly number[], laps: number): Race {
  const count = track.stations.length;
  const cars = grid.map((behind): Mutable<RaceCar> & { times: LapTimes; covered: number; raced: number } => ({
    progress: -behind,
    covered: -behind,
    raced: -behind,
    station: (count - behind) % count,
    lost: false,
    finished: null,
    times: { running: false, current: 0, last: null, best: null, laps: 0, starts: 0, lastWasBest: false },
  }));
  let sinceLights = 0;
  let seconds = 0;
  let order = cars.map((_, index) => index);

  const rank = (a: number, b: number): number => {
    const [first, second] = [cars[a], cars[b]];
    if (!first || !second) return 0;
    const [firstTime, secondTime] = [first.finished ?? Infinity, second.finished ?? Infinity];
    if (firstTime !== secondTime) return firstTime - secondTime;
    return second.raced - first.raced;
  };

  const follow = (car: (typeof cars)[number], position: Vec3): void => {
    const found = nearestStation(track, position, car.station, SEARCH_BACK, SEARCH_AHEAD);
    car.lost = found.distance > LOST_DISTANCE;
    if (car.lost) return;
    const advance = (found.index - car.station + count) % count;
    car.covered += advance > count / 2 ? advance - count : advance;
    car.station = found.index;
    const here = track.stations[found.index];
    if (!here) return;
    // The share of a station covered since: two cars side by side are at the same one.
    const past = dot({ x: position.x - here.position.x, y: 0, z: position.z - here.position.z }, here.forward);
    car.progress = car.covered + Math.max(-0.5, Math.min(0.5, past / track.spacing));
  };

  const takeReport = (car: (typeof cars)[number], progress: number): void => {
    car.lost = false;
    car.covered = Math.round(progress);
    car.progress = progress;
    car.station = ((car.covered % count) + count) % count;
  };

  const countLap = (car: (typeof cars)[number]): void => {
    const { times } = car;
    times.last = times.current;
    times.lastWasBest = times.best === null || times.current < times.best;
    if (times.lastWasBest) times.best = times.current;
    times.laps += 1;
    times.starts += 1;
    times.current = 0;
    if (times.laps < laps) return;
    car.finished = seconds;
    times.running = false;
  };

  return {
    laps,
    cars,
    get lights() {
      return sinceLights >= START_SECONDS ? 0 : Math.min(START_LIGHTS, Math.floor(sinceLights / LIGHT_SECONDS));
    },
    get started() {
      return sinceLights >= START_SECONDS;
    },
    get seconds() {
      return seconds;
    },
    get order() {
      return order;
    },
    putBack(index, station) {
      const car = cars[index];
      if (!car) throw new Error("No such car in the race");
      car.covered -= (car.station - station + count) % count;
      car.station = station;
      car.lost = false;
    },
    step(positions, stepSeconds, reported) {
      const started = sinceLights >= START_SECONDS;
      sinceLights += stepSeconds;
      if (started) seconds += stepSeconds;
      cars.forEach((car, index) => {
        const position = positions[index];
        if (!position) throw new Error("A race needs the position of every car");
        if (started && car.finished === null) {
          if (!car.times.running) car.times.starts += 1;
          car.times.running = true;
          car.times.current += stepSeconds;
        }
        const report = reported?.[index] ?? null;
        if (report === null) follow(car, position);
        else takeReport(car, report);
        // It stands still after the flag: two cars that cross the line in the same tick keep their places.
        if (car.finished === null) car.raced = car.progress;
        const isLastLap = car.times.laps + 1 >= laps;
        if (report !== null && isLastLap) return;
        if (car.finished === null && car.progress >= (car.times.laps + 1) * count) countLap(car);
      });
      order = [...order].sort(rank);
    },
    finish(index, time) {
      const car = cars[index];
      if (!car) throw new Error("No such car in the race");
      car.finished = time;
      car.times.running = false;
      order = [...order].sort(rank);
    },
  };
}
