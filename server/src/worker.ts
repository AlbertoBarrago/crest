import { DurableObject } from "cloudflare:workers";
import { HEADERS, LAP_ID, MAX_LAP_BYTES, PLAYER_KEY, isLapTime, readName } from "../../src/net/lapBoard";
import { ROOM_CODE } from "../../src/net/messages";
import { createRoom, type Room, type Seat } from "../../src/net/room";
import { TRACK_IDS } from "../../src/track/catalogue";
import { LapBoard } from "./lapBoard";

export { LapBoard };

interface Env {
  ROOMS: DurableObjectNamespace<RaceRoom>;
  BOARDS: DurableObjectNamespace<LapBoard>;
  JOIN_RATE_LIMITER: RateLimit;
  READ_RATE_LIMITER: RateLimit;
  LAP_RATE_LIMITER: RateLimit;
  ALLOWED_ORIGINS: string;
  /** A secret, made by `moderate.mjs`. Without it nobody can take other people's laps away. */
  MODERATOR_KEY?: string;
  /** Set in `.dev.vars` only. */
  ALLOW_LOCALHOST?: string;
}

const START_KEY = "startAt";
/** Seconds since 1970: the same clock whatever happens to the server between two messages. */
const now = (): number => Date.now() / 1000;

/**
 * One room, as a Durable Object. The rules are all in `src/net/room.ts`: this ties them to sockets,
 * and remembers who is in while the room sleeps between messages, which costs nothing.
 */
export class RaceRoom extends DurableObject<Env> {
  private room!: Room<WebSocket>;
  /** What is written down, to write only what changes: a race is mostly poses, which change nothing. */
  private readonly saved = new Map<WebSocket, string>();
  private savedStart: number | null = null;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    void ctx.blockConcurrencyWhile(async () => {
      const startAt = (await ctx.storage.get<number>(START_KEY)) ?? null;
      const seats = ctx.getWebSockets().flatMap((socket): [WebSocket, Seat][] => {
        // Written by an older server it has no order: cars were given in order too.
        const seat = socket.deserializeAttachment() as (Omit<Seat, "order"> & { order?: number }) | null;
        return seat ? [[socket, { ...seat, order: seat.order ?? seat.car }]] : [];
      });
      this.savedStart = startAt;
      for (const [socket, seat] of seats) this.saved.set(socket, JSON.stringify(seat));
      this.room = createRoom<WebSocket>(
        {
          send(socket, message) {
            try {
              socket.send(message);
            } catch (error) {
              // It closed a moment ago: `webSocketClose` is on its way and takes the player out.
              console.warn("Message not delivered", error);
            }
          },
          close: (socket) => socket.close(1000),
        },
        // A race with nobody left in it is over, even if nobody was there to say so.
        { seats, startAt: seats.length > 0 ? startAt : null },
      );
    });
  }

  override fetch(): Response {
    const { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server);
    return new Response(null, { status: 101, webSocket: client });
  }

  override async webSocketMessage(socket: WebSocket, message: string | ArrayBuffer): Promise<void> {
    this.room.receive(socket, message, now());
    await this.save();
  }

  override async webSocketClose(socket: WebSocket): Promise<void> {
    this.room.leave(socket, now());
    await this.save();
  }

  override async webSocketError(socket: WebSocket): Promise<void> {
    await this.webSocketClose(socket);
  }

  private async save(): Promise<void> {
    for (const socket of this.saved.keys()) {
      if (this.room.seats.has(socket)) continue;
      // A connection that never finishes closing is still here after a sleep: it must not get its seat back.
      socket.serializeAttachment(null);
      this.saved.delete(socket);
    }
    for (const [socket, seat] of this.room.seats) {
      const text = JSON.stringify(seat);
      if (this.saved.get(socket) === text) continue;
      socket.serializeAttachment(seat);
      this.saved.set(socket, text);
    }
    const { startAt } = this.room;
    if (startAt === this.savedStart) return;
    this.savedStart = startAt;
    if (startAt === null) await this.ctx.storage.delete(START_KEY);
    else await this.ctx.storage.put(START_KEY, startAt);
  }
}

function isAllowedOrigin(origin: string | null, env: Env): boolean {
  if (origin === null) return false;
  if (env.ALLOWED_ORIGINS.split(" ").includes(origin)) return true;
  return env.ALLOW_LOCALHOST === "1" && /^http:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?$/.test(origin);
}

/** Raise it when a change to the car or to a track makes the old laps unfair to compare: every board starts again, empty. */
const BOARD_EDITION = 1;

const refusal = (status: number, text: string): Response => new Response(text, { status });

/** "Key" in the name keeps the value out of the logs of Cloudflare. */
const MODERATOR_HEADER = "X-Crest-Moderator-Key";

async function isModerator(request: Request, env: Env): Promise<boolean> {
  const sent = request.headers.get(MODERATOR_HEADER);
  if (!env.MODERATOR_KEY || sent === null) return false;
  const digest = (text: string): Promise<ArrayBuffer> => crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  // Digests have one length, and comparing them takes the same time however alike the keys are.
  const [given, right] = await Promise.all([digest(sent), digest(env.MODERATOR_KEY)]);
  return crypto.subtle.timingSafeEqual(given, right);
}

/**
 * `/laps/<track>`: GET the board, POST a lap to it, DELETE one's own. `/laps/<track>/<id>`: GET a
 * lap, or DELETE it as the moderator. The rules of a lap are in `src/net/lapCheck.ts`.
 */
async function answerLaps(request: Request, env: Env, trackName: string, id: string | undefined): Promise<Response> {
  const track = TRACK_IDS.find((known) => known === trackName);
  const player = request.headers.get(HEADERS.player);
  if (!track || (id !== undefined && !LAP_ID.test(id))) return refusal(404, "Not found");
  if (player === null || !PLAYER_KEY.test(player)) return refusal(400, "Who is asking?");
  const limiter = request.method === "GET" ? env.READ_RATE_LIMITER : env.LAP_RATE_LIMITER;
  const { success } = await limiter.limit({ key: request.headers.get("CF-Connecting-IP") ?? "unknown" });
  if (!success) return refusal(429, "Too many attempts");
  const board = env.BOARDS.get(env.BOARDS.idFromName(`${track}/${BOARD_EDITION}`));

  if (request.method === "GET" && id === undefined) return Response.json(await board.list(player));
  if (request.method === "GET" && id !== undefined) {
    const lap = await board.read(id);
    if (!lap) return refusal(404, "Not found");
    return new Response(lap.file, {
      headers: {
        "Content-Type": "application/octet-stream",
        [HEADERS.name]: encodeURIComponent(lap.name),
        [HEADERS.seconds]: lap.seconds.toString(),
      },
    });
  }
  if (request.method === "DELETE" && id === undefined) {
    await board.remove(player);
    return new Response(null, { status: 204 });
  }
  if (request.method === "DELETE" && id !== undefined) {
    if (!(await isModerator(request, env))) return refusal(403, "Forbidden");
    return (await board.removeLap(id)) ? new Response(null, { status: 204 }) : refusal(404, "Not found");
  }
  if (request.method !== "POST" || id !== undefined) return refusal(405, "Not allowed");
  const name = readName(request.headers.get(HEADERS.name));
  const seconds = Number(request.headers.get(HEADERS.seconds));
  // The length is declared by whoever sends: it saves reading a file that is too long, the check after it is the one that counts.
  if (Number(request.headers.get("Content-Length") ?? Infinity) > MAX_LAP_BYTES) return refusal(413, "Too long");
  const file = await request.arrayBuffer();
  if (name === null || !isLapTime(seconds) || file.byteLength > MAX_LAP_BYTES) return refusal(400, "Not a lap");
  const kept = await board.add({ track, player, name, seconds, file });
  return kept === null ? refusal(422, "Not a lap of this track") : Response.json({ kept });
}

/** Lets the page of the game read an answer: it comes from another address than its own. */
function shareWith(origin: string, response: Response): Response {
  const shared = new Response(response.body, response);
  const own = Object.values(HEADERS).join(", ");
  shared.headers.set("Access-Control-Allow-Origin", origin);
  shared.headers.set("Vary", "Origin");
  shared.headers.set("Access-Control-Allow-Methods", "GET, POST, DELETE");
  shared.headers.set("Access-Control-Allow-Headers", own);
  shared.headers.set("Access-Control-Expose-Headers", own);
  shared.headers.set("Access-Control-Max-Age", "86400");
  return shared;
}

/** `/room/<code>` opens a connection to that room, `/laps/` is the leaderboard. There is nothing else here. */
export default {
  async fetch(request, env): Promise<Response> {
    const { pathname } = new URL(request.url);
    const origin = request.headers.get("Origin");
    const [, track, id] = /^\/laps\/([^/]+)(?:\/([^/]+))?$/.exec(pathname) ?? [];
    if (track !== undefined) {
      if (origin === null || !isAllowedOrigin(origin, env)) return refusal(403, "Forbidden");
      if (request.method === "OPTIONS") return shareWith(origin, new Response(null, { status: 204 }));
      return shareWith(origin, await answerLaps(request, env, track, id));
    }
    const code = /^\/room\/([^/]+)$/.exec(pathname)?.[1];
    if (code === undefined || !ROOM_CODE.test(code)) return new Response("Not found", { status: 404 });
    if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
      return new Response("A WebSocket is needed", { status: 426, headers: { Upgrade: "websocket" } });
    }
    if (!isAllowedOrigin(origin, env)) return new Response("Forbidden", { status: 403 });
    const { success } = await env.JOIN_RATE_LIMITER.limit({ key: request.headers.get("CF-Connecting-IP") ?? "unknown" });
    if (!success) return new Response("Too many attempts", { status: 429 });
    return env.ROOMS.get(env.ROOMS.idFromName(code)).fetch(request);
  },
} satisfies ExportedHandler<Env>;
