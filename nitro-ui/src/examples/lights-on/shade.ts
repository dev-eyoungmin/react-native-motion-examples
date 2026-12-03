// GPU helpers shared by the passes (TypeGPU, compiled to WGSL by unplugin-typegpu): the camera, the tree's body for
// shadows, the window, the surfaces of the room (striped plaster over white panelling, oak boards, the tree's skirt),
// the night outside, a film curve. Units as in scene.ts.
import { d, std } from 'typegpu';
import { BAR, BAR_X, BAR_Y0, BAR_Y1, CAM, CEIL, cE, F, MOON, sE, TH, TR, WIN, XC, YC, ZW } from './scene';

export const WX0 = WIN[0], WX1 = WIN[1], WY0 = WIN[2], WY1 = WIN[3];
export const CAMX = CAM[0], CAMY = CAM[1], CAMZ = CAM[2];
export const MX = MOON[0], MY = MOON[1], MZ = MOON[2];
const WR = 33.6;                                     // the chair rail over the wainscoting
const TAU = 6.2831853;

export const S01 = (u: number) => {
  'use gpu';
  return std.smoothstep(0, 1, u);
};

/** the camera ray through a screen point (design pt), not normalised */
export const rayDir = (X: number, Y: number) => {
  'use gpu';
  const fx = (X - XC) / F;
  const fy = -(Y - YC) / F;
  return d.vec3f(fx, -sE + fy * cE, -cE - fy * sE);
};

/** a world point on the design screen: x, y (pt) and its depth along the view */
export const projP = (p: d.v3f) => {
  'use gpu';
  const dx = p.x - CAMX;
  const dy = p.y - CAMY;
  const dz = p.z - CAMZ;
  const depth = -dy * sE - dz * cE;
  return d.vec3f(XC + (F * dx) / depth, YC - (F * (dy * cE - dz * sE)) / depth, depth);
};

/** depth buffer value: nearer is smaller */
export const zbuf = (depth: number) => {
  'use gpu';
  return std.clamp((depth - 150) / 400, 0.001, 0.999);
};

export const radAt = (h: number) => {
  'use gpu';
  return TR * std.pow(std.max(1 - h, 0), 1.05) + 0.6;
};

export const inTree = (p: d.v3f) => {
  'use gpu';
  const h = p.y / TH;
  let v = d.f32(0);
  if (h > 0 && h < 1) {
    if (std.length(d.vec2f(p.x, p.z)) < radAt(h) * 0.85) {
      v = 1;
    }
  }
  return v;
};

/** how much light gets from p to q through the tree (twelve steps) */
export const through12 = (p: d.v3f, q: d.v3f, kappa: number) => {
  'use gpu';
  const L = std.length(q.sub(p));
  let tau = d.f32(0);
  for (let k = 0; k < 12; k++) {
    const s = (d.f32(k) + 0.5) / 12;
    tau = tau + inTree(std.mix(p, q, s)) * (L / 12) * kappa;
  }
  return std.exp(-tau);
};

export const through6 = (p: d.v3f, q: d.v3f, kappa: number) => {
  'use gpu';
  const L = std.length(q.sub(p));
  let tau = d.f32(0);
  for (let k = 0; k < 6; k++) {
    const s = (d.f32(k) + 0.5) / 6;
    tau = tau + inTree(std.mix(p, q, s)) * (L / 6) * kappa;
  }
  return std.exp(-tau);
};

export const rectM = (x: number, y: number, x0: number, x1: number, y0: number, y1: number, fw: number) => {
  'use gpu';
  return S01((x - x0) / fw + 0.5) * S01((x1 - x) / fw + 0.5) * S01((y - y0) / fw + 0.5) * S01((y1 - y) / fw + 0.5);
};

/** 1 on the window's glass, 0 on its bars and the wall */
export const glassAt = (x: number, y: number, fw: number) => {
  'use gpu';
  let m = rectM(x, y, WX0, WX1, WY0, WY1, fw);
  m = m * S01((std.abs(x - BAR_X) - BAR) / fw + 0.5);
  m = m * S01((std.abs(y - BAR_Y0) - BAR) / fw + 0.5) * S01((std.abs(y - BAR_Y1) - BAR) / fw + 0.5);
  return m;
};

// ---- noise (hashes without sine, so large inputs stay even) ---------------------------------------------------------
export const hash11 = (p: number) => {
  'use gpu';
  let q = std.fract(p * 0.1031);
  q = q * (q + 33.33);
  q = q * (q + q);
  return std.fract(q);
};

export const hash12 = (p: d.v2f) => {
  'use gpu';
  let q = std.fract(d.vec3f(p.x, p.y, p.x).mul(0.1031));
  q = q.add(std.dot(q, d.vec3f(q.y, q.z, q.x).add(33.33)));
  return std.fract((q.x + q.y) * q.z);
};

/** value noise, roughly -1..1 */
export const vnoise = (p: d.v2f) => {
  'use gpu';
  const i = std.floor(p);
  const f = std.fract(p);
  const u = f.mul(f).mul(d.vec2f(3, 3).sub(f.mul(2)));
  const a = hash12(i);
  const b = hash12(i.add(d.vec2f(1, 0)));
  const c = hash12(i.add(d.vec2f(0, 1)));
  const e = hash12(i.add(d.vec2f(1, 1)));
  return (std.mix(std.mix(a, b, u.x), std.mix(c, e, u.x), u.y) - 0.5) * 3.4;
};

// ---- the room's surfaces ----------------------------------------------------------------------------------------------
/** the back wall at (x, y): striped plaster, white panelled wainscoting with a chair rail, the baseboard, the casing */
export const wallAlbedo = (x: number, y: number, fw: number, n1: number, n2: number) => {
  'use gpu';
  const sq = (std.sin(TAU * ((x + 200) / 4.2)) * 4.2) / TAU;
  const stripe = (0.94 + 0.06 * S01(sq / fw + 0.5)) * (1 - 0.1 * (1 - S01((std.abs(sq) - 0.05) / fw + 0.5)));
  const plaster = d.vec3f(0.25, 0.215, 0.18).mul(stripe * (1 + 0.03 * n1 + 0.012 * n2));
  const wain = S01((WR + 0.9 - y) / fw + 0.5);
  const railTop = S01((y - WR) / fw + 0.5) * wain;
  const railLow = S01((y - (WR - 0.9)) / fw + 0.5) * (1 - S01((y - WR) / fw + 0.5));
  const under = S01((y - (WR - 1.6)) / fw + 0.5) * (1 - S01((y - (WR - 0.9)) / fw + 0.5));
  const px = x + 200 - std.floor((x + 200) / 17) * 17;
  const grooveP = std.clamp(rectM(px, y, 2.4, 14.6, 8, 29.5, fw) - rectM(px, y, 2.8, 14.2, 8.4, 29.1, fw), 0, 1);
  const panelHi = rectM(px, y, 2.8, 14.2, 28.4, 29.1, fw);
  const wshade = (1 + 0.28 * railTop - 0.1 * railLow) * (1 - 0.35 * under) * (1 - 0.4 * grooveP) * (1 + 0.1 * panelHi);
  const aWall = plaster.mul(1 - wain).add(d.vec3f(0.43, 0.41, 0.37).mul(wain * (1 + 0.015 * n2)));
  const casing = rectM(x, y, WX0 - 2.6, WX1 + 2.6, WY0 - 3.4, WY1 + 2.8, fw);
  const sill = rectM(x, y, WX0 - 3.8, WX1 + 3.8, WY0 - 1.3, WY0 + 0.2, fw);
  const base = S01((4.8 - y) / fw + 0.5);
  const trim = std.max(std.max(casing, sill), base);
  const edge = std.clamp(casing - rectM(x, y, WX0 - 2.35, WX1 + 2.35, WY0 - 3.15, WY1 + 2.55, fw), 0, 1);
  const groove = 1 - 0.4 * (1 - S01((std.abs(y - 4.25) - 0.1) / fw + 0.5)) * base;
  const col = aWall.mul((1 - trim) * wshade).add(d.vec3f(0.47, 0.45, 0.41).mul(trim));
  return col.mul((1 - 0.45 * edge) * groove);
};

/** the floor at (x, z): oak boards running toward us (rgb) and their gloss (w), or the tree's red skirt */
export const floorAlbedo = (x: number, z: number, fw: number, t: number, n2: number) => {
  'use gpu';
  const kb = std.floor((x + 300) / 5.6);
  const xl = ((x + 300) / 5.6 - kb) * 5.6;
  const Lk = 36 + 26 * hash11(kb * 7.13 + 1.7);
  const off = hash11(kb * 3.91 + 9.2) * Lk;
  const bz = std.floor((z + off) / Lk);
  const jz = z + off - bz * Lk;
  const pid = kb * 131 + bz;
  const pr1 = hash11(pid + 0.37);
  const pr2 = hash11(pid * 1.37 + 5.1);
  const pr3 = hash11(pid * 2.11 + 8.3);
  const base = std.mix(d.vec3f(0.168, 0.09, 0.046), d.vec3f(0.148, 0.1, 0.06), pr2);
  const fine = 1 - S01(fw / 0.25);
  const g = std.sin(TAU * (xl * (2.6 + 1.6 * pr3) + 0.7 * std.sin(z * 0.031 + pr1 * 40) + 0.25 * std.sin(z * 0.11 + pr2 * 30)));
  const lines = std.pow(0.5 + 0.5 * g, 6) * fine;
  const figure = 1 + 0.12 * std.sin(TAU * ((xl - 2.8) * (xl - 2.8) * 0.3 + jz * 0.05 + pr1 * 3));
  const kx = (xl - (1 + 3.6 * hash11(pid * 3.3 + 2.2))) / 0.35;
  const kz = jz - (4 + (Lk - 8) * hash11(pid * 4.7 + 6.6));
  const kd = std.sqrt(kx * kx + kz * kz);
  let knot = d.f32(0);
  if (hash11(pid * 5.9 + 3.3) < 0.28) {
    knot = (0.55 * (1 - S01((kd - 0.6) / 0.25)) + 0.25 * std.exp(-((kd - 1.4) / 0.35) * ((kd - 1.4) / 0.35))) * fine;
  }
  const dist = std.min(xl, 5.6 - xl);
  const gap = 1 - 0.75 * (1 - S01((dist - 0.035) / std.max(fw, 0.02) + 0.5));
  const bevel = 1 + 0.2 * std.exp(-((xl - 0.09) / 0.05) * ((xl - 0.09) / 0.05)) * fine;
  const fz = std.max((fw * t) / CAMY, 0.06);
  const joint = 1 - 0.6 * (1 - S01(std.min(jz, Lk - jz) / fz));
  const shade = (0.62 + 0.62 * pr1) * figure * (1 - 0.28 * lines) * (1 - knot) * gap * joint * bevel * (1 + 0.04 * n2);
  const gloss = (0.55 + 0.6 * pr2) * (1 - 0.4 * lines) * S01((gap - 0.4) / 0.3) * joint * (1 - knot);
  // the skirt: red velvet in soft folds with a white fur edge
  const rr = std.sqrt(x * x + z * z);
  const rim = 26 + 0.45 * n2;
  const sk = S01((rim + 2.2 - rr) / 0.3 + 0.5);
  const fur = S01((rr - rim) / 0.3 + 0.5) * sk;
  const folds = 0.8 + 0.2 * (0.5 + 0.5 * std.sin(std.atan2(z, x) * 15 + 1.5 * std.sin(rr * 0.35)));
  const skirt = d.vec3f(0.15, 0.014, 0.02).mul(folds * (1 - fur)).add(d.vec3f(0.55, 0.53, 0.49).mul((0.85 + 0.1 * n2) * fur));
  const col = base.mul(shade * (1 - sk)).add(skirt.mul(sk));
  return d.vec4f(col, gloss * (1 - sk));
};

/** the night through the window: sky, far trees, three snowy roofs with lit windows, snow on the sill outside */
export const exterior = (u: number, v: number) => {
  'use gpu';
  let col = std.mix(d.vec3f(0.006, 0.011, 0.027), d.vec3f(0.018, 0.028, 0.052), std.pow(v, 1.3));
  col = col.add(d.vec3f(0.01, 0.014, 0.022).mul(std.exp(-((u - 0.75) * (u - 0.75) + (v - 0.05) * (v - 0.05)) / 0.12)));
  const tl = 0.8 + 0.012 * std.sin(u * 37) + 0.008 * std.sin(u * 91 + 1);
  col = std.mix(col, d.vec3f(0.007, 0.009, 0.016), S01((v - tl) / 0.004 + 0.5));
  let roof = d.f32(9);
  if (u >= 0 && u <= 0.36) { roof = std.min(roof, 0.835 - 0.07 * std.clamp(1 - std.abs(u - 0.17) / 0.19, 0, 1)); }
  if (u >= 0.33 && u <= 0.7) { roof = std.min(roof, 0.86 - 0.06 * std.clamp(1 - std.abs(u - 0.52) / 0.19, 0, 1)); }
  if (u >= 0.66 && u <= 1) { roof = std.min(roof, 0.82 - 0.07 * std.clamp(1 - std.abs(u - 0.86) / 0.2, 0, 1)); }
  const house = S01((v - roof) / 0.003 + 0.5);
  const snow = house * (1 - S01((v - roof - 0.013) / 0.003 + 0.5));
  col = std.mix(col, d.vec3f(0.0045, 0.0055, 0.0095), house);
  col = std.mix(col, d.vec3f(0.042, 0.052, 0.08), snow);
  const lit = std.max(std.max(rectM(u, v, 0.12, 0.155, 0.885, 0.915, 0.003), rectM(u, v, 0.55, 0.585, 0.905, 0.935, 0.003)), rectM(u, v, 0.83, 0.862, 0.87, 0.9, 0.003));
  col = std.mix(col, d.vec3f(0.3, 0.13, 0.035), lit);
  const mound = S01((v - (0.962 + 0.01 * std.sin(u * 23 + 0.6) + 0.006 * std.sin(u * 61))) / 0.004 + 0.5);
  return std.mix(col, d.vec3f(0.05, 0.062, 0.092), mound);
};

/** frost in the corners of the panes, thickest at the bottom */
export const frostAt = (x: number, y: number, fn: number) => {
  'use gpu';
  let fr = d.f32(0);
  for (let c = 0; c < 2; c++) {
    let a0 = d.f32(WX0);
    let a1 = d.f32(BAR_X - BAR);
    if (c === 1) {
      a0 = BAR_X + BAR;
      a1 = WX1;
    }
    for (let r = 0; r < 3; r++) {
      let b0 = d.f32(WY0);
      let b1 = d.f32(BAR_Y0 - BAR);
      if (r === 1) {
        b0 = BAR_Y0 + BAR;
        b1 = BAR_Y1 - BAR;
      }
      if (r === 2) {
        b0 = BAR_Y1 + BAR;
        b1 = WY1;
      }
      const inp = rectM(x, y, a0, a1, b0, b1, 0.05);
      const dx = std.min(x - a0, a1 - x);
      const cb = S01((2.8 + 0.9 * fn - std.sqrt(dx * dx + (y - b0) * (y - b0))) / 1.4);
      const eb = S01((0.9 + 0.5 * fn - (y - b0)) / 0.6);
      const ct = S01((1.5 + 0.6 * fn - std.sqrt(dx * dx + (b1 - y) * (b1 - y))) / 1.0);
      fr = std.max(fr, std.max(std.max(cb, eb), ct) * inp);
    }
  }
  return fr * (0.55 + 0.45 * S01((fn + 0.3) / 0.8));
};

/** a mirror at bp looking along dir (world): the lit tree behind it, else the window, the wall, floor, ceiling, room */
export const envLook = (bp: d.v3f, dir: d.v3f, wall: d.v3f, floor: d.v3f, ceil: d.v3f, front: d.v3f, warm: d.v3f, outw: d.v3f) => {
  'use gpu';
  let tw = d.f32(1e9);
  let tf = d.f32(1e9);
  let tc = d.f32(1e9);
  if (dir.z < -0.000001) { tw = (-ZW - bp.z) / dir.z; }
  if (dir.y < -0.000001) { tf = -bp.y / dir.y; }
  if (dir.y > 0.000001) { tc = (CEIL - bp.y) / dir.y; }
  let col = d.vec3f(front);
  if (tw < 1e8 && tw <= tf && tw <= tc) {
    const hx = bp.x + dir.x * tw;
    const hy = bp.y + dir.y * tw;
    const gl = glassAt(hx, hy, 0.4);
    const win = d.vec3f(0.045, 0.07, 0.14).mul(0.75 + 0.5 * std.clamp((hy - 40) / 72, 0, 1));
    col = std.mix(wall, win, gl);
  }
  if (tf < 1e8 && tf < tw && tf <= tc) { col = d.vec3f(floor); }
  if (tc < 1e8 && tc < tw && tc < tf) { col = d.vec3f(ceil); }
  const into = std.smoothstep(0, 1, (0.15 - std.dot(dir, outw)) / 0.5);
  return std.mix(col, warm.mul(0.3), into);
};

export const fromCam = (c: d.v3f) => {
  'use gpu';
  return d.vec3f(c.x, c.y * cE + c.z * sE, -c.y * sE + c.z * cE);
};

/** a bulb's colour at this level: deep amber when dim, warm white when full */
export const tintAt = (level: number) => {
  'use gpu';
  return std.mix(d.vec3f(1, 0.4, 0.09), d.vec3f(1, 0.88, 0.68), std.pow(std.clamp(level, 0, 1), 0.75));
};

/** the film curve (ACES fit), then cold blacks */
export const filmCurve = (c: d.v3f) => {
  'use gpu';
  const x = std.max(c, d.vec3f(0, 0, 0));
  const a = x.mul(x.mul(2.51).add(0.03));
  const b = x.mul(x.mul(2.43).add(0.59)).add(0.14);
  const y = std.clamp(d.vec3f(a.x / b.x, a.y / b.y, a.z / b.z), d.vec3f(0, 0, 0), d.vec3f(1, 1, 1));
  const lum = std.dot(y, d.vec3f(0.2126, 0.7152, 0.0722));
  const k = 1 - std.clamp(lum * 4, 0, 1);
  return std.clamp(y.add(d.vec3f(-0.002, 0.0015, 0.007).mul(k * k)), d.vec3f(0, 0, 0), d.vec3f(1, 1, 1));
};

export const toSrgb = (c: number) => {
  'use gpu';
  let v = d.f32(c * 12.92);
  if (c > 0.0031308) {
    v = 1.055 * std.pow(c, 1 / 2.4) - 0.055;
  }
  return v;
};

/** where the moonlight on a point comes from: the point on the window it passes through (and whether it does) */
export const moonHit = (p: d.v3f) => {
  'use gpu';
  const t = (p.z + ZW) / MZ;
  return d.vec4f(p.x - t * MX, p.y - t * MY, -ZW, t);
};
