import * as THREE from "three";

export interface SkidMarks {
  readonly object: THREE.Object3D;
  /** Extends the mark of `trail` to a new point. The first call after `lift` only starts a new mark. */
  lay(trail: number, at: THREE.Vector3): void;
  /** The tyre of `trail` has stopped marking: the next `lay` starts a new mark. */
  lift(trail: number): void;
  clear(): void;
}

/** Marks are a ring of quads: once it is full the oldest rubber is the first to go. */
const MAX_SEGMENTS = 900;
/** A new segment is only laid after this much travel, metres, so the ring lasts whatever the frame rate. */
const MIN_SEGMENT_LENGTH = 0.35;
/** Height above the contact point, metres. With the polygon offset it keeps the mark from fighting the road. */
const LIFT = 0.03;
/** Half the width of the rubber a tyre leaves, metres. */
const HALF_WIDTH = 0.13;
const VERTICES_PER_SEGMENT = 6;

interface Trail {
  left: THREE.Vector3;
  right: THREE.Vector3;
  centre: THREE.Vector3;
  marking: boolean;
  /** `left` and `right` hold the end of the last segment. False for a mark that is only a starting point. */
  hasEdge: boolean;
}

/** Dark rubber left on the road by sliding tyres, one independent trail per tyre. */
export function createSkidMarks(trailCount: number): SkidMarks {
  const positions = new Float32Array(MAX_SEGMENTS * VERTICES_PER_SEGMENT * 3);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  const mesh = new THREE.Mesh(
    geometry,
    new THREE.MeshBasicMaterial({
      color: 0x0c0c0d,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    }),
  );
  // Segments are written anywhere on the track and the bounding sphere is never recomputed.
  mesh.frustumCulled = false;

  const trails: Trail[] = Array.from({ length: trailCount }, () => ({
    left: new THREE.Vector3(),
    right: new THREE.Vector3(),
    centre: new THREE.Vector3(),
    marking: false,
    hasEdge: false,
  }));
  let nextSegment = 0;
  const left = new THREE.Vector3();
  const right = new THREE.Vector3();
  const across = new THREE.Vector3();

  const writeSegment = (trail: Trail): void => {
    const corners = [trail.left, trail.right, left, trail.right, right, left];
    corners.forEach((corner, index) => {
      positions.set([corner.x, corner.y, corner.z], (nextSegment * VERTICES_PER_SEGMENT + index) * 3);
    });
    nextSegment = (nextSegment + 1) % MAX_SEGMENTS;
    geometry.getAttribute("position").needsUpdate = true;
  };

  return {
    object: mesh,
    lay(index, at) {
      const trail = trails[index];
      if (!trail) return;
      if (!trail.marking) {
        trail.centre.copy(at);
        trail.marking = true;
        trail.hasEdge = false;
        return;
      }
      if (trail.centre.distanceTo(at) < MIN_SEGMENT_LENGTH) return;

      // Across the direction of travel, not across the car: a tyre going sideways still leaves
      // a mark as wide as itself.
      across.set(at.z - trail.centre.z, 0, trail.centre.x - at.x).setLength(HALF_WIDTH);
      if (!trail.hasEdge) {
        trail.left.copy(trail.centre).add(across).setY(trail.centre.y + LIFT);
        trail.right.copy(trail.centre).sub(across).setY(trail.centre.y + LIFT);
      }
      left.copy(at).add(across).setY(at.y + LIFT);
      right.copy(at).sub(across).setY(at.y + LIFT);
      writeSegment(trail);
      trail.left.copy(left);
      trail.right.copy(right);
      trail.centre.copy(at);
      trail.hasEdge = true;
    },
    lift(index) {
      const trail = trails[index];
      if (trail) trail.marking = false;
    },
    clear() {
      positions.fill(0);
      geometry.getAttribute("position").needsUpdate = true;
      nextSegment = 0;
      for (const trail of trails) trail.marking = false;
    },
  };
}
