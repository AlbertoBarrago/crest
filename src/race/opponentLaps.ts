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
    hard: [30.5, 30.8, 31.1, 31.6, 32.0],
  },
  galewind: {
    easy: [51.6, 52.1, 52.9, 54.3, 55.1],
    normal: [48.4, 49.0, 49.5, 50.6, 51.0],
    hard: [46.2, 46.6, 47.0, 47.7, 48.2],
  },
  thornknot: {
    easy: [50.1, 51.4, 52.9, 53.5, 55.0],
    normal: [46.0, 47.3, 48.2, 48.9, 50.2],
    hard: [43.4, 44.1, 44.5, 45.1, 46.0],
  },
};
