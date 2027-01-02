import { ARENA_BOXES, type ArenaBox } from "../physics/arena";
import type { Vec3 } from "../physics/math";
import { DEFAULT_TRACK, trackEntry, type TrackId } from "../track/catalogue";
import { FLAT_GROUND, type Ground } from "../track/ground";
import { buildTerrain } from "../track/terrain";
import { buildTrack, type Track, type TrackDefinition } from "../track/track";
import { DEFAULT_TUNING } from "../vehicle/tuning";
import { rideHeight } from "../vehicle/vehicle";
import { NO_TRACKSIDE, placeTrackside, type Trackside } from "../track/trackside";

interface Place {
  name: string;
  ground: {
    /** The ground is a square this far from the origin in each direction, metres. */
    halfSize: number;
    surface: "tarmac" | "grass";
  };
  boxes: readonly ArenaBox[];
  /** What stands beside the track: guardrails, walls, tyres and boards. */
  trackside: Trackside;
  /** Where the car starts and resets, facing +Z. */
  spawn: Vec3;
}

/**
 * A drivable place, as data. The physics world and the rendered scene are both built from the
 * same level, so what the car hits is always what the player sees.
 */
export type Level = Place &
  (
    | { track: null; land?: undefined }
    /** A track comes with the land it lies in: flat, or with hills. */
    | { track: Track; land: Ground }
  );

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

/** Builds the level of a track. The start line is the track's first station, which heads +Z. */
export function createLevel(name: string, definition: TrackDefinition): Level {
  const track = buildTrack(definition);
  const land = definition.relief ? buildTerrain(track, definition.relief) : FLAT_GROUND;
  const start = track.stations.at(-Math.round(GRID_START / track.spacing))?.position ?? { x: 0, y: 0, z: 0 };
  return {
    name,
    // Far larger than the lap, so its edge is always beyond the fog from anywhere on the track.
    ground: { halfSize: 1500, surface: "grass" },
    boxes: [],
    track,
    land,
    trackside: placeTrackside(track, land),
    spawn: { x: start.x, y: start.y + RIDE_HEIGHT, z: start.z },
  };
}

/** The level of a track of the catalogue: its name is the id. */
export const createTrackLevel = (id: TrackId): Level => createLevel(id, trackEntry(id).definition);

/** The level most tests drive on. */
export const createCircuitLevel = (): Level => createTrackLevel(DEFAULT_TRACK);
