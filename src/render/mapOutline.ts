import { rotateVector, type Quat, type Vec3 } from "../physics/math";
import type { Track } from "../track/track";

/** Share of the track's size left free around it: room for the markers at its edges. */
const MARGIN = 0.06;

/** The track seen from above, in metres, for an SVG: its `viewBox` and the path of its centre line. */
export interface MapOutline {
  viewBox: { x: number; y: number; width: number; height: number };
  path: string;
  /** The start line, across the road and well past its edges. */
  startLine: { from: MapPoint; to: MapPoint };
}

export interface MapPoint {
  x: number;
  y: number;
}

/**
 * Where a place in the world is on the map. The map is seen from above with +Z up: +X, the left of
 * a car heading that way, is on the left. SVG counts Y downwards, so both axes turn round.
 */
export const toMap = ({ x, z }: Vec3): MapPoint => ({ x: -x, y: -z });

/** Which way a direction in the world points on the map, degrees clockwise from up, as SVG's `rotate` takes it. */
export const mapBearing = ({ x, z }: Vec3): number => (Math.atan2(-x, z) * 180) / Math.PI;

/** Which way a car points on the map. */
export const mapHeading = (rotation: Quat): number => mapBearing(rotateVector(rotation, { x: 0, y: 0, z: 1 }));

export function buildMapOutline(track: Track): MapOutline {
  const points = track.stations.map(({ position }) => toMap(position));
  const start = track.stations[0];
  if (!start) throw new Error("A track needs stations to have a map");
  const [xs, ys] = [points.map(({ x }) => x), points.map(({ y }) => y)];
  const [left, right, top, bottom] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const margin = Math.max(right - left, bottom - top) * MARGIN;

  const across = (reach: number): MapPoint =>
    toMap({ x: start.position.x + start.left.x * reach, y: 0, z: start.position.z + start.left.z * reach });
  return {
    viewBox: { x: left - margin, y: top - margin, width: right - left + margin * 2, height: bottom - top + margin * 2 },
    path: `M${points.map(({ x, y }) => `${x.toFixed(1)} ${y.toFixed(1)}`).join("L")}Z`,
    startLine: { from: across(margin * 0.45), to: across(-margin * 0.45) },
  };
}
