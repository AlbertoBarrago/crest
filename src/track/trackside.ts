import type { Vec3 } from "../physics/math";
import { bankBeside, shoulderLine } from "./bank";
import type { Ground } from "./ground";
import { bendAt } from "./mesh";
import type { Track } from "./track";

/** A place beside the road, on the surface of the bank. */
export interface TracksidePoint extends Vec3 {
  /** Horizontal unit vector from here towards the road. */
  toRoad: { x: number; z: number };
  /** The road's heading here, radians around +Y: 0 is +Z. */
  heading: number;
  /**
   * Metres to raise a rail or a board above the bank here, on longer posts: beside a high edge the
   * bank drops away, and at its own height the thing would be hidden from the road.
   */
  rise: number;
}

/** A barrier with no gaps along one side of the road, from first point to last. */
export interface Barrier {
  /** +1 on the left of the road, -1 on the right. */
  side: 1 | -1;
  points: TracksidePoint[];
}

/** Boards that count the metres down to a corner, and arrows that show which way it goes. */
export type BoardKind = "150" | "100" | "50" | "left" | "right";

export interface Board extends TracksidePoint {
  kind: BoardKind;
}

export interface TyreStack extends TracksidePoint {
  /** Which painted block of the wall the stack belongs to: blocks alternate in colour. */
  block: number;
}

/** An unbroken row of tyre stacks, standing in front of a guardrail. */
export interface TyreWall {
  side: 1 | -1;
  stacks: TyreStack[];
}

export interface Trackside {
  guardrails: Barrier[];
  walls: Barrier[];
  tyres: TyreWall[];
  boards: Board[];
}

/** Nothing beside the road. */
export const NO_TRACKSIDE: Trackside = { guardrails: [], walls: [], tyres: [], boards: [] };

/** Metres from the edge of the road. Everything stands clear of a raised kerb, and nearer than the trees. */
const TYRES_OUT = 1.7;
const RAIL_OUT = 2.5;
const WALL_OUT = 3.2;
/** Behind the guardrail. */
const BOARD_OUT = 3.4;
/** A raised thing stands as if on ground this far below the edge of the road, metres. */
const SIGHT_DROP = 0.35;
/** The nearest that anything stands to the edge of any stretch of road, metres. */
export const TRACKSIDE_MARGIN = 1.4;

/** Radius under which a bend is a corner, and under which it is tight enough for tyres, metres. */
const CORNER_RADIUS = 220;
const TIGHT_RADIUS = 115;
/** Points over which each end of a guardrail goes down into the ground. */
export const RAIL_END = 3;
/** Guardrails start this far before a corner and end this far after it, metres. */
const RAIL_LEAD = 24;
/** A road edge higher than this above the ground has a guardrail, corner or not, metres. */
const HIGH_EDGE = 4;
/**
 * With hills the height above the ground says nothing, the land goes up with the road: there is a
 * rail where the land lies lower than the edge of the road by more than `drop`, `out` metres from
 * it. The near one is a bank too steep to hold a car, the far one a hillside it would go on down.
 */
const DROPS = [
  { out: 12, drop: 2.2 },
  { out: 30, drop: 6 },
] as const;
/** Such a rail begins this far before the drop and ends this far after it, metres: its ends are buried, and stop nothing. */
const DROP_LEAD = 12;
/** The start straight is walled this far each way from the line, metres. */
const WALL_REACH = 60;
/** Barriers shorter than this are left out, metres. */
const MIN_BARRIER = 16;
const TYRE_SPACING = 0.68;
const TYRES_PER_BLOCK = 6;
const ARROW_SPACING = 18;
const COUNTDOWN = [150, 100, 50] as const;

const mix = (from: number, to: number, share: number): number => from + (to - from) * share;

/**
 * Splits a lap into its unbroken stretches of stations that satisfy `test`, each as a list of
 * station indexes in driving order. A stretch across the start line is one stretch, not two.
 */
function stretches(count: number, test: (index: number) => boolean): number[][] {
  const gap = Array.from({ length: count }, (_, index) => index).find((index) => !test(index));
  if (gap === undefined) return [Array.from({ length: count }, (_, index) => index)];
  const found: number[][] = [];
  let open: number[] | null = null;
  for (let step = 1; step <= count; step++) {
    const index = (gap + step) % count;
    if (!test(index)) open = null;
    else if (open) open.push(index);
    else found.push((open = [index]));
  }
  return found;
}

/**
 * Chooses what stands beside the road: guardrails outside the corners and wherever the road runs
 * high, tyres in front of them where a corner is tight, walls along the start straight, boards
 * before and around the corners. The barriers stop the car (`barrierBlocks.ts`), the boards do not.
 */
export function placeTrackside(track: Track, ground: Ground): Trackside {
  const { stations, spacing } = track;
  const count = stations.length;
  const wrap = (index: number): number => ((index % count) + count) % count;
  const steps = (metres: number): number => Math.round(metres / spacing);

  /** The place `out` metres from the road's edge, `along` stations into the lap: between two stations, as the bank is drawn. */
  const beside = (along: number, side: 1 | -1, out: number): TracksidePoint => {
    const from = stations[wrap(Math.floor(along))];
    const to = stations[wrap(Math.floor(along) + 1)];
    if (!from || !to) throw new Error("A track needs stations to have anything beside it");
    const share = along - Math.floor(along);
    const { edge, outward, heightAt } = bankBeside(track, wrap(Math.floor(along)), share, side, ground);
    const y = heightAt(out);
    return {
      x: edge.x + outward.x * out,
      y,
      z: edge.z + outward.z * out,
      toRoad: { x: -outward.x, z: -outward.z },
      heading: Math.atan2(mix(from.forward.x, to.forward.x, share), mix(from.forward.z, to.forward.z, share)),
      rise: Math.max(0, edge.y - SIGHT_DROP - y),
    };
  };
  /** False where another stretch of road passes so close that the thing would stand on it. */
  const isClear = ({ x, z }: TracksidePoint): boolean => {
    const clearance = track.width / 2 + TRACKSIDE_MARGIN;
    return stations.every(({ position }) => Math.hypot(position.x - x, position.z - z) >= clearance);
  };

  const bends = stations.map((_, index) => bendAt(track, index));
  const bend = (index: number): number => bends[wrap(index)] ?? 0;
  const barriers = (side: 1 | -1, out: number, test: (index: number) => boolean): Barrier[] =>
    stretches(count, (index) => test(index) && isClear(beside(index, side, out)))
      .filter((stretch) => stretch.length * spacing >= MIN_BARRIER)
      .map((stretch) => ({ side, points: stretch.map((index) => beside(index, side, out)) }));

  const isWalled = (index: number): boolean => Math.min(index, count - index) * spacing <= WALL_REACH;
  const fallsAway = (index: number, side: 1 | -1): boolean => {
    const { terrain } = ground;
    if (!terrain) {
      const station = stations[index];
      if (!station) return false;
      const { edge, foot } = shoulderLine(track, station, side, ground);
      return edge.y - foot.y > HIGH_EDGE;
    }
    for (let near = -steps(DROP_LEAD); near <= steps(DROP_LEAD); near++) {
      const { edge, outward } = bankBeside(track, wrap(index + near), 0, side, ground);
      const isDrop = DROPS.some(({ out, drop }) => edge.y - terrain.surfaceAt(edge.x + outward.x * out, edge.z + outward.z * out) > drop);
      if (isDrop) return true;
    }
    return false;
  };
  const needsRail = (index: number, side: 1 | -1): boolean => {
    if (isWalled(index)) return false;
    if (fallsAway(index, side)) return true;
    // The outside of a left-hander is its right side.
    for (let near = -steps(RAIL_LEAD); near <= steps(RAIL_LEAD); near++) {
      if (bend(index + near) * -side > 1 / CORNER_RADIUS) return true;
    }
    return false;
  };

  const guardrails: Barrier[] = [];
  const walls: Barrier[] = [];
  const tyres: TyreWall[] = [];
  const boards: Board[] = [];
  const addBoard = (kind: BoardKind, along: number, side: 1 | -1): void => {
    const place = beside(along, side, BOARD_OUT);
    if (isClear(place)) boards.push({ ...place, kind });
  };
  for (const side of [1, -1] as const) {
    guardrails.push(...barriers(side, RAIL_OUT, (index) => needsRail(index, side)));
    walls.push(...barriers(side, WALL_OUT, isWalled));

    // The start has its walls, and the posts of the gantry where the tyres would be.
    const hasTyres = (index: number): boolean =>
      bend(index) * -side > 1 / TIGHT_RADIUS && !isWalled(index) && isClear(beside(index, side, TYRES_OUT));
    for (const stretch of stretches(count, hasTyres)) {
      const length = (stretch.length - 1) * spacing;
      if (length < MIN_BARRIER) continue;
      const stacks = Array.from({ length: Math.floor(length / TYRE_SPACING) }, (_, stack) => ({
        ...beside((stretch[0] ?? 0) + (stack * TYRE_SPACING) / spacing, side, TYRES_OUT),
        block: Math.floor(stack / TYRES_PER_BLOCK),
      }));
      tyres.push({ side, stacks });
    }

    for (const corner of stretches(count, (index) => bend(index) * -side > 1 / CORNER_RADIUS)) {
      const entry = corner[0] ?? 0;
      for (const metres of COUNTDOWN) {
        const index = entry - steps(metres);
        // With another corner on the way, or around it, a countdown to this one would mislead.
        let isStraightThere = true;
        for (let ahead = index; ahead < entry; ahead++) isStraightThere &&= Math.abs(bend(ahead)) <= 1 / CORNER_RADIUS;
        if (isStraightThere && !isWalled(wrap(index))) addBoard(`${metres}`, index, side);
      }
      for (let index = 0; index < corner.length; index += steps(ARROW_SPACING)) {
        addBoard(side === -1 ? "left" : "right", entry + index, side);
      }
    }
  }
  return { guardrails, walls, tyres, boards };
}
