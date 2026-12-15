// The calendar's look, as worklets that draw on a Skia canvas: colours, type, event blocks, bars and icons.
// Everything is laid out in the 390 x 844 point frame the screens were designed in, and the
// scene scales that frame to the screen's width, so a point here is W/390 points on the phone.
// In a worklet a default parameter cannot name an outside value (the worklet does not carry it to the UI thread),
// so defaults such as P.hair are filled in the body.
import { Platform } from 'react-native';
import { BlurStyle, ClipOp, Skia, matchFont, type SkCanvas, type SkFont, type SkPaint } from 'react-native-skia';

export const W0 = 390, H0 = 844;
export const P = { bg: '#FAF9F6', surf: '#FFFFFF', ink: '#18181B', sec: '#75726C', ter: '#A6A29B', hair: '#E5E1DA', hair2: '#F0ECE6', fill: '#EEEAE3', acc: '#EC4E27' };
export const CAL = { work: '#5961D4', team: '#12978A', personal: '#E0852D', health: '#D84A7A', family: '#5A9B3B', travel: '#2D8ADA', read: '#8A63D2' };
export const PEOPLE: Record<string, string> = { AK: '#9A7B63', SJ: '#5F7E92', MP: '#8A6A8E', LO: '#6E8A5A', JD: '#A0705E', NR: '#5E6FA0' };

/** a colour: '#RRGGBB', or [r, g, b, alpha] with r, g, b in 0..255 */
export type Col = string | number[];
/** a type style: [weight, size, family]; family 0 is SF Pro, 1 New York, 2 SF Pro Rounded */
export type FS = number[];
/** fonts[family][weight]: weights 400, 500, 600, 700 */
export type Fonts = SkFont[][];
/** what every drawing call needs: the canvas, one paint, the alpha everything is multiplied by, the fonts */
export type K = { c: SkCanvas; p: SkPaint; a: number; F: Fonts };
export const NY = 1, SFR = 2;

// System fonts. SF Pro is the "System" family; New York and SF Pro Rounded are system designs that Core Text keeps
// under hidden family names (.AppleSystemUIFontSerif, .AppleSystemUIFontRounded). A name Core Text does not know can
// still come back as a typeface with no glyphs at all (".New York" does), so a face only counts if it can set "Dec".
// Android has none of these: there the screens are set in its own sans-serif and serif.
const WEIGHTS = [400, 500, 600, 700];
const SANS = Platform.OS === 'ios' ? 'System' : 'sans-serif';
export type FontReport = string[];
export function makeFonts(): { F: Fonts; report: FontReport } {
  const fm = Skia.FontMgr.System();
  const report: FontReport = [];
  const family = (label: string, names: string[]) => WEIGHTS.map((w, wi) => {
    for (const n of names) {
      try {
        const tf = fm.matchFamilyStyle(n, { weight: w, width: 5, slant: 0 } as never);
        if (!tf) continue;
        const f = Skia.Font(tf, 12);
        if (f.getGlyphIDs('Dec').some((g) => g === 0)) continue;
        if (wi === 0) report.push(`${label}: ${n}`);
        return f;
      } catch { /* not this name */ }
    }
    if (wi === 0) report.push(`${label}: System (fallback)`);
    return matchFont({ fontFamily: SANS, fontSize: 12, fontWeight: String(w) as never });
  });
  const ios = Platform.OS === 'ios';
  const F = [
    family('sf', [SANS]),
    family('ny', ios ? ['.AppleSystemUIFontSerif', 'Charter'] : ['serif']),
    family('sfr', ios ? ['.AppleSystemUIFontRounded', 'System'] : [SANS]),
  ];
  return { F, report };
}

export function kit(c: SkCanvas, F: Fonts): K {
  'worklet';
  const p = Skia.Paint();
  p.setAntiAlias(true);
  return { c, p, a: 1, F };
}

// ---------- numbers ----------
export function clamp(x: number, a = 0, b = 1) { 'worklet'; return Math.min(b, Math.max(a, x)); }
export function lerp(a: number, b: number, t: number) { 'worklet'; return a + (b - a) * t; }
export function seg(t: number, a: number, b: number) { 'worklet'; return clamp((t - a) / (b - a)); }
export function eOut(x: number) { 'worklet'; return 1 - Math.pow(1 - x, 3); }
export function eIO(x: number) { 'worklet'; return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2; }
export function sstep(a: number, b: number, x: number) { 'worklet'; const u = clamp((x - a) / (b - a)); return u * u * (3 - 2 * u); }
/** one label giving way to another in the same place: the old one is gone before the new one comes */
export function outA(k: number) { 'worklet'; return 1 - seg(k, 0, 0.45); }
export function inA(k: number) { 'worklet'; return seg(k, 0.55, 1); }

// ---------- colour ----------
export function hexRGB(h: string) { 'worklet'; const p = parseInt(h.slice(1, 7), 16); return [(p >> 16) & 255, (p >> 8) & 255, p & 255]; }
export function rgba(h: string, a: number): number[] { 'worklet'; const c = hexRGB(h); return [c[0], c[1], c[2], a]; }
export function mixHex(a: string, b: string, t: number) {
  'worklet';
  const pa = hexRGB(a), pb = hexRGB(b);
  let s = '#';
  for (let i = 0; i < 3; i++) { const v = Math.round(lerp(pa[i], pb[i], t)); s += (v < 16 ? '0' : '') + v.toString(16); }
  return s;
}
/** a colour as 0..1 floats, for shader uniforms */
export function unit(h: string): number[] { 'worklet'; const c = hexRGB(h); return [c[0] / 255, c[1] / 255, c[2] / 255, 1]; }

/** sets the shared paint: colour × alpha × the current alpha, filled or stroked */
export function paint(k: K, col: Col, a = 1, stroke = 0): SkPaint {
  'worklet';
  const c = typeof col === 'string' ? hexRGB(col) : col;
  const al = (typeof col === 'string' ? 1 : (col[3] ?? 1)) * a * k.a;
  k.p.setColor(Float32Array.of(c[0] / 255, c[1] / 255, c[2] / 255, al));
  if (stroke > 0) { k.p.setStyle(1); k.p.setStrokeWidth(stroke); k.p.setStrokeCap(1); k.p.setStrokeJoin(1); }
  else k.p.setStyle(0);
  return k.p;
}
export function alphaDo(k: K, a: number, fn: () => void) { 'worklet'; if (a <= 0.003) return; const a0 = k.a; k.a *= a; fn(); k.a = a0; }

// ---------- shapes ----------
export function rrect(x: number, y: number, w: number, h: number, r: number) {
  'worklet';
  r = Math.max(0, Math.min(r, w / 2, h / 2));
  return Skia.RRectXY(Skia.XYWHRect(x, y, w, h), r, r);
}
export function fillRR(k: K, x: number, y: number, w: number, h: number, r: number, col: Col, a = 1) {
  'worklet';
  if (w <= 0 || h <= 0) return;
  k.c.drawRRect(rrect(x, y, w, h, r), paint(k, col, a));
}
export function fillRect(k: K, x: number, y: number, w: number, h: number, col: Col, a = 1) { 'worklet'; k.c.drawRect(Skia.XYWHRect(x, y, w, h), paint(k, col, a)); }
export function circle(k: K, x: number, y: number, r: number, col: Col, a = 1) { 'worklet'; k.c.drawCircle(x, y, r, paint(k, col, a)); }
export function hair(k: K, x1: number, x2: number, y: number, col?: Col, lw = 0.67) { 'worklet'; fillRect(k, x1, y - lw / 2, x2 - x1, lw, col ?? P.hair); }
export function vhair(k: K, x: number, y1: number, y2: number, col?: Col, lw = 0.67) { 'worklet'; fillRect(k, x - lw / 2, y1, lw, y2 - y1, col ?? P.hair); }
/** a soft shadow under a rounded rectangle (what CSS calls blur b is a Gaussian of sigma b/2) */
export function shadowRR(k: K, x: number, y: number, w: number, h: number, r: number, rgbaCol: number[], blur: number, dy: number) {
  'worklet';
  const sp = Skia.Paint();
  sp.setAntiAlias(true);
  sp.setColor(Float32Array.of(rgbaCol[0] / 255, rgbaCol[1] / 255, rgbaCol[2] / 255, rgbaCol[3] * k.a));
  sp.setMaskFilter(Skia.MaskFilter.MakeBlur(BlurStyle.Normal, blur / 2, true));
  k.c.drawRRect(rrect(x, y + dy, w, h, r), sp);
}

// ---------- type ----------
export function F(w: number, s: number, fam = 0): FS { 'worklet'; return [w, s, fam]; }
function font(k: K, fs: FS): SkFont {
  'worklet';
  const w = fs[0], i = w < 450 ? 0 : w < 575 ? 1 : w < 675 ? 2 : 3;
  const f = k.F[fs[2] ?? 0][i];
  f.setSize(fs[1]);
  return f;
}
/** advance width, as a browser measures it (letter spacing after every letter) */
export function tw(k: K, s: string, fs: FS, ls = 0) { 'worklet'; return font(k, fs).getTextWidth(s) + ls * s.length; }
export function txt(k: K, s: string, x: number, y: number, fs: FS, col: Col, align = 'left', ls = 0) {
  'worklet';
  if (!s) return;
  let x0 = x;
  if (align !== 'left') { const w = tw(k, s, fs, ls); x0 = align === 'center' ? x - w / 2 : x - w; }
  const f = font(k, fs), p = paint(k, col);
  if (!ls) { k.c.drawText(s, x0, y, p, f); return; }
  for (let i = 0; i < s.length; i++) { k.c.drawText(s[i], x0, y, p, f); x0 += f.getTextWidth(s[i]) + ls; }
}
export function fit(k: K, s: string, fs: FS, maxW: number) {
  'worklet';
  if (tw(k, s, fs) <= maxW) return s;
  let t = s;
  while (t.length > 1 && tw(k, t + '…', fs) > maxW) t = t.slice(0, -1);
  return t.trimEnd() + '…';
}
export function wrap2(k: K, s: string, fs: FS, maxW: number): string[] {
  'worklet';
  if (tw(k, s, fs) <= maxW) return [s];
  const words = s.split(' ');
  let a = words[0], i = 1;
  while (i < words.length && tw(k, a + ' ' + words[i], fs) <= maxW) a += ' ' + words[i++];
  if (tw(k, a, fs) > maxW) return [fit(k, s, fs, maxW)];
  const rest = words.slice(i).join(' ');
  return rest ? [a, fit(k, rest, fs, maxW)] : [a];
}

// ---------- times ----------
export function hm(hf: number, ap = false) {
  'worklet';
  let h = Math.floor(hf + 1e-6), m = Math.round((hf - h) * 60);
  if (m === 60) { h++; m = 0; }
  const s = `${((h + 11) % 12) + 1}:${m < 10 ? '0' : ''}${m}`;
  return ap ? s + (h < 12 ? ' AM' : ' PM') : s;
}
/** on the hour without the minutes: 1–3, 2:30–4:15 */
export function hmC(hf: number) { 'worklet'; const s = hm(hf); return s.endsWith(':00') ? s.slice(0, -3) : s; }
export function hourLabel(h: number) { 'worklet'; return h === 12 ? 'Noon' : `${((h + 11) % 12) + 1} ${h < 12 ? 'AM' : 'PM'}`; }
export function durTxt(hrs: number) {
  'worklet';
  const mins = Math.round(hrs * 60), h = Math.floor(mins / 60), m = mins % 60;
  return h ? (m ? `${h} h ${m} m` : `${h} h`) : `${m} m`;
}

// ---------- icons ----------
function pen(k: K, col: Col, lw = 1.7) { 'worklet'; return paint(k, col, 1, lw); }
export function icSearch(k: K, x: number, y: number, col?: Col) {
  'worklet';
  const p = pen(k, col ?? P.ink);
  k.c.drawCircle(x - 1.5, y - 1.5, 7, p);
  k.c.drawLine(x + 3.7, y + 3.7, x + 8.6, y + 8.6, p);
}
export function icInbox(k: K, x: number, y: number, col?: Col) {
  'worklet';
  const p = pen(k, col ?? P.ink);
  k.c.drawRRect(rrect(x - 10, y - 8.5, 20, 17, 4.5), p);
  const b = Skia.PathBuilder.Make();
  b.moveTo(x - 10, y + 2).lineTo(x - 4.6, y + 2).lineTo(x - 3.2, y + 4.6).lineTo(x + 3.2, y + 4.6).lineTo(x + 4.6, y + 2).lineTo(x + 10, y + 2);
  k.c.drawPath(b.build(), p);
}
export function icPlus(k: K, x: number, y: number, col: Col, s = 7) {
  'worklet';
  const p = pen(k, col, 2.2);
  k.c.drawLine(x - s, y, x + s, y, p);
  k.c.drawLine(x, y - s, x, y + s, p);
}
export function icVideo(k: K, x: number, y: number, col: Col) {
  'worklet';
  fillRR(k, x, y - 3.4, 7.2, 6.8, 1.6, col);
  const b = Skia.PathBuilder.Make();
  b.moveTo(x + 8, y).lineTo(x + 10.8, y - 2.4).lineTo(x + 10.8, y + 2.4).close();
  k.c.drawPath(b.build(), paint(k, col));
}
export function icPin(k: K, x: number, y: number, col: Col) {
  'worklet';
  circle(k, x + 3.4, y - 1.4, 3.4, col);
  const b = Skia.PathBuilder.Make();
  b.moveTo(x + 0.4, y).lineTo(x + 6.4, y).lineTo(x + 3.4, y + 4.4).close();
  k.c.drawPath(b.build(), paint(k, col));
  circle(k, x + 3.4, y - 1.5, 1.25, P.bg);
}
export function icRepeat(k: K, x: number, y: number, col: Col) {
  'worklet';
  const p = pen(k, col, 1.3);
  const b = Skia.PathBuilder.Make();
  b.addArc(Skia.XYWHRect(x + 0.4, y - 3.6, 7.2, 7.2), 207, 288);
  b.moveTo(x + 0.2, y - 3.6).lineTo(x + 0.5, y - 0.6).lineTo(x + 3.2, y - 1.6);
  k.c.drawPath(b.build(), p);
}
export function avatar(k: K, x: number, y: number, r: number, bg: string, label: string, fg: Col = '#FFFFFF', ring: [string, number] | null = null) {
  'worklet';
  if (ring) circle(k, x, y, r + ring[1], ring[0]);
  circle(k, x, y, r, bg);
  txt(k, label, x, y + r * 0.34, F(650, r * (label.length > 1 ? 0.78 : 0.95)), fg, 'center');
}
/** where a finger is, for screen recordings (launch argument -touches 1) */
export function touch(k: K, x: number, y: number, a: number, s = 1) {
  'worklet';
  if (a <= 0.003) return;
  circle(k, x, y, 21 * s, [60, 56, 50, 0.16 * a]);
  k.c.drawCircle(x, y, 21 * s, paint(k, [60, 56, 50, 0.3 * a], 1, 1.5));
  // a light ring inside the dark one, so the finger also shows on a dark button
  k.c.drawCircle(x, y, 21 * s - 1.5, paint(k, [255, 255, 255, 0.55 * a], 1, 1.3));
}

// ---------- the calendar ----------
export type Grid = { y0: number; ph: number; h0: number; h1: number };
export const GX = 46, GR = 384, CW = (GR - GX) / 5;
export function colX(i: number) { 'worklet'; return GX + i * CW; }
export function yOf(G: Grid, h: number) { 'worklet'; return G.y0 + (h - G.h0) * G.ph; }
export function hOf(G: Grid, y: number) { 'worklet'; return G.h0 + (y - G.y0) / G.ph; }

/** where the month starts: after the back button (BACK), which the screen lays over the header */
export const MX = 40;
export const BACK = { x: 4, y: 63, w: 36, h: 44 };
export function header(k: K, month: string, year: string) {
  'worklet';
  const b = Skia.PathBuilder.Make();
  b.moveTo(25, 75.5).lineTo(17, 85).lineTo(25, 94.5);
  k.c.drawPath(b.build(), pen(k, P.ink, 2.2));
  txt(k, month, MX, 96, F(600, 31, NY), P.ink);
  txt(k, year, MX + tw(k, month, F(600, 31, NY)) + 9, 96, F(400, 20, NY), P.ter);
  icSearch(k, 294, 85);
  icInbox(k, 330, 85);
  circle(k, 339, 77, 4.2, P.acc);
  avatar(k, 365, 85, 15, '#E8E1D5', 'RL', P.ink);
}
export function strip5(k: K, days: [string, number][], today: number, wk: string) {
  'worklet';
  txt(k, wk, GX / 2 + 2, 143, F(600, 10, SFR), P.ter, 'center', 0.4);
  days.forEach(([d, n], i) => {
    const cx = colX(i) + CW / 2;
    txt(k, d, cx, 121, F(600, 10.5), i === today ? P.acc : P.sec, 'center', 0.9);
    if (i === today) { circle(k, cx, 138, 15.5, P.acc); txt(k, String(n), cx, 144, F(650, 17, SFR), '#FFFFFF', 'center'); }
    else txt(k, String(n), cx, 144, F(550, 17, SFR), P.ink, 'center');
  });
  hair(k, 0, W0, 162);
}
export function strip7(k: K, days: [string, number][], today: number, sel: number) {
  'worklet';
  const x0 = 14, cw = (W0 - 28) / 7;
  days.forEach(([d, n], i) => {
    const cx = x0 + (i + 0.5) * cw;
    txt(k, d, cx, 121, F(600, 10.5), i === today ? P.acc : P.sec, 'center', 0.9);
    if (i === sel) { circle(k, cx, 138, 15.5, P.ink); txt(k, String(n), cx, 144, F(650, 17, SFR), '#FFFFFF', 'center'); }
    else txt(k, String(n), cx, 144, F(i === today ? 650 : 550, 17, SFR), i === today ? P.acc : (i === 0 || i === 6 ? P.ter : P.ink), 'center');
  });
  hair(k, 0, W0, 162);
}
export type AllDay = { d: number; n?: number; title: string; c: string };
export function allDay(k: K, y: number, items: AllDay[]) {
  'worklet';
  txt(k, 'all-day', GX - 6, y + 14, F(500, 9.5), P.ter, 'right');
  items.forEach(({ d, n = 1, title, c }) => {
    const x = colX(d) + 2, w = CW * n - 4;
    fillRR(k, x, y + 2, w, 19, 5, mixHex(c, P.bg, 0.84));
    txt(k, fit(k, title, F(600, 10.5), w - 12), x + 7, y + 15.5, F(600, 10.5), mixHex(c, '#000000', 0.42));
  });
  hair(k, 0, W0, y + 26);
}
export type GridOpts = { x0?: number; x1?: number; cols?: number; warp?: (y: number) => number; labelA?: (h: number, y: number) => number };
export function grid(k: K, G: Grid, o: GridOpts = {}) {
  'worklet';
  const x0 = o.x0 ?? GX, x1 = o.x1 ?? GR, cols = o.cols ?? 5, warp = o.warp ?? ((y: number) => y);
  for (let h = G.h0; h <= G.h1; h++) {
    const y = warp(yOf(G, h));
    hair(k, x0, x1, y);
    if (h < G.h1) hair(k, x0, x1, warp(yOf(G, h + 0.5)), P.hair2, 0.5);
    const a = o.labelA ? o.labelA(h, y) : 1;
    alphaDo(k, a, () => txt(k, hourLabel(h), x0 - 7, y + 3.5, F(500, 9.5), P.ter, 'right'));
  }
  for (let i = 1; i < cols; i++) vhair(k, colX(i), yOf(G, G.h0) - 10, yOf(G, G.h1));
}
export function nowLine(k: K, G: Grid, col: number, hf: number) {
  'worklet';
  const y = yOf(G, hf);
  fillRect(k, GX, y - 0.35, GR - GX, 0.7, rgba(P.acc, 0.28));
  fillRect(k, colX(col), y - 0.8, CW, 1.6, P.acc);
  circle(k, colX(col) + 0.5, y, 3.6, P.acc);
  fillRect(k, 4, y - 7, GX - 8, 14, P.bg);
  txt(k, hm(hf), GX - 7, y + 3.5, F(700, 9.5), P.acc, 'right');
}

export type Ev = { d: number; s: number; e: number; c: string; t: string; time?: string; sub?: string; icon?: string; people?: string[]; focus?: boolean; past?: boolean; one?: boolean };
export type EvOpts = {
  c: string; title: string; time?: string; sub?: string; icon?: string; people?: string[]; focus?: boolean; past?: boolean; one?: boolean;
  a?: number; ta?: number; barA?: number; fillA?: number; lift?: number;
};
/** an event block: colour bar, pale fill, title, time and people */
export function ev(k: K, x: number, y: number, w: number, h: number, o: EvOpts) {
  'worklet';
  const a = o.a ?? 1;
  if (a <= 0.003 || h < 1) return;
  const a0 = k.a;
  k.a *= a;
  const c = k.c;
  c.save();
  const lift = o.lift ?? 0;
  if (lift) { c.translate(x + w / 2, y + h / 2); c.scale(1 + 0.025 * lift, 1 + 0.025 * lift); c.translate(-x - w / 2, -y - h / 2); }
  const col = o.past ? mixHex(o.c, '#A39F98', 0.5) : o.c;
  const fill = mixHex(col, P.bg, o.past ? 0.9 : 0.84), tcol = mixHex(col, '#000000', o.past ? 0.3 : 0.42);
  const r = Math.min(6, h / 2), wide = w > 150;
  if (lift) shadowRR(k, x, y, w, h, r, [40, 30, 18, 0.2 * lift], 18, 7 * lift);
  if (o.fillA !== 0) fillRR(k, x, y, w, h, r, fill);
  c.save();
  c.clipRRect(rrect(x, y, w, h, r), ClipOp.Intersect, true);
  if (o.focus) {
    const p = paint(k, rgba(col, 0.13), 1, 1);
    p.setStrokeCap(0);
    const b = Skia.PathBuilder.Make();
    for (let d = -h; d < w + h; d += 7) { b.moveTo(x + d, y + h); b.lineTo(x + d + h, y); }
    c.drawPath(b.build(), p);
  }
  alphaDo(k, o.barA ?? 1, () => fillRect(k, x, y, 3, h, col));
  const ta = o.ta ?? 1;
  if (ta > 0.003 && h >= 12) alphaDo(k, ta, () => {
    const fs = wide ? 13 : 11.5, tf = F(600, fs), lh = fs + 2, tx = x + (wide ? 11 : 7.5);
    const people = o.people;
    const maxW = w - (tx - x) - (wide && people ? 16 + people.length * 12 : 4);
    const two = !wide && h >= 38 && !o.one;
    const lines = two ? wrap2(k, o.title, tf, maxW) : [fit(k, o.title, tf, maxW)];
    const yy = h < 24 ? y + h / 2 + fs * 0.36 : y + (wide ? 17 : 14.5);
    lines.forEach((s, i) => txt(k, s, tx, yy + i * lh, tf, tcol));
    let last = yy + (lines.length - 1) * lh;
    const ny = last + (wide ? 15 : 13);
    const subF = F(500, wide ? 11 : 10), subC = rgba(tcol, 0.74);
    const line2 = wide ? o.sub : o.time;
    if (line2 && ny <= y + h - 3) {
      let ix = tx;
      if (o.icon === 'video') { icVideo(k, ix, ny - 3.6, subC); ix += 14; }
      if (o.icon === 'pin') { icPin(k, ix, ny - 3.4, subC); ix += 11; }
      if (o.icon === 'repeat') { icRepeat(k, ix, ny - 3.4, subC); ix += 12; }
      txt(k, fit(k, line2, subF, x + w - 5 - ix), ix, ny, subF, subC);
      last = ny;
    }
    if (people) {
      const ring: [string, number] = [fill, 1.5];
      if (wide) people.forEach((id, i) => avatar(k, x + w - 14 - (people.length - 1 - i) * 12, y + 14, 7.5, PEOPLE[id], id, '#FFFFFF', ring));
      else if (y + h - 19 >= last + 3) people.forEach((id, i) => avatar(k, tx + 6 + i * 11, y + h - 11, 7, PEOPLE[id], id, '#FFFFFF', ring));
    }
  });
  c.restore();
  c.restore();
  k.a = a0;
}
export function evW(k: K, G: Grid, e: Ev, extra: Partial<EvOpts> = {}) {
  'worklet';
  const x = colX(e.d) + 2, y = yOf(G, e.s) + 1, h = (e.e - e.s) * G.ph - 2;
  ev(k, x, y, CW - 4, h, { c: e.c, title: e.t, time: e.time, icon: e.icon, people: e.people, focus: e.focus, past: e.past, ...extra });
}

// ---------- the bar at the bottom: Today · Day/Week/Month · New, or what just happened ----------
export const BAR = 756;
export function barBase(k: K) { 'worklet'; fillRect(k, 0, BAR, W0, H0 - BAR + 40, P.bg); hair(k, 0, W0, BAR); }
export function barDefault(k: K, a = 1, sel = 1) {
  'worklet';
  alphaDo(k, a, () => {
    txt(k, 'Today', 20, 794, F(600, 16), P.acc);
    const xs = [140, 195, 252], ws = [50, 60, 66];
    fillRR(k, xs[sel] - ws[sel] / 2, 774, ws[sel], 30, 9, P.fill);
    ['Day', 'Week', 'Month'].forEach((n, i) => txt(k, n, xs[i], 794, F(i === sel ? 600 : 500, 15), i === sel ? P.ink : P.sec, 'center'));
    circle(k, 356, 789, 19, P.ink);
    icPlus(k, 356, 789, '#FFFFFF');
  });
}
export function barSummary(k: K, a: number, title: string, sub: string, btn: string | null, link: string | null) {
  'worklet';
  alphaDo(k, a, () => {
    const right = btn ? tw(k, btn, F(600, 15)) + 30 + 26 : link ? tw(k, link, F(600, 15.5)) + 30 : 20;
    txt(k, fit(k, title, F(600, 16), W0 - 20 - right), 20, 786, F(600, 16), P.ink);
    txt(k, fit(k, sub, F(400, 13), W0 - 20 - right), 20, 806, F(400, 13), P.sec);
    if (btn) {
      const bw = tw(k, btn, F(600, 15)) + 30;
      fillRR(k, 374 - bw, 771, bw, 38, 11, P.ink);
      txt(k, btn, 374 - bw / 2, 795, F(600, 15), '#FFFFFF', 'center');
    }
    if (link) txt(k, link, 374, 795, F(600, 15.5), P.acc, 'right');
  });
}
