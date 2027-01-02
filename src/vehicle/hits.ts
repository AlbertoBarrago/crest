import type { Vec3 } from "../physics/math";

/** The knocks the bodywork has taken, as the pose tells of them. */
export interface HitState {
  /** How many so far. */
  count: number;
  /** Speed the latest one took off the car, m/s, and where it was on the bodywork, in the car's own axes. */
  impact: number;
  point: Vec3;
  /** Seconds left in which only a harder knock counts as another. */
  rest: number;
  /** A knock still going on, added up so far, or null. */
  pending: (Knock & { ticks: number; hardest: number }) | null;
}

/** What the bodywork met on a tick. */
export interface Knock {
  /** Speed taken off the car by what it touches, m/s. */
  impact: number;
  point: Vec3;
}

export const NO_HITS: HitState = { count: 0, impact: 0, point: { x: 0, y: 0, z: 0 }, rest: 0, pending: null };

/** Less than this is leaning on a barrier or rubbing along it, m/s. The pedals alone give a third of a m/s per tick. */
const MIN_IMPACT = 1.5;
/** The physics may take a few ticks to stop a car against something: their knocks are parts of one hit. */
const MAX_TICKS = 3;
/** A car along a barrier rattles: that is one hit, not many. */
const REST_SECONDS = 0.25;

/**
 * Adds up the knocks of ticks in a row and counts them as one hit once they are over: a tick or
 * two late, too little to notice, but with its whole strength.
 */
export function stepHits(state: HitState, knock: Knock | null, stepSeconds: number): HitState {
  const rest = Math.max(0, state.rest - stepSeconds);
  let { pending } = state;
  const goesOn = knock !== null && knock.impact >= MIN_IMPACT;
  if (goesOn) {
    const harder = !pending || knock.impact > pending.hardest;
    pending = {
      impact: (pending?.impact ?? 0) + knock.impact,
      point: pending && !harder ? pending.point : knock.point,
      hardest: pending && !harder ? pending.hardest : knock.impact,
      ticks: (pending?.ticks ?? 0) + 1,
    };
  }
  if (!pending || (goesOn && pending.ticks < MAX_TICKS)) return { ...state, rest, pending };
  const { impact, point } = pending;
  if (rest > 0 && impact <= state.impact) return { ...state, rest, pending: null };
  return { count: state.count + 1, impact, point, rest: REST_SECONDS, pending: null };
}
