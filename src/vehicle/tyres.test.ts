import { describe, expect, it } from "vitest";
import { FIXED_STEP_SECONDS } from "../core/loop";
import { DEFAULT_TUNING } from "./tuning";
import { driveShare, gripShare, lateralTyreForce, tyreSlipAngle, type TyreConditions } from "./tyres";

const tyres = DEFAULT_TUNING.tyres;
const STEP = FIXED_STEP_SECONDS;

/** A tyre carrying a quarter of the car at 30 m/s, sliding sideways at `lateralSpeed`. */
const rolling = (lateralSpeed: number, overrides: Partial<TyreConditions> = {}): TyreConditions => ({
  forwardSpeed: 30,
  lateralSpeed,
  load: 3000,
  grip: 1.4,
  longForce: 0,
  carriedMass: 300,
  ...overrides,
});

/** Sideways speed that puts a tyre rolling at 30 m/s at `angles` times its peak slip angle. */
const slideAt = (angles: number): number => 30 * Math.tan(tyres.peakSlipAngle * angles);

describe("grip share", () => {
  it("builds with the slip angle up to the peak, in proportion at first", () => {
    expect(gripShare(0, tyres)).toBe(0);
    const small = gripShare(tyres.peakSlipAngle * 0.1, tyres);
    expect(gripShare(tyres.peakSlipAngle * 0.2, tyres) / small).toBeCloseTo(2, 1);
    expect(gripShare(tyres.peakSlipAngle, tyres)).toBeCloseTo(1, 6);

    let previous = 0;
    for (let angle = 0.01; angle <= 1; angle += 0.01) {
      const share = gripShare(tyres.peakSlipAngle * angle, tyres);
      expect(share).toBeGreaterThan(previous);
      previous = share;
    }
  });

  it("rounds off into the peak instead of meeting it at a corner", () => {
    // The last tenth of the angle adds far less grip than the first tenth did.
    const firstTenth = gripShare(tyres.peakSlipAngle * 0.1, tyres);
    const lastTenth = 1 - gripShare(tyres.peakSlipAngle * 0.9, tyres);
    expect(lastTenth).toBeLessThan(firstTenth * 0.2);
  });

  it("gives a little back past the peak and then holds", () => {
    const justPast = gripShare(tyres.peakSlipAngle * 1.2, tyres);
    expect(justPast).toBeLessThan(1);
    expect(justPast).toBeGreaterThan(tyres.slideGrip);
    expect(gripShare(tyres.peakSlipAngle * 10, tyres)).toBeCloseTo(tyres.slideGrip, 6);
    expect(gripShare(Math.PI / 2, tyres)).toBeCloseTo(tyres.slideGrip, 6);
  });

  it("is the same for a slide to either side", () => {
    expect(gripShare(-0.05, tyres)).toBe(gripShare(0.05, tyres));
  });
});

describe("drive share", () => {
  it("leaves the engine alone up to the tyre's peak: cornering hard is not sliding", () => {
    for (const angles of [0, 0.5, 1]) expect(driveShare(tyres.peakSlipAngle * angles, tyres)).toBe(1);
  });

  it("lets go of the drive past the peak, down to what a tyre fully sideways still gives", () => {
    const justPast = driveShare(tyres.peakSlipAngle * 1.5, tyres);
    expect(justPast).toBeLessThan(1);
    expect(justPast).toBeGreaterThan(tyres.minDriveWhileSliding);
    expect(driveShare(tyres.peakSlipAngle * 10, tyres)).toBeCloseTo(tyres.minDriveWhileSliding, 6);
    expect(driveShare(-tyres.peakSlipAngle * 10, tyres)).toBeCloseTo(tyres.minDriveWhileSliding, 6);
  });
});

describe("slip angle", () => {
  it("is positive sliding to the wheel's left, whichever way the wheel rolls", () => {
    expect(tyreSlipAngle(30, 3)).toBeGreaterThan(0);
    expect(tyreSlipAngle(30, -3)).toBeLessThan(0);
    expect(tyreSlipAngle(-30, 3)).toBeCloseTo(tyreSlipAngle(30, 3), 9);
  });

  it("stays small for a car that is barely moving", () => {
    // A parked car creeping sideways is not at ninety degrees of slip.
    expect(Math.abs(tyreSlipAngle(0, 0.05))).toBeLessThan(0.02);
  });
});

describe("lateral tyre force", () => {
  it("opposes the slide", () => {
    expect(lateralTyreForce(rolling(2), tyres, STEP)).toBeLessThan(0);
    expect(lateralTyreForce(rolling(-2), tyres, STEP)).toBeGreaterThan(0);
    expect(lateralTyreForce(rolling(0), tyres, STEP)).toBe(0);
  });

  it("peaks at grip times load", () => {
    expect(Math.abs(lateralTyreForce(rolling(slideAt(1)), tyres, STEP))).toBeCloseTo(1.4 * 3000, 0);
  });

  it("grows with the load on the tyre and gives nothing off the ground", () => {
    const light = Math.abs(lateralTyreForce(rolling(slideAt(1), { load: 1500 }), tyres, STEP));
    const heavy = Math.abs(lateralTyreForce(rolling(slideAt(1), { load: 4500 }), tyres, STEP));
    expect(heavy / light).toBeCloseTo(3, 6);
    expect(lateralTyreForce(rolling(slideAt(1), { load: 0 }), tyres, STEP)).toBe(0);
  });

  it("gives nothing, and never a NaN, with no grip at all", () => {
    for (const longForce of [0, 2000]) {
      expect(lateralTyreForce(rolling(slideAt(1), { grip: 0, longForce }), tyres, STEP)).toBe(0);
    }
  });

  it("has less to give across the car while braking or driving hard", () => {
    const free = Math.abs(lateralTyreForce(rolling(slideAt(1)), tyres, STEP));
    const halfUsed = Math.abs(lateralTyreForce(rolling(slideAt(1), { longForce: -0.6 * 1.4 * 3000 }), tyres, STEP));
    expect(halfUsed).toBeCloseTo(free * 0.8, 0);
    // Braking and driving cost the same.
    expect(Math.abs(lateralTyreForce(rolling(slideAt(1), { longForce: 0.6 * 1.4 * 3000 }), tyres, STEP))).toBeCloseTo(halfUsed, 6);
  });

  it("still steers a little with the brakes at the limit and beyond", () => {
    const free = Math.abs(lateralTyreForce(rolling(slideAt(1)), tyres, STEP));
    for (const longForce of [1.4 * 3000, 5 * 1.4 * 3000]) {
      const locked = Math.abs(lateralTyreForce(rolling(slideAt(1), { longForce }), tyres, STEP));
      expect(locked).toBeCloseTo(free * tyres.minGripUnderLoad, 0);
    }
  });

  it("never pushes harder than it takes to stop the slide within the step", () => {
    // A tyre creeping sideways at 1 mm/s: full grip would throw it back the other way.
    const conditions = rolling(0.001, { forwardSpeed: 0 });
    const force = lateralTyreForce(conditions, tyres, STEP);
    const speedAfter = conditions.lateralSpeed + (force / conditions.carriedMass) * STEP;
    expect(speedAfter).toBeCloseTo(0, 9);
    expect(speedAfter).toBeGreaterThanOrEqual(0);
  });
});
