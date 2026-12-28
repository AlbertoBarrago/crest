import type { MenuCommand } from "../core/menuPad";
import { CREATOR, CREDITS, LICENCES_FILE, SOURCE, SOURCE_LICENCE } from "../credits";

export interface CreditsScreen {
  readonly open: boolean;
  /** Goes over whatever is on screen, which is there again once it closes. */
  show(): void;
  /** Does nothing when it is not open. */
  close(): void;
  /** From a gamepad: there is only to scroll and to leave. */
  obey(command: MenuCommand): void;
}

/** How far one press scrolls, pixels. */
const SCROLL_STEP = 90;

/** Who made the game, and everybody whose work is in it. */
export function createCreditsScreen(document: Document): CreditsScreen {
  const text = <K extends keyof HTMLElementTagNameMap>(tag: K, ...children: (Node | string)[]): HTMLElementTagNameMap[K] => {
    const element = document.createElement(tag);
    element.append(...children);
    return element;
  };
  // In a new tab: leaving the page would throw the race away.
  const link = ({ name, url }: { name: string; url: string }): HTMLAnchorElement =>
    Object.assign(document.createElement("a"), { href: url, target: "_blank", rel: "noopener noreferrer", textContent: name });

  const dialog = document.createElement("dialog");
  dialog.id = "credits";
  dialog.setAttribute("aria-labelledby", "credits-title");
  const title = Object.assign(text("h2", "Credits"), { id: "credits-title" });
  const creator = text("p", "Crest is designed and built by ", link(CREATOR), ".");
  creator.className = "creator";
  const source = text("p", link(SOURCE), " · ", link(SOURCE_LICENCE), " licence");
  const sections = CREDITS.map(({ title: heading, credits }) =>
    text(
      "section",
      text("h3", heading),
      text(
        "ul",
        ...credits.map((credit) =>
          text(
            "li",
            text("span", link(credit), ...(credit.by ? [" by ", link(credit.by)] : []), " · ", link(credit.licence)),
            text("small", credit.about),
          ),
        ),
      ),
    ),
  );
  const sound = text("section", text("h3", "Sound"), text("p", "No recordings: the engine and every other sound are made by the game as it runs."));
  const licences = text("p", link({ name: "Full licences of the software", url: `${import.meta.env.BASE_URL}${LICENCES_FILE}` }));
  const close = Object.assign(text("button", "Close"), { type: "button" });
  close.addEventListener("click", () => dialog.close());
  dialog.append(title, creator, source, ...sections, licences, sound, close);
  document.body.append(dialog);
  // The Enter that opened it, still held, would press the button that closes it.
  dialog.addEventListener("keydown", (event) => {
    if (event.repeat && event.key === "Enter") event.preventDefault();
  });

  return {
    get open() {
      return dialog.open;
    },
    show() {
      dialog.showModal();
      // The focus goes to the first link, or to the button at the end: either way, read from the top.
      close.focus({ preventScroll: true });
      dialog.scrollTop = 0;
    },
    close: () => dialog.close(),
    obey(command) {
      if (command === "confirm" || command === "back") dialog.close();
      else if (command === "up" || command === "down") dialog.scrollBy({ top: command === "up" ? -SCROLL_STEP : SCROLL_STEP });
    },
  };
}
