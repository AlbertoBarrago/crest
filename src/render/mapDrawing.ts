import type { Vec3 } from "../physics/math";
import { toMap, type MapOutline } from "./mapOutline";

const SVG = "http://www.w3.org/2000/svg";
/** Length of a marker as a share of the map's longer side. */
const MARKER_SIZE = 0.11;
/** An arrowhead pointing up, one unit long, turning about its middle. */
const MARKER_SHAPE = "M0 -0.55L0.4 0.45L0 0.25L-0.4 0.45Z";

export interface DrawnMap {
  /** Styled by the class `track-map` in index.html. */
  map: SVGSVGElement;
  /** Where the markers go, over the road. */
  cars: SVGGElement;
  /** Puts a marker at a place in the world, turned `bearing` degrees clockwise from up. */
  place(marker: SVGPathElement, position: Vec3, bearing: number): void;
}

export function svgElement<K extends keyof SVGElementTagNameMap>(
  document: Document,
  name: K,
  attributes: Record<string, string>,
): SVGElementTagNameMap[K] {
  const element = document.createElementNS(SVG, name);
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
  return element;
}

export const createMarker = (document: Document): SVGPathElement => svgElement(document, "path", { d: MARKER_SHAPE });

/** Draws the road of a map and its start line. */
export function drawMap(document: Document, { viewBox, path, startLine }: MapOutline): DrawnMap {
  const map = svgElement(document, "svg", {
    class: "track-map",
    viewBox: `${viewBox.x} ${viewBox.y} ${viewBox.width} ${viewBox.height}`,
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
  const size = Math.max(viewBox.width, viewBox.height) * MARKER_SIZE;
  return {
    map,
    cars,
    place(marker, position, bearing) {
      const { x, y } = toMap(position);
      marker.setAttribute("transform", `translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${bearing.toFixed(0)}) scale(${size.toFixed(1)})`);
    },
  };
}
