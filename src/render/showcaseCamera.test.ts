import { describe, expect, it } from "vitest";
import type { Vec3 } from "../physics/math";
import { TRACKS } from "../track/catalogue";
import { nearestStation } from "../track/nearest";
import { buildTrack } from "../track/track";
import { flightOver } from "./showcaseCamera";

const apart = (a: Vec3, b: Vec3): number => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

describe.each(TRACKS)("the flight over $name", ({ definition }) => {
  const track = buildTrack(definition);
  const LAP_SECONDS = 180;

  it("moves smoothly, over the start line too", () => {
    const step = 1 / 20;
    for (let seconds = 0; seconds < LAP_SECONDS; seconds += step) {
      const [here, next] = [flightOver(track, seconds), flightOver(track, seconds + step)];
      expect(apart(here.position, next.position) / step).toBeLessThan(22);
      expect(apart(here.lookAt, next.lookAt) / step).toBeLessThan(22);
    }
  });

  it("stays over the road, higher than the start gantry, looking down at the road ahead", () => {
    for (let seconds = 0; seconds < LAP_SECONDS; seconds += 0.5) {
      const { position, lookAt } = flightOver(track, seconds);
      const { index } = nearestStation(track, { ...position, y: 0 }, 0, 0, track.stations.length);
      const road = track.stations[index]?.position ?? { x: NaN, y: NaN, z: NaN };
      expect(Math.hypot(position.x - road.x, position.z - road.z)).toBeLessThan(track.width / 2 + 6);
      expect(position.y - road.y).toBeGreaterThan(8);
      expect(position.y).toBeGreaterThan(lookAt.y + 3);
      expect(Math.hypot(position.x - lookAt.x, position.z - lookAt.z)).toBeGreaterThan(20);
    }
  });

  it("begins behind the grid, with the start line ahead", () => {
    const { position } = flightOver(track, 0);
    expect(position.z).toBeLessThan(-20);
    expect(position.z).toBeGreaterThan(-45);
  });
});
