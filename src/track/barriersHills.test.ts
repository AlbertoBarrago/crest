import RAPIER from "@dimforge/rapier3d-compat";
import { beforeAll, describe, expect, it } from "vitest";
import { createLevel } from "../level/level";
import { createWorld, initPhysics } from "../physics/world";
import { HILLY_TRACKS } from "./testHills";
import { crash, rolled, type Driver } from "./testCrash";
import { RAIL_END } from "./trackside";

/** Hundreds of crashes per test: seconds of work, and more on a busy machine. */
const TIMEOUT_MS = 30_000;
const KINDS = ["guardrails", "walls", "tyres"] as const;

beforeAll(initPhysics);

describe.each(HILLY_TRACKS)("the barriers of $name, up and down its hills", { timeout: TIMEOUT_MS }, ({ name, definition }) => {
  it("leave no gap under them or over them, on a grade, in a dip or over a crest", () => {
    const level = createLevel(name, definition);
    const world = createWorld(level);
    // Rays only find colliders that a step has indexed.
    world.step();
    const { guardrails, walls } = level.trackside;
    const gaps: string[] = [];
    for (const { points } of [...guardrails.map(({ points: all }) => ({ points: all.slice(RAIL_END + 1, -RAIL_END - 1) })), ...walls]) {
      expect(points.length).toBeGreaterThan(0);
      for (const { x, y, z, toRoad } of points) {
        for (const up of [0.3, 1.5, 6]) {
          // From just in front of it, straight into it.
          const ray = new RAPIER.Ray({ x: x + toRoad.x * 0.6, y: y + up, z: z + toRoad.z * 0.6 }, { x: -toRoad.x, y: 0, z: -toRoad.z });
          if (!world.castRay(ray, 1.2, true)) gaps.push(`${x.toFixed()}, ${z.toFixed()}, ${up} m up`);
        }
      }
    }
    expect(gaps).toEqual([]);
  });

  it.each(KINDS)("%s let no car through and rarely roll one over", (kind) => {
    const impacts = crash(kind, [10, 30, 50, 70], [15, 45, 90], { track: definition });
    expect(impacts.length).toBeGreaterThan(20);
    expect(impacts.filter(({ past }) => past > 0)).toEqual([]);
    expect(impacts.filter(rolled).length).toBeLessThanOrEqual(impacts.length * 0.05);
    expect(crash(kind, [10, 20, 30], [15, 45, 90], { track: definition }).filter(rolled)).toEqual([]);
  });

  it.each(KINDS)("%s do not throw a car into the air", (kind) => {
    const into: Driver = (_, steer) => ({ throttle: 1, steer });
    const impacts = [
      ...crash(kind, [30, 50], [15, 45, 90], { track: definition }),
      ...crash(kind, [30, 50], [15, 45], { track: definition, driver: into, ticks: 240 }),
    ];
    expect(impacts.filter(({ kick }) => kick > 1).length).toBeLessThanOrEqual(impacts.length * 0.02);
    // On flat ground one crash in twenty gets a car higher than this.
    expect(impacts.filter(({ height }) => height > 3.5).length).toBeLessThanOrEqual(impacts.length * 0.05);
  });

  it.each(KINDS)("%s let a car that brushes them slide on", (kind) => {
    const impacts = crash(kind, [30, 45], [5, 10], { track: definition });
    expect(impacts.filter(({ speedKept }) => speedKept < 0.45).length).toBeLessThanOrEqual(impacts.length * 0.05);
  });
});
