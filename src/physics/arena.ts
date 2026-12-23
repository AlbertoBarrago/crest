import type { Quat, Vec3 } from "./math";

/**
 * Static box of the handling test arena. Physics and rendering both build from this list,
 * so what the car hits is always what the player sees.
 */
export interface ArenaBox {
  kind: "ramp" | "block";
  halfExtents: Vec3;
  position: Vec3;
  /** Upward slope along +Z, degrees. */
  inclineDeg: number;
  /** Rotation around +Y, degrees. */
  yawDeg: number;
}

export const GROUND_HALF_SIZE = 400;

/** Builds a ramp whose low edge sits flush with the ground at `entry`, rising along its heading. */
function ramp(entry: Vec3, halfWidth: number, length: number, inclineDeg: number, yawDeg = 0): ArenaBox {
  const incline = (inclineDeg * Math.PI) / 180;
  const yaw = (yawDeg * Math.PI) / 180;
  const halfThickness = 0.2;
  const halfLength = length / 2;
  // Centre of the box, measured from the low edge of its top face.
  const along = halfLength * Math.cos(incline) + halfThickness * Math.sin(incline);
  const up = halfLength * Math.sin(incline) - halfThickness * Math.cos(incline);
  return {
    kind: "ramp",
    halfExtents: { x: halfWidth, y: halfThickness, z: halfLength },
    position: {
      x: entry.x + Math.sin(yaw) * along,
      y: entry.y + up,
      z: entry.z + Math.cos(yaw) * along,
    },
    inclineDeg,
    yawDeg,
  };
}

export const ARENA_BOXES: readonly ArenaBox[] = [
  // Straight ahead of the spawn: a gentle jump to take flat out.
  ramp({ x: 0, y: 0, z: 70 }, 5, 14, 9),
  // A steeper kicker further on.
  ramp({ x: 0, y: 0, z: 190 }, 5, 10, 15),
  // Side ramp reached after a 90 degree left turn, to practise lining up a jump.
  ramp({ x: 60, y: 0, z: 120 }, 5, 12, 12, 90),
  // Slalom blocks to feel the steering response.
  ...[0, 1, 2, 3, 4].map(
    (index): ArenaBox => ({
      kind: "block",
      halfExtents: { x: 0.6, y: 0.6, z: 0.6 },
      position: { x: -40, y: 0.6, z: 30 + index * 22 },
      inclineDeg: 0,
      yawDeg: 0,
    }),
  ),
];

/** Orientation of an arena box: incline around X applied first, then yaw around Y. */
export function arenaBoxRotation(box: ArenaBox): Quat {
  // A positive rotation around +X tips +Z downward, hence the sign flip for an upward slope.
  const halfPitch = (-box.inclineDeg * Math.PI) / 360;
  const halfYaw = (box.yawDeg * Math.PI) / 360;
  const sp = Math.sin(halfPitch);
  const cp = Math.cos(halfPitch);
  const sy = Math.sin(halfYaw);
  const cy = Math.cos(halfYaw);
  // q = qYaw * qPitch
  return { x: cy * sp, y: sy * cp, z: -sy * sp, w: cy * cp };
}
