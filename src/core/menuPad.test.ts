import { describe, expect, it } from "vitest";
import type { GamepadLike } from "./input";
import { createMenuPad, heldCommands, type MenuCommand } from "./menuPad";

const pad = (axes: number[], ...pressed: number[]): GamepadLike => ({
  axes,
  buttons: Array.from({ length: 16 }, (_, index) => ({ pressed: pressed.includes(index), value: pressed.includes(index) ? 1 : 0 })),
});
const REST = pad([0, 0]);
const held = (state: GamepadLike, ...before: MenuCommand[]): MenuCommand[] => [...heldCommands(state, new Set(before))];

describe("heldCommands", () => {
  it("maps the bottom button to confirm, the right one to back, Start to the options and the d-pad to the four ways", () => {
    expect(held(pad([0, 0], 0))).toEqual(["confirm"]);
    expect(held(pad([0, 0], 1))).toEqual(["back"]);
    expect(held(pad([0, 0], 9))).toEqual(["options"]);
    expect([12, 13, 14, 15].flatMap((button) => held(pad([0, 0], button)))).toEqual(["up", "down", "left", "right"]);
  });

  it("maps the left stick, one way at a time", () => {
    expect(held(pad([1, 0]))).toEqual(["right"]);
    expect(held(pad([-1, 0.4]))).toEqual(["left"]);
    expect(held(pad([0.65, -0.75]))).toEqual(["up"]);
    expect(held(pad([0, 1]))).toEqual(["down"]);
    expect(held(pad([0.3, 0.3]))).toEqual([]);
  });

  it("holds a direction until the stick is well back", () => {
    expect(held(pad([0.5, 0]))).toEqual([]);
    expect(held(pad([0.5, 0]), "right")).toEqual(["right"]);
    expect(held(pad([0.3, 0]), "right")).toEqual([]);
  });

  it("ignores the triggers and the bumpers", () => {
    expect(held(pad([0, 0], 4, 5, 6, 7))).toEqual([]);
  });
});

describe("createMenuPad", () => {
  it("counts a press once, and again after it is let go", () => {
    const menu = createMenuPad();
    menu.read(REST);
    expect(menu.read(pad([1, 0]))).toEqual(["right"]);
    expect(menu.read(pad([1, 0]))).toEqual([]);
    expect(menu.read(REST)).toEqual([]);
    expect(menu.read(pad([1, 0]))).toEqual(["right"]);
  });

  it("takes no notice of what was already held at the first look", () => {
    const menu = createMenuPad();
    expect(menu.read(pad([0, 0], 0))).toEqual([]);
    expect(menu.read(pad([0, 0], 0))).toEqual([]);
    menu.read(REST);
    expect(menu.read(pad([0, 0], 0))).toEqual(["confirm"]);
  });

  it("lets a pad that was not there before give a command with its first press", () => {
    const menu = createMenuPad();
    menu.read(null);
    expect(menu.read(pad([0, 0], 13))).toEqual(["down"]);
  });
});
