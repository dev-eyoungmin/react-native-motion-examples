// The album cover of the toy look, painted by Skia: a night sky, a sleepy moon, two hills — and one more star for
// every note that is sung, in the colour of the bar that sang it. A star pops in, twinkles for a while and fades, so
// the sky is as full as the tune is busy.
//
// Skia draws into a CPU raster surface; when the picture changes its pixels go to a small WebGPU texture that the
// TypeGPU shader shows inside the cover's rounded frame. Repainted only when a star is new or still twinkling
// (15 times a second); the mechanism itself is redrawn every frame by the shader alone. What never changes (the sky,
// the moon, the hills) is painted once and kept as an image: a repaint is that image and a few paths. (A star used to
// have a glow too: its blur scaled with the star, which spread it over some sixty pixels at a fifth of a percent, too
// faint to see, and it was most of a repaint's work.)
import { AlphaType, BlurStyle, ColorType, PaintStyle, Skia, StrokeCap, TileMode, type SkCanvas, type SkColor, type SkImage, type SkPaint, type SkPath, type SkShader, type SkSurface } from 'react-native-skia';
import { COVER } from './gpu';

const LIFE = 10, MAX = 56;                // seconds a star lives, most stars at once
const MOON = { x: 0.5, y: 0.43, r: 0.235 };
type RGB = [number, number, number];
type Star = { x: number; y: number; r: number; t0: number; rot: number; ph: number; c: RGB };
const rgba = (r: number, g: number, b: number, a = 1) => Skia.Color(`rgba(${Math.round(Math.min(1, r) * 255)}, ${Math.round(Math.min(1, g) * 255)}, ${Math.round(Math.min(1, b) * 255)}, ${a})`);
const N = COVER;

export class Cover {
  private surface: SkSurface;
  private stars: Star[] = [];
  private last = -1;
  private dirty = true;
  private seed = 11;
  private spark: SkPath; private eye: SkPath; private smile: SkPath;
  private fixed: [number, number, number][] = [];
  private p: SkPaint; private blush: SkPaint; private ink: SkPaint;     // paints, built once
  private sky: SkShader; private halo: SkShader; private moonLit: SkShader; private sheen: SkShader;      // constant shaders
  private cMoon: SkColor; private cCrater: SkColor;
  private base: SkImage;                                                            // painted once: the still picture

  constructor() {
    const s = Skia.Surface.MakeRaster(N, N);
    const spark = Skia.Path.MakeFromSVGString('M0 -1 Q0.13 -0.13 1 0 Q0.13 0.13 0 1 Q-0.13 0.13 -1 0 Q-0.13 -0.13 0 -1 Z');     // a four-point sparkle
    const eye = Skia.Path.MakeFromSVGString('M-1 0 A1 1 0 0 1 1 0'), smile = Skia.Path.MakeFromSVGString('M-1 0 A1 1 0 0 0 1 0');
    if (!s || !spark || !eye || !smile) throw new Error('Skia surface or paths unavailable');
    this.surface = s; this.spark = spark; this.eye = eye; this.smile = smile;
    const p = (this.p = Skia.Paint()); p.setAntiAlias(true);
    const blush = (this.blush = Skia.Paint()); blush.setAntiAlias(true); blush.setColor(rgba(1, 0.5, 0.56, 0.6)); blush.setMaskFilter(Skia.MaskFilter.MakeBlur(BlurStyle.Normal, 6, true));
    const ink = (this.ink = Skia.Paint()); ink.setAntiAlias(true); ink.setStyle(PaintStyle.Stroke); ink.setStrokeCap(StrokeCap.Round); ink.setColor(rgba(0.36, 0.25, 0.36));
    const mx = MOON.x * N, my = MOON.y * N, mr = MOON.r * N;
    this.sky = Skia.Shader.MakeLinearGradient({ x: 0, y: 0 }, { x: 0, y: N }, [rgba(0.26, 0.22, 0.56), rgba(0.6, 0.44, 0.84), rgba(1, 0.68, 0.74)], [0, 0.62, 1], TileMode.Clamp);
    this.halo = Skia.Shader.MakeRadialGradient({ x: mx, y: my }, mr * 1.9, [rgba(1, 0.9, 0.7, 0.42), rgba(1, 0.9, 0.7, 0)], null, TileMode.Clamp);
    this.moonLit = Skia.Shader.MakeRadialGradient({ x: mx - mr * 0.35, y: my - mr * 0.4 }, mr * 1.7, [rgba(1, 0.97, 0.82), rgba(0.98, 0.87, 0.66)], null, TileMode.Clamp);
    this.sheen = Skia.Shader.MakeLinearGradient({ x: 0.14 * N, y: 0.14 * N }, { x: 0.36 * N, y: 0.36 * N }, [rgba(1, 1, 1, 0), rgba(1, 1, 1, 0.13), rgba(1, 1, 1, 0)], [0, 0.5, 1], TileMode.Clamp);
    this.cMoon = rgba(1, 0.97, 0.86, 0.9); this.cCrater = rgba(0.97, 0.84, 0.6, 0.55);
    for (let i = 0; i < 9; i++) { const p = this.place(); this.fixed.push([p[0], p[1], 0.006 + this.rnd() * 0.006]); }     // the stars that are always there
    const b = Skia.Surface.MakeRaster(N, N);
    if (!b) throw new Error('Skia surface unavailable');
    this.still(b.getCanvas()); b.flush(); this.base = b.makeImageSnapshot(); b.dispose();
  }
  private rnd() { this.seed = (this.seed * 16807) % 2147483647; return this.seed / 2147483647; }
  /** a free spot in the sky: not on the moon, not behind the hills */
  private place(): [number, number] {
    for (let k = 0; k < 30; k++) {
      const x = 0.07 + this.rnd() * 0.86, y = 0.06 + this.rnd() * 0.6;
      if (Math.hypot(x - MOON.x, y - MOON.y) > MOON.r + 0.07) return [x, y];
    }
    return [0.1, 0.1];
  }

  /** a bar of colour c has just sung */
  star(t: number, c: RGB) {
    const [x, y] = this.place();
    this.stars.push({ x, y, r: 0.022 + this.rnd() * 0.02, t0: t, rot: (this.rnd() - 0.5) * 30, ph: this.rnd() * 6.28, c });
    if (this.stars.length > MAX) this.stars.shift();
    this.dirty = true;
  }

  /** repaint if the picture changed; returns its pixels (RGBA) when it did */
  update(t: number): Uint8Array | null {
    const n0 = this.stars.length;
    this.stars = this.stars.filter((s) => t - s.t0 < LIFE);
    if (this.stars.length !== n0) this.dirty = true;
    if (!this.dirty && !(this.stars.length && t - this.last > 1 / 15)) return null;
    this.dirty = false; this.last = t;
    this.draw(this.surface.getCanvas(), t);
    this.surface.flush();
    const img = this.surface.makeImageSnapshot();
    const px = img.readPixels(0, 0, { width: N, height: N, colorType: ColorType.RGBA_8888, alphaType: AlphaType.Premul });
    img.dispose();
    return px as Uint8Array | null;
  }

  dispose() { this.surface.dispose(); this.base.dispose(); }

  private sparkle(c: SkCanvas, p: SkPaint, x: number, y: number, r: number, rot: number) {
    c.save(); c.translate(x * N, y * N); c.rotate(rot, 0, 0); c.scale(r * N, r * N); c.drawPath(this.spark, p); c.restore();
  }

  /** the sky, the glow round the moon, the stars that are always there, the moon, the hills */
  private still(c: SkCanvas) {
    const { p, blush, ink } = this;
    const all = Skia.XYWHRect(0, 0, N, N);
    p.setShader(this.sky);
    c.drawRect(all, p);
    p.setShader(this.halo);
    c.drawRect(all, p);
    p.setShader(null);
    p.setColor(this.cMoon);
    for (const [x, y, r] of this.fixed) this.sparkle(c, p, x, y, r, 0);
    // the moon: a disc lit from the upper left, craters, cheeks, closed happy eyes, a small smile
    const mx = MOON.x * N, my = MOON.y * N, mr = MOON.r * N;
    p.setShader(this.moonLit);
    c.drawCircle(mx, my, mr, p);
    p.setShader(null);
    p.setColor(this.cCrater);
    for (const [dx, dy, r] of [[-0.1, -0.12, 0.035], [0.13, 0.03, 0.025], [-0.02, 0.15, 0.02]]) c.drawCircle(mx + dx * N, my + dy * N, r * N, p);
    for (const sg of [-1, 1]) c.drawCircle(mx + sg * 0.135 * N, my + 0.055 * N, 0.026 * N, blush);
    const stroke = (path: SkPath, x: number, y: number, r: number) => { c.save(); c.translate(x, y); c.scale(r, r); ink.setStrokeWidth((0.016 * N) / r); c.drawPath(path, ink); c.restore(); };
    for (const sg of [-1, 1]) stroke(this.eye, mx + sg * 0.085 * N, my - 0.005 * N, 0.034 * N);
    stroke(this.smile, mx, my + 0.052 * N, 0.04 * N);
    // two hills
    p.setColor(rgba(0.4, 0.3, 0.66)); c.drawOval(Skia.XYWHRect((0.22 - 0.62) * N, (1.08 - 0.3) * N, 1.24 * N, 0.6 * N), p);
    p.setColor(rgba(0.31, 0.24, 0.55)); c.drawOval(Skia.XYWHRect((0.82 - 0.6) * N, (1.12 - 0.32) * N, 1.2 * N, 0.64 * N), p);
  }

  /** the still picture, a star for every note (they are never on the moon or the hills), the gloss of the sticker */
  private draw(c: SkCanvas, t: number) {
    const { p } = this;
    c.drawImage(this.base, 0, 0);
    for (const s of this.stars) {
      const age = t - s.t0, x = Math.min(1, age / 0.28);
      const pop = 1 + 2.4 * (x - 1) ** 3 + 1.4 * (x - 1) ** 2;                           // in with a little overshoot
      const fade = 1 - Math.min(1, Math.max(0, (age - (LIFE - 2.5)) / 2.5)) ** 2;
      const tw = 1 + 0.2 * Math.sin(5.2 * t + s.ph);                                     // twinkle
      const r = s.r * pop * tw, k = 0.5;
      const col: RGB = [1 + (s.c[0] - 1) * k, 0.98 + (s.c[1] - 0.98) * k, 0.9 + (s.c[2] - 0.9) * k];
      p.setColor(rgba(col[0], col[1], col[2], fade)); this.sparkle(c, p, s.x, s.y, r, s.rot);
      p.setColor(rgba(1, 1, 1, 0.9 * fade)); c.drawCircle(s.x * N, s.y * N, r * 0.2 * N, p);
    }
    p.setShader(this.sheen);
    c.drawRect(Skia.XYWHRect(0, 0, N, N), p);
    p.setShader(null);
  }
}
