// The name in single-stroke script: each glyph of EMS Allure is a few polylines, smoothed (centripetal Catmull-Rom)
// and given a nib width that is heavy on the down-left strokes and light on the hairlines, tapered at both ends.
// The pen walks the strokes in order, a short lift (GAP) between them; the dots of i and j come at the end of the
// word, like handwriting, unless one was already put down. All lengths in mm on the card.
import { DEFAULT_ADV, GLYPHS } from './glyphs';

export const EM = 10.2, BASE = 45.5, X0 = 9.0, HAIR = 0.24, HEAVY = 0.95, GAP = 1.2;
const REVERSE: Record<string, number[]> = { a: [0] };   // glyph -> sub-paths the font draws end-to-start

export type Stroke = {
  ci: number;            // index of its character in the name
  dot: boolean;          // the dot of an i or j
  x: Float32Array; y: Float32Array;
  s: Float32Array;       // arc length at each point from the stroke's start
  r: Float32Array;       // nib radius at each point
  start: number;         // arc position of the stroke's start along the whole name
  len: number;
};
export type Writing = { text: string; strokes: Stroke[]; L: number };

type P2 = [number, number];
const plen = (p: P2[]) => { let l = 0; for (let i = 1; i < p.length; i++) l += Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]); return l; };
function crPt(p0: P2, p1: P2, p2: P2, p3: P2, t0: number, t1: number, t2: number, t3: number, t: number): P2 {
  const L = (a: P2, b: P2, ta: number, tb: number): P2 => { const w = (tb - ta) || 1e-6; return [((tb - t) * a[0] + (t - ta) * b[0]) / w, ((tb - t) * a[1] + (t - ta) * b[1]) / w]; };
  const A1 = L(p0, p1, t0, t1), A2 = L(p1, p2, t1, t2), A3 = L(p2, p3, t2, t3);
  return L(L(A1, A2, t0, t2), L(A2, A3, t1, t3), t1, t2);
}
function crSmooth(pts: P2[], step: number): P2[] {
  const n = pts.length; const ext = (a: P2, b: P2): P2 => [2 * a[0] - b[0], 2 * a[1] - b[1]];
  const P = [ext(pts[0], pts[1]), ...pts, ext(pts[n - 1], pts[n - 2])];
  const out: P2[] = []; const dd = (a: P2, b: P2) => Math.max(Math.hypot(b[0] - a[0], b[1] - a[1]), 1e-5) ** 0.5;
  for (let i = 1; i < P.length - 2; i++) {
    const p0 = P[i - 1], p1 = P[i], p2 = P[i + 1], p3 = P[i + 2];
    const t0 = 0, t1 = t0 + dd(p0, p1), t2 = t1 + dd(p1, p2), t3 = t2 + dd(p2, p3);
    const m = Math.max(2, Math.ceil(Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) / step));
    for (let k = 0; k < m; k++) out.push(crPt(p0, p1, p2, p3, t0, t1, t2, t3, t1 + ((t2 - t1) * k) / m));
  }
  out.push(pts[n - 1]); return out;
}
function makeStroke(p: P2[], ci: number, dot: boolean, nib: number): Stroke {
  const n = p.length;
  const x = new Float32Array(n), y = new Float32Array(n), s = new Float32Array(n), r = new Float32Array(n);
  const wv = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    x[i] = p[i][0]; y[i] = p[i][1];
    if (i > 0) s[i] = s[i - 1] + Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]);
    const q0 = p[Math.max(i - 2, 0)], q1 = p[Math.min(i + 2, n - 1)];
    const dx = q1[0] - q0[0], dy = q1[1] - q0[1], dl = Math.hypot(dx, dy) || 1;
    const pr = Math.max(0, (dx * -0.287 + dy * 0.958) / dl);
    wv[i] = (HAIR + (HEAVY - HAIR) * Math.pow(pr, 1.5)) * nib;
  }
  const len = s[n - 1];
  for (let i = 0; i < n; i++) {
    let acc = 0, cnt = 0; for (let k = -6; k <= 6; k++) { const j = i + k; if (j >= 0 && j < n) { acc += wv[j]; cnt++; } }
    const ta = Math.min(1, s[i] / 0.7), tb = Math.min(1, (len - s[i]) / 0.5);
    r[i] = 0.5 * Math.max(HAIR * 0.7 * nib, (acc / cnt) * (0.55 + 0.45 * ta) * (0.6 + 0.4 * tb));
  }
  return { ci, dot, x, y, s, r, start: 0, len };
}

/** the name's width at full size (mm), from the glyph advances */
export function naturalWidth(text: string) {
  let a = 0; for (const ch of text) a += ch === ' ' ? GLYPHS[' ']?.[0] ?? DEFAULT_ADV : GLYPHS[ch]?.[0] ?? DEFAULT_ADV;
  return (a * EM) / 1000;
}

/** dotsDown: characters whose dot is already on the card (it stays where it was written).
 *  scale < 1 for a long name: smaller letters, the nib a little finer. */
export function buildWriting(text: string, dotsDown: Set<number>, scale = 1): Writing {
  const sc = (EM * scale) / 1000; const nib = 0.55 + 0.45 * scale; const out: Stroke[] = []; let pen = 0; let pending: Stroke[] = [];
  for (let ci = 0; ci < text.length; ci++) {
    const ch = text[ci];
    if (ch === ' ') { out.push(...pending); pending = []; pen += GLYPHS[' ']?.[0] ?? DEFAULT_ADV; continue; }
    const gl = GLYPHS[ch]; if (!gl) { pen += DEFAULT_ADV; continue; }
    gl[1].forEach((flat, si) => {
      const pts: P2[] = [];
      for (let k = 0; k + 1 < flat.length; k += 2) pts.push([X0 + (pen + flat[k]) * sc, BASE - flat[k + 1] * sc]);
      if (pts.length < 2) return;
      if ((REVERSE[ch] ?? []).includes(si)) pts.reverse();
      const isDot = (ch === 'i' || ch === 'j') && plen(pts) < 1.0 * scale;
      const st = makeStroke(crSmooth(pts, 0.03), ci, isDot, nib);
      if (isDot && !dotsDown.has(ci)) pending.push(st); else out.push(st);
    });
    pen += gl[0];
  }
  out.push(...pending);
  let L = 0; for (const s of out) { s.start = L; L += s.len + GAP; }
  return { text, strokes: out, L: out.length ? L - GAP : 0 };
}

/** first point index with s >= v (binary search) */
function lower(s: Float32Array, v: number) { let a = 0, b = s.length; while (a < b) { const m = (a + b) >> 1; if (s[m] < v) a = m + 1; else b = m; } return a; }

/** the nib stamps between arc positions a (excluded) and b: [x, y, r] mm, appended to out */
export function stampsBetween(w: Writing, a: number, b: number, out: number[]) {
  for (const st of w.strokes) {
    if (st.start + st.len <= a || st.start > b) continue;
    let i = lower(st.s, a - st.start);
    if (i < st.s.length && st.s[i] + st.start <= a) i++;
    for (; i < st.s.length && st.s[i] + st.start <= b; i++) out.push(st.x[i], st.y[i], st.r[i]);
  }
}

/** the stroke under the pen at arc position v, or -1 while it is lifted */
export function strokeAt(w: Writing, v: number) {
  for (let k = 0; k < w.strokes.length; k++) { const st = w.strokes[k]; if (v < st.start) return -1; if (v <= st.start + st.len) return k; }
  return -1;
}

/** arc position where the strokes of characters from index n on begin (the name up to n is everything before it) */
export function prefixEnd(w: Writing, n: number) {
  for (const st of w.strokes) if (st.ci >= n) return st.start;
  return w.L;
}

/** where the pen is at arc position v: [x, y] mm, or null while it is lifted between strokes */
export function penAt(w: Writing, v: number): [number, number] | null {
  for (const st of w.strokes) {
    if (v < st.start) return null;
    if (v <= st.start + st.len) {
      const q = v - st.start; const i = Math.min(Math.max(lower(st.s, q), 1), st.s.length - 1);
      const t = (q - st.s[i - 1]) / Math.max(st.s[i] - st.s[i - 1], 1e-6);
      return [st.x[i - 1] + (st.x[i] - st.x[i - 1]) * t, st.y[i - 1] + (st.y[i] - st.y[i - 1]) * t];
    }
  }
  return null;
}

/** the dots already put down (or being put down) at arc position v */
export function dotsDownAt(w: Writing, v: number, into: Set<number>) {
  for (const st of w.strokes) if (st.dot && st.start < v) into.add(st.ci);
}
