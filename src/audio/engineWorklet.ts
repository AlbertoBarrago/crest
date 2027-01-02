import { EngineSynth } from "./engineSynth";
import type { EngineNote } from "./engineTuning";

// The audio thread's own globals: TypeScript's DOM library does not declare them.
declare const sampleRate: number;
declare class AudioWorkletProcessor {}
declare function registerProcessor(name: string, processor: new (options: { processorOptions: EngineOptions }) => AudioWorkletProcessor): void;

/** What the node that plays an engine is made with. */
export interface EngineOptions {
  note: EngineNote;
}

/**
 * Highest value of each parameter; the lowest is 0. Wider than what the game and the debug panel
 * send: the browser clamps to it, so nothing out of range can upset the filters or flood the firings.
 */
const LIMITS = { rpm: 20000, revs: 1, load: 1, drive: 4, brightness: 4, breath: 4 };

/** Runs the engine on the audio thread. */
class EngineProcessor extends AudioWorkletProcessor {
  static readonly parameterDescriptors = Object.entries(LIMITS).map(([name, maxValue]) => ({
    name,
    defaultValue: 0,
    minValue: 0,
    maxValue,
    automationRate: "k-rate",
  }));

  private readonly synth: EngineSynth;

  constructor({ processorOptions }: { processorOptions: EngineOptions }) {
    super();
    this.synth = new EngineSynth(sampleRate, processorOptions.note);
  }

  process(_inputs: Float32Array[][], outputs: Float32Array[][], parameters: Record<string, Float32Array>): boolean {
    const output = outputs[0]?.[0];
    const value = (name: string): number => parameters[name]?.[0] ?? 0;
    // A voice with no car to play costs nothing: its output is already full of zeros.
    if (output && value("rpm") > 1) {
      this.synth.render(output, {
        rpm: value("rpm"),
        revs: value("revs"),
        load: value("load"),
        drive: value("drive"),
        brightness: value("brightness"),
        breath: value("breath"),
      });
    }
    return true;
  }
}

registerProcessor("crest-engine", EngineProcessor);
