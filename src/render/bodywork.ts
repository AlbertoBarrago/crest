import { onBothSides } from "./carPieces";
import { surface, type Loft, type Patch, type Spot } from "./loft";
import { disc, type Canvas } from "./raceNumbers";
import type { Piece } from "./shapedCar";

/** What the shapes of the generated cars have in common when they open up their bodywork. */

/** A part of the surface: from one place to another along the car, and across its outline. */
export interface Opening {
  z: readonly [from: number, to: number];
  points: readonly [from: number, to: number];
}

export const within = (value: number, [from, to]: readonly [number, number]): boolean => value > from && value < to;
export const inside = ({ z, point }: Patch, opening: Opening): boolean => within(z, opening.z) && within(point, opening.points);

/** A place under the surface, on either side of the car. */
export function sunk(hull: Pick<Loft<string>, "at">, side: 1 | -1, z: number, point: number, depth: number): [number, number, number] {
  const { position, normal } = hull.at(z, point);
  position.addScaledVector(normal, -depth);
  return [side * position.x, position.y, position.z];
}

/** Louvres over an opening, on both sides of the car: each starts under the surface and comes up to it towards the tail. */
export function louvres(hull: Pick<Loft<string>, "at">, { z: [rear, front], points: [from, to] }: Opening, count: number): Piece[] {
  const ACROSS = 3;
  const length = (front - rear) / count;
  return onBothSides((side) =>
    Array.from({ length: count }, (_, index): Piece => {
      const corners = Array.from({ length: ACROSS + 1 }, (_, step) => from + ((to - from) * step) / ACROSS).flatMap((point) => [
        sunk(hull, side, rear + (index + 0.95) * length, point, 0.02),
        sunk(hull, side, rear + (index + 0.25) * length, point, 0.001),
      ]);
      const quads = Array.from({ length: ACROSS }, (_, step) => [0, 1, 2, 1, 3, 2].map((corner) => corner + step * 2));
      // Made to face up on either side.
      const indices = quads.flatMap((quad) => (side > 0 ? quad : quad.reverse()));
      return ["carbon", surface(corners.flat(), indices)];
    }),
  );
}

/** The cap of the tank, in a ring. */
export const fuelCap = (canvas: Canvas): Piece[] => [
  ["ink", disc(canvas, 0.056, 1, 20)],
  ["metal", disc((right, up) => raised(canvas(right, up)), 0.045, 1, 20)],
];
const raised = ({ position, normal }: Spot): Spot => ({ position: position.addScaledVector(normal, 0.004), normal });
