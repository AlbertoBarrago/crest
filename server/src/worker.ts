import { DurableObject } from "cloudflare:workers";
import { ROOM_CODE } from "../../src/net/messages";
import { createRoom, type Room, type Seat } from "../../src/net/room";

interface Env {
  ROOMS: DurableObjectNamespace<RaceRoom>;
  JOIN_RATE_LIMITER: RateLimit;
  ALLOWED_ORIGINS: string;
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

/** `/room/<code>` opens a connection to that room. There is nothing else here. */
export default {
  async fetch(request, env): Promise<Response> {
    const code = /^\/room\/([^/]+)$/.exec(new URL(request.url).pathname)?.[1];
    if (code === undefined || !ROOM_CODE.test(code)) return new Response("Not found", { status: 404 });
    if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
      return new Response("A WebSocket is needed", { status: 426, headers: { Upgrade: "websocket" } });
    }
    if (!isAllowedOrigin(request.headers.get("Origin"), env)) return new Response("Forbidden", { status: 403 });
    const { success } = await env.JOIN_RATE_LIMITER.limit({ key: request.headers.get("CF-Connecting-IP") ?? "unknown" });
    if (!success) return new Response("Too many attempts", { status: 429 });
    return env.ROOMS.get(env.ROOMS.idFromName(code)).fetch(request);
  },
} satisfies ExportedHandler<Env>;
