import { NEUTRAL_INPUT, type DriveInput } from "../core/input";
import { dot, rotateVector, type Quat, type Vec3 } from "../physics/math";
import { nearestStation } from "../track/nearest";
import { buildRacingLine, type RacingLinePoint } from "../track/racingLine";
import type { Track } from "../track/track";
import type { Car } from "../vehicle/cars";
import type { VehiclePose } from "../vehicle/vehicle";

/** What a driver knows of the track and of the car they all drive on it. Worked out once and shared by all of them. */
export interface Road {
  track: Track;
  car: Car;
  line: readonly RacingLinePoint[];
  /** Speed at each station for a car holding a lane instead of using the whole width, m/s. */
  laneSpeeds: readonly number[];
}

/** What tells one driver from another. */
export interface DriverStyle {
  /** Share of the racing line's speed the driver carries, 1 being the line's own. */
  pace: number;
  /** Metres the driver keeps to one side of the racing line when alone, positive to the left. */
  bias: number;
}

export interface Driver {
  /** The command for this tick, from where the car and the others are. */
  drive(pose: VehiclePose, others: readonly VehiclePose[], stepSeconds: number): DriveInput;
  /** Forgets the manoeuvre in progress. Call when the car is put somewhere else, at the given station. */
  reset(station: number): void;
}

/** Half a car and a little more: the closest its centre goes to the edge of the tarmac, metres. */
const EDGE_MARGIN = 1.6;
/** Between the centres of two cars side by side with air between them, metres. */
const PASSING_ROOM = 2.7;
/** How much more room a car takes when it stands across the road, metres. */
const ACROSS_ROOM = 1.3;
/** Slowest a driver goes behind a car that has stopped: enough to steer round it, m/s. */
const CREEP_SPEED = 3;
/** Sideways distance under which a car ahead is in the way and not just near, metres. */
const IN_THE_WAY = 2;
/** Length of a car and a little more, metres. */
const CAR_LENGTH = 5;
/** Cars farther than this do not matter at any speed, metres. */
const SIGHT = 90;
/** How far ahead another car matters, metres, and seconds of closing speed on top. */
const PLAN_AHEAD = 14;
const PLAN_SECONDS = 2.2;
/** How fast a driver moves across the road, m/s. */
const LANE_CHANGE_RATE = 3.5;
/** Room kept to a car that cannot be passed yet, metres, and the speed given up per metre missing. */
const FOLLOWING_GAP = 7;
const FOLLOWING_RATE = 0.7;
/** This far from the racing line a corner is taken as tightly as the road itself bends, metres. */
const OFF_LINE = 3;
/** The point steered at: metres ahead, and seconds of speed on top. */
const AIM_AHEAD = 7;
const AIM_SECONDS = 0.4;
const STEERING_GAIN = 2.5;
/** Seconds ahead the wanted speed is read, for the time the car takes to answer. */
const SPEED_LEAD_SECONDS = 0.15;
/** Speed over the wanted one that takes the brakes and not just a lifted throttle, and full brakes, m/s. */
const BRAKING_SLACK = 1.5;
const FULL_BRAKE_EXCESS = 5;
/**
 * Sideways slide, m/s, at which the brakes begin to come off, and with which they are off. Braking
 * into a fast corner takes the tail round, and it only comes back once the pedal is let go.
 */
const SLIDE_EASES_BRAKE = 0.4;
const SLIDE_FREES_BRAKE = 1.2;
/** Share of the wanted speed kept once wide of the lane limits, to let the tyres bring the car back. */
const WIDE_SPEED = 0.85;
/** Slower than this with the throttle down for this long, the car is stuck against something. */
const STUCK_SPEED = 1.5;
const STUCK_SECONDS = 1.2;
const REVERSING_SECONDS = 1.6;

const conjugate = (q: Quat): Quat => ({ x: -q.x, y: -q.y, z: -q.z, w: q.w });
const clamp = (value: number, low: number, high: number): number => Math.max(low, Math.min(high, value));

export function surveyRoad(track: Track, car: Car): Road {
  // With no width to use, the racing line is the centre line, and its speeds are those of a lane.
  const lane = buildRacingLine(track, { ...car.racingLine, edgeMargin: track.width / 2 });
  return { track, car, line: buildRacingLine(track, car.racingLine), laneSpeeds: lane.map(({ speed }) => speed) };
}

/** How far to the left of the centre line a position is, at the given station, metres. */
export function offsetAt(track: Track, station: number, position: Vec3): number {
  const here = track.stations[station];
  if (!here) return 0;
  const { x, y, z } = here.position;
  return dot({ x: position.x - x, y: position.y - y, z: position.z - z }, here.left);
}

/**
 * Drives a car round the track with the same controls the player has: on the racing line when
 * alone, off it to pass, behind when there is no room, and backwards when stuck.
 */
export function createDriver({ track, line, laneSpeeds }: Road, style: DriverStyle): Driver {
  const count = track.stations.length;
  const reach = track.width / 2 - EDGE_MARGIN;
  let station: number | null = null;
  /** Metres left of the racing line the driver is holding. */
  let shift = style.bias;
  let stuckSeconds = 0;
  let reversingSeconds = 0;

  /** Where to be, in metres left of the racing line, and how fast at most, because of the other cars. */
  const readTraffic = (
    pose: VehiclePose,
    others: readonly VehiclePose[],
    here: number,
    offset: number,
  ): { shift: number; limit: number } => {
    // The line sweeps across the road: places are compared as distances from it, each at its own station.
    const mine = offset - (line[here]?.offset ?? 0);
    const forward = rotateVector(pose.rotation, { x: 0, y: 0, z: 1 });
    let wanted = style.bias;
    let limit = Infinity;
    let nearest = Infinity;
    const alongside: number[] = [];
    for (const other of others) {
      const away = { x: other.position.x - pose.position.x, y: 0, z: other.position.z - pose.position.z };
      if (Math.hypot(away.x, away.z) > SIGHT) continue;
      const ahead = dot(away, forward);
      const reachAhead = PLAN_AHEAD + Math.max(0, pose.speed - other.speed) * PLAN_SECONDS;
      if (ahead < -CAR_LENGTH || ahead > reachAhead) continue;
      const near = Math.ceil(SIGHT / track.spacing);
      const { index, distance } = nearestStation(track, other.position, here, near, near);
      // On another stretch that runs close by, as across a hairpin: it has no place on this one.
      if (distance > track.width) continue;
      const lineThere = line[index]?.offset ?? 0;
      const theirs = offsetAt(track, index, other.position) - lineThere;
      if (ahead < CAR_LENGTH) {
        alongside.push(theirs);
        continue;
      }
      const along = track.stations[index]?.forward;
      const facing = rotateVector(other.rotation, { x: 0, y: 0, z: 1 });
      const across = along ? ACROSS_ROOM * Math.sqrt(Math.max(0, 1 - dot(facing, along) ** 2)) : 0;
      const room = PASSING_ROOM + across;
      const inTheWay = Math.abs(theirs - mine) < IN_THE_WAY + across;
      if (inTheWay) {
        // Every car in the way counts, not just the next one: it may be hiding one that has stopped.
        const following = Math.max(other.speed, 0) + (ahead - FOLLOWING_GAP) * FOLLOWING_RATE;
        limit = Math.min(limit, Math.max(CREEP_SPEED, following));
      }
      const clear = Math.abs(theirs - shift) > room && !inTheWay;
      if (ahead >= nearest || clear) continue;
      nearest = ahead;
      // Past it on whichever side is nearer and still on the tarmac.
      const left = theirs + room;
      const right = theirs - room;
      const goLeft = left + lineThere <= reach && (right + lineThere < -reach || Math.abs(left - mine) < Math.abs(right - mine));
      wanted = goLeft ? left : right;
    }
    // Never across a car alongside, whatever the plan was.
    for (const theirs of alongside) {
      wanted = theirs > mine ? Math.min(wanted, theirs - PASSING_ROOM) : Math.max(wanted, theirs + PASSING_ROOM);
    }
    return { shift: wanted, limit };
  };

  /** Steering toward a point `lane` metres left of the centre line, some way ahead. */
  const steerTo = (pose: VehiclePose, here: number, speed: number): number => {
    const index = (here + Math.ceil((AIM_AHEAD + speed * AIM_SECONDS) / track.spacing)) % count;
    const aim = track.stations[index];
    if (!aim) return 0;
    const lane = clamp((line[index]?.offset ?? 0) + shift, -reach, reach);
    const toAim = {
      x: aim.position.x + aim.left.x * lane - pose.position.x,
      y: 0,
      z: aim.position.z + aim.left.z * lane - pose.position.z,
    };
    // In the car's frame +X is left, and positive steering is right.
    const local = rotateVector(conjugate(pose.rotation), toAim);
    return clamp(-Math.atan2(local.x, local.z) * STEERING_GAIN, -1, 1);
  };

  const wantedSpeed = (here: number, offset: number, speed: number): number => {
    const index = (here + Math.ceil((speed * SPEED_LEAD_SECONDS) / track.spacing)) % count;
    const onLine = line[index]?.speed ?? 0;
    const inLane = Math.min(onLine, laneSpeeds[index] ?? 0);
    const away = Math.min(1, Math.abs(offset - (line[here]?.offset ?? 0) - style.bias) / OFF_LINE);
    const wide = Math.abs(offset) > reach + 0.5 ? WIDE_SPEED : 1;
    return (onLine + (inLane - onLine) * away) * style.pace * wide;
  };

  return {
    reset(at) {
      station = at;
      shift = style.bias;
      stuckSeconds = 0;
      reversingSeconds = 0;
    },
    drive(pose, others, stepSeconds) {
      station =
        station === null
          ? nearestStation(track, pose.position, 0, 0, count).index
          : nearestStation(track, pose.position, station, 10, 40).index;
      const speed = Math.max(pose.speed, 0);
      const steer = steerTo(pose, station, speed);

      if (reversingSeconds > 0) {
        reversingSeconds -= stepSeconds;
        // Backwards the car turns the other way: the nose ends up where it wanted to go.
        return { ...NEUTRAL_INPUT, brake: 1, steer: -Math.sign(steer) };
      }
      stuckSeconds = Math.abs(pose.speed) < STUCK_SPEED ? stuckSeconds + stepSeconds : 0;
      if (stuckSeconds > STUCK_SECONDS) {
        stuckSeconds = 0;
        reversingSeconds = REVERSING_SECONDS;
      }

      const offset = offsetAt(track, station, pose.position);
      const { shift: wantedShift, limit } = readTraffic(pose, others, station, offset);
      shift += clamp(wantedShift - shift, -LANE_CHANGE_RATE * stepSeconds, LANE_CHANGE_RATE * stepSeconds);

      const excess = speed - Math.min(wantedSpeed(station, offset, speed), limit);
      const braking = clamp(excess / FULL_BRAKE_EXCESS, 0, 1);
      const held = clamp((SLIDE_FREES_BRAKE - pose.slip) / (SLIDE_FREES_BRAKE - SLIDE_EASES_BRAKE), 0, 1);
      return {
        ...NEUTRAL_INPUT,
        steer: pose.airborne ? 0 : steer,
        throttle: excess < 0 ? 1 : 0,
        // At a crawl the brake pedal means reverse.
        brake: excess > BRAKING_SLACK && speed > STUCK_SPEED ? braking * held : 0,
      };
    },
  };
}
