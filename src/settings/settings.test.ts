import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS, parseSettings } from "./settings";

describe("parseSettings", () => {
  it("gives the defaults when nothing usable was stored", () => {
    for (const stored of [null, undefined, "full", 3, []]) expect(parseSettings(stored)).toEqual(DEFAULT_SETTINGS);
  });

  it("keeps a complete set of valid settings as it is", () => {
    const chosen = {
      mode: "race",
      difficulty: "hard",
      qualifying: false,
      track: "thornknot",
      racingLine: "braking",
      ghost: false,
      volume: 0.2,
      music: 0.4,
      commentary: "subtitles",
      commentaryLanguage: "sc",
      commentaryVolume: 0.7,
      graphics: "low",
      frameRate: "display",
      camera: "onboard",
      steering: "sharp",
    };
    expect(parseSettings(chosen)).toEqual(chosen);
  });

  it("replaces only the fields that are missing or invalid", () => {
    const parsed = parseSettings({ racingLine: "sideways", ghost: "yes", qualifying: 0, volume: 0.8, steering: "smooth", track: "nowhere" });
    expect(parsed).toEqual({ ...DEFAULT_SETTINGS, volume: 0.8, steering: "smooth" });
  });

  it("reads settings saved before there was a commentary, and keeps what they say", () => {
    const { commentary, commentaryLanguage, commentaryVolume, ...before } = { ...DEFAULT_SETTINGS, volume: 0.3, camera: "high" };
    expect(parseSettings(before)).toEqual({ ...before, commentary, commentaryLanguage, commentaryVolume });
    expect(parseSettings({ ...before, commentary: "loud", commentaryLanguage: "it", commentaryVolume: null })).toEqual(parseSettings(before));
  });

  it("brings the volume back into range and refuses what is not a number", () => {
    expect(parseSettings({ volume: 7 }).volume).toBe(1);
    expect(parseSettings({ volume: -1 }).volume).toBe(0);
    expect(parseSettings({ volume: Number.NaN }).volume).toBe(DEFAULT_SETTINGS.volume);
    expect(parseSettings({ volume: "0.3" }).volume).toBe(DEFAULT_SETTINGS.volume);
  });

  it("drops fields it does not know", () => {
    expect(parseSettings({ ...DEFAULT_SETTINGS, cheat: true })).toEqual(DEFAULT_SETTINGS);
  });
});
