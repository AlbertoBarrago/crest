import type { VehiclePose, WheelPose } from "../vehicle/vehicle";

/** A car's pose at a moment of the room's clock, as it travels between players. */
export interface PoseUpdate {
  /** Which car of the room. The server writes it over whatever the sender put there. */
  car: number;
  /** Seconds on the room's clock (see `clock.ts`). */
  time: number;
  /** How far into the race the car is, as in `RaceCar.progress`: the others need not work it out from where it is. */
  progress: number;
  pose: VehiclePose;
}

/** First byte of a binary message, to tell this one from any added later. */
const POSE_KIND = 1;
/** Where the car's number is, for the server to fill in without decoding the rest. */
export const CAR_BYTE = 1;
const WHEELS = 4;
export const POSE_BYTES = 85;

/** No track reaches this far from the origin, metres: a position beyond it is not a position. */
const MAX_COORDINATE = 10_000;
const MAX_GEAR = 12;
/** No race is this long, stations. */
const MAX_PROGRESS = 100_000;
const UNIT = 32_767;
/** Steps per unit of the quantities sent as whole numbers. */
const FINE = 10_000;
const HUNDREDTHS = 100;
const BYTE = 255;

const FLAGS = { boosting: 1, drifting: 2, airborne: 4 } as const;
/** The bits of the wheels in contact come after the flags. */
const FIRST_WHEEL_BIT = 3;

/** Writes or reads one field after another, so that the two directions cannot disagree on where each one is. */
class Cursor {
  private at = 0;
  constructor(private readonly view: DataView) {}
  private next(size: number): number {
    this.at += size;
    return this.at - size;
  }
  private static whole(value: number, low: number, high: number): number {
    return Math.min(high, Math.max(low, Math.round(value)));
  }
  putU8(value: number): void {
    this.view.setUint8(this.next(1), Cursor.whole(value, 0, 0xff));
  }
  putI8(value: number): void {
    this.view.setInt8(this.next(1), Cursor.whole(value, -0x80, 0x7f));
  }
  putU16(value: number): void {
    this.view.setUint16(this.next(2), Cursor.whole(value, 0, 0xffff));
  }
  putI16(value: number): void {
    this.view.setInt16(this.next(2), Cursor.whole(value, -0x8000, 0x7fff));
  }
  putF64(value: number): void {
    this.view.setFloat64(this.next(8), value);
  }
  putF32(value: number): void {
    this.view.setFloat32(this.next(4), value);
  }
  u8 = (): number => this.view.getUint8(this.next(1));
  i8 = (): number => this.view.getInt8(this.next(1));
  u16 = (): number => this.view.getUint16(this.next(2));
  i16 = (): number => this.view.getInt16(this.next(2));
  f64 = (): number => this.view.getFloat64(this.next(8));
  f32 = (): number => this.view.getFloat32(this.next(4));
}

/** Whether a binary message looks like a pose: all the server needs to know to pass it on. */
export const isPoseMessage = (message: ArrayBuffer): boolean =>
  message.byteLength === POSE_BYTES && new Uint8Array(message)[0] === POSE_KIND;

/** Packs a pose into a tenth of its size as text. What is lost is too small to see. */
export function encodePose({ car, time, progress, pose }: PoseUpdate): ArrayBuffer {
  const buffer = new ArrayBuffer(POSE_BYTES);
  const to = new Cursor(new DataView(buffer));
  to.putU8(POSE_KIND);
  to.putU8(car);
  // Whole: speeds are worked out from the difference between two of these.
  to.putF64(time);
  to.putF32(progress);
  for (const value of [pose.position.x, pose.position.y, pose.position.z]) to.putF32(value);
  for (const value of [pose.rotation.x, pose.rotation.y, pose.rotation.z, pose.rotation.w]) to.putI16(value * UNIT);
  to.putI16(pose.speed * HUNDREDTHS);
  to.putU16(pose.rpm);
  to.putI8(pose.gear);
  to.putU8(pose.throttle * BYTE);
  to.putU8(pose.braking * BYTE);
  to.putU8(pose.boostCharge * BYTE);
  to.putI16(pose.longAccel * HUNDREDTHS);
  to.putI16(pose.latAccel * HUNDREDTHS);
  to.putU16(pose.slip * HUNDREDTHS);
  let flags = 0;
  if (pose.boosting) flags |= FLAGS.boosting;
  if (pose.drifting) flags |= FLAGS.drifting;
  if (pose.airborne) flags |= FLAGS.airborne;
  pose.wheels.forEach(({ inContact }, wheel) => {
    if (inContact) flags |= 1 << (FIRST_WHEEL_BIT + wheel);
  });
  to.putU8(flags);
  // Only a change of the count matters, so it may go round.
  to.putU16(pose.landings & 0xffff);
  to.putU16(pose.landingImpact * HUNDREDTHS);
  for (let index = 0; index < WHEELS; index++) {
    const wheel = pose.wheels[index];
    to.putU16((wheel?.suspensionLength ?? 0) * FINE);
    to.putI16((wheel?.steering ?? 0) * FINE);
    to.putF32(wheel?.spin ?? 0);
  }
  return buffer;
}

/**
 * Unpacks a pose, or returns null for anything that is not one. It comes from another player's
 * machine: nothing in it may reach the game without having been checked.
 */
export function decodePose(message: ArrayBuffer): PoseUpdate | null {
  if (!isPoseMessage(message)) return null;
  const from = new Cursor(new DataView(message));
  from.u8();
  const car = from.u8();
  const time = from.f64();
  const progress = from.f32();
  // Written so that NaN fails too.
  if (!(time >= 0 && time < Number.MAX_SAFE_INTEGER) || !(Math.abs(progress) <= MAX_PROGRESS)) return null;
  const position = { x: from.f32(), y: from.f32(), z: from.f32() };
  if (!Object.values(position).every((value) => Math.abs(value) <= MAX_COORDINATE)) return null;
  const [x, y, z, w] = [from.i16(), from.i16(), from.i16(), from.i16()];
  const norm = Math.hypot(x, y, z, w);
  if (norm < UNIT / 2) return null;
  const speed = from.i16() / HUNDREDTHS;
  const rpm = from.u16();
  const gear = from.i8();
  if (gear < -1 || gear > MAX_GEAR) return null;
  const [throttle, braking, boostCharge] = [from.u8() / BYTE, from.u8() / BYTE, from.u8() / BYTE];
  const [longAccel, latAccel, slip] = [from.i16() / HUNDREDTHS, from.i16() / HUNDREDTHS, from.u16() / HUNDREDTHS];
  const flags = from.u8();
  const landings = from.u16();
  const landingImpact = from.u16() / HUNDREDTHS;
  const wheels = Array.from({ length: WHEELS }, (_, wheel): WheelPose => ({
    suspensionLength: from.u16() / FINE,
    steering: from.i16() / FINE,
    spin: from.f32(),
    inContact: (flags & (1 << (FIRST_WHEEL_BIT + wheel))) !== 0,
  }));
  if (!wheels.every(({ spin }) => Number.isFinite(spin))) return null;

  return {
    car,
    time,
    progress,
    pose: {
      position,
      rotation: { x: x / norm, y: y / norm, z: z / norm, w: w / norm },
      wheels,
      speed,
      rpm,
      gear,
      throttle,
      braking,
      boosting: (flags & FLAGS.boosting) !== 0,
      boostCharge,
      longAccel,
      latAccel,
      slip,
      drifting: (flags & FLAGS.drifting) !== 0,
      airborne: (flags & FLAGS.airborne) !== 0,
      landings,
      landingImpact,
    },
  };
}
