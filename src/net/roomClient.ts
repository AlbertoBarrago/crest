import type { VehiclePose } from "../vehicle/vehicle";
import { createRoomClock } from "./clock";
import { PROTOCOL_VERSION, parseServerMessage, type ClientMessage, type Player, type RefusalReason } from "./messages";
import { decodePose, encodePose } from "./poseCodec";
import { createRemoteCar, type RemoteCar } from "./remoteCar";
import { COOL_DOWN, MIN_PLAYERS } from "./room";

/** The part of a `WebSocket` that is used, so that the tests can do without one. */
export interface Connection {
  send(message: string | ArrayBuffer): void;
  close(): void;
}

export type RoomPhase = "connecting" | "lobby" | "closed";
export type CloseReason = RefusalReason | "elsewhere" | "lost" | "left";

/** One player's end of a room. */
export interface RoomClient {
  readonly phase: RoomPhase;
  /** Why the room was closed, once it is. */
  readonly closeReason: CloseReason | null;
  /** This player's car, or null before being let in. */
  readonly car: number | null;
  readonly players: readonly Player[];
  /** A race is under way in the room, with or without this player. */
  readonly racing: boolean;
  /** This player has been here the longest, and chooses the track. */
  readonly isHost: boolean;
  /** The room's time, seconds. */
  now(): number;
  /** Another player's car, as heard of since the latest start. */
  remote(car: number): RemoteCar;
  /** Race time of a car at the flag, as told by the server, or null if it has not finished. */
  finished(car: number): number | null;
  setReady(ready: boolean): void;
  /** Takes the whole room to another track, this player included. Only for the host, between races. */
  changeTrack(track: string): void;
  report(time: number, progress: number, pose: VehiclePose): void;
  finish(seconds: number): void;
  leave(): void;
  /** Keeps the clock right. Call at every frame. */
  update(): void;
  /** What comes from the connection. */
  opened(): void;
  received(message: unknown): void;
  lost(): void;
}

export interface RoomClientEvents {
  /** Something of what the client shows has changed. */
  changed(): void;
  /** A race starts for these players, this one included, at this room time. */
  started(players: readonly Player[], at: number): void;
  /** The room is on another track: it has been left, to be entered again from there. */
  elsewhere(track: string): void;
}

/** On entering and before a race the clock is set with a few pings close together, then kept with one now and then, seconds. */
const BURST = 6;
const BURST_INTERVAL = 0.15;
const RACE_INTERVAL = 2;

/**
 * @param track The id of the track this player has loaded.
 * @param carBefore The car this player had before the room changed track, or null.
 * @param localNow The machine's own clock, seconds. It must never go back.
 */
export function createRoomClient(
  connection: Connection,
  name: string,
  track: string,
  localNow: () => number,
  events: RoomClientEvents,
  carBefore: number | null = null,
): RoomClient {
  const clock = createRoomClock();
  let phase: RoomPhase = "connecting";
  let closeReason: CloseReason | null = null;
  let car: number | null = null;
  let players: readonly Player[] = [];
  let racing = false;
  let host: number | null = null;
  /** When the latest race ended, on the machine's own clock. */
  let endedAt = -Infinity;
  let remotes = new Map<number, RemoteCar>();
  let finishes = new Map<number, number>();
  let burst = 0;
  let nextPing = 0;

  const send = (message: ClientMessage): void => {
    if (phase !== "closed") connection.send(JSON.stringify(message));
  };
  const close = (reason: CloseReason): void => {
    if (phase === "closed") return;
    phase = "closed";
    closeReason = reason;
    racing = false;
    connection.close();
    events.changed();
  };
  const now = (): number => clock.now(localNow());
  /** After a change of track the room waits for those still loading it, and only moves on when it hears from somebody. */
  const isWaiting = (): boolean => !racing && (host === null || (players.length >= MIN_PLAYERS && players.every(({ ready }) => ready)));
  const remote = (of: number): RemoteCar => {
    const known = remotes.get(of) ?? createRemoteCar();
    remotes.set(of, known);
    return known;
  };
  const hear = (message: ArrayBuffer): void => {
    const update = decodePose(message);
    if (update && update.car !== car && clock.synced) remote(update.car).add(update, now());
  };

  return {
    get phase() {
      return phase;
    },
    get closeReason() {
      return closeReason;
    },
    get car() {
      return car;
    },
    get players() {
      return players;
    },
    get racing() {
      return racing;
    },
    get isHost() {
      return car !== null && host === car;
    },
    now,
    remote,
    finished: (of) => finishes.get(of) ?? null,
    setReady: (ready) => send({ kind: "ready", ready }),
    changeTrack: (to) => send({ kind: "track", track: to }),
    report(time, progress, pose) {
      const onTrack = racing || localNow() - endedAt < COOL_DOWN;
      if (phase === "lobby" && onTrack && car !== null) connection.send(encodePose({ car, time, progress, pose }));
    },
    finish: (seconds) => send({ kind: "finish", seconds }),
    leave: () => close("left"),
    update() {
      const local = localNow();
      if (phase !== "lobby" || local < nextPing || (burst === 0 && !racing && !isWaiting())) return;
      if (burst > 0) burst--;
      nextPing = local + (burst > 0 ? BURST_INTERVAL : RACE_INTERVAL);
      send({ kind: "ping", sent: local });
    },
    opened: () => send({ kind: "hello", version: PROTOCOL_VERSION, name, track, car: carBefore }),
    lost: () => close("lost"),
    received(data) {
      if (phase === "closed") return;
      if (data instanceof ArrayBuffer) return hear(data);
      const message = typeof data === "string" ? parseServerMessage(data) : null;
      switch (message?.kind) {
        case "welcome":
          car = message.car;
          phase = "lobby";
          burst = BURST;
          nextPing = 0;
          break;
        case "refused":
          close(message.reason);
          return;
        case "elsewhere":
          close("elsewhere");
          events.elsewhere(message.track);
          return;
        case "players":
          if (racing && !message.racing) endedAt = localNow();
          ({ players, racing, host } = message);
          break;
        case "start":
          remotes = new Map();
          finishes = new Map();
          burst = BURST;
          nextPing = 0;
          events.started(players, message.at);
          break;
        case "pong":
          clock.answer(message.sent, localNow(), message.now);
          return;
        case "finish":
          finishes.set(message.car, message.seconds);
          break;
        default:
          return;
      }
      events.changed();
    },
  };
}
