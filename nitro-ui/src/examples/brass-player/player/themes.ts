// The looks. A theme is a comb with its tune and voice, how its keys move, and the colours the shader cannot bake.
//   toy    a toy xylophone: eight rainbow bars with faces that wake up and sing "Twinkle, Twinkle, Little Star",
//          candy pins, jelly buttons
//   brass  the mechanism: brass cylinder, 24 steel reeds, enamel over brass that wears
//   night  the same mechanism on a dark plate
import { REED_TUNE, STAR_TUNE, userTune, type Tune } from './song';
import { USER_TUNE } from './tune.user';
import { BAR_WAV, REED_WAV, USER_WAV } from './sfx.gen';

type RGB = [number, number, number];
export type ThemeKey = 'toy' | 'brass' | 'night';
export type Theme = {
  key: ThemeKey; toy: boolean; tune: Tune; voice: 'reed' | 'bar';
  wav: string[];                // native: one sound file per key
  slit: number;                 // gap between keys, frame px
  pinScale: number;             // pin radius, times the stud of the brass cylinder
  wear: boolean;                // paint wears where it is pressed
  swing: number; blur: number;  // how a plucked key moves: the share you can follow, the share that is a blur
  f: [number, number];          // visible swing, Hz, lowest and highest key
  tau: [number, number];        // how long it rings, s
  keys: RGB[];                  // key colours (toy)
  btn: RGB[];                   // paint of the seven buttons
  note: (u: number, i: number) => RGB;
  pointer: RGB; ringWhite: boolean;
  bg: string; ink: string;      // behind the canvas, the stand-in status bar on the web
};

const RAINBOW: RGB[] = [[1, 0.42, 0.44], [1, 0.62, 0.3], [1, 0.82, 0.3], [0.5, 0.82, 0.46], [0.3, 0.78, 0.72], [0.38, 0.66, 0.97], [0.63, 0.53, 0.95], [0.98, 0.53, 0.77]];
const TEAL: RGB = [0.11, 0.44, 0.48], WINE: RGB = [0.5, 0.12, 0.17];
const mix = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const sm = (x: number) => { const t = Math.min(1, Math.max(0, (x - 0.3) / 0.4)); return t * t * (3 - 2 * t); };
/** n colours along the rainbow */
const rainbow = (n: number): RGB[] => Array.from({ length: n }, (_, i) => {
  const x = n > 1 ? (i / (n - 1)) * (RAINBOW.length - 1) : 0, k = Math.min(RAINBOW.length - 2, Math.floor(x));
  return mix(RAINBOW[k], RAINBOW[k + 1], x - k);
});
const toyTune = USER_TUNE ? userTune(USER_TUNE) : STAR_TUNE;      // scripts/import-tune.py swaps the tune of the toy look
const toyKeys = rainbow(toyTune.teeth.length);
const mech = { toy: false, tune: REED_TUNE, wav: REED_WAV as string[], voice: 'reed' as const, slit: 4.71, pinScale: 1, wear: true, swing: 0.62, blur: 0.38, f: [7.5, 16] as [number, number], tau: [0.42, 0.22] as [number, number], keys: [] as RGB[] };

export const THEMES: Record<ThemeKey, Theme> = {
  toy: {
    key: 'toy', toy: true, tune: toyTune, wav: (USER_TUNE ? USER_WAV : BAR_WAV) as string[], voice: 'bar', slit: toyTune.teeth.length > 9 ? 11 : 15, pinScale: 2.6, wear: false, swing: 1, blur: 0, f: [5.5, 8.5], tau: [0.3, 0.22],
    keys: toyKeys,
    btn: [[1, 0.47, 0.5], [1, 0.76, 0.28], [1, 0.76, 0.28], [1, 0.55, 0.72], [0.36, 0.8, 0.7], [0.42, 0.68, 0.98], [0.66, 0.56, 0.95]],
    note: (_u, i) => toyKeys[i % toyKeys.length],
    pointer: [1, 0.48, 0.6], ringWhite: false, bg: '#FFF4EB', ink: '#4A3B52',
  },
  brass: {
    key: 'brass', ...mech, btn: Array.from({ length: 7 }, () => TEAL),
    note: (u) => mix([0.1, 0.5, 0.52], [0.95, 0.38, 0.3], sm(u)),
    pointer: [0.82, 0.2, 0.16], ringWhite: true, bg: '#E6DECC', ink: '#3C362C',
  },
  night: {
    key: 'night', ...mech, btn: Array.from({ length: 7 }, () => WINE),
    note: (u) => mix([0.98, 0.8, 0.42], [1, 0.5, 0.42], sm(u)),
    pointer: [0.9, 0.24, 0.2], ringWhite: true, bg: '#161A27', ink: '#ECE4D2',
  },
};
export const ORDER: ThemeKey[] = ['toy', 'brass', 'night'];
