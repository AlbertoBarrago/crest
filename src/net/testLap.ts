import { FIXED_STEP_SECONDS } from "../core/loop";
import type { LapFrame, RecordedLap } from "../race/ghost";
import type { Track } from "../track/track";
import { drivingPose } from "./testPose";

/** A lap along the middle of the road at a steady speed, from a few metres before the line to one after it. */
export function steadyLap(track: Track, speed: number): RecordedLap {
  const count = track.stations.length;
  const spacing = track.length / count;
  const lapSeconds = track.length / speed;
  const frames: LapFrame[] = [];
  for (let time = -FIXED_STEP_SECONDS; time < lapSeconds + FIXED_STEP_SECONDS; time += FIXED_STEP_SECONDS) {
    const along = (time * speed) / spacing + count;
    const from = track.stations[Math.floor(along) % count]!.position;
    const to = track.stations[(Math.floor(along) + 1) % count]!.position;
    const share = along % 1;
    const between = (a: number, b: number): number => a + (b - a) * share;
    frames.push({ time, pose: drivingPose({ position: { x: between(from.x, to.x), y: between(from.y, to.y), z: between(from.z, to.z) } }) });
  }
  return { lapSeconds, frames };
}
