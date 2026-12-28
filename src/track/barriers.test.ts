import { beforeAll, describe, expect, it } from "vitest";
import { initPhysics } from "../physics/world";
import { LEAVE_TICK, crash, rolled, type Driver } from "./testCrash";

beforeAll(initPhysics);

/** Hundreds of crashes per test: seconds of work, and more on a busy machine. */
const TIMEOUT_MS = 30_000;

describe("a car that leaves the road at speed", { timeout: TIMEOUT_MS }, () => {
  it("is seldom rolled over by the barrier it runs into, with the throttle down or braking", () => {
    const flatOut: Driver = () => ({ throttle: 1 });
    const saving: Driver = (tick, into) => (tick < 20 ? { throttle: 1 } : { brake: 1, steer: -into });
    const impacts = (["guardrails", "walls", "tyres"] as const).flatMap((kind) => [
      ...crash(kind, [50], [15, 35, 70], { where: "road", driver: flatOut, ticks: 150 }),
      ...crash(kind, [50, 58], [15, 35, 70], { where: "road", driver: saving, ticks: 150 }),
    ]);
    expect(impacts.length).toBeGreaterThan(200);
    expect(impacts.filter(rolled).length).toBeLessThan(impacts.length * 0.04);
  });
});

describe.each(["guardrails", "walls", "tyres"] as const)("%s", { timeout: TIMEOUT_MS }, (kind) => {
  it("let no car through, at any speed and angle, and rarely roll one over", () => {
    const impacts = crash(kind, [10, 30, 50, 70], [15, 45, 90]);
    expect(impacts.length).toBeGreaterThan(20);
    expect(impacts.filter(({ past }) => past > 0)).toEqual([]);
    // A crash at 180 km/h may end on the roof, one at 110 may not.
    expect(impacts.filter(rolled).length).toBeLessThanOrEqual(impacts.length * 0.05);
    expect(crash(kind, [10, 20, 30], [15, 45, 90]).filter(rolled)).toEqual([]);
  });

  it("let a car that brushes them slide on", () => {
    // Shares and not "never": over thousands of impacts a few in a thousand still catch on a seam.
    const impacts = crash(kind, [30, 45], [5, 10]);
    expect(impacts.filter(({ speedKept }) => speedKept < 0.45).length).toBeLessThanOrEqual(impacts.length * 0.05);
    expect(impacts.filter(({ speedKept }) => speedKept < 0.7).length).toBeLessThanOrEqual(impacts.length * 0.2);
  });

  it("turn aside a car that runs along the bank into their beginning", () => {
    const impacts = crash(kind, [15, 30, 45], [0], { where: "beginning" });
    expect(impacts.filter(({ speedKept }) => speedKept < 0.3)).toEqual([]);
    expect(impacts.filter(rolled)).toEqual([]);
  });

  it("do not throw off a car that is driven into them, nor let it climb them", () => {
    const impacts = crash(kind, [10, 30, 50], [15, 45, 90], { driver: (_, into) => ({ throttle: 1, steer: into }), ticks: 240 });
    expect(impacts.filter(({ past }) => past > 0)).toEqual([]);
    // The engine and a drift give about 0.3 m/s per tick; the rest is the car coming off its springs.
    expect(impacts.filter(({ kick }) => kick > 1)).toEqual([]);
    expect(crash(kind, [12], [90], { driver: () => ({ throttle: 1 }), ticks: 240 }).filter(rolled)).toEqual([]);
  });

  it("let a car that ran straight into them reverse out", () => {
    // Stops first: reverse engages only when the pedal is pressed again at a standstill.
    const reverseAt = LEAVE_TICK + 60;
    const driver: Driver = (tick) => (tick < LEAVE_TICK ? { throttle: 1 } : { brake: tick < reverseAt - 5 || tick >= reverseAt ? 1 : 0 });
    const impacts = crash(kind, [12, 25], [75, 90], { driver, ticks: reverseAt + 300 });
    expect(impacts.filter(({ moved }) => moved < 3)).toEqual([]);
  });
});
