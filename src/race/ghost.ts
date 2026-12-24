import type { Quat, Vec3 } from "../physics/math";
import type { LapTimes } from "./lapTimer";

/** Where the car was at one moment of a lap. */
export interface GhostSample {
  /** Seconds since the start of the lap. */
  time: number;
  position: Vec3;
  rotation: Quat;
}

/** A recorded lap, samples in time order. */
export type GhostLap = GhostSample[];

export interface GhostPlacement {
  position: Vec3;
  rotation: Quat;
}

export interface GhostRecorder {
  /** The best lap recorded so far, to race against. */
  readonly best: GhostLap | null;
  /** Records the car after a simulation step. Call after the lap timer has stepped. */
  step(placement: GhostPlacement, times: Readonly<LapTimes>): void;
  /** Drops the lap being recorded, as when the car goes back to the grid. */
  reset(): void;
}

/**
 * Seconds between samples. Playback interpolates, and at 20 Hz a lap is small enough to keep in
 * localStorage while the car moves at most a few metres between samples.
 */
const SAMPLE_INTERVAL = 0.05;
/** Tick times are sums of 1/60: without this slack every third sample would wait one tick more. */
const TIME_EPSILON = 1e-6;
/** A lap longer than this is someone parked or wandering: it is not kept, so memory stays bounded. */
const MAX_LAP_SECONDS = 600;
/** The ghost's last sample is the tick that crossed the line, at most one step after the lap time. */
const END_TOLERANCE = 0.05;
const STORED_VERSION = 1;
const NUMBERS_PER_SAMPLE = 8;

const round = (value: number, digits: number): number => Number(value.toFixed(digits));

/**
 * Records every lap and keeps the one that set the best time. It follows the lap timer instead of
 * finding the line itself, so the ghost and the best time can never disagree about what a lap is.
 */
export function createGhostRecorder(initialBest: GhostLap | null = null): GhostRecorder {
  let best = initialBest;
  let recording: GhostLap = [];
  let previousClock = 0;
  let seenLaps = 0;
  let tooLong = false;

  const sampleAt = (time: number, placement: GhostPlacement): GhostSample => ({
    time,
    position: { ...placement.position },
    rotation: { ...placement.rotation },
  });

  return {
    get best() {
      return best;
    },
    step(placement, times) {
      if (!times.running) return;

      // The lap clock only goes back when the car crosses the line.
      if (times.current < previousClock) {
        if (!tooLong && times.laps !== seenLaps && times.lastWasBest && times.last !== null) {
          // One sample past the line, so playback can interpolate right up to the end of the lap.
          recording.push(sampleAt(times.last + times.current, placement));
          best = recording;
        }
        recording = [];
        tooLong = false;
      }
      if (times.current > MAX_LAP_SECONDS) {
        recording = [];
        tooLong = true;
      }
      seenLaps = times.laps;
      previousClock = times.current;

      const latest = recording[recording.length - 1];
      if (tooLong) return;
      if (!latest || times.current - latest.time >= SAMPLE_INTERVAL - TIME_EPSILON) {
        recording.push(sampleAt(times.current, placement));
      }
    },
    reset() {
      recording = [];
      previousClock = 0;
      tooLong = false;
    },
  };
}

/**
 * Whether a ghost is the recording of the lap that took `lapSeconds`. The best time and its ghost
 * are stored separately and one write can fail: a ghost of some other lap must not be shown as the best.
 */
export function ghostMatchesLap(lap: GhostLap, lapSeconds: number): boolean {
  const last = lap[lap.length - 1];
  return last !== undefined && last.time >= lapSeconds && last.time - lapSeconds < END_TOLERANCE;
}

/** Where the ghost is `time` seconds into its lap, or null once its lap is over. */
export function sampleGhost(lap: GhostLap, time: number): GhostPlacement | null {
  const first = lap[0];
  const last = lap[lap.length - 1];
  if (!first || !last || time > last.time) return null;
  if (time <= first.time) return first;

  let low = 0;
  let high = lap.length - 1;
  while (high - low > 1) {
    const middle = (low + high) >> 1;
    if ((lap[middle]?.time ?? Infinity) <= time) low = middle;
    else high = middle;
  }
  const from = lap[low];
  const to = lap[high];
  if (!from || !to) return null;

  const t = (time - from.time) / (to.time - from.time);
  const a = from.rotation;
  const b = to.rotation;
  // q and -q are the same rotation: blend along the short way round.
  const sign = a.x * b.x + a.y * b.y + a.z * b.z + a.w * b.w < 0 ? -1 : 1;
  const blend = (p: number, q: number): number => p + (q * sign - p) * t;
  const rotation = { x: blend(a.x, b.x), y: blend(a.y, b.y), z: blend(a.z, b.z), w: blend(a.w, b.w) };
  const norm = Math.hypot(rotation.x, rotation.y, rotation.z, rotation.w);
  return {
    position: {
      x: from.position.x + (to.position.x - from.position.x) * t,
      y: from.position.y + (to.position.y - from.position.y) * t,
      z: from.position.z + (to.position.z - from.position.z) * t,
    },
    rotation: { x: rotation.x / norm, y: rotation.y / norm, z: rotation.z / norm, w: rotation.w / norm },
  };
}

/** Compact JSON for storage: one row of rounded numbers per sample. */
export function encodeGhost(lap: GhostLap): string {
  const samples = lap.map(({ time, position: p, rotation: r }) => [
    // A tenth of a millisecond: at 300 km/h a whole millisecond is 8 cm of road.
    round(time, 4),
    round(p.x, 3),
    round(p.y, 3),
    round(p.z, 3),
    round(r.x, 4),
    round(r.y, 4),
    round(r.z, 4),
    round(r.w, 4),
  ]);
  return JSON.stringify({ version: STORED_VERSION, samples });
}

/** Reads a stored ghost. Anything that is not a well-formed lap of this version is no ghost. */
export function decodeGhost(text: string): GhostLap | null {
  let stored: unknown;
  try {
    stored = JSON.parse(text);
  } catch {
    // Not JSON: stored by something else, or truncated. Same outcome as any other malformed ghost.
    return null;
  }
  if (typeof stored !== "object" || stored === null) return null;
  const { version, samples } = stored as { version?: unknown; samples?: unknown };
  if (version !== STORED_VERSION || !Array.isArray(samples) || samples.length < 2) return null;

  const lap: GhostLap = [];
  for (const row of samples as unknown[]) {
    if (!Array.isArray(row) || row.length !== NUMBERS_PER_SAMPLE) return null;
    const numbers = row as unknown[];
    if (!numbers.every((value): value is number => typeof value === "number" && Number.isFinite(value))) return null;
    const [time, x, y, z, qx, qy, qz, qw] = numbers as [number, number, number, number, number, number, number, number];
    const previous = lap[lap.length - 1];
    if (previous && time <= previous.time) return null;
    if (Math.abs(Math.hypot(qx, qy, qz, qw) - 1) > 0.01) return null;
    lap.push({ time, position: { x, y, z }, rotation: { x: qx, y: qy, z: qz, w: qw } });
  }
  return lap;
}
