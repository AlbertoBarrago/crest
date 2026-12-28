import * as THREE from "three";
import type { Vec3 } from "../physics/math";
import { cssColor } from "./cssColor";
import type { DrawnOpponent } from "./opponentsView";

export interface NamedCar extends DrawnOpponent {
  name: string;
}

export interface NameTags {
  /** Writes the names of exactly these cars where `camera` sees them, `alpha` of the way through the tick. */
  update(cars: readonly NamedCar[], alpha: number, camera: THREE.Camera): void;
}

export interface TagPlace {
  /** Shares of the width and the height of the picture, from its top left corner. */
  x: number;
  y: number;
  opacity: number;
}

/** Above the middle of the car: clear of its roof, metres. */
const TAG_HEIGHT = 1.35;
/** Up to the first distance a name is drawn in full, and beyond the second not at all, metres. */
const FADES_FROM = 70;
const GONE_AT = 200;

/** Where the name of a car goes on the picture, or null if there is none to draw. */
export function placeTag(car: Vec3, camera: THREE.Camera): TagPlace | null {
  const point = new THREE.Vector3(car.x, car.y + TAG_HEIGHT, car.z);
  const distance = point.distanceTo(camera.getWorldPosition(new THREE.Vector3()));
  const opacity = Math.min(1, (GONE_AT - distance) / (GONE_AT - FADES_FROM));
  point.project(camera);
  // Behind the camera the projection is mirrored, with a depth beyond the far plane.
  if (opacity <= 0 || Math.abs(point.x) > 1 || Math.abs(point.y) > 1 || Math.abs(point.z) > 1) return null;
  return { x: (point.x + 1) / 2, y: (1 - point.y) / 2, opacity };
}

/**
 * The players' names over their cars. They are text on the page and not in the scene, to stay
 * sharp and of one size at any distance. Nothing hides them: a name over a crest tells who is there.
 */
export function createNameTags(document: Document): NameTags {
  const layer = document.createElement("div");
  layer.id = "name-tags";
  // The standings tell who is racing: here they are only words that move about.
  layer.setAttribute("aria-hidden", "true");
  // Under everything else on the page: before the first of what is drawn over the picture.
  document.querySelector("#app")?.after(layer);
  const tags: HTMLElement[] = [];
  return {
    update(cars, alpha, camera) {
      while (tags.length < cars.length) {
        const tag = document.createElement("span");
        tags.push(tag);
        layer.append(tag);
      }
      camera.updateMatrixWorld();
      const { clientWidth: width, clientHeight: height } = layer;
      tags.forEach((tag, index) => {
        const car = cars[index];
        const [from, to] = [car?.previous.position, car?.current.position];
        const place =
          from && to
            ? placeTag(
                { x: from.x + (to.x - from.x) * alpha, y: from.y + (to.y - from.y) * alpha, z: from.z + (to.z - from.z) * alpha },
                camera,
              )
            : null;
        tag.hidden = !place;
        if (!car || !place) return;
        if (tag.textContent !== car.name) tag.textContent = car.name;
        tag.style.borderColor = cssColor(car.color);
        tag.style.opacity = place.opacity.toFixed(2);
        tag.style.transform = `translate(${(place.x * width).toFixed(1)}px, ${(place.y * height).toFixed(1)}px) translate(-50%, -100%)`;
      });
    },
  };
}
