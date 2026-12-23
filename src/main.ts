import { createEngineSound } from "./audio/engineSound";
import { createInputSource } from "./core/input";
import { FIXED_STEP_SECONDS, createFixedStepper } from "./core/loop";
import { createTuningPanel } from "./debug/tuningPanel";
import { createArenaWorld, initPhysics } from "./physics/world";
import { createCarView } from "./render/carView";
import { createChaseCamera } from "./render/chaseCamera";
import { createCarEffects } from "./render/effects";
import { createHud } from "./render/hud";
import { createArenaView } from "./render/scene";
import { DEFAULT_TUNING } from "./vehicle/tuning";
import { createVehicle, type Vehicle } from "./vehicle/vehicle";

declare global {
  interface Window {
    /** Development-only handle for inspecting the simulation from the console or from browser tests. */
    __crest?: { vehicle: Vehicle };
  }
}

const SPAWN = { x: 0, y: 0.8, z: 0 };
/** A car that leaves the arena ground falls forever: bring it back. */
const FALL_RESET_HEIGHT = -30;
/**
 * Longest frame the presentation animates. After a pause (hidden tab, debugger) the real gap can
 * be minutes: the simulation caps its own catch-up, and effects must not try to fill it either.
 */
const MAX_FRAME_SECONDS = 0.1;

function requireElement<T extends Element>(selector: string): T {
  const element = document.querySelector<T>(selector);
  if (!element) throw new Error(`Missing element "${selector}" in index.html`);
  return element;
}

async function start(): Promise<void> {
  const canvas = requireElement<HTMLCanvasElement>("#app");

  await initPhysics();

  const tuning = structuredClone(DEFAULT_TUNING);
  const world = createArenaWorld();
  const vehicle = createVehicle(world, tuning, SPAWN);
  const input = createInputSource(window);

  const view = createArenaView(canvas);
  const car = createCarView(tuning);
  const effects = createCarEffects(tuning);
  view.scene.add(car.group, effects.object);
  const chase = createChaseCamera(view.resize());
  const hud = createHud(document);
  const sound = createEngineSound();
  createTuningPanel(tuning);

  const syncSize = (): void => {
    chase.camera.aspect = view.resize();
    chase.camera.updateProjectionMatrix();
  };
  window.addEventListener("resize", syncSize);
  // Audio may only start from a user gesture: the first key or click does it.
  window.addEventListener("keydown", sound.unlock);
  window.addEventListener("pointerdown", sound.unlock);
  // A hidden tab stops rendering but not audio: without this the engine drones on at its last note.
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) sound.pause();
    else sound.unlock();
  });

  let teleported = true;
  const stepper = createFixedStepper(FIXED_STEP_SECONDS, (stepSeconds) => {
    // Sampled first: the gamepad's reset button is only seen while reading.
    const drive = input.read();
    if (input.consumeReset() || vehicle.currentPose.position.y < FALL_RESET_HEIGHT) {
      vehicle.reset();
      teleported = true;
    }
    vehicle.applyInput(drive, stepSeconds);
    world.step();
    vehicle.capturePose();
  });

  let lastTime = performance.now();
  let seenLandings = vehicle.currentPose.landings;
  const frame = (time: number): void => {
    const frameSeconds = Math.min((time - lastTime) / 1000, MAX_FRAME_SECONDS);
    lastTime = time;

    const alpha = stepper.advance(frameSeconds);
    const pose = vehicle.currentPose;
    car.update(vehicle.previousPose, pose, alpha);

    if (teleported) {
      chase.snap(car.group);
      effects.clear();
      teleported = false;
    } else {
      if (pose.landings !== seenLandings) chase.shake(pose.landingImpact);
      chase.update(
        car.group,
        {
          speedRatio: Math.abs(pose.speed) / tuning.engine.topSpeed,
          longAccel: pose.longAccel,
          boosting: pose.boosting,
          airborne: pose.airborne,
        },
        frameSeconds,
      );
    }
    seenLandings = pose.landings;

    effects.update(pose, car.group, frameSeconds);
    sound.update(pose);
    hud.update(pose, tuning.engine.redlineRpm);
    view.followWithSun(car.group.position);
    view.renderer.render(view.scene, chase.camera);
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);

  if (import.meta.env.DEV) window.__crest = { vehicle };
}

start().catch((error: unknown) => {
  console.error(error);
  const message = error instanceof Error ? error.message : String(error);
  document.body.insertAdjacentText("beforeend", `Crest failed to start: ${message}`);
});
