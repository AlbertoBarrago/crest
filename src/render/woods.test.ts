import { describe, expect, it } from "vitest";
import { TRACKS } from "../track/catalogue";
import { shoulderWidth } from "../track/mesh";
import { buildTrack } from "../track/track";
import { TREE_MARGIN, placeTrees } from "./woods";

describe.each(TRACKS)("woods of $name", ({ definition }) => {
  const track = buildTrack(definition);
  const trees = placeTrees(track);

  it("stay off the road and its banks, everywhere on the lap", () => {
    for (const station of track.stations) {
      const { position, left } = station;
      const tooClose = trees.filter(({ x, z }) => {
        const [dx, dz] = [x - position.x, z - position.z];
        // The two banks of a banked road differ in width: measure against the one on the tree's side.
        const side = dx * left.x + dz * left.z > 0 ? 1 : -1;
        return Math.hypot(dx, dz) < track.width / 2 + shoulderWidth(track, station, side) + TREE_MARGIN;
      });
      expect(tooClose).toEqual([]);
    }
  });

  it("have both species, and few enough trees to draw", () => {
    const firs = trees.filter((tree) => tree.species === "fir").length;
    expect(firs).toBeGreaterThan(trees.length * 0.2);
    expect(firs).toBeLessThan(trees.length * 0.8);
    expect(trees.length).toBeGreaterThan(500);
    expect(trees.length).toBeLessThan(6000);
  });

  it("are the same on every run", () => {
    expect(placeTrees(track)).toEqual(trees);
  });
});
