import { DEFAULT_SOUND, createEngineSound } from "./audio/engineSound";
import { createInputSource } from "./core/input";
import { FIXED_STEP_SECONDS, createFixedStepper } from "./core/loop";
import { createTuningPanel } from "./debug/tuningPanel";
import { ARENA_LEVEL, createCircuitLevel, type Level } from "./level/level";
import { createWorld, initPhysics } from "./physics/world";
import { loadBestLap, loadGhost, saveBestLap, saveGhost } from "./race/bestLapStore";
import { createGhostRecorder, ghostMatchesLap, sampleGhost, type GhostLap, type GhostRecorder } from "./race/ghost";
import { createLapTimer, type LapTimer } from "./race/lapTimer";
import { createCarView } from "./render/carView";
import { createChaseCamera } from "./render/chaseCamera";
import { createCarEffects } from "./render/effects";
import { createGhostView } from "./render/ghostView";
import { createHud } from "./render/hud";
import { createLapHud } from "./render/lapHud";
import { createLevelView } from "./render/scene";
import { DEFAULT_TUNING } from "./vehicle/tuning";
import { createVehicle, type Vehicle } from "./vehicle/vehicle";

declare global {
  interface Window {
    /** Development-only handle for inspecting the simulation from the console or from browser tests. */
    __crest?: { vehicle: Vehicle; lapTimer: LapTimer | null; ghostRecorder: GhostRecorder | null };
  }
}

/** The circuit is the game. `?level=arena` opens the flat handling arena used for tuning. */
function selectLevel(): Level {
  const requested = new URLSearchParams(window.location.search).get("level");
  return requested === ARENA_LEVEL.name ? ARENA_LEVEL : createCircuitLevel();
}
/** The saved ghost, if it is the lap of the saved best time. */
function storedGhost(levelName: string, bestSeconds: number | null): GhostLap | null {
  const ghost = loadGhost(levelName);
  return ghost && bestSeconds !== null && ghostMatchesLap(ghost, bestSeconds) ? ghost : null;
}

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
  const level = selectLevel();
  const world = createWorld(level);
  const vehicle = createVehicle(world, tuning, level.spawn);
  const input = createInputSource(window);

  const view = createLevelView(canvas, level);
  const car = createCarView(tuning);
  const effects = createCarEffects(tuning);
  const ghost = createGhostView(tuning, vehicle.currentPose);
  view.scene.add(car.group, effects.object, ghost.group);
  const chase = createChaseCamera(view.resize());
  const hud = createHud(document);
  const lapHud = createLapHud(document);
  const lapTimer = level.track ? createLapTimer(level.track, loadBestLap(level.name)) : null;
  const ghostRecorder = lapTimer ? createGhostRecorder(storedGhost(level.name, lapTimer.times.best)) : null;
  const soundSettings = structuredClone(DEFAULT_SOUND);
  const sound = createEngineSound(soundSettings);
  createTuningPanel(tuning, soundSettings);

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
      lapTimer?.reset();
      ghostRecorder?.reset();
      teleported = true;
    }
    vehicle.applyInput(drive, stepSeconds);
    world.step();
    vehicle.capturePose();
    lapTimer?.step(vehicle.currentPose.position, vehicle.currentPose.speed, stepSeconds);
    if (lapTimer) ghostRecorder?.step(vehicle.currentPose, lapTimer.times);
  });

  let lastTime = performance.now();
  let seenLandings = vehicle.currentPose.landings;
  let savedBest = lapTimer?.times.best ?? null;
  let savedGhost = ghostRecorder?.best ?? null;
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
    sound.update(pose, tuning.engine.redlineRpm);
    hud.update(pose, tuning.engine.redlineRpm);
    lapHud.update(lapTimer?.times ?? null);
    const best = lapTimer?.times.best ?? null;
    if (best !== null && best !== savedBest) {
      saveBestLap(level.name, best);
      savedBest = best;
    }
    const bestGhost = ghostRecorder?.best ?? null;
    if (bestGhost && bestGhost !== savedGhost) {
      saveGhost(level.name, bestGhost);
      savedGhost = bestGhost;
    }
    // The car is drawn part way between two ticks: the ghost is placed at that same moment of the lap.
    const lapClock = lapTimer && lapTimer.times.running ? lapTimer.times.current - (1 - alpha) * FIXED_STEP_SECONDS : null;
    ghost.show(bestGhost && lapClock !== null ? sampleGhost(bestGhost, lapClock) : null);
    view.followWithSun(car.group.position);
    view.renderer.render(view.scene, chase.camera);
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);

  if (import.meta.env.DEV) window.__crest = { vehicle, lapTimer, ghostRecorder };
}

start().catch((error: unknown) => {
  console.error(error);
  const message = error instanceof Error ? error.message : String(error);
  document.body.insertAdjacentText("beforeend", `Crest failed to start: ${message}`);
});
