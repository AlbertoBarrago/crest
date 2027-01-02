import { describe, expect, it } from "vitest";
import { FIXED_STEP_SECONDS } from "../core/loop";
import { createTrackLevel } from "../level/level";
import { drivingPose } from "../net/testPose";
import type { VehiclePose } from "../vehicle/vehicle";
import { createDriver, surveyRoad } from "./driver";
import { createPlacing } from "./placing";

describe("a driver", () => {
  const { track, car } = createTrackLevel("thornknot");
  if (!track) throw new Error("The level has no track");
  const road = surveyRoad(track, car);
  const placing = createPlacing(track, road);
  /** A car on the racing line, `metres` into the lap, going along it. */
  const carAt = (metres: number): VehiclePose => {
    const { position, heading } = placing.onLine(Math.round(metres / track.spacing));
    return drivingPose({ position, rotation: { x: 0, y: Math.sin(heading / 2), z: 0, w: Math.cos(heading / 2) }, speed: 20, airborne: false });
  };
  /** Where the driver steers after a second beside the others, all of them standing still. */
  const steerAfterASecond = (pose: VehiclePose, others: VehiclePose[]): number => {
    const driver = createDriver(road, { pace: 1, bias: 0 });
    let steer = 0;
    for (let tick = 0; tick < 60; tick++) steer = driver.drive(pose, others, FIXED_STEP_SECONDS).steer;
    return steer;
  };

  it("minds the cars on its own stretch and not those across a hairpin", () => {
    let across = 0;
    for (let metres = 200; metres < 600; metres += 10) {
      const pose = carAt(metres);
      const alone = steerAfterASecond(pose, []);
      for (let there = metres + 60; there < 700; there += 10) {
        const other = carAt(there);
        if (Math.hypot(other.position.x - pose.position.x, other.position.z - pose.position.z) > 90) continue;
        // Far along the road, near as the crow flies.
        if (there - metres < 100) continue;
        across++;
        expect(steerAfterASecond(pose, [other]), `at ${metres} m, the other at ${there} m`).toBe(alone);
      }
    }
    expect(across).toBeGreaterThan(20);
    const pose = carAt(400);
    expect(steerAfterASecond(pose, [carAt(412)])).not.toBe(steerAfterASecond(pose, []));
  });
});
