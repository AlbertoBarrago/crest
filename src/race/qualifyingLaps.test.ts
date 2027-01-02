import { beforeAll, describe, expect, it } from "vitest";
import { NEUTRAL_INPUT } from "../core/input";
import { FIXED_STEP_SECONDS } from "../core/loop";
import { createTrackLevel } from "../level/level";
import { initPhysics } from "../physics/world";
import { DIFFICULTIES } from "../settings/settings";
import { TRACKS } from "../track/catalogue";
import { createDriver, surveyRoad } from "./driver";
import { OPPONENT_LAPS } from "./opponentLaps";
import { QUALIFYING_LAPS } from "./qualifying";
import { PLAYER, opponentsAt } from "./raceSession";
import { START_SECONDS } from "./race";
import { TIMEOUT_MS, lineUp, timeLimit } from "./testRace";

beforeAll(initPhysics);

/** How far a lap in the table may be from the real one, as a share of it. */
const TOLERANCE = 0.03;

describe.each(TRACKS)("qualifying on $name", { timeout: TIMEOUT_MS }, ({ id }) => {
  const { track, car: type } = createTrackLevel(id);
  if (!track) throw new Error("The level has no track");
  const road = surveyRoad(track, type);

  // The two ends of the field: the others are between them.
  it.each(DIFFICULTIES)("gives %s opponents the times they would really set", (difficulty) => {
    const field = opponentsAt(difficulty);
    for (const index of [0, field.length - 1]) {
      const opponent = field[index]!;
      const { session, tick } = lineUp(difficulty, id, [PLAYER], QUALIFYING_LAPS);
      const [car, racer] = [session.race.cars[0]!, session.racers[0]!];
      const driver = createDriver(road, opponent);
      driver.reset(car.station);
      while (car.finished === null && session.race.seconds < timeLimit(track, QUALIFYING_LAPS)) {
        tick(driver.drive(racer.vehicle.currentPose, [], FIXED_STEP_SECONDS));
      }
      expect(car.times.laps).toBe(2);
      // The best of the two is the flying one.
      expect(car.times.best).toBe(car.times.last);
      const real = car.times.best ?? Number.NaN;
      const written = OPPONENT_LAPS[id][difficulty][index]!;
      expect(Math.abs(written / real - 1), `${opponent.name}: ${written} for ${real}`).toBeLessThan(TOLERANCE);
    }
  });
});

describe("a qualifying session", () => {
  it("has the player alone on the track, held until the lights go out", () => {
    const { world, session, tick } = lineUp("normal", "circuit", [PLAYER], QUALIFYING_LAPS);
    expect(session.racers).toHaveLength(1);
    expect(world.bodies.len()).toBe(1);
    const from = session.racers[0]!.vehicle.currentPose.position.z;
    let held = 0;
    while (!session.race.started) {
      tick({ ...NEUTRAL_INPUT, throttle: 1 });
      held += FIXED_STEP_SECONDS;
    }
    expect(held).toBeCloseTo(START_SECONDS, 1);
    expect(Math.abs(session.racers[0]!.vehicle.currentPose.position.z - from)).toBeLessThan(0.1);
    expect(session.race.cars[0]!.times.current).toBeLessThan(0.05);
    for (let ticks = 0; ticks < 120; ticks++) tick({ ...NEUTRAL_INPUT, throttle: 1 });
    expect(session.racers[0]!.vehicle.currentPose.speed).toBeGreaterThan(15);
  });

  it("can be given up before the lights go out, without a time", () => {
    const { session, tick } = lineUp("normal", "circuit", [PLAYER], QUALIFYING_LAPS);
    for (let ticks = 0; ticks < 60; ticks++) tick();
    session.race.finish(session.player, session.race.seconds);
    for (let ticks = 0; ticks < 600; ticks++) expect(tick()).toBe(false);
    expect(session.race.cars[0]!.finished).not.toBeNull();
    expect(session.race.cars[0]!.times.best).toBeNull();
  });

  it("goes on from anywhere when the player gives up, with the car driven round", () => {
    const { session, tick } = lineUp("normal", "circuit", [PLAYER], QUALIFYING_LAPS);
    const [car, racer] = [session.race.cars[0]!, session.racers[0]!];
    const driver = createDriver(road(), PLAYER);
    driver.reset(car.station);
    while (car.progress < 300) tick(driver.drive(racer.vehicle.currentPose, [], FIXED_STEP_SECONDS));
    session.race.finish(session.player, session.race.seconds);
    expect(car.times.best).toBeNull();
    const from = car.progress;
    // Never put back on the road, which is what happens to a driver who does not know where the car is.
    for (let ticks = 0; ticks < 600; ticks++) expect(tick()).toBe(false);
    expect(car.progress).toBeGreaterThan(from + 80);
  });

  const road = () => {
    const { track, car } = createTrackLevel("circuit");
    return surveyRoad(track!, car);
  };
});
