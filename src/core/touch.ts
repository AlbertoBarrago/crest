/** What the right thumb rests on. Boost and drift keep the throttle down: the same thumb does both. */
export type Pedal = "throttle" | "brake" | "boost" | "drift";

/** What the fingers ask of the car at this moment. */
export interface TouchState {
  /** -1 full left, +1 full right. */
  steer: number;
  /** One for each finger on them: with two fingers two can be down. */
  pedals: ReadonlySet<Pedal>;
}

export const NO_TOUCH: TouchState = { steer: 0, pedals: new Set() };

/** Where a pedal is drawn, CSS pixels. */
export interface PedalArea {
  pedal: Pedal;
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** From where the thumb landed to full lock, CSS pixels: about a centimetre on a phone. */
export const STEER_TRAVEL = 64;
/** A thumb at rest is never quite still, CSS pixels. */
const STEER_REST = 4;
/** A thumb nobody looks at wanders: this far from a pedal it still presses it, CSS pixels. */
const PEDAL_REACH = 28;

/** The pedal under a finger, or the nearest one within reach, or null. */
export function pedalAt(areas: readonly PedalArea[], x: number, y: number): Pedal | null {
  let nearest: Pedal | null = null;
  let least = PEDAL_REACH;
  for (const { pedal, left, top, right, bottom } of areas) {
    const distance = Math.hypot(Math.max(left - x, 0, x - right), Math.max(top - y, 0, y - bottom));
    if (distance > least || (nearest !== null && distance === least)) continue;
    nearest = pedal;
    least = distance;
  }
  return nearest;
}

/** The steering of a thumb that landed at `origin` and is now at `x`. */
export function steerFromDrag(origin: number, x: number): number {
  const drag = x - origin;
  const past = Math.max(0, Math.abs(drag) - STEER_REST) / (STEER_TRAVEL - STEER_REST);
  return past === 0 ? 0 : Math.sign(drag) * Math.min(1, past);
}

/** Beyond full lock the centre comes along, so that turning back answers at once. */
export const trailOrigin = (origin: number, x: number): number => Math.min(x + STEER_TRAVEL, Math.max(x - STEER_TRAVEL, origin));

export interface TouchFingers {
  readonly state: TouchState;
  /** Centre and place of the thumb that steers, for the picture of it, or null. */
  readonly wheel: { origin: number; x: number } | null;
  /** A finger lands on the steering. The last one there steers. */
  steer(id: number, x: number): void;
  /** A finger lands on the pedals, which are here until it is lifted. */
  press(id: number, areas: readonly PedalArea[], x: number, y: number): void;
  /** A finger has moved. It goes on doing what it landed for, wherever it is, and slides from pedal to pedal. */
  move(id: number, x: number, y: number): void;
  lift(id: number): void;
  /** Lets go of everything: fingers still on the screen do nothing until they land again. */
  liftAll(): void;
}

/** Follows which finger does what. It knows nothing of the page. */
export function createTouchFingers(): TouchFingers {
  let wheel: { id: number; origin: number; x: number } | null = null;
  const feet = new Map<number, { areas: readonly PedalArea[]; pedal: Pedal | null }>();

  return {
    get state() {
      const pedals = new Set<Pedal>();
      for (const { pedal } of feet.values()) if (pedal) pedals.add(pedal);
      return { steer: wheel ? steerFromDrag(wheel.origin, wheel.x) : 0, pedals };
    },
    get wheel() {
      return wheel;
    },
    steer(id, x) {
      wheel = { id, origin: x, x };
    },
    press(id, areas, x, y) {
      feet.set(id, { areas, pedal: pedalAt(areas, x, y) });
    },
    move(id, x, y) {
      if (wheel?.id === id) wheel = { id, origin: trailOrigin(wheel.origin, x), x };
      const foot = feet.get(id);
      if (foot) foot.pedal = pedalAt(foot.areas, x, y);
    },
    lift(id) {
      if (wheel?.id === id) wheel = null;
      feet.delete(id);
    },
    liftAll() {
      wheel = null;
      feet.clear();
    },
  };
}

/** Something the player did, as far as it tells what they are playing with. */
export type Sign = { kind: "pointer"; pointerType: string } | { kind: "key"; typing: boolean } | { kind: "pad" };

/** Whether the player is using the touch screen, after this. */
export function usesTouch(before: boolean, sign: Sign): boolean {
  if (sign.kind === "pad") return false;
  // The keyboard of the phone itself, for the player's name, is no reason to think there is another.
  if (sign.kind === "key") return before && sign.typing;
  if (sign.pointerType === "touch") return true;
  return sign.pointerType === "mouse" ? false : before;
}
