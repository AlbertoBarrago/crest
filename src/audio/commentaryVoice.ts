import type { Language } from "../race/commentaryLanguage";

/** What is used of a voice of the browser. */
export type Voice = Pick<SpeechSynthesisVoice, "name" | "lang" | "localService" | "default">;
/** What is used of something to say. */
export type Utterance = Pick<
  SpeechSynthesisUtterance,
  "text" | "lang" | "volume" | "rate" | "onend" | "onerror"
> & { voice: Voice | null };

/** The speech of the browser, or a pretend one. */
export interface Speech {
  voices(): readonly Voice[];
  /** Calls back whenever the voices change: in most browsers they arrive a while after the page. */
  onVoices(changed: () => void): void;
  utter(text: string): Utterance;
  speak(utterance: Utterance): void;
  /** Goes on after a pause: some browsers get stuck in one. */
  resume(): void;
  cancel(): void;
}

export interface CommentaryVoice {
  /** Whether a line is being read. */
  readonly speaking: boolean;
  /** Whether there is a voice that can read a language. */
  canRead(language: Language): boolean;
  /** 0 to 1. From the next line: one being read cannot be changed. */
  setVolume(volume: number): void;
  /** Browsers only speak after a user gesture: call this from a key or pointer handler. */
  unlock(): void;
  /**
   * Reads a line in place of the one being read, if any: its `text` with a voice of the language,
   * its `reading` with another. `seconds` is how long it should take.
   */
  say(line: { text: string; reading: string; seconds: number }, language: Language): void;
  /** Silence, at once. */
  stop(): void;
}

/** A little faster than reading aloud: this is a race. */
const RATE = 1.12;
/** Something said right after a `cancel` is lost in some browsers, milliseconds. */
const AFTER_CANCEL_MS = 60;
/** A line that takes this many times longer than it should, and some, is not being read any more. */
const STUCK_FACTOR = 2;
const STUCK_SECONDS = 2;

/** Toy voices and the robotic ones of old: any other is better. */
const POOR_VOICES =
  /^(albert|bad news|bahh|bells|boing|bubbles|cellos|eddy|flo|fred|good news|grandma|grandpa|jester|junior|kathy|organ|ralph|reed|rocko|sandy|shelley|superstar|trinoids|whisper|wobble|zarvox)\b/i;
/** How the better voices of a system are called. */
const GOOD_VOICES = /natural|neural|premium|enhanced|siri/i;
/** Plain ones that do well at this. */
const KNOWN_VOICES = /^(daniel|samantha|alice|luca|microsoft (george|ryan|guy|david|cosimo|elsa))\b/i;

const speaks = (voice: Voice, language: string): boolean => {
  // Android writes them with an underscore.
  const tag = voice.lang.toLowerCase().replace("_", "-");
  return tag === language || tag.startsWith(`${language}-`);
};

const rate = (voice: Voice): number =>
  (POOR_VOICES.test(voice.name) ? -8 : 0) +
  (GOOD_VOICES.test(voice.name) ? 4 : 0) +
  (KNOWN_VOICES.test(voice.name) ? 2 : 0) +
  (voice.default ? 1 : 0);

/**
 * The best voice for a language, or null: the languages it can be read in come first, then how
 * good the voice is. Only those on the device count: the others send the text, players' names
 * included, to a service, and come late to what they tell.
 */
export function pickVoice(voices: readonly Voice[], languages: readonly string[]): Voice | null {
  for (const language of languages) {
    const fitting = voices.filter((voice) => voice.localService && speaks(voice, language));
    const best = fitting.reduce<Voice | null>((chosen, voice) => (chosen && rate(chosen) >= rate(voice) ? chosen : voice), null);
    if (best) return best;
  }
  return null;
}

/** The speech of this browser, or null where there is none. */
export function browserSpeech(): Speech | null {
  if (!("speechSynthesis" in window) || !("SpeechSynthesisUtterance" in window)) return null;
  const synthesis = window.speechSynthesis;
  return {
    voices: () => synthesis.getVoices(),
    onVoices(changed) {
      // Not with `addEventListener`, which Safari does not have here.
      synthesis.onvoiceschanged = changed;
    },
    utter: (text) => new SpeechSynthesisUtterance(text),
    speak: (utterance) => synthesis.speak(utterance as SpeechSynthesisUtterance),
    resume: () => synthesis.resume(),
    cancel: () => synthesis.cancel(),
  };
}

/** Reads the lines of the commentator with a voice of the device. Without speech it can read nothing. */
export function createCommentaryVoice(speech: Speech | null): CommentaryVoice {
  let volume = 1;
  let unlocked = false;
  /** Kept here until it ends: a browser may throw away one nobody holds, and its `onend` with it. */
  let current: Utterance | null = null;
  let starting: ReturnType<typeof setTimeout> | undefined;
  let watchdog: ReturnType<typeof setTimeout> | undefined;
  const chosen = new Map<Language, Voice | null>();
  speech?.onVoices(() => chosen.clear());

  const voiceFor = (language: Language): Voice | null => {
    const known = chosen.get(language);
    if (known) return known;
    const voice = pickVoice(speech?.voices() ?? [], language.voices);
    chosen.set(language, voice);
    return voice;
  };
  /** Forgets a line that is over, unless another has taken its place. */
  const end = (utterance: Utterance): void => {
    if (current !== utterance) return;
    current = null;
    clearTimeout(watchdog);
  };
  const stop = (): void => {
    if (!current) return;
    clearTimeout(starting);
    end(current);
    speech?.cancel();
  };

  return {
    get speaking() {
      return current !== null;
    },
    canRead: (language) => voiceFor(language) !== null,
    setVolume(next) {
      volume = next;
    },
    unlock() {
      if (unlocked || !speech) return;
      unlocked = true;
      // Safari on a phone lets a page speak only once it has done so in a gesture: this is not heard.
      const silence = speech.utter(" ");
      silence.volume = 0;
      speech.speak(silence);
    },
    say({ text, reading, seconds }, language) {
      const voice = voiceFor(language);
      if (!speech || !voice || volume <= 0) return;
      const cutsIn = current !== null;
      stop();
      const utterance = speech.utter(speaks(voice, language.tag) ? text : reading);
      utterance.voice = voice;
      utterance.lang = voice.lang;
      utterance.volume = volume;
      utterance.rate = RATE;
      utterance.onend = () => end(utterance);
      utterance.onerror = ({ error }) => {
        // Before any gesture: the next one will do.
        if (error === "not-allowed") unlocked = false;
        else if (error !== "canceled" && error !== "interrupted") console.warn("A line of commentary could not be read", error);
        end(utterance);
      };
      current = utterance;
      const begin = (): void => {
        speech.resume();
        speech.speak(utterance);
      };
      if (cutsIn) starting = setTimeout(begin, AFTER_CANCEL_MS);
      else begin();
      // Some voices stop half way, or never say that they are done.
      watchdog = setTimeout(stop, (seconds * STUCK_FACTOR + STUCK_SECONDS) * 1000);
    },
    stop,
  };
}
