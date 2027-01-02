import { describe, expect, it } from "vitest";
import { TRACKS } from "./catalogue";
import { paceOf } from "./pace";
import { buildRacingLine } from "./racingLine";
import { buildTrack } from "./track";

describe.each(TRACKS)("the pace of $name", ({ definition }) => {
  const track = buildTrack(definition);
  const line = buildRacingLine(track);
  const pace = paceOf(line);

  it("laps in a time a car could do", () => {
    expect(pace.lapSeconds).toBeGreaterThan(20);
    // A minute and a half, or longer where the lap is too long for that at 35 m/s.
    expect(pace.lapSeconds).toBeLessThan(Math.max(90, track.length / 35));
  });

  it("goes at the speeds of the line, without jumps, the start line included", () => {
    const step = 1 / 60;
    for (let seconds = -1; seconds < pace.lapSeconds + 1; seconds += step) {
      const [here, next] = [pace.at(seconds), pace.at(seconds + step)];
      const { x, y, z } = here.position;
      const speed = Math.hypot(next.position.x - x, next.position.y - y, next.position.z - z) / step;
      const expected = line[Math.floor(here.progress * line.length)]?.speed ?? NaN;
      expect(Math.abs(speed - expected)).toBeLessThan(2.5);
    }
  });

  it("starts at the line, heading up the first straight, and comes back to it", () => {
    const start = pace.at(0);
    expect(start.progress).toBe(0);
    expect(start.position).toEqual(line[0]?.position);
    expect(start.heading.z).toBeGreaterThan(0);
    expect(pace.at(pace.lapSeconds * 0.999).progress).toBeGreaterThan(0.99);
    expect(pace.at(pace.lapSeconds * 3 + 0.05).progress).toBeLessThan(0.01);
  });
});
