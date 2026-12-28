import { describe, expect, it } from "vitest";
import { renderMenuMusic } from "./menuSynth";
import { BARS, LOOP_SECONDS, SECTIONS, STEPS_PER_BAR, layOut, parseLine } from "./menuTrack";

/** Low, to be quick: what is checked here does not need the high notes. */
const RATE = 11025;
const { left, right } = renderMenuMusic(RATE);

const loudness = (from: number, to: number): number => {
  const samples = left.subarray(Math.floor(from * left.length), Math.floor(to * left.length));
  return Math.sqrt(samples.reduce((sum, sample) => sum + sample * sample, 0) / samples.length);
};

describe("the music of the menus", () => {
  it("has a value for each step of every bar", () => {
    const bars = layOut();
    expect(bars).toHaveLength(BARS);
    for (const { drums, bass, lead, stabs } of bars) {
      for (const line of [...Object.values(drums), bass, lead, stabs]) expect(line).toHaveLength(STEPS_PER_BAR);
    }
  });

  it("reads accents and slides", () => {
    expect(parseLine("0! . -2~")).toEqual([
      { pitch: 0, accent: true, slide: false },
      null,
      { pitch: -2, accent: false, slide: true },
    ]);
  });

  it("is as long as its bars, and loud without clipping", () => {
    expect(left.length).toBe(Math.round(LOOP_SECONDS * RATE));
    expect(right.length).toBe(left.length);
    let peak = 0;
    for (const channel of [left, right]) for (const sample of channel) peak = Number.isFinite(sample) ? Math.max(peak, Math.abs(sample)) : Infinity;
    expect(peak).toBeGreaterThan(0.9);
    expect(peak).toBeLessThan(1);
  });

  it("holds back before a drop", () => {
    let bar = 0;
    const levels = SECTIONS.map(({ bars, riser }) => {
      const level = loudness(bar / BARS, (bar + bars / 2) / BARS);
      bar += bars;
      return { level, riser };
    });
    const quietest = Math.min(...levels.filter(({ riser }) => riser === 0).map(({ level }) => level));
    for (const { level, riser } of levels) if (riser > 0) expect(level).toBeLessThan(quietest * 0.85);
  });

  it("is the same every time", () => {
    expect(renderMenuMusic(RATE).left).toEqual(left);
  });
});
