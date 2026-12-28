import type { Stereo } from "./menuSynth";
import { MUSIC_RATE } from "./musicRate";

export interface MenuMusic {
  /** Has the music made, which takes a second or so on another thread. Safe to call repeatedly. */
  prepare(): void;
  /** Browsers only allow sound after a user gesture: call this from a key or pointer handler. */
  unlock(): void;
  /** Call whenever the level wanted may have changed. 0 fades the music out: the next time it starts over. */
  setLevel(level: number): void;
}

/** Seconds for the level to move most of the way to its target, coming in and going out. */
const FADE_IN = 0.02;
const FADE_OUT = 0.35;
/** After this long fading out it is as good as silent, seconds. */
const SILENT_AFTER = 2;

async function makeMusic(): Promise<Stereo> {
  const worker = new Worker(new URL("./menuMusicWorker.ts", import.meta.url), { type: "module" });
  try {
    return await new Promise<Stereo>((resolve, reject) => {
      worker.onmessage = ({ data }: MessageEvent<Stereo>) => resolve(data);
      worker.onerror = (event) => reject(new Error(event.message || "The worker did not start"));
    });
  } finally {
    worker.terminate();
  }
}

/** Plays the loop of the menus. It has an audio context of its own: the one of the car stands still in the menus. */
export function createMenuMusic(): MenuMusic {
  let making = false;
  let music: Stereo | null = null;
  let unlocked = false;
  let wanted = 0;
  let output: { context: AudioContext; gain: GainNode; buffer: AudioBuffer } | null = null;
  let source: AudioBufferSourceNode | null = null;
  let stopping: number | undefined;

  const createOutput = ({ left, right }: Stereo): NonNullable<typeof output> => {
    const context = new AudioContext();
    const gain = context.createGain();
    gain.gain.value = 0;
    gain.connect(context.destination);
    const buffer = context.createBuffer(2, left.length, MUSIC_RATE);
    buffer.getChannelData(0).set(left);
    buffer.getChannelData(1).set(right);
    return { context, gain, buffer };
  };
  const stop = (): void => {
    stopping = undefined;
    source?.stop();
    source = null;
    output?.context
      .suspend()
      // It may have been asked for again while the suspend was pending.
      .then(() => (source ? output?.context.resume() : undefined))
      .catch((error: unknown) => console.warn("The music could not pause", error));
  };
  const apply = (): void => {
    if (wanted > 0) {
      if (!unlocked || !music) return;
      output ??= createOutput(music);
      const { context, gain, buffer } = output;
      window.clearTimeout(stopping);
      stopping = undefined;
      // Not fatal: the menus work in silence, and the next gesture tries again.
      if (context.state === "suspended") context.resume().catch((error: unknown) => console.warn("The music could not start", error));
      if (!source) {
        source = context.createBufferSource();
        source.buffer = buffer;
        source.loop = true;
        source.connect(gain);
        source.start();
      }
      gain.gain.setTargetAtTime(wanted, context.currentTime, FADE_IN);
    } else if (output && source && stopping === undefined) {
      output.gain.gain.setTargetAtTime(0, output.context.currentTime, FADE_OUT);
      stopping = window.setTimeout(stop, SILENT_AFTER * 1000);
    }
  };

  const prepare = (): void => {
    if (making) return;
    making = true;
    makeMusic()
      .then((made) => {
        music = made;
        apply();
      })
      .catch((error: unknown) => console.warn("There will be no music", error));
  };
  return {
    prepare,
    unlock() {
      unlocked = true;
      apply();
    },
    setLevel(level) {
      if (level === wanted) return;
      wanted = level;
      if (level > 0) prepare();
      apply();
    },
  };
}
