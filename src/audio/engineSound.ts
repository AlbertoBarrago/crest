import type { VehiclePose } from "../vehicle/vehicle";
import type { EngineNote } from "./engineTuning";
import type { EngineOptions } from "./engineWorklet";
import engineWorkletUrl from "./engineWorklet?worker&url";
import type { HeardCar } from "./otherCars";
import { createRandom } from "./random";
import type { StartCue } from "./startCue";

/** Knobs of the synthesised car sound. The debug panel edits this object live. */
export interface SoundSettings {
  /** Overall level, 0..1. */
  volume: number;
  /** Multipliers on the engine as tuned: its note, its rasp, its brightness and its air noise. */
  pitch: number;
  drive: number;
  brightness: number;
  breath: number;
}

export const DEFAULT_SOUND: SoundSettings = { volume: 0.5, pitch: 1, drive: 1, brightness: 1, breath: 1 };

export interface EngineSound {
  /**
   * Starts audio output. Browsers only allow it from inside a user gesture, so call this from a
   * key or pointer handler. Safe to call repeatedly.
   */
  unlock(): void;
  /** Follows the car's state. Does nothing until `unlock` has succeeded. */
  update(pose: VehiclePose, redlineRpm: number): void;
  /** What follows is another moment of the drive: what happened in between is not heard. */
  jump(): void;
  /** The engines of the other cars, one for each voice, null for a silent one. `update` comes first. */
  updateOthers(cars: readonly (HeardCar | null)[], redlineRpm: number): void;
  /** Beeps for the starting lights. Does nothing while the sound is off. */
  playStart(cue: StartCue): void;
  /** Silences everything until the next `unlock`. Use when the page is hidden. */
  pause(): void;
}

/** Seconds for a parameter to move most of the way to its target: hides the 60 Hz stepping. */
const GLIDE = 0.05;
/** The same for the rev counter, which already sweeps, and for the throttle, which a gear change cuts. */
const ENGINE_GLIDE = 0.02;
const SHIFT_GLIDE = 0.01;
/** Seconds for a voice to be as good as silent once its level is set to zero. */
const FADE_OUT = 0.19;
/** Seconds the engine is heard off the throttle on an upshift, and on a downshift with a blip of it. */
const UPSHIFT_CUT = 0.11;
const UPSHIFT_LOAD = 0.2;
const DOWNSHIFT_BLIP = 0.14;
const BLIP_LOAD = 0.8;

/** m/s of sideways slide where the tyres start to squeal, and where they are at full volume. */
const SQUEAL_FROM = 3;
const SQUEAL_FULL = 10;
/** m/s of landing speed that gives a full-volume thump. */
const THUMP_FULL = 9;
/** m/s taken off the car by a hit that gives a full-volume crash, and the volume of the lightest. */
const CRASH_FULL = 14;
const CRASH_LEAST = 0.15;
/** The bodywork ringing: band-passes on noise, Hz, with their sharpness, level and seconds to die away. */
const CRASH_TONES = [
  { frequency: 190, q: 1.2, level: 1.6, seconds: 0.22 },
  { frequency: 640, q: 5, level: 1.3, seconds: 0.3 },
  { frequency: 1730, q: 9, level: 1.1, seconds: 0.42 },
  { frequency: 3900, q: 3, level: 0.5, seconds: 0.16 },
] as const;

function createNoiseBuffer(context: BaseAudioContext): AudioBuffer {
  const random = createRandom(0x9e3779b9);
  const buffer = context.createBuffer(1, context.sampleRate * 2, context.sampleRate);
  const samples = buffer.getChannelData(0);
  for (let index = 0; index < samples.length; index++) samples[index] = random() * 2 - 1;
  return buffer;
}

/** An engine on the audio thread, following the rev counter and the throttle of one car. */
interface EngineVoice {
  update(pose: VehiclePose, redlineRpm: number, settings: Omit<SoundSettings, "volume">, now: number): void;
  /** Stops the work, a while from now: the sound may still be fading out. */
  rest(at: number): void;
}

/** Another car's engine, with its place around the player. */
interface PlacedEngine {
  engine: EngineVoice;
  gain: GainNode;
  pan: StereoPannerNode;
  resting: boolean;
}

interface Voices {
  context: AudioContext;
  master: GainNode;
  noise: AudioBuffer;
  /** Everybody drives the same car. */
  note: EngineNote;
  /** Null until its code has reached the audio thread, or for good if the browser refuses it. */
  engine: EngineVoice | null;
  /** Made when there is another car to hear. */
  others: PlacedEngine[];
  squealGain: GainNode;
  boostGain: GainNode;
}

function createEngineVoice(context: BaseAudioContext, note: EngineNote, output: AudioNode): EngineVoice {
  const processorOptions: EngineOptions = { note };
  const node = new AudioWorkletNode(context, "crest-engine", { numberOfInputs: 0, outputChannelCount: [1], processorOptions });
  // After an error the node stays silent for good: say so, or nothing would tell why.
  node.onprocessorerror = () => console.warn("The engine sound stopped after an error on the audio thread");
  node.connect(output);
  let seenGear = 0;
  /** The load heard during a gear change, and the context time at which the change is over. */
  let shiftLoad = 0;
  let shiftEnds = 0;
  let rested = false;
  return {
    update(pose, redlineRpm, settings, now) {
      if (pose.gear !== seenGear) {
        // One forward gear at a time: reverse, out of gear, a reset or a jump in the replay is not a gear change to hear.
        if (seenGear > 0 && pose.gear > 0 && Math.abs(pose.gear - seenGear) === 1) {
          const upshift = pose.gear > seenGear;
          shiftLoad = upshift ? UPSHIFT_LOAD : BLIP_LOAD;
          shiftEnds = now + (upshift ? UPSHIFT_CUT : DOWNSHIFT_BLIP);
        }
        seenGear = pose.gear;
      }
      const set = (name: string, value: number, glide: number): void => {
        node.parameters.get(name)?.setTargetAtTime(value, now, glide);
      };
      // Another car's engine is already turning when it is first heard: it must not sweep up from nothing.
      if (rested) node.parameters.get("rpm")?.setValueAtTime(pose.rpm * settings.pitch, now);
      rested = false;
      set("rpm", pose.rpm * settings.pitch, ENGINE_GLIDE);
      set("revs", Math.min(1, pose.rpm / redlineRpm), ENGINE_GLIDE);
      set("load", now < shiftEnds ? shiftLoad : pose.throttle, SHIFT_GLIDE);
      set("drive", settings.drive, GLIDE);
      set("brightness", settings.brightness, GLIDE);
      set("breath", settings.breath, GLIDE);
    },
    rest(at) {
      // At zero revs the audio thread has nothing to compute.
      node.parameters.get("rpm")?.setValueAtTime(0, at);
      seenGear = 0;
      rested = true;
    },
  };
}

function createPlacedEngine({ context, master, note }: Voices): PlacedEngine {
  const gain = context.createGain();
  gain.gain.value = 0;
  const pan = context.createStereoPanner();
  gain.connect(pan).connect(master);
  return { engine: createEngineVoice(context, note, gain), gain, pan, resting: true };
}

/** Adds the engine once the audio thread has its code. The other sounds do not wait for it. */
async function addEngine(voices: Voices): Promise<void> {
  const { context, master, note } = voices;
  await context.audioWorklet.addModule(engineWorkletUrl);
  voices.engine = createEngineVoice(context, note, master);
}

/**
 * Builds the whole graph once:
 *   engine worklet
 *   noise -> band-pass ~1.4 kHz -> squeal gain
 *   noise -> high-pass -> boost gain
 *   (later, for each voice of the other cars) engine worklet -> gain -> stereo place
 * all into one master gain.
 */
function createVoices(note: EngineNote): Voices {
  const context = new AudioContext();
  const master = context.createGain();
  master.gain.value = 0;
  // Catches the peaks when engine, boost and squeal stack up, instead of clipping.
  const limiter = context.createDynamicsCompressor();
  limiter.threshold.value = -10;
  limiter.ratio.value = 8;
  master.connect(limiter).connect(context.destination);

  const noise = context.createBufferSource();
  const noiseBuffer = createNoiseBuffer(context);
  noise.buffer = noiseBuffer;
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

  noise.start();
  const voices: Voices = { context, master, note, noise: noiseBuffer, engine: null, others: [], squealGain, boostGain };
  // Not fatal: the game is playable without the engine note. It also ends here outside a secure
  // context, for example on a plain http address of the local network, where there are no worklets.
  addEngine(voices).catch((error: unknown) => console.warn("The engine sound could not start", error));
  return voices;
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

/** Bodywork against something hard: a thump under a burst of noise that rings like sheet metal. */
function playCrash(voices: Voices, impact: number): void {
  const { context, master, noise } = voices;
  const now = context.currentTime;
  const level = Math.min(1, Math.max(CRASH_LEAST, impact / CRASH_FULL));
  playThump(voices, level * THUMP_FULL);
  const source = context.createBufferSource();
  source.buffer = noise;
  let longest = 0;
  for (const { frequency, q, level: share, seconds } of CRASH_TONES) {
    const tone = context.createBiquadFilter();
    tone.type = "bandpass";
    tone.frequency.value = frequency;
    tone.Q.value = q;
    const gain = context.createGain();
    gain.gain.setValueAtTime(level * share, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + seconds);
    source.connect(tone).connect(gain).connect(master);
    longest = Math.max(longest, seconds);
  }
  // From anywhere in the noise, or every crash would be the same one.
  source.start(now, (now * 7.3) % (noise.duration - longest), longest);
}

/** The beeps of the start, Hz and seconds: the last one an octave up and held. */
const START_BEEPS: Record<StartCue, { frequency: number; seconds: number }> = {
  light: { frequency: 440, seconds: 0.16 },
  go: { frequency: 880, seconds: 0.6 },
};
const BEEP_LEVEL = 0.4;

function playBeep({ context, master }: Voices, cue: StartCue): void {
  const { frequency, seconds } = START_BEEPS[cue];
  const now = context.currentTime;
  const oscillator = context.createOscillator();
  const gain = context.createGain();
  // A triangle has just enough overtones to be heard over the engines.
  oscillator.type = "triangle";
  oscillator.frequency.value = frequency;
  // Short slopes at both ends, or the beep would click.
  gain.gain.setValueAtTime(0, now);
  gain.gain.linearRampToValueAtTime(BEEP_LEVEL, now + 0.008);
  gain.gain.setValueAtTime(BEEP_LEVEL, now + seconds * 0.6);
  gain.gain.linearRampToValueAtTime(0, now + seconds);
  oscillator.connect(gain).connect(master);
  oscillator.start(now);
  oscillator.stop(now + seconds);
}

/**
 * Synthesised car sound: an engine that follows the rev counter and the throttle, tyre squeal from
 * sliding, a hiss for boost, a thump on landings and a crash on hits. No samples, so nothing to download or license.
 */
export function createEngineSound(settings: SoundSettings, note: EngineNote): EngineSound {
  let voices: Voices | null = null;
  /** What the caller last asked for. Suspend and resume are asynchronous and can overlap. */
  let wanted = false;
  let seenLandings: number | null = null;
  let seenHits: number | null = null;

  return {
    unlock() {
      wanted = true;
      voices ??= createVoices(note);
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
      const { context, master, engine } = voices;
      const now = context.currentTime;
      const set = (param: AudioParam, value: number): void => {
        param.setTargetAtTime(value, now, GLIDE);
      };

      set(master.gain, settings.volume);
      engine?.update(pose, redlineRpm, settings, now);

      const squeal = (pose.slip - SQUEAL_FROM) / (SQUEAL_FULL - SQUEAL_FROM);
      set(voices.squealGain.gain, Math.min(1, Math.max(0, squeal)) * 0.45);
      set(voices.boostGain.gain, pose.boosting ? 0.35 : 0);

      if (seenLandings !== null && pose.landings !== seenLandings) playThump(voices, pose.landingImpact);
      seenLandings = pose.landings;
      if (seenHits !== null && pose.hits !== seenHits) playCrash(voices, pose.hitImpact);
      seenHits = pose.hits;
    },
    jump() {
      seenLandings = null;
      seenHits = null;
    },
    updateOthers(cars, redlineRpm) {
      // The engines need the code that comes with the player's own.
      const current = voices;
      if (current?.context.state !== "running" || !current.engine) return;
      const { others, context } = current;
      const now = context.currentTime;
      cars.forEach((car, index) => {
        if (!others[index] && !car) return;
        const voice = (others[index] ??= createPlacedEngine(current));
        voice.gain.gain.setTargetAtTime(car?.level ?? 0, now, GLIDE);
        if (car) {
          // A new car does not come over from the side of the one before.
          if (voice.resting) voice.pan.pan.setValueAtTime(car.pan, now);
          voice.resting = false;
          voice.pan.pan.setTargetAtTime(car.pan, now, GLIDE);
          const { pitch, brightness } = settings;
          voice.engine.update(car.pose, redlineRpm, { ...settings, pitch: pitch * car.pitch, brightness: brightness * car.brightness }, now);
        } else if (!voice.resting) {
          voice.resting = true;
          voice.engine.rest(now + FADE_OUT);
        }
      });
    },
    playStart(cue) {
      if (voices?.context.state === "running") playBeep(voices, cue);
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
