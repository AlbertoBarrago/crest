import { DEFAULT_TRACK, TRACK_IDS, type TrackId } from "../track/catalogue";

/** How much of the racing line is painted on the road. */
export type RacingLineMode = "off" | "braking" | "full";
export type GraphicsQuality = "high" | "low";
/** Pictures a second while driving: sixty, or as many as the display shows. */
export type FrameRate = "60" | "display";
/** Where the player sees the race from: behind the car, behind and higher up, or on board. */
export type CameraView = "chase" | "high" | "onboard";
/** How fast the front wheels follow the keys or the stick. */
export type SteeringResponse = "smooth" | "normal" | "sharp";

/** Alone against the clock, or against opponents. */
export type GameMode = "timeAttack" | "race";
export type Difficulty = "easy" | "normal" | "hard";

/** What becomes of the commentary: nothing, text on the screen, or text and the voice of the browser. */
export type CommentaryMode = "off" | "subtitles" | "voice";
/** English, or Campidanese Sardinian. */
export type CommentaryLanguage = "en" | "sc";

/** What the player chooses in the options menu. Plain data: the game reads it, the menu edits it. */
export interface Settings {
  /** What was played last: the one offered first at the start. */
  mode: GameMode;
  difficulty: Difficulty;
  /** Whether a race against the opponents begins with a qualifying for the places on its grid. */
  qualifying: boolean;
  /** The track chosen last. The page may be on another one: its address wins. */
  track: TrackId;
  racingLine: RacingLineMode;
  ghost: boolean;
  /** 0 to 1. */
  volume: number;
  /** Of the music of the menus, 0 to 1, under the volume of everything. */
  music: number;
  commentary: CommentaryMode;
  commentaryLanguage: CommentaryLanguage;
  /** Of the voice, 0 to 1, under the volume of everything. */
  commentaryVolume: number;
  graphics: GraphicsQuality;
  frameRate: FrameRate;
  camera: CameraView;
  steering: SteeringResponse;
}

export const DEFAULT_SETTINGS: Settings = {
  mode: "timeAttack",
  difficulty: "normal",
  qualifying: true,
  track: DEFAULT_TRACK,
  racingLine: "full",
  ghost: true,
  volume: 0.5,
  music: 0.6,
  commentary: "voice",
  commentaryLanguage: "en",
  commentaryVolume: 1,
  graphics: "high",
  frameRate: "60",
  camera: "chase",
  steering: "normal",
};

export const GAME_MODES: readonly GameMode[] = ["timeAttack", "race"];
export const DIFFICULTIES: readonly Difficulty[] = ["easy", "normal", "hard"];
export const RACING_LINE_MODES: readonly RacingLineMode[] = ["off", "braking", "full"];
export const COMMENTARY_MODES: readonly CommentaryMode[] = ["off", "subtitles", "voice"];
export const COMMENTARY_LANGUAGES: readonly CommentaryLanguage[] = ["en", "sc"];
export const GRAPHICS_QUALITIES: readonly GraphicsQuality[] = ["high", "low"];
export const FRAME_RATES: readonly FrameRate[] = ["60", "display"];
export const CAMERA_VIEWS: readonly CameraView[] = ["chase", "high", "onboard"];
export const STEERING_RESPONSES: readonly SteeringResponse[] = ["smooth", "normal", "sharp"];

/** Multiplier on how fast the wheels turn, for each steering response. */
export const STEERING_SPEED: Record<SteeringResponse, number> = { smooth: 0.7, normal: 1, sharp: 1.45 };

const oneOf = <T extends string>(allowed: readonly T[], value: unknown, fallback: T): T =>
  allowed.find((option) => option === value) ?? fallback;

const level = (value: unknown, fallback: number): number =>
  typeof value === "number" && Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : fallback;

/**
 * Settings from whatever was stored. Anything missing, of the wrong type or out of range falls
 * back to its default on its own, so that settings saved by an older version, or edited by hand,
 * never break the game or throw away the fields that are fine.
 */
export function parseSettings(stored: unknown): Settings {
  const fields: Record<string, unknown> = typeof stored === "object" && stored !== null ? { ...stored } : {};
  return {
    mode: oneOf(GAME_MODES, fields.mode, DEFAULT_SETTINGS.mode),
    difficulty: oneOf(DIFFICULTIES, fields.difficulty, DEFAULT_SETTINGS.difficulty),
    qualifying: typeof fields.qualifying === "boolean" ? fields.qualifying : DEFAULT_SETTINGS.qualifying,
    track: oneOf(TRACK_IDS, fields.track, DEFAULT_SETTINGS.track),
    racingLine: oneOf(RACING_LINE_MODES, fields.racingLine, DEFAULT_SETTINGS.racingLine),
    ghost: typeof fields.ghost === "boolean" ? fields.ghost : DEFAULT_SETTINGS.ghost,
    volume: level(fields.volume, DEFAULT_SETTINGS.volume),
    music: level(fields.music, DEFAULT_SETTINGS.music),
    commentary: oneOf(COMMENTARY_MODES, fields.commentary, DEFAULT_SETTINGS.commentary),
    commentaryLanguage: oneOf(COMMENTARY_LANGUAGES, fields.commentaryLanguage, DEFAULT_SETTINGS.commentaryLanguage),
    commentaryVolume: level(fields.commentaryVolume, DEFAULT_SETTINGS.commentaryVolume),
    graphics: oneOf(GRAPHICS_QUALITIES, fields.graphics, DEFAULT_SETTINGS.graphics),
    frameRate: oneOf(FRAME_RATES, fields.frameRate, DEFAULT_SETTINGS.frameRate),
    camera: oneOf(CAMERA_VIEWS, fields.camera, DEFAULT_SETTINGS.camera),
    steering: oneOf(STEERING_RESPONSES, fields.steering, DEFAULT_SETTINGS.steering),
  };
}

const STORAGE_KEY = "crest.settings";

/**
 * Saved settings, or the defaults. With storage blocked the `localStorage` getter itself throws,
 * so it is only touched inside the try: the game then runs on defaults and says why.
 */
export function loadSettings(): Settings {
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    return parseSettings(stored === null ? null : JSON.parse(stored));
  } catch (error: unknown) {
    console.warn("Could not read the settings, using the defaults", error);
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(settings: Settings): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch (error: unknown) {
    console.warn("Could not save the settings", error);
  }
}
