import type { Vec3 } from "../physics/math";
import type { RacingLinePoint } from "./racingLine";

/** Where a car driving the racing line is at one moment. */
export interface PacePoint {
  position: Vec3;
  /** Which way it is going, as a step along the line of no particular length. */
  heading: Vec3;
  /** Share of the lap behind it, from 0 at the start line to 1. */
  progress: number;
}

export interface Pace {
  /** Time of a whole lap at the speeds of the line. */
  lapSeconds: number;
  /** Where the car is `seconds` after crossing the start line, lap after lap. */
  at(seconds: number): PacePoint;
}

/** Drives a racing line at its own speeds, on paper: nothing is simulated. */
export function paceOf(line: readonly RacingLinePoint[]): Pace {
  const count = line.length;
  const point = (index: number): RacingLinePoint => {
    const found = line[index % count];
    if (!found) throw new Error("A pace needs a racing line with points");
    return found;
  };
  /** When the car is at each point, and back at the first one. */
  const times = [0];
  for (let index = 0; index < count; index++) {
    const [from, to] = [point(index), point(index + 1)];
    const { x, y, z } = from.position;
    const metres = Math.hypot(to.position.x - x, to.position.y - y, to.position.z - z);
    times.push((times[index] ?? 0) + (2 * metres) / (from.speed + to.speed));
  }
  const lapSeconds = times[count] ?? 0;

  return {
    lapSeconds,
    at(seconds) {
      const time = ((seconds % lapSeconds) + lapSeconds) % lapSeconds;
      let [low, high] = [0, count];
      while (high - low > 1) {
        const middle = (low + high) >> 1;
        if ((times[middle] ?? 0) <= time) low = middle;
        else high = middle;
      }
      const start = times[low] ?? 0;
      const share = (time - start) / ((times[high] ?? lapSeconds) - start);
      const [from, to] = [point(low).position, point(high).position];
      const heading = { x: to.x - from.x, y: to.y - from.y, z: to.z - from.z };
      return {
        position: { x: from.x + heading.x * share, y: from.y + heading.y * share, z: from.z + heading.z * share },
        heading,
        progress: (low + share) / count,
      };
    },
  };
}
