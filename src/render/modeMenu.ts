import { DIFFICULTIES, type Difficulty, type GameMode, type Settings } from "../settings/settings";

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
  /** The player wants to race with friends. The menu has already closed. Null where that cannot be done. */
  online: (() => void) | null;
}

const MODES: { mode: GameMode; name: string; about: string }[] = [
  { mode: "timeAttack", name: "Time attack", about: "Alone against the clock and the ghost of your best lap" },
  { mode: "race", name: "Race", about: "Five opponents, three laps, from the back of the grid" },
];
const DIFFICULTY_LABELS: Record<Difficulty, string> = { easy: "Easy", normal: "Normal", hard: "Hard" };

/** Where the player chooses what to play. Closing it with Escape goes on with what there was. */
export function createModeMenu(document: Document, settings: Settings, events: ModeMenuEvents): ModeMenu {
  const dialog = document.createElement("dialog");
  dialog.id = "mode";
  dialog.setAttribute("aria-labelledby", "mode-title");
  const title = Object.assign(document.createElement("h1"), { id: "mode-title", textContent: "Crest" });

  const choices = document.createElement("div");
  choices.className = "choices";
  const buttons = MODES.map(({ mode, name, about }) => {
    const button = Object.assign(document.createElement("button"), { type: "button" });
    button.append(
      Object.assign(document.createElement("strong"), { textContent: name }),
      Object.assign(document.createElement("small"), { textContent: about }),
    );
    button.addEventListener("click", () => {
      settings.mode = mode;
      settings.difficulty = DIFFICULTIES.find((option) => option === difficulty.value) ?? settings.difficulty;
      dialog.close();
      events.chosen();
    });
    choices.append(button);
    return { mode, button };
  });

  const { online } = events;
  if (online) {
    const friends = Object.assign(document.createElement("button"), { type: "button" });
    friends.append(
      Object.assign(document.createElement("strong"), { textContent: "Race with friends" }),
      Object.assign(document.createElement("small"), { textContent: "Up to six players, each on their own computer" }),
    );
    friends.addEventListener("click", () => {
      dialog.close();
      online();
    });
    choices.append(friends);
  }

  const difficulty = document.createElement("select");
  for (const option of DIFFICULTIES) difficulty.add(new Option(DIFFICULTY_LABELS[option], option));
  const label = document.createElement("label");
  label.append("Opponents ", difficulty);

  dialog.append(title, choices, label);
  dialog.addEventListener("close", () => events.closed());
  document.body.append(dialog);

  return {
    get open() {
      return dialog.open;
    },
    close: () => dialog.close(),
    show() {
      difficulty.value = settings.difficulty;
      dialog.showModal();
      buttons.find(({ mode }) => mode === settings.mode)?.button.focus();
    },
  };
}
