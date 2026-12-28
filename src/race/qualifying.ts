import { stepEngine } from "../vehicle/engine";
import { DEFAULT_TUNING } from "../vehicle/tuning";
import type { Road } from "./driver";
import { PLAYER, type Entrant } from "./raceSession";

/** One lap from a standing start and a flying one, alone on the track. The better one counts. */
export const QUALIFYING_LAPS = 2;

/** A driver and the best lap of their qualifying, seconds, or null without one. */
export interface Qualifier {
  readonly entrant: Entrant;
  readonly time: number | null;
}

const GRAVITY = 9.81;
/** Speed the warm-up lap of an estimate begins at, and the least it goes down to, m/s. */
const MIN_SPEED = 5;
/** Share of its speed the car leaves on the road per radian it turns. Set against laps really driven. */
const SCRUB = 0.175;
/** How much better or worse than usual a lap can turn out: enough for two drivers to swap places. */
const VARIATION = 0.015;

/**
 * Full throttle in the best gear for a speed, N. The gear the car is really in depends on how it got
 * there: with that, a driver a little faster out of one corner could be left a gear too high and lose the lap.
 */
const drive = (speed: number): number =>
  Math.max(
    ...DEFAULT_TUNING.engine.gearRatios.map(
      (_, gear) => stepEngine({ gear, rpm: 0, shiftRemaining: 0 }, speed, 1, DEFAULT_TUNING.engine, 0).force,
    ),
  );

/**
 * Time of a flying lap of a driver of this pace, seconds: the car's engine, drag and weight taken
 * along the racing line, never faster than the driver goes there. Within 3% of a lap really driven.
 */
export function estimateLap({ line }: Road, pace: number): number {
  const { chassis, aero } = DEFAULT_TUNING;
  const steps = line.map((here, index) => {
    const next = line[(index + 1) % line.length] ?? here;
    const [x, y, z] = [next.position.x - here.position.x, next.position.y - here.position.y, next.position.z - here.position.z];
    return { distance: Math.hypot(x, y, z), rise: y, heading: Math.atan2(x, z), limit: next.speed * pace };
  });
  const lap = (from: number): { seconds: number; speed: number } => {
    let speed = from;
    let seconds = 0;
    let previous = steps.at(-1)?.heading ?? 0;
    for (const { distance, rise, heading, limit } of steps) {
      const stepSeconds = distance / speed;
      seconds += stepSeconds;
      const acceleration = (drive(speed) - aero.drag * speed ** 2) / chassis.mass - (GRAVITY * rise) / distance;
      const turn = Math.abs(Math.atan2(Math.sin(heading - previous), Math.cos(heading - previous)));
      previous = heading;
      speed = Math.max(MIN_SPEED, Math.min(limit, speed * (1 - SCRUB * turn) + acceleration * stepSeconds));
    }
    return { seconds, speed };
  };
  // The first one is only there to cross the line at speed.
  return lap(lap(MIN_SPEED).speed).seconds;
}

/** The times the opponents set, each a little better or worse than their usual. `random` gives 0 to 1. */
export const setTimes = (road: Road, opponents: readonly Entrant[], random: () => number): Qualifier[] =>
  opponents.map((entrant) => ({
    entrant,
    time: estimateLap(road, entrant.pace) * (1 + VARIATION * (2 * random() - 1)),
  }));

/**
 * The grid if qualifying ended now, the first one first. The player is last without a time, and
 * behind whoever set the same one, who did it before.
 */
export function rankQualifiers(opponents: readonly Qualifier[], playerBest: number | null): Qualifier[] {
  const all = [...opponents, { entrant: PLAYER, time: playerBest }];
  const seconds = ({ time }: Qualifier): number => time ?? Number.MAX_VALUE;
  return all.sort((a, b) => seconds(a) - seconds(b));
}
