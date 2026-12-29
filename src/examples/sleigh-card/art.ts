// What Skia draws. Straight into WebGPU textures on the device Skia and WebGPU share (no copies):
//  - the card's foil artwork (moon, stars, HOLIDAY EDITION) and the sleigh silhouette the charm is inflated from,
//  - the pen: every nib stamp of the name, a little dome, kept with Lighten so crossing strokes merge.
// And, on the CPU, the silhouette once more for the nose and the spots the flakes come off.
// The page behind everything is a Skia runtime shader (see BACKDROP_SKSL, drawn in App.tsx).
import { AlphaType, BlendMode, ColorType, FilterMode, MipmapMode, Skia, matchFont, type SkCanvas, type SkFont, type SkImage, type SkPaint, type SkRect, type SkSurface } from 'react-native-skia';
import { CPX, OT_H, OT_W } from './consts';
import { SLEIGH_H, SLEIGH_SVG, SLEIGH_W } from './sleighSvg';

const STARS = [[64.5, 6.5, 0.42], [53.0, 11.0, 0.26], [82.5, 29.5, 0.30], [45.5, 4.8, 0.22], [70.5, 17.0, 0.20], [58.5, 3.4, 0.18]];   // mm, radius

function systemFont(weight: number, size: number): SkFont {
  try {
    const tf = Skia.FontMgr.System().matchFamilyStyle('System', { weight, width: 5, slant: 0 } as never);
    if (tf) { const f = Skia.Font(tf, size); if (!f.getGlyphIDs('HOLIDAY').some((g) => g === 0)) return f; }
  } catch { /* fall back */ }
  return matchFont({ fontFamily: 'System', fontSize: size, fontWeight: String(weight) as never });
}

const solid = (c: string) => { const p = Skia.Paint(); p.setColor(Skia.Color(c)); p.setAntiAlias(true); return p; };

/** the card's foil: white on black, card texture px (CPX per mm) */
export function drawFoil(c: SkCanvas) {
  const white = solid('white'), black = solid('black');
  c.clear(Skia.Color('black'));
  const mc = [78.6, 10.0], mr = 4.7;
  c.drawCircle(mc[0] * CPX, mc[1] * CPX, mr * CPX, white);
  c.drawCircle((mc[0] - 2.2) * CPX, (mc[1] - 1.6) * CPX, mr * 0.88 * CPX, black);
  for (const [x, y, r] of STARS) c.drawCircle(x * CPX, y * CPX, r * CPX, white);
  const f = systemFont(600, 1.75 * CPX);
  const word = 'HOLIDAY EDITION', adv = f.getGlyphWidths(f.getGlyphIDs(word));
  let x = 8.4 * CPX; const ls = 0.42 * CPX;
  [...word].forEach((ch, i) => { c.drawText(ch, x, 9.6 * CPX, white, f); x += adv[i] + ls; });
}

/** the sleigh silhouette, white on black, mirrored so it flies right, stretched over w x h */
export function drawSilhouette(c: SkCanvas, w: number, h: number) {
  const svg = Skia.SVG.MakeFromString(SLEIGH_SVG);
  if (!svg) throw new Error('sleigh svg');
  c.clear(Skia.Color('black'));
  const lp = Skia.Paint(); lp.setColorFilter(Skia.ColorFilter.MakeBlend(Skia.Color('white'), BlendMode.SrcIn));
  c.saveLayer(lp);
  c.save(); c.translate(w, 0); c.scale(-w / SLEIGH_W, h / SLEIGH_H);   // the svg keeps its own size: scale it to w x h
  c.drawSvg(svg, SLEIGH_W, SLEIGH_H);
  c.restore();
  c.restore();
}

/** draw into a WebGPU texture (RENDER_ATTACHMENT) and send it to the GPU */
export function drawInto(tex: GPUTexture, draw: (c: SkCanvas) => void): SkSurface {
  const s = Skia.Surface.MakeFromGPUTexture(tex as never);
  draw(s.getCanvas());
  s.flush();
  return s;
}

/** the silhouette on the CPU: where the nose is, and random points on the sleigh (flakes come off them) */
export function analyseSilhouette() {
  const s = Skia.Surface.MakeRaster(OT_W, OT_H);
  if (!s) throw new Error('raster surface');
  drawSilhouette(s.getCanvas(), OT_W, OT_H);
  const px = s.makeImageSnapshot().readPixels() as Uint8Array;
  const at = (x: number, y: number) => px[(y * OT_W + x) * 4];
  // nose = rightmost silhouette pixel in the lead reindeer's head band
  let nose: [number, number] = [0.97, 0.33]; let best = -1;
  for (let y = Math.round(OT_H * 0.33); y < Math.round(OT_H * 0.40); y++)
    for (let x = OT_W - 1; x > best; x--) if (at(x, y) > 128) { best = x; nose = [(x - 0.004 * OT_W) / OT_W, (y + 0.5) / OT_H]; break; }
  let seed = 7;
  const R = () => { seed = (seed + 0x6d2b79f5) >>> 0; let t = seed; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const emit: number[] = [];
  for (let guard = 0; emit.length < 1200 && guard < 200000; guard++) { const u = R(), v = R(); if (at(Math.floor(u * OT_W), Math.floor(v * OT_H)) > 160) emit.push(u, v); }
  return { nose, emit };
}

/** the nib: a dome (height in the colour), drawn many times along the strokes with Lighten */
export class Pen {
  private surf: SkSurface;
  private sprite: SkImage;
  private paint: SkPaint;
  private src: SkRect;
  constructor(tex: GPUTexture) {
    const N = 128, px = new Uint8Array(N * N * 4);
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const r = Math.hypot(i + 0.5 - N / 2, j + 0.5 - N / 2) / (N / 2);
      const v = r < 1 ? Math.sqrt(1 - r * r) : 0, a = Math.max(0, Math.min(1, ((1 - r) * N) / 2)), k = (j * N + i) * 4;
      px[k] = px[k + 1] = px[k + 2] = Math.round(v * a * 255); px[k + 3] = Math.round(a * 255);   // premultiplied
    }
    const img = Skia.Image.MakeRaster({ width: N, height: N, colorType: ColorType.RGBA_8888, alphaType: AlphaType.Premul }, Skia.Data.fromBytes(px), N * 4);
    if (!img) throw new Error('nib sprite');
    this.sprite = img;
    this.src = Skia.XYWHRect(0, 0, N, N);
    this.paint = Skia.Paint(); this.paint.setBlendMode(BlendMode.Lighten);
    this.surf = Skia.Surface.MakeFromGPUTexture(tex as never);
    this.clear();
  }
  clear() { this.surf.getCanvas().clear(Skia.Color('black')); this.surf.flush(); }
  /** st: [x, y, r] mm per stamp */
  stamp(st: number[]) {
    if (!st.length) return;
    const xf = [], srcs = [];
    for (let i = 0; i < st.length; i += 3) {
      const r = st[i + 2] * CPX, k = (2 * r) / 128;
      xf.push(Skia.RSXform(k, 0, st[i] * CPX - r, st[i + 1] * CPX - r)); srcs.push(this.src);
    }
    this.surf.getCanvas().drawAtlas(this.sprite, srcs, xf, this.paint, null, null, { filter: FilterMode.Linear, mipmap: MipmapMode.None });
    this.surf.flush();
  }
}

// The page: near-black studio backdrop, a faint pool of light behind the card, the card's soft shadow. The same
// numbers as the GPU's light (linear), shown with the same gamma, dithered.
export const BACKDROP_SKSL = `
uniform float4 card;
uniform float2 size;
float sdRR(float2 p, float2 c, float2 hs, float r) { float2 q = abs(p - c) - hs + r; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r; }
half4 main(float2 p) {
  float t = clamp(p.y / size.y, 0.0, 1.0);
  float3 c = mix(float3(0.0011, 0.0011, 0.0014), float3(0.0004, 0.0004, 0.0005), smoothstep(0.0, 0.9, t));
  float2 q = (p - float2(size.x * 0.5, card.y + card.w * 0.6)) / float2(250.0, 190.0);
  c += float3(0.0030, 0.0027, 0.0023) * exp(-dot(q, q));
  float sd = sdRR(p - float2(0.0, 12.0), card.xy + card.zw * 0.5, card.zw * 0.5, 14.3);
  c *= 1.0 - 0.7 * (1.0 - smoothstep(-10.0, 34.0, sd));
  float3 o = pow(c, float3(1.0 / 2.2));
  o += (fract(sin(dot(floor(p * 3.0), float2(12.9898, 78.233))) * 43758.5453) - 0.5) / 255.0;
  return half4(half3(o), 1.0);
}`;
