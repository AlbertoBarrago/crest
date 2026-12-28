import { cleanName } from "./messages";

/**
 * What the game and the server of the leaderboard tell each other. A board is a list as JSON, and
 * a lap a file of poses (`lapFile.ts`) with its name and time in the headers.
 */

/** Laps on a board. */
export const BOARD_SIZE = 50;
/** The longest lap that can be sent, seconds, and the size of its file with room to spare, bytes. */
export const LONGEST_LAP = 180;
export const MAX_LAP_BYTES = 400_000;
/** Poses do not carry negative times, and a lap begins a tick before the line: all of them are moved on by this, seconds. */
export const TIME_SHIFT = 1;

export const HEADERS = {
  /**
   * Who is asking: a random key that only their browser knows. It says which lap is theirs, and
   * whoever has it can remove that lap: "Key" in the name keeps it out of the logs of Cloudflare.
   */
  player: "X-Crest-Player-Key",
  /** Escaped as in an address: headers have no accents. */
  name: "X-Crest-Name",
  seconds: "X-Crest-Seconds",
} as const;

export const PLAYER_KEY = /^[0-9a-f]{32}$/;
export const LAP_ID = /^[0-9a-f]{16}$/;

export interface BoardLap {
  id: string;
  name: string;
  seconds: number;
  /** Sent by whoever is asking. */
  mine: boolean;
}

export const isLapTime = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value) && value > 0 && value <= LONGEST_LAP;

/** The name in a header, or null for one that cannot be shown. */
export function readName(header: string | null): string | null {
  if (header === null) return null;
  try {
    return cleanName(decodeURIComponent(header));
  } catch {
    // Badly escaped: as good as no name, and told the same way.
    return null;
  }
}

/** A board as the server sends it, or null for anything else. */
export function parseBoard(value: unknown): BoardLap[] | null {
  if (!Array.isArray(value) || value.length > BOARD_SIZE) return null;
  const laps: BoardLap[] = [];
  for (const entry of value as unknown[]) {
    const { id, name, seconds, mine }: Record<string, unknown> = typeof entry === "object" && entry !== null ? { ...entry } : {};
    const clean = cleanName(name);
    if (typeof id !== "string" || !LAP_ID.test(id) || clean === null || !isLapTime(seconds)) return null;
    laps.push({ id, name: clean, seconds, mine: mine === true });
  }
  return laps;
}
