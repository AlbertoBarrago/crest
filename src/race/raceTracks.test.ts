import { beforeAll, describe, expect, it } from "vitest";
import { FIXED_STEP_SECONDS } from "../core/loop";
import { initPhysics } from "../physics/world";
import { DEFAULT_TRACK, TRACKS } from "../track/catalogue";
import { MAX_TICKS } from "../replay/recording";
import { START_SECONDS } from "./race";
import { TIMEOUT_MS, race } from "./testRace";

beforeAll(initPhysics);

// The races of the default track are in `raceSession.test.ts`.
describe.each(TRACKS.filter(({ id }) => id !== DEFAULT_TRACK))("a race on $name", { timeout: TIMEOUT_MS }, ({ id }) => {
  it("is driven to the flag by every opponent, on the road and on its wheels, at any difficulty", () => {
    const [easy = 0, normal = 0, hard = 0] = (["easy", "normal", "hard"] as const).map((difficulty) => {
      const result = race(difficulty, id);
      const summary = `${difficulty}: ${JSON.stringify(result)}`;
      expect(Math.max(...result.finishes), summary).toBeLessThan(result.limit);
      // The replay has room for all of it.
      expect((START_SECONDS + Math.max(...result.finishes)) / FIXED_STEP_SECONDS, summary).toBeLessThan(MAX_TICKS);
      expect(result.rolledSeconds, summary).toBe(0);
      expect(result.teleports, summary).toBe(0);
      expect(result.offRoadSeconds, summary).toBeLessThan(5);
      return Math.min(...result.finishes);
    });
    expect(easy).toBeGreaterThan(normal + 2);
    expect(normal).toBeGreaterThan(hard + 2);
  });
});
