/** Places there are names for: no race has more cars. */
export const PLACES = [1, 2, 3, 4, 5, 6] as const;
export type Place = (typeof PLACES)[number];

/** Gaps a commentator gives, in tenths of a second: nobody says "three point seventeen". */
export const GAPS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 15, 20, 25, 30, 40, 50, 60, 70, 80, 90, 100] as const;
/** The nearest of those, or "far" when it is more than all of them. */
export type Gap = (typeof GAPS)[number] | "far";

/**
 * All there is to say, and what each kind of line can tell. "You" is the player: `name` and the
 * others are always somebody else. What is said and when is in `commentaryNews.ts`, and how is up
 * to each language.
 */
export interface Facts {
  /** On the grid, while the lights come on. There is time for a few words only. */
  gridFirst: object;
  gridMiddle: { place: Place };
  gridLast: object;
  /** The lights go out. */
  start: object;
  /** How things stand after the first rush. */
  opening: { place: Place; leader: string };
  openingLead: { name: string };
  /** The player has passed somebody: for the lead, for a place, or more than one at once. */
  takesLead: { name: string };
  gains: { name: string; place: Place };
  gainsMany: { place: Place };
  losesLead: { name: string };
  loses: { name: string; place: Place };
  losesMany: { place: Place };
  /** Between others: `name` has passed `other`. */
  leadChange: { name: string; other: string };
  overtake: { name: string; other: string; place: Place };
  /** The player against the car in front: close to it, getting closer, falling back, or neither. */
  attack: { name: string; gap: Gap };
  closing: { name: string; gap: Gap };
  dropping: { name: string; gap: Gap };
  gapAhead: { name: string; gap: Gap };
  /** The player against the car behind: close to it, or not. */
  pressure: { name: string; gap: Gap };
  gapBehind: { name: string; gap: Gap };
  /** The player is first, with some room. */
  leadGap: { name: string; gap: Gap };
  /** The first two, when the player is neither. */
  leadFight: { name: string; other: string };
  leaderGap: { name: string; other: string; gap: Gap };
  /** The end of the last lap, with somebody within reach in front or behind. */
  lastChance: { name: string };
  lastDefence: { name: string };
  crash: object;
  crashOther: { name: string };
  /** Online: a driver has left the race. */
  gone: { name: string };
  newLap: { place: Place; leader: string };
  newLapLead: object;
  lastLap: { place: Place };
  lastLapLead: object;
  fastestLap: object;
  fastestLapOther: { name: string };
  /** Somebody else has won, and the player is still racing. */
  winner: { name: string };
  /** The player at the flag. */
  wins: object;
  podium: { place: Place; winner: string };
  /** Off the podium, where the first three are told next. */
  finishes: { place: Place };
  finishesLast: { winner: string };
  /** Once the first three are in, when there is more to tell than the player's own result. */
  topThree: { first: string; second: string; third: string };
  behindWinner: { second: string; third: string };
  /** Alone on the track: a better lap than the best so far. */
  newBest: object;
}

export type CallKind = keyof Facts;
/** Something to say, in no language yet. */
export type Call = { [Kind in CallKind]: { kind: Kind; facts: Facts[Kind] } }[CallKind];

/** One way of saying something: a whole sentence, never put together from pieces of another language. */
export type Line<Kind extends CallKind> = (facts: Facts[Kind]) => string;
/** A name stands in a line as one of these while its words are respelt: no letter, and in no text. */
const FIRST_MARK = 0xe000;
const MARKS = /[\uE000-\uE0FF]/g;

/** What a voice of another language is given for a line. Names stay as they are, whatever they look like. */
export function readingOf<Kind extends CallKind>(line: Line<Kind>, facts: Facts[Kind], readings: Language["readings"]): string {
  const names: string[] = [];
  const marked = Object.entries(facts).map(([fact, value]: [string, unknown]) =>
    // All that is told in words is a name, but for a gap.
    fact === "gap" || typeof value !== "string" ? [fact, value] : [fact, String.fromCharCode(FIRST_MARK + names.push(value) - 1)],
  );
  const text = respell(line(Object.fromEntries(marked) as Facts[Kind]), readings);
  return text.replace(MARKS, (mark) => names[mark.charCodeAt(0) - FIRST_MARK] ?? "");
}

/** At least two ways of saying each thing, so that none comes twice in a row. */
export type Lines = { readonly [Kind in CallKind]: readonly [Line<Kind>, Line<Kind>, ...Line<Kind>[]] };

export interface Language {
  /** For the `lang` of the subtitles. */
  readonly tag: string;
  /** Languages of the voices that can read it, the best first. */
  readonly voices: readonly string[];
  readonly lines: Lines;
  /**
   * How to write some words for a voice of another language, which would read them wrong as they
   * are: whole words, in lower case. Never shown, and not for a voice of the language itself.
   */
  readonly readings?: Readonly<Record<string, string>>;
}

/** A text as a voice that reads the language as if it were its own needs it. */
export function respell(text: string, readings: Language["readings"]): string {
  if (!readings) return text;
  return text.replace(/[\p{L}\p{M}]+/gu, (word) => {
    const lower = word.toLowerCase();
    const reading = Object.hasOwn(readings, lower) ? readings[lower] : undefined;
    if (reading === undefined) return word;
    return word === lower ? reading : reading.charAt(0).toUpperCase() + reading.slice(1);
  });
}
