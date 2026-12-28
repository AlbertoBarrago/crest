import type { LapFrame, RecordedLap } from "../race/ghost";
import { TIME_SHIFT } from "./lapBoard";
import { decodePose, encodePose } from "./poseCodec";
import { POSE_BYTES } from "./poseFrame";

/**
 * A lap as it travels to the leaderboard and back: the poses of `poseCodec.ts` one after another,
 * twenty a second. Less than a hundred kilobytes for the longest track.
 */

/** One tick in three is sent: the car is drawn in between. */
const TICKS_PER_FRAME = 3;

export function encodeLap({ frames }: RecordedLap): Uint8Array<ArrayBuffer> {
  const sent = frames.filter((_, index) => index % TICKS_PER_FRAME === 0 || index === frames.length - 1);
  const file = new Uint8Array(sent.length * POSE_BYTES);
  sent.forEach(({ time, pose }, index) => {
    file.set(new Uint8Array(encodePose({ car: 0, time: time + TIME_SHIFT, progress: 0, pose })), index * POSE_BYTES);
  });
  return file;
}

/** The lap in a file, or null for anything that is not one: it comes from another player. */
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
