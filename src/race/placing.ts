import { GRID_START } from "../level/level";
import type { Vec3 } from "../physics/math";
import type { Track } from "../track/track";
import { DEFAULT_TUNING } from "../vehicle/tuning";
import { rideHeight, type VehiclePose } from "../vehicle/vehicle";
import type { Road } from "./driver";
import type { RaceCar } from "./race";

/** A place on the road to put a car at. `heading` is as `Vehicle.place` takes it. */
export interface Spot {
  position: Vec3;
  heading: number;
}

/** Where cars are put on the road: on the grid, and back on the line after leaving it. */
export interface Placing {
  /** Stations each car of a grid of this many starts behind the line, the first one first. */
  grid(cars: number): number[];
  gridSpot(slot: number): Spot;
  /** A place on the racing line. The station may be counted back past the start line. */
  onLine(station: number): Spot;
  /** The same station, between 0 and the last. */
  wrap(station: number): number;
  /**
   * Where to put a car back: at the station where it left the road, or a little before if another
   * is there or about to be: behind the ones that are coming, if need be.
   */
  clearStation(index: number, cars: readonly RaceCar[], poses: readonly VehiclePose[]): number;
}

/** The gap from each car of the grid to the next one, and how far off the centre they stand, metres. */
const GRID_GAP = 8;
const GRID_OFFSET = 3.4;
const GRID_HEIGHT = rideHeight(DEFAULT_TUNING);
/**
 * A car put back on the road is dropped from a little higher: it is placed level, and in a banked
 * corner one side of it would start inside its springs.
 */
const DROP_HEIGHT = 0.8;
/** Room a car needs to be put back on the road, metres, and seconds before the next one gets there. */
const CLEAR_ROOM = 9;
const CLEAR_SECONDS = 1.5;
/** How far back to look for it, in stations at a time. */
const CLEAR_STEP = 5;
const CLEAR_TRIES = 24;

export function createPlacing(track: Track, road: Road): Placing {
  const count = track.stations.length;
  const wrap = (station: number): number => ((station % count) + count) % count;
  const behind = (slot: number): number => Math.round((GRID_START + slot * GRID_GAP) / track.spacing);

  /** A place at a station, `offset` metres left of the centre line and `height` above the road. */
  const spot = (station: number, offset: number, height: number): Spot => {
    const at = track.stations[wrap(station)];
    if (!at) throw new Error("A race needs a track with stations");
    return {
      position: {
        x: at.position.x + at.left.x * offset,
        y: at.position.y + at.left.y * offset + height,
        z: at.position.z + at.left.z * offset,
      },
      heading: Math.atan2(at.forward.x, at.forward.z),
    };
  };
  const onLine = (station: number): Spot => spot(station, road.line[wrap(station)]?.offset ?? 0, DROP_HEIGHT);

  return {
    wrap,
    onLine,
    grid: (cars) => Array.from({ length: cars }, (_, slot) => behind(slot)),
    gridSpot: (slot) => spot(-behind(slot), slot % 2 === 0 ? GRID_OFFSET : -GRID_OFFSET, GRID_HEIGHT),
    clearStation(index, cars, poses) {
      /** Seconds before another car gets to a station, 0 if one is already there. */
      const secondsAlone = (station: number): number => {
        const { position } = onLine(station);
        return poses.reduce((least, pose, other) => {
          if (other === index) return least;
          if (Math.hypot(pose.position.x - position.x, pose.position.z - position.z) < CLEAR_ROOM) return 0;
          const distance = wrap(station - (cars[other]?.station ?? 0)) * track.spacing;
          // More than half a lap behind is ahead.
          if (distance > (count * track.spacing) / 2 || pose.speed <= 0) return least;
          return Math.min(least, (distance - CLEAR_ROOM) / pose.speed);
        }, Infinity);
      };
      const from = cars[index]?.station ?? 0;
      let station = from;
      let best = secondsAlone(from);
      for (let attempt = 1; attempt < CLEAR_TRIES && best < CLEAR_SECONDS; attempt++) {
        const candidate = from - attempt * CLEAR_STEP;
        const seconds = secondsAlone(candidate);
        if (seconds <= best) continue;
        station = candidate;
        best = seconds;
      }
      return wrap(station);
    },
  };
}
