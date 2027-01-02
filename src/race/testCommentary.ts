import { NEUTRAL_INPUT } from "../core/input";
import { FIXED_STEP_SECONDS } from "../core/loop";
import { createTrackLevel } from "../level/level";
import type { Difficulty } from "../settings/settings";
import { DEFAULT_TRACK, type TrackId } from "../track/catalogue";
import { createCommentary, type Said } from "./commentary";
import type { Language } from "./commentaryLanguage";
import { createDriver, surveyRoad } from "./driver";
import { lineUp, timeLimit } from "./testRace";

export interface Told extends Said {
  /** Since the race was lined up, seconds: the lights go out a little before the fourth. */
  readonly at: number;
}

/** Ticks between two pictures: the commentator is asked once a picture. */
const TICKS_A_PICTURE = 2;
/** The race goes on for a while after the player's flag, seconds. */
const AFTERWARDS = 15;

/**
 * A whole race, the player's car driven at a pace of its own from the back of the grid, as told
 * in each language. All the commentators watch the very same race.
 */
export function tellRace(
  languages: readonly Language[],
  random: () => () => number,
  pace: number,
  difficulty: Difficulty = "normal",
  id: TrackId = DEFAULT_TRACK,
) {
  const { track, car } = createTrackLevel(id);
  if (!track) throw new Error("The level has no track");
  const { session, tick } = lineUp(difficulty, id);
  const { race, racers, player } = session;
  const driver = createDriver(surveyRoad(track, car), { pace, bias: 0 });
  driver.reset(race.cars[player]?.station ?? 0);
  const booths = languages.map((language) => ({ language, commentary: createCommentary(random()), told: [] as Told[] }));
  const finished = (): number => race.cars[player]?.finished ?? Infinity;
  const poses = () => racers.map(({ vehicle }) => vehicle.currentPose);
  /** The orders the race went through, the same one for as long as it lasted. */
  const orders: { from: number; order: string }[] = [];
  let at = 0;
  for (let ticks = 0; race.seconds < Math.min(timeLimit(track, race.laps), finished() + AFTERWARDS); ticks++) {
    const pose = racers[player]?.vehicle.currentPose;
    const others = poses().filter((_, index) => index !== player);
    tick(pose && race.started ? driver.drive(pose, others, FIXED_STEP_SECONDS) : NEUTRAL_INPUT);
    at += FIXED_STEP_SECONDS;
    const order = race.order.join(" ");
    if (orders.at(-1)?.order !== order) orders.push({ from: at, order });
    if (ticks % TICKS_A_PICTURE !== 0) continue;
    for (const { language, commentary, told } of booths) {
      const said = commentary.step({
        session,
        lapTimes: null,
        seconds: FIXED_STEP_SECONDS * TICKS_A_PICTURE,
        quiet: false,
        speaking: false,
        language,
      });
      if (said) told.push({ ...said, at });
    }
  }
  const place = race.order.indexOf(player) + 1;
  session.dispose();
  return { transcripts: booths.map(({ told }) => told), orders, place, finished: finished() };
}

/** To be read by people. */
export const asText = (told: readonly Told[]): string =>
  told.map(({ at, kind, text, interrupts }) => `${at.toFixed(1).padStart(6)}  ${text}${interrupts ? "  [cuts in]" : ""}  (${kind})`).join("\n");
