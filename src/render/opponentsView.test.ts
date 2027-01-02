import * as THREE from "three";
import { expect, it, vi } from "vitest";
import { drivingPose } from "../net/testPose";
import { DEFAULT_TUNING } from "../vehicle/tuning";
import type { CarParts } from "./carBody";
import { createOpponentsView } from "./opponentsView";

const createParts = (): CarParts => ({
  group: new THREE.Group(),
  body: new THREE.Group(),
  wheels: [],
  brakeLight: new THREE.MeshStandardMaterial(),
  paint: new THREE.MeshPhysicalMaterial(),
});

it("takes the effects of a car that leaves away with it, once, and gives them back clean", () => {
  const effects = { object: new THREE.Group(), update: vi.fn(), clear: vi.fn() };
  const view = createOpponentsView(DEFAULT_TUNING, createParts, () => effects);
  const pose = drivingPose();
  const opponent = { color: 0xff0000, previous: pose, current: pose };

  view.update([opponent], 0, 0.016);
  expect(effects.object.visible).toBe(true);
  expect(effects.update).toHaveBeenCalledTimes(1);

  view.update([], 0, 0.016);
  view.update([], 0, 0.016);
  expect(effects.object.visible).toBe(false);
  expect(effects.clear).toHaveBeenCalledTimes(1);

  view.update([opponent], 0, 0.016);
  expect(effects.object.visible).toBe(true);
});
