// Brass Player renderer: TypeGPU, one full-screen fragment. The static screen is a pre-rendered texture (one per
// look); every moving part is computed per pixel, every frame, from the sim:
//   - the cylinder: a barrel with beat lines around it; pins read from a texture of the tune (key x step) and
//     projected as studs that stand out towards the rim
//   - the comb: one plate slit into keys; a key ends where the sim says
//   - the buttons: a ring, a cap that sinks into it (travel, wall shadow, cast shadow)
//   - the notes that fly off a plucked key, the pointer on the time ruler, a tap ring for captures
// Two ways to shade the same geometry:
//   mechanism (brass, night): lathe-turned brass (reflection smeared along the axis), brushed steel reeds whose tip
//     blurs and whose reflection shifts with the bend, enamel over brass worn where the wear field says
//   toy: glossy plastic, candy pins in the colour of the bar they play, eight rainbow bars with faces that wake up
//     when it plays and open their mouths when they ring, jelly buttons. Its album cover is painted by Skia
//     (src/player/cover.ts) into a small texture that this shader shows inside the cover's rounded frame
// One environment (bright wall, dark floor, a key light) lights everything, and it turns with the tilt.
import { common, d, std, tgpu, type TgpuRoot } from 'typegpu';
import type { Frame } from './sim';
import { MAXN } from './sim';
import { LAYOUT } from './layout.gen';
import { DTH, MAXT, NSMAX } from './song';
import type { Theme } from './themes';

const NB = LAYOUT.btns.length, NN = MAXN;
const BW = LAYOUT.W, BH = LAYOUT.H, MATY = LAYOUT.band.y0, MATH = LAYOUT.band.h;
const CX0 = LAYOUT.cyl.x0, CX1 = LAYOUT.cyl.x1, CY = LAYOUT.cyl.cy, CR = LAYOUT.cyl.R, HP = LAYOUT.cyl.hp, RP = LAYOUT.cyl.rp, PHI = LAYOUT.cyl.phiTip;
const FL = LAYOUT.cyl.flange, FLR = LAYOUT.cyl.R + LAYOUT.cyl.flangeR;
const BX0 = LAYOUT.comb.x0, BX1 = LAYOUT.comb.x1, CTOP = LAYOUT.comb.top, ROOTL = LAYOUT.comb.rootL, ROOTR = LAYOUT.comb.rootR;
const TX0 = LAYOUT.comb.tx0, TIP0 = LAYOUT.comb.tip0;
const RX0 = LAYOUT.ruler.x0, RX1 = LAYOUT.ruler.x1, RY0 = LAYOUT.ruler.y0;
const U = BW / 390;                                    // frame units per pt
const BEZ = 4.2 * U;                                   // width of the ring around a button
const RK = 24;                                         // corner radius of a toy bar
export const COVER = 416;                              // pixels of the album cover Skia paints
const LN = Math.hypot(0.42, 0.62, 0.66), LX = -0.42 / LN, LY = -0.62 / LN, LZ = 0.66 / LN;
const L2 = Math.hypot(LX, LY), L2X = LX / L2, L2Y = LY / L2;   // the light's direction on the screen

const Params = d.struct({
  res: d.vec2f,                        // the screen in frame units
  org: d.vec2f,                        // where the 1080 x 2338 design starts on it
  time: d.f32,
  rot: d.f32,
  tilt: d.vec4f,                       // xy: tilt, z: x of the ruler pointer, w: number of notes
  tap: d.vec4f,                        // x, y, alpha, 1 = white ring / 0 = dark ring
  geo: d.vec4f,                        // number of keys, key pitch (px), half the gap between keys (px), pin radius scale
  look: d.vec4f,                       // x: 1 = toy, y: 1 = paint wears, z: awake 0..1
  geo2: d.vec4f,                       // steps in the tune, size of a toy face, 1 = Skia has painted the cover
  cov: d.vec4f,                        // the cover: x, y, size, corner radius
  ptr: d.vec4f,                        // colour of the ruler pointer
  teeth: d.arrayOf(d.vec4f, MAXT),     // x: tip lift (px, + up), y: blur amplitude, z: ringing energy
  keyC: d.arrayOf(d.vec4f, MAXT),      // key colours (toy)
  btnA: d.arrayOf(d.vec4f, NB),        // cx, cy, r, depth
  btnB: d.arrayOf(d.vec4f, NB),        // use, edge radius of the cap
  btnC: d.arrayOf(d.vec4f, NB),        // paint
  noteA: d.arrayOf(d.vec4f, NN),       // x, y, angle, scale
  noteB: d.arrayOf(d.vec4f, NN),       // rgb, alpha
});

const layout = tgpu.bindGroupLayout({
  P: { uniform: Params },
  bg: { texture: d.texture2d(d.f32) },
  mat: { texture: d.texture2d(d.f32) },
  pins: { texture: d.texture2d(d.f32) },
  cover: { texture: d.texture2d(d.f32) },
  smp: { sampler: 'filtering' },
});

const hash2 = (v: d.v2f) => {
  'use gpu';
  return std.fract(std.sin(std.dot(v, d.vec2f(127.1, 311.7))) * 43758.5453);
};

const vnoise = (v: d.v2f) => {
  'use gpu';
  const i = std.floor(v);
  const f = std.fract(v);
  const w = f.mul(f).mul(d.vec2f(3, 3).sub(f.mul(2)));
  const a = hash2(i);
  const b = hash2(i.add(d.vec2f(1, 0)));
  const c = hash2(i.add(d.vec2f(0, 1)));
  const e = hash2(i.add(d.vec2f(1, 1)));
  return std.mix(std.mix(a, b, w.x), std.mix(c, e, w.x), w.y);
};

const sdSeg = (p: d.v2f, a: d.v2f, b: d.v2f) => {
  'use gpu';
  const pa = p.sub(a);
  const ba = b.sub(a);
  const h = std.saturate(std.dot(pa, ba) / std.max(std.dot(ba, ba), 0.0001));
  return std.length(pa.sub(ba.mul(h)));
};

/** what a mirror facing direction r would show: a bright wall above, a dark floor below, dim behind the phone */
const envAt = (r: d.v3f) => {
  'use gpu';
  const up = -r.y;
  let c = std.mix(d.vec3f(0.27, 0.23, 0.19), d.vec3f(0.84, 0.82, 0.79), std.smoothstep(-0.32, 0.42, up));
  c = c.mul(1 - 0.16 * std.smoothstep(0.55, 1, up));
  c = c.add(d.vec3f(0.14, 0.12, 0.09).mul(1 - std.smoothstep(-1, -0.45, up)));
  return c.mul(std.mix(1, 0.5, std.saturate(-r.z * 1.4)));
};

/** direction the surface with normal n reflects towards, after the phone is tilted */
const mirror = (n: d.v3f) => {
  'use gpu';
  const P = layout.$.P;
  const r = std.reflect(d.vec3f(0, 0, -1), n);
  return std.normalize(r.add(d.vec3f(P.tilt.x, P.tilt.y, 0)));
};

/** metal with a grain: the reflection of the key light is stretched along `smear` (unit, on the screen; zero = polished) */
const metal = (n: d.v3f, f0: d.v3f, smear: d.v2f, gloss: number, shine: number) => {
  'use gpu';
  const r = mirror(n);
  const dv = r.sub(d.vec3f(LX, LY, LZ));
  const along = std.dot(dv.xy, smear);
  const lobe = std.exp(-(std.dot(dv, dv) - along * along * 0.94) * gloss);
  return f0.mul(envAt(r)).add(d.vec3f(1, 0.95, 0.84).mul(lobe * shine));
};

/** glossy enamel paint / plastic */
const enamel = (n: d.v3f, alb: d.v3f, gloss: number) => {
  'use gpu';
  const r = mirror(n);
  const lam = std.saturate(std.dot(n, d.vec3f(LX, LY, LZ)));
  const fr = 0.05 + 0.95 * std.pow(1 - std.saturate(n.z), 5);
  const dv = r.sub(d.vec3f(LX, LY, LZ));
  const lobe = std.exp(-std.dot(dv, dv) * 46);
  return alb.mul(0.56 + 0.56 * lam).add(envAt(r).mul(fr * 0.55 * gloss)).add(d.vec3f(1, 1, 1).mul(lobe * 0.8 * gloss));
};

/** candy: plastic that lets a little light through, so the side away from the lamp glows in its own colour */
const candy = (n: d.v3f, alb: d.v3f) => {
  'use gpu';
  const back = std.saturate(-(n.x * L2X + n.y * L2Y));
  return enamel(n, alb, 1).add(alb.mul(0.22 * back)).add(d.vec3f(0.1, 0.1, 0.1).mul(back * back));
};

const BRASS = d.vec3f(0.98, 0.77, 0.4);
const STEEL = d.vec3f(0.74, 0.77, 0.8);
const PRIMER = d.vec3f(0.7, 0.68, 0.66);
const VANILLA = d.vec3f(1, 0.975, 0.935);
const WHITE = d.vec3f(0.995, 0.985, 0.975);
const FACE = d.vec3f(0.27, 0.19, 0.27);

/** the pinned cylinder: rgb + coverage */
const cylinder = (p: d.v2f) => {
  'use gpu';
  const P = layout.$.P;
  const nt = P.geo.x;
  const pitch = P.geo.y;
  const rp = RP * P.geo.w;
  const toy = P.look.x;
  let col = d.vec3f(0, 0, 0);
  let cov = d.f32(0);
  const dy = p.y - CY;
  if (p.x >= CX0 - 0.5 && p.x <= CX1 + 0.5 && std.abs(dy) < CR + HP + rp + 2) {
    const v = dy / CR;
    const vc = std.clamp(v, -1, 1);
    const nz = std.sqrt(1 - vc * vc);
    const th = P.rot + std.asin(vc) + PHI;                    // which part of the tune this strip of the barrel is
    const sf = th / DTH;
    const beat = std.abs(std.fract(sf / 8 + 0.5) - 0.5) * 8 * DTH * CR;      // px along the surface to the nearest beat line
    const bar = std.abs(std.fract(sf / 32 + 0.5) - 0.5) * 32 * DTH * CR;
    let body = d.vec3f(0, 0, 0);
    if (toy > 0.5) {
      body = std.mix(d.vec3f(0.9, 0.8, 0.9), VANILLA, std.smoothstep(-0.75, 0.5, -vc + P.tilt.y * 2));      // lit from above, lilac underneath
      body = body.add(d.vec3f(1, 1, 1).mul(0.5 * std.exp(-std.pow((vc + 0.42 - P.tilt.y * 2) / 0.13, 2))));
      body = std.mix(body, d.vec3f(0.78, 0.7, 0.9), 0.45 * std.saturate(2 - beat) + 0.7 * std.saturate(3 - bar));
      body = body.mul(0.9 + 0.1 * std.smoothstep(0, 0.4, nz));
    } else {
      const stri = vnoise(d.vec2f(p.x * 0.9, 3.7)) + 0.6 * vnoise(d.vec2f(p.x * 0.21, 9.1)) - 0.8;      // lathe marks
      body = metal(std.normalize(d.vec3f(stri * 0.035, vc, nz)), BRASS.mul(1 + 0.06 * stri), d.vec2f(1, 0), 24, 1.0);
      body = body.mul(1 - 0.16 * std.saturate(1.5 - beat) - 0.26 * std.saturate(2.3 - bar));
      body = body.mul(0.965 + 0.07 * vnoise(d.vec2f(p.x * 0.012, sf * 0.4)));
      body = body.mul(0.55 + 0.45 * std.smoothstep(0, 0.2, nz));               // the rim turns away from the room
    }
    // pins of this key's track near this angle
    const ti = std.clamp(std.floor((p.x - TX0) / pitch), 0, nt - 1);
    const xc = TX0 + (ti + 0.5) * pitch;
    const j0 = std.round(sf);
    let dPin = d.f32(1000);
    let dSh = d.f32(1000);
    let cpy = d.f32(0);
    let kf = d.f32(-3);
    for (let k = 0; k < 7; k++) {
      const j = j0 + kf;
      kf = kf + 1;
      const jm = j - std.floor(j / P.geo2.x) * P.geo2.x;
      const pin = std.textureSampleLevel(layout.$.pins, layout.$.smp, d.vec2f((ti + 0.5) / MAXT, (jm + 0.5) / NSMAX), 0).x;
      if (pin > 0.5) {
        const pp = j * DTH - P.rot - PHI;                     // where on the barrel the pin is (0 = facing us, + below)
        const sp = std.sin(pp);
        const yb = CY + CR * sp;
        const yt = CY + (CR + HP) * sp;
        const front = std.cos(pp) > 0;
        if (front || std.abs(v) > 1) {
          const cq = std.clamp(p.y, std.min(yb, yt), std.max(yb, yt));
          const dd = std.length(p.sub(d.vec2f(xc, cq)));
          if (dd < dPin) {
            dPin = d.f32(dd);
            cpy = d.f32(cq);
          }
        }
        if (front) {
          const ys = CY + CR * std.sin(pp + (HP * 1.5) / CR);
          dSh = std.min(dSh, sdSeg(p, d.vec2f(xc + 1, yb + 1), d.vec2f(xc + HP * 1.1, ys + 1)));
        }
      }
    }
    body = body.mul(1 - std.mix(0.5, 0.24, toy) * (1 - std.smoothstep(rp * 0.4, rp * 1.7, dSh)));
    const covBody = std.saturate(CR - std.abs(dy) + 0.5);
    const n2 = p.sub(d.vec2f(xc, cpy)).mul(1 / rp);
    const pinN = d.vec3f(n2.x, n2.y, std.sqrt(std.max(1 - std.dot(n2, n2), 0)));
    let pinC = d.vec3f(0, 0, 0);
    if (toy > 0.5) {
      pinC = candy(pinN, P.keyC[d.i32(ti)].xyz);
    } else {
      pinC = metal(pinN, d.vec3f(1, 0.84, 0.5), d.vec2f(0, 0), 26, 1.1).mul(0.82 + 0.18 * pinN.z);
    }
    const covPin = std.saturate(rp - dPin + 0.5);
    col = std.mix(body, pinC, covPin);
    cov = std.max(covBody, covPin);
  }
  // the flanges at both ends
  const fx = std.max(CX0 - p.x, p.x - CX1);
  if (fx > 0 && fx < FL + 0.5 && std.abs(dy) < FLR + 0.5) {
    const vf = std.clamp(dy / FLR, -1, 1);
    const bev = std.smoothstep(FL - 3, FL, fx) - (1 - std.smoothstep(0, 3, fx));
    const side = std.sign(p.x - (CX0 + CX1) * 0.5);
    const nf = std.normalize(d.vec3f(bev * 0.55 * side, vf, std.sqrt(1 - vf * vf)));
    if (toy > 0.5) {
      col = std.mix(d.vec3f(0.93, 0.45, 0.56), d.vec3f(1, 0.66, 0.72), std.smoothstep(-0.75, 0.5, -vf)).add(d.vec3f(1, 1, 1).mul(0.45 * std.exp(-std.pow((vf + 0.42) / 0.13, 2))));
    } else {
      col = metal(nf, BRASS.mul(0.9), d.vec2f(1, 0), 24, 0.9).mul(0.6 + 0.4 * std.smoothstep(0, 0.25, nf.z));
    }
    cov = std.saturate(FLR - std.abs(dy) + 0.5) * std.saturate(FL - fx + 0.5);
  }
  return d.vec4f(col, cov);
};

/** the comb at p. x: px inside the plate and its gaps (+ inside), y: px inside this key's end, z: key index, w: blur of the tip */
const combAt = (p: d.v2f) => {
  'use gpu';
  const P = layout.$.P;
  const nt = P.geo.x;
  const pitch = P.geo.y;
  const hs = P.geo.z;
  const tf = (p.x - TX0) / pitch;
  const ti = std.clamp(std.floor(tf), 0, nt - 1);
  const T = P.teeth[d.i32(ti)];
  let lo = d.f32(1);
  let hi = nt - 1;
  let x0 = d.f32(BX0);
  let x1 = d.f32(BX1);
  if (P.look.x > 0.5) {                                    // toy bars are cut free at both ends of the comb too
    lo = d.f32(0);
    hi = d.f32(nt);
    x0 = d.f32(TX0 - 2);
    x1 = TX0 + nt * pitch + 2;
  }
  const si = std.clamp(std.round(tf), lo, hi);
  const root = ROOTL + ((ROOTR - ROOTL) * si) / nt;
  const dslit = std.length(d.vec2f(p.x - (TX0 + si * pitch), std.min(p.y - root, 0))) - hs;
  let box = std.min(std.min(p.x - x0, x1 - p.x), p.y - CTOP);
  if (P.look.x > 0.5) {
    const cq = d.vec2f(std.max(x0 + 18 - p.x, p.x - (x1 - 18)), CTOP + 18 - p.y);
    if (cq.x > 0 && cq.y > 0) {
      box = 18 - std.length(cq);
    }
  }
  const tip = TIP0 - T.x;
  let dtip = tip - p.y;
  if (P.look.x > 0.5) {                                    // ... and end round
    const rk = std.min(RK, (pitch * 0.5 - hs) * 0.5);
    const qx = std.abs(p.x - (TX0 + (ti + 0.5) * pitch)) - (pitch * 0.5 - hs - rk);
    const qy = p.y - (tip - rk);
    if (qx > 0 && qy > 0) {
      dtip = rk - std.length(d.vec2f(qx, qy));
    }
  }
  return d.vec4f(std.min(box, dslit), dtip, ti, T.y);
};

const combCov = (c: d.v4f) => {
  'use gpu';
  const bm = std.max(c.w, 0.7);
  const tip = 0.5 + std.asin(std.clamp(c.y / bm, -1, 1)) / 3.14159265;       // share of the swing that covers this pixel
  return std.min(std.saturate(c.x + 0.5), tip);
};

const screwAt = (p: d.v2f, c: d.v2f, ang: number, col: d.v3f) => {
  'use gpu';
  const q = p.sub(c);
  const rr = std.length(q);
  const R = 4.2 * U;
  let o = col.mul(1 - 0.3 * (1 - std.smoothstep(-2, 5, std.length(q.sub(d.vec2f(2, 4))) - R)));
  const sl = std.abs(q.x * std.sin(ang) - q.y * std.cos(ang));
  let s = STEEL.mul(0.7 + 0.5 * std.clamp(-(q.x * 0.45 + q.y * 0.6) / R, -1, 1));
  s = s.mul(1 - 0.62 * std.saturate(2.2 - sl));
  o = std.mix(o, s, std.saturate(R - rr + 0.5));
  return o;
};

/** brushed steel of the comb */
const steelComb = (p: d.v2f, c: d.v4f) => {
  'use gpu';
  const P = layout.$.P;
  const nt = P.geo.x;
  const pitch = P.geo.y;
  const T = P.teeth[d.i32(c.z)];
  const root = ROOTL + ((ROOTR - ROOTL) * (c.z + 0.5)) / nt;
  const q = std.saturate((p.y - root) / (TIP0 - root));
  const lean = std.mix(0.56, -0.07, std.saturate((p.y - CTOP) / (TIP0 - CTOP)));      // the plate curves towards the cylinder
  const bend = (T.x * 2 * q * 1.5) / (TIP0 - root);
  const be = lean - bend;
  const grain = vnoise(d.vec2f(p.x * 1.3, 1.7)) + 0.5 * vnoise(d.vec2f(p.x * 0.33, 5.3)) - 0.75;
  const n = std.normalize(d.vec3f(grain * 0.05, -std.sin(be), std.cos(be)));
  let s = metal(n, STEEL.mul(1 + 0.07 * grain), d.vec2f(1, 0), 16, 0.3);
  const fx = std.fract((p.x - TX0) / pitch);
  s = s.mul(1 + 0.16 * (0.5 - fx) * std.smoothstep(0, 0.25, q));                       // a reed is a little round across
  s = std.mix(s, d.vec3f(0.99, 0.98, 0.95), std.saturate(T.z) * 0.6 * std.pow(q, 0.6));   // a ringing reed sweeps the light: on average it is brighter
  s = s.mul(1 - 0.3 * std.saturate(1 - c.x / 1.6));                                    // the cut edges
  s = std.mix(s, d.vec3f(0.95, 0.92, 0.85), 0.7 * std.saturate(1 - c.y / 3.2));         // the ground tip
  s = s.add(d.vec3f(0.16, 0.16, 0.15).mul(std.saturate(1 - (p.y - CTOP) / 3)));         // the bevel along the top
  const eng = std.textureSampleLevel(layout.$.bg, layout.$.smp, d.vec2f(p.x / BW, p.y / BH), 0).w;
  const engL = std.textureSampleLevel(layout.$.bg, layout.$.smp, d.vec2f((p.x - 1.5) / BW, (p.y - 1.5) / BH), 0).w;
  s = s.mul(1 - 0.55 * eng).add(d.vec3f(0.2, 0.2, 0.2).mul(std.saturate(engL - eng)));
  s = screwAt(p, d.vec2f(BX0 + 12 * U, CTOP + 9 * U), 0.4, s);
  s = screwAt(p, d.vec2f(BX1 - 12 * U, CTOP + 9 * U), 2.1, s);
  return s;
};

/** the toy comb: a white bar, rainbow bars under it, a face on each bar */
const toyComb = (p: d.v2f, c: d.v4f) => {
  'use gpu';
  const P = layout.$.P;
  const nt = P.geo.x;
  const pitch = P.geo.y;
  const hw = pitch * 0.5 - P.geo.z;
  const T = P.teeth[d.i32(c.z)];
  const cx = TX0 + (c.z + 0.5) * pitch;
  const rootx = ROOTL + (ROOTR - ROOTL) * std.saturate((p.x - TX0) / (nt * pitch));   // the lower edge of the white bar
  const inKey = std.smoothstep(rootx - 1.5, rootx + 1.5, p.y);
  const tip = TIP0 - T.x;
  const ux = (p.x - cx) / hw;
  const rim = std.saturate(1 - std.min(c.x, c.y) / 11);
  const nk = std.normalize(d.vec3f(ux * (0.3 + 0.75 * rim * rim), -0.1 + 0.9 * rim * rim * std.saturate(1 - c.y / 11), 1));
  let kc = candy(nk, P.keyC[d.i32(c.z)].xyz);
  kc = kc.mul(1 - 0.26 * (1 - std.smoothstep(0, 22, p.y - rootx)));                    // the white bar's shadow on it
  kc = std.mix(kc, d.vec3f(1, 1, 1), 0.3 * std.exp(-std.pow((ux + 0.56) / 0.13, 2)) * std.smoothstep(0, 26, p.y - rootx) * std.smoothstep(0, 30, c.y));   // a streak of light down the left
  kc = std.mix(kc, d.vec3f(1, 1, 1), std.saturate(T.z) * 0.24);                        // it lights up while it rings
  const hy = std.saturate((p.y - CTOP) / std.max(rootx - CTOP, 1));
  const hrim = std.saturate(1 - std.min(std.min(p.y - CTOP, rootx - p.y), std.min(p.x - (TX0 - 2), TX0 + nt * pitch + 2 - p.x)) / 12);
  const hd = enamel(std.normalize(d.vec3f(0, (hy - 0.5) * 0.25 + (hy - 0.5) * 1.6 * hrim * hrim, 1)), WHITE, 0.8);
  let s = std.mix(hd, kc, inKey);
  // the face: asleep until it plays (the bars wake up from left to right), mouth open while the bar rings
  const f = p.sub(d.vec2f(cx, tip - 44 * P.geo2.y)).mul(1 / P.geo2.y);
  const aw = std.smoothstep(0, 1, std.saturate(P.look.z * 2.2 - (c.z / std.max(nt - 1, 1)) * 1.2));
  const sing = std.smoothstep(0.1, 0.4, T.z) * aw;
  const e = d.vec2f(std.abs(f.x) - 17, f.y + 5);
  const de = std.length(e);
  const open = std.saturate(5.8 - de + 0.5);
  const shut = std.saturate(1.5 - std.abs(de - 5.4) + 0.5) * std.saturate(e.y + 0.5);
  const eye = std.mix(shut, open, aw);
  const glint = std.saturate(1.9 - std.length(e.add(d.vec2f(1.7, 2))) + 0.5) * aw;
  const m = d.vec2f(f.x, f.y - 13);
  const flat = std.saturate(1.4 - std.abs(m.y) + 0.5) * std.saturate(4.5 - std.abs(m.x) + 0.5);
  const smile = std.saturate(1.5 - std.abs(std.length(m.add(d.vec2f(0, 4))) - 7) + 0.5) * std.saturate(m.y - 0.5);
  const ry = 2.6 + 6.5 * std.saturate(T.z);
  const oo = std.saturate((1 - std.length(d.vec2f(m.x / 6, (m.y - 1) / ry))) * 5 + 0.5);
  const mouth = std.mix(std.mix(flat, smile, aw), oo, sing);
  const blush = (1 - std.smoothstep(5, 11, std.length(d.vec2f(std.abs(f.x) - 31, f.y - 8)))) * 0.42 * aw;
  s = std.mix(s, d.vec3f(1, 0.5, 0.6), blush * inKey);
  s = std.mix(s, FACE, std.saturate(eye + mouth) * inKey);
  s = std.mix(s, d.vec3f(1, 1, 1), glint * inKey);
  return s;
};

/** the seven buttons over what is already there */
const buttons = (p: d.v2f, base: d.v3f) => {
  'use gpu';
  const P = layout.$.P;
  const toy = P.look.x;
  let col = d.vec3f(base);
  for (let i = 0; i < NB; i++) {
    const A = P.btnA[i];
    const B = P.btnB[i];
    const R = A.z;
    const z = A.w;
    const q = p.sub(A.xy);
    const rr = std.length(q);
    const RO = R + BEZ;
    if (rr < RO + 70) {
      const rh = q.mul(1 / std.max(rr, 0.001));
      const up = std.saturate(1 - z * 1.25);                                             // how far the cap stands out of the ring
      const s1 = 1 - std.smoothstep(-5, 8, std.length(q.sub(d.vec2f(3, 6))) - RO);
      const s2 = (1 - std.smoothstep(-18, 26, std.length(q.sub(d.vec2f(9 * up, 19 * up))) - R)) * up;
      const dark = std.mix(0.3, 0.17, toy);
      col = col.mul(1 - dark * s1).mul(1 - dark * s2);
      if (rr < RO + 1) {
        const tb = (rr - (R + BEZ * 0.5)) / (BEZ * 0.5);
        const nb = std.normalize(d.vec3f(rh.x * tb * 0.9, rh.y * tb * 0.9, std.sqrt(std.max(1 - tb * tb * 0.8, 0.04))));
        let ring = d.vec3f(0, 0, 0);
        let well = d.vec3f(0.1, 0.08, 0.06);
        if (toy > 0.5) {
          ring = enamel(nb, WHITE, 0.8).mul(1 - 0.16 * s2);
          well = P.btnC[i].xyz.mul(0.5);
        } else {
          ring = metal(nb, BRASS, rh, 18, 0.9).mul(1 - 0.34 * s2);
        }
        col = std.mix(col, ring, std.saturate(RO - rr + 0.5) * std.saturate(rr - R + 1));
        col = std.mix(col, well, std.saturate(R - rr + 0.5));                              // the well the cap moves in
        const sc = 1 - 0.05 * z;
        const Rc = R * sc - 1;
        if (rr < Rc + 1) {
          const rc = rr / sc;
          const mp = A.xy.add(q.mul(1 / sc));
          const M = std.textureSampleLevel(layout.$.mat, layout.$.smp, d.vec2f(mp.x / BW, (mp.y - MATY) / MATH), 0);
          const use = B.x;
          const wear = std.mix(-1, use * M.x * 2 + 1.2 * (M.z - 0.5) * (0.35 + use) + 0.42 * (M.w - 0.5) - 0.3, P.look.y);
          const bare = std.saturate((wear - 0.5) * 26);
          const prim = std.saturate((wear - 0.43) * 26) - bare;
          const thin = std.saturate((wear - 0.2) * 3) * (1 - bare);
          const Rp = B.y;
          const qd = std.clamp(R - rc, 0, Rp);
          const sl = (Rp - qd) / Rp + (rc / R) * std.mix(0.1, 0.34, toy);                 // a toy cap is rounder
          const n = std.normalize(d.vec3f(rh.x * sl, rh.y * sl, std.sqrt(qd * (2 * Rp - qd)) / Rp + 0.02));
          let paint = d.vec3f(0, 0, 0);
          if (toy > 0.5) {
            paint = candy(n, P.btnC[i].xyz);
          } else {
            paint = enamel(n, P.btnC[i].xyz, 1 - 0.7 * thin);
          }
          paint = std.mix(paint, PRIMER.mul(0.92), 0.2 * thin);
          paint = std.mix(paint, d.vec3f(0.96, 0.96, 0.94), M.y * std.saturate(1 - (wear - 0.02) * 2.6));   // the print goes first
          const polish = std.saturate((wear - 0.55) * 1.8);
          const turn = 0.03 * (vnoise(d.vec2f(rc * 0.9, 2.3)) - 0.5);                                         // turning marks
          const nm = std.normalize(d.vec3f(n.x + rh.x * turn, n.y + rh.y * turn, n.z));
          const brass = metal(nm, BRASS.mul(0.86 + 0.14 * polish), rh, std.mix(9, 16, polish), 0.85);
          const lam = std.saturate(std.dot(n, d.vec3f(LX, LY, LZ)));
          let cc = paint.mul(1 - bare - prim).add(PRIMER.mul((0.7 + 0.4 * lam) * prim)).add(brass.mul(bare));
          const len = z * 17;
          const wall = std.saturate((std.length(q.add(d.vec2f(L2X, L2Y).mul(len))) - Rc) / (len * 0.7 + 1.5));   // the ring's shadow on a sunk cap
          cc = cc.mul(1 - std.mix(0.55, 0.3, toy) * wall * std.saturate(z * 4)).mul(1 - 0.08 * z);
          col = std.mix(col, cc, std.saturate(Rc - rr + 0.5));
        }
      }
    }
  }
  return col;
};

/** an eighth note, in units where the head is about 25 wide; the stem goes up */
const noteD = (q: d.v2f) => {
  'use gpu';
  const h = d.vec2f(0.94 * q.x + 0.342 * q.y, -0.342 * q.x + 0.94 * q.y);
  const dh = (std.length(d.vec2f(h.x / 12.5, h.y / 8.6)) - 1) * 8.6;
  const ds = sdSeg(q, d.vec2f(11, -2), d.vec2f(11, -46)) - 2.3;
  const df = std.min(sdSeg(q, d.vec2f(11, -46), d.vec2f(24, -34)), sdSeg(q, d.vec2f(24, -34), d.vec2f(22, -22))) - 2.3;
  return std.min(dh, std.min(ds, df));
};

const notes = (p: d.v2f, base: d.v3f) => {
  'use gpu';
  const P = layout.$.P;
  let col = d.vec3f(base);
  const n = d.i32(P.tilt.w);
  for (let i = 0; i < NN; i++) {
    if (i >= n) {
      break;
    }
    const A = P.noteA[i];
    const B = P.noteB[i];
    const k = A.w * 0.44 * U;                                   // px per note unit
    const v0 = p.sub(A.xy);
    if (std.length(v0) < 62 * k) {
      const ca = std.cos(A.z);
      const sa = std.sin(A.z);
      const q = d.vec2f(ca * v0.x + sa * v0.y, -sa * v0.x + ca * v0.y).mul(1 / k);
      const sh = noteD(q.sub(d.vec2f(3, 7)));
      col = col.mul(1 - 0.2 * (1 - std.smoothstep(-3, 6, sh)) * B.w);
      const f = noteD(q);
      if (f < 1) {
        const Rn = d.f32(3.4);
        const e = d.f32(0.6);
        const fx = noteD(q.add(d.vec2f(e, 0)));
        const fy = noteD(q.add(d.vec2f(0, e)));
        const t0 = 1 - std.saturate(-f / Rn);
        const h0 = Rn * std.sqrt(std.max(1 - t0 * t0, 0));
        const tx = 1 - std.saturate(-fx / Rn);
        const ty = 1 - std.saturate(-fy / Rn);
        const gx = (Rn * std.sqrt(std.max(1 - tx * tx, 0)) - h0) / e;
        const gy = (Rn * std.sqrt(std.max(1 - ty * ty, 0)) - h0) / e;
        const nl = std.normalize(d.vec3f(-gx, -gy, 1));
        const nw = std.normalize(d.vec3f(ca * nl.x - sa * nl.y, sa * nl.x + ca * nl.y, nl.z));
        col = std.mix(col, enamel(nw, B.xyz, 1), std.saturate(0.5 - f * k) * B.w);
      }
    }
  }
  return col;
};

export const frag = tgpu.fragmentFn({ in: { uv: d.vec2f }, out: d.vec4f })(({ uv }) => {
  'use gpu';
  const P = layout.$.P;
  const toy = P.look.x;
  const p = uv.mul(P.res).sub(P.org);
  let col = std.textureSampleLevel(layout.$.bg, layout.$.smp, d.vec2f(p.x / BW, p.y / BH), 0).xyz;
  const cq = p.sub(P.cov.xy);
  if (P.geo2.z > 0.5 && cq.x > -1 && cq.y > -1 && cq.x < P.cov.z + 1 && cq.y < P.cov.z + 1) {      // the cover Skia painted
    const hh = P.cov.z * 0.5;
    const dq = std.abs(cq.sub(d.vec2f(hh, hh))).sub(d.vec2f(hh - P.cov.w, hh - P.cov.w));
    const dd = std.length(std.max(dq, d.vec2f(0, 0))) + std.min(std.max(dq.x, dq.y), 0) - P.cov.w;
    const art = std.textureSampleLevel(layout.$.cover, layout.$.smp, cq.mul(1 / P.cov.z), 0).xyz;
    col = std.mix(col, art, std.saturate(0.5 - dd));
  }
  if (p.y > CTOP - 4 && p.y < CY + FLR + 30) {
    const cy = cylinder(p);
    col = std.mix(col, cy.xyz, cy.w);
    if (p.x > BX0 - 30 && p.x < BX1 + 30 && p.y < TIP0 + 60) {
      const cs = combAt(p.sub(d.vec2f(5, 11)));                 // the comb's shadow on the plate and on the barrel
      col = col.mul(1 - std.mix(0.32, 0.2, toy) * std.smoothstep(-8, 8, std.min(cs.x, cs.y)));
      const cb = combAt(p);
      const inPlate = std.saturate(std.min(std.min(p.x - BX0, BX1 - p.x), std.min(p.y - CTOP, cb.y)) + 0.5);
      col = col.mul(1 - std.mix(0.5, 0, toy) * inPlate * std.saturate(0.5 - cb.x));   // it is dark inside a slit
      const cv = combCov(cb);
      if (cv > 0.001) {
        if (toy > 0.5) {
          col = std.mix(col, toyComb(p, cb), cv);
        } else {
          col = std.mix(col, steelComb(p, cb), cv);
        }
      }
    }
  }
  if (p.y > RY0 - 60 && p.y < RY0 + 8) {                         // the pointer on the time ruler
    const dx = std.abs(p.x - P.tilt.z);
    const yy = RY0 - 1.5 - p.y;
    const dt = std.max(std.max(dx * 0.872 - yy * 0.489, yy - 30), -yy);
    const dts = std.max(std.max(std.abs(p.x - 3 - P.tilt.z) * 0.872 - (yy + 5) * 0.489, yy + 5 - 30), -(yy + 5));
    col = col.mul(1 - 0.28 * (1 - std.smoothstep(-2, 5, dts)));
    const nt = std.normalize(d.vec3f(std.clamp((p.x - P.tilt.z) / 14, -0.5, 0.5), -0.25, 1));
    col = std.mix(col, enamel(nt, P.ptr.xyz, 1), std.saturate(0.5 - dt));
  }
  if (p.y > MATY - 30) {
    col = buttons(p, col);
  }
  if (p.y < TIP0) {
    col = notes(p, col);
  }
  const dc = std.length(p.sub(P.tap.xy));
  const ring = std.saturate(1.8 - std.abs(dc - 66) / 2.6) * 0.75 + std.saturate(1 - dc / 66) * 0.1;
  col = std.mix(col, std.mix(d.vec3f(0.42, 0.33, 0.46), d.vec3f(1, 1, 1), P.tap.w), ring * P.tap.z);
  return d.vec4f(std.saturate(col), 1);
});

// float offsets in Params (WGSL uniform layout: vec2f align 8, f32 4, vec4f/arrays of vec4f align 16 -> pad of 2 floats before tilt)
const O_TILT = 8, O_TAP = 12, O_GEO = 16, O_LOOK = 20, O_GEO2 = 24, O_COV = 28, O_PTR = 32, O_TEETH = 36;
const O_KEYC = O_TEETH + 4 * MAXT, O_BTNA = O_KEYC + 4 * MAXT, O_BTNB = O_BTNA + 4 * NB, O_BTNC = O_BTNB + 4 * NB, O_NOTEA = O_BTNC + 4 * NB, O_NOTEB = O_NOTEA + 4 * NN, O_END = O_NOTEB + 4 * NN;

export class BrassRenderer {
  private buf; private pipeline; private theme: Theme; private f32 = new Float32Array(O_END); private pitch: number;
  private coverTex: GPUTexture; private device: GPUDevice; private ub: GPUBuffer;
  constructor(root: TgpuRoot, format: GPUTextureFormat, theme: Theme, bg: Uint8Array, mat: Uint8Array, res: [number, number], org: [number, number]) {
    if (d.sizeOf(Params) !== this.f32.byteLength) throw new Error(`Params is ${d.sizeOf(Params)} bytes, expected ${this.f32.byteLength}`);
    this.theme = theme;
    const tex = (w: number, h: number, fmt: 'rgba8unorm' | 'r8unorm', data: Uint8Array, bpp: number) => {
      const t = root.createTexture({ size: [w, h], format: fmt }).$usage('sampled');
      root.device.queue.writeTexture({ texture: root.unwrap(t) }, data as Uint8Array<ArrayBuffer>, { bytesPerRow: w * bpp }, [w, h]);
      return t;
    };
    const pinW = 256;                                   // padded rows
    const pins = new Uint8Array(pinW * NSMAX);
    for (const [s, t] of theme.tune.pins) pins[s * pinW + t] = 255;
    const pt = root.createTexture({ size: [MAXT, NSMAX], format: 'r8unorm' }).$usage('sampled');
    root.device.queue.writeTexture({ texture: root.unwrap(pt) }, pins as Uint8Array<ArrayBuffer>, { bytesPerRow: pinW }, [MAXT, NSMAX]);
    const ct = root.createTexture({ size: [COVER, COVER], format: 'rgba8unorm' }).$usage('sampled');
    this.coverTex = root.unwrap(ct); this.device = root.device;
    this.buf = root.createBuffer(Params).$usage('uniform');
    this.ub = root.unwrap(this.buf);
    const smp = root.createSampler({ magFilter: 'linear', minFilter: 'linear' });
    const group = root.createBindGroup(layout, {
      P: this.buf, bg: tex(BW, BH, 'rgba8unorm', bg, 4).createView(), mat: tex(BW, MATH, 'rgba8unorm', mat, 4).createView(), pins: pt.createView(), cover: ct.createView(), smp,
    });
    this.pipeline = root.createRenderPipeline({ vertex: common.fullScreenTriangle, fragment: frag, targets: { format } }).with(group);
    // what never changes for a theme is written once; draw() fills the rest in place
    const f = this.f32, nt = theme.tune.teeth.length, pitch = (this.pitch = (BX1 - BX0 - 2 * (TX0 - BX0)) / nt);
    f.set([res[0], res[1], org[0], org[1]], 0);
    f.set([nt, pitch, theme.slit / 2, theme.pinScale], O_GEO);
    f[O_TAP + 3] = theme.ringWhite ? 1 : 0;
    f[O_LOOK] = theme.toy ? 1 : 0; f[O_LOOK + 1] = theme.wear ? 1 : 0;
    f[O_GEO2] = theme.tune.ns; f[O_GEO2 + 1] = Math.min(1.5, (pitch / 2 - theme.slit / 2) / 32.7);
    f.set([LAYOUT.plaque.x0, LAYOUT.plaque.y0, LAYOUT.plaque.x1 - LAYOUT.plaque.x0, 26 * U], O_COV);
    f.set([theme.pointer[0], theme.pointer[1], theme.pointer[2], 1], O_PTR);
    for (let i = 0; i < MAXT; i++) { const c = theme.keys[i] ?? [1, 1, 1]; f.set([c[0], c[1], c[2], 1], O_KEYC + 4 * i); }
    theme.btn.forEach((c, i) => f.set([c[0], c[1], c[2], 1], O_BTNC + 4 * i));
  }
  /** the album cover as Skia painted it: COVER x COVER RGBA */
  setCover(px: Uint8Array) {
    this.device.queue.writeTexture({ texture: this.coverTex }, px as Uint8Array<ArrayBuffer>, { bytesPerRow: COVER * 4 }, [COVER, COVER]);
    this.f32[O_GEO2 + 2] = 1;
  }
  draw(fr: Frame, t: number, view: GPUTextureView) {
    const th = this.theme, f = this.f32, ns = fr.notes.length;
    f[4] = t; f[5] = fr.rot;
    f[O_TILT] = fr.tilt[0]; f[O_TILT + 1] = fr.tilt[1]; f[O_TILT + 2] = RX0 + (RX1 - RX0) * fr.progress; f[O_TILT + 3] = ns;
    f[O_TAP] = fr.tap[0]; f[O_TAP + 1] = fr.tap[1]; f[O_TAP + 2] = fr.tap[2];
    f[O_LOOK + 2] = fr.awake;
    for (let i = 0, n = Math.min(MAXT, fr.teeth.length); i < n; i++) { const q = fr.teeth[i], o = O_TEETH + 4 * i; f[o] = q[0]; f[o + 1] = q[1]; f[o + 2] = q[2]; }
    for (let i = 0; i < fr.btns.length; i++) {
      const b = fr.btns[i], a = O_BTNA + 4 * i, o = O_BTNB + 4 * i;
      f[a] = b[0]; f[a + 1] = b[1]; f[a + 2] = b[2]; f[a + 3] = b[3];
      f[o] = b[4]; f[o + 1] = (b[2] > 100 ? 11 : 8) * U * (th.toy ? 1.7 : 1);
    }
    for (let i = 0; i < NN; i++) {
      const a = O_NOTEA + 4 * i, o = O_NOTEB + 4 * i, n = fr.notes[i];
      if (n) {
        const c = th.note(n[5], n[4]);
        f[a] = n[0]; f[a + 1] = n[1]; f[a + 2] = n[2]; f[a + 3] = n[3]; f[o] = c[0]; f[o + 1] = c[1]; f[o + 2] = c[2]; f[o + 3] = n[6];
      } else { f[a] = f[a + 1] = f[a + 2] = 0; f[a + 3] = 1; f[o] = f[o + 1] = f[o + 2] = f[o + 3] = 0; }
    }
    this.device.queue.writeBuffer(this.ub, 0, f);
    this.pipeline.withColorAttachment({ view, loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 1] }).draw(3);
  }
}
