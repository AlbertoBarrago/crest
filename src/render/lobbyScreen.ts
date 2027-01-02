import type { PadScreen } from "../core/menuPad";
import { MAX_NAME_LENGTH, ROOM_CODE, cleanName, createRoomCode, type Player } from "../net/messages";
import { MIN_PLAYERS } from "../net/room";
import { createRoomClient, type CloseReason, type RoomClient } from "../net/roomClient";
import { roomColor } from "../race/onlineSession";
import { saveRoomReturn, takeRoomReturn } from "../settings/roomReturn";
import { TRACK_IDS, trackEntry, type TrackId } from "../track/catalogue";
import { loadPlayerName, savePlayerName } from "../settings/playerName";
import { cssColor } from "./cssColor";
import { createMenuRows } from "./menuRows";

export interface LobbyScreen extends PadScreen {
  /** The room this player is in, or null. */
  readonly room: RoomClient | null;
  /** Shows the room, or the way into one. */
  show(): void;
  /** Leaves the room, if in one, and closes. */
  leave(): void;
  /** Keeps the connection going. Call at every frame. */
  update(): void;
}

export interface LobbyEvents {
  /** A race starts, for these players, at this moment of the room's clock. The lobby has closed. */
  started(room: RoomClient, players: readonly Player[], at: number): void;
  /** The room is gone, by the player's choice or not. The lobby says why if it was not. */
  left(reason: CloseReason): void;
  /** The lobby was closed without being in a room. */
  dismissed(): void;
}

const ROOM_PARAMETER = "room";
const LEVEL_PARAMETER = "level";
const REASONS: Record<CloseReason, string> = {
  version: "The game has been updated: reload the page.",
  full: "This room is full.",
  racing: "They are racing right now. Try again when they are back.",
  elsewhere: "The room is on another track: opening it…",
  lost: "The connection to the room was lost.",
  left: "",
};

/** The room in the page's address, for someone who opened a friend's link. */
export function invitedRoom(): string | null {
  const code = new URLSearchParams(window.location.search).get(ROOM_PARAMETER);
  return code !== null && ROOM_CODE.test(code) ? code : null;
}

const roomLink = (code: string, track: TrackId): string => {
  const url = new URL(window.location.pathname, window.location.origin);
  url.searchParams.set(LEVEL_PARAMETER, track);
  url.searchParams.set(ROOM_PARAMETER, code);
  return url.href;
};

/**
 * Where friends meet before a race: a name, a link to share, who is in and who is ready. A room
 * opened here is on `track`, the one of this page.
 */
export function createLobbyScreen(document: Document, roomsUrl: string, track: TrackId, events: LobbyEvents): LobbyScreen {
  const make = <K extends keyof HTMLElementTagNameMap>(tag: K, properties: Partial<HTMLElementTagNameMap[K]> = {}): HTMLElementTagNameMap[K] =>
    Object.assign(document.createElement(tag), properties);
  const button = (text: string, act: () => void): HTMLButtonElement => {
    const made = make("button", { type: "button", textContent: text });
    made.addEventListener("click", act);
    return made;
  };

  const dialog = make("dialog", { id: "lobby" });
  dialog.setAttribute("aria-labelledby", "lobby-title");
  const { name: trackName, laps } = trackEntry(track);
  const title = make("h2", { id: "lobby-title", textContent: `Multiplayer on ${trackName}, ${laps} laps` });
  const status = make("p");
  status.setAttribute("role", "status");

  const name = make("input", { type: "text", maxLength: MAX_NAME_LENGTH, value: loadPlayerName(), placeholder: "Player" });
  name.setAttribute("autocomplete", "nickname");
  const nameLabel = make("label");
  nameLabel.append("Your name ", name);
  const enter = make("button", { type: "submit" });
  const door = make("form");
  const doorActions = make("div", { className: "actions" });
  const elsewhere = button("Open a new room", () => {
    code = null;
    invited = false;
    trouble = "";
    setAddress(false);
    refresh();
  });
  doorActions.append(enter, elsewhere, button("Back", () => dialog.close()));
  door.append(nameLabel, doorActions);

  const link = make("input", { type: "text", readOnly: true });
  link.setAttribute("aria-label", "Link to this room");
  link.addEventListener("focus", () => link.select());
  const copy = button("Copy link", () => {
    navigator.clipboard.writeText(link.value).then(
      () => (copy.textContent = "Copied"),
      (error: unknown) => {
        // Not allowed here: with the link selected the player can still copy it by hand.
        console.warn("Could not copy the link", error);
        link.focus();
      },
    );
  });
  const share = make("div", { className: "share" });
  share.append(link, copy);
  const nextTrack = make("select");
  for (const id of TRACK_IDS) nextTrack.add(new Option(trackEntry(id).name, id, false, id === track));
  const trackLabel = make("label", { className: "next-track" });
  trackLabel.append("Track ", nextTrack);
  // Not at every change of the choice: going there loads the page again, for everyone.
  const move = button("Go to this track", () => room?.changeTrack(nextTrack.value));
  nextTrack.addEventListener("change", () => refresh());
  const list = make("ul");
  const ready = button("I'm ready", () => {
    const me = room?.players.find(({ car }) => car === room?.car);
    if (me) room?.setReady(!me.ready);
  });
  const inside = make("div");
  const insideActions = make("div", { className: "actions" });
  insideActions.append(ready, button("Leave", () => room?.leave()));
  inside.append(share, trackLabel, move, list, insideActions);

  dialog.append(title, status, door, inside);
  document.body.append(dialog);

  let room: RoomClient | null = null;
  let code = invitedRoom();
  let invited = code !== null;
  let trouble = "";

  const setAddress = (inRoom: boolean): void => {
    const url = new URL(window.location.href);
    if (inRoom && code) {
      url.searchParams.set(LEVEL_PARAMETER, track);
      url.searchParams.set(ROOM_PARAMETER, code);
    } else url.searchParams.delete(ROOM_PARAMETER);
    window.history.replaceState(null, "", url);
  };

  const statusText = (): string => {
    if (!room) return trouble || (invited ? "You have been invited to a race." : "Open a room and send the link to your friends.");
    if (room.phase === "connecting") return "Connecting…";
    if (room.racing) return "The others are still racing.";
    if (room.players.length < MIN_PLAYERS) return "Send the link to your friends. You need at least two.";
    if (room.players.every(({ ready: isReady }) => isReady)) return "Waiting for whoever is still loading the track.";
    return "The race starts when everyone is ready.";
  };

  const refresh = (): void => {
    status.textContent = statusText();
    door.hidden = room !== null;
    inside.hidden = room?.phase !== "lobby";
    elsewhere.hidden = !invited;
    enter.textContent = invited ? "Join the race" : "Open a room";
    if (!room) return;
    const { players, car: mine, racing, isHost } = room;
    trackLabel.hidden = !isHost;
    move.hidden = !isHost || nextTrack.value === track;
    nextTrack.disabled = racing;
    move.disabled = racing;
    list.replaceChildren(
      ...players.map((player) => {
        const swatch = make("i");
        swatch.style.background = cssColor(roomColor(player.car));
        const row = make("li");
        row.append(
          swatch,
          make("span", { textContent: player.car === mine ? `${player.name} (you)` : player.name }),
          make("span", { textContent: player.ready ? "Ready" : "Not ready" }),
        );
        row.classList.toggle("ready", player.ready);
        return row;
      }),
    );
    const meReady = players.some(({ car, ready: isReady }) => car === mine && isReady);
    ready.textContent = meReady ? "Not ready yet" : "I'm ready";
    ready.disabled = racing;
  };

  const open = (): void => {
    if (!dialog.open) dialog.showModal();
    refresh();
  };

  const connect = (carBefore: number | null = null): void => {
    code ??= createRoomCode((bytes) => crypto.getRandomValues(bytes));
    link.value = roomLink(code, track);
    copy.textContent = "Copy link";
    trouble = "";
    const socket = new WebSocket(`${roomsUrl}/room/${code}`);
    socket.binaryType = "arraybuffer";
    const client = createRoomClient(
      {
        // While it opens or closes there is nobody to hear: the client is told how it ends.
        send: (message) => socket.readyState === WebSocket.OPEN && socket.send(message),
        close: () => socket.close(),
      },
      cleanName(name.value) ?? "Player",
      track,
      () => performance.now() / 1000,
      {
        changed() {
          if (client.phase === "closed") {
            const reason = client.closeReason ?? "lost";
            room = null;
            trouble = REASONS[reason];
            // A room that could not be entered can be tried again. One that was left is behind.
            invited = reason !== "left";
            if (!invited) code = null;
            setAddress(invited);
            events.left(reason);
            if (reason === "left") dialog.close();
            else open();
          } else if (dialog.open) refresh();
        },
        started(players, at) {
          dialog.close();
          events.started(client, players, at);
        },
        elsewhere(id) {
          const other = TRACK_IDS.find((known) => known === id);
          if (other && code) {
            saveRoomReturn({ code, car: client.car ?? carBefore });
            window.location.assign(roomLink(code, other));
          }
          else {
            // A track of a newer game.
            trouble = REASONS.version;
            refresh();
          }
        },
      },
      carBefore,
    );
    socket.addEventListener("open", () => client.opened());
    socket.addEventListener("message", ({ data }) => client.received(data));
    socket.addEventListener("close", () => client.lost());
    room = client;
    setAddress(true);
    refresh();
  };

  door.addEventListener("submit", (event) => {
    event.preventDefault();
    name.value = cleanName(name.value) ?? "";
    savePlayerName(name.value);
    connect();
  });
  // From inside a room Escape leaves it, as the button does: only closing would keep the others waiting for nobody.
  dialog.addEventListener("cancel", (event) => {
    if (!room) return;
    event.preventDefault();
    room.leave();
  });
  const rows = createMenuRows(document, [nameLabel, doorActions, share, trackLabel, move, insideActions]);
  dialog.addEventListener("close", () => {
    if (!room) events.dismissed();
  });

  return {
    get open() {
      return dialog.open;
    },
    get room() {
      return room;
    },
    show() {
      open();
      // Sent here by the room: the player had already chosen to be in.
      const back = room || !code ? null : takeRoomReturn(code);
      if (back) connect(back.car);
    },
    obey(command) {
      if (command === "back") {
        if (room) room.leave();
        else dialog.close();
      } else if (room?.phase === "lobby" && !ready.disabled && !inside.contains(document.activeElement)) {
        // Just come in: what a player is here to say is that they are ready.
        ready.focus();
      } else if (command === "confirm") rows.press();
      else if (command === "up" || command === "down") rows.move(command === "up" ? -1 : 1);
      else if (command === "left" || command === "right") rows.change(command === "left" ? -1 : 1);
    },
    leave() {
      room?.leave();
    },
    update: () => room?.update(),
  };
}
