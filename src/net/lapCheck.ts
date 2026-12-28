import { nearestStation } from "../track/nearest";
import type { Track } from "../track/track";
import { TIME_SHIFT } from "./lapBoard";
import { decodePose } from "./poseCodec";
import { POSE_BYTES } from "./poseFrame";

/** No car goes faster, boost and downhill included, m/s. */
const TOP_SPEED = 110;
/** Between two frames of a lap, seconds: they are sent every twentieth. */
const LONGEST_GAP = 0.11;
/** A lap begins at most a tick before the line and ends at most a tick after it, seconds. */
const TICK = 1 / 60 + 1e-3;
const ROUNDING = 1e-3;
/** The same rules as the lap timer: metres from the road, stations looked at behind and ahead. */
const LOST_DISTANCE = 40;
const SEARCH_BACK = 10;
const SEARCH_AHEAD = 60;
/** A lap from a standing start begins on the grid, this many stations from the line at most. */
const GRID_STATIONS = 30;
/** Stations a lap may fall short of the full count: it is seen three ticks at a time. */
const LAP_TOLERANCE = 6;

/**
 * Whether a lap file is one lap of the track, driven from line to line in that time by something
 * that moves like a car. It is what the server can tell without driving the lap itself: it keeps
 * out made-up times, not somebody who makes up a whole lap with care.
 */
export function isLapOf(track: Track, file: ArrayBuffer, lapSeconds: number): boolean {
  const count = track.stations.length;
  const frames = file.byteLength / POSE_BYTES;
  if (!Number.isInteger(frames) || frames < 2 || !(lapSeconds > 0)) return false;
  // Read as the game will: a lap it cannot show is no use on the board.
  const places = Array.from({ length: frames }, (_, index) => decodePose(file.slice(index * POSE_BYTES, (index + 1) * POSE_BYTES)));
  const [first, last] = [places[0], places.at(-1)];
  if (!first || !last) return false;
  const startsAt = first.time - TIME_SHIFT;
  const endsAt = last.time - TIME_SHIFT - lapSeconds;
  if (!(startsAt <= ROUNDING && startsAt >= -TICK && endsAt >= -ROUNDING && endsAt <= TICK)) return false;

  let before = first;
  let station = nearestStation(track, first.pose.position, 0, 0, count).index;
  if (Math.min(station, count - station) > GRID_STATIONS) return false;
  let covered = 0;
  for (const place of places.slice(1)) {
    if (!place) return false;
    const seconds = place.time - before.time;
    if (!(seconds > 0 && seconds <= LONGEST_GAP)) return false;
    const { x, y, z } = before.pose.position;
    const { position } = place.pose;
    // Written so that NaN fails too.
    if (!(Math.hypot(position.x - x, position.y - y, position.z - z) <= TOP_SPEED * seconds)) return false;
    const found = nearestStation(track, position, station, SEARCH_BACK, SEARCH_AHEAD);
    if (found.distance > LOST_DISTANCE) return false;
    const advance = (found.index - station + count) % count;
    covered += advance > count / 2 ? advance - count : advance;
    station = found.index;
    before = place;
  }
  return covered >= count - LAP_TOLERANCE && Math.min(station, count - station) <= LAP_TOLERANCE;
}
