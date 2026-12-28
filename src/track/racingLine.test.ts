import { describe, expect, it } from "vitest";
import { TRACKS } from "./catalogue";
import { DEFAULT_RACING_LINE, buildRacingLine } from "./racingLine";
import { buildTrack, type Track, type TrackDefinition } from "./track";

/** A flat square with rounded corners, 100 m a side. It heads +Z and then +X: every corner is a left turn. */
const SQUARE: TrackDefinition = {
  width: 10,
  jumps: [],
  points: [
    { x: 0, y: 0, z: 0 },
    { x: 0, y: 0, z: 100 },
    { x: 100, y: 0, z: 100 },
    { x: 100, y: 0, z: 0 },
  ],
};

/** Radius of the circle through three consecutive points of a closed path, seen from above. */
function tightestRadius(points: { x: number; z: number }[]): number {
  let tightest = Infinity;
  points.forEach((b, index) => {
    const a = points[(index - 1 + points.length) % points.length];
    const c = points[(index + 1) % points.length];
    if (!a || !c) return;
    const cross = (b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x);
    const sides = Math.hypot(b.x - a.x, b.z - a.z) * Math.hypot(c.x - b.x, c.z - b.z) * Math.hypot(c.x - a.x, c.z - a.z);
    if (Math.abs(cross) > 1e-9) tightest = Math.min(tightest, sides / (2 * Math.abs(cross)));
  });
  return tightest;
}

/** The square of the bend added up along a closed path, 1/m: what the racing line makes as small as it can. */
function totalBend(points: { x: number; z: number }[]): number {
  return points.reduce((sum, b, index) => {
    const a = points[(index - 1 + points.length) % points.length];
    const c = points[(index + 1) % points.length];
    if (!a || !c) return sum;
    const turn = Math.atan2(c.x - b.x, c.z - b.z) - Math.atan2(b.x - a.x, b.z - a.z);
    return sum + Math.atan2(Math.sin(turn), Math.cos(turn)) ** 2 / Math.hypot(b.x - a.x, b.z - a.z);
  }, 0);
}

const tracks: [string, Track][] = [
  ["square", buildTrack(SQUARE)],
  ...TRACKS.map(({ name, definition }): [string, Track] => [name, buildTrack(definition)]),
];

describe.each(tracks)("racing line of the %s", (_name, track) => {
  const line = buildRacingLine(track);

  it("has one point per station and stays on the tarmac, clear of the edges", () => {
    expect(line).toHaveLength(track.stations.length);
    const reach = track.width / 2 - DEFAULT_RACING_LINE.edgeMargin;
    for (const point of line) expect(Math.abs(point.offset)).toBeLessThanOrEqual(reach + 1e-9);
  });

  it("bends less than the centre line", () => {
    expect(totalBend(line.map(({ position }) => position))).toBeLessThan(totalBend(track.stations.map(({ position }) => position)) * 0.9);
  });

  it("uses the width of the road, on both sides", () => {
    const offsets = line.map(({ offset }) => offset);
    const reach = track.width / 2 - DEFAULT_RACING_LINE.edgeMargin;
    expect(Math.max(...offsets) - Math.min(...offsets)).toBeGreaterThan(reach);
  });

  it("never asks for more speed than the car can brake from or accelerate to", () => {
    const { brakingRate, acceleration, topSpeed } = DEFAULT_RACING_LINE;
    line.forEach((point, index) => {
      const next = line[(index + 1) % line.length];
      if (!next) return;
      expect(point.speed).toBeLessThanOrEqual(topSpeed);
      expect(point.speed ** 2 - next.speed ** 2).toBeLessThanOrEqual(2 * brakingRate * track.spacing + 1e-6);
      expect(next.speed ** 2 - point.speed ** 2).toBeLessThanOrEqual(2 * acceleration * track.spacing + 1e-6);
    });
  });

  it("marks braking exactly where the speed falls, and there is some of both", () => {
    line.forEach((point, index) => {
      const next = line[(index + 1) % line.length];
      if (next && point.braking) expect(next.speed).toBeLessThan(point.speed);
    });
    const braking = line.filter((point) => point.braking).length;
    expect(braking).toBeGreaterThan(0);
    expect(braking).toBeLessThan(line.length / 2);
  });
});

// Not true of Thornknot, whose line is tighter than the road at the hairpins: 28.6 m of radius at
// 502 m, where the centre line never goes under 32 m. The line bends as little as it can over the
// whole lap, and between two hairpins that turn opposite ways that means keeping to the inside.
describe.each(tracks.filter(([name]) => name !== "Thornknot"))("racing line of the %s", (_name, track) => {
  it("opens up the tightest corner of the centre line", () => {
    const centre = tightestRadius(track.stations.map(({ position }) => position));
    expect(tightestRadius(buildRacingLine(track).map(({ position }) => position))).toBeGreaterThan(centre * 1.15);
  });
});

describe("racing line through a single corner", () => {
  const track = buildTrack(SQUARE);
  const line = buildRacingLine(track);

  it("cuts to the inside at the apex and runs wide before and after it", () => {
    // Every corner turns left, so the inside is the left: a positive offset.
    const offsets = line.map(({ offset }) => offset);
    const apex = offsets.indexOf(Math.max(...offsets));
    expect(offsets[apex]).toBeGreaterThan(2);
    // Half a side later the car is between two corners, out toward the right edge.
    const halfSide = Math.round(line.length / 8);
    expect(offsets[(apex + halfSide) % line.length]).toBeLessThan(-1);
    expect(offsets[(apex - halfSide + line.length) % line.length]).toBeLessThan(-1);
  });

  it("is slowest at the apex, and brakes before it, not after", () => {
    const slowest = Math.min(...line.map(({ speed }) => speed));
    const slowPoint = line.findIndex(({ speed }) => speed === slowest);
    const offsets = line.map(({ offset }) => offset);
    expect(offsets[slowPoint]).toBeGreaterThan(2);
    expect(line[(slowPoint - 3 + line.length) % line.length]?.braking).toBe(true);
    expect(line[(slowPoint + 3) % line.length]?.braking).toBe(false);
  });
});
