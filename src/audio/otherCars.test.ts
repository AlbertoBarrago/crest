import { describe, expect, it } from "vitest";
import { FIXED_STEP_SECONDS } from "../core/loop";
import type { Vec3 } from "../physics/math";
import { drivingPose } from "../net/testPose";
import { OTHER_VOICES, createOtherCars, hearCar, type AudibleCar, type Ear } from "./otherCars";

/** A car at a point, moving at `speed` m/s along +Z. */
const car = (id: number, x: number, z: number, speed = 0): AudibleCar => ({
  id,
  previous: drivingPose({ position: { x, y: 0, z: z - speed * FIXED_STEP_SECONDS } }),
  current: drivingPose({ position: { x, y: 0, z } }),
});
/** Looking along +Z: the right is -X. */
const RIGHT: Vec3 = { x: -1, y: 0, z: 0 };
const ear = (speed = 0): Ear => ({ ...car(-1, 0, 0, speed), right: RIGHT });
const FRAME = 1 / 60;

describe("a car heard from another", () => {
  it("is louder and brighter the nearer it is, never as loud as the player's own, and silent far away", () => {
    const heard = [3, 12, 40, 100].map((z) => hearCar(ear(), car(1, 0, z)));
    expect(heard[0]!.level).toBeLessThan(0.6);
    for (const [index, { level, brightness }] of heard.slice(1).entries()) {
      expect(level).toBeLessThan(heard[index]!.level);
      expect(brightness).toBeLessThan(heard[index]!.brightness);
    }
    expect(hearCar(ear(), car(1, 0, 150)).level).toBe(0);
  });

  it("comes from its side of the picture", () => {
    expect(hearCar(ear(), car(1, -6, 0)).pan).toBeGreaterThan(0.5);
    expect(hearCar(ear(), car(1, 6, 0)).pan).toBeLessThan(-0.5);
    expect(hearCar(ear(), car(1, 0, 20)).pan).toBeCloseTo(0);
    expect(Math.abs(hearCar(ear(), car(1, -0.2, 0)).pan)).toBeLessThan(0.1);
  });

  it("is higher coming than going, and unchanged when both go together", () => {
    expect(hearCar(ear(), car(1, 0, -30, 40)).pitch).toBeGreaterThan(1.1);
    expect(hearCar(ear(), car(1, 0, 30, 40)).pitch).toBeLessThan(0.92);
    expect(hearCar(ear(40), car(1, 0, 30, 40)).pitch).toBeCloseTo(1);
  });

  it("does not shriek when it is put somewhere else", () => {
    expect(hearCar(ear(), car(1, 0, 30, 5000)).pitch).toBeCloseTo(1);
    expect(Number.isFinite(hearCar(ear(), car(1, 0, 0)).pan)).toBe(true);
  });
});

describe("the voices", () => {
  const ids = (cars: ReturnType<ReturnType<typeof createOtherCars>["update"]>): (number | null)[] => cars.map((heard) => heard?.id ?? null);

  it("go to the nearest cars", () => {
    const heard = createOtherCars().update(ear(), [car(1, 0, 50), car(2, 0, 10), car(3, 0, 20), car(4, 0, 300)], FRAME);
    expect(heard).toHaveLength(OTHER_VOICES);
    expect(ids(heard).sort()).toEqual([2, 3]);
  });

  it("stay on a car while another is only a little nearer", () => {
    const others = createOtherCars();
    others.update(ear(), [car(1, 0, 10), car(2, 0, 20), car(3, 0, 21)], FRAME);
    expect(ids(others.update(ear(), [car(1, 0, 10), car(2, 0, 20), car(3, 0, 18)], FRAME))).toEqual([1, 2]);
  });

  it("are silent for a moment between two cars", () => {
    const others = createOtherCars();
    others.update(ear(), [car(1, 0, 10), car(2, 0, 20)], FRAME);
    const now = [car(1, 0, 10), car(2, 0, 60), car(3, 0, 15)];
    expect(ids(others.update(ear(), now, FRAME))).toEqual([1, null]);
    for (let frame = 0; frame < 6; frame++) expect(ids(others.update(ear(), now, FRAME))).toEqual([1, null]);
    for (let frame = 0; frame < 12; frame++) others.update(ear(), now, FRAME);
    expect(ids(others.update(ear(), now, FRAME))).toEqual([1, 3]);
  });

  it("fall silent when a car is gone, and keep each car's own note", () => {
    const others = createOtherCars();
    const [first, second] = others.update(ear(), [car(1, 0, 10), car(2, 0, 10)], FRAME);
    expect(first!.pitch).not.toBeCloseTo(second!.pitch, 2);
    expect(ids(others.update(ear(), [], FRAME))).toEqual([null, null]);
  });
});
