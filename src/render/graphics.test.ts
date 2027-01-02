import { describe, expect, it } from "vitest";
import { graphicsFor, thin } from "./graphics";

const COMPUTER = { touchOnly: false, screenWidth: 1512, screenHeight: 982 };
const PHONE = { touchOnly: true, screenWidth: 390, screenHeight: 844 };

describe("the graphics of a device", () => {
  it("on a computer are the ones the game has always had", () => {
    expect(graphicsFor(COMPUTER)).toEqual({
      scene: { msaaSamples: 4, fullTreeDistance: 100, treeShadowReach: 140, tufts: 1 },
      quality: {
        high: { pixelRatio: 1.5, shadowMapSize: 4096, mirror: true },
        low: { pixelRatio: 1, shadowMapSize: 2048, mirror: true },
      },
    });
  });

  it("are lighter on a phone, whichever way it is held, and not on a small window or a tablet", () => {
    const full = graphicsFor(COMPUTER);
    expect(graphicsFor(PHONE)).not.toBe(full);
    expect(graphicsFor({ ...PHONE, screenWidth: 932, screenHeight: 430 })).toBe(graphicsFor(PHONE));
    expect(graphicsFor({ ...PHONE, touchOnly: false })).toBe(full);
    expect(graphicsFor({ touchOnly: true, screenWidth: 820, screenHeight: 1180 })).toBe(full);
  });

  it("never cost more on a phone, and less on low than on high", () => {
    const [phone, full] = [graphicsFor(PHONE), graphicsFor(COMPUTER)];
    for (const quality of ["high", "low"] as const) {
      expect(phone.quality[quality].pixelRatio).toBeLessThanOrEqual(full.quality[quality].pixelRatio);
      expect(phone.quality[quality].shadowMapSize).toBeLessThanOrEqual(full.quality[quality].shadowMapSize);
    }
    expect(phone.quality.low.pixelRatio).toBeLessThan(phone.quality.high.pixelRatio);
  });
});

describe("thin", () => {
  it("keeps all of it, or a share spread along it", () => {
    const items = Array.from({ length: 100 }, (_, index) => index);
    expect(thin(items, 1)).toEqual(items);
    expect(thin(items, 0)).toEqual([]);
    const half = thin(items, 0.5);
    expect(half).toHaveLength(50);
    expect(half.slice(0, 3)).toEqual([1, 3, 5]);
  });
});
