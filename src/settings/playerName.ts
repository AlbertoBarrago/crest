import { cleanName } from "../net/messages";

/** Apart from the settings: it says who the player is, not how the game behaves. */
const STORAGE_KEY = "crest.playerName";

/** The name chosen last time, or an empty one. */
export function loadPlayerName(): string {
  try {
    return cleanName(window.localStorage.getItem(STORAGE_KEY)) ?? "";
  } catch (error: unknown) {
    console.warn("Could not read the player's name", error);
    return "";
  }
}

export function savePlayerName(name: string): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, name);
  } catch (error: unknown) {
    console.warn("Could not save the player's name", error);
  }
}
