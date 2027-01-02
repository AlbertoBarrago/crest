import type { VehicleTuning } from "../vehicle/tuning";
import { fuelCap, inside, louvres, sunk, within } from "./bodywork";
import { bar, box, caliperPieces, exhaust, frame, onBothSides, panel, projector, wheelPieces, wing, wingMirror, type WheelDesign } from "./carPieces";
import { loft, type Recess, type Section } from "./loft";
import { disc, onSide, onTop } from "./raceNumbers";
import { stance, type CarShape, type Material, type Piece } from "./shapedCar";

/**
 * The racing GT: a long bonnet and a cabin set back, arches blown out around wide wheels and flanks
 * hollowed between them, a splitter like a shovel, and a wing as wide as the car standing clear of it.
 *
 * Every outline goes: bottom edge, widest point, waist, shoulder, edge of the bonnet, its middle, centre line.
 */
const HULL: readonly Section[] = [
  { z: 2.26, outline: [[0.8, -0.53], [0.82, -0.42], [0.81, -0.33], [0.79, -0.24], [0.68, -0.13], [0.4, -0.1], [0, -0.09]] },
  { z: 2.14, outline: [[0.9, -0.54], [0.91, -0.4], [0.905, -0.28], [0.88, -0.16], [0.76, -0.05], [0.44, -0.02], [0, -0.01]] },
  { z: 1.78, outline: [[1.01, -0.54], [1.02, -0.28], [1.01, -0.13], [0.97, 0.02], [0.8, 0.1], [0.47, 0.08], [0, 0.09]] },
  { z: 1.35, outline: [[1.05, -0.54], [1.05, -0.08], [1.04, 0.03], [0.99, 0.13], [0.81, 0.195], [0.49, 0.15], [0, 0.165]] },
  { z: 0.92, outline: [[1.03, -0.54], [1.03, -0.2], [1.01, -0.05], [0.95, 0.09], [0.81, 0.185], [0.51, 0.195], [0, 0.215]] },
  { z: 0.56, outline: [[0.91, -0.54], [0.92, -0.38], [0.84, -0.14], [0.88, 0.06], [0.81, 0.18], [0.52, 0.22], [0, 0.24]] },
  { z: 0, outline: [[0.91, -0.54], [0.92, -0.38], [0.845, -0.14], [0.885, 0.07], [0.81, 0.19], [0.54, 0.24], [0, 0.25]] },
  { z: -0.6, outline: [[0.91, -0.54], [0.92, -0.37], [0.87, -0.13], [0.905, 0.1], [0.81, 0.213], [0.54, 0.25], [0, 0.26]] },
  { z: -0.92, outline: [[1.03, -0.54], [1.04, -0.16], [1.03, -0.02], [0.97, 0.13], [0.82, 0.235], [0.52, 0.255], [0, 0.26]] },
  { z: -1.35, outline: [[1.07, -0.54], [1.07, -0.05], [1.06, 0.07], [1.01, 0.18], [0.82, 0.265], [0.5, 0.26], [0, 0.26]] },
  { z: -1.78, outline: [[1.04, -0.54], [1.04, -0.18], [1.03, -0.02], [0.98, 0.14], [0.8, 0.245], [0.48, 0.255], [0, 0.255]] },
  { z: -2.12, outline: [[0.95, -0.5], [0.96, -0.22], [0.95, -0.06], [0.92, 0.09], [0.77, 0.215], [0.46, 0.245], [0, 0.25]] },
  { z: -2.24, outline: [[0.92, -0.42], [0.93, -0.2], [0.92, -0.06], [0.89, 0.08], [0.75, 0.205], [0.45, 0.255], [0, 0.265]] },
];

/** Every outline goes: foot of the window, its top, edge of the roof, top. */
const CABIN: readonly Section[] = [
  { z: 0.86, outline: [[0.66, 0.17], [0.62, 0.195], [0.42, 0.22], [0, 0.24]] },
  { z: 0.5, outline: [[0.72, 0.18], [0.65, 0.335], [0.5, 0.4], [0, 0.425]] },
  { z: 0.1, outline: [[0.76, 0.19], [0.66, 0.465], [0.52, 0.54], [0, 0.57]] },
  { z: -0.4, outline: [[0.77, 0.2], [0.65, 0.485], [0.52, 0.56], [0, 0.59]] },
  { z: -0.95, outline: [[0.74, 0.21], [0.61, 0.425], [0.48, 0.49], [0, 0.515]] },
  { z: -1.5, outline: [[0.66, 0.21], [0.54, 0.3], [0.4, 0.335], [0, 0.35]] },
  { z: -1.85, outline: [[0.58, 0.21], [0.47, 0.235], [0.34, 0.25], [0, 0.26]] },
];

const ARCH_RADIUS = 0.415;
const SHOULDER = 3;
/** Where what the surface is made of changes: along the car, and across its outline. */
const LAMP = { z: [1.93, 2.17], points: [3.1, 3.95] } as const;
const OUTLET = { z: [0.6, 0.84], points: [0.9, 2.7] } as const;
const ARCH_LOUVRES = { z: [1.2, 1.5], points: [3.3, 3.85] } as const;
const BONNET_LOUVRES = { z: [0.98, 1.32], points: [4.35, 5.05] } as const;
/** Two stripes from nose to tail, each with a thin line beside it. */
const STRIPE = { line: [5.36, 5.42], white: [5.5, 5.86] } as const;
const ROOF_STRIPE = { line: [2.38, 2.44], white: [2.52, 2.86] } as const;
const DOOR = { z: [-0.6, 0.48], bottom: 0.75 } as const;
const DOOR_GLASS = [-0.86, 0.5] as const;
const PILLAR = [-0.64, -0.56] as const;
const WINDSCREEN_TOP = 0.13;
const REAR_WINDOW = [-1.5, -0.72] as const;

const LAMP_HOUSING: Recess<Material> = { floor: "trim", walls: "trim", depth: 0.09, cover: "cover" };
const DUCT: Recess<Material> = { floor: "trim", walls: "carbon", depth: 0.1 };
const LOUVRE: Recess<Material> = { floor: "trim", walls: "carbon", depth: 0.025 };

const striped = (point: number, { line, white }: typeof STRIPE | typeof ROOF_STRIPE): Material =>
  within(point, white) ? "white" : within(point, line) ? "ink" : "paint";

/** An opening in the flat of the nose: a frame that stands out around the dark, and slats inside of it. */
const mouth = (width: number, height: number, x: number, y: number, slats: number): Piece[] => [
  ["carbon", frame(width, height, 0.06, 0.014, { at: [x, y, 2.27] })],
  ["trim", box(width - 0.02, height - 0.02, 0.02, { at: [x, y, 2.256] })],
  ...Array.from({ length: slats }, (_, index): Piece => [
    "carbon",
    box(width - 0.02, 0.01, 0.025, { at: [x, y + height * ((index + 1) / (slats + 1) - 0.5), 2.28], turned: [0.4, 0, 0] }),
  ]),
];

export function grimwaldShape(tuning: VehicleTuning): CarShape {
  const { halfWheelbase, halfTrack, radius } = tuning.wheels;
  const { road, axle } = stance(tuning);
  const openings = [LAMP, OUTLET, ARCH_LOUVRES, BONNET_LOUVRES];
  const hull = loft<Material>({
    sections: HULL,
    shoulder: SHOULDER,
    arches: [halfWheelbase, -halfWheelbase].map((z) => ({ z, y: axle, radius: ARCH_RADIUS })),
    cuts: openings.flatMap(({ z }) => z),
    pointCuts: [...openings.flatMap(({ points }) => points), ...STRIPE.line, ...STRIPE.white],
    seamMaterial: "trim",
    seams: [
      // The bumpers.
      { z: 1.88, points: [0, 6] },
      { z: -1.86, points: [0, 6] },
      // The bonnet and the lid of the boot.
      { point: 4.15, z: [0.72, 1.88] },
      { point: 4.15, z: [-2.2, -1.86] },
      ...DOOR.z.map((z) => ({ z, points: [DOOR.bottom, 4.6] as const })),
      { point: DOOR.bottom, z: DOOR.z },
    ],
    materialOf: (patch) => {
      if (inside(patch, LAMP)) return LAMP_HOUSING;
      if (inside(patch, OUTLET)) return DUCT;
      if (inside(patch, ARCH_LOUVRES) || inside(patch, BONNET_LOUVRES)) return LOUVRE;
      return striped(patch.point, STRIPE);
    },
  });
  const cabin = loft<Material>({
    sections: CABIN,
    cuts: [...DOOR_GLASS, ...PILLAR, WINDSCREEN_TOP, ...REAR_WINDOW],
    pointCuts: [...ROOF_STRIPE.line, ...ROOF_STRIPE.white],
    seamMaterial: "trim",
    seams: [{ z: DOOR.z[0], points: [0, 1] }],
    materialOf: ({ z, point }) => {
      if (point < 1) return within(z, DOOR_GLASS) && !within(z, PILLAR) ? "glass" : "paint";
      if (point > 2 && (z > WINDSCREEN_TOP || within(z, REAR_WINDOW))) return "glass";
      return striped(point, ROOF_STRIPE);
    },
  });
  // Low enough to stay out of the rear-view mirror, which looks back from above the tail (`mirror.ts`).
  const wingAt = { y: 0.62, z: -2.14 };
  const body: Piece[] = [
    ...hull.surfaces,
    ...cabin.surfaces,
    ...louvres(hull, ARCH_LOUVRES, 4),
    ...louvres(hull, BONNET_LOUVRES, 4),
    ["number", disc(onSide(hull, 1, -0.06, -0.14), 0.19)],
    ["number", disc(onSide(hull, -1, -0.06, -0.14), 0.19)],
    ["number", disc(onTop(hull, 1.6), 0.24)],
    ["paint", hull.front],
    ["paint", hull.tail],
    ["trim", hull.underside(halfTrack - 0.24)],
    // The mouth of the radiator, and the two beside it for the brakes.
    ...mouth(1, 0.22, 0, -0.32, 3),
    ["carbon", panel([[0.3, -0.72], [0.18, -0.98], [-0.42, -1.04], [-0.42, 1.04], [0.18, 0.98], [0.3, 0.72]], 0.024, "flat", [0, road + 0.1, 2.14], 0.1)],
    ...onBothSides((side) => [
      ...mouth(0.2, 0.16, side * 0.64, -0.37, 1),
      ...projector(sunk(hull, side, 2.12, 3.5, 0.055), 0.05),
      ...projector(sunk(hull, side, 2.0, 3.5, 0.055), 0.05),
      // Two small planes on each corner of the nose.
      ["carbon", box(0.17, 0.01, 0.28, { at: [side * 0.97, -0.2, 1.98], turned: [0.3, side * 0.25, 0] })],
      ["carbon", box(0.15, 0.01, 0.24, { at: [side * 0.96, -0.36, 2.02], turned: [0.3, side * 0.25, 0] })],
      ...[1.3, 1.8, 2.3].map((point): Piece => ["carbon", box(0.05, 0.012, 0.24, { at: sunk(hull, side, 0.72, point, 0.035), turned: [0.25, side * 0.3, 0] })]),
      // A skirt along the sill, and the pipe of this side of the V8 over it, ahead of the rear wheel.
      ["carbon", panel([[0.9, -0.08], [0.8, 0.1], [-0.76, 0.1], [-0.88, 0.04], [-0.88, -0.08]], 0.022, "flat", [side * 0.92, road + 0.11, 0], 0.03)],
      ...exhaust(0.045, 0.34, [side * 0.93, road + 0.175, -0.66]),
      // Tail lamps: bars of light in a frame.
      ["carbon", frame(0.42, 0.13, 0.06, 0.012, { at: [side * 0.64, 0.07, -2.25] })],
      ["trim", box(0.4, 0.11, 0.02, { at: [side * 0.64, 0.07, -2.238] })],
      ...[0.045, 0.095].map((y): Piece => ["brakeLight", bar(0.37, 0.024, 0.025, { at: [side * 0.64, y, -2.256] })]),
      // The wing hangs from two necks that hold it from above, and its ends reach down.
      ["paint", panel([[0.2, 0.08], [-0.28, 0.15], [-0.3, -0.16], [-0.04, -0.2], [0.2, -0.07]], 0.014, "upright", [side * 0.955, wingAt.y, wingAt.z], 0.05)],
      ["ink", panel([[0.16, 0.045], [-0.26, 0.105], [-0.265, 0.06], [0.16, 0.005]], 0.022, "upright", [side * 0.955, wingAt.y, wingAt.z], 0.01)],
      ["carbon", panel([[0.42, -0.5], [0.24, -0.5], [0.06, -0.02], [0.02, 0.05], [0.12, 0.09], [0.2, 0.02]], 0.018, "upright", [side * 0.42, wingAt.y, wingAt.z])],
      ...wingMirror([side * 0.93, 0.3, 0.5], [side * 0.72, 0.2, 0.42]),
    ]),
    // The dark of the tail, with a mesh over it, and the diffuser.
    ["trim", box(1.5, 0.2, 0.02, { at: [0, -0.13, -2.246] })],
    ["carbon", frame(1.54, 0.24, 0.05, 0.014, { at: [0, -0.13, -2.25] })],
    ...[-0.19, -0.13, -0.07].map((y): Piece => ["carbon", box(1.52, 0.008, 0.012, { at: [0, y, -2.262] })]),
    ["trim", box(1.6, 0.024, 0.6, { at: [0, -0.43, -2.06], turned: [0.25, 0, 0] })],
    ...[-0.66, -0.4, -0.14, 0.14, 0.4, 0.66].map((x): Piece => ["carbon", panel([[0.25, -0.02], [-0.3, 0.14], [-0.3, -0.08], [0.25, -0.08]], 0.012, "upright", [x, -0.46, -2.04])]),
    ["carbon", wing(1.9, 0.36, [0, wingAt.y, wingAt.z], 0.14)],
    ["carbon", wing(1.9, 0.12, [0, wingAt.y + 0.07, wingAt.z - 0.2], 0.5)],
    ...fuelCap(onSide(hull, 1, -0.82, 0.1)),
  ];
  const design: WheelDesign = {
    radius,
    width: 0.31,
    // Five pairs.
    spokes: Array.from({ length: 10 }, (_, index) => (Math.floor(index / 2) * 2 * Math.PI) / 5 + (index % 2 === 0 ? 0.15 : -0.15)),
    spokeWidth: [0.032, 0.036],
    dish: [0.08, 0.025],
  };
  return { body, wheel: wheelPieces(design), brake: caliperPieces(design) };
}
