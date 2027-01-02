import { GAPS, PLACES, type Call, type Gap, type Place } from "./commentaryLanguage";
import type { RaceSession, RacingCar } from "./raceSession";

/** What the commentator looks at of a race. Nothing here is ever changed. */
export type WatchedRace = Pick<RaceSession<RacingCar>, "race" | "player" | "online" | "hasLeft" | "isAway"> & {
  readonly racers: readonly { readonly name: string; readonly vehicle: Pick<RacingCar, "currentPose"> }[];
};

/** How much something matters: small talk, worth a word, important, or what the race is about. */
export type Urgency = 1 | 2 | 3 | 4;

/** Something that has happened and waits for its turn to be told. */
export interface News {
  /** Newer news of the same topic takes its place. */
  readonly topic: string;
  readonly urgency: Urgency;
  /** When it can be told, and when it is too old to, on the watcher's clock, seconds. */
  readonly from: number;
  readonly until: number;
  /** What to say, as things stand when it is said. Null while it is not true, or not any more. */
  call(): Call | null;
  /** It has been told, or is too old. */
  done?(): void;
}

export interface RaceWatcher {
  /** Looks at the race, `seconds` after the last time. Returns what has happened since. */
  step(seconds: number): News[];
  /** Something to say when nothing happens, or null. Having asked counts as having said it. */
  smallTalk(random: () => number): Call | null;
}

/** A car is past another once it has stayed there this long: side by side, places change all the time, seconds. */
export const OVERTAKE_HOLD = 1.5;
/** The first rush is a muddle: places are told once, after this long, seconds of race. */
export const OPENING_SECONDS = 9;
/** Speed a hit takes off a car to be worth a word, m/s, and for how long there is no other word about one. */
const HARD_HIT = 7;
const HARD_HIT_OTHER = 9;
const HIT_REST = 15;
/** Between two overtakes among the others, seconds. */
const OVERTAKE_REST = 12;
/** All cross the line within a moment: only then is it known whose lap was the fastest, seconds. */
const FASTEST_WAIT = 2;
/** Online, those who got to the flag first may be heard of after the player's own, seconds. */
const ONLINE_VERDICT = 1.5;
/** Every so many stations a car's time is taken: a gap is how much later the next one gets there. */
const MARK_STATIONS = 20;
/** Two cars are fighting under this gap, seconds. */
const CLOSE = 1;
/** A gap has changed when it has by this much since it was last told, seconds. */
const TREND = 0.5;
/** The same is not said of the same car again within this long, seconds. */
const TALK_REST = 25;
/** Share of the player's best lap after which the last one is coming to its end. */
const FINAL_PART = 0.65;
/** And after which nothing but the flag is worth a word. */
const LAST_METRES = 0.93;

export const toPlace = (place: number): Place => PLACES.find((known) => known >= place) ?? 6;

/** A gap in the words of a commentator. */
export function toGap(seconds: number): Gap {
  const tenths = seconds * 10;
  if (tenths > 105) return "far";
  return GAPS.reduce<Gap & number>((best, gap) => (Math.abs(gap - tenths) < Math.abs(best - tenths) ? gap : best), 1);
}

export function watchRace({ race, racers, player, online, hasLeft, isAway }: WatchedRace): RaceWatcher {
  const all = racers.map((_, index) => index);
  const nameOf = (car: number): string => racers[car]?.name ?? "";
  const poseOf = (car: number): RacingCar["currentPose"] | undefined => racers[car]?.vehicle.currentPose;
  const finished = (car: number): boolean => race.cars[car]?.finished != null;
  const hitsOf = (car: number): number => poseOf(car)?.hits ?? 0;
  const placeNow = (car: number): number => race.order.indexOf(car) + 1;

  let clock = 0;
  /** `ahead[a][b]`: a went in front of b for long enough to say so, and b has not done the same since. */
  const ahead = all.map((a) => all.map((b) => placeNow(a) < placeNow(b)));
  /** `leads[a][b]`: how long a has been in front of b without a break, until now, seconds. */
  const leads = all.map(() => all.map(() => 0));
  const isPast = (a: number, b: number): boolean => (leads[a]?.[b] ?? 0) >= OVERTAKE_HOLD;
  const settledPlace = (car: number): number => 1 + all.filter((other) => other !== car && ahead[other]?.[car]).length;
  const inFront = (): boolean[] => all.map((other) => ahead[other]?.[player] === true);
  /** Who was in front of the player when the player's place was last told. */
  let told = inFront();

  /** Race time of each car at every mark it has passed, or NaN where nobody saw it pass. */
  const marks = all.map((): number[] => []);
  /** How long ago a car was where the one behind it is now, seconds, or null when it is not known. */
  const gapBetween = (front: number, back: number): number | null => {
    const at = (race.cars[back]?.progress ?? -1) / MARK_STATIONS;
    const mark = Math.floor(at);
    const before = marks[front]?.[mark] ?? Number.NaN;
    // The car in front may not have got to the next mark yet: it is where it is now.
    const reached = marks[front]?.[mark + 1];
    const end = reached === undefined ? (race.cars[front]?.progress ?? 0) / MARK_STATIONS : mark + 1;
    const share = end > mark ? Math.min(1, (at - mark) / (end - mark)) : 0;
    const gap = race.seconds - (before + share * ((reached ?? race.seconds) - before));
    return Number.isFinite(gap) && gap >= 0 ? gap : null;
  };

  const laps = all.map((car) => race.cars[car]?.times.laps ?? 0);
  const gone = all.map((car) => hasLeft(car));
  let hits = all.map(hitsOf);
  let started = race.started;
  let opened = race.seconds > OPENING_SECONDS;
  let gridTold = race.lights > 0 || started;
  let fastest = Infinity;
  /** The laps of each car added up, seconds. */
  const driven = all.map((car) => (laps[car] === 0 ? 0 : Number.NaN));
  const closed = all.map(finished);
  /** Whether when the cars crossed the line is known. Not once one has come back from out of sight. */
  let lapsKnown = true;
  let quietOnHits = 0;
  let quietOnOthers = 0;
  let won = race.cars.some((car) => car.finished !== null);
  let flagged = finished(player);
  let topThreeTold = false;
  /** When each thing was last said in small talk, and the gap given then. */
  const talked = new Map<string, number>();
  const toldGaps = new Map<number, number>();
  let lastTopic = "";

  const news = (topic: string, urgency: Urgency, lasts: number, call: News["call"], wait = 0, done?: News["done"]): News => ({
    topic,
    urgency,
    from: clock + wait,
    until: clock + wait + lasts,
    call,
    done,
  });

  const remember = (): void => {
    told = inFront();
  };

  /** The player's place against the one last told. */
  const placeCall = (): Call | null => {
    const now = inFront();
    const place = settledPlace(player);
    if (finished(player) || place !== placeNow(player)) return null;
    const passed = all.filter((car) => told[car] && !now[car] && isPast(player, car));
    const passedBy = all.filter((car) => !told[car] && now[car] && isPast(car, player));
    // Some have changed places again since, and that has not settled yet.
    if (place !== 1 + told.filter(Boolean).length - passed.length + passedBy.length) return null;
    const [beaten, better] = [passed[0], passedBy[0]];
    if (passed.length > passedBy.length && beaten !== undefined) {
      if (passed.length > 1 && place > 1) return { kind: "gainsMany", facts: { place: toPlace(place) } };
      const name = nameOf(passed.find((car) => placeNow(car) === place + 1) ?? beaten);
      return place === 1 ? { kind: "takesLead", facts: { name } } : { kind: "gains", facts: { name, place: toPlace(place) } };
    }
    if (passedBy.length > passed.length && better !== undefined) {
      if (passedBy.length > 1) return { kind: "losesMany", facts: { place: toPlace(place) } };
      const name = nameOf(better);
      return place === 2 ? { kind: "losesLead", facts: { name } } : { kind: "loses", facts: { name, place: toPlace(place) } };
    }
    return null;
  };

  const openingCall = (): Call => {
    const place = placeNow(player);
    if (place === 1) return { kind: "openingLead", facts: { name: nameOf(race.order[1] ?? 0) } };
    return { kind: "opening", facts: { place: toPlace(place), leader: nameOf(race.order[0] ?? 0) } };
  };

  const followStart = (found: News[]): void => {
    if (!gridTold && race.lights > 0) {
      gridTold = true;
      const place = placeNow(player);
      const call: Call =
        place === 1
          ? { kind: "gridFirst", facts: {} }
          : place === all.length
            ? { kind: "gridLast", facts: {} }
            : { kind: "gridMiddle", facts: { place: toPlace(place) } };
      found.push(news("start", 2, 1, () => (race.started ? null : call)));
    }
    if (race.started && !started) {
      started = true;
      // A page that was asleep when the lights went out does not announce them.
      if (race.seconds < 1) found.push(news("start", 4, 1, () => ({ kind: "start", facts: {} })));
    }
    if (!opened && race.seconds > OPENING_SECONDS) {
      opened = true;
      remember();
      found.push(news("place", 3, 8, openingCall, 0, remember));
    }
  };

  const followPlaces = (seconds: number, found: News[]): void => {
    const now = all.map(placeNow);
    const changed: [number, number][] = [];
    for (const a of all) {
      for (const b of all) {
        const [front, back, times] = [ahead[a], ahead[b], leads[a]];
        if (a === b || !front || !back || !times) continue;
        times[b] = (now[a] ?? 0) < (now[b] ?? 0) ? (times[b] ?? 0) + seconds : 0;
        if (front[b] || !isPast(a, b)) continue;
        front[b] = true;
        back[a] = false;
        changed.push([a, b]);
      }
    }
    for (const [a, b] of changed) {
      // To go past a car that is not there any more is no overtake.
      if (isAway(a) || isAway(b)) {
        if (a === player || b === player) told[a === player ? b : a] = a !== player;
      } else if (!opened || flagged || finished(a)) {
        continue;
      } else if (a === player || b === player) {
        const place = settledPlace(player);
        const forLead = place === 1 || (place === 2 && !told.some(Boolean));
        found.push(news("place", forLead ? 4 : 3, 6, placeCall, 0, remember));
      } else if (settledPlace(a) === 1) {
        found.push(
          news("front", 2, 5, () => (placeNow(a) === 1 && isPast(a, b) ? { kind: "leadChange", facts: { name: nameOf(a), other: nameOf(b) } } : null)),
        );
      } else if (settledPlace(a) <= 3 && clock >= quietOnOthers) {
        quietOnOthers = clock + OVERTAKE_REST;
        found.push(
          news("others", 1, 3, () => {
            const place = placeNow(a);
            if (place > 3 || placeNow(b) !== place + 1 || !isPast(a, b)) return null;
            return { kind: "overtake", facts: { name: nameOf(a), other: nameOf(b), place: toPlace(place) } };
          }),
        );
      }
    }
  };

  const takeTimes = (): void => {
    race.cars.forEach(({ progress }, car) => {
      const times = marks[car];
      const mark = Math.floor(progress / MARK_STATIONS);
      if (!times || mark < 0) return;
      // Put back on the road, or reversing: the time at a mark is that of the last time there.
      if (mark + 2 < times.length) times.length = mark + 1;
      // Out of sight for a while, online or with this page hidden: when it was there is anybody's guess.
      if (times.length < mark) lapsKnown = false;
      while (times.length < mark) times.push(Number.NaN);
      if (times.length === mark) times.push(race.seconds);
    });
  };

  const followHits = (found: News[]): void => {
    const before = hits;
    hits = all.map(hitsOf);
    if (!started || flagged || clock < quietOnHits) return;
    const hit = (car: number, least: number): boolean => hits[car] !== before[car] && (poseOf(car)?.hitImpact ?? 0) >= least;
    const other = all.find((car) => car !== player && hit(car, HARD_HIT_OTHER));
    if (hit(player, HARD_HIT)) found.push(news("crash", 3, 1.5, () => ({ kind: "crash", facts: {} })));
    else if (other !== undefined) found.push(news("crash", 2, 2, () => ({ kind: "crashOther", facts: { name: nameOf(other) } })));
    else return;
    quietOnHits = clock + HIT_REST;
  };

  /** A car has driven a lap in this time: is it the fastest of the race? */
  const compareLap = (car: number, lap: number, lapSeconds: number, found: News[]): void => {
    if (lapSeconds >= fastest) return;
    fastest = lapSeconds;
    // From a standing start it is the first car round that has it: that is no news.
    if (lap === 1 || (car !== player && flagged)) return;
    const call: Call = car === player ? { kind: "fastestLap", facts: {} } : { kind: "fastestLapOther", facts: { name: nameOf(car) } };
    const stands = (): boolean => lapsKnown && lapSeconds === fastest && (car === player || !finished(player));
    found.push(news("fastest", car === player ? 3 : 2, 10, () => (stands() ? call : null), FASTEST_WAIT));
  };

  const followLaps = (found: News[]): void => {
    for (const car of all) {
      const state = race.cars[car];
      if (!state) continue;
      const { times } = state;
      if (times.laps === laps[car]) {
        if (closed[car] || state.finished === null) continue;
        // The last lap of a car driven elsewhere is not counted here: it is what is left of its race time.
        closed[car] = true;
        const last = state.finished - (driven[car] ?? Number.NaN);
        if (times.laps !== race.laps - 1 || Number.isNaN(last)) lapsKnown = false;
        else compareLap(car, race.laps, last, found);
        continue;
      }
      if (times.laps !== (laps[car] ?? 0) + 1) lapsKnown = false;
      laps[car] = times.laps;
      closed[car] = state.finished !== null;
      driven[car] = (driven[car] ?? 0) + (times.last ?? Number.NaN);
      compareLap(car, times.laps, times.last ?? Infinity, found);
      if (car !== player || times.laps >= race.laps) continue;
      const isLast = times.laps === race.laps - 1;
      found.push(
        news("lap", isLast ? 3 : 2, 8, () => {
          const place = placeNow(player);
          if (finished(player)) return null;
          if (place === 1) return { kind: isLast ? "lastLapLead" : "newLapLead", facts: {} };
          if (isLast) return { kind: "lastLap", facts: { place: toPlace(place) } };
          return { kind: "newLap", facts: { place: toPlace(place), leader: nameOf(race.order[0] ?? 0) } };
        }),
      );
    }
  };

  const finishCall = (): Call => {
    const place = placeNow(player);
    const winner = nameOf(race.order[0] ?? 0);
    if (place === 1) return { kind: "wins", facts: {} };
    if (place === all.length) return { kind: "finishesLast", facts: { winner } };
    if (place <= 3) return { kind: "podium", facts: { place: toPlace(place), winner } };
    return { kind: "finishes", facts: { place: toPlace(place) } };
  };

  const followFlag = (found: News[]): void => {
    if (!won && race.cars.some((car) => car.finished !== null)) {
      won = true;
      const call = (): Call | null => (finished(player) ? null : { kind: "winner", facts: { name: nameOf(race.order[0] ?? 0) } });
      found.push(news("flag", 3, 8, call));
    }
    if (!flagged && finished(player)) {
      flagged = true;
      found.push(news("flag", 4, 12, finishCall, online ? ONLINE_VERDICT : 0));
    }
    if (!flagged || topThreeTold) return;
    const [first, second, third] = race.order;
    if (first === undefined || second === undefined || third === undefined || !finished(third)) return;
    topThreeTold = true;
    const call = (): Call | null => {
      const place = placeNow(player);
      if (place === 1) return { kind: "behindWinner", facts: { second: nameOf(second), third: nameOf(third) } };
      // On the other steps of the podium the player has already heard who won.
      return place > 3 ? { kind: "topThree", facts: { first: nameOf(first), second: nameOf(second), third: nameOf(third) } } : null;
    };
    found.push(news("result", 2, 20, call, online ? ONLINE_VERDICT : 0));
  };

  const followThoseGone = (found: News[]): void => {
    for (const car of all) {
      if (gone[car] || !hasLeft(car)) continue;
      gone[car] = true;
      // Once over, leaving is what everybody does.
      if (!flagged && !finished(car)) found.push(news("gone", 2, 8, () => ({ kind: "gone", facts: { name: nameOf(car) } })));
    }
  };

  /** How much of the last lap the player has driven, more or less, 0 before it. */
  const lastLapPart = (): number => {
    const times = race.cars[player]?.times;
    return times && times.laps === race.laps - 1 && times.best !== null ? times.current / times.best : 0;
  };

  /** What could be said of two cars in a row, front and back. Null if their gap cannot be told. */
  const talkOf = (front: number, back: number): { topic: string; pressing: boolean; gap: number; car: number; call: Call } | null => {
    if (finished(front) || finished(back) || isAway(front) || isAway(back)) return null;
    // One of them has just gone past: that may be the next thing to tell.
    if (!ahead[front]?.[back]) return null;
    const seconds = gapBetween(front, back);
    if (seconds === null) return null;
    const gap = toGap(seconds);
    const close = seconds < CLOSE;
    const ending = lastLapPart() > FINAL_PART;
    if (back === player) {
      const name = nameOf(front);
      const before = toldGaps.get(front);
      const call = ((): Call => {
        if (close && ending) return { kind: "lastChance", facts: { name } };
        if (close) return { kind: "attack", facts: { name, gap } };
        if (before !== undefined && seconds < before - TREND) return { kind: "closing", facts: { name, gap } };
        if (before !== undefined && seconds > before + TREND) return { kind: "dropping", facts: { name, gap } };
        return { kind: "gapAhead", facts: { name, gap } };
      })();
      return { topic: "ahead", pressing: close, gap: seconds, car: front, call };
    }
    if (front === player) {
      const name = nameOf(back);
      const call = ((): Call => {
        if (close) return ending ? { kind: "lastDefence", facts: { name } } : { kind: "pressure", facts: { name, gap } };
        return { kind: placeNow(player) === 1 ? "leadGap" : "gapBehind", facts: { name, gap } };
      })();
      return { topic: "behind", pressing: close, gap: seconds, car: back, call };
    }
    const [name, other] = [nameOf(front), nameOf(back)];
    const call: Call = close ? { kind: "leadFight", facts: { name, other } } : { kind: "leaderGap", facts: { name, other, gap } };
    return { topic: "front", pressing: false, gap: seconds, car: front, call };
  };

  return {
    step(seconds) {
      clock += seconds;
      const found: News[] = [];
      takeTimes();
      followFlag(found);
      followStart(found);
      followPlaces(seconds, found);
      followHits(found);
      followLaps(found);
      followThoseGone(found);
      return found;
    },
    smallTalk(random) {
      if (!opened || flagged || lastLapPart() > LAST_METRES) return null;
      const place = placeNow(player);
      const pairs: [number | undefined, number | undefined][] = [
        [race.order[place - 2], player],
        [player, race.order[place]],
      ];
      if (place > 2) pairs.push([race.order[0], race.order[1]]);
      const choices = pairs.flatMap(([front, back]) => {
        const talk = front === undefined || back === undefined ? null : talkOf(front, back);
        if (!talk) return [];
        const key = `${talk.call.kind} ${talk.car}`;
        return clock - (talked.get(key) ?? -Infinity) < TALK_REST ? [] : [{ ...talk, key }];
      });
      // A fight comes first, then whatever was not the subject last time.
      const rated = choices.map((talk) => ({ talk, rate: (talk.pressing ? 2 : 0) + (talk.topic === lastTopic ? 0 : 1) + random() * 0.9 }));
      const best = rated.sort((a, b) => b.rate - a.rate)[0]?.talk;
      if (!best) return null;
      talked.set(best.key, clock);
      lastTopic = best.topic;
      if (best.topic === "ahead") toldGaps.set(best.car, best.gap);
      return best.call;
    },
  };
}
