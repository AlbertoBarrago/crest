/** Something with a page of its own on the web. */
interface Link {
  name: string;
  url: string;
}

export interface Credit extends Link {
  by?: Link;
  licence: Link;
  /** What it is in the game, and what was changed in it. */
  about: string;
  /** The files under `public` it accounts for. The tests look for what is missing here and below. */
  files?: readonly string[];
  /** The modules it accounts for, by the name they are imported with. */
  modules?: readonly string[];
}

export interface CreditSection {
  title: string;
  credits: readonly Credit[];
}

const CC0: Link = { name: "CC0 1.0", url: "https://creativecommons.org/publicdomain/zero/1.0/" };
const POLY_HAVEN: Link = { name: "Poly Haven", url: "https://polyhaven.com" };

export const CREATOR: Link = { name: "Alberto Barrago", url: "https://github.com/AlbertoBarrago" };
export const SOURCE: Link = { name: "Source code", url: "https://github.com/AlbertoBarrago/crest" };
export const SOURCE_LICENCE: Link = { name: "MIT", url: "https://github.com/AlbertoBarrago/crest/blob/main/LICENSE" };

/**
 * The licences of the libraries, word for word: they ask to travel with the code, and the build drops
 * the notices inside it. A library added below needs its own in there.
 */
export const LICENCES_FILE = "licences.txt";

/** Everything in the game that somebody else made. The README tells the same, at more length. */
export const CREDITS: readonly CreditSection[] = [
  {
    title: "Car",
    credits: [
      {
        name: "Fictional supercar - V12 Goblin",
        url: "https://sketchfab.com/3d-models/fictional-supercar-v12-goblin-0a20e49ad5774d778567cb5c3f345786",
        by: { name: "ollitei", url: "https://sketchfab.com/ollitei" },
        licence: { name: "CC BY 4.0", url: "https://creativecommons.org/licenses/by/4.0/" },
        about: "The Emberline. Modified: materials converted, compressed and repainted.",
        files: ["models/goblin.glb"],
      },
    ],
  },
  {
    title: "Trees, grass and tarmac",
    credits: [
      {
        name: "Fir Tree 01",
        url: "https://polyhaven.com/a/fir_tree_01",
        by: POLY_HAVEN,
        licence: CC0,
        about: "Needles and bark.",
        files: ["textures/fir-bough.webp", "textures/fir-bark.webp"],
      },
      {
        name: "Jacaranda Tree",
        url: "https://polyhaven.com/a/jacaranda_tree",
        by: POLY_HAVEN,
        licence: CC0,
        about: "Leaves.",
        files: ["textures/leaf-spray.webp"],
      },
      {
        name: "Leafy Grass",
        url: "https://polyhaven.com/a/leafy_grass",
        by: POLY_HAVEN,
        licence: CC0,
        about: "The ground beside the road.",
        files: ["textures/grass-detail.webp", "textures/grass-normal.webp"],
      },
      {
        name: "Grass Medium 01",
        url: "https://polyhaven.com/a/grass_medium_01",
        by: POLY_HAVEN,
        licence: CC0,
        about: "Tufts of grass.",
        files: ["textures/grass-tuft.webp"],
      },
      {
        name: "Asphalt Track",
        url: "https://polyhaven.com/a/asphalt_track",
        by: POLY_HAVEN,
        licence: CC0,
        about: "The road.",
        files: ["textures/tarmac-detail.webp", "textures/tarmac-normal.webp"],
      },
    ],
  },
  {
    title: "Software",
    credits: [
      {
        name: "Three.js",
        url: "https://threejs.org",
        licence: { name: "MIT", url: "https://github.com/mrdoob/three.js/blob/dev/LICENSE" },
        about: "Draws the game.",
        modules: ["three"],
      },
      {
        name: "earcut",
        url: "https://github.com/mapbox/earcut",
        by: { name: "Mapbox", url: "https://github.com/mapbox" },
        licence: { name: "ISC", url: "https://github.com/mapbox/earcut/blob/main/LICENSE" },
        about: "Part of Three.js.",
      },
      {
        name: "Rapier",
        url: "https://rapier.rs",
        by: { name: "Dimforge", url: "https://dimforge.com" },
        licence: { name: "Apache 2.0", url: "https://github.com/dimforge/rapier.js/blob/master/LICENSE" },
        about: "The physics.",
        modules: ["@dimforge/rapier3d-compat"],
      },
      {
        name: "meshoptimizer",
        url: "https://github.com/zeux/meshoptimizer",
        by: { name: "Arseny Kapoulkine", url: "https://github.com/zeux" },
        licence: { name: "MIT", url: "https://github.com/zeux/meshoptimizer/blob/master/LICENSE.md" },
        about: "Unpacks the model of the car.",
        modules: ["three/addons/libs/meshopt_decoder.module.js"],
      },
    ],
  },
];
