import { createRoom, type Room } from "./room";
import { createRoomClient, type RoomClient, type RoomClientEvents } from "./roomClient";

/** For the tests: a room and its players in one process, on a connection as slow as wanted. */
export interface TestRoom {
  readonly room: Room<number>;
  /** Seconds since the beginning of the test. */
  readonly now: number;
  join(name: string, events?: Partial<RoomClientEvents>, track?: string, carBefore?: number | null): RoomClient;
  /** Cuts a player's connection without a word. */
  cut(client: RoomClient): void;
  /** Lets time go by, delivering what arrives meanwhile. */
  advance(seconds: number): void;
}

/** The server's clock is nothing like the players'. */
const SERVER_AHEAD = 1_798_000_000;

export function createTestRoom(delay = 0.03): TestRoom {
  let now = 0;
  let nextId = 0;
  let travelling: { arrives: number; deliver: () => void }[] = [];
  const clients = new Map<number, RoomClient>();
  const post = (deliver: () => void): void => {
    travelling.push({ arrives: now + delay, deliver });
  };
  const copy = (message: string | ArrayBuffer): string | ArrayBuffer => (typeof message === "string" ? message : message.slice(0));
  const room = createRoom<number>({
    send(to, message) {
      const sent = copy(message);
      post(() => clients.get(to)?.received(sent));
    },
    close: (id) => post(() => clients.get(id)?.lost()),
  });
  const serverNow = (): number => now + SERVER_AHEAD;
  const deliver = (): void => {
    const due = travelling.filter(({ arrives }) => arrives <= now);
    travelling = travelling.filter(({ arrives }) => arrives > now);
    for (const message of due) message.deliver();
  };

  return {
    room,
    get now() {
      return now;
    },
    join(name, events, track = "circuit", carBefore = null) {
      const id = nextId++;
      const client = createRoomClient(
        {
          send(message) {
            const sent = copy(message);
            post(() => clients.has(id) && room.receive(id, sent, serverNow()));
          },
          close: () => post(() => room.leave(id, serverNow())),
        },
        name,
        track,
        () => now,
        { changed: () => undefined, started: () => undefined, elsewhere: () => undefined, ...events },
        carBefore,
      );
      clients.set(id, client);
      client.opened();
      return client;
    },
    cut(client) {
      for (const [id, known] of clients) if (known === client) clients.delete(id);
    },
    advance(seconds) {
      const until = now + seconds;
      while (now < until - 1e-9) {
        now = Math.min(until, now + 1 / 60);
        deliver();
        for (const client of clients.values()) client.update();
      }
    },
  };
}
