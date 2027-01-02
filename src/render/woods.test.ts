import { describe, expect, it } from "vitest";
import { shoulderWidth } from "../track/bank";
import { TRACKS } from "../track/catalogue";
import { GALEWIND } from "../track/galewind";
import { FLAT_GROUND } from "../track/ground";
import { buildTrack, type TrackDefinition } from "../track/track";
import { placeTrackside } from "../track/trackside";
import { TREE_BOX } from "./treeBox";
import { CROWN_MARGIN, TREE_MARGIN, placeTrees } from "./woods";

describe.each(TRACKS)("woods of $name", ({ definition }) => {
  const track = buildTrack(definition);
  const trees = placeTrees(track, FLAT_GROUND);

  it("stay off the road and its banks, everywhere on the lap", () => {
    for (const station of track.stations) {
      const { position, left } = station;
      const tooClose = trees.filter(({ x, z }) => {
        const [dx, dz] = [x - position.x, z - position.z];
        // The two banks of a banked road differ in width: measure against the one on the tree's side.
        const side = dx * left.x + dz * left.z > 0 ? 1 : -1;
        return Math.hypot(dx, dz) < track.width / 2 + shoulderWidth(track, station, side, FLAT_GROUND) + TREE_MARGIN;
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
    expect(placeTrees(track, FLAT_GROUND)).toEqual(trees);
  });
});

/** A known road with a forest of its own, and every track that has one. */
const FORESTS: { name: string; definition: TrackDefinition }[] = [
  { name: "a track that asks for it", definition: { ...GALEWIND, woods: { cover: 0.75, depth: 38, firs: 0.72 } } },
  ...TRACKS.filter((entry) => buildTrack(entry.definition).woods),
];

describe.each(FORESTS)("the forest around $name", ({ definition }) => {
  const track = buildTrack(definition);
  const trees = placeTrees(track, FLAT_GROUND);

  it("stands close to the road nearly everywhere, with a few clearings", () => {
    const wooded = track.stations.filter(({ position }) => trees.filter(({ x, z }) => Math.hypot(x - position.x, z - position.z) < 50).length >= 12);
    const share = wooded.length / track.stations.length;
    expect(share).toBeGreaterThan(0.85);
    expect(share).toBeLessThan(1);
  });

  it("keeps its crowns off the signs and the places the replay films from", () => {
    const { boards } = placeTrackside(track, FLAT_GROUND);
    for (const { species, x, z, size } of trees) {
      const crown = (TREE_BOX[species].width / 2) * size;
      const toRoad = Math.min(...track.stations.map(({ position }) => Math.hypot(position.x - x, position.z - z)));
      expect(toRoad - crown).toBeGreaterThan(track.width / 2 + CROWN_MARGIN - 1e-6);
      expect(Math.min(...boards.map((board) => Math.hypot(board.x - x, board.z - z))) - crown).toBeGreaterThan(0);
    }
  });
});
