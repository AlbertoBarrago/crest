import type { Difficulty } from "../settings/settings";
import type { TrackId } from "../track/catalogue";

/**
 * The flying lap of each opponent alone on each track, seconds, in the order of `opponentsAt`.
 *
 * Measured, not worked out: they are the laps their drivers really do in the simulation. A change
 * to the car, to the drivers or to a track moves them: `qualifyingLaps.test.ts` drives them again
 * and says what to write here.
 */
export const OPPONENT_LAPS: Record<TrackId, Record<Difficulty, readonly number[]>> = {
  circuit: {
    easy: [34.1, 34.9, 35.2, 35.9, 37.4],
    normal: [32.0, 32.5, 32.8, 33.4, 34.2],
    hard: [28.9, 29.2, 29.4, 29.7, 30.0],
  },
  galewind: {
    easy: [51.6, 52.1, 52.9, 54.3, 55.1],
    normal: [48.4, 49.0, 49.5, 50.6, 51.0],
    hard: [44.4, 44.6, 44.9, 45.4, 45.7],
  },
  thornknot: {
    easy: [50.1, 51.4, 52.9, 53.5, 55.0],
    normal: [46.0, 47.3, 48.2, 48.9, 50.2],
    hard: [40.7, 41.2, 41.5, 42.1, 42.7],
  },
};
