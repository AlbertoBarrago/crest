import { describe, expect, it } from "vitest";
import { TREE_MARGIN } from "../render/woods";
import { TRACKS } from "./catalogue";
import { CIRCUIT } from "./circuit";
import { FLAT_GROUND } from "./ground";
import { bendAt } from "./mesh";
import { buildTrack, type TrackDefinition } from "./track";
import { TRACKSIDE_MARGIN, placeTrackside, type TracksidePoint } from "./trackside";

describe.each(TRACKS)("trackside of $name", ({ definition }) => {
  const track = buildTrack(definition);
  const { guardrails, walls, tyres: tyreWalls, boards } = placeTrackside(track, FLAT_GROUND);
  const tyres = tyreWalls.flatMap(({ stacks }) => stacks);
  const everything: TracksidePoint[] = [...guardrails, ...walls].flatMap(({ points }) => points).concat(tyres, boards);

  const nearest = ({ x, z }: TracksidePoint): { index: number; distance: number } =>
    track.stations.reduce(
      (best, { position }, index) => {
        const distance = Math.hypot(position.x - x, position.z - z);
        return distance < best.distance ? { index, distance } : best;
      },
      { index: -1, distance: Infinity },
    );

  it("stands off the road, between its edge and the trees", () => {
    for (const place of everything) {
      const { distance } = nearest(place);
      expect(distance).toBeGreaterThanOrEqual(track.width / 2 + TRACKSIDE_MARGIN);
      expect(distance).toBeLessThan(track.width / 2 + TREE_MARGIN + 1);
    }
  });

  it("guards the outside of every corner with no gaps", () => {
    track.stations.forEach((station, index) => {
      const bend = bendAt(track, index);
      if (Math.abs(bend) < 1 / 220) return;
      const outside = bend > 0 ? -1 : 1;
      const closest = Math.min(
        ...guardrails
          .filter(({ side }) => side === outside)
          .flatMap(({ points }) => points.map(({ x, z }) => Math.hypot(x - station.position.x, z - station.position.z))),
      );
      expect(closest).toBeLessThan(track.width / 2 + 5);
    });
    for (const { points } of guardrails) {
      points.slice(1).forEach((point, index) => {
        const before = points[index];
        if (before) expect(Math.hypot(point.x - before.x, point.z - before.z)).toBeLessThan(track.spacing * 1.5);
      });
    }
  });

  it("raises rails and boards into sight where the bank drops away", () => {
    const rails = guardrails.flatMap(({ points }) => points);
    expect(Math.max(...rails.map(({ rise }) => rise))).toBeGreaterThan(0.5);
    for (const place of [...rails, ...boards]) {
      const road = track.stations[nearest(place).index];
      const edge = (road?.position.y ?? 0) + Math.abs(road?.left.y ?? 0) * (track.width / 2);
      // Never higher than the edge of the road beside it, never lifted where the ground is level with it.
      expect(place.y + place.rise).toBeLessThan(edge + 0.1);
      expect(place.rise).toBeGreaterThanOrEqual(0);
    }
  });

  it("walls both sides of the start line in one piece each", () => {
    expect(walls.map(({ side }) => side).sort()).toEqual([-1, 1]);
    for (const { points } of walls) {
      expect(Math.min(...points.map(({ z }) => z))).toBeLessThan(-50);
      expect(Math.max(...points.map(({ z }) => z))).toBeGreaterThan(50);
    }
  });

  it("puts tyres and arrows only at corners, pointing the way the road turns", () => {
    expect(tyres.length).toBeGreaterThan(50);
    const arrows = boards.filter(({ kind }) => kind === "left" || kind === "right");
    expect(arrows.length).toBeGreaterThan(10);
    for (const arrow of arrows) {
      expect(Math.sign(bendAt(track, nearest(arrow).index))).toBe(arrow.kind === "left" ? 1 : -1);
    }
    for (const stack of tyres) expect(Math.abs(bendAt(track, nearest(stack).index))).toBeGreaterThan(1 / 150);
  });

  it("counts down to a corner in order", () => {
    const countdown = boards.filter(({ kind }) => kind !== "left" && kind !== "right");
    expect(countdown.slice(0, 3).map(({ kind }) => kind)).toEqual(["150", "100", "50"]);
    for (const board of countdown) {
      const ahead = nearest(board).index + Math.round((Number(board.kind) + 4) / track.spacing);
      expect(Math.abs(bendAt(track, ahead % track.stations.length))).toBeGreaterThan(1 / 230);
    }
  });
});

describe("trackside", () => {
  it("keeps the tyres away from the start gantry when the line is in a tight corner", () => {
    // The same circuit, started from the middle of its first corner.
    const definition: TrackDefinition = { ...CIRCUIT, points: [...CIRCUIT.points.slice(4), ...CIRCUIT.points.slice(0, 4)], jumps: [] };
    const moved = buildTrack(definition);
    expect(Math.abs(bendAt(moved, 0))).toBeGreaterThan(1 / 115);
    const start = moved.stations[0]?.position ?? { x: 0, z: 0 };
    const stacks = placeTrackside(moved, FLAT_GROUND).tyres.flatMap((wall) => wall.stacks);
    expect(stacks.length).toBeGreaterThan(50);
    expect(Math.min(...stacks.map(({ x, z }) => Math.hypot(x - start.x, z - start.z)))).toBeGreaterThan(20);
  });

  it("never counts down across another corner", () => {
    const esses = buildTrack({
      width: 13,
      jumps: [],
      points: [
        { x: 0, y: 1, z: 0 }, { x: 0, y: 1, z: 150 }, { x: 60, y: 1, z: 230 }, { x: 60, y: 1, z: 330 }, { x: 0, y: 1, z: 410 },
        { x: 40, y: 1, z: 520 }, { x: 180, y: 1, z: 540 }, { x: 260, y: 1, z: 420 }, { x: 260, y: 1, z: 200 }, { x: 260, y: 1, z: 0 },
        { x: 180, y: 1, z: -120 }, { x: 60, y: 1, z: -120 },
      ],
    });
    const placed = placeTrackside(esses, FLAT_GROUND).boards;
    const signs = new Set(placed.map(({ kind }) => kind));
    expect(signs.has("left") && signs.has("right")).toBe(true);
    for (const board of placed) {
      if (board.kind === "left" || board.kind === "right") continue;
      const from = esses.stations.reduce(
        (best, { position }, index) => {
          const distance = Math.hypot(position.x - board.x, position.z - board.z);
          return distance < best.distance ? { index, distance } : best;
        },
        { index: 0, distance: Infinity },
      ).index;
      let ahead = 0;
      while (Math.abs(bendAt(esses, (from + ahead) % esses.stations.length)) <= 1 / 220) ahead++;
      expect(Math.abs(ahead * esses.spacing - Number(board.kind))).toBeLessThan(5);
    }
  });
});
