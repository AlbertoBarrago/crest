import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { createLevel } from "../level/level";
import { LAID_TO, bankBeside } from "../track/bank";
import { buildTrackMesh } from "../track/mesh";
import { HILLY_TRACKS } from "../track/testHills";
import { trackCircle } from "../track/track";
import { buildBackdrop, type Colour } from "./backdrop";
import { drawDistance } from "./drawDistance";
import { buildChunks, lightBanksAsLand } from "./landView";

const HAZE: Colour = [0.65, 0.36, 0.19];

describe.each(HILLY_TRACKS)("the picture of the land of $name", ({ name, definition }) => {
  const level = createLevel(name, definition);
  const track = level.track!;
  const land = level.land!;
  const terrain = land.terrain!;
  const { grid, rim, solidAt } = terrain;
  const chunks = buildChunks(track, land.heightAt, terrain);
  const summit = Math.max(...track.stations.map(({ position }) => position.y));
  const circle = trackCircle(track);
  const ridges = buildBackdrop({ ...circle, rim, summit }, HAZE);

  it("has the very triangles that are solid, all of them, facing up", () => {
    let triangles = 0;
    let gap = 0;
    let level = 1;
    const [a, b, c, side, other] = Array.from({ length: 5 }, () => new THREE.Vector3()) as [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3];
    for (const chunk of chunks) {
      const [position, index] = [chunk.getAttribute("position"), chunk.getIndex()!];
      triangles += index.count / 3;
      for (let first = 0; first < index.count; first += 3) {
        a.fromBufferAttribute(position, index.getX(first));
        b.fromBufferAttribute(position, index.getX(first + 1));
        c.fromBufferAttribute(position, index.getX(first + 2));
        level = Math.min(level, side.subVectors(b, a).cross(other.subVectors(c, a)).normalize().y);
        // In the middle of its long side, where a cell split the other way would be wrong.
        for (const [p, q] of [[a, b], [b, c], [c, a]] as const) {
          gap = Math.max(gap, Math.abs((p.y + q.y) / 2 - solidAt((p.x + q.x) / 2, (p.z + q.z) / 2 - 1e-5)));
        }
      }
    }
    expect(triangles).toBe((grid.columns - 1) * (grid.rows - 1) * 2);
    expect(level).toBeGreaterThan(0.5);
    // At the border of the grid itself the land is already that of the rim.
    expect(gap).toBeLessThan(0.02);
  });

  it("is grass beside the road and woods behind, with nothing in between brighter than the grass", () => {
    const near: number[] = [];
    const far: number[] = [];
    for (const chunk of chunks) {
      const [position, colour] = [chunk.getAttribute("position"), chunk.getAttribute("color")];
      for (let index = 0; index < position.count; index += 7) {
        const [x, z] = [position.getX(index), position.getZ(index)];
        const beside = Math.min(...track.stations.map((station) => Math.hypot(station.position.x - x, station.position.z - z))) - track.width / 2;
        expect(colour.getY(index)).toBeLessThanOrEqual(1);
        if (beside < LAID_TO + 15) near.push(colour.getY(index));
        if (beside > 180) far.push(colour.getY(index));
      }
    }
    expect(Math.min(...near)).toBe(1);
    expect(Math.max(...far)).toBeLessThan(0.4);
    expect(near.length).toBeGreaterThan(100);
    expect(far.length).toBeGreaterThan(1000);
  });

  it("is lit the same on both sides of the edge of the banks", () => {
    const { shoulders } = buildTrackMesh(track, land);
    const banks = new THREE.BufferGeometry();
    banks.setAttribute("position", new THREE.BufferAttribute(shoulders.positions, 3));
    banks.setIndex(new THREE.BufferAttribute(shoulders.indices, 1));
    banks.computeVertexNormals();
    const before = banks.getAttribute("normal").clone();
    lightBanksAsLand(banks, land.heightAt);
    const [position, normal] = [banks.getAttribute("position"), banks.getAttribute("normal")];

    const expected = new THREE.Vector3();
    const found = new THREE.Vector3();
    track.stations.forEach((_, index) => {
      const { edge, outward } = bankBeside(track, index, 0, 1, land);
      const [x, z] = [edge.x + outward.x * LAID_TO, edge.z + outward.z * LAID_TO];
      // The left bank comes first in the mesh, from its foot inwards: the second of eight is where it stops lying on the land.
      const vertex = index * 8 + 1;
      expect(Math.hypot(position.getX(vertex) - x, position.getZ(vertex) - z)).toBeLessThan(0.01);
      expected.set(land.heightAt(x - 4, z) - land.heightAt(x + 4, z), 8, land.heightAt(x, z - 4) - land.heightAt(x, z + 4)).normalize();
      expect(found.fromBufferAttribute(normal, vertex).angleTo(expected)).toBeLessThan(0.01);
    });
    // And at the road it is the bank that it was, where that is high or deep.
    let kept = 0;
    for (let vertex = 0; vertex < position.count; vertex++) if (normal.getX(vertex) === before.getX(vertex)) kept++;
    expect(kept).toBeGreaterThan(50);
  });

  it("is closed all around by ridges, higher than one looks from the summit, and within sight", () => {
    const top = track.stations.find(({ position }) => position.y === summit)!.position;
    const [nearer, farther] = ridges as [(typeof ridges)[0], (typeof ridges)[0]];
    const rows = 7;
    for (let vertex = 5; vertex < farther.positions.length / 3; vertex += rows) expect(farther.positions[vertex * 3 + 1]).toBeGreaterThan(top.y + 5);
    for (const { positions } of [nearer, farther]) {
      for (let vertex = 0; vertex < positions.length / 3; vertex++) {
        const [x, y, z] = [positions[vertex * 3]!, positions[vertex * 3 + 1]!, positions[vertex * 3 + 2]!];
        if (vertex % rows === 0) expect(y).toBeLessThan(rim);
        // The back of a ridge is never seen.
        if (vertex % rows === rows - 1) continue;
        const fromRoad = Math.hypot(x - circle.centre.x, z - circle.centre.z) + circle.radius;
        expect(fromRoad).toBeLessThan(drawDistance(land));
      }
    }
  });

  it("is hazier the farther it is, and has no bright bare patch", () => {
    const hazeOf = ({ colours }: (typeof ridges)[0]): number[] =>
      // Red is what the haze brings: the woods have next to none.
      Array.from({ length: colours.length / 3 }, (_, vertex) => colours[vertex * 3]! / HAZE[0]);
    const [nearer, farther] = ridges.map(hazeOf) as [number[], number[]];
    const crest = (values: number[]): number[] => values.filter((_, vertex) => vertex % 7 === 5);
    expect(Math.max(...crest(nearer))).toBeLessThan(Math.min(...crest(farther)));
    // The foot is lost in it, where the fog ends the land.
    for (const values of [nearer, farther]) for (let vertex = 0; vertex < values.length; vertex += 7) expect(values[vertex]).toBeCloseTo(1, 5);
    for (const { colours } of ridges) {
      for (let vertex = 0; vertex < colours.length / 3; vertex++) {
        const [red, green] = [colours[vertex * 3]!, colours[vertex * 3 + 1]!];
        // Never the yellow-green of grass in the sun, nor brighter than the haze itself.
        expect(red).toBeLessThanOrEqual(HAZE[0] + 1e-6);
        expect(green).toBeLessThan(red);
      }
    }
  });
});
