import { describe, expect, it } from "vitest";
import { createFixedStepper } from "./loop";

describe("createFixedStepper", () => {
  it("runs one step per elapsed step interval and reports the leftover as alpha", () => {
    let steps = 0;
    const stepper = createFixedStepper(0.25, () => steps++);

    expect(stepper.advance(0.625)).toBeCloseTo(0.5);
    expect(steps).toBe(2);
  });

  it("carries the leftover time into the next frame", () => {
    let steps = 0;
    const stepper = createFixedStepper(0.25, () => steps++);

    stepper.advance(0.125);
    expect(steps).toBe(0);
    stepper.advance(0.125);
    expect(steps).toBe(1);
  });

  it("caps the catch-up after a long frame", () => {
    let steps = 0;
    const stepper = createFixedStepper(0.25, () => steps++, 4);

    stepper.advance(60);
    expect(steps).toBe(4);
  });

  it("ignores negative frame times", () => {
    let steps = 0;
    const stepper = createFixedStepper(0.25, () => steps++);

    expect(stepper.advance(-1)).toBe(0);
    expect(steps).toBe(0);
  });
});
