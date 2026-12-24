import * as THREE from "three";
import { KERB_WIDTH, buildTrackMesh, shoulderWidth, type MeshData } from "../track/mesh";
import type { Station, Track } from "../track/track";

/** Metres of road covered by one repeat of the surface texture. */
const TEXTURE_LENGTH = 8;

const TREE_SPACING = 16;
/** Trees stand at least this far beyond the foot of the shoulder, and are scattered over this range. */
const TREE_MARGIN = 5;
const TREE_OFFSET_RANGE = 34;
/** No tree closer than this to the edge of any stretch of road. */
const TREE_CLEARANCE = 8;

const GANTRY_HEIGHT = 6;

function toGeometry(mesh: MeshData): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(mesh.positions, 3));
  geometry.setAttribute("uv", new THREE.BufferAttribute(mesh.uvs, 2));
  geometry.setIndex(new THREE.BufferAttribute(mesh.indices, 1));
  geometry.computeVertexNormals();
  return geometry;
}

/** Length of one red and one white kerb block together, metres. */
const KERB_PATTERN_LENGTH = 4;

/**
 * Sets up a texture whose V is metres along the track: a whole number of tiles per lap, so the
 * pattern meets itself at the start line.
 */
function repeatAlongLap(texture: THREE.Texture, tileLength: number, lapLength: number): void {
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(1, Math.round(lapLength / tileLength) / lapLength);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
}

/** Red and white blocks alternating along the track. */
function createKerbTexture(lapLength: number): THREE.Texture {
  const canvas = document.createElement("canvas");
  canvas.width = 8;
  canvas.height = 64;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("2D canvas context unavailable: cannot build the kerb texture");
  context.fillStyle = "#c8312b";
  context.fillRect(0, 0, canvas.width, canvas.height / 2);
  context.fillStyle = "#eceef0";
  context.fillRect(0, canvas.height / 2, canvas.width, canvas.height / 2);

  const texture = new THREE.CanvasTexture(canvas);
  repeatAlongLap(texture, KERB_PATTERN_LENGTH, lapLength);
  return texture;
}

/** One tile of road, drawn across the width: tarmac, edge lines just inside the kerbs and a dashed centre line. */
function createRoadTexture(lapLength: number, kerbShare: number): THREE.Texture {
  const width = 512;
  const height = 256;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("2D canvas context unavailable: cannot build the road texture");

  context.fillStyle = "#33373d";
  context.fillRect(0, 0, width, height);

  const kerbWidth = width * kerbShare;
  context.fillStyle = "#eceef0";
  context.fillRect(kerbWidth + 4, 0, 6, height);
  context.fillRect(width - kerbWidth - 10, 0, 6, height);
  // Centre dash over half the tile.
  context.fillRect(width / 2 - 3, 0, 6, height / 2);

  const texture = new THREE.CanvasTexture(canvas);
  repeatAlongLap(texture, TEXTURE_LENGTH, lapLength);
  return texture;
}

/** Hash of an integer to [0, 1): scenery is placed the same way on every run. */
function hash(seed: number): number {
  const value = Math.sin(seed * 127.1 + 311.7) * 43758.5453;
  return value - Math.floor(value);
}

/** Horizontal distance from a point to the nearest part of the centre line. */
function distanceToTrack(track: Track, x: number, z: number): number {
  let nearest = Infinity;
  for (const { position } of track.stations) {
    nearest = Math.min(nearest, Math.hypot(position.x - x, position.z - z));
  }
  return nearest;
}

/**
 * Trees on both sides of the road, on the flat ground beyond the banks. They are the main cue
 * for speed on a track without walls, and are visual only: the car drives through them.
 */
function createTrees(track: Track): THREE.Group {
  const placements: { x: number; z: number; size: number }[] = [];
  const step = Math.max(1, Math.round(TREE_SPACING / track.spacing));

  track.stations.forEach((station, index) => {
    if (index % step !== 0) return;
    for (const side of [1, -1] as const) {
      const seed = index * 2 + (side + 1) / 2;
      // Beyond the foot of the bank: trees are planted on the ground, and one closer in would be buried.
      const offset =
        track.width / 2 + shoulderWidth(track, station, side) + TREE_MARGIN + hash(seed) * TREE_OFFSET_RANGE;
      const flat = Math.hypot(station.left.x, station.left.z);
      const x = station.position.x + (station.left.x / flat) * side * offset;
      const z = station.position.z + (station.left.z / flat) * side * offset;
      // On the inside of a corner the offset can reach another stretch of road, or its bank.
      if (distanceToTrack(track, x, z) < track.width / 2 + TREE_CLEARANCE) continue;
      placements.push({ x, z, size: 0.8 + hash(seed + 0.5) * 0.9 });
    }
  });

  const trunks = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.25, 0.35, 2.4, 6),
    new THREE.MeshStandardMaterial({ color: 0x5b4330, roughness: 1 }),
    placements.length,
  );
  const crowns = new THREE.InstancedMesh(
    new THREE.ConeGeometry(2.2, 6, 7),
    new THREE.MeshStandardMaterial({ color: 0x2f6b3a, roughness: 1 }),
    placements.length,
  );
  const transform = new THREE.Object3D();
  placements.forEach(({ x, z, size }, index) => {
    transform.scale.setScalar(size);
    transform.position.set(x, 1.2 * size, z);
    transform.updateMatrix();
    trunks.setMatrixAt(index, transform.matrix);
    transform.position.set(x, 5.2 * size, z);
    transform.updateMatrix();
    crowns.setMatrixAt(index, transform.matrix);
  });
  trunks.castShadow = true;
  crowns.castShadow = true;

  const trees = new THREE.Group();
  trees.add(trunks, crowns);
  return trees;
}

/** Arch over the start line, with a chequered band on the road beneath it. */
function createStartGantry(track: Track, start: Station): THREE.Group {
  const frame = new THREE.MeshStandardMaterial({ color: 0x20242b, roughness: 0.6, metalness: 0.4 });
  const span = track.width + 3;

  const beam = new THREE.Mesh(new THREE.BoxGeometry(span, 0.9, 0.5), frame);
  beam.position.y = GANTRY_HEIGHT;
  const gantry = new THREE.Group();
  gantry.add(beam);
  for (const side of [1, -1]) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.5, GANTRY_HEIGHT, 0.5), frame);
    post.position.set((side * span) / 2, GANTRY_HEIGHT / 2, 0);
    gantry.add(post);
  }

  const squares = 12;
  const size = track.width / squares;
  const tile = new THREE.PlaneGeometry(size, size);
  const white = new THREE.MeshStandardMaterial({ color: 0xeceef0 });
  const black = new THREE.MeshStandardMaterial({ color: 0x15171a });
  for (let column = 0; column < squares; column++) {
    for (let row = 0; row < 2; row++) {
      const square = new THREE.Mesh(tile, (column + row) % 2 === 0 ? white : black);
      square.rotation.x = -Math.PI / 2;
      // A few centimetres above the road, so it does not fight the surface for depth.
      square.position.set((column + 0.5) * size - track.width / 2, 0.03, (row - 0.5) * size);
      gantry.add(square);
    }
  }
  gantry.traverse((part) => {
    part.castShadow = true;
  });

  gantry.position.set(start.position.x, start.position.y, start.position.z);
  gantry.rotation.y = Math.atan2(start.forward.x, start.forward.z);
  return gantry;
}

/** Builds everything visible of a track: road, shoulders, trees and the start gantry. */
export function createTrackView(track: Track): THREE.Group {
  const mesh = buildTrackMesh(track);

  const road = new THREE.Mesh(
    toGeometry(mesh.road),
    new THREE.MeshStandardMaterial({
      map: createRoadTexture(track.length, KERB_WIDTH / track.width),
      roughness: 0.9,
    }),
  );
  const shoulders = new THREE.Mesh(
    toGeometry(mesh.shoulders),
    new THREE.MeshStandardMaterial({ color: 0x4f7a3c, roughness: 1 }),
  );
  const view = new THREE.Group();
  const kerbs = new THREE.Mesh(
    toGeometry(mesh.kerbs),
    new THREE.MeshStandardMaterial({
      map: createKerbTexture(track.length),
      roughness: 0.8,
      // The outer wall of a raised kerb is seen from the grass side.
      side: THREE.DoubleSide,
      // Flat kerbs lie a centimetre above the tarmac: this keeps the two from flickering at a distance.
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }),
  );
  // The track is terrain: a crest has to shade the road behind it and a banking the grass below,
  // or the low sun lights slopes it cannot reach. These are open surfaces, so both of their faces
  // go into the shadow map.
  for (const surface of [road, shoulders, kerbs]) {
    surface.receiveShadow = true;
    surface.castShadow = true;
    surface.material.shadowSide = THREE.DoubleSide;
  }

  view.add(road, shoulders, kerbs, createTrees(track));
  const start = track.stations[0];
  if (start) view.add(createStartGantry(track, start));
  return view;
}
