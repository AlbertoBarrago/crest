import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { hash } from "../core/noise";
import { TREE_BOX, type TreeSpecies } from "./treeBox";

export interface TreePlacement {
  species: TreeSpecies;
  x: number;
  /** Height of its foot, metres. */
  y: number;
  z: number;
  size: number;
  /** Any number: decides the turn, the proportions and the shade of this tree. */
  seed: number;
}

export interface Forest {
  readonly object: THREE.Object3D;
  /** Draws the trees around `viewer` in full and the rest as flat pictures. Cheap to call every frame. */
  update(viewer: THREE.Vector3): void;
}

const TEXTURES_URL = `${import.meta.env.BASE_URL}textures/`;

/** The part of the world the shadow map covers, as a strip along the light around the car. */
export interface ShadowReach {
  /** Direction towards the sun. */
  direction: THREE.Vector3;
  /** Half the width of the map across the light, metres. */
  halfWidth: number;
  /** How far the map reaches along the light, each way, metres. */
  halfLength: number;
}

/** Trees closer than this are drawn in full wherever they stand, metres, unless it is asked otherwise. */
const FULL_DETAIL_DISTANCE = 100;
/** The split between full trees and pictures is redone each time the viewer has moved this far, metres. */
const UPDATE_DISTANCE = 6;
/**
 * Added around the shadow map, metres: map and split are both centred on the car, but the split
 * lags by `UPDATE_DISTANCE`, and a crown is wider than its trunk.
 */
const SHADOW_MARGIN = 12 + UPDATE_DISTANCE + 6;
/** Alpha below this is a hole between the leaves. */
const LEAF_CUTOUT = 0.4;
const PICTURE_CUTOUT = 0.35;
/** Pixels across the picture of a distant tree. */
const PICTURE_SIZE = 512;

/**
 * Whether a tree at this offset from the viewer is drawn in full: when it is near, or when its
 * shadow can fall inside the shadow map, since only full trees cast one. `dy` is how much higher
 * than the viewer it stands: the light comes down at an angle, and so does the strip the map covers.
 * `near` is how close it has to be to count as near, metres.
 */
export function needsFullTree(dx: number, dz: number, shadows: ShadowReach, dy = 0, near = FULL_DETAIL_DISTANCE): boolean {
  if (Math.hypot(dx, dz) < near) return true;
  const { direction, halfWidth, halfLength } = shadows;
  const flat = Math.hypot(direction.x, direction.z);
  const along = (dx * direction.x + dy * direction.y + dz * direction.z) / flat;
  const across = (dx * direction.z - dz * direction.x) / flat;
  return Math.abs(across) < halfWidth + SHADOW_MARGIN && Math.abs(along) < halfLength + SHADOW_MARGIN;
}

interface Card {
  /** Where the card is attached: the middle of the lower edge of its picture. */
  root: THREE.Vector3;
  /** Direction the picture's upward axis points to. */
  along: THREE.Vector3;
  /** Direction the card faces, before it is squared to `along`. */
  facing: THREE.Vector3;
  width: number;
  length: number;
  /** How far the tip hangs below the straight line, metres. */
  droop: number;
}

/**
 * Leaf cards as one geometry. Each is bent once across the middle. The normals are not the
 * cards' own: they point away from `heart`, the middle of the crown, so that the light rolls
 * around the whole crown instead of catching each card at a different angle.
 */
function buildCards(cards: Card[], heart: (point: THREE.Vector3) => THREE.Vector3): THREE.BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  for (const { root, along, facing, width, length, droop } of cards) {
    const across = new THREE.Vector3().crossVectors(along, facing).normalize();
    const first = positions.length / 3;
    for (const v of [0, 0.5, 1]) {
      for (const u of [0, 1]) {
        const point = root
          .clone()
          .addScaledVector(along, length * v)
          .addScaledVector(across, width * (u - 0.5));
        point.y -= droop * v * v;
        const normal = point.clone().sub(heart(point)).normalize();
        positions.push(point.x, point.y, point.z);
        normals.push(normal.x, normal.y, normal.z);
        uvs.push(u, v);
      }
    }
    for (const row of [first, first + 2]) indices.push(row, row + 1, row + 2, row + 1, row + 3, row + 2);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  return geometry;
}

const UP = new THREE.Vector3(0, 1, 0);
const outward = (turn: number): THREE.Vector3 => new THREE.Vector3(Math.cos(turn), 0, Math.sin(turn));

/** A tapering limb from one point to another. */
function createLimb(from: THREE.Vector3, to: THREE.Vector3, baseRadius: number, tipRadius: number): THREE.BufferGeometry {
  const along = to.clone().sub(from);
  const limb = new THREE.CylinderGeometry(tipRadius, baseRadius, along.length(), 7, 1, true);
  limb.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, along.clone().normalize()));
  return limb.translate((from.x + to.x) / 2, (from.y + to.y) / 2, (from.z + to.z) / 2);
}

interface TreeShape {
  wood: THREE.BufferGeometry;
  leaves: THREE.BufferGeometry;
}

/** A fir: whorls of boughs up a straight trunk, long and hanging at the bottom, short and raised at the top. */
function createFir(): TreeShape {
  const height = 11.6;
  const lowest = 1.3;
  const whorls = 17;
  const cards: Card[] = [];
  for (let whorl = 0; whorl < whorls; whorl++) {
    const rise = whorl / (whorls - 1);
    const y = lowest + (height - 1.5 - lowest) * rise ** 0.92;
    const reach = 0.55 + 2.55 * (1 - rise) ** 0.85;
    const boughs = Math.round(8 - 3 * rise);
    for (let bough = 0; bough < boughs; bough++) {
      const seed = whorl * 31 + bough;
      const turn = ((bough + hash(seed) * 0.7) / boughs + whorl * 0.38) * Math.PI * 2;
      const out = outward(turn);
      const length = reach * (0.82 + hash(seed + 0.3) * 0.3);
      const along = out.clone().addScaledVector(UP, -0.3 + rise * 0.95 + (hash(seed + 0.6) - 0.5) * 0.2).normalize();
      const root = new THREE.Vector3(0, y + (hash(seed + 0.9) - 0.5) * 0.3, 0);
      const side = new THREE.Vector3().crossVectors(UP, out);
      // Rolled about their own length, or a bough at eye level would be seen edge on and vanish.
      const roll = (hash(seed + 0.4) < 0.5 ? -1 : 1) * (0.45 + hash(seed + 0.7) * 0.5);
      const facing = UP.clone().addScaledVector(side, roll);
      cards.push({ root, along, facing, width: length * 0.95, length, droop: length * 0.12 });
    }
  }
  // The leader: two crossed cards standing on the top of the trunk.
  for (const turn of [0, Math.PI / 2]) {
    cards.push({ root: new THREE.Vector3(0, height - 2.2, 0), along: UP, facing: outward(turn), width: 1.5, length: 2.2, droop: 0 });
  }
  return {
    wood: createLimb(new THREE.Vector3(0, -0.2, 0), new THREE.Vector3(0, height - 0.8, 0), 0.24, 0.03),
    leaves: buildCards(cards, (point) => new THREE.Vector3(0, point.y - 0.9, 0)),
  };
}

/** A broadleaf: a short trunk forking into limbs, each ending in clumps of leaves that make up a round crown. */
function createBroadleaf(): TreeShape {
  const heart = new THREE.Vector3(0, 5.6, 0);
  const fork = new THREE.Vector3(0.08, 2.5, -0.05);
  const wood = [createLimb(new THREE.Vector3(0, -0.2, 0), fork, 0.3, 0.2)];
  const cards: Card[] = [];
  const clumps = 30;
  for (let clump = 0; clump < clumps; clump++) {
    // Evenly spread directions (a Fibonacci sphere), then shaken; the underside is left thinner.
    const lift = 1 - (2 * (clump + 0.5)) / clumps;
    const flat = Math.sqrt(1 - lift * lift);
    const direction = outward(clump * 2.39996 + hash(clump) * 0.5).multiplyScalar(flat).addScaledVector(UP, lift * 0.8);
    const distance = 1.5 + hash(clump + 0.2) * 0.75;
    const centre = heart.clone().addScaledVector(direction, distance);
    if (clump % 4 === 1 && lift > -0.6) wood.push(createLimb(fork, centre, 0.13, 0.03));
    for (let leaf = 0; leaf < 4; leaf++) {
      const seed = clump * 13 + leaf;
      const spread = new THREE.Vector3(hash(seed + 0.1) - 0.5, hash(seed + 0.4) - 0.35, hash(seed + 0.7) - 0.5);
      const along = direction.clone().addScaledVector(spread, 1.7).normalize();
      const facing = new THREE.Vector3(hash(seed + 0.2) - 0.5, hash(seed + 0.5) - 0.5, hash(seed + 0.8) - 0.5).normalize();
      const length = 1.7 + hash(seed + 0.9) * 0.6;
      cards.push({ root: centre.clone().addScaledVector(along, -length * 0.4), along, facing, width: length * 1.15, length, droop: 0.2 });
    }
  }
  return { wood: mergeGeometries(wood), leaves: buildCards(cards, () => new THREE.Vector3(0, heart.y - 0.8, 0)) };
}

/** Two upright cards crossed at the trunk, with the picture of the whole tree on each. */
function createPictureCards(species: TreeSpecies): THREE.BufferGeometry {
  const { width, height } = TREE_BOX[species];
  const cards = [0, Math.PI / 2].map((turn) => ({
    root: new THREE.Vector3(),
    along: UP,
    facing: outward(turn),
    width,
    length: height,
    droop: 0,
  }));
  return buildCards(cards, (point) => new THREE.Vector3(0, point.y - width * 0.25, 0));
}

/**
 * Leaves are seen from both sides, and three.js turns the normal of a back face round. These
 * normals describe the crown, not the card, and must stay as they are on both.
 */
export function keepNormalsOnBackFaces(material: THREE.Material): void {
  material.onBeforeCompile = (shader) => {
    const include = "#include <normal_fragment_begin>";
    if (!shader.fragmentShader.includes(include)) throw new Error("The standard material's shader has changed");
    shader.fragmentShader = shader.fragmentShader.replace(
      include,
      "float faceDirection = 1.0;\nvec3 normal = normalize( vNormal );\nvec3 nonPerturbedNormal = normal;",
    );
  };
}

function createLeafMaterial(map: THREE.Texture, cutout: number): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({
    map,
    alphaTest: cutout,
    // Softens the cut-out edges with the multisampling the scene is drawn with.
    alphaToCoverage: true,
    side: THREE.DoubleSide,
    roughness: 0.9,
  });
  keepNormalsOnBackFaces(material);
  return material;
}

/**
 * Photographs a tree from the side, evenly lit, on a transparent background. The picture holds
 * its plain colours: the light is added where it is shown.
 */
function takePicture(renderer: THREE.WebGLRenderer, species: TreeSpecies, shape: TreeShape, bark: THREE.Texture, leaves: THREE.Texture): THREE.Texture {
  const { width, height } = TREE_BOX[species];
  const target = new THREE.WebGLRenderTarget(PICTURE_SIZE, PICTURE_SIZE, {
    generateMipmaps: true,
    minFilter: THREE.LinearMipmapLinearFilter,
    // Eight bits are too few for dark greens in linear light.
    type: THREE.HalfFloatType,
  });
  // The colour of the empty part shows at the edges of the leaves once the picture is shrunk. It is
  // painted behind the tree: a clear colour is multiplied by its alpha, and would come out black.
  const backdrop = new THREE.Mesh(
    new THREE.PlaneGeometry(width, height).translate(0, height / 2, -15),
    new THREE.MeshBasicMaterial({
      color: species === "fir" ? 0x2f3d1c : 0x4d5c22,
      transparent: true,
      opacity: 0,
      blending: THREE.NoBlending,
    }),
  );
  const scene = new THREE.Scene().add(
    backdrop,
    new THREE.Mesh(shape.wood, new THREE.MeshBasicMaterial({ map: bark })),
    new THREE.Mesh(shape.leaves, new THREE.MeshBasicMaterial({ map: leaves, alphaTest: LEAF_CUTOUT, side: THREE.DoubleSide })),
  );
  const camera = new THREE.OrthographicCamera(-width / 2, width / 2, height, 0, 0.1, 40);
  camera.position.z = 20;

  renderer.setRenderTarget(target);
  renderer.render(scene, camera);
  renderer.setRenderTarget(null);
  return target.texture;
}

async function loadTexture(loader: THREE.TextureLoader, name: string): Promise<THREE.Texture> {
  const texture = await loader.loadAsync(`${TEXTURES_URL}${name}`);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

/** The transform and the tint of one tree, worked out once. */
interface PlantedTree {
  x: number;
  y: number;
  z: number;
  matrix: THREE.Matrix4;
  shade: THREE.Color;
}

function plant(tree: TreePlacement): PlantedTree {
  const slender = 0.9 + hash(tree.seed + 2.2) * 0.25;
  const matrix = new THREE.Matrix4().compose(
    new THREE.Vector3(tree.x, tree.y, tree.z),
    new THREE.Quaternion().setFromAxisAngle(UP, hash(tree.seed + 1.1) * Math.PI * 2),
    new THREE.Vector3(tree.size, tree.size * slender, tree.size),
  );
  // A tint over the photographed leaves: some trees darker, some a little yellower.
  const light = 0.8 + hash(tree.seed + 5.5) * 0.45;
  const warmth = (hash(tree.seed + 4.4) - 0.5) * 0.22;
  return { x: tree.x, y: tree.y, z: tree.z, matrix, shade: new THREE.Color(light * (1 + warmth), light, light * (1 - warmth)) };
}

/** All the trees of one species: a set of full ones and a set of pictures, sharing the same places. */
function createStand(trees: PlantedTree[], shape: TreeShape, pictureCards: THREE.BufferGeometry, materials: { wood: THREE.Material; leaves: THREE.Material; picture: THREE.Material }) {
  const instanced = (geometry: THREE.BufferGeometry, material: THREE.Material): THREE.InstancedMesh => {
    const mesh = new THREE.InstancedMesh(geometry, material, trees.length);
    // The instances change as the viewer moves: a bounding sphere worked out once would be wrong.
    mesh.frustumCulled = false;
    return mesh;
  };
  const wood = instanced(shape.wood, materials.wood);
  const leaves = instanced(shape.leaves, materials.leaves);
  const pictures = instanced(pictureCards, materials.picture);
  for (const mesh of [wood, leaves]) mesh.castShadow = true;
  leaves.receiveShadow = true;

  return {
    meshes: [wood, leaves, pictures],
    split(viewer: THREE.Vector3, shadows: ShadowReach, near: number): void {
      let full = 0;
      let flat = 0;
      for (const { x, y, z, matrix, shade } of trees) {
        if (needsFullTree(x - viewer.x, z - viewer.z, shadows, y - viewer.y, near)) {
          wood.setMatrixAt(full, matrix);
          leaves.setMatrixAt(full, matrix);
          leaves.setColorAt(full++, shade);
        } else {
          pictures.setMatrixAt(flat, matrix);
          pictures.setColorAt(flat++, shade);
        }
      }
      wood.count = full;
      leaves.count = full;
      pictures.count = flat;
      for (const mesh of [wood, leaves, pictures]) {
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      }
    },
  };
}

/**
 * Loads the textures and grows the forest: every tree is an instance of one shape per species,
 * turned, sized and tinted on its own. Far trees are pictures taken here of those same shapes:
 * those further than `near` metres whose shadow does not matter.
 */
export async function loadForest(
  renderer: THREE.WebGLRenderer,
  placements: TreePlacement[],
  shadows: ShadowReach,
  near: number,
): Promise<Forest> {
  const loader = new THREE.TextureLoader();
  const [bark, firLeaves, broadleafLeaves] = await Promise.all([
    loadTexture(loader, "fir-bark.webp"),
    loadTexture(loader, "fir-bough.webp"),
    loadTexture(loader, "leaf-spray.webp"),
  ]);
  bark.wrapS = THREE.RepeatWrapping;
  bark.wrapT = THREE.RepeatWrapping;
  bark.repeat.set(2, 5);

  const wood = new THREE.MeshStandardMaterial({ map: bark, roughness: 1 });
  const species = [
    { name: "fir" as const, shape: createFir(), leaves: firLeaves },
    { name: "broadleaf" as const, shape: createBroadleaf(), leaves: broadleafLeaves },
  ];
  const stands = species.map(({ name, shape, leaves }) =>
    createStand(placements.filter((tree) => tree.species === name).map(plant), shape, createPictureCards(name), {
      wood,
      leaves: createLeafMaterial(leaves, LEAF_CUTOUT),
      picture: createLeafMaterial(takePicture(renderer, name, shape, bark, leaves), PICTURE_CUTOUT),
    }),
  );

  const splitAt = new THREE.Vector3(Infinity, 0, Infinity);
  return {
    object: new THREE.Group().add(...stands.flatMap((stand) => stand.meshes)),
    update(viewer) {
      if (Math.hypot(viewer.x - splitAt.x, viewer.z - splitAt.z) < UPDATE_DISTANCE) return;
      splitAt.copy(viewer);
      for (const stand of stands) stand.split(viewer, shadows, near);
    },
  };
}
