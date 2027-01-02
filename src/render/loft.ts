import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

/**
 * A slice of bodywork across the car, as the left half of its outline in metres: from the bottom
 * edge of the side (the first point), up and over to the centre line (the last one, with x at 0).
 * The sections of one body all have the same number of points, and point n of one is joined to
 * point n of the next.
 */
export interface Section {
  z: number;
  outline: readonly (readonly [x: number, y: number])[];
}

/** An opening in the side for a wheel: round above its axle and straight down below it. */
export interface Arch {
  z: number;
  y: number;
  radius: number;
}

/** A patch of the surface, for choosing what it is made of. */
export interface Patch {
  /** Middle of the patch along the car, metres. */
  z: number;
  /** Where it is on the outline: 1.5 is half way between its second point and its third. */
  point: number;
}

/** An opening in the surface: what is seen at the bottom of it, and how deep that is, metres. */
export interface Recess<Material extends string> {
  floor: Material;
  walls: Material;
  depth: number;
  /** What closes it, flush with the bodywork around. */
  cover?: Material;
}

/** A thin gap between two panels: across the car at a place along it, or along the car at a point of the outline. */
export type Seam =
  | { z: number; points: readonly [from: number, to: number] }
  | { point: number; z: readonly [from: number, to: number] };

export interface LoftOptions<Material extends string> {
  sections: readonly Section[];
  /** What each patch is made of. Patches given the very same recess are one opening. */
  materialOf(patch: Patch): Material | Recess<Material>;
  /** Places along the car, and points of the outline, where `materialOf` changes: the surface is cut there, and the edge is clean. */
  cuts?: readonly number[];
  pointCuts?: readonly number[];
  seams?: readonly Seam[];
  /** What the seams are made of. */
  seamMaterial?: Material;
  arches?: readonly Arch[];
  /** The point of the outline that an arch leaves where it is: everything below is raised over the wheel. */
  shoulder?: number;
  /** Longest step along the car, metres. */
  step?: number;
}

/** A place on the surface and the way it faces. */
export interface Spot {
  position: THREE.Vector3;
  normal: THREE.Vector3;
}

export interface Loft<Material extends string> {
  surfaces: Map<Material, THREE.BufferGeometry>;
  /** The flat ends of the front and of the tail. */
  front: THREE.BufferGeometry;
  tail: THREE.BufferGeometry;
  /** The bottom of the car, and the wells of the wheels, as far in as `inner`. */
  underside(inner: number): THREE.BufferGeometry;
  /** A place on the left half of the surface as it is drawn, facets and all: what is laid a little above it does not sink in. */
  at(z: number, point: number): Spot;
  /** The same by its height, for a place on the side, or by its distance from the centre line, for one on top. */
  atHeight(z: number, y: number): Spot;
  atWidth(z: number, x: number): Spot;
}

/** Rows of points between one point of the outline and the next. */
const PER_BAND = 3;
/** Steps of a wheel arch, from one side to the other. */
const ARCH_STEPS = 12;
/** Half the width of a seam: metres along the car, and points of the outline across it. */
const SEAM = 0.0035;
const SEAM_POINTS = 0.018;
/** How near to a cut the rows and columns that only follow the curves are left out: metres, and points of the outline. */
const SPARE = 0.022;
const SPARE_POINTS = 0.14;
/** Rows nearer than this are one row, metres. */
const SAME = 0.004;

interface Row {
  z: number;
  /** The arch this row is under, if any. At either end of an arch there are two rows: with it and without. */
  arch: Arch | null;
}

/** A smooth curve through points, one value for each `x`, that never goes beyond its neighbours (Fritsch-Carlson). */
function smoothThrough(xs: readonly number[], ys: readonly number[]): (x: number) => number {
  const last = xs.length - 1;
  const at = (values: readonly number[], index: number): number => values[index] ?? 0;
  const slope = (index: number): number => (at(ys, index + 1) - at(ys, index)) / (at(xs, index + 1) - at(xs, index));
  const tangents = xs.map((_, index) => {
    if (index === 0) return slope(0);
    if (index === last) return slope(last - 1);
    const [before, after] = [slope(index - 1), slope(index)];
    return before * after <= 0 ? 0 : (2 * before * after) / (before + after);
  });
  return (x) => {
    let index = 0;
    while (index < last - 1 && x > at(xs, index + 1)) index++;
    const width = at(xs, index + 1) - at(xs, index);
    const t = THREE.MathUtils.clamp((x - at(xs, index)) / width, 0, 1);
    const [t2, t3] = [t * t, t * t * t];
    return (
      (2 * t3 - 3 * t2 + 1) * at(ys, index) +
      (t3 - 2 * t2 + t) * width * at(tangents, index) +
      (3 * t2 - 2 * t3) * at(ys, index + 1) +
      (t3 - t2) * width * at(tangents, index + 1)
    );
  };
}

/** A geometry with only what the cars' plain materials need. */
export function surface(positions: readonly number[], indices: readonly number[], normals?: ArrayLike<number>): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex([...indices]);
  if (normals) geometry.setAttribute("normal", new THREE.Float32BufferAttribute(Array.from(normals), 3));
  else geometry.computeVertexNormals();
  return geometry;
}

/** A smooth skin over the sections, the same on both sides of the car. */
export function loft<Material extends string>({
  sections,
  materialOf,
  cuts = [],
  pointCuts = [],
  seams = [],
  seamMaterial,
  arches = [],
  shoulder = 2,
  step = 0.15,
}: LoftOptions<Material>): Loft<Material> {
  const ordered = [...sections].sort((a, b) => a.z - b.z);
  const places = ordered.map(({ z }) => z);
  const [rearmost = 0, foremost = 0] = [places[0], places.at(-1)];
  const points = ordered[0]?.outline.length ?? 0;
  const along = Array.from({ length: points }, (_, point) => ({
    x: smoothThrough(places, ordered.map(({ outline }) => outline[point]?.[0] ?? 0)),
    y: smoothThrough(places, ordered.map(({ outline }) => outline[point]?.[1] ?? 0)),
  }));

  const seamCuts = seams.flatMap((seam) => ("point" in seam ? [...seam.z] : [seam.z - SEAM, seam.z + SEAM]));
  const wanted = [0, points - 1, ...pointCuts, ...seams.flatMap((seam) => ("point" in seam ? [seam.point - SEAM_POINTS, seam.point + SEAM_POINTS] : [...seam.points]))];
  const columns = [
    ...wanted,
    // One of these beside a cut would only make thin slices.
    ...Array.from({ length: (points - 1) * PER_BAND + 1 }, (_, index) => index / PER_BAND).filter((point) => wanted.every((cut) => Math.abs(cut - point) > SPARE_POINTS)),
  ]
    .sort((a, b) => a - b)
    .filter((point, index, all) => point >= 0 && point <= points - 1 && point - (all[index - 1] ?? -1) > 1e-6);
  const isSeam = ({ z, point }: Patch): boolean =>
    seams.some((seam) =>
      "point" in seam
        ? Math.abs(point - seam.point) < SEAM_POINTS && z > seam.z[0] && z < seam.z[1]
        : Math.abs(z - seam.z) < SEAM && point > seam.points[0] && point < seam.points[1],
    );

  const rows = layRows();
  function layRows(): Row[] {
    const marks = [...places, ...cuts, ...seamCuts, ...arches.flatMap(({ z, radius }) => [z - radius, z + radius])].sort((a, b) => a - b);
    const found: number[] = [];
    const add = (z: number, apart = SAME): void => {
      if (z >= rearmost && z <= foremost && !found.some((other) => Math.abs(other - z) < apart)) found.push(z);
    };
    marks.forEach((mark, index) => {
      add(mark);
      const gap = (marks[index + 1] ?? mark) - mark;
      const steps = Math.ceil(gap / step);
      for (let part = 1; part < steps; part++) add(mark + (gap * part) / steps);
    });
    for (const { z, radius } of arches) {
      for (let part = 1; part < ARCH_STEPS; part++) add(z + radius * Math.cos((Math.PI * part) / ARCH_STEPS), SPARE);
    }
    return found
      .sort((a, b) => a - b)
      .flatMap((z): Row[] => {
        const arch = arches.find((candidate) => Math.abs(candidate.z - z) < candidate.radius + SAME) ?? null;
        if (!arch) return [{ z, arch }];
        const end = Math.abs(Math.abs(arch.z - z) - arch.radius) < SAME;
        if (!end) return [{ z, arch }];
        return z < arch.z ? [{ z, arch: null }, { z, arch }] : [{ z, arch }, { z, arch: null }];
      });
  }

  /** Half the outline at a row, from the bottom edge to the centre line. */
  const halfOutline = ({ z, arch }: Row): [number, number][] => {
    const order = along.map((_, point) => point);
    const acrossX = smoothThrough(order, along.map(({ x }) => x(z)));
    const acrossY = smoothThrough(order, along.map(({ y }) => y(z)));
    const bottom = acrossY(0);
    const top = acrossY(shoulder);
    const opening = arch ? arch.y + Math.sqrt(Math.max(0, arch.radius ** 2 - (z - arch.z) ** 2)) : bottom;
    /** The place on the side, between the bottom edge and the shoulder, that is this high. */
    const pointAt = (y: number): number => {
      let [low, high] = [0, shoulder];
      for (let halving = 0; halving < 20; halving++) {
        const middle = (low + high) / 2;
        if (acrossY(middle) < y) low = middle;
        else high = middle;
      }
      return high;
    };
    return columns.map((point) => {
      const y = acrossY(point);
      if (point >= shoulder || opening <= bottom) return [acrossX(point), y];
      // Under an arch the same rows are closer together, on the same surface.
      const raised = opening + ((y - bottom) * (top - opening)) / (top - bottom);
      return [acrossX(pointAt(raised)), raised];
    });
  };
  const halves = rows.map(halfOutline);
  const half = columns.length - 1;
  const width = half * 2 + 1;

  const positions: number[] = [];
  halves.forEach((outline, row) => {
    const z = rows[row]?.z ?? 0;
    for (const [x, y] of outline) positions.push(x, y, z);
    for (const [x, y] of outline.slice(0, -1).reverse()) positions.push(-x, y, z);
  });
  const cells = new Map<Material | Recess<Material>, number[]>();
  const all: number[] = [];
  for (let row = 0; row + 1 < rows.length; row++) {
    const [from, to] = [rows[row]?.z ?? 0, rows[row + 1]?.z ?? 0];
    if (to - from < SAME / 2) continue;
    for (let column = 0; column + 1 < width; column++) {
      const a = row * width + column;
      const [b, c, d] = [a + 1, a + width, a + width + 1];
      const fromEdge = Math.min(column, width - 2 - column);
      const patch = { z: (from + to) / 2, point: ((columns[fromEdge] ?? 0) + (columns[fromEdge + 1] ?? 0)) / 2 };
      const material = seamMaterial && isSeam(patch) ? seamMaterial : materialOf(patch);
      const quad = [a, b, c, b, d, c];
      all.push(...quad);
      let list = cells.get(material);
      if (!list) cells.set(material, (list = []));
      list.push(...quad);
    }
  }
  // Worked out on the whole skin: the seam between two materials must not show as an edge.
  const normals = surface(positions, all).getAttribute("normal").array;
  const vertex = (index: number, sunk = 0): [number, number, number] => [
    (positions[index * 3] ?? 0) - (normals[index * 3] ?? 0) * sunk,
    (positions[index * 3 + 1] ?? 0) - (normals[index * 3 + 1] ?? 0) * sunk,
    (positions[index * 3 + 2] ?? 0) - (normals[index * 3 + 2] ?? 0) * sunk,
  ];

  const pieces = new Map<Material, THREE.BufferGeometry[]>();
  const addPiece = (material: Material, geometry: THREE.BufferGeometry): void => {
    pieces.set(material, [...(pieces.get(material) ?? []), geometry]);
  };
  /** Some of the skin with only the vertices it needs, as deep under its place as asked. */
  const patchOf = (quads: readonly number[], sunk = 0): THREE.BufferGeometry => {
    const own = new Map<number, number>();
    const [ownPositions, ownNormals]: [number[], number[]] = [[], []];
    const indices = quads.map((index) => {
      let mine = own.get(index);
      if (mine === undefined) {
        own.set(index, (mine = own.size));
        ownPositions.push(...vertex(index, sunk));
        for (let axis = 0; axis < 3; axis++) ownNormals.push(normals[index * 3 + axis] ?? 0);
      }
      return mine;
    });
    return surface(ownPositions, indices, ownNormals);
  };
  /** From the rim of an opening down to its floor: along every edge that only one of its patches has. */
  const wallsOf = (quads: readonly number[], depth: number): THREE.BufferGeometry => {
    const edges = new Set<string>();
    for (let index = 0; index < quads.length; index += 3) {
      const [a = 0, b = 0, c = 0] = quads.slice(index, index + 3);
      for (const [from, to] of [[a, b], [b, c], [c, a]]) {
        // The patch on the other side goes along the same edge the other way.
        if (!edges.delete(`${to},${from}`)) edges.add(`${from},${to}`);
      }
    }
    const corners: number[] = [];
    const indices: number[] = [];
    for (const edge of edges) {
      const [from = 0, to = 0] = edge.split(",").map(Number);
      const at = corners.length / 3;
      corners.push(...vertex(from), ...vertex(to), ...vertex(from, depth), ...vertex(to, depth));
      indices.push(at, at + 1, at + 2, at + 1, at + 3, at + 2);
    }
    return surface(corners, indices);
  };
  for (const [material, quads] of cells) {
    if (typeof material === "string") {
      addPiece(material, patchOf(quads));
      continue;
    }
    addPiece(material.floor, patchOf(quads, material.depth));
    addPiece(material.walls, wallsOf(quads, material.depth));
    if (material.cover) addPiece(material.cover, patchOf(quads));
  }
  const surfaces = new Map([...pieces].map(([material, geometries]) => [material, mergeGeometries(geometries)]));

  /** The left half of the skin at a place between two rows: the corners of its facets, and the way they face. */
  const sliceAt = (z: number): Spot[] => {
    let row = 0;
    while (row + 2 < rows.length && (rows[row + 1]?.z ?? 0) <= z) row++;
    const [from, to] = [rows[row]?.z ?? 0, rows[row + 1]?.z ?? 0];
    const share = THREE.MathUtils.clamp((z - from) / Math.max(to - from, 1e-6), 0, 1);
    return columns.map((_, column) => {
      const between = (values: ArrayLike<number>): THREE.Vector3 => {
        const [a, b] = [(row * width + column) * 3, ((row + 1) * width + column) * 3];
        return new THREE.Vector3().fromArray(values, a).lerp(new THREE.Vector3().fromArray(values, b), share);
      };
      return { position: between(positions), normal: between(normals).normalize() };
    });
  };
  /** The place on a slice where something that grows, or shrinks, along it gets to a value. Looked for between two points of the outline. */
  const findAlong = (z: number, value: (spot: Spot, point: number) => number, wanted: number, [low, high]: readonly [number, number]): Spot => {
    const slice = sliceAt(z);
    let last: Spot | null = null;
    let before = 0;
    for (const [index, spot] of slice.entries()) {
      const point = columns[index] ?? 0;
      if (point < low - 1e-6 || point > high + 1e-6) continue;
      const here = value(spot, point) - wanted;
      if (last && before * here <= 0 && before !== here) {
        const share = before / (before - here);
        return { position: last.position.clone().lerp(spot.position, share), normal: last.normal.clone().lerp(spot.normal, share).normalize() };
      }
      [last, before] = [spot, here];
    }
    if (!last) throw new Error("There is no such part of the outline");
    return last;
  };

  /** A ladder from the left half of an outline to the right one. */
  const cap = (row: number, facing: 1 | -1): THREE.BufferGeometry => {
    const outline = halves[row] ?? [];
    const z = rows[row]?.z ?? 0;
    const rungs = outline.flatMap(([x, y]) => [x, y, z, -x, y, z]);
    return surface(rungs, outline.slice(1).flatMap((_, index) => ladder(index * 2, facing < 0)));
  };

  return {
    surfaces,
    front: cap(rows.length - 1, 1),
    tail: cap(0, -1),
    at: (z, point) => findAlong(z, (_, here) => here, point, [0, points - 1]),
    atHeight: (z, y) => findAlong(z, ({ position }) => position.y, y, [0, points - 1]),
    atWidth: (z, x) => findAlong(z, ({ position }) => position.x, x, [shoulder, points - 1]),
    underside(inner) {
      const rungs: number[] = [];
      const indices: number[] = [];
      rows.forEach(({ z, arch }, row) => {
        const [edge = 0, y = 0] = halves[row]?.[0] ?? [];
        // Under an arch the floor is as wide as what is left between the wheels.
        const x = arch ? inner : edge;
        const floor = along[0]?.y(z) ?? y;
        rungs.push(x, floor, z, -x, floor, z);
        if (row > 0) indices.push(...ladder(row * 2 - 2, true));
      });
      for (const side of [1, -1]) {
        for (const arch of arches) {
          const lining = rows.flatMap((row, index) => {
            const [edge = 0, y = 0] = halves[index]?.[0] ?? [];
            if (row.arch !== arch) return [];
            const floor = along[0]?.y(row.z) ?? y;
            const atEnd = Math.abs(Math.abs(row.z - arch.z) - arch.radius) < SAME;
            const down = { z: row.z, y: floor, edge };
            const up = { z: row.z, y, edge };
            if (!atEnd) return [up];
            return row.z < arch.z ? [down, up] : [up, down];
          });
          lining.forEach(({ z, y, edge }, index) => {
            const at = rungs.length / 3;
            rungs.push(side * edge, y, z, side * inner, y, z);
            if (index === 0) return;
            indices.push(...ladder(at - 2, side > 0));
            // The inner wall, as a fan from the first point.
            const first = at - index * 2 + 1;
            if (index > 1) indices.push(first, at - 1, at + 1);
          });
        }
      }
      return surface(rungs, indices);
    },
  };
}

/** Two triangles between the rung that starts at a vertex and the next one. */
const ladder = (at: number, clockwise: boolean): number[] =>
  clockwise ? [at, at + 1, at + 2, at + 1, at + 3, at + 2] : [at, at + 2, at + 1, at + 1, at + 2, at + 3];
