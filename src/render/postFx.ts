import * as THREE from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";

export interface PostFx {
  /** Draws the scene through the whole chain to the canvas. */
  render(camera: THREE.Camera): void;
  /** Device pixels per CSS pixel. Takes effect at the next `setSize`. */
  setPixelRatio(ratio: number): void;
  /** Sizes the chain to the canvas, in CSS pixels. */
  setSize(width: number, height: number): void;
}

/** Only what is brighter than white blooms: the sun, its glints on the paint, the brake lights. */
const BLOOM = { strength: 0.22, radius: 0.6, threshold: 1.15 };
const MSAA_SAMPLES = 4;

/**
 * The last pass, on the finished picture: a grade that warms the highlights and cools the
 * shadows, a vignette and a little grain. It runs after tone mapping, in display colours, so its
 * numbers mean what they look like.
 */
const GRADE_SHADER = {
  uniforms: {
    tDiffuse: { value: null },
    seed: { value: 0 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float seed;
    varying vec2 vUv;

    const vec3 LUMA = vec3(0.2126, 0.7152, 0.0722);
    const vec3 SHADOW_TINT = vec3(0.93, 0.99, 1.09);
    const vec3 HIGHLIGHT_TINT = vec3(1.07, 1.0, 0.9);
    const float SATURATION = 1.12;
    const float CONTRAST = 1.07;
    const float VIGNETTE = 0.3;
    const float GRAIN = 0.028;

    float hash(vec2 p) {
      return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453);
    }

    void main() {
      vec4 source = texture2D(tDiffuse, vUv);
      float luma = dot(source.rgb, LUMA);
      vec3 color = source.rgb * mix(SHADOW_TINT, HIGHLIGHT_TINT, smoothstep(0.05, 0.75, luma));
      color = mix(vec3(dot(color, LUMA)), color, SATURATION);
      color = (color - 0.5) * CONTRAST + 0.5;

      vec2 fromCentre = (vUv - 0.5) * vec2(1.0, 0.85);
      color *= 1.0 - VIGNETTE * smoothstep(0.3, 0.8, length(fromCentre));
      color += (hash(vUv * 1000.0 + seed) - 0.5) * GRAIN;

      gl_FragColor = vec4(clamp(color, 0.0, 1.0), source.a);
    }
  `,
};

/**
 * Renders the scene through bloom, tone mapping and the final grade. The scene is drawn into a
 * float target so that bright things stay brighter than white until the bloom has seen them;
 * tone mapping and the display colour space are applied once, by the output pass.
 */
export function createPostFx(renderer: THREE.WebGLRenderer, scene: THREE.Scene): PostFx {
  const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: MSAA_SAMPLES });
  const composer = new EffectComposer(renderer, target);
  const scenePass = new RenderPass(scene, new THREE.PerspectiveCamera());
  const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), BLOOM.strength, BLOOM.radius, BLOOM.threshold);
  const grade = new ShaderPass(GRADE_SHADER);
  composer.setPixelRatio(renderer.getPixelRatio());
  composer.addPass(scenePass);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());
  composer.addPass(grade);

  let frame = 0;
  const seed = grade.uniforms.seed;
  if (!seed) throw new Error("The grade pass lost its seed uniform");

  return {
    render(camera) {
      scenePass.camera = camera;
      // A new grain pattern every frame, from a short cycle: grain that stands still reads as dirt on the lens.
      frame = (frame + 1) % 64;
      seed.value = frame * 0.37;
      composer.render();
    },
    setPixelRatio(ratio) {
      composer.setPixelRatio(ratio);
    },
    setSize(width, height) {
      composer.setSize(width, height);
    },
  };
}
