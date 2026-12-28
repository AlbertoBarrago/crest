import { CIRCUIT } from "./circuit";
import { GALEWIND } from "./galewind";
import { THORNKNOT } from "./thornknot";
import type { TrackDefinition } from "./track";

export interface CatalogueEntry {
  /** Name of its level, in the page's address too. Best laps are stored under it: never change one. */
  id: string;
  name: string;
  /** One line, for whoever is choosing. */
  about: string;
  definition: TrackDefinition;
}

/** Every track there is to drive, in the order they are offered. */
export const TRACKS = [
  { id: "circuit", name: "Evenfall", about: "Banked left-handers over a hill, and two jumps", definition: CIRCUIT },
  { id: "galewind", name: "Galewind", about: "Long straights, fast sweepers, one jump and a chicane", definition: GALEWIND },
  { id: "thornknot", name: "Thornknot", about: "Hairpins both ways, up and down the side of a hill", definition: THORNKNOT },
] as const satisfies readonly CatalogueEntry[];

export type TrackId = (typeof TRACKS)[number]["id"];

/** The track of a first visit, and the one every race with friends is on. */
export const DEFAULT_TRACK = "circuit" satisfies TrackId;

export const TRACK_IDS: readonly TrackId[] = TRACKS.map(({ id }) => id);

export function trackEntry(id: TrackId): (typeof TRACKS)[number] {
  const entry = TRACKS.find((track) => track.id === id);
  if (!entry) throw new Error(`No track called "${id}"`);
  return entry;
}
