import type { Difficulty } from "../settings/settings";
import type { TrackId } from "../track/catalogue";
import { OPPONENT_LAPS } from "./opponentLaps";
import { PLAYER, opponentsAt, type Entrant } from "./raceSession";

/** One lap from a standing start and a flying one, alone on the track. The better one counts. */
export const QUALIFYING_LAPS = 2;

/** A driver and the best lap of their qualifying, seconds, or null without one. */
export interface Qualifier {
  readonly entrant: Entrant;
  readonly time: number | null;
}

/** How much better or worse than usual a lap can turn out: enough for two drivers to swap places. */
const VARIATION = 0.015;

/** The times the opponents set, each a little better or worse than their usual. `random` gives 0 to 1. */
export const setTimes = (track: TrackId, difficulty: Difficulty, random: () => number): Qualifier[] =>
  opponentsAt(difficulty).map((entrant, index) => {
    const usual = OPPONENT_LAPS[track][difficulty][index];
    if (usual === undefined) throw new Error(`No lap of ${entrant.name} on ${track}`);
    return { entrant, time: usual * (1 + VARIATION * (2 * random() - 1)) };
  });

/**
 * The grid if qualifying ended now, the first one first. The player is last without a time, and
 * behind whoever set the same one, who did it before.
 */
export function rankQualifiers(opponents: readonly Qualifier[], playerBest: number | null): Qualifier[] {
  const all = [...opponents, { entrant: PLAYER, time: playerBest }];
  const seconds = ({ time }: Qualifier): number => time ?? Number.MAX_VALUE;
  return all.sort((a, b) => seconds(a) - seconds(b));
}
