// The gold team on the card: three reindeer (Muybridge's galloping elk, eight frames of one stride) and the sleigh,
// each a flat sprite lit as relief from its own height map. Skia draws the whole team every frame into a WebGPU
// texture that the card shader lays over the screen (shaders.ts: teamTex): the impressions the pieces leave in the
// card, the gold the pen fills in, the shadows, the reins and the lead's red nose. The motion is team.ts.
// Same drawing as the approved motion preview (CanvasKit, not included), with Skia on the device.
import { BlendMode, FilterMode, MipmapMode, PaintStyle, Skia, StrokeCap, TileMode, type SkCanvas, type SkImage, type SkPaint, type SkRuntimeEffect, type SkShader } from 'react-native-skia';
import { CAMZ, HOME, MM } from './consts';
import type { Team, TeamLayout, TeamState } from './team';
import { TEAM_META } from './teamMeta';
import { ELK_H_PNG, ELK_PNG, SLEIGH_H_PNG, SLEIGH_PNG } from './teamPng';

type Art = { pivot: [number, number]; mm: number; w: number; h: number };
const ELK: Art = { pivot: [234, 237], mm: 0.0255, w: TEAM_META.elk.w, h: TEAM_META.elk.h };          // mm per sprite px
const SLEIGH: Art = { pivot: [194, 154.5], mm: 0.0245, w: TEAM_META.sleigh.w, h: TEAM_META.sleigh.h };
const SP = 11.6, SL = 10.7;      // pivot spacing (mm): reindeer to reindeer, rear reindeer to sleigh
const LEAD = 16.41;              // the lead's pivot ahead of the team's centre on the card (mm)

export function teamLayout(W: number, H: number): TeamLayout {
  return {
    W, H, rot: HOME.rot, camZ: CAMZ,
    home: [HOME.x + LEAD * MM * Math.cos(HOME.rot), HOME.y + LEAD * MM * Math.sin(HOME.rot)],
    gaps: [0, SP * MM, 2 * SP * MM, (2 * SP + SL) * MM],
    cardPhase: [6.5 / 8, 3.5 / 8, 0.5 / 8],     // the stride each reindeer is printed in
    reach: [30, 30, 30, 24],
  };
}

const GOLD_SKSL = `
uniform shader img; uniform shader hgt;
uniform float relief; uniform float hpx; uniform float2 lt; uniform float2 up;
uniform float3 m0; uniform float3 m1; uniform float sheenX; uniform float2 wO; uniform float2 wD; uniform float wipe; uniform float glint;
float hash(float2 p) { return fract(sin(dot(p, float2(127.1, 311.7))) * 43758.5453); }
float vnoise(float2 p) { float2 i = floor(p); float2 f = fract(p); float2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + float2(1, 0)), u.x), mix(hash(i + float2(0, 1)), hash(i + float2(1, 1)), u.x), u.y); }
half4 main(float2 p) {
  float a = img.eval(p).a;
  if (a < 0.002) { return half4(0); }
  float2 sc = float2(m0.x * p.x + m0.y * p.y + m0.z, m1.x * p.x + m1.y * p.y + m1.z);
  float u = dot(sc - wO, wD);
  float front = wipe + 3.2 * (vnoise(sc * float2(0.22, 0.55)) - 0.5);
  float gm = smoothstep(front + 1.8, front - 1.8, u);
  if (gm < 0.002) { return half4(0); }
  float e = 1.6;
  float hx = hgt.eval(p + float2(e, 0)).r - hgt.eval(p - float2(e, 0)).r;
  float hy = hgt.eval(p + float2(0, e)).r - hgt.eval(p - float2(0, e)).r;
  float3 n = normalize(float3(-hx * hpx * relief / (2.0 * e), -hy * hpx * relief / (2.0 * e), 1.0));
  float3 L = normalize(float3(lt * 0.78, 0.62));
  float diff = max(dot(n, L), 0.0);
  float3 Hh = normalize(L + float3(0, 0, 1));
  float sp = pow(max(dot(n, Hh), 0.0), 34.0);
  float sky = clamp(0.5 + 0.5 * dot(n.xy, up), 0.0, 1.0);
  float3 deep = float3(0.26, 0.17, 0.07), base = float3(0.82, 0.64, 0.36), hi = float3(1.0, 0.91, 0.68);
  float3 rel = mix(deep, base, 0.25 + 0.75 * diff) * (0.82 + 0.3 * sky) + hi * sp * 0.85;
  float g = vnoise(sc * 1.1) * 0.6 + vnoise(sc * 3.3) * 0.4;
  float3 foilc = float3(0.69, 0.57, 0.36) * (0.9 + 0.2 * g);
  float3 col = mix(foilc, rel, smoothstep(0.0, 0.4, relief));
  if (sheenX > -1000.0) { float b = (sc.x + 0.45 * sc.y - sheenX) / 7.0; float sw = exp(-b * b); col = col * (1.0 + 0.55 * sw) + float3(0.05, 0.04, 0.015) * sw; }
  float gl = glint * exp(-((u - front) / 2.0) * ((u - front) / 2.0));
  col = col * (1.0 + 0.45 * gl) + float3(0.2, 0.17, 0.1) * gl;
  float aa = a * gm;
  return half4(half3(col) * aa, aa);
}`;
const DEBOSS_SKSL = `
uniform shader img; uniform float2 lt; uniform float amt;
half4 main(float2 p) {
  float a = img.eval(p).a;
  if (a < 0.002 || amt <= 0.0) { return half4(0); }
  float edge = img.eval(p + lt).a - img.eval(p - lt).a;
  float sh = a * (0.1 + 0.55 * max(-edge, 0.0));
  float hl = a * 0.28 * max(edge, 0.0);
  return half4(half3(0.98, 0.9, 0.74) * hl * amt, (sh + hl) * amt);
}`;
// the nose's light: added to what is under it (alpha 0), as the preview's Plus-blended gradient did
const GLOW_SKSL = `
uniform float2 c; uniform float r; uniform float k;
half4 main(float2 p) {
  float d = length(p - c) / r;
  if (d >= 1.0) { return half4(0); }
  float a; float3 col;
  if (d < 0.35) { float s = d / 0.35; a = mix(0.8, 0.25, s); col = mix(float3(1.0, 0.28, 0.14), float3(1.0, 0.2, 0.1), s); }
  else { a = 0.25 * (1.0 - (d - 0.35) / 0.65); col = float3(1.0, 0.2, 0.1); }
  return half4(half3(col * a * k), 0.0);
}`;

const effect = (sksl: string, name: string) => { const e = Skia.RuntimeEffect.Make(sksl); if (!e) throw new Error(`SkSL ${name}`); return e; };
const decode = (b64: string) => { const im = Skia.Image.MakeFromEncoded(Skia.Data.fromBase64(b64)); if (!im) throw new Error('team sprite'); return im; };
// The sprites sit on screen 2-3x smaller than they are drawn: halve them once on the CPU (with mipmaps), and read them
// through a 2x local matrix so every coordinate stays in the full sprite's pixels.
function halved(im: SkImage): SkImage {
  const w = Math.ceil(im.width() / 2), h = Math.ceil(im.height() / 2);
  const s = Skia.Surface.MakeRaster(w, h);
  if (!s) throw new Error('raster surface');
  s.getCanvas().drawImageRectOptions(im, Skia.XYWHRect(0, 0, im.width(), im.height()), Skia.XYWHRect(0, 0, im.width() / 2, im.height() / 2), FilterMode.Linear, MipmapMode.Linear, null);
  s.flush();
  return s.makeImageSnapshot();
}

const ss = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const rot2 = (v: number[], a: number): [number, number] => [v[0] * Math.cos(a) - v[1] * Math.sin(a), v[0] * Math.sin(a) + v[1] * Math.cos(a)];
const LT = (() => { const l = Math.hypot(-0.55, -0.85); return [-0.55 / l, -0.85 / l]; })();   // light from the upper left (screen)
const apply = (m: number[], p: readonly number[]): [number, number] => [m[0] * p[0] + m[1] * p[1] + m[2], m[3] * p[0] + m[4] * p[1] + m[5]];
const rgba = (r: number, g: number, b: number, a: number) => Float32Array.of(r, g, b, a);
type Pose = { x: number; y: number; z: number; angle: number; scale: number };

export class TeamPainter {
  private gold: SkRuntimeEffect; private deboss: SkRuntimeEffect; private glow: SkRuntimeEffect;
  private elkS: SkShader[] = []; private elkHS: SkShader[] = []; private slS: SkShader; private slHS: SkShader;
  private elkImg: SkImage[] = []; private slImg: SkImage;     // halved, for the shadows
  private paint: SkPaint; private stroke: SkPaint; private dot: SkPaint; private layer: SkPaint; private shade: SkPaint;
  private WO: [number, number]; private WD: [number, number]; private U0: number; private U1: number;

  constructor(private team: Team, private L: TeamLayout) {
    this.gold = effect(GOLD_SKSL, 'gold'); this.deboss = effect(DEBOSS_SKSL, 'deboss'); this.glow = effect(GLOW_SKSL, 'glow');
    const x2 = Skia.Matrix().scale(2, 2);
    const shaderOf = (im: SkImage) => im.makeShaderOptions(TileMode.Decal, TileMode.Decal, FilterMode.Linear, MipmapMode.None, x2);
    for (let i = 0; i < 8; i++) {
      const im = halved(decode(ELK_PNG[i]));
      this.elkImg.push(im); this.elkS.push(shaderOf(im)); this.elkHS.push(shaderOf(halved(decode(ELK_H_PNG[i]))));
    }
    this.slImg = halved(decode(SLEIGH_PNG)); this.slS = shaderOf(this.slImg); this.slHS = shaderOf(halved(decode(SLEIGH_H_PNG)));
    this.paint = Skia.Paint(); this.paint.setAntiAlias(true);
    this.stroke = Skia.Paint(); this.stroke.setAntiAlias(true); this.stroke.setStyle(PaintStyle.Stroke); this.stroke.setStrokeCap(StrokeCap.Round);
    this.dot = Skia.Paint(); this.dot.setAntiAlias(true);
    this.layer = Skia.Paint();
    this.shade = Skia.Paint(); this.shade.setAntiAlias(true);
    // the gold goes on along the team, from the back of the sleigh to the lead's nose
    this.WD = [Math.cos(L.rot), Math.sin(L.rot)]; this.WO = [team.homes[0][0], team.homes[0][1]];
    const along = (q: [number, number]) => (q[0] - this.WO[0]) * this.WD[0] + (q[1] - this.WO[1]) * this.WD[1];
    this.U0 = along(apply(this.homeM(3), [8, 154])) - 5;
    this.U1 = along(apply(this.homeM(0), [458, 180])) + 5;
  }

  private art(i: number) { return i < this.L.gaps.length - 1 ? ELK : SLEIGH; }
  /** sprite px → screen pt */
  private matrix(ps: Pose, art: Art) {
    const { W, H, camZ } = this.L;
    const f = camZ / (camZ - ps.z);
    const sx = W / 2 + (ps.x - W / 2) * f, sy = H / 2 + (ps.y - H / 2) * f;
    const k = f * ps.scale * art.mm * MM, c = Math.cos(ps.angle) * k, s = Math.sin(ps.angle) * k;
    return [c, -s, sx - c * art.pivot[0] + s * art.pivot[1], s, c, sy - s * art.pivot[0] - c * art.pivot[1], 0, 0, 1];
  }
  private homeM(i: number) { const h = this.team.homes[i]; return this.matrix({ x: h[0], y: h[1], z: 0, angle: this.L.rot, scale: 1 }, this.art(i)); }

  /** draws the team in screen points (the caller scales to pixels) */
  draw(c: SkCanvas, st: TeamState) {
    const { L, team, WO, WD } = this;
    const wipe = st.gild >= 1 ? 1e5 : this.U0 + st.gild * (this.U1 - this.U0);
    const glint = ss(0, 0.03, st.gild) * (1 - ss(0.97, 1, st.gild));
    const P = st.pieces, nP = P.length, isElk = (i: number) => i < nP - 1;
    const p = this.paint;

    // the impressions in the card, at home, with the stride each piece is printed in
    for (let i = 0; i < nP; i++) {
      const amt = Math.max(P[i].deboss, st.blind);
      if (amt <= 0.001) continue;
      const art = this.art(i);
      const im = isElk(i) ? this.elkS[Math.floor(L.cardPhase[i] * 8)] : this.slS;
      const lt = rot2(LT, -L.rot), px = 0.45 / (art.mm * MM);
      p.setShader(this.deboss.makeShaderWithChildren([lt[0] * px, lt[1] * px, amt], [im]));
      c.save(); c.concat(this.homeM(i)); c.drawRect(Skia.XYWHRect(0, 0, art.w, art.h), p); c.restore();
    }
    // shadows on the card and the page
    for (let i = 0; i < nP; i++) {
      const ps = P[i];
      if (!ps.on || ps.k < 0.02) continue;
      const art = this.art(i), im = isElk(i) ? this.elkImg[ps.frame] : this.slImg;
      const sig = 0.5 + 0.09 * ps.z, op = 0.6 * (1 - 0.55 * ss(0, 200, ps.z)) * Math.min(1, ps.k * 2);
      const sm = this.matrix({ ...ps, z: 0 }, art); sm[2] += 0.12 * ps.z; sm[5] += 0.34 * ps.z;
      const cs = [[0, 0], [art.w, 0], [0, art.h], [art.w, art.h]].map((q) => apply(sm, q));
      const pad = 3 * sig + 2;
      const x0 = Math.min(...cs.map((q) => q[0])) - pad, y0 = Math.min(...cs.map((q) => q[1])) - pad;
      const x1 = Math.max(...cs.map((q) => q[0])) + pad, y1 = Math.max(...cs.map((q) => q[1])) + pad;
      this.layer.setImageFilter(Skia.ImageFilter.MakeBlur(sig, sig, TileMode.Decal, null));
      this.shade.setColorFilter(Skia.ColorFilter.MakeBlend(rgba(0, 0, 0, op), BlendMode.SrcIn));
      c.saveLayer(this.layer, Skia.XYWHRect(x0, y0, x1 - x0, y1 - y0));   // bounded: a full-screen blurred layer is slow
      c.save(); c.concat(sm);
      c.drawImageRect(im, Skia.XYWHRect(0, 0, im.width(), im.height()), Skia.XYWHRect(0, 0, im.width() * 2, im.height() * 2), this.shade);
      c.restore(); c.restore();
    }
    // reins: Santa's hands → rear chest → middle chest → lead chest, sagging while the team bunches up
    const Ms = P.map((ps, i) => this.matrix(ps, this.art(i)));
    const att = P.map((ps, i) => (isElk(i) ? apply(Ms[i], TEAM_META.elk.frames[ps.frame].chest) : apply(Ms[i], TEAM_META.sleigh.hands)));
    const s = this.stroke;
    for (let i = nP - 1; i > 0; i--) {
      if (!P[i].on && !P[i - 1].on) continue;
      const a = att[i], b = att[i - 1];
      const sag = 0.6 + 3.4 * P[i].slack;
      const kk = (P[i].k + P[i - 1].k) / 2, sc = (P[i].scale + P[i - 1].scale) / 2;
      const path = Skia.PathBuilder.Make().moveTo(a[0], a[1]).quadTo((a[0] + b[0]) / 2, (a[1] + b[1]) / 2 + 2 * sag, b[0], b[1]).detach();
      const w = 0.3 * MM * sc;
      const mixc = (x: number[], y: number[]) => x.map((v, j) => v + (y[j] - v) * kk);
      s.setStrokeWidth(w);
      if (st.blind > 0) {
        s.setColor(rgba(0, 0, 0, 0.5)); c.drawPath(path, s);
        s.setStrokeWidth(w * 0.45); s.setColor(rgba(0.98, 0.9, 0.74, 0.12)); c.save(); c.translate(0.15, 0.3); c.drawPath(path, s); c.restore();
        s.setStrokeWidth(w);
      }
      const col = mixc([0.69, 0.57, 0.36], [0.5, 0.37, 0.18]);
      if (wipe < 1e4) {
        const a0 = Skia.Point(WO[0] + WD[0] * (wipe - 1.5), WO[1] + WD[1] * (wipe - 1.5)), a1 = Skia.Point(WO[0] + WD[0] * (wipe + 1.5), WO[1] + WD[1] * (wipe + 1.5));
        s.setShader(Skia.Shader.MakeLinearGradient(a0, a1, [rgba(col[0], col[1], col[2], 1), rgba(col[0], col[1], col[2], 0)], [0, 1], TileMode.Clamp));
        c.drawPath(path, s); s.setShader(null);
      } else { s.setColor(rgba(col[0], col[1], col[2], 1)); c.drawPath(path, s); }
      if (kk > 0.02) { s.setStrokeWidth(w * 0.42); s.setColor(rgba(1.0, 0.88, 0.62, kk)); c.save(); c.translate(0, -w * 0.22); c.drawPath(path, s); c.restore(); }
    }
    // the pieces: sleigh first, lead last
    for (let i = nP - 1; i >= 0; i--) {
      const ps = P[i];
      if (!ps.on) continue;
      const m = Ms[i], art = this.art(i), lt = rot2(LT, -ps.angle), up = rot2([0, -1], -ps.angle);
      p.setShader(this.gold.makeShaderWithChildren([ps.k, isElk(i) ? 46 : 52, lt[0], lt[1], up[0], up[1], m[0], m[1], m[2], m[3], m[4], m[5],
        st.sheen >= 0 ? 120 + 260 * st.sheen : -2000, WO[0], WO[1], WD[0], WD[1], wipe, glint],
        [isElk(i) ? this.elkS[ps.frame] : this.slS, isElk(i) ? this.elkHS[ps.frame] : this.slHS]));
      c.save(); c.concat(m); c.drawRect(Skia.XYWHRect(0, 0, art.w, art.h), p); c.restore();
    }
    p.setShader(null);
    // the lead's red nose: a light while it runs, a red enamel dot once it is foil again
    const lead = P[0];
    if (lead.on) {
      const n = apply(Ms[0], TEAM_META.elk.frames[lead.frame].nose), sc = (lead.scale * L.camZ) / (L.camZ - lead.z);
      if (st.nose > 0.01) {
        const g = this.dot;
        g.setBlendMode(BlendMode.Plus); g.setShader(this.glow.makeShaderWithChildren([n[0], n[1], 10 * sc, st.nose], []));
        c.drawCircle(n[0], n[1], 10 * sc, g);
        g.setShader(null); g.setBlendMode(BlendMode.SrcOver);
        g.setColor(rgba(1, 0.42, 0.3, st.nose)); c.drawCircle(n[0], n[1], 1.25 * sc, g);
      }
      if (st.enamel > 0.01) {
        this.dot.setColor(rgba(0.78, 0.1, 0.08, st.enamel)); c.drawCircle(n[0], n[1], 1.35, this.dot);
        this.dot.setColor(rgba(1, 0.7, 0.62, 0.7 * st.enamel)); c.drawCircle(n[0] - 0.4, n[1] - 0.45, 0.4, this.dot);
      }
    }
  }
}
