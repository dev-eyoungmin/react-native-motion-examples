// Jelly Pad renderer — TypeGPU, one full-screen fragment. The send-money screen comes from a pre-rendered texture; the
// digits are signed-distance glyphs (Fredoka atlas) placed per instance (position, rotation, size, area-preserving
// stretch). Digits of the amount are joined with a smooth minimum (the gooey necks; a comma is a droplet that necks
// into both neighbours); the union is shaded as jelly: a dome height from the distance, refraction of the UI behind
// it, absorption tinted by the amount's colour, Fresnel reflection, a rim glow and a coloured shadow. "$" is flat ink;
// after Send the jelly sets into the same ink.
import { common, d, std, tgpu, type TgpuRoot } from 'typegpu';
import type { Frame } from './sim';
import { LAYOUT } from './layout.gen';

export const NL = 32;
const GC = LAYOUT.glyph.cell, GEM = LAYOUT.glyph.em, GSP = LAYOUT.glyph.spread, GCOLS = LAYOUT.glyph.cols;
const AW = GC * LAYOUT.glyph.cols, AH = GC * LAYOUT.glyph.rows, BW = LAYOUT.W, BH = LAYOUT.H;
const GHALF = GC / 2, GIN = GC - 1, GOUT = GC / 2 - 1, GSCALE = 2 * GSP;
const SPLIT = LAYOUT.splitY;
const DOME = LAYOUT.jellyEm * 0.118;   // dome radius: half a stroke of a full-size digit, so a stroke is a round tube

const Params = d.struct({
  res: d.vec2f,
  time: d.f32,
  nL: d.f32,
  bbox: d.vec4f,
  flags: d.vec4f,                    // x: ink opacity, y: dome radius, z: show the tap ring, w: key corner radius
  keys: d.arrayOf(d.vec4f, 4),
  keyI: d.arrayOf(d.vec4f, 4),
  L: d.arrayOf(d.vec4f, NL * 3),
});

const layout = tgpu.bindGroupLayout({
  P: { uniform: Params },
  glyphs: { texture: d.texture2d(d.f32) },
  bg: { texture: d.texture2d(d.f32) },
  smp: { sampler: 'filtering' },
});

const smin = (a: number, b: number, k: number) => {
  'use gpu';
  const h = std.max(k - std.abs(a - b), 0) / k;
  return std.min(a, b) - h * h * k * 0.25;
};

const sdRoundRect = (p: d.v2f, c: d.v2f, hs: d.v2f, r: number) => {
  'use gpu';
  const q = std.abs(p.sub(c)).sub(hs).add(d.vec2f(r, r));
  return std.length(std.max(q, d.vec2f(0, 0))) + std.min(std.max(q.x, q.y), 0) - r;
};

/** distance to glyph gi at cell coords q (0..GC), in cell px, + outside */
const glyphDist = (gi: number, q: d.v2f) => {
  'use gpu';
  const row = std.floor(gi / GCOLS);
  const col = gi - row * GCOLS;
  const qc = std.clamp(q, d.vec2f(1, 1), d.vec2f(GIN, GIN));
  const uv = d.vec2f((col * GC + qc.x) / AW, (row * GC + qc.y) / AH);
  const v = std.textureSampleLevel(layout.$.glyphs, layout.$.smp, uv, 0).x;
  const o = std.max(std.abs(q.sub(d.vec2f(GHALF, GHALF))).sub(d.vec2f(GOUT, GOUT)), d.vec2f(0, 0));
  return (0.5 - v) * GSCALE + std.length(o);
};

/** distance from p to letter i (frame units) */
const letterDist = (i: number, p: d.v2f) => {
  'use gpu';
  const P = layout.$.P;
  const A = P.L[i * 3];
  const B = P.L[i * 3 + 1];
  const C = P.L[i * 3 + 2];
  const v0 = p.sub(A.xy);
  const cs = std.cos(C.x);
  const sn = std.sin(C.x);
  const u = d.vec2f(cs * v0.x + sn * v0.y, -sn * v0.x + cs * v0.y);
  const u2 = d.vec2f(u.x / B.w, u.y * B.w);
  const v1 = d.vec2f(cs * u2.x - sn * u2.y, sn * u2.x + cs * u2.y);
  const ca = std.cos(A.z);
  const sa = std.sin(A.z);
  const r = d.vec2f(ca * v1.x + sa * v1.y, -sa * v1.x + ca * v1.y);
  const k = GEM / A.w;
  const q = r.mul(k).add(d.vec2f(GHALF, GHALF));
  return glyphDist(B.x, q) / k;
};

/** x: jelly distance (same-group letters smooth-joined), y: ink distance, z: hue + 0.99 * alpha, w: ink of the nearest */
const field = (p: d.v2f) => {
  'use gpu';
  const P = layout.$.P;
  let fj = d.f32(100000);
  let fi = d.f32(100000);
  let acc = d.f32(100000);
  let cur = d.f32(-99999);
  let best = d.f32(100000);
  let hz = d.f32(0.99);
  let ink = d.f32(0);
  const n = d.i32(P.nL);
  for (let i = 0; i < NL; i++) {
    if (i >= n) {
      break;
    }
    const A = P.L[i * 3];
    const B = P.L[i * 3 + 1];
    const C = P.L[i * 3 + 2];
    if (std.length(p.sub(A.xy)) < A.w * 1.3 + 70) {
      const dd = letterDist(i, p) - A.w * 0.012 * (1 - B.z);
      if (B.z > 0.999) {
        fi = std.min(fi, dd);
      } else {
        if (B.y !== cur) {
          fj = std.min(fj, acc);
          acc = d.f32(dd);
          cur = d.f32(B.y);
        } else {
          acc = smin(acc, dd, C.z);
        }
        if (dd < best) {
          best = d.f32(dd);
          hz = C.w + C.y * 0.99;
          ink = d.f32(B.z);
        }
      }
    }
  }
  fj = std.min(fj, acc);
  return d.vec4f(fj, fi, hz, ink);
};

const bgAt = (p: d.v2f) => {
  'use gpu';
  const P = layout.$.P;
  const ox = std.floor((P.res.x - BW) * 0.5);   // the design is centred; its flat edges clamp
  let ty = d.f32(p.y);
  if (p.y > SPLIT) {
    ty = std.max(p.y + (BH - P.res.y), SPLIT);   // on a taller screen the empty row between the two goes on
  }
  return std.textureSampleLevel(layout.$.bg, layout.$.smp, d.vec2f((p.x - ox) / BW, ty / BH), 0).xyz;
};

/** the screen: background + pressed keys (+ a tap ring for captures) */
const ui = (p: d.v2f) => {
  'use gpu';
  const P = layout.$.P;
  let col = bgAt(p);
  for (let k = 0; k < 4; k++) {
    const r = P.keys[k];
    const I = P.keyI[k].x;
    if (I > 0.01) {
      const c0 = d.vec2f((r.x + r.z) * 0.5, (r.y + r.w) * 0.5);
      const sd = sdRoundRect(p, c0, d.vec2f((r.z - r.x) * 0.5, (r.w - r.y) * 0.5), P.flags.w);
      col = std.mix(col, d.vec3f(0.78, 0.8, 0.86), std.saturate(0.5 - sd) * I * 0.9);
      if (P.flags.z > 0.5) {
        const dc = std.length(p.sub(c0));
        const ring = std.saturate(1.7 - std.abs(dc - 60) / 2.4) * 0.6 + std.saturate(60 - dc) * 0.1;
        col = std.mix(col, d.vec3f(0.5, 0.52, 0.6), ring * std.saturate(I * 1.6));
      }
    }
  }
  return col;
};

const hueCol = (h: number) => {
  'use gpu';
  let c = d.vec3f(0.1, 0.78, 0.5);
  if (h > 0.5) {
    c = d.vec3f(1, 0.36, 0.34);
  }
  return c;
};

const hgt = (f: number, R: number) => {
  'use gpu';
  const t = 1 - std.saturate(-f / R);
  return R * std.sqrt(std.max(1 - t * t, 0));
};

const LIGHT = d.vec3f(-0.42, -0.62, 0.66);
const INK = d.vec3f(0.07, 0.07, 0.08);

export const jellyFrag = tgpu.fragmentFn({ in: { uv: d.vec2f }, out: d.vec4f })(({ uv }) => {
  'use gpu';
  const P = layout.$.P;
  const p = uv.mul(P.res);
  let col = ui(p);
  const bb = P.bbox;
  if (p.x >= bb.x && p.x <= bb.z && p.y >= bb.y && p.y <= bb.w) {
    const F = field(p);
    col = std.mix(col, INK, std.saturate(0.6 - F.y) * P.flags.x);
    // coloured shadow + caustic of the jelly
    const S = field(p.sub(d.vec2f(14, 24)));
    const sa = std.fract(S.z) / 0.99;
    const sh = (1 - std.smoothstep(-12, 22, S.x)) * (1 - S.w) * sa;
    const tint = hueCol(std.floor(S.z));
    col = col.mul(std.mix(d.vec3f(1, 1, 1), tint.mul(0.5).add(d.vec3f(0.3, 0.3, 0.32)), sh * 0.5));
    col = col.add(tint.mul(std.saturate(-S.x / 30) * 0.12 * (1 - S.w) * sa));
    if (F.x < 2) {
      const R = P.flags.y;
      const e = d.f32(3);
      const fx = field(p.add(d.vec2f(e, 0))).x;
      const fy = field(p.add(d.vec2f(0, e))).x;
      const h0 = hgt(F.x, R);
      const flat = 1 - F.w * 0.9;
      const N = std.normalize(d.vec3f((-(hgt(fx, R) - h0) / e) * flat, (-(hgt(fy, R) - h0) / e) * flat, 1));
      const jc = hueCol(std.floor(F.z));
      const behind = ui(p.add(N.xy.mul(-h0 * 2.4)));
      const thick = h0 * 2 * flat;
      const T = std.exp(d.vec3f(1, 1, 1).sub(jc).mul(0.036).add(d.vec3f(0.004, 0.004, 0.004)).mul(-thick));
      const L = std.normalize(LIGHT);
      const Rv = std.reflect(d.vec3f(0, 0, -1), N);
      const cosi = std.saturate(N.z);
      const fr = 0.04 + 0.96 * std.pow(1 - cosi, 5);
      const env = std.mix(d.vec3f(0.84, 0.87, 0.94), d.vec3f(1.12, 1.12, 1.12), std.saturate(-Rv.y * 0.8 + 0.4));
      const rl = std.max(std.dot(Rv, L), 0);
      const spec = (std.pow(rl, 90) * 1.5 + std.pow(rl, 14) * 0.16) * flat;
      const glow = std.saturate(-(N.x * L.x + N.y * L.y) * 2.6) * (1 - h0 / R);
      let jel = behind.mul(T).add(jc.mul(0.12 + glow * 0.4));
      jel = std.mix(jel, env, fr * flat).add(d.vec3f(1, 1, 1).mul(spec));
      jel = std.mix(jel, INK, std.smoothstep(0.25, 1, F.w));
      const a = std.saturate(0.6 - F.x) * (std.fract(F.z) / 0.99);
      col = std.mix(col, jel, a);
    }
  }
  return d.vec4f(std.saturate(col), 1);
});

// float offsets in the uniform: res 0-1, time 2, nL 3, then the vec4f fields packed from 4
const OBB = 4, OFL = 8, OK = 12, OKI = OK + 16, OL = OKI + 16;

export class JellyRenderer {
  private buf; private pipeline; private res: [number, number];
  private f32 = new Float32Array(OL + NL * 3 * 4);   // the whole uniform, filled in place every frame
  tapRing = false;
  constructor(private root: TgpuRoot, format: GPUTextureFormat, glyphs: Uint8Array, bg: Uint8Array, res: [number, number]) {
    if (d.sizeOf(Params) !== this.f32.byteLength) throw new Error('jelly uniform layout mismatch');
    this.res = res;
    const gt = root.createTexture({ size: [AW, AH], format: 'r16float' }).$usage('sampled');
    root.device.queue.writeTexture({ texture: root.unwrap(gt) }, glyphs as Uint8Array<ArrayBuffer>, { bytesPerRow: AW * 2 }, [AW, AH]);
    const bt = root.createTexture({ size: [BW, BH], format: 'rgba8unorm' }).$usage('sampled');
    root.device.queue.writeTexture({ texture: root.unwrap(bt) }, bg as Uint8Array<ArrayBuffer>, { bytesPerRow: BW * 4 }, [BW, BH]);
    this.buf = root.createBuffer(Params).$usage('uniform');
    const smp = root.createSampler({ magFilter: 'linear', minFilter: 'linear' });
    const group = root.createBindGroup(layout, { P: this.buf, glyphs: gt.createView(), bg: bt.createView(), smp });
    this.pipeline = root.createRenderPipeline({ vertex: common.fullScreenTriangle, fragment: jellyFrag, targets: { format } }).with(group);
  }
  draw(f: Frame, t: number, view: GPUTextureView) {
    const u = this.f32, jem = LAYOUT.jellyEm, nl = Math.min(NL, f.letters.length), nk = Math.min(4, f.keys.length);
    for (let i = 0; i < nl; i++) {
      const l = f.letters[i], o = OL + i * 12;
      u[o] = l.x; u[o + 1] = l.y; u[o + 2] = l.a; u[o + 3] = jem * Math.max(l.sz, 0.02);
      u[o + 4] = l.gi; u[o + 5] = l.group; u[o + 6] = l.ink; u[o + 7] = Math.max(0.3, l.s);
      u[o + 8] = l.sa; u[o + 9] = l.alpha; u[o + 10] = Math.max(1, l.goo * (1 - l.ink)); u[o + 11] = l.hue;   // necks thin out as the jelly sets
    }
    for (let o = OL + nl * 12; o < OL + NL * 12; o += 4) { u[o] = u[o + 1] = u[o + 2] = 0; u[o + 3] = 1; }
    for (let k = 0; k < 4; k++) {
      const q = f.keys[k], o = OK + k * 4, oi = OKI + k * 4;
      if (k < nk) { u[o] = q.r[0]; u[o + 1] = q.r[1]; u[o + 2] = q.r[2]; u[o + 3] = q.r[3]; u[oi] = q.i; } else { u[o] = u[o + 1] = u[o + 2] = u[o + 3] = 0; u[oi] = 0; }
      u[oi + 1] = u[oi + 2] = u[oi + 3] = 0;
    }
    u[0] = this.res[0]; u[1] = this.res[1]; u[2] = t; u[3] = nl;
    if (nl) { u[OBB] = f.bbox[0]; u[OBB + 1] = f.bbox[1]; u[OBB + 2] = f.bbox[2]; u[OBB + 3] = f.bbox[3]; } else { u[OBB] = 0; u[OBB + 1] = 0; u[OBB + 2] = -1; u[OBB + 3] = -1; }
    u[OFL] = f.inkA; u[OFL + 1] = DOME; u[OFL + 2] = this.tapRing ? 1 : 0; u[OFL + 3] = LAYOUT.keyRadius;
    this.root.device.queue.writeBuffer(this.root.unwrap(this.buf), 0, u);
    this.pipeline.withColorAttachment({ view, loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 1] }).draw(3);
  }
}
