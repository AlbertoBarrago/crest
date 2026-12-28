import {
  MAX_PLAYERS,
  PROTOCOL_VERSION,
  parseClientMessage,
  type ClientMessage,
  type Player,
  type RefusalReason,
  type ServerMessage,
} from "./messages";
import { CAR_BYTE, isPoseMessage } from "./poseFrame";

/** What the room remembers of a player. Plain data: it has to outlive the server's own memory. */
export interface Seat extends Player {
  /** Race time at the flag, seconds, or null while still racing. */
  finished: number | null;
  /** The same for all: the track of whoever opened the room, until the host changes it. */
  track: string;
  /** Grows with each one who comes in: the lowest is the host, who has been here the longest. */
  order: number;
}

/** How the room reaches its players. `Id` stands for a connection, whatever the server makes of it. */
export interface RoomLink<Id> {
  send(to: Id, message: string | ArrayBuffer): void;
  close(who: Id): void;
}

export interface Room<Id> {
  readonly seats: ReadonlyMap<Id, Readonly<Seat>>;
  /** Room time of the start of the race under way, or null between races. */
  readonly startAt: number | null;
  /** Takes a message as it comes from a connection. `now` is the room's clock, seconds. */
  receive(from: Id, message: string | ArrayBuffer, now: number): void;
  leave(who: Id, now: number): void;
}

export const MIN_PLAYERS = 2;
/** The cars go on for a while after the race, and are still seen by the others for this long, seconds. */
export const COOL_DOWN = 45;
/** From everyone being ready to the lights going out: time to load the grid and to see the lights come on. */
const COUNTDOWN = 6;
/** Once one has finished the others have this long to do the same, seconds. */
const LAST_CALL = 180;
/** Nobody drives a race in less than this: who says so would only cut it short for the others, seconds. */
const SHORTEST_RACE = 60;
/** A race ends after this long whatever happens, seconds. */
const LONGEST_RACE = 480;
/** A player silent for this long during a race has gone, even if the connection has not noticed, seconds. */
const SILENCE = 30;
/**
 * A game sends some twenty messages a second. One that sends many more for long is not our game, but
 * after a hole in the connection all that was waiting comes at once, for as long as `SILENCE`.
 */
const MESSAGES_PER_SECOND = 40;
const MESSAGES_AT_ONCE = 800;
/** A room that changes track waits this long for its players to load it and come back, seconds. */
const MOVING = 30;
/** How far a player's own race time may be from the server's, seconds: the way here and a little more. */
const TIME_TOLERANCE = 1.5;

/**
 * The rules of a room: who is in, when a race starts, what each player is told. It passes poses on
 * without looking into them and simulates nothing. It knows nothing of sockets either, so the same
 * code runs on the server and in the tests.
 *
 * @param restored What a previous life of the same room left behind.
 */
export function createRoom<Id>(
  link: RoomLink<Id>,
  restored: { seats: Iterable<readonly [Id, Seat]>; startAt: number | null } = { seats: [], startAt: null },
): Room<Id> {
  const seats = new Map<Id, Seat>(restored.seats);
  let startAt = restored.startAt;
  let endedAt = -Infinity;
  /**
   * The room has just gone to another track: everyone is out, loading it. Until they are back their
   * cars are kept for them, with their order. Lost if the server sleeps, and then they come in as new.
   */
  let moving: { track: string; until: number; orders: Map<number, number> } | null = null;
  const heard = new Map<Id, number>();
  /** How many more messages each may send at once, as of a moment. */
  const allowances = new Map<Id, { at: number; left: number }>();

  const send = (to: Id, message: ServerMessage): void => link.send(to, JSON.stringify(message));
  const sendAll = (message: ServerMessage): void => {
    for (const id of seats.keys()) send(id, message);
  };
  /** Nobody, for a moment, when the room has moved and who was host is still loading the track. */
  const host = (): Seat | undefined => {
    const first = [...seats.values()].sort((a, b) => a.order - b.order)[0];
    const awaited = Math.min(...(moving?.orders.values() ?? []));
    return first && first.order < awaited ? first : undefined;
  };
  const announce = (): void => {
    const players = [...seats.values()].map(({ car, name, ready }): Player => ({ car, name, ready }));
    // Waking up, the server may find them in another order.
    players.sort((a, b) => a.car - b.car);
    sendAll({ kind: "players", players, racing: startAt !== null, host: host()?.car ?? null });
  };
  const refuse = (who: Id, reason: RefusalReason): void => {
    send(who, { kind: "refused", reason });
    link.close(who);
  };

  /** Starts a race when all are ready, and ends it when all are done or time is up. */
  const review = (now: number): void => {
    if (moving && now > moving.until) {
      moving = null;
      // There may be a new host.
      announce();
    }
    const all = [...seats.values()];
    if (startAt === null) {
      if (all.length < MIN_PLAYERS || !all.every(({ ready }) => ready)) return;
      // Some are still loading the track the room has moved to.
      if (moving && moving.orders.size > 0) return;
      startAt = now + COUNTDOWN;
      // Between races nobody has to speak: silence counts from here.
      for (const id of seats.keys()) heard.set(id, now);
      for (const seat of all) seat.finished = null;
      announce();
      sendAll({ kind: "start", at: startAt });
      return;
    }
    const times = all.flatMap(({ finished }) => finished ?? []);
    const lastCall = startAt + Math.min(LONGEST_RACE, ...times.map((time) => time + LAST_CALL));
    if (times.length < all.length && now < lastCall) return;
    startAt = null;
    endedAt = now;
    for (const seat of all) seat.ready = false;
    announce();
  };

  const remove = (who: Id, now: number): void => {
    heard.delete(who);
    allowances.delete(who);
    if (!seats.delete(who)) return;
    review(now);
    announce();
  };

  const isFlooding = (from: Id, now: number): boolean => {
    const { at, left } = allowances.get(from) ?? { at: now, left: MESSAGES_AT_ONCE };
    const allowed = Math.min(MESSAGES_AT_ONCE, left + (now - at) * MESSAGES_PER_SECOND) - 1;
    allowances.set(from, { at: now, left: allowed });
    return allowed < 0;
  };

  /** Sends everyone to another track. They come back one by one, each when they have loaded it. */
  const move = (track: string, now: number): void => {
    // Whoever has not come back yet from the move before is still expected.
    const orders = new Map(moving?.orders);
    for (const { car, order } of seats.values()) orders.set(car, order);
    moving = { track, until: now + MOVING, orders };
    const ids = [...seats.keys()];
    seats.clear();
    heard.clear();
    allowances.clear();
    for (const id of ids) {
      send(id, { kind: "elsewhere", track });
      link.close(id);
    }
  };

  const enter = (from: Id, { version, name, track, car: before }: Extract<ClientMessage, { kind: "hello" }>, now: number): void => {
    if (version !== PROTOCOL_VERSION) return refuse(from, "version");
    if (startAt !== null) return refuse(from, "racing");
    const taken = new Set([...seats.values()].map(({ car }) => car));
    if (moving && now > moving.until) moving = null;
    const kept = before === null ? undefined : moving?.orders.get(before);
    const free = Array.from({ length: MAX_PLAYERS }, (_, index) => index).find((index) => !taken.has(index) && !moving?.orders.has(index));
    const car = kept === undefined ? free : (before ?? free);
    if (car === undefined) return refuse(from, "full");
    if (track === null) return link.close(from);
    const [first] = seats.values();
    const current = first?.track ?? moving?.track ?? track;
    if (current !== track) {
      send(from, { kind: "elsewhere", track: current });
      return link.close(from);
    }
    moving?.orders.delete(car);
    const last = Math.max(0, ...[...seats.values()].map(({ order }) => order), ...(moving?.orders.values() ?? []));
    seats.set(from, { car, name, ready: false, finished: null, track, order: kept ?? last + 1 });
    send(from, { kind: "welcome", car });
    announce();
  };

  const answer = (from: Id, seat: Seat, message: ClientMessage, now: number): void => {
    switch (message.kind) {
      case "ping":
        send(from, { kind: "pong", sent: message.sent, now });
        return;
      case "ready":
        if (startAt !== null || seat.ready === message.ready) return;
        seat.ready = message.ready;
        announce();
        return;
      case "finish": {
        if (startAt === null || seat.finished !== null || now < startAt) return;
        // Players time themselves, or the slower connection would lose. Within reason.
        const elapsed = now - startAt;
        if (elapsed < SHORTEST_RACE) return;
        const honest = message.seconds <= elapsed + TIME_TOLERANCE && message.seconds >= elapsed - TIME_TOLERANCE;
        seat.finished = honest ? message.seconds : elapsed;
        sendAll({ kind: "finish", car: seat.car, seconds: seat.finished });
        return;
      }
      case "track":
        if (startAt === null && seat === host() && message.track !== seat.track) move(message.track, now);
        return;
      case "hello":
        // Already in.
        return;
    }
  };

  return {
    seats,
    get startAt() {
      return startAt;
    },
    receive(from, message, now) {
      if (isFlooding(from, now)) {
        link.close(from);
        remove(from, now);
        return;
      }
      heard.set(from, now);
      const seat = seats.get(from);
      if (typeof message !== "string") {
        const onTrack = startAt !== null || now - endedAt < COOL_DOWN;
        if (!seat || !onTrack || !isPoseMessage(message)) return;
        new Uint8Array(message)[CAR_BYTE] = seat.car;
        for (const id of seats.keys()) if (id !== from) link.send(id, message);
      } else {
        const parsed = parseClientMessage(message);
        if (!parsed) return;
        if (seat) answer(from, seat, parsed, now);
        else if (parsed.kind === "hello") enter(from, parsed, now);
        // Not a player: nothing to say to it.
        else link.close(from);
      }
      if (startAt !== null) {
        for (const id of [...seats.keys()]) {
          // One not heard since the room woke up is given the benefit of the doubt from now on.
          const last = heard.get(id);
          if (last === undefined) heard.set(id, now);
          else if (now - last > SILENCE) {
            link.close(id);
            remove(id, now);
          }
        }
      }
      review(now);
    },
    leave: remove,
  };
}
