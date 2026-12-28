import { ARENA_BOXES, type ArenaBox } from "../physics/arena";
import type { Vec3 } from "../physics/math";
import { DEFAULT_TRACK, trackEntry, type TrackId } from "../track/catalogue";
import { buildTrack, type Track } from "../track/track";
import { DEFAULT_TUNING } from "../vehicle/tuning";
import { rideHeight } from "../vehicle/vehicle";
import { NO_TRACKSIDE, placeTrackside, type Trackside } from "../track/trackside";

/**
 * A drivable place, as data. The physics world and the rendered scene are both built from the
 * same level, so what the car hits is always what the player sees.
 */
export interface Level {
  name: string;
  ground: {
    /** The ground is a square this far from the origin in each direction, metres. */
    halfSize: number;
    surface: "tarmac" | "grass";
  };
  boxes: readonly ArenaBox[];
  track: Track | null;
  /** What stands beside the track: guardrails, walls, tyres and boards. */
  trackside: Trackside;
  /** Where the car starts and resets, facing +Z. */
  spawn: Vec3;
}

const RIDE_HEIGHT = rideHeight(DEFAULT_TUNING);
/** From the start line back to the centre of the first car on the grid, metres: its nose is behind the line. */
export const GRID_START = 6;

/** Flat tarmac with ramps and a slalom: for tuning the handling without a lap in the way. */
export const ARENA_LEVEL: Level = {
  name: "arena",
  ground: { halfSize: 400, surface: "tarmac" },
  boxes: ARENA_BOXES,
  track: null,
  trackside: NO_TRACKSIDE,
  spawn: { x: 0, y: RIDE_HEIGHT, z: 0 },
};

/** Builds the level of a track of the catalogue. The start line is the track's first station, which heads +Z. */
export function createTrackLevel(id: TrackId): Level {
  const track = buildTrack(trackEntry(id).definition);
  const start = track.stations.at(-Math.round(GRID_START / track.spacing))?.position ?? { x: 0, y: 0, z: 0 };
  return {
    name: id,
    // Far larger than the lap, so its edge is always beyond the fog from anywhere on the track.
    ground: { halfSize: 1500, surface: "grass" },
    boxes: [],
    track,
    trackside: placeTrackside(track),
    spawn: { x: start.x, y: start.y + RIDE_HEIGHT, z: start.z },
  };
}

/** The level most tests drive on, and every race with friends. */
export const createCircuitLevel = (): Level => createTrackLevel(DEFAULT_TRACK);
