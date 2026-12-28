import type { PadScreen } from "../core/menuPad";
import type { BoardLap } from "../net/lapBoard";
import { BoardRefusal, type LapBoards } from "../net/lapBoardClient";
import { MAX_NAME_LENGTH, cleanName } from "../net/messages";
import type { RecordedLap } from "../race/ghost";
import { formatLapTime } from "../race/lapTimer";
import { loadPlayerName, savePlayerName } from "../settings/playerName";
import { TRACKS, TRACK_IDS, trackEntry, type TrackId } from "../track/catalogue";
import { createMenuRows, type MenuRows } from "./menuRows";

export interface LeaderboardScreen extends PadScreen {
  /** Goes over whatever is on screen, on the board of a track. */
  show(track: TrackId): void;
  /** Does nothing when it is not open. */
  close(): void;
}

export interface LeaderboardEvents {
  /** The fastest lap driven on this page and its track, or null: only a lap that was recorded can be sent. */
  ownLap(): { track: TrackId; lap: RecordedLap } | null;
  /** The id of the lap the player is racing against, or null. */
  rival(): string | null;
  /** The player wants to race against a lap, or against none. The screen has already closed. */
  race(track: TrackId, id: string | null): void;
}

function troubleText(error: unknown): string {
  if (error instanceof BoardRefusal && error.status === 429) return "Too many attempts. Wait a minute and try again.";
  if (error instanceof BoardRefusal && error.status === 422) return "The leaderboard did not take this lap.";
  return "The leaderboard cannot be reached. Try again later.";
}

/** The best laps of every track, sent by the players. Picking one races against its ghost. */
export function createLeaderboardScreen(document: Document, boards: LapBoards, events: LeaderboardEvents): LeaderboardScreen {
  const make = <K extends keyof HTMLElementTagNameMap>(tag: K, properties: Partial<HTMLElementTagNameMap[K]> = {}): HTMLElementTagNameMap[K] =>
    Object.assign(document.createElement(tag), properties);
  const button = (text: string, act: () => void): HTMLButtonElement => {
    const made = make("button", { type: "button", textContent: text });
    made.addEventListener("click", act);
    return made;
  };

  const dialog = make("dialog", { id: "leaderboard" });
  dialog.setAttribute("aria-labelledby", "leaderboard-title");
  const title = make("h2", { id: "leaderboard-title", textContent: "Leaderboard" });
  const picker = make("select");
  for (const { id, name } of TRACKS) picker.add(new Option(name, id));
  const pickerLabel = make("label", { className: "track-choice" });
  pickerLabel.append("Track ", picker);
  const status = make("p");
  status.setAttribute("role", "status");
  const list = make("ol");

  const name = make("input", { type: "text", maxLength: MAX_NAME_LENGTH, placeholder: "Player" });
  name.setAttribute("autocomplete", "nickname");
  const send = make("button", { type: "submit" });
  const nameLabel = make("label");
  nameLabel.append("Your name ", name);
  const form = make("form");
  form.append(nameLabel, send, make("small", { textContent: "Your name, your time and the lap you drove will be public. You can remove them." }));

  const alone = button("Race without it", () => leave(null));
  const remove = button("Remove my lap", () => void removeLap());
  const close = button("Close", () => dialog.close());
  const actions = make("div", { className: "actions" });
  actions.append(alone, remove, close);
  dialog.append(title, pickerLabel, status, list, form, actions);
  document.body.append(dialog);

  let track: TrackId = TRACK_IDS[0] ?? "circuit";
  let laps: readonly BoardLap[] = [];
  let busy = false;
  /** Goes up with every request: an answer that comes after another request is of no use. */
  let asked = 0;
  /** What was sent last, not to offer it again. */
  let sent: RecordedLap | null = null;
  let rows: MenuRows;

  const leave = (id: string | null): void => {
    dialog.close();
    events.race(track, id);
  };
  const lapToSend = (): RecordedLap | null => {
    const own = events.ownLap();
    const best = laps.find(({ mine }) => mine)?.seconds ?? Infinity;
    return own?.track === track && own.lap !== sent && own.lap.lapSeconds < best ? own.lap : null;
  };
  const refresh = (): void => {
    const rival = events.rival();
    list.replaceChildren(
      ...laps.map(({ id, name: driver, seconds, mine }) => {
        const pick = button("", () => leave(id));
        pick.append(make("span", { textContent: driver }), make("span", { textContent: formatLapTime(seconds) }));
        pick.setAttribute("aria-label", `Race against ${driver}, ${formatLapTime(seconds)}`);
        pick.setAttribute("aria-current", String(id === rival));
        const row = make("li");
        row.classList.toggle("mine", mine);
        row.append(pick);
        return row;
      }),
    );
    const lap = lapToSend();
    form.hidden = lap === null;
    send.textContent = lap ? `Send your lap, ${formatLapTime(lap.lapSeconds)}` : "";
    send.disabled = busy;
    alone.hidden = rival === null;
    remove.hidden = !laps.some(({ mine }) => mine);
    remove.disabled = busy;
    rows = createMenuRows(document, [pickerLabel, ...(list.children as Iterable<Element> as Iterable<HTMLElement>), nameLabel, send, actions]);
    // What had the focus may be gone, with the old list or for having done its job.
    if (dialog.open && !dialog.querySelector(":focus:enabled:not([hidden] *, [hidden])")) close.focus({ preventScroll: true });
  };
  const removeLap = (): Promise<void> =>
    change("Removing your lap…", async () => {
      await boards.remove(track);
      // It may be sent again, under another name for example.
      sent = null;
      return "Your lap has been removed.";
    });
  const load = async (greeting?: string): Promise<void> => {
    const request = ++asked;
    if (!greeting) status.textContent = "Loading…";
    try {
      const board = await boards.list(track);
      if (request !== asked) return;
      laps = board;
      status.textContent = greeting ?? (laps.length === 0 ? "No laps yet: yours could be the first." : "Pick a lap to race against its ghost.");
    } catch (error: unknown) {
      if (request !== asked) return;
      console.warn("Could not read the leaderboard", error);
      laps = [];
      status.textContent = troubleText(error);
    }
    refresh();
  };
  /** `act` returns what to say once it is done. */
  const change = async (doing: string, act: () => Promise<string>): Promise<void> => {
    if (busy) return;
    busy = true;
    status.textContent = doing;
    refresh();
    try {
      const done = await act();
      busy = false;
      await load(done);
    } catch (error: unknown) {
      busy = false;
      console.warn("The leaderboard did not take the change", error);
      status.textContent = troubleText(error);
      refresh();
    }
  };

  picker.addEventListener("change", () => {
    track = TRACK_IDS.find((id) => id === picker.value) ?? track;
    laps = [];
    refresh();
    void load();
  });
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const lap = lapToSend();
    if (!lap) return;
    name.value = cleanName(name.value) ?? "";
    savePlayerName(name.value);
    void change("Sending your lap…", async () => {
      const kept = await boards.send(track, name.value || "Player", lap);
      sent = lap;
      return kept ? "Your lap has been sent." : "This lap is not among the best: it has not been kept.";
    });
  });
  // The Enter that opened it, still held, would press whatever has the focus.
  dialog.addEventListener("keydown", (event) => {
    if (event.repeat && event.key === "Enter") event.preventDefault();
  });

  return {
    get open() {
      return dialog.open;
    },
    close: () => dialog.close(),
    show(id) {
      track = id;
      picker.value = trackEntry(id).id;
      name.value = loadPlayerName();
      laps = [];
      refresh();
      dialog.showModal();
      close.focus({ preventScroll: true });
      dialog.scrollTop = 0;
      void load();
    },
    obey(command) {
      if (command === "back") dialog.close();
      else if (command === "confirm") rows.press();
      else if (command === "up" || command === "down") rows.move(command === "up" ? -1 : 1);
      else if (command === "left" || command === "right") rows.change(command === "left" ? -1 : 1);
    },
  };
}
