import type { CarId } from "../vehicle/cars";
import type { VehicleTuning } from "../vehicle/tuning";
import type { CarParts } from "./carBody";
import { loadCarModel } from "./carModel";
import { grimwaldShape } from "./grimwaldShape";
import { createShapedCars } from "./shapedCar";
import { skylanceShape } from "./skylanceShape";

/** Gets ready what a car is drawn from, and returns a factory of cars that share it. They are red unless given a paint. */
export type CarLook = (tuning: VehicleTuning) => Promise<(paint?: number) => CarParts>;

/** What each car looks like. All of them are asynchronous, as a model to download is: one can take the place of a shape. */
export const CAR_LOOKS: Readonly<Record<CarId, CarLook>> = {
  emberline: loadCarModel,
  skylance: async (tuning) => createShapedCars(tuning, skylanceShape(tuning)),
  grimwald: async (tuning) => createShapedCars(tuning, grimwaldShape(tuning)),
};
