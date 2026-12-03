// What TypeGPU draws, from the back:
//   the sleeve   the playlist's colour, and the next one's sliding over it; the shadow of the record and what closes the
//                gaps between its bands
//   the vinyl    seven strips, one a track. In the list they are its rows. Bent, each closes into a ring, a band of the
//                record (mode 0). For the next record they are wound off it, over the top and away, and the next ones
//                are wound on (modes 1, 2). Their grooves, the lamp's light in them, the names and the light of the band
//                that is playing are all here
//   the label    in the corner of the list, in the middle of the record
//   the arm      as distances (its post, its tube, its head) with its shadow, farther off when it is lifted
// Lengths are points.
import { common, d, std, tgpu, type TgpuRoot } from 'typegpu';
import { MIPS, type Picture } from './faces';
import { LISTS, NT, R0, WD, type Layout } from './music';

const SEG = 200, SAMPLES = 4;
export const FLOATS = 96;

const Disc = d.struct({
  a: d.vec4f,                      // how far the list is wound (0..1), how far it is turned, the mode, how far it is wound off or on
  b: d.vec4f,                      // how far to the side it is, how the strips spread where they are free (0, 1), how blurred its names are, how bright its band
  c: d.vec4f,                      // the track that is playing, how far (0..1), the light that runs round its band: how bright, where
  e: d.vec4f,                      // that light's colour; whose names it wears
  f: d.vec4f,                      // drawn the other way round (0, 1); drawn at all
});
const Label = d.struct({ a: d.vec4f /* where, how large, how far it is turned */, b: d.vec4f /* which, drawn at all */ });
const Params = d.struct({
  res: d.vec4f,                    // the screen; -; which way the next sleeve comes (1 from the right, -1 from the left)
  disc: d.vec4f,                   // the record: its middle, its edge, its label's edge
  list: d.vec4f,                   // the list: its rows' left, their width, the middle of the first, how far apart
  row: d.vec4f,                    // a row's height, a band's width, the record's scale, the edge of the next sleeve (x)
  ca: d.vec4f,                     // this sleeve's colour; the shadow at the next one's edge
  cb: d.vec4f,                     // the next one's
  sa: d.vec4f, sb: d.vec4f,        // the shadows of two records: how far to the side, how dark; how much there is between the bands; -
  arm: d.vec4f,                    // where the arm turns, how far it is turned, how far it is lifted
  arm2: d.vec4f,                   // how much of it shows
  discs: d.arrayOf(Disc, 2),
  labels: d.arrayOf(Label, 2),
});
const frame = tgpu.bindGroupLayout({ P: { uniform: Params } });
const tex = tgpu.bindGroupLayout({ names: { texture: d.texture2dArray(d.f32) }, labels: { texture: d.texture2dArray(d.f32) }, smp: { sampler: 'filtering' } });
const V = d.struct({ v: d.vec4f });                                  // along the strip (0..1), across it (0 its outer edge), which strip
const vLayout = tgpu.vertexLayout((n: number) => d.arrayOf(V, n));
const QUAD = tgpu.const(d.arrayOf(d.vec2f, 6), [d.vec2f(-1, -1), d.vec2f(1, -1), d.vec2f(1, 1), d.vec2f(-1, -1), d.vec2f(1, 1), d.vec2f(-1, 1)]);

const hash = (p: d.v2f) => {
  'use gpu';
  let q = std.fract(d.vec3f(p.x, p.y, p.x).mul(0.1031));
  q = q.add(std.dot(q, q.yzx.add(33.33)));
  return std.fract((q.x + q.y) * q.z);
};
/** noise along a line, r its own */
const along = (x: number, r: number) => {
  'use gpu';
  const i = std.floor(x);
  const f = std.fract(x);
  return std.mix(hash(d.vec2f(i, r)), hash(d.vec2f(i + 1, r)), f * f * (3 - 2 * f));
};
const clip = (p: d.v2f) => {
  'use gpu';
  const k = p.div(frame.$.P.res.xy);
  return d.vec4f(k.x * 2 - 1, 1 - k.y * 2, 0, 1);
};

// ------------------------------------------------------------------------------------------------- the sleeve
const shadowAt = (p: d.v2f, s: d.v4f) => {
  'use gpu';
  const P = frame.$.P;
  const k = P.row.z;
  const c = P.disc.xy.add(d.vec2f(s.x, 0));
  const wide = std.smoothstep(P.disc.z + 28 * k, P.disc.z - 30 * k, std.length(p.sub(c).sub(d.vec2f(10, 22).mul(k))));
  const near = std.smoothstep(P.disc.z + 7 * k, P.disc.z - 3 * k, std.length(p.sub(c).sub(d.vec2f(2, 5).mul(k))));
  return (1 - 0.4 * s.y * wide) * (1 - 0.3 * s.y * near);
};
const bgFrag = tgpu.fragmentFn({ in: { uv: d.vec2f }, out: d.vec4f })(({ uv }) => {
  'use gpu';
  const P = frame.$.P;
  const p = uv.mul(P.res.xy);
  const past = (p.x - P.row.w) * P.res.w;                              // > 0: on the next sleeve
  let c = std.mix(P.ca.xyz, P.cb.xyz, std.step(0, past));
  c = c.mul(1 - P.ca.w * 0.34 * std.exp(std.min(past, 0) / 15) * std.step(past, 0));
  c = c.mul(1 + (hash(std.floor(p.mul(2))) - 0.5) * 0.022);            // card
  c = c.mul(shadowAt(p, P.sa) * shadowAt(p, P.sb));
  const ga = P.sa.z * std.saturate(P.disc.z - 0.8 - std.length(p.sub(P.disc.xy).sub(d.vec2f(P.sa.x, 0))) + 0.5);
  const gb = P.sb.z * std.saturate(P.disc.z - 0.8 - std.length(p.sub(P.disc.xy).sub(d.vec2f(P.sb.x, 0))) + 0.5);
  c = std.mix(c, d.vec3f(0.105, 0.098, 0.09), std.max(ga, gb));
  return d.vec4f(c, 1);
});

// ------------------------------------------------------------------------------------------------- the vinyl
/** how much of strip i is on the record, w of the way through winding it off (mode 1: from the edge in) or on (mode 2: from the label out) */
const wound = (mode: number, w: number, i: number) => {
  'use gpu';
  const order = std.select(6 - i, i, mode < 1.5);
  const u = std.saturate(w * 1.62 - order * 0.1033);
  const e = u * u * (3 - 2 * u);
  return std.select(e, 1 - e, mode < 1.5);
};
const vinylVert = tgpu.vertexFn({
  in: { v: d.vec4f, ii: d.builtin.instanceIndex },
  out: { pos: d.builtin.position, q: d.vec2f, n: d.vec2f, k: d.vec4f, m: d.vec3f },
})((i) => {
  'use gpu';
  const P = frame.$.P;
  const a = P.discs[i.ii].a;
  const b = P.discs[i.ii].b;
  const f = P.discs[i.ii].f;
  const row = i.v.z;
  const r = P.disc.z - (row + 0.5) * P.row.y;
  const w1 = P.row.y - 1.2 * P.row.z;
  let pos = d.vec2f(0, 0);
  let n = d.vec2f(0, -1);
  let t = d.f32(1);
  let len = 6.28319 * r;
  let hgt = d.f32(w1);
  let free = d.f32(0);
  if (a.z < 0.5) {
    // the row bends, its middle going up to where its band is nearest the top of the record, until its ends meet below
    const u = std.saturate((a.x - 0.02 - (6 - row) * 0.022) / 0.7);
    t = u * u * u * (u * (u * 6 - 15) + 10);
    const th = std.max(6.28319 * t, 0.0006);
    len = std.mix(P.list.y, 6.28319 * r, t);
    hgt = std.mix(P.row.x, w1, t);
    const rho = len / th;
    const mid = std.mix(d.vec2f(P.list.x + P.list.y * 0.5, P.list.z + row * P.list.w), d.vec2f(P.disc.x, P.disc.y - r), t);
    const bend = (i.v.x - 0.5) * th;
    const rd = rho + (0.5 - i.v.y) * hgt;
    // from the middle of the row: where rho is very long, (1 - cos) of a very small angle is nothing at all in floats
    const hs = std.sin(bend * 0.5);
    const rel = d.vec2f(std.sin(bend) * rd, rho * 2 * hs * hs - (0.5 - i.v.y) * hgt * std.cos(bend));
    const turn = a.y * std.smoothstep(0.9, 1, t);
    const o = rel.sub(d.vec2f(0, rho));
    const cs = std.cos(turn);
    const sn = std.sin(turn);
    pos = std.select(mid.add(rel), mid.add(d.vec2f(o.x * cs - o.y * sn, o.x * sn + o.y * cs + rho)), t > 0.5);
    n = d.vec2f(std.sin(bend + turn), -std.cos(bend + turn));
  } else {
    // part of it round the record, the rest straight off the top of it
    const w = wound(a.z, a.w, row);
    const at = std.select(w * len, (1 - w) * len, a.z < 1.5);
    const s = i.v.x * len - at;
    const on = std.select(s < 0, s > 0, a.z < 1.5);
    if (on || w > 0.9999) {
      const an = s / r;
      const rd = r + (0.5 - i.v.y) * w1;
      pos = P.disc.xy.add(d.vec2f(std.sin(an) * rd, -std.cos(an) * rd));
      n = d.vec2f(std.sin(an), -std.cos(an));
    } else {
      const far = std.abs(s);
      const k = std.smoothstep(0, 330 * P.row.z, far) * b.y;
      hgt = std.mix(w1, 30 * P.row.z, k);
      const y = std.mix(P.disc.y - r, P.disc.y + (-192 + row * 58) * P.row.z, k);
      pos = d.vec2f(P.disc.x + s, y - (0.5 - i.v.y) * hgt);
      free = std.smoothstep(0, 60, far);
    }
  }
  pos = pos.add(d.vec2f(b.x, 0));
  if (f.x > 0.5) { pos = d.vec2f(2 * P.disc.x - pos.x, pos.y); n = d.vec2f(-n.x, n.y); }
  if (f.y < 0.5) { pos = d.vec2f(-9999, -9999); }
  return { pos: clip(pos), q: i.v.xy, n, k: d.vec4f(row, t, len, hgt), m: d.vec3f(free, r, d.f32(i.ii)) };
});
const vinylFrag = tgpu.fragmentFn({ in: { q: d.vec2f, n: d.vec2f, k: d.vec4f, m: d.vec3f }, out: d.vec4f })((i) => {
  'use gpu';
  const P = frame.$.P;
  const di = d.i32(i.m.z + 0.5);
  const a = P.discs[di].a;
  const b = P.discs[di].b;
  const c = P.discs[di].c;
  const e = P.discs[di].e;
  const mirror = P.discs[di].f.x;
  const row = std.floor(i.k.x + 0.5);
  const t = i.k.y;
  const len = i.k.z;
  const hgt = i.k.w;
  const free = i.m.x;
  const r = i.m.y;
  const listed = 1 - std.step(0.5, a.z);
  // its outline: round at its corners, until its ends meet
  const p = i.q.sub(0.5).mul(d.vec2f(len, hgt));
  const round = std.mix(5 * free, 11 * (1 - std.smoothstep(0.75, 1, t)), listed);
  const o = std.abs(p).sub(d.vec2f(len, hgt).mul(0.5)).add(round);
  const boxed = std.length(std.max(o, d.vec2f(0, 0))) + std.min(std.max(o.x, o.y), 0) - round;
  const sd = std.select(boxed, std.abs(p.y) - hgt * 0.5, round < 0.05);
  const px = std.max(std.fwidth(p.y), 0.001);
  const alpha = std.saturate(0.5 - sd / px);
  // vinyl: grooves, uneven as the music is
  const ring = std.mix(1 - free, std.smoothstep(0.02, 0.4, t), listed);
  const lines = std.sin(i.q.y * std.mix(26, 11, t) * 6.2832);
  const loud = 0.35 + 1.04 * along(i.q.x * (46 + row * 9), row) * along(i.q.x * 7, row + 9);
  let col = d.vec3f(0.062, 0.056, 0.052).add(0.03 * lines * loud * ring);
  // the lamp in the grooves: bright where they run across its light, a bow tie that stays where it is as the record turns
  const n = std.normalize(i.n);
  const s1 = std.abs(std.dot(n, d.vec2f(0.8, -0.6)));
  const s2 = std.abs(std.dot(n, d.vec2f(-0.6222, -0.7828)));
  const shine = std.pow(s1, 70) * 0.55 + std.pow(s1, 14) * 0.12 + std.pow(s2, 90) * 0.26 + std.pow(s2, 16) * 0.06;
  col = col.add(d.vec3f(1, 0.93, 0.82).mul(shine * (0.72 + 0.28 * lines * loud) * ring * (0.85 + 0.3 * hash(d.vec2f(row, 3)))));
  // the band that is playing; in the list, how far it has got
  const me = (1 - std.step(0.5, std.abs(row - c.x))) * b.w;
  const played = std.step(i.q.y, c.y);
  col = col.add(e.xyz.mul(me * ring * (0.2 + 0.1 * lines * loud + 0.13 * played)));
  const behind = std.fract(c.w - i.q.x);
  col = col.add(e.xyz.mul(me * c.z * ring * std.exp(-behind * 5) * 1.1));
  col = std.mix(col, d.vec3f(0.3, 0.255, 0.205), me * (1 - ring) * std.step(i.q.x, c.y) * 0.95);
  // its name. It keeps its shape: as the strip gets narrow and long the name is repeated along it
  const w1 = P.row.y - 1.2 * P.row.z;
  const zoom = std.mix(1, 1.72, t);
  const size = std.mix(std.min(hgt, w1), hgt, listed);
  const full = (6.28319 * r) / (P.list.y * (w1 / P.row.x) * 1.72);
  const count = (len / (P.list.y * (size / P.row.x) * zoom)) * std.mix(1, std.max(std.floor(full), 1) / full, t);
  const x = std.mix(i.q.x, 1 - i.q.x, mirror);
  const u = (x - 0.5) * count + 0.5;
  const v = (row + std.clamp(((i.q.y - 0.5) * (hgt / size)) / zoom + 0.5, 0.02, 0.98)) / NT;
  const layer = d.i32(e.w + 0.5);
  let name = d.f32(0);
  for (let j = 0; j < 9; j++) {
    const uu = u + ((d.f32(j) - 4) / 9) * b.z * count;
    const first = 1 - std.step(0.5, std.abs(std.floor(uu)));
    name = name + std.textureSample(tex.$.names, tex.$.smp, d.vec2f(uu, v), layer).w * std.mix(std.smoothstep(0.72, 0.98, t), 1, first);
  }
  name = name / 9;
  const ink = std.mix(d.vec3f(0.99, 0.93, 0.8), d.vec3f(1, 1, 1).add(e.xyz.mul(0.35)), me * 0.6);
  col = std.mix(col, std.min(ink, d.vec3f(1, 1, 1)), name * (1 - 0.97 * std.smoothstep(0, 0.05, b.z)) * std.mix(1, 0.8, ring));
  return d.vec4f(col.mul(alpha), alpha);
});

// ------------------------------------------------------------------------------------------------- the label
const labelVert = tgpu.vertexFn({ in: { vi: d.builtin.vertexIndex, ii: d.builtin.instanceIndex }, out: { pos: d.builtin.position, q: d.vec2f, k: d.vec4f } })((i) => {
  'use gpu';
  const l = frame.$.P.labels[i.ii].a;
  const b = frame.$.P.labels[i.ii].b;
  const c = QUAD.$[i.vi];
  const q = c.mul(l.z + 1);
  const at = d.vec2f(l.x, l.y).add(std.select(d.vec2f(-9999, -9999), q, b.y > 0.5));
  return { pos: clip(at), q, k: d.vec4f(l.z, l.w, b.x, 0) };
});
const labelFrag = tgpu.fragmentFn({ in: { q: d.vec2f, k: d.vec4f }, out: d.vec4f })((i) => {
  'use gpu';
  const rad = i.k.x;
  const cs = std.cos(i.k.y);
  const sn = std.sin(i.k.y);
  const l = d.vec2f(i.q.x * cs + i.q.y * sn, i.q.y * cs - i.q.x * sn);
  const r = std.length(i.q);
  const px = std.max(std.fwidth(i.q.x), 0.001);
  const a = std.saturate((rad - r) / px + 0.5);
  let c = std.textureSample(tex.$.labels, tex.$.smp, l.div(rad).mul(0.5).add(0.5), d.i32(i.k.z + 0.5)).xyz;
  c = c.mul(1.03 - 0.1 * std.saturate((i.q.y + i.q.x * 0.5) / rad));
  // the spindle
  const s = rad * 0.07;
  const pin = std.saturate((s - r) / px + 0.5);
  c = std.mix(c, std.mix(d.vec3f(0.93, 0.91, 0.87), d.vec3f(0.5, 0.47, 0.43), std.saturate((i.q.x + i.q.y) / s * 0.4 + 0.5)), pin);
  c = c.mul(1 - 0.35 * std.saturate(1 - std.abs(r - s * 1.25) / (s * 0.45)) * (1 - pin));
  return d.vec4f(c.mul(a), a);
});

// ------------------------------------------------------------------------------------------------- the arm
const capsule = (p: d.v2f, a: d.v2f, b: d.v2f, r: number) => {
  'use gpu';
  const pa = p.sub(a);
  const ba = b.sub(a);
  return std.length(pa.sub(ba.mul(std.saturate(std.dot(pa, ba) / std.dot(ba, ba))))) - r;
};
const roundBox = (p: d.v2f, h: d.v2f, r: number) => {
  'use gpu';
  const q = std.abs(p).sub(h).add(r);
  return std.length(std.max(q, d.vec2f(0, 0))) + std.min(std.max(q.x, q.y), 0) - r;
};
const tube = (p: d.v2f) => {
  'use gpu';
  const straight = capsule(p, d.vec2f(0, -30), d.vec2f(0, 198), 3.5);
  const bend = std.min(capsule(p, d.vec2f(0, 198), d.vec2f(-1.6, 213), 3.5), std.min(capsule(p, d.vec2f(-1.6, 213), d.vec2f(-7, 227), 3.5), capsule(p, d.vec2f(-7, 227), d.vec2f(-16, 240), 3.5)));
  return std.min(straight, bend);
};
const head = (p: d.v2f) => {
  'use gpu';
  const q = p.sub(d.vec2f(-18, 243));
  return roundBox(d.vec2f(q.x * 0.7776 + q.y * 0.6288, q.y * 0.7776 - q.x * 0.6288).sub(d.vec2f(0, 11)), d.vec2f(9, 17), 4);
};
const weight = (p: d.v2f) => {
  'use gpu';
  return roundBox(p.sub(d.vec2f(0, -31)), d.vec2f(10, 13), 6);
};
/** how much of a pixel is inside, sd from the edge */
const lay = (sd: number, px: number) => {
  'use gpu';
  return std.saturate(0.5 - sd / px);
};
const armVert = tgpu.vertexFn({ in: { vi: d.builtin.vertexIndex }, out: { pos: d.builtin.position, q: d.vec2f } })(({ vi }) => {
  'use gpu';
  const P = frame.$.P;
  const q = QUAD.$[vi].mul(340);
  return { pos: clip(P.arm.xy.add(q.mul(P.row.z))), q };
});
const armFrag = tgpu.fragmentFn({ in: { q: d.vec2f }, out: d.vec4f })(({ q }) => {
  'use gpu';
  const P = frame.$.P;
  const lift = P.arm.w;
  const cs = std.cos(P.arm.z);
  const sn = std.sin(P.arm.z);
  const big = 1 + lift * 0.025;
  const l = d.vec2f(q.x * cs + q.y * sn, q.y * cs - q.x * sn).div(big);
  const sq = q.sub(d.vec2f(5 + lift * 10, 8 + lift * 16));
  const ls = d.vec2f(sq.x * cs + sq.y * sn, sq.y * cs - sq.x * sn).div(big);
  const px = std.max(std.fwidth(q.x), 0.001);
  // its shadow, softer the higher it is
  const soft = 5 + lift * 13;
  const under = std.min(std.min(tube(ls), head(ls)), weight(ls));
  let a = std.smoothstep(soft, -soft, under) * (0.46 - 0.14 * lift);
  a = std.max(a, std.smoothstep(33, 18, std.length(q.sub(d.vec2f(4, 8)))) * 0.42);
  let c = d.vec3f(0.08, 0.045, 0);
  // the post
  const r = std.length(q);
  const post = lay(r - 25, px);
  c = std.mix(c, std.mix(d.vec3f(0.2, 0.17, 0.135), d.vec3f(0.13, 0.11, 0.085), std.saturate((q.x + q.y) / 40 + 0.5)), post);
  a = std.max(a, post);
  c = std.mix(c, std.mix(d.vec3f(0.95, 0.92, 0.86), d.vec3f(0.6, 0.56, 0.5), std.saturate((q.x + q.y) / 30 + 0.5)), lay(r - 18, px));
  c = std.mix(c, d.vec3f(0.5, 0.46, 0.41), lay(r - 8.5, px));
  // the tube: round, lit from the left
  const tb = lay(tube(l), px);
  const side = std.saturate(l.x / 7 + 0.5);
  c = std.mix(c, std.mix(std.mix(d.vec3f(1, 0.99, 0.96), d.vec3f(0.83, 0.8, 0.74), std.smoothstep(0.1, 0.55, side)), d.vec3f(0.52, 0.48, 0.42), std.smoothstep(0.55, 1, side)), tb);
  a = std.max(a, tb);
  const hd = lay(head(l), px);
  c = std.mix(c, d.vec3f(0.165, 0.135, 0.105).mul(1.15 - 0.3 * std.saturate((l.x + 24) / 20)), hd);
  a = std.max(a, hd);
  const wt = lay(weight(l), px);
  c = std.mix(c, d.vec3f(0.19, 0.158, 0.125).mul(1.35 - 0.7 * std.saturate(l.x / 20 + 0.5)), wt);
  a = std.max(a, wt);
  const k = a * P.arm2.x;
  return d.vec4f(c.mul(k), k);
});

export class Renderer {
  private device: GPUDevice; private ub: GPUBuffer; private names: GPUTexture; private labels: GPUTexture; private nv = NT * SEG * 6;
  private bgPipe; private vinylPipe; private labelPipe; private armPipe;
  private colour: GPUTexture | null = null; private cv!: GPUTextureView;
  /** the frame's uniforms, in Params order: the caller fills it, draw() uploads it */
  readonly P = new Float32Array(FLOATS);
  constructor(root: TgpuRoot, private format: GPUTextureFormat, namesW: number, namesH: number, label: number) {
    const dev = this.device = root.device;
    if (d.sizeOf(Params) !== this.P.byteLength) throw new Error(`Params is ${d.sizeOf(Params)} bytes, expected ${this.P.byteLength}`);
    const buf = root.createBuffer(Params).$usage('uniform'); this.ub = root.unwrap(buf);
    const mesh = new Float32Array(this.nv * 4);
    let k = 0;
    for (let r = 0; r < NT; r++) for (let i = 0; i < SEG; i++) for (const [a, b] of [[0, 0], [1, 0], [1, 1], [0, 0], [1, 1], [0, 1]]) { mesh[k] = (i + a) / SEG; mesh[k + 1] = b; mesh[k + 2] = r; k += 4; }
    const verts = root.createBuffer(d.arrayOf(V, this.nv)).$usage('vertex'); dev.queue.writeBuffer(root.unwrap(verts), 0, mesh);
    const usage = GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST;
    this.names = dev.createTexture({ size: [namesW, namesH, LISTS.length], format: 'rgba8unorm', mipLevelCount: MIPS, usage });
    this.labels = dev.createTexture({ size: [label, label, LISTS.length], format: 'rgba8unorm', mipLevelCount: MIPS, usage });
    const group = root.createBindGroup(frame, { P: buf });
    const texGroup = root.createBindGroup(tex, {
      names: this.names.createView({ dimension: '2d-array' }), labels: this.labels.createView({ dimension: '2d-array' }),
      smp: root.createSampler({ magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear', maxAnisotropy: 8, addressModeU: 'repeat', addressModeV: 'clamp-to-edge' }),
    });
    const blend = { color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' }, alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' } } as const;
    const multisample = { count: SAMPLES };
    this.bgPipe = root.createRenderPipeline({ vertex: common.fullScreenTriangle, fragment: bgFrag, targets: { format }, multisample }).with(group);
    this.vinylPipe = root.createRenderPipeline({ attribs: vLayout.attrib, vertex: vinylVert, fragment: vinylFrag, targets: { format, blend }, multisample }).with(group).with(texGroup).with(vLayout, verts);
    this.labelPipe = root.createRenderPipeline({ vertex: labelVert, fragment: labelFrag, targets: { format, blend }, multisample }).with(group).with(texGroup);
    this.armPipe = root.createRenderPipeline({ vertex: armVert, fragment: armFrag, targets: { format, blend }, multisample }).with(group);
  }
  /** what does not change: the layout */
  place(l: Layout) {
    const P = this.P;
    P[0] = l.W; P[1] = l.H; P[4] = l.cx; P[5] = l.cy; P[6] = l.r0; P[7] = l.r1;
    P[8] = l.listX; P[9] = l.listW; P[10] = l.rowY; P[11] = l.rowP; P[12] = l.rowH; P[13] = l.wd; P[14] = l.k;
    P[32] = l.px; P[33] = l.py;
    if (Math.abs(l.r0 / l.k - R0) > 0.01 || Math.abs(l.wd / l.k - WD) > 0.01) throw new Error('the layout does not match the record');
  }
  setNames(layer: number, mip: number, p: Picture) { this.put(this.names, layer, mip, p); }
  setLabel(layer: number, mip: number, p: Picture) { this.put(this.labels, layer, mip, p); }
  private put(texture: GPUTexture, layer: number, mipLevel: number, p: Picture) {
    this.device.queue.writeTexture({ texture, mipLevel, origin: [0, 0, layer] }, p.px, { bytesPerRow: p.w * 4 }, [p.w, p.h]);
  }
  /** draws with every pipeline once into a throwaway target: shaders are built and compiled now, and not when the arm is first seen */
  async warm(w: number, h: number) {
    const to = this.device.createTexture({ size: [w, h], format: this.format, usage: GPUTextureUsage.RENDER_ATTACHMENT });
    this.P[36] = 1; this.draw(to); this.P[36] = 0;
    await this.device.queue.onSubmittedWorkDone();
    to.destroy();
  }
  draw(to: GPUTexture) {
    if (!this.colour || this.colour.width !== to.width || this.colour.height !== to.height) {
      this.colour?.destroy();
      this.colour = this.device.createTexture({ size: [to.width, to.height], format: this.format, sampleCount: SAMPLES, usage: GPUTextureUsage.RENDER_ATTACHMENT });
      this.cv = this.colour.createView();
    }
    this.device.queue.writeBuffer(this.ub, 0, this.P);
    const enc = this.device.createCommandEncoder();
    const pass = enc.beginRenderPass({ colorAttachments: [{ view: this.cv, resolveTarget: to.createView(), loadOp: 'clear', storeOp: 'discard', clearValue: [0, 0, 0, 1] }] });
    this.bgPipe.with(pass).draw(3);
    this.vinylPipe.with(pass).draw(this.nv, 2);
    this.labelPipe.with(pass).draw(6, 2);
    if (this.P[36] > 0.003) this.armPipe.with(pass).draw(6);
    pass.end();
    this.device.queue.submit([enc.finish()]);
  }
}
