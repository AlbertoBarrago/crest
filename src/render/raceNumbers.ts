import * as THREE from "three";
import { surface, type Loft, type Spot } from "./loft";

/** A flat drawing laid on the bodywork: where a point of it goes, `right` and `up` as read from outside the car, metres. */
export type Canvas = (right: number, up: number) => Spot;

const mirrored = ({ position, normal }: Spot): Spot => ({ position: position.setX(-position.x), normal: normal.setX(-normal.x) });

/** On the side of the car, around a height at a place along it. Read from the left of the car what is ahead is on the left. */
export const onSide = (hull: Pick<Loft<string>, "atHeight">, side: 1 | -1, z: number, y: number): Canvas => (right, up) => {
  const spot = hull.atHeight(z - side * right, y + up);
  return side > 0 ? spot : mirrored(spot);
};

/** On top of the car, on its centre line, for who stands ahead of it and looks back. */
export const onTop = (hull: Pick<Loft<string>, "atWidth">, z: number): Canvas => (right, up) => {
  const spot = hull.atWidth(z - up, Math.abs(right));
  return right >= 0 ? spot : mirrored(spot);
};

/** How far above the paint a drawing lies, metres. */
const LIFT = 0.004;

type Point = readonly [number, number];

/** A filled circle, with enough points inside of it to follow the bodywork, and the whole of a picture across it. */
export function disc(canvas: Canvas, radius: number, rings = 5, spokes = 24): THREE.BufferGeometry {
  const points: Point[] = [[0, 0]];
  const indices: number[] = [];
  for (let ring = 1; ring <= rings; ring++) {
    for (let spoke = 0; spoke < spokes; spoke++) {
      const angle = (spoke / spokes) * Math.PI * 2;
      points.push([(Math.cos(angle) * ring) / rings, (Math.sin(angle) * ring) / rings]);
      const [here, next] = [1 + (ring - 1) * spokes + spoke, 1 + (ring - 1) * spokes + ((spoke + 1) % spokes)];
      if (ring === 1) indices.push(0, here, next);
      else indices.push(here - spokes, here, next, here - spokes, next, next - spokes);
    }
  }
  const spots = points.map(([right, up]) => canvas(right * radius, up * radius));
  const geometry = surface(
    spots.flatMap(({ position, normal }) => position.clone().addScaledVector(normal, LIFT).toArray()),
    indices,
    spots.flatMap(({ normal }) => normal.toArray()),
  );
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(points.flatMap(([right, up]) => [(right + 1) / 2, (up + 1) / 2]), 2));
  return geometry;
}

/** Part of an ellipse, angles in degrees, counter-clockwise from the right. */
const arc = (x: number, y: number, rx: number, ry: number, from: number, to: number): Point[] => {
  const steps = Math.ceil(Math.abs(to - from) / 15);
  return Array.from({ length: steps + 1 }, (_, step) => {
    const angle = ((from + ((to - from) * step) / steps) * Math.PI) / 180;
    return [x + rx * Math.cos(angle), y + ry * Math.sin(angle)];
  });
};

/** Digits as the lines a brush would paint, in a box one wide and 1.6 high. */
const DIGITS: readonly (readonly Point[])[][] = [
  [arc(0.5, 0.8, 0.36, 0.66, 90, 450)],
  [[[0.22, 1.16], [0.56, 1.44], [0.56, 0]]],
  [[...arc(0.5, 1.06, 0.36, 0.4, 165, -35), [0.14, 0.14], [0.92, 0.14]]],
  [arc(0.48, 1.1, 0.34, 0.36, 150, -90), arc(0.48, 0.48, 0.38, 0.36, 90, -150)],
  [[[0.7, 0], [0.7, 1.4], [0.1, 0.46], [1, 0.46]]],
  [[[0.86, 1.46], [0.24, 1.46], [0.18, 0.84], ...arc(0.48, 0.52, 0.38, 0.4, 110, -150)]],
  [[[0.74, 1.46], [0.34, 0.98], ...arc(0.5, 0.5, 0.36, 0.38, 165, 525)]],
  [[[0.1, 1.46], [0.88, 1.46], [0.4, 0]]],
  [arc(0.5, 1.12, 0.31, 0.33, 90, 450), arc(0.5, 0.48, 0.37, 0.36, 90, 450)],
  [[[0.26, 0.14], [0.66, 0.62], ...arc(0.5, 1.1, 0.36, 0.38, -15, 345)]],
];
const DIGIT_HEIGHT = 1.6;
const DIGIT_STEP = 1.14;
const BRUSH = 0.25;

/** Side of the picture of a number, pixels. */
const SIZE = 128;
const WHITE = [238, 238, 234] as const;
const INK = [20, 22, 27] as const;

/** The straight pieces of some lines, each as x, y, dx, dy: flat, because every pixel goes through them all. */
const piecesOf = (lines: readonly (readonly Point[])[]): Float64Array =>
  Float64Array.from(lines.flatMap((line) => line.slice(1).flatMap(([x, y], index) => {
    const [fromX, fromY] = line[index] ?? [0, 0];
    return [fromX, fromY, x - fromX, y - fromY];
  })));

/** Distance from a point to the nearest of them. */
function distanceTo(pieces: Float64Array, x: number, y: number): number {
  let nearest = Infinity;
  for (let at = 0; at < pieces.length; at += 4) {
    const [dx, dy] = [pieces[at + 2] as number, pieces[at + 3] as number];
    const [fromX, fromY] = [x - (pieces[at] as number), y - (pieces[at + 1] as number)];
    const share = Math.min(1, Math.max(0, (fromX * dx + fromY * dy) / (dx * dx + dy * dy)));
    const [awayX, awayY] = [fromX - dx * share, fromY - dy * share];
    nearest = Math.min(nearest, awayX * awayX + awayY * awayY);
  }
  return Math.sqrt(nearest);
}

/** The picture of a race number: dark on a white roundel with a dark edge, which stands out from any paint. */
export function numberPicture(number: number): THREE.DataTexture {
  const digits = Array.from(number.toString(), Number);
  // The roundel has a radius of one.
  const size = (digits.length > 1 ? 1.06 : 1.25) / DIGIT_HEIGHT;
  const wide = ((digits.length - 1) * DIGIT_STEP + 1) * size;
  const pieces = piecesOf(digits.flatMap((digit, index) =>
    (DIGITS[digit] ?? []).map((line) => line.map(([x, y]): Point => [(x + index * DIGIT_STEP) * size - wide / 2, (y - DIGIT_HEIGHT / 2) * size])),
  ));
  const pixel = 2 / SIZE;
  const bytes = new Uint8Array(SIZE * SIZE * 4);
  for (let row = 0; row < SIZE; row++) {
    for (let column = 0; column < SIZE; column++) {
      const [x, y] = [(column + 0.5) * pixel - 1, (row + 0.5) * pixel - 1];
      // How far inside the ink, which fades over a pixel.
      const inked = Math.max((BRUSH * size) / 2 - distanceTo(pieces, x, y), Math.hypot(x, y) - 0.9);
      const share = THREE.MathUtils.clamp(inked / pixel + 0.5, 0, 1);
      bytes.set([...WHITE.map((white, channel) => white + ((INK[channel] ?? 0) - white) * share), 255], (row * SIZE + column) * 4);
    }
  }
  const texture = new THREE.DataTexture(bytes, SIZE, SIZE);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}
