import type { Ground } from "../track/ground";

/** Far plane of every camera on flat ground, metres. */
const FLAT = 1200;
/** Among hills: the farther ridge of the backdrop, from the other side of the track. */
const HILLS = 2400;

/** How far the cameras have to see on this land, metres. Undefined is a place without a track. */
export const drawDistance = (land: Ground | undefined): number => (land?.terrain ? HILLS : FLAT);
