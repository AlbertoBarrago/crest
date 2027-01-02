import { beforeAll, describe, expect, it } from "vitest";
import { initPhysics } from "../physics/world";
import { CARS, CAR_IDS } from "../vehicle/cars";
import { TRACK_IDS } from "./catalogue";
import { LEAVE_TICK, crash, rolled, type Driver } from "./testCrash";

/** Hundreds of crashes per test: seconds of work, and more on a busy machine. */
const TIMEOUT_MS = 60_000;
const KINDS = ["guardrails", "walls", "tyres"] as const;
/** Each has its barriers in other places. One more track would only be more of the same. */
const PLACES = TRACK_IDS.slice(0, 3);

beforeAll(initPhysics);

// What `barriers.test.ts` asks of the supercar, asked of the others: they are wider, longer and of another weight.
describe.each(CAR_IDS.filter((car) => car !== "emberline"))("the %s against the barriers", { timeout: TIMEOUT_MS }, (car) => {
  const fastest = Math.round(CARS[car].tuning.engine.topSpeed * CARS[car].tuning.boost.topSpeedFactor);

  describe.each(PLACES)("of %s", (track) => {
    it.each(KINDS)("never gets through the %s, as fast as it goes, and rarely rolls over", (kind) => {
      const impacts = crash(kind, [10, 30, 50, 70, fastest], [15, 45, 90], { track, car });
      expect(impacts.length).toBeGreaterThan(20);
      expect(impacts.filter(({ past }) => past > 0)).toEqual([]);
      expect(impacts.filter(rolled).length).toBeLessThanOrEqual(impacts.length * 0.05);
      // A crash at top speed may end on the roof, one at 110 km/h may not.
      expect(impacts.filter((impact) => rolled(impact) && / [13]0 m/.test(impact.name))).toEqual([]);
    });

    it.each(KINDS)("slides on along the %s when it brushes them", (kind) => {
      const impacts = crash(kind, [30, 45], [5, 10], { track, car });
      expect(impacts.filter(({ speedKept }) => speedKept < 0.45).length).toBeLessThanOrEqual(impacts.length * 0.05);
    });
  });

  it("does not climb them with the throttle down, and reverses out", () => {
    const reverseAt = LEAVE_TICK + 60;
    const leaving: Driver = (tick) => (tick < LEAVE_TICK ? { throttle: 1 } : { brake: tick < reverseAt - 5 || tick >= reverseAt ? 1 : 0 });
    for (const kind of KINDS) {
      const pushed = crash(kind, [10, 30, 50], [15, 45, 90], { car, driver: (_, into) => ({ throttle: 1, steer: into }), ticks: 240 });
      expect(pushed.filter(({ past }) => past > 0), kind).toEqual([]);
      // One at most: driven into a barrier at every speed and angle, one in some hundreds of any car,
      // the supercar included, gets a jolt.
      expect(pushed.filter(({ kick }) => kick > 1).length, kind).toBeLessThanOrEqual(1);
      const left = crash(kind, [12, 25], [75, 90], { car, driver: leaving, ticks: reverseAt + 300 });
      expect(left.filter((impact) => impact.moved < 3 || rolled(impact)), kind).toEqual([]);
    }
  });

  it("is seldom rolled over by the barrier it runs into from the road at speed", () => {
    const flatOut: Driver = () => ({ throttle: 1 });
    const saving: Driver = (tick, into) => (tick < 20 ? { throttle: 1 } : { brake: 1, steer: -into });
    const impacts = KINDS.flatMap((kind) => [
      ...crash(kind, [50], [15, 35, 70], { where: "road", driver: flatOut, ticks: 150, car }),
      ...crash(kind, [50, 58], [15, 35, 70], { where: "road", driver: saving, ticks: 150, car }),
    ]);
    expect(impacts.filter(rolled).length).toBeLessThan(impacts.length * 0.04);
  });
});
