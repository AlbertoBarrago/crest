import * as THREE from "three";

export interface ParticleKind {
  /** Seconds it lives. */
  life: number;
  color: THREE.Color;
  /** Opacity when new: it fades to nothing. */
  opacity: number;
}

export interface Particles {
  readonly object: THREE.Object3D;
  /** Adds one at `at`, going at `velocity`, m/s. Over the limit, it takes the place of the oldest. */
  emit(kind: ParticleKind, at: THREE.Vector3, velocity: THREE.Vector3): void;
  update(frameSeconds: number): void;
  clear(): void;
}

interface Particle {
  life: number;
  kind: ParticleKind | null;
  velocity: THREE.Vector3;
}

/**
 * Points that fly off and fade, all in one draw. `drag`, 1/s: their speed decays as exp(-drag * t).
 * `gravity`, m/s^2, pulls them down.
 */
export function createParticles(limit: number, material: THREE.Material, { drag, gravity }: { drag: number; gravity: number }): Particles {
  const positions = new Float32Array(limit * 3);
  const colors = new Float32Array(limit * 4);
  const particles: Particle[] = Array.from({ length: limit }, () => ({ life: 0, kind: null, velocity: new THREE.Vector3() }));
  let next = 0;

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute("color", new THREE.BufferAttribute(colors, 4));
  const points = new THREE.Points(geometry, material);
  // Particles move every frame and the bounding sphere is never recomputed.
  points.frustumCulled = false;

  return {
    object: points,
    emit(kind, at, velocity) {
      const particle = particles[next];
      if (!particle) return;
      at.toArray(positions, next * 3);
      particle.life = kind.life;
      particle.kind = kind;
      particle.velocity.copy(velocity);
      next = (next + 1) % limit;
    },
    update(frameSeconds) {
      points.visible = particles.some(({ life }) => life > 0);
      if (!points.visible) return;
      // Integrated exactly, so a particle travels the same distance at any frame rate.
      const decay = Math.exp(-drag * frameSeconds);
      const travel = (1 - decay) / drag;
      particles.forEach((particle, index) => {
        const { kind, velocity } = particle;
        const alphaIndex = index * 4 + 3;
        if (particle.life <= 0 || !kind) {
          colors[alphaIndex] = 0;
          return;
        }
        particle.life -= frameSeconds;
        // Under gravity the speed tends to that of a steady fall, and it is the rest that decays.
        const fall = -gravity / drag;
        positions[index * 3] = (positions[index * 3] ?? 0) + velocity.x * travel;
        positions[index * 3 + 1] = (positions[index * 3 + 1] ?? 0) + (velocity.y - fall) * travel + fall * frameSeconds;
        positions[index * 3 + 2] = (positions[index * 3 + 2] ?? 0) + velocity.z * travel;
        velocity.multiplyScalar(decay);
        velocity.y += fall * (1 - decay);
        colors.set([kind.color.r, kind.color.g, kind.color.b], index * 4);
        colors[alphaIndex] = Math.max(0, particle.life / kind.life) * kind.opacity;
      });
      geometry.getAttribute("position").needsUpdate = true;
      geometry.getAttribute("color").needsUpdate = true;
    },
    clear() {
      for (const particle of particles) particle.life = 0;
    },
  };
}
