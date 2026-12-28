/**
 * What players and server tell each other besides poses, as JSON text. These messages are few and
 * small: being easy to read while debugging is worth more than their size. Poses are binary, see
 * `poseCodec.ts`.
 */

/** Goes up with every change that an older game or server would misread. */
export const PROTOCOL_VERSION = 2;
export const MAX_PLAYERS = 6;
export const MAX_NAME_LENGTH = 16;
/** Longest message worth reading, characters. A full room's list of players is well under it. */
const MAX_MESSAGE_LENGTH = 2000;

/** The letters and digits of a room's code: none that can be taken for another when read aloud or copied by hand. */
const CODE_ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789";
const CODE_LENGTH = 7;
export const ROOM_CODE = new RegExp(`^[${CODE_ALPHABET}]{${CODE_LENGTH}}$`);

/**
 * The id of a track, as far as the server knows: it compares them and nothing else, so that a new
 * track does not need a new server.
 */
const TRACK_ID = /^[a-z0-9-]{1,32}$/;

/** A new room's code, from random bytes: nobody gets into a room by guessing. */
export function createRoomCode(random: (bytes: Uint8Array<ArrayBuffer>) => Uint8Array): string {
  const letters: string[] = [];
  while (letters.length < CODE_LENGTH) {
    for (const byte of random(new Uint8Array(CODE_LENGTH * 2))) {
      // The bytes past the last whole round of the alphabet would favour its first letters.
      if (byte < 256 - (256 % CODE_ALPHABET.length)) letters.push(CODE_ALPHABET[byte % CODE_ALPHABET.length] ?? "");
    }
  }
  return letters.slice(0, CODE_LENGTH).join("");
}

export interface Player {
  /** The player's car in the room, 0 to `MAX_PLAYERS` - 1. It stays theirs until they leave. */
  car: number;
  name: string;
  ready: boolean;
}

export type ClientMessage =
  /**
   * The first message on a connection. `track` is the one the player has loaded, or null if it makes
   * no sense. `car` is the one they had before the room changed track, or null.
   */
  | { kind: "hello"; version: number; name: string; track: string | null; car: number | null }
  /** The room is to go to this track. Only the host is listened to, between races. */
  | { kind: "track"; track: string }
  | { kind: "ready"; ready: boolean }
  /** `sent` is the sender's own clock, and comes back as it is. */
  | { kind: "ping"; sent: number }
  /** The sender has crossed the line for the last time, this many seconds after the start. */
  | { kind: "finish"; seconds: number };

export type RefusalReason = "version" | "full" | "racing";
const REFUSAL_REASONS: readonly RefusalReason[] = ["version", "full", "racing"];

export type ServerMessage =
  | { kind: "welcome"; car: number }
  /** The room cannot be entered. The connection closes after it. */
  | { kind: "refused"; reason: RefusalReason }
  /** The room is on this track, not on the player's, or no longer. The connection closes after it. */
  | { kind: "elsewhere"; track: string }
  /**
   * Everyone in the room, whenever anything about them changes, and whether a race is under way.
   * `host` is the car of who chooses the track, or null from a server that knows of none.
   */
  | { kind: "players"; players: Player[]; racing: boolean; host: number | null }
  /**
   * Whoever is in the latest list of players races, and the lights go out at this moment of the
   * room's clock, seconds.
   */
  | { kind: "start"; at: number }
  /** `now` is the room's clock, seconds. */
  | { kind: "pong"; sent: number; now: number }
  | { kind: "finish"; car: number; seconds: number };

type Fields = Record<string, unknown>;

const isTrackId = (value: unknown): value is string => typeof value === "string" && TRACK_ID.test(value);

function parseFields(text: string): Fields | null {
  if (text.length > MAX_MESSAGE_LENGTH) return null;
  try {
    const value: unknown = JSON.parse(text);
    return typeof value === "object" && value !== null ? { ...value } : null;
  } catch {
    // Not JSON: as unreadable as any other message of the wrong shape, and told the same way.
    return null;
  }
}

const isTime = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value) && value >= 0;
const isCar = (value: unknown): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= 0 && value < MAX_PLAYERS;

/** A name fit to be shown to the others: one line, no invisible characters, not too long. Null if nothing is left. */
export function cleanName(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const visible = value.replace(/[\p{C}\p{Z}]+/gu, " ").trim();
  // By character, not by code unit: cutting an emoji in half leaves a broken one.
  return Array.from(visible).slice(0, MAX_NAME_LENGTH).join("").trim() || null;
}

/** Reads a message from a player. Null for anything that is not one. */
export function parseClientMessage(text: string): ClientMessage | null {
  const fields = parseFields(text);
  switch (fields?.kind) {
    case "hello": {
      const name = cleanName(fields.name);
      const { version } = fields;
      if (name === null || typeof version !== "number") return null;
      // Older games do not say their track: they still have to be told that they are old.
      return { kind: "hello", version, name, track: isTrackId(fields.track) ? fields.track : null, car: isCar(fields.car) ? fields.car : null };
    }
    case "track":
      return isTrackId(fields.track) ? { kind: "track", track: fields.track } : null;
    case "ready":
      return typeof fields.ready === "boolean" ? { kind: "ready", ready: fields.ready } : null;
    case "ping":
      return isTime(fields.sent) ? { kind: "ping", sent: fields.sent } : null;
    case "finish":
      return isTime(fields.seconds) ? { kind: "finish", seconds: fields.seconds } : null;
    default:
      return null;
  }
}

function parsePlayers(value: unknown): Player[] | null {
  if (!Array.isArray(value) || value.length > MAX_PLAYERS) return null;
  const players: Player[] = [];
  for (const entry of value as unknown[]) {
    if (typeof entry !== "object" || entry === null) return null;
    const { car, name, ready }: Fields = { ...entry };
    const clean = cleanName(name);
    if (!isCar(car) || clean === null || typeof ready !== "boolean") return null;
    if (players.some((player) => player.car === car)) return null;
    players.push({ car, name: clean, ready });
  }
  return players;
}

/** Reads a message from the server. Null for anything that is not one, such as those of a newer version. */
export function parseServerMessage(text: string): ServerMessage | null {
  const fields = parseFields(text);
  switch (fields?.kind) {
    case "welcome":
      return isCar(fields.car) ? { kind: "welcome", car: fields.car } : null;
    case "refused": {
      const reason = REFUSAL_REASONS.find((known) => known === fields.reason);
      return reason ? { kind: "refused", reason } : null;
    }
    case "elsewhere":
      return isTrackId(fields.track) ? { kind: "elsewhere", track: fields.track } : null;
    case "players": {
      const players = parsePlayers(fields.players);
      if (!players || typeof fields.racing !== "boolean") return null;
      return { kind: "players", players, racing: fields.racing, host: isCar(fields.host) ? fields.host : null };
    }
    case "start":
      return isTime(fields.at) ? { kind: "start", at: fields.at } : null;
    case "pong":
      return isTime(fields.sent) && isTime(fields.now) ? { kind: "pong", sent: fields.sent, now: fields.now } : null;
    case "finish":
      return isCar(fields.car) && isTime(fields.seconds) ? { kind: "finish", car: fields.car, seconds: fields.seconds } : null;
    default:
      return null;
  }
}
