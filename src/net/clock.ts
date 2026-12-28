/**
 * The room's clock, as seen from one player's machine. All times are in seconds; `local` is the
 * machine's own clock, which must never go back (`performance.now()`).
 */
export interface RoomClock {
  /** False until the first answer from the server: there is no room time before it. */
  readonly synced: boolean;
  /** Takes the server's answer to a ping: when it was sent and received here, and the room's time in it. */
  answer(sent: number, received: number, roomNow: number): void;
  /** The room's time. Never goes back, except when it was wrong by more than `MAX_SLEW`. */
  now(local: number): number;
}

/** Answers remembered. The connection may change for the worse, so the best one must not last for ever. */
const KEPT_ANSWERS = 8;
/** Corrections are spread over time, at this share of the time that goes by. */
const SLEW_RATE = 0.05;
/** An error larger than this is corrected at once, seconds: drifting there would take too long. */
const MAX_SLEW = 0.25;

/**
 * Works out the room's time from pings. An answer is taken to have been written halfway between
 * sending and receiving, which is wrong by at most half the round trip: the quickest of the last
 * few is the one to trust.
 */
export function createRoomClock(): RoomClock {
  let answers: { trip: number; offset: number }[] = [];
  /** Room time minus local time: the best estimate, and the one in use, which moves toward it. */
  let target = 0;
  let offset = 0;
  let lastLocal = -Infinity;

  return {
    get synced() {
      return answers.length > 0;
    },
    answer(sent, received, roomNow) {
      const trip = received - sent;
      if (trip < 0) return;
      const first = answers.length === 0;
      answers = [...answers, { trip, offset: roomNow - (sent + trip / 2) }].slice(-KEPT_ANSWERS);
      target = answers.reduce((best, answer) => (answer.trip < best.trip ? answer : best)).offset;
      if (first || Math.abs(target - offset) > MAX_SLEW) offset = target;
    },
    now(local) {
      const step = Math.max(0, local - lastLocal) * SLEW_RATE;
      lastLocal = Math.max(lastLocal, local);
      offset += Math.min(step, Math.max(-step, target - offset));
      return local + offset;
    },
  };
}

/** Ticks may run this much faster or slower than their nominal length to stay with the room's clock. */
const TICK_SLEW = 0.02;
/** Further off than this the game has been standing still: it goes straight to the room's time, seconds. */
const MAX_TICK_ERROR = 0.12;

/**
 * The room's time at each simulation tick. Ticks run in bunches, as many as a frame covers, while
 * the clock moves on frame by frame: reading it at every tick would make a car that drives smoothly
 * look as if it jumped back and forth. Returns the time of the next tick.
 */
export function createTickClock(): (roomNow: number, stepSeconds: number) => number {
  let time: number | null = null;
  return (roomNow, stepSeconds) => {
    if (time === null || Math.abs(roomNow - time - stepSeconds) > MAX_TICK_ERROR) return (time = roomNow);
    const slew = stepSeconds * TICK_SLEW;
    time += stepSeconds + Math.min(slew, Math.max(-slew, roomNow - time - stepSeconds));
    return time;
  };
}
