import type { LapTimes } from "../race/lapTimer";
import type { VehiclePose } from "../vehicle/vehicle";

/** The pose of every car at one simulation tick, always in the same order. */
export type RecordedTick = readonly VehiclePose[];

export interface Recording {
  /** One entry per simulation tick, oldest first. */
  readonly ticks: readonly RecordedTick[];
  /** Tick where the latest counted lap began, or 0 if there is none: where a replay starts. */
  readonly highlight: number;
  /** Records one tick. `times` are the laps to pick the highlight from, null in a race, which is replayed whole. */
  step(cars: RecordedTick, times: Readonly<LapTimes> | null): void;
  /** Forgets everything. Call when the cars taking part change. */
  clear(): void;
}

/** Ticks kept: four minutes, more than a race takes. Six cars for that long are some tens of megabytes. */
export const MAX_TICKS = 14_400;
/** The oldest ticks go this many at a time, so that the list is not moved at every step. */
export const TRIM_TICKS = 600;

/**
 * The last minutes of driving, as poses. They are stored as they are, never copied: the vehicle
 * makes a new one per tick and nothing changes them afterwards.
 */
export function createRecording(): Recording {
  let ticks: RecordedTick[] = [];
  let highlight = 0;
  /** Where the lap in progress began. */
  let lapStart = 0;
  let seenLaps: number | null = null;
  let seenStarts: number | null = null;

  return {
    get ticks() {
      return ticks;
    },
    get highlight() {
      return highlight;
    },
    step(cars, times) {
      if (times) {
        // A lap ends on the tick the next one starts: the finished one has to be read first.
        if (seenLaps !== null && times.laps !== seenLaps) highlight = lapStart;
        if (times.starts !== seenStarts) lapStart = ticks.length;
        seenLaps = times.laps;
        seenStarts = times.starts;
      }
      ticks.push(cars);
      if (ticks.length < MAX_TICKS + TRIM_TICKS) return;
      ticks.splice(0, TRIM_TICKS);
      highlight = Math.max(0, highlight - TRIM_TICKS);
      lapStart = Math.max(0, lapStart - TRIM_TICKS);
    },
    clear() {
      ticks = [];
      highlight = 0;
      lapStart = 0;
      seenLaps = null;
      seenStarts = null;
    },
  };
}
