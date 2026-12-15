// What every scene shares: the scale from the design frame to the screen, fonts, shaders, the recording finger.
import { withTiming, type SharedValue } from 'react-native-reanimated';
import { ALLDAY1, DAYS1, G1, NOW1, WEEK1 } from './data';
import type { Ink } from './ink';
import { P, W0, H0, allDay, fillRect, grid, header, nowLine, strip5, evW, touch, type Fonts, type K } from './kit';

export type Stage = {
  /** screen points per design point */
  s: number;
  /** screen pixels per design point, for the shaders' edges */
  ppl: number;
  F: Fonts;
  ink: Ink;
  /** draw the finger (launch argument -touches 1) */
  touches: boolean;
  /** holds: milliseconds before Mina's pick comes in (launch argument -autoplay) */
  autoplay: number;
};

export type Finger = { x: SharedValue<number>; y: SharedValue<number>; a: SharedValue<number> };
export function fingerDown(f: Finger, x: number, y: number) {
  'worklet';
  f.x.value = x;
  f.y.value = y;
  f.a.value = withTiming(1, { duration: 90 });
}
export function fingerMove(f: Finger, x: number, y: number) { 'worklet'; f.x.value = x; f.y.value = y; }
export function fingerUp(f: Finger) { 'worklet'; f.a.value = withTiming(0, { duration: 200 }); }
/** the finger, at (x, y) with alpha a, when the recording asks for it */
export function drawTouch(k: K, x: number, y: number, a: number, on: boolean) {
  'worklet';
  if (on) touch(k, x, y, a, 0.88 + 0.12 * a);
}

export function page(k: K) { 'worklet'; fillRect(k, 0, 0, W0, H0 + 60, P.bg); }

/** the week of 14 December as it stands: the screen ① and ② start from */
export function weekScreen1(k: K) {
  'worklet';
  page(k);
  header(k, 'December', '2026');
  strip5(k, DAYS1, 0, 'W51');
  allDay(k, 164, ALLDAY1);
  grid(k, G1);
  WEEK1.forEach((e) => evW(k, G1, e));
  nowLine(k, G1, 0, NOW1);
}
