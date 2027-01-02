import { LAP_ID } from "../net/lapBoard";
import { GAME_MODES, type GameMode } from "../settings/settings";
import { DEFAULT_TRACK, TRACK_IDS, type TrackId } from "../track/catalogue";
import { CAR_IDS, type CarId } from "../vehicle/cars";

/** The flat place for tuning the handling: a level, but not a track one chooses. */
export const ARENA = "arena";

/**
 * What to start with, without asking. `race` is the race itself, from the back of the grid, and
 * `qualifying` the one that decides the grid first. `online` is the way into a race with friends.
 */
export type Start = GameMode | "qualifying" | "online";

/** What the page's address asks for. */
export interface Request {
  level: TrackId | typeof ARENA;
  /** Null to ask the player. */
  start: Start | null;
}

const LEVEL_PARAMETER = "level";
const START_PARAMETER = "mode";
const RIVAL_PARAMETER = "rival";
const CAR_PARAMETER = "car";
const STARTS: readonly Start[] = [...GAME_MODES, "qualifying", "online"];

/**
 * Reads the query of the page's address. `?level=` wins over the track chosen last. An invitation
 * names the track of its room; an old one that does not is for the default track.
 */
export function readAddress(query: string, chosenLast: TrackId, invited: boolean): Request {
  const parameters = new URLSearchParams(query);
  const start = STARTS.find((option) => option === parameters.get(START_PARAMETER)) ?? null;
  const level = parameters.get(LEVEL_PARAMETER);
  if (level === null) return { level: invited ? DEFAULT_TRACK : chosenLast, start };
  // Nobody races on the arena: there is no way into a room there.
  return { level: level === ARENA && !invited && start !== "online" ? ARENA : (TRACK_IDS.find((id) => id === level) ?? DEFAULT_TRACK), start };
}

/** A car to try on a track that is not its own, or null. Only the development build asks. */
export const readCar = (query: string): CarId | null => CAR_IDS.find((id) => id === new URLSearchParams(query).get(CAR_PARAMETER)) ?? null;

/** The lap of the leaderboard to race against, or null. An address that does not name its track cannot name one of its laps. */
export function readRival(query: string): string | null {
  const parameters = new URLSearchParams(query);
  const rival = parameters.get(RIVAL_PARAMETER);
  return parameters.has(LEVEL_PARAMETER) && rival !== null && LAP_ID.test(rival) ? rival : null;
}

/** The same query with another lap of this track to race against, or with none. */
export function withRival(query: string, rival: { track: TrackId; id: string } | null): string {
  const parameters = new URLSearchParams(query);
  parameters.delete(RIVAL_PARAMETER);
  if (rival !== null) {
    parameters.set(LEVEL_PARAMETER, rival.track);
    parameters.set(RIVAL_PARAMETER, rival.id);
  }
  return toQuery(parameters);
}

/** The query that opens a track and starts straight away. Nothing of the old address is kept, least of all a room. */
export const queryFor = (track: TrackId, start: Start, rival: string | null = null): string =>
  `?${new URLSearchParams({ [LEVEL_PARAMETER]: track, [START_PARAMETER]: start, ...(rival === null ? {} : { [RIVAL_PARAMETER]: rival }) })}`;

const toQuery = (parameters: URLSearchParams): string => (parameters.size === 0 ? "" : `?${parameters}`);

/** The same query without what to start with: once the player has chosen, a reload must not undo it. */
export function withoutStart(query: string): string {
  const parameters = new URLSearchParams(query);
  parameters.delete(START_PARAMETER);
  return toQuery(parameters);
}

/**
 * The same query, naming the level that was loaded if it named another: one that does not exist, or
 * the arena with an invitation. Left there, it would come back once the room is behind.
 */
export function withLoadedLevel(query: string, loaded: Request["level"]): string {
  const parameters = new URLSearchParams(query);
  if (parameters.has(LEVEL_PARAMETER)) parameters.set(LEVEL_PARAMETER, loaded);
  return toQuery(parameters);
}
