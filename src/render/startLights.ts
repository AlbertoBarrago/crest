import { START_LIGHTS } from "../race/race";
import type { RaceSession, RacingCar } from "../race/raceSession";

export interface StartLights {
  /** Shows the lights until just after the start of a race or a qualifying. `null` hides them. */
  update(session: RaceSession<RacingCar> | null): void;
}

/** How long "GO" stays up after the start, seconds. */
const GO_SECONDS = 1.2;

export function createStartLights(document: Document): StartLights {
  const lights = Object.assign(document.createElement("div"), { id: "race-lights", hidden: true });
  const lamps = Array.from({ length: START_LIGHTS }, () => document.createElement("span"));
  const go = Object.assign(document.createElement("strong"), { textContent: "GO!" });
  lights.setAttribute("role", "status");
  lights.append(...lamps, go);
  document.body.append(lights);

  return {
    update(session) {
      const race = session?.race;
      // Qualifying can be given up before it starts: the grid is on screen then.
      const done = session !== null && race?.cars[session.player]?.finished !== null;
      lights.hidden = !race || done || (race.started && race.seconds > GO_SECONDS);
      if (!race || lights.hidden) return;
      lamps.forEach((lamp, index) => {
        lamp.classList.toggle("lit", index < race.lights);
        lamp.hidden = race.started;
      });
      go.hidden = !race.started;
    },
  };
}
