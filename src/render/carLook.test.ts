import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { CARS, CAR_IDS } from "../vehicle/cars";
import { CAR_LOOKS } from "./carLook";
import { createCarView } from "./carView";
import { raceNumber, stance } from "./shapedCar";
import { numberPicture } from "./raceNumbers";
import { roomColor } from "../race/onlineSession";
import { drivingPose } from "../net/testPose";

/** What the graphics card is asked to draw for six cars on the track, twice each because of the shadows, has to stay small. */
const MOST_TRIANGLES = 20_000;
const MOST_MESHES = 24;

// The supercar is a file to download: there is nothing to look at here.
describe.each(CAR_IDS.filter((id) => id !== "emberline"))("the look of the %s", (id) => {
  const { tuning } = CARS[id];
  const { road, axle } = stance(tuning);
  const meshesOf = (object: THREE.Object3D): THREE.Mesh[] => {
    const meshes: THREE.Mesh[] = [];
    object.traverse((part) => void (part instanceof THREE.Mesh && meshes.push(part)));
    return meshes;
  };
  /** A car as it is drawn at a standstill, with the middle of its chassis at the origin. */
  const standing = async () => {
    const create = await CAR_LOOKS[id](tuning);
    const parts = create(0x1f5fbf);
    const view = createCarView(tuning, parts);
    const wheel = { suspensionLength: tuning.wheels.mountHeight - axle, steering: 0, spin: 0, inContact: true };
    const pose = drivingPose({ position: { x: 0, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0, w: 1 }, wheels: [wheel, wheel, wheel, wheel], longAccel: 0, latAccel: 0 });
    view.update(pose, pose, 1);
    parts.group.updateMatrixWorld(true);
    return { create, parts };
  };

  it("stands on the road on its wheels, with its bodywork clear of it and around the simulated car", async () => {
    const { parts } = await standing();
    for (const { mount } of parts.wheels) expect(new THREE.Box3().setFromObject(mount).min.y).toBeCloseTo(road, 2);
    const body = new THREE.Box3().setFromObject(parts.body);
    expect(body.min.y).toBeGreaterThan(road + 0.05);
    expect(body.max.y - road).toBeLessThan(1.5);
    const { halfWidth, halfLength } = tuning.chassis;
    for (const [drawn, simulated] of [[body.max.x, halfWidth], [-body.min.x, halfWidth], [body.max.z, halfLength], [-body.min.z, halfLength]]) {
      expect(Math.abs(drawn! - simulated!)).toBeLessThan(0.25);
    }
  });

  it("is light enough to be on the track six times, and made of numbers", async () => {
    const meshes = meshesOf((await standing()).parts.group);
    expect(meshes.length).toBeLessThanOrEqual(MOST_MESHES);
    expect(meshes.reduce((sum, { geometry }) => sum + geometry.getAttribute("position").count / 3, 0)).toBeLessThan(MOST_TRIANGLES);
    for (const { geometry } of meshes) {
      for (const name of ["position", "normal"]) expect(Array.from(geometry.getAttribute(name).array).every(Number.isFinite)).toBe(true);
    }
  });

  it("shares its geometry between cars, but not the paint nor the brake lights", async () => {
    const { create, parts } = await standing();
    const other = create(0xe0a100);
    expect(meshesOf(other.group).map(({ geometry }) => geometry.uuid)).toEqual(meshesOf(parts.group).map(({ geometry }) => geometry.uuid));
    expect(other.paint).not.toBe(parts.paint);
    expect(other.brakeLight).not.toBe(parts.brakeLight);
    expect(other.paint.color.getHex()).toBe(0xe0a100);
    for (const own of [parts.paint, parts.brakeLight]) expect(meshesOf(parts.group).some(({ material }) => material === own)).toBe(true);
  });

  it("wears its number on both sides and on the nose, the right way round for who looks at it", async () => {
    const { parts } = await standing();
    const worn = meshesOf(parts.body).find(({ geometry, material }) => geometry.hasAttribute("uv") && (material as THREE.MeshPhysicalMaterial).polygonOffset);
    const [position, uv, normal] = ["position", "uv", "normal"].map((name) => worn!.geometry.getAttribute(name));
    const seen = new Set<string>();
    for (let corner = 0; corner < position!.count; corner += 3) {
      const at = (attribute: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, index: number) => new THREE.Vector3().fromBufferAttribute(attribute, index);
      const [a, b, c] = [0, 1, 2].map((index) => at(position!, corner + index));
      const turn = (b!.clone().sub(a!)).cross(c!.clone().sub(a!));
      const [s, t, r] = [0, 1, 2].map((index) => new THREE.Vector2(uv!.getX(corner + index), uv!.getY(corner + index)));
      const facing = at(normal!, corner);
      // The picture turns the same way as the surface seen from outside: it is not mirrored.
      expect(turn.dot(facing)).toBeGreaterThan(0);
      expect(t!.clone().sub(s!).cross(r!.clone().sub(s!))).toBeGreaterThan(0);
      seen.add(Math.abs(facing.x) > 0.7 ? (facing.x > 0 ? "left" : "right") : "nose");
    }
    expect([...seen].sort()).toEqual(["left", "nose", "right"]);
  });

  it("has its calipers behind the axles, towards the outside, with their faces out", async () => {
    const { parts } = await standing();
    for (const { mount, spinner, anchor } of parts.wheels) {
      const brake = mount.children.find((part) => part !== spinner)!;
      const middle = new THREE.Box3().setFromObject(brake).getCenter(new THREE.Vector3());
      expect(middle.z).toBeLessThan(anchor.z - 0.05);
      expect((middle.x - anchor.x) * Math.sign(anchor.x)).toBeGreaterThan(0);
      for (const { geometry } of meshesOf(brake)) {
        // The volume inside of a closed surface is positive when it faces out. Three.js turns the faces of a mirrored mesh by itself.
        const corners = geometry.getAttribute("position");
        let volume = 0;
        for (let corner = 0; corner < corners.count; corner += 3) {
          const [a, b, c] = [0, 1, 2].map((index) => new THREE.Vector3().fromBufferAttribute(corners, corner + index));
          volume += a!.dot(b!.cross(c!)) / 6;
        }
        expect(volume).toBeGreaterThan(0);
      }
    }
  });

  it("changes its number with its paint", async () => {
    const { parts } = await standing();
    const numbers = () => meshesOf(parts.body).flatMap(({ material }) => ((material as THREE.MeshPhysicalMaterial).polygonOffset ? [material] : []));
    const before = numbers();
    createCarView(tuning, parts).setPaint(roomColor(2));
    expect(numbers()).toHaveLength(before.length);
    expect(numbers()).not.toEqual(before);
    expect(parts.paint.color.getHex()).toBe(roomColor(2));
  });
});

it("gives every car of a race its own number, with ink on white", () => {
  const numbers = [0, 1, 2, 3, 4, 5].map((car) => raceNumber(roomColor(car)));
  expect(new Set(numbers).size).toBe(numbers.length);
  const pictures = numbers.map((number) => Array.from(numberPicture(number).image.data as Uint8Array));
  expect(new Set(pictures.map((picture) => picture.join())).size).toBe(numbers.length);
  for (const picture of pictures) expect([Math.min(...picture.filter((_, index) => index % 4 === 0)), Math.max(...picture.filter((_, index) => index % 4 === 0))]).toEqual([20, 238]);
});
