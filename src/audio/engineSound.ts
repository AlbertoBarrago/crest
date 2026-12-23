import type { VehiclePose } from "../vehicle/vehicle";

export interface EngineSound {
  /**
   * Starts audio output. Browsers only allow it from inside a user gesture, so call this from a
   * key or pointer handler. Safe to call repeatedly.
   */
  unlock(): void;
  /** Follows the car's state. Does nothing until `unlock` has succeeded. */
  update(pose: VehiclePose): void;
  /** Silences everything until the next `unlock`. Use when the page is hidden. */
  pause(): void;
}

/** Seconds for a parameter to move most of the way to its target: hides the 60 Hz stepping. */
const GLIDE = 0.04;
/** A four-cylinder fires twice per revolution. */
const FIRINGS_PER_REV = 2;
const MASTER_VOLUME = 0.35;
/** m/s of sideways slide where the tyres start to squeal, and where they are at full volume. */
const SQUEAL_FROM = 3;
const SQUEAL_FULL = 10;
/** m/s of landing speed that gives a full-volume thump. */
const THUMP_FULL = 9;

function createNoiseBuffer(context: AudioContext): AudioBuffer {
  const buffer = context.createBuffer(1, context.sampleRate, context.sampleRate);
  const samples = buffer.getChannelData(0);
  // Fixed-seed generator: the buffer only needs to sound like noise, and this keeps runs identical.
  let seed = 0x9e3779b9;
  for (let index = 0; index < samples.length; index++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    samples[index] = seed / 0x80000000 - 1;
  }
  return buffer;
}

interface Voices {
  context: AudioContext;
  master: GainNode;
  fundamental: OscillatorNode;
  harmonic: OscillatorNode;
  engineTone: BiquadFilterNode;
  engineGain: GainNode;
  squealGain: GainNode;
  boostGain: GainNode;
}

/**
 * Builds the whole graph once:
 *   two sawtooth oscillators -> low-pass (opens with throttle) -> engine gain
 *   looping noise -> band-pass ~1.4 kHz -> squeal gain
 *   looping noise -> high-pass -> boost gain
 * all into one master gain.
 */
function createVoices(): Voices {
  const context = new AudioContext();
  const master = context.createGain();
  master.gain.value = MASTER_VOLUME;
  master.connect(context.destination);

  const engineTone = context.createBiquadFilter();
  engineTone.type = "lowpass";
  engineTone.Q.value = 1.2;
  const engineGain = context.createGain();
  engineGain.gain.value = 0;
  engineTone.connect(engineGain).connect(master);

  const fundamental = context.createOscillator();
  fundamental.type = "sawtooth";
  const harmonic = context.createOscillator();
  harmonic.type = "sawtooth";
  const harmonicLevel = context.createGain();
  harmonicLevel.gain.value = 0.45;
  fundamental.connect(engineTone);
  harmonic.connect(harmonicLevel).connect(engineTone);

  const noise = context.createBufferSource();
  noise.buffer = createNoiseBuffer(context);
  noise.loop = true;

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

  fundamental.start();
  harmonic.start();
  noise.start();
  return { context, master, fundamental, harmonic, engineTone, engineGain, squealGain, boostGain };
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
 * Synthesised car sound: engine note from the rev counter, tyre squeal from sliding, a hiss for
 * boost and a thump on landings. No samples, so nothing to download or license.
 */
export function createEngineSound(): EngineSound {
  let voices: Voices | null = null;
  /** What the caller last asked for. Suspend and resume are asynchronous and can overlap. */
  let wanted = false;
  let seenLandings: number | null = null;

  return {
    unlock() {
      wanted = true;
      voices ??= createVoices();
      if (voices.context.state !== "suspended") return;
      voices.context.resume().catch((error: unknown) => {
        // Not fatal: the game is playable in silence, and the next gesture retries.
        console.warn("Audio could not start", error);
      });
    },
    update(pose) {
      if (!voices || voices.context.state !== "running") return;
      const { context, fundamental, harmonic, engineTone, engineGain, squealGain, boostGain } = voices;
      const now = context.currentTime;

      const firingHz = (pose.rpm / 60) * FIRINGS_PER_REV;
      fundamental.frequency.setTargetAtTime(firingHz, now, GLIDE);
      // Slightly off the octave, so the two voices beat against each other instead of fusing.
      harmonic.frequency.setTargetAtTime(firingHz * 0.503, now, GLIDE);
      // On throttle the engine is loud and bright; off throttle it drops to a muffled burble.
      engineTone.frequency.setTargetAtTime(500 + pose.throttle * 2600, now, GLIDE);
      engineGain.gain.setTargetAtTime(0.22 + pose.throttle * 0.5, now, GLIDE);

      const squeal = (pose.slip - SQUEAL_FROM) / (SQUEAL_FULL - SQUEAL_FROM);
      squealGain.gain.setTargetAtTime(Math.min(1, Math.max(0, squeal)) * 0.5, now, GLIDE);
      boostGain.gain.setTargetAtTime(pose.boosting ? 0.35 : 0, now, GLIDE);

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
