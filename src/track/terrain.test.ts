import { describe, expect, it } from "vitest";
import { BANK_END, LAID_TO, bankBeside, bankLine } from "./bank";
import { buildTrackMesh } from "./mesh";
import { MAX_SLOPE, buildTerrain } from "./terrain";
import { HILLY_TRACKS } from "./testHills";
import { buildTrack } from "./track";

const SIDES = [1, -1] as const;

describe.each(HILLY_TRACKS)("the land of $name", ({ definition }) => {
  const track = buildTrack(definition);
  const ground = buildTerrain(track, definition.relief);
  const { grid, rim, solidAt, surfaceAt } = ground.terrain!;
  const { x0, z0, cell, columns, rows } = grid;
  const half = track.width / 2;

  /** Height of the land, before it is sunk, at every vertex. */
  const land = Array.from({ length: rows }, (_, row) =>
    Array.from({ length: columns }, (_, column) =>
      // The last row and column are the border, and no cell begins there.
      column < columns - 1 && row < rows - 1 ? ground.heightAt(x0 + column * cell, z0 + row * cell) : rim,
    ),
  );

  it("is nowhere too steep, and never below height 0", () => {
    let steepest = 0;
    let lowest = Infinity;
    land.forEach((heights, row) =>
      heights.forEach((height, column) => {
        lowest = Math.min(lowest, height);
        for (const neighbour of [heights[column + 1], land[row + 1]?.[column]]) {
          if (neighbour !== undefined) steepest = Math.max(steepest, Math.abs(neighbour - height) / cell);
        }
      }),
    );
    expect(steepest).toBeLessThan(MAX_SLOPE + 0.001);
    expect(steepest).toBeGreaterThan(0.2);
    // A car below it is taken for one that fell out of the world.
    expect(lowest).toBeGreaterThan(0);
  });

  it("comes to the height of the rim at its border, far from the road", () => {
    const border = land.flatMap((heights, row) => (row === 0 || row === rows - 1 ? heights : [heights[0]!, heights.at(-1)!]));
    for (const height of border) expect(height).toBeCloseTo(rim, 2);
    for (const { position } of track.stations) {
      expect(Math.min(position.x - x0, x0 + (columns - 1) * cell - position.x)).toBeGreaterThan(395);
      expect(Math.min(position.z - z0, z0 + (rows - 1) * cell - position.z)).toBeGreaterThan(395);
    }
  });

  it("is never above the road, nor above a bank before it lies on the land", () => {
    let least = Infinity;
    track.stations.forEach((station, index) => {
      for (const side of SIDES) {
        for (const share of [0, 0.5]) {
          const { edge, outward, heightAt } = bankBeside(track, index, share, side, ground);
          for (let out = 0; out <= 10; out += 1.25) {
            least = Math.min(least, heightAt(out) - solidAt(edge.x + outward.x * out, edge.z + outward.z * out));
          }
        }
        for (let across = 0; across <= half; across += 1) {
          const out = across * side;
          const { position, left } = station;
          least = Math.min(least, position.y + left.y * out - solidAt(position.x + left.x * out, position.z + left.z * out));
        }
      }
    });
    expect(least).toBeGreaterThan(0.05);
  });

  it("never comes through a bank where that lies on it", () => {
    const { positions, indices } = buildTrackMesh(track, ground).shoulders;
    const columns = bankLine(track, track.stations[0]!, 1, ground).length;
    const perStation = (columns - 1) * 6;
    let least = Infinity;
    for (let first = 0; first < indices.length; first += 3) {
      // The left bank comes first, from its foot inwards, and then the right one, outwards. The foot of both is buried.
      const fromLeft = Math.floor((first % perStation) / 6);
      if (fromLeft === (first < indices.length / 2 ? 0 : columns - 2)) continue;
      const corners = [0, 1, 2].map((corner) => indices[first + corner]! * 3);
      for (const shares of [[1, 1, 1], [1, 1, 0], [0, 1, 1], [1, 0, 1], [4, 1, 1], [1, 4, 1], [1, 1, 4]]) {
        const total = shares.reduce((sum, share) => sum + share);
        const [x, y, z] = [0, 1, 2].map((axis) => corners.reduce((sum, corner, index) => sum + (positions[corner + axis]! * shares[index]!) / total, 0)) as [number, number, number];
        least = Math.min(least, y - solidAt(x, z));
      }
    }
    expect(least).toBeGreaterThan(0.01);
  });

  it("comes up from under the banks where they lie on it, and covers their end", () => {
    for (const station of track.stations) {
      for (const side of SIDES) {
        const line = bankLine(track, station, side, ground);
        const [laid, end] = [line.at(-2)!, line.at(-1)!];
        expect(Math.hypot(end.x - line[0]!.x, end.z - line[0]!.z)).toBeCloseTo(BANK_END);
        expect(laid.y - solidAt(laid.x, laid.z)).toBeGreaterThan(0);
        // A step of a few centimetres at most, where the two change places.
        expect(laid.y - solidAt(laid.x, laid.z)).toBeLessThan(0.25);
        expect(end.y).toBeLessThan(solidAt(end.x, end.z));
      }
    }
  });

  it("knows the height of what one stands on: the road, the bank and the land", () => {
    for (const [index, station] of track.stations.entries()) {
      const { position, left } = station;
      expect(Math.abs(surfaceAt(position.x, position.z) - position.y)).toBeLessThan(0.02);
      for (const side of SIDES) {
        const across = side * half * 0.8;
        expect(Math.abs(surfaceAt(position.x + left.x * across, position.z + left.z * across) - (position.y + left.y * across))).toBeLessThan(0.02);
        const { edge, outward, heightAt } = bankBeside(track, index, 0.5, side, ground);
        for (const out of [1, 6, 12, LAID_TO + 1, 24]) {
          expect(Math.abs(surfaceAt(edge.x + outward.x * out, edge.z + outward.z * out) - heightAt(out))).toBeLessThan(0.05);
        }
      }
    }
  });

  it("leaves room for the banks of every stretch of the road", () => {
    const apart = 2 * (half + BANK_END);
    let closest = Infinity;
    track.stations.forEach(({ position, distance }) => {
      for (const other of track.stations) {
        const along = Math.abs(other.distance - distance);
        if (Math.min(along, track.length - along) < apart * 2) continue;
        closest = Math.min(closest, Math.hypot(other.position.x - position.x, other.position.z - position.z));
      }
    });
    expect(closest).toBeGreaterThan(apart);
  });

  it("is the same on every run", () => {
    expect(buildTerrain(track, definition.relief).terrain!.grid).toEqual(grid);
  });
});
