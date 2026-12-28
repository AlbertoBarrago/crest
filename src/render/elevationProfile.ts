import type { Track } from "../track/track";

/** The heights of a lap from line to line, for an SVG that is stretched to fit. */
export interface ElevationProfile {
  /** Lap length across, metres, and the same height for every track, so that their hills compare. */
  viewBox: { width: number; height: number };
  /** The top of the road, open at both ends. */
  ridge: string;
  /** The same, closed along the bottom. */
  area: string;
  /** From the lowest point of the lap to the highest, metres. */
  climb: number;
}

/** Metres shown above the lowest point of a lap. */
const HEIGHT = 15;
/** Room under the lowest point, metres: the area must not vanish there. */
const FLOOR = 1.5;

export function buildElevationProfile(track: Track): ElevationProfile {
  const heights = track.stations.map(({ position }) => position.y);
  const lowest = Math.min(...heights);
  // The lap closes on its first station.
  const points = [...heights, heights[0] ?? 0].map(
    (height, index) => `${(index * track.spacing).toFixed(1)} ${(HEIGHT - (height - lowest)).toFixed(2)}`,
  );
  const ridge = `M${points.join("L")}`;
  const bottom = HEIGHT + FLOOR;
  return {
    viewBox: { width: track.length, height: bottom },
    ridge,
    area: `${ridge}L${track.length.toFixed(1)} ${bottom}L0 ${bottom}Z`,
    climb: Math.max(...heights) - lowest,
  };
}
