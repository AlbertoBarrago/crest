import type { VehicleTuning } from "../vehicle/tuning";
import { bar, box, caliperPieces, exhaust, frame, onBothSides, panel, projector, wheelPieces, wing, wingMirror, type WheelDesign } from "./carPieces";
import { loft, type Recess, type Section } from "./loft";
import { disc, onSide, onTop } from "./raceNumbers";
import { fuelCap, inside, louvres, sunk } from "./bodywork";
import { stance, type CarShape, type Material, type Piece } from "./shapedCar";

/**
 * The prototype: wheels under high wings, a low nose slung between them, a teardrop of glass, and a
 * long tail with a fin and a wing over its end.
 *
 * Every outline goes: bottom edge, widest point, shoulder, top of the wing, its inner foot, centre line.
 */
const HULL: readonly Section[] = [
  { z: 2.36, outline: [[0.7, -0.46], [0.72, -0.42], [0.69, -0.36], [0.58, -0.33], [0.34, -0.335], [0, -0.33]] },
  { z: 2.2, outline: [[0.85, -0.49], [0.87, -0.36], [0.83, -0.22], [0.68, -0.15], [0.42, -0.245], [0, -0.24]] },
  { z: 1.86, outline: [[0.93, -0.49], [0.94, -0.24], [0.9, 0.03], [0.73, 0.11], [0.45, -0.1], [0, -0.09]] },
  { z: 1.45, outline: [[0.96, -0.49], [0.96, -0.06], [0.92, 0.15], [0.73, 0.225], [0.5, 0.03], [0, 0.03]] },
  { z: 1.04, outline: [[0.94, -0.49], [0.94, -0.18], [0.9, 0.07], [0.74, 0.15], [0.49, 0.06], [0, 0.12]] },
  { z: 0.75, outline: [[0.85, -0.49], [0.86, -0.28], [0.84, -0.05], [0.74, 0.05], [0.54, 0.1], [0, 0.17]] },
  { z: 0, outline: [[0.86, -0.49], [0.87, -0.3], [0.85, -0.08], [0.76, 0.02], [0.56, 0.13], [0, 0.2]] },
  { z: -0.7, outline: [[0.89, -0.49], [0.9, -0.24], [0.87, 0], [0.76, 0.09], [0.54, 0.15], [0, 0.2]] },
  { z: -1.04, outline: [[0.95, -0.49], [0.95, -0.14], [0.91, 0.09], [0.75, 0.18], [0.5, 0.14], [0, 0.18]] },
  { z: -1.45, outline: [[0.97, -0.49], [0.97, -0.05], [0.93, 0.16], [0.74, 0.24], [0.5, 0.12], [0, 0.15]] },
  { z: -1.9, outline: [[0.95, -0.49], [0.96, -0.16], [0.92, 0.08], [0.75, 0.17], [0.49, 0.07], [0, 0.09]] },
  { z: -2.3, outline: [[0.91, -0.36], [0.92, -0.17], [0.88, 0.02], [0.73, 0.09], [0.49, 0.03], [0, 0.04]] },
  { z: -2.44, outline: [[0.9, -0.24], [0.9, -0.15], [0.87, -0.02], [0.73, 0.05], [0.49, 0.02], [0, 0.025]] },
];

/** Every outline goes: foot of the glass, its widest, edge of the roof, top. */
const CANOPY: readonly Section[] = [
  { z: 1.2, outline: [[0.1, 0.06], [0.08, 0.075], [0.04, 0.085], [0, 0.09]] },
  { z: 0.85, outline: [[0.4, 0.07], [0.35, 0.17], [0.19, 0.215], [0, 0.225]] },
  { z: 0.35, outline: [[0.55, 0.07], [0.5, 0.26], [0.31, 0.365], [0, 0.39]] },
  { z: -0.1, outline: [[0.59, 0.08], [0.53, 0.3], [0.34, 0.42], [0, 0.445]] },
  { z: -0.6, outline: [[0.55, 0.1], [0.48, 0.29], [0.31, 0.415], [0, 0.44]] },
  { z: -1.3, outline: [[0.36, 0.1], [0.31, 0.23], [0.19, 0.32], [0, 0.34]] },
  { z: -2.1, outline: [[0.1, -0.03], [0.08, 0.01], [0.05, 0.04], [0, 0.05]] },
];

const ARCH_RADIUS = 0.395;
/** Where what the surface is made of changes: along the car, and across its outline. */
const LAMP = { z: [1.92, 2.17], points: [2.12, 2.9] } as const;
const OUTLET = { z: [0.56, 0.86], points: [1.1, 1.95] } as const;
const INTAKE = { z: [-0.82, -0.5], points: [1.2, 2.3] } as const;
const FRONT_LOUVRES = { z: [1.3, 1.62], points: [2.45, 2.95] } as const;
const REAR_LOUVRES = { z: [-1.62, -1.3], points: [2.45, 2.95] } as const;
const ENGINE_LOUVRES = { z: [-1.9, -1.15], points: [3.25, 3.8] } as const;
const STRIPE = { white: 4.72, edge: 4.64 } as const;
const ROOF_STRIPE = { white: 2.6, edge: 2.49 } as const;
const WINDSCREEN_TOP = 0.06;
const DOOR_GLASS = -0.52;
const PILLAR = [-0.02, 0.06] as const;

const LAMP_HOUSING: Recess<Material> = { floor: "trim", walls: "trim", depth: 0.085, cover: "cover" };
const DUCT: Recess<Material> = { floor: "trim", walls: "carbon", depth: 0.11 };
const LOUVRE: Recess<Material> = { floor: "trim", walls: "carbon", depth: 0.025 };

export function skylanceShape(tuning: VehicleTuning): CarShape {
  const { halfWheelbase, halfTrack, radius } = tuning.wheels;
  const { road, axle } = stance(tuning);
  const openings = [LAMP, OUTLET, INTAKE, FRONT_LOUVRES, REAR_LOUVRES, ENGINE_LOUVRES];
  const hull = loft<Material>({
    sections: HULL,
    arches: [halfWheelbase, -halfWheelbase].map((z) => ({ z, y: axle, radius: ARCH_RADIUS })),
    cuts: openings.flatMap(({ z }) => z),
    pointCuts: [...openings.flatMap(({ points }) => points), STRIPE.white, STRIPE.edge],
    seamMaterial: "trim",
    seams: [
      // The nose and the tail come off whole, and the doors are between them.
      { z: 0.94, points: [0, 5] },
      { z: -0.9, points: [0, 5] },
      { z: 0.46, points: [1, 4] },
      { z: -0.42, points: [1, 4] },
    ],
    materialOf: (patch) => {
      const { z, point } = patch;
      if (inside(patch, LAMP)) return LAMP_HOUSING;
      // The air comes out from behind the front wheels, and in ahead of the rear ones.
      if (inside(patch, OUTLET) || inside(patch, INTAKE)) return DUCT;
      if ([FRONT_LOUVRES, REAR_LOUVRES, ENGINE_LOUVRES].some((opening) => inside(patch, opening))) return LOUVRE;
      if (point > STRIPE.white) return "white";
      if (point > STRIPE.edge) return "ink";
      return point < 1 && Math.abs(z) < halfWheelbase - ARCH_RADIUS ? "carbon" : "paint";
    },
  });
  const canopy = loft<Material>({
    sections: CANOPY,
    cuts: [WINDSCREEN_TOP, DOOR_GLASS, ...PILLAR],
    pointCuts: [ROOF_STRIPE.white, ROOF_STRIPE.edge],
    seamMaterial: "trim",
    seams: [
      { z: -0.6, points: [0, 2] },
      { point: 2, z: [-0.6, WINDSCREEN_TOP] },
    ],
    materialOf: ({ z, point }) => {
      const behindGlass = z < WINDSCREEN_TOP;
      if (!behindGlass || (z > DOOR_GLASS && point < 1 && z < PILLAR[0])) return "glass";
      if (point > ROOF_STRIPE.white) return "white";
      return point > ROOF_STRIPE.edge ? "ink" : "paint";
    },
  });
  const wingAt = { y: 0.43, z: -2.28 };
  const body: Piece[] = [
    ...hull.surfaces,
    ...canopy.surfaces,
    ...louvres(hull, FRONT_LOUVRES, 4),
    ...louvres(hull, REAR_LOUVRES, 4),
    ...louvres(hull, ENGINE_LOUVRES, 7),
    ["number", disc(onSide(hull, 1, 0.02, -0.14), 0.15)],
    ["number", disc(onSide(hull, -1, 0.02, -0.14), 0.15)],
    ["number", disc(onTop(hull, 1.62), 0.23)],
    ["trim", hull.front],
    ["trim", hull.tail],
    ["trim", hull.underside(halfTrack - 0.17)],
    ...onBothSides((side) => [
      ...projector(sunk(hull, side, 2.12, 2.5, 0.05), 0.046),
      ...projector(sunk(hull, side, 2.0, 2.5, 0.05), 0.046),
      // Slats across the ducts, just inside of them.
      ...[1.35, 1.65].map((point): Piece => ["carbon", box(0.04, 0.012, 0.29, { at: sunk(hull, side, 0.71, point, 0.035) })]),
      ...[1.6, 1.95].map((point): Piece => ["carbon", box(0.04, 0.012, 0.31, { at: sunk(hull, side, -0.66, point, 0.035) })]),
      // The ends of the lip turn up.
      ["carbon", panel([[0.17, -0.02], [-0.3, -0.02], [-0.3, 0.1], [0.02, 0.07]], 0.014, "upright", [side * 0.955, road + 0.1, 2.1])],
      // The wing stands on its ends, which reach down to the tail.
      ["paint", panel([[0.17, 0.09], [-0.21, 0.13], [-0.23, -0.2], [-0.12, -0.38], [0.04, -0.4], [0.19, -0.1]], 0.014, "upright", [side * 0.865, wingAt.y, wingAt.z], 0.05)],
      ["ink", panel([[0.13, 0.055], [-0.19, 0.09], [-0.2, 0.05], [0.14, 0.015]], 0.022, "upright", [side * 0.865, wingAt.y, wingAt.z], 0.01)],
      // Tail lamps: three bars in a frame.
      ["carbon", frame(0.17, 0.15, 0.05, 0.01, { at: [side * 0.78, -0.125, -2.455] })],
      ...[-0.165, -0.125, -0.085].map((y): Piece => ["brakeLight", bar(0.13, 0.02, 0.03, { at: [side * 0.78, y, -2.45] })]),
      ...exhaust(0.055, 0.14, [side * 0.34, -0.12, -2.52]),
      ...wingMirror([side * 0.7, 0.25, 0.74], [side * 0.55, 0.09, 0.66]),
    ]),
    // The whole width of the tail glows too, under the edge of the deck.
    ["brakeLight", bar(1.3, 0.018, 0.03, { at: [0, -0.02, -2.45] })],
    // The lip of the nose, close to the road.
    ["carbon", panel([[0.3, -0.5], [0.24, -0.78], [-0.1, -0.95], [-0.34, -0.97], [-0.34, 0.97], [-0.1, 0.95], [0.24, 0.78], [0.3, 0.5]], 0.022, "flat", [0, road + 0.085, 2.14], 0.08)],
    // The fin, from the roof down to the tail.
    ["paint", panel([[0.95, 0.25], [0.55, 0.34], [-0.45, 0.36], [-0.78, 0.36], [-0.82, -0.08], [0.95, 0]], 0.018, "upright", [0, 0.1, -1.55])],
    ["carbon", wing(1.72, 0.3, [0, wingAt.y, wingAt.z], 0.1)],
    ["carbon", wing(1.72, 0.1, [0, wingAt.y + 0.055, wingAt.z - 0.16], 0.45)],
    // The tail stands over open air: fins underneath carry it down to the road.
    ["trim", box(1.5, 0.022, 0.75, { at: [0, -0.34, -2.1], turned: [0.3, 0, 0] })],
    ...[-0.72, -0.43, -0.145, 0.145, 0.43, 0.72].map((x): Piece => ["carbon", panel([[0.3, -0.03], [-0.42, 0.2], [-0.42, -0.02], [0.3, -0.1]], 0.012, "upright", [x, -0.39, -2.0])]),
    ...fuelCap(onSide(hull, 1, -1.0, 0.03)),
  ];
  const design: WheelDesign = {
    radius,
    width: 0.3,
    spokes: Array.from({ length: 12 }, (_, index) => (index * Math.PI) / 6),
    spokeWidth: [0.02, 0.026],
    dish: [0.055, 0.02],
  };
  return { body, wheel: wheelPieces(design), brake: caliperPieces(design) };
}
