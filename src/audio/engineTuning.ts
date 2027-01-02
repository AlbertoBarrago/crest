/** One combustion in the two-turn cycle of a four-stroke engine. */
export interface Firing {
  /** When it happens, as a fraction of the cycle, 0..1. */
  at: number;
  /** Which exhaust it goes down. */
  bank: 0 | 1;
  /** Loudness against the other cylinders. No two breathe quite alike, and that is the growl. */
  strength: number;
  /** Extra length of this cylinder's header, metres: its pulse reaches the pipe that much later. */
  header: number;
}

/** A value that moves with the throttle. */
export interface ByLoad {
  closed: number;
  open: number;
}

/** A fixed resonance of the car. It stays put while the revs slide through it. */
export interface Resonance {
  frequency: number;
  q: number;
  level: ByLoad;
}

export interface Pipe {
  /** Metres. */
  length: number;
  /** Share of the pulse sent back by the open end, 0..1. */
  reflection: number;
}

/** An engine as it is heard: everything `EngineSynth` needs to know of it. Plain data, because it is sent to the audio thread. */
export interface EngineNote {
  /** Engine speed heard for each rpm shown. Below 1 the note is that of a bigger, lazier engine. */
  revScale: number;
  firings: readonly Firing[];
  /** Random spread between one firing and the next, as shares of its strength and of the gap to the next one. */
  irregularity: { strength: number; timing: number };
  /** Corner frequency of a combustion pulse, Hz: higher is a sharper crack. */
  pulse: ByLoad;
  /** The exhaust of each bank. Unequal pipes keep the banks apart. */
  pipes: readonly [Pipe, Pipe];
  /** Level of the exhaust as it leaves the pipes, before the resonances. */
  direct: number;
  resonances: readonly Resonance[];
  /** Turbulence carried by each pulse. */
  breath: ByLoad;
  /** Gain into the soft clipping. */
  drive: number;
  /** Cut-off of the final low-pass, Hz, at idle. It opens by up to `revsBrightness` Hz at the redline. */
  brightness: ByLoad;
  revsBrightness: number;
  /**
   * How much an engine turned by the car with the throttle shut sounds like one under load, at the
   * redline: without it, lifting off sounds like neutral. It fades with the square of the revs, to nothing at idle.
   */
  engineBraking: number;
  /** Bangs per second just after the throttle shuts at high revs. */
  overrunPops: number;
  /** Output level. */
  level: number;
}

/** Cylinders that fire evenly, in firing order: how loud each is, and the banks and headers they go round by. */
const evenFirings = (strengths: readonly number[], banks: readonly (0 | 1)[], headers: readonly number[]): Firing[] =>
  strengths.map((strength, index) => ({
    at: index / strengths.length,
    bank: banks[index % banks.length] ?? 0,
    strength,
    header: headers[index % headers.length] ?? 0,
  }));

/** The headers repeat every half cycle. */
const firings = evenFirings(
  [1.15, 0.85, 1.05, 0.95, 0.8, 1.1, 1, 0.82, 1.18, 1.04, 0.9, 1],
  [0, 1],
  [0, 0.14, 0.06, 0.2, 0.1, 0.03],
);

const pipes: readonly [Pipe, Pipe] = [
  { length: 0.95, reflection: 0.5 },
  { length: 1.1, reflection: 0.5 },
];

const resonances: readonly Resonance[] = [
  { frequency: 110, q: 1, level: { closed: 0.9, open: 1.1 } },
  { frequency: 270, q: 1.8, level: { closed: 0.3, open: 1.2 } },
  { frequency: 560, q: 2.4, level: { closed: 0.35, open: 0.9 } },
  { frequency: 1150, q: 2, level: { closed: 0.2, open: 0.6 } },
  { frequency: 2400, q: 1.2, level: { closed: 0, open: 0.4 } },
];

/** A smooth V12, two even sixes a little apart, with an intake growl that comes in with the throttle. */
export const V12: EngineNote = {
  revScale: 0.62,
  firings,
  irregularity: { strength: 0.09, timing: 0.012 },
  pulse: { closed: 550, open: 1700 },
  pipes,
  direct: 0.4,
  resonances,
  breath: { closed: 0.12, open: 0.25 },
  drive: 0.45,
  brightness: { closed: 1300, open: 4500 },
  revsBrightness: 2600,
  engineBraking: 0.43,
  overrunPops: 5,
  level: 0.86,
};

/** A racing V10 that lives at high revs: short pipes, sharp pulses, and a hard edge that turns into a scream. */
export const V10: EngineNote = {
  revScale: 0.82,
  firings: evenFirings([1.1, 0.92, 1.04, 0.96, 1, 0.9, 1.08, 0.94, 1.06, 1], [0, 1], [0, 0.05, 0.02, 0.07, 0.03]),
  irregularity: { strength: 0.06, timing: 0.008 },
  pulse: { closed: 800, open: 2700 },
  pipes: [
    { length: 0.56, reflection: 0.55 },
    { length: 0.62, reflection: 0.55 },
  ],
  direct: 0.5,
  resonances: [
    { frequency: 180, q: 1, level: { closed: 0.6, open: 0.6 } },
    { frequency: 420, q: 1.6, level: { closed: 0.35, open: 0.9 } },
    { frequency: 880, q: 2.2, level: { closed: 0.3, open: 1.1 } },
    { frequency: 1750, q: 2, level: { closed: 0.2, open: 0.8 } },
    { frequency: 3300, q: 1.3, level: { closed: 0.05, open: 0.5 } },
  ],
  breath: { closed: 0.1, open: 0.18 },
  drive: 0.5,
  brightness: { closed: 1700, open: 5600 },
  revsBrightness: 3600,
  engineBraking: 0.4,
  overrunPops: 7,
  level: 0.74,
};

/**
 * A big, lazy V8. Its cylinders fire evenly but not its banks, which get two in a row by turns:
 * each pipe stutters, and that is the burble.
 */
export const V8: EngineNote = {
  revScale: 0.66,
  firings: evenFirings([1.2, 0.86, 1, 0.9, 1.12, 0.84, 1.06, 0.95], [0, 1, 1, 0, 1, 0, 0, 1], [0, 0.22, 0.08, 0.3, 0.12, 0.26, 0.04, 0.18]),
  irregularity: { strength: 0.12, timing: 0.016 },
  pulse: { closed: 420, open: 1350 },
  pipes: [
    { length: 1.5, reflection: 0.55 },
    { length: 1.72, reflection: 0.55 },
  ],
  direct: 0.4,
  resonances: [
    { frequency: 78, q: 1.1, level: { closed: 1, open: 1.3 } },
    { frequency: 165, q: 1.6, level: { closed: 0.5, open: 1.3 } },
    { frequency: 380, q: 2.2, level: { closed: 0.3, open: 0.9 } },
    { frequency: 820, q: 2, level: { closed: 0.15, open: 0.55 } },
    { frequency: 1900, q: 1.2, level: { closed: 0, open: 0.3 } },
  ],
  breath: { closed: 0.12, open: 0.3 },
  drive: 0.5,
  brightness: { closed: 1000, open: 3600 },
  revsBrightness: 1900,
  engineBraking: 0.45,
  overrunPops: 9,
  level: 0.84,
};
