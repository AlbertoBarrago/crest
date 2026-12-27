/**
 * Raise it when a change to the track makes old times unfair to compare with new ones: they are no
 * longer read, and every player starts again without a best lap. 2: the road went from 13 to 16 m.
 */
const TIMES_EDITION = 2;
const keyFor = (levelName: string): string => `crest.bestLap.${levelName}.${TIMES_EDITION}`;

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
