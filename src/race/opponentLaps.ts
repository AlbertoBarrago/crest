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
    easy: [33.3, 34.2, 34.6, 35.3, 36.6],
    normal: [31.2, 32.0, 32.0, 32.6, 33.7],
    hard: [28.3, 28.5, 28.7, 29.0, 29.4],
  },
  galewind: {
    easy: [51.1, 51.1, 52.0, 54.1, 54.2],
    normal: [47.5, 47.9, 48.5, 49.9, 49.9],
    hard: [43.3, 43.5, 43.8, 44.3, 44.6],
  },
  thornknot: {
    easy: [49.2, 50.9, 52.2, 53.0, 54.8],
    normal: [44.9, 46.4, 47.4, 47.9, 49.6],
    hard: [39.7, 40.2, 40.5, 41.0, 41.7],
  },
};
