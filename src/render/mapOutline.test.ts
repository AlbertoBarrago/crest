import { describe, expect, it } from "vitest";
import { TRACKS } from "../track/catalogue";
import { buildTrack } from "../track/track";
import { buildMapOutline, mapHeading, toMap } from "./mapOutline";

const turned = (yaw: number): { x: number; y: number; z: number; w: number } => ({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) });

describe.each(TRACKS)("the map of $name", ({ definition }) => {
  const track = buildTrack(definition);
  const { viewBox, path, startLine } = buildMapOutline(track);

  it("holds the whole lap, with room around it", () => {
    for (const { position } of track.stations) {
      const { x, y } = toMap(position);
      expect(x).toBeGreaterThan(viewBox.x + 10);
      expect(x).toBeLessThan(viewBox.x + viewBox.width - 10);
      expect(y).toBeGreaterThan(viewBox.y + 10);
      expect(y).toBeLessThan(viewBox.y + viewBox.height - 10);
    }
    expect(path.split("L")).toHaveLength(track.stations.length);
    expect(path.endsWith("Z")).toBe(true);
  });

  it("draws the road where the cars are, with the line across its start", () => {
    const drawn = path.slice(1, -1).split("L").map((point) => point.split(" ").map(Number));
    track.stations.forEach(({ position }, index) => {
      expect(drawn[index]?.[0]).toBeCloseTo(-position.x, 0);
      expect(drawn[index]?.[1]).toBeCloseTo(-position.z, 0);
    });
    const start = toMap(track.stations[0]?.position ?? { x: NaN, y: NaN, z: NaN });
    expect((startLine.from.x + startLine.to.x) / 2).toBeCloseTo(start.x);
    expect((startLine.from.y + startLine.to.y) / 2).toBeCloseTo(start.y);
    // The track sets off up the map, so its line is level, with its left end on the left.
    expect(startLine.from.y).toBeCloseTo(startLine.to.y);
    expect(startLine.from.x).toBeLessThan(startLine.to.x);
  });

  it("is not mirrored: a car heading up the map has its left on the left", () => {
    const here = toMap({ x: 0, y: 0, z: 0 });
    expect(toMap({ x: 0, y: 0, z: 10 }).y).toBeLessThan(here.y);
    expect(toMap({ x: 10, y: 0, z: 0 }).x).toBeLessThan(here.x);
  });

  it("points a car the way it is going", () => {
    expect(mapHeading(turned(0))).toBeCloseTo(0);
    // A positive turn is to the left: anticlockwise on the map.
    expect(mapHeading(turned(Math.PI / 2))).toBeCloseTo(-90);
    expect(mapHeading(turned(-Math.PI / 4))).toBeCloseTo(45);
  });
});
