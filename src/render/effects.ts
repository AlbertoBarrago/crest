import * as THREE from "three";
import type { VehicleTuning } from "../vehicle/tuning";
import { wheelMounts, type VehiclePose } from "../vehicle/vehicle";
import { createRubberMaterial, createSkidMarks } from "./skidMarks";

export interface CarEffects {
  /** Add to the scene, not to the car: particles stay where they were emitted. */
  readonly object: THREE.Object3D;
  /** Emits and animates effects for the latest pose. `car` is the interpolated car object. */
  update(pose: VehiclePose, car: THREE.Object3D, frameSeconds: number): void;
  /** Removes every live particle and mark. Use after a teleport, or a jump to another moment of a replay. */
  clear(): void;
}

/** How much a car can have about it at once. */
export interface EffectsBudget {
  particles: number;
  skidSegments: number;
}

export const PLAYER_EFFECTS: EffectsBudget = { particles: 220, skidSegments: 900 };
/** A landing and a slide at once, and the rubber of a couple of corners: there are five of these. */
export const OPPONENT_EFFECTS: EffectsBudget = { particles: 120, skidSegments: 400 };

const DUST_COLOR = new THREE.Color(0xb9a98f);
const SMOKE_COLOR = new THREE.Color(0xe6e8ea);
const DUST_LIFE = 0.9;
const SMOKE_LIFE = 0.6;
/** Particles per m/s of landing speed, per wheel. */
const DUST_PER_IMPACT = 1.6;
/** m/s of sideways slide where tyre smoke starts, and particles per second per rear wheel above it. */
const SMOKE_SLIP = 3.5;
const SMOKE_RATE = 45;
const REAR_WHEELS = [2, 3] as const;
/**
 * A car that moved further than this between two pictures was put somewhere else: m/s, faster than
 * any car, and some room in metres for a correction of where another player's car is.
 */
const MAX_TRAVEL_SPEED = 130;
const TRAVEL_SLACK = 3;

const FLAME_LENGTH = 1.5;
/** 1/s. Particle velocity decays as exp(-drag * t). */
const PARTICLE_DRAG = 3;

interface Particle {
  life: number;
  maxLife: number;
  velocity: THREE.Vector3;
  color: THREE.Color;
}

/** Seeded pseudo-random sequence for particle scatter, so no effect depends on `Math.random`. */
function createRandom(): () => number {
  let seed = 0x2f6e2b1;
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 0x100000000;
  };
}

/** Soft round sprite, so particles read as puffs instead of squares. */
function createPuffTexture(): THREE.Texture {
  const size = 64;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("2D canvas context unavailable: cannot build the particle texture");

  const gradient = context.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  gradient.addColorStop(0, "rgba(255,255,255,1)");
  gradient.addColorStop(1, "rgba(255,255,255,0)");
  context.fillStyle = gradient;
  context.fillRect(0, 0, size, size);
  return new THREE.CanvasTexture(canvas);
}

/** What the effects of every car are drawn with. */
interface EffectsLook {
  puff: THREE.Material;
  flame: THREE.Material;
  flameShape: THREE.BufferGeometry;
  rubber: THREE.Material;
}

function createLook(): EffectsLook {
  const puff = new THREE.PointsMaterial({
    size: 1.5,
    map: createPuffTexture(),
    vertexColors: true,
    transparent: true,
    depthWrite: false,
    sizeAttenuation: true,
  });
  const flame = new THREE.MeshBasicMaterial({
    color: 0x58b7ff,
    transparent: true,
    opacity: 0.85,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const flameShape = new THREE.ConeGeometry(0.13, FLAME_LENGTH, 10);
  // Tip pointing backwards (-Z), base at the exhaust.
  flameShape.rotateX(-Math.PI / 2);
  flameShape.translate(0, 0, -FLAME_LENGTH / 2);
  return { puff, flame, flameShape, rubber: createRubberMaterial() };
}

function createFlames(tuning: VehicleTuning, look: EffectsLook): THREE.Group {
  const { halfWidth, halfHeight, halfLength } = tuning.chassis;
  const flames = new THREE.Group();
  for (const side of [1, -1]) {
    const flame = new THREE.Mesh(look.flameShape, look.flame);
    flame.position.set(side * halfWidth * 0.45, -halfHeight * 0.3, -halfLength);
    flames.add(flame);
  }
  flames.visible = false;
  return flames;
}

/**
 * Landing dust, tyre smoke, skid marks and boost flames. Everything is driven by the pose alone,
 * so the same code draws those of every car, live or in a replay. Returns what makes them for one
 * car: all share the same materials.
 */
export function createEffectsFactory(tuning: VehicleTuning): (budget: EffectsBudget) => CarEffects {
  const look = createLook();
  return (budget) => createCarEffects(tuning, look, budget);
}

function createCarEffects(tuning: VehicleTuning, look: EffectsLook, budget: EffectsBudget): CarEffects {
  const random = createRandom();
  const mounts = wheelMounts(tuning);

  const positions = new Float32Array(budget.particles * 3);
  const colors = new Float32Array(budget.particles * 4);
  const particles: Particle[] = Array.from({ length: budget.particles }, () => ({
    life: 0,
    maxLife: 1,
    velocity: new THREE.Vector3(),
    color: DUST_COLOR,
  }));
  let nextParticle = 0;
  let smokeDebt = 0;
  let flameClock = 0;
  let seenLandings: number | null = null;
  /** In the air at some picture since the last landing. */
  let flown = false;
  /** Where the car was at the last picture, or null when this one does not follow from it. */
  let lastPlace: THREE.Vector3 | null = null;

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute("color", new THREE.BufferAttribute(colors, 4));
  const points = new THREE.Points(geometry, look.puff);
  // Particles move every frame and the bounding sphere is never recomputed.
  points.frustumCulled = false;

  const flames = createFlames(tuning, look);
  const skidMarks = createSkidMarks(REAR_WHEELS.length, budget.skidSegments, look.rubber);
  const object = new THREE.Group();
  object.add(points, flames, skidMarks.object);

  const contact = new THREE.Vector3();

  /** World position where wheel `index` meets the ground. */
  const wheelContact = (pose: VehiclePose, car: THREE.Object3D, index: number): THREE.Vector3 => {
    const mount = mounts[index];
    const wheel = pose.wheels[index];
    if (!mount || !wheel) return contact.copy(car.position);
    return contact
      .set(mount.x, mount.y - wheel.suspensionLength - tuning.wheels.radius, mount.z)
      .applyQuaternion(car.quaternion)
      .add(car.position);
  };

  const emit = (at: THREE.Vector3, color: THREE.Color, life: number, spread: number, lift: number): void => {
    const particle = particles[nextParticle];
    if (!particle) return;
    positions.set([at.x, at.y + 0.1, at.z], nextParticle * 3);
    particle.life = life;
    particle.maxLife = life;
    particle.color = color;
    particle.velocity.set((random() - 0.5) * spread, lift * (0.4 + random() * 0.6), (random() - 0.5) * spread);
    nextParticle = (nextParticle + 1) % budget.particles;
  };

  const emitLandingDust = (pose: VehiclePose, car: THREE.Object3D): void => {
    const perWheel = Math.min(14, Math.round(pose.landingImpact * DUST_PER_IMPACT));
    for (let wheel = 0; wheel < mounts.length; wheel++) {
      const at = wheelContact(pose, car, wheel);
      for (let count = 0; count < perWheel; count++) emit(at, DUST_COLOR, DUST_LIFE, 7, 2.2);
    }
  };

  const emitTyreSmoke = (pose: VehiclePose, car: THREE.Object3D, frameSeconds: number): void => {
    if (pose.airborne || pose.slip < SMOKE_SLIP) {
      smokeDebt = 0;
      return;
    }
    smokeDebt += SMOKE_RATE * frameSeconds;
    while (smokeDebt >= 1) {
      smokeDebt -= 1;
      for (const wheel of REAR_WHEELS) emit(wheelContact(pose, car, wheel), SMOKE_COLOR, SMOKE_LIFE, 1.5, 1.4);
    }
  };

  /** Rear tyres leave rubber while the car drifts or slides hard, for as long as they touch the road. */
  const laySkidMarks = (pose: VehiclePose, car: THREE.Object3D): void => {
    const sliding = pose.drifting || pose.slip >= SMOKE_SLIP;
    REAR_WHEELS.forEach((wheel, trail) => {
      if (sliding && pose.wheels[wheel]?.inContact) skidMarks.lay(trail, wheelContact(pose, car, wheel));
      else skidMarks.lift(trail);
    });
  };

  const animateParticles = (frameSeconds: number): void => {
    points.visible = particles.some(({ life }) => life > 0);
    if (!points.visible) return;
    particles.forEach((particle, index) => {
      const alphaIndex = index * 4 + 3;
      if (particle.life <= 0) {
        colors[alphaIndex] = 0;
        return;
      }
      particle.life -= frameSeconds;
      // Air drag: puffs burst out and then hang. Integrated exactly, so a puff travels the same
      // distance at any frame rate.
      const decay = Math.exp(-PARTICLE_DRAG * frameSeconds);
      const travel = (1 - decay) / PARTICLE_DRAG;
      positions[index * 3] = (positions[index * 3] ?? 0) + particle.velocity.x * travel;
      positions[index * 3 + 1] = (positions[index * 3 + 1] ?? 0) + particle.velocity.y * travel;
      positions[index * 3 + 2] = (positions[index * 3 + 2] ?? 0) + particle.velocity.z * travel;
      particle.velocity.multiplyScalar(decay);
      colors.set([particle.color.r, particle.color.g, particle.color.b], index * 4);
      colors[alphaIndex] = Math.max(0, particle.life / particle.maxLife) * 0.55;
    });
    geometry.getAttribute("position").needsUpdate = true;
    geometry.getAttribute("color").needsUpdate = true;
  };

  return {
    object,
    update(pose, car, frameSeconds) {
      // Put back on the road, the car leaves no rubber on the way there.
      if (lastPlace && lastPlace.distanceTo(car.position) > MAX_TRAVEL_SPEED * frameSeconds + TRAVEL_SLACK) {
        REAR_WHEELS.forEach((_, trail) => skidMarks.lift(trail));
      }
      lastPlace = (lastPlace ?? new THREE.Vector3()).copy(car.position);

      // The first pose only sets the baseline: landings from before this view existed are not
      // replayed. Nor are those of another player's car heard of for the first time, which bring
      // a count of their own: that one has not been seen in the air.
      if (seenLandings !== null && pose.landings !== seenLandings && flown) emitLandingDust(pose, car);
      if (pose.landings !== seenLandings) flown = false;
      seenLandings = pose.landings;
      flown ||= pose.airborne;
      emitTyreSmoke(pose, car, frameSeconds);
      laySkidMarks(pose, car);
      animateParticles(frameSeconds);

      flames.visible = pose.boosting;
      if (pose.boosting) {
        flames.position.copy(car.position);
        flames.quaternion.copy(car.quaternion);
        // Flicker in length only, driven by time: one random draw per frame would make it depend
        // on the frame rate.
        flameClock += frameSeconds;
        // Each cone is scaled on its own, around its base: scaling the group would also stretch the
        // offset to the exhaust and pull the flames off the car.
        const length = 1 + 0.2 * Math.sin(flameClock * 61) + 0.1 * Math.sin(flameClock * 97);
        for (const flame of flames.children) flame.scale.z = length;
      }
    },
    clear() {
      for (const particle of particles) particle.life = 0;
      smokeDebt = 0;
      // The count of the moment jumped to is not a landing that happens now.
      seenLandings = null;
      flown = false;
      lastPlace = null;
      skidMarks.clear();
    },
  };
}
