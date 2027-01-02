import type { VehiclePose } from "../vehicle/vehicle";

export interface Hud {
  /** Shows the car's state. `redlineRpm` scales the rev bar. */
  update(pose: VehiclePose, redlineRpm: number): void;
}

const MS_TO_KMH = 3.6;
/** Fraction of the rev range above which the bar turns red, as a shift cue. */
const REV_WARNING_AT = 0.9;

function requireElement(root: ParentNode, selector: string): HTMLElement {
  const element = root.querySelector<HTMLElement>(selector);
  if (!element) throw new Error(`Missing HUD element "${selector}" in index.html`);
  return element;
}

const gearLabel = (gear: number): string => (gear < 0 ? "R" : gear === 0 ? "N" : gear.toString());
/** A gear going in: the letter jumps out and settles. */
const SHIFT_KEYFRAMES: Keyframe[] = [
  { transform: "scale(1.7)", color: "#fff" },
  { transform: "scale(1)", color: "#ffd166" },
];
const SHIFT_MILLISECONDS = 220;

/**
 * Binds the HUD markup in index.html, for a car with this many forward gears. The bars move by
 * transform only, which costs no layout.
 */
export function createHud(root: Document, gearCount: number): Hud {
  const speed = requireElement(root, "#speed");
  const gear = requireElement(root, "#gear");
  const revs = requireElement(root, "#revs-fill");
  const boost = requireElement(root, "#boost-fill");
  const boostMeter = requireElement(root, "#boost");

  const setText = (element: HTMLElement, text: string): void => {
    if (element.textContent !== text) element.textContent = text;
  };

  const ladder = requireElement(root, "#gears");
  const rungs = new Map<number, HTMLElement>();
  for (let index = -1; index <= gearCount; index++) {
    const rung = root.createElement("span");
    rung.textContent = gearLabel(index);
    rungs.set(index, rung);
  }
  ladder.replaceChildren(...rungs.values());
  const calm = window.matchMedia("(prefers-reduced-motion: reduce)");
  let shownGear: number | null = null;
  const showGear = (next: number): void => {
    if (next === shownGear) return;
    setText(gear, gearLabel(next));
    for (const [index, rung] of rungs) rung.classList.toggle("in", index === next);
    if (shownGear !== null && !calm.matches) gear.animate(SHIFT_KEYFRAMES, { duration: SHIFT_MILLISECONDS, easing: "ease-out" });
    shownGear = next;
  };

  return {
    update(pose, redlineRpm) {
      const revFraction = Math.min(1, pose.rpm / redlineRpm);
      setText(speed, Math.round(Math.abs(pose.speed) * MS_TO_KMH).toString());
      showGear(pose.gear);
      revs.style.transform = `scaleX(${revFraction.toFixed(3)})`;
      revs.classList.toggle("warning", revFraction >= REV_WARNING_AT);
      boost.style.transform = `scaleX(${pose.boostCharge.toFixed(3)})`;
      boostMeter.classList.toggle("active", pose.boosting);
      boostMeter.setAttribute("aria-valuenow", Math.round(pose.boostCharge * 100).toString());
    },
  };
}
