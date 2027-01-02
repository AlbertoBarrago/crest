import { browserSpeech, createCommentaryVoice, type Speech } from "./audio/commentaryVoice";
import { createCommentary } from "./race/commentary";
import { LANGUAGES } from "./race/commentaryLanguages";
import type { LapTimes } from "./race/lapTimer";
import type { RaceSession, RacingCar } from "./race/raceSession";
import { createSubtitles } from "./render/subtitles";
import type { Settings } from "./settings/settings";

export interface Commentator {
  /** Takes the player's choices. */
  apply(settings: Settings): void;
  /** Call it from a key or pointer handler, as for the other sounds. */
  unlock(): void;
  /** Another race, another go alone, or none: what was being said was about the last one. */
  startOver(): void;
  /**
   * Follows what is being driven, a picture at a time: a race, or else the laps of a player alone.
   *
   * @param seconds Since the last picture, 0 while the game stands still.
   * @param hushed Nothing is said or shown: in the menus, in a replay, with the game paused.
   */
  update(session: RaceSession<RacingCar> | null, lapTimes: Readonly<LapTimes> | null, seconds: number, hushed: boolean): void;
}

/** A line stays on the screen for this long after it has been said, seconds. */
const LINGER_SECONDS = 0.8;

/** Puts together what is said of a race (`race/commentary.ts`), the voice that reads it and the subtitles. */
export function createCommentator(document: Document, speech: Speech | null = browserSpeech()): Commentator {
  const commentary = createCommentary(Math.random);
  const voice = createCommentaryVoice(speech);
  const subtitles = createSubtitles(document);
  let mode: Settings["commentary"] = "off";
  let language = LANGUAGES.en;
  let volume = 0;
  /** Since the line on the screen was said, and how long it is there for. Null with none. */
  let shown: { since: number; lasts: number } | null = null;

  const reads = (): boolean => mode === "voice" && volume > 0 && voice.canRead(language);
  const silence = (): void => {
    voice.stop();
    if (shown) subtitles.show(null, language.tag, false);
    shown = null;
  };
  // A page that is hidden or left draws no more pictures, but what it was saying would go on.
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) silence();
  });
  window.addEventListener("pagehide", silence);

  return {
    apply(settings) {
      const next = LANGUAGES[settings.commentaryLanguage];
      if (settings.commentary !== mode || next !== language) silence();
      mode = settings.commentary;
      language = next;
      volume = settings.volume * settings.commentaryVolume;
      voice.setVolume(volume);
    },
    unlock() {
      if (mode === "voice") voice.unlock();
    },
    startOver() {
      silence();
      commentary.reset();
    },
    update(session, lapTimes, seconds, hushed) {
      const quiet = hushed || mode === "off";
      if (quiet) silence();
      if (shown) {
        shown.since += seconds;
        if (shown.since > shown.lasts && !voice.speaking) {
          subtitles.show(null, language.tag, false);
          shown = null;
        }
      }
      const said = commentary.step({ session, lapTimes, seconds, quiet, speaking: voice.speaking, language });
      if (!said) return;
      const spoken = reads();
      if (spoken) voice.say(said, language);
      subtitles.show(said.text, language.tag, spoken);
      shown = { since: 0, lasts: said.seconds + LINGER_SECONDS };
    },
  };
}
