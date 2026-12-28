import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { PLAYER_COLOR } from "../race/raceSession";
import type { VehicleTuning } from "../vehicle/tuning";
import { staticSuspensionLength } from "../vehicle/vehicle";
import type { CarParts, CarWheel } from "./carBody";

/**
 * "Fictional supercar - V12 Goblin" by ollitei, CC-BY-4.0 (credited in the README), converted to
 * metal/roughness materials and compressed with glTF-Transform.
 */
const MODEL_URL = `${import.meta.env.BASE_URL}models/goblin.glb`;

/** Wheel nodes of the model, in the order used everywhere: front left, front right, rear left, rear right. */
const WHEEL_NODES = ["car_wheel_FL", "car_wheel_FR", "car_wheel_BL", "car_wheel_BR"] as const;
const BRAKE_NODES = ["car_brake_FL", "car_brake_FR", "car_brake_BL", "car_brake_BR"] as const;
/** A painted-on blob shadow under the car: the scene casts real ones. */
const BAKED_SHADOW_NODE = "car_shadow";

/** How far a wheel can rise into its arch from the ride height, metres. */
const ARCH_CLEARANCE = 0.045;

const BODY_MATERIAL = "car_body";

const PAINT_MATERIAL = "clearcoat";

function requireNode(root: THREE.Object3D, name: string): THREE.Object3D {
  const node = root.getObjectByName(name);
  if (!node) throw new Error(`The car model has no "${name}" node`);
  return node;
}

/**
 * Loads the car model once and returns a factory of cars built from it, so that all of them share
 * geometry and textures. A car is red unless given a paint, as 0xrrggbb.
 *
 * The model is fitted to the simulated car by its wheels, not by its bounding box: scaled so that
 * the wheelbases match, turned so that its front axle is ahead of its rear one, and placed so
 * that its wheels sit where the simulated ones rest.
 */
export async function loadCarModel(tuning: VehicleTuning): Promise<(color?: number) => CarParts> {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const { scene: model } = await loader.loadAsync(MODEL_URL);
  requireNode(model, BAKED_SHADOW_NODE).removeFromParent();
  model.updateMatrixWorld(true);

  const centres = WHEEL_NODES.map((name) => requireNode(model, name).getWorldPosition(new THREE.Vector3()));
  const [frontLeft, frontRight, rearLeft, rearRight] = centres as [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3];
  const front = frontLeft.clone().add(frontRight).multiplyScalar(0.5);
  const rear = rearLeft.clone().add(rearRight).multiplyScalar(0.5);
  const ahead = front.clone().sub(rear);

  const scale = (tuning.wheels.halfWheelbase * 2) / Math.hypot(ahead.x, ahead.z);
  const yaw = -Math.atan2(ahead.x, ahead.z);
  const wheelRadius = new THREE.Box3().setFromObject(requireNode(model, WHEEL_NODES[0])).getSize(new THREE.Vector3()).y / 2;
  /** The model's wheels are a little larger than the simulated ones: lifted by the difference, they touch the road. */
  const lift = wheelRadius * scale - tuning.wheels.radius;
  // The model is drawn at its ride height: its wheels are where the simulated ones are at a standstill.
  const rideLength = staticSuspensionLength(tuning);
  const restHeight = tuning.wheels.mountHeight - rideLength + lift;
  const minLength = rideLength - ARCH_CLEARANCE;

  // `fitted` holds the model in the car's frame: +Z forward, origin at the middle of the wheelbase.
  const middle = front.clone().add(rear).multiplyScalar(0.5);
  model.position.sub(middle);
  const fitted = new THREE.Group().add(model);
  fitted.scale.setScalar(scale);
  fitted.rotation.y = yaw;
  fitted.position.y = restHeight;
  const template = new THREE.Group().add(fitted);
  template.updateMatrixWorld(true);

  if (requireNode(template, WHEEL_NODES[0]).getWorldPosition(new THREE.Vector3()).x < 0) {
    throw new Error("The car model is mirrored: its front left wheel is on the right");
  }
  restyle(template);

  return (color = PLAYER_COLOR) => {
    const car = template.clone(true);
    const paint = repaint(car, color);
    car.updateMatrixWorld(true);
    const body = new THREE.Group();
    const root = new THREE.Group().add(body);

    const wheels = WHEEL_NODES.map((name, index): CarWheel => {
      const wheel = requireNode(car, name);
      const brake = requireNode(car, BRAKE_NODES[index] ?? "");
      const centre = wheel.getWorldPosition(new THREE.Vector3());
      const mount = new THREE.Group();
      const spinner = new THREE.Group();
      mount.position.copy(centre);
      mount.add(spinner);
      root.add(mount);
      mount.updateMatrixWorld(true);
      // `attach` keeps each part where it is while moving it under its new parent.
      spinner.attach(wheel);
      mount.attach(brake);
      return { mount, spinner, anchor: { x: centre.x, z: centre.z }, lift, minLength };
    });
    body.add(car);

    return { group: root, body, wheels, brakeLight: createBrakeLight(car), paint };
  };
}

/** Materials the converted file cannot carry: real clearcoat paint, mirror glass, shadows. */
function restyle(car: THREE.Object3D): void {
  car.traverse((part) => {
    if (!(part instanceof THREE.Mesh)) return;
    part.castShadow = true;
    const material: unknown = part.material;
    if (!(material instanceof THREE.MeshPhysicalMaterial)) return;
    if (material.name === PAINT_MATERIAL) {
      material.metalness = 0.55;
      material.roughness = 0.4;
      material.clearcoat = 1;
      material.clearcoatRoughness = 0.18;
    }
    if (material.name === "car_glass") {
      material.color.set(0x1c242c);
      material.opacity = 0.82;
      material.metalness = 0.9;
      material.roughness = 0.05;
      part.castShadow = false;
    }
  });
}

/** Gives a car a paint of its own, so that its colour is not that of the others. */
function repaint(car: THREE.Object3D, color: number): THREE.MeshPhysicalMaterial {
  let own: THREE.MeshPhysicalMaterial | null = null;
  car.traverse((part) => {
    if (!(part instanceof THREE.Mesh)) return;
    const material: unknown = part.material;
    if (!(material instanceof THREE.MeshPhysicalMaterial) || material.name !== PAINT_MATERIAL) return;
    if (!own) {
      own = material.clone();
      own.color.set(color);
    }
    part.material = own;
  });
  if (!own) throw new Error(`The car model has no "${PAINT_MATERIAL}" material`);
  return own;
}

/**
 * The model's lights are painted in the texture of its body, which is black nearly everywhere
 * else. Letting that texture glow in red lights up the tail lights and little more. Each car gets
 * its own copy of the material, so that the ghost braking does not light the player's car.
 */
function createBrakeLight(car: THREE.Object3D): THREE.MeshStandardMaterial {
  let brakeLight: THREE.MeshStandardMaterial | null = null;
  car.traverse((part) => {
    if (!(part instanceof THREE.Mesh)) return;
    const material: unknown = part.material;
    if (!(material instanceof THREE.MeshStandardMaterial) || material.name !== BODY_MATERIAL) return;
    brakeLight ??= Object.assign(material.clone(), { emissive: new THREE.Color(0xff1a12), emissiveMap: material.map });
    part.material = brakeLight;
  });
  if (!brakeLight) throw new Error(`The car model has no "${BODY_MATERIAL}" material`);
  return brakeLight;
}
