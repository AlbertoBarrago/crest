import { BPM, LOOP_SECONDS, STEPS_PER_BAR, layOut, type Bar, type Note } from "./menuTrack";
import { createRandom } from "./random";

const TAU = Math.PI * 2;
const STEP_SECONDS = 60 / BPM / 4;
/** E1. The lead plays three octaves above, the stabs two. */
const ROOT = 41.2;
const LEAD_ROOT = ROOT * 8;
const STAB_ROOT = ROOT * 4;
/** The chord of the stabs, semitones: minor, with its seventh. */
const STAB_CHORD = [0, 7, 10, 15];

const frequency = (root: number, semitones: number): number => root * 2 ** (semitones / 12);
const clamp01 = (value: number): number => Math.min(1, Math.max(0, value));

export interface Stereo {
  left: Float32Array;
  right: Float32Array;
}

/** Rounds the corner of a sawtooth where it jumps: without it high notes whistle out of tune. */
function smoothJump(phase: number, step: number): number {
  if (phase < step) {
    const t = phase / step;
    return t + t - t * t - 1;
  }
  if (phase > 1 - step) {
    const t = (phase - 1) / step;
    return t * t + t + t + 1;
  }
  return 0;
}

function createSaw(sampleRate: number, startPhase = 0): (hertz: number) => number {
  let phase = startPhase;
  return (hertz) => {
    const step = hertz / sampleRate;
    phase += step;
    if (phase >= 1) phase -= 1;
    return 2 * phase - 1 - smoothJump(phase, step);
  };
}

/** A resonant filter that stays stable while its cutoff sweeps. `damping`: 2 is flat, near 0 it sings. */
function createFilter(sampleRate: number): (input: number, cutoff: number, damping: number) => { low: number; band: number; high: number } {
  let first = 0;
  let second = 0;
  const out = { low: 0, band: 0, high: 0 };
  return (input, cutoff, damping) => {
    const g = Math.tan((Math.PI * Math.min(cutoff, sampleRate * 0.45)) / sampleRate);
    const high = (input - (damping + g) * first - second) / (1 + g * (g + damping));
    const band = g * high + first;
    const low = g * band + second;
    first = g * high + band;
    second = g * band + low;
    out.low = low;
    out.band = band;
    out.high = high;
    return out;
  };
}

/** One hit of a drum, to be laid down wherever it is played. */
function renderHit(sampleRate: number, seconds: number, sound: (time: number) => number): Float32Array {
  const samples = new Float32Array(Math.ceil(seconds * sampleRate));
  // The last hundredth of a second fades to nothing: a tail cut short would click.
  for (let index = 0; index < samples.length; index++) {
    const time = index / sampleRate;
    samples[index] = sound(time) * Math.min(1, (seconds - time) * 100);
  }
  return samples;
}

function createDrums(sampleRate: number) {
  const random = createRandom(0x51f15e);
  const noise = (): number => random() * 2 - 1;
  const snareNoise = createFilter(sampleRate);
  const hatNoise = createFilter(sampleRate);
  const openNoise = createFilter(sampleRate);
  const crashNoise = createFilter(sampleRate);
  return {
    kick: renderHit(sampleRate, 0.3, (time) => {
      // The pitch falls from 200 Hz to 48: this is its integral.
      const turns = 48 * time + (152 / 32) * (1 - Math.exp(-32 * time));
      return Math.tanh(2.4 * Math.sin(TAU * turns) * Math.exp(-time * 9)) + noise() * 0.35 * Math.exp(-time * 420);
    }),
    snare: renderHit(sampleRate, 0.24, (time) => {
      const body = Math.sin(TAU * (188 * time + 2.2 * (1 - Math.exp(-40 * time)))) * Math.exp(-time * 24);
      const rattle = snareNoise(noise(), 1500, 1.1).high * Math.exp(-time * 17);
      return Math.tanh(1.7 * (body * 0.8 + rattle * 0.75));
    }),
    hat: renderHit(sampleRate, 0.06, (time) => hatNoise(noise(), 7800, 0.9).high * Math.exp(-time * 75)),
    openHat: renderHit(sampleRate, 0.26, (time) => openNoise(noise(), 6800, 0.9).high * Math.exp(-time * 14)),
    crash: renderHit(sampleRate, 2.2, (time) => crashNoise(noise(), 4200, 1.2).high * Math.exp(-time * 2.4)),
  };
}

/** Lays a sound down in the loop. What does not fit before the end goes on at the beginning. */
function lay(into: Float32Array, sound: Float32Array, at: number, level: number): void {
  for (let index = 0; index < sound.length; index++) {
    const place = (at + index) % into.length;
    into[place] = (into[place] ?? 0) + (sound[index] ?? 0) * level;
  }
}

/**
 * Renders the loop of the menus. It repeats without a gap: what still rings at the end rings on at the
 * beginning, and the turn is no harder than from one section to the next. Knows nothing of Web Audio and takes a second
 * or so, which is why the game does it on a worker.
 */
export function renderMenuMusic(sampleRate: number): Stereo {
  const bars = layOut();
  const length = Math.round(LOOP_SECONDS * sampleRate);
  const left = new Float32Array(length);
  const right = new Float32Array(length);
  const stepAt = (step: number): number => Math.round(step * STEP_SECONDS * sampleRate) % length;
  const barLength = STEP_SECONDS * STEPS_PER_BAR * sampleRate;
  /** The bar a sample is in, and how open the filters are there. */
  const barOf = (sample: number): Bar => bars[Math.min(bars.length - 1, Math.floor(sample / barLength))] as Bar;
  const openness = (bar: Bar, sample: number): number => {
    const within = (sample % barLength) / barLength;
    const [from, to] = bar.section.open;
    return from + (to - from) * (bar.from + (bar.to - bar.from) * within);
  };
  /** Runs through the loop, after a run-up over its end that leaves filters and echoes as the end will. */
  const RUN_UP = Math.round(barLength * 3);
  const eachSample = (render: (sample: number, bar: Bar, open: number, keep: boolean) => void): void => {
    for (let index = -RUN_UP; index < length; index++) {
      const sample = (index + length) % length;
      const bar = barOf(sample);
      render(sample, bar, openness(bar, sample), index >= 0);
    }
  };

  // Drums, and how much each kick pushes everything else down.
  const kit = createDrums(sampleRate);
  const beat = new Float32Array(length);
  const tops = new Float32Array(length);
  const crashes = new Float32Array(length);
  const duck = new Float32Array(length).fill(1);
  const dip = Math.round(0.22 * sampleRate);
  bars.forEach(({ drums, first, section }, bar) => {
    if (first && section.lead + section.stabs > 0 && section.riser === 0) lay(crashes, kit.crash, stepAt(bar * STEPS_PER_BAR), 0.3);
    for (let step = 0; step < STEPS_PER_BAR; step++) {
      // Every other sixteenth a little late: a drummer, not a clock.
      const at = stepAt(bar * STEPS_PER_BAR + step + (step % 2 === 1 ? 0.12 : 0));
      const [kick = 0, snare = 0, hat = 0, openHat = 0] = [drums.kick[step], drums.snare[step], drums.hat[step], drums.openHat[step]];
      if (kick > 0) {
        lay(beat, kit.kick, at, kick);
        for (let index = 0; index < dip; index++) {
          const place = (at + index) % length;
          duck[place] = Math.min(duck[place] ?? 1, 1 - 0.65 * kick * (1 - index / dip) ** 1.5);
        }
      }
      if (snare > 0) lay(beat, kit.snare, at, snare * 1.05);
      if (hat > 0) lay(tops, kit.hat, at, hat * 0.8);
      if (openHat > 0) lay(tops, kit.openHat, at, openHat * 0.75);
    }
  });

  /** Plays a line one note at a time, as one synth would: it answers with pitch, level and age of the note. */
  const createPlayer = (root: number, lineOf: (bar: Bar) => readonly (Note | null)[], gate: number) => {
    const glide = 1 - Math.exp(-1 / (0.018 * sampleRate));
    const state = { hertz: root, age: 0, gate: 0, accent: false };
    let seen = -1;
    let sliding = false;
    let ends = 0;
    let target = root;
    const smooth = 1 - Math.exp(-1 / (0.0025 * sampleRate));
    return (sample: number, bar: Bar) => {
      const step = Math.floor(((sample % barLength) / barLength) * STEPS_PER_BAR);
      state.age += 1 / sampleRate;
      if (step !== seen) {
        seen = step;
        const note = lineOf(bar)[step] ?? null;
        if (note) {
          target = frequency(root, note.pitch);
          if (!sliding) {
            state.hertz = target;
            state.age = 0;
            state.accent = note.accent;
          }
          ends = note.slide ? Infinity : state.age + STEP_SECONDS * gate;
        } else if (sliding) ends = 0;
        sliding = note?.slide ?? false;
      }
      state.hertz += (target - state.hertz) * glide;
      state.gate += ((state.age < ends ? 1 : 0) - state.gate) * smooth;
      return state;
    };
  };

  const bass = new Float32Array(length);
  {
    const play = createPlayer(ROOT, (bar) => bar.bass, 0.72);
    const saw = createSaw(sampleRate);
    const filter = createFilter(sampleRate);
    let subPhase = 0;
    eachSample((sample, bar, open, keep) => {
      const note = play(sample, bar);
      const envelope = Math.exp(-note.age * (note.accent ? 7 : 12));
      const cutoff = 170 * 2 ** (open * 3.5 + envelope * (note.accent ? 3.1 : 2.1));
      const voice = filter(Math.tanh(saw(note.hertz * 2) * 1.6) * note.gate, cutoff, 0.24);
      const growl = Math.tanh(voice.low * 2.4 + voice.band * 1.1);
      // The bottom is a clean sine that never leaves its octave: distortion alone would hollow it out.
      const low = note.hertz >= ROOT * 1.95 ? note.hertz / 2 : note.hertz;
      subPhase = (subPhase + low / sampleRate) % 1;
      const sub = Math.sin(TAU * subPhase) * note.gate;
      if (keep) bass[sample] = (growl * 0.5 + sub * 0.42 * clamp01(open * 2.2)) * bar.section.bass;
    });
  }

  const lead = new Float32Array(length);
  {
    const play = createPlayer(LEAD_ROOT, (bar) => bar.lead, 1.3);
    const saws = [0, 0.37, 0.71].map((phase) => createSaw(sampleRate, phase));
    const detune = [0.991, 1, 1.0105];
    const filter = createFilter(sampleRate);
    let wobble = 0;
    eachSample((sample, bar, open, keep) => {
      const note = play(sample, bar);
      if (bar.section.lead === 0 && note.gate < 1e-4) return;
      wobble = (wobble + 5.4 / sampleRate) % 1;
      const bend = 1 + 0.006 * Math.sin(TAU * wobble) * clamp01(note.age * 5);
      const sum = saws.reduce((total, saw, index) => total + saw(note.hertz * bend * (detune[index] ?? 1)), 0);
      const voice = filter(Math.tanh(sum * 1.4), 1100 * 2 ** (open * 1.6 + Math.exp(-note.age * 6)), 0.55);
      if (keep) lead[sample] = Math.tanh(voice.low * 1.2 + voice.band * 0.7) * note.gate * bar.section.lead;
    });
  }

  const stabs = new Float32Array(length);
  {
    const stab = (transpose: number): Float32Array => {
      const saws = STAB_CHORD.flatMap((note, index) =>
        [0.994, 1.006].map((detune) => ({ saw: createSaw(sampleRate, index * 0.21), hertz: frequency(STAB_ROOT, note + transpose) * detune })),
      );
      const filter = createFilter(sampleRate);
      return renderHit(sampleRate, 0.26, (time) => {
        // It falls into its pitch from just above: the hoarse attack of the old rave organs.
        const fall = 1 + 0.05 * Math.exp(-time * 60);
        const sum = saws.reduce((total, { saw, hertz }) => total + saw(hertz * fall), 0) / 3;
        const { low, band } = filter(Math.tanh(sum * 1.5), 900 + 5200 * Math.exp(-time * 13), 0.8);
        return (low + band * 0.4) * Math.exp(-time * 7);
      });
    };
    const [home, away] = [stab(0), stab(1)];
    bars.forEach(({ stabs: hits, section }, bar) =>
      hits.forEach((level, step) => {
        if (level > 0) lay(stabs, bar % 4 === 3 ? away : home, stepAt(bar * STEPS_PER_BAR + step), level * section.stabs);
      }),
    );
  }

  const siren = new Float32Array(length);
  {
    let phase = 0;
    eachSample((sample, { section }, open, keep) => {
      // A whole number of sweeps in four bars, so that the end of the loop leaves it where the beginning takes it up.
      const sweep = Math.sin((TAU * (sample % (barLength * 4)) * 4) / (barLength * 4));
      phase = (phase + 620 * 2 ** (sweep * 0.55) / sampleRate) % 1;
      if (keep) siren[sample] = Math.tanh(2 * Math.sin(TAU * phase)) * section.siren * (0.25 + 0.75 * open);
    });
  }

  // Everything together, with the echoes of what is not rhythm bouncing from side to side.
  const random = createRandom(0x2f6e2b1);
  const beatFilter = createFilter(sampleRate);
  const riserFilter = createFilter(sampleRate);
  const echoLength = Math.round(STEP_SECONDS * 3 * sampleRate);
  const echoLeft = new Float32Array(echoLength);
  const echoRight = new Float32Array(echoLength);
  let head = 0;
  let toneLeft = 0;
  let toneRight = 0;
  let level = 0;
  eachSample((sample, bar, open, keep) => {
    const at = (from: Float32Array): number => from[sample] ?? 0;
    const pushed = at(duck);
    const { section } = bar;
    // Before a drop the drums come through a wall, and the wall opens.
    const wall = section.riser > 0 ? 260 * 2 ** (open * 6.2) : 20000;
    const drummed = Math.tanh(1.3 * (at(beat) * 0.85 + at(tops)));
    const struck = section.riser > 0 ? beatFilter(drummed, wall, 0.9).low : drummed;
    const progress = bar.from + (bar.to - bar.from) * ((sample % barLength) / barLength);
    const swell = section.riser * progress ** 2.5;
    const wind = swell > 0 ? riserFilter(random() * 2 - 1, 500 * 2 ** (progress * 4), 0.35).band * swell * 0.4 : 0;

    const [leadNow, stabNow, sirenNow] = [at(lead) * 0.3, at(stabs) * 0.75, at(siren) * 0.07];
    const heardLeft = echoLeft[head] ?? 0;
    const heardRight = echoRight[head] ?? 0;
    toneLeft += (heardRight - toneLeft) * 0.35;
    toneRight += (heardLeft - toneRight) * 0.35;
    echoLeft[head] = leadNow * 0.5 + stabNow * 0.55 + sirenNow * 0.9 + toneLeft * 0.42;
    echoRight[head] = toneRight * 0.42;
    head = (head + 1) % echoLength;
    if (!keep) return;

    const middle = struck * 0.72 + at(bass) * 0.62 * pushed + at(crashes) * 0.6 + wind;
    const [air, width] = [(leadNow + stabNow + sirenNow) * (0.4 + 0.6 * pushed), 0.5 * (0.4 + 0.6 * pushed)];
    left[sample] = Math.tanh(middle + air + heardLeft * width);
    right[sample] = Math.tanh(middle + air + heardRight * width);
    level = Math.max(level, Math.abs(left[sample] ?? 0), Math.abs(right[sample] ?? 0));
  });
  for (const channel of [left, right]) for (let index = 0; index < length; index++) channel[index] = ((channel[index] ?? 0) / level) * 0.95;
  return { left, right };
}
