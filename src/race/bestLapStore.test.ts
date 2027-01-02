import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FIXED_STEP_SECONDS } from "../core/loop";
import { isLapOf } from "../net/lapCheck";
import { encodeLap } from "../net/lapFile";
import { steadyLap } from "../net/testLap";
import { drivingPose } from "../net/testPose";
import { TRACKS } from "../track/catalogue";
import { buildTrack } from "../track/track";
import { loadBestLap, loadGhost, saveBestLap } from "./bestLapStore";
import { createGhost, type Ghost } from "./ghost";
import { createLapTimer, type LapTimer } from "./lapTimer";

const LEVEL = TRACKS[0]!.id;
const track = buildTrack(TRACKS[0]!.definition);

/** What the browser has saved. */
let saved: Map<string, string>;
/** Characters a value may have before storage is full. */
let room: number;
const warn = vi.spyOn(console, "warn");

beforeEach(() => {
  saved = new Map();
  room = Infinity;
  warn.mockReset();
  vi.stubGlobal("window", {
    localStorage: {
      getItem: (key: string) => saved.get(key) ?? null,
      removeItem: (key: string) => void saved.delete(key),
      setItem(key: string, value: string) {
        if (value.length > room) throw new Error("QuotaExceededError");
        saved.set(key, value);
      },
    },
  });
});
afterEach(() => vi.unstubAllGlobals());

const ghostKey = (): string => [...saved.keys()].find((key) => key.includes("ghost"))!;

/** A visit to the page: what it loads, and laps driven and saved as the game does. */
function visit(): { timer: LapTimer; ghost: Ghost; drive(speed: number): number } {
  const timer = createLapTimer(track, loadBestLap(LEVEL));
  const ghost = createGhost(loadGhost(LEVEL));
  return {
    timer,
    ghost,
    /** Drives a lap from the line, and returns its time. */
    drive(speed) {
      const { frames } = steadyLap(track, speed);
      timer.reset();
      ghost.reset(drivingPose({ position: frames[0]!.pose.position }));
      const before = timer.times.best;
      for (const { pose } of frames) {
        timer.step(pose.position, speed, FIXED_STEP_SECONDS);
        ghost.step(pose, timer.times, FIXED_STEP_SECONDS);
      }
      const { best, last } = timer.times;
      if (best !== null && best !== before) saveBestLap(LEVEL, best, ghost.lap);
      return last!;
    },
  };
}

describe("the saved best lap", () => {
  it("comes back with its ghost, which can still be sent to the leaderboard", () => {
    const seconds = visit().drive(45);
    const { timer, ghost } = visit();
    expect(timer.times.best).toBe(seconds);
    expect(ghost.lapSeconds).toBe(seconds);
    expect(ghost.sample(seconds / 2)).not.toBeNull();
    expect(isLapOf(track, encodeLap(ghost.lap!).buffer, seconds)).toBe(true);
    expect(warn).not.toHaveBeenCalled();
  });

  it("is not replaced by a slower lap of a later visit, and is by a faster one", () => {
    const first = visit().drive(45);
    const before = new Map(saved);
    const later = visit();
    later.drive(40);
    expect(later.ghost.lapSeconds).toBe(first);
    expect(saved).toEqual(before);

    const faster = later.drive(50);
    expect(faster).toBeLessThan(first);
    expect(loadBestLap(LEVEL)).toBe(faster);
    expect(loadGhost(LEVEL)?.lapSeconds).toBe(faster);
  });

  it("without a ghost leaves the fastest lap of the session as one, and never saves it", () => {
    saveBestLap(LEVEL, 10, null);
    const before = new Map(saved);
    const { ghost, drive } = visit();
    expect(ghost.lap).toBeNull();
    const seconds = drive(45);
    expect(ghost.lapSeconds).toBe(seconds);
    expect(saved).toEqual(before);
    expect(loadGhost(LEVEL)).toBeNull();
  });

  it("never has the ghost of another lap", () => {
    const lap = steadyLap(track, 45);
    saveBestLap(LEVEL, lap.lapSeconds, lap);
    // A better lap that was too long to record: what the ghost has is the one before.
    saveBestLap(LEVEL, lap.lapSeconds - 1, lap);
    expect(loadBestLap(LEVEL)).toBe(lap.lapSeconds - 1);
    expect(ghostKey()).toBeUndefined();

    const faster = steadyLap(track, 50);
    saveBestLap(LEVEL, faster.lapSeconds, faster);
    saved.set(ghostKey(), saved.get(ghostKey())!.replace(/^\S+/, "12.5"));
    expect(loadGhost(LEVEL)).toBeNull();
  });

  it("is not lost to a tab that did not know of it", () => {
    const faster = steadyLap(track, 50);
    const slower = steadyLap(track, 45);
    saveBestLap(LEVEL, faster.lapSeconds, faster);
    saveBestLap(LEVEL, slower.lapSeconds, slower);
    expect(loadBestLap(LEVEL)).toBe(faster.lapSeconds);
    expect(loadGhost(LEVEL)?.lapSeconds).toBe(faster.lapSeconds);
  });

  it("is kept without its ghost when that does not fit", () => {
    const [slower, faster] = [steadyLap(track, 45), steadyLap(track, 50)];
    saveBestLap(LEVEL, slower.lapSeconds, slower);
    room = 100;
    saveBestLap(LEVEL, faster.lapSeconds, faster);
    expect(warn).toHaveBeenCalledOnce();
    expect(loadBestLap(LEVEL)).toBe(faster.lapSeconds);
    expect(loadGhost(LEVEL)).toBeNull();
  });

  it("is read without its ghost when that is corrupt", () => {
    const lap = steadyLap(track, 45);
    saveBestLap(LEVEL, lap.lapSeconds, lap);
    for (const broken of ["", " ", " not base64!", " AAAA"]) {
      warn.mockClear();
      saved.set(ghostKey(), `${lap.lapSeconds}${broken}`);
      expect(loadGhost(LEVEL), broken).toBeNull();
      expect(warn, broken).toHaveBeenCalledOnce();
    }
    expect(loadBestLap(LEVEL)).toBe(lap.lapSeconds);
  });

  it("does not stop the game when storage is blocked", () => {
    vi.stubGlobal("window", {
      get localStorage(): Storage {
        throw new Error("SecurityError");
      },
    });
    const lap = steadyLap(track, 45);
    saveBestLap(LEVEL, lap.lapSeconds, lap);
    expect(loadBestLap(LEVEL)).toBeNull();
    expect(loadGhost(LEVEL)).toBeNull();
    expect(warn).toHaveBeenCalled();
  });
});
