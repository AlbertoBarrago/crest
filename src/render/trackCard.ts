import { formatLapTime } from "../race/lapTimer";
import type { CatalogueEntry } from "../track/catalogue";
import type { Pace } from "../track/pace";
import type { Track } from "../track/track";
import { CARS } from "../vehicle/cars";
import { buildElevationProfile } from "./elevationProfile";
import { createMarker, drawMap, svgElement } from "./mapDrawing";
import { buildMapOutline, mapBearing } from "./mapOutline";

export interface TrackCard {
  readonly element: HTMLLabelElement;
  /** Its value is the id of the track. */
  readonly radio: HTMLInputElement;
  showBest(seconds: number | null): void;
  /** Puts the car where the pace has it. Until there is a pace the map has no car. */
  update(pace: Pace, seconds: number): void;
}

function jumpsLabel(jumps: number): string {
  if (jumps === 0) return "No jumps";
  return jumps === 1 ? "1 jump" : `${jumps} jumps`;
}

/** One track to choose: its map, the profile of its hills, and what there is to know about it. */
export function createTrackCard(document: Document, { id, name, car: carId, definition }: CatalogueEntry, track: Track): TrackCard {
  const text = (className: string, content: string): HTMLSpanElement =>
    Object.assign(document.createElement("span"), { className, textContent: content });

  const { map, cars, place } = drawMap(document, buildMapOutline(track));
  map.setAttribute("aria-hidden", "true");
  const car = createMarker(document);
  car.setAttribute("class", "absent");
  cars.append(car);

  const { viewBox, ridge, area, climb } = buildElevationProfile(track);
  const profile = svgElement(document, "svg", {
    class: "profile",
    viewBox: `0 0 ${viewBox.width} ${viewBox.height}`,
    preserveAspectRatio: "none",
    "aria-hidden": "true",
  });
  const cursor = svgElement(document, "line", { class: "absent", y1: "0", y2: viewBox.height.toString() });
  profile.append(svgElement(document, "path", { class: "area", d: area }), svgElement(document, "path", { class: "ridge", d: ridge }), cursor);

  const radio = Object.assign(document.createElement("input"), { type: "radio", name: "track", value: id });
  const best = text("best", "");
  const facts = document.createElement("span");
  facts.className = "facts";
  facts.append(
    text("fact", `${(track.length / 1000).toFixed(1)} km`),
    text("fact", jumpsLabel(definition.jumps.length)),
    text("fact", `${Math.round(climb)} m climb`),
  );
  const about = document.createElement("span");
  about.className = "about-track";
  about.append(text("name", name), text("car", CARS[carId].name), facts, profile, best);
  const element = document.createElement("label");
  element.className = "card track";
  element.append(radio, map, about);

  return {
    element,
    radio,
    showBest(seconds) {
      best.textContent = seconds === null ? "No best lap yet" : `Best lap ${formatLapTime(seconds)}`;
      best.classList.toggle("set", seconds !== null);
    },
    update(pace, seconds) {
      const { position, heading, progress } = pace.at(seconds);
      car.setAttribute("class", "player");
      place(car, position, mapBearing(heading));
      const x = (progress * viewBox.width).toFixed(1);
      cursor.setAttribute("class", "cursor");
      cursor.setAttribute("x1", x);
      cursor.setAttribute("x2", x);
    },
  };
}
