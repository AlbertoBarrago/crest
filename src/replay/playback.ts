import { FIXED_STEP_SECONDS } from "../core/loop";
import type { Vec3 } from "../physics/math";
import type { VehiclePose } from "../vehicle/vehicle";
import type { RecordedTick } from "./recording";

/** A car between two recorded ticks, in the shape the car view draws. */
export interface ReplayedCar {
  previous: VehiclePose;
  current: VehiclePose;
}

export interface Playback {
  /** Length of the recording and where the playback is in it, seconds. */
  readonly duration: number;
  readonly seconds: number;
  /** The tick being drawn, whole, and how far from it to the next one, 0..1. */
  readonly tick: number;
  readonly alpha: number;
  readonly cars: readonly ReplayedCar[];
  paused: boolean;
  slow: boolean;
  /** Moves on by a frame. Returns the recorded time that went by, which is what the effects must animate. */
  advance(frameSeconds: number): number;
  /** Goes to a moment of the recording, the nearest there is. */
  seek(seconds: number): void;
}

export const SLOW_MOTION = 0.25;
/** No car moves this far in a tick, metres: one that did was put somewhere else. */
const TELEPORT_DISTANCE = 3;

/** Whether a car was put somewhere else between two consecutive ticks, instead of driving there. */
export const isTeleport = (from: Vec3, to: Vec3): boolean =>
  Math.hypot(to.x - from.x, to.y - from.y, to.z - from.z) > TELEPORT_DISTANCE;

/** Plays recorded ticks back on its own clock. It stops at the end, and playing on from there starts over. */
export function createPlayback(ticks: readonly RecordedTick[], startTick: number): Playback {
  const last = Math.max(0, ticks.length - 1);
  const duration = last * FIXED_STEP_SECONDS;
  /** In ticks, with the fraction. */
  let position = Math.min(startTick, last);
  let paused = false;

  const tickNow = (): number => Math.min(Math.floor(position), Math.max(0, last - 1));

  return {
    duration,
    slow: false,
    get seconds() {
      return position * FIXED_STEP_SECONDS;
    },
    get tick() {
      return tickNow();
    },
    get alpha() {
      return Math.min(1, position - tickNow());
    },
    get cars() {
      const before = ticks[tickNow()] ?? [];
      const after = ticks[tickNow() + 1] ?? before;
      return after.map((current, index) => {
        const previous = before[index];
        if (!previous) return { previous: current, current };
        // Drawn between the two places, a car put back on the road would fly there: it waits at the
        // old one, and is at the new one from the next tick, when the picture changes too.
        return { previous, current: isTeleport(previous.position, current.position) ? previous : current };
      });
    },
    get paused() {
      return paused;
    },
    set paused(next) {
      if (!next && position >= last) position = 0;
      paused = next;
    },
    advance(frameSeconds) {
      if (paused) return 0;
      const from = position;
      const rate = this.slow ? SLOW_MOTION : 1;
      position = Math.min(last, position + (frameSeconds * rate) / FIXED_STEP_SECONDS);
      if (position >= last) paused = true;
      return (position - from) * FIXED_STEP_SECONDS;
    },
    seek(seconds) {
      position = Math.min(last, Math.max(0, seconds / FIXED_STEP_SECONDS));
    },
  };
}
