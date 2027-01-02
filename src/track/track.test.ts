import { describe, expect, it } from "vitest";
import type { Vec3 } from "../physics/math";
import { shoulderLine } from "./bank";
import { TRACKS, type TrackId } from "./catalogue";
import { FLAT_GROUND } from "./ground";
import { KERB_WIDTH, bendAt, buildTrackMesh, kerbRise, type MeshData } from "./mesh";
import { buildTrack, type TrackDefinition } from "./track";

const distance = (a: Vec3, b: Vec3): number => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const dot = (a: Vec3, b: Vec3): number => a.x * b.x + a.y * b.y + a.z * b.z;

/** A flat square with rounded corners, 100 m a side. */
const SQUARE: TrackDefinition = {
  width: 10,
  jumps: [],
  points: [
    { x: 0, y: 0, z: 0 },
    { x: 0, y: 0, z: 100 },
    { x: 100, y: 0, z: 100 },
    { x: 100, y: 0, z: 0 },
  ],
};

/** Y component of the normal of every triangle, from its winding. */
const triangleNormalsY = (mesh: MeshData): number[] => {
  const vertex = (index: number): Vec3 => ({
    x: mesh.positions[index * 3] ?? 0,
    y: mesh.positions[index * 3 + 1] ?? 0,
    z: mesh.positions[index * 3 + 2] ?? 0,
  });
  const normals: number[] = [];
  for (let i = 0; i < mesh.indices.length; i += 3) {
    const [a, b, c] = [vertex(mesh.indices[i] ?? 0), vertex(mesh.indices[i + 1] ?? 0), vertex(mesh.indices[i + 2] ?? 0)];
    const [ux, uz, vx, vz] = [b.x - a.x, b.z - a.z, c.x - a.x, c.z - a.z];
    normals.push(uz * vx - ux * vz);
  }
  return normals;
};

describe("buildTrack", () => {
  const track = buildTrack(SQUARE);

  it("rejects a jump with no run-up or no landing slope", () => {
    const jump = { point: 0, offset: 0, runUp: 10, rise: 1, fall: 0 };
    expect(() => buildTrack({ ...SQUARE, jumps: [jump] })).toThrow();
  });

  it("spaces the stations evenly around a closed loop", () => {
    const { stations, spacing, length } = track;
    expect(spacing).toBeGreaterThan(1.5);
    expect(spacing).toBeLessThan(2.5);
    expect(stations.length * spacing).toBeCloseTo(length);
    stations.forEach((station, index) => {
      const next = stations[(index + 1) % stations.length];
      if (!next) throw new Error("missing station");
      expect(distance(station.position, next.position)).toBeGreaterThan(spacing * 0.9);
      expect(distance(station.position, next.position)).toBeLessThan(spacing * 1.1);
    });
  });

  it("passes through its control points and reports where they are along the lap", () => {
    SQUARE.points.forEach((point, index) => {
      const at = Math.round((track.pointDistances[index] ?? 0) / track.spacing) % track.stations.length;
      expect(distance(track.stations[at]?.position ?? { x: 9, y: 9, z: 9 }, point)).toBeLessThan(track.spacing);
    });
  });

  it("gives every station a right-handed frame with +X as left when heading +Z", () => {
    for (const { forward, left, up } of track.stations) {
      expect(Math.hypot(forward.x, forward.y, forward.z)).toBeCloseTo(1);
      expect(Math.hypot(left.x, left.y, left.z)).toBeCloseTo(1);
      expect(dot(forward, left)).toBeCloseTo(0);
      expect(up.y).toBeGreaterThan(0.9);
    }
    const start = track.stations[0];
    expect(start?.forward.z).toBeGreaterThan(0.6);
    expect(start?.left.x).toBeGreaterThan(0.6);
  });

  it("lowers the left edge for a positive bank", () => {
    const banked = buildTrack({ ...SQUARE, points: SQUARE.points.map((point) => ({ ...point, bank: 0.2 })) });
    for (const station of banked.stations) expect(station.left.y).toBeCloseTo(-Math.sin(0.2));
  });

  it("raises a jump to its full height at the lip and returns to the road after the fall", () => {
    const jump = { point: 0, offset: 20, runUp: 10, rise: 2, fall: 30 };
    const jumped = buildTrack({ ...SQUARE, jumps: [jump] });
    const heightAt = (metres: number): number =>
      jumped.stations[Math.round(metres / jumped.spacing)]?.position.y ?? Number.NaN;

    expect(heightAt(18)).toBeCloseTo(0);
    expect(heightAt(25)).toBeCloseTo(1, 0);
    expect(heightAt(30)).toBeGreaterThan(1.7);
    expect(heightAt(45)).toBeLessThan(1.5);
    expect(heightAt(62)).toBeCloseTo(0);
  });
});

describe("buildTrackMesh", () => {
  const track = buildTrack(SQUARE);
  const mesh = buildTrackMesh(track, FLAT_GROUND);

  it("makes a road as wide as the track, with every triangle facing up", () => {
    const normals = triangleNormalsY(mesh.road);
    expect(normals.length).toBe(track.stations.length * 4);
    expect(Math.min(...normals.map(Math.abs))).toBeGreaterThan(1e-6);
    expect(Math.min(...normals)).toBeGreaterThan(0);

    const left = { x: mesh.road.positions[0] ?? 0, y: mesh.road.positions[1] ?? 0, z: mesh.road.positions[2] ?? 0 };
    const right = { x: mesh.road.positions[6] ?? 0, y: mesh.road.positions[7] ?? 0, z: mesh.road.positions[8] ?? 0 };
    expect(distance(left, right)).toBeCloseTo(track.width);
  });

  it("drops the shoulders to the ground, facing up, outside the road", () => {
    expect(Math.min(...triangleNormalsY(mesh.shoulders))).toBeGreaterThan(0);
    const heights = Array.from(mesh.shoulders.positions).filter((_, index) => index % 3 === 1);
    expect(Math.min(...heights)).toBe(0);
  });

  it("runs the texture forward all the way round, ending the lap at the lap length", () => {
    const along = Array.from(mesh.road.uvs).filter((_, index) => index % 2 === 1);
    const rows = along.filter((_, index) => index % 3 === 0);

    expect(rows[0]).toBe(0);
    expect(rows[rows.length - 1]).toBeCloseTo(track.length);
    rows.slice(1).forEach((distanceAlong, index) => {
      expect(distanceAlong - (rows[index] ?? 0)).toBeCloseTo(track.spacing);
    });
  });

  it("only references vertices that exist", () => {
    for (const part of [mesh.road, mesh.shoulders]) {
      expect(Math.max(...part.indices)).toBeLessThan(part.positions.length / 3);
    }
  });
});

/** Longest a lap may be, metres, and the tracks that are meant to be longer. */
const LONGEST_LAP = 2500;
const LONG_TRACKS: Partial<Record<TrackId, number>> = { swiftholt: 3600 };

describe.each(TRACKS)("the track $name", ({ id, definition }) => {
  const track = buildTrack(definition);
  const count = track.stations.length;

  it("is a lap of a kilometre at least, and no longer than it is meant to be", () => {
    expect(track.length).toBeGreaterThan(1000);
    expect(track.length).toBeLessThan(LONG_TRACKS[id] ?? LONGEST_LAP);
  });

  it("never comes close enough to itself for two stretches of road to overlap", () => {
    // Stations more than 60 m apart along the lap must be more than a road width apart in space.
    const gap = Math.ceil(60 / track.spacing);
    let closest = Infinity;
    for (let a = 0; a < count; a++) {
      for (let b = a + gap; b < count; b++) {
        if (count - b + a < gap) continue;
        const [first, second] = [track.stations[a], track.stations[b]];
        if (first && second) closest = Math.min(closest, distance(first.position, second.position));
      }
    }
    expect(closest).toBeGreaterThan(track.width * 2);
  });

  it("has no corner tighter than 30 m of radius", () => {
    let tightest = Infinity;
    for (let index = 0; index < count; index++) {
      const here = track.stations[index];
      const ahead = track.stations[(index + 5) % count];
      if (!here || !ahead) continue;
      // Headings on the horizontal plane: the pitch change over a jump is not a corner.
      const heading = Math.atan2(here.forward.x, here.forward.z);
      const headingAhead = Math.atan2(ahead.forward.x, ahead.forward.z);
      const turn = Math.abs(Math.atan2(Math.sin(headingAhead - heading), Math.cos(headingAhead - heading)));
      if (turn > 1e-6) tightest = Math.min(tightest, (5 * track.spacing) / turn);
    }
    expect(tightest).toBeGreaterThan(30);
  });

  it("stays above the ground everywhere", () => {
    const lowestEdge = Math.min(
      ...track.stations.map(({ position, left }) => position.y - Math.abs(left.y) * (track.width / 2)),
    );
    expect(lowestEdge).toBeGreaterThan(0);
  });

  it("starts heading +Z, the way the car spawns", () => {
    // Within about one degree: the car spawns with no rotation.
    expect(track.stations[0]?.forward.z).toBeGreaterThan(0.9998);
    expect(Math.abs(track.stations[3]?.position.x ?? 1)).toBeLessThan(0.05);
  });

  it("is straight from the back of the grid to the end of the start's walls", () => {
    for (let metres = -50; metres <= 60; metres += track.spacing) {
      const station = track.stations[(Math.round(metres / track.spacing) + count) % count];
      expect(Math.abs(station?.position.x ?? 9), `${metres.toFixed(0)} m`).toBeLessThan(1);
      expect(station?.forward.z, `${metres.toFixed(0)} m`).toBeGreaterThan(0.99);
    }
  });

  it("climbs no more than 15 m: beyond that its banks are walls of earth", () => {
    const heights = track.stations.map(({ position }) => position.y);
    expect(Math.max(...heights) - Math.min(...heights)).toBeLessThan(15);
  });

  it("has no bank that covers another stretch of road", () => {
    for (const station of track.stations) {
      for (const side of [1, -1] as const) {
        const { edge, foot } = shoulderLine(track, station, side, FLAT_GROUND);
        for (const share of [0.25, 0.5, 0.75, 1]) {
          const [x, z] = [edge.x + (foot.x - edge.x) * share, edge.z + (foot.z - edge.z) * share];
          const nearest = Math.min(...track.stations.map(({ position }) => Math.hypot(position.x - x, position.z - z)));
          expect(nearest, `beside ${station.distance.toFixed(0)} m`).toBeGreaterThan(track.width / 2 - 0.1);
        }
      }
    }
  });

  it("has a straight to land every jump on", () => {
    for (const { point, offset, runUp, fall } of definition.jumps) {
      const foot = (track.pointDistances[point] ?? 0) + offset;
      for (let metres = 0; metres < runUp + fall; metres += track.spacing) {
        const index = Math.round((foot + metres) / track.spacing) % count;
        expect(Math.abs(bendAt(track, index)), `${(foot + metres).toFixed(0)} m`).toBeLessThan(1 / 400);
      }
    }
  });
});

describe.each(TRACKS)("kerbs of $name", ({ definition }) => {
  const track = buildTrack(definition);
  const rises = track.stations.map((_, index) => kerbRise(track, index));

  it("lie flat on the start straight and stand up in the corners", () => {
    expect(rises[0]).toBe(0);
    expect(rises[20]).toBe(0);
    expect(Math.max(...rises)).toBeGreaterThan(0.1);
    expect(Math.max(...rises)).toBeLessThan(0.2);
    // Both kinds of road exist on the lap in quantity: not all flat, not all raised.
    expect(rises.filter((rise) => rise === 0).length).toBeGreaterThan(track.stations.length * 0.2);
    expect(rises.filter((rise) => rise > 0.05).length).toBeGreaterThan(track.stations.length * 0.2);
  });

  it("ramp in and out without a step a wheel could hit", () => {
    rises.forEach((rise, index) => {
      const next = rises[(index + 1) % rises.length] ?? 0;
      expect(Math.abs(next - rise)).toBeLessThan(0.03);
    });
  });

  it("sit on the outer part of the road, never below it", () => {
    const { kerbs, road } = buildTrackMesh(track, FLAT_GROUND);
    const roadHeight = road.positions[1] ?? 0;
    const station = track.stations[0];
    if (!station) throw new Error("The track has no stations");

    // The first rows of the left and of the right kerb, at the first station.
    const vertexCount = kerbs.positions.length / 3;
    for (const first of [0, vertexCount / 2]) {
      for (let column = 0; column < 3; column++) {
        const x = kerbs.positions[(first + column) * 3] ?? 0;
        const y = kerbs.positions[(first + column) * 3 + 1] ?? 0;
        expect(Math.abs(x - station.position.x)).toBeLessThanOrEqual(track.width / 2 + 1e-4);
        expect(Math.abs(x - station.position.x)).toBeGreaterThanOrEqual(track.width / 2 - KERB_WIDTH - 1e-4);
        expect(y).toBeGreaterThanOrEqual(roadHeight - 1e-4);
      }
    }
  });
});
