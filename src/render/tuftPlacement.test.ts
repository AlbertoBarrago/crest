import { describe, expect, it } from "vitest";
import { CIRCUIT } from "../track/circuit";
import { buildTrack } from "../track/track";
import { TUFT_MARGIN, placeTufts } from "./tuftPlacement";

describe("tufts of grass", () => {
  const track = buildTrack(CIRCUIT);
  const tufts = placeTufts(track);

  it("never grow on the road", () => {
    const limit = track.width / 2 + TUFT_MARGIN * 0.4;
    const onRoad = tufts.filter(({ x, z }) =>
      track.stations.some(({ position }) => Math.abs(position.x - x) < limit && Math.hypot(position.x - x, position.z - z) < limit),
    );
    expect(onRoad).toEqual([]);
  });

  it("stand on the banks or on the ground, never below it", () => {
    const highest = Math.max(...track.stations.map(({ position, left }) => position.y + Math.abs(left.y) * (track.width / 2)));
    expect(Math.min(...tufts.map(({ y }) => y))).toBeGreaterThanOrEqual(0);
    expect(Math.max(...tufts.map(({ y }) => y))).toBeLessThan(highest);
    expect(tufts.length).toBeGreaterThan(5000);
  });
});
