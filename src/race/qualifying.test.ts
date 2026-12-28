import { describe, expect, it } from "vitest";
import { createTrackLevel } from "../level/level";
import { DIFFICULTIES } from "../settings/settings";
import { TRACKS } from "../track/catalogue";
import { surveyRoad } from "./driver";
import { estimateLap, rankQualifiers, setTimes, type Qualifier } from "./qualifying";
import { PLAYER, opponentsAt } from "./raceSession";

const opponents = opponentsAt("normal");
const { track } = createTrackLevel("circuit");
if (!track) throw new Error("The level has no track");
const road = surveyRoad(track);

describe("the times of the opponents", () => {
  it("are their usual lap, give or take a little", () => {
    const usual = opponents.map(({ pace }) => estimateLap(road, pace));
    const times = (random: () => number): number[] => setTimes(road, opponents, random).map(({ time }) => time ?? Number.NaN);
    expect(times(() => 0.5)).toEqual(usual);
    for (const [index, seconds] of usual.entries()) {
      expect(times(() => 0)[index]).toBeCloseTo(seconds * 0.985, 6);
      expect(times(() => 1)[index]).toBeCloseTo(seconds * 1.015, 6);
    }
  });

  it("can put two drivers of nearly the same pace the other way round, not the first and the last", () => {
    const draws = [1, 0, 0.5, 0.5, 0];
    const order = rankQualifiers(setTimes(road, opponents, () => draws.shift() ?? 0.5), null).map(({ entrant }) => entrant.name);
    expect(order.indexOf("Moro")).toBeLessThan(order.indexOf("Vega"));
    expect(order.indexOf("Vega")).toBeLessThan(order.indexOf("Falco"));
  });

  it.each(TRACKS)("are shorter the faster the opponent, on $name", ({ id }) => {
    const level = createTrackLevel(id);
    const survey = surveyRoad(level.track!);
    for (const difficulty of DIFFICULTIES) {
      const laps = opponentsAt(difficulty).map(({ pace }) => estimateLap(survey, pace));
      expect(laps).toEqual([...laps].sort((a, b) => a - b));
    }
  });
});

describe("the grid", () => {
  const times: Qualifier[] = opponents.map((entrant, index) => ({ entrant, time: [33, 31, 34, 32, 35][index]! }));
  const names = (playerBest: number | null): string[] => rankQualifiers(times, playerBest).map(({ entrant }) => entrant.name);

  it("goes from the shortest time to the longest, the player's among them", () => {
    expect(names(32.5)).toEqual(["Moro", "Dune", "You", "Vega", "Kestrel", "Falco"]);
    expect(names(30)[0]).toBe("You");
    expect(names(36).at(-1)).toBe("You");
  });

  it("has the player last without a time", () => {
    const ranking = rankQualifiers(times, null);
    expect(ranking.at(-1)).toEqual({ entrant: PLAYER, time: null });
    expect(ranking).toHaveLength(6);
  });

  it("puts the player behind whoever set the same time first", () => {
    expect(names(32).slice(0, 3)).toEqual(["Moro", "Dune", "You"]);
  });
});
