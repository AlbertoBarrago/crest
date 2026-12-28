import { MAX_PLAYERS } from "../net/messages";

/** Loading a track means loading the page: what a player on the way to a room needs, once there, to walk in by themselves. */
export interface RoomReturn {
  code: string;
  /** The car they had in the room before it changed track, or null if they have never been in. */
  car: number | null;
}

const STORAGE_KEY = "crest.roomReturn";
/** After this long the page was not loaded for that, milliseconds. */
const VALID_FOR = 30_000;

/** What was stored, if it is for this room and recent. */
export function parseRoomReturn(stored: unknown, code: string, now: number): RoomReturn | null {
  const fields: Record<string, unknown> = typeof stored === "object" && stored !== null ? { ...stored } : {};
  const { at, car } = fields;
  if (fields.code !== code || typeof at !== "number" || !(now - at >= 0 && now - at < VALID_FOR)) return null;
  const known = typeof car === "number" && Number.isInteger(car) && car >= 0 && car < MAX_PLAYERS;
  return { code, car: known ? car : null };
}

/** Session storage and not local: another tab with the same invitation is another player. */
export function saveRoomReturn(entry: RoomReturn): void {
  try {
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ ...entry, at: Date.now() }));
  } catch (error: unknown) {
    // The player will find the door of the room, and press the button.
    console.warn("Could not save the way back to the room", error);
  }
}

/** Takes what `saveRoomReturn` left for this room: it works once. */
export function takeRoomReturn(code: string): RoomReturn | null {
  try {
    const stored = window.sessionStorage.getItem(STORAGE_KEY);
    window.sessionStorage.removeItem(STORAGE_KEY);
    return stored === null ? null : parseRoomReturn(JSON.parse(stored), code, Date.now());
  } catch (error: unknown) {
    console.warn("Could not read the way back to the room", error);
    return null;
  }
}
