import type { VehiclePose } from "../vehicle/vehicle";

/** Knobs of the synthesised car sound. The debug panel edits this object live. */
export interface SoundSettings {
  /** Overall level, 0..1. */
  volume: number;
  /** Multiplier on the engine note: below 1 sounds like a bigger, lazier engine. */
  pitch: number;
  /** How hard the engine tone is driven into distortion at full throttle: the rasp. */
  drive: number;
  /** How far the tone opens up with throttle and revs: the bark. */
  brightness: number;
  /** Level of the pulsing air noise under throttle: intake and exhaust breath. */
  breath: number;
}

export const DEFAULT_SOUND: SoundSettings = { volume: 0.5, pitch: 1, drive: 1, brightness: 0.8, breath: 0.6 };

export interface EngineSound {
  /**
   * Starts audio output. Browsers only allow it from inside a user gesture, so call this from a
   * key or pointer handler. Safe to call repeatedly.
   */
  unlock(): void;
  /** Follows the car's state. Does nothing until `unlock` has succeeded. */
  update(pose: VehiclePose, redlineRpm: number): void;
  /** Silences everything until the next `unlock`. Use when the page is hidden. */
  pause(): void;
}

/** Seconds for a parameter to move most of the way to its target: hides the 60 Hz stepping. */
const GLIDE = 0.05;
/**
 * Cylinders of the imaginary engine. A four-stroke fires each cylinder once every two turns, so
 * the note sits at this harmonic of the two-turn cycle. Six keeps the idle audible on small
 * speakers (50 Hz) and the redline below a whine (390 Hz).
 */
const CYLINDERS = 6;
/** Harmonics of the two-turn cycle in the engine wave. Enough to keep an idle from sounding hollow. */
const HARMONICS = 72;
/**
 * Fixed resonances of the exhaust and body, Hz. They do not move with the revs, and that is what
 * makes a rising engine note sound like an engine and not like a synthesiser sweep: the source
 * slides through a filter that stays put.
 */
const RESONANCES = [
  { frequency: 95, q: 1.6, level: 1 },
  { frequency: 230, q: 2.2, level: 0.85 },
  { frequency: 510, q: 2.6, level: 0.7 },
  { frequency: 1350, q: 2.2, level: 0.6 },
  { frequency: 2700, q: 2.4, level: 0.4 },
] as const;
/** Share of the unfiltered engine wave mixed in with the resonances. */
const DRY_LEVEL = 0.25;

/** m/s of sideways slide where the tyres start to squeal, and where they are at full volume. */
const SQUEAL_FROM = 3;
const SQUEAL_FULL = 10;
/** m/s of landing speed that gives a full-volume thump. */
const THUMP_FULL = 9;

/** Fixed-seed generator: the sound is the same on every run. */
function createRandom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

/**
 * One two-turn cycle of the engine as a harmonic series. The firing harmonics carry the note;
 * the half and third orders between them, with scattered phases, are the unevenness between
 * cylinders that gives an engine its growl. A plain sawtooth has none of that.
 */
function createEngineWave(context: BaseAudioContext): PeriodicWave {
  const random = createRandom(0x51f15e);
  const real = new Float32Array(HARMONICS + 1);
  const imaginary = new Float32Array(HARMONICS + 1);
  for (let harmonic = 1; harmonic <= HARMONICS; harmonic++) {
    const order = harmonic / CYLINDERS;
    const weight = harmonic % CYLINDERS === 0 ? 1 : harmonic % (CYLINDERS / 2) === 0 ? 0.5 : 0.2;
    // Below the firing note only a faint rumble; above it the series rolls off gently.
    const amplitude = order < 1 ? weight * 0.5 : weight / order ** 0.55;
    const phase = random() * Math.PI * 2;
    real[harmonic] = amplitude * Math.cos(phase);
    imaginary[harmonic] = amplitude * Math.sin(phase);
  }
  return context.createPeriodicWave(real, imaginary);
}

/** Soft clipping curve: adds the rasp of an engine under load without hard digital edges. */
function createDriveCurve(): Float32Array<ArrayBuffer> {
  const samples = 1024;
  const curve = new Float32Array(samples);
  for (let index = 0; index < samples; index++) {
    const x = (index / (samples - 1)) * 2 - 1;
    curve[index] = Math.tanh(x * 2.5);
  }
  return curve;
}

function createNoiseBuffer(context: BaseAudioContext): AudioBuffer {
  const random = createRandom(0x9e3779b9);
  const buffer = context.createBuffer(1, context.sampleRate * 2, context.sampleRate);
  const samples = buffer.getChannelData(0);
  for (let index = 0; index < samples.length; index++) samples[index] = random() * 2 - 1;
  return buffer;
}

interface Voices {
  context: AudioContext;
  master: GainNode;
  /** The engine wave, at the two-turn cycle frequency. */
  engine: OscillatorNode;
  /** Level into the distortion: more throttle, more rasp. */
  engineDrive: GainNode;
  engineTone: BiquadFilterNode;
  engineGain: GainNode;
  /** Sine at the firing frequency that chops the air noise into pulses. */
  pulse: OscillatorNode;
  breathTone: BiquadFilterNode;
  breathGain: GainNode;
  squealGain: GainNode;
  boostGain: GainNode;
}

/**
 * Builds the whole graph once:
 *   engine wave -> drive -> soft clip -> fixed resonances (+ dry) -> low-pass -> engine gain
 *   noise -> band-pass -> pulsed by the firing frequency -> breath gain
 *   noise -> band-pass ~1.4 kHz -> squeal gain
 *   noise -> high-pass -> boost gain
 * all into one master gain.
 */
function createVoices(): Voices {
  const context = new AudioContext();
  const master = context.createGain();
  master.gain.value = 0;
  // Catches the peaks when engine, boost and squeal stack up, instead of clipping.
  const limiter = context.createDynamicsCompressor();
  limiter.threshold.value = -10;
  limiter.ratio.value = 8;
  master.connect(limiter).connect(context.destination);

  const engine = context.createOscillator();
  engine.setPeriodicWave(createEngineWave(context));
  const engineDrive = context.createGain();
  const clip = context.createWaveShaper();
  clip.curve = createDriveCurve();
  clip.oversample = "2x";
  const engineTone = context.createBiquadFilter();
  engineTone.type = "lowpass";
  engineTone.Q.value = 0.7;
  const engineGain = context.createGain();
  engineGain.gain.value = 0;

  engine.connect(engineDrive).connect(clip);
  const dry = context.createGain();
  dry.gain.value = DRY_LEVEL;
  clip.connect(dry).connect(engineTone);
  for (const { frequency, q, level } of RESONANCES) {
    const resonance = context.createBiquadFilter();
    resonance.type = "bandpass";
    resonance.frequency.value = frequency;
    resonance.Q.value = q;
    const resonanceLevel = context.createGain();
    resonanceLevel.gain.value = level;
    clip.connect(resonance).connect(resonanceLevel).connect(engineTone);
  }
  engineTone.connect(engineGain).connect(master);

  const noise = context.createBufferSource();
  noise.buffer = createNoiseBuffer(context);
  noise.loop = true;

  const breathTone = context.createBiquadFilter();
  breathTone.type = "bandpass";
  breathTone.Q.value = 0.8;
  const breathPulse = context.createGain();
  // The gain swings between 0 and 1 at the firing rate, so the noise comes in one puff per firing.
  // Centred on zero it would swing negative, and inverted noise sounds the same: two puffs.
  breathPulse.gain.value = 0.5;
  const pulse = context.createOscillator();
  const pulseDepth = context.createGain();
  pulseDepth.gain.value = 0.5;
  pulse.connect(pulseDepth).connect(breathPulse.gain);
  const breathGain = context.createGain();
  breathGain.gain.value = 0;
  noise.connect(breathTone).connect(breathPulse).connect(breathGain).connect(master);

  const squealTone = context.createBiquadFilter();
  squealTone.type = "bandpass";
  squealTone.frequency.value = 1400;
  squealTone.Q.value = 6;
  const squealGain = context.createGain();
  squealGain.gain.value = 0;
  noise.connect(squealTone).connect(squealGain).connect(master);

  const boostTone = context.createBiquadFilter();
  boostTone.type = "highpass";
  boostTone.frequency.value = 2500;
  const boostGain = context.createGain();
  boostGain.gain.value = 0;
  noise.connect(boostTone).connect(boostGain).connect(master);

  engine.start();
  pulse.start();
  noise.start();
  return {
    context,
    master,
    engine,
    engineDrive,
    engineTone,
    engineGain,
    pulse,
    breathTone,
    breathGain,
    squealGain,
    boostGain,
  };
}

/** Short low sine dropping in pitch: the body hitting its bump stops. */
function playThump({ context, master }: Voices, impact: number): void {
  const now = context.currentTime;
  const oscillator = context.createOscillator();
  const gain = context.createGain();
  oscillator.frequency.setValueAtTime(110, now);
  oscillator.frequency.exponentialRampToValueAtTime(38, now + 0.18);
  gain.gain.setValueAtTime(Math.min(1, impact / THUMP_FULL) * 0.9, now);
  gain.gain.exponentialRampToValueAtTime(0.001, now + 0.25);
  oscillator.connect(gain).connect(master);
  oscillator.start(now);
  oscillator.stop(now + 0.3);
}

/**
 * Synthesised car sound: a six-cylinder engine note from the rev counter, tyre squeal from
 * sliding, a hiss for boost and a thump on landings. No samples, so nothing to download or license.
 */
export function createEngineSound(settings: SoundSettings): EngineSound {
  let voices: Voices | null = null;
  /** What the caller last asked for. Suspend and resume are asynchronous and can overlap. */
  let wanted = false;
  let seenLandings: number | null = null;

  return {
    unlock() {
      wanted = true;
      voices ??= createVoices();
      if (voices.context.state !== "suspended") return;
      const { context } = voices;
      context
        .resume()
        // The game may have been paused while the resume was pending: honour the latest request.
        .then(() => (wanted ? undefined : context.suspend()))
        // Not fatal: the game is playable in silence, and the next gesture retries.
        .catch((error: unknown) => console.warn("Audio could not start", error));
    },
    update(pose, redlineRpm) {
      if (!voices || voices.context.state !== "running") return;
      const { context, master, engine, engineDrive, engineTone, engineGain, pulse, breathTone, breathGain } = voices;
      const now = context.currentTime;
      const set = (param: AudioParam, value: number): void => {
        param.setTargetAtTime(value, now, GLIDE);
      };

      const revs = Math.min(1, pose.rpm / redlineRpm);
      const load = pose.throttle;
      // One cycle of the wave is two turns of the crank.
      const cycleHz = (pose.rpm / 120) * settings.pitch;
      set(master.gain, settings.volume);
      set(engine.frequency, cycleHz);
      set(pulse.frequency, cycleHz * CYLINDERS);

      // Off the throttle the engine is quiet, dull and clean; under load it is loud, bright and raspy.
      set(engineDrive.gain, 0.25 + settings.drive * (0.3 + load * 1.2));
      set(engineTone.frequency, 450 + settings.brightness * (revs * 2200 + load * 3800));
      set(engineGain.gain, 0.16 + revs * 0.14 + load * 0.5);

      set(breathTone.frequency, 500 + revs * 1500);
      set(breathGain.gain, settings.breath * load * (0.25 + revs * 0.55));

      const squeal = (pose.slip - SQUEAL_FROM) / (SQUEAL_FULL - SQUEAL_FROM);
      set(voices.squealGain.gain, Math.min(1, Math.max(0, squeal)) * 0.45);
      set(voices.boostGain.gain, pose.boosting ? 0.35 : 0);

      if (seenLandings !== null && pose.landings !== seenLandings) playThump(voices, pose.landingImpact);
      seenLandings = pose.landings;
    },
    pause() {
      wanted = false;
      if (voices?.context.state !== "running") return;
      const { context } = voices;
      context
        .suspend()
        // The page may have come back while the suspend was pending: honour the latest request.
        .then(() => (wanted ? context.resume() : undefined))
        .catch((error: unknown) => console.warn("Audio could not pause", error));
    },
  };
}
