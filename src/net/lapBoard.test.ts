import { describe, expect, it } from "vitest";
import { FIXED_STEP_SECONDS } from "../core/loop";
import { sampleLap, type LapFrame, type RecordedLap } from "../race/ghost";
import { TRACKS } from "../track/catalogue";
import { buildTrack, type Track } from "../track/track";
import { BOARD_SIZE, MAX_LAP_BYTES, LONGEST_LAP, parseBoard, readName } from "./lapBoard";
import { isLapOf } from "./lapCheck";
import { decodeLap, encodeLap } from "./lapFile";
import { POSE_BYTES } from "./poseFrame";
import { drivingPose } from "./testPose";

/** A lap along the middle of the road at a steady speed, from a few metres before the line to one after it. */
function steadyLap(track: Track, speed: number): RecordedLap {
  const count = track.stations.length;
  const spacing = track.length / count;
  const lapSeconds = track.length / speed;
  const frames: LapFrame[] = [];
  for (let time = -FIXED_STEP_SECONDS; time < lapSeconds + FIXED_STEP_SECONDS; time += FIXED_STEP_SECONDS) {
    const along = (time * speed) / spacing + count;
    const from = track.stations[Math.floor(along) % count]!.position;
    const to = track.stations[(Math.floor(along) + 1) % count]!.position;
    const share = along % 1;
    const between = (a: number, b: number): number => a + (b - a) * share;
    frames.push({ time, pose: drivingPose({ position: { x: between(from.x, to.x), y: between(from.y, to.y), z: between(from.z, to.z) } }) });
  }
  return { lapSeconds, frames };
}
const fileOf = (lap: RecordedLap): ArrayBuffer => encodeLap(lap).buffer;
const tracks = TRACKS.map(({ id, definition }) => ({ id, track: buildTrack(definition) }));

describe("a lap file", () => {
  const { track } = tracks[0]!;
  const lap = steadyLap(track, 45);

  it("gives back the lap that was sent, from the line to the line", () => {
    const back = decodeLap(fileOf(lap), lap.lapSeconds)!;
    for (const seconds of [0, 1.234, lap.lapSeconds / 2, lap.lapSeconds]) {
      const [sent, got] = [lap, back].map((one) => {
        const { previous, current, alpha } = sampleLap(one, seconds)!;
        return previous.position.x + (current.position.x - previous.position.x) * alpha;
      });
      // The corner that a straight line between two poses cuts.
      expect(Math.abs(got! - sent!)).toBeLessThan(0.1);
    }
    expect(sampleLap(back, lap.lapSeconds + 0.1)).toBeNull();
  });

  it("is refused when it is broken", () => {
    const file = fileOf(lap);
    for (const broken of [new ArrayBuffer(0), file.slice(0, 1000), file.slice(0, POSE_BYTES), new ArrayBuffer(POSE_BYTES * 3)]) {
      expect(decodeLap(broken, lap.lapSeconds)).toBeNull();
    }
  });

  it("fits in what the server takes, even the longest", () => {
    expect((LONGEST_LAP * 20 + 5) * POSE_BYTES).toBeLessThan(MAX_LAP_BYTES);
  });
});

describe("the check of a lap", () => {
  it("takes a lap of every track, and of no other", () => {
    for (const { id, track } of tracks) {
      const lap = steadyLap(track, 45);
      for (const other of tracks) expect(isLapOf(other.track, fileOf(lap), lap.lapSeconds), `${id} on ${other.id}`).toBe(other.id === id);
    }
  });

  it("refuses a time that is not the one of the lap, or that no car can do", () => {
    const { track } = tracks[0]!;
    const lap = steadyLap(track, 45);
    expect(isLapOf(track, fileOf(lap), lap.lapSeconds - 0.03)).toBe(false);
    expect(isLapOf(track, fileOf(lap), NaN)).toBe(false);
    const flying = steadyLap(track, 150);
    expect(isLapOf(track, fileOf(flying), flying.lapSeconds)).toBe(false);
  });

  it("refuses half a lap, one with a hole, one across the grass and one backwards", () => {
    const { track } = tracks[0]!;
    const lap = steadyLap(track, 45);
    const { frames, lapSeconds } = lap;
    const half = frames.slice(0, Math.floor(frames.length / 2));
    expect(isLapOf(track, fileOf({ lapSeconds, frames: half }), half.at(-1)!.time)).toBe(false);
    expect(isLapOf(track, fileOf({ lapSeconds, frames: frames.filter((_, index) => index < 300 || index > 320) }), lapSeconds)).toBe(false);
    const unreadable = frames.map(({ time, pose }) => ({ time, pose: { ...pose, rotation: { x: 0, y: 0, z: 0, w: 0 } } }));
    expect(isLapOf(track, fileOf({ lapSeconds, frames: unreadable }), lapSeconds)).toBe(false);
    const still = frames.map(({ time }) => ({ time, pose: frames[0]!.pose }));
    expect(isLapOf(track, fileOf({ lapSeconds, frames: still }), lapSeconds)).toBe(false);
    const away = frames.map(({ time, pose }) => ({ time, pose: { ...pose, position: { ...pose.position, x: pose.position.x + 60 } } }));
    expect(isLapOf(track, fileOf({ lapSeconds, frames: away }), lapSeconds)).toBe(false);
    const backwards = frames.map(({ time }, index) => ({ time, pose: frames[frames.length - 1 - index]!.pose }));
    expect(isLapOf(track, fileOf({ lapSeconds, frames: backwards }), lapSeconds)).toBe(false);
  });
});

describe("a board", () => {
  const lap = { id: "0123456789abcdef", name: "Ada", seconds: 31.2, mine: true };

  it("is read as it is sent, and refused as a whole when any of it is wrong", () => {
    expect(parseBoard([lap, { ...lap, name: "Zoë", mine: false }])).toHaveLength(2);
    for (const wrong of [{ id: "x" }, { name: " " }, { seconds: -1 }, { seconds: "31" }, { seconds: 1e9 }]) expect(parseBoard([lap, { ...lap, ...wrong }])).toBeNull();
    for (const wrong of [null, {}, "x", [null], Array(BOARD_SIZE + 1).fill(lap)]) expect(parseBoard(wrong)).toBeNull();
  });

  it("has names that went through a header", () => {
    expect(readName(encodeURIComponent("Zoë 🏁"))).toBe("Zoë 🏁");
    for (const wrong of [null, "%E0%A4%A", "%00", ""]) expect(readName(wrong)).toBeNull();
  });
});
