import { describe, expect, it } from "vitest";
import { createFramePacer } from "./framePacer";

/** Times of the pictures drawn in two seconds of a display at `hertz`, with its refreshes up to `jitter` ms off. */
function drawn(hertz: number, perSecond: number, jitter = 0): number[] {
  const pacer = createFramePacer();
  // The first refreshes only measure the display.
  for (let index = -20; index < 0; index++) pacer.isDue((index * 1000) / hertz, perSecond);
  return Array.from({ length: hertz * 2 }, (_, index) => (index * 1000) / hertz + jitter * Math.sin(index * 7)).filter((time) =>
    pacer.isDue(time, perSecond),
  );
}
const gaps = (times: number[]): number[] => times.slice(1).map((time, index) => time - times[index]!);

describe("the frame pacer", () => {
  it("draws every other refresh of a display twice as fast, evenly", () => {
    const times = drawn(120, 60, 0.5);
    expect(times).toHaveLength(120);
    expect(Math.max(...gaps(times))).toBeLessThan(18);
  });

  it("never skips on a display about as fast as the limit", () => {
    for (const hertz of [50, 59, 60, 61, 64, 75]) expect(drawn(hertz, 60, 0.5)).toHaveLength(hertz * 2);
    for (const hertz of [59, 60, 61]) expect(drawn(hertz, 60, 1.5)).toHaveLength(hertz * 2);
  });

  it("keeps the rate when it does not divide the display's", () => {
    for (const hertz of [100, 144, 165, 240]) {
      const times = drawn(hertz, 60);
      expect(Math.abs(times.length - 120)).toBeLessThanOrEqual(2);
      expect(Math.max(...gaps(times))).toBeLessThan(1000 / 60 + 1000 / hertz);
    }
  });

  it("draws everything without a limit", () => {
    expect(drawn(144, Infinity)).toHaveLength(288);
  });

  it("does not rush to make up for a pause", () => {
    const pacer = createFramePacer();
    pacer.isDue(0, 60);
    expect(pacer.isDue(5000, 60)).toBe(true);
    expect(pacer.isDue(5008, 60)).toBe(false);
    expect(pacer.isDue(5017, 60)).toBe(true);
  });

  it("follows a change of rate at once", () => {
    const pacer = createFramePacer();
    pacer.isDue(0, 30);
    expect(pacer.isDue(17, 30)).toBe(false);
    expect(pacer.isDue(17, 60)).toBe(true);
  });
});
