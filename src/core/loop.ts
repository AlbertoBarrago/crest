/** Simulation rate. Physics, input sampling and (later) replay recording all run on this tick. */
export const FIXED_STEP_SECONDS = 1 / 60;

export interface FixedStepper {
  /**
   * Feeds the elapsed frame time and runs as many fixed steps as it covers.
   * @returns the interpolation factor in [0, 1) between the previous and the current simulation state.
   */
  advance(frameSeconds: number): number;
}

/**
 * Decouples the simulation rate from the display rate with a time accumulator.
 *
 * `maxStepsPerFrame` caps the catch-up work after a long frame (tab in background, GC pause):
 * without it a slow frame would schedule more steps, making the next frame slower still.
 */
export function createFixedStepper(
  stepSeconds: number,
  onStep: (stepSeconds: number) => void,
  maxStepsPerFrame = 5,
): FixedStepper {
  let accumulator = 0;

  return {
    advance(frameSeconds) {
      const budget = stepSeconds * maxStepsPerFrame;
      accumulator = Math.min(accumulator + Math.max(frameSeconds, 0), budget);

      while (accumulator >= stepSeconds) {
        onStep(stepSeconds);
        accumulator -= stepSeconds;
      }
      return accumulator / stepSeconds;
    },
  };
}
