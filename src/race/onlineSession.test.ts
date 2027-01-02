import { beforeAll, describe, expect, it } from "vitest";
import { NEUTRAL_INPUT } from "../core/input";
import { FIXED_STEP_SECONDS } from "../core/loop";
import { ARENA_LEVEL, createCircuitLevel } from "../level/level";
import { MAX_PLAYERS } from "../net/messages";
import { createTestRoom } from "../net/testRoom";
import type { RoomClient } from "../net/roomClient";
import { rotateVector, type Vec3 } from "../physics/math";
import { createWorld, initPhysics } from "../physics/world";
import { DEFAULT_TRACK, trackEntry } from "../track/catalogue";
import { createRemoteVehicle } from "../vehicle/remoteVehicle";
import { DEFAULT_TUNING } from "../vehicle/tuning";
import { createVehicle } from "../vehicle/vehicle";
import { createDriver, surveyRoad } from "./driver";
import { createOnlineSession, roomColor } from "./onlineSession";
import type { RaceSession, RacingCar } from "./raceSession";

const STEP = FIXED_STEP_SECONDS;
const TIMEOUT_MS = 60_000;

beforeAll(initPhysics);

const apart = (a: Vec3, b: Vec3): number => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

/** Machines with a world each, racing in one room over a connection with 40 ms each way. */
function meet(paces: number[], laps: number = trackEntry(DEFAULT_TRACK).laps) {
  const place = createTestRoom(0.02);
  const { track, car: type } = createCircuitLevel();
  if (!track) throw new Error("The circuit has no track");
  const road = surveyRoad(track, type);
  const machines = paces.map((pace, index) => {
    const level = createCircuitLevel();
    const world = createWorld(level);
    const car = createVehicle(world, structuredClone(DEFAULT_TUNING), level.spawn);
    const driver = createDriver(road, { pace, bias: 0 });
    const machine: { client: RoomClient; session: RaceSession<RacingCar> | null; tick(): void } = {
      client: place.join(`Driver ${index}`, {
        started(players, at) {
          machine.session = createOnlineSession(world, road, car, machine.client, players, at, laps);
          driver.reset(machine.session.race.cars[machine.session.player]?.station ?? 0);
        },
      }),
      session: null,
      tick() {
        const { session } = machine;
        if (!session) return;
        const others = session.racers.filter((_, other) => other !== session.player).map(({ vehicle }) => vehicle.currentPose);
        session.applyInput(session.race.started ? driver.drive(car.currentPose, others, STEP) : NEUTRAL_INPUT, STEP);
        world.step();
        session.afterStep(STEP);
      },
    };
    return machine;
  });
  const tick = (): void => {
    place.advance(STEP);
    for (const machine of machines) machine.tick();
  };
  const run = (seconds: number, until: () => boolean = () => false): void => {
    for (let ticks = 0; ticks < seconds / STEP && !until(); ticks++) tick();
  };
  run(1.5);
  for (const { client } of machines) client.setReady(true);
  run(1);
  return { machines, run, tick };
}

describe("a race between machines", () => {
  it(
    "shows each car in the same colour to everyone, its driver included",
    () => {
      const { machines } = meet([0.9, 0.9, 0.9]);
      const colors = machines.map(({ session }) => session!.racers.map(({ color }) => color));
      for (const seen of colors) expect(seen).toEqual([0, 1, 2].map(roomColor));
    },
    TIMEOUT_MS,
  );

  it("has a colour for every place in a room, no two alike", () => {
    const colors = Array.from({ length: MAX_PLAYERS }, (_, car) => roomColor(car));
    expect(new Set(colors).size).toBe(MAX_PLAYERS);
  });

  it(
    "is the same race for all, from the lights to the standings",
    () => {
      const { machines, run } = meet([0.9, 1]);
      const sessions = machines.map(({ session }) => session!);
      expect(sessions.map(({ player }) => player)).toEqual([0, 1]);
      run(10, () => sessions[0]!.race.started);
      expect(sessions[1]!.race.started).toBe(true);

      let worst = 0;
      const done = (): boolean => sessions.every(({ race }) => race.cars.every(({ finished }) => finished !== null));
      run(200, () => {
        if (sessions[0]!.race.seconds > 1) {
          for (const index of [0, 1]) {
            const [here, there] = sessions.map(({ racers }) => racers[index]!.vehicle.currentPose.position);
            worst = Math.max(worst, apart(here!, there!));
          }
        }
        return done();
      });
      run(0.5);
      expect(done()).toBe(true);
      // Nobody is left standing on the road once the room has closed the race.
      let slowest = Infinity;
      run(8, () => {
        slowest = Math.min(slowest, ...sessions.map(({ racers, player }) => racers[player]!.vehicle.currentPose.speed));
        return false;
      });
      expect(slowest).toBeGreaterThan(15);
      // Both see each car where it is, bumps and landings included.
      expect(worst).toBeLessThan(2);
      const times = sessions.map(({ race }) => race.cars.map(({ finished }) => finished ?? 0));
      expect(times[0]).toEqual(times[1]);
      expect(sessions[0]!.race.order).toEqual(sessions[1]!.race.order);
      const [winner, second] = sessions[0]!.race.order;
      expect(times[0]![winner!]).toBeLessThan(times[0]![second!]!);
      expect(machines[0]!.client.racing).toBe(false);
    },
    TIMEOUT_MS,
  );

  it(
    "ends after the laps of its track, for everyone",
    () => {
      const { machines, run } = meet([0.85, 0.9], 2);
      const sessions = machines.map(({ session }) => session!);
      run(150, () => sessions.every(({ race }) => race.cars.every(({ finished }) => finished !== null)));
      for (const { race, player } of sessions) {
        expect(race.laps).toBe(2);
        expect(race.cars[player]!.times.laps).toBe(2);
      }
      const [here, there] = sessions.map(({ race }) => race.cars.map(({ finished }) => finished));
      expect(here).not.toContain(null);
      expect(here).toEqual(there);
      expect(machines[0]!.client.racing).toBe(false);
    },
    TIMEOUT_MS,
  );

  it(
    "goes on when one leaves, and takes their car away",
    () => {
      const { machines, run } = meet([0.9, 0.9, 0.9]);
      run(8);
      const session = machines[0]!.session!;
      machines[1]!.client.leave();
      run(1);
      expect(session.racers.map((_, index) => session.hasLeft(index))).toEqual([false, true, false]);
      const before = session.race.cars[2]!.progress;
      run(3);
      expect(session.race.cars[2]!.progress).toBeGreaterThan(before + 20);
      session.dispose();
    },
    TIMEOUT_MS,
  );
});

describe("a machine that was not running at the start", () => {
  it("still counts the race from the lights, and takes nobody's word for a finish but the room's", () => {
    const { machines, run } = meet([0.9, 0.9]);
    const [first, second] = machines;
    const { tick } = second!;
    second!.tick = () => undefined;
    run(15);
    second!.tick = tick;
    run(0.5);
    expect(second!.session!.race.seconds).toBeCloseTo(first!.session!.race.seconds, 1);
    second!.client.report(second!.client.now() + 0.05, 1e6, second!.session!.racers[1]!.vehicle.currentPose);
    run(0.2);
    expect(first!.session!.race.cars[1]!.finished).toBeNull();
  }, TIMEOUT_MS);
});

describe("a car that is not heard of", () => {
  it(
    "is not in the way, and is back when it is heard of again",
    () => {
      const { machines, run } = meet([0.95, 0.8]);
      run(9);
      const [, ahead] = machines;
      const behind = machines[0]!.session!;
      // Its machine stops: no reports, while the room still has it in.
      const { tick } = ahead!;
      ahead!.tick = () => undefined;
      run(2);
      expect(behind.isAway(1)).toBe(false);
      let slowest = Infinity;
      run(8, () => {
        slowest = Math.min(slowest, behind.racers[0]!.vehicle.currentPose.speed);
        return false;
      });
      expect(behind.isAway(1)).toBe(true);
      expect(behind.hasLeft(1)).toBe(false);
      expect(slowest).toBeGreaterThan(10);
      ahead!.tick = tick;
      run(1);
      expect(behind.isAway(1)).toBe(false);
    },
    TIMEOUT_MS,
  );
});

describe("a car driven elsewhere", () => {
  /** Drives into the back of a car that goes at `theirSpeed`, and returns what became of both. */
  function crash(theirSpeed: number) {
    const world = createWorld(ARENA_LEVEL);
    const car = createVehicle(world, structuredClone(DEFAULT_TUNING), { x: -60, y: 0.8, z: 0 });
    const other = createRemoteVehicle(world, DEFAULT_TUNING, { ...car.currentPose, position: { x: -60, y: 0.62, z: 60 } });
    let z = 60;
    let upright = 1;
    let highest = 0;
    let slowest = Infinity;
    for (let tick = 0; tick < 420; tick++) {
      z += theirSpeed * STEP;
      other.drive({ ...other.currentPose, position: { x: -60, y: 0.62, z } }, STEP);
      car.applyInput({ ...NEUTRAL_INPUT, throttle: 1 }, STEP);
      world.step();
      car.capturePose();
      const { position, rotation, speed } = car.currentPose;
      if (tick > 60) {
        upright = Math.min(upright, rotateVector(rotation, { x: 0, y: 1, z: 0 }).y);
        highest = Math.max(highest, position.y);
        slowest = Math.min(slowest, speed);
      }
    }
    return { upright, highest, slowest, passed: car.currentPose.position.z > z };
  }

  it("is solid, and touching it does not throw the car about", () => {
    const { upright, highest, passed } = crash(12);
    expect(passed).toBe(false);
    expect(upright).toBeGreaterThan(0.9);
    expect(highest).toBeLessThan(1.2);
  });
});
