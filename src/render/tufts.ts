import * as THREE from "three";
import { hash } from "../core/noise";
import { keepNormalsOnBackFaces } from "./trees";
import type { Tuft } from "./tuftPlacement";

export interface TuftField {
  readonly object: THREE.Object3D;
  /** Draws the tufts around `viewer`. Cheap to call every frame. */
  update(viewer: THREE.Vector3): void;
}

/** Tufts shrink to nothing between these distances from the camera, metres. */
const FADE_FROM = 45;
const FADE_TO = 75;
/** The tufts to draw are chosen again each time the viewer has moved this far, metres. */
const UPDATE_DISTANCE = 5;
/** Metres, of a tuft of size 1. */
const WIDTH = 0.95;
const HEIGHT = 0.46;

/** Two upright cards, crossed. The normals point up: the tufts are lit like the ground they stand on. */
function createTuftGeometry(): THREE.BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  for (const [x, z] of [[1, 0], [0, 1]] as const) {
    const first = positions.length / 3;
    for (const v of [0, 1]) {
      for (const u of [0, 1]) {
        const reach = (u - 0.5) * WIDTH;
        // Sunk a little, so that no tuft floats over uneven ground.
        positions.push(x * reach, v * HEIGHT - 0.04, z * reach);
        normals.push(0, 1, 0);
        uvs.push(u, v);
      }
    }
    indices.push(first, first + 1, first + 2, first + 1, first + 3, first + 2);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  return geometry;
}

function createTuftMaterial(map: THREE.Texture): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({ map, alphaTest: 0.35, alphaToCoverage: true, side: THREE.DoubleSide, roughness: 1 });
  keepNormalsOnBackFaces(material);
  const keepNormals = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    keepNormals.call(material, shader, renderer);
    const include = "#include <begin_vertex>";
    if (!shader.vertexShader.includes(include)) throw new Error("The standard material's shader has changed");
    shader.vertexShader = shader.vertexShader.replace(
      include,
      `${include}
      float tuftDistance = distance( ( modelMatrix * instanceMatrix * vec4( 0.0, 0.0, 0.0, 1.0 ) ).xyz, cameraPosition );
      transformed *= 1.0 - smoothstep( ${FADE_FROM.toFixed(1)}, ${FADE_TO.toFixed(1)}, tuftDistance );`,
    );
  };
  return material;
}

/** Loads the picture of a tuft and sets one at every place given, drawing only those near the viewer. */
export async function loadTufts(places: Tuft[]): Promise<TuftField> {
  const map = await new THREE.TextureLoader().loadAsync(`${import.meta.env.BASE_URL}textures/grass-tuft.webp`);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;

  const up = new THREE.Vector3(0, 1, 0);
  const planted = places.map(({ x, y, z, size, slope, seed }) => {
    const turn = new THREE.Quaternion().setFromAxisAngle(up, hash(seed + 1.1) * Math.PI);
    // Square to the land: upright on a slope, its lower side would hang in the air.
    if (slope) turn.premultiply(new THREE.Quaternion().setFromUnitVectors(up, new THREE.Vector3(-slope.x, 1, -slope.z).normalize()));
    // The blades were photographed darker than the lawn around them is drawn.
    const light = 1.45 + hash(seed + 5.5) * 0.7;
    return {
      x,
      z,
      matrix: new THREE.Matrix4().compose(
        new THREE.Vector3(x, y, z),
        turn,
        new THREE.Vector3(size, size * (0.75 + hash(seed + 2.2) * 0.5), size),
      ),
      shade: new THREE.Color(light * (0.95 + hash(seed + 4.4) * 0.3), light, light * 0.8),
    };
  });
  const mesh = new THREE.InstancedMesh(createTuftGeometry(), createTuftMaterial(map), planted.length);
  mesh.frustumCulled = false;
  mesh.receiveShadow = true;

  const chosenAt = new THREE.Vector3(Infinity, 0, Infinity);
  return {
    object: mesh,
    update(viewer) {
      if (Math.hypot(viewer.x - chosenAt.x, viewer.z - chosenAt.z) < UPDATE_DISTANCE) return;
      chosenAt.copy(viewer);
      let count = 0;
      for (const { x, z, matrix, shade } of planted) {
        if (Math.hypot(x - viewer.x, z - viewer.z) > FADE_TO + UPDATE_DISTANCE) continue;
        mesh.setMatrixAt(count, matrix);
        mesh.setColorAt(count++, shade);
      }
      mesh.count = count;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    },
  };
}
