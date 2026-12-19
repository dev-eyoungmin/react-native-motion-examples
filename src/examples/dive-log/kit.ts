// Drawing helpers shared by the screen: colours, type, numbers. Everything is laid out in a 390 x 844 point frame
// and the screen scales that frame to its width.
// In a worklet a default parameter cannot name an outside value (the worklet does not carry it to the UI thread),
// so defaults such as P.hair are filled in the body.
import { Platform } from 'react-native';
import { Skia, matchFont, type SkCanvas, type SkFont, type SkPaint } from 'react-native-skia';

export const W0 = 390, H0 = 844;
export const P = {
  bg: '#FFFFFF', ink: '#0F1419', sec: '#69727D', ter: '#A2A9B1', hair: '#E4E7EB', acc: '#0B76B8',
  sky0: '#B9D5E6', sky1: '#DDECF4',
};

/** a colour: '#RRGGBB', or [r, g, b, alpha] with r, g, b in 0..255 */
export type Col = string | number[];
/** a type style: [weight, size] */
export type FS = number[];
/** fonts[weight index]: 400, 500, 600, 700 */
export type Fonts = SkFont[];
/** what every drawing call needs: the canvas, one paint, the alpha everything is multiplied by, the fonts, and a
 *  colour to fill in (so a frame does not make hundreds of little arrays for the garbage collector) */
export type K = { c: SkCanvas; p: SkPaint; a: number; F: Fonts; q: Float32Array };

const WEIGHTS = [400, 500, 600, 700];
/** the system font; Android's is sans-serif ('System' matches no font there) */
const SANS = Platform.OS === 'ios' ? 'System' : 'sans-serif';
export function makeFonts(): Fonts {
  const fm = Skia.FontMgr.System();
  return WEIGHTS.map((w) => {
    try {
      const tf = fm.matchFamilyStyle(SANS, { weight: w, width: 5, slant: 0 } as never);
      if (tf) {
        const f = Skia.Font(tf, 12);
        if (!f.getGlyphIDs('Dive 0').some((g) => g === 0)) return f;
      }
    } catch { /* fall back */ }
    return matchFont({ fontFamily: SANS, fontSize: 12, fontWeight: String(w) as never });
  });
}

export function kit(c: SkCanvas, F: Fonts): K {
  'worklet';
  const p = Skia.Paint();
  p.setAntiAlias(true);
  return { c, p, a: 1, F, q: new Float32Array(4) };
}

// ---------- numbers ----------
export function clamp(x: number, a = 0, b = 1) { 'worklet'; return Math.min(b, Math.max(a, x)); }
export function lerp(a: number, b: number, t: number) { 'worklet'; return a + (b - a) * t; }
export function seg(t: number, a: number, b: number) { 'worklet'; return clamp((t - a) / (b - a)); }
export function sstep(a: number, b: number, x: number) { 'worklet'; const u = clamp((x - a) / (b - a)); return u * u * (3 - 2 * u); }

// ---------- colour ----------
export function hexRGB(h: string) { 'worklet'; const p = parseInt(h.slice(1, 7), 16); return [(p >> 16) & 255, (p >> 8) & 255, p & 255]; }
const WHITE = [255, 255, 255];

/** sets the shared paint: colour × alpha × the current alpha, filled or stroked */
export function paint(k: K, col: Col, a = 1, stroke = 0): SkPaint {
  'worklet';
  const c = col === '#FFFFFF' ? WHITE : typeof col === 'string' ? hexRGB(col) : col;
  const al = (typeof col === 'string' ? 1 : (col[3] ?? 1)) * a * k.a;
  k.p.setShader(null);
  k.p.setMaskFilter(null);
  const q = k.q;
  q[0] = c[0] / 255; q[1] = c[1] / 255; q[2] = c[2] / 255; q[3] = al;
  k.p.setColor(q);
  if (stroke > 0) { k.p.setStyle(1); k.p.setStrokeWidth(stroke); k.p.setStrokeCap(1); k.p.setStrokeJoin(1); }
  else k.p.setStyle(0);
  return k.p;
}

export function fillRect(k: K, x: number, y: number, w: number, h: number, col: Col, a = 1) { 'worklet'; k.c.drawRect({ x, y, width: w, height: h }, paint(k, col, a)); }
export function hair(k: K, x1: number, x2: number, y: number, col?: Col, lw = 0.67) { 'worklet'; fillRect(k, x1, y - lw / 2, x2 - x1, lw, col ?? P.hair); }

// ---------- type ----------
export function F(w: number, s: number): FS { 'worklet'; return [w, s]; }
function font(k: K, fs: FS): SkFont {
  'worklet';
  const w = fs[0], i = w < 450 ? 0 : w < 575 ? 1 : w < 675 ? 2 : 3;
  const f = k.F[i];
  f.setSize(fs[1]);
  return f;
}
export function tw(k: K, s: string, fs: FS) { 'worklet'; return font(k, fs).getTextWidth(s); }
export function txt(k: K, s: string, x: number, y: number, fs: FS, col: Col, align = 'left') {
  'worklet';
  if (!s) return;
  let x0 = x;
  if (align !== 'left') { const w = tw(k, s, fs); x0 = align === 'center' ? x - w / 2 : x - w; }
  k.c.drawText(s, x0, y, paint(k, col), font(k, fs));
}
/** right-aligned at x, digits in equal slots so a changing number does not shuffle sideways */
export function num(k: K, s: string, x: number, y: number, fs: FS, col: Col) {
  'worklet';
  const f = font(k, fs), p = paint(k, col);
  const dw = f.getTextWidth('0');
  let w = 0;
  for (let i = 0; i < s.length; i++) w += s[i] >= '0' && s[i] <= '9' ? dw : f.getTextWidth(s[i]);
  let x0 = x - w;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i], isD = ch >= '0' && ch <= '9', cw = isD ? dw : f.getTextWidth(ch);
    k.c.drawText(ch, x0 + (isD ? (dw - f.getTextWidth(ch)) / 2 : 0), y, p, f);
    x0 += cw;
  }
}
/** mm:ss */
export function clock(sec: number) {
  'worklet';
  const t = Math.max(0, Math.floor(sec)), m = Math.floor(t / 60), s = t % 60;
  return `${m}:${s < 10 ? '0' : ''}${s}`;
}
export function chevronLeft(k: K, x: number, y: number, col: Col) {
  'worklet';
  const b = Skia.PathBuilder.Make();
  b.moveTo(x + 6, y - 7.5).lineTo(x, y).lineTo(x + 6, y + 7.5);
  k.c.drawPath(b.build(), paint(k, col, 1, 2.4));
}
