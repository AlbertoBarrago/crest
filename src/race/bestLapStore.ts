import { decodeLap, encodeLap } from "../net/lapFile";
import type { RecordedLap } from "./ghost";

/**
 * Raise it when a change to the track makes old times unfair to compare with new ones: they are no
 * longer read, and every player starts again without a best lap or its ghost. 2: the road went from 13 to 16 m.
 */
const TIMES_EDITION = 2;
const keyFor = (levelName: string): string => `crest.bestLap.${levelName}.${TIMES_EDITION}`;
/** Holds the time of the lap, a space and its file (`lapFile.ts`) as base64. */
const ghostKeyFor = (levelName: string): string => `crest.ghost.${levelName}.${TIMES_EDITION}`;

const toBase64 = (file: Uint8Array): string => btoa(Array.from(file, (byte) => String.fromCharCode(byte)).join(""));
const fromBase64 = (text: string): ArrayBuffer => Uint8Array.from(atob(text), (char) => char.charCodeAt(0)).buffer;

/**
 * Best lap saved for a level, or null. With storage blocked the `localStorage` getter itself
 * throws, so it is only touched inside the try: then there is no saved time, and the game goes on.
 */
export function loadBestLap(levelName: string): number | null {
  try {
    const seconds = Number.parseFloat(window.localStorage.getItem(keyFor(levelName)) ?? "");
    return Number.isFinite(seconds) && seconds > 0 ? seconds : null;
  } catch (error: unknown) {
    console.warn("Could not read the best lap", error);
    return null;
  }
}

/** The recording of the best lap saved for a level, or null when there is none of exactly that lap. */
export function loadGhost(levelName: string): RecordedLap | null {
  const best = loadBestLap(levelName);
  if (best === null) return null;
  try {
    const stored = window.localStorage.getItem(ghostKeyFor(levelName));
    if (stored === null) return null;
    const [seconds, file = ""] = stored.split(" ");
    // Both times are written from the same number, in digits that give it back whole.
    if (Number(seconds) !== best) return null;
    const lap = decodeLap(fromBase64(file), best);
    if (!lap) throw new Error("The saved ghost is not a lap");
    return lap;
  } catch (error: unknown) {
    console.warn("Could not read the ghost of the best lap", error);
    return null;
  }
}

/**
 * Saves a new best lap and its ghost, unless a better one is there already, from another tab.
 *
 * @param lap The fastest lap recorded. It is saved only if it is the one driven in `seconds`: a
 * very long lap has no recording, and then the best time is left without a ghost.
 */
export function saveBestLap(levelName: string, seconds: number, lap: RecordedLap | null): void {
  const saved = loadBestLap(levelName);
  if (saved !== null && saved <= seconds) return;
  try {
    // The old ghost goes first: if the new one does not fit, the time must not be left with the wrong one.
    window.localStorage.removeItem(ghostKeyFor(levelName));
    window.localStorage.setItem(keyFor(levelName), seconds.toString());
    if (lap?.lapSeconds === seconds) window.localStorage.setItem(ghostKeyFor(levelName), `${seconds} ${toBase64(encodeLap(lap))}`);
  } catch (error: unknown) {
    console.warn("Could not save the best lap or its ghost", error);
  }
}
