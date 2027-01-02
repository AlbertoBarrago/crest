import { beforeAll, describe, expect, it } from "vitest";
import { NEUTRAL_INPUT } from "../core/input";
import { FIXED_STEP_SECONDS } from "../core/loop";
import { ARENA_LEVEL, createTrackLevel, type Level } from "../level/level";
import { createWorld, initPhysics } from "../physics/world";
import { TRACKS } from "../track/catalogue";
import { DEFAULT_TUNING } from "../vehicle/tuning";
import { createVehicle, type VehiclePose } from "../vehicle/vehicle";
import { createLapTimer } from "./lapTimer";
import { surveyRoad } from "./driver";
import { createRaceSession, unqualifiedGrid } from "./raceSession";

/** How far a car may sink or rise on its springs before anyone touches the pedals, metres. */
const STILL = 0.01;
const TICKS = 90;

beforeAll(initPhysics);

function setUp(level: Level) {
  const world = createWorld(level);
  return { world, vehicle: createVehicle(world, structuredClone(level.car.tuning), level.spawn) };
}

const dropped = (from: VehiclePose, to: VehiclePose): number => Math.abs(to.position.y - from.position.y);

describe.each([ARENA_LEVEL, ...TRACKS.map(({ id }) => createTrackLevel(id))])("the start on $name", (level) => {
  it("has the car already standing on its wheels, alone", () => {
    const { world, vehicle } = setUp(level);
    const start = vehicle.currentPose;
    let furthest = 0;
    for (let tick = 0; tick < TICKS; tick++) {
      vehicle.applyInput(NEUTRAL_INPUT, FIXED_STEP_SECONDS);
      world.step();
      vehicle.capturePose();
      // From the very first tick: the wheels are drawn from it.
      expect(vehicle.wheelsInContact).toBe(4);
      furthest = Math.max(furthest, dropped(start, vehicle.currentPose));
    }
    expect(furthest).toBeLessThan(STILL);
  });
});

describe.each(TRACKS)("the grid of $name", ({ id }) => {
  const level = createTrackLevel(id);
  const { track } = level;
  if (!track) throw new Error("The level has no track");

  it("has every car of a race already standing on its wheels", () => {
    const { world, vehicle } = setUp(level);
    const session = createRaceSession(world, surveyRoad(track, level.car), vehicle, unqualifiedGrid("normal"));
    const start = session.racers.map((racer) => racer.vehicle.currentPose);
    const furthest = start.map(() => 0);
    for (let tick = 0; tick < TICKS; tick++) {
      session.applyInput(NEUTRAL_INPUT, FIXED_STEP_SECONDS);
      world.step();
      session.afterStep(FIXED_STEP_SECONDS);
      session.racers.forEach((racer, index) => {
        furthest[index] = Math.max(furthest[index] ?? 0, dropped(start[index]!, racer.vehicle.currentPose));
      });
    }
    expect(session.race.started).toBe(false);
    expect(Math.max(...furthest)).toBeLessThan(STILL);
  });

  /** The player's poses at the lights with this much throttle, and the first one after they go out. */
  const waitAtLights = (throttle: number) => {
    const { world, vehicle } = setUp(level);
    const session = createRaceSession(world, surveyRoad(track, level.car), vehicle, unqualifiedGrid("normal"));
    const waiting: VehiclePose[] = [];
    for (let tick = 0; tick < 1200; tick++) {
      const { started } = session.race;
      session.applyInput({ ...NEUTRAL_INPUT, throttle }, FIXED_STEP_SECONDS);
      world.step();
      session.afterStep(FIXED_STEP_SECONDS);
      if (started) return { waiting, away: vehicle.currentPose };
      waiting.push(vehicle.currentPose);
    }
    throw new Error("The race never started");
  };

  it("lets the player rev out of gear at the lights, which moves nothing, and puts a gear in at the start", () => {
    const [idle, revving] = [waitAtLights(0), waitAtLights(1)];
    expect(revving.waiting.every(({ gear }) => gear === 0)).toBe(true);
    expect(Math.max(...revving.waiting.map(({ rpm }) => rpm))).toBeGreaterThan(DEFAULT_TUNING.engine.redlineRpm * 0.95);
    expect(revving.waiting.at(-1)?.position).toEqual(idle.waiting.at(-1)?.position);
    expect(revving.away.gear).toBe(1);
  });

  it("keeps the whole car behind the line, and times the lap from there", () => {
    const { world, vehicle } = setUp(level);
    const line = track.stations[0]!.position;
    expect(vehicle.currentPose.position.z + DEFAULT_TUNING.chassis.halfLength).toBeLessThan(line.z);

    const timer = createLapTimer(track);
    let seconds = 0;
    while (vehicle.currentPose.position.z < line.z + 20 && seconds < 10) {
      vehicle.applyInput({ ...NEUTRAL_INPUT, throttle: 1 }, FIXED_STEP_SECONDS);
      world.step();
      vehicle.capturePose();
      timer.step(vehicle.currentPose.position, vehicle.currentPose.speed, FIXED_STEP_SECONDS);
      seconds += FIXED_STEP_SECONDS;
    }
    expect(timer.times.starts).toBe(1);
    expect(timer.times.laps).toBe(0);
    // All of it but the first moments, before the car was moving enough to start the clock.
    expect(timer.times.current).toBeGreaterThan(seconds - 0.2);
  });
});
