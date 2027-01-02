import type { Vec3 } from "../physics/math";
import type { Terrain } from "../track/ground";

/** How often the line from one to the other is checked, metres: a cell of the land is four across. */
const STEP = 3;

/** Whether the land leaves a clear line between two points, a camera and what it films. */
export function seesOver({ surfaceAt }: Terrain, from: Vec3, to: Vec3): boolean {
  const steps = Math.ceil(Math.hypot(to.x - from.x, to.z - from.z) / STEP);
  for (let step = 1; step < steps; step++) {
    const share = step / steps;
    const [x, z] = [from.x + (to.x - from.x) * share, from.z + (to.z - from.z) * share];
    if (surfaceAt(x, z) > from.y + (to.y - from.y) * share) return false;
  }
  return true;
}
