import { describe, expect, it } from "vitest";
import type { Vec3 } from "../physics/math";
import { CIRCUIT } from "../track/circuit";
import { buildTrack } from "../track/track";
import { START_LIGHTS, createRace, type Race } from "./race";

const track = buildTrack(CIRCUIT);
const count = track.stations.length;
const TICK = 1 / 60;

/** The place `stations` past the start line, on the centre line. */
const at = (stations: number): Vec3 => {
  const station = track.stations[((Math.floor(stations) % count) + count) % count];
  if (!station) throw new Error("No such station");
  return station.position;
};
const start = (race: Race, positions: Vec3[]): void => {
  while (!race.started) race.step(positions, TICK);
};
/** Moves every car from one place to another along the road, a station per tick. */
const drive = (race: Race, from: number[], to: number[]): void => {
  const now = [...from];
  while (now.some((place, index) => place !== to[index])) {
    now.forEach((place, index) => (now[index] = place + Math.sign((to[index] ?? place) - place)));
    race.step(now.map(at), TICK);
  }
};

describe("the start", () => {
  it("lights the red lights one by one, puts them out together and only then runs the clock", () => {
    const race = createRace(track, [3], 1);
    const seen: number[] = [];
    while (!race.started) {
      if (seen.at(-1) !== race.lights) seen.push(race.lights);
      race.step([at(-3)], TICK);
      expect(race.seconds).toBe(0);
    }
    expect(seen).toEqual(Array.from({ length: START_LIGHTS + 1 }, (_, lit) => lit));
    expect(race.lights).toBe(0);
    race.step([at(-3)], TICK);
    expect(race.seconds).toBeCloseTo(TICK);
  });
});

describe("the order", () => {
  it("is that of the grid at the start, and follows who is ahead on the road", () => {
    const race = createRace(track, [3, 7], 2);
    start(race, [at(-3), at(-7)]);
    expect(race.order).toEqual([0, 1]);
    drive(race, [-3, -7], [20, 30]);
    expect(race.order).toEqual([1, 0]);
  });

  it("counts laps before places on the road", () => {
    const race = createRace(track, [3, 7], 3);
    start(race, [at(-3), at(-7)]);
    drive(race, [-3, -7], [count + 5, count - 20]);
    expect(race.order).toEqual([0, 1]);
    expect(race.cars.map(({ times }) => times.laps)).toEqual([1, 0]);
  });
});

describe("laps and the finish", () => {
  it("end the race of each car after the last lap, and the places won stay", () => {
    const race = createRace(track, [3, 7], 2);
    start(race, [at(-3), at(-7)]);
    drive(race, [-3, -7], [2 * count + 1, 2 * count - 10]);
    const finished = race.cars[0]?.finished;
    expect(finished).toBeGreaterThan(0);
    expect(race.cars[1]?.finished).toBeNull();
    // The second car overtakes the first after its flag: too late.
    drive(race, [2 * count + 1, 2 * count - 10], [2 * count + 1, 2 * count + 30]);
    expect(race.order).toEqual([0, 1]);
    expect(race.cars[0]?.finished).toBe(finished);
  });

  it("keep the places of two cars that take the flag in the same tick, whatever they do next", () => {
    const race = createRace(track, [3, 3], 1);
    start(race, [at(-3), at(-3)]);
    drive(race, [-3, -3], [count - 1, count - 2]);
    race.step([at(count + 2), at(count + 1)], TICK);
    expect(race.cars[1]?.finished).toBe(race.cars[0]?.finished);
    expect(race.order).toEqual([0, 1]);
    drive(race, [count + 2, count + 1], [count + 3, count + 30]);
    expect(race.order).toEqual([0, 1]);
  });

  it("time each lap, the first from the start of the race", () => {
    const race = createRace(track, [3], 2);
    start(race, [at(-3)]);
    drive(race, [-3], [2 * count + 1]);
    const { times } = race.cars[0] ?? {};
    expect(times?.laps).toBe(2);
    expect(times?.last).toBeCloseTo(count * TICK, 1);
    expect(times?.best).toBeCloseTo(count * TICK, 1);
  });

  it("are not given to a car that goes back over the line and across it again", () => {
    const race = createRace(track, [3], 2);
    start(race, [at(-3)]);
    drive(race, [-3], [5]);
    drive(race, [5], [-8]);
    drive(race, [-8], [5]);
    expect(race.cars[0]?.times.laps).toBe(0);
    drive(race, [5], [count + 1]);
    drive(race, [count + 1], [count - 5]);
    drive(race, [count - 5], [count + 5]);
    expect(race.cars[0]?.times.laps).toBe(1);
  });

  it("take progress back from a car that is put on the road farther back, even behind the line", () => {
    const race = createRace(track, [3], 2);
    start(race, [at(-3)]);
    drive(race, [-3], [count + 10]);
    race.putBack(0, count - 40);
    race.step([at(-40)], TICK);
    expect(race.cars[0]?.lost).toBe(false);
    expect(race.cars[0]?.progress).toBeCloseTo(count - 40, 0);
    drive(race, [count - 40], [count + 10]);
    expect(race.cars[0]?.times.laps).toBe(1);
  });

  it("are not given for cutting across the grass", () => {
    const race = createRace(track, [3], 2);
    start(race, [at(-3)]);
    drive(race, [-3], [20]);
    // Straight to the other side of the circuit, and on from there.
    const far = Math.round(count / 2);
    race.step([at(far)], TICK);
    expect(race.cars[0]?.lost).toBe(true);
    expect(race.cars[0]?.station).toBe(20);
    expect(race.cars[0]?.progress).toBeLessThan(25);
  });
});
