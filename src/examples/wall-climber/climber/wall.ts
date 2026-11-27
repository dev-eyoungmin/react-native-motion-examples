// The wall, drawn by Skia: glazed subway tiles, and the sticky prints the jelly men leave where they peel off (a faint
// tinted smear with a darker greasy rim, fading over a few seconds). The result lives in a WebGPU texture that the
// TypeGPU jelly shader samples — for the wall itself and for what it sees refracted through the jelly.
//
// iOS / Android (Skia on Graphite): Skia and WebGPU share one Dawn device (importDevice(Skia.getNativeDevice())), and
// Skia draws straight into the WebGPU texture (Skia.Surface.MakeFromGPUTexture) — no copy, no readback.
// Web (Skia on CanvasKit, a different GPU context): Skia draws into a raster surface and the pixels are uploaded with
// queue.writeTexture. Only repainted when the prints change (new ones, or fading).
import { AlphaType, BlendMode, BlurStyle, ColorType, PaintStyle, Skia, StrokeCap, TileMode, type SkCanvas, type SkImage, type SkSurface } from 'react-native-skia';
import type { Print } from './sim';

export const PRINT_LIFE = 7;
const MAXPRINTS = 140;
const COLORS: [number, number, number][] = [[0.96, 0.16, 0.42], [0.42, 0.88, 0.22], [0.22, 0.52, 1.0], [1.0, 0.55, 0.1]];
const rgba = (r: number, g: number, b: number, a = 1) => Skia.Color(`rgba(${Math.round(Math.min(1, r) * 255)}, ${Math.round(Math.min(1, g) * 255)}, ${Math.round(Math.min(1, b) * 255)}, ${a})`);

export class Wall {
  readonly texture: GPUTexture;
  private surface: SkSurface;
  private tiles: SkImage;
  private prints: Print[] = [];
  private lastPaint = -1;
  private dirty = true;
  private readonly native: boolean;
  private fill = Skia.Paint(); private rim = Skia.Paint(); private sheen = Skia.Paint(); private layer = Skia.Paint();
  private groups = new Map<number, Print[]>();

  /** W, H: design size (what the sim and the shader use); pw, ph: texture pixels */
  constructor(private device: GPUDevice, private W: number, private H: number, private pw: number, private ph: number, native: boolean) {
    this.native = native;
    const usage = GPUTextureUsage.TEXTURE_BINDING | (native ? GPUTextureUsage.RENDER_ATTACHMENT : GPUTextureUsage.COPY_DST);
    this.texture = device.createTexture({ size: [pw, ph], format: 'rgba8unorm', usage });
    this.surface = native ? Skia.Surface.MakeFromGPUTexture(this.texture as unknown as { nativePointer: bigint }) : Skia.Surface.MakeRaster(pw, ph)!;
    // the tiles never change: draw them once into their own surface and keep the image
    const ts = (native ? Skia.Surface.MakeOffscreen(pw, ph) : Skia.Surface.MakeRaster(pw, ph))!;
    this.drawTiles(ts.getCanvas());
    ts.flush();
    this.tiles = ts.makeImageSnapshot();
    // the prints' paints never change but for colour and width: made once
    for (const p of [this.fill, this.rim, this.sheen]) { p.setAntiAlias(true); p.setStyle(PaintStyle.Stroke); p.setStrokeCap(StrokeCap.Round); }
    this.fill.setMaskFilter(Skia.MaskFilter.MakeBlur(BlurStyle.Normal, 3, true));
    this.rim.setMaskFilter(Skia.MaskFilter.MakeBlur(BlurStyle.Normal, 1.4, true));
    this.sheen.setMaskFilter(Skia.MaskFilter.MakeBlur(BlurStyle.Normal, 2, true));
    this.fill.setBlendMode(BlendMode.Src);
    // Skia builds what it needs to draw a print (blur, layer, Src) the first time one is drawn, which stalls the
    // first peel for a good half second: draw one now, out of sight (the first update paints the tiles over it)
    this.prints = [{ ax: 40, ay: 40, bx: 80, by: 60, ra: 10, rb: 10, color: 0, t: 0, group: 0 }];
    const c = this.surface.getCanvas();
    c.save(); c.scale(this.pw / this.W, this.ph / this.H); this.drawPrints(c, 0); c.restore();
    this.surface.flush();
    this.prints = [];
  }

  add(prints: Print[]) {
    if (!prints.length) return;
    for (const p of prints) this.prints.push(p);
    if (this.prints.length > MAXPRINTS) this.prints.splice(0, this.prints.length - MAXPRINTS);
    this.dirty = true;
  }

  /** repaint when something changed; fading prints are re-drawn ~15 times a second */
  update(t: number) {
    const ps = this.prints; let j = 0;   // drop the faded ones in place
    for (let i = 0; i < ps.length; i++) if (t - ps[i].t < PRINT_LIFE) ps[j++] = ps[i];
    ps.length = j;
    if (!this.dirty && !(this.prints.length && t - this.lastPaint > 1 / 15)) return;
    if (!this.dirty && !this.prints.length) return;
    this.dirty = false; this.lastPaint = t;
    const c = this.surface.getCanvas();
    c.drawImage(this.tiles, 0, 0);
    c.save();
    c.scale(this.pw / this.W, this.ph / this.H);
    this.drawPrints(c, t);
    c.restore();
    this.surface.flush();
    if (!this.native) {
      const img = this.surface.makeImageSnapshot();
      const px = img.readPixels(0, 0, { width: this.pw, height: this.ph, colorType: ColorType.RGBA_8888, alphaType: AlphaType.Premul });
      if (px) this.device.queue.writeTexture({ texture: this.texture }, px as Uint8Array<ArrayBuffer>, { bytesPerRow: this.pw * 4 }, [this.pw, this.ph]);
      img.dispose();
    }
  }

  // ---------------------------------------------------------------- tiles
  private drawTiles(c: SkCanvas) {
    const { W, H } = this, tw = 216, th = 72, gap = 2.6;
    c.save();
    c.scale(this.pw / W, this.ph / H);
    const paint = Skia.Paint();
    paint.setAntiAlias(true);
    paint.setColor(rgba(0.74, 0.72, 0.68));
    c.drawRect(Skia.XYWHRect(0, 0, W, H), paint);
    for (let row = 0; row * th < H + th; row++) {
      const odd = row % 2;
      for (let col = -1; col * tw < W + tw; col++) {
        const x = col * tw - odd * tw * 0.5, y = row * th;
        const cx = Math.floor((x + odd * tw * 0.5) / tw);
        const v = 0.985 + 0.03 * (((Math.sin(cx * 127.1 + row * 311.7) * 43758.5453) % 1 + 1) % 1);
        const base = [0.955 * v, 0.952 * v, 0.94 * v];
        const r = Skia.XYWHRect(x + gap / 2, y + gap / 2, tw - gap, th - gap);
        // glaze: bright top bevel, darker bottom bevel, flat middle
        paint.setShader(Skia.Shader.MakeLinearGradient(
          { x: 0, y: y }, { x: 0, y: y + th },
          [rgba(base[0] + 0.05, base[1] + 0.05, base[2] + 0.05), rgba(base[0], base[1], base[2]), rgba(base[0], base[1], base[2]), rgba(base[0] - 0.035, base[1] - 0.035, base[2] - 0.03)],
          [0, 0.2, 0.78, 1], TileMode.Clamp));
        c.drawRRect(Skia.RRectXY(r, 4, 4), paint);
        // a soft diagonal sheen across the glaze
        paint.setShader(Skia.Shader.MakeLinearGradient(
          { x: x + tw * 0.15, y }, { x: x + tw * 0.55, y: y + th },
          [rgba(1, 1, 1, 0), rgba(1, 1, 1, 0.16), rgba(1, 1, 1, 0)], [0.2, 0.5, 0.8], TileMode.Clamp));
        c.drawRRect(Skia.RRectXY(r, 4, 4), paint);
      }
    }
    // light falls off down and to the right
    paint.setShader(Skia.Shader.MakeLinearGradient({ x: 0, y: 0 }, { x: W * 0.35, y: H }, [rgba(1, 1, 1), rgba(0.89, 0.89, 0.89)], null, TileMode.Clamp));
    paint.setBlendMode(BlendMode.Multiply);
    c.drawRect(Skia.XYWHRect(0, 0, W, H), paint);
    c.restore();
  }

  // ---------------------------------------------------------------- sticky prints
  private drawPrints(c: SkCanvas, t: number) {
    const { fill, rim, sheen, layer, groups } = this;
    // one layer per step's worth of prints, so overlapping bones don't stack up darker
    groups.clear();
    for (const p of this.prints) { const k = p.group; if (!groups.has(k)) groups.set(k, []); groups.get(k)!.push(p); }
    for (const ps of groups.values()) {
      const u = Math.min(1, (t - ps[0].t) / PRINT_LIFE), a = Math.pow(1 - u, 1.6);
      if (a < 0.01) continue;
      const [r, g, b] = COLORS[ps[0].color % COLORS.length];
      layer.setAlphaf(a);
      c.saveLayer(layer);
      rim.setColor(rgba(r * 0.45, g * 0.45, b * 0.45, 0.16));
      fill.setColor(rgba(r * 0.7 + 0.25, g * 0.7 + 0.25, b * 0.7 + 0.25, 0.16));
      sheen.setColor(rgba(1, 1, 1, 0.22));
      for (const p of ps) {           // greasy rim: a slightly wider dark stroke under the fill
        rim.setStrokeWidth((p.ra + p.rb) * 0.95 + 3);
        c.drawLine(p.ax, p.ay, p.bx, p.by, rim);
      }
      for (const p of ps) {           // (Src: the fill replaces the rim inside, so only the edge stays dark)
        fill.setStrokeWidth((p.ra + p.rb) * 0.95 - 2);
        c.drawLine(p.ax, p.ay, p.bx, p.by, fill);
      }
      for (const p of ps) {           // a wet glint along the upper-left edge
        const w = (p.ra + p.rb) * 0.47;
        sheen.setStrokeWidth(Math.max(2, w * 0.18));
        c.drawLine(p.ax - w * 0.45, p.ay - w * 0.55, p.bx - w * 0.45, p.by - w * 0.55, sheen);
      }
      c.restore();
    }
  }
}
