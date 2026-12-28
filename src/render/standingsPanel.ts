import type { PadScreen } from "../core/menuPad";
import { cssColor } from "./cssColor";
import { createMenuRows } from "./menuRows";

/** The buttons of a gamepad are still those of the car when the flag falls: it takes a moment to let go, milliseconds. */
const LET_GO_MS = 1000;

export interface StandingsRow {
  readonly name: string;
  /** Paint, as 0xrrggbb. */
  readonly color: number;
  readonly result: string;
  readonly isPlayer: boolean;
}

export interface StandingsPanel extends PadScreen {
  /** Shows the cars, the first one first. The first button takes the focus when the panel appears. */
  show(title: string, rows: readonly StandingsRow[]): void;
  hide(): void;
}

export interface StandingsAction {
  text: string;
  act(): void;
}

/** A list of cars in order with what each one did, and buttons for what comes next. */
export function createStandingsPanel(document: Document, id: string, actions: readonly StandingsAction[]): StandingsPanel {
  const panel = Object.assign(document.createElement("section"), { id, className: "standings", hidden: true });
  const heading = Object.assign(document.createElement("h2"), { id: `${id}-title` });
  panel.setAttribute("aria-labelledby", heading.id);
  const list = document.createElement("ol");
  const buttons = actions.map(({ text, act }) => {
    const button = Object.assign(document.createElement("button"), { type: "button", textContent: text });
    button.addEventListener("click", () => act());
    return button;
  });
  const bar = Object.assign(document.createElement("div"), { className: "actions" });
  bar.append(...buttons);
  panel.append(heading, list, bar);
  document.body.append(panel);

  const rows = createMenuRows(document, [bar]);
  let shownAt = 0;
  /** What the list shows, to rebuild it only when it changes. */
  let listed = "";
  const fillList = (rows: readonly StandingsRow[]): void => {
    const key = JSON.stringify(rows);
    if (key === listed) return;
    listed = key;
    list.replaceChildren(
      ...rows.map(({ name, color, result, isPlayer }) => {
        const row = document.createElement("li");
        row.classList.toggle("player", isPlayer);
        const swatch = document.createElement("i");
        swatch.style.background = cssColor(color);
        row.append(
          swatch,
          Object.assign(document.createElement("span"), { textContent: name }),
          Object.assign(document.createElement("span"), { textContent: result }),
        );
        return row;
      }),
    );
  };

  return {
    get open() {
      return !panel.hidden;
    },
    show(title, rows) {
      if (heading.textContent !== title) heading.textContent = title;
      fillList(rows);
      if (!panel.hidden) return;
      panel.hidden = false;
      shownAt = performance.now();
      buttons[0]?.focus();
    },
    hide() {
      panel.hidden = true;
    },
    obey(command) {
      if (performance.now() - shownAt < LET_GO_MS) return;
      if (command === "confirm") rows.press();
      else if (command === "left" || command === "right") rows.change(command === "left" ? -1 : 1);
    },
  };
}
