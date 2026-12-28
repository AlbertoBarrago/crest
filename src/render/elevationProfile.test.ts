import { describe, expect, it } from "vitest";
import { TRACKS } from "../track/catalogue";
import { buildTrack } from "../track/track";
import { buildElevationProfile } from "./elevationProfile";

describe.each(TRACKS)("the elevation of $name", ({ definition }) => {
  const track = buildTrack(definition);
  const { viewBox, ridge, area, climb } = buildElevationProfile(track);
  const drawn = ridge.slice(1).split("L").map((point) => point.split(" ").map(Number));

  it("runs from line to line inside its picture, and ends as high as it starts", () => {
    expect(drawn).toHaveLength(track.stations.length + 1);
    expect(drawn[0]?.[0]).toBe(0);
    expect(drawn.at(-1)?.[0]).toBeCloseTo(viewBox.width, 0);
    expect(drawn.at(-1)?.[1]).toBe(drawn[0]?.[1]);
    for (const [, y] of drawn) {
      expect(y).toBeGreaterThan(0);
      expect(y).toBeLessThan(viewBox.height);
    }
    expect(area.startsWith(ridge)).toBe(true);
  });

  it("is higher on the picture where the road is higher", () => {
    const heights = track.stations.map(({ position }) => position.y);
    const [top, bottom] = [heights.indexOf(Math.max(...heights)), heights.indexOf(Math.min(...heights))];
    expect((drawn[bottom]?.[1] ?? NaN) - (drawn[top]?.[1] ?? NaN)).toBeCloseTo(climb, 1);
    expect(climb).toBeGreaterThan(5);
  });
});
