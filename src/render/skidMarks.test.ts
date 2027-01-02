import * as THREE from "three";
import { expect, it } from "vitest";
import { createRubberMaterial, createSkidMarks } from "./skidMarks";

const SEGMENT_VALUES = 18;

function createMarks() {
  const marks = createSkidMarks(1, 10, createRubberMaterial());
  const mesh = marks.object as THREE.Mesh<THREE.BufferGeometry>;
  const positions = mesh.geometry.getAttribute("position") as THREE.BufferAttribute;
  return { marks, positions };
}

it("sends only the new rubber to the graphics card", () => {
  const { marks, positions } = createMarks();
  marks.lay(0, new THREE.Vector3(0, 0, 0));
  marks.lay(0, new THREE.Vector3(0, 0, 1));
  expect(positions.updateRanges).toEqual([{ start: 0, count: SEGMENT_VALUES }]);
});

it("sends everything after a clear, even with new rubber laid before the next picture", () => {
  const { marks, positions } = createMarks();
  marks.clear();
  marks.lay(0, new THREE.Vector3(0, 0, 0));
  marks.lay(0, new THREE.Vector3(0, 0, 1));
  expect(positions.updateRanges).toContainEqual({ start: 0, count: positions.array.length });
});

it("leaves nothing between two marks when the tyre is lifted", () => {
  const { marks, positions } = createMarks();
  marks.lay(0, new THREE.Vector3(0, 0, 0));
  marks.lift(0);
  marks.lay(0, new THREE.Vector3(0, 0, 50));
  expect(Array.from(positions.array).every((value) => value === 0)).toBe(true);
});
