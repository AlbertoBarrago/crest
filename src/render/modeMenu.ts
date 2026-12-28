import { DIFFICULTIES, type Difficulty, type GameMode, type Settings } from "../settings/settings";
import { DEFAULT_TRACK, TRACKS, trackEntry, type TrackId } from "../track/catalogue";

export interface ModeMenu {
  /** True while the menu is on screen: the game is paused under it. */
  readonly open: boolean;
  show(): void;
  /** Does nothing when it is not open. */
  close(): void;
}

export interface ModeMenuEvents {
  /** The player picked what to play. `settings` has already been updated. */
  chosen(): void;
  /** The menu went away, with or without a choice. */
  closed(): void;
  /** The player wants to race with others online. The menu has already closed. Null where that cannot be done. */
  online: (() => void) | null;
}

/** What the menu offers: the modes of the settings, and the way into a room. */
type Choice = GameMode | "online";

const CHOICES: { choice: Choice; name: string; about: string }[] = [
  { choice: "timeAttack", name: "Time attack", about: "Alone against the clock and the ghost of your best lap" },
  { choice: "race", name: "Race", about: "Five opponents, three laps, with or without qualifying" },
  { choice: "online", name: "Multiplayer", about: "Up to six players, each on their own computer" },
];
const DIFFICULTY_LABELS: Record<Difficulty, string> = { easy: "Easy", normal: "Normal", hard: "Hard" };

/**
 * Where the player chooses what to play, and on which track: only the options of the selected mode
 * are shown. Closing it with Escape goes on with what there was. `loaded` is the track of this
 * page, or null on a level that is not a track.
 */
export function createModeMenu(document: Document, settings: Settings, loaded: TrackId | null, events: ModeMenuEvents): ModeMenu {
  const { online } = events;
  const dialog = document.createElement("dialog");
  dialog.id = "mode";
  dialog.setAttribute("aria-labelledby", "mode-title");
  const title = Object.assign(document.createElement("h1"), { id: "mode-title", textContent: "Crest" });

  const choices = document.createElement("div");
  choices.className = "choices";
  choices.setAttribute("role", "radiogroup");
  choices.setAttribute("aria-labelledby", "mode-title");
  const radios = CHOICES.filter(({ choice }) => choice !== "online" || online).map(({ choice, name, about }) => {
    const radio = Object.assign(document.createElement("input"), { type: "radio", name: "mode", value: choice });
    const card = document.createElement("label");
    card.append(
      radio,
      Object.assign(document.createElement("strong"), { textContent: name }),
      Object.assign(document.createElement("small"), { textContent: about }),
    );
    choices.append(card);
    return { choice, radio };
  });
  const chosen = (): Choice => radios.find(({ radio }) => radio.checked)?.choice ?? settings.mode;

  const difficulty = document.createElement("select");
  for (const option of DIFFICULTIES) difficulty.add(new Option(DIFFICULTY_LABELS[option], option));
  const difficultyLabel = document.createElement("label");
  difficultyLabel.append("Opponents ", difficulty);
  const qualifying = Object.assign(document.createElement("input"), { type: "checkbox" });
  const qualifyingLabel = document.createElement("label");
  qualifyingLabel.append("Qualifying ", qualifying);

  const track = document.createElement("select");
  for (const { id, name } of TRACKS) track.add(new Option(name, id));
  const trackLabel = document.createElement("label");
  trackLabel.append("Track ", track);
  const aboutTrack = document.createElement("small");
  aboutTrack.setAttribute("role", "status");
  const chosenTrack = (): (typeof TRACKS)[number] => TRACKS.find(({ id }) => id === track.value) ?? trackEntry(settings.track);
  /** Shows what there is to decide for the selected mode, and nothing that would have no effect on it. */
  const refresh = (): void => {
    const choice = chosen();
    trackLabel.hidden = choice === "online";
    difficultyLabel.hidden = choice !== "race";
    qualifyingLabel.hidden = choice !== "race";
    aboutTrack.textContent = choice === "online" ? `Always on ${trackEntry(DEFAULT_TRACK).name}` : chosenTrack().about;
  };

  const options = document.createElement("div");
  options.className = "options";
  options.append(trackLabel, difficultyLabel, qualifyingLabel);
  const start = Object.assign(document.createElement("button"), { type: "submit", textContent: "Start" });
  const form = document.createElement("form");
  form.append(choices, options, aboutTrack, start);
  form.addEventListener("change", refresh);
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const choice = chosen();
    dialog.close();
    if (choice === "online") {
      online?.();
      return;
    }
    settings.mode = choice;
    settings.track = chosenTrack().id;
    settings.difficulty = DIFFICULTIES.find((option) => option === difficulty.value) ?? settings.difficulty;
    settings.qualifying = qualifying.checked;
    events.chosen();
  });
  dialog.append(title, form);
  dialog.addEventListener("close", () => events.closed());
  document.body.append(dialog);

  return {
    get open() {
      return dialog.open;
    },
    close: () => dialog.close(),
    show() {
      difficulty.value = settings.difficulty;
      qualifying.checked = settings.qualifying;
      track.value = loaded ?? settings.track;
      for (const { choice, radio } of radios) radio.checked = choice === settings.mode;
      refresh();
      dialog.showModal();
      radios.find(({ radio }) => radio.checked)?.radio.focus();
    },
  };
}
