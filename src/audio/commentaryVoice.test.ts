import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { respell } from "../race/commentaryLanguage";
import { LANGUAGES } from "../race/commentaryLanguages";
import { createCommentaryVoice, pickVoice, type Speech, type Utterance, type Voice } from "./commentaryVoice";

const { en: ENGLISH, sc: SARDINIAN } = LANGUAGES;
const voice = (name: string, lang: string, localService = true): Voice => ({ name, lang, localService, default: false });
const line = (text: string, seconds: number) => ({ text, reading: respell(text, SARDINIAN.readings), seconds });
const DANIEL = voice("Daniel", "en-GB");
const ALICE = voice("Alice", "it-IT");

/** A browser whose voices arrive when told to, and which finishes a line when told to. */
function pretendSpeech(installed: readonly Voice[]) {
  let voices: readonly Voice[] = [];
  let changed = (): void => {};
  const spoken: Utterance[] = [];
  const log: string[] = [];
  const speech: Speech = {
    voices: () => voices,
    onVoices(callback) {
      changed = callback;
    },
    utter: (text) => ({ text, lang: "", volume: 1, rate: 1, voice: null, onend: null, onerror: null }),
    speak(utterance) {
      spoken.push(utterance);
      log.push(`speak ${utterance.text}`);
    },
    resume() {},
    cancel: () => log.push("cancel"),
  };
  const fire = (utterance: Utterance | undefined, error?: string): void => {
    if (!utterance) throw new Error("Nothing was said");
    const real = utterance as SpeechSynthesisUtterance;
    if (error) real.onerror?.({ error } as SpeechSynthesisErrorEvent);
    else real.onend?.({} as SpeechSynthesisEvent);
  };
  return {
    speech,
    spoken,
    log,
    fire,
    arrive(): void {
      voices = installed;
      changed();
    },
  };
}

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe("the choice of a voice", () => {
  it("prefers the natural ones to the toys, on the device and never elsewhere", () => {
    const zarvox = voice("Zarvox", "en-US");
    const remote = voice("Google UK English Male", "en-GB", false);
    expect(pickVoice([zarvox, DANIEL, remote], ["en"])).toBe(DANIEL);
    expect(pickVoice([DANIEL, voice("Ava (Premium)", "en-US")], ["en"])?.name).toBe("Ava (Premium)");
    expect(pickVoice([remote], ["en"])).toBeNull();
    expect(pickVoice([voice("English", "en_US")], ["en"])?.name).toBe("English");
  });

  it("reads Sardinian with its own voice, or an Italian one, and never with an English one", () => {
    const sardinian = voice("Gràtzia", "sc-IT");
    expect(pickVoice([DANIEL, ALICE, sardinian], SARDINIAN.voices)).toBe(sardinian);
    expect(pickVoice([DANIEL, ALICE], SARDINIAN.voices)).toBe(ALICE);
    expect(pickVoice([DANIEL], SARDINIAN.voices)).toBeNull();
  });
});

describe("the voice of the commentary", () => {
  it("has nothing to read with where there is no speech", () => {
    const silent = createCommentaryVoice(null);
    expect(silent.canRead(ENGLISH)).toBe(false);
    silent.unlock();
    silent.say(line("Hello", 1), ENGLISH);
    expect(silent.speaking).toBe(false);
    silent.stop();
  });

  it("finds the voices that arrive after the page", () => {
    const { speech, arrive, spoken } = pretendSpeech([DANIEL]);
    const reader = createCommentaryVoice(speech);
    expect(reader.canRead(ENGLISH)).toBe(false);
    reader.say(line("Too soon", 1), ENGLISH);
    expect(spoken).toEqual([]);
    arrive();
    expect(reader.canRead(ENGLISH)).toBe(true);
    reader.setVolume(0.4);
    reader.say(line("They are off!", 1), ENGLISH);
    expect(spoken).toMatchObject([{ text: "They are off!", voice: DANIEL, lang: "en-GB", volume: 0.4 }]);
  });

  it("gives an Italian voice the spelling it reads right, in its own language, and a Sardinian one the real one", () => {
    const italian = pretendSpeech([ALICE]);
    italian.arrive();
    createCommentaryVoice(italian.speech).say(line("Luxis studadas, si partit!", 1), SARDINIAN);
    expect(italian.spoken).toMatchObject([{ text: "Lugis studadas, si partit!", lang: "it-IT" }]);

    const sardinian = pretendSpeech([voice("Gràtzia", "sc")]);
    sardinian.arrive();
    createCommentaryVoice(sardinian.speech).say(line("Luxis studadas, si partit!", 1), SARDINIAN);
    expect(sardinian.spoken).toMatchObject([{ text: "Luxis studadas, si partit!", lang: "sc" }]);
  });

  it("is speaking until the line ends, and a late end of an old line does not end the new one", () => {
    const { speech, arrive, spoken, log, fire } = pretendSpeech([DANIEL]);
    arrive();
    const reader = createCommentaryVoice(speech);
    reader.say(line("One", 2), ENGLISH);
    expect(reader.speaking).toBe(true);
    reader.say(line("Two", 2), ENGLISH);
    expect(log).toEqual(["speak One", "cancel"]);
    vi.advanceTimersByTime(200);
    expect(log).toEqual(["speak One", "cancel", "speak Two"]);
    fire(spoken[0], "interrupted");
    expect(reader.speaking).toBe(true);
    fire(spoken[1]);
    expect(reader.speaking).toBe(false);
  });

  it("says nothing more once stopped, not even what was about to start", () => {
    const { speech, arrive, log } = pretendSpeech([DANIEL]);
    arrive();
    const reader = createCommentaryVoice(speech);
    reader.say(line("One", 2), ENGLISH);
    reader.say(line("Two", 2), ENGLISH);
    reader.stop();
    vi.advanceTimersByTime(20_000);
    expect(reader.speaking).toBe(false);
    expect(log.filter((entry) => entry.startsWith("speak"))).toEqual(["speak One"]);
  });

  it("gives up on a voice that never says it has finished", () => {
    const { speech, arrive, log } = pretendSpeech([DANIEL]);
    arrive();
    const reader = createCommentaryVoice(speech);
    reader.say(line("One", 2), ENGLISH);
    vi.advanceTimersByTime(3000);
    expect(reader.speaking).toBe(true);
    vi.advanceTimersByTime(4000);
    expect(reader.speaking).toBe(false);
    expect(log.at(-1)).toBe("cancel");
  });

  it("speaks once, unheard, in a gesture, and again in the next one if the browser refused", () => {
    const { speech, arrive, spoken, fire } = pretendSpeech([DANIEL]);
    arrive();
    const reader = createCommentaryVoice(speech);
    reader.unlock();
    reader.unlock();
    expect(spoken).toMatchObject([{ volume: 0 }]);
    reader.say(line("One", 1), ENGLISH);
    fire(spoken[1], "not-allowed");
    expect(reader.speaking).toBe(false);
    reader.unlock();
    expect(spoken).toHaveLength(3);
  });
});
