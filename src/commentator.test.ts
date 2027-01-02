import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Speech, Utterance } from "./audio/commentaryVoice";
import { createCommentator } from "./commentator";
import type { LapTimes } from "./race/lapTimer";
import { DEFAULT_SETTINGS } from "./settings/settings";

/** As much of a page as the subtitles need: one box with a line in it, or nothing. */
function pretendPage() {
  let shown = "";
  const element = () => ({
    textContent: "",
    setAttribute() {},
    replaceChildren: (...children: { textContent: string }[]) => {
      shown = children[0]?.textContent ?? "";
    },
  });
  const page = { hidden: false, createElement: element, addEventListener() {}, body: { append() {} } };
  return { document: page as unknown as Document, shown: () => shown };
}

beforeEach(() => void vi.stubGlobal("window", { addEventListener() {} }));
afterEach(() => void vi.unstubAllGlobals());

describe("the commentator", () => {
  it("stops what it is saying, and takes it off the screen, when the player starts over alone", () => {
    const { document, shown } = pretendPage();
    let cancelled = 0;
    const voice = { name: "Daniel", lang: "en-GB", localService: true, default: true };
    const speech: Speech = {
      voices: () => [voice],
      onVoices() {},
      utter: (text): Utterance => ({ text, lang: "", volume: 1, rate: 1, voice: null, onend: null, onerror: null }),
      speak() {},
      resume() {},
      cancel: () => void cancelled++,
    };
    const commentator = createCommentator(document, speech);
    commentator.apply({ ...DEFAULT_SETTINGS, commentary: "voice" });
    const times: LapTimes = { running: true, current: 0, last: null, best: 50, laps: 0, starts: 1, lastWasBest: false };
    const run = (pictures: number): void => {
      for (let picture = 0; picture < pictures; picture++) commentator.update(null, times, 1 / 60, false);
    };
    run(5);
    Object.assign(times, { laps: 1, last: 49, best: 49 });
    run(5);
    expect(shown()).not.toBe("");

    commentator.startOver();
    expect(shown()).toBe("");
    expect(cancelled).toBe(1);
    run(300);
    expect(shown()).toBe("");
  });
});
