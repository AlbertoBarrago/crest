import * as THREE from "three";
import { hash, loopNoise } from "./noise";

/**
 * A ring of hills around a place, far enough to be only a skyline. Without it the ground runs
 * flat to the horizon and the world reads as a table top.
 */
function createHillRing(radius: number, height: number, color: number, seed: number): THREE.Mesh {
  const segments = 160;
  const depth = radius * 0.45;
  const positions: number[] = [];
  const indices: number[] = [];
  for (let segment = 0; segment <= segments; segment++) {
    const turn = (segment / segments) * Math.PI * 2;
    const along = (segment / segments) * 24;
    const crest = height * (0.35 + 0.65 * (0.6 * loopNoise(along, 24, seed) + 0.4 * loopNoise(along * 3, 72, seed + 1)));
    const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
    // Foot, crest, and the far side falling away behind it.
    positions.push(cos * radius, 0, sin * radius);
    positions.push(cos * (radius + depth * 0.6), crest, sin * (radius + depth * 0.6));
    positions.push(cos * (radius + depth), crest * 0.5, sin * (radius + depth));
    if (segment === segments) continue;
    const row = segment * 3;
    // Wound to face up and inwards: the other way round the near slope is culled and the sky shows under the crest.
    indices.push(row, row + 3, row + 1, row + 1, row + 3, row + 4, row + 1, row + 4, row + 2, row + 2, row + 4, row + 5);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  // The distance fog would paint a hill this far away in one flat colour: its haze is in its colour instead.
  return new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color, roughness: 1, fog: false }));
}

/** Two ridges around a circle of the given centre and radius: a wooded one, and a higher, paler one behind. */
export function createHills(centre: { x: number; z: number }, radius: number): THREE.Group {
  const hills = new THREE.Group().add(
    createHillRing(radius + 220, 55, 0x5d6b4a, 1),
    createHillRing(radius + 420, 120, 0x8f8a78, 2),
  );
  hills.position.set(centre.x, 0, centre.z);
  return hills;
}

/** A canvas filled with fine grey-level noise around a base colour: the grain of a surface. */
function createGrainCanvas(size: number, base: [number, number, number], spread: number, seed: number): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("2D canvas context unavailable: cannot build a surface texture");
  const image = context.createImageData(size, size);
  for (let pixel = 0; pixel < size * size; pixel++) {
    const grain = (hash(pixel * 0.731 + seed) - 0.5) * spread;
    image.data[pixel * 4] = base[0] + grain;
    image.data[pixel * 4 + 1] = base[1] + grain;
    image.data[pixel * 4 + 2] = base[2] + grain;
    image.data[pixel * 4 + 3] = 255;
  }
  context.putImageData(image, 0, 0);
  return canvas;
}

function requireContext(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const context = canvas.getContext("2d");
  if (!context) throw new Error("2D canvas context unavailable: cannot build a surface texture");
  return context;
}

/** Metres of grass covered by one repeat of its texture: one light and one dark mowing stripe. */
export const GRASS_TILE = 14;

/** Mown grass: blades as grain, in two stripes of slightly different green. White-based, to be tinted by the material. */
export function createGrassTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = createGrainCanvas(size, [226, 232, 214], 46, 7);
  const context = requireContext(canvas);
  context.fillStyle = "rgba(20, 45, 10, 0.16)";
  context.fillRect(0, 0, size / 2, size);
  // Darker tufts, so the grain is not even.
  for (let tuft = 0; tuft < 90; tuft++) {
    context.fillStyle = `rgba(30, 50, 15, ${0.05 + hash(tuft + 0.2) * 0.1})`;
    context.beginPath();
    context.arc(hash(tuft) * size, hash(tuft + 0.5) * size, 3 + hash(tuft + 0.7) * 9, 0, Math.PI * 2);
    context.fill();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

/**
 * One tile of tarmac across the whole road: aggregate as grain, a band darkened by rubber where
 * cars drive, patches and seams, then the painted lines on top.
 */
export function createTarmacCanvas(kerbShare: number): HTMLCanvasElement {
  const size = 1024;
  const canvas = createGrainCanvas(size, [58, 60, 65], 34, 3);
  const context = requireContext(canvas);

  const rubber = context.createLinearGradient(0, 0, size, 0);
  rubber.addColorStop(0.12, "rgba(12, 12, 14, 0)");
  rubber.addColorStop(0.36, "rgba(12, 12, 14, 0.34)");
  rubber.addColorStop(0.64, "rgba(12, 12, 14, 0.34)");
  rubber.addColorStop(0.88, "rgba(12, 12, 14, 0)");
  context.fillStyle = rubber;
  context.fillRect(0, 0, size, size);

  // Long faint streaks along the road: tyre marks and wear.
  for (let streak = 0; streak < 46; streak++) {
    const x = size * (0.16 + hash(streak + 0.1) * 0.68);
    context.fillStyle = `rgba(8, 8, 10, ${0.04 + hash(streak + 0.3) * 0.09})`;
    context.fillRect(x, 0, 2 + hash(streak + 0.6) * 7, size);
  }
  // Lighter worn patches.
  for (let patch = 0; patch < 26; patch++) {
    context.fillStyle = `rgba(150, 150, 150, ${0.02 + hash(patch + 0.4) * 0.05})`;
    context.beginPath();
    context.ellipse(hash(patch) * size, hash(patch + 0.5) * size, 20 + hash(patch + 0.7) * 70, 30 + hash(patch + 0.9) * 120, 0, 0, Math.PI * 2);
    context.fill();
  }

  const kerbWidth = size * kerbShare;
  context.fillStyle = "rgba(226, 228, 226, 0.9)";
  context.fillRect(kerbWidth + 8, 0, 12, size);
  context.fillRect(size - kerbWidth - 20, 0, 12, size);
  // Centre dash over half the tile.
  context.fillRect(size / 2 - 6, 0, 12, size / 2);
  return canvas;
}
