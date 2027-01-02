import type { ByLoad, EngineNote, Pipe, Resonance } from "./engineTuning";
import { createRandom } from "./random";

/** What the engine is doing, plus the multipliers of the debug panel. */
export interface EngineControls {
  rpm: number;
  /** Share of the redline, 0..1. */
  revs: number;
  /** Throttle as heard, 0..1. */
  load: number;
  drive: number;
  brightness: number;
  breath: number;
}

/** m/s of sound in hot exhaust gas: sets the pitch of the pipes from their length. */
const EXHAUST_SOUND_SPEED = 500;
/** Firings per second at which the pulses alone average 1: keeps levels independent of the sample rate. */
const REFERENCE_RATE = 200;
/** Seconds for the load to settle inside the synth. Short enough for a gear change to cut cleanly. */
const LOAD_GLIDE = 0.012;
/** Seconds that unburnt fuel keeps popping after the throttle shuts, and that a pedal takes to build it up. */
const OVERRUN_SECONDS = 0.9;
const CHARGE_SECONDS = 0.4;
/** Offset into the soft clipping: a lopsided curve adds the even harmonics of real exhaust pressure. */
const CLIP_BIAS = 0.25;
const CLIP_REST = Math.tanh(CLIP_BIAS);

const byLoad = ({ closed, open }: ByLoad, load: number): number => closed + (open - closed) * load;

/** Smoothing factor per sample of a one-pole low-pass with the given corner. */
const onePole = (frequency: number, sampleRate: number): number => 1 - Math.exp((-2 * Math.PI * frequency) / sampleRate);

/** State-variable filter: stays stable and click-free while its corner moves. */
class Filter {
  private a1 = 0;
  private a2 = 0;
  private a3 = 0;
  private k = 1;
  private s1 = 0;
  private s2 = 0;
  low = 0;
  /** Band-pass output with a peak of 1. */
  band = 0;

  constructor(private readonly sampleRate: number) {}

  tune(frequency: number, q: number): void {
    const g = Math.tan((Math.PI * Math.min(frequency, this.sampleRate * 0.45)) / this.sampleRate);
    this.k = 1 / q;
    this.a1 = 1 / (1 + g * (g + this.k));
    this.a2 = g * this.a1;
    this.a3 = g * this.a2;
  }

  step(input: number): void {
    const v3 = input - this.s2;
    const v1 = this.a1 * this.s1 + this.a2 * v3;
    const v2 = this.s2 + this.a2 * this.s1 + this.a3 * v3;
    this.s1 = 2 * v1 - this.s1;
    this.s2 = 2 * v2 - this.s2;
    this.low = v2;
    this.band = v1 * this.k;
  }
}

/** Takes out what does not move: pressure only ever pushes outward, and its average is not sound. */
class DcBlocker {
  private readonly keep: number;
  private input = 0;
  private output = 0;

  constructor(sampleRate: number) {
    this.keep = Math.exp((-2 * Math.PI * 22) / sampleRate);
  }

  step(input: number): number {
    this.output = input - this.input + this.output * this.keep;
    this.input = input;
    return this.output;
  }
}

/**
 * One exhaust: impulses in, pressure at the tailpipe out. The impulses are rounded into pulses by
 * three one-pole low-passes, which also keeps them free of aliasing, then echo along the pipe. The open end
 * reflects them upside down.
 */
class Exhaust {
  /** Impulses still to come: a header delays a pulse, so a firing is written ahead of time. */
  private readonly pending: Float32Array;
  private readonly pipe: Float32Array;
  private position = 0;
  private echoAt = 0;
  private stage1 = 0;
  private stage2 = 0;
  private stage3 = 0;
  private echo = 0;
  private readonly reflection: number;
  private readonly damping: number;

  constructor(
    { length, reflection }: Pipe,
    longestHeader: number,
    private readonly sampleRate: number,
  ) {
    this.reflection = reflection;
    this.pipe = new Float32Array(Math.max(2, Math.round(((2 * length) / EXHAUST_SOUND_SPEED) * sampleRate)));
    this.pending = new Float32Array(Math.ceil((longestHeader / EXHAUST_SOUND_SPEED) * sampleRate) + 4);
    this.damping = onePole(1400, sampleRate);
  }

  /** Adds an impulse that happened `ago` samples in the past, 0..1, split between two samples. */
  fire(strength: number, header: number, ago: number): void {
    const delay = (header / EXHAUST_SOUND_SPEED) * this.sampleRate + 1 - ago;
    const whole = Math.floor(delay);
    const fraction = delay - whole;
    const { pending, position } = this;
    const first = (position + whole) % pending.length;
    const second = (first + 1) % pending.length;
    pending[first] = (pending[first] ?? 0) + strength * (1 - fraction);
    pending[second] = (pending[second] ?? 0) + strength * fraction;
  }

  /** `sharpness` is the one-pole factor of the pulse, `turbulence` a noise sample that rides on it. */
  step(sharpness: number, turbulence: number): number {
    const { pending, pipe, position } = this;
    const impulse = pending[position] ?? 0;
    pending[position] = 0;
    this.position = position + 1 === pending.length ? 0 : position + 1;

    this.stage1 += (impulse - this.stage1) * sharpness;
    this.stage2 += (this.stage1 - this.stage2) * sharpness;
    this.stage3 += (this.stage2 - this.stage3) * sharpness;
    const pulse = this.stage3 * (1 + turbulence);

    this.echo += ((pipe[this.echoAt] ?? 0) - this.echo) * this.damping;
    const pressure = pulse - this.echo * this.reflection;
    pipe[this.echoAt] = pressure;
    this.echoAt = this.echoAt + 1 === pipe.length ? 0 : this.echoAt + 1;
    return pressure;
  }
}

/**
 * The engine, sample by sample: every combustion is an event of its own, with its own strength and
 * timing, sent down the exhaust of its bank. A looped wave repeats each cycle exactly and sounds
 * electric; here no two cycles are the same.
 *
 * It knows nothing of Web Audio, so the tests run it in Node and the worklet only wraps it.
 */
export class EngineSynth {
  private readonly random = createRandom(0x51f15e);
  private readonly exhausts: readonly [Exhaust, Exhaust];
  private readonly resonances: readonly { filter: Filter; source: Resonance }[];
  private readonly tone: Filter;
  /** Position in the cycle, 0..1, the next firing to come and when it is due. */
  private phase = 0;
  private next = 0;
  private due = 0;
  private rpm = 0;
  private load = 0;
  /** Unburnt fuel left to pop on the overrun, 0..1. */
  private fuel = 0;
  private turbulence = 0;
  /** Before the clipping, or the average eats its headroom, and after it, because a lopsided curve makes a new one. */
  private readonly beforeClip: DcBlocker;
  private readonly afterClip: DcBlocker;

  constructor(private readonly sampleRate: number, private readonly note: EngineNote) {
    const longestHeader = Math.max(...this.note.firings.map(({ header }) => header));
    const [left, right] = this.note.pipes;
    this.exhausts = [
      new Exhaust(left, longestHeader, sampleRate),
      new Exhaust(right, longestHeader, sampleRate),
    ];
    this.resonances = this.note.resonances.map((source) => {
      const filter = new Filter(sampleRate);
      filter.tune(source.frequency, source.q);
      return { filter, source };
    });
    this.tone = new Filter(sampleRate);
    this.beforeClip = new DcBlocker(sampleRate);
    this.afterClip = new DcBlocker(sampleRate);
  }

  /** Fills `output` with the next stretch of sound. Called with short blocks: the controls glide across each. */
  render(output: Float32Array, controls: EngineControls): void {
    const { sampleRate, exhausts, resonances, tone } = this;
    const { revs } = controls;
    const targetRpm = Math.max(0, controls.rpm) * this.note.revScale;
    if (this.rpm === 0) this.rpm = targetRpm;
    const rpmStep = (targetRpm - this.rpm) / output.length;

    const blockSeconds = output.length / sampleRate;
    const heard = (pedal: number): number => pedal + (1 - pedal) * this.note.engineBraking * revs * revs;
    const loadBefore = this.load;
    this.load += (controls.load - this.load) * (1 - Math.exp(-blockSeconds / LOAD_GLIDE));
    const loadStep = (this.load - loadBefore) / output.length;
    const load = heard(this.load);
    this.fuel +=
      (this.load > 0.3 ? 1 - this.fuel : -this.fuel) * (1 - Math.exp(-blockSeconds / (this.load > 0.3 ? CHARGE_SECONDS : OVERRUN_SECONDS)));

    const sharpness = onePole(byLoad(this.note.pulse, load) * (0.8 + 0.4 * revs), sampleRate);
    const breath = byLoad(this.note.breath, load) * controls.breath * 6;
    const breathCorner = onePole(900 + 1600 * revs, sampleRate);
    tone.tune((byLoad(this.note.brightness, load) + this.note.revsBrightness * revs) * controls.brightness, 0.7);
    const drive = this.note.drive * controls.drive;

    for (let index = 0; index < output.length; index++) {
      this.rpm += rpmStep;
      const pedal = loadBefore + loadStep * (index + 1);
      const sampleLoad = heard(pedal);
      this.advance(this.rpm / 120 / sampleRate, revs, sampleLoad, pedal);

      const noise = this.random() * 2 - 1;
      this.turbulence += (noise - this.turbulence) * breathCorner;
      const rough = this.turbulence * breath;
      const pressure = exhausts[0].step(sharpness, rough) + exhausts[1].step(sharpness, rough);

      let mix = pressure * this.note.direct;
      for (const { filter, source } of resonances) {
        filter.step(pressure);
        mix += filter.band * byLoad(source.level, sampleLoad);
      }

      const clipped = Math.tanh(this.beforeClip.step(mix) * drive + CLIP_BIAS) - CLIP_REST;
      tone.step(this.afterClip.step(clipped));

      output[index] = tone.low * (0.3 + 0.15 * revs + 0.55 * sampleLoad) * this.note.level;
    }
  }

  /** Moves the crank by one sample and lights the cylinder that comes due. */
  private advance(cycleStep: number, revs: number, load: number, pedal: number): void {
    const { firings, irregularity } = this.note;
    if (cycleStep <= 0) return;
    this.phase += cycleStep;
    while (this.phase >= this.due) {
      const firing = firings[this.next];
      if (!firing) return;
      const ago = Math.min(1, (this.phase - this.due) / cycleStep);
      const rate = (cycleStep * firings.length) * this.sampleRate;
      // A lazy, nearly closed engine burns unevenly; a loaded one settles down.
      const unsettled = 1.6 - 0.8 * load;
      const spread = irregularity.strength * unsettled;
      const popping = this.random() < (this.note.overrunPops * this.fuel * (1 - pedal) * revs) / rate;
      const burn = popping ? 1.6 + this.random() : (0.45 + 0.55 * load) * (1 + spread * (this.random() * 2 - 1));
      // Pulses that come faster add up: grow slower than the rate, so that the revs do not drown the idle.
      const area = (this.sampleRate / REFERENCE_RATE) * Math.sqrt(REFERENCE_RATE / Math.max(rate, 20));
      this.exhausts[firing.bank].fire(firing.strength * burn * area, firing.header, ago);

      this.next += 1;
      if (this.next === firings.length) {
        this.next = 0;
        this.phase -= 1;
      }
      const jitter = (irregularity.timing * unsettled * (this.random() * 2 - 1)) / firings.length;
      this.due = (firings[this.next]?.at ?? 0) + jitter;
    }
  }
}
