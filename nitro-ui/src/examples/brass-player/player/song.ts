// The combs and their tunes. A pin is [step, key]; a step is a 32nd note at 120 bpm; 64 steps are one turn of the
// cylinder. One list is the pins the shader draws, the notes the sim plucks and the notes the audio plays.
// The reed tune is an original four-bar loop in D major written for this demo. The toy plays "Twinkle, Twinkle, Little
// Star": the melody is the French tune "Ah! vous dirai-je, maman" (first printed 1761), long out of copyright;
// the arrangement for eight bars is ours.
export const NS = 128;                       // steps in the loop (4 bars of 32nds)
export const STEP = 0.0625;                  // seconds per step at playing speed
export const DTH = (2 * Math.PI) / 64;       // cylinder angle per step
export const OMEGA = DTH / STEP;             // playing speed, rad/s (one turn in 4 s)
export const MAXT = 24;                      // most keys a comb can have
export const NSMAX = 1024;                   // most steps a tune can have (32 bars)

const SEMI: Record<string, number> = { C: 0, 'C#': 1, D: 2, 'D#': 3, E: 4, F: 5, 'F#': 6, G: 7, 'G#': 8, A: 9, 'A#': 10, B: 11 };
const freqOf = (n: string) => {
  const m = /^([A-G]#?)(\d)$/.exec(n)!;
  return 440 * 2 ** ((SEMI[m[1]] + 12 * (+m[2] + 1) - 69) / 12);
};

type P = [number, string];
const run = (step: number, names: string[]): P[] => names.map((n, i) => [step + i, n]);
/** eight 8th notes: a melody line and what goes under it (0 = rest, 'A+B' = two keys) */
const bar = (step: number, mel: (string | 0)[], acc: (string | 0)[] = []): P[] =>
  mel.flatMap((m, i) => [m, acc[i]].flatMap((x) => (x ? x.split('+').map((n): P => [step + i * 4, n]) : [])));

export type Tune = { teeth: readonly string[]; freq: number[]; pins: [number, number][]; at: number[][]; ns: number; step: number };
const tune = (teeth: readonly string[], list: P[], ns = NS, step = STEP): Tune => {
  const at: number[][] = Array.from({ length: ns }, () => []);
  const pins: [number, number][] = [];
  for (const [s, n] of list) {
    const t = teeth.indexOf(n);
    if (t >= 0 && !at[s].includes(t)) { at[s].push(t); pins.push([s, t]); }
  }
  return { teeth, freq: teeth.map(freqOf), pins, at, ns, step };
};

/** a tune brought in by scripts/import-tune.py: its own keys, length (steps) and tempo (seconds per step) */
export const userTune = (u: { teeth: readonly string[]; pins: readonly (readonly [number, number])[]; ns: number; step: number }): Tune => {
  const ns = Math.min(NSMAX, u.ns);
  const at: number[][] = Array.from({ length: ns }, () => []);
  const pins: [number, number][] = [];
  for (const [s, t] of u.pins) if (s >= 0 && s < ns && t >= 0 && t < Math.min(MAXT, u.teeth.length) && !at[s].includes(t)) { at[s].push(t); pins.push([s, t]); }
  return { teeth: u.teeth.slice(0, MAXT), freq: u.teeth.slice(0, MAXT).map(freqOf), pins, at, ns, step: u.step };
};

// 24 steel reeds, low (left, long) to high (right, short)
export const REEDS = ['D3', 'G3', 'A3', 'D4', 'E4', 'F#4', 'G4', 'A4', 'B4', 'C#5', 'D5', 'E5', 'F#5', 'G5', 'A5', 'B5', 'C#6', 'D6', 'E6', 'F#6', 'G6', 'A6', 'B6', 'D7'] as const;
export const REED_TUNE = tune(REEDS, [
  ...run(0, ['D3', 'A3', 'D4', 'F#4', 'A4', 'D5', 'F#5', 'A5', 'D6']),          // the opening sweep: the whole comb, left to right
  ...bar(0, [0, 0, 0, 'F#6', 'E6', 'D6', 'A5', 'D6'], [0, 0, 0, 0, 'D4', 'A4', 'F#4', 'A4']),
  ...bar(32, ['B5', 'D6', 'G6', 'F#6', 'E6', 'D6', 'B5', 'D6'], ['G3', 'D4', 'G4', 'B4', 'G3', 'D4', 'G4', 'B4']),
  ...bar(64, ['F#6', 'A6', 'B6', 'A6', 'F#6', 'D6', 'E6', 'F#6'], ['D3', 'A3', 'D4', 'F#4', 'A4', 'F#4', 'D4', 'A3']),
  ...bar(96, ['E6', 'C#6', 'A5', 'C#6', 'E6', 'A6', 0, 'A5'], ['A3', 'E4', 'A4', 'C#5', 'A3', 'E4', 'A4', 'C#5']),
  ...run(125, ['B5', 'C#6']),
]);

// 8 toy bars, one octave
export const BARS = ['D5', 'E5', 'F#5', 'G5', 'A5', 'B5', 'C#6', 'D6'] as const;
// "Twinkle, Twinkle, Little Star" in D, one note every 4 steps at 152 to the minute; a lower bar under the first note
// of a pair where there is one, and a C#-D sparkle in the rests so that every bar gets to sing. 6 bars, 3 turns.
const sparkle = (step: number): P[] => [[step, 'C#6'], [step + 2, 'D6']];
const LINE: P[] = [
  ...bar(0, ['D5', 'D5', 'A5', 'A5', 'B5', 'B5', 'A5', 0], [0, 0, 'D5', 0, 'G5', 0, 'F#5', 0]),          // Twinkle, twinkle, little star
  ...sparkle(28),
  ...bar(32, ['G5', 'G5', 'F#5', 'F#5', 'E5', 'E5', 'D5', 0], ['D5', 0, 'D5', 0, 0, 0, 0, 0]),            // how I wonder what you are
];
const HIGH: P[] = [
  ...bar(0, ['A5', 'A5', 'G5', 'G5', 'F#5', 'F#5', 'E5', 0], ['D5', 0, 'E5', 0, 'D5', 0, 0, 0]),         // up above the world so high
  ...run(28, ['D6']),
  ...bar(32, ['A5', 'A5', 'G5', 'G5', 'F#5', 'F#5', 'E5', 0], ['D5', 0, 'E5', 0, 'D5', 0, 0, 0]),        // like a diamond in the sky
  ...sparkle(60),
];
const shift = (list: P[], by: number): P[] => list.map(([s2, n]) => [s2 + by, n]);
export const STAR_TUNE = tune(BARS, [...LINE, ...shift(HIGH, 64), ...shift(LINE, 128)], 192, 60 / 152 / 4);
