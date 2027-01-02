import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { PLAYER_COLOR } from "../race/raceSession";
import type { VehicleTuning } from "../vehicle/tuning";
import { staticSuspensionLength, wheelMounts } from "../vehicle/vehicle";
import type { CarParts, CarWheel } from "./carBody";
import { numberPicture } from "./raceNumbers";

/** How a part looks that is the same on every car, whatever its paint. */
interface Finish {
  color: number;
  roughness: number;
  metalness: number;
  clearcoat?: number;
  /** Whether it gives its own light. */
  glows?: boolean;
}

/**
 * All the finishes but the paint are one material that reads them from a strip of pixels, one for
 * each: a whole car with its lamps, glass and carbon is then a handful of things to draw.
 */
const FINISHES = {
  // Dark but not black: a mirror-like surface only shows the sky it reflects if it has some colour of its own.
  glass: { color: 0x1c2630, metalness: 0.9, roughness: 0.06 },
  trim: { color: 0x0c0d0f, metalness: 0.1, roughness: 0.85 },
  carbon: { color: 0x191b1f, metalness: 0.4, roughness: 0.42, clearcoat: 0.6 },
  metal: { color: 0x9aa0a8, metalness: 0.9, roughness: 0.32 },
  /** The brake discs. */
  steel: { color: 0x6d7076, metalness: 0.85, roughness: 0.45 },
  mirror: { color: 0xd5dde6, metalness: 1, roughness: 0.03 },
  tyre: { color: 0x121315, metalness: 0, roughness: 0.92 },
  caliper: { color: 0xd8a21a, metalness: 0.2, roughness: 0.4 },
  lamp: { color: 0xf4f7ff, metalness: 0, roughness: 0.3, glows: true },
  /** The two colours of the livery, over any paint. */
  white: { color: 0xeeeeea, metalness: 0.1, roughness: 0.35, clearcoat: 1 },
  ink: { color: 0x14161b, metalness: 0.1, roughness: 0.35, clearcoat: 1 },
} as const satisfies Record<string, Finish>;

type FinishName = keyof typeof FINISHES;
const FINISH_NAMES = Object.keys(FINISHES) as FinishName[];

/** What a part of a generated car is made of. `cover` is clear, and lies over the lamps; `number` shows the race number. */
export type Material = FinishName | "paint" | "brakeLight" | "cover" | "number";

/** A piece of a car, in the car's frame: +Z forward, +X left, the origin at the centre of the chassis. */
export type Piece = readonly [Material, THREE.BufferGeometry];

/** What a generated car is built of. */
export interface CarShape {
  body: readonly Piece[];
  /** One wheel around the origin, its axle along X and its outer face towards +X. */
  wheel: readonly Piece[];
  /** What stays still inside of it: the brake. */
  brake: readonly Piece[];
}

/** How far a wheel can rise into its arch from the ride height, metres: beyond that the bodywork is drawn higher. */
const ARCH_ROOM = 0.06;
/** A different number for each of the paints of a race, and always the same for the same one. */
export const raceNumber = (paint: number): number => 1 + (paint % 97);

/** Height of the road and of the wheel centres in the car's frame, with the car standing still. */
export function stance(tuning: VehicleTuning): { road: number; axle: number } {
  const axle = tuning.wheels.mountHeight - staticSuspensionLength(tuning);
  return { road: axle - tuning.wheels.radius, axle };
}

/** What a mesh is drawn with: the finishes go together. */
type Drawn = "fittings" | "paint" | "brakeLight" | "cover" | "number";

/** Joins the pieces that are drawn with the same material. */
function join(pieces: readonly Piece[]): Map<Drawn, THREE.BufferGeometry> {
  const groups = new Map<Drawn, THREE.BufferGeometry[]>();
  for (const [material, geometry] of pieces) {
    const plain = geometry.index ? geometry.toNonIndexed() : geometry;
    const finish = FINISH_NAMES.indexOf(material as FinishName);
    if (material !== "number") plain.deleteAttribute("uv");
    if (finish >= 0) {
      const uv = new Float32Array(plain.getAttribute("position").count * 2).fill(0.5);
      for (let index = 0; index < uv.length; index += 2) uv[index] = (finish + 0.5) / FINISH_NAMES.length;
      plain.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
    }
    const drawn = finish >= 0 ? "fittings" : (material as Drawn);
    groups.set(drawn, [...(groups.get(drawn) ?? []), plain]);
  }
  return new Map([...groups].map(([drawn, geometries]) => [drawn, mergeGeometries(geometries)]));
}

/** A strip with a pixel for each finish. */
function strip(pixel: (finish: Finish) => readonly [number, number, number], colorSpace: THREE.ColorSpace = THREE.NoColorSpace): THREE.DataTexture {
  const bytes = FINISH_NAMES.flatMap((name) => [...pixel(FINISHES[name]), 255]);
  const texture = new THREE.DataTexture(new Uint8Array(bytes), FINISH_NAMES.length, 1);
  texture.colorSpace = colorSpace;
  texture.needsUpdate = true;
  return texture;
}

/** Everything that the cars share. What changes from car to car is made for each. */
function createMaterials(): Record<"fittings" | "cover", THREE.Material> {
  const rgb = (color: number): [number, number, number] => [(color >> 16) & 0xff, (color >> 8) & 0xff, color & 0xff];
  // Each of these is read from a channel of its own.
  const surface = strip(({ clearcoat = 0, roughness, metalness }) => [clearcoat * 255, roughness * 255, metalness * 255]);
  return {
    fittings: new THREE.MeshPhysicalMaterial({
      map: strip(({ color }) => rgb(color), THREE.SRGBColorSpace),
      roughness: 1,
      roughnessMap: surface,
      metalness: 1,
      metalnessMap: surface,
      clearcoat: 1,
      clearcoatMap: surface,
      clearcoatRoughness: 0.15,
      emissive: 0xffffff,
      emissiveIntensity: 1.8,
      emissiveMap: strip(({ color, glows }) => (glows ? rgb(color) : [0, 0, 0]), THREE.SRGBColorSpace),
      side: THREE.DoubleSide,
    }),
    // Seen for what it reflects, and hardly otherwise.
    cover: new THREE.MeshPhysicalMaterial({ color: 0xbfd0e0, metalness: 0, roughness: 0.03, transparent: true, opacity: 0.16, depthWrite: false }),
  };
}

/** Drawn in front of the paint it lies on, however far the car is. */
const createNumberMaterial = (number: number): THREE.Material =>
  new THREE.MeshPhysicalMaterial({ map: numberPicture(number), metalness: 0.1, roughness: 0.35, clearcoat: 1, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4 });

/** Returns a factory of cars of a shape, all drawn from the same geometry. A car is red unless given a paint, as 0xrrggbb. */
export function createShapedCars(tuning: VehicleTuning, shape: CarShape): (color?: number) => CarParts {
  const shared = createMaterials();
  const bodyParts = join(shape.body);
  const wheelParts = join(shape.wheel);
  const brakeParts = join(shape.brake);
  /** The cars with the same number, such as the one of the player and its ghost, share its picture. */
  const numbers = new Map<number, THREE.Material>();
  const numberFor = (paint: number): THREE.Material => {
    const number = raceNumber(paint);
    let material = numbers.get(number);
    if (!material) numbers.set(number, (material = createNumberMaterial(number)));
    return material;
  };
  const minLength = staticSuspensionLength(tuning) - ARCH_ROOM;

  return (color = PLAYER_COLOR) => {
    const paint = new THREE.MeshPhysicalMaterial({ color, metalness: 0.5, roughness: 0.38, clearcoat: 1, clearcoatRoughness: 0.1 });
    const brakeLight = new THREE.MeshStandardMaterial({ color: 0x3a0606, emissive: 0xff1a12, emissiveIntensity: 0.25 });
    const materials: Record<Drawn, THREE.Material> = { ...shared, paint, brakeLight, number: numberFor(color) };
    const draw = (parts: Map<Drawn, THREE.BufferGeometry>): THREE.Group => {
      const group = new THREE.Group();
      for (const [drawn, geometry] of parts) {
        const mesh = new THREE.Mesh(geometry, materials[drawn]);
        // The cover lets the light in, and the numbers are flat on the bodywork: its shadow is theirs.
        mesh.castShadow = drawn !== "cover" && drawn !== "number";
        group.add(mesh);
      }
      return group;
    };

    const shell = draw(bodyParts);
    const group = new THREE.Group().add(shell);
    const wheels = wheelMounts(tuning).map(({ x, z }): CarWheel => {
      // The outer face looks away from the car on both sides.
      const facing = (drawn: THREE.Group): THREE.Group => {
        if (x < 0) drawn.rotation.y = Math.PI;
        return drawn;
      };
      const spinner = new THREE.Group().add(facing(draw(wheelParts)));
      // Mirrored and not turned: on both sides it is behind the axle.
      const brake = draw(brakeParts);
      if (x < 0) brake.scale.x = -1;
      const mount = new THREE.Group().add(spinner, brake);
      group.add(mount);
      return { mount, spinner, anchor: { x, z }, lift: 0, minLength };
    });
    const worn = shell.children.find((part): part is THREE.Mesh => part instanceof THREE.Mesh && part.material === materials.number);
    return {
      group,
      body: shell,
      wheels,
      brakeLight,
      paint,
      wearNumber: (color) => void (worn && (worn.material = numberFor(color))),
    };
  };
}
