import { describe, expect, it } from "vitest";
import { CAMERA_VIEWS, type CameraView } from "../settings/settings";
import { driveInputFromKeys, NEUTRAL_INPUT } from "./input";
import { nextCameraView, shortcutFromKey, type KeyStroke } from "./shortcuts";

const press = (code: string, held: Partial<KeyStroke> = {}): KeyStroke => ({
  code,
  repeat: false,
  metaKey: false,
  ctrlKey: false,
  altKey: false,
  ...held,
});

describe("keyboard shortcuts", () => {
  it("pause the game and choose the camera", () => {
    expect(shortcutFromKey(press("KeyP"))).toEqual({ kind: "pause" });
    expect(shortcutFromKey(press("KeyC"))).toEqual({ kind: "nextCamera" });
    expect(shortcutFromKey(press("Digit1"))).toEqual({ kind: "camera", view: "chase" });
    expect(shortcutFromKey(press("Digit2"))).toEqual({ kind: "camera", view: "high" });
    expect(shortcutFromKey(press("Numpad3"))).toEqual({ kind: "camera", view: "onboard" });
  });

  it("leave alone other keys, held keys and the browser's own shortcuts", () => {
    for (const code of ["KeyW", "Digit0", "Digit4", "Digit9", "Escape"]) expect(shortcutFromKey(press(code))).toBeNull();
    expect(shortcutFromKey(press("KeyC", { repeat: true }))).toBeNull();
    expect(shortcutFromKey(press("KeyC", { metaKey: true }))).toBeNull();
    expect(shortcutFromKey(press("KeyP", { ctrlKey: true }))).toBeNull();
    expect(shortcutFromKey(press("Digit1", { altKey: true }))).toBeNull();
  });

  it("use keys that do not drive the car", () => {
    expect(driveInputFromKeys(new Set(["KeyP", "KeyC", "Digit1", "Digit2", "Digit3"]))).toEqual(NEUTRAL_INPUT);
  });

  it("go round every camera view", () => {
    const seen: CameraView[] = [];
    let view: CameraView = "chase";
    for (let press = 0; press < CAMERA_VIEWS.length; press++) seen.push((view = nextCameraView(view)));
    expect(new Set(seen)).toEqual(new Set(CAMERA_VIEWS));
    expect(view).toBe("chase");
  });
});
