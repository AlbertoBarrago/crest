import * as THREE from "three";
import type { VehicleTuning } from "../vehicle/tuning";
import type { VehiclePose } from "../vehicle/vehicle";
import type { CarParts } from "./carBody";
import { createCarView, type CarView } from "./carView";
import { OPPONENT_EFFECTS, type CarEffects, type EffectsBudget } from "./effects";

/** An opponent at a moment of the race: live, or from a recording. */
export interface DrawnOpponent {
  /** Paint, as 0xrrggbb. */
  color: number;
  previous: VehiclePose;
  current: VehiclePose;
}

export interface OpponentsView {
  readonly object: THREE.Object3D;
  /**
   * Draws these opponents `alpha` of the way through the current tick, with what their cars raise
   * and leave on the road. With none it hides them all.
   */
  update(opponents: readonly DrawnOpponent[], alpha: number, frameSeconds: number): void;
  /** Removes smoke, dust and marks of them all. Use for a new race, or a jump to another moment of a replay. */
  clearEffects(): void;
}

interface Opponent {
  car: CarView;
  effects: CarEffects;
}

/** The other cars of a race: the player's own car in other colours. Built at the first race and kept. */
export function createOpponentsView(
  tuning: VehicleTuning,
  createCar: (paint: number) => CarParts,
  createEffects: (budget: EffectsBudget) => CarEffects,
): OpponentsView {
  const object = new THREE.Group();
  /** By colour: no two cars of a race share one, while two players may share a name. */
  const views = new Map<number, Opponent>();
  return {
    object,
    update(opponents, alpha, frameSeconds) {
      for (const [color, { car, effects }] of views) {
        if (!car.group.visible || opponents.some((opponent) => opponent.color === color)) continue;
        car.group.visible = false;
        effects.object.visible = false;
        effects.clear();
      }
      for (const { color, previous, current } of opponents) {
        let view = views.get(color);
        if (!view) {
          view = { car: createCarView(tuning, createCar(color)), effects: createEffects(OPPONENT_EFFECTS) };
          views.set(color, view);
          object.add(view.car.group, view.effects.object);
        }
        view.car.group.visible = true;
        view.effects.object.visible = true;
        view.car.update(previous, current, alpha);
        view.effects.update(current, view.car.group, frameSeconds);
      }
    },
    clearEffects() {
      for (const { effects } of views.values()) effects.clear();
    },
  };
}
