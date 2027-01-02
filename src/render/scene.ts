import * as THREE from "three";
import { Sky } from "three/addons/objects/Sky.js";
import type { Level } from "../level/level";
import { arenaBoxRotation, type ArenaBox } from "../physics/arena";
import type { GraphicsQuality } from "../settings/settings";
import { drawDistance } from "./drawDistance";
import { createLandView } from "./landView";
import { createRearMirror, type CanvasArea } from "./mirror";
import { createPostFx } from "./postFx";
import { createGrassMaterial } from "./surfaces";
import { createTrackView } from "./trackView";
import { loadForest, type Forest } from "./trees";
import { placeTufts } from "./tuftPlacement";
import { loadTufts, type TuftField } from "./tufts";
import { placeTrees } from "./woods";

export interface LevelView {
  readonly scene: THREE.Scene;
  /** Draws the scene from `camera`, through the post-processing chain. */
  render(camera: THREE.Camera): void;
  /** Draws the rear-view mirror of `car` over a part of the picture. Call after `render`. */
  renderMirror(car: THREE.Object3D, area: CanvasArea): void;
  /** Matches the drawing buffer to the canvas size. Returns the new aspect ratio. */
  resize(): number;
  /**
   * Trades sharpness for speed: on "low" the picture is drawn at one device pixel per CSS pixel
   * and the shadow map is a quarter of the size. Call `resize` afterwards.
   */
  setQuality(quality: GraphicsQuality): void;
  /**
   * Keeps the shadow-casting light, its shadow map, the sky and the trees drawn in full centred on
   * `target`: the car, not the camera, which in a replay films it from far away through a long lens.
   */
  followWithSun(target: THREE.Vector3): void;
}

/** Haze at the horizon of the evening sky: the fog fades the ground into it. */
const HAZE_COLOR = 0xd3a27a;
/**
 * Where the sun is, as a direction from the scene: low in the sky, ahead and to the left of the
 * start straight, so the first thing the driver sees is the road running into the evening light.
 */
/**
 * Just above the steepest banking of the circuit (9 degrees): lower, and whole corners lose the
 * sun. Not much higher either: the sky brightens fast as the sun climbs and washes the picture out.
 */
const SUN_ELEVATION = THREE.MathUtils.degToRad(11);
const SUN_AZIMUTH = THREE.MathUtils.degToRad(38);
const SUN_DIRECTION = new THREE.Vector3().setFromSphericalCoords(1, Math.PI / 2 - SUN_ELEVATION, SUN_AZIMUTH);
/** Distance of the shadow light from the car. Far enough to clear the trees it shines through. */
const SUN_DISTANCE = 140;
/** Side of the sky box, metres. Inside the camera's far plane; the sky is kept centred on the car. */
const SKY_SIZE = 1000;
/** The visible sun sits inside the sky box, a degree and a half across, in a glow some twenty degrees wide. */
const SUN_DISC_DISTANCE = 440;
const SUN_DISC_RADIUS = 6;
const SUN_GLOW_RADIUS = 80;
const EXPOSURE = 0.62;
/** Brightest the sky may be, in scene units where 1 is white before exposure. */
const SKY_MAX_BRIGHTNESS = 1.8;
const GRID_CELL_METRES = 10;
/** Furthest the fog lets the eye reach, metres. Never beyond the edge of the ground, which it hides. */
const MAX_VIEW_DISTANCE = 620;
/** Fog starts at this fraction of the view distance. */
const FOG_START = 0.42;
const SHADOW_RANGE = 55;
const SHADOW_MAP_SIZE: Record<GraphicsQuality, number> = { high: 4096, low: 2048 };
/**
 * Device pixels drawn per CSS pixel, at most. With the multisampling, 1.5 is hard to tell from the
 * full 2 of a dense display, and it draws little more than half the pixels.
 */
const MAX_PIXEL_RATIO: Record<GraphicsQuality, number> = { high: 1.5, low: 1 };
/** Two directions across the light, to measure positions the way the shadow map does. */
const LIGHT_RIGHT = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), SUN_DIRECTION).normalize();
const LIGHT_UP = new THREE.Vector3().crossVectors(SUN_DIRECTION, LIGHT_RIGHT).normalize();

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
      : createGrassMaterial();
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

function createSunLight(): THREE.DirectionalLight {
  const sun = new THREE.DirectionalLight(0xffc98f, 3.4);
  sun.castShadow = true;
  sun.shadow.mapSize.setScalar(SHADOW_MAP_SIZE.high);
  sun.shadow.camera.left = -SHADOW_RANGE;
  sun.shadow.camera.right = SHADOW_RANGE;
  sun.shadow.camera.top = SHADOW_RANGE;
  sun.shadow.camera.bottom = -SHADOW_RANGE;
  sun.shadow.camera.near = 1;
  sun.shadow.camera.far = SUN_DISTANCE * 2;
  // The ground casts shadows too and the sun grazes it: these keep it from shading itself in
  // stripes, and are as small as that allows so that shadows stay attached to what casts them.
  sun.shadow.bias = -0.0002;
  sun.shadow.normalBias = 0.03;
  return sun;
}

/** The evening sky: a shader on the inside of a large box, with the sun's disc where the light comes from. */
function createSky(): Sky {
  const sky = new Sky();
  sky.scale.setScalar(SKY_SIZE);
  const { uniforms } = sky.material;
  const set = (name: string, value: number): void => {
    const uniform = uniforms[name];
    if (!uniform) throw new Error(`The sky shader has no "${name}" uniform`);
    uniform.value = value;
  };
  set("rayleigh", 2.4);
  set("mieCoefficient", 0.007);
  set("mieDirectionalG", 0.9);
  set("cloudCoverage", 0.45);
  set("cloudDensity", 0.5);
  const sunPosition = uniforms.sunPosition;
  if (!sunPosition) throw new Error('The sky shader has no "sunPosition" uniform');
  (sunPosition.value as THREE.Vector3).copy(SUN_DIRECTION);

  // The shader's own disc is off: capped like the rest of the sky it would be a pale blot, and in
  // the environment map it would light everything a second time. `createSun` draws the visible one.
  const sunDisc = uniforms.showSunDisc;
  if (!sunDisc) throw new Error('The sky shader has no "showSunDisc" uniform');
  sunDisc.value = 0;

  // Around the sun the sky is many times brighter than white. Left like that, the bloom spreads
  // it over the whole picture, so the sky is capped and only our own sun is allowed to bloom.
  const output = "gl_FragColor = vec4( texColor, 1.0 );";
  if (!sky.material.fragmentShader.includes(output)) throw new Error("The sky shader's output line has changed");
  sky.material.fragmentShader = sky.material.fragmentShader.replace(
    output,
    // Scaled down as a whole, not channel by channel: a clipped colour would turn white.
    `gl_FragColor = vec4( texColor * min( 1.0, ${SKY_MAX_BRIGHTNESS.toFixed(2)} / max( texColor.r, max( texColor.g, texColor.b ) ) ), 1.0 );`,
  );
  // Drawn first, whatever order the materials were created in: the sun goes on top of it.
  sky.renderOrder = -2;
  return sky;
}

/** A white dot fading to nothing at the edge: the falloff of the glow around the sun. */
function createGlowTexture(): THREE.Texture {
  const size = 128;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("2D canvas context unavailable: cannot build the sun glow texture");
  const gradient = context.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  gradient.addColorStop(0, "rgba(255, 255, 255, 1)");
  gradient.addColorStop(0.25, "rgba(255, 255, 255, 0.35)");
  gradient.addColorStop(1, "rgba(255, 255, 255, 0)");
  context.fillStyle = gradient;
  context.fillRect(0, 0, size, size);
  return new THREE.CanvasTexture(canvas);
}

/**
 * The sun one sees: a disc far brighter than white, which the bloom spreads, inside a wide soft
 * glow. They are the only things in the sky allowed to be that bright.
 */
function createSun(): THREE.Group {
  const disc = new THREE.Mesh(
    new THREE.CircleGeometry(SUN_DISC_RADIUS, 32),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(40, 22, 8), fog: false, depthWrite: false }),
  );
  const glow = new THREE.Mesh(
    new THREE.PlaneGeometry(SUN_GLOW_RADIUS * 2, SUN_GLOW_RADIUS * 2),
    new THREE.MeshBasicMaterial({
      map: createGlowTexture(),
      color: new THREE.Color(2.2, 1.3, 0.6),
      blending: THREE.AdditiveBlending,
      transparent: true,
      fog: false,
      depthWrite: false,
    }),
  );
  disc.renderOrder = -1;
  glow.renderOrder = -1;

  const sun = new THREE.Group().add(glow, disc);
  sun.position.copy(SUN_DIRECTION).multiplyScalar(SUN_DISC_DISTANCE);
  sun.lookAt(0, 0, 0);
  return sun;
}

/** Reflections and ambient light taken from the sky itself, so paint and glass show the evening. */
function createEnvironment(renderer: THREE.WebGLRenderer, sky: Sky): THREE.Texture {
  const pmrem = new THREE.PMREMGenerator(renderer);
  // Borrowed for the capture: adding the sky to the real scene afterwards takes it back out of this one.
  const skyOnly = new THREE.Scene().add(sky);
  const environment = pmrem.fromScene(skyOnly, 0, 0.1, SKY_SIZE * 2).texture;
  pmrem.dispose();
  return environment;
}

/** Builds the renderer and the visual side of a level, from the same data as its physics world. */
export function createLevelView(canvas: HTMLCanvasElement, level: Level): LevelView {
  // No antialiasing on the canvas itself: the scene is drawn into the post chain's own
  // multisampled target, and the canvas only ever receives the finished picture.
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, MAX_PIXEL_RATIO.high));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = EXPOSURE;

  const scene = new THREE.Scene();
  const viewDistance = Math.min(MAX_VIEW_DISTANCE, level.ground.halfSize);
  scene.fog = new THREE.Fog(HAZE_COLOR, viewDistance * FOG_START, viewDistance);

  const sky = createSky();
  scene.environment = createEnvironment(renderer, sky);
  // The sky box is scaled, so the disc cannot be its child: both ride on a rig that follows the car.
  const skyRig = new THREE.Group().add(sky, createSun());
  scene.environmentIntensity = 0.55;

  const sun = createSunLight();
  // The sky lights the scene through the environment map; this only lifts the shadows a little.
  scene.add(skyRig, new THREE.HemisphereLight(0xbcd0ff, 0x6b5238, 0.45), sun, sun.target);
  const terrain = level.land?.terrain ?? null;
  scene.add(level.track && terrain ? createLandView(level.track, level.land.heightAt, terrain, new THREE.Color(HAZE_COLOR)) : createGround(level.ground));
  for (const box of level.boxes) scene.add(createArenaBox(box));
  let forest: Forest | null = null;
  let tufts: TuftField | null = null;
  if (level.track) {
    scene.add(createTrackView(level.track, level.land, level.trackside));
    // The game does not wait for the trees, and is playable without them.
    loadForest(renderer, placeTrees(level.track, level.land), {
      direction: SUN_DIRECTION,
      halfWidth: SHADOW_RANGE,
      halfLength: SUN_DISTANCE,
    })
      .then((loaded) => {
        forest = loaded;
        scene.add(loaded.object);
      })
      .catch((error: unknown) => console.error("Trees not loaded, driving without them", error));
    loadTufts(placeTufts(level.track, level.land))
      .then((loaded) => {
        tufts = loaded;
        scene.add(loaded.object);
      })
      .catch((error: unknown) => console.error("Grass tufts not loaded, driving without them", error));
  }

  const postFx = createPostFx(renderer, scene);
  const mirror = createRearMirror(renderer, scene, drawDistance(level.land));

  return {
    scene,
    render(camera) {
      tufts?.update(camera.position);
      postFx.render(camera);
    },
    renderMirror(car, area) {
      // Too small to be seen in there, and there are many of them.
      if (tufts) tufts.object.visible = false;
      mirror.render(car, area);
      if (tufts) tufts.object.visible = true;
    },
    setQuality(quality) {
      const ratio = Math.min(window.devicePixelRatio, MAX_PIXEL_RATIO[quality]);
      renderer.setPixelRatio(ratio);
      postFx.setPixelRatio(ratio);
      if (sun.shadow.mapSize.x === SHADOW_MAP_SIZE[quality]) return;
      sun.shadow.mapSize.setScalar(SHADOW_MAP_SIZE[quality]);
      // The map is only allocated when there is none: drop the old one to get one of the new size.
      sun.shadow.map?.dispose();
      sun.shadow.map = null;
    },
    resize() {
      const width = canvas.clientWidth;
      const height = canvas.clientHeight;
      renderer.setSize(width, height, false);
      postFx.setSize(width, height);
      return width / Math.max(height, 1);
    },
    followWithSun(target) {
      // The shadow map moves with the car. Moved by whole texels only, a shadow's edge lands on
      // the same texels every frame and does not crawl as the car drives.
      const texel = (SHADOW_RANGE * 2) / sun.shadow.mapSize.x;
      const right = Math.round(target.dot(LIGHT_RIGHT) / texel) * texel;
      const up = Math.round(target.dot(LIGHT_UP) / texel) * texel;
      sun.target.position
        .copy(SUN_DIRECTION)
        .multiplyScalar(target.dot(SUN_DIRECTION))
        .addScaledVector(LIGHT_RIGHT, right)
        .addScaledVector(LIGHT_UP, up);
      sun.position.copy(sun.target.position).addScaledVector(SUN_DIRECTION, SUN_DISTANCE);
      // The sky shader works out directions from the camera to the box: the box has to travel with it.
      // Up and down a hill too, or from the top the horizon and the sun would be too low.
      skyRig.position.set(target.x, terrain ? target.y : 0, target.z);
      forest?.update(target);
    },
  };
}
