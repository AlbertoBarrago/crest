import { formatLapTime } from "../race/lapTimer";
import { START_LIGHTS } from "../race/race";
import type { RaceSession, RacingCar } from "../race/raceSession";

export interface RaceHud {
  /** Shows the state of a race. `null` hides everything. */
  update(session: RaceSession<RacingCar> | null): void;
}

export interface RaceHudEvents {
  again(): void;
  replay(): void;
  changeMode(): void;
}

/** How long "GO" stays up after the start, seconds. */
const GO_SECONDS = 1.2;

/** Time behind the winner, or their race time for the winner. A car still racing has neither yet. */
function resultText(finished: number | null, winner: number | null, unfinished: string): string {
  if (finished === null || winner === null) return unfinished;
  return finished === winner ? formatLapTime(finished) : `+${(finished - winner).toFixed(3)}`;
}

function unfinishedText(session: RaceSession<RacingCar>, index: number): string {
  if (session.hasLeft(index)) return "left";
  return session.closed ? "did not finish" : "still racing";
}

/** Starting lights, position and lap, and the standings once the player has finished. */
export function createRaceHud(document: Document, events: RaceHudEvents): RaceHud {
  const element = (tag: string, id: string): HTMLElement => Object.assign(document.createElement(tag), { id });

  const place = element("div", "race-place");
  const lap = element("div", "race-lap");
  const standing = element("div", "race");
  standing.append(place, lap);

  const lights = element("div", "race-lights");
  const lamps = Array.from({ length: START_LIGHTS }, () => document.createElement("span"));
  const go = Object.assign(document.createElement("strong"), { textContent: "GO!" });
  lights.setAttribute("role", "status");
  lights.append(...lamps, go);

  const results = element("section", "race-results");
  results.setAttribute("aria-labelledby", "race-results-title");
  const title = element("h2", "race-results-title");
  const list = document.createElement("ol");
  const again = Object.assign(document.createElement("button"), { type: "button", textContent: "Race again" });
  const replay = Object.assign(document.createElement("button"), { type: "button", textContent: "Watch replay" });
  const change = Object.assign(document.createElement("button"), { type: "button", textContent: "Change mode" });
  again.addEventListener("click", () => events.again());
  replay.addEventListener("click", () => events.replay());
  change.addEventListener("click", () => events.changeMode());
  const actions = document.createElement("div");
  actions.className = "actions";
  actions.append(again, replay, change);
  results.append(title, list, actions);

  for (const part of [standing, lights, results]) part.hidden = true;
  document.body.append(standing, lights, results);

  const setText = (target: HTMLElement, text: string): void => {
    if (target.textContent !== text) target.textContent = text;
  };
  /** What the list shows, to rebuild it only when it changes. */
  let listed = "";
  const fillList = (session: RaceSession<RacingCar>): void => {
    const { race, racers, player } = session;
    const winner = race.cars[race.order[0] ?? 0]?.finished ?? null;
    const rows = race.order.map((index) => ({ index, time: resultText(race.cars[index]?.finished ?? null, winner, unfinishedText(session, index)) }));
    const key = JSON.stringify(rows);
    if (key === listed) return;
    listed = key;
    list.replaceChildren(
      ...rows.map(({ index, time }) => {
        const racer = racers[index];
        const row = document.createElement("li");
        row.classList.toggle("player", index === player);
        const swatch = document.createElement("i");
        swatch.style.background = `#${(racer?.color ?? 0).toString(16).padStart(6, "0")}`;
        const name = Object.assign(document.createElement("span"), { textContent: racer?.name ?? "" });
        const result = Object.assign(document.createElement("span"), { textContent: time });
        row.append(swatch, name, result);
        return row;
      }),
    );
  };

  return {
    update(session) {
      const car = session?.race.cars[session.player];
      const done = car !== undefined && car.finished !== null;
      standing.hidden = !car || done;
      lights.hidden = !session || (session.race.started && session.race.seconds > GO_SECONDS);
      const wasDone = !results.hidden;
      results.hidden = !done;
      if (!session || !car) return;

      const { race, player } = session;
      const position = race.order.indexOf(player) + 1;
      setText(place, `${position}/${race.cars.length}`);
      setText(lap, `LAP ${Math.min(car.times.laps + 1, race.laps)}/${race.laps}`);
      lamps.forEach((lamp, index) => {
        lamp.classList.toggle("lit", index < race.lights);
        lamp.hidden = race.started;
      });
      go.hidden = !race.started;
      if (!done) return;
      setText(title, position === 1 ? "You won!" : `You finished ${position} of ${race.cars.length}`);
      fillList(session);
      if (!wasDone) again.focus();
    },
  };
}
