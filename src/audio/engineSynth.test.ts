import { describe, expect, it } from "vitest";
import { type EngineControls, EngineSynth } from "./engineSynth";
import { V12, type EngineNote } from "./engineTuning";
import { CARS } from "../vehicle/cars";

const SAMPLE_RATE = 48000;
/** What the audio thread asks for at a time. */
const BLOCK = 128;

/** `seconds` of the engine, with the controls looked up at each block. */
function play(seconds: number, at: (time: number) => Pick<EngineControls, "rpm" | "load">, note: EngineNote = V12, redline = 7800): Float32Array {
  const synth = new EngineSynth(SAMPLE_RATE, note);
  const blocks = Math.ceil((seconds * SAMPLE_RATE) / BLOCK);
  const sound = new Float32Array(blocks * BLOCK);
  for (let block = 0; block < blocks; block++) {
    const { rpm, load } = at((block * BLOCK) / SAMPLE_RATE);
    const controls = { rpm, load, revs: rpm / redline, drive: 1, brightness: 1, breath: 1 };
    synth.render(sound.subarray(block * BLOCK, (block + 1) * BLOCK), controls);
  }
  return sound;
}

const power = (sound: Float32Array): number => sound.reduce((sum, sample) => sum + sample * sample, 0) / sound.length;

/** Share of the power that is left after taking the difference of neighbours: grows with brightness. */
const treble = (sound: Float32Array): number =>
  power(sound.map((sample, index) => sample - (sound[index - 1] ?? sample))) / power(sound);

/** How alike the sound is to itself `lag` samples later: 1 is a perfect loop. */
function likeness(sound: Float32Array, lag: number): number {
  let product = 0;
  for (let index = 0; index + lag < sound.length; index++) product += (sound[index] ?? 0) * (sound[index + lag] ?? 0);
  return product / ((sound.length - lag) * power(sound));
}

describe("engine synth", () => {
  const steady = (rpm: number, load: number): Float32Array =>
    play(2, () => ({ rpm, load })).subarray(SAMPLE_RATE);

  it("stays within range through a full sweep with the throttle slammed open and shut", () => {
    const sound = play(6, (time) => ({
      rpm: 1000 + 6800 * Math.abs(Math.sin(time)),
      load: time % 0.5 < 0.25 ? 1 : 0,
    }));
    expect(sound.every((sample) => Number.isFinite(sample) && Math.abs(sample) < 1.5)).toBe(true);
  });

  it("is louder and brighter under load", () => {
    const open = steady(5000, 1);
    const closed = steady(5000, 0);
    expect(power(open)).toBeGreaterThan(power(closed) * 4);
    expect(treble(open)).toBeGreaterThan(treble(closed) * 1.5);
  });

  it("is still an engine at work when the car turns it with the throttle shut, and quiet at idle", () => {
    const coasting = power(steady(6500, 0));
    expect(coasting).toBeGreaterThan(power(steady(6500, 1)) * 0.1);
    expect(coasting).toBeGreaterThan(power(steady(1000, 0)) * 2);
  });

  it("never repeats a cycle exactly, yet keeps its note", () => {
    const rpm = 4500;
    const cycle = Math.round((SAMPLE_RATE * 120) / (rpm * V12.revScale));
    const alike = likeness(steady(rpm, 1), cycle);
    expect(alike).toBeGreaterThan(0.3);
    expect(alike).toBeLessThan(0.98);
  });
});

describe.each(Object.values(CARS))("the engine of the $name", ({ engineNote, tuning }) => {
  const { idleRpm, redlineRpm } = tuning.engine;
  const at = (revs: number, load: number): Float32Array =>
    play(2, () => ({ rpm: revs * redlineRpm, load }), engineNote, redlineRpm).subarray(SAMPLE_RATE);

  it("stays within range from idle to the redline, with the throttle slammed open and shut", () => {
    const sweep = (time: number): number => idleRpm + (redlineRpm - idleRpm) * Math.abs(Math.sin(time));
    const sound = play(6, (time) => ({ rpm: sweep(time), load: time % 0.5 < 0.25 ? 1 : 0 }), engineNote, redlineRpm);
    expect(sound.every((sample) => Number.isFinite(sample) && Math.abs(sample) < 1.5)).toBe(true);
  });

  it("is louder and brighter under load", () => {
    expect(power(at(0.65, 1))).toBeGreaterThan(power(at(0.65, 0)) * 4);
    expect(treble(at(0.65, 1))).toBeGreaterThan(treble(at(0.65, 0)) * 1.5);
  });

  it("is about as loud as the others, flat out", () => {
    const reference = play(2, () => ({ rpm: 0.8 * 7800, load: 1 })).subarray(SAMPLE_RATE);
    const ratio = power(at(0.8, 1)) / power(reference);
    expect(ratio).toBeGreaterThan(0.6);
    expect(ratio).toBeLessThan(1.6);
  });
});

it("gives the prototype a brighter engine than the supercar, and the GT a darker one", () => {
  const [v10, v12, v8] = [CARS.skylance, CARS.emberline, CARS.grimwald].map(({ engineNote, tuning }) => {
    const { redlineRpm } = tuning.engine;
    return treble(play(2, () => ({ rpm: 0.8 * redlineRpm, load: 1 }), engineNote, redlineRpm).subarray(SAMPLE_RATE));
  });
  expect(v10).toBeGreaterThan(v12! * 1.3);
  expect(v8).toBeLessThan(v12! * 0.8);
});
