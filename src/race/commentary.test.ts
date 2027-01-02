import { beforeAll, describe, expect, it } from "vitest";
import { createRandom } from "../audio/random";
import { drivingPose } from "../net/testPose";
import { initPhysics } from "../physics/world";
import { MIN_APART, MIN_SILENCE, createCommentary, type Said } from "./commentary";
import { GAPS, PLACES, respell, type CallKind, type Language } from "./commentaryLanguage";
import { LANGUAGES } from "./commentaryLanguages";
import { OPENING_SECONDS, OVERTAKE_HOLD, toGap, toPlace, type WatchedRace } from "./commentaryNews";
import type { LapTimes } from "./lapTimer";
import { tellRace } from "./testCommentary";
import { TIMEOUT_MS } from "./testRace";

beforeAll(initPhysics);

const STEP = 1 / 30;
const { en: ENGLISH, sc: SARDINIAN } = LANGUAGES;
const NAMES = ["Vega", "Moro", "Kestrel", "You"];
const PLAYER = 3;

const noLaps = (): LapTimes => ({ running: true, current: 0, last: null, best: null, laps: 0, starts: 1, lastWasBest: false });

/** A race moved by hand: the player last of four, running at the same speed and a second apart. */
function stage({ online = false, random = createRandom(3), language = ENGLISH, names = NAMES } = {}) {
  const cars = names.map((_, index) => ({
    progress: -index * 30,
    station: 0,
    lost: false,
    finished: null as number | null,
    times: noLaps(),
  }));
  const poses = NAMES.map(() => drivingPose());
  const left = NAMES.map(() => false);
  const race = { laps: 3, lights: 0, started: true, seconds: 0, cars, order: [0, 1, 2, 3], putBack() {}, step() {}, finish() {} };
  const session: WatchedRace = {
    race,
    racers: names.map((name, index) => ({ name, vehicle: { get currentPose() { return poses[index] ?? drivingPose(); } } })),
    player: PLAYER,
    online,
    hasLeft: (index) => left[index] ?? false,
    isAway: (index) => left[index] ?? false,
  };
  const commentary = createCommentary(random);
  const told: (Said & { at: number })[] = [];
  let at = 0;
  /** Cars that stand still. */
  const stopped = new Set<number>();
  const run = (seconds: number, { quiet = false, speaking = false } = {}): void => {
    for (let ticks = 0; ticks < Math.round(seconds / STEP); ticks++) {
      at += STEP;
      if (race.started) race.seconds += STEP;
      if (race.started) cars.forEach((car, index) => (car.progress += stopped.has(index) ? 0 : 30 * STEP));
      const said = commentary.step({ session, lapTimes: null, seconds: STEP, quiet, speaking, language });
      if (said) told.push({ ...said, at });
    }
  };
  return {
    race,
    cars,
    poses,
    left,
    stopped,
    told,
    run,
    kinds: (): CallKind[] => told.map(({ kind }) => kind),
    /** Past the first rush, with its summary told and a silence after it. */
    settle(): void {
      run(OPENING_SECONDS + 6);
      told.length = 0;
    },
  };
}

describe("the commentary of a whole race", { timeout: TIMEOUT_MS }, () => {
  it("goes from the grid to the result, without talking over itself or repeating a line, in every language", () => {
    const languages = Object.values(LANGUAGES);
    const { transcripts, orders, place } = tellRace(languages, () => createRandom(7), 1.06);
    expect(transcripts).toHaveLength(languages.length);
    for (const told of transcripts) {
      const kinds = told.map(({ kind }) => kind);
      expect(kinds.slice(0, 3)).toEqual(["gridLast", "start", "opening"]);
      expect(kinds).toContain("lastLap");
      expect(kinds.filter((kind) => ["wins", "podium", "finishes", "finishesLast"].includes(kind))).toHaveLength(1);
      expect(kinds.filter((kind) => kind === "gains").length).toBeGreaterThan(0);
      // Neither a monologue nor a commentator who has fallen asleep.
      expect(told.length).toBeGreaterThan(12);
      expect(told.length).toBeLessThan(40);
      told.slice(1).forEach((said, index) => {
        const before = told[index];
        if (!before) return;
        expect(said.text).not.toBe(before.text);
        expect(said.at - before.at, said.text).toBeGreaterThanOrEqual(MIN_APART - 1e-6);
        if (!said.interrupts) expect(said.at - before.at - before.seconds, said.text).toBeGreaterThanOrEqual(MIN_SILENCE - 1e-6);
      });
    }
    // Places change more often than they are told.
    expect(place).toBeLessThan(6);
    const changes = transcripts[0]?.filter(({ kind }) => ["gains", "loses", "gainsMany", "losesMany", "overtake"].includes(kind)) ?? [];
    expect(changes.length).toBeLessThan(orders.length);
  });
});

describe("places", () => {
  it("are told once the player has held one for a moment", () => {
    const { race, run, settle, told } = stage();
    settle();
    race.order = [0, 1, 3, 2];
    run(OVERTAKE_HOLD - 0.2);
    expect(told.filter(({ kind }) => kind === "gains")).toEqual([]);
    run(4);
    const [line] = told.filter(({ kind }) => kind === "gains");
    expect(line?.text).toContain("Kestrel");
    expect(line?.text).toContain("third");
  });

  it("are not told while two cars swap them side by side", () => {
    const { race, run, settle, kinds } = stage();
    settle();
    for (let swaps = 0; swaps < 12; swaps++) {
      race.order = swaps % 2 === 0 ? [0, 1, 3, 2] : [0, 1, 2, 3];
      run(OVERTAKE_HOLD * 0.6);
    }
    expect(kinds().filter((kind) => kind === "gains" || kind === "loses")).toEqual([]);
  });

  it("are told as one thing when several have changed, and not at all when nothing has in the end", () => {
    const many = stage();
    many.settle();
    many.race.order = [0, 3, 1, 2];
    many.run(5);
    expect(many.kinds()).toContain("gainsMany");

    const back = stage();
    back.settle();
    back.race.order = [0, 1, 3, 2];
    back.run(OVERTAKE_HOLD + 1, { quiet: true });
    back.race.order = [0, 1, 2, 3];
    back.run(OVERTAKE_HOLD + 1, { quiet: true });
    back.run(4);
    expect(back.kinds()).not.toContain("gains");
    expect(back.kinds()).not.toContain("loses");
  });

  it("matter most when it is the lead, won or lost", () => {
    const { race, run, settle, kinds } = stage();
    settle();
    race.order = [0, 3, 1, 2];
    run(7);
    race.order = [3, 0, 1, 2];
    run(7);
    race.order = [1, 3, 0, 2];
    run(7);
    expect(kinds().filter((kind) => kind === "takesLead" || kind === "losesLead")).toEqual(["takesLead", "losesLead"]);
  });

  it("gained because somebody has left are no overtake", () => {
    const { race, left, run, settle, kinds } = stage({ online: true });
    settle();
    left[2] = true;
    race.order = [0, 1, 3, 2];
    run(6);
    expect(kinds()).toContain("gone");
    expect(kinds()).not.toContain("gains");
  });
});

describe("what is said is true when it is said", () => {
  it("of a car passed, which may be in front again", () => {
    const { race, run, settle, told } = stage();
    settle();
    race.order = [0, 1, 3, 2];
    run(OVERTAKE_HOLD + 0.5, { quiet: true });
    // Kestrel is back in front and Moro behind instead: the place is the same, the car is not.
    race.order = [0, 2, 3, 1];
    run(0.5);
    expect(told.filter(({ kind, text }) => kind === "gains" && text.includes("Kestrel"))).toEqual([]);
    run(4);
    const gains = told.filter(({ kind }) => kind === "gains");
    expect(gains).toHaveLength(1);
    expect(gains[0]?.text).toContain("Moro");
  });

  it("of a car that has passed the player, which may be behind again", () => {
    const { race, run, settle, told } = stage();
    race.order = [0, 3, 1, 2];
    settle();
    race.order = [0, 1, 3, 2];
    run(OVERTAKE_HOLD + 0.5, { quiet: true });
    race.order = [0, 2, 3, 1];
    run(0.5);
    expect(told.filter(({ kind, text }) => kind === "loses" && text.includes("Moro"))).toEqual([]);
  });

  it("of an overtake between others, which has to hold again after a swap", () => {
    const { race, run, settle, told } = stage();
    settle();
    race.order = [0, 2, 1, 3];
    run(OVERTAKE_HOLD + 0.1, { quiet: true });
    race.order = [0, 1, 2, 3];
    run(0.5, { quiet: true });
    race.order = [0, 2, 1, 3];
    run(0.5);
    expect(told.filter(({ kind }) => kind === "overtake")).toEqual([]);
  });

  it("of a gap, which grows while the car behind stands still", () => {
    const { run, settle, stopped, told } = stage();
    settle();
    stopped.add(PLAYER);
    run(8, { quiet: true });
    told.length = 0;
    run(30);
    const gaps = told.filter(({ text }) => text.includes("Kestrel"));
    expect(gaps.length).toBeGreaterThan(0);
    for (const { text } of gaps) expect(text).toMatch(/nine seconds|ten seconds/);
  });
});

describe("the fastest lap", () => {
  const lap = (car: { times: LapTimes } | undefined, seconds: number): void => {
    if (!car) throw new Error("No such car");
    const { times } = car;
    Object.assign(times, { laps: times.laps + 1, last: seconds, best: Math.min(seconds, times.best ?? Infinity) });
  };

  it("counts the last lap of a player elsewhere, of whom only the race time is known", () => {
    const { cars, race, run, settle, kinds } = stage({ online: true });
    const [rival] = cars;
    const player = cars[PLAYER];
    if (!rival || !player) throw new Error("No cars");
    settle();
    lap(rival, 40);
    lap(player, 42);
    run(10);
    lap(rival, 38);
    lap(player, 39);
    run(10);
    // 30 seconds for the last lap, never counted here.
    rival.finished = 108;
    run(1);
    lap(player, 33);
    player.finished = 114;
    race.order = [0, 3, 1, 2];
    run(15);
    expect(kinds()).toContain("podium");
    expect(kinds()).not.toContain("fastestLap");
  });

  it("is not given to anybody when a car has not been seen for a while, and when it crossed the line is a guess", () => {
    const { cars, run, settle, kinds } = stage({ online: true });
    const [rival] = cars;
    if (!rival) throw new Error("No cars");
    settle();
    lap(rival, 50);
    run(10);
    // The page was hidden: what the others drove meanwhile comes all at once.
    for (const car of cars.slice(0, PLAYER)) car.progress += 600;
    run(1);
    lap(rival, 20);
    run(10);
    expect(kinds()).not.toContain("fastestLapOther");
  });
});

describe("what comes first", () => {
  it("is what matters most, and it cuts off small talk but not what matters too", () => {
    const { cars, run, settle, told, race } = stage();
    settle();
    while (told.length === 0 && race.seconds < 60) run(STEP);
    const talk = told[0];
    expect(talk).toBeDefined();
    const player = cars[PLAYER];
    const other = cars[0];
    if (!talk || !player || !other) return;
    race.order = [0, 1, 2, 3];
    other.finished = race.seconds;
    player.finished = race.seconds;
    run(MIN_APART + 0.2);
    expect(told.map(({ kind }) => kind)).toEqual([talk.kind, "finishesLast"]);
    expect(told[1]?.interrupts).toBe(true);
  });

  it("is dropped when it has been waiting too long", () => {
    const { poses, run, settle, kinds } = stage();
    settle();
    poses[PLAYER] = drivingPose({ hits: 1, hitImpact: 20 });
    run(3, { quiet: true });
    run(5);
    expect(kinds()).not.toContain("crash");
  });

  it("waits for a voice that is slower than it should be", () => {
    const { race, run, settle, told } = stage();
    settle();
    race.order = [0, 1, 3, 2];
    run(OVERTAKE_HOLD + 1, { speaking: true });
    expect(told).toEqual([]);
    run(MIN_SILENCE + 0.2);
    expect(told.map(({ kind }) => kind)).toEqual(["gains"]);
  });
});

describe("crashes", () => {
  it("are told when they are hard, and not one after the other", () => {
    const { poses, run, settle, kinds } = stage();
    settle();
    poses[PLAYER] = drivingPose({ hits: 1, hitImpact: 2 });
    run(3);
    expect(kinds()).not.toContain("crash");
    poses[PLAYER] = drivingPose({ hits: 2, hitImpact: 15 });
    run(3);
    poses[PLAYER] = drivingPose({ hits: 3, hitImpact: 15 });
    run(3);
    expect(kinds().filter((kind) => kind === "crash")).toHaveLength(1);
  });
});

describe("the flag", () => {
  it("is told online once it is known who else got there", () => {
    const { cars, race, run, settle, told } = stage({ online: true });
    settle();
    const [winner, , , player] = cars;
    if (!winner || !player) throw new Error("No cars");
    player.finished = 100;
    race.order = [3, 0, 1, 2];
    run(0.5);
    winner.finished = 99;
    race.order = [0, 3, 1, 2];
    run(6);
    const line = told.find(({ kind }) => kind === "podium");
    expect(line?.text).toContain("second");
    expect(told.map(({ kind }) => kind)).not.toContain("wins");
  });
});

describe("alone on the track", () => {
  it("starting over drops what was still to be said", () => {
    const commentary = createCommentary(createRandom(1));
    const lapTimes: LapTimes = { ...noLaps(), best: 50 };
    const moment = { session: null, lapTimes, seconds: STEP, speaking: false, language: ENGLISH };
    commentary.step({ ...moment, quiet: false });
    Object.assign(lapTimes, { laps: 1, last: 49, best: 49 });
    commentary.step({ ...moment, quiet: true });
    commentary.reset();
    for (let ticks = 0; ticks < 200; ticks++) expect(commentary.step({ ...moment, quiet: false })).toBeNull();
  });

  it("only a better lap than the best is worth a word", () => {
    const commentary = createCommentary(createRandom(1));
    const times: LapTimes = { ...noLaps(), best: 50 };
    const told: Said[] = [];
    const run = (seconds: number): void => {
      for (let ticks = 0; ticks < seconds / STEP; ticks++) {
        const said = commentary.step({ session: null, lapTimes: times, seconds: STEP, quiet: false, speaking: false, language: ENGLISH });
        if (said) told.push(said);
      }
    };
    run(30);
    Object.assign(times, { laps: 1, last: 52 });
    run(30);
    expect(told).toEqual([]);
    Object.assign(times, { laps: 2, last: 49, best: 49 });
    run(30);
    expect(told.map(({ kind }) => kind)).toEqual(["newBest"]);
  });
});

describe("words", () => {
  it("round places and gaps to what can be said", () => {
    expect(toPlace(4)).toBe(4);
    expect(toPlace(9)).toBe(6);
    expect([0.02, 0.52, 1.1, 1.4, 2.6, 4.4, 9.8, 10.4, 30].map(toGap)).toEqual([1, 5, 10, 15, 25, 40, 100, 100, "far"]);
  });

  it("leave names as they are, for the voice too", () => {
    const { race, run, told } = stage({ language: SARDINIAN, names: ["Dexi", "Luxis", "Nc", "You"] });
    race.order = [0, 1, 2, 3];
    run(40);
    expect(told.length).toBeGreaterThan(2);
    for (const { text, reading } of told) {
      for (const name of ["Dexi", "Luxis", "Nc"]) expect(reading.split(name).length, reading).toBe(text.split(name).length);
    }
    expect(told.some(({ text }) => /Dexi|Luxis|Nc /.test(text))).toBe(true);
  });

  /** Every line of a language, with every place and gap. */
  const everyLine = (language: Language): string[] => {
    const names = { name: "Vega", other: "Moro", leader: "Vega", winner: "Vega", first: "Vega", second: "Moro", third: "Dune" };
    const facts = PLACES.flatMap((place) => [...GAPS, "far" as const].map((gap) => ({ ...names, place, gap })));
    return [...new Set(Object.values(language.lines).flatMap((lines) => lines.flatMap((line) => facts.map((fact) => line(fact)))))];
  };

  it("are whole sentences, short, and without long dashes, in every language", () => {
    for (const language of Object.values(LANGUAGES)) {
      for (const text of everyLine(language)) {
        expect(text).toMatch(/^\p{Lu}.*[.!]$/u);
        expect(text).not.toMatch(/[\u2013\u2014]|undefined|\s\s/);
        expect(text.length, text).toBeLessThan(90);
      }
    }
  });

  it("give places in Sardinian as the owner of the game says them", () => {
    const lines = everyLine(SARDINIAN).join(" ");
    expect(lines).toContain("Ses in su de tres.");
    expect(lines).toContain("tui ses in su de ses.");
    expect(lines).not.toMatch(/\blogus\b/);
  });

  it("have a reading for an Italian voice wherever it would stumble, and the subtitles keep the right spelling", () => {
    const { readings } = SARDINIAN;
    for (const text of everyLine(SARDINIAN)) expect(respell(text, readings)).not.toMatch(/x|tz|\bdd/i);
    expect(respell("Luxis studadas, si partit!", readings)).toBe("Lugis studadas, si partit!");
    expect(respell("Nothing here changes", readings)).toBe("Nothing here changes");
    for (const word of Object.keys(readings ?? {})) {
      expect(everyLine(SARDINIAN).some((text) => text.toLowerCase().split(/[^\p{L}]+/u).includes(word)), word).toBe(true);
    }
  });
});
