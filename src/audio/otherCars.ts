import { FIXED_STEP_SECONDS } from "../core/loop";
import { dot, type Vec3 } from "../physics/math";
import type { VehiclePose } from "../vehicle/vehicle";

/** A car between two ticks. `id` tells it from the others for as long as it is on the track. */
export interface AudibleCar {
  id: number;
  previous: VehiclePose;
  current: VehiclePose;
}

/** Where the race is heard from: the player's car, with left and right as in the picture. */
export interface Ear {
  previous: VehiclePose;
  current: VehiclePose;
  /** Unit vector to the right of the picture. */
  right: Vec3;
}

/** How one car sounds from the ear. */
export interface HeardCar {
  id: number;
  pose: VehiclePose;
  /** 0..1, against the player's own engine. */
  level: number;
  /** -1 left, 1 right. */
  pan: number;
  /** Multiplier on the pitch: the car's own and the one of its coming or going. */
  pitch: number;
  /** 1 close by, less far away, where the air has taken the highs. */
  brightness: number;
}

export interface OtherCars {
  /**
   * What each voice has to play, null for silence. A car keeps its voice for as long as it is one of
   * the nearest, and a voice is silent for a moment before it goes to another car.
   */
  update(ear: Ear, cars: readonly AudibleCar[], seconds: number): readonly (HeardCar | null)[];
}

/** Each one is an engine computed sample by sample. More of them would be a hum, and cost as much each. */
export const OTHER_VOICES = 2;
/** Beyond this nothing is heard, metres. */
const REACH = 140;
/** Where a car sounds half as loud as right beside, metres. */
const HALF_LEVEL = 12;
const LOUDEST = 0.55;
/** A car has to be nearer by this much to take the voice of another, metres: two side by side would keep swapping it. */
const ADVANTAGE = 4;
/** Longer than a voice takes to fade out and rest, seconds. */
const SILENCE_BETWEEN = 0.2;
const SOUND_SPEED = 343;
/** Pitch may change this much from coming and going: a car put somewhere else is not that fast. */
const DOPPLER = { min: 0.75, max: 1.33 };
/** No car moves this far in a tick, metres: one that did was put there. */
const LONGEST_STEP = 3;
/** The engines are one design: small differences keep two of them apart. */
const TEMPERS = [1, 0.95, 1.06, 0.98, 1.03, 0.92];

const minus = (a: Vec3, b: Vec3): Vec3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const clamp = (value: number, low: number, high: number): number => Math.min(high, Math.max(low, value));

const distanceTo = (ear: Ear, car: AudibleCar): number => {
  const way = minus(car.current.position, ear.current.position);
  return Math.sqrt(dot(way, way));
};

/** Speed along `way`, m/s. */
function speedAlong({ previous, current }: Pick<AudibleCar, "previous" | "current">, way: Vec3): number {
  const step = minus(current.position, previous.position);
  return Math.sqrt(dot(step, step)) > LONGEST_STEP ? 0 : dot(step, way) / FIXED_STEP_SECONDS;
}

/** How a car sounds from the ear. */
export function hearCar(ear: Ear, car: AudibleCar): HeardCar {
  const distance = distanceTo(ear, car);
  const offset = minus(car.current.position, ear.current.position);
  const scale = 1 / Math.max(distance, 0.01);
  const way = { x: offset.x * scale, y: offset.y * scale, z: offset.z * scale };
  const doppler = (SOUND_SPEED + speedAlong(ear, way)) / (SOUND_SPEED + speedAlong(car, way));
  const near = Math.max(0, 1 - distance / REACH);
  return {
    id: car.id,
    pose: car.current,
    level: (LOUDEST * near) / (1 + (distance / HALF_LEVEL) ** 1.5),
    // A car almost on top of the other has no side.
    pan: 0.8 * dot(way, ear.right) * Math.min(1, distance / 4),
    pitch: clamp(doppler, DOPPLER.min, DOPPLER.max),
    brightness: 0.55 + 0.45 * near,
  };
}

/** Gives the voices there are to the nearest cars. */
export function createOtherCars(): OtherCars {
  const voices = Array.from({ length: OTHER_VOICES }, () => ({ id: null as number | null, silentFor: SILENCE_BETWEEN }));
  /** In order of appearance, for the temper of each engine. */
  const known: number[] = [];

  return {
    update(ear, cars, seconds) {
      const distances = new Map(cars.map((car) => [car.id, distanceTo(ear, car)]));
      const isPlaying = (id: number): boolean => voices.some((voice) => voice.id === id);
      const rank = (id: number): number => (distances.get(id) ?? Infinity) - (isPlaying(id) ? ADVANTAGE : 0);
      const chosen = [...distances.keys()]
        .filter((id) => (distances.get(id) ?? Infinity) < REACH)
        .sort((a, b) => rank(a) - rank(b))
        .slice(0, OTHER_VOICES);

      for (const voice of voices) {
        if (voice.id !== null && !chosen.includes(voice.id)) {
          voice.id = null;
          voice.silentFor = 0;
        } else if (voice.id === null) voice.silentFor += seconds;
      }
      for (const id of chosen) {
        if (isPlaying(id)) continue;
        const free = voices.find((voice) => voice.id === null && voice.silentFor >= SILENCE_BETWEEN);
        if (free) free.id = id;
      }

      return voices.map(({ id }) => {
        const car = cars.find((candidate) => candidate.id === id);
        if (!car) return null;
        if (!known.includes(car.id)) known.push(car.id);
        const heard = hearCar(ear, car);
        return { ...heard, pitch: heard.pitch * (TEMPERS[known.indexOf(car.id) % TEMPERS.length] ?? 1) };
      });
    },
  };
}
