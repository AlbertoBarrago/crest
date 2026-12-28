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

const CYLINDERS = 12;
/** In firing order. The headers repeat every half cycle. */
const STRENGTHS = [1.15, 0.85, 1.05, 0.95, 0.8, 1.1, 1, 0.82, 1.18, 1.04, 0.9, 1];
const HEADERS = [0, 0.14, 0.06, 0.2, 0.1, 0.03];

const firings = STRENGTHS.map(
  (strength, index): Firing => ({
    at: index / CYLINDERS,
    bank: index % 2 === 0 ? 0 : 1,
    strength,
    header: HEADERS[index % HEADERS.length] ?? 0,
  }),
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

/** The engine heard: a smooth V12, two even sixes a little apart, with an intake growl that comes in with the throttle. */
export const V12 = {
  /** Engine speed heard for each rpm shown. Below 1 the note is that of a bigger, lazier engine. */
  revScale: 0.62,
  firings,
  /** Random spread between one firing and the next, as shares of its strength and of the gap to the next one. */
  irregularity: { strength: 0.09, timing: 0.012 },
  /** Corner frequency of a combustion pulse, Hz: higher is a sharper crack. */
  pulse: { closed: 550, open: 1700 },
  /** The exhaust of each bank. Unequal pipes keep the banks apart. */
  pipes,
  /** Level of the exhaust as it leaves the pipes, before the resonances. */
  direct: 0.4,
  resonances,
  /** Turbulence carried by each pulse. */
  breath: { closed: 0.12, open: 0.25 },
  /** Gain into the soft clipping. */
  drive: 0.45,
  /** Cut-off of the final low-pass, Hz, at idle. It opens by up to `revsBrightness` Hz at the redline. */
  brightness: { closed: 1300, open: 4500 },
  revsBrightness: 2600,
  /**
   * How much an engine turned by the car with the throttle shut sounds like one under load, at the
   * redline: without it, lifting off sounds like neutral. It fades with the square of the revs, to nothing at idle.
   */
  engineBraking: 0.43,
  /** Bangs per second just after the throttle shuts at high revs. */
  overrunPops: 5,
  /** Output level. */
  level: 0.86,
};
