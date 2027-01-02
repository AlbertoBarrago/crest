import type { MenuCommand, PadScreen } from "../core/menuPad";
import { loadBestLap } from "../race/bestLapStore";
import { DEFAULT_SETTINGS, DIFFICULTIES, type Difficulty, type GameMode, type Settings } from "../settings/settings";
import { TRACKS, trackEntry, type TrackId } from "../track/catalogue";
import { paceOf, type Pace } from "../track/pace";
import { buildRacingLine, type RacingLinePoint } from "../track/racingLine";
import { buildTrack, type Track } from "../track/track";
import { CARS } from "../vehicle/cars";
import type { CreditsScreen } from "./creditsScreen";
import { createMenuRows } from "./menuRows";
import { createTrackCard, type TrackCard } from "./trackCard";

export interface ModeMenu extends PadScreen {
  show(): void;
  /** Does nothing when it is not open. */
  close(): void;
  /** Call every frame while it is open. `seconds` is the time of its animations, which may stand still. */
  update(seconds: number): void;
}

export interface ModeMenuEvents {
  /** The player picked what to play. `settings` has already been updated. */
  chosen(): void;
  /** The menu went away, with or without a choice. */
  closed(): void;
  /** The player wants to race with others online. The menu has already closed. Null where that cannot be done. */
  online: ((track: TrackId) => void) | null;
  /** The player asked for the best laps of a track. The menu stays open underneath. Null where there is no leaderboard. */
  leaderboard: ((track: TrackId) => void) | null;
  /** The player switched the music on or off: `settings` has already been updated. */
  musicSwitched(): void;
}

/** The track of this page, already worked out for the race. */
export interface LoadedTrack {
  id: TrackId;
  track: Track;
  line: readonly RacingLinePoint[];
}

/** What the menu offers: the modes of the settings, and the way into a room. */
type Choice = GameMode | "online";

const CHOICES: { choice: Choice; name: string; about: string }[] = [
  { choice: "timeAttack", name: "Time attack", about: "Alone against the clock and the ghost of your best lap" },
  { choice: "race", name: "Race", about: "Five opponents, with or without qualifying" },
  { choice: "online", name: "Multiplayer", about: "Up to six players, each on their own computer" },
];
const DIFFICULTY_LABELS: Record<Difficulty, string> = { easy: "Easy", normal: "Normal", hard: "Hard" };
const ARROWS: Record<string, MenuCommand> = { ArrowUp: "up", ArrowDown: "down", ArrowLeft: "left", ArrowRight: "right" };

interface PlacedCard extends TrackCard {
  id: TrackId;
  track: Track;
  /** Null until it has been worked out. */
  pace: Pace | null;
}

/**
 * The screen where the player chooses what to play, and on which track: only the options of the
 * selected mode are shown. Closing it with Escape goes on with what there was. `loaded` is the
 * track of this page, or null on a level that is not a track. `credits` opens over it.
 */
export function createModeMenu(
  document: Document,
  settings: Settings,
  loaded: LoadedTrack | null,
  credits: CreditsScreen,
  events: ModeMenuEvents,
): ModeMenu {
  const { online, leaderboard } = events;
  const block = <K extends keyof HTMLElementTagNameMap>(tag: K, className: string, ...children: (Node | string)[]): HTMLElementTagNameMap[K] => {
    const element = document.createElement(tag);
    element.className = className;
    element.append(...children);
    return element;
  };
  const radioGroup = (className: string, label: string): HTMLDivElement => {
    const group = block("div", className);
    group.setAttribute("role", "radiogroup");
    group.setAttribute("aria-label", label);
    return group;
  };
  const radio = (name: string, value: string): HTMLInputElement =>
    Object.assign(document.createElement("input"), { type: "radio", name, value });

  const dialog = document.createElement("dialog");
  dialog.id = "mode";
  dialog.setAttribute("aria-labelledby", "mode-title");
  const title = Object.assign(document.createElement("h1"), { id: "mode-title", textContent: "Crest" });

  const modes = radioGroup("modes", "Mode");
  const modeRadios = CHOICES.filter(({ choice }) => choice !== "online" || online).map(({ choice, name, about }) => {
    const control = radio("mode", choice);
    modes.append(block("label", "card", control, block("strong", "", name), block("small", "", about)));
    return { choice, control };
  });
  const chosen = (): Choice => modeRadios.find(({ control }) => control.checked)?.choice ?? settings.mode;

  const trackName = block("h2", "");
  const aboutTrack = block("p", "");
  const aboutCar = block("p", "");
  const hero = block("div", "hero", trackName, aboutTrack, aboutCar);
  hero.setAttribute("role", "status");
  const tracks = radioGroup("tracks", "Track");
  /** Built the first time the menu is shown: a page that starts straight away has no use for them. */
  let cards: PlacedCard[] = [];
  const createCards = (): PlacedCard[] =>
    TRACKS.map((entry) => {
      const known = loaded?.id === entry.id ? loaded : null;
      const track = known?.track ?? buildTrack(entry.definition);
      const card = createTrackCard(document, entry, track);
      tracks.append(card.element);
      return { ...card, id: entry.id, track, pace: known && paceOf(known.line) };
    });
  let picked: TrackId = settings.track;

  const opponents = radioGroup("segments", "Opponents");
  const difficultyRadios = DIFFICULTIES.map((difficulty) => {
    const control = radio("difficulty", difficulty);
    opponents.append(block("label", "", control, block("span", "", DIFFICULTY_LABELS[difficulty])));
    return { difficulty, control };
  });
  const opponentsRow = block("div", "option", block("span", "", "Opponents"), opponents);
  const qualifying = Object.assign(document.createElement("input"), { type: "checkbox" });
  const qualifyingRow = block("label", "option", block("span", "", "Qualifying"), qualifying);

  const start = Object.assign(document.createElement("button"), { type: "submit", textContent: "Start" });
  const showCredits = Object.assign(block("button", "about", "Credits"), { type: "button" });
  showCredits.addEventListener("click", () => credits.show());
  const showLeaderboard = Object.assign(block("button", "about", "Leaderboard"), { type: "button", hidden: !leaderboard });
  showLeaderboard.addEventListener("click", () => leaderboard?.(picked));
  const music = Object.assign(block("button", "about"), { type: "button" });
  const nameMusic = (): void => {
    music.textContent = settings.music > 0 ? "Music: on" : "Music: off";
  };
  music.addEventListener("click", () => {
    settings.music = settings.music > 0 ? 0 : DEFAULT_SETTINGS.music;
    nameMusic();
    events.musicSwitched();
  });
  // Escape, where there is none. Only for touch: a gamepad and a keyboard have their own.
  const leave = Object.assign(block("button", "close for-touch", "×"), { type: "button" });
  leave.setAttribute("aria-label", "Back");
  leave.addEventListener("click", () => dialog.close());
  const more = block("div", "more", music, showLeaderboard, showCredits);
  const hints = block(
    "p",
    "hints",
    block("span", "for-keys", "↑ ↓ move · ← → choose · Enter start · Esc back"),
    block("span", "for-pad", "Stick: move and choose · A start · B back"),
  );
  const form = block(
    "form",
    "",
    block("header", "", title, modes),
    block("div", "stage", hero, tracks),
    block("footer", "", block("div", "options", opponentsRow, qualifyingRow), block("div", "aside", hints, more), start),
    leave,
  );
  dialog.append(form);
  document.body.append(dialog);

  /** Shows what there is to decide for the selected mode, and nothing that would have no effect on it. */
  const refresh = (): void => {
    const choice = chosen();
    for (const { id, element, radio: control } of cards) {
      control.checked = id === picked;
      if (id === picked) element.scrollIntoView({ block: "nearest", inline: "center" });
    }
    const { name, about, laps, car: carId } = trackEntry(picked);
    const car = CARS[carId];
    trackName.textContent = name;
    aboutTrack.textContent = choice === "timeAttack" ? about : `${about} · ${laps} laps`;
    aboutCar.textContent = `${car.name}: ${car.about}`;
    opponentsRow.hidden = choice !== "race";
    qualifyingRow.hidden = choice !== "race";
  };
  form.addEventListener("change", () => {
    picked = cards.find(({ radio: control }) => control.checked)?.id ?? picked;
    refresh();
  });
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const choice = chosen();
    dialog.close();
    if (choice === "online") {
      online?.(picked);
      return;
    }
    settings.mode = choice;
    settings.track = picked;
    settings.difficulty = difficultyRadios.find(({ control }) => control.checked)?.difficulty ?? settings.difficulty;
    settings.qualifying = qualifying.checked;
    events.chosen();
  });
  dialog.addEventListener("close", () => events.closed());

  const rows = createMenuRows(document, [modes, tracks, opponentsRow, qualifyingRow, start, more]);
  const obey = (command: MenuCommand): void => {
    if (command === "confirm" && more.contains(document.activeElement)) rows.press();
    else if (command === "confirm") form.requestSubmit();
    else if (command === "back") dialog.close();
    else if (command === "up" || command === "down") rows.move(command === "up" ? -1 : 1);
    else if (command === "left" || command === "right") rows.change(command === "left" ? -1 : 1);
  };
  dialog.addEventListener("keydown", (event) => {
    const command = ARROWS[event.key];
    if (!command || event.metaKey || event.ctrlKey || event.altKey) return;
    event.preventDefault();
    obey(command);
  });

  let updates = 0;
  return {
    get open() {
      return dialog.open;
    },
    obey,
    close: () => dialog.close(),
    show() {
      if (cards.length === 0) cards = createCards();
      picked = loaded?.id ?? settings.track;
      for (const card of cards) card.showBest(loadBestLap(card.id));
      for (const { difficulty, control } of difficultyRadios) control.checked = difficulty === settings.difficulty;
      qualifying.checked = settings.qualifying;
      for (const { choice, control } of modeRadios) control.checked = choice === settings.mode;
      nameMusic();
      updates = 0;
      dialog.showModal();
      refresh();
      modeRadios.find(({ control }) => control.checked)?.control.focus();
    },
    update(seconds) {
      updates += 1;
      // A racing line takes tens of milliseconds: one at a time, once the screen has been seen.
      const waiting = updates > 2 ? cards.find(({ pace }) => !pace) : undefined;
      if (waiting) waiting.pace = paceOf(buildRacingLine(waiting.track, CARS[trackEntry(waiting.id).car].racingLine));
      for (const card of cards) if (card.pace) card.update(card.pace, seconds);
    },
  };
}
