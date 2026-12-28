import type { RecordedLap } from "../race/ghost";
import { HEADERS, LAP_ID, isLapTime, parseBoard, readName, type BoardLap } from "./lapBoard";
import { decodeLap, encodeLap } from "./lapFile";

/** Somebody's lap to race against. */
export interface RivalLap {
  id: string;
  name: string;
  lap: RecordedLap;
}

/** The leaderboards of the room server. Everything here fails with an error when the server cannot be reached or refuses. */
export interface LapBoards {
  list(track: string): Promise<BoardLap[]>;
  /** A lap of the board, or null if it is there no longer. */
  read(track: string, id: string): Promise<RivalLap | null>;
  /** Sends a lap under this name, in place of a slower one of the same player. False if it is too slow for the board. */
  send(track: string, name: string, lap: RecordedLap): Promise<boolean>;
  /** Takes the player's own lap away. */
  remove(track: string): Promise<void>;
}

/** The server is there, and says no. */
export class BoardRefusal extends Error {
  constructor(readonly status: number) {
    super(`The leaderboard answered ${status}`);
  }
}

/** Without an answer for this long the server is not there, milliseconds. */
const PATIENCE = 10_000;

/** @param player The key that tells this player from the others (see `HEADERS.player`). */
export function createLapBoards(roomsUrl: string, player: string): LapBoards {
  const ask = async (path: string, init: RequestInit = {}, headers: Record<string, string> = {}): Promise<Response> =>
    fetch(`${roomsUrl.replace(/^ws/, "http")}/laps/${path}`, {
      ...init,
      headers: { ...headers, [HEADERS.player]: player },
      signal: AbortSignal.timeout(PATIENCE),
    });
  const expectOk = (response: Response): void => {
    if (!response.ok) throw new BoardRefusal(response.status);
  };

  return {
    async list(track) {
      const response = await ask(track);
      expectOk(response);
      const board = parseBoard(await response.json());
      if (!board) throw new Error("The leaderboard sent something that is not one");
      return board;
    },
    async read(track, id) {
      if (!LAP_ID.test(id)) return null;
      const response = await ask(`${track}/${id}`);
      if (response.status === 404) return null;
      expectOk(response);
      const name = readName(response.headers.get(HEADERS.name));
      const seconds = Number(response.headers.get(HEADERS.seconds));
      const lap = isLapTime(seconds) ? decodeLap(await response.arrayBuffer(), seconds) : null;
      if (!name || !lap) throw new Error("The leaderboard sent a lap that cannot be read");
      return { id, name, lap };
    },
    async send(track, name, lap) {
      const headers = { [HEADERS.name]: encodeURIComponent(name), [HEADERS.seconds]: lap.lapSeconds.toString() };
      const response = await ask(track, { method: "POST", body: encodeLap(lap) }, headers);
      expectOk(response);
      const answer: unknown = await response.json();
      return typeof answer === "object" && answer !== null && "kept" in answer && answer.kept === true;
    },
    async remove(track) {
      expectOk(await ask(track, { method: "DELETE" }));
    },
  };
}
