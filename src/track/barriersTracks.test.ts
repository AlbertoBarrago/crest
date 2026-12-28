import { beforeAll, describe, expect, it } from "vitest";
import { initPhysics } from "../physics/world";
import { DEFAULT_TRACK, TRACKS } from "./catalogue";
import { crash, rolled } from "./testCrash";

/** Hundreds of crashes per test: seconds of work, and more on a busy machine. */
const TIMEOUT_MS = 30_000;

beforeAll(initPhysics);

// `barriers.test.ts` puts those of the default track through much more. These stand in other
// places: outside right-handers, around hairpins, on slopes.
describe.each(TRACKS.filter(({ id }) => id !== DEFAULT_TRACK))("the barriers of $name", { timeout: TIMEOUT_MS }, ({ id }) => {
  it.each(["guardrails", "walls", "tyres"] as const)("%s let no car through and rarely roll one over", (kind) => {
    const impacts = crash(kind, [10, 30, 50, 70], [15, 45, 90], { track: id });
    expect(impacts.length).toBeGreaterThan(20);
    expect(impacts.filter(({ past }) => past > 0)).toEqual([]);
    expect(impacts.filter(rolled).length).toBeLessThanOrEqual(impacts.length * 0.05);
  });

  it.each(["guardrails", "walls", "tyres"] as const)("%s let a car that brushes them slide on", (kind) => {
    const impacts = crash(kind, [30, 45], [5, 10], { track: id });
    expect(impacts.filter(({ speedKept }) => speedKept < 0.45).length).toBeLessThanOrEqual(impacts.length * 0.05);
  });
});
