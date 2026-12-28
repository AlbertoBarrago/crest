import { dot, type Vec3 } from "../physics/math";
import { nearestStation } from "../track/nearest";
import type { Track } from "../track/track";

export interface LapTimes {
  /** False on the grid, until the car first moves. */
  running: boolean;
  /** Seconds into the current lap. */
  current: number;
  /** Time of the last completed lap, seconds. */
  last: number | null;
  best: number | null;
  /** Laps completed this session. */
  laps: number;
  /**
   * Laps begun this session, counted or not: goes up when the clock starts from the grid and at
   * every crossing of the line but the first one, just ahead of the grid. A change means `current` restarted on this tick.
   */
  starts: number;
  /** Whether the last completed lap set the best time. */
  lastWasBest: boolean;
}

export interface LapTimer {
  readonly times: Readonly<LapTimes>;
  /** Advances the clock by one simulation step, given where the car is after it. */
  step(position: Vec3, speed: number, stepSeconds: number): void;
  /** Puts the timer back on the grid. The best time is kept. */
  reset(): void;
}

/** Stations searched behind and ahead of the last known one. Ahead covers 120 m: over a step at any speed. */
const SEARCH_BACK = 5;
const SEARCH_AHEAD = 60;
/** Farther than this from the searched stretch the car has left the track: the lap no longer counts. */
const LOST_DISTANCE = 40;
/** Stations a lap may fall short of the full count, for the rounding of where the line is crossed. */
const LAP_TOLERANCE = 2;
/** Speed that starts the clock from the grid, forwards or backwards, m/s. */
const START_SPEED = 0.5;
/** The finish line is only looked for this many stations either side of it. */
const LINE_WINDOW = 30;

/** `1:23.456`. Lap times never reach an hour. */
export function formatLapTime(seconds: number): string {
  const millis = Math.round(seconds * 1000);
  const minutes = Math.floor(millis / 60000);
  const rest = (millis - minutes * 60000) / 1000;
  return `${minutes}:${rest.toFixed(3).padStart(6, "0")}`;
}

/**
 * Times laps of a track from the car's position alone. The first lap is a standing start from the
 * grid, a few metres before the line, and the clock runs from there; the following ones are flying. A lap counts only if the car stayed with the road from line
 * to line and covered all of it: leaving the track voids the lap, wherever the car rejoins.
 */
export function createLapTimer(track: Track, initialBest: number | null = null): LapTimer {
  const count = track.stations.length;
  const line = track.stations[0];
  if (!line) throw new Error("A lap timer needs a track with stations");

  const times: LapTimes = { running: false, current: 0, last: null, best: initialBest, laps: 0, starts: 0, lastWasBest: false };
  let station = 0;
  /** Stations covered since the line, signed: reversing takes progress back. */
  let covered = 0;
  /** False once the car has left the track during this lap. */
  let clean = true;
  /** On the way from the grid to the line: crossing it is part of the lap already begun. */
  let leavingGrid = false;
  /** Signed distance past the finish line at the previous step, or NaN away from the line. */
  let previousPastLine = Number.NaN;

  const pastLine = (position: Vec3): number =>
    dot({ x: position.x - line.position.x, y: 0, z: position.z - line.position.z }, line.forward);

  const completeLap = (lapSeconds: number): void => {
    times.last = lapSeconds;
    times.lastWasBest = times.best === null || lapSeconds < times.best;
    if (times.lastWasBest) times.best = lapSeconds;
    times.laps += 1;
  };

  return {
    times,
    step(position, speed, stepSeconds) {
      if (!times.running) {
        if (Math.abs(speed) < START_SPEED) return;
        times.running = true;
        times.starts += 1;
        leavingGrid = pastLine(position) < 0;
        // Wherever the car has crept to: the road up to here is not part of the lap.
        station = nearestStation(track, position, 0, 0, count).index;
      }
      times.current += stepSeconds;

      let found = nearestStation(track, position, station, SEARCH_BACK, SEARCH_AHEAD);
      const followedRoad = found.distance <= LOST_DISTANCE;
      if (!followedRoad) found = nearestStation(track, position, 0, 0, count);

      if (followedRoad) {
        const advance = (found.index - station + count) % count;
        covered += advance > count / 2 ? advance - count : advance;
      } else {
        clean = false;
      }
      station = found.index;

      const nearLine = station < LINE_WINDOW || station >= count - LINE_WINDOW;
      const past = nearLine ? pastLine(position) : Number.NaN;
      if (leavingGrid && previousPastLine < 0 && past >= 0) {
        leavingGrid = false;
        covered = 0;
        clean = true;
      } else if (followedRoad && previousPastLine < 0 && past >= 0) {
        // The line was crossed partway through this step: split the step between the two laps.
        const afterLine = stepSeconds * (past / (past - previousPastLine));
        if (clean && covered >= count - LAP_TOLERANCE) completeLap(times.current - afterLine);
        times.current = afterLine;
        times.starts += 1;
        covered = 0;
        clean = true;
      }
      previousPastLine = past;
    },
    reset() {
      times.running = false;
      times.current = 0;
      leavingGrid = false;
      station = 0;
      covered = 0;
      clean = true;
      previousPastLine = Number.NaN;
    },
  };
}
