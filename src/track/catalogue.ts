import { CIRCUIT } from "./circuit";
import { GALEWIND } from "./galewind";
import { SWIFTHOLT } from "./swiftholt";
import { THORNKNOT } from "./thornknot";
import type { TrackDefinition } from "./track";
import type { CarId } from "../vehicle/cars";

export interface CatalogueEntry {
  /** Name of its level, in the page's address too. Best laps are stored under it: never change one. */
  id: string;
  name: string;
  /** One line, for whoever is choosing. */
  about: string;
  /** What everybody drives on it. Changing it makes the laps driven so far unfair to compare. */
  car: CarId;
  /** Laps of a race on it, against the opponents or online: fewer on a long one. */
  laps: number;
  definition: TrackDefinition;
}

/** Every track there is to drive, in the order they are offered. */
export const TRACKS = [
  { id: "circuit", name: "Evenfall", about: "Banked left-handers over a hill, and two jumps", car: "emberline", laps: 3, definition: CIRCUIT },
  { id: "galewind", name: "Galewind", about: "Long straights, fast sweepers, one jump and a chicane", car: "emberline", laps: 3, definition: GALEWIND },
  { id: "thornknot", name: "Thornknot", about: "Hairpins both ways, up and down the side of a hill", car: "emberline", laps: 3, definition: THORNKNOT },
  { id: "swiftholt", name: "Swiftholt", about: "Flat out through a park, and three chicanes to brake for", car: "emberline", laps: 3, definition: SWIFTHOLT },
] as const satisfies readonly CatalogueEntry[];

export type TrackId = (typeof TRACKS)[number]["id"];

/** The track of a first visit. */
export const DEFAULT_TRACK = "circuit" satisfies TrackId;

export const TRACK_IDS: readonly TrackId[] = TRACKS.map(({ id }) => id);

export function trackEntry(id: TrackId): (typeof TRACKS)[number] {
  const entry = TRACKS.find((track) => track.id === id);
  if (!entry) throw new Error(`No track called "${id}"`);
  return entry;
}
