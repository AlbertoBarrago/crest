import type { Race } from "../race/race";

/** What is heard at the start: a red light coming on, or all of them going out. */
export type StartCue = "light" | "go";

/** A start noticed later than this has already happened: a page that was asleep does not announce it, seconds. */
const LATE_SECONDS = 0.5;

/** Turns the starting lights, looked at once a frame, into the moments when they change. */
export function createStartCues(): (race: Pick<Race, "lights" | "started" | "seconds"> | null) => StartCue | null {
  let lit = 0;
  let waiting = false;
  return (race) => {
    const wasLit = lit;
    const wasWaiting = waiting;
    lit = race?.lights ?? 0;
    waiting = race !== null && !race.started;
    if (!race) return null;
    if (waiting) return lit > wasLit ? "light" : null;
    return wasWaiting && race.seconds < LATE_SECONDS ? "go" : null;
  };
}
