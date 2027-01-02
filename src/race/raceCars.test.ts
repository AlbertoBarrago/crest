import { beforeAll, describe, expect, it } from "vitest";
import { initPhysics } from "../physics/world";
import { TRACKS, type CatalogueEntry } from "../track/catalogue";
import { CARS, CAR_IDS } from "../vehicle/cars";
import { TIMEOUT_MS, TIME_LIMIT_SECONDS, lineUp, race } from "./testRace";

beforeAll(initPhysics);

// Every car on the tracks that are not its own: those it is driven on are in `raceTracks.test.ts`.
// The drivers know it only from its data, so what they manage here they manage on a track to come.
describe.each(CAR_IDS.filter((car) => car !== "emberline"))("a race in the %s", { timeout: TIMEOUT_MS }, (car) => {
  it.each(TRACKS.filter((track: CatalogueEntry) => track.car === "emberline"))("is driven to the flag on $name, on the road and on its wheels", ({ id }) => {
    const [normal = 0, hard = 0] = (["normal", "hard"] as const).map((difficulty) => {
      const result = race(difficulty, id, car);
      const summary = `${difficulty}: ${JSON.stringify(result)}`;
      expect(Math.max(...result.finishes), summary).toBeLessThan(TIME_LIMIT_SECONDS);
      expect(result.rolledSeconds, summary).toBe(0);
      expect(result.teleports, summary).toBe(0);
      expect(result.offRoadSeconds, summary).toBeLessThan(5);
      return Math.min(...result.finishes);
    });
    expect(normal).toBeGreaterThan(hard + 2);
  });

  it("has everybody in the same car, standing on its wheels on the grid", () => {
    const { session, tick } = lineUp("normal", "circuit", undefined, undefined, car);
    const heights = session.racers.map(({ vehicle }) => vehicle.currentPose.position.y);
    for (let ticks = 0; ticks < 60; ticks++) tick();
    session.racers.forEach(({ vehicle }, index) => {
      expect(vehicle.wheelsInContact).toBe(4);
      expect(Math.abs(vehicle.currentPose.position.y - (heights[index] ?? 0))).toBeLessThan(0.01);
    });
    while (session.race.seconds < 4) tick();
    // In first gear only the revs tell them apart: every engine is at work in its own range.
    const { redlineRpm } = CARS[car].tuning.engine;
    session.racers.slice(0, session.player).forEach(({ vehicle }) => expect(vehicle.currentPose.rpm).toBeLessThanOrEqual(redlineRpm));
  });
});
