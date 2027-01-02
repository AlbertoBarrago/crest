import { FIXED_STEP_SECONDS } from "../core/loop";
import type { PadScreen } from "../core/menuPad";
import { nextCameraView, shortcutFromKey } from "../core/shortcuts";
import { formatLapTime } from "../race/lapTimer";
import { planShots, shotAt, type Framing, type Shot } from "../replay/director";
import { createPlayback, isTeleport, type Playback, type ReplayedCar } from "../replay/playback";
import type { Vec3 } from "../physics/math";
import type { Recording } from "../replay/recording";
import { CAMERA_VIEWS, type CameraView } from "../settings/settings";
import type { Ground } from "../track/ground";
import type { Track } from "../track/track";
import type { Board } from "../track/trackside";

/** What to draw for one frame of a replay. */
export interface ReplayFrame {
  /** Every car, in the order it was recorded in. */
  cars: readonly ReplayedCar[];
  alpha: number;
  /** Recorded time since the last frame, seconds: 0 while paused, less than real in slow motion. */
  seconds: number;
  /** The picture does not follow from the last one: nothing may be carried over from it. */
  jumped: boolean;
  /** How the director films this moment, or one of the player's own views of the car. */
  view: { framing: Framing; shotSeconds: number } | CameraView;
}

export interface ReplayScreen extends PadScreen {
  /** The replay stands still, and must be silent. */
  readonly paused: boolean;
  /** Plays a recording from its highlight, filmed around the car at index `car`. */
  show(recording: Recording, car: number): void;
  /** Does nothing when it is not open. */
  close(): void;
  /** Moves on by a frame and says what to draw, or null when no replay is open. */
  advance(frameSeconds: number): ReplayFrame | null;
}

export interface ReplayScreenEvents {
  /** The replay went on or stood still. */
  changed(): void;
  closed(): void;
}

const SEEK_SECONDS = 5;

/**
 * The replay as the player sees it: black bars above and below the picture, and the controls on
 * the lower one. While it is open the class `replaying` on the body hides everything that belongs
 * to driving.
 */
export function createReplayScreen(document: Document, track: Track, land: Ground, boards: readonly Board[], events: ReplayScreenEvents): ReplayScreen {
  const screen = document.createElement("section");
  screen.id = "replay";
  screen.setAttribute("aria-label", "Replay");
  screen.hidden = true;

  const button = (text: string, act: () => void): HTMLButtonElement => {
    const made = Object.assign(document.createElement("button"), { type: "button", textContent: text });
    made.addEventListener("click", act);
    return made;
  };
  const play = button("Pause", () => togglePause());
  const slow = button("Slow motion", () => toggleSlow());
  const camera = button("", () => nextView());
  const exit = button("Exit", () => close());
  const position = Object.assign(document.createElement("input"), { type: "range", min: "0", step: "any" });
  position.setAttribute("aria-label", "Position in the replay");
  position.addEventListener("input", () => seek(position.valueAsNumber));
  const clock = document.createElement("span");
  const help = document.createElement("small");
  help.append(
    Object.assign(document.createElement("span"), {
      className: "for-keys",
      textContent: "Space: pause · ← →: 5 seconds · S: slow motion · C: camera · Esc: exit",
    }),
    Object.assign(document.createElement("span"), { className: "for-pad", textContent: "A: pause · ← →: 5 seconds · ↑: camera · ↓: slow motion · B: exit" }),
  );
  const controls = document.createElement("div");
  controls.append(play, slow, camera, position, clock, exit, help);
  screen.append(controls);
  document.body.append(screen);

  const VIEW_LABELS: Record<CameraView | "director", string> = {
    director: "Camera: TV",
    chase: "Camera: behind",
    high: "Camera: high",
    onboard: "Camera: on board",
  };

  let playback: Playback | null = null;
  let shots: Shot[] = [];
  /** Where the filmed car is at each tick. */
  let path: Vec3[] = [];
  let view: CameraView | "director" = "director";
  let jumped = true;
  let focusBefore: Element | null = null;

  const refresh = (): void => {
    const text = playback?.paused ? "Play" : "Pause";
    if (play.textContent !== text) play.textContent = text;
    slow.setAttribute("aria-pressed", String(playback?.slow ?? false));
    camera.textContent = VIEW_LABELS[view];
  };
  const togglePause = (): void => {
    if (!playback) return;
    const before = playback.seconds;
    playback.paused = !playback.paused;
    // Playing on from the end starts over.
    if (playback.seconds !== before) jumped = true;
    refresh();
    events.changed();
  };
  const toggleSlow = (): void => {
    if (playback) playback.slow = !playback.slow;
    refresh();
  };
  const seek = (seconds: number): void => {
    playback?.seek(seconds);
    jumped = true;
  };
  const showFrom = (next: CameraView | "director"): void => {
    view = next;
    jumped = true;
    refresh();
  };
  const nextView = (): void => {
    if (view === "director") showFrom(CAMERA_VIEWS[0] ?? "director");
    else showFrom(view === CAMERA_VIEWS.at(-1) ? "director" : nextCameraView(view));
  };
  const close = (): void => {
    if (!playback) return;
    playback = null;
    shots = [];
    path = [];
    screen.hidden = true;
    document.body.classList.remove("replaying");
    if (focusBefore instanceof HTMLElement) focusBefore.focus();
    events.closed();
  };

  const skip = (seconds: number): void => {
    if (playback) seek(playback.seconds + seconds);
  };

  /** Returns whether the key was one of the replay's. */
  const handleKey = (event: KeyboardEvent): boolean => {
    if (event.metaKey || event.ctrlKey || event.altKey || !playback) return false;
    if (event.code === "ArrowLeft" || event.code === "ArrowRight") {
      skip(event.code === "ArrowLeft" ? -SEEK_SECONDS : SEEK_SECONDS);
      return true;
    }
    const shortcut = shortcutFromKey(event);
    if (event.code === "Escape") close();
    else if (event.code === "Space" || shortcut?.kind === "pause") {
      if (!event.repeat) togglePause();
    } else if (event.code === "KeyS") {
      if (!event.repeat) toggleSlow();
    } else if (shortcut?.kind === "nextCamera") nextView();
    else if (shortcut?.kind === "camera") showFrom(shortcut.view);
    else return false;
    return true;
  };
  // On the way down, before the game and its menus: with a replay open these keys are not theirs.
  document.defaultView?.addEventListener(
    "keydown",
    (event) => {
      if (!handleKey(event)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
    },
    { capture: true },
  );

  return {
    get open() {
      return playback !== null;
    },
    get paused() {
      return playback?.paused ?? true;
    },
    show(recording, car) {
      path = recording.ticks.flatMap((cars) => cars[car]?.position ?? []);
      if (path.length === 0) return;
      playback = createPlayback(recording.ticks, recording.highlight);
      shots = planShots(track, boards, path, land);
      view = "director";
      jumped = true;
      position.max = playback.duration.toString();
      focusBefore = document.activeElement;
      screen.hidden = false;
      document.body.classList.add("replaying");
      refresh();
      play.focus();
    },
    close,
    obey(command) {
      if (command === "confirm") togglePause();
      else if (command === "back") close();
      else if (command === "left" || command === "right") skip(command === "left" ? -SEEK_SECONDS : SEEK_SECONDS);
      else if (command === "up") nextView();
      else if (command === "down") toggleSlow();
    },
    advance(frameSeconds) {
      if (!playback) return null;
      const wasPaused = playback.paused;
      const tickBefore = playback.tick;
      const seconds = playback.advance(frameSeconds);
      for (let next = tickBefore + 1; next <= playback.tick; next++) {
        const [from, to] = [path[next - 1], path[next]];
        if (from && to && isTeleport(from, to)) jumped = true;
      }
      if (playback.paused !== wasPaused) {
        refresh();
        events.changed();
      }
      position.value = playback.seconds.toString();
      clock.textContent = `${formatLapTime(playback.seconds)} / ${formatLapTime(playback.duration)}`;

      const { tick, alpha, cars } = playback;
      const shot = view === "director" ? shotAt(shots, tick) : null;
      const frame: ReplayFrame = {
        cars,
        alpha,
        seconds,
        jumped,
        view: shot
          ? { framing: shot.framing, shotSeconds: (tick + alpha - shot.from) * FIXED_STEP_SECONDS }
          : view === "director"
            ? "chase"
            : view,
      };
      jumped = false;
      return frame;
    },
  };
}
