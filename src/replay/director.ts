import { FIXED_STEP_SECONDS } from "../core/loop";
import type { Vec3 } from "../physics/math";
import { bankBeside } from "../track/bank";
import type { Ground } from "../track/ground";
import { bendAt } from "../track/mesh";
import { nearestStation } from "../track/nearest";
import type { Track } from "../track/track";
import { TRACKSIDE_MARGIN, type Board } from "../track/trackside";
import { isTeleport } from "./playback";
import { seesOver } from "./sight";

/** How a stretch of the replay is filmed. */
export type Framing =
  /** From a place beside the road, turning and zooming to follow the car. */
  | { kind: "trackside"; position: Vec3 }
  /** Fixed to the car. Both points are in its frame: +X its left, +Z ahead. */
  | { kind: "mounted"; position: Vec3; lookAt: Vec3 }
  /** From the air, slowly going round the car. `heading` is where it starts, radians around +Y from +Z. */
  | { kind: "aerial"; heading: number };

export interface Shot {
  /** First tick of the shot, and the first one after it. */
  from: number;
  to: number;
  framing: Framing;
}

type Take = "low" | "crane" | "wheel" | "nose" | "aerial";
/** The order of the takes. Seven of them, so that the laps of a race are not all cut the same way. */
const SEQUENCE: readonly Take[] = ["aerial", "low", "wheel", "crane", "low", "nose", "crane"];

const ticksIn = (seconds: number): number => Math.round(seconds / FIXED_STEP_SECONDS);
/** Longest each take lasts. */
const TAKE_TICKS: Record<Take, number> = {
  low: ticksIn(6),
  crane: ticksIn(6),
  wheel: ticksIn(3.5),
  nose: ticksIn(3.5),
  aerial: ticksIn(5),
};
/** What would be left for a shot shorter than this goes to the one before it. */
export const MIN_SHOT_TICKS = ticksIn(1.5);

/** Metres the car drives towards a trackside camera, and away from it, before the picture changes. */
const APPROACH = 95;
const DEPARTURE = 65;
/** Behind the barriers and the boards, and nearer than the trees, metres from the edge of the road. */
const CAMERA_OUT = 4.6;
/** Above the edge of the road, metres. The low one still sees over a guardrail. */
const CAMERA_HEIGHT = { low: 1.6, crane: 6.5 } as const;
/** A board closer than this would fill the picture as the car goes by, metres. */
const BOARD_ROOM = 7;
/**
 * Among hills: how far above whatever is under it a camera stands at least, and where the car has
 * to be in sight of it, metres along the road from it. Further out a crest may hide it for a while.
 */
const ABOVE_LAND = 1.2;
const IN_SIGHT = [-45, -30, -15, 15, 30] as const;
/** The height of the car that has to be seen, metres above the road. */
const CAR_TOP = 0.8;
/** Where to try, in stations from the wanted one. One by one: between two boards of a corner there is little room. */
const SHIFTS = [0, 1, -1, 2, -2, 3, -3, 4, -4, 5, -5] as const;
/** Radius under which the camera has to be outside the bend: from the inside the trees are in the way, metres. */
const BEND_RADIUS = 400;

const MOUNTS = {
  /** Behind a rear wheel, looking up the side of the car to the road ahead. */
  wheel: { kind: "mounted", position: { x: 1.75, y: 0.35, z: -3.1 }, lookAt: { x: 0.7, y: 0.25, z: 3 } },
  /** Ahead of the car, looking back at it and at whoever follows. */
  nose: { kind: "mounted", position: { x: -1.3, y: 0.75, z: 5.2 }, lookAt: { x: 0, y: 0.25, z: 0 } },
} as const satisfies Record<string, Framing>;

/**
 * Decides how a recording is filmed: a list of shots that covers it from the first tick to the
 * last. The whole drive is known in advance, so a trackside camera is set where the car is about
 * to pass, however fast it goes, and the same moment is always filmed in the same way.
 *
 * `path` is where the filmed car is at each tick, and `ground` the land the track lies in.
 */
export function planShots(track: Track, boards: readonly Board[], path: readonly Vec3[], ground: Ground): Shot[] {
  const count = track.stations.length;
  const wrap = (station: number): number => ((station % count) + count) % count;

  /** Metres driven since the first tick. */
  const driven: number[] = [];
  /** The stretches with no teleport in them, each from its first tick to the one after its last. */
  const stretches: { from: number; to: number }[] = [];
  path.forEach((position, tick) => {
    const before = path[tick - 1];
    const stretch = stretches.at(-1);
    if (!before || !stretch || isTeleport(before, position)) {
      stretches.push({ from: tick, to: tick + 1 });
      driven.push(driven.at(-1) ?? 0);
      return;
    }
    stretch.to = tick + 1;
    driven.push((driven.at(-1) ?? 0) + Math.hypot(position.x - before.x, position.z - before.z));
  });

  /** The tick by which the car has driven `metres` more than at `from`, and `limit` at the latest. */
  const tickAfter = (from: number, metres: number, limit: number): number => {
    const target = (driven[from] ?? 0) + metres;
    let tick = from;
    while (tick < limit && (driven[tick] ?? 0) < target) tick++;
    return tick;
  };

  const placeCamera = (station: number, side: 1 | -1, height: number): Vec3 | null => {
    const { edge, outward } = bankBeside(track, wrap(station), 0, side, ground);
    const place = { x: edge.x + outward.x * CAMERA_OUT, y: edge.y + height, z: edge.z + outward.z * CAMERA_OUT };
    const { terrain } = ground;
    if (terrain) {
      place.y = Math.max(place.y, terrain.surfaceAt(place.x, place.z) + ABOVE_LAND);
      for (const along of IN_SIGHT) {
        const car = track.stations[wrap(station + Math.round(along / track.spacing))]?.position;
        if (car && !seesOver(terrain, place, { ...car, y: car.y + CAR_TOP })) return null;
      }
    }
    const away = ({ x, z }: { x: number; z: number }): number => Math.hypot(x - place.x, z - place.z);
    const onAnotherRoad = track.stations.some(({ position }) => away(position) < track.width / 2 + TRACKSIDE_MARGIN);
    return onAnotherRoad || boards.some((board) => away(board) < BOARD_ROOM) ? null : place;
  };

  let straightSide: 1 | -1 = 1;
  /** A camera beside the road where the car passes at `tick`, or null if there is no room for one. */
  const filmFromTrackside = (tick: number, height: number): Framing | null => {
    const passing = path[tick];
    if (!passing) return null;
    const station = nearestStation(track, passing, 0, 0, count).index;
    const bend = bendAt(track, station);
    const straight = Math.abs(bend) < 1 / BEND_RADIUS;
    // The bend is positive to the left: its outside is then the right of the road.
    if (straight) straightSide = straightSide === 1 ? -1 : 1;
    const side = straight ? straightSide : bend > 0 ? -1 : 1;
    for (const shift of SHIFTS) {
      const position = placeCamera(station + shift, side, height);
      if (position) return { kind: "trackside", position };
    }
    return null;
  };

  const shots: Shot[] = [];
  const film = (take: Take, from: number, end: number): Shot => {
    const latest = Math.min(end, from + TAKE_TICKS[take]);
    if (take === "low" || take === "crane") {
      // Up to the middle of the shot if the car is slow, or it might never get to the camera.
      const passing = tickAfter(from, APPROACH, Math.floor((from + latest - 1) / 2));
      const framing = filmFromTrackside(passing, CAMERA_HEIGHT[take]);
      if (framing) return { from, to: Math.max(from + 1, tickAfter(passing, DEPARTURE, latest)), framing };
    }
    if (take === "wheel" || take === "nose") return { from, to: latest, framing: MOUNTS[take] };
    // A different side of the car each time.
    return { from, to: latest, framing: { kind: "aerial", heading: shots.length * 2.4 } };
  };

  for (const { from: start, to: end } of stretches) {
    let from = start;
    while (from < end) {
      const shot = film(SEQUENCE[shots.length % SEQUENCE.length] ?? "aerial", from, end);
      if (end - shot.to < MIN_SHOT_TICKS) shot.to = end;
      shots.push(shot);
      from = shot.to;
    }
  }
  return shots;
}

/** The shot a tick belongs to. */
export const shotAt = (shots: readonly Shot[], tick: number): Shot | null =>
  shots.find(({ from, to }) => tick >= from && tick < to) ?? shots.at(-1) ?? null;
