import { decodeGhost, encodeGhost, type GhostLap } from "./ghost";

const keyFor = (levelName: string): string => `crest.bestLap.${levelName}`;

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

export function saveBestLap(levelName: string, seconds: number): void {
  try {
    window.localStorage.setItem(keyFor(levelName), seconds.toString());
  } catch (error: unknown) {
    console.warn("Could not save the best lap", error);
  }
}

const ghostKeyFor = (levelName: string): string => `crest.ghost.${levelName}`;

/** Ghost of the best lap saved for a level, or null. */
export function loadGhost(levelName: string): GhostLap | null {
  try {
    const stored = window.localStorage.getItem(ghostKeyFor(levelName));
    return stored === null ? null : decodeGhost(stored);
  } catch (error: unknown) {
    console.warn("Could not read the ghost lap", error);
    return null;
  }
}

export function saveGhost(levelName: string, lap: GhostLap): void {
  try {
    window.localStorage.setItem(ghostKeyFor(levelName), encodeGhost(lap));
  } catch (error: unknown) {
    console.warn("Could not save the ghost lap", error);
  }
}
