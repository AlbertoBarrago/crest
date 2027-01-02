import { describe, expect, it } from "vitest";
import { FIXED_STEP_SECONDS } from "../core/loop";
import { createCircuitLevel, createTrackLevel } from "../level/level";
import type { Vec3 } from "../physics/math";
import type { LapTimes } from "../race/lapTimer";
import { TRACKS } from "../track/catalogue";
import { nearestStation } from "../track/nearest";
import type { Track } from "../track/track";
import { NO_HIT } from "../vehicle/pose";
import type { VehiclePose } from "../vehicle/vehicle";
import { MIN_SHOT_TICKS, planShots, shotAt } from "./director";
import { SLOW_MOTION, createPlayback } from "./playback";
import { MAX_TICKS, TRIM_TICKS, createRecording } from "./recording";

const { track, land, trackside } = createCircuitLevel();
if (!track) throw new Error("The circuit has no track");

function poseAt(position: Vec3): VehiclePose {
  return {
    position,
    rotation: { x: 0, y: 0, z: 0, w: 1 },
    wheels: [],
    speed: 0,
    rpm: 0,
    gear: 1,
    throttle: 0,
    braking: 0,
    boosting: false,
    boostCharge: 0,
    longAccel: 0,
    latAccel: 0,
    slip: 0,
    drifting: false,
    airborne: false,
    landings: 0,
    landingImpact: 0,
    ...NO_HIT,
  };
}
const ahead = (z: number): VehiclePose => poseAt({ x: 0, y: 0, z });

/** Where a car is at each tick if it follows the centre line at `speed` for `seconds`. */
function lapAt(speed: number, seconds: number, on: Track = track!): Vec3[] {
  return Array.from({ length: Math.round(seconds / FIXED_STEP_SECONDS) }, (_, tick) => {
    const along = (tick * FIXED_STEP_SECONDS * speed) / on.spacing;
    const from = on.stations[Math.floor(along) % on.stations.length]!.position;
    const to = on.stations[(Math.floor(along) + 1) % on.stations.length]!.position;
    const share = along % 1;
    return { x: from.x + (to.x - from.x) * share, y: from.y + (to.y - from.y) * share, z: from.z + (to.z - from.z) * share };
  });
}

describe("recording", () => {
  const times = (starts: number, laps: number): LapTimes => ({
    running: true,
    current: 0,
    last: null,
    best: null,
    laps,
    starts,
    lastWasBest: false,
  });

  it("starts the replay from the latest counted lap", () => {
    const recording = createRecording();
    const drive = (ticks: number, starts: number, laps: number): void => {
      for (let tick = 0; tick < ticks; tick++) recording.step([ahead(tick)], times(starts, laps));
    };
    drive(10, 0, 0);
    drive(100, 1, 0);
    expect(recording.highlight).toBe(0);
    drive(100, 2, 1);
    expect(recording.highlight).toBe(10);
    // The second lap does not count, the third does.
    drive(100, 3, 1);
    expect(recording.highlight).toBe(10);
    drive(1, 4, 2);
    expect(recording.highlight).toBe(210);
  });

  it("keeps only the last minutes, and the highlight on the same tick", () => {
    const recording = createRecording();
    const total = MAX_TICKS + TRIM_TICKS;
    for (let tick = 0; tick < total; tick++) {
      recording.step([ahead(tick)], times(tick < 5000 ? 1 : 2, tick < 9000 ? 0 : 1));
    }
    expect(recording.ticks.length).toBe(MAX_TICKS);
    expect(recording.ticks.at(-1)?.[0]?.position.z).toBe(total - 1);
    expect(recording.ticks[recording.highlight]?.[0]?.position.z).toBe(5000);
  });
});

describe("playback", () => {
  const ticks = Array.from({ length: 61 }, (_, tick) => [ahead(tick)]);

  it("runs on recorded time, slower in slow motion, and stops at the end", () => {
    const playback = createPlayback(ticks, 0);
    expect(playback.duration).toBeCloseTo(1);
    playback.advance(0.5);
    expect(playback.tick + playback.alpha).toBeCloseTo(30);
    playback.slow = true;
    expect(playback.advance(0.2)).toBeCloseTo(0.2 * SLOW_MOTION);
    playback.slow = false;
    playback.advance(5);
    expect(playback.seconds).toBeCloseTo(1);
    expect(playback.paused).toBe(true);
    expect(playback.cars[0]?.current.position.z).toBe(60);
    expect(playback.alpha).toBe(1);
    playback.paused = false;
    expect(playback.seconds).toBe(0);
  });

  it("does not sweep a car that was put somewhere else", () => {
    const playback = createPlayback([[ahead(0)], [ahead(200)], [ahead(201)]], 0);
    playback.advance(FIXED_STEP_SECONDS / 2);
    expect(playback.cars[0]?.current.position.z).toBe(0);
    playback.advance(FIXED_STEP_SECONDS);
    expect(playback.cars[0]?.previous.position.z).toBe(200);
  });

  it("copes with a recording of a single tick", () => {
    const playback = createPlayback([[ahead(3)]], 0);
    playback.advance(1);
    expect(playback.cars[0]?.current.position.z).toBe(3);
  });
});

describe.each(TRACKS)("director on $name", ({ id }) => {
  const level = createTrackLevel(id);
  const track = level.track!;

  it.each([4, 25, 45, 75])("covers a drive at %i m/s with shots of a watchable length", (speed) => {
    const path = lapAt(speed, 90, track);
    const shots = planShots(track, level.trackside.boards, path, level.land!);
    expect(shots[0]?.from).toBe(0);
    expect(shots.at(-1)?.to).toBe(path.length);
    shots.forEach((shot, index) => {
      if (index > 0) expect(shot.from).toBe(shots[index - 1]?.to);
      expect(shot.to - shot.from).toBeGreaterThanOrEqual(MIN_SHOT_TICKS);
    });
    // Beside the road is where most of a race is watched from.
    expect(shots.filter(({ framing }) => framing.kind === "trackside").length).toBeGreaterThan(shots.length / 2);
  });

  it("sets the trackside cameras off the road and within sight of the car", () => {
    const path = lapAt(45, 90, track);
    for (const { from, to, framing } of planShots(track, level.trackside.boards, path, level.land!)) {
      if (framing.kind !== "trackside") continue;
      const nearest = nearestStation(track, framing.position, 0, 0, track.stations.length);
      expect(nearest.distance).toBeGreaterThan(track.width / 2 + 1);
      for (const { x, z } of path.slice(from, to)) {
        expect(Math.hypot(x - framing.position.x, z - framing.position.z)).toBeLessThan(150);
      }
    }
  });
});

describe("director", () => {
  it("changes shot when the car is put somewhere else", () => {
    const path = [...lapAt(40, 7), ...lapAt(40, 7)];
    const shots = planShots(track, trackside.boards, path, land!);
    const jump = path.length / 2;
    expect(shots.some(({ from }) => from === jump)).toBe(true);
    expect(shotAt(shots, jump)?.from).toBe(jump);
    expect(shotAt(shots, jump - 1)?.to).toBe(jump);
  });
});
