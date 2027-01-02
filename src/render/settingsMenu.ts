import type { PadScreen } from "../core/menuPad";
import {
  CAMERA_VIEWS,
  COMMENTARY_LANGUAGES,
  COMMENTARY_MODES,
  FRAME_RATES,
  GRAPHICS_QUALITIES,
  RACING_LINE_MODES,
  STEERING_RESPONSES,
  type CameraView,
  type CommentaryLanguage,
  type CommentaryMode,
  type Settings,
} from "../settings/settings";
import { createMenuRows } from "./menuRows";

export interface SettingsMenu extends PadScreen {
  /** Opens the menu, as Escape does. */
  show(): void;
  /** Closes the menu, as Resume does. Does nothing when it is not open. */
  close(): void;
}

export interface SettingsMenuEvents {
  /** A setting was changed. `settings` has already been updated. */
  changed(settings: Settings): void;
  opened(): void;
  closed(): void;
  /** What makes sense at this moment. Asked every time the menu opens. */
  allowed(): { restart: boolean; skipQualifying: boolean; replay: boolean; leaderboard: boolean };
  /** The player asked to go back to the start line. */
  restart(): void;
  /** The player asked to end qualifying here, with the laps driven so far. Offered only when allowed. */
  skipQualifying(): void;
  /** The player asked to see again what was just driven. The menu has already closed. Null where there is no replay. */
  replay: (() => void) | null;
  /** The player asked to play something else. The menu has already closed. */
  changeMode(): void;
  /** The player asked for the best laps of this track. The menu stays open underneath. Null where there is no leaderboard. */
  leaderboard: (() => void) | null;
  /** The player asked who made the game. The menu stays open underneath. */
  credits(): void;
}

const CAMERA_LABELS: Record<CameraView, string> = {
  chase: "Behind the car",
  high: "Behind, higher up",
  onboard: "First person",
};

const COMMENTARY_LABELS: Record<CommentaryMode, string> = {
  off: "Off",
  subtitles: "Subtitles",
  voice: "Voice and subtitles",
};

const COMMENTARY_LANGUAGE_LABELS: Record<CommentaryLanguage, string> = { en: "English", sc: "Sardu" };

const LABELS: Record<string, string> = {
  off: "Off",
  braking: "Braking zones only",
  full: "Full line",
  high: "High",
  low: "Low (faster)",
  "60": "60 per second",
  display: "As the display",
  smooth: "Smooth",
  normal: "Normal",
  sharp: "Sharp",
};

/** A labelled row holding one control. The label is tied to the control for screen readers and clicks. */
function row(document: Document, text: string, control: HTMLElement, hint?: string): HTMLElement {
  const label = document.createElement("label");
  label.className = "setting";
  const name = document.createElement("span");
  name.textContent = text;
  label.append(name, control);
  if (hint) {
    const note = document.createElement("small");
    note.textContent = hint;
    label.append(note);
  }
  return label;
}

function choice<T extends string>(
  document: Document,
  options: readonly T[],
  value: T,
  pick: (value: T) => void,
  labels: Record<string, string> = LABELS,
): HTMLSelectElement {
  const select = document.createElement("select");
  for (const option of options) select.add(new Option(labels[option] ?? option, option, false, option === value));
  select.addEventListener("change", () => {
    const picked = options.find((option) => option === select.value);
    if (picked) pick(picked);
  });
  return select;
}

/**
 * The options menu: a modal dialog opened and closed with Escape. It edits `settings` in place
 * and reports every change, so the game applies it at once and the player sees it behind the menu.
 *
 * A native `<dialog>` is used for what it gives for free: focus stays inside it, Escape closes
 * it, and the page behind it is inert.
 */
export function createSettingsMenu(document: Document, settings: Settings, events: SettingsMenuEvents): SettingsMenu {
  const dialog = document.createElement("dialog");
  dialog.id = "settings";
  dialog.setAttribute("aria-labelledby", "settings-title");

  const title = document.createElement("h2");
  title.id = "settings-title";
  title.textContent = "Paused";

  const change = (): void => events.changed(settings);
  const ghost = Object.assign(document.createElement("input"), { type: "checkbox", checked: settings.ghost });
  ghost.addEventListener("change", () => {
    settings.ghost = ghost.checked;
    change();
  });
  const slider = (value: number, slide: (value: number) => void): HTMLInputElement => {
    const control = Object.assign(document.createElement("input"), { type: "range", min: "0", max: "1", step: "0.05" });
    control.value = value.toString();
    control.addEventListener("input", () => {
      slide(control.valueAsNumber);
      change();
    });
    return control;
  };
  const volume = slider(settings.volume, (value) => {
    settings.volume = value;
  });
  const music = slider(settings.music, (value) => {
    settings.music = value;
  });

  const commentaryVolume = slider(settings.commentaryVolume, (value) => {
    settings.commentaryVolume = value;
  });

  const game = document.createElement("fieldset");
  game.append(
    Object.assign(document.createElement("legend"), { textContent: "Game" }),
    row(
      document,
      "Racing line",
      choice(document, RACING_LINE_MODES, settings.racingLine, (mode) => {
        settings.racingLine = mode;
        change();
      }),
      "Green: stay on the throttle. Red: brake.",
    ),
    row(document, "Ghost of your best lap", ghost),
    row(document, "Volume", volume),
    row(document, "Music in the menus", music),
    row(
      document,
      "Graphics",
      choice(document, GRAPHICS_QUALITIES, settings.graphics, (quality) => {
        settings.graphics = quality;
        change();
      }),
    ),
    row(
      document,
      "Frame rate",
      choice(document, FRAME_RATES, settings.frameRate, (rate) => {
        settings.frameRate = rate;
        change();
      }),
      "On a fast display 60 keeps the computer cooler.",
    ),
  );
  const commentary = document.createElement("fieldset");
  commentary.append(
    Object.assign(document.createElement("legend"), { textContent: "Commentary" }),
    row(
      document,
      "Race commentary",
      choice(
        document,
        COMMENTARY_MODES,
        settings.commentary,
        (mode) => {
          settings.commentary = mode;
          change();
        },
        COMMENTARY_LABELS,
      ),
      "The voice is one of your device. Without a fitting one there are the subtitles.",
    ),
    row(
      document,
      "Language",
      choice(
        document,
        COMMENTARY_LANGUAGES,
        settings.commentaryLanguage,
        (language) => {
          settings.commentaryLanguage = language;
          change();
        },
        COMMENTARY_LANGUAGE_LABELS,
      ),
    ),
    row(document, "Voice volume", commentaryVolume),
  );
  const camera = choice(
    document,
    CAMERA_VIEWS,
    settings.camera,
    (view) => {
      settings.camera = view;
      change();
    },
    CAMERA_LABELS,
  );
  const driving = document.createElement("fieldset");
  driving.append(
    Object.assign(document.createElement("legend"), { textContent: "Driving" }),
    row(document, "Camera", camera),
    row(
      document,
      "Steering response",
      choice(document, STEERING_RESPONSES, settings.steering, (response) => {
        settings.steering = response;
        change();
      }),
      "How fast the wheels follow the keys or the stick.",
    ),
  );

  const resume = Object.assign(document.createElement("button"), { type: "button", textContent: "Resume" });
  resume.addEventListener("click", () => dialog.close());
  const restart = Object.assign(document.createElement("button"), { type: "button", textContent: "Restart" });
  restart.addEventListener("click", () => {
    events.restart();
    dialog.close();
  });
  const skip = Object.assign(document.createElement("button"), { type: "button", textContent: "Skip qualifying" });
  skip.addEventListener("click", () => {
    events.skipQualifying();
    dialog.close();
  });
  const actions = document.createElement("div");
  actions.className = "actions";
  const changeMode = Object.assign(document.createElement("button"), { type: "button", textContent: "Change mode" });
  changeMode.addEventListener("click", () => {
    dialog.close();
    events.changeMode();
  });
  actions.append(resume, restart, skip);
  const { replay } = events;
  let watch: HTMLButtonElement | null = null;
  if (replay) {
    watch = Object.assign(document.createElement("button"), { type: "button", textContent: "Watch replay" });
    watch.addEventListener("click", () => {
      dialog.close();
      replay();
    });
    actions.append(watch);
  }
  const credits = Object.assign(document.createElement("button"), { type: "button", textContent: "Credits" });
  credits.addEventListener("click", () => events.credits());
  actions.append(changeMode);
  const { leaderboard } = events;
  let best: HTMLButtonElement | null = null;
  if (leaderboard) {
    best = Object.assign(document.createElement("button"), { type: "button", textContent: "Leaderboard" });
    best.addEventListener("click", () => leaderboard());
    actions.append(best);
  }
  actions.append(credits);

  dialog.append(title, game, commentary, driving, actions);
  document.body.append(dialog);

  dialog.addEventListener("close", () => events.closed());
  const show = (): void => {
    // The camera also changes from the keyboard, with the menu closed.
    camera.value = settings.camera;
    // The start screen switches the music on and off.
    music.value = settings.music.toString();
    const allowed = events.allowed();
    restart.disabled = !allowed.restart;
    skip.hidden = !allowed.skipQualifying;
    if (watch) watch.disabled = !allowed.replay;
    if (best) best.disabled = !allowed.leaderboard;
    dialog.showModal();
    resume.focus();
    events.opened();
  };
  document.addEventListener("keydown", (event) => {
    // While a dialog is open, this one or another, it handles Escape itself, by closing.
    // A key still held is the end of what it did last, such as leaving a replay.
    if (event.code !== "Escape" || event.repeat || document.querySelector("dialog[open]")) return;
    event.preventDefault();
    show();
  });
  const rows = createMenuRows(document, [...dialog.querySelectorAll<HTMLElement>(".setting"), actions]);

  return {
    get open() {
      return dialog.open;
    },
    show,
    close() {
      dialog.close();
    },
    obey(command) {
      if (command === "back" || command === "options") dialog.close();
      else if (command === "confirm") rows.press();
      else if (command === "up" || command === "down") rows.move(command === "up" ? -1 : 1);
      else rows.change(command === "left" ? -1 : 1);
    },
  };
}
