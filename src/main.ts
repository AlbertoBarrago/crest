import { DEFAULT_SOUND, createEngineSound } from "./audio/engineSound";
import { createInputSource } from "./core/input";
import { FIXED_STEP_SECONDS, createFixedStepper } from "./core/loop";
import { nextCameraView, shortcutFromKey } from "./core/shortcuts";
import { createTuningPanel } from "./debug/tuningPanel";
import { ARENA_LEVEL, createCircuitLevel, type Level } from "./level/level";
import { createWorld, initPhysics } from "./physics/world";
import { loadBestLap, saveBestLap } from "./race/bestLapStore";
import { createGhost, type Ghost } from "./race/ghost";
import { createLapTimer, type LapTimer } from "./race/lapTimer";
import { createGeneratedCar } from "./render/carBody";
import { loadCarModel } from "./render/carModel";
import { createCarView } from "./render/carView";
import { createRacingLineView } from "./render/racingLineView";
import { createSettingsMenu } from "./render/settingsMenu";
import { STEERING_SPEED, loadSettings, saveSettings, type CameraView } from "./settings/settings";
import { buildRacingLine } from "./track/racingLine";
import { createChaseCamera } from "./render/chaseCamera";
import { createCarEffects } from "./render/effects";
import { createGhostView } from "./render/ghostView";
import { createHud } from "./render/hud";
import { createLapHud } from "./render/lapHud";
import { createMinimap, type MapCar } from "./render/minimap";
import { createLevelView } from "./render/scene";
import { DEFAULT_TUNING } from "./vehicle/tuning";
import { createVehicle, type Vehicle } from "./vehicle/vehicle";

declare global {
  interface Window {
    /** Development-only handle for inspecting the simulation from the console or from browser tests. */
    __crest?: { vehicle: Vehicle; lapTimer: LapTimer | null; ghost: Ghost | null };
  }
}

/** The circuit is the game. `?level=arena` opens the flat handling arena used for tuning. */
function selectLevel(): Level {
  const requested = new URLSearchParams(window.location.search).get("level");
  return requested === ARENA_LEVEL.name ? ARENA_LEVEL : createCircuitLevel();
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
  const createCar = await loadCarModel(tuning).catch((error: unknown) => {
    // The game is playable without the model: say what went wrong and draw the generated car.
    console.error("Car model not loaded, using the generated car", error);
    return () => createGeneratedCar(tuning);
  });
  const car = createCarView(tuning, createCar());
  const effects = createCarEffects(tuning);
  view.scene.add(car.group, effects.object);
  const chase = createChaseCamera(view.resize());
  const hud = createHud(document);
  const lapHud = createLapHud(document);
  const minimap = createMinimap(document, level.track);
  const lapTimer = level.track ? createLapTimer(level.track, loadBestLap(level.name)) : null;
  const ghost = lapTimer ? createGhost() : null;
  const ghostView = ghost ? createGhostView(tuning, createCar()) : null;
  if (ghostView) view.scene.add(ghostView.object);
  const racingLine = level.track ? createRacingLineView(level.track, buildRacingLine(level.track)) : null;
  if (racingLine) view.scene.add(racingLine.object);
  const soundSettings = structuredClone(DEFAULT_SOUND);
  const sound = createEngineSound(soundSettings);
  createTuningPanel(tuning, soundSettings);

  const syncSize = (): void => {
    chase.camera.aspect = view.resize();
    chase.camera.updateProjectionMatrix();
  };

  const settings = loadSettings();
  /** Pushes the player's choices into the parts of the game that read them. */
  const applySettings = (): void => {
    racingLine?.setMode(settings.racingLine);
    chase.setView(settings.camera);
    soundSettings.volume = settings.volume;
    tuning.steering.rate = DEFAULT_TUNING.steering.rate * STEERING_SPEED[settings.steering];
    tuning.steering.lockSeconds = DEFAULT_TUNING.steering.lockSeconds / STEERING_SPEED[settings.steering];
    view.setQuality(settings.graphics);
    syncSize();
  };
  applySettings();
  let restartRequested = false;
  const mirrorFrame = requireElement<HTMLElement>("#mirror");
  const pausedSign = requireElement<HTMLElement>("#paused");
  /** Paused with the key, as opposed to by the menu. */
  let paused = false;
  const setPaused = (next: boolean): void => {
    paused = next;
    pausedSign.hidden = !next;
  };
  const menu = createSettingsMenu(document, settings, {
    changed() {
      applySettings();
      saveSettings(settings);
    },
    opened() {
      // The menu takes over from the sign: closing it goes back to driving.
      setPaused(false);
      sound.pause();
    },
    closed: () => unlockSound(),
    restart() {
      restartRequested = true;
    },
  });
  window.addEventListener("resize", syncSize);
  // Audio may only start from a user gesture: the first key or click does it.
  // Not while the game stands still, or the engine would drone on at its last note.
  const halted = (): boolean => menu.open || paused;
  const unlockSound = (): void => {
    if (!halted()) sound.unlock();
  };

  const showFrom = (view: CameraView): void => {
    settings.camera = view;
    // Not the whole of `applySettings`: it would undo what was set in the tuning panel.
    chase.setView(view);
    saveSettings(settings);
  };
  const togglePause = (): void => {
    if (menu.open) {
      menu.close();
      return;
    }
    setPaused(!paused);
    if (paused) sound.pause();
    // A reset asked for while nothing moves would throw the lap away on resuming, out of the blue.
    else input.consumeReset();
  };
  window.addEventListener("keydown", (event) => {
    const shortcut = shortcutFromKey(event);
    if (shortcut?.kind === "pause") togglePause();
    // In the menu the camera has its own control, and the keys belong to whatever has the focus.
    else if (shortcut && !menu.open) showFrom(shortcut.kind === "camera" ? shortcut.view : nextCameraView(settings.camera));
  });
  window.addEventListener("keydown", unlockSound);
  window.addEventListener("pointerdown", unlockSound);
  // A hidden tab stops rendering but not audio: without this the engine drones on at its last note.
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) sound.pause();
    else unlockSound();
  });

  let teleported = true;
  const stepper = createFixedStepper(FIXED_STEP_SECONDS, (stepSeconds) => {
    // Sampled first: the gamepad's reset button is only seen while reading.
    const drive = input.read();
    if (input.consumeReset() || restartRequested || vehicle.currentPose.position.y < FALL_RESET_HEIGHT) {
      restartRequested = false;
      vehicle.reset();
      lapTimer?.reset();
      ghost?.reset(vehicle.currentPose);
      teleported = true;
    }
    vehicle.applyInput(drive, stepSeconds);
    world.step();
    vehicle.capturePose();
    if (lapTimer) {
      lapTimer.step(vehicle.currentPose.position, vehicle.currentPose.speed, stepSeconds);
      ghost?.step(vehicle.currentPose, lapTimer.times, stepSeconds);
    }
  });

  let lastTime = performance.now();
  let seenLandings = vehicle.currentPose.landings;
  let savedBest = lapTimer?.times.best ?? null;
  const frame = (time: number): void => {
    // Paused, time stands still: the picture is still drawn, so that changes show behind the menu.
    const frameSeconds = halted() ? 0 : Math.min((time - lastTime) / 1000, MAX_FRAME_SECONDS);
    lastTime = time;

    const alpha = stepper.advance(frameSeconds);
    const pose = vehicle.currentPose;
    car.update(vehicle.previousPose, pose, alpha);

    const lookingBack = input.lookingBack();
    chase.setLookingBack(lookingBack);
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
    if (!halted()) sound.update(pose, tuning.engine.redlineRpm);
    hud.update(pose, tuning.engine.redlineRpm);
    lapHud.update(lapTimer?.times ?? null);
    // The lap clock is a tick ahead of what is drawn, by the same share as the car itself.
    const drawnLapSeconds = lapTimer?.times.running
      ? lapTimer.times.current - (1 - alpha) * FIXED_STEP_SECONDS
      : null;
    const showGhost = settings.ghost && drawnLapSeconds !== null;
    const ghostSample = showGhost ? (ghost?.sample(drawnLapSeconds) ?? null) : null;
    ghostView?.update(ghostSample);
    const mapCars: MapCar[] = [{ kind: "player", pose }];
    if (ghostSample) mapCars.push({ kind: "ghost", pose: ghostSample.current });
    minimap.update(mapCars);
    const best = lapTimer?.times.best ?? null;
    if (best !== null && best !== savedBest) {
      saveBestLap(level.name, best);
      savedBest = best;
    }
    view.followWithSun(car.group.position);
    view.render(chase.camera);
    // From outside, what is behind is a key away; at the wheel a glance has to be enough.
    const showMirror = settings.camera === "onboard" && !lookingBack;
    mirrorFrame.hidden = !showMirror;
    if (showMirror) {
      const { clientLeft, clientTop, clientWidth, clientHeight, offsetLeft, offsetTop } = mirrorFrame;
      view.renderMirror(car.group, {
        // These sizes are rounded and the frame is not: a pixel more on each side goes under its border.
        left: offsetLeft + clientLeft - 1,
        top: offsetTop + clientTop - 1,
        width: clientWidth + 2,
        height: clientHeight + 2,
      });
    }
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);

  if (import.meta.env.DEV) window.__crest = { vehicle, lapTimer, ghost };
}

start().catch((error: unknown) => {
  console.error(error);
  const message = error instanceof Error ? error.message : String(error);
  document.body.insertAdjacentText("beforeend", `Crest failed to start: ${message}`);
});
