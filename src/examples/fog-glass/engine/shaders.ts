// Fog Glass shaders — TypeGPU.
//   field   compute passes over the fog grid (one cell = CELL design px): init, wipe (the blade's sweep + stamps),
//           regrow (fog creeps back, film dries, the texture the renderer samples is written), score (12 px cells)
//   drop    each drop (and the bead on the blade) as a height + coverage splat into an rg16float target (max blend)
//   main    the window: frame, outside view through raindrops on the outside, fog, water film, inside drops
//   tool    the squeegee and its shadow (premultiplied alpha)
//   air     drops flung off the blade (premultiplied alpha)
//   blit    the scaled render target to the screen
import { common, d, std, tgpu } from 'typegpu';

// ---------------------------------------------------------------- data
/** a: (W, H, t, glowOn)  b: (winT, won, glassRadius, 0)  c: glass (x0, y0, x1, y1)  d: (lift, fill, shake, side)
 *  e: tool (x, y, angle, 0)  f: (handle xy, photo offsetY, photo height) */
const U = d.struct({ a: d.vec4f, b: d.vec4f, c: d.vec4f, d: d.vec4f, e: d.vec4f, f: d.vec4f });
const Drop = d.struct({ p: d.vec2f, r: d.f32, k: d.f32, v: d.vec2f, pad: d.vec2f });
/** a: (now, dt, nPose, nStamp)  bb: blade bounding box  glass: (x0, y0, x1, y1)  k: (GR, delay, regrow, edge)  m: (dry, H, 0, 0) */
const CU = d.struct({ a: d.vec4f, bb: d.vec4f, glass: d.vec4f, k: d.vec4f, m: d.vec4f });

export const schema = { U, Drop, CU };

const tex2d = { texture: d.texture2d(d.f32) };
export const mainL = tgpu.bindGroupLayout({
  u: { uniform: U },
  smp: { sampler: 'filtering' },
  bgS: tex2d, bgB1: tex2d, bgB2: tex2d,     // the street photo, sharp and two blurs
  sgS: tex2d, sgB1: tex2d, sgB2: tex2d,     // its glow layer, sharp and two blurs
  fogT: tex2d,                              // (fog, smear, water film, 0) from the field
  dropT: tex2d,                             // (height, coverage) of the inside drops
});
export const dropL = tgpu.bindGroupLayout({
  drops: { storage: (n: number) => d.arrayOf(Drop, n) },
  u: { uniform: U },
});
export const toolL = tgpu.bindGroupLayout({
  u: { uniform: U },
  smp: { sampler: 'filtering' },
  fogT: tex2d,
  envT: tex2d,
});
export const airL = tgpu.bindGroupLayout({
  u: { uniform: U },
  dr: { storage: (n: number) => d.arrayOf(d.vec4f, n) },   // x, y, r, vy
});
export const blitL = tgpu.bindGroupLayout({
  s: { sampler: 'filtering' },
  t: tex2d,
});
/** state = (fog F, smear G, water film W, last-wiped time), stat = (regrow rate, dry rate); rate < 0 = outside the glass */
export const fieldL = tgpu.bindGroupLayout({
  cu: { uniform: CU },
  state: { storage: (n: number) => d.arrayOf(d.vec4f, n), access: 'mutable' },
  stat: { storage: (n: number) => d.arrayOf(d.vec2f, n), access: 'mutable' },
  poses: { storage: (n: number) => d.arrayOf(d.vec4f, n) },        // blade sub-steps this frame: (x, y, angle, moving)
  stamps: { storage: (n: number) => d.arrayOf(d.vec4f, n) },       // pairs: (x0, y0, x1, y1), (radius, value, type, slot)
  cnt: { storage: (n: number) => d.arrayOf(d.atomic(d.u32), n), access: 'mutable' },   // [0] fog scraped by the blade, [1 + slot] fog eaten by sliding drop 'slot' (x1000)
  fogTex: { storageTexture: d.textureStorage2d('rgba8unorm', 'write-only') },
  dirty: { storage: (n: number) => d.arrayOf(d.u32, n), access: 'mutable' },
});

/** the corners of a quad, two triangles */
const QUAD = tgpu.const(d.arrayOf(d.vec2f, 6), [d.vec2f(-1, -1), d.vec2f(1, -1), d.vec2f(-1, 1), d.vec2f(-1, 1), d.vec2f(1, -1), d.vec2f(1, 1)]);

// ---------------------------------------------------------------- noise
const pcg = tgpu.fn([d.u32], d.u32)((v) => {
  'use gpu';
  const s = v * 747796405 + 2891336453;
  const w = ((s >>> ((s >>> 28) + 4)) ^ s) * 277803737;
  return (w >>> 22) ^ w;
});
const cellBits = tgpu.fn([d.vec2f], d.vec2u)((p) => {
  'use gpu';
  return std.bitcast(d.vec2i, d.vec2u)(d.vec2i(std.floor(p)));
});
const h21 = tgpu.fn([d.vec2f], d.f32)((p) => {
  'use gpu';
  const q = cellBits(p);
  return d.f32(pcg((q.x * 1597334677) ^ pcg(q.y + 2654435769))) * (1 / 4294967296);
});
const h22 = tgpu.fn([d.vec2f], d.vec2f)((p) => {
  'use gpu';
  const q = cellBits(p);
  const a = pcg((q.x * 1597334677) ^ pcg(q.y + 2654435769));
  const b = pcg(a + 1013904223);
  return d.vec2f(d.f32(a), d.f32(b)).mul(1 / 4294967296);
});
const vnoise = tgpu.fn([d.vec2f], d.f32)((p) => {
  'use gpu';
  const i = std.floor(p);
  const f = std.fract(p);
  const w = f.mul(f).mul(d.vec2f(3).sub(f.mul(2)));
  return std.mix(std.mix(h21(i), h21(i.add(d.vec2f(1, 0))), w.x), std.mix(h21(i.add(d.vec2f(0, 1))), h21(i.add(d.vec2f(1, 1))), w.x), w.y);
});
/** four octaves, for the fog's look */
const fbm = tgpu.fn([d.vec2f], d.f32)((p) => {
  'use gpu';
  let s = d.f32(0);
  let a = d.f32(0.5);
  let q = d.vec2f(p);
  for (let k = 0; k < 4; k++) {
    s += a * vnoise(q);
    q = q.mul(2.03).add(d.vec2f(1.7, 9.2));
    a *= 0.5;
  }
  return s;
});
/** four octaves, for the fog's starting thickness */
const fbmField = tgpu.fn([d.vec2f], d.f32)((p) => {
  'use gpu';
  return 0.5 * vnoise(p) + 0.25 * vnoise(p.mul(2.03).add(d.vec2f(5.1, 1.7))) + 0.125 * vnoise(p.mul(4.1).add(d.vec2f(2.2, 8.8))) + 0.125 * vnoise(p.mul(8.3));
});
const rrect = tgpu.fn([d.vec2f, d.vec2f, d.vec2f, d.f32], d.f32)((p, c, hs, r) => {
  'use gpu';
  const q = std.abs(p.sub(c)).sub(hs).add(d.vec2f(r));
  return std.length(std.max(q, d.vec2f(0))) + std.min(std.max(q.x, q.y), 0) - r;
});
/** the highlights roll off above 0.75 */
const tone = tgpu.fn([d.vec3f], d.vec3f)((c) => {
  'use gpu';
  return std.min(c, d.vec3f(0.75)).add(d.vec3f(1).sub(std.exp(std.neg(std.max(c.sub(d.vec3f(0.75)), d.vec3f(0))).div(0.25))).mul(0.25));
});

// ---------------------------------------------------------------- main: the window
const puv = tgpu.fn([d.vec2f], d.vec2f)((px) => {
  'use gpu';
  const u = mainL.$.u;
  return d.vec2f(px.x / u.a.x, (px.y + u.f.z) / u.f.w);
});
const rain = tgpu.fn([d.vec2f], d.vec3f)((px) => {
  'use gpu';
  const t = mainL.$.u.a.z;
  const colw = d.f32(6);
  const cx = std.floor(px.x / colw);
  const h = h21(d.vec2f(cx, 3));
  if (h > 0.3) {
    return d.vec3f(0);
  }
  const speed = 1500 + 900 * h21(d.vec2f(cx, 5));
  const per = 700 + 400 * h;
  const ph = std.fract((px.y - t * speed) / per + h * 7) * per;
  const len = 50 + 70 * h;
  const s = std.smoothstep(0, 8, ph) * (1 - std.smoothstep(0, len, ph)) * (1 - std.abs(std.fract(px.x / colw) - 0.5) * 2);
  return d.vec3f(0.55, 0.6, 0.72).mul(s).mul(0.09);
});
const sceneSharp = tgpu.fn([d.vec2f], d.vec3f)((px) => {
  'use gpu';
  const uv = puv(px);
  return std.textureSampleLevel(mainL.$.bgS, mainL.$.smp, uv, 0).xyz.add(std.textureSampleLevel(mainL.$.sgS, mainL.$.smp, uv, 0).xyz.mul(mainL.$.u.a.w)).add(rain(px));
});
/** raindrops on the OUTSIDE of the glass (cannot be wiped): returns (offset.xy, mask) */
const outerLayer = tgpu.fn([d.vec2f, d.f32, d.f32, d.f32, d.f32, d.f32, d.vec3f], d.vec3f)((px, cell, rmin, rmax, dens, seed, bin) => {
  'use gpu';
  let best = d.vec3f(bin);
  const t = mainL.$.u.a.z;
  const id = std.floor(px.div(cell));
  for (let j = -1; j <= 1; j++) {
    for (let i = -1; i <= 1; i++) {
      const cid = id.add(d.vec2f(d.f32(i), d.f32(j)));
      const h = h22(cid.add(d.vec2f(seed * 17, seed * 31)));
      if (h21(cid.add(d.vec2f(seed * 5, 77))) > dens) {
        continue;
      }
      const ph = std.fract(t * 0.035 + h21(cid.add(d.vec2f(seed * 3, 11))));
      const r = std.mix(rmin, rmax, h.x * h.x) * std.smoothstep(0, 0.02, ph) * (1 - std.smoothstep(0.96, 1, ph));
      const c = cid.add(0.2).add(h.mul(0.6)).mul(cell);
      const dv = px.sub(c);
      const dl = std.length(dv);
      if (r > 0.6 && dl < r) {
        const q = dl / r;
        const m = 1 - std.smoothstep(0.8, 1, q);
        if (m > best.z) {
          best = d.vec3f(std.neg(dv).div(r).mul(26), m);
        }
      }
    }
  }
  return best;
});
const outerSlide = tgpu.fn([d.vec2f, d.vec3f], d.vec3f)((px, bin) => {
  'use gpu';
  let best = d.vec3f(bin);
  const t = mainL.$.u.a.z;
  const colw = d.f32(120);
  const cx = std.floor(px.x / colw);
  for (let i = -1; i <= 1; i++) {
    const c0 = cx + d.f32(i);
    const h = h22(d.vec2f(c0, 41));
    const spd = 70 + 120 * h.y;
    const per = mainL.$.u.a.y + 300;
    const y = std.fract(t * spd / per + h.x) * per - 150;
    const x = (c0 + 0.3 + 0.4 * h.x) * colw + std.sin(y * 0.02 + h.y * 6) * 10;
    const r = 5 + 4 * h.y;
    const dv = px.sub(d.vec2f(x, y));
    const dl = std.length(dv.mul(d.vec2f(1, 0.85)));
    if (dl < r) {
      const m = 1 - std.smoothstep(0.8, 1, dl / r);
      if (m > best.z) {
        best = d.vec3f(std.neg(dv).div(r).mul(26), m);
      }
    }
  }
  return best;
});
const outsideView = tgpu.fn([d.vec2f], d.vec3f)((px) => {
  'use gpu';
  let od = outerLayer(px, 58, 3, 10, 0.55, 1, d.vec3f(0));
  od = outerLayer(px, 27, 1.3, 4.2, 0.55, 2, od);
  od = outerSlide(px, od);
  let c = sceneSharp(px);
  if (od.z > 0) {
    let dc = sceneSharp(px.add(od.xy)).mul(1.1).add(d.vec3f(0.02));
    const nn = std.neg(od.xy).div(26);
    const rim = std.smoothstep(0.55, 1, std.length(nn));
    dc = dc.mul(1 - 0.55 * rim);
    const sp = nn.sub(d.vec2f(-0.3, -0.45));
    dc = dc.add(d.vec3f(0.8, 0.85, 0.95).mul(std.exp(-std.dot(sp, sp) / 0.02)).mul(0.55));
    c = std.mix(c, dc, od.z);
  }
  return c;
});
const fogScene = tgpu.fn([d.vec2f, d.f32], d.vec3f)((px, k) => {
  'use gpu';
  const uv = puv(px);
  const glow = mainL.$.u.a.w;
  const b1 = std.textureSampleLevel(mainL.$.bgB1, mainL.$.smp, uv, 0).xyz.add(std.textureSampleLevel(mainL.$.sgB1, mainL.$.smp, uv, 0).xyz.mul(glow));
  const b2 = std.textureSampleLevel(mainL.$.bgB2, mainL.$.smp, uv, 0).xyz.add(std.textureSampleLevel(mainL.$.sgB2, mainL.$.smp, uv, 0).xyz.mul(glow));
  return std.mix(b1, b2, std.smoothstep(0.15, 0.8, k));
});
const frameColor = tgpu.fn([d.vec2f, d.f32], d.vec3f)((px, sd) => {
  'use gpu';
  let c = d.vec3f(0.05, 0.053, 0.062).add(d.vec3f(0.025).mul(1 - px.y / mainL.$.u.a.y));
  c = std.mix(d.vec3f(0.016, 0.016, 0.02), c, std.smoothstep(9, 15, sd));
  c = c.add(d.vec3f(0.08, 0.085, 0.095).mul(std.exp(-std.pow((sd - 17) / 2.5, 2))));
  c = c.mul(0.93 + 0.07 * vnoise(px.mul(0.7)));
  return c;
});

const fogAt = tgpu.fn([d.vec2f], d.vec4f)((uv) => {
  'use gpu';
  return std.textureSampleLevel(mainL.$.fogT, mainL.$.smp, uv, 0);
});
const dropAt = tgpu.fn([d.vec2i], d.vec4f)((ip) => {
  'use gpu';
  return std.textureLoad(mainL.$.dropT, ip, 0);
});

export const mainFrag = tgpu.fragmentFn({ in: { uv: d.vec2f }, out: d.vec4f })((i) => {
  'use gpu';
  const u = mainL.$.u;
  const Rz = u.a.xy;
  const px = i.uv.mul(Rz);
  const t = u.a.z;
  const gl = u.c;
  const gc = gl.xy.add(gl.zw).mul(0.5);
  const gh = gl.zw.sub(gl.xy).mul(0.5);
  const sd = rrect(px, gc, gh, u.b.z);
  let col = d.vec3f();
  if (sd > 0) {
    col = frameColor(px, sd);
  } else {
    const fs4 = fogAt(i.uv);
    const fRaw = fs4.x;
    const film = fs4.y;
    const nz = fbm(px.mul(0.022));
    const f = std.clamp(fRaw + (nz - 0.5) * 1.3 * fRaw * (1 - fRaw), 0, 1);
    const fv = std.smoothstep(0.02, 0.85, f);
    const clearC = outsideView(px);
    const amb = d.vec3f(0.085, 0.09, 0.105).mul(1.15 - 0.4 * i.uv.y);
    let fogC = fogScene(px, fv).mul(0.95 + 0.35 * fv).add(amb.mul(fv));
    const gr = h21(std.floor(px.div(2)));
    fogC = fogC.add(d.vec3f(1).mul(std.step(0.9975, gr)).mul(fv).mul(0.03 + 0.35 * std.dot(fogC, d.vec3f(0.33))));
    let c0 = std.mix(clearC, fogC, fv);
    const tx = d.vec2f(1).div(d.vec2f(std.textureDimensions(mainL.$.fogT)));
    const gx = fogAt(i.uv.add(d.vec2f(tx.x, 0))).x - fogAt(i.uv.sub(d.vec2f(tx.x, 0))).x;
    const gy = fogAt(i.uv.add(d.vec2f(0, tx.y))).x - fogAt(i.uv.sub(d.vec2f(0, tx.y))).x;
    const rim = std.smoothstep(0.05, 0.35, std.length(d.vec2f(gx, gy)));
    c0 = c0.add(fogC.add(d.vec3f(0.15)).mul(rim * 0.06));
    const streak = vnoise(d.vec2f(px.x * 0.004, px.y * 0.11));
    const fm = std.clamp(film * (0.4 + 1 * streak), 0, 0.85);
    c0 = std.mix(c0, fogScene(px, 0.25).mul(0.95).add(amb.mul(0.8)), fm);
    // thin water film (cloth streaks, ridge at the stroke edge, wet drop paths): bends the view a little, catches light, dries in streaks
    const wv = std.smoothstep(0.03, 0.2, fs4.z);
    if (wv > 0.002) {
      const gw = d.vec2f(
        fogAt(i.uv.add(d.vec2f(tx.x, 0))).z - fogAt(i.uv.sub(d.vec2f(tx.x, 0))).z,
        fogAt(i.uv.add(d.vec2f(0, tx.y))).z - fogAt(i.uv.sub(d.vec2f(0, tx.y))).z,
      );
      const under = std.mix(sceneSharp(px.sub(gw.mul(16))).mul(1.04), fogC, fv);
      c0 = std.mix(c0, under, wv * 0.6);
      const sh = std.dot(gw, d.vec2f(0.45, 0.8)) * 9;
      c0 = c0.add(d.vec3f(0.8, 0.86, 1).mul(wv).mul(0.015 + 0.14 * std.clamp(sh, 0, 1)));
      c0 = c0.mul(1 - 0.08 * wv * std.clamp(-sh, 0, 1));
    }
    // water drops on the inside
    const ip = d.vec2i(px);
    const dc = dropAt(ip);
    if (dc.y > 0.003) {
      const hl = dropAt(ip.sub(d.vec2i(2, 0))).x;
      const hr = dropAt(ip.add(d.vec2i(2, 0))).x;
      const hu = dropAt(ip.sub(d.vec2i(0, 2))).x;
      const hd = dropAt(ip.add(d.vec2i(0, 2))).x;
      const g = d.vec2f(hr - hl, hd - hu).mul(3);
      const s = std.length(g);
      const n2 = std.neg(g).div(std.sqrt(1 + s * s));
      const qn = std.length(n2);
      let dcol = outsideView(px.sub(n2.mul(14 + 40 * dc.x))).mul(1.15).add(fogScene(px, 1).mul(0.12));
      dcol = dcol.mul(1 - 0.6 * std.smoothstep(0.72, 1, qn));
      const sp = n2.sub(d.vec2f(-0.3, -0.42));
      dcol = dcol.add(d.vec3f(0.95, 0.97, 1).mul(std.exp(-std.dot(sp, sp) / 0.018)).mul(1.1));
      const ca = n2.sub(d.vec2f(0.08, 0.55));
      dcol = dcol.add(dcol.add(d.vec3f(0.05)).mul(std.exp(-std.dot(ca, ca) / 0.04)).mul(0.9));
      c0 = std.mix(c0, dcol, std.clamp(dc.y, 0, 1));
    }
    // reflection of the bus interior on the glass
    const band = std.exp(-std.pow((i.uv.x * 0.8 - i.uv.y * 0.35 - 0.1) / 0.07, 2));
    c0 = c0.add(d.vec3f(0.03, 0.034, 0.042).mul(0.5 + band).mul(1 - 0.6 * fv));
    if (u.b.y > 0.5) {
      const gp = (t - u.b.x) / 0.9;
      const bp = (i.uv.x + i.uv.y) * 0.5;
      const gg = std.exp(-std.pow((bp - (gp * 1.5 - 0.25)) / 0.04, 2));
      c0 = c0.add(d.vec3f(1, 1, 0.97).mul(gg).mul(0.45).mul(1 - fv));
    }
    c0 = c0.mul(std.mix(0.55, 1, std.smoothstep(0, 24, -sd)));
    col = d.vec3f(c0);
  }
  // tone: the procedural city was lit for a strong curve; a photo keeps its values and only the highlights roll off
  return d.vec4f(tone(col), 1);
});

// ---------------------------------------------------------------- drop: splats into the drop target
export const dropVert = tgpu.vertexFn({
  in: { vi: d.builtin.vertexIndex, ii: d.builtin.instanceIndex },
  out: { pos: d.builtin.position, lp: d.vec2f, r: d.f32, v: d.vec2f },
})((input) => {
  'use gpu';
  const u = dropL.$.u;
  const dr = dropL.$.drops[input.ii];
  const cs = QUAD.$[input.vi];
  const e = std.clamp(std.length(dr.v) / 520, 0, 1);
  const ext = dr.r * (1.15 + 1.9 * e) + 2.5;
  const px = dr.p.add(cs.mul(ext));
  return { pos: d.vec4f(px.x / u.a.x * 2 - 1, 1 - px.y / u.a.y * 2, 0, 1), lp: cs.mul(ext), r: dr.r, v: dr.v };
});
export const dropFrag = tgpu.fragmentFn({ in: { lp: d.vec2f, r: d.f32, v: d.vec2f }, out: d.vec4f })((i) => {
  'use gpu';
  const sp = std.length(i.v);
  const e = std.clamp(sp / 520, 0, 1);
  const fd = std.select(d.vec2f(0, 1), i.v.div(std.max(sp, 0.001)), sp > 1);
  const a = std.dot(i.lp, fd);
  const b = std.dot(i.lp, d.vec2f(-fd.y, fd.x));
  // on a vertical pane a resting drop sags (fatter below); a sliding one stretches into a tear with a thin tail
  let la = i.r * (1.07 - 0.1 * e);
  let wb = d.f32(i.r);
  if (a < 0) {
    la = i.r * (0.94 + 1.9 * e);
    wb = i.r * (1 - 0.55 * e * std.clamp(-a / la, 0, 1));
  }
  const q = std.length(d.vec2f(b / wb, a / la));
  const hq = std.sqrt(std.max(0, 1 - q * q));
  const h = hq * i.r / 12 * (1 + 0.3 * e * std.clamp(a / i.r, -1, 1));
  const ed = 1 / i.r;
  const cov = 1 - std.smoothstep(1 - 0.9 * ed, 1 + 0.6 * ed, q);
  if (cov <= 0) {
    std.discard();
  }
  return d.vec4f(h * cov, cov, 0, 0);
});

// ---------------------------------------------------------------- tool: the squeegee
const sdBox = tgpu.fn([d.vec2f, d.vec2f, d.f32], d.f32)((p, b, r) => {
  'use gpu';
  const q = std.abs(p).sub(b).add(d.vec2f(r));
  return std.length(std.max(q, d.vec2f(0))) + std.min(std.max(q.x, q.y), 0) - r;
});
const hs = tgpu.fn([d.f32], d.f32)((x) => {
  'use gpu';
  return std.fract(std.sin(x * 127.1 + 3.7) * 43758.5453);
});
const Shapes = d.struct({ blade: d.f32, chan: d.f32, neck: d.f32, hand: d.f32, ht: d.f32, hv: d.f32 });

/** the squeegee, BH = half the blade's length */
export function toolFns(BH: number) {
  // tool parts in blade space: x along the blade, y toward the leading edge
  const shapes = tgpu.fn([d.vec2f, d.vec2f], Shapes)((lp, hl) => {
    'use gpu';
    const blade = sdBox(lp.sub(d.vec2f(0, 0.5)), d.vec2f(BH, 3), 1.5);
    const chan = sdBox(lp.sub(d.vec2f(0, -10)), d.vec2f(BH + 6, 8.5), 3);
    const neck = sdBox(lp.sub(d.vec2f(0, -16)), d.vec2f(14, 8), 4);
    const a = d.vec2f(0, -18);
    const h = std.clamp(std.dot(lp.sub(a), hl) / std.max(std.dot(hl, hl), 1), 0, 1);
    const dv = lp.sub(a).sub(hl.mul(h));
    const r = std.mix(10.5, 15.5, h);                       // wider toward the hand: it is closer to the camera
    const hv = std.clamp(std.dot(dv, std.normalize(d.vec2f(-hl.y, hl.x).add(d.vec2f(0.0001, 0)))) / r, -1, 1);
    return Shapes({ blade: blade, chan: chan, neck: neck, hand: std.length(dv) - r, ht: h, hv: hv });
  });

  const vert = tgpu.vertexFn({ in: { i: d.builtin.vertexIndex }, out: { pos: d.builtin.position, px: d.vec2f } })((input) => {
    'use gpu';
    const u = toolL.$.u;
    const p = u.e.xy.add(QUAD.$[input.i].mul(BH + 150));
    return { pos: d.vec4f(p.x / u.a.x * 2 - 1, 1 - p.y / u.a.y * 2, 0, 1), px: p };
  });

  const frag = tgpu.fragmentFn({ in: { px: d.vec2f }, out: d.vec4f })((i) => {
    'use gpu';
    const u = toolL.$.u;
    const lift = u.d.x;
    const side = u.d.w;
    const c = u.e.xy;
    const ang = u.e.z;
    const sc = 1 + 0.07 * lift;
    const t = d.vec2f(std.cos(ang), std.sin(ang));
    const n = d.vec2f(-t.y, t.x).mul(side);
    const hl = d.vec2f(std.dot(u.f.xy, t), std.dot(u.f.xy, n));
    const w = i.px.sub(c).div(sc);
    const lp = d.vec2f(std.dot(w, t), std.dot(w, n));
    const s = shapes(lp, hl);
    const aa = 0.9;
    // soft shadow on the fog; the handle is farther from the glass so its shadow falls farther
    const off = d.vec2f(5 + 18 * lift, 9 + 28 * lift).div(sc);
    const w1 = w.sub(off);
    const ss = shapes(d.vec2f(std.dot(w1, t), std.dot(w1, n)), hl);
    const w2 = w.sub(off.mul(1.8));
    const sh2 = shapes(d.vec2f(std.dot(w2, t), std.dot(w2, n)), hl).hand;
    const blur = 3 + 14 * lift;
    const fog = std.textureSampleLevel(toolL.$.fogT, toolL.$.smp, i.px.div(u.a.xy), 0).x;
    const recv = 0.15 + 0.85 * std.smoothstep(0.05, 0.7, fog);
    const shA = std.max(1 - std.smoothstep(-blur, blur, std.min(std.min(ss.blade, ss.chan), ss.neck)), (1 - std.smoothstep(-blur * 1.6, blur * 1.6, sh2)) * 0.8) * recv * (0.42 - 0.2 * lift);
    let col = d.vec3f(0);
    let al = d.f32(shA);
    const L = std.normalize(d.vec3f(-0.3, -0.7, 0.65));
    const V = d.vec3f(0, 0, 1);
    // rubber blade: its wet lip shows in front of the metal
    const ab = 1 - std.smoothstep(-aa, aa, s.blade);
    {
      const v = std.clamp((lp.y - 0.5) / 3, -1, 1);
      const nw = std.normalize(d.vec3f(n.mul(v), std.sqrt(std.max(0, 1 - v * v)) + 0.25));
      const sp = std.pow(std.max(std.dot(std.reflect(std.neg(L), nw), V), 0), 18);
      const bc = d.vec3f(0.025, 0.027, 0.03).add(d.vec3f(0.55).mul(sp).mul(0.4 + 0.6 * std.min(u.d.y, 1)));
      col = std.mix(col, bc, ab);
      al = std.mix(al, 1, ab);
    }
    // stainless channel: brushed, rounded, reflects the street
    const ac = 1 - std.smoothstep(-aa, aa, s.chan);
    {
      const v = std.clamp((lp.y + 10) / 8.5, -1, 1);
      const nw = std.normalize(d.vec3f(n.mul(v).mul(0.95), std.sqrt(std.max(0, 1 - v * v)) + 0.08));
      const diff = std.clamp(std.dot(nw, L), 0, 1);
      const rv = std.reflect(std.neg(V), nw);
      const env = std.textureSampleLevel(toolL.$.envT, toolL.$.smp, std.clamp(d.vec2f(i.px.x / u.a.x, (i.px.y + u.f.z) / u.f.w).add(rv.xy.mul(0.22)), d.vec2f(0.001), d.vec2f(0.999)), 0).xyz;
      const brush = 0.9 + 0.1 * hs(std.floor(lp.y * 2.5) * 1.7 + std.floor(lp.x / 23) * 0.31);
      const spc = std.pow(std.max(std.dot(std.reflect(std.neg(L), nw), V), 0), 26);
      let mc = d.vec3f(0.36, 0.38, 0.41).mul(0.3 + 0.7 * diff).add(env.mul(0.85)).mul(brush).add(d.vec3f(1, 0.98, 0.95).mul(spc).mul(0.7));
      const cap = std.smoothstep(BH - 0.5, BH + 1.5, std.abs(lp.x));
      mc = std.mix(mc, d.vec3f(0.06, 0.062, 0.07).mul(0.5 + 0.8 * diff).add(d.vec3f(0.3).mul(spc)), cap);
      col = std.mix(col, mc, ac);
      al = std.mix(al, 1, ac);
    }
    // neck + handle: orange plastic, rubber grip with ribs toward the hand
    const an = 1 - std.smoothstep(-aa, aa, s.neck);
    {
      const v = std.clamp(lp.x / 14, -1, 1);
      const nw = std.normalize(d.vec3f(t.mul(v), std.sqrt(std.max(0, 1 - v * v)) + 0.2));
      const nc = d.vec3f(0.9, 0.5, 0.12).mul(0.8).mul(0.2 + 0.8 * std.clamp(std.dot(nw, L), 0, 1));
      col = std.mix(col, nc, an);
      al = std.mix(al, 1, an);
    }
    const ah = 1 - std.smoothstep(-aa, aa, s.hand);
    {
      const bl = std.normalize(hl.add(d.vec2f(0.0001, 0)));
      const pw = t.mul(-bl.y).add(n.mul(bl.x));
      const v = s.hv;
      const nw = std.normalize(d.vec3f(pw.mul(v), std.sqrt(std.max(0, 1 - v * v)) + 0.15));
      const diff = std.clamp(std.dot(nw, L), 0, 1);
      const grip = std.smoothstep(0.45, 0.5, s.ht);
      const ribs = 0.75 + 0.25 * std.smoothstep(0.3, 0.7, std.abs(std.fract(s.ht * 13) - 0.5) * 2);
      const base = std.mix(d.vec3f(0.95, 0.55, 0.14), d.vec3f(0.07, 0.075, 0.085).mul(ribs), grip);
      const hc = base.mul(0.18 + 0.82 * diff).add(d.vec3f(1).mul(std.pow(std.max(std.dot(std.reflect(std.neg(L), nw), V), 0), 22)).mul(std.mix(0.55, 0.2, grip)));
      col = std.mix(col, hc, ah);
      al = std.mix(al, 1, ah);
    }
    return d.vec4f(tone(col.div(std.max(al, 0.0001))).mul(al), al);
  });

  return { vert, frag };
}

// ---------------------------------------------------------------- air: drops flung off the blade
export const airVert = tgpu.vertexFn({
  in: { vi: d.builtin.vertexIndex, ii: d.builtin.instanceIndex },
  out: { pos: d.builtin.position, lp: d.vec2f, k: d.vec2f },
})((input) => {
  'use gpu';
  const u = airL.$.u;
  const dr = airL.$.dr[input.ii];
  const st = 1 + std.abs(dr.w) / 600;
  const cs = QUAD.$[input.vi];
  const ext = d.vec2f(dr.z + 2, dr.z * st + 2);
  const p = dr.xy.add(cs.mul(ext));
  return { pos: d.vec4f(p.x / u.a.x * 2 - 1, 1 - p.y / u.a.y * 2, 0, 1), lp: cs.mul(ext), k: d.vec2f(dr.z, st) };
});
export const airFrag = tgpu.fragmentFn({ in: { lp: d.vec2f, k: d.vec2f }, out: d.vec4f })((i) => {
  'use gpu';
  const p = d.vec2f(i.lp.x / i.k.x, i.lp.y / (i.k.x * i.k.y));
  const q = std.length(p);
  const a = (1 - std.smoothstep(0.75, 1, q)) * 0.85;
  const hl = p.sub(d.vec2f(-0.3, -0.35));
  const c = d.vec3f(0.3, 0.38, 0.5).mul(0.5 + 0.6 * q).add(d.vec3f(1).mul(std.exp(-std.dot(hl, hl) / 0.06)).mul(0.8));
  return d.vec4f(c.mul(a), a);
});

// ---------------------------------------------------------------- blit
export const blitVert = common.fullScreenTriangle;
export const blitFrag = tgpu.fragmentFn({ in: { uv: d.vec2f }, out: d.vec4f })((i) => {
  'use gpu';
  return d.vec4f(std.textureSampleLevel(blitL.$.t, blitL.$.s, i.uv, 0).xyz, 1);
});
export const mainVert = common.fullScreenTriangle;

// ---------------------------------------------------------------- field: compute
const rrectSd = tgpu.fn([d.vec2f], d.f32)((p) => {
  'use gpu';
  const cu = fieldL.$.cu;
  const g = cu.glass;
  const c = g.xy.add(g.zw).mul(0.5);
  const h = g.zw.sub(g.xy).mul(0.5).sub(d.vec2f(cu.k.x));
  const q = std.abs(p.sub(c)).sub(h);
  return std.length(std.max(q, d.vec2f(0))) + std.min(std.max(q.x, q.y), 0) - cu.k.x;
});

/** the fog field's passes for an FW x FH grid of CELL px cells; BH = half the blade's length */
export function fieldFns(FW: number, FH: number, CELL: number, BH: number) {
  const T = 5, EFF = 0.97;
  const SW = Math.floor(FW / 4), SH = Math.floor(FH / 4);
  const io = { g: d.builtin.globalInvocationId };

  const init = tgpu.computeFn({ workgroupSize: [16, 16], in: io })(({ g }) => {
    'use gpu';
    if (g.x >= FW || g.y >= FH) {
      return;
    }
    const cu = fieldL.$.cu;
    const i = g.y * FW + g.x;
    const p = d.vec2f(g.xy).add(0.5).mul(CELL);
    const sd = rrectSd(p);
    if (sd >= -1) {
      fieldL.$.stat[i] = d.vec2f(-1, 0);
      fieldL.$.state[i] = d.vec4f(0, 0, 0, -99);
      return;
    }
    fieldL.$.stat[i] = d.vec2f(cu.k.z * (0.15 + cu.k.w * std.exp(sd / 45)) * (0.7 + 0.6 * vnoise(p.div(170))), cu.m.x * (0.55 + 0.9 * vnoise(p.div(60).add(d.vec2f(9, 0)))));
    fieldL.$.state[i] = d.vec4f(std.clamp(0.8 + 0.22 * fbmField(p.div(240)) + 0.1 * (p.y / cu.m.y), 0, 1), 0, 0, -99);
  });

  // the squeegee sweep (coverage = max over this frame's sub-steps) + stamps (wet lines, sliding drops, old trails)
  const wipe = tgpu.computeFn({ workgroupSize: [16, 16], in: io })(({ g }) => {
    'use gpu';
    if (g.x >= FW || g.y >= FH) {
      return;
    }
    const cu = fieldL.$.cu;
    const i = g.y * FW + g.x;
    if (fieldL.$.stat[i].x < 0) {
      return;
    }
    const p = d.vec2f(g.xy).add(0.5).mul(CELL);
    let s = d.vec4f(fieldL.$.state[i]);
    let touched = false;
    const nPose = d.u32(cu.a.z);
    if (nPose > 0 && std.all(std.ge(p, cu.bb.xy)) && std.all(std.le(p, cu.bb.zw))) {
      let cov = d.f32(0);
      let endl = false;
      const fog0 = s.x;
      for (let k = d.u32(0); k < nPose; k++) {
        const ps = fieldL.$.poses[k];
        const ca = std.cos(ps.z);
        const sa = std.sin(ps.z);
        const dv = p.sub(ps.xy);
        const sab = std.abs(dv.x * ca + dv.y * sa);
        const q = std.abs(-dv.x * sa + dv.y * ca);
        if (q > T + 1 || sab > BH + 5) {
          continue;
        }
        cov = std.max(cov, std.clamp((T + 1 - q) / 3, 0, 1) * std.smoothstep(BH + 1, BH - 6, sab));
        if (std.abs(sab - BH) < 4 && ps.w > 0.5) {
          endl = true;
        }
      }
      if (cov > 0) {
        const rem = s.x * EFF * cov;
        s.x -= rem;
        std.atomicAdd(fieldL.$.cnt[0], d.u32(rem * 1000));
        s.y *= 1 - 0.85 * cov;
        s.z *= 1 - 0.95 * cov;
        if (cov > 0.3) {
          s.w = cu.a.x;
        }
        touched = true;
      }
      // the blade ends leave a thin line of the water they pushed (only where there was fog)
      if (endl && fog0 > 0.15) {
        s.z = std.max(s.z, 0.32 + 0.2 * h21(d.vec2f(g.xy).add(d.vec2f(7, 3))));
        touched = true;
      }
    }
    const nStamp = d.u32(cu.a.w);
    for (let k = d.u32(0); k < nStamp; k++) {
      const a = fieldL.$.stamps[2 * k];
      const b = fieldL.$.stamps[2 * k + 1];
      const lo = std.min(a.xy, a.zw).sub(d.vec2f(b.x * 1.6));
      const hi = std.max(a.xy, a.zw).add(d.vec2f(b.x * 1.6));
      if (std.any(std.lt(p, lo)) || std.any(std.gt(p, hi))) {
        continue;
      }
      const ab = a.zw.sub(a.xy);
      const tt = std.clamp(std.dot(p.sub(a.xy), ab) / std.max(std.dot(ab, ab), 0.0001), 0, 1);
      const dist = std.length(p.sub(a.xy).sub(ab.mul(tt)));
      const ty = d.u32(b.z + 0.5);
      if (ty === 0) {
        // wet line
        if (dist < b.x) {
          s.z = std.max(s.z, b.y);
          touched = true;
        }
      } else if (ty === 1) {
        // sliding drop: clears and drinks the fog, leaves its path wet
        const re = b.x * (0.85 + 0.4 * vnoise(p.div(8)));
        if (dist < re * 1.15) {
          const aa = 1 - std.smoothstep(re * 0.3, re * 1.15, dist);
          const rem = s.x * 0.85 * aa;
          s.x -= rem;
          s.y *= 1 - 0.6 * aa;
          s.w = std.max(s.w, cu.a.x - cu.k.y * 0.4);
          s.z = std.max(s.z, aa * 0.3);
          std.atomicAdd(fieldL.$.cnt[1 + d.u32(b.w + 0.5)], d.u32(rem * 1000));
          touched = true;
        }
      } else {
        // an old condensation trail (start of a round)
        if (dist < b.x) {
          s.x = std.min(s.x, b.y + (1 - b.y) * std.smoothstep(b.x * 0.5, b.x, dist));
          touched = true;
        }
      }
    }
    if (touched) {
      fieldL.$.state[i] = d.vec4f(s);
    }
  });

  // fog creeps back (after 'delay', faster near the frame), smear fades, water film dries; publish the texture the renderer samples
  const regrow = tgpu.computeFn({ workgroupSize: [16, 16], in: io })(({ g }) => {
    'use gpu';
    if (g.x >= FW || g.y >= FH) {
      return;
    }
    const cu = fieldL.$.cu;
    const i = g.y * FW + g.x;
    const st = fieldL.$.stat[i];
    if (st.x < 0) {
      std.textureStore(fieldL.$.fogTex, d.vec2i(g.xy), d.vec4f(0));
      return;
    }
    let s = d.vec4f(fieldL.$.state[i]);
    const dt = cu.a.y;
    if (cu.a.x - s.w > cu.k.y) {
      s.x += st.x * dt * (1 - s.x);
    }
    s.y *= 1 - 0.004 * dt;
    s.z = std.max(0, s.z - st.y * dt);
    fieldL.$.state[i] = d.vec4f(s);
    std.textureStore(fieldL.$.fogTex, d.vec2i(g.xy), d.vec4f(std.clamp(s.xyz, d.vec3f(0), d.vec3f(1)), 0));
  });

  // score grid (12 px cells = 4x4 field cells): 0 clean, 1 dirty (fog or smear), 2 outside the glass. Drops are added on the CPU.
  const score = tgpu.computeFn({ workgroupSize: [8, 8], in: io })(({ g }) => {
    'use gpu';
    if (g.x >= SW || g.y >= SH) {
      return;
    }
    const k = g.y * SW + g.x;
    const c = d.vec2f(g.xy).add(0.5).mul(12);
    if (rrectSd(c) >= -6) {
      fieldL.$.dirty[k] = 2;
      return;
    }
    let fs = d.f32(0);
    let gs = d.f32(0);
    for (let j = d.u32(0); j < 4; j++) {
      for (let i = d.u32(0); i < 4; i++) {
        const s = fieldL.$.state[(g.y * 4 + j) * FW + g.x * 4 + i];
        fs += s.x;
        gs += s.y;
      }
    }
    fieldL.$.dirty[k] = std.select(d.u32(0), d.u32(1), fs / 16 > 0.2 || gs / 16 > 0.14);
  });

  return { init, wipe, regrow, score };
}
