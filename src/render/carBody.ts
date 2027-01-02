import * as THREE from "three";
import type { VehicleTuning } from "../vehicle/tuning";
import { wheelMounts } from "../vehicle/vehicle";

export interface CarBody {
  group: THREE.Group;
  /** Shared by the tail lights: its emissive intensity is the brake light. */
  brakeLight: THREE.MeshStandardMaterial;
  paint: THREE.MeshPhysicalMaterial;
}

export interface CarWheel {
  /** Follows the suspension and the steering. Holds what does not roll, such as the brake. */
  mount: THREE.Object3D;
  /** Rolls around the axle, inside the mount. */
  spinner: THREE.Object3D;
  /** Where the wheel sits across and along the car: the bodywork decides it, not the simulation. */
  anchor: { x: number; z: number };
  /** Raises a wheel drawn larger than the simulated one, so that it touches the road. */
  lift: number;
  /**
   * The shortest suspension the bodywork has room for. A hard landing compresses the simulated
   * suspension further than that: the bodywork is then drawn higher, or the wheel would come
   * through the arch.
   */
  minLength: number;
}

/** Everything the car view animates, wherever it came from: a loaded model or generated shapes. */
export interface CarParts {
  /** Root, placed at the chassis pose. */
  group: THREE.Group;
  /** The bodywork alone, which leans under acceleration. */
  body: THREE.Object3D;
  /** Front left, front right, rear left, rear right. */
  wheels: CarWheel[];
  brakeLight: THREE.MeshStandardMaterial;
  /** This car's alone: its colour can be changed. */
  paint: THREE.MeshPhysicalMaterial;
  /** Gives the car the race number that goes with a paint, if it wears one. */
  wearNumber?(paint: number): void;
}

const TYRE_WIDTH = 0.26;
/** Gap between the tyre and the arch above it at rest, metres. */
const ARCH_CLEARANCE = 0.09;
/** How round the body's edges are, metres. */
const BEVEL = 0.05;
/** Narrowing of the body toward the nose and the tail, as a share of its width. */
const NOSE_TAPER = 0.16;
const TAIL_TAPER = 0.08;
/** Narrowing of the cabin from the belt line to the roof. */
const CABIN_TUMBLEHOME = 0.2;

const smoothstep = (edge0: number, edge1: number, value: number): number => {
  const t = Math.min(1, Math.max(0, (value - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
};

/**
 * Turns a side view into a solid: `profile` is drawn with X as the car's length (nose at +X) and
 * Y up, and is extruded across the car's width with rounded edges. The result is in the car's
 * frame, +Z forward, centred on the centre line.
 */
function extrudeAcross(profile: THREE.Shape, width: number): THREE.ExtrudeGeometry {
  const geometry = new THREE.ExtrudeGeometry(profile, {
    depth: width - 2 * BEVEL,
    bevelEnabled: true,
    bevelThickness: BEVEL,
    bevelSize: BEVEL,
    // The bevel grows the outline: pull it back in so the profile keeps the size it was drawn at.
    bevelOffset: -BEVEL,
    bevelSegments: 3,
    curveSegments: 16,
  });
  // The extrusion runs along +Z from 0: centre it, then turn it so that it runs across the car.
  geometry.translate(0, 0, -(width - 2 * BEVEL) / 2);
  geometry.rotateY(-Math.PI / 2);
  return geometry;
}

/** Scales every vertex across the car by a factor of where it is, to shape the plan and front views. */
function narrow(geometry: THREE.BufferGeometry, factor: (y: number, z: number) => number): void {
  const position = geometry.getAttribute("position");
  for (let index = 0; index < position.count; index++) {
    position.setX(index, position.getX(index) * factor(position.getY(index), position.getZ(index)));
  }
  position.needsUpdate = true;
  geometry.computeVertexNormals();
}

/**
 * A low coupe, generated from its side view: a body with a falling nose, wheel arches and a
 * ducktail, and a glass cabin with a painted roof. It is sized on the collision box and the wheel
 * positions, so it follows the tuning it is built from.
 */
export function createCarBody(tuning: VehicleTuning, paintColor = 0xb0121b): CarBody {
  const { halfWidth, halfHeight, halfLength } = tuning.chassis;
  const { radius, halfWheelbase, halfTrack, mountHeight } = tuning.wheels;
  const wheelY = mountHeight - tuning.suspension.restLength;
  const floor = -halfHeight * 0.75;
  const archRadius = radius + ARCH_CLEARANCE;
  const belt = wheelY + archRadius + 0.2;
  const roof = belt + 0.4;

  const paint = new THREE.MeshPhysicalMaterial({
    color: paintColor,
    metalness: 0.55,
    roughness: 0.38,
    clearcoat: 1,
    clearcoatRoughness: 0.08,
  });
  // Dark but not black: a mirror-like surface only shows the sky it reflects if it has some colour of its own.
  const glass = new THREE.MeshPhysicalMaterial({ color: 0x2a3644, metalness: 0.95, roughness: 0.05 });
  const trim = new THREE.MeshStandardMaterial({ color: 0x0d0e10, roughness: 0.7, metalness: 0.2 });
  const headlight = new THREE.MeshStandardMaterial({ color: 0xfff4dd, emissive: 0xfff0d0, emissiveIntensity: 2.4 });
  const brakeLight = new THREE.MeshStandardMaterial({ color: 0x3a0606, emissive: 0xff1a12, emissiveIntensity: 0.25 });

  // Side view of the body, clockwise from the bottom of the tail.
  const side = new THREE.Shape();
  side.moveTo(-halfLength + 0.06, floor);
  side.lineTo(-halfLength, belt - 0.12);
  side.lineTo(-halfLength + 0.02, belt + 0.07);
  side.lineTo(-halfLength + 0.32, belt + 0.02);
  side.lineTo(-halfLength * 0.55, belt);
  side.lineTo(halfLength * 0.4, belt);
  side.lineTo(halfWheelbase, belt - 0.04);
  side.quadraticCurveTo(halfLength * 0.92, belt - 0.12, halfLength, wheelY + 0.16);
  side.lineTo(halfLength - 0.04, floor);
  // Back along the floor, with a round arch over each wheel.
  side.lineTo(halfWheelbase + archRadius, floor);
  side.absarc(halfWheelbase, wheelY, archRadius, 0, Math.PI, false);
  side.lineTo(-halfWheelbase + archRadius, floor);
  side.absarc(-halfWheelbase, wheelY, archRadius, 0, Math.PI, false);
  side.closePath();

  const bodyGeometry = extrudeAcross(side, halfWidth * 2);
  narrow(bodyGeometry, (_y, z) => {
    const taper = z > 0 ? NOSE_TAPER : TAIL_TAPER;
    return 1 - taper * smoothstep(halfLength * 0.45, halfLength, Math.abs(z));
  });

  // Side view of the cabin: a raked windscreen, a short roof, a long rear window.
  const cabinFront = halfLength * 0.36;
  const cabinRear = -halfLength * 0.62;
  const greenhouse = new THREE.Shape();
  greenhouse.moveTo(cabinRear, belt - 0.02);
  greenhouse.lineTo(-halfLength * 0.3, roof);
  greenhouse.lineTo(halfLength * 0.02, roof);
  greenhouse.lineTo(cabinFront, belt - 0.02);
  greenhouse.closePath();
  const cabinGeometry = extrudeAcross(greenhouse, halfWidth * 1.72);
  narrow(cabinGeometry, (y) => 1 - CABIN_TUMBLEHOME * smoothstep(belt, roof, y));

  const body = new THREE.Mesh(bodyGeometry, paint);
  const cabin = new THREE.Mesh(cabinGeometry, glass);

  const roofWidth = halfWidth * 1.72 * (1 - CABIN_TUMBLEHOME) - 0.1;
  const roofPanel = new THREE.Mesh(new THREE.BoxGeometry(roofWidth, 0.03, halfLength * 0.3), paint);
  roofPanel.position.set(0, roof + 0.012, -halfLength * 0.14);

  // Fills the space between the arches, which the side view cuts right across the car.
  const underbody = new THREE.Mesh(
    new THREE.BoxGeometry((halfTrack - TYRE_WIDTH / 2 - 0.04) * 2, belt - floor - 0.08, halfLength * 1.9),
    trim,
  );
  underbody.position.y = (belt + floor) / 2 - 0.04;

  const grille = new THREE.Mesh(new THREE.BoxGeometry(halfWidth * 1.05, 0.1, 0.05), trim);
  grille.position.set(0, floor + 0.12, halfLength - 0.03);

  const group = new THREE.Group();
  group.add(body, cabin, roofPanel, underbody, grille);

  const noseWidth = halfWidth * (1 - NOSE_TAPER);
  const tailWidth = halfWidth * (1 - TAIL_TAPER);
  for (const sideSign of [1, -1]) {
    const lamp = new THREE.Mesh(new THREE.BoxGeometry(noseWidth * 0.42, 0.055, 0.05), headlight);
    lamp.position.set(sideSign * noseWidth * 0.62, wheelY + 0.2, halfLength - 0.05);
    lamp.rotation.x = -0.5;

    const mirror = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.08, 0.1), paint);
    mirror.position.set(sideSign * (halfWidth * 0.9), belt + 0.08, cabinFront - 0.18);
    group.add(lamp, mirror);
  }

  // The tail is a tall flat face from behind, which is where the camera sits: a dark valance and
  // a plate break it up.
  const valance = new THREE.Mesh(new THREE.BoxGeometry(tailWidth * 1.75, 0.16, 0.05), trim);
  valance.position.set(0, floor + 0.09, -halfLength + 0.045);
  const plate = new THREE.Mesh(
    new THREE.BoxGeometry(0.44, 0.11, 0.02),
    new THREE.MeshStandardMaterial({ color: 0xe9e6dc, roughness: 0.6 }),
  );
  plate.position.set(0, floor + 0.27, -halfLength + 0.005);
  group.add(valance, plate);

  // One light bar across the tail, as on a modern coupe.
  const tailLight = new THREE.Mesh(new THREE.BoxGeometry(tailWidth * 1.7, 0.05, 0.04), brakeLight);
  tailLight.position.set(0, belt - 0.06, -halfLength - 0.005);
  group.add(tailLight);

  group.traverse((part) => {
    part.castShadow = true;
  });
  return { group, brakeLight, paint };
}

/** A tyre on a six-spoke alloy. The spokes are what makes wheel spin visible. */
export function createWheel(radius: number): THREE.Group {
  const tyreMaterial = new THREE.MeshStandardMaterial({ color: 0x121315, roughness: 0.92 });
  const alloy = new THREE.MeshStandardMaterial({ color: 0xc4c9d1, roughness: 0.28, metalness: 0.95 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x1b1d21, roughness: 0.6, metalness: 0.5 });

  // A cylinder's axis is Y: every part is built along it, then the wheel is laid along the axle.
  const tyre = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, TYRE_WIDTH, 28), tyreMaterial);
  const well = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.7, radius * 0.7, TYRE_WIDTH + 0.004, 28), dark);
  const lip = new THREE.Mesh(new THREE.TorusGeometry(radius * 0.69, 0.016, 8, 28), alloy);
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.17, radius * 0.17, TYRE_WIDTH + 0.03, 16), alloy);

  const parts = new THREE.Group();
  parts.add(tyre, well, hub);
  for (const face of [1, -1]) {
    const rim = lip.clone();
    rim.rotation.x = Math.PI / 2;
    rim.position.y = face * (TYRE_WIDTH / 2);
    parts.add(rim);
  }
  for (let spoke = 0; spoke < 3; spoke++) {
    const bar = new THREE.Mesh(new THREE.BoxGeometry(radius * 1.36, TYRE_WIDTH + 0.014, radius * 0.16), alloy);
    bar.rotation.y = (spoke * Math.PI) / 3;
    parts.add(bar);
  }
  parts.rotation.z = Math.PI / 2;
  parts.traverse((part) => {
    part.castShadow = true;
  });

  const wheel = new THREE.Group();
  wheel.add(parts);
  return wheel;
}

/** The car drawn from generated shapes alone: what is shown if the model cannot be loaded. */
export function createGeneratedCar(tuning: VehicleTuning, paintColor?: number): CarParts {
  const body = createCarBody(tuning, paintColor);
  const group = new THREE.Group().add(body.group);
  const wheels = wheelMounts(tuning).map((mount): CarWheel => {
    const spinner = createWheel(tuning.wheels.radius);
    const wheel = new THREE.Group().add(spinner);
    group.add(wheel);
    const minLength = tuning.suspension.restLength - ARCH_CLEARANCE;
    return { mount: wheel, spinner, anchor: { x: mount.x, z: mount.z }, lift: 0, minLength };
  });
  return { group, body: body.group, wheels, brakeLight: body.brakeLight, paint: body.paint };
}
