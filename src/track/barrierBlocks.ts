import type { Vec3 } from "../physics/math";
import { RAIL_END, type Barrier, type Trackside } from "./trackside";

/** A solid upright block beside the road: the eight corners of a convex shape. */
export type BarrierBlock = Vec3[];

/** How a kind of barrier stops a car, metres. */
interface Stopper {
  /** How far its face stands out from the barrier's line, towards the road. */
  face: number;
  /** Height of what is seen, above the ground or above the raised foot of a rail. */
  height: number;
}

const RAIL: Stopper = { face: 0.1, height: 0.88 };
const WALL: Stopper = { face: 0.2, height: 1 };
const TYRES: Stopper = { face: 0.33, height: 1.07 };
/**
 * Blocks are this much taller than what is seen, like a catch fence. A car that met only a low rail
 * would trip over it, and one that slides up a banked corner at speed would fly over the top.
 */
const EXTRA_HEIGHT = 8;
/** And they go this far into the ground, which slopes under them. */
const SUNK = 1;
/**
 * A block runs on for as long as its straight face stays this close to the barrier, metres. Every
 * seam between two blocks is a chance for a car to catch on it: few long blocks beat many short ones.
 */
const FIT = 0.04;
/**
 * Where the barrier curves around the road, the face of a block runs on this far past its
 * neighbour's, metres, so that the seam lies behind both faces.
 */
const OVERLAP = 3;
/** Thickness of a block, away from the road: a car at top speed must not get through in one tick. */
const THICKNESS = 1.2;
/**
 * Seen from above a block is not a rectangle: its back is longer than its face by this much at each
 * end, metres. An end square to the road would stop dead any car sliding along the barrier, both
 * where a barrier begins and at every seam between two blocks. A slanted one turns it aside.
 */
const SLANT = 4;

interface FacePoint {
  x: number;
  z: number;
  bottom: number;
  top: number;
}

/** Distance from `point` to the straight line through `from` and `to`, seen from above. */
function offLine(point: FacePoint, from: FacePoint, to: FacePoint): number {
  const [dx, dz] = [to.x - from.x, to.z - from.z];
  return Math.abs((point.x - from.x) * dz - (point.z - from.z) * dx) / Math.hypot(dx, dz);
}

/** Splits a line into the fewest straight runs that stay close to it, each as its list of points. */
function straightRuns(line: FacePoint[]): FacePoint[][] {
  const runs: FacePoint[][] = [];
  let run: FacePoint[] = [];
  for (const point of line) {
    const [from, last] = [run[0], run[run.length - 1]];
    if (from && last && run.some((passed) => offLine(passed, from, point) > FIT)) {
      runs.push(run);
      run = [last];
    }
    run.push(point);
  }
  if (run.length > 1) runs.push(run);
  return runs;
}

function addBlocks({ side, points }: Barrier, { face, height }: Stopper, blocks: BarrierBlock[]): void {
  const line = points.map((point) => ({
    x: point.x + point.toRoad.x * face,
    z: point.z + point.toRoad.z * face,
    bottom: point.y - SUNK,
    top: point.y + point.rise + height + EXTRA_HEIGHT,
  }));
  const faces = straightRuns(line).flatMap((run) => {
    const [from, to] = [run[0], run[run.length - 1]];
    if (!from || !to) return [];
    const length = Math.hypot(to.x - from.x, to.z - from.z);
    const forward = { x: (to.x - from.x) / length, z: (to.z - from.z) / length };
    return [{ from, to, forward, bottom: Math.min(...run.map((point) => point.bottom)), top: Math.max(...run.map((point) => point.top)) }];
  });
  /** How far the faces on both sides of the seam after block `index` run on past it. */
  const overlapAfter = (index: number): number => {
    const [here, next] = [faces[index]?.forward, faces[index + 1]?.forward];
    if (!here || !next) return 0;
    // Positive for a turn to the left, which is towards the road for a barrier on its right.
    const turn = here.z * next.x - here.x * next.z;
    return turn * -side > 0 ? OVERLAP : 0;
  };

  faces.forEach(({ from, to, forward, bottom, top }, index) => {
    // Away from the road: to the left of a barrier on the left, to the right of one on the right.
    const away = { x: forward.z * side, z: -forward.x * side };
    const at = (end: FacePoint, along: number, out: number): { x: number; z: number } => ({
      x: end.x + forward.x * along + away.x * out,
      z: end.z + forward.z * along + away.z * out,
    });
    const [before, after] = [overlapAfter(index - 1), overlapAfter(index)];
    const outline = [at(from, -before, 0), at(to, after, 0), at(to, after + SLANT, THICKNESS), at(from, -before - SLANT, THICKNESS)];
    blocks.push([bottom, top].flatMap((y) => outline.map(({ x, z }) => ({ x, y, z }))));
  });
}

/**
 * What a car hits beside the road: a row of solid blocks along every guardrail, wall and row of
 * tyres. Boards are left out: a thin leg would stop a car for something hardly seen.
 */
export function buildBarrierBlocks({ guardrails, walls, tyres }: Trackside): BarrierBlock[] {
  const blocks: BarrierBlock[] = [];
  // The ends of a rail that dip into the ground stop nothing.
  for (const { side, points } of guardrails) addBlocks({ side, points: points.slice(RAIL_END, points.length - RAIL_END) }, RAIL, blocks);
  for (const wall of walls) addBlocks(wall, WALL, blocks);
  for (const { side, stacks } of tyres) addBlocks({ side, points: stacks }, TYRES, blocks);
  return blocks;
}
