/**
 * The music of the menus as data: an original piece, written for the game. A loop of 32 bars in E
 * phrygian over a broken beat. `menuSynth.ts` turns it into sound.
 */
export const BPM = 140;
export const STEPS_PER_BAR = 16;

/** One note of a melodic line, or null for a step with none. */
export interface Note {
  /** Semitones above the root of its line. */
  pitch: number;
  accent: boolean;
  /** Glides into the next note, which does not start again. */
  slide: boolean;
}

/** A step is a number of semitones, or a dot for silence; `!` is an accent, `~` slides into the next. */
export function parseLine(line: string): (Note | null)[] {
  return line
    .trim()
    .split(/\s+/)
    .map((step) => (step === "." ? null : { pitch: Number.parseInt(step, 10), accent: step.includes("!"), slide: step.includes("~") }));
}

/** How hard a drum is hit at each step: `X` hard, `x` normal, `o` barely, a dot not at all. */
export function parseHits(line: string): number[] {
  return [...line].map((step) => ({ X: 1, x: 0.72, o: 0.3 })[step] ?? 0);
}

const drums = (kick: string, snare: string, hat: string, openHat: string) => ({
  kick: parseHits(kick),
  snare: parseHits(snare),
  hat: parseHits(hat),
  openHat: parseHits(openHat),
});
export type DrumBar = ReturnType<typeof drums>;

const SILENCE = "................";
const BEAT = drums("X.....x...X.....", "....X..o.o..X..o", "x.o.x.o.x.o.x...", "..............x.");
const BEAT_ANSWER = drums("X..x......X..x..", "....X..o.o..X.o.", "x.o.x.oox.o.x.oo", "..........x.....");
const FILL = drums("X..x..X...X.....", "....X..x.x.xXxXX", "x.o.x.o.x.......", SILENCE);
const HATS = drums(SILENCE, SILENCE, "x.o.x.o.x.o.x.oo", "..............x.");
const ROLL = drums("X...X...X...X...", "x...x...x...x...", SILENCE, SILENCE);
const ROLL_FASTER = drums("X...X...X.......", "x.x.x.x.xxxxXXXX", SILENCE, SILENCE);

/** Two bars each, repeated for as long as a section lasts. */
const BASS = [parseLine("0! . 0 12 . 0 1! . 0 . 0~ 3 . 0 10~ 12"), parseLine("0! . 0 12 . 0 1! . 0 . 6~ 5 . 3! 1 .")];
const LEAD = [parseLine("0! . . 0 . 3~ 1 . . 0 . . 6! . 5~ 3"), parseLine("0! . . 0 . 3~ 1 . . -2 . 0! . . 7~ 6")];
const STABS = [parseHits("...X..x....x...."), parseHits("...X..x.......X.")];

export interface Section {
  bars: number;
  /** The bars of drums, repeated, and what the last one of the section is instead. */
  beat: readonly DrumBar[];
  ending: DrumBar | null;
  /** Levels, 0 to 1. */
  bass: number;
  lead: number;
  stabs: number;
  siren: number;
  /** How open the filters are at the start and at the end, 0 to 1. */
  open: readonly [from: number, to: number];
  /** Noise that swells through the section, 0 to 1. */
  riser: number;
}

export const SECTIONS: readonly Section[] = [
  { bars: 4, beat: [HATS, HATS], ending: ROLL_FASTER, bass: 0.8, lead: 0, stabs: 0, siren: 0.8, open: [0.12, 0.55], riser: 0.6 },
  { bars: 8, beat: [BEAT, BEAT_ANSWER], ending: FILL, bass: 1, lead: 0, stabs: 0.8, siren: 0, open: [0.5, 0.75], riser: 0 },
  { bars: 8, beat: [BEAT, BEAT_ANSWER], ending: FILL, bass: 0.9, lead: 1, stabs: 0, siren: 0, open: [0.6, 0.8], riser: 0 },
  { bars: 4, beat: [HATS, ROLL], ending: ROLL_FASTER, bass: 0.55, lead: 0, stabs: 0.5, siren: 1, open: [0.1, 0.9], riser: 1 },
  { bars: 8, beat: [BEAT, BEAT_ANSWER], ending: FILL, bass: 1, lead: 0.9, stabs: 0.7, siren: 0.35, open: [0.75, 1], riser: 0 },
];

export const BARS = SECTIONS.reduce((total, { bars }) => total + bars, 0);
export const LOOP_SECONDS = (BARS * STEPS_PER_BAR * 60) / BPM / 4;

/** What is played in one bar of the loop. */
export interface Bar {
  section: Section;
  drums: DrumBar;
  bass: readonly (Note | null)[];
  lead: readonly (Note | null)[];
  stabs: readonly number[];
  /** Whether a section begins here, and how far into it the bar begins and ends, 0 to 1. */
  first: boolean;
  from: number;
  to: number;
}

const pick = <T>(bars: readonly T[], index: number): T => {
  const bar = bars[index % bars.length];
  if (bar === undefined) throw new Error("A line without bars");
  return bar;
};

/** The whole loop, bar by bar. */
export function layOut(): Bar[] {
  return SECTIONS.flatMap((section) =>
    Array.from({ length: section.bars }, (_, index) => ({
      section,
      drums: section.ending && index === section.bars - 1 ? section.ending : pick(section.beat, index),
      bass: pick(BASS, index),
      lead: pick(LEAD, index),
      stabs: pick(STABS, index),
      first: index === 0,
      from: index / section.bars,
      to: (index + 1) / section.bars,
    })),
  );
}
