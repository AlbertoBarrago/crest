import * as THREE from "three";
import type { Vec3 } from "../physics/math";
import type { Ground } from "../track/ground";
import type { Track } from "../track/track";
import { drawDistance } from "./drawDistance";

/** Where the camera is, and what it looks at. */
export interface FlightPoint {
  position: Vec3;
  lookAt: Vec3;
}

export interface ShowcaseCamera {
  readonly camera: THREE.PerspectiveCamera;
  /** Moves to where the flight is after `seconds`. Returns the point in the middle of the picture. */
  update(seconds: number): THREE.Vector3;
}

/** m/s. Slow enough to be a background: a lap takes about two minutes. */
const SPEED = 13;
/** The flight begins behind the grid, so that the first picture has the cars and the start gantry in it, metres. */
const RUN_UP = 34;
/** Over the road, metres, going up and down between the two. Always above the gantry and the boards. */
const MIN_HEIGHT = 10;
const MAX_HEIGHT = 16;
const LOOK_AHEAD = 42;
/** How far to each side of the road it drifts, metres. The trees stand further out. */
const SWAY = 5;
/** Drifts from side to side, and climbs, in a lap. Whole numbers, or the lap would not close. */
const SWAYS = 4;
const CLIMBS = 3;
/** The road is averaged over this many stations each way: a corner turns the camera gently, and a jump does not shake it. */
const SMOOTHING = 14;
const FOV = 50;
/** Leaves are cut when it flies close to a tree. */
const NEAR = 1;

/** A slow flight over a lap of the track. It depends only on the time: there is nothing to reset. */
export function flightOver(track: Track, seconds: number): FlightPoint {
  const count = track.stations.length;
  const smoothed = (station: number): Vec3 => {
    const sum = { x: 0, y: 0, z: 0 };
    for (let step = -SMOOTHING; step <= SMOOTHING; step++) {
      const position = track.stations[(((station + step) % count) + count) % count]?.position ?? sum;
      sum.x += position.x;
      sum.y += position.y;
      sum.z += position.z;
    }
    const samples = 2 * SMOOTHING + 1;
    return { x: sum.x / samples, y: sum.y / samples, z: sum.z / samples };
  };
  const roadAt = (metres: number): Vec3 => {
    const station = Math.floor(metres / track.spacing);
    const share = metres / track.spacing - station;
    const [from, to] = [smoothed(station), smoothed(station + 1)];
    return { x: from.x + (to.x - from.x) * share, y: from.y + (to.y - from.y) * share, z: from.z + (to.z - from.z) * share };
  };

  const flown = seconds * SPEED;
  const under = roadAt(flown - RUN_UP);
  const lookAt = roadAt(flown - RUN_UP + LOOK_AHEAD);
  const lap = (2 * Math.PI * flown) / track.length;
  const side = Math.sin(lap * SWAYS) * SWAY;
  const [x, z] = [lookAt.x - under.x, lookAt.z - under.z];
  const ahead = Math.hypot(x, z);
  const height = MIN_HEIGHT + ((MAX_HEIGHT - MIN_HEIGHT) * (1 - Math.cos(lap * CLIMBS))) / 2;
  return { position: { x: under.x + (z / ahead) * side, y: under.y + height, z: under.z - (x / ahead) * side }, lookAt };
}

/** Films the track behind the mode menu. Null without a track. */
export function createShowcaseCamera(track: Track | null, aspect: number, land?: Ground): ShowcaseCamera | null {
  if (!track) return null;
  const camera = new THREE.PerspectiveCamera(FOV, aspect, NEAR, drawDistance(land));
  const target = new THREE.Vector3();
  return {
    camera,
    update(seconds) {
      const { position, lookAt } = flightOver(track, seconds);
      camera.position.set(position.x, position.y, position.z);
      camera.lookAt(target.set(lookAt.x, lookAt.y, lookAt.z));
      return target;
    },
  };
}
