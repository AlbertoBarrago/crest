import { describe, expect, it } from "vitest";
import { NEUTRAL_INPUT, createInputSource, driveInputFromTouch, isPadInUse } from "./input";
import { NO_TOUCH, STEER_TRAVEL, createTouchFingers, pedalAt, steerFromDrag, usesTouch, type PedalArea, type TouchState } from "./touch";

const PEDALS: PedalArea[] = [
  { pedal: "drift", left: 0, top: 0, right: 80, bottom: 70 },
  { pedal: "boost", left: 90, top: 0, right: 190, bottom: 70 },
  { pedal: "brake", left: 0, top: 80, right: 80, bottom: 180 },
  { pedal: "throttle", left: 90, top: 80, right: 190, bottom: 180 },
];
const ON = { drift: [40, 35], boost: [140, 35], brake: [40, 130], throttle: [140, 130] } as const;

describe("steering with a thumb", () => {
  it("is in proportion to the drag, right positive, and stops at full lock", () => {
    expect(steerFromDrag(100, 100 + STEER_TRAVEL / 2)).toBeGreaterThan(0.4);
    expect(steerFromDrag(100, 100 + STEER_TRAVEL / 2)).toBeLessThan(0.5);
    expect(steerFromDrag(100, 100 - STEER_TRAVEL)).toBe(-1);
    expect(steerFromDrag(100, 500)).toBe(1);
  });

  it("is straight where the thumb lands, and while it only trembles", () => {
    const fingers = createTouchFingers();
    fingers.steer(1, 37);
    expect(fingers.state.steer).toBe(0);
    fingers.move(1, 40, 0);
    expect(fingers.state.steer).toBe(0);
  });

  it("answers at once when turning back from far beyond full lock", () => {
    const fingers = createTouchFingers();
    fingers.steer(1, 100);
    fingers.move(1, 400, 0);
    expect(fingers.state.steer).toBe(1);
    fingers.move(1, 400 - STEER_TRAVEL, 0);
    expect(fingers.state.steer).toBe(0);
    fingers.move(1, 400 - STEER_TRAVEL * 2, 0);
    expect(fingers.state.steer).toBe(-1);
  });
});

describe("pedals", () => {
  it("are found under the finger, and a little way off", () => {
    for (const [pedal, [x, y]] of Object.entries(ON)) expect(pedalAt(PEDALS, x, y)).toBe(pedal);
    expect(pedalAt(PEDALS, 205, 190)).toBe("throttle");
    expect(pedalAt(PEDALS, 87, 130)).toBe("throttle");
    expect(pedalAt(PEDALS, 300, 130)).toBeNull();
  });

  it("change as a finger slides, and let go when it slides off them", () => {
    const fingers = createTouchFingers();
    fingers.press(1, PEDALS, ...ON.throttle);
    expect([...fingers.state.pedals]).toEqual(["throttle"]);
    fingers.move(1, ...ON.boost);
    expect([...fingers.state.pedals]).toEqual(["boost"]);
    fingers.move(1, 140, -200);
    expect(fingers.state.pedals.size).toBe(0);
    fingers.move(1, ...ON.brake);
    expect([...fingers.state.pedals]).toEqual(["brake"]);
  });
});

describe("fingers together", () => {
  it("steer, accelerate and boost at once, each until it is lifted", () => {
    const fingers = createTouchFingers();
    fingers.steer(1, 100);
    fingers.press(2, PEDALS, ...ON.throttle);
    fingers.press(3, PEDALS, ...ON.boost);
    fingers.move(1, 0, 0);
    expect(driveInputFromTouch(fingers.state)).toEqual({ ...NEUTRAL_INPUT, steer: -1, throttle: 1, boost: true });
    fingers.lift(3);
    fingers.lift(1);
    expect(driveInputFromTouch(fingers.state)).toEqual({ ...NEUTRAL_INPUT, throttle: 1 });
    fingers.lift(2);
    expect(driveInputFromTouch(fingers.state)).toEqual(NEUTRAL_INPUT);
  });

  it("let go of everything at once, and one still down does nothing until it lands again", () => {
    const fingers = createTouchFingers();
    fingers.steer(1, 100);
    fingers.press(2, PEDALS, ...ON.throttle);
    fingers.liftAll();
    fingers.move(1, 0, 0);
    fingers.move(2, ...ON.boost);
    expect(fingers.state).toEqual(NO_TOUCH);
    expect(fingers.wheel).toBeNull();
  });

  it("leave the steering to the last one that landed there", () => {
    const fingers = createTouchFingers();
    fingers.steer(1, 100);
    fingers.steer(2, 200);
    fingers.move(1, 0, 0);
    expect(fingers.state.steer).toBe(0);
    fingers.lift(1);
    fingers.move(2, 300, 0);
    expect(fingers.state.steer).toBe(1);
  });
});

describe("the touch screen as a device", () => {
  const command = (...pedals: TouchState["pedals"] extends ReadonlySet<infer P> ? P[] : never) =>
    driveInputFromTouch({ steer: 0, pedals: new Set(pedals) });

  it("keeps the throttle down with boost and with the handbrake, which one thumb has to do alone", () => {
    expect(command("boost")).toEqual({ ...NEUTRAL_INPUT, throttle: 1, boost: true });
    expect(command("drift")).toEqual({ ...NEUTRAL_INPUT, throttle: 1, handbrake: true });
    expect(command("brake")).toEqual({ ...NEUTRAL_INPUT, brake: 1 });
  });

  it("drives beside the keyboard, and asks for a reset once", () => {
    const page = Object.assign(new EventTarget(), { navigator: {} });
    let touch: TouchState = { steer: 0.5, pedals: new Set(["throttle"]) };
    const input = createInputSource(page as unknown as Window, () => touch);
    expect(input.read()).toEqual({ ...NEUTRAL_INPUT, steer: 0.5, throttle: 1 });
    touch = NO_TOUCH;
    expect(input.read()).toEqual(NEUTRAL_INPUT);
    input.requestReset();
    expect(input.consumeReset()).toBe(true);
    expect(input.consumeReset()).toBe(false);
  });
});

describe("what the player is playing with", () => {
  it("is the screen from the first touch to a key, a gamepad or a mouse", () => {
    expect(usesTouch(false, { kind: "pointer", pointerType: "touch" })).toBe(true);
    expect(usesTouch(false, { kind: "pointer", pointerType: "mouse" })).toBe(false);
    expect(usesTouch(true, { kind: "pointer", pointerType: "mouse" })).toBe(false);
    expect(usesTouch(true, { kind: "key", typing: false })).toBe(false);
    expect(usesTouch(true, { kind: "pad" })).toBe(false);
  });

  it("is still the screen while a name is typed on it", () => {
    expect(usesTouch(true, { kind: "key", typing: true })).toBe(true);
    expect(usesTouch(false, { kind: "key", typing: true })).toBe(false);
  });

  it("is not a gamepad that lies there", () => {
    const pad = (x: number, trigger: number) => ({ axes: [x, 0], buttons: [{ pressed: trigger > 0, value: trigger }] });
    expect(isPadInUse(pad(0.15, 0.02))).toBe(false);
    expect(isPadInUse(pad(0.8, 0))).toBe(true);
    expect(isPadInUse(pad(0, 1))).toBe(true);
  });
});
