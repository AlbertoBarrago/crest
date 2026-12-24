import * as THREE from "three";
import type { Level } from "../level/level";
import { arenaBoxRotation, type ArenaBox } from "../physics/arena";
import { createTrackView } from "./trackView";

export interface LevelView {
  readonly scene: THREE.Scene;
  readonly renderer: THREE.WebGLRenderer;
  /** Matches the drawing buffer to the canvas size. Returns the new aspect ratio. */
  resize(): number;
  /** Keeps the shadow-casting light, and so the shadow map, centred on `target`. */
  followWithSun(target: THREE.Vector3): void;
}

const SKY_COLOR = 0x9fc4e8;
const GRID_CELL_METRES = 10;
const GRASS_COLOR = 0x5f8f45;
/** Furthest the fog lets the eye reach, metres. Never beyond the edge of the ground, which it hides. */
const MAX_VIEW_DISTANCE = 620;
/** Fog starts at this fraction of the view distance. */
const FOG_START = 0.3;
const SUN_OFFSET = new THREE.Vector3(-30, 60, -20);
const SHADOW_RANGE = 45;

const BOX_COLORS: Record<ArenaBox["kind"], number> = { ramp: 0xe8862e, block: 0xd8433b };

/** Asphalt tile with painted grid lines: the passing lines are the main cue for speed on flat ground. */
function createGridTexture(groundHalfSize: number): THREE.Texture {
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("2D canvas context unavailable: cannot build the ground texture");

  context.fillStyle = "#3a3f47";
  context.fillRect(0, 0, size, size);
  context.strokeStyle = "#59606b";
  context.lineWidth = 6;
  context.strokeRect(0, 0, size, size);

  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.setScalar((groundHalfSize * 2) / GRID_CELL_METRES);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

function createGround({ halfSize, surface }: Level["ground"]): THREE.Mesh {
  const material =
    surface === "tarmac"
      ? new THREE.MeshStandardMaterial({ map: createGridTexture(halfSize), roughness: 0.95 })
      : new THREE.MeshStandardMaterial({ color: GRASS_COLOR, roughness: 1 });
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(halfSize * 2, halfSize * 2), material);
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  return ground;
}

function createArenaBox(box: ArenaBox): THREE.Mesh {
  const { halfExtents, position } = box;
  const mesh = new THREE.Mesh(
    new THREE.BoxGeometry(halfExtents.x * 2, halfExtents.y * 2, halfExtents.z * 2),
    new THREE.MeshStandardMaterial({ color: BOX_COLORS[box.kind], roughness: 0.8 }),
  );
  mesh.position.set(position.x, position.y, position.z);
  const rotation = arenaBoxRotation(box);
  mesh.quaternion.set(rotation.x, rotation.y, rotation.z, rotation.w);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

function createSun(): THREE.DirectionalLight {
  const sun = new THREE.DirectionalLight(0xfff2dd, 2.6);
  sun.castShadow = true;
  sun.shadow.mapSize.setScalar(2048);
  sun.shadow.camera.left = -SHADOW_RANGE;
  sun.shadow.camera.right = SHADOW_RANGE;
  sun.shadow.camera.top = SHADOW_RANGE;
  sun.shadow.camera.bottom = -SHADOW_RANGE;
  sun.shadow.camera.near = 1;
  sun.shadow.camera.far = 200;
  sun.shadow.bias = -0.0005;
  return sun;
}

/** Builds the renderer and the visual side of a level, from the same data as its physics world. */
export function createLevelView(canvas: HTMLCanvasElement, level: Level): LevelView {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(SKY_COLOR);
  const viewDistance = Math.min(MAX_VIEW_DISTANCE, level.ground.halfSize);
  scene.fog = new THREE.Fog(SKY_COLOR, viewDistance * FOG_START, viewDistance);

  const sun = createSun();
  scene.add(new THREE.HemisphereLight(0xcfe4ff, 0x4a4438, 1.3), sun, sun.target, createGround(level.ground));
  for (const box of level.boxes) scene.add(createArenaBox(box));
  if (level.track) scene.add(createTrackView(level.track));

  return {
    scene,
    renderer,
    resize() {
      const width = canvas.clientWidth;
      const height = canvas.clientHeight;
      renderer.setSize(width, height, false);
      return width / Math.max(height, 1);
    },
    followWithSun(target) {
      sun.target.position.copy(target);
      sun.position.copy(target).add(SUN_OFFSET);
    },
  };
}
