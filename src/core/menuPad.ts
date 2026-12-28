import type { GamepadLike } from "./input";

/** What a gamepad can ask of a menu. */
export type MenuCommand = "up" | "down" | "left" | "right" | "confirm" | "back" | "options";

/** Something on screen that a gamepad can move about. */
export interface PadScreen {
  readonly open: boolean;
  /** Does what the command means here, if anything. */
  obey(command: MenuCommand): void;
}

/** Standard gamepad mapping indices (https://w3c.github.io/gamepad/#remapping). */
const BUTTONS: readonly [MenuCommand, number][] = [
  ["confirm", 0],
  ["back", 1],
  ["options", 9],
  ["up", 12],
  ["down", 13],
  ["left", 14],
  ["right", 15],
];
/** How far the stick goes to count, and how far back to count as let go: at one threshold it would flicker. */
const STICK_ON = 0.6;
const STICK_OFF = 0.35;

/** The commands held down on a pad. `before` is what was held at the previous look. */
export function heldCommands(pad: GamepadLike, before: ReadonlySet<MenuCommand>): ReadonlySet<MenuCommand> {
  const held = new Set<MenuCommand>();
  for (const [command, index] of BUTTONS) if (pad.buttons[index]?.pressed) held.add(command);
  const [x, y] = [pad.axes[0] ?? 0, pad.axes[1] ?? 0];
  const push = (command: MenuCommand, along: number, across: number): void => {
    // The stick points one way at a time: a diagonal must not do two things.
    if (along > (before.has(command) ? STICK_OFF : STICK_ON) && along >= Math.abs(across)) held.add(command);
  };
  push("left", -x, y);
  push("right", x, y);
  push("up", -y, x);
  push("down", y, x);
  return held;
}

export interface MenuPad {
  /**
   * The commands given since the last look: each press counts once, however long it lasts. Call at
   * every frame, menus or not: what was already held when one opens was pressed for something else.
   */
  read(pad: GamepadLike | null): MenuCommand[];
}

export function createMenuPad(): MenuPad {
  let held: ReadonlySet<MenuCommand> = new Set();
  let first = true;
  return {
    read(pad) {
      const before = held;
      held = pad ? heldCommands(pad, before) : new Set();
      if (first) {
        first = false;
        return [];
      }
      return [...held].filter((command) => !before.has(command));
    },
  };
}
