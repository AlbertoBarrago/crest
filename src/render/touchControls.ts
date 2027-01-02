import { createTouchFingers, usesTouch, type Sign, type TouchState } from "../core/touch";

/** What there is on the screen to touch: everything, the button of the options alone, or nothing. */
export type TouchLayer = "driving" | "options" | "none";

export interface TouchControls {
  /** The player is using the touch screen: the last thing they used was that, not a key, a gamepad or a mouse. */
  readonly inUse: boolean;
  /** What the fingers ask of the car. */
  readonly state: TouchState;
  /** Call at every frame. What is taken away lets go of whatever it held. */
  show(layer: TouchLayer): void;
  /** The player is using a gamepad. */
  putAway(): void;
}

export interface TouchControlsEvents {
  reset(): void;
  options(): void;
}

/**
 * The controls drawn on the screen (`#touch` in index.html), for thumbs. While they are in use the
 * body has the class `by-touch`, which also lays out the instruments of the race around them.
 */
export function createTouchControls(document: Document, events: TouchControlsEvents): TouchControls {
  const find = (selector: string): HTMLElement => {
    const found = document.querySelector<HTMLElement>(selector);
    if (!found) throw new Error(`Missing element "${selector}" in index.html`);
    return found;
  };
  const layer = find("#touch");
  const zone = find("#touch .wheel");
  const board = find("#touch .pedals");
  const pedals = (["throttle", "brake", "boost", "drift"] as const).map((pedal) => ({ pedal, element: find(`#touch [data-pedal="${pedal}"]`) }));
  const buttons = [
    { element: find("#touch .reset"), act: () => events.reset() },
    { element: find("#touch .options"), act: () => events.options() },
  ];

  const fingers = createTouchFingers();
  let inUse = false;
  let shown: TouchLayer = "none";

  const paint = (): void => {
    const { state, wheel } = fingers;
    for (const { pedal, element } of pedals) element.classList.toggle("down", state.pedals.has(pedal));
    zone.classList.toggle("down", wheel !== null);
    if (!wheel) {
      // Back to where index.html draws it at rest.
      for (const property of ["--x", "--y", "--drag"]) zone.style.removeProperty(property);
      return;
    }
    zone.style.setProperty("--x", `${(wheel.origin - zone.getBoundingClientRect().left).toFixed(1)}px`);
    zone.style.setProperty("--drag", `${(wheel.x - wheel.origin).toFixed(1)}px`);
  };
  const letGo = (): void => {
    fingers.liftAll();
    paint();
  };
  const notice = (sign: Sign): void => {
    const next = usesTouch(inUse, sign);
    if (next === inUse) return;
    inUse = next;
    document.body.classList.toggle("by-touch", inUse);
    if (!inUse) letGo();
  };

  // A touch keeps reporting to the element it landed on, wherever it goes, and from there up to the layer.
  layer.addEventListener("pointerdown", ({ target, pointerId, pointerType, clientX, clientY }) => {
    if (pointerType === "mouse" || !(target instanceof Node)) return;
    if (zone.contains(target)) {
      fingers.steer(pointerId, clientX);
      zone.style.setProperty("--y", `${(clientY - zone.getBoundingClientRect().top).toFixed(1)}px`);
    } else if (board.contains(target)) {
      const areas = pedals.map(({ pedal, element }) => {
        const { left, top, right, bottom } = element.getBoundingClientRect();
        return { pedal, left, top, right, bottom };
      });
      fingers.press(pointerId, areas, clientX, clientY);
    } else buttons.find(({ element }) => element.contains(target))?.act();
    paint();
  });
  layer.addEventListener("pointermove", ({ pointerId, clientX, clientY }) => {
    fingers.move(pointerId, clientX, clientY);
    paint();
  });
  for (const type of ["pointerup", "pointercancel", "lostpointercapture"] as const) {
    layer.addEventListener(type, ({ pointerId }) => {
      fingers.lift(pointerId);
      paint();
    });
  }
  // No click after a touch, which would land on the menu that the touch has just opened. Nor zoom, nor a callout.
  layer.addEventListener("touchstart", (event) => event.preventDefault(), { passive: false });
  layer.addEventListener("contextmenu", (event) => event.preventDefault());
  // So a click is from something else, such as a screen reader.
  for (const { element, act } of buttons) element.addEventListener("click", act);

  window.addEventListener("blur", letGo);
  window.addEventListener("pagehide", letGo);
  document.addEventListener("visibilitychange", () => document.hidden && letGo());

  window.addEventListener("pointerdown", ({ pointerType }) => notice({ kind: "pointer", pointerType }), { capture: true });
  window.addEventListener(
    "keydown",
    ({ target }) => notice({ kind: "key", typing: target instanceof Element && target.matches('input[type="text"]') }),
    { capture: true },
  );

  return {
    get inUse() {
      return inUse;
    },
    get state() {
      return fingers.state;
    },
    show(next) {
      if (next === shown) return;
      shown = next;
      layer.dataset.shows = next;
      letGo();
    },
    putAway: () => notice({ kind: "pad" }),
  };
}
