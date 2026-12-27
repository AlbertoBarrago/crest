import type RAPIER from "@dimforge/rapier3d-compat";
import { beforeAll, describe, expect, it } from "vitest";
import { NEUTRAL_INPUT, type DriveInput } from "../core/input";
import { FIXED_STEP_SECONDS } from "../core/loop";
import { createCircuitLevel } from "../level/level";
import { rotateVector } from "../physics/math";
import { createWorld, initPhysics } from "../physics/world";
import type { Difficulty } from "../settings/settings";
import { DEFAULT_TUNING } from "../vehicle/tuning";
import { createVehicle } from "../vehicle/vehicle";
import { offsetAt } from "./driver";
import { createRaceSession, type RaceSession } from "./raceSession";

/** Whole races of six cars: seconds of work on a busy machine. */
const TIMEOUT_MS = 60_000;
const TIME_LIMIT_SECONDS = 200;

beforeAll(initPhysics);

interface Paddock {
  world: RAPIER.World;
  session: RaceSession;
  tick(input?: DriveInput): boolean;
}

function lineUp(difficulty: Difficulty = "normal"): Paddock {
  const level = createCircuitLevel();
  if (!level.track) throw new Error("The circuit has no track");
  const world = createWorld(level);
  const player = createVehicle(world, structuredClone(DEFAULT_TUNING), level.spawn);
  const session = createRaceSession(world, level.track, player, difficulty);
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

const { track } = createCircuitLevel();
if (!track) throw new Error("The circuit has no track");

/** Races until every opponent has finished. The player stays where the grid put it. */
function race(difficulty: Difficulty) {
  const { session, tick } = lineUp(difficulty);
  const opponents = session.racers.slice(0, session.player);
  let offRoadSeconds = 0;
  let rolledSeconds = 0;
  let teleports = 0;
  let previous = opponents.map(({ vehicle }) => vehicle.currentPose.position);
  while (
    session.race.seconds < TIME_LIMIT_SECONDS &&
    opponents.some((_, index) => session.race.cars[index]?.finished === null)
  ) {
    tick();
    previous = opponents.map(({ vehicle }, index) => {
      const { position, rotation } = vehicle.currentPose;
      const before = previous[index] ?? position;
      if (Math.hypot(position.x - before.x, position.z - before.z) > 3) teleports++;
      const station = session.race.cars[index]?.station ?? 0;
      if (Math.abs(offsetAt(track!, station, position)) > track!.width / 2 + 1) offRoadSeconds += FIXED_STEP_SECONDS;
      if (rotateVector(rotation, { x: 0, y: 1, z: 0 }).y < 0.5) rolledSeconds += FIXED_STEP_SECONDS;
      return position;
    });
  }
  const finishes = opponents.map((_, index) => session.race.cars[index]?.finished ?? Infinity);
  return { finishes, offRoadSeconds, rolledSeconds, teleports };
}

describe("a race", { timeout: TIMEOUT_MS }, () => {
  it("is driven to the flag by every opponent, on the road and on its wheels, at any difficulty", () => {
    const winners = (["easy", "normal", "hard"] as const).map((difficulty) => {
      const result = race(difficulty);
      const summary = `${difficulty}: ${JSON.stringify(result)}`;
      expect(Math.max(...result.finishes), summary).toBeLessThan(TIME_LIMIT_SECONDS);
      expect(result.rolledSeconds, summary).toBe(0);
      expect(result.teleports, summary).toBe(0);
      expect(result.offRoadSeconds, summary).toBeLessThan(5);
      return Math.min(...result.finishes);
    });
    const [easy = 0, normal = 0, hard = 0] = winners;
    expect(easy).toBeGreaterThan(normal + 2);
    expect(normal).toBeGreaterThan(hard + 2);
  });

  it("holds every car on the grid until the lights go out, whatever the player presses", () => {
    const { session, tick } = lineUp();
    const grid = session.racers.map(({ vehicle }) => vehicle.currentPose.position);
    while (!session.race.started) tick({ ...NEUTRAL_INPUT, throttle: 1 });
    session.racers.forEach(({ vehicle }, index) => {
      const { x, z } = vehicle.currentPose.position;
      const from = grid[index];
      expect(Math.hypot(x - (from?.x ?? 0), z - (from?.z ?? 0))).toBeLessThan(0.3);
    });
    expect(session.race.order.at(-1)).toBe(session.player);
  });

  it("puts the player back on the road where it left it, on request or when it is lost", () => {
    const { session, tick } = lineUp();
    const player = session.racers[session.player]?.vehicle;
    if (!player) throw new Error("No player");
    expect(session.recoverPlayer()).toBe(false);
    while (session.race.seconds < 5) tick({ ...NEUTRAL_INPUT, throttle: 1 });
    const before = session.race.cars[session.player]?.progress ?? 0;

    player.place({ x: 0, y: 3, z: -400 }, 0);
    expect(tick()).toBe(true);
    const progress = (): number => {
      tick();
      return session.race.cars[session.player]?.progress ?? 0;
    };
    expect(Math.abs(progress() - before)).toBeLessThan(20);
    expect(session.recoverPlayer()).toBe(true);
    expect(Math.abs(progress() - before)).toBeLessThan(20);
  });

  it("does not put the player back in front of a car that is coming, and does it once", () => {
    const { session, tick } = lineUp();
    const count = track!.stations.length;
    const player = session.racers[session.player]?.vehicle;
    const place = (index: number): number => session.race.cars[index]?.station ?? 0;
    const opponents = session.racers.slice(0, session.player);
    /** Metres from an opponent up to the player, if it is a fast car right behind. */
    const threat = (index: number): number | null => {
      const behind = ((place(session.player) - place(index) + count) % count) * track!.spacing;
      const speed = opponents[index]?.vehicle.currentPose.speed ?? 0;
      return speed > 20 && behind > 15 && behind < speed ? behind : null;
    };
    // The player has not moved from the grid, and the others come round to lap it.
    while (session.race.seconds < 60 && !opponents.some((_, index) => threat(index) !== null)) tick();
    const coming = opponents.findIndex((_, index) => threat(index) !== null);
    expect(coming).toBeGreaterThanOrEqual(0);

    session.recoverPlayer();
    const speed = opponents[coming]?.vehicle.currentPose.speed ?? 0;
    const gap = ((place(session.player) - place(coming) + count) % count) * track!.spacing;
    expect(gap > count * track!.spacing * 0.5 || gap > speed * 1.2).toBe(true);
    // The race knows where it went: it is not lost there.
    for (let ticks = 0; ticks < 60; ticks++) expect(tick()).toBe(false);
    expect(player?.currentPose.airborne).toBe(false);
  });

  it("puts an opponent that lies on its roof back on its wheels within a few seconds", () => {
    const { world, session, tick } = lineUp();
    while (session.race.seconds < 3) tick();
    const victim = session.racers[0]?.vehicle;
    world.forEachRigidBody((body) => {
      const { x, z } = body.translation();
      const { position } = victim!.currentPose;
      if (Math.hypot(x - position.x, z - position.z) < 0.1) body.setRotation({ x: 0, y: 0, z: 1, w: 0 }, true);
    });
    while (session.race.seconds < 7.5) tick();
    expect(rotateVector(victim!.currentPose.rotation, { x: 0, y: 1, z: 0 }).y).toBeGreaterThan(0.8);
  });

  it("steers round a car that has stopped across the road", () => {
    const { world, session, tick } = lineUp();
    const count = track!.stations.length;
    while (!session.race.started) tick();
    // Across the middle of the road, just ahead of the grid: nobody has any speed to get past with.
    const at = track!.stations[2];
    if (!at) throw new Error("No such station");
    session.racers[session.player]?.vehicle.place({ ...at.position, y: at.position.y + 0.8 }, Math.PI / 2);
    expect(world.bodies.len()).toBe(session.racers.length);
    while (session.race.seconds < 25) tick();
    session.racers.slice(0, session.player).forEach((_, index) => {
      expect(session.race.cars[index]?.progress).toBeGreaterThan(count / 4);
    });
  });

  it("frees an opponent that has ended up on its roof", () => {
    const { world, session, tick } = lineUp();
    while (session.race.seconds < 3) tick();
    const victim = session.racers[0]?.vehicle.currentPose.position;
    world.forEachRigidBody((body) => {
      const { x, z } = body.translation();
      if (victim && Math.hypot(x - victim.x, z - victim.z) < 0.1) body.setRotation({ x: 0, y: 0, z: 1, w: 0 }, true);
    });
    const from = session.race.cars[0]?.progress ?? 0;
    while (session.race.seconds < 25) tick();
    expect((session.race.cars[0]?.progress ?? 0) - from).toBeGreaterThan(100);
  });

  it("leaves only the player's car in the world once it is over", () => {
    const { world, session } = lineUp();
    const bodies = (): number => world.bodies.len();
    session.racers[session.player]?.vehicle.expectCrash(true);
    expect(bodies()).toBe(session.racers.length);
    session.dispose();
    expect(bodies()).toBe(1);
    // What the race switched on for its crashes would upset the car on the kerbs.
    world.forEachRigidBody((body) => expect(body.softCcdPrediction()).toBe(0));
  });
});
