import type { PadScreen } from "../core/menuPad";
import { formatLapTime } from "../race/lapTimer";
import type { RaceSession, RacingCar } from "../race/raceSession";
import { createStandingsPanel, type StandingsRow } from "./standingsPanel";

export interface RaceHud {
  /** What is shown at the end, with its buttons. */
  readonly panel: PadScreen;
  /** Shows the state of a race. `null` hides everything. */
  update(session: RaceSession<RacingCar> | null): void;
}

export interface RaceHudEvents {
  again(): void;
  replay(): void;
  changeMode(): void;
}

/** Time behind the winner, or their race time for the winner. A car still racing has neither yet. */
function resultText(finished: number | null, winner: number | null, unfinished: string): string {
  if (finished === null || winner === null) return unfinished;
  return finished === winner ? formatLapTime(finished) : `+${(finished - winner).toFixed(3)}`;
}

function unfinishedText(session: RaceSession<RacingCar>, index: number): string {
  if (session.hasLeft(index)) return "left";
  return session.closed ? "did not finish" : "still racing";
}

/** Position and lap, and the standings once the player has finished. */
export function createRaceHud(document: Document, events: RaceHudEvents): RaceHud {
  const element = (tag: string, id: string): HTMLElement => Object.assign(document.createElement(tag), { id });

  const place = element("div", "race-place");
  const lap = element("div", "race-lap");
  const standing = element("div", "race");
  standing.append(place, lap);

  const results = createStandingsPanel(document, "race-results", [
    { text: "Race again", act: () => events.again() },
    { text: "Watch replay", act: () => events.replay() },
    { text: "Change mode", act: () => events.changeMode() },
  ]);

  standing.hidden = true;
  document.body.append(standing);

  const setText = (target: HTMLElement, text: string): void => {
    if (target.textContent !== text) target.textContent = text;
  };
  const rows = (session: RaceSession<RacingCar>): StandingsRow[] => {
    const { race, racers, player } = session;
    const winner = race.cars[race.order[0] ?? 0]?.finished ?? null;
    return race.order.map((index) => ({
      name: racers[index]?.name ?? "",
      color: racers[index]?.color ?? 0,
      result: resultText(race.cars[index]?.finished ?? null, winner, unfinishedText(session, index)),
      isPlayer: index === player,
    }));
  };

  return {
    panel: results,
    update(session) {
      const car = session?.race.cars[session.player];
      const done = car !== undefined && car.finished !== null;
      standing.hidden = !car || done;
      if (!done) results.hide();
      if (!session || !car) return;

      const { race, player } = session;
      const position = race.order.indexOf(player) + 1;
      setText(place, `${position}/${race.cars.length}`);
      setText(lap, `LAP ${Math.min(car.times.laps + 1, race.laps)}/${race.laps}`);
      if (!done) return;
      results.show(position === 1 ? "You won!" : `You finished ${position} of ${race.cars.length}`, rows(session));
    },
  };
}
