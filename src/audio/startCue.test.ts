import { describe, expect, it } from "vitest";
import { FIXED_STEP_SECONDS } from "../core/loop";
import { createCircuitLevel } from "../level/level";
import { START_LIGHTS, createRace } from "../race/race";
import { createStartCues } from "./startCue";

const { track } = createCircuitLevel();
if (!track) throw new Error("The circuit has no track");
const waitingRace = () => createRace(track, [3], 1);
const onTheGrid = [track.stations.at(-3)!.position];

describe("the sound of the start", () => {
  it("is one cue for each light and one when they go out", () => {
    const race = waitingRace();
    const cueOf = createStartCues();
    const cues: (string | null)[] = [];
    for (let tick = 0; tick < 360; tick++) {
      race.step(onTheGrid, FIXED_STEP_SECONDS);
      cues.push(cueOf(race));
    }
    expect(cues.filter(Boolean)).toEqual([...new Array<string>(START_LIGHTS).fill("light"), "go"]);
  });

  it("begins again when the race is started over during the lights", () => {
    const cueOf = createStartCues();
    cueOf({ lights: 3, started: false, seconds: 0 });
    expect(cueOf({ lights: 0, started: false, seconds: 0 })).toBeNull();
    expect(cueOf({ lights: 1, started: false, seconds: 0 })).toBe("light");
  });

  it("is silent without a race, after one given up, and for a start long gone", () => {
    const cueOf = createStartCues();
    expect(cueOf(null)).toBeNull();
    cueOf({ lights: 2, started: false, seconds: 0 });
    expect(cueOf(null)).toBeNull();
    expect(cueOf({ lights: 0, started: true, seconds: 0.1 })).toBeNull();
    cueOf({ lights: 5, started: false, seconds: 0 });
    expect(cueOf({ lights: 0, started: true, seconds: 4 })).toBeNull();
  });
});
