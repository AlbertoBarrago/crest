import type { VehiclePose } from "../vehicle/vehicle";
import type { LapTimes } from "./lapTimer";

/** Where the ghost is at a moment of its lap: between two recorded ticks, like the player's car. */
export interface GhostSample {
  previous: VehiclePose;
  current: VehiclePose;
  /** How far from `previous` to `current`, 0..1. */
  alpha: number;
}

export interface Ghost {
  /** Time of the lap the ghost drives, or null while there is none. */
  readonly lapSeconds: number | null;
  /** That lap, or null: what is sent to the leaderboard. */
  readonly lap: RecordedLap | null;
  /** Records one simulation tick. Call after the lap timer has stepped, with the pose of that tick. */
  step(pose: VehiclePose, times: Readonly<LapTimes>, stepSeconds: number): void;
  /** The ghost `lapSeconds` into its lap, or null with no ghost yet or once its lap is over. */
  sample(lapSeconds: number): GhostSample | null;
  /**
   * Forgets the lap in progress. Call whenever the car is put back on the grid, with the pose it
   * has there. The ghost is kept.
   */
  reset(gridPose: VehiclePose): void;
}

export interface LapFrame {
  /** Lap time at this tick, seconds. The frame before the line has a time of zero or less. */
  time: number;
  pose: VehiclePose;
}

/** A lap as poses in the order of time. */
export interface RecordedLap {
  lapSeconds: number;
  frames: readonly LapFrame[];
}

/**
 * Frames kept for a lap in progress: ten minutes. A car left wandering never completes a lap, and
 * its recording must not grow without end. A lap that long is not recorded at all.
 */
const MAX_FRAMES = 36_000;

/** Where the car of a lap is `seconds` into it, or null once the lap is over. */
export function sampleLap({ lapSeconds, frames }: RecordedLap, seconds: number): GhostSample | null {
  if (seconds > lapSeconds || frames.length < 2) return null;
  // The last frame at or before that time, by halves: a lap from the leaderboard has frames further apart than a tick.
  let low = 0;
  let high = frames.length - 2;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if ((frames[middle]?.time ?? Infinity) <= seconds) low = middle;
    else high = middle - 1;
  }
  const before = frames[low];
  const after = frames[low + 1];
  if (!before || !after) return null;
  const alpha = Math.min(Math.max((seconds - before.time) / (after.time - before.time), 0), 1);
  return { previous: before.pose, current: after.pose, alpha };
}

/**
 * Records the car's pose at every tick of every lap and keeps the fastest counted lap as the
 * ghost. Poses are stored as they are, never copied: the vehicle makes a new one per tick and
 * nothing changes them afterwards.
 *
 * @param initialLap The ghost of an earlier visit, which only a faster lap replaces.
 */
export function createGhost(initialLap: RecordedLap | null = null): Ghost {
  let fastest = initialLap;
  /** The lap in progress, or null when it cannot become a ghost (on the grid, or too long). */
  let recording: LapFrame[] | null = null;
  let previousPose: VehiclePose | null = null;
  let seenLaps = 0;
  let seenStarts = 0;

  return {
    get lapSeconds() {
      return fastest?.lapSeconds ?? null;
    },
    get lap() {
      return fastest;
    },
    step(pose, times, stepSeconds) {
      if (!times.running) {
        // On the grid, or put back on it by a reset: the lap that was being recorded is gone.
        recording = null;
        previousPose = pose;
        return;
      }

      if (times.laps !== seenLaps) {
        seenLaps = times.laps;
        const lastFrame = recording?.at(-1);
        if (recording && lastFrame && times.last !== null && (!fastest || times.last < fastest.lapSeconds)) {
          // This tick is already past the line: it closes the lap, so the ghost reaches the line.
          const closing: LapFrame = { time: lastFrame.time + stepSeconds, pose };
          fastest = { lapSeconds: times.last, frames: [...recording, closing] };
        }
      }

      if (times.starts !== seenStarts) {
        seenStarts = times.starts;
        // A lap starts partway through a tick. Keeping the tick before the line lets the ghost
        // be placed from time zero, instead of appearing some metres past the line.
        recording = previousPose ? [{ time: times.current - stepSeconds, pose: previousPose }] : [];
      }

      if (recording) {
        if (recording.length < MAX_FRAMES) recording.push({ time: times.current, pose });
        else recording = null;
      }
      previousPose = pose;
    },
    sample: (lapSeconds) => fastest && sampleLap(fastest, lapSeconds),
    reset(gridPose) {
      // Not left to the next tick on the grid: a car that moves off at once never shows one, and
      // the pose from before the teleport would open the next recording.
      recording = null;
      previousPose = gridPose;
    },
  };
}
