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

const gearLabel = (gear: number): string => (gear < 0 ? "R" : gear.toString());

/** Binds the HUD markup in index.html. The bars move by transform only, which costs no layout. */
export function createHud(root: ParentNode): Hud {
  const speed = requireElement(root, "#speed");
  const gear = requireElement(root, "#gear");
  const revs = requireElement(root, "#revs-fill");
  const boost = requireElement(root, "#boost-fill");
  const boostMeter = requireElement(root, "#boost");

  const setText = (element: HTMLElement, text: string): void => {
    if (element.textContent !== text) element.textContent = text;
  };

  return {
    update(pose, redlineRpm) {
      const revFraction = Math.min(1, pose.rpm / redlineRpm);
      setText(speed, Math.round(Math.abs(pose.speed) * MS_TO_KMH).toString());
      setText(gear, gearLabel(pose.gear));
      revs.style.transform = `scaleX(${revFraction.toFixed(3)})`;
      revs.classList.toggle("warning", revFraction >= REV_WARNING_AT);
      boost.style.transform = `scaleX(${pose.boostCharge.toFixed(3)})`;
      boostMeter.classList.toggle("active", pose.boosting);
      boostMeter.setAttribute("aria-valuenow", Math.round(pose.boostCharge * 100).toString());
    },
  };
}
