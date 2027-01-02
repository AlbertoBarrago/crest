import { NO_TOUCH, type Pedal, type TouchState } from "./touch";

/**
 * Device-independent driving command for one simulation tick.
 * It is the only thing the vehicle knows about the player.
 */
export interface DriveInput {
  /** -1 full left, +1 full right. */
  steer: number;
  /** 0..1 */
  throttle: number;
  /** 0..1. Acts as reverse when the car is stopped. */
  brake: number;
  handbrake: boolean;
  boost: boolean;
  /** Attitude control while airborne: -1 nose up, +1 nose down. */
  pitch: number;
  /** The gearbox is out of gear: the throttle revs the engine and moves nothing. */
  outOfGear?: boolean;
}

export const NEUTRAL_INPUT: DriveInput = {
  steer: 0,
  throttle: 0,
  brake: 0,
  handbrake: false,
  boost: false,
  pitch: 0,
};

/** What is left of a command while the starting lights hold the car: the throttle, with no gear in. */
export const heldOnGrid = ({ throttle }: DriveInput): DriveInput => ({ ...NEUTRAL_INPUT, throttle, handbrake: true, outOfGear: true });

/** The subset of the Gamepad API the mapping needs, so it can be tested without a browser. */
export interface GamepadLike {
  axes: readonly number[];
  buttons: readonly { pressed: boolean; value: number }[];
}

const STICK_DEADZONE = 0.12;
/** Worn triggers rest slightly above zero, and a ghost of brake would cut the throttle. */
const TRIGGER_DEADZONE = 0.05;

/** Standard gamepad mapping indices (https://w3c.github.io/gamepad/#remapping). */
const PAD = { handbrake: 0, boost: 5, brakeTrigger: 6, throttleTrigger: 7, reset: 3, lookBack: 2 } as const;

const KEYS = {
  left: ["KeyA", "ArrowLeft"],
  right: ["KeyD", "ArrowRight"],
  throttle: ["KeyW", "ArrowUp"],
  brake: ["KeyS", "ArrowDown"],
  handbrake: ["Space"],
  boost: ["ShiftLeft", "ShiftRight"],
  noseUp: ["KeyQ"],
  noseDown: ["KeyE"],
  reset: ["KeyR"],
  lookBack: ["KeyV"],
} as const;

const anyPressed = (pressed: ReadonlySet<string>, codes: readonly string[]): boolean =>
  codes.some((code) => pressed.has(code));

/** Maps the set of pressed `KeyboardEvent.code` values to a driving command. */
export function driveInputFromKeys(pressed: ReadonlySet<string>): DriveInput {
  const left = anyPressed(pressed, KEYS.left) ? 1 : 0;
  const right = anyPressed(pressed, KEYS.right) ? 1 : 0;
  return {
    steer: right - left,
    throttle: anyPressed(pressed, KEYS.throttle) ? 1 : 0,
    brake: anyPressed(pressed, KEYS.brake) ? 1 : 0,
    handbrake: anyPressed(pressed, KEYS.handbrake),
    boost: anyPressed(pressed, KEYS.boost),
    pitch: (anyPressed(pressed, KEYS.noseDown) ? 1 : 0) - (anyPressed(pressed, KEYS.noseUp) ? 1 : 0),
  };
}

/** Removes drift around the rest position and rescales so the output still reaches full travel. */
function applyDeadzone(value: number, deadzone = STICK_DEADZONE): number {
  const magnitude = Math.abs(value);
  if (magnitude < deadzone) return 0;
  return (Math.sign(value) * (magnitude - deadzone)) / (1 - deadzone);
}

/**
 * Maps a standard-layout gamepad to a driving command: left stick, triggers, bottom face button
 * for the handbrake and right bumper for boost. Pushing the stick forward (negative Y) lowers the nose.
 */
export function driveInputFromGamepad(pad: GamepadLike): DriveInput {
  return {
    steer: applyDeadzone(pad.axes[0] ?? 0),
    throttle: applyDeadzone(pad.buttons[PAD.throttleTrigger]?.value ?? 0, TRIGGER_DEADZONE),
    brake: applyDeadzone(pad.buttons[PAD.brakeTrigger]?.value ?? 0, TRIGGER_DEADZONE),
    handbrake: pad.buttons[PAD.handbrake]?.pressed ?? false,
    boost: pad.buttons[PAD.boost]?.pressed ?? false,
    pitch: -applyDeadzone(pad.axes[1] ?? 0),
  };
}

/** How far the stick has to go to tell a hand on the gamepad from a worn one lying there. */
const PAD_IN_HAND = 0.5;

/** Whether somebody is using this gamepad. */
export const isPadInUse = (pad: GamepadLike): boolean =>
  pad.buttons.some(({ value }) => value > TRIGGER_DEADZONE) || pad.axes.slice(0, 2).some((axis) => Math.abs(axis) > PAD_IN_HAND);

/** What each pedal on the screen does. */
const TOUCH_PEDALS: Record<Pedal, Partial<DriveInput>> = {
  throttle: { throttle: 1 },
  brake: { brake: 1 },
  boost: { throttle: 1, boost: true },
  drift: { throttle: 1, handbrake: true },
};

/** Maps the fingers on the screen to a driving command. */
export function driveInputFromTouch({ steer, pedals }: TouchState): DriveInput {
  const down = [...pedals].map((pedal): DriveInput => ({ ...NEUTRAL_INPUT, ...TOUCH_PEDALS[pedal] }));
  return down.reduce(mergeDriveInputs, { ...NEUTRAL_INPUT, steer });
}

/** Combines two devices so either can drive: the stronger command wins on each channel. */
export function mergeDriveInputs(a: DriveInput, b: DriveInput): DriveInput {
  return {
    steer: Math.abs(a.steer) >= Math.abs(b.steer) ? a.steer : b.steer,
    throttle: Math.max(a.throttle, b.throttle),
    brake: Math.max(a.brake, b.brake),
    handbrake: a.handbrake || b.handbrake,
    boost: a.boost || b.boost,
    pitch: Math.abs(a.pitch) >= Math.abs(b.pitch) ? a.pitch : b.pitch,
  };
}

/**
 * The pad with the buttons in `held` let go. Those that really have been are taken out of `held`:
 * the next press of them counts.
 */
export function withoutHeld(pad: GamepadLike, held: Set<number>): GamepadLike {
  for (const index of held) if (!pad.buttons[index]?.pressed) held.delete(index);
  if (held.size === 0) return pad;
  return { axes: pad.axes, buttons: pad.buttons.map((button, index) => (held.has(index) ? { pressed: false, value: 0 } : button)) };
}

export interface InputSource {
  /** Samples keyboard, gamepad and touch screen. Call once per simulation tick. */
  read(): DriveInput;
  /** True once per reset request (edge-triggered). */
  consumeReset(): boolean;
  /** Asks for a reset, as the key does: for a control on the screen. */
  requestReset(): void;
  /** True while the player holds the control that looks behind. It is about the view, not the car. */
  lookingBack(): boolean;
  /** The gamepad as it is now, for the menus, or null without one. */
  gamepad(): GamepadLike | null;
  /**
   * The buttons held now do nothing until they are let go: they were pressed for a menu, not for the
   * car. The triggers are not menu buttons: a foot already down on the throttle counts.
   */
  ignoreHeldButtons(): void;
  dispose(): void;
}

const isInDialog = (target: EventTarget | null): boolean =>
  target !== null && "closest" in target && (target as Element).closest("dialog") !== null;

/** Tracks keyboard state on `target` and polls the first connected gamepad, and the touch screen through `touch`. */
export function createInputSource(target: Window, touch: () => TouchState = () => NO_TOUCH): InputSource {
  const pressed = new Set<string>();
  let resetRequested = false;
  let padResetHeld = false;
  /** Indices of the gamepad buttons to ignore until they are let go. */
  const heldButtons = new Set<number>();

  const handledCodes = new Set<string>(Object.values(KEYS).flat());
  const commandKeys = new Set(["MetaLeft", "MetaRight"]);

  const onKeyDown = (event: KeyboardEvent): void => {
    // macOS sends no keyup for a key released while Cmd is held: drop everything when Cmd goes
    // down, or a driving key held at that moment would stay pressed.
    if (commandKeys.has(event.code)) pressed.clear();
    if (!handledCodes.has(event.code)) return;
    // In a menu Space presses the button in focus and the arrows change a choice.
    if (isInDialog(event.target)) return;
    // Leave browser shortcuts alone (Cmd+R must reload, not reset the car). Tracking them would
    // also leave keys stuck: macOS sends no keyup for a letter released while Cmd is held.
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    // Arrow keys and space would otherwise scroll the page.
    event.preventDefault();
    if (!event.repeat && anyPressed(new Set([event.code]), KEYS.reset)) resetRequested = true;
    pressed.add(event.code);
  };
  const onKeyUp = (event: KeyboardEvent): void => {
    pressed.delete(event.code);
  };
  // Keys released while the window is unfocused never fire keyup: drop them all.
  const onBlur = (): void => pressed.clear();

  target.addEventListener("keydown", onKeyDown);
  target.addEventListener("keyup", onKeyUp);
  target.addEventListener("blur", onBlur);

  let gamepadsAvailable = typeof target.navigator.getGamepads === "function";

  // Only the standard layout: on other devices (wheels, flight sticks) the same indices mean
  // something else and an idle axis could hold the throttle or the brake.
  const firstGamepad = (): Gamepad | null => {
    if (!gamepadsAvailable) return null;
    try {
      return target.navigator.getGamepads().find((pad) => pad?.mapping === "standard") ?? null;
    } catch (error) {
      // A Permissions Policy can block the API with a SecurityError. The keyboard must keep working.
      gamepadsAvailable = false;
      console.warn("Gamepad input is unavailable, continuing with the keyboard only", error);
      return null;
    }
  };

  const drivingPad = (): GamepadLike | null => {
    const pad = firstGamepad();
    return pad && withoutHeld(pad, heldButtons);
  };

  return {
    read() {
      const byHand = mergeDriveInputs(driveInputFromKeys(pressed), driveInputFromTouch(touch()));
      const pad = drivingPad();
      if (!pad) {
        // A pad unplugged with the button down must not swallow the next press.
        padResetHeld = false;
        return byHand;
      }

      const padReset = pad.buttons[PAD.reset]?.pressed ?? false;
      if (padReset && !padResetHeld) resetRequested = true;
      padResetHeld = padReset;

      return mergeDriveInputs(byHand, driveInputFromGamepad(pad));
    },
    consumeReset() {
      const requested = resetRequested;
      resetRequested = false;
      return requested;
    },
    requestReset() {
      resetRequested = true;
    },
    lookingBack() {
      return anyPressed(pressed, KEYS.lookBack) || (drivingPad()?.buttons[PAD.lookBack]?.pressed ?? false);
    },
    gamepad: firstGamepad,
    ignoreHeldButtons() {
      firstGamepad()?.buttons.forEach(({ pressed: down }, index) => {
        if (down && index !== PAD.throttleTrigger && index !== PAD.brakeTrigger) heldButtons.add(index);
      });
    },
    dispose() {
      target.removeEventListener("keydown", onKeyDown);
      target.removeEventListener("keyup", onKeyUp);
      target.removeEventListener("blur", onBlur);
    },
  };
}
