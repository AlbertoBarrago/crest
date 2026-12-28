import { DurableObject } from "cloudflare:workers";
import { BOARD_SIZE, type BoardLap } from "../../src/net/lapBoard";
import { isLapOf } from "../../src/net/lapCheck";
import { trackEntry, type TrackId } from "../../src/track/catalogue";
import { buildTrack, type Track } from "../../src/track/track";

export interface SentLap {
  track: TrackId;
  /** The key of who sent it. */
  player: string;
  name: string;
  seconds: number;
  file: ArrayBuffer;
}

export interface StoredLap {
  name: string;
  seconds: number;
  file: ArrayBuffer;
}

/** The best laps of one track, one for each player. */
export class LapBoard extends DurableObject {
  private track: Track | null = null;

  constructor(ctx: DurableObjectState, env: unknown) {
    super(ctx, env as never);
    ctx.storage.sql.exec(
      "CREATE TABLE IF NOT EXISTS laps (id TEXT PRIMARY KEY, player TEXT NOT NULL UNIQUE, name TEXT NOT NULL, seconds REAL NOT NULL, sent INTEGER NOT NULL, file BLOB NOT NULL)",
    );
  }

  list(player: string): BoardLap[] {
    return this.ctx.storage.sql
      .exec<{ id: string; name: string; seconds: number; player: string }>("SELECT id, name, seconds, player FROM laps ORDER BY seconds, sent LIMIT ?", BOARD_SIZE)
      .toArray()
      .map(({ id, name, seconds, player: owner }) => ({ id, name, seconds, mine: owner === player }));
  }

  read(id: string): StoredLap | null {
    const [lap] = this.ctx.storage.sql.exec<{ name: string; seconds: number; file: ArrayBuffer }>("SELECT name, seconds, file FROM laps WHERE id = ?", id).toArray();
    return lap ?? null;
  }

  /** Whether the lap is on the board now, or null if it was not a lap. One slower than the player's own, or than a full board, is not kept. */
  add({ track, player, name, seconds, file }: SentLap): boolean | null {
    this.track ??= buildTrack(trackEntry(track).definition);
    if (!isLapOf(this.track, file, seconds)) return null;
    const { sql } = this.ctx.storage;
    return this.ctx.storage.transactionSync(() => {
      const [own] = sql.exec<{ seconds: number }>("SELECT seconds FROM laps WHERE player = ?", player).toArray();
      if (own && own.seconds <= seconds) return false;
      sql.exec("DELETE FROM laps WHERE player = ?", player);
      const id = Array.from(crypto.getRandomValues(new Uint8Array(8)), (byte) => byte.toString(16).padStart(2, "0")).join("");
      sql.exec("INSERT INTO laps (id, player, name, seconds, sent, file) VALUES (?, ?, ?, ?, ?, ?)", id, player, name, seconds, Date.now(), file);
      sql.exec("DELETE FROM laps WHERE id NOT IN (SELECT id FROM laps ORDER BY seconds, sent LIMIT ?)", BOARD_SIZE);
      return sql.exec("SELECT 1 FROM laps WHERE id = ?", id).toArray().length > 0;
    });
  }

  /** Takes a lap away whoever sent it. Returns whether it was there. */
  removeLap(id: string): boolean {
    return this.ctx.storage.sql.exec("DELETE FROM laps WHERE id = ?", id).rowsWritten > 0;
  }

  remove(player: string): void {
    this.ctx.storage.sql.exec("DELETE FROM laps WHERE player = ?", player);
  }
}
