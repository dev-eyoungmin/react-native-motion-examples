// The dive on the screen: Blue Corner, 47 minutes, depth logged every 10 seconds. Made up, shaped like a wall dive:
// down to 28 m, along the wall slowly coming up, a safety stop at 5 m, then up.
// The chart is the sea in cross-section: x is time, y is depth, the top edge of the water is the surface.

export const DUR = 47 * 60;
export const STEP = 10;
export const NS = DUR / STEP + 1;

// [minute, metres]
const KEYS = [
  [0, 0], [0.45, 3.2], [1.4, 12.6], [2.5, 22.9], [3.3, 27.2], [4.6, 28.4], [6.8, 26.7], [9.6, 24.6], [13.2, 22.9],
  [17, 20.6], [21, 19.1], [25, 16.9], [29, 15.2], [32.8, 13.1], [36, 10.4], [38.4, 7.2], [39.7, 5.4], [40.6, 5.0],
  [43.3, 4.8], [44.6, 3.6], [45.9, 1.6], [47, 0],
];

// a monotone cubic through the keys (no overshoot past a key), plus a little logged unevenness
function pchip(xs: number[], ys: number[], x: number) {
  const n = xs.length;
  let k = 0;
  while (k < n - 2 && x > xs[k + 1]) k++;
  const h = xs.map((v, i) => (i < n - 1 ? xs[i + 1] - v : 1));
  const d = ys.map((v, i) => (i < n - 1 ? (ys[i + 1] - v) / h[i] : 0));
  const m = (i: number) => {
    if (i === 0) return d[0];
    if (i === n - 1) return d[n - 2];
    if (d[i - 1] * d[i] <= 0) return 0;
    const w1 = 2 * h[i] + h[i - 1], w2 = h[i] + 2 * h[i - 1];
    return (w1 + w2) / (w1 / d[i - 1] + w2 / d[i]);
  };
  const t = (x - xs[k]) / h[k], t2 = t * t, t3 = t2 * t;
  return (2 * t3 - 3 * t2 + 1) * ys[k] + (t3 - 2 * t2 + t) * h[k] * m(k) + (-2 * t3 + 3 * t2) * ys[k + 1] + (t3 - t2) * h[k] * m(k + 1);
}

export const DEPTH: number[] = [];
for (let i = 0; i < NS; i++) {
  const t = i * STEP, mn = t / 60;
  const base = pchip(KEYS.map((q) => q[0]), KEYS.map((q) => q[1]), mn);
  const env = Math.min(1, mn / 2, (DUR / 60 - mn) / 2);
  const wig = 0.22 * Math.sin(t / 41) + 0.14 * Math.sin(t / 13.7 + 1.7) + 0.08 * Math.sin(t / 5.3 + 0.4);
  DEPTH.push(Math.max(0, i === NS - 1 ? 0 : base + env * wig));
}

export const MAXD = Math.max(...DEPTH);
export const AVGD = DEPTH.reduce((a, d, i) => (i ? a + (d + DEPTH[i - 1]) / 2 : a), 0) / (NS - 1);

// ---------- the chart, in the 390 x 844 frame ----------
export const L = {
  secTop: 0, ys: 150, secBot: 430, // the sea is the top of the page: sky from the top of the screen, the surface, water below
  x0: 96, x1: 352,                 // 0 and 47 minutes (the boat sits left of the start)
  pxm: 7.6,                        // points per metre of depth
};
export function xOfT(t: number) { 'worklet'; return L.x0 + (t / DUR) * (L.x1 - L.x0); }
export function yOfD(d: number) { 'worklet'; return L.ys + d * L.pxm; }

// the profile as a polyline, and its length so far at every sample: the diver moves along it by distance
export const PX: number[] = [], PY: number[] = [], PL: number[] = [];
for (let i = 0; i < NS; i++) {
  PX.push(L.x0 + ((i * STEP) / DUR) * (L.x1 - L.x0));
  PY.push(L.ys + DEPTH[i] * L.pxm);
  PL.push(i ? PL[i - 1] + Math.hypot(PX[i] - PX[i - 1], PY[i] - PY[i - 1]) : 0);
}
export const LEN = PL[NS - 1];
/** where on the path the bottom part starts (the descent is over) */
export const U_BOTTOM = PL[Math.round(3.3 * 6)];

/** the point u points along the profile: [x, y, seconds, metres] */
export function pathAt(u: number): number[] {
  'worklet';
  if (u <= 0) return [PX[0], PY[0], 0, 0];
  if (u >= LEN) return [PX[NS - 1], PY[NS - 1], DUR, 0];
  let lo = 0, hi = NS - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (PL[m] <= u) lo = m; else hi = m; }
  const a = (u - PL[lo]) / Math.max(1e-6, PL[hi] - PL[lo]);
  return [
    PX[lo] + (PX[hi] - PX[lo]) * a,
    PY[lo] + (PY[hi] - PY[lo]) * a,
    (lo + a) * STEP,
    DEPTH[lo] + (DEPTH[hi] - DEPTH[lo]) * a,
  ];
}
