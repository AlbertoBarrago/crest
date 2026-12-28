import { describe, expect, it } from "vitest";
import { parseRoomReturn } from "./roomReturn";

describe("the way back to a room", () => {
  const stored = { code: "abcdefg", car: 2, at: 1000 };

  it("is good for that room, for a moment", () => {
    expect(parseRoomReturn(stored, "abcdefg", 5000)).toEqual({ code: "abcdefg", car: 2 });
    expect(parseRoomReturn(stored, "gfedcba", 5000)).toBeNull();
    expect(parseRoomReturn(stored, "abcdefg", 60_000)).toBeNull();
    expect(parseRoomReturn(stored, "abcdefg", 0)).toBeNull();
  });

  it("does without a car, or with one that makes no sense", () => {
    for (const car of [null, 9, -1, 1.5, "2"]) expect(parseRoomReturn({ ...stored, car }, "abcdefg", 5000)).toEqual({ code: "abcdefg", car: null });
    for (const broken of [null, 3, "x", {}, { code: "abcdefg" }]) expect(parseRoomReturn(broken, "abcdefg", 5000)).toBeNull();
  });
});
