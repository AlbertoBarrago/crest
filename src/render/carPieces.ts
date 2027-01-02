import * as THREE from "three";
import type { Piece } from "./shapedCar";

/** The fittings that cars are finished with, each made around its place in the car's frame. */

type Point = readonly [number, number];
type Place = readonly [x: number, y: number, z: number];

export interface Placement {
  at: Place;
  /** Radians around X, Y and Z. */
  turned?: Place;
}

export function placed(geometry: THREE.BufferGeometry, { at, turned = [0, 0, 0] }: Placement): THREE.BufferGeometry {
  geometry.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...turned)).setPosition(...at));
  return geometry;
}

export const box = (width: number, height: number, length: number, placement: Placement): THREE.BufferGeometry =>
  placed(new THREE.BoxGeometry(width, height, length), placement);

/** The same pieces on both sides of the car, given those of one. */
export const onBothSides = (make: (side: 1 | -1) => readonly Piece[]): Piece[] => [...make(1), ...make(-1)];

/** A closed outline with its corners rounded off, each by `radius` or as much as there is room for. */
function rounded(outline: readonly Point[], radius: number): THREE.Shape {
  const shape = new THREE.Shape();
  outline.forEach((corner, index) => {
    const toward = (other: Point): Point => {
      const [dx, dy] = [other[0] - corner[0], other[1] - corner[1]];
      const share = Math.min(0.5, radius / Math.hypot(dx, dy));
      return [corner[0] + dx * share, corner[1] + dy * share];
    };
    const before = toward(outline.at(index - 1) ?? corner);
    const after = toward(outline[(index + 1) % outline.length] ?? corner);
    if (index === 0) shape.moveTo(...before);
    else shape.lineTo(...before);
    shape.quadraticCurveTo(...corner, ...after);
  });
  shape.closePath();
  return shape;
}

/**
 * A thin panel with softened edges. Its outline is drawn as [along, up] for an upright one and as
 * [along, across] for one lying flat, and is centred on its place.
 */
export function panel(outline: readonly Point[], thickness: number, lie: "upright" | "flat", at: Place, corners = 0.03): THREE.BufferGeometry {
  const bevel = thickness * 0.3;
  const geometry = new THREE.ExtrudeGeometry(rounded(outline, corners), {
    depth: thickness - 2 * bevel,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelOffset: -bevel,
    bevelSegments: 1,
    curveSegments: 3,
  });
  geometry.translate(0, 0, bevel - thickness / 2);
  // Its first axis goes along the car, then its thickness across it, or upwards.
  geometry.rotateY(-Math.PI / 2);
  if (lie === "flat") geometry.rotateZ(-Math.PI / 2);
  return placed(geometry, { at });
}

/** An open rectangular frame standing across the car, `depth` long, with sides `rim` thick. */
export function frame(width: number, height: number, depth: number, rim: number, placement: Placement): THREE.BufferGeometry {
  const rectangle = (w: number, h: number): Point[] => [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]];
  const shape = rounded(rectangle(width, height), rim * 2.5);
  shape.holes.push(rounded(rectangle(width - 2 * rim, height - 2 * rim), rim * 1.5));
  const geometry = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: 2 });
  return placed(geometry.translate(0, 0, -depth / 2), placement);
}

/** A bar across the car with rounded ends, for lights and slats. */
export const bar = (width: number, height: number, depth: number, placement: Placement): THREE.BufferGeometry => {
  const end = (height / 2) * 0.99;
  const shape = rounded([[-width / 2, -end], [width / 2, -end], [width / 2, end], [-width / 2, end]], end);
  return placed(new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: 3 }).translate(0, 0, -depth / 2), placement);
};

/** A round bar from one place to another, thinner at its end. */
export function rod(from: Place, to: Place, radius: number, endRadius = radius): THREE.BufferGeometry {
  const [start, end] = [new THREE.Vector3(...from), new THREE.Vector3(...to)];
  const way = end.clone().sub(start);
  const geometry = new THREE.CylinderGeometry(endRadius, radius, way.length(), 10);
  geometry.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), way.normalize()));
  const middle = start.add(end).multiplyScalar(0.5);
  return geometry.translate(middle.x, middle.y, middle.z);
}

/** An exhaust pipe that ends at a place, open and dark inside. */
export function exhaust(radius: number, length: number, [x, y, z]: Place): Piece[] {
  const wall = [[radius - 0.008, length], [radius, length], [radius, 0], [radius - 0.012, 0], [radius - 0.012, length * 0.6]] as const;
  const pipe = new THREE.LatheGeometry(wall.map(([r, along]) => new THREE.Vector2(r, along)), 18).rotateX(Math.PI / 2);
  const inside = new THREE.CircleGeometry(radius - 0.011, 18).rotateY(Math.PI);
  return [["metal", pipe.translate(x, y, z)], ["trim", inside.translate(x, y, z + length * 0.5)]];
}

/** A wing across the car, a real section: round ahead, sharp behind, and hollow underneath. */
export function wing(span: number, chord: number, at: Place, pitch: number): THREE.BufferGeometry {
  const profile = new THREE.Shape();
  profile.moveTo(chord / 2, 0);
  profile.bezierCurveTo(chord * 0.5, chord * 0.07, chord * 0.28, chord * 0.1, chord * 0.1, chord * 0.085);
  profile.quadraticCurveTo(-chord * 0.22, chord * 0.06, -chord / 2, chord * 0.13);
  profile.lineTo(-chord / 2, chord * 0.11);
  profile.quadraticCurveTo(-chord * 0.15, -chord * 0.06, chord * 0.2, -chord * 0.075);
  profile.bezierCurveTo(chord * 0.42, -chord * 0.08, chord * 0.5, -chord * 0.05, chord / 2, 0);
  const geometry = new THREE.ExtrudeGeometry(profile, { depth: span, bevelEnabled: false, curveSegments: 6 });
  geometry.translate(0, 0, -span / 2);
  geometry.rotateY(-Math.PI / 2);
  return placed(geometry, { at, turned: [pitch, 0, 0] });
}

/** A mirror on a stalk: a housing round towards the wind, with the glass in its flat back. */
export function wingMirror([x, y, z]: Place, foot: Place): Piece[] {
  const housing = new THREE.SphereGeometry(1, 16, 5, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(Math.PI / 2).scale(0.105, 0.056, 0.13);
  const back = new THREE.CircleGeometry(1, 22).rotateY(Math.PI).scale(0.105, 0.056, 1);
  const face = new THREE.CircleGeometry(1, 22).rotateY(Math.PI).scale(0.09, 0.044, 1);
  return [
    ["paint", housing.translate(x, y, z)],
    ["trim", back.translate(x, y, z)],
    ["mirror", face.translate(x, y, z - 0.005)],
    ["carbon", rod(foot, [x - Math.sign(x) * 0.02, y - 0.02, z + 0.04], 0.018, 0.012)],
  ];
}

/** A headlamp looking ahead from a place: a lens in a bright ring, in a dark barrel. */
export function projector([x, y, z]: Place, radius: number): Piece[] {
  const lens = new THREE.SphereGeometry(radius * 0.72, 12, 4, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(Math.PI / 2).scale(1, 1, 0.5);
  const ring = new THREE.TorusGeometry(radius * 0.84, radius * 0.13, 5, 16);
  const barrel = new THREE.CylinderGeometry(radius, radius * 0.9, 0.06, 14, 1, true).rotateX(Math.PI / 2);
  return [
    ["lamp", lens.translate(x, y, z)],
    ["metal", ring.translate(x, y, z)],
    ["trim", barrel.translate(x, y, z - 0.028)],
  ];
}

/** What tells one car's wheels from another's. Lengths in metres, angles in radians. */
export interface WheelDesign {
  radius: number;
  width: number;
  /** Where the spokes stand. */
  spokes: readonly number[];
  /** Width of a spoke at the hub and at the rim. */
  spokeWidth: readonly [number, number];
  /** How far the spokes lie behind the face of the tyre, at the hub and at the rim. */
  dish: readonly [number, number];
}

const turnedProfile = (points: readonly Point[], segments: number): THREE.BufferGeometry =>
  // Turned around Y, then laid along the axle with its outer end towards +X.
  new THREE.LatheGeometry(points.map(([r, along]) => new THREE.Vector2(r, along)), segments).rotateZ(-Math.PI / 2);

/** A racing wheel: tyre, rim with a lip, spokes, and the disc that turns with them. Made for the left of the car. */
export function wheelPieces({ radius, width, spokes, spokeWidth, dish }: WheelDesign): Piece[] {
  const face = width / 2;
  const rim = radius * 0.73;
  const reach = rim - 0.008;
  const [hubWidth, rimWidth] = spokeWidth;
  const lean = Math.atan2(dish[0] - dish[1], reach);
  const arms = spokes.map((angle): Piece => {
    const arm = new THREE.ExtrudeGeometry(new THREE.Shape([new THREE.Vector2(0.03, -hubWidth / 2), new THREE.Vector2(reach, -rimWidth / 2), new THREE.Vector2(reach, rimWidth / 2), new THREE.Vector2(0.03, hubWidth / 2)]), {
      depth: 0.014,
      bevelThickness: 0.006,
      bevelSize: 0.006,
      bevelOffset: -0.006,
      bevelSegments: 1,
    });
    // Out along X and as thick as Y: then leaned out towards the rim, turned to its place and laid along the axle.
    arm.rotateX(-Math.PI / 2).rotateZ(lean).translate(0, face - dish[0] - 0.014, 0).rotateY(angle).rotateZ(-Math.PI / 2);
    return ["metal", arm];
  });
  return [
    ["tyre", turnedProfile([[rim, -face + 0.01], [radius * 0.86, -face], [radius - 0.02, -face + 0.012], [radius, -face + 0.04], [radius, face - 0.04], [radius - 0.02, face - 0.012], [radius * 0.86, face], [rim + 0.012, face - 0.012]], 28)],
    ["metal", turnedProfile([[rim + 0.014, face - 0.016], [rim + 0.012, face + 0.003], [rim, face + 0.005], [rim - 0.012, face - 0.004], [rim - 0.018, face - 0.045]], 28)],
    // The barrel of the rim, closed at its inner end.
    ["trim", turnedProfile([[rim - 0.017, face - 0.044], [rim - 0.03, -face + 0.03], [0, -face + 0.03]], 18)],
    ["steel", turnedProfile([[rim * 0.42, 0.006], [rim * 0.84, 0.006], [rim * 0.84, 0.028], [rim * 0.42, 0.028]], 20)],
    ["trim", turnedProfile([[rim * 0.43, 0.004], [rim * 0.43, 0.04], [0, 0.045]], 12)],
    ["metal", turnedProfile([[0.062, face - dish[0] - 0.02], [0.058, face - dish[0] + 0.014], [0.03, face - dish[0] + 0.02], [0.026, face - dish[0] + 0.034], [0, face - dish[0] + 0.036]], 10)],
    ...arms,
  ];
}

/** The caliper over the disc of the same wheel, which does not turn with it. Made for the left of the car. */
export function caliperPieces({ radius }: WheelDesign): Piece[] {
  const disc = radius * 0.73 * 0.84;
  const shape = new THREE.Shape();
  shape.absarc(0, 0, disc + 0.012, -0.55, 0.55, false);
  shape.absarc(0, 0, disc * 0.66, 0.55, -0.55, true);
  shape.closePath();
  const body = new THREE.ExtrudeGeometry(shape, { depth: 0.062, bevelThickness: 0.006, bevelSize: 0.006, bevelOffset: -0.006, bevelSegments: 1, curveSegments: 4 });
  // Drawn across the axle: laid along it, behind the axle and a little above.
  return [["caliper", body.translate(0, 0, -0.014).rotateZ(0.4).rotateY(Math.PI / 2)]];
}
