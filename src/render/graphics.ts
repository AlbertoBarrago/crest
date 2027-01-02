import type { GraphicsQuality } from "../settings/settings";

/** What the picture may cost, for each choice of the player. It changes while the game runs. */
export interface QualityBudget {
  /** Device pixels drawn per CSS pixel, at most. */
  pixelRatio: number;
  /** Side of the shadow map, pixels. It is drawn again at every picture. */
  shadowMapSize: number;
  /** Whether the view from on board has its mirror: the scene drawn a second time. */
  mirror: boolean;
}

/** What is built once, when the page loads, whatever the player chooses afterwards. */
export interface SceneBudget {
  /** Of the target the scene is drawn into, which has sixteen bits a channel. */
  msaaSamples: number;
  /** Trees closer than this are drawn in full wherever they stand, metres. */
  fullTreeDistance: number;
  /** How far towards the sun, and away from it, a tree still throws its shadow, metres. */
  treeShadowReach: number;
  /** Share of the tufts of grass that is planted, 0 to 1. */
  tufts: number;
}

export interface GraphicsBudget {
  scene: SceneBudget;
  quality: Record<GraphicsQuality, QualityBudget>;
}

/** What the page can tell of the device it is on. */
export interface Device {
  /** The main way to point is a finger, and nothing hovers. */
  touchOnly: boolean;
  /** Of the whole screen, CSS pixels. */
  screenWidth: number;
  screenHeight: number;
}

/** Shorter side of the screen up to which it is a phone, CSS pixels. Tablets are beyond it. */
const PHONE_SIDE = 540;

const COMPUTER: GraphicsBudget = {
  scene: { msaaSamples: 4, fullTreeDistance: 100, treeShadowReach: 140, tufts: 1 },
  quality: {
    // With the multisampling, 1.5 is hard to tell from the full 2 of a dense display, and it draws little more than half the pixels.
    high: { pixelRatio: 1.5, shadowMapSize: 4096, mirror: true },
    low: { pixelRatio: 1, shadowMapSize: 2048, mirror: true },
  },
};

/**
 * A phone has a small screen and a small graphics chip with slow memory. What costs the same however
 * small the screen is comes down first: the shadow map, and the trees in full, which are drawn twice,
 * in it and in the picture, and are not culled.
 */
const PHONE: GraphicsBudget = {
  scene: {
    msaaSamples: 2,
    fullTreeDistance: 60,
    // The sun is so low that a tree of 12 m throws 62 m of shadow. Further off than this, with the margin
    // of `trees.ts` on top, it ends well short of the car: only shadows far down the road are lost.
    treeShadowReach: 95,
    tufts: 0.5,
  },
  quality: {
    // No smaller map even on low: with texels this large and a sun this low the ground would shade itself in stripes.
    high: { pixelRatio: 1.25, shadowMapSize: 2048, mirror: true },
    low: { pixelRatio: 1, shadowMapSize: 2048, mirror: false },
  },
};

/** The budget for a device. The player's own choice of quality is made within it. */
export function graphicsFor({ touchOnly, screenWidth, screenHeight }: Device): GraphicsBudget {
  return touchOnly && Math.min(screenWidth, screenHeight) <= PHONE_SIDE ? PHONE : COMPUTER;
}

/** The device this page is on. */
export const readDevice = (window: Window): Device => ({
  touchOnly: window.matchMedia("(hover: none) and (pointer: coarse)").matches,
  screenWidth: window.screen.width,
  screenHeight: window.screen.height,
});

/** This share of a list, evenly spread along it. */
export const thin = <T>(items: readonly T[], share: number): T[] =>
  items.filter((_, index) => Math.floor((index + 1) * share) > Math.floor(index * share));
