import { describe, expect, it } from "vitest";
import { DIFFICULTIES } from "../settings/settings";
import { TRACKS } from "../track/catalogue";
import { OPPONENT_LAPS } from "./opponentLaps";
import { rankQualifiers, setTimes, type Qualifier } from "./qualifying";
import { PLAYER, opponentsAt } from "./raceSession";

const opponents = opponentsAt("normal");

describe("the times of the opponents", () => {
  it("are their usual lap, give or take a little", () => {
    const usual = OPPONENT_LAPS.circuit.normal;
    const times = (random: () => number): number[] => setTimes("circuit", "normal", random).map(({ time }) => time ?? Number.NaN);
    expect(times(() => 0.5)).toEqual(usual);
    for (const [index, seconds] of usual.entries()) {
      expect(times(() => 0)[index]).toBeCloseTo(seconds * 0.985, 6);
      expect(times(() => 1)[index]).toBeCloseTo(seconds * 1.015, 6);
    }
  });

  it("can put two drivers of nearly the same pace the other way round, not the first and the last", () => {
    const draws = [1, 0, 0.5, 0.5, 0];
    const order = rankQualifiers(setTimes("circuit", "normal", () => draws.shift() ?? 0.5), null).map(({ entrant }) => entrant.name);
    expect(order.indexOf("Moro")).toBeLessThan(order.indexOf("Vega"));
    expect(order.indexOf("Vega")).toBeLessThan(order.indexOf("Falco"));
  });

  it.each(TRACKS)("are shorter the faster the opponent, on $name", ({ id }) => {
    for (const difficulty of DIFFICULTIES) {
      const laps = OPPONENT_LAPS[id][difficulty];
      expect(laps).toHaveLength(opponentsAt(difficulty).length);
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
