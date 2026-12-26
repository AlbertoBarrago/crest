import * as THREE from "three";
import type { Track } from "../track/track";
import { placeTrackside, type Barrier, type Board, type BoardKind, type TracksidePoint, type Tyres } from "./trackside";

/** One corner of a barrier's cross-section, metres: towards the road, and up from the ground. */
interface ProfilePoint {
  toRoad: number;
  up: number;
}

/** The two-ridged steel band of a guardrail, from its lower lip to its upper one. */
const RAIL_PROFILE: ProfilePoint[] = [
  { toRoad: 0.02, up: 0.5 },
  { toRoad: 0.1, up: 0.56 },
  { toRoad: 0.1, up: 0.62 },
  { toRoad: 0.02, up: 0.69 },
  { toRoad: 0.1, up: 0.76 },
  { toRoad: 0.1, up: 0.82 },
  { toRoad: 0.02, up: 0.88 },
];
/** A concrete barrier: a wide foot, a sloping face, a flat top. Sunk a little into the uneven ground. */
const WALL_PROFILE: ProfilePoint[] = [
  { toRoad: 0.3, up: -0.15 },
  { toRoad: 0.3, up: 0.1 },
  { toRoad: 0.14, up: 0.32 },
  { toRoad: 0.09, up: 1 },
  { toRoad: -0.09, up: 1 },
  { toRoad: -0.14, up: 0.32 },
  { toRoad: -0.3, up: 0.1 },
  { toRoad: -0.3, up: -0.15 },
];
/** Points over which the end of a guardrail goes down into the ground, and how far down. */
const RAIL_END = 3;
const RAIL_BURIED = 0.95;
/** Metres of wall covered by one repeat of its picture. */
const WALL_PICTURE_LENGTH = 12;

const POST = { width: 0.09, height: 0.84, depth: 0.14 };
/** How far every post goes into the ground. */
const POST_SUNK = 0.3;
/** Stacks go into the ground by `sunk`: the bank falls away under their far side. */
const TYRE = { radius: 0.33, height: 0.24, perStack: 5, sunk: 0.13 };
const TYRE_PAINT = [0xb3261e, 0xd9dadb] as const;

const BOARD_SIZE: Record<"countdown" | "arrow", { width: number; height: number; centre: number }> = {
  countdown: { width: 0.95, height: 1.25, centre: 1.65 },
  arrow: { width: 1.7, height: 0.95, centre: 1.75 },
};
const boardSize = (kind: BoardKind): (typeof BOARD_SIZE)["arrow"] =>
  BOARD_SIZE[kind === "left" || kind === "right" ? "arrow" : "countdown"];

/**
 * Pulls a cross-section along a barrier. `lift` raises it at a point of the barrier. Each face has
 * its own vertices, so that a crease in the profile stays a crease. U is metres along the barrier,
 * growing to the right for someone on the road, and V is 0 to 1 over the profile.
 */
function sweep({ side, points }: Barrier, profile: ProfilePoint[], lift: (index: number) => number): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const along: number[] = [];
  points.forEach((point, index) => {
    const before = points[index - 1];
    along.push(before ? (along[index - 1] ?? 0) + Math.hypot(point.x - before.x, point.z - before.z) : 0);
  });
  for (let face = 0; face + 1 < profile.length; face++) {
    const first = positions.length / 3;
    points.forEach((point, index) => {
      for (const edge of [face, face + 1]) {
        const { toRoad, up } = profile[edge] ?? { toRoad: 0, up: 0 };
        positions.push(point.x + point.toRoad.x * toRoad, point.y + up + lift(index), point.z + point.toRoad.z * toRoad);
        // Driving past, a barrier on the right runs away to the left of whoever faces it.
        uvs.push((along[index] ?? 0) * side, edge / (profile.length - 1));
      }
      if (index + 1 === points.length) return;
      const [low, high, nextLow, nextHigh] = [first + index * 2, first + index * 2 + 1, first + index * 2 + 2, first + index * 2 + 3];
      // Wound to face the road, whichever side of it the barrier is on.
      if (side === 1) indices.push(low, nextLow, high, high, nextLow, nextHigh);
      else indices.push(low, high, nextLow, high, nextHigh, nextLow);
    });
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

function drawCanvas(width: number, height: number, draw: (context: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("2D canvas context unavailable: cannot paint the trackside");
  draw(context);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

/** The concrete of the walls: joints between the blocks, dirt at the foot, the game's name on the road side. */
function createWallTexture(): THREE.Texture {
  const [width, height] = [1024, 256];
  const faces = WALL_PROFILE.length - 1;
  const texture = drawCanvas(width, height, (context) => {
    context.fillStyle = "#a9a8a2";
    context.fillRect(0, 0, width, height);
    // V runs up the road side first: the tall upper face is the third one from the bottom of the picture.
    const top = height * (1 - 3 / faces);
    const tall = height / faces;
    context.fillStyle = "#1d3f73";
    context.fillRect(0, top, width / 2, tall);
    context.fillStyle = "#eef0f1";
    // The face is 0.7 m tall and the picture 12 m long: letters are drawn wide to come out right.
    context.save();
    context.translate(width / 4, top + tall / 2);
    context.scale((width / WALL_PICTURE_LENGTH) / (tall / 0.7), 1);
    context.font = `italic 900 ${tall * 0.86}px system-ui, sans-serif`;
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.fillText("CREST", 0, tall * 0.04);
    context.restore();
    context.fillStyle = "rgba(40, 34, 26, 0.35)";
    context.fillRect(0, height - tall * 1.3, width, tall * 1.3);
    context.fillStyle = "rgba(30, 30, 30, 0.6)";
    for (let block = 0; block < 4; block++) context.fillRect((block * width) / 4, 0, 2, height);
  });
  texture.wrapS = THREE.RepeatWrapping;
  texture.repeat.set(1 / WALL_PICTURE_LENGTH, 1);
  return texture;
}

function createBoardTexture(kind: BoardKind): THREE.Texture {
  const { width, height } = boardSize(kind);
  const scale = 200;
  return drawCanvas(width * scale, height * scale, (context) => {
    const [w, h] = [width * scale, height * scale];
    if (kind === "left" || kind === "right") {
      context.fillStyle = "#c8281f";
      context.fillRect(0, 0, w, h);
      context.strokeStyle = "#f2f3f4";
      context.lineWidth = h * 0.17;
      // Drawn pointing left, and mirrored for a right-hander.
      if (kind === "right") {
        context.translate(w, 0);
        context.scale(-1, 1);
      }
      for (const tip of [0.1, 0.38, 0.66]) {
        context.beginPath();
        context.moveTo(w * (tip + 0.2), h * 0.14);
        context.lineTo(w * tip, h * 0.5);
        context.lineTo(w * (tip + 0.2), h * 0.86);
        context.stroke();
      }
      return;
    }
    context.fillStyle = "#f2f3f4";
    context.fillRect(0, 0, w, h);
    context.fillStyle = "#15171a";
    context.font = `800 ${h * 0.36}px system-ui, sans-serif`;
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.fillText(kind, w / 2, h * 0.3, w * 0.86);
    // One bar per fifty metres left: read at a glance before the number is.
    const bars = Number(kind) / 50;
    for (let bar = 0; bar < bars; bar++) context.fillRect(w * 0.12, h * (0.56 + bar * 0.13), w * 0.76, h * 0.075);
  });
}

const mix = (from: number, to: number, share: number): number => from + (to - from) * share;

const UP = new THREE.Vector3(0, 1, 0);
/** Where something stands: upright, turned by `turn` radians, raised by `height`. */
function standing({ x, y, z }: TracksidePoint, turn: number, height: number): THREE.Matrix4 {
  return new THREE.Matrix4().makeRotationAxis(UP, turn).setPosition(x, y + height, z);
}

/** A shape one metre tall, stretched into a post that ends `height` above the ground. */
function post(place: TracksidePoint, turn: number, height: number): THREE.Matrix4 {
  return standing(place, turn, (height - POST_SUNK) / 2).scale(new THREE.Vector3(1, height + POST_SUNK, 1));
}

function instances(geometry: THREE.BufferGeometry, material: THREE.Material | THREE.Material[], places: THREE.Matrix4[]): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(geometry, material, places.length);
  places.forEach((place, index) => mesh.setMatrixAt(index, place));
  return mesh;
}

function createGuardrails(rails: Barrier[]): THREE.Object3D[] {
  const steel = new THREE.MeshStandardMaterial({ color: 0xaab0b5, roughness: 0.42, metalness: 0.75, side: THREE.DoubleSide });
  const posts: THREE.Matrix4[] = [];
  const bands = rails.map((rail) => {
    const last = rail.points.length - 1;
    /** 1 along the rail, down to 0 where it comes out of the ground at either end. */
    const emerged = (index: number): number => Math.min(1, index / RAIL_END, (last - index) / RAIL_END);
    const lift = (index: number): number => mix(-RAIL_BURIED, rail.points[index]?.rise ?? 0, emerged(index));
    rail.points.forEach((point, index) => {
      if (index % 2 === 0 && emerged(index) === 1) posts.push(post(point, point.heading, POST.height + point.rise));
    });
    return new THREE.Mesh(sweep(rail, RAIL_PROFILE, lift), steel);
  });
  const shape = new THREE.BoxGeometry(POST.depth, 1, POST.width);
  return [...bands, instances(shape, new THREE.MeshStandardMaterial({ color: 0x6d7276, roughness: 0.6, metalness: 0.5 }), posts)];
}

/** Tyres lying on one another, turned as one shape: from the road only their bulges are seen. */
function createTyreStack(): THREE.BufferGeometry {
  const outline: THREE.Vector2[] = [];
  for (let tyre = 0; tyre < TYRE.perStack; tyre++) {
    for (const [reach, up] of [[0.84, 0.02], [1, 0.25], [1, 0.75], [0.84, 0.98]] as const) {
      outline.push(new THREE.Vector2(TYRE.radius * reach, (tyre + up) * TYRE.height));
    }
  }
  const top = TYRE.perStack * TYRE.height;
  outline.push(new THREE.Vector2(TYRE.radius * 0.5, top - 0.02), new THREE.Vector2(TYRE.radius * 0.48, top - 0.2), new THREE.Vector2(0, top - 0.2));
  return new THREE.LatheGeometry(outline, 12);
}

function createTyreWalls(tyres: Tyres[]): THREE.Object3D {
  const mesh = instances(
    createTyreStack(),
    new THREE.MeshStandardMaterial({ roughness: 0.85, side: THREE.DoubleSide }),
    tyres.map((stack) => standing(stack, 0, -TYRE.sunk)),
  );
  const colors = TYRE_PAINT.map((paint) => new THREE.Color(paint));
  tyres.forEach(({ block }, index) => {
    const color = colors[block % colors.length];
    if (color) mesh.setColorAt(index, color);
  });
  return mesh;
}

function createBoards(boards: Board[]): THREE.Object3D[] {
  const frame = new THREE.MeshStandardMaterial({ color: 0x4a4e52, roughness: 0.7, metalness: 0.3 });
  const kinds = [...new Set(boards.map(({ kind }) => kind))];
  const legs: THREE.Matrix4[] = [];
  const panels = kinds.map((kind) => {
    const { width, height, centre } = boardSize(kind);
    const places = boards
      .filter((board) => board.kind === kind)
      .map((board) => {
        // Turned to face the cars coming towards it.
        const turn = board.heading + Math.PI;
        const across = new THREE.Vector3(Math.cos(turn), 0, -Math.sin(turn)).multiplyScalar(width * 0.36);
        for (const reach of [1, -1]) {
          const leg = { ...board, x: board.x + across.x * reach, z: board.z + across.z * reach };
          legs.push(post(leg, turn, centre + board.rise));
        }
        return standing(board, turn, centre + board.rise);
      });
    const face = new THREE.MeshStandardMaterial({ map: createBoardTexture(kind), roughness: 0.6 });
    // The faces of a box in order: right, left, top, bottom, front, back.
    return instances(new THREE.BoxGeometry(width, height, 0.05), [frame, frame, frame, frame, face, frame], places);
  });
  // Behind the panel, not through it.
  const leg = new THREE.BoxGeometry(0.06, 1, 0.06).translate(0, 0, -0.06);
  return [...panels, instances(leg, frame, legs)];
}

/** Everything that stands beside the road: guardrails, walls, tyres and boards. Decoration, not solid. */
export function createTracksideView(track: Track): THREE.Group {
  const { guardrails, walls, tyres, boards } = placeTrackside(track);
  const view = new THREE.Group();
  view.add(...createGuardrails(guardrails), createTyreWalls(tyres), ...createBoards(boards));
  if (walls.length > 0) {
    const concrete = new THREE.MeshStandardMaterial({ map: createWallTexture(), roughness: 0.9, side: THREE.DoubleSide });
    view.add(...walls.map((wall) => new THREE.Mesh(sweep(wall, WALL_PROFILE, () => 0), concrete)));
  }
  view.traverse((part) => {
    part.castShadow = true;
    part.receiveShadow = true;
  });
  return view;
}
