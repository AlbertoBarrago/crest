import * as THREE from "three";
import { expect, it } from "vitest";
import { createParticles } from "./particles";

const KIND = { life: 2, color: new THREE.Color(1, 1, 1), opacity: 1 };

/** Where a particle thrown up and sideways is after a second, at this frame rate. */
function afterOneSecond(framesPerSecond: number): number[] {
  const particles = createParticles(4, new THREE.PointsMaterial(), { drag: 1.2, gravity: 9.81 });
  particles.emit(KIND, new THREE.Vector3(0, 1, 0), new THREE.Vector3(5, 4, 0));
  for (let frame = 0; frame < framesPerSecond; frame++) particles.update(1 / framesPerSecond);
  const points = particles.object as THREE.Points<THREE.BufferGeometry>;
  return Array.from(points.geometry.getAttribute("position").array).slice(0, 3);
}

it("fly the same way at any frame rate", () => {
  const [slow, fast] = [afterOneSecond(10), afterOneSecond(120)];
  slow.forEach((value, axis) => expect(value).toBeCloseTo(fast[axis] ?? NaN, 3));
  expect(slow[1]).toBeLessThan(1);
});

it("are not drawn once they are all gone", () => {
  const particles = createParticles(4, new THREE.PointsMaterial(), { drag: 1, gravity: 0 });
  particles.emit(KIND, new THREE.Vector3(), new THREE.Vector3());
  particles.update(0.1);
  expect(particles.object.visible).toBe(true);
  particles.clear();
  particles.update(0.1);
  expect(particles.object.visible).toBe(false);
});
