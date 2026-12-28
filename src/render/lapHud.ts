import { formatLapTime, type LapTimes } from "../race/lapTimer";

export interface LapHud {
  /** Shows the lap clock, and a line about the lap to beat if there is one. `null` hides it, for levels without a track. */
  update(times: Readonly<LapTimes> | null, rival: string | null): void;
}

/** How long a finished lap replaces the running clock, seconds of lap time. */
const SHOW_LAST_SECONDS = 3;
const NO_TIME = "-:--.---";

function requireElement(root: ParentNode, selector: string): HTMLElement {
  const element = root.querySelector<HTMLElement>(selector);
  if (!element) throw new Error(`Missing HUD element "${selector}" in index.html`);
  return element;
}

/** Binds the lap clock markup in index.html. */
export function createLapHud(root: ParentNode): LapHud {
  const panel = requireElement(root, "#laps");
  const current = requireElement(root, "#lap-current");
  const last = requireElement(root, "#lap-last");
  const best = requireElement(root, "#lap-best");

  const rivalRow = requireElement(root, "#lap-rival");

  const setText = (element: HTMLElement, text: string): void => {
    if (element.textContent !== text) element.textContent = text;
  };

  let seenLaps = 0;
  let showingLast = false;

  return {
    update(times, rival) {
      panel.hidden = times === null;
      if (!times) return;
      rivalRow.hidden = !rival;
      if (rival) setText(rivalRow, rival);

      // Just after the line the clock freezes on the lap that was just set, as on a timing screen.
      if (times.laps !== seenLaps) {
        seenLaps = times.laps;
        showingLast = true;
      }
      if (!times.running || times.current >= SHOW_LAST_SECONDS) showingLast = false;
      const justFinished = showingLast && times.last !== null;
      setText(current, formatLapTime(justFinished && times.last !== null ? times.last : times.current));
      current.classList.toggle("finished", justFinished);
      current.classList.toggle("best", justFinished && times.lastWasBest);
      setText(last, times.last === null ? NO_TIME : formatLapTime(times.last));
      setText(best, times.best === null ? NO_TIME : formatLapTime(times.best));
    },
  };
}
