import { describe, expect, it } from "vitest";
import {
  NEUTRAL_INPUT,
  createInputSource,
  driveInputFromGamepad,
  driveInputFromKeys,
  mergeDriveInputs,
  withoutHeld,
  type GamepadLike,
} from "./input";

const pad = (axes: number[], buttons: Record<number, number> = {}): GamepadLike => ({
  axes,
  buttons: Array.from({ length: 16 }, (_, index) => {
    const value = buttons[index] ?? 0;
    return { pressed: value > 0, value };
  }),
});

describe("driveInputFromKeys", () => {
  it("accelerates on W and on the up arrow", () => {
    expect(driveInputFromKeys(new Set(["KeyW"])).throttle).toBe(1);
    expect(driveInputFromKeys(new Set(["ArrowUp"])).throttle).toBe(1);
  });

  it("maps WASD and arrows to the same commands", () => {
    expect(driveInputFromKeys(new Set(["KeyW", "KeyD"]))).toEqual(
      driveInputFromKeys(new Set(["ArrowUp", "ArrowRight"])),
    );
  });

  it("steers right with positive values and left with negative ones", () => {
    expect(driveInputFromKeys(new Set(["KeyD"])).steer).toBe(1);
    expect(driveInputFromKeys(new Set(["KeyA"])).steer).toBe(-1);
  });

  it("cancels opposite steering keys", () => {
    expect(driveInputFromKeys(new Set(["KeyA", "KeyD"])).steer).toBe(0);
  });

  it("brakes on S and on the down arrow", () => {
    expect(driveInputFromKeys(new Set(["KeyS"])).brake).toBe(1);
    expect(driveInputFromKeys(new Set(["ArrowDown"])).brake).toBe(1);
  });

  it("steers left on the left arrow", () => {
    expect(driveInputFromKeys(new Set(["ArrowLeft"])).steer).toBe(-1);
  });

  it("is neutral with no key pressed", () => {
    expect(driveInputFromKeys(new Set())).toEqual(NEUTRAL_INPUT);
  });

  it("fires boost on either shift key", () => {
    expect(driveInputFromKeys(new Set(["ShiftLeft"])).boost).toBe(true);
    expect(driveInputFromKeys(new Set(["ShiftRight"])).boost).toBe(true);
  });

  it("lowers the nose on E and raises it on Q", () => {
    expect(driveInputFromKeys(new Set(["KeyE"])).pitch).toBe(1);
    expect(driveInputFromKeys(new Set(["KeyQ"])).pitch).toBe(-1);
  });

  it("reports the handbrake on space", () => {
    expect(driveInputFromKeys(new Set(["Space"])).handbrake).toBe(true);
  });
});

describe("driveInputFromGamepad", () => {
  it("ignores stick drift inside the deadzone", () => {
    expect(driveInputFromGamepad(pad([0.08])).steer).toBe(0);
  });

  it("still reaches full lock at the end of the stick travel", () => {
    expect(driveInputFromGamepad(pad([-1])).steer).toBeCloseTo(-1);
  });

  it("steers right when the stick is pushed right", () => {
    expect(driveInputFromGamepad(pad([0.6])).steer).toBeGreaterThan(0.4);
  });

  it("reports the handbrake on the bottom face button", () => {
    expect(driveInputFromGamepad(pad([0], { 0: 1 })).handbrake).toBe(true);
    expect(driveInputFromGamepad(pad([0])).handbrake).toBe(false);
  });

  it("fires boost on the right bumper", () => {
    expect(driveInputFromGamepad(pad([0], { 5: 1 })).boost).toBe(true);
  });

  it("lowers the nose when the stick is pushed forward", () => {
    expect(driveInputFromGamepad(pad([0, -1])).pitch).toBeCloseTo(1);
    expect(driveInputFromGamepad(pad([0, 1])).pitch).toBeCloseTo(-1);
  });

  it("reads analog throttle and brake from the triggers, in proportion", () => {
    const input = driveInputFromGamepad(pad([0], { 6: 0.25, 7: 0.6 }));
    expect(input.throttle).toBeGreaterThan(0.5);
    expect(input.throttle).toBeLessThan(0.65);
    expect(input.brake).toBeGreaterThan(0.15);
    expect(input.brake).toBeLessThan(0.3);
    expect(driveInputFromGamepad(pad([0], { 6: 1, 7: 1 })).throttle).toBeCloseTo(1);
  });

  it("ignores a trigger that rests slightly off zero", () => {
    const input = driveInputFromGamepad(pad([0], { 6: 0.02 }));
    expect(input.brake).toBe(0);
  });
});

describe("mergeDriveInputs", () => {
  it("lets either device drive, taking the stronger command per channel", () => {
    const keyboard = driveInputFromKeys(new Set(["KeyW"]));
    const gamepad = driveInputFromGamepad(pad([-0.9], { 6: 0.4 }));

    const merged = mergeDriveInputs(keyboard, gamepad);

    expect(merged.throttle).toBe(1);
    expect(merged.brake).toBeGreaterThan(0.3);
    expect(merged.brake).toBeLessThanOrEqual(0.4);
    expect(merged.steer).toBeLessThan(-0.8);
  });
});

describe("looking back", () => {
  const LOOK_BACK_BUTTON = 2;
  /** The little of a window the input source uses. */
  const createPage = () => {
    const pads: (GamepadLike & { mapping: string })[] = [];
    const page = Object.assign(new EventTarget(), { navigator: { getGamepads: () => pads } });
    const key = (type: "keydown" | "keyup", code: string): void => {
      page.dispatchEvent(Object.assign(new Event(type), { code, repeat: false, metaKey: false, ctrlKey: false, altKey: false }));
    };
    return { page, pads, key, input: createInputSource(page as unknown as Window) };
  };

  it("lasts while the key is held, and does not reach the car", () => {
    const { key, input } = createPage();
    expect(input.lookingBack()).toBe(false);
    key("keydown", "KeyV");
    expect(input.lookingBack()).toBe(true);
    expect(input.read()).toEqual(NEUTRAL_INPUT);
    key("keyup", "KeyV");
    expect(input.lookingBack()).toBe(false);
  });

  it("ends when the page loses the focus or Cmd goes down, which hide the release of the key", () => {
    const { page, key, input } = createPage();
    key("keydown", "KeyV");
    page.dispatchEvent(new Event("blur"));
    expect(input.lookingBack()).toBe(false);
    key("keydown", "KeyV");
    key("keydown", "MetaLeft");
    expect(input.lookingBack()).toBe(false);
  });

  it("works from a gamepad", () => {
    const { pads, input } = createPage();
    pads.push({ ...pad([0, 0], { [LOOK_BACK_BUTTON]: 1 }), mapping: "standard" });
    expect(input.lookingBack()).toBe(true);
  });
});

describe("keys pressed in a menu", () => {
  it("do not drive, and still work the menu", () => {
    const page = Object.assign(new EventTarget(), { navigator: { getGamepads: () => [] } });
    const input = createInputSource(page as unknown as Window);
    const press = (inDialog: boolean): Event => {
      const event = Object.assign(new Event("keydown", { cancelable: true }), { code: "Space", repeat: false });
      Object.defineProperty(event, "target", { value: { closest: () => (inDialog ? {} : null) } });
      page.dispatchEvent(event);
      return event;
    };
    expect(press(true).defaultPrevented).toBe(false);
    expect(input.read()).toEqual(NEUTRAL_INPUT);
    expect(press(false).defaultPrevented).toBe(true);
    expect(input.read().handbrake).toBe(true);
  });
});

describe("withoutHeld", () => {
  it("ignores a button pressed in a menu until it is let go, and only that one", () => {
    const held = new Set([0]);
    const starting = driveInputFromGamepad(withoutHeld(pad([0, 0], { 0: 1, 7: 1 }), held));
    expect(starting.handbrake).toBe(false);
    expect(starting.throttle).toBe(1);

    withoutHeld(pad([0, 0]), held);
    expect(driveInputFromGamepad(withoutHeld(pad([0, 0], { 0: 1 }), held)).handbrake).toBe(true);
  });
});
