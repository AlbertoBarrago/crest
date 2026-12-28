import * as THREE from "three";
import type { VehicleTuning } from "../vehicle/tuning";
import type { VehiclePose } from "../vehicle/vehicle";
import type { CarParts } from "./carBody";
import { createCarView, type CarView } from "./carView";

/** An opponent at a moment of the race: live, or from a recording. */
export interface DrawnOpponent {
  /** Paint, as 0xrrggbb. */
  color: number;
  previous: VehiclePose;
  current: VehiclePose;
}

export interface OpponentsView {
  readonly object: THREE.Object3D;
  /** Draws these opponents `alpha` of the way through the current tick. With none it hides them all. */
  update(opponents: readonly DrawnOpponent[], alpha: number): void;
}

/** The other cars of a race: the player's own car in other colours. Built at the first race and kept. */
export function createOpponentsView(tuning: VehicleTuning, createCar: (paint: number) => CarParts): OpponentsView {
  const object = new THREE.Group();
  /** By colour: no two cars of a race share one, while two players may share a name. */
  const views = new Map<number, CarView>();
  return {
    object,
    update(opponents, alpha) {
      for (const { group } of views.values()) group.visible = false;
      for (const { color, previous, current } of opponents) {
        let view = views.get(color);
        if (!view) {
          view = createCarView(tuning, createCar(color));
          views.set(color, view);
          object.add(view.group);
        }
        view.group.visible = true;
        view.update(previous, current, alpha);
      }
    },
  };
}
