import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { TRACKS } from "../track/catalogue";
import { CIRCUIT } from "../track/circuit";
import { FLAT_GROUND } from "../track/ground";
import { buildTrackMesh } from "../track/mesh";
import { buildTerrain } from "../track/terrain";
import { HILLY_TRACKS } from "../track/testHills";
import { buildTrack, type Station, type Track } from "../track/track";
import { TUFT_MARGIN, placeTufts } from "./tuftPlacement";

/** Two straight flat roads side by side, `apart` metres between their centre lines: out on one, back on the other. */
function parallelRoads(apart: number): Track {
  const spacing = 2;
  const count = 60;
  const road = (x: number, heading: 1 | -1, first: number): Station[] =>
    Array.from({ length: count }, (_, index) => ({
      position: { x, y: 0.05, z: (heading === 1 ? index : count - 1 - index) * spacing },
      forward: { x: 0, y: 0, z: heading },
      left: { x: heading, y: 0, z: 0 },
      up: { x: 0, y: 1, z: 0 },
      distance: (first + index) * spacing,
    }));
  const stations = [...road(0, 1, 0), ...road(apart, -1, count)];
  return { ...buildTrack(CIRCUIT), stations, spacing, length: stations.length * spacing };
}

describe.each(TRACKS)("tufts of grass of $name", ({ definition }) => {
  const track = buildTrack(definition);
  const tufts = placeTufts(track, FLAT_GROUND);

  it("never grow on the road", () => {
    const limit = track.width / 2 + TUFT_MARGIN * 0.4;
    const onRoad = tufts.filter(({ x, z }) =>
      track.stations.some(({ position }) => Math.abs(position.x - x) < limit && Math.hypot(position.x - x, position.z - z) < limit),
    );
    expect(onRoad).toEqual([]);
    expect(tufts.length).toBeGreaterThan(5000);
  });

  it("stand on the surface that is drawn, neither floating nor buried", () => {
    const { shoulders } = buildTrackMesh(track, FLAT_GROUND);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(shoulders.positions, 3));
    geometry.setIndex(new THREE.BufferAttribute(shoulders.indices, 1));
    const banks = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial());
    const down = new THREE.Vector3(0, -1, 0);
    const gaps = tufts
      .filter((_, index) => index % 23 === 0)
      .map(({ x, y, z }) => {
        const hit = new THREE.Raycaster(new THREE.Vector3(x, 100, z), down).intersectObject(banks)[0];
        return Math.abs(y - (hit?.point.y ?? 0));
      });
    expect(Math.max(...gaps)).toBeLessThan(0.05);
  });
});

describe.each(HILLY_TRACKS)("tufts of grass of $name, on its hills", ({ definition }) => {
  const track = buildTrack(definition);
  const ground = buildTerrain(track, definition.relief);
  const { surfaceAt } = ground.terrain!;
  const tufts = placeTufts(track, ground);

  it("stand on the land and lean with it, both ends of them", () => {
    const floating = tufts.filter(({ x, y, z, slope }) => {
      if (!slope) return true;
      const ends = [[0, 0], [0.3, 0], [-0.3, 0], [0, 0.3], [0, -0.3]] as const;
      // Where two stretches of bank or two cells of the land meet there is a crease under it.
      return ends.some(([dx, dz]) => Math.abs(y + slope.x * dx + slope.z * dz - surfaceAt(x + dx, z + dz)) > 0.08);
    });
    expect(tufts.filter(({ x, y, z }) => Math.abs(y - surfaceAt(x, z)) > 0.05)).toEqual([]);
    expect(floating.length).toBeLessThan(tufts.length * 0.01);
  });

  it("are as thick as beside a road on flat ground, and off the road", () => {
    const perMetre = tufts.length / track.length;
    expect(perMetre).toBeGreaterThan(10);
    expect(perMetre).toBeLessThan(20);
    const toRoad = Math.min(...tufts.map(({ x, z }) => Math.min(...track.stations.map(({ position }) => Math.hypot(position.x - x, position.z - z)))));
    expect(toRoad).toBeGreaterThan(track.width / 2 + TUFT_MARGIN * 0.4);
  });
});

describe("tufts of grass", () => {
  it("keep off another road running close by", () => {
    for (const apart of [18, 20, 22]) {
      const roads = parallelRoads(apart);
      // Away from the ends, where the made-up track cuts straight across to the other road.
      const between = placeTufts(roads, FLAT_GROUND).filter(({ z }) => z > 4 && z < 112);
      expect(between.length).toBeGreaterThan(100);
      const tooClose = between.filter(({ x }) => Math.min(Math.abs(x), Math.abs(x - apart)) < roads.width / 2 + 0.8);
      expect(tooClose).toEqual([]);
    }
  });
});
