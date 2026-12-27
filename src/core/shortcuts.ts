import { CAMERA_VIEWS, type CameraView } from "../settings/settings";

/** What a key asks of the game itself, as opposed to the car. */
export type Shortcut = { kind: "pause" } | { kind: "nextCamera" } | { kind: "camera"; view: CameraView };

/** The part of a `KeyboardEvent` that decides, so the mapping can be tested without a browser. */
export interface KeyStroke {
  code: string;
  repeat: boolean;
  metaKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
}

/** The shortcut of a key press, or null. Browser shortcuts (Cmd+C, Ctrl+P) and held keys are none. */
export function shortcutFromKey(key: KeyStroke): Shortcut | null {
  if (key.repeat || key.metaKey || key.ctrlKey || key.altKey) return null;
  if (key.code === "KeyP") return { kind: "pause" };
  if (key.code === "KeyC") return { kind: "nextCamera" };
  // 1, 2, 3 on the main row or the number pad, in the order of the options menu.
  const digit = /^(?:Digit|Numpad)([1-9])$/.exec(key.code)?.[1];
  const view = digit === undefined ? undefined : CAMERA_VIEWS[Number(digit) - 1];
  return view ? { kind: "camera", view } : null;
}

/** The view after this one, back to the first after the last. */
export function nextCameraView(view: CameraView): CameraView {
  return CAMERA_VIEWS[(CAMERA_VIEWS.indexOf(view) + 1) % CAMERA_VIEWS.length] ?? view;
}
