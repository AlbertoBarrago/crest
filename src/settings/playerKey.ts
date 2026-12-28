import { PLAYER_KEY } from "../net/lapBoard";

const STORAGE_KEY = "crest.playerKey";

const createKey = (): string =>
  Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, "0")).join("");

/**
 * What tells this player's lap on the leaderboard from the others', instead of an account. Random:
 * it says nothing about them. With storage blocked it lasts as long as the page.
 */
export function loadPlayerKey(): string {
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    if (stored !== null && PLAYER_KEY.test(stored)) return stored;
    const created = createKey();
    window.localStorage.setItem(STORAGE_KEY, created);
    return created;
  } catch (error: unknown) {
    console.warn("Could not keep the player's key", error);
    return createKey();
  }
}
