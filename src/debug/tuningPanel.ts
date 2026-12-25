import GUI from "three/addons/libs/lil-gui.module.min.js";
import type { SoundSettings } from "../audio/engineSound";
import type { VehicleTuning } from "../vehicle/tuning";

/**
 * Live editor for the handling and sound parameters. It writes straight into `tuning` and `sound`,
 * which the vehicle and the engine sound read on every tick, so a change is felt immediately.
 * Chassis and wheel geometry are left out: they are baked into the rigid body at creation.
 */
export function createTuningPanel(tuning: VehicleTuning, sound: SoundSettings): GUI {
  const gui = new GUI({ title: "Handling" });

  const suspension = gui.addFolder("Suspension");
  suspension.add(tuning.suspension, "restLength", 0.15, 0.5, 0.01);
  suspension.add(tuning.suspension, "maxTravel", 0.05, 0.4, 0.01);
  suspension.add(tuning.suspension, "stiffness", 10, 120, 1);
  suspension.add(tuning.suspension, "compressionDamping", 0.5, 12, 0.1);
  suspension.add(tuning.suspension, "relaxationDamping", 0.5, 12, 0.1);

  const grip = gui.addFolder("Grip");
  grip.add(tuning.grip, "front", 0.5, 4, 0.05);
  grip.add(tuning.grip, "rear", 0.5, 4, 0.05);
  grip.add(tuning.grip, "rearHandbrake", 0.2, 2, 0.05);

  const tyres = gui.addFolder("Tyres");
  tyres.add(tuning.tyres, "frontGrip", 0.5, 3, 0.05);
  tyres.add(tuning.tyres, "rearGrip", 0.5, 3, 0.05);
  tyres.add(tuning.tyres, "peakSlipAngle", 0.04, 0.25, 0.005);
  tyres.add(tuning.tyres, "slideGrip", 0.5, 1, 0.01);
  tyres.add(tuning.tyres, "slideFadeAngles", 0.5, 5, 0.1);
  tyres.add(tuning.tyres, "minGripUnderLoad", 0.2, 1, 0.01);
  tyres.add(tuning.tyres, "minDriveWhileSliding", 0, 1, 0.01);
  tyres.add(tuning.tyres, "speedLoad", 0, 10, 0.1);

  const engine = gui.addFolder("Engine");
  engine.add(tuning.engine, "maxForce", 4000, 26000, 100);
  engine.add(tuning.engine, "topSpeed", 30, 110, 1);
  engine.add(tuning.engine, "launchRpm", 1500, 7000, 100);
  engine.add(tuning.engine, "shiftSeconds", 0, 0.4, 0.01);
  engine.add(tuning.engine, "reverseForce", 1000, 8000, 100);
  engine.add(tuning.engine, "reverseTopSpeed", 4, 30, 1);

  const brakes = gui.addFolder("Brakes");
  brakes.add(tuning.brakes, "force", 4000, 30000, 500);
  brakes.add(tuning.brakes, "frontBias", 0.4, 0.95, 0.01);
  brakes.add(tuning.brakes, "coastForce", 0, 3000, 50);
  brakes.add(tuning.brakes, "handbrakeForce", 2000, 15000, 500);

  const boost = gui.addFolder("Boost");
  boost.add(tuning.boost, "force", 2000, 20000, 500);
  boost.add(tuning.boost, "topSpeedFactor", 1, 1.6, 0.01);
  boost.add(tuning.boost, "fullBurnSeconds", 1, 8, 0.1);
  boost.add(tuning.boost, "airGainPerSecond", 0, 1, 0.01);
  boost.add(tuning.boost, "driftGainPerSecond", 0, 1, 0.01);
  boost.add(tuning.boost, "cleanLandingGain", 0, 0.5, 0.01);

  const air = gui.addFolder("Air control");
  air.add(tuning.air, "pitchTorque", 0, 8000, 100);
  air.add(tuning.air, "yawTorque", 0, 8000, 100);

  const drift = gui.addFolder("Drift");
  drift.add(tuning.drift, "maxAngle", 0.2, 1.1, 0.01);
  drift.add(tuning.drift, "neutralAngle", 0, 1, 0.01);
  drift.add(tuning.drift, "rearGripPower", 0.3, 2, 0.05);
  drift.add(tuning.drift, "rearGripLift", 0.5, 3, 0.05);
  drift.add(tuning.drift, "frontGrip", 0.5, 3, 0.05);
  drift.add(tuning.drift, "push", 0, 15000, 250);
  drift.add(tuning.drift, "pushAtAngle", 0, 2, 0.05);
  drift.add(tuning.drift, "steerLock", 1, 2.5, 0.05);
  drift.add(tuning.drift, "angleStiffness", 5000, 80000, 1000);
  drift.add(tuning.drift, "angleDamping", 2000, 40000, 500);
  drift.add(tuning.drift, "minSpeed", 5, 30, 1);
  drift.add(tuning.drift, "entryAngle", 0.1, 0.8, 0.01);

  const steering = gui.addFolder("Steering");
  steering.add(tuning.steering, "maxAngle", 0.2, 0.8, 0.01);
  steering.add(tuning.steering, "lockMargin", 0.5, 3, 0.05);
  steering.add(tuning.steering, "secondsToLock", 0.05, 0.8, 0.01);
  steering.add(tuning.steering, "secondsToLockPerSpeed", 0, 0.04, 0.001);
  steering.add(tuning.steering, "returnFactor", 1, 4, 0.1);

  const aero = gui.addFolder("Aero");
  aero.add(tuning.aero, "drag", 0, 1.5, 0.01);
  aero.add(tuning.aero, "downforce", 0, 4, 0.05);
  aero.add(tuning.aero, "airAngularDamping", 0, 4, 0.1);

  const audio = gui.addFolder("Sound");
  audio.add(sound, "volume", 0, 1, 0.01);
  audio.add(sound, "pitch", 0.5, 1.6, 0.01);
  audio.add(sound, "drive", 0, 1.5, 0.01);
  audio.add(sound, "brightness", 0, 1.5, 0.01);
  audio.add(sound, "breath", 0, 1.5, 0.01);

  gui.close();
  return gui;
}
