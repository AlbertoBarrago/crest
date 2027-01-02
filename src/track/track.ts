import type { Vec3 } from "../physics/math";

/** Control point of the centre line. The curve passes through every point and closes on itself. */
export interface TrackPoint extends Vec3 {
  /** Banking in radians. Positive lowers the left edge, as wanted in a left-hand corner. */
  bank?: number;
}

/**
 * A ramp added on top of the centre line: a straight climb to a sharp lip, then a long eased
 * descent that doubles as the landing slope.
 */
export interface TrackJump {
  /** Index of the control point the jump is placed from. */
  point: number;
  /** Metres along the track from that point to the foot of the ramp. Negative is before it. */
  offset: number;
  /** Length of the climb, metres. */
  runUp: number;
  /** Height of the lip above the centre line, metres. */
  rise: number;
  /** Length of the descent after the lip, metres. */
  fall: number;
}

/** Woods that follow the road, for a track that runs through a forest. */
export interface RoadsideWoods {
  /** How much of the roadside is under trees: 1 leaves no clearing, less opens some. */
  cover: number;
  /** How deep the wood is, metres from the first place where a tree may stand. Beyond it trees are few. */
  depth: number;
  /** How many of the trees are firs, from 0 to 1, more or less: they come in patches. */
  firs: number;
  /** Stretches of the lap left open on both sides, metres from the start line: where a corner is better seen from afar. */
  clearings?: readonly (readonly [from: number, to: number])[];
}

/** A round hill beside the road. */
export interface Hill {
  x: number;
  z: number;
  /** Metres above the land around it. */
  height: number;
  /** From the top to where it is down to about a third of its height, metres. */
  radius: number;
}

/** Land with hills and valleys, in place of flat ground: it follows the heights of the road (`terrain.ts`). */
export interface Relief {
  hills: readonly Hill[];
  /** Height of the land far from the track, metres. */
  rim: number;
}

export interface TrackDefinition {
  points: TrackPoint[];
  /** Road width, metres. */
  width: number;
  jumps: TrackJump[];
  /** Without it, woods and meadows come as they fall, with no regard for the road. */
  woods?: RoadsideWoods;
  /** Without it the track lies on flat ground. */
  relief?: Relief;
}

/** Cross-section frame of the road at one place along the centre line. */
export interface Station {
  /** Metres from the start line along the centre line. */
  distance: number;
  position: Vec3;
  forward: Vec3;
  /** Across the road, toward the left edge. Tilted by the banking. */
  left: Vec3;
  /** Road surface normal. */
  up: Vec3;
}

/**
 * The track as everything else consumes it: evenly spaced stations around a closed loop.
 * Road mesh, collider and scenery are built from it, and lap progress and the racing line will be.
 */
export interface Track {
  width: number;
  /** Lap length, metres. */
  length: number;
  /** Distance between consecutive stations, metres. */
  spacing: number;
  stations: Station[];
  /** Distance along the track of each control point, for placing features by hand. */
  pointDistances: number[];
  woods: RoadsideWoods | null;
}

/** Target gap between stations. Small enough to resolve the lip of a jump and tight corners. */
const STATION_SPACING = 2;
/** Samples per control-point segment used to measure the curve before resampling it evenly. */
const SAMPLES_PER_SEGMENT = 48;

const add = (a: Vec3, b: Vec3): Vec3 => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z });
const sub = (a: Vec3, b: Vec3): Vec3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const scale = (v: Vec3, factor: number): Vec3 => ({ x: v.x * factor, y: v.y * factor, z: v.z * factor });
const cross = (a: Vec3, b: Vec3): Vec3 => ({
  x: a.y * b.z - a.z * b.y,
  y: a.z * b.x - a.x * b.z,
  z: a.x * b.y - a.y * b.x,
});
const length = (v: Vec3): number => Math.hypot(v.x, v.y, v.z);
const normalize = (v: Vec3): Vec3 => scale(v, 1 / length(v));
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

/** Wraps an index around a closed loop of `count` items. */
const wrap = (index: number, count: number): number => ((index % count) + count) % count;

/** Uniform Catmull-Rom interpolation of one scalar through four consecutive control values. */
function catmullRom(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const t2 = t * t;
  const t3 = t2 * t;
  return 0.5 * (2 * p1 + (p2 - p0) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (3 * p1 - p0 - 3 * p2 + p3) * t3);
}

interface Sample {
  position: Vec3;
  bank: number;
  distance: number;
}

/** Walks the closed spline densely, measuring distance as it goes. The last sample closes the loop. */
function sampleCurve(points: TrackPoint[]): { samples: Sample[]; pointDistances: number[] } {
  const count = points.length;
  const at = (index: number): TrackPoint => {
    const point = points[wrap(index, count)];
    if (!point) throw new Error("A track needs at least one control point");
    return point;
  };

  const samples: Sample[] = [];
  const pointDistances: number[] = [];
  let distance = 0;
  let previous: Vec3 | null = null;

  for (let segment = 0; segment < count; segment++) {
    const [p0, p1, p2, p3] = [at(segment - 1), at(segment), at(segment + 1), at(segment + 2)];
    const last = segment === count - 1;
    for (let step = 0; step < SAMPLES_PER_SEGMENT + (last ? 1 : 0); step++) {
      const t = step / SAMPLES_PER_SEGMENT;
      const position = {
        x: catmullRom(p0.x, p1.x, p2.x, p3.x, t),
        y: catmullRom(p0.y, p1.y, p2.y, p3.y, t),
        z: catmullRom(p0.z, p1.z, p2.z, p3.z, t),
      };
      if (previous) distance += length(sub(position, previous));
      if (step === 0) pointDistances.push(distance);
      samples.push({
        position,
        bank: catmullRom(p0.bank ?? 0, p1.bank ?? 0, p2.bank ?? 0, p3.bank ?? 0, t),
        distance,
      });
      previous = position;
    }
  }
  return { samples, pointDistances };
}

/** Height a jump adds at `distance` along a lap of `lapLength`. */
function jumpHeight(jump: TrackJump, foot: number, distance: number, lapLength: number): number {
  // Distance past the foot of the ramp, wrapped so a jump may straddle the start line.
  const along = wrap(distance - foot, lapLength);
  if (along < jump.runUp) return jump.rise * (along / jump.runUp);
  const down = (along - jump.runUp) / jump.fall;
  if (down >= 1) return 0;
  // Smoothstep: leaves the lip at full height and meets the road again with no kink.
  return jump.rise * (1 - down * down * (3 - 2 * down));
}

/**
 * Turns a hand-authored definition into evenly spaced stations with a full frame each.
 * Even spacing matters to everything downstream: uniform mesh density, and distance along the
 * track that is a plain multiple of the station index.
 */
export function buildTrack(definition: TrackDefinition): Track {
  if (definition.points.length < 4) throw new Error("A closed track needs at least four control points");
  for (const jump of definition.jumps) {
    if (jump.runUp <= 0 || jump.fall <= 0) throw new Error("A jump needs a positive run-up and fall length");
  }

  const { samples, pointDistances } = sampleCurve(definition.points);
  const lapLength = samples[samples.length - 1]?.distance ?? 0;
  const stationCount = Math.round(lapLength / STATION_SPACING);
  const spacing = lapLength / stationCount;

  // Resample at equal distances by walking the dense samples once.
  const centres: { position: Vec3; bank: number }[] = [];
  let cursor = 0;
  for (let index = 0; index < stationCount; index++) {
    const target = index * spacing;
    while ((samples[cursor + 1]?.distance ?? Infinity) < target) cursor++;
    const from = samples[cursor];
    const to = samples[cursor + 1] ?? from;
    if (!from || !to) throw new Error("Track sampling produced no points");
    const span = to.distance - from.distance;
    const t = span > 0 ? (target - from.distance) / span : 0;

    const position = add(from.position, scale(sub(to.position, from.position), t));
    for (const jump of definition.jumps) {
      const foot = (pointDistances[jump.point] ?? 0) + jump.offset;
      position.y += jumpHeight(jump, foot, target, lapLength);
    }
    centres.push({ position, bank: lerp(from.bank, to.bank, t) });
  }

  const stations = centres.map(({ position, bank }, index): Station => {
    const before = centres[wrap(index - 1, stationCount)];
    const after = centres[wrap(index + 1, stationCount)];
    if (!before || !after) throw new Error("Track resampling produced no stations");

    const forward = normalize(sub(after.position, before.position));
    // +X is left when +Z is forward, so left = up x forward. Flat first, then rolled by the bank:
    // lowering the left edge rotates `left` toward world down.
    const flatLeft = normalize(cross({ x: 0, y: 1, z: 0 }, forward));
    const flatUp = cross(forward, flatLeft);
    const left = add(scale(flatLeft, Math.cos(bank)), scale(flatUp, -Math.sin(bank)));
    return { distance: index * spacing, position, forward, left, up: cross(forward, left) };
  });

  return { width: definition.width, length: lapLength, spacing, stations, pointDistances, woods: definition.woods ?? null };
}

/** Centre and radius of the circle that holds the whole track, seen from above. */
export function trackCircle(track: Track): { centre: { x: number; z: number }; radius: number } {
  const xs = track.stations.map(({ position }) => position.x);
  const zs = track.stations.map(({ position }) => position.z);
  const centre = { x: (Math.min(...xs) + Math.max(...xs)) / 2, z: (Math.min(...zs) + Math.max(...zs)) / 2 };
  const radius = Math.max(...track.stations.map(({ position }) => Math.hypot(position.x - centre.x, position.z - centre.z)));
  return { centre, radius };
}
