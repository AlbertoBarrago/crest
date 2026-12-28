export interface FramePacer {
  /**
   * Whether to draw at this refresh of the display, to end up with about `perSecond` pictures a
   * second. Call at every refresh. `time` is the one the browser gives to the frame, milliseconds.
   */
  isDue(time: number, perSecond: number): boolean;
}

/** Refreshes are never quite on time, milliseconds. */
const TOLERANCE = 2;
/** A display up to this much faster than the limit is drawn in full: one refresh skipped now and then shows as a stutter. */
const NEAR_ENOUGH = 1.27;
/** How much each refresh counts in the measure of how far apart they are, and the gap that is not one, milliseconds. */
const MEASURE_WEIGHT = 0.1;
const LONGEST_REFRESH = 100;

/**
 * Skips refreshes of a fast display: drawing each of them is most of what heats the machine, and the
 * simulation runs at 60 Hz anyway. When the rate does not divide the display's, the pictures are
 * spread as evenly as its refreshes allow.
 */
export function createFramePacer(): FramePacer {
  let previous = -Infinity;
  /** Time between two refreshes, as measured so far, or null before there are two. */
  let refresh: number | null = null;
  /** When the next picture is wanted. */
  let next = -Infinity;
  return {
    isDue(time, perSecond) {
      const elapsed = time - previous;
      previous = time;
      if (elapsed > 0 && elapsed < LONGEST_REFRESH) refresh = refresh === null ? elapsed : refresh + (elapsed - refresh) * MEASURE_WEIGHT;

      const interval = 1000 / perSecond;
      const isSlowDisplay = refresh !== null && refresh * NEAR_ENOUGH >= interval;
      const late = time - next;
      if (!isSlowDisplay && late < -TOLERANCE) return false;
      // On schedule the next one is counted from when this was wanted, or every delay would add up.
      next = (Math.abs(late) < interval ? next : time) + interval;
      return true;
    },
  };
}
