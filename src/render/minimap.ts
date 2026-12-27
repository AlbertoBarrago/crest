import type { Track } from "../track/track";
import type { VehiclePose } from "../vehicle/vehicle";
import { buildMapOutline, mapHeading, toMap } from "./mapOutline";

/** A car on the map. Its kind is the class its marker is styled by in index.html. */
export interface MapCar {
  kind: "player" | "ghost" | "opponent";
  pose: VehiclePose;
  /** CSS colour, for the kinds that have none of their own. */
  color?: string;
}

export interface Minimap {
  /** Shows exactly these cars, the first one on top. */
  update(cars: readonly MapCar[]): void;
}

const SVG = "http://www.w3.org/2000/svg";
/** Length of a marker as a share of the map's longer side. */
const MARKER_SIZE = 0.11;
/** An arrowhead pointing up, one unit long, turning about its middle. */
const MARKER_SHAPE = "M0 -0.55L0.4 0.45L0 0.25L-0.4 0.45Z";

function svgElement<K extends keyof SVGElementTagNameMap>(
  document: Document,
  name: K,
  attributes: Record<string, string>,
): SVGElementTagNameMap[K] {
  const element = document.createElementNS(SVG, name);
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
  return element;
}

/**
 * The map of the track in a corner of the screen. It does not turn with the car: the shape of the
 * lap stays the same picture, and only the cars move over it. A level without a track has no map.
 */
export function createMinimap(document: Document, track: Track | null): Minimap {
  if (!track) return { update: () => undefined };

  const { viewBox, path, startLine } = buildMapOutline(track);
  const map = svgElement(document, "svg", {
    id: "minimap",
    viewBox: `${viewBox.x} ${viewBox.y} ${viewBox.width} ${viewBox.height}`,
    role: "img",
    "aria-label": "Map of the track",
  });
  const cars = svgElement(document, "g", {});
  map.append(
    svgElement(document, "path", { class: "road-edge", d: path }),
    svgElement(document, "path", { class: "road", d: path }),
    svgElement(document, "line", {
      class: "start-line",
      x1: startLine.from.x.toFixed(1),
      y1: startLine.from.y.toFixed(1),
      x2: startLine.to.x.toFixed(1),
      y2: startLine.to.y.toFixed(1),
    }),
    cars,
  );
  document.body.append(map);

  const size = Math.max(viewBox.width, viewBox.height) * MARKER_SIZE;
  const markers: SVGPathElement[] = [];
  return {
    update(shown) {
      while (markers.length < shown.length) {
        const marker = svgElement(document, "path", { d: MARKER_SHAPE });
        markers.push(marker);
        // SVG draws in order: each new one goes under those before it.
        cars.prepend(marker);
      }
      markers.forEach((marker, index) => {
        const car = shown[index];
        marker.setAttribute("class", car?.kind ?? "absent");
        marker.style.fill = car?.color ?? "";
        if (!car) return;
        const { x, y } = toMap(car.pose.position);
        const turn = mapHeading(car.pose.rotation);
        marker.setAttribute("transform", `translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${turn.toFixed(0)}) scale(${size.toFixed(1)})`);
      });
    },
  };
}
