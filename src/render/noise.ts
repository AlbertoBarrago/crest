/** Hash of a number to [0, 1): scenery is placed the same way on every run. */
export function hash(seed: number): number {
  const value = Math.sin(seed * 127.1 + 311.7) * 43758.5453;
  return value - Math.floor(value);
}

const smooth = (t: number): number => t * t * (3 - 2 * t);

/** Smooth noise along one dimension, in [0, 1], repeating every `period` units. */
export function loopNoise(value: number, period: number, seed: number): number {
  const cell = Math.floor(value);
  const from = hash((((cell % period) + period) % period) + seed * 57);
  const to = hash(((((cell + 1) % period) + period) % period) + seed * 57);
  return from + (to - from) * smooth(value - cell);
}

/** Smooth noise over the plane, in [0, 1], with features about one unit across. */
export function planeNoise(x: number, y: number, seed: number): number {
  const [column, row] = [Math.floor(x), Math.floor(y)];
  const corner = (dx: number, dy: number): number => hash((column + dx) * 1.37 + (row + dy) * 91.73 + seed * 57);
  const across = smooth(x - column);
  const near = corner(0, 0) + (corner(1, 0) - corner(0, 0)) * across;
  const far = corner(0, 1) + (corner(1, 1) - corner(0, 1)) * across;
  return near + (far - near) * smooth(y - row);
}
