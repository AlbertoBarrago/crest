import type { PadScreen } from "../core/menuPad";
import { formatLapTime } from "../race/lapTimer";
import { rankQualifiers, type Qualifier } from "../race/qualifying";
import { PLAYER, type RaceSession, type RacingCar } from "../race/raceSession";
import { createStandingsPanel } from "./standingsPanel";

export interface QualifyingHud {
  /** What is shown at the end, with its buttons. */
  readonly panel: PadScreen;
  /** Shows how qualifying goes against the times of the opponents, and the grid at the end. `null` hides everything. */
  update(session: RaceSession<RacingCar> | null, opponents: readonly Qualifier[]): void;
}

export interface QualifyingHudEvents {
  /** The player is done with the grid on screen: on to the race. */
  race(): void;
  replay(): void;
  changeMode(): void;
}

function titleText(place: number, cars: number, hasTime: boolean): string {
  if (!hasTime) return "No time: you start last";
  return place === 1 ? "Pole position!" : `You qualified ${place} of ${cars}`;
}

/** The lap and the place on the grid so far, then the grid. */
export function createQualifyingHud(document: Document, events: QualifyingHudEvents): QualifyingHud {
  const element = (id: string, text = ""): HTMLElement =>
    Object.assign(document.createElement("div"), { id, textContent: text });

  const place = element("qualifying-place");
  const lap = element("qualifying-lap");
  const corner = element("qualifying");
  corner.append(element("qualifying-name", "QUALIFYING"), lap, place);
  corner.hidden = true;
  document.body.append(corner);
  const grid = createStandingsPanel(document, "qualifying-grid", [
    { text: "Start the race", act: () => events.race() },
    { text: "Watch replay", act: () => events.replay() },
    { text: "Change mode", act: () => events.changeMode() },
  ]);

  const setText = (target: HTMLElement, text: string): void => {
    if (target.textContent !== text) target.textContent = text;
  };

  return {
    panel: grid,
    update(session, opponents) {
      const car = session?.race.cars[session.player];
      const done = car !== undefined && car.finished !== null;
      corner.hidden = !car || done;
      if (!done) grid.hide();
      if (!session || !car) return;

      const { best, laps } = car.times;
      const ranking = rankQualifiers(opponents, best);
      const position = ranking.findIndex(({ entrant }) => entrant === PLAYER) + 1;
      setText(lap, `LAP ${Math.min(laps + 1, session.race.laps)}/${session.race.laps}`);
      setText(place, best === null ? "" : `P${position}`);
      if (!done) return;
      grid.show(
        titleText(position, ranking.length, best !== null),
        ranking.map(({ entrant, time }) => ({
          name: entrant.name,
          color: entrant.color,
          result: time === null ? "no time" : formatLapTime(time),
          isPlayer: entrant === PLAYER,
        })),
      );
    },
  };
}
