// The room, drawn with TypeGPU into an HDR target, then finished (bloom, film curve, grain, vignette) onto the canvas.
//  once:   the moon on each needle (through the window, past the rest of the tree); what each light group gives each
//          point of the room's light grid (with the tree's shadow); the moonlight on the floor (with the tree's and the
//          parcels' shadows); the moonbeam caught in the air
//  frame:  each needle's colour (its nearest bulbs, a faint tail from the light groups, the star, the moon); the room's
//          light grid; then one pass, 4x multisampled with a depth buffer: the room (procedural surfaces), snow past the
//          window, the bulbs mirrored in the boards, needles, bulbs, baubles and their caps, the parcels and bows, the
//          star, the bulbs' halos; then bloom and the finish
import { d, std, tgpu, type TgpuRoot } from 'typegpu';
import { BH, BW, cE, CEIL, DH, DW, F, GH, GW, NC, sE, STAR, TH, ZW, type Scene } from './scene';
import {
  CAMX, CAMY, CAMZ, MX, MY, MZ, S01, envLook, exterior, filmCurve, floorAlbedo, frostAt, fromCam, glassAt, hash12, inTree,
  hash11, moonHit, projP, rayDir, through12, through6, tintAt, toSrgb, vnoise, wallAlbedo, zbuf,
} from './shade';

const SAMPLES = 4;
const LIGHT_GROUP_SIZE = 64;
const SX = STAR[0], SY = STAR[1], SZ = STAR[2];
const GN = 3.2, TAIL = 0.002, GR = 1.8, BULB_E = 6.0, EXPO = 1.7;
const MOON_N = d.vec3f(0.08, 0.125, 0.25);
const AMB_N = d.vec3f(0.002, 0.0028, 0.0042);
const MOON_R = d.vec3f(0.06, 0.09, 0.16);
const AMB_R = d.vec3f(0.016, 0.022, 0.04);
const BEAM_C = d.vec3f(0.004, 0.0058, 0.0115);
const WIN_L = d.vec3f(0.045, 0.07, 0.14);
const NFLAKE = 120;
/** the same look, for the light the JS side works out (parcels, mirrors, the cord) */
export const LOOK = { GR, BOUNCE: 0.00008, STAR_E: 1.2, AMB_R: [0.016, 0.022, 0.04], MOON_R: [0.06, 0.09, 0.16] };
// the window, as the star sees it (camera space)
const wsx = 31 - SX, wsy = 76 - SY, wsz = -ZW - SZ;
const wsl = Math.hypot(wsx, wsy * cE - wsz * sE, wsy * sE + wsz * cE);
const WSX = wsx / wsl, WSY = (wsy * cE - wsz * sE) / wsl, WSZ = (wsy * sE + wsz * cE) / wsl;

export const Frame = d.struct({
  view: d.vec4f,   // canvas width, height (pt), pixels a point, time (s)
  fit: d.vec4f,    // design to screen: scale, x offset (pt), -, -
  star: d.vec4f,   // the star's light (rgb, times its level), its level
  bounce: d.vec4f, // light thrown back by the room (rgb), how lit the tree is
  wall: d.vec4f, floor: d.vec4f, ceil: d.vec4f, front: d.vec4f,   // what a mirror sees round the room (rgb)
  misc: d.vec4f,   // beam scale, grain seed, -, -
});
export type FrameIn = d.Infer<typeof Frame>;
const Lights = d.struct({ cen: d.arrayOf(d.vec4f, NC), cl: d.arrayOf(d.vec4f, NC) });
const Gifts = d.struct({ a: d.arrayOf(d.vec4f, 4), b: d.arrayOf(d.vec4f, 4) });   // a: x, z, w, d; b: h, cos, sin, -

const arr4 = (n: number) => d.arrayOf(d.vec4f, n);
const arr4u = (n: number) => d.arrayOf(d.vec4u, n);
const arrf = (n: number) => d.arrayOf(d.f32, n);

const prepNL = tgpu.bindGroupLayout({ segA: { storage: arr4 }, segB: { storage: arr4 }, segC: { storage: arr4, access: 'mutable' } });
const litL = tgpu.bindGroupLayout({
  F: { uniform: Frame }, Lt: { uniform: Lights }, segA: { storage: arr4 }, segB: { storage: arr4 }, segC: { storage: arr4 },
  kIdx: { storage: arr4u }, kW: { storage: arr4 }, srcL: { storage: arr4 }, col: { storage: arr4, access: 'mutable' },
  tail: { storage: arr4 },
});
const tailL = tgpu.bindGroupLayout({ Lt: { uniform: Lights }, segA: { storage: arr4 }, segB: { storage: arr4 }, tail: { storage: arr4, access: 'mutable' } });
const gridL = tgpu.bindGroupLayout({ Lt: { uniform: Lights }, G: { storage: arrf, access: 'mutable' } });
const eL = tgpu.bindGroupLayout({ Lt: { uniform: Lights }, G: { storage: arrf }, E: { storage: arr4, access: 'mutable' } });
const moonL = tgpu.bindGroupLayout({ Gf: { uniform: Gifts }, M: { storage: arrf, access: 'mutable' } });
const beamL = tgpu.bindGroupLayout({ B: { storage: arrf, access: 'mutable' } });
const roomL = tgpu.bindGroupLayout({
  F: { uniform: Frame }, Gf: { uniform: Gifts }, E: { storage: arr4 }, M: { storage: arrf }, B: { storage: arrf },
  flake: { storage: arr4 }, src: { storage: arr4 }, srcL: { storage: arr4 },
});
const treeL = tgpu.bindGroupLayout({
  F: { uniform: Frame }, segA: { storage: arr4 }, segB: { storage: arr4 }, col: { storage: arr4 }, src: { storage: arr4 },
  srcL: { storage: arr4 }, srcX: { storage: arr4 },
});
const baubL = tgpu.bindGroupLayout({
  F: { uniform: Frame }, baub: { storage: arr4 }, binfo: { storage: arr4 }, bout: { storage: arr4 }, bwin: { storage: arr4 },
  blIdx: { storage: arr4u }, blDir: { storage: arr4 }, srcL: { storage: arr4 },
});
const giftL = tgpu.bindGroupLayout({ F: { uniform: Frame }, fGeo: { storage: arr4 }, fInfo: { storage: arr4 }, fLight: { storage: arr4 }, bow: { storage: arr4 } });
const postL = tgpu.bindGroupLayout({ src: { texture: d.texture2d(d.f32) }, smp: { sampler: 'filtering' } });
const compL = tgpu.bindGroupLayout({
  F: { uniform: Frame }, hdr: { texture: d.texture2d(d.f32) }, b1: { texture: d.texture2d(d.f32) }, b2: { texture: d.texture2d(d.f32) },
  smp: { sampler: 'filtering' },
});

// ---- small helpers ---------------------------------------------------------------------------------------------------
const corner = (vid: number) => {
  'use gpu';
  const k = d.i32(vid) % 6;
  let cx = d.f32(-1);
  let cy = d.f32(-1);
  if (k === 1 || k === 4 || k === 5) { cx = 1; }
  if (k === 2 || k === 3 || k === 5) { cy = 1; }
  return d.vec2f(cx, cy);
};
/** design pt -> clip space, for a canvas of w x h pt with the design fitted by s, ox */
const clip = (X: number, Y: number, w: number, h: number, s: number, ox: number) => {
  'use gpu';
  return d.vec2f(((ox + X * s) / w) * 2 - 1, 1 - ((Y * s) / h) * 2);
};
/** a regular polygon fan: the k-th vertex of n triangles round a centre (unit circle) */
const fan = (vid: number, n: number) => {
  'use gpu';
  const tri = std.floor(d.f32(vid) / 3);
  const c = d.f32(vid) - tri * 3;
  let a = (tri / n) * 6.2831853;
  if (c > 1.5) { a = ((tri + 1) / n) * 6.2831853; }
  let r = d.f32(1);
  if (c < 0.5) { r = 0; }
  return d.vec2f(std.cos(a) * r, std.sin(a) * r);
};
const fullTri = (vid: number) => {
  'use gpu';
  let x = d.f32(-1);
  let y = d.f32(-1);
  if (vid === 1) { x = 3; }
  if (vid === 2) { y = 3; }
  return d.vec4f(x, y, 0.9999, 1);
};

// ---- the room ------------------------------------------------------------------------------------------------------
const roomVert = tgpu.vertexFn({ in: { vid: d.builtin.vertexIndex }, out: { pos: d.builtin.position } })((i) => {
  'use gpu';
  return { pos: fullTri(i.vid) };
});

const sampleE = (X: number, Y: number) => {
  'use gpu';
  const gx = std.clamp((X - 1) / 2, 0, GW - 1.001);
  const gy = std.clamp((Y - 1) / 2, 0, GH - 1.001);
  const x0 = std.floor(gx);
  const y0 = std.floor(gy);
  const fx = gx - x0;
  const fy = gy - y0;
  const k = d.u32(y0 * GW + x0);
  const top = std.mix(roomL.$.E[k].xyz, roomL.$.E[k + 1].xyz, fx);
  const bot = std.mix(roomL.$.E[k + GW].xyz, roomL.$.E[k + GW + 1].xyz, fx);
  return std.mix(top, bot, fy);
};
const sampleMoon = (X: number, Y: number) => {
  'use gpu';
  const gx = std.clamp(X - 0.5, 0, DW - 1.001);
  const gy = std.clamp(Y - 0.5, 0, DH - 1.001);
  const x0 = std.floor(gx);
  const y0 = std.floor(gy);
  const k = d.u32(y0 * DW + x0);
  const top = std.mix(roomL.$.M[k], roomL.$.M[k + 1], gx - x0);
  const bot = std.mix(roomL.$.M[k + DW], roomL.$.M[k + DW + 1], gx - x0);
  return std.mix(top, bot, gy - y0);
};
const sampleBeam = (X: number, Y: number) => {
  'use gpu';
  const gx = std.clamp(X / 3 - 0.5, 0, BW - 1.001);
  const gy = std.clamp(Y / 3 - 0.5, 0, BH - 1.001);
  const x0 = std.floor(gx);
  const y0 = std.floor(gy);
  const k = d.u32(y0 * BW + x0);
  const top = std.mix(roomL.$.B[k], roomL.$.B[k + 1], gx - x0);
  const bot = std.mix(roomL.$.B[k + BW], roomL.$.B[k + BW + 1], gx - x0);
  return std.mix(top, bot, gy - y0);
};

/** the surface a camera ray meets: (x, y, z, ray length) and which (0 wall, 1 floor, 2 ceiling) */
const surface = (X: number, Y: number) => {
  'use gpu';
  const dir = rayDir(X, Y);
  const tw = (-ZW - CAMZ) / dir.z;
  let tf = d.f32(1e9);
  let tc = d.f32(1e9);
  if (dir.y < -0.000001) { tf = -CAMY / dir.y; }
  if (dir.y > 0.000001) { tc = (CEIL - CAMY) / dir.y; }
  let t = d.f32(tw);
  let kind = d.f32(0);
  if (tf < t) { t = d.f32(tf); kind = 1; }
  if (tc < t) { t = d.f32(tc); kind = 2; }
  return d.vec4f(t, kind, 0, 0);
};

const roomFrag = tgpu.fragmentFn({ in: { pos: d.builtin.position }, out: d.vec4f })((i) => {
  'use gpu';
  const Fr = roomL.$.F;
  const pr = Fr.view.z;
  const X = (i.pos.x / pr - Fr.fit.y) / Fr.fit.x;
  const Y = i.pos.y / pr / Fr.fit.x;
  const sf = surface(X, Y);
  const t = sf.x;
  const dir = rayDir(X, Y);
  const p = d.vec3f(CAMX + dir.x * t, CAMY + dir.y * t, CAMZ + dir.z * t);
  const fw = std.max(t / (F * pr * Fr.fit.x), 0.02);
  const n1 = vnoise(d.vec2f(X, Y).mul(1 / 30));
  const n2 = vnoise(d.vec2f(X, Y).mul(1 / 1.7));
  let alb = d.vec3f(0.22, 0.21, 0.195);
  let amb = d.f32(1);
  let glass = d.f32(0);
  let moon = d.f32(0);
  let contact = d.f32(0);
  if (sf.y < 0.5) {
    alb = wallAlbedo(p.x, p.y, fw, n1, n2);
    glass = glassAt(p.x, p.y, fw);
  }
  if (sf.y > 0.5 && sf.y < 1.5) {
    alb = floorAlbedo(p.x, p.z, fw, t, n2).xyz;
    amb = 2.6;
    moon = sampleMoon(X, Y);
    for (let g = 0; g < 4; g++) {
      const ga = roomL.$.Gf.a[g];
      const gb = roomL.$.Gf.b[g];
      const dx = p.x - ga.x;
      const dz = p.z - ga.y;
      const lx = dx * gb.y + dz * gb.z;
      const lz = -dx * gb.z + dz * gb.y;
      const qx = std.max(std.abs(lx) - ga.z / 2, 0);
      const qz = std.max(std.abs(lz) - ga.w / 2, 0);
      contact = std.max(contact, std.exp(-(qx * qx + qz * qz) / 2));
    }
  }
  const E = sampleE(X, Y).mul(GR);
  let col = alb.mul(E.add(MOON_R.mul(moon)).add(AMB_R.mul(amb)).add(Fr.bounce.xyz)).mul(1 - 0.85 * contact);
  if (glass > 0.001) {
    const u = std.clamp((p.x - 18) / 26, 0, 1);
    const v = std.clamp((112 - p.y) / 72, 0, 1);
    const fn = vnoise(d.vec2f(X, Y).mul(1.2)) * 0.6 + vnoise(d.vec2f(X, Y).mul(0.3)) * 0.4;
    const fr = frostAt(p.x, p.y, fn);
    let ext = exterior(u, v);
    ext = ext.mul(1 - 0.75 * fr).add(d.vec3f(0.07, 0.09, 0.14).mul(fr));
    const warmIn = E.mul(d.vec3f(0.05, 0.04, 0.03)).add(E.mul(d.vec3f(0.16, 0.12, 0.08)).mul(fr));
    col = std.mix(col, ext.add(warmIn), glass);
  }
  col = col.add(BEAM_C.mul(sampleBeam(X, Y) * Fr.misc.x));
  return d.vec4f(col, 1);
});

// snow falling past the window, seen only through the glass
const snowVert = tgpu.vertexFn({ in: { vid: d.builtin.vertexIndex, iid: d.builtin.instanceIndex }, out: { pos: d.builtin.position, uv: d.vec2f, b: d.f32 } })((i) => {
  'use gpu';
  const Fr = roomL.$.F;
  const f = roomL.$.flake[i.iid];
  let speed = d.f32(0.05);
  let size = d.f32(0.45);
  let br = d.f32(0.35);
  if (f.z > 0.5) { speed = 0.085; size = 0.8; br = 0.6; }
  if (f.z > 1.5) { speed = 0.13; size = 1.25; br = 0.9; }
  const tt = Fr.view.w;
  const v = std.fract((f.y + speed * tt) / 1.06) * 1.06 - 0.03;
  const u = f.x + 0.02 * std.sin((6.2831853 * tt) / f.w + f.w * 7);
  const pp = projP(d.vec3f(18 + u * 26, 112 - v * 72, -ZW));
  const uv = corner(i.vid);
  const r = size * 3;
  const q = clip(pp.x + uv.x * r, pp.y + uv.y * r, Fr.view.x, Fr.view.y, Fr.fit.x, Fr.fit.y);
  return { pos: d.vec4f(q.x, q.y, 0.999, 1), uv, b: br };
});
const snowFrag = tgpu.fragmentFn({ in: { pos: d.builtin.position, uv: d.vec2f, b: d.f32 }, out: d.vec4f })((i) => {
  'use gpu';
  const Fr = roomL.$.F;
  const X = (i.pos.x / Fr.view.z - Fr.fit.y) / Fr.fit.x;
  const Y = i.pos.y / Fr.view.z / Fr.fit.x;
  const dir = rayDir(X, Y);
  const t = (-ZW - CAMZ) / dir.z;
  const gl = glassAt(CAMX + dir.x * t, CAMY + dir.y * t, 0.1);
  const w = std.exp(-std.dot(i.uv, i.uv) * 4.5) * i.b * gl;
  return d.vec4f(d.vec3f(0.22, 0.27, 0.38).mul(w), 0);
});

// each lit bulb mirrored in the waxed boards: blurred along the grain, broken by the seams, fading with height
const reflVert = tgpu.vertexFn({ in: { vid: d.builtin.vertexIndex, iid: d.builtin.instanceIndex }, out: { pos: d.builtin.position, uv: d.vec2f, col: d.vec4f } })((i) => {
  'use gpu';
  const Fr = roomL.$.F;
  const s = roomL.$.src[i.iid];
  const L = roomL.$.srcL[i.iid];
  const pp = projP(d.vec3f(s.x, -s.y, s.z));
  const uv = corner(i.vid);
  const q = clip(pp.x + uv.x * 2.8, pp.y + uv.y * 21, Fr.view.x, Fr.view.y, Fr.fit.x, Fr.fit.y);
  const fade = std.exp(-s.y / 45) * 0.07;
  let pos = d.vec4f(q.x, q.y, 0.999, 1);
  if (L.w < 0.004 || s.y > 26) { pos = d.vec4f(3, 3, 0.999, 1); }   // unlit, or mirrored below the screen: nothing to draw
  return { pos, uv, col: d.vec4f(L.xyz.mul(fade), 0) };
});
const reflFrag = tgpu.fragmentFn({ in: { pos: d.builtin.position, uv: d.vec2f, col: d.vec4f }, out: d.vec4f })((i) => {
  'use gpu';
  const Fr = roomL.$.F;
  const X = (i.pos.x / Fr.view.z - Fr.fit.y) / Fr.fit.x;
  const Y = i.pos.y / Fr.view.z / Fr.fit.x;
  const dir = rayDir(X, Y);
  if (dir.y > -0.000001) {
    std.discard();
  }
  const tf = -CAMY / dir.y;
  const tw = (-ZW - CAMZ) / dir.z;
  const x = CAMX + dir.x * tf;
  const z = CAMZ + dir.z * tf;
  if (tw < tf || x * x + z * z < 28.2 * 28.2) {
    std.discard();
  }
  const kb = std.floor((x + 300) / 5.6);
  const xl = ((x + 300) / 5.6 - kb) * 5.6;
  const Lk = 36 + 26 * hash11(kb * 7.13 + 1.7);
  const bz = std.floor((z + hash11(kb * 3.91 + 9.2) * Lk) / Lk);
  const gloss = (0.55 + 0.6 * hash11((kb * 131 + bz) * 1.37 + 5.1)) * S01((std.min(xl, 5.6 - xl) - 0.06) / 0.05);
  const w = std.exp(-(i.uv.x * i.uv.x * 4.5 + i.uv.y * i.uv.y * 4.5)) * gloss;
  return d.vec4f(i.col.xyz.mul(w), 0);
});

// ---- the tree --------------------------------------------------------------------------------------------------------
const needleVert = tgpu.vertexFn({ in: { vid: d.builtin.vertexIndex, iid: d.builtin.instanceIndex }, out: { pos: d.builtin.position, col: d.vec4f } })((i) => {
  'use gpu';
  const Fr = treeL.$.F;
  const a = treeL.$.segA[i.iid];
  const b = treeL.$.segB[i.iid];
  const A = projP(a.xyz);
  const B = projP(b.xyz);
  const dx = B.x - A.x;
  const dy = B.y - A.y;
  const len = std.max(std.sqrt(dx * dx + dy * dy), 0.0001);
  const half = std.max((a.w * F) / A.z * 0.5, 0.17);
  const nx = (-dy / len) * half;
  const ny = (dx / len) * half;
  const k = d.i32(i.vid) % 6;
  let useB = d.f32(0);
  let side = d.f32(-1);
  if (k === 1 || k === 4 || k === 5) { useB = 1; }
  if (k === 2 || k === 3 || k === 5) { side = 1; }
  const at = std.mix(A, B, useB);
  const q = clip(at.x + nx * side, at.y + ny * side, Fr.view.x, Fr.view.y, Fr.fit.x, Fr.fit.y);
  return { pos: d.vec4f(q.x, q.y, zbuf(at.z), 1), col: treeL.$.col[i.iid] };
});
const opaqueFrag = tgpu.fragmentFn({ in: { pos: d.builtin.position, col: d.vec4f }, out: d.vec4f })((i) => {
  'use gpu';
  return d.vec4f(i.col.xyz, 1);
});

// a mini bulb: a short glass teardrop pointing any way; dark glass when off, its filament's colour when on
const bulbVert = tgpu.vertexFn({ in: { vid: d.builtin.vertexIndex, iid: d.builtin.instanceIndex }, out: { pos: d.builtin.position, col: d.vec4f } })((i) => {
  'use gpu';
  const Fr = treeL.$.F;
  const s = treeL.$.src[i.iid];
  const L = treeL.$.srcL[i.iid];
  const x = treeL.$.srcX[i.iid];
  const c0 = projP(s.xyz);
  let r = (0.3 * F) / c0.z;
  if (s.w < 0) { r = (0.28 * F) / c0.z; }
  const f = fan(i.vid, 8);
  const ca = std.cos(x.x);
  const sa = std.sin(x.x);
  const ex = f.x * r * 1.45;
  const ey = f.y * r * 0.8;
  const q = clip(c0.x + ex * ca - ey * sa, c0.y + ex * sa + ey * ca, Fr.view.x, Fr.view.y, Fr.fit.x, Fr.fit.y);
  const lev = L.w;
  const on = S01(lev * 1.8);
  const col = d.vec3f(0.004, 0.0045, 0.005).mul(1 - on).add(tintAt(lev).mul((0.25 + 0.75 * lev) * BULB_E * on));
  return { pos: d.vec4f(q.x, q.y, zbuf(c0.z) - 0.0005, 1), col: d.vec4f(col, 1) };
});

// halos round the lit bulbs: tight (hidden by needles in front), then wider and fainter (light through the needles)
const haloVert = tgpu.vertexFn({ in: { vid: d.builtin.vertexIndex, iid: d.builtin.instanceIndex }, out: { pos: d.builtin.position, uv: d.vec2f, col: d.vec4f } })((i) => {
  'use gpu';
  const Fr = treeL.$.F;
  const n = Fr.misc.z;
  const ring = std.floor(d.f32(i.iid) / n);
  const b = d.u32(d.f32(i.iid) - ring * n);
  const s = treeL.$.src[b];
  const L = treeL.$.srcL[b];
  const c0 = projP(s.xyz);
  let sig = d.f32(0.9);
  let gain = d.f32(0.236);
  if (ring > 0.5) { sig = 2.2; gain = 0.0098; }
  if (ring > 1.5) { sig = 11; gain = 0.00028; }
  const uv = corner(i.vid);
  const q = clip(c0.x + uv.x * sig * 3, c0.y + uv.y * sig * 3, Fr.view.x, Fr.view.y, Fr.fit.x, Fr.fit.y);
  let pos = d.vec4f(q.x, q.y, zbuf(c0.z) - 0.001, 1);
  if (L.w < 0.004) { pos = d.vec4f(3, 3, 0.5, 1); }               // an unlit bulb has no halo
  return { pos, uv, col: d.vec4f(L.xyz.mul(gain * 2.0), 0) };
});
const glowFrag = tgpu.fragmentFn({ in: { pos: d.builtin.position, uv: d.vec2f, col: d.vec4f }, out: d.vec4f })((i) => {
  'use gpu';
  const w = std.max(std.exp(-std.dot(i.uv, i.uv) * 4.5) - 0.0111, 0);
  return d.vec4f(i.col.xyz.mul(w), 0);
});

// the star: ten brass facets; at night they mirror the window on one side, switched on they glow from inside
const starVert = tgpu.vertexFn({ in: { vid: d.builtin.vertexIndex }, out: { pos: d.builtin.position, col: d.vec4f } })((i) => {
  'use gpu';
  const Fr = treeL.$.F;
  const c0 = projP(d.vec3f(SX, SY, SZ));
  const sc = F / c0.z;
  const vf = d.f32(i.vid);
  const facet = std.floor(vf / 3);
  const cn = vf - facet * 3;
  const tip = std.floor(facet / 2);
  const side = facet - tip * 2;
  const a = -1.5707963 + tip * 1.2566371;
  let da = d.f32(-0.6283185);
  if (side > 0.5) { da = 0.6283185; }
  let px = d.f32(c0.x);
  let py = d.f32(c0.y);
  if (cn > 0.5 && cn < 1.5) { px = c0.x + std.cos(a) * 6.2 * sc; py = c0.y + std.sin(a) * 6.2 * sc; }
  if (cn > 1.5) { px = c0.x + std.cos(a + da) * 2.5 * sc; py = c0.y + std.sin(a + da) * 2.5 * sc; }
  const mid = a + da * 0.3;
  const lam = 0.5 + 0.5 * std.cos(mid + 2.2689);
  let shade = 0.62 + 0.38 * lam;
  if (side > 0.5) { shade = 0.3 + 0.42 * lam; }
  const dirc = d.vec3f(std.cos(mid), -std.sin(mid), 0);
  let sg = d.f32(-1);
  if (side > 0.5) { sg = 1; }
  const nrm = std.normalize(dirc.mul(0.4).add(d.vec3f(-dirc.y, dirc.x, 0).mul(0.3 * sg)).add(d.vec3f(0, 0, 0.86)));
  const r = nrm.mul(2 * nrm.z).sub(d.vec3f(0, 0, 1));
  const mirror = WIN_L.mul(1.6 * S01((std.dot(r, d.vec3f(WSX, WSY, WSZ)) - 0.75) / 0.2)).add(Fr.wall.xyz.mul(0.5)).add(Fr.ceil.xyz.mul(0.3));
  const off = d.vec3f(0.62, 0.45, 0.18).mul(mirror).add(d.vec3f(0.1, 0.07, 0.03).mul(0.02 + 0.03 * shade));
  const lit = std.mix(d.vec3f(1, 0.58, 0.18), d.vec3f(1, 0.86, 0.6), shade).mul(0.7 + 1.3 * shade);
  const SLv = Fr.star.w;
  const col = off.mul(1 - SLv).add(lit.mul(std.pow(SLv, 1.6)));
  const q = clip(px, py, Fr.view.x, Fr.view.y, Fr.fit.x, Fr.fit.y);
  return { pos: d.vec4f(q.x, q.y, 0.002, 1), col: d.vec4f(col, 1) };
});
// its heart (a glint at night) and its glow once lit
const starGlowVert = tgpu.vertexFn({ in: { vid: d.builtin.vertexIndex, iid: d.builtin.instanceIndex }, out: { pos: d.builtin.position, uv: d.vec2f, col: d.vec4f } })((i) => {
  'use gpu';
  const Fr = treeL.$.F;
  const c0 = projP(d.vec3f(SX, SY, SZ));
  const sc = F / c0.z;
  let r = 0.9 * 3 * sc;
  let col = d.vec3f(1, 0.92, 0.75).mul(2.5 * Fr.star.w);
  if (i.iid === 1) { r = 7; col = Fr.star.xyz.mul(0.35); }
  if (i.iid === 2) { r = 26; col = Fr.star.xyz.mul(0.07); }
  const uv = corner(i.vid);
  const q = clip(c0.x + uv.x * r, c0.y + uv.y * r, Fr.view.x, Fr.view.y, Fr.fit.x, Fr.fit.y);
  return { pos: d.vec4f(q.x, q.y, 0.001, 1), uv, col: d.vec4f(col, 0) };
});

// ---- baubles and their caps ------------------------------------------------------------------------------------------
/** world direction -> camera space */
const fromCamInv = (w: d.v3f) => {
  'use gpu';
  return d.vec3f(w.x, w.y * cE - w.z * sE, w.y * sE + w.z * cE);
};
const baubVert = tgpu.vertexFn({ in: { vid: d.builtin.vertexIndex, iid: d.builtin.instanceIndex }, out: { pos: d.builtin.position, loc: d.vec2f, id: d.f32 } })((i) => {
  'use gpu';
  const Fr = baubL.$.F;
  const b = baubL.$.baub[i.iid];
  const c0 = projP(b.xyz);
  const r = (b.w * F) / c0.z;
  const f = fan(i.vid, 24);
  const q = clip(c0.x + f.x * r, c0.y + f.y * r, Fr.view.x, Fr.view.y, Fr.fit.x, Fr.fit.y);
  return { pos: d.vec4f(q.x, q.y, zbuf(c0.z), 1), loc: f, id: d.f32(i.iid) };
});
const baubFrag = tgpu.fragmentFn({ in: { pos: d.builtin.position, loc: d.vec2f, id: d.f32 }, out: { col: d.vec4f, depth: d.builtin.fragDepth } })((i) => {
  'use gpu';
  const Fr = baubL.$.F;
  const bi = d.u32(std.round(i.id));
  const b = baubL.$.baub[bi];
  const info = baubL.$.binfo[bi];
  const kind = info.x;
  const r2 = std.min(std.dot(i.loc, i.loc), 1);
  const n = d.vec3f(i.loc.x, -i.loc.y, std.sqrt(1 - r2));
  const v = d.vec3f(0, 0, 1);
  const ia = baubL.$.blIdx[bi * 2];
  const ib = baubL.$.blIdx[bi * 2 + 1];
  let diff = d.vec3f(0, 0, 0);
  let spec = d.vec3f(0, 0, 0);
  let omni = d.vec3f(0, 0, 0);
  for (let k = 0; k < 8; k++) {
    const ld = baubL.$.blDir[bi * 8 + d.u32(k)];
    let id = d.u32(ia.x);
    if (k === 1) { id = d.u32(ia.y); }
    if (k === 2) { id = d.u32(ia.z); }
    if (k === 3) { id = d.u32(ia.w); }
    if (k === 4) { id = d.u32(ib.x); }
    if (k === 5) { id = d.u32(ib.y); }
    if (k === 6) { id = d.u32(ib.z); }
    if (k === 7) { id = d.u32(ib.w); }
    const Lc = baubL.$.srcL[id].xyz;
    const wd = 1 / (1 + ld.w / 16);
    const ws = 1 / (1 + ld.w / 60);
    diff = diff.add(Lc.mul(std.max(std.dot(n, ld.xyz), 0) * wd));
    const h = std.normalize(ld.xyz.add(v));
    spec = spec.add(Lc.mul(std.pow(std.clamp(std.dot(n, h), 0, 1), 700) * ws));
    omni = omni.add(Lc.mul(wd));
  }
  const rr = n.mul(2 * n.z).sub(v);
  let dcam = d.vec3f(rr);
  if (kind > 0.5 && kind < 1.5) { dcam = d.vec3f(n); }
  if (kind > 1.5 && kind < 2.5) { dcam = std.normalize(rr.add(n)); }
  const outw = baubL.$.bout[bi].xyz;
  const e = envLook(b.xyz, fromCam(dcam), Fr.wall.xyz, Fr.floor.xyz, Fr.ceil.xyz, Fr.front.xyz, omni, outw);
  let alb = d.vec3f(0.3, 0.012, 0.018);
  if (kind > 0.5) { alb = d.vec3f(0.2, 0.01, 0.014); }
  if (kind > 1.5) { alb = d.vec3f(0.55, 0.36, 0.1); }
  if (kind > 2.5) { alb = d.vec3f(0.5, 0.46, 0.4); }
  const metal = alb.mul(1 / std.max(alb.x, std.max(alb.y, alb.z)));
  const fr5 = std.pow(1 - n.z, 5);
  const fd = 0.05 + 0.95 * fr5;
  const fm = metal.mul(0.55 + 0.45 * fr5);
  const moon = MOON_N.mul(info.y * std.max(std.dot(n, fromCamInv(d.vec3f(-MX, -MY, -MZ))), 0));
  let col = alb.mul(diff.mul(1.1).add(moon.mul(1.5)).add(AMB_N)).add(e.mul(fd)).add(spec.mul(9));
  if (kind > 0.5 && kind < 1.5) {
    const sheen = omni.mul((1 - n.z) * (1 - n.z) * 0.5);
    col = alb.mul(diff.mul(1.5).add(moon.mul(1.5)).add(AMB_N).add(sheen)).add(e.mul(0.04)).add(spec.mul(0.5));
  }
  if (kind > 1.5 && kind < 2.5) {
    col = alb.mul(diff.mul(0.25).add(moon)).add(fm.mul(e).mul(0.8)).add(metal.mul(spec).mul(2));
    // glitter: a few flakes turned their own way, each catching a bulb or the window when it lines up
    const hv = hash12(i.pos.xy);
    if (hv > 0.955) {
      const pert = d.vec3f(hash12(i.pos.xy.add(17.1)) - 0.5, hash12(i.pos.xy.add(31.7)) - 0.5, hash12(i.pos.xy.add(53.3)) - 0.5);
      const nf = std.normalize(n.add(pert.mul(1.1)));
      let sp = d.vec3f(0, 0, 0);
      for (let k = 0; k < 8; k++) {
        const ld = baubL.$.blDir[bi * 8 + d.u32(k)];
        let id = d.u32(ia.x);
        if (k === 1) { id = d.u32(ia.y); }
        if (k === 2) { id = d.u32(ia.z); }
        if (k === 3) { id = d.u32(ia.w); }
        if (k === 4) { id = d.u32(ib.x); }
        if (k === 5) { id = d.u32(ib.y); }
        if (k === 6) { id = d.u32(ib.z); }
        if (k === 7) { id = d.u32(ib.w); }
        const h = std.normalize(ld.xyz.add(v));
        sp = sp.add(baubL.$.srcL[id].xyz.mul(std.pow(std.clamp(std.dot(nf, h), 0, 1), 40) / (1 + ld.w / 60)));
      }
      const rf = nf.mul(2 * nf.z).sub(v);
      const ef = envLook(b.xyz, fromCam(rf), Fr.wall.xyz, Fr.floor.xyz, Fr.ceil.xyz, Fr.front.xyz, omni, outw);
      col = col.add(metal.mul(sp.mul(5).add(ef.mul(2.5))));
    }
  }
  if (kind > 2.5) {
    col = alb.mul(diff.mul(0.2).add(moon)).add(fm.mul(e)).add(metal.mul(spec).mul(9));
  }
  const c0 = projP(b.xyz);
  return { col: d.vec4f(col, 1), depth: zbuf(c0.z - b.w * n.z) };
});

const capVert = tgpu.vertexFn({ in: { vid: d.builtin.vertexIndex, iid: d.builtin.instanceIndex }, out: { pos: d.builtin.position, u: d.f32, col: d.vec4f } })((i) => {
  'use gpu';
  const Fr = baubL.$.F;
  const b = baubL.$.baub[i.iid];
  const kind = baubL.$.binfo[i.iid].x;
  const top = projP(d.vec3f(b.x, b.y + b.w * 0.97, b.z));
  const cs = (b.w * F) / top.z;
  const uv = corner(i.vid);
  let yy = top.y + 0.14 * cs;
  if (uv.y > 0) { yy = top.y - 0.3 * cs; }
  const q = clip(top.x + uv.x * 0.31 * cs, yy, Fr.view.x, Fr.view.y, Fr.fit.x, Fr.fit.y);
  let omni = d.vec3f(0, 0, 0);
  const ia = baubL.$.blIdx[i.iid * 2];
  const ib = baubL.$.blIdx[i.iid * 2 + 1];
  omni = omni.add(baubL.$.srcL[ia.x].xyz.mul(1 / (1 + baubL.$.blDir[i.iid * 8].w / 16)));
  omni = omni.add(baubL.$.srcL[ia.y].xyz.mul(1 / (1 + baubL.$.blDir[i.iid * 8 + 1].w / 16)));
  omni = omni.add(baubL.$.srcL[ia.z].xyz.mul(1 / (1 + baubL.$.blDir[i.iid * 8 + 2].w / 16)));
  omni = omni.add(baubL.$.srcL[ia.w].xyz.mul(1 / (1 + baubL.$.blDir[i.iid * 8 + 3].w / 16)));
  omni = omni.add(baubL.$.srcL[ib.x].xyz.mul(1 / (1 + baubL.$.blDir[i.iid * 8 + 4].w / 16)));
  omni = omni.add(baubL.$.srcL[ib.y].xyz.mul(1 / (1 + baubL.$.blDir[i.iid * 8 + 5].w / 16)));
  const c0 = projP(b.xyz);
  return { pos: d.vec4f(q.x, q.y, zbuf(c0.z - b.w * 0.6), 1), u: uv.x, col: d.vec4f(omni, kind) };
});
const capFrag = tgpu.fragmentFn({ in: { pos: d.builtin.position, u: d.f32, col: d.vec4f }, out: d.vec4f })((i) => {
  'use gpu';
  const Fr = baubL.$.F;
  let metal = d.vec3f(0.62, 0.46, 0.2);
  if (i.col.w > 1.5 && i.col.w < 2.5) { metal = d.vec3f(0.6, 0.6, 0.58); }
  const shade = 0.45 + 0.55 * (1 - i.u * i.u);
  const hi = std.exp(-((i.u + 0.35) / 0.18) * ((i.u + 0.35) / 0.18));
  const omni = i.col.xyz;
  const c = metal.mul(omni.mul(0.35 * shade).add(AMB_N.mul(0.5)).add(omni.mul(0.8).add(WIN_L.mul(0.15)).mul(hi))).add(Fr.wall.xyz.mul(0.06 * shade));
  return d.vec4f(c, 1);
});

// ---- the parcels -----------------------------------------------------------------------------------------------------
const giftVert = tgpu.vertexFn({ in: { vid: d.builtin.vertexIndex, iid: d.builtin.instanceIndex }, out: { pos: d.builtin.position, st: d.vec2f, id: d.f32 } })((i) => {
  'use gpu';
  const Fr = giftL.$.F;
  const k = d.i32(i.vid);
  let c = d.i32(0);
  if (k === 1) { c = 1; }
  if (k === 2 || k === 4) { c = 2; }
  if (k === 5) { c = 3; }
  let st = d.vec2f(0, 0);
  if (c === 1) { st = d.vec2f(1, 0); }
  if (c === 2) { st = d.vec2f(1, 1); }
  if (c === 3) { st = d.vec2f(0, 1); }
  const w = giftL.$.fGeo[i.iid * 7 + d.u32(c)].xyz;
  const pp = projP(w);
  const q = clip(pp.x, pp.y, Fr.view.x, Fr.view.y, Fr.fit.x, Fr.fit.y);
  const ww = pp.z / 300;
  return { pos: d.vec4f(q.x * ww, q.y * ww, zbuf(pp.z) * ww, ww), st, id: d.f32(i.iid) };
});
const giftFrag = tgpu.fragmentFn({ in: { pos: d.builtin.position, st: d.vec2f, id: d.f32 }, out: d.vec4f })((i) => {
  'use gpu';
  const f = d.u32(std.round(i.id));
  const info = giftL.$.fInfo[f];
  const bands = giftL.$.fGeo[f * 7 + 4];
  const paper = giftL.$.fGeo[f * 7 + 5].xyz;
  const ribbon = giftL.$.fGeo[f * 7 + 6].xyz;
  const s = std.clamp(i.st.x, 0, 1);
  const t = std.clamp(i.st.y, 0, 1);
  const u = s * info.x;
  const v = t * info.y;
  // printed paper: gold dots on red, red pinstripe on cream, gold lattice on green, crinkled gold foil
  let alb = d.vec3f(paper);
  let shine = d.f32(0);
  const gold = d.vec3f(0.55, 0.38, 0.11);
  if (info.z < 0.5) {
    const a = u - std.floor(u / 2) * 2 - 1;
    const bq = v - std.floor(v / 3.464) * 3.464 - 1.732;
    const a2 = u + 1 - std.floor((u + 1) / 2) * 2 - 1;
    const b2 = v + 1.732 - std.floor((v + 1.732) / 3.464) * 3.464 - 1.732;
    const dotM = S01((0.34 - std.min(std.sqrt(a * a + bq * bq), std.sqrt(a2 * a2 + b2 * b2))) / 0.06 + 0.5);
    alb = std.mix(paper, gold, dotM);
    shine = d.f32(dotM);
  }
  if (info.z > 0.5 && info.z < 1.5) {
    const q = std.fract((u + v) / 1.3);
    const line = S01((0.07 - std.abs(q - 0.5)) / 0.03 + 0.5);
    alb = std.mix(paper, d.vec3f(0.3, 0.02, 0.025), line).mul(1 + 0.04 * std.sin(u * 37) * std.sin(v * 41));
  }
  if (info.z > 1.5 && info.z < 2.5) {
    const q1 = std.fract((u + v) / 2.4);
    const q2 = std.fract((u - v) / 2.4);
    const l = std.max(S01((0.035 - std.abs(q1 - 0.5)) / 0.02 + 0.5), S01((0.035 - std.abs(q2 - 0.5)) / 0.02 + 0.5));
    alb = std.mix(paper, gold, l);
    shine = d.f32(l);
  }
  if (info.z > 2.5) {
    const cr = std.sin(u * 5.1 + 2 * std.sin(v * 3.3)) * std.sin(v * 4.7 + 2 * std.sin(u * 2.9));
    alb = paper.mul(0.82 + 0.3 * cr);
    shine = 0.5 + 0.5 * cr;
  }
  // the ribbon: a satin band, its sheen off-centre
  let rib = d.f32(0);
  let xb = d.f32(0);
  if (bands.x > -0.5) {
    let dd = std.abs(u - bands.y);
    if (bands.x > 0.5) { dd = std.abs(v - bands.y); }
    const mk = S01((0.6 - dd) / 0.06 + 0.5);
    if (mk > rib) { rib = d.f32(mk); xb = dd / 0.6; }
  }
  if (bands.z > -0.5) {
    let dd = std.abs(u - bands.w);
    if (bands.z > 0.5) { dd = std.abs(v - bands.w); }
    const mk = S01((0.6 - dd) / 0.06 + 0.5);
    if (mk > rib) { rib = d.f32(mk); xb = dd / 0.6; }
  }
  const satin = 0.8 + 0.55 * std.exp(-((xb - 0.35) * (xb - 0.35)) / 0.03);
  alb = std.mix(alb, ribbon.mul(satin), rib);
  // the light across the face, from nine points on it
  const gs = std.clamp((s - 1 / 6) * 3, 0, 2);
  const gt = std.clamp((t - 1 / 6) * 3, 0, 2);
  const i0 = std.min(std.floor(gs), 1);
  const j0 = std.min(std.floor(gt), 1);
  const fs = gs - i0;
  const ft = gt - j0;
  const base = f * 9 + d.u32(j0 * 3 + i0);
  const e00 = giftL.$.fLight[base].xyz;
  const e10 = giftL.$.fLight[base + 1].xyz;
  const e01 = giftL.$.fLight[base + 3].xyz;
  const e11 = giftL.$.fLight[base + 4].xyz;
  const E = std.mix(std.mix(e00, e10, fs), std.mix(e01, e11, fs), ft);
  let ao = (0.7 + 0.3 * S01(v / 1.6)) * (1 + 0.1 * (1 - S01((info.y - v) / 0.2)));
  if (info.w > 0.5) { ao = 0.94 + 0.06 * S01(std.min(std.min(u, info.x - u), std.min(v, info.y - v)) / 0.3); }
  let col = alb.mul(E).mul(ao);
  col = col.add(E.mul(d.vec3f(1, 0.85, 0.55)).mul(shine * 0.25 * (1 - rib)));
  return d.vec4f(col, 1);
});

// a bow on top of each parcel: two loops lit along their tops and darker inside, and a knot
const bowVert = tgpu.vertexFn({ in: { vid: d.builtin.vertexIndex, iid: d.builtin.instanceIndex }, out: { pos: d.builtin.position, xy: d.vec2f, id: d.f32 } })((i) => {
  'use gpu';
  const Fr = giftL.$.F;
  const bw = giftL.$.bow[i.iid * 3];
  const uv = corner(i.vid);
  const pad = 3.2 * bw.z;
  const X = bw.x + uv.x * pad;
  const Y = bw.y + uv.y * pad;
  const q = clip(X, Y, Fr.view.x, Fr.view.y, Fr.fit.x, Fr.fit.y);
  return { pos: d.vec4f(q.x, q.y, 0.25, 1), xy: d.vec2f(X, Y), id: d.f32(i.iid) };
});
const bowFrag = tgpu.fragmentFn({ in: { pos: d.builtin.position, xy: d.vec2f, id: d.f32 }, out: d.vec4f })((i) => {
  'use gpu';
  const b = d.u32(std.round(i.id));
  const bw = giftL.$.bow[b * 3];
  const ribbon = giftL.$.bow[b * 3 + 1].xyz;
  const E = giftL.$.bow[b * 3 + 2].xyz;
  const sc = bw.z;
  const al = d.vec2f(std.cos(bw.w), std.sin(bw.w));
  let acc = d.f32(0);
  let col = d.vec3f(0, 0, 0);
  for (let k = 0; k < 2; k++) {
    let sg = d.f32(-1);
    if (k === 1) { sg = 1; }
    const lx = bw.x + sg * al.x * 1.3 * sc;
    const ly = bw.y - 0.7 * sc + sg * al.y * 1.3 * sc;
    const a = bw.w - sg * 0.314;
    const ca = std.cos(a);
    const sa = std.sin(a);
    const ex = ((i.xy.x - lx) * ca + (i.xy.y - ly) * sa) / (1.45 * sc);
    const ey = (-(i.xy.x - lx) * sa + (i.xy.y - ly) * ca) / (0.85 * sc);
    const rr = std.sqrt(ex * ex + ey * ey);
    const mk = std.clamp((1 - rr) * 0.85 * sc * 3 + 0.5, 0, 1);
    const shade = 0.55 + 0.6 * S01(-ey * 0.8 + 0.3) * (0.6 + 0.4 * rr);
    col = std.mix(col, ribbon.mul(E).mul(shade), mk);
    acc = std.max(acc, mk);
  }
  const kx = i.xy.x - bw.x;
  const ky = i.xy.y - (bw.y - 0.5 * sc);
  const km = std.clamp((1 - std.sqrt(kx * kx + ky * ky) / (0.55 * sc)) * 0.55 * sc * 3 + 0.5, 0, 1);
  col = std.mix(col, ribbon.mul(E).mul(1.15), km);
  acc = std.max(acc, km);
  if (acc < 0.004) {
    std.discard();
  }
  return d.vec4f(col, acc);
});

// ---- compute kernels (run once, or every frame) ----------------------------------------------------------------------
const needleMoonK = (i: number) => {
  'use gpu';
  const a = prepNL.$.segA[i];
  const b = prepNL.$.segB[i];
  const c = prepNL.$.segC[i];
  const mid = a.xyz.add(b.xyz).mul(0.5);
  const h = moonHit(mid);
  let m = d.f32(0);
  if (h.w > 0) { m = glassAt(h.x, h.y, 0.6) * through12(mid, h.xyz, 0.12); }
  const r = std.sqrt(mid.x * mid.x + mid.z * mid.z);
  let nrm = std.normalize(d.vec3f(mid.x, 0.3 * r + 1, mid.z));
  if (mid.z < -40) { nrm = d.vec3f(0, 0, 1); }
  const facing = std.clamp(-(nrm.x * MX + nrm.y * MY + nrm.z * MZ), 0, 1) * 0.75 + 0.25;
  prepNL.$.segC[i] = d.vec4f(c.xyz, m * facing);
};

const gridK = (i: number) => {
  'use gpu';
  const gy = std.floor(d.f32(i) / GW);
  const gx = d.f32(i) - gy * GW;
  const X = gx * 2 + 1;
  const Y = gy * 2 + 1;
  const sf = surface(X, Y);
  const dir = rayDir(X, Y);
  let n = d.vec3f(0, 0, 1);
  if (sf.y > 0.5 && sf.y < 1.5) { n = d.vec3f(0, 1, 0); }
  if (sf.y > 1.5) { n = d.vec3f(0, -1, 0); }
  const p = d.vec3f(CAMX + dir.x * sf.x, CAMY + dir.y * sf.x, CAMZ + dir.z * sf.x).add(n.mul(0.05));
  for (let c = 0; c < NC; c++) {
    const Lp = gridL.$.Lt.cen[c].xyz;
    const v = Lp.sub(p);
    const dd = std.max(std.length(v), 4);
    const cs = std.max(std.dot(v, n) / dd, 0);
    gridL.$.G[i * NC + d.u32(c)] = (cs / (dd * dd)) * through12(p, Lp, 0.07);
  }
};

const moonK = (i: number) => {
  'use gpu';
  const yy = std.floor(d.f32(i) / DW);
  const xx = d.f32(i) - yy * DW;
  const sf = surface(xx + 0.5, yy + 0.5);
  let m = d.f32(0);
  if (sf.y > 0.5 && sf.y < 1.5) {
    const dir = rayDir(xx + 0.5, yy + 0.5);
    const p = d.vec3f(CAMX + dir.x * sf.x, 0.01, CAMZ + dir.z * sf.x);
    const h = moonHit(p);
    if (h.w > 0) {
      const q = h.xyz;
      let tau = d.f32(0);
      const L = std.length(q.sub(p));
      for (let k = 0; k < 24; k++) {
        const s = (d.f32(k) + 0.5) / 24;
        const pt = std.mix(p, q, s);
        tau = tau + inTree(pt) * (L / 24) * 0.12;
        for (let g = 0; g < 4; g++) {
          const ga = moonL.$.Gf.a[g];
          const gb = moonL.$.Gf.b[g];
          const dx = pt.x - ga.x;
          const dz = pt.z - ga.y;
          const lx = dx * gb.y + dz * gb.z;
          const lz = -dx * gb.z + dz * gb.y;
          if (std.abs(lx) < ga.z / 2 && std.abs(lz) < ga.w / 2 && pt.y > 0 && pt.y < gb.x) { tau = tau + (L / 24) * 3; }
        }
      }
      m = glassAt(q.x, q.y, 0.6) * std.exp(-tau) * -MY;
    }
  }
  moonL.$.M[i] = m;
};

const beamK = (i: number) => {
  'use gpu';
  const yy = std.floor(d.f32(i) / BW);
  const xx = d.f32(i) - yy * BW;
  const X = xx * 3 + 1.5;
  const Y = yy * 3 + 1.5;
  const sf = surface(X, Y);
  const dir = rayDir(X, Y);
  const t0 = std.max((170 - CAMZ) / dir.z, 0);
  const dt = (sf.x - t0) / 48;
  let acc = d.f32(0);
  let tau = d.f32(0);
  for (let k = 0; k < 48; k++) {
    const tt = t0 + (d.f32(k) + 0.5) * dt;
    const s = d.vec3f(CAMX + dir.x * tt, CAMY + dir.y * tt, CAMZ + dir.z * tt);
    const h = moonHit(s);
    if (h.w > 0 && s.y > 0) {
      acc = acc + glassAt(h.x, h.y, 0.5) * through6(s, h.xyz, 0.12) * std.exp(-tau) * dt;
    }
    tau = tau + inTree(s) * dt * 0.25;
  }
  beamL.$.B[i] = acc;
};

const litK = (i: number) => {
  'use gpu';
  const a = litL.$.segA[i];
  const b = litL.$.segB[i];
  const c = litL.$.segC[i];
  const mid = a.xyz.add(b.xyz).mul(0.5);
  const i0 = litL.$.kIdx[i * 2];
  const i1 = litL.$.kIdx[i * 2 + 1];
  const w0 = litL.$.kW[i * 2];
  const w1 = litL.$.kW[i * 2 + 1];
  let I = litL.$.srcL[i0.x].xyz.mul(w0.x);
  I = I.add(litL.$.srcL[i0.y].xyz.mul(w0.y));
  I = I.add(litL.$.srcL[i0.z].xyz.mul(w0.z));
  I = I.add(litL.$.srcL[i0.w].xyz.mul(w0.w));
  I = I.add(litL.$.srcL[i1.x].xyz.mul(w1.x));
  I = I.add(litL.$.srcL[i1.y].xyz.mul(w1.y));
  I = I.add(litL.$.srcL[i1.z].xyz.mul(w1.z));
  I = I.add(litL.$.srcL[i1.w].xyz.mul(w1.w));
  const ti = litL.$.tail[i * 2];
  const tw = litL.$.tail[i * 2 + 1];
  I = I.add(litL.$.Lt.cl[d.u32(ti.x)].xyz.mul(tw.x));
  I = I.add(litL.$.Lt.cl[d.u32(ti.y)].xyz.mul(tw.y));
  I = I.add(litL.$.Lt.cl[d.u32(ti.z)].xyz.mul(tw.z));
  I = I.add(litL.$.Lt.cl[d.u32(ti.w)].xyz.mul(tw.w));
  const sv = mid.sub(d.vec3f(SX, SY, SZ));
  const s2 = std.dot(sv, sv);
  I = I.add(litL.$.F.star.xyz.mul(2.4 * (std.exp(-s2 / 50) + 0.05 / (1 + s2 / 100))));
  const ao = b.w;
  let colr = c.xyz.mul(I.mul(GN).add(MOON_N.mul(c.w)).add(AMB_N)).mul(ao);
  const mx = std.max(I.x, std.max(I.y, I.z));
  colr = colr.add(d.vec3f(1, 0.85, 0.55).mul(std.max(mx - 0.8, 0) * 0.12 * ao));
  litL.$.col[i] = d.vec4f(colr, 1);
};

const eK = (i: number) => {
  'use gpu';
  let e = d.vec3f(0, 0, 0);
  for (let c = 0; c < NC; c++) {
    e = e.add(eL.$.Lt.cl[c].xyz.mul(eL.$.G[i * NC + d.u32(c)]));
  }
  eL.$.E[i] = d.vec4f(e, 0);
};

const tailK = (i: number) => {
  'use gpu';
  const mid = tailL.$.segA[i].xyz.add(tailL.$.segB[i].xyz).mul(0.5);
  let i0 = d.f32(0);
  let i1 = d.f32(0);
  let i2 = d.f32(0);
  let i3 = d.f32(0);
  let w0 = d.f32(0);
  let w1 = d.f32(0);
  let w2 = d.f32(0);
  let w3 = d.f32(0);
  for (let k = 0; k < NC - 1; k++) {
    const dv = mid.sub(tailL.$.Lt.cen[k].xyz);
    const w = TAIL / (1 + std.dot(dv, dv) / 36);
    const kf = d.f32(k);
    if (w > w3) {
      if (w > w0) { i3 = i2; w3 = w2; i2 = i1; w2 = w1; i1 = i0; w1 = w0; i0 = kf; w0 = w; }
      else if (w > w1) { i3 = i2; w3 = w2; i2 = i1; w2 = w1; i1 = kf; w1 = w; }
      else if (w > w2) { i3 = i2; w3 = w2; i2 = kf; w2 = w; }
      else { i3 = kf; w3 = w; }
    }
  }
  tailL.$.tail[i * 2] = d.vec4f(i0, i1, i2, i3);
  tailL.$.tail[i * 2 + 1] = d.vec4f(w0, w1, w2, w3);
};

// ---- the finish -------------------------------------------------------------------------------------------------------
const postVert = tgpu.vertexFn({ in: { vid: d.builtin.vertexIndex }, out: { pos: d.builtin.position, uv: d.vec2f } })((i) => {
  'use gpu';
  const p = fullTri(i.vid);
  return { pos: d.vec4f(p.x, p.y, 0, 1), uv: d.vec2f(p.x * 0.5 + 0.5, 0.5 - p.y * 0.5) };
});
const brightFrag = tgpu.fragmentFn({ in: { pos: d.builtin.position, uv: d.vec2f }, out: d.vec4f })((i) => {
  'use gpu';
  const c = std.textureSampleLevel(postL.$.src, postL.$.smp, i.uv, 0).xyz;
  return d.vec4f(std.max(c.sub(d.vec3f(0.6, 0.6, 0.6)), d.vec3f(0, 0, 0)), 1);
});
const copyFrag = tgpu.fragmentFn({ in: { pos: d.builtin.position, uv: d.vec2f }, out: d.vec4f })((i) => {
  'use gpu';
  return std.textureSampleLevel(postL.$.src, postL.$.smp, i.uv, 0);
});
const blur = (horizontal: boolean) =>
  tgpu.fragmentFn({ in: { pos: d.builtin.position, uv: d.vec2f }, out: d.vec4f })((i) => {
    'use gpu';
    const size = std.textureDimensions(postL.$.src);
    let step = d.vec2f(0, 1 / d.f32(size.y));
    if (horizontal) { step = d.vec2f(1 / d.f32(size.x), 0); }
    let acc = d.vec3f(0, 0, 0);
    let wsum = d.f32(0);
    for (let k = -6; k <= 6; k++) {
      const w = std.exp(-(d.f32(k) * d.f32(k)) / 8);
      acc = acc.add(std.textureSampleLevel(postL.$.src, postL.$.smp, i.uv.add(step.mul(d.f32(k))), 0).xyz.mul(w));
      wsum = wsum + w;
    }
    return d.vec4f(acc.mul(1 / wsum), 1);
  });
const compFrag = tgpu.fragmentFn({ in: { pos: d.builtin.position, uv: d.vec2f }, out: d.vec4f })((i) => {
  'use gpu';
  const Fr = compL.$.F;
  const hdr = std.textureSampleLevel(compL.$.hdr, compL.$.smp, i.uv, 0).xyz;
  const b1 = std.textureSampleLevel(compL.$.b1, compL.$.smp, i.uv, 0).xyz;
  const b2 = std.textureSampleLevel(compL.$.b2, compL.$.smp, i.uv, 0).xyz;
  const lin = hdr.add(b1.mul(0.28)).add(b2.mul(0.16));
  const c = filmCurve(lin.mul(EXPO));
  const cx = (i.uv.x - 0.5) * 2;
  const cy = (i.uv.y - 0.46) * 2;
  const r = std.clamp(std.sqrt(cx * cx + cy * cy) / 1.25, 0, 1);
  const vig = 1 - 0.3 * std.pow(r, 2.2);
  const g = (hash12(i.pos.xy.add(d.vec2f(Fr.misc.y, Fr.misc.y * 0.37))) - 0.5) * 0.035;
  return d.vec4f(toSrgb(c.x) * vig + g, toSrgb(c.y) * vig + g, toSrgb(c.z) * vig + g, 1);
});

// ---- the renderer -------------------------------------------------------------------------------------------------------
export class Renderer {
  private dev: GPUDevice; private S: Scene;
  readonly frame; private lights; private gifts;
  private srcL; private fLight; private bowBuf;
  private gLit; private gE; private gRoom; private gTree; private gBaub; private gGift;
  private lit; private eStep;
  private room; private snow; private refl; private needles; private bulbs; private halosNear; private halosFar; private star; private starGlow;
  private baubles; private caps; private giftP; private bows;
  private bright; private copy; private blurH; private blurV; private comp;
  private tex: { w: number; h: number; msaa: GPUTexture; depth: GPUTexture; hdr: any; b1a: any; b1b: any; b2a: any; b2b: any; groups: any } | null = null;
  private smp;
  beamScale = 1;
  private frameNo = 0;
  skip = new Set<string>();   // debugging: passes to leave out (-skip halo,refl,bloom,needles,room,lit)
  ready: Promise<void>;

  constructor(private root: TgpuRoot, private format: GPUTextureFormat, S: Scene, private rs = 1) {
    this.S = S; this.dev = root.device; const dev = this.dev;
    const fill = (n: number, data: Float32Array) => {
      const buf = root.createBuffer(arr4(n)).$usage('storage');
      dev.queue.writeBuffer(root.unwrap(buf), 0, data as Float32Array<ArrayBuffer>);
      return buf;
    };
    const fillU = (n: number, data: Uint32Array) => {
      const buf = root.createBuffer(arr4u(n)).$usage('storage');
      dev.queue.writeBuffer(root.unwrap(buf), 0, data as Uint32Array<ArrayBuffer>);
      return buf;
    };
    this.frame = root.createBuffer(Frame).$usage('uniform');
    this.lights = root.createBuffer(Lights).$usage('uniform');
    this.gifts = root.createBuffer(Gifts).$usage('uniform');
    const ga = new Float32Array(16), gb = new Float32Array(16);
    // parcel boxes for the floor's contact shadows and the moon map (x, z, w, d; h, cos, sin)
    const GIFT = [[-17, 27, 12, 10, 8.5, 18], [-3.5, 36, 9, 8, 5.5, -12], [11, 29, 10.5, 10.5, 11.5, 28], [25.5, 20, 8, 8, 6.5, -24]];
    GIFT.forEach(([x, z, w, dd, h, turn], k) => {
      ga.set([x, z, w, dd], k * 4); gb.set([h, Math.cos((turn * Math.PI) / 180), Math.sin((turn * Math.PI) / 180), 0], k * 4);
    });
    dev.queue.writeBuffer(root.unwrap(this.gifts), 0, new Float32Array([...ga, ...gb]));
    const cenData = new Float32Array(NC * 8); cenData.set(S.cen, 0);
    dev.queue.writeBuffer(root.unwrap(this.lights), 0, cenData);

    const segA = fill(S.N, S.segA), segB = fill(S.N, S.segB);
    const segC = root.createBuffer(arr4(S.N)).$usage('storage');
    dev.queue.writeBuffer(root.unwrap(segC), 0, S.segC as Float32Array<ArrayBuffer>);
    const kIdx = fillU(S.N * 2, S.kIdx), kW = fill(S.N * 2, S.kW);
    this.srcL = root.createBuffer(arr4(S.NS)).$usage('storage');
    const src = fill(S.NS, S.src);
    const srcXData = new Float32Array(S.NS * 4); S.srcAng.forEach((a, k) => (srcXData[k * 4] = a));
    const srcX = fill(S.NS, srcXData);
    const col = root.createBuffer(arr4(S.N)).$usage('storage');
    const tail = root.createBuffer(arr4(S.N * 2)).$usage('storage');
    const G = root.createBuffer(arrf(GW * GH * NC)).$usage('storage');
    const E = root.createBuffer(arr4(GW * GH)).$usage('storage');
    const M = root.createBuffer(arrf(DW * DH)).$usage('storage');
    const Bm = root.createBuffer(arrf(BW * BH)).$usage('storage');
    const flakes = new Float32Array(NFLAKE * 4);
    for (let k = 0; k < NFLAKE; k++) {
      const r = Math.random();
      flakes.set([Math.random(), Math.random(), r < 0.45 ? 0 : r < 0.8 ? 1 : 2, 2.5 + Math.random() * 2.5], k * 4);
    }
    const flake = fill(NFLAKE, flakes);
    const baub = fill(S.NBA, S.baub), binfo = fill(S.NBA, S.binfo), bout = fill(S.NBA, S.bout), bwin = fill(S.NBA, S.bwin);
    const blIdx = fillU(S.NBA * 2, S.blIdx), blDir = fill(S.NBA * 8, S.blDir);
    // parcels: per face its corners, ribbon bands, paper and ribbon colours; then its size along s and t, which, top?
    const nf = S.faces.length, geo = new Float32Array(nf * 7 * 4), finfo = new Float32Array(nf * 4);
    S.faces.forEach((f, k) => {
      f.corners.forEach((c, j) => geo.set([c[0], c[1], c[2], 0], (k * 7 + j) * 4));
      const b0 = f.bands[0] ?? [-1, 0], b1 = f.bands[1] ?? [-1, 0];
      geo.set([b0[0], b0[1], b1[0], b1[1]], (k * 7 + 4) * 4);
      geo.set([f.paper[0], f.paper[1], f.paper[2], 0], (k * 7 + 5) * 4);
      geo.set([f.ribbon[0], f.ribbon[1], f.ribbon[2], 0], (k * 7 + 6) * 4);
      finfo.set([f.sl, f.tl, f.kind, f.top ? 1 : 0], k * 4);
    });
    const fGeo = fill(nf * 7, geo), fInfo = fill(nf, finfo);
    this.fLight = root.createBuffer(arr4(nf * 9)).$usage('storage');
    this.bowBuf = root.createBuffer(arr4(S.bows.length * 3)).$usage('storage');

    const gPrepN = root.createBindGroup(prepNL, { segA, segB, segC });
    this.gLit = root.createBindGroup(litL, { F: this.frame, Lt: this.lights, segA, segB, segC, kIdx, kW, srcL: this.srcL, col, tail });
    const gTail = root.createBindGroup(tailL, { Lt: this.lights, segA, segB, tail });
    const gGrid = root.createBindGroup(gridL, { Lt: this.lights, G });
    this.gE = root.createBindGroup(eL, { Lt: this.lights, G, E });
    const gMoon = root.createBindGroup(moonL, { Gf: this.gifts, M });
    const gBeam = root.createBindGroup(beamL, { B: Bm });
    this.gRoom = root.createBindGroup(roomL, { F: this.frame, Gf: this.gifts, E, M, B: Bm, flake, src, srcL: this.srcL });
    this.gTree = root.createBindGroup(treeL, { F: this.frame, segA, segB, col, src, srcL: this.srcL, srcX });
    this.gBaub = root.createBindGroup(baubL, { F: this.frame, baub, binfo, bout, bwin, blIdx, blDir, srcL: this.srcL });
    this.gGift = root.createBindGroup(giftL, { F: this.frame, fGeo, fInfo, fLight: this.fLight, bow: this.bowBuf });

    // ---- once: the moon on each needle, the room's light grid, the moonlight on the floor, the beam ----
    const needleMoon = root.createGuardedComputePipeline((i) => {
      'use gpu';
      needleMoonK(i);
    }).with(gPrepN);
    const gridPrep = root.createGuardedComputePipeline((i) => {
      'use gpu';
      gridK(i);
    }).with(gGrid);
    const moonPrep = root.createGuardedComputePipeline((i) => {
      'use gpu';
      moonK(i);
    }).with(gMoon);
    const beamPrep = root.createGuardedComputePipeline((i) => {
      'use gpu';
      beamK(i);
    }).with(gBeam);
    root.createGuardedComputePipeline((i) => {
      'use gpu';
      tailK(i);
    }).with(gTail).dispatchThreads(S.N);
    needleMoon.dispatchThreads(S.N);
    gridPrep.dispatchThreads(GW * GH);
    moonPrep.dispatchThreads(DW * DH);
    beamPrep.dispatchThreads(BW * BH);
    // the beam: blurred a little and scaled so its brightest is 1
    this.ready = (async () => {
      const raw = await Bm.read();
      const weights = [0, 1, 2, 3].map((k) => Math.exp(-k * k / 18));
      const blurBeam = (input: ArrayLike<number>, axis: number) => {
        const out = new Float32Array(BW * BH);
        for (let y = 0; y < BH; y++) for (let x = 0; x < BW; x++) {
          const p = axis === 1 ? x : y, end = axis === 1 ? BW : BH;
          const i = y * BW + x;
          let sum = 0, weight = 0;
          for (let k = Math.max(-3, -p); k <= Math.min(3, end - 1 - p); k++) {
            const w = weights[Math.abs(k)];
            sum += input[i + k * axis] * w;
            weight += w;
          }
          out[i] = sum / weight;
        }
        return out;
      };
      const out = blurBeam(blurBeam(raw, 1), BW);
      let mx = 1e-9; for (const q of out) mx = Math.max(mx, q);
      for (let k = 0; k < out.length; k++) out[k] /= mx;
      dev.queue.writeBuffer(root.unwrap(Bm), 0, out);
    })();

    // ---- every frame ----
    this.lit = root.createComputePipeline({ compute: kern(litK, S.N) }).with(this.gLit);
    this.eStep = root.createComputePipeline({ compute: kern(eK, GW * GH) }).with(this.gE);

    const ms = { count: SAMPLES };
    const hdrF = 'rgba16float' as const;
    const dWrite = { format: 'depth24plus' as const, depthWriteEnabled: true, depthCompare: 'less' as const };
    const dTest = { format: 'depth24plus' as const, depthWriteEnabled: false, depthCompare: 'less' as const };
    const dNone = { format: 'depth24plus' as const, depthWriteEnabled: false, depthCompare: 'always' as const };
    const add: GPUBlendState = { color: { srcFactor: 'one', dstFactor: 'one', operation: 'add' }, alpha: { srcFactor: 'zero', dstFactor: 'one', operation: 'add' } };
    const over: GPUBlendState = { color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha', operation: 'add' }, alpha: { srcFactor: 'zero', dstFactor: 'one', operation: 'add' } };
    const P = (vertex: any, fragment: any, depth: any, blend?: GPUBlendState) =>
      root.createRenderPipeline({ vertex, fragment, targets: blend ? { format: hdrF, blend } : { format: hdrF }, depthStencil: depth, multisample: ms });
    this.room = P(roomVert, roomFrag, dNone).with(this.gRoom);
    this.snow = P(snowVert, snowFrag, dNone, add).with(this.gRoom);
    this.refl = P(reflVert, reflFrag, dNone, add).with(this.gRoom);
    this.needles = P(needleVert, opaqueFrag, dWrite).with(this.gTree);
    this.bulbs = P(bulbVert, opaqueFrag, dWrite).with(this.gTree);
    this.halosNear = P(haloVert, glowFrag, dTest, add).with(this.gTree);
    this.halosFar = P(haloVert, glowFrag, dNone, add).with(this.gTree);
    this.star = P(starVert, opaqueFrag, dNone).with(this.gTree);
    this.starGlow = P(starGlowVert, glowFrag, dNone, add).with(this.gTree);
    this.baubles = root.createRenderPipeline({ vertex: baubVert, fragment: baubFrag, targets: { col: { format: hdrF } }, depthStencil: dWrite, multisample: ms }).with(this.gBaub);   // named: the output also writes depth
    this.caps = P(capVert, capFrag, dWrite).with(this.gBaub);
    this.giftP = P(giftVert, giftFrag, dWrite).with(this.gGift);
    this.bows = P(bowVert, bowFrag, dTest, over).with(this.gGift);
    const Q = (fragment: any, format: GPUTextureFormat) => root.createRenderPipeline({ vertex: postVert, fragment, targets: { format } });
    this.bright = Q(brightFrag, hdrF); this.copy = Q(copyFrag, hdrF);
    this.blurH = Q(blur(true), hdrF); this.blurV = Q(blur(false), hdrF);
    this.comp = Q(compFrag, format);
    this.smp = root.createSampler({ magFilter: 'linear', minFilter: 'linear', addressModeU: 'clamp-to-edge', addressModeV: 'clamp-to-edge' });
  }

  private targets(w: number, h: number, ptW: number, ptH: number) {
    if (this.tex && this.tex.w === w && this.tex.h === h) return this.tex;
    this.destroy();
    const root = this.root, dev = this.dev;
    const msaa = dev.createTexture({ size: [w, h], format: 'rgba16float', sampleCount: SAMPLES, usage: GPUTextureUsage.RENDER_ATTACHMENT });
    const depth = dev.createTexture({ size: [w, h], format: 'depth24plus', sampleCount: SAMPLES, usage: GPUTextureUsage.RENDER_ATTACHMENT });
    const mk = (tw: number, th: number) => root.createTexture({ size: [Math.max(1, tw), Math.max(1, th)], format: 'rgba16float' }).$usage('sampled', 'render');
    const hdr = mk(w, h), b1a = mk(ptW / 2, ptH / 2), b1b = mk(ptW / 2, ptH / 2), b2a = mk(ptW / 8, ptH / 8), b2b = mk(ptW / 8, ptH / 8);
    const G = (src: any) => root.createBindGroup(postL, { src, smp: this.smp });
    const groups = {
      hdr: G(hdr), b1a: G(b1a), b1b: G(b1b), b2a: G(b2a), b2b: G(b2b),
      comp: root.createBindGroup(compL, { F: this.frame, hdr, b1: b1a, b2: b2a, smp: this.smp }),
    };
    this.tex = { w, h, msaa, depth, hdr, b1a, b1b, b2a, b2b, groups };
    return this.tex;
  }

  /** f: the frame's uniforms; srcL: each bulb's light (rgb) and level; cl: each light group's light; faceL/bowL: the parcels' light */
  draw(target: GPUTexture, f: FrameIn, srcL: Float32Array, cl: Float32Array, faceL: Float32Array, bowL: Float32Array) {
    const dev = this.dev, root = this.root, S = this.S;
    const ptW = Math.round(f.view.x), ptH = Math.round(f.view.y);
    const T = this.targets(Math.round(target.width * this.rs), Math.round(target.height * this.rs), ptW, ptH);
    this.frame.write(f);
    dev.queue.writeBuffer(root.unwrap(this.srcL), 0, srcL as Float32Array<ArrayBuffer>);
    dev.queue.writeBuffer(root.unwrap(this.lights), NC * 16, cl as Float32Array<ArrayBuffer>);
    dev.queue.writeBuffer(root.unwrap(this.fLight), 0, faceL as Float32Array<ArrayBuffer>);
    dev.queue.writeBuffer(root.unwrap(this.bowBuf), 0, bowL as Float32Array<ArrayBuffer>);
    const k = this.skip;
    const enc = dev.createCommandEncoder();
    if (!k.has('lit')) this.lit.with(enc).dispatchWorkgroups(Math.ceil(S.N / LIGHT_GROUP_SIZE));
    if (!k.has('room') && this.frameNo++ % 2 === 0) this.eStep.with(enc).dispatchWorkgroups(Math.ceil(GW * GH / LIGHT_GROUP_SIZE));
    const pass = enc.beginRenderPass({
      colorAttachments: [{ view: T.msaa.createView(), resolveTarget: (root.unwrap(T.hdr) as unknown as GPUTexture).createView(), loadOp: 'clear', storeOp: 'discard', clearValue: [0, 0, 0, 1] }],
      depthStencilAttachment: { view: T.depth.createView(), depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: 'discard' },
    });
    if (!k.has('room')) this.room.with(pass).draw(3);
    this.snow.with(pass).draw(6, NFLAKE);
    if (!k.has('refl')) this.refl.with(pass).draw(6, S.NS);
    if (!k.has('needles')) this.needles.with(pass).draw(6, S.N);
    this.bulbs.with(pass).draw(24, S.NS);
    this.baubles.with(pass).draw(72, S.NBA);
    this.caps.with(pass).draw(6, S.NBA);
    this.giftP.with(pass).draw(6, S.faces.length);
    this.bows.with(pass).draw(6, S.bows.length);
    this.star.with(pass).draw(30);
    if (!k.has('halo')) this.halosNear.with(pass).draw(6, S.NS);
    if (!k.has('halo')) this.halosFar.with(pass).draw(6, S.NS, 0, S.NS);              // the widest glow is left to the bloom
    this.starGlow.with(pass).draw(6, 3);
    pass.end();
    // bloom: the bright parts at one pixel a point, blurred; again at a quarter of that, blurred wider
    const run = (pipe: any, group: any, dst: any) => {
      const p = enc.beginRenderPass({ colorAttachments: [{ view: (root.unwrap(dst) as unknown as GPUTexture).createView(), loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 1] }] });
      pipe.with(group).with(p).draw(3); p.end();
    };
    if (!k.has('bloom')) {
    run(this.bright, T.groups.hdr, T.b1a);
    run(this.blurH, T.groups.b1a, T.b1b);
    run(this.blurV, T.groups.b1b, T.b1a);
    run(this.copy, T.groups.b1a, T.b2a);
    run(this.blurH, T.groups.b2a, T.b2b);
    run(this.blurV, T.groups.b2b, T.b2a);
    }
    const fin = enc.beginRenderPass({ colorAttachments: [{ view: target.createView(), loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 1] }] });
    this.comp.with(T.groups.comp).with(fin).draw(3); fin.end();
    dev.queue.submit([enc.finish()]);
  }

  destroy() {
    if (!this.tex) return;
    const { msaa, depth, hdr, b1a, b1b, b2a, b2b } = this.tex;
    for (const texture of [msaa, depth, hdr, b1a, b1b, b2a, b2b]) texture.destroy();
    this.tex = null;
  }
}

/** every shader and kernel, for scripts/check-wgsl.mjs */
export const SHADERS = { roomVert, roomFrag, snowVert, snowFrag, reflVert, reflFrag, needleVert, opaqueFrag, bulbVert, haloVert, glowFrag, starVert, starGlowVert, baubVert, baubFrag, capVert, capFrag, giftVert, giftFrag, bowVert, bowFrag, postVert, brightFrag, copyFrag, blurH: blur(true), blurV: blur(false), compFrag };
const kern = (k: (i: number) => void, count = 0xffffffff) =>
  tgpu.computeFn({ in: { gid: d.builtin.globalInvocationId }, workgroupSize: [LIGHT_GROUP_SIZE] })((input) => {
    'use gpu';
    if (input.gid.x < d.u32(count)) {
      k(input.gid.x);
    }
  });
export const KERNELS = { tailK: kern(tailK), needleMoonK: kern(needleMoonK), gridK: kern(gridK), moonK: kern(moonK), beamK: kern(beamK), litK: kern(litK), eK: kern(eK) };
