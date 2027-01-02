import { describe, expect, it } from "vitest";
import { TRACKS } from "../track/catalogue";
import { GALEWIND } from "../track/galewind";
import { shoulderWidth } from "../track/mesh";
import { buildTrack, type TrackDefinition } from "../track/track";
import { placeTrackside } from "../track/trackside";
import { TREE_BOX } from "./treeBox";
import { CROWN_MARGIN, TREE_MARGIN, placeTrees } from "./woods";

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

/** A known road with a forest of its own, and every track that has one. */
const FORESTS: { name: string; definition: TrackDefinition }[] = [
  { name: "a track that asks for it", definition: { ...GALEWIND, woods: { cover: 0.75, depth: 38, firs: 0.72 } } },
  ...TRACKS.filter((entry) => buildTrack(entry.definition).woods),
];

describe.each(FORESTS)("the forest around $name", ({ definition }) => {
  const track = buildTrack(definition);
  const trees = placeTrees(track);

  it("stands close to the road nearly everywhere, with a few clearings", () => {
    const wooded = track.stations.filter(({ position }) => trees.filter(({ x, z }) => Math.hypot(x - position.x, z - position.z) < 50).length >= 12);
    const share = wooded.length / track.stations.length;
    expect(share).toBeGreaterThan(0.85);
    expect(share).toBeLessThan(1);
  });

  it("keeps its crowns off the signs and the places the replay films from", () => {
    const { boards } = placeTrackside(track);
    for (const { species, x, z, size } of trees) {
      const crown = (TREE_BOX[species].width / 2) * size;
      const toRoad = Math.min(...track.stations.map(({ position }) => Math.hypot(position.x - x, position.z - z)));
      expect(toRoad - crown).toBeGreaterThan(track.width / 2 + CROWN_MARGIN - 1e-6);
      expect(Math.min(...boards.map((board) => Math.hypot(board.x - x, board.z - z))) - crown).toBeGreaterThan(0);
    }
  });
});

it("leaves the clearings a track names open on both sides, and the rest of its forest as it was", () => {
  const woods = { cover: 1, depth: 38, firs: 0.5 };
  const [from, to] = [600, 800] as const;
  const track = buildTrack({ ...GALEWIND, woods });
  const closed = placeTrees(track);
  const open = placeTrees(buildTrack({ ...GALEWIND, woods: { ...woods, clearings: [[from, to]] } }));
  const inClearing = ({ x, z }: { x: number; z: number }): boolean => {
    const away = track.stations.map(({ position }) => Math.hypot(position.x - x, position.z - z));
    const { distance } = track.stations[away.indexOf(Math.min(...away))]!;
    return distance >= from && distance <= to;
  };
  expect(open.filter((tree) => !inClearing(tree))).toEqual(closed.filter((tree) => !inClearing(tree)));
  // A lone tree here and there is left.
  expect(open.filter(inClearing).length).toBeLessThan(closed.filter(inClearing).length * 0.15);
});
