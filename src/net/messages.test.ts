import { describe, expect, it } from "vitest";
import { MAX_NAME_LENGTH, ROOM_CODE, cleanName, createRoomCode, parseClientMessage, parseServerMessage, type ClientMessage, type ServerMessage } from "./messages";
import { decodePose, encodePose } from "./poseCodec";
import { CAR_BYTE, POSE_BYTES } from "./poseFrame";
import { drivingPose } from "./testPose";

describe("pose codec", () => {
  const update = { car: 4, time: 1_798_000_000.567, progress: 712.25, pose: drivingPose() };

  it("brings a pose back as it was, within what can be seen", () => {
    const message = encodePose(update);
    expect(message.byteLength).toBe(POSE_BYTES);
    const back = decodePose(message);
    if (!back) throw new Error("The pose was not read");
    expect(back.car).toBe(4);
    expect(back.time).toBe(update.time);
    expect(back.progress).toBe(712.25);
    const { position, rotation, wheels, ...rest } = back.pose;
    const sent = update.pose;
    for (const axis of ["x", "y", "z"] as const) expect(position[axis]).toBeCloseTo(sent.position[axis], 3);
    for (const axis of ["x", "y", "z", "w"] as const) expect(rotation[axis]).toBeCloseTo(sent.rotation[axis], 3);
    wheels.forEach((wheel, index) => {
      expect(wheel.suspensionLength).toBeCloseTo(sent.wheels[index]!.suspensionLength, 3);
      expect(wheel.steering).toBeCloseTo(sent.wheels[index]!.steering, 3);
      expect(wheel.spin).toBeCloseTo(sent.wheels[index]!.spin, 2);
      expect(wheel.inContact).toBe(sent.wheels[index]!.inContact);
    });
    for (const [field, value] of Object.entries(rest)) {
      const original = sent[field as keyof typeof rest];
      if (typeof value === "number") expect(Math.abs(value - Number(original)), field).toBeLessThan(0.006);
      else expect(value, field).toBe(original);
    }
  });

  it("carries reverse, and values beyond what fits without turning them round", () => {
    const back = decodePose(encodePose({ ...update, pose: drivingPose({ gear: -1, speed: -900, landings: 65_537 }) }));
    expect(back?.pose.gear).toBe(-1);
    expect(back?.pose.speed).toBeLessThan(-300);
    expect(back?.pose.landings).toBe(1);
  });

  it("lets the server say whose car it is", () => {
    const message = encodePose(update);
    new Uint8Array(message)[CAR_BYTE] = 2;
    expect(decodePose(message)?.car).toBe(2);
  });

  it("refuses what is not a pose", () => {
    expect(decodePose(new ArrayBuffer(0))).toBeNull();
    expect(decodePose(new ArrayBuffer(POSE_BYTES))).toBeNull();
    expect(decodePose(encodePose(update).slice(1))).toBeNull();
    expect(decodePose(encodePose({ ...update, pose: drivingPose({ position: { x: Number.NaN, y: 0, z: 0 } }) }))).toBeNull();
    expect(decodePose(encodePose({ ...update, pose: drivingPose({ position: { x: 0, y: 1e9, z: 0 } }) }))).toBeNull();
    expect(decodePose(encodePose({ ...update, pose: drivingPose({ rotation: { x: 0, y: 0, z: 0, w: 0 } }) }))).toBeNull();
    expect(decodePose(encodePose({ ...update, pose: drivingPose({ gear: 100 }) }))).toBeNull();
    expect(decodePose(encodePose({ ...update, time: Number.NaN }))).toBeNull();
    expect(decodePose(encodePose({ ...update, progress: Infinity }))).toBeNull();
    const badSpin = drivingPose();
    badSpin.wheels[3]!.spin = Infinity;
    expect(decodePose(encodePose({ ...update, pose: badSpin }))).toBeNull();
  });
});

describe("messages", () => {
  it.each<ClientMessage>([
    { kind: "hello", version: 1, name: "Alberto", track: "galewind", car: null },
    { kind: "hello", version: 1, name: "Alberto", track: "galewind", car: 3 },
    { kind: "track", track: "thornknot" },
    { kind: "ready", ready: true },
    { kind: "ping", sent: 12.5 },
    { kind: "finish", seconds: 118.25 },
  ])("from a player: $kind", (message) => {
    expect(parseClientMessage(JSON.stringify(message))).toEqual(message);
  });

  it.each<ServerMessage>([
    { kind: "welcome", car: 5 },
    { kind: "refused", reason: "full" },
    { kind: "elsewhere", track: "thornknot" },
    { kind: "players", players: [{ car: 0, name: "Ada", ready: true }, { car: 3, name: "Zoë", ready: false }], racing: false, host: 3 },
    { kind: "start", at: 90 },
    { kind: "pong", sent: 12.5, now: 88 },
    { kind: "finish", car: 1, seconds: 118.25 },
  ])("from the server: $kind", (message) => {
    expect(parseServerMessage(JSON.stringify(message))).toEqual(message);
  });

  it.each([
    "",
    "null",
    "[]",
    "{",
    '{"kind":"dance"}',
    '{"kind":"hello","version":1,"name":"  "}',
    '{"kind":"hello","name":"Ada"}',
    '{"kind":"ready","ready":"yes"}',
    '{"kind":"ping","sent":-1}',
    '{"kind":"ping","sent":1e999}',
    '{"kind":"finish"}',
    `{"kind":"ping","sent":1,"more":"${"x".repeat(3000)}"}`,
  ])("refuses from a player: %s", (text) => {
    expect(parseClientMessage(text)).toBeNull();
  });

  it.each([
    '{"kind":"welcome","car":6}',
    '{"kind":"welcome","car":1.5}',
    '{"kind":"refused","reason":"because"}',
    '{"kind":"elsewhere","track":"../nowhere"}',
    '{"kind":"players","players":{}}',
    '{"kind":"players","players":[null]}',
    '{"kind":"players","racing":false,"players":[{"car":0,"name":"A","ready":true},{"car":0,"name":"B","ready":true}]}',
    '{"kind":"start","at":null}',
  ])("refuses from the server: %s", (text) => {
    expect(parseServerMessage(text)).toBeNull();
  });

  it("makes room codes that are valid and never the same", () => {
    const codes = Array.from({ length: 200 }, () => createRoomCode((bytes) => crypto.getRandomValues(bytes)));
    for (const code of codes) expect(code).toMatch(ROOM_CODE);
    expect(new Set(codes).size).toBe(200);
    expect("abc/../").not.toMatch(ROOM_CODE);
  });

  it("makes names fit to be shown", () => {
    expect(cleanName("  Ada\n\tLovelace ")).toBe("Ada Lovelace");
    expect(cleanName("A\u202Eda\u200B")).toBe("A da");
    expect(cleanName("🏎️".repeat(20))?.length).toBeLessThanOrEqual(MAX_NAME_LENGTH * 2);
    expect(cleanName("\u200B")).toBeNull();
    expect(cleanName(7)).toBeNull();
  });
});

describe("the first message of a player", () => {
  it("is understood from an older game too, which does not say its track", () => {
    const old = { kind: "hello", version: 1, name: "Ada" };
    expect(parseClientMessage(JSON.stringify(old))).toEqual({ ...old, track: null, car: null });
    expect(parseClientMessage(JSON.stringify({ ...old, track: "<b>", car: 9 }))).toEqual({ ...old, track: null, car: null });
  });
});

describe("the list of players", () => {
  it("is understood from an older server too, which does not say who the host is", () => {
    const old = { kind: "players", players: [], racing: false };
    expect(parseServerMessage(JSON.stringify(old))).toEqual({ ...old, host: null });
  });
});
