import { V10, V12, V8, type EngineNote } from "../audio/engineTuning";
import { DEFAULT_RACING_LINE, type RacingLineOptions } from "../track/racingLine";
import { DEFAULT_TUNING, type VehicleTuning } from "./tuning";

/**
 * A type of car, as data: how it drives, how it sounds and what its drivers expect of it. What it
 * looks like is in `render/carLook.ts`, under the same id.
 */
export interface Car {
  readonly id: CarId;
  readonly name: string;
  /** One line, for whoever is about to drive it. */
  readonly about: string;
  readonly tuning: VehicleTuning;
  readonly engineNote: EngineNote;
  /**
   * What the racing line takes the car to manage: the marks painted on the road, and the speeds of
   * the AI, which drives that line. Inside the real limits, by about the same share for every car.
   */
  readonly racingLine: RacingLineOptions;
}

export type CarId = "emberline" | "skylance" | "grimwald";

/** Every car there is. The track decides which one is driven on it: see `track/catalogue.ts`. */
export const CARS: Readonly<Record<CarId, Car>> = {
  emberline: {
    id: "emberline",
    name: "Emberline",
    about: "V12 supercar, at home anywhere",
    // The best laps and the leaderboards of its tracks were driven with exactly this.
    tuning: DEFAULT_TUNING,
    engineNote: V12,
    racingLine: DEFAULT_RACING_LINE,
  },
  skylance: {
    id: "skylance",
    name: "Skylance",
    about: "V10 long-tailed prototype, made for the straights",
    tuning: {
      ...DEFAULT_TUNING,
      chassis: { mass: 1050, halfWidth: 0.92, halfHeight: 0.34, halfLength: 2.4, centerOfMassDrop: 0.32 },
      wheels: { radius: 0.34, halfTrack: 0.82, halfWheelbase: 1.45, mountHeight: -0.05 },
      suspension: { restLength: 0.26, maxTravel: 0.2, stiffness: 44, compressionDamping: 2.9, relaxationDamping: 4.7 },
      // Little to lean on in a slow corner, and more as the air begins to press.
      grip: { ...DEFAULT_TUNING.grip, front: 1.7, rear: 1.92, rearHandbrake: 0.85, speedGain: 0.0075 },
      engine: {
        ...DEFAULT_TUNING.engine,
        maxForce: 13_000,
        topSpeed: 85,
        gearRatios: [0.19, 0.31, 0.45, 0.61, 0.8, 1],
        gearFalloff: 0.7,
        idleRpm: 1400,
        redlineRpm: 10_500,
        launchRpm: 6200,
        shiftSeconds: 0.1,
      },
      brakes: { ...DEFAULT_TUNING.brakes, force: 16_500 },
      // Under 100 m/s with the tank open: the server refuses the laps of anything faster than 110.
      boost: { ...DEFAULT_TUNING.boost, force: 8000, topSpeedFactor: 1.15 },
      // It takes more to turn than the supercar: as firmly held in a slide, for its length.
      drift: { ...DEFAULT_TUNING.drift, angleStiffness: 35_000, angleDamping: 15_300 },
      steering: { ...DEFAULT_TUNING.steering, maxAngle: 0.5, rate: 2.4 },
      rollAssist: { stiffness: 13_500, damping: 5400 },
      aero: { ...DEFAULT_TUNING.aero, drag: 0.2, downforce: 0.9 },
    },
    engineNote: V10,
    racingLine: { ...DEFAULT_RACING_LINE, cornering: 13.5, acceleration: 6.5, topSpeed: 98 },
  },
  grimwald: {
    id: "grimwald",
    name: "Grimwald GT",
    about: "V8 racing GT, glued down over crests and bumps",
    tuning: {
      ...DEFAULT_TUNING,
      chassis: { mass: 1250, halfWidth: 0.94, halfHeight: 0.38, halfLength: 2.2, centerOfMassDrop: 0.38 },
      wheels: { radius: 0.35, halfTrack: 0.84, halfWheelbase: 1.35, mountHeight: -0.05 },
      // Long and well damped: room for a crest, and for the compression after it.
      suspension: { restLength: 0.32, maxTravel: 0.27, stiffness: 44, compressionDamping: 3.8, relaxationDamping: 5.2 },
      grip: { ...DEFAULT_TUNING.grip, front: 2.05, rear: 2.28, rearHandbrake: 0.95, speedGain: 0.008 },
      engine: {
        ...DEFAULT_TUNING.engine,
        maxForce: 14_500,
        topSpeed: 64,
        gearRatios: [0.22, 0.36, 0.51, 0.67, 0.84, 1],
        idleRpm: 900,
        redlineRpm: 7000,
        launchRpm: 4200,
      },
      brakes: { ...DEFAULT_TUNING.brakes, force: 22_500 },
      boost: { ...DEFAULT_TUNING.boost, force: 9500 },
      drift: { ...DEFAULT_TUNING.drift, angleStiffness: 37_000, angleDamping: 16_500 },
      // Tyres that grip this hard are the ones a car trips over.
      rollAssist: { stiffness: 16_000, damping: 6400 },
      aero: { ...DEFAULT_TUNING.aero, drag: 0.6, downforce: 2.4 },
    },
    engineNote: V8,
    racingLine: { ...DEFAULT_RACING_LINE, cornering: 17.5, brakingRate: 13, topSpeed: 76 },
  },
};

export const CAR_IDS = Object.keys(CARS) as readonly CarId[];
