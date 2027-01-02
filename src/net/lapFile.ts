import { FIXED_STEP_SECONDS } from "../core/loop";
import type { LapFrame, RecordedLap } from "../race/ghost";
import { TIME_SHIFT } from "./lapBoard";
import { decodePose, encodePose } from "./poseCodec";
import { POSE_BYTES } from "./poseFrame";

/**
 * A lap as it travels to the leaderboard and back, and as it is kept in the browser: the poses of
 * `poseCodec.ts` one after another, twenty a second. Some hundred and fifty kilobytes for the longest track.
 */

/** One tick in three is sent: the car is drawn in between. */
const TICKS_PER_FRAME = 3;
/** Frames closer than this to the last one sent are left out, seconds: half a tick less than three, for the rounding of the times. */
const SHORTEST_GAP = (TICKS_PER_FRAME - 0.5) * FIXED_STEP_SECONDS;

/**
 * Goes by the time of the frames and not by their count: a lap that was read from a file has
 * already been thinned, and has to keep every frame it has.
 */
export function encodeLap({ frames }: RecordedLap): Uint8Array<ArrayBuffer> {
  let lastSent = -Infinity;
  const sent = frames.filter(({ time }, index) => {
    if (time - lastSent < SHORTEST_GAP && index !== frames.length - 1) return false;
    lastSent = time;
    return true;
  });
  const file = new Uint8Array(sent.length * POSE_BYTES);
  sent.forEach(({ time, pose }, index) => {
    file.set(new Uint8Array(encodePose({ car: 0, time: time + TIME_SHIFT, progress: 0, pose })), index * POSE_BYTES);
  });
  return file;
}

/** The lap in a file, or null for anything that is not one: it comes from another player, or from storage that anything can write to. */
export function decodeLap(file: ArrayBuffer, lapSeconds: number): RecordedLap | null {
  if (file.byteLength === 0 || file.byteLength % POSE_BYTES !== 0) return null;
  const frames: LapFrame[] = [];
  for (let at = 0; at < file.byteLength; at += POSE_BYTES) {
    const update = decodePose(file.slice(at, at + POSE_BYTES));
    const time = (update?.time ?? NaN) - TIME_SHIFT;
    if (!update || !(time > (frames.at(-1)?.time ?? -Infinity))) return null;
    frames.push({ time, pose: update.pose });
  }
  return frames.length < 2 ? null : { lapSeconds, frames };
}
