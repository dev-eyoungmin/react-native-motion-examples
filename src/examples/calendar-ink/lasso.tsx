// ① Lasso your free time. Draw a rough loop over the days you mean and let go: the loop is closed, the time inside it
// on each day is worked out (rounded inwards to 15 minutes, minus the events there, gaps under 30 minutes dropped),
// and the ink of the loop shrinks into those slots. The bar at the bottom then offers to share them.
import { useMemo } from 'react';
import { StyleSheet } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import { Easing, useDerivedValue, useSharedValue, withTiming } from 'react-native-reanimated';
import { Canvas, Picture, Skia, createPicture } from 'react-native-skia';
import { DAYNAMES, G1, NOW1, WEEK1 } from './data';
import { inkRect, shader } from './ink';
import {
  BAR, CW, F, P, alphaDo, barBase, barDefault, barSummary, colX, durTxt, eOut, hOf, hmC, inA, kit, lerp, mixHex, outA,
  paint, rgba, seg, tw, txt, unit, yOf, type K,
} from './kit';
import { drawTouch, fingerDown, fingerMove, fingerUp, weekScreen1, type Finger, type Stage } from './stage';

type Slot = { d: number; s: number; e: number; r: number[] };
type Loop = { poly: number[]; slots: Slot[]; total: number; box: number[] };
/** everything a frame shows: mode, seconds since letting go, the loop, the finger's points, the finger */
type View = { m: number; T: number; L: Loop | null; pts: number[]; fx: number; fy: number; fa: number };
const N = 96;

/** the closed loop through the finger's points, cut into N equal steps; the first point repeats at the end */
function resample(raw: number[]): number[] {
  'worklet';
  const m = raw.length / 2;
  const cum = [0];
  for (let i = 1; i <= m; i++) {
    const j = i % m;
    cum.push(cum[i - 1] + Math.hypot(raw[2 * j] - raw[2 * i - 2], raw[2 * j + 1] - raw[2 * i - 1]));
  }
  const L = cum[m];
  const out: number[] = [];
  let si = 1;
  for (let q = 0; q < N; q++) {
    const at = (q / N) * L;
    while (si < m && cum[si] < at) si++;
    const i0 = si - 1, j = si % m;
    const t = (at - cum[i0]) / Math.max(1e-6, cum[si] - cum[i0]);
    out.push(lerp(raw[2 * i0], raw[2 * j], t), lerp(raw[2 * i0 + 1], raw[2 * j + 1], t));
  }
  out.push(out[0], out[1]);
  return out;
}
/** where a vertical line at x is inside the closed polygon: [top, bottom] pairs */
function vspans(poly: number[], cx: number): number[][] {
  'worklet';
  const ys: number[] = [];
  for (let i = 0; i + 3 < poly.length; i += 2) {
    const x1 = poly[i], y1 = poly[i + 1], x2 = poly[i + 2], y2 = poly[i + 3];
    if ((x1 <= cx) !== (x2 <= cx)) ys.push(y1 + ((cx - x1) / (x2 - x1)) * (y2 - y1));
  }
  ys.sort((a, b) => a - b);
  const out: number[][] = [];
  for (let i = 0; i + 1 < ys.length; i += 2) out.push([ys[i], ys[i + 1]]);
  return out;
}
/** inside the loop, day by day down the middle of each column: whole quarter hours, not in the past, minus events */
function freeSlots(poly: number[]): { slots: Slot[]; total: number } {
  'worklet';
  const slots: Slot[] = [];
  for (let d = 0; d < 5; d++) {
    vspans(poly, colX(d) + CW / 2).forEach(([ya, yb]) => {
      let lo = Math.max(G1.h0, Math.ceil(hOf(G1, ya) * 4) / 4);
      const hi = Math.min(G1.h1, Math.floor(hOf(G1, yb) * 4) / 4);
      if (d === 0) lo = Math.max(lo, Math.ceil(NOW1 * 4) / 4);
      let free: number[][] = hi > lo ? [[lo, hi]] : [];
      WEEK1.forEach((e) => {
        if (e.d !== d) return;
        const nf: number[][] = [];
        free.forEach(([s, t]) => {
          if (e.e <= s || e.s >= t) nf.push([s, t]);
          else { if (e.s > s) nf.push([s, e.s]); if (e.e < t) nf.push([e.e, t]); }
        });
        free = nf;
      });
      free.forEach(([s, t]) => {
        if (t - s >= 0.5 - 1e-6) slots.push({ d, s, e: t, r: [colX(d) + 3, yOf(G1, s) + 1.5, CW - 6, (t - s) * G1.ph - 3] });
      });
    });
  }
  return { slots, total: slots.reduce((a, s) => a + s.e - s.s, 0) };
}
/** the finger's line, smoothed through the midpoints of its samples */
function drawStroke(k: K, raw: number[], a: number) {
  'worklet';
  const m = raw.length / 2;
  if (m < 2 || a <= 0.003) return;
  const b = Skia.PathBuilder.Make();
  b.moveTo(raw[0], raw[1]);
  for (let i = 1; i < m - 1; i++) b.quadTo(raw[2 * i], raw[2 * i + 1], (raw[2 * i] + raw[2 * i + 2]) / 2, (raw[2 * i + 1] + raw[2 * i + 3]) / 2);
  b.lineTo(raw[2 * m - 2], raw[2 * m - 1]);
  k.c.drawPath(b.build(), paint(k, P.acc, a, 2.6));
}

/** the area the ink can reach: the loop and its slots, with room for the edge */
function inkBox(raw: number[], slots: Slot[]): number[] {
  'worklet';
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  for (let i = 0; i < raw.length; i += 2) { x0 = Math.min(x0, raw[i]); x1 = Math.max(x1, raw[i]); y0 = Math.min(y0, raw[i + 1]); y1 = Math.max(y1, raw[i + 1]); }
  slots.forEach((q) => { x0 = Math.min(x0, q.r[0]); y0 = Math.min(y0, q.r[1]); x1 = Math.max(x1, q.r[0] + q.r[2]); y1 = Math.max(y1, q.r[1] + q.r[3]); });
  return [x0 - 10, y0 - 10, x1 - x0 + 20, y1 - y0 + 20];
}
/** a loop like a hand would draw over Tuesday to Thursday afternoon (for the warm-up below) */
function sampleLoop(): number[] {
  const cp = [[126, 418], [205, 389], [305, 393], [327, 500], [306, 628], [215, 648], [128, 608], [116, 460]];
  const out: number[] = [];
  for (let q = 0; q < 64; q++) {
    const u = (q / 64) * cp.length, i = Math.floor(u), f = u - i, m = cp.length;
    const [a, b, c, d] = [cp[(i + m - 1) % m], cp[i % m], cp[(i + 1) % m], cp[(i + 2) % m]];
    const cr = (j: number) => 0.5 * (2 * b[j] + (c[j] - a[j]) * f + (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j]) * f * f + (3 * b[j] - a[j] - 3 * c[j] + d[j]) * f * f * f);
    out.push(cr(0), cr(1));
  }
  return out;
}

export default function Lasso({ st }: { st: Stage }) {
  const { s, ppl, F: fonts, ink, touches } = st;
  const bg = useMemo(() => createPicture((c) => weekScreen1(kit(c, fonts))), [fonts]);
  const pts = useSharedValue<number[]>([]);
  const mode = useSharedValue(0);                  // 0 waiting, 1 drawing, 2 let go: slots, 3 let go: nothing free
  const t = useSharedValue(0);                     // seconds since letting go
  const loop = useSharedValue<Loop | null>(null);
  const f: Finger = { x: useSharedValue(0), y: useSharedValue(0), a: useSharedValue(0) };

  const pan = usePanGesture({
    minDistance: 0,
    maxPointers: 1,
    onBegin: (e) => {
      'worklet';
      const x = e.x / s, y = e.y / s;
      fingerDown(f, x, y);
      if (y > BAR) return;
      if (mode.value === 1) return;
      mode.value = 1;
      loop.value = null;
      pts.value = [x, y];
    },
    onUpdate: (e) => {
      'worklet';
      const x = e.x / s, y = e.y / s;
      fingerMove(f, x, y);
      if (mode.value === 1) pts.modify((a) => { 'worklet'; a.push(x, y); return a; });
    },
    onFinalize: () => {
      'worklet';
      fingerUp(f);
      if (mode.value !== 1) return;
      const raw = pts.value;
      const closed = raw.concat([raw[0], raw[1]]);
      const { slots, total } = raw.length >= 24 ? freeSlots(closed) : { slots: [], total: 0 };
      t.value = 0;
      t.value = withTiming(3, { duration: 3000, easing: Easing.linear });
      if (!slots.length) { mode.value = 3; return; }
      loop.value = { poly: resample(raw), slots, total, box: inkBox(raw, slots) };
      mode.value = 2;
    },
  });

  // Later looks, drawn once under the page on the first frame (see frame() below): the finger and its line, the ink
  // half way into slots, the slot times and the summary coming in.
  const warm = useMemo<View[]>(() => {
    const raw = sampleLoop();
    const { slots, total } = freeSlots(raw.concat([raw[0], raw[1]]));
    const L: Loop = { poly: resample(raw), slots, total, box: inkBox(raw, slots) };
    return [
      { m: 1, T: 0, L: null, pts: raw, fx: raw[0], fy: raw[1], fa: 1 },
      { m: 2, T: 0.4, L, pts: raw, fx: 0, fy: 0, fa: 0 },
      { m: 2, T: 1, L, pts: raw, fx: 0, fy: 0, fa: 0 },
    ];
  }, []);

  const frame = (k: K, v: View) => {
    'worklet';
    k.c.drawPicture(bg);
    const { m, T, L } = v;
    // the line under the finger, then fading as the ink takes over
    if (m === 1) drawStroke(k, v.pts, 1);
    else if (m === 2) drawStroke(k, v.pts, 1 - seg(T, 0.02, 0.21));
    else if (m === 3) drawStroke(k, v.pts, 1 - seg(T, 0, 0.25));
    if (m === 2 && L) {
      const e = eOut(seg(T, 0.15, 1.0));
      const sl: number[] = [];
      L.slots.forEach((q) => sl.push(q.r[0], q.r[1], q.r[2], q.r[3]));
      const sh = shader(ink.lasso, {
        pts: L.poly, n: N, slots: sl, ns: L.slots.length, e, fa: seg(T, 0, 0.12), lw: lerp(2.3, 1.5, e), fillA: lerp(0.1, 0.12, e), ppl, acc: unit(P.acc),
      });
      inkRect(k, sh, L.box[0], L.box[1], L.box[2], L.box[3]);
      // each slot's times
      alphaDo(k, seg(T, 0.88, 1.22), () => L.slots.forEach((q) => {
        const [x, y, w, h] = q.r, dc = mixHex(P.acc, '#000000', 0.3);
        const lab = `${hmC(q.s)}–${hmC(q.e)}`;
        let fs = 10.5;
        while (fs > 9 && tw(k, lab, F(650, fs)) > w - 14) fs -= 0.25;
        txt(k, lab, x + 7, y + 15, F(650, fs), dc);
        if (h >= 34) txt(k, durTxt(q.e - q.s), x + 7, y + 28, F(500, 10), rgba(dc, 0.72));
      }));
    }
    barBase(k);
    const sw = m === 2 ? seg(T, 0.85, 1.21) : 0;
    barDefault(k, outA(sw));
    if (m === 2 && L) {
      const n = L.slots.length, d0 = DAYNAMES[L.slots[0].d], d1 = DAYNAMES[L.slots[n - 1].d];
      barSummary(k, inA(sw), `${n} open time${n === 1 ? '' : 's'}`, `${d0 === d1 ? d0 : `${d0} – ${d1}`} · ${durTxt(L.total)} · Holds on`, 'Share', null);
    }
    drawTouch(k, v.fx, v.fy, v.fa, touches);
  };

  const pic = useDerivedValue(() => createPicture((c) => {
    const k = kit(c, fonts);
    c.save();
    c.scale(s, s);
    const v: View = { m: mode.value, T: t.value, L: loop.value, pts: pts.value, fx: f.x.value, fy: f.y.value, fa: f.a.value };
    // Until the first touch, the later looks are drawn too, under the page where they can't be seen: the GPU then
    // builds their pipelines (the ink shader, the stroke) and glyphs at launch, not on the frame where each first
    // shows (letting go of the loop held a frame for about 0.2 s without this).
    if (v.m === 0 && v.fa === 0) warm.forEach((w) => frame(k, w));
    frame(k, v);
    c.restore();
  }));

  return (
    <GestureDetector gesture={pan}>
      <Canvas style={StyleSheet.absoluteFill}>
        <Picture picture={pic} />
      </Canvas>
    </GestureDetector>
  );
}
