import * as THREE from "three";
import type { RacingLineMode } from "../settings/settings";
import type { RacingLinePoint } from "../track/racingLine";
import type { Track } from "../track/track";

export interface RacingLineView {
  readonly object: THREE.Object3D;
  /** Shows the whole line, only where to brake, or nothing. */
  setMode(mode: RacingLineMode): void;
}

const WIDTH = 0.9;
/** Above the tarmac and its painted lines, so that it does not fight them for depth. */
const HEIGHT = 0.04;
/** Metres of line covered by one chevron and the gap after it. */
const CHEVRON_LENGTH = 4;
const OPACITY = 0.6;

const FLAT_OUT = new THREE.Color(0x2ee66b);
const BRAKING = new THREE.Color(0xff3b30);
/** Stations over which the colour turns from one to the other, so that a zone does not start on a hard edge. */
const BLEND_STATIONS = 4;

/** One chevron pointing up the texture, white on nothing: the line shows which way the lap goes. */
function createChevronTexture(lapLength: number): THREE.Texture {
  const size = 128;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("2D canvas context unavailable: cannot build the racing line texture");
  context.fillStyle = "#ffffff";
  context.beginPath();
  // Canvas rows run down and texture V runs up, with V growing along the lap: the tip is at the top row.
  context.moveTo(size / 2, size * 0.1);
  context.lineTo(size * 0.95, size * 0.6);
  context.lineTo(size * 0.95, size * 0.9);
  context.lineTo(size / 2, size * 0.4);
  context.lineTo(size * 0.05, size * 0.9);
  context.lineTo(size * 0.05, size * 0.6);
  context.closePath();
  context.fill();

  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapT = THREE.RepeatWrapping;
  // A whole number of chevrons per lap, so that the pattern meets itself at the start line.
  texture.repeat.set(1, Math.round(lapLength / CHEVRON_LENGTH) / lapLength);
  texture.anisotropy = 8;
  return texture;
}

/**
 * The racing line painted on the road: chevrons along it, green where the car can stay on the
 * throttle and red where it has to brake. It is a guide, not a surface: nothing collides with it.
 */
export function createRacingLineView(track: Track, line: readonly RacingLinePoint[]): RacingLineView {
  const count = line.length;
  const positions = new Float32Array((count + 1) * 2 * 3);
  const uvs = new Float32Array((count + 1) * 2 * 2);
  const colors = new Float32Array((count + 1) * 2 * 3);
  /** The stretches that say "brake", and the rest: two meshes on the same vertices, shown or hidden apart. */
  const brakingIndices: number[] = [];
  const throttleIndices: number[] = [];
  const color = new THREE.Color();

  // One row more than there are stations: the last repeats the first, to close the loop.
  for (let row = 0; row <= count; row++) {
    const index = row % count;
    const point = line[index];
    const station = track.stations[index];
    if (!point || !station) throw new Error("The racing line does not match the track it is drawn on");

    let braking = 0;
    for (let near = -BLEND_STATIONS; near <= BLEND_STATIONS; near++) {
      if (line[(index + near + count) % count]?.braking) braking++;
    }
    color.lerpColors(FLAT_OUT, BRAKING, braking / (BLEND_STATIONS * 2 + 1));

    [1, -1].forEach((side, column) => {
      const vertex = row * 2 + column;
      const across = (side * WIDTH) / 2;
      positions.set(
        [
          point.position.x + station.left.x * across + station.up.x * HEIGHT,
          point.position.y + station.left.y * across + station.up.y * HEIGHT,
          point.position.z + station.left.z * across + station.up.z * HEIGHT,
        ],
        vertex * 3,
      );
      uvs.set([column, row * track.spacing], vertex * 2);
      colors.set([color.r, color.g, color.b], vertex * 3);
    });
    if (row < count) {
      const stretch = braking > 0 ? brakingIndices : throttleIndices;
      stretch.push(row * 2, row * 2 + 1, row * 2 + 2, row * 2 + 1, row * 2 + 3, row * 2 + 2);
    }
  }

  const attributes = {
    position: new THREE.BufferAttribute(positions, 3),
    uv: new THREE.BufferAttribute(uvs, 2),
    color: new THREE.BufferAttribute(colors, 3),
  };
  const material = new THREE.MeshBasicMaterial({
    alphaMap: createChevronTexture(track.length),
    vertexColors: true,
    transparent: true,
    opacity: OPACITY,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const stretch = (indices: number[]): THREE.Mesh => {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", attributes.position);
    geometry.setAttribute("uv", attributes.uv);
    geometry.setAttribute("color", attributes.color);
    geometry.setIndex(indices);
    const mesh = new THREE.Mesh(geometry, material);
    // After the skid marks and other things lying on the road.
    mesh.renderOrder = 1;
    return mesh;
  };
  const brakingZones = stretch(brakingIndices);
  const throttleZones = stretch(throttleIndices);

  return {
    object: new THREE.Group().add(brakingZones, throttleZones),
    setMode(mode) {
      brakingZones.visible = mode !== "off";
      throttleZones.visible = mode === "full";
    },
  };
}
