import type { Track } from "../track/track";
import type { VehiclePose } from "../vehicle/vehicle";
import { createMarker, drawMap } from "./mapDrawing";
import { buildMapOutline, mapHeading } from "./mapOutline";

/** A car on the map. Its kind is the class its marker is styled by in index.html. */
export interface MapCar {
  kind: "player" | "ghost" | "opponent";
  pose: VehiclePose;
  /** CSS colour, in place of the one its kind has in index.html, if any. */
  color?: string;
}

export interface Minimap {
  /** Shows exactly these cars, the first one on top. */
  update(cars: readonly MapCar[]): void;
}

/**
 * The map of the track in a corner of the screen. It does not turn with the car: the shape of the
 * lap stays the same picture, and only the cars move over it. A level without a track has no map.
 */
export function createMinimap(document: Document, track: Track | null): Minimap {
  if (!track) return { update: () => undefined };

  const { map, cars, place } = drawMap(document, buildMapOutline(track));
  map.id = "minimap";
  map.setAttribute("role", "img");
  map.setAttribute("aria-label", "Map of the track");
  document.body.append(map);

  const markers: SVGPathElement[] = [];
  return {
    update(shown) {
      while (markers.length < shown.length) {
        const marker = createMarker(document);
        markers.push(marker);
        // SVG draws in order: each new one goes under those before it.
        cars.prepend(marker);
      }
      markers.forEach((marker, index) => {
        const car = shown[index];
        marker.setAttribute("class", car?.kind ?? "absent");
        marker.style.fill = car?.color ?? "";
        if (!car) return;
        place(marker, car.pose.position, mapHeading(car.pose.rotation));
      });
    },
  };
}
