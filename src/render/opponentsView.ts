import * as THREE from "three";
import type { RaceSession } from "../race/raceSession";
import type { VehicleTuning } from "../vehicle/tuning";
import type { CarParts } from "./carBody";
import { createCarView, type CarView } from "./carView";

export interface OpponentsView {
  readonly object: THREE.Object3D;
  /** Draws the opponents of a race `alpha` of the way through the current tick. `null` hides them. */
  update(session: RaceSession | null, alpha: number): void;
}

/** The other cars of a race: the player's own car in other colours. Built at the first race and kept. */
export function createOpponentsView(tuning: VehicleTuning, createCar: (paint: number) => CarParts): OpponentsView {
  const object = new THREE.Group();
  const views = new Map<string, CarView>();
  return {
    object,
    update(session, alpha) {
      object.visible = session !== null;
      session?.racers.forEach(({ name, color, vehicle }, index) => {
        if (index === session.player) return;
        let view = views.get(name);
        if (!view) {
          view = createCarView(tuning, createCar(color));
          views.set(name, view);
          object.add(view.group);
        }
        view.update(vehicle.previousPose, vehicle.currentPose, alpha);
      });
    },
  };
}
