import * as THREE from "three";

const TEXTURES_URL = `${import.meta.env.BASE_URL}textures/`;

/** Metres of ground covered by one repeat of the photographed grass and of the photographed tarmac. */
const GRASS_TILE = 3;
const TARMAC_TILE = 2;
const GRASS_COLOR = 0x5a7a34;

/**
 * A repeating texture that is a flat colour until its picture arrives, and stays one if it never
 * does: surfaces can be built and drawn at once, without waiting for the network.
 */
function loadSurface(name: string, flat: string, colorSpace: THREE.ColorSpace): THREE.Texture {
  const canvas = document.createElement("canvas");
  canvas.width = 1;
  canvas.height = 1;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("2D canvas context unavailable: cannot build a surface texture");
  context.fillStyle = flat;
  context.fillRect(0, 0, 1, 1);

  const texture = new THREE.Texture<TexImageSource>(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.colorSpace = colorSpace;
  texture.anisotropy = 8;
  texture.needsUpdate = true;
  new THREE.ImageLoader()
    .loadAsync(`${TEXTURES_URL}${name}`)
    .then((image) => {
      // The size changes, so the texture has to be allocated again on the graphics card.
      texture.dispose();
      texture.image = image;
      texture.needsUpdate = true;
    })
    .catch((error: unknown) => console.error(`Texture ${name} not loaded, using a flat colour`, error));
  return texture;
}

/** Colour of a detail picture that changes nothing: half of white in linear light, doubled in the shader. */
const NEUTRAL_DETAIL = "rgb(188, 188, 188)";
const FLAT_NORMAL = "rgb(128, 128, 255)";

function insertAfter(source: string, include: string, code: string): string {
  if (!source.includes(include)) throw new Error(`The standard material's shader has no ${include}`);
  return source.replace(include, `${include}\n${code}`);
}

/**
 * Grass for the ground and the banks alike. It is laid by position in the world, not by the
 * mesh's own coordinates, so the two meet without a seam. The same picture is read at two sizes
 * and slow noise shifts its colour, dry here and lush there, which hides that it repeats.
 */
export function createGrassMaterial(): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({ color: GRASS_COLOR, roughness: 1 });
  const detail = { value: loadSurface("grass-detail.webp", NEUTRAL_DETAIL, THREE.SRGBColorSpace) };
  const relief = { value: loadSurface("grass-normal.webp", FLAT_NORMAL, THREE.NoColorSpace) };
  material.onBeforeCompile = (shader) => {
    shader.uniforms.grassDetail = detail;
    shader.uniforms.grassRelief = relief;
    shader.vertexShader = insertAfter(shader.vertexShader, "#include <common>", "varying vec2 vGrass;");
    shader.vertexShader = insertAfter(
      shader.vertexShader,
      "#include <begin_vertex>",
      "vGrass = ( modelMatrix * vec4( position, 1.0 ) ).xz;",
    );
    shader.fragmentShader = insertAfter(
      shader.fragmentShader,
      "#include <common>",
      /* glsl */ `
      varying vec2 vGrass;
      uniform sampler2D grassDetail;
      uniform sampler2D grassRelief;
      float grassHash( vec2 p ) { return fract( sin( dot( p, vec2( 12.9898, 78.233 ) ) ) * 43758.5453 ); }
      float grassNoise( vec2 p ) {
        vec2 cell = floor( p );
        vec2 t = fract( p );
        t = t * t * ( 3.0 - 2.0 * t );
        return mix(
          mix( grassHash( cell ), grassHash( cell + vec2( 1.0, 0.0 ) ), t.x ),
          mix( grassHash( cell + vec2( 0.0, 1.0 ) ), grassHash( cell + vec2( 1.0, 1.0 ) ), t.x ),
          t.y );
      }`,
    );
    shader.fragmentShader = insertAfter(
      shader.fragmentShader,
      "#include <map_fragment>",
      /* glsl */ `
      vec2 grassUv = vGrass / ${GRASS_TILE.toFixed(1)};
      // The large reading is turned, so that the two grids never line up.
      vec2 grassFarUv = mat2( 0.8, 0.6, -0.6, 0.8 ) * grassUv * 0.137;
      diffuseColor.rgb *= 2.0 * texture2D( grassDetail, grassUv ).rgb;
      diffuseColor.rgb *= mix( vec3( 1.0 ), 2.0 * texture2D( grassDetail, grassFarUv ).rgb, 0.7 );
      float patches = 0.6 * grassNoise( vGrass / 23.0 ) + 0.4 * grassNoise( vGrass / 6.5 );
      diffuseColor.rgb *= mix( vec3( 0.72, 0.86, 0.7 ), vec3( 1.42, 1.16, 0.9 ), smoothstep( 0.2, 0.8, patches ) );`,
    );
    shader.fragmentShader = insertAfter(
      shader.fragmentShader,
      "#include <normal_fragment_maps>",
      /* glsl */ `
      vec2 grassSlope = texture2D( grassRelief, grassUv ).xy * 2.0 - 1.0;
      normal = normalize( normal + 0.8 * ( viewMatrix * vec4( grassSlope.x, 0.0, grassSlope.y, 0.0 ) ).xyz );`,
    );
  };
  return material;
}

/**
 * The road: `markings` is the painted surface across the whole width, with its lines and its
 * wear, and photographed tarmac gives it grain and relief up close.
 * The mesh's coordinates are the share of the width across and metres along.
 */
export function createTarmacMaterial(markings: THREE.Texture, width: number, lapLength: number): THREE.MeshStandardMaterial {
  const relief = loadSurface("tarmac-normal.webp", FLAT_NORMAL, THREE.NoColorSpace);
  // A whole number of tiles per lap, so that the pattern meets itself at the start line.
  relief.repeat.set(width / TARMAC_TILE, Math.round(lapLength / TARMAC_TILE) / lapLength);
  const detail = { value: loadSurface("tarmac-detail.webp", NEUTRAL_DETAIL, THREE.SRGBColorSpace) };
  const material = new THREE.MeshStandardMaterial({
    map: markings,
    normalMap: relief,
    normalScale: new THREE.Vector2(0.7, 0.7),
    roughness: 0.82,
  });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.tarmacDetail = detail;
    shader.fragmentShader = insertAfter(shader.fragmentShader, "#include <common>", "uniform sampler2D tarmacDetail;");
    shader.fragmentShader = insertAfter(
      shader.fragmentShader,
      "#include <map_fragment>",
      "diffuseColor.rgb *= 2.0 * texture2D( tarmacDetail, vNormalMapUv ).rgb;",
    );
  };
  return material;
}
