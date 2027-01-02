import { readingOf, type Call, type CallKind, type Facts, type Language, type Line } from "./commentaryLanguage";
import { watchRace, type News, type RaceWatcher, type Urgency, type WatchedRace } from "./commentaryNews";
import type { LapTimes } from "./lapTimer";

/** A line of commentary, to be shown and read aloud now. */
export interface Said {
  readonly kind: CallKind;
  readonly text: string;
  /** The same for a voice of another language: see `Language.readings`. */
  readonly reading: string;
  /** How long it takes to say, more or less, seconds. */
  readonly seconds: number;
  /** It does not wait for the silence after the line before, which matters less: it cuts it off if it is not over. */
  readonly interrupts: boolean;
}

export interface Moment {
  /** The race or the qualifying under way, or null. */
  readonly session: WatchedRace | null;
  /** The laps of a player alone against the clock, or null. */
  readonly lapTimes: Readonly<LapTimes> | null;
  /** Since the last moment. */
  readonly seconds: number;
  /** Nothing may be said now. What happens meanwhile is followed all the same. */
  readonly quiet: boolean;
  /** The last line is still being read, however long it should have taken. */
  readonly speaking: boolean;
  readonly language: Language;
}

export interface Commentary {
  /** What to say at this moment, or null, which is nearly always. Call it once a frame. */
  step(moment: Moment): Said | null;
  /** Forgets what it has seen: the player has started over. */
  reset(): void;
}

/** After a line, before the next, seconds. */
export const MIN_SILENCE = 1.2;
/** Not even what matters most comes sooner than this after the start of a line, seconds. */
export const MIN_APART = 1.5;
/** With nothing happening, seconds: from the least to the most, or small talk would come like clockwork. */
const TALK_SILENCE = { least: 5, most: 10 };
/** Something may cut off a line that matters this much less. */
const INTERRUPTS_BY = 2;

const LETTERS_PER_SECOND = 15;
const BREATH_SECONDS = 0.4;
export const speakingSeconds = (text: string): number => BREATH_SECONDS + text.length / LETTERS_PER_SECOND;

/** Chooses among the ways of saying something: those heard the least, and never the same twice in a row. */
function createPhrasing(random: () => number): (call: Call, language: Language) => Pick<Said, "text" | "reading"> {
  const heard = new Map<unknown, number>();
  const last = new Map<CallKind, unknown>();
  // A call and its lines go by the same kind, which the compiler cannot follow through the union.
  const phrase = <Kind extends CallKind>(kind: Kind, facts: Facts[Kind], language: Language): Pick<Said, "text" | "reading"> => {
    const lines: readonly Line<Kind>[] = language.lines[kind];
    const fresh = lines.filter((line) => line !== last.get(kind));
    const least = Math.min(...fresh.map((line) => heard.get(line) ?? 0));
    const choices = fresh.filter((line) => (heard.get(line) ?? 0) === least);
    const line = choices[Math.floor(random() * choices.length)] ?? choices[0];
    if (!line) throw new Error(`Nothing to say for "${kind}"`);
    heard.set(line, least + 1);
    last.set(kind, line);
    return { reading: readingOf(line, facts, language.readings), text: line(facts) };
  };
  return ({ kind, facts }, language) => phrase(kind, facts as Facts[typeof kind], language);
}

/** Alone against the clock there is one thing worth saying: a lap better than the best there was. */
function watchLaps(times: Readonly<LapTimes>): RaceWatcher {
  let clock = 0;
  let { laps, best } = times;
  return {
    step(seconds) {
      clock += seconds;
      if (times.laps === laps) return [];
      const improved = best !== null && times.best !== null && times.best < best;
      ({ laps, best } = times);
      if (!improved) return [];
      return [{ topic: "best", urgency: 3, from: clock, until: clock + 4, call: () => ({ kind: "newBest", facts: {} }) }];
    },
    smallTalk: () => null,
  };
}

/**
 * The commentator: decides what is worth saying, when, and in which words. It only looks: it knows
 * nothing of voices or of the page, and the race knows nothing of it.
 *
 * @param random For the choice of words, 0 to 1.
 */
export function createCommentary(random: () => number): Commentary {
  const phrase = createPhrasing(random);
  /** What is being watched: another one means starting afresh. */
  let subject: unknown = null;
  let watcher: RaceWatcher | null = null;
  let waiting: News[] = [];
  let clock = 0;
  let saidAt = -Infinity;
  let endsAt = -Infinity;
  let saidUrgency: Urgency = 1;
  let talkSilence = TALK_SILENCE.most;

  const watch = (session: WatchedRace | null, lapTimes: Readonly<LapTimes> | null): void => {
    const next = session ?? lapTimes;
    if (next === subject) return;
    subject = next;
    waiting = [];
    clock = 0;
    saidAt = -Infinity;
    endsAt = -MIN_SILENCE;
    saidUrgency = 1;
    const alone = session ? (session.racers.length === 1 ? session.race.cars[0]?.times : null) : lapTimes;
    if (alone) watcher = watchLaps(alone);
    else watcher = session ? watchRace(session) : null;
  };

  const say = (call: Call, urgency: Urgency, language: Language): Said => {
    const { text, reading } = phrase(call, language);
    const interrupts = clock < endsAt + MIN_SILENCE;
    const seconds = speakingSeconds(text);
    saidAt = clock;
    endsAt = clock + seconds;
    saidUrgency = urgency;
    talkSilence = TALK_SILENCE.least + random() * (TALK_SILENCE.most - TALK_SILENCE.least);
    return { kind: call.kind, text, reading, seconds, interrupts };
  };

  return {
    reset() {
      subject = null;
      watcher = null;
    },
    step({ session, lapTimes, seconds, quiet, speaking, language }) {
      watch(session, lapTimes);
      if (!watcher) return null;
      clock += seconds;
      for (const news of watcher.step(seconds)) {
        waiting = waiting.filter(({ topic }) => topic !== news.topic);
        waiting.push(news);
      }
      for (const news of waiting) if (clock > news.until) news.done?.();
      waiting = waiting.filter(({ until }) => clock <= until);
      if (quiet) return null;
      if (speaking) endsAt = Math.max(endsAt, clock);

      const silent = clock >= endsAt + MIN_SILENCE;
      const ready = [...waiting].sort((a, b) => b.urgency - a.urgency || a.from - b.from);
      for (const news of ready) {
        const cutsIn = news.urgency - saidUrgency >= INTERRUPTS_BY && clock >= saidAt + MIN_APART;
        if (clock < news.from || !(silent || cutsIn)) continue;
        const call = news.call();
        if (!call) continue;
        waiting = waiting.filter((other) => other !== news);
        news.done?.();
        return say(call, news.urgency, language);
      }
      if (clock < endsAt + talkSilence) return null;
      const talk = watcher.smallTalk(random);
      return talk ? say(talk, 1, language) : null;
    },
  };
}
