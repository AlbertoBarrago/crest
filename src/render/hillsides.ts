import type { Ground } from "../track/ground";
import type { Track } from "../track/track";

/** The land is looked at from one place on the road in so many metres. */
const VIEW_SPACING = 50;
/** Height of the eye above the road, metres: of whoever follows the car. */
const EYE_HEIGHT = 2;
/** Farther than this the fog has most of a hillside, metres. */
const VIEW_REACH = 420;
/** Sine of the angle at which a slope must be seen at least. Level ground far away is a thin line, whatever grows there. */
const SQUARE_ON = 0.12;
/** The line of sight is checked at places this far apart, metres. */
const SIGHT_STEP = 14;
/** And over this much of the slope its normal is taken, metres. */
const SLOPE_SPAN = 6;

/**
 * Tells whether a place is on a slope turned towards some stretch of the road, with no other hill
 * in between. Trees hide nothing here, nor do the road's own banks.
 */
export function createSlopeView(track: Track, { heightAt }: Ground): (x: number, z: number) => boolean {
  const stride = Math.max(1, Math.round(VIEW_SPACING / track.spacing));
  const eyes = track.stations.filter((_, index) => index % stride === 0).map(({ position }) => ({ ...position, y: position.y + EYE_HEIGHT }));
  return (x, z) => {
    const y = heightAt(x, z);
    // Downhill, as metres of fall per metre.
    const fallX = (heightAt(x - SLOPE_SPAN, z) - heightAt(x + SLOPE_SPAN, z)) / (2 * SLOPE_SPAN);
    const fallZ = (heightAt(x, z - SLOPE_SPAN) - heightAt(x, z + SLOPE_SPAN)) / (2 * SLOPE_SPAN);
    const steep = Math.hypot(fallX, 1, fallZ);
    return eyes.some((eye) => {
      const [dx, dy, dz] = [eye.x - x, eye.y - y, eye.z - z];
      const away = Math.sqrt(dx * dx + dz * dz);
      if (away > VIEW_REACH || dx * fallX + dy + dz * fallZ < SQUARE_ON * steep * Math.hypot(away, dy)) return false;
      for (let along = SIGHT_STEP; along < away; along += SIGHT_STEP) {
        const share = along / away;
        if (heightAt(x + dx * share, z + dz * share) > y + dy * share) return false;
      }
      return true;
    });
  };
}
