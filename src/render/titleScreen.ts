import type { PadScreen } from "../core/menuPad";

interface TitleEvents {
  /** From inside the gesture: the moment to ask the browser for sound. */
  touched(): void;
  /** The gesture is over, so that the key which closes this does not press something underneath. */
  enter(): void;
}

export interface TitleScreen extends PadScreen {
  /** Ask for a key once the game has loaded. */
  askFirst(events: TitleEvents): void;
  /** There is a picture to show: goes away, or first asks for a key if it has to. */
  loaded(): void;
  fail(message: string): void;
}

/** Keys that say nothing alone, and those that belong to the browser: reload, full screen, its tools. */
const NOT_ANY_KEY = /^(?:Shift|Control|Alt|AltGraph|Meta|CapsLock|F\d+)$/;

/**
 * What is on the page while the game loads (`#loading` in index.html). Before the start menu it also
 * asks for a key: browsers keep a page silent until then, and the music would come in at random.
 */
export function createTitleScreen(document: Document): TitleScreen {
  const element = document.querySelector<HTMLElement>("#loading");
  const text = element?.querySelector("span");
  if (!element || !text) throw new Error('Missing element "#loading" in index.html');
  let events: TitleEvents | null = null;
  let waiting = false;
  /** The key that will close this when it is let go. One pressed before it was asked for does not count. */
  let pressed: string | null = null;

  const listening = new AbortController();
  const options = { capture: true, signal: listening.signal };
  const leave = (): void => {
    waiting = false;
    listening.abort();
    element.remove();
  };
  const enter = (): void => {
    if (!waiting) return;
    // Again: on a touch screen the browser only counts the finger once it is lifted.
    events?.touched();
    leave();
    events?.enter();
  };
  // From the start: a key pressed while the game loads must not reach what is getting ready underneath.
  window.addEventListener(
    "keydown",
    (event) => {
      if (event.metaKey || event.ctrlKey || event.altKey || NOT_ANY_KEY.test(event.key)) return;
      event.preventDefault();
      event.stopPropagation();
      if (event.repeat || !waiting) return;
      pressed = event.code;
      events?.touched();
    },
    options,
  );
  window.addEventListener("keyup", (event) => event.code === pressed && enter(), options);
  window.addEventListener("pointerdown", () => waiting && events?.touched(), options);
  window.addEventListener("click", enter, options);
  return {
    get open() {
      return events !== null && element.isConnected;
    },
    askFirst(next) {
      events = next;
    },
    loaded() {
      if (!events) {
        leave();
        return;
      }
      waiting = true;
      element.classList.add("ready");
      // Nothing has been touched yet: what the device is has to tell.
      text.textContent = window.matchMedia("(hover: none) and (pointer: coarse)").matches ? "Tap to start" : "Press any key";
    },
    fail(message) {
      listening.abort();
      element.classList.add("failed");
      text.textContent = `Crest could not start: ${message}`;
    },
    obey() {
      enter();
    },
  };
}
