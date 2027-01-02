import { describe, expect, it } from "vitest";
import { shoulderWidth } from "../track/bank";
import { TRACKS } from "../track/catalogue";
import { GALEWIND } from "../track/galewind";
import { FLAT_GROUND } from "../track/ground";
import { buildTerrain } from "../track/terrain";
import { HILLY_TRACKS } from "../track/testHills";
import { buildTrack, type TrackDefinition } from "../track/track";
import { placeTrackside } from "../track/trackside";
import { createSlopeView } from "./hillsides";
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

/** The hills as they are, and with a forest of their own. */
const HILLS: typeof HILLY_TRACKS = HILLY_TRACKS.flatMap(({ name, definition }) => [
  { name, definition },
  ...(definition.woods ? [] : [{ name: `${name}, in a forest`, definition: { ...definition, woods: { cover: 0.75, depth: 30, firs: 0.5 } } }]),
]);

describe.each(HILLS)("the trees of $name", ({ definition }) => {
  const track = buildTrack(definition);
  const ground = buildTerrain(track, definition.relief);
  const { surfaceAt } = ground.terrain!;
  const trees = placeTrees(track, ground);
  const fromRoad = ({ x, z }: { x: number; z: number }): number =>
    Math.min(...track.stations.map(({ position }) => Math.hypot(position.x - x, position.z - z))) - track.width / 2;

  it("stand on the land, or a little in it on a slope, and never above it", () => {
    for (const { x, y, z, size } of trees) {
      const [rim, feet] = [0.3 * size, surfaceAt(x, z)];
      // All round the trunk, the land is at its foot or above it.
      const lowest = Math.min(...Array.from({ length: 12 }, (_, nth) => surfaceAt(x + rim * Math.cos((nth * Math.PI) / 6), z + rim * Math.sin((nth * Math.PI) / 6))));
      expect(y - lowest).toBeLessThan(0.05);
      expect(feet - y).toBeLessThan(0.4);
    }
  });

  it("stay off the road, and few enough to draw", () => {
    expect(Math.min(...trees.map(fromRoad))).toBeGreaterThan(5);
    expect(trees.length).toBeGreaterThan(500);
    expect(trees.length).toBeLessThan(6000);
  });

  it("grow on the slopes one sees from the road, far from it too", () => {
    const isSeen = createSlopeView(track, ground);
    const far = trees.filter((tree) => fromRoad(tree) > 60);
    expect(far.filter(({ x, z }) => isSeen(x, z)).length).toBeGreaterThan(100);
  });

  it("are the same on every run", () => {
    expect(placeTrees(track, ground)).toEqual(trees);
  });
});

describe("the slopes one sees from the road", () => {
  /** A straight road along +Z at height 0, and a ridge beside it on the left, its top at `x` 100. */
  const ridge = { heightAt: (x: number) => Math.max(0, 30 - Math.abs(x - 100) * 0.5), terrain: null };
  const track = buildTrack(GALEWIND);
  const stations = Array.from({ length: 100 }, (_, index) => ({ ...track.stations[0]!, position: { x: 0, y: 0, z: index * 2 } }));
  const isSeen = createSlopeView({ ...track, stations, spacing: 2 }, ridge);

  it("are those turned towards it, not the far side of a hill nor level ground", () => {
    expect(isSeen(70, 100)).toBe(true);
    expect(isSeen(130, 100)).toBe(false);
    expect(isSeen(-150, 100)).toBe(false);
  });
});

describe("clearings", () => {
  it("leaves the clearings a track names open on both sides, and the rest of its forest as it was", () => {
    const woods = { cover: 1, depth: 38, firs: 0.5 };
    const [from, to] = [600, 800] as const;
    const track = buildTrack({ ...GALEWIND, woods });
    const closed = placeTrees(track, FLAT_GROUND);
    const open = placeTrees(buildTrack({ ...GALEWIND, woods: { ...woods, clearings: [[from, to]] } }), FLAT_GROUND);
    const inClearing = ({ x, z }: { x: number; z: number }): boolean => {
      const away = track.stations.map(({ position }) => Math.hypot(position.x - x, position.z - z));
      const { distance } = track.stations[away.indexOf(Math.min(...away))]!;
      return distance >= from && distance <= to;
    };
    expect(open.filter((tree) => !inClearing(tree))).toEqual(closed.filter((tree) => !inClearing(tree)));
    // A lone tree here and there is left.
    expect(open.filter(inClearing).length).toBeLessThan(closed.filter(inClearing).length * 0.15);
  });
});
