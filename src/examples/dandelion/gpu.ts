// Dandelion: a seed head (a "clock") in a meadow at the end of the day, the sun low behind it. Each seed is an achene
// with a long beak and, at its tip, a parachute (pappus) of a hundred hairs; lit from behind, the hairs glow. Blow on it
// (drag), and the seeds the wind pulls hardest let go and drift away; in damp air the parachutes close.
//  Computed, per hair on the GPU (100 to a seed, all of them drawn): where it lies, from its seed's place and turn and
//  how far its parachute is open; how much light a thin translucent fibre sends towards the eye from the sun behind it
//  (the cone a fibre scatters into, and the forward lobe of the light that goes through it); the head's own shadow (the
//  dark core of achenes, and the light lost on its way through the hairs nearer the sun); how wide a hair is on the
//  screen (16 µm: a third of a pixel, so it is drawn as coverage) and how much the lens spreads it at its depth (the
//  circle of confusion of a lens focused on the head).
//  Computed, on the CPU, at 1/25 of real speed (as a macro high-speed camera would show it: at real speed a falling
//  seed crosses this picture in a third of a second): the air (a breeze, the puff of a drag, and eddies the wind carries
//  along); how hard it pulls each seed on the head, along its stalk and across it, against that seed's own hold, so the
//  downwind side lets go first and the upwind side, pressed in, last; each free seed's flight (its parachute's drag,
//  which in still air settles it at 39.1 cm/s, Cummins et al. 2018; less open, less drag) and its turn (the parachute
//  trails the achene, as a shuttlecock's feathers trail its cork); the head nodding on its stalk; the seeds sorted far
//  to near, so the translucent hairs draw back to front.
//  Drawn: the meadow beyond (out of focus: its colours, the glints on the grass as discs, the cat's eyes the lens's rim
//  makes of them towards the corners), the sun's glare and the mist's glow, the stalk's curve and stiffness, the seeds'
//  place on the head; and how fast damp air closes a parachute (it takes tens of minutes, Seale et al. 2022; here a
//  couple of seconds).
import { d, std, tgpu, type TgpuRoot } from 'typegpu';
import { Bloom } from './bloom';
import { Finish } from './finish';
import { hash12, postVert, vnoise } from './post';

// the seed (mm): the receptacle's radius, the achene (length, radius), the beak (length, radius), a hair (length,
// radius: 16.3 µm across, Cummins et al. 2018), hairs to a seed (about 100; a parachute opens to 13.8 mm)
const RREC = 3.0, LA = 3.4, RA = 0.42, LB = 8.5, RB = 0.035, LP = 7.2, RP = 0.0082, NB = 100;
const K = NB + 2;                       // parts to a seed: the achene, the beak, the hairs
const MAXS = 512, MAXX = 32, XBASE = MAXS * K;
const DPH = (2 * Math.PI) / NB;
const KAPPA = 0.018;                    // per mm: light lost on its way through the hairs of the head
const TH0 = 0.0962914;                  // tan(5.5°): the Kit poster's lens; the meadow, the glare and the mist are laid out
                                        // in its picture heights, so a wider lens sees more of them, each as large

const Uni = d.struct({
  camP: d.vec4f,   // eye (mm), tan(half the vertical field)
  camF: d.vec4f,   // forward, aspect
  camR: d.vec4f,   // right, distance in focus (mm)
  camU: d.vec4f,   // up, the lens's blur: circle of confusion (px across) per unit of |z - focus| / z
  sun: d.vec4f,    // towards the sun, -
  sunC: d.vec4f,   // the sun's colour and strength, how large the out-of-focus glints are (1: the poster's)
  sky: d.vec4f,    // the sky's fill, how much of the head's hairs are still on it (0..1)
  size: d.vec4f,   // target width, height (px), time (s), the achenes' ball (mm: shades the hairs in front of it)
  head: d.vec4f,   // the head's centre (mm), the clock's radius (mm)
  sunUv: d.vec4f,  // where the sun is on the picture (uv; it may be off it), glare, how damp the air is (0..1)
});
// a seed: o = the achene's foot (mm), its roll; a = its axis (achene to parachute), the hairs' angle from it (rad);
// c = size, random, how far faded in (0..1), -
const Seed = d.struct({ o: d.vec4f, a: d.vec4f, c: d.vec4f });
// another piece (stem, bracts, receptacle): a = one end (mm), radius; b = the other, radius; c = material, random, halo (mm)
const Seg = d.struct({ a: d.vec4f, b: d.vec4f, c: d.vec4f });

const L = tgpu.bindGroupLayout({
  U: { uniform: Uni },
  seeds: { storage: d.arrayOf(Seed, MAXS) },
  order: { storage: d.arrayOf(d.u32, MAXS) },
  xs: { storage: d.arrayOf(Seg, MAXX) },
});

/** a point (mm) on the screen: x, y (px), distance along the view (mm), pixels a mm there */
const proj = tgpu.fn([d.vec3f], d.vec4f)((p) => {
  'use gpu';
  const U = L.$.U;
  const q = p.sub(U.camP.xyz);
  const z = std.max(std.dot(q, U.camF.xyz), 1);
  const th = U.camP.w;
  const nx = std.dot(q, U.camR.xyz) / (z * th * U.camF.w);
  const ny = std.dot(q, U.camU.xyz) / (z * th);
  return d.vec4f((nx * 0.5 + 0.5) * U.size.x, (0.5 - ny * 0.5) * U.size.y, z, U.size.y / (2 * z * th));
});

/** the blur at a distance (mm) as a Gaussian's sigma (px): the circle of confusion (a disc: sigma = diameter / 4),
 *  with half a pixel for the pixel itself */
const sigmaAt = tgpu.fn([d.f32], d.f32)((z) => {
  'use gpu';
  const U = L.$.U;
  const c = (U.camU.w * std.abs(z - U.camR.w)) / z;
  return std.sqrt(0.25 + c * c * 0.0625);
});

/** the light that shines through to a point (mm) from the sun: past the achenes' core, and through the hairs between */
const sunVis = tgpu.fn([d.vec3f], d.f32)((p) => {
  'use gpu';
  const U = L.$.U;
  const Ls = U.sun.xyz;
  const oc = U.head.xyz.sub(p);
  const tca = std.dot(oc, Ls);
  const d2 = std.max(std.dot(oc, oc) - tca * tca, 0);
  let vis = d.f32(1);
  if (tca > 0) { vis = std.mix(0.4, 1, std.smoothstep(U.size.w * 0.55, U.size.w * 1.3, std.sqrt(d2))); }
  const R = U.head.w;
  const disc = R * R - d2;
  let path = d.f32(0);
  if (disc > 0) {
    const hc = std.sqrt(disc);
    path = std.max(tca + hc, 0) - std.max(tca - hc, 0);
  }
  return vis * std.exp(-path * KAPPA * U.sky.w);
});

/** a thin translucent fibre (tangent T) seen from V, lit from Ls: the cone a fibre scatters light into (the angle to
 *  its axis kept), and the forward lobe of what goes through it, plus a little that its surface reflects */
const fibre = tgpu.fn([d.vec3f, d.vec3f, d.vec3f], d.f32)((T, V, Ls) => {
  'use gpu';
  const sI = std.dot(Ls, T);
  const sR = std.dot(V, T);
  const cone = sI + sR;
  const M = std.exp((-cone * cone) / 0.08);
  const lp = Ls.sub(T.mul(sI));
  const vp = V.sub(T.mul(sR));
  const cphi = std.dot(lp, vp) / std.sqrt(std.max(std.dot(lp, lp) * std.dot(vp, vp), 0.000001));
  const tt = std.exp(-(1 + cphi) * 2.6);
  const rr = std.sqrt(std.max(0.5 + 0.5 * cphi, 0));
  const cI = std.sqrt(std.max(1 - sI * sI, 0));
  return M * (2.4 * tt + 0.22 * rr) * cI;
});

const segVert = tgpu.vertexFn({
  in: { vid: d.builtin.vertexIndex, iid: d.builtin.instanceIndex },
  out: { pos: d.builtin.position, q: d.vec4f, w: d.vec4f, wp: d.vec3f, tn: d.vec3f, bw: d.vec3f, fd: d.f32, lt: d.f32 },
})((i) => {
  'use gpu';
  const U = L.$.U;
  let p0 = d.vec3f();
  let p1 = d.vec3f();
  let r0 = d.f32(0);
  let r1 = d.f32(0);
  let mat = d.f32(0);
  let rnd = d.f32(0);
  let halo = d.f32(0);
  let fd = d.f32(1);
  if (i.iid >= XBASE) {
    const x = L.$.xs[i.iid - XBASE];
    p0 = d.vec3f(x.a.xyz); r0 = x.a.w; p1 = d.vec3f(x.b.xyz); r1 = x.b.w; mat = x.c.x; rnd = x.c.y; halo = x.c.z;
  } else {
    const slot = d.u32(d.f32(i.iid) / K);
    let k = i.iid - slot * K;
    const sd = L.$.seeds[L.$.order[slot]];
    const A = sd.a.xyz;
    // a seed turned away: its hairs first, so its achene draws over them
    if (std.dot(A, U.camF.xyz) > 0) { k = K - 1 - k; }
    const sc = sd.c.x;
    rnd = sd.c.y;
    fd = sd.c.z;
    let h = d.vec3f(0, 1, 0);
    if (std.abs(A.y) > 0.9) { h = d.vec3f(1, 0, 0); }
    const E1 = std.normalize(std.cross(A, h));
    const E2 = std.cross(A, E1);
    const neck = sd.o.xyz.add(A.mul(LA * sc));
    const hub = sd.o.xyz.add(A.mul((LA + LB) * sc));
    if (k === 0) {
      p0 = d.vec3f(sd.o.xyz); p1 = d.vec3f(neck); r0 = RA * sc; r1 = r0; mat = 0;
    } else if (k === 1) {
      p0 = d.vec3f(neck); p1 = d.vec3f(hub); r0 = RB * sc; r1 = RB * sc * 0.7; mat = 1;
    } else {
      const j = d.f32(k - 2);
      const h1 = hash12(d.vec2f(rnd * 311 + 7, j));
      const h2 = hash12(d.vec2f(j * 1.37 + 5, rnd * 173 + 3));
      const h3 = hash12(d.vec2f(j * 0.71 + rnd * 57, 9.1));
      const ph = (j + h1 * 0.8) * DPH + sd.o.w;
      const al = sd.a.w + (h2 - 0.5) * 0.5;
      const D = A.mul(std.cos(al)).add(E1.mul(std.cos(ph) * std.sin(al))).add(E2.mul(std.sin(ph) * std.sin(al)));
      p0 = d.vec3f(hub); p1 = hub.add(D.mul(LP * sc * (0.72 + 0.46 * h3))); r0 = RP; r1 = RP * 0.4; mat = 2;
      rnd = h1;
    }
  }
  // the piece as a band on the screen, as wide as it is plus two and a half sigmas of blur (past that it covers
  // under 1 % of what it does at its middle) and its halo of fine hairs
  const a = proj(p0);
  const b = proj(p1);
  let dir = b.xy.sub(a.xy);
  const len = std.length(dir);
  if (len > 0.0001) { dir = dir.mul(1 / len); } else { dir = d.vec2f(1, 0); }
  const nr = d.vec2f(-dir.y, dir.x);
  let e = d.f32(0);
  let side = d.f32(-1);
  if (i.vid === 1 || i.vid === 4) { e = 1; }
  if (i.vid === 5) { e = 1; side = 1; }
  if (i.vid === 2 || i.vid === 3) { side = 1; }
  const ppm = std.mix(a.w, b.w, e);
  const wt = std.mix(2 * r0 * a.w, 2 * r1 * b.w, e);
  const sg = std.mix(sigmaAt(a.z), sigmaAt(b.z), e);
  const hpx = halo * ppm;
  const hw = wt * 0.5 + 2.5 * sg + hpx;
  const ext = (2 * e - 1) * (wt * 0.5 + 2.5 * sg + hpx);
  const c = std.mix(a.xy, b.xy, e);
  const px = c.add(nr.mul(side * hw)).add(dir.mul(ext));
  // the world direction of +side, for shading round a stalk
  const bw = U.camR.xyz.mul(nr.x).sub(U.camU.xyz.mul(nr.y));
  let tn = p1.sub(p0);
  const tl = std.length(tn);
  if (tl > 0.00001) { tn = tn.mul(1 / tl); } else { tn = d.vec3f(0, 1, 0); }
  // a hair's (or the beak's) light, at this end: what the fibre sends to the eye from the sun, and how much sun gets
  // there. Both change slowly along a hair, so the band takes them from its two ends.
  const wpe = std.mix(p0, p1, e);
  let lt = d.f32(0);
  if (mat > 0.5 && mat < 2.5) { lt = fibre(tn, std.normalize(U.camP.xyz.sub(wpe)), U.sun.xyz) * sunVis(wpe); }
  return {
    pos: d.vec4f(px.x / U.size.x * 2 - 1, 1 - px.y / U.size.y * 2, 0.5, 1),
    q: d.vec4f(side * hw, e * len + ext, len, mat),
    w: d.vec4f(wt, sg, hpx, rnd),
    wp: std.mix(p0, p1, e),
    tn: tn,
    bw: bw,
    fd: fd,
    lt: lt,
  };
});

/** erf, near enough (|error| < 0.0004) */
const erfA = tgpu.fn([d.f32], d.f32)((x) => {
  'use gpu';
  const y = std.clamp(x, -3, 3);
  return std.tanh(y * (1.1283792 + 0.1009 * y * y));
});

/** how much of a pixel a band w wide covers at x from its middle, blurred by a Gaussian of sigma sg */
const cover = tgpu.fn([d.f32, d.f32, d.f32], d.f32)((x, w, sg) => {
  'use gpu';
  const q = 0.70710678 / sg;
  return 0.5 * (erfA((x + 0.5 * w) * q) - erfA((x - 0.5 * w) * q));
});

const segFrag = tgpu.fragmentFn({ in: { q: d.vec4f, w: d.vec4f, wp: d.vec3f, tn: d.vec3f, bw: d.vec3f, fd: d.f32, lt: d.f32 }, out: d.vec4f })((i) => {
  'use gpu';
  const U = L.$.U;
  const s = i.q.x;
  const along = i.q.y;
  const len = i.q.z;
  const mat = i.q.w;
  const wt = i.w.x;
  const sg = i.w.y;
  const hpx = i.w.z;
  const t = std.clamp(along / std.max(len, 0.0001), 0, 1);
  // the width here: the achene a spindle (round at its foot, drawn out to the beak), a bract a blade
  let tw = wt;
  if (mat < 0.5) { tw = wt * std.sqrt(std.smoothstep(0, 0.16, t)) * (1 - 0.72 * std.smoothstep(0.5, 1, t)); }
  const dx = along - std.clamp(along, 0, len);
  const dist = std.sqrt(s * s + dx * dx);
  const cov = cover(dist, tw, sg);
  const Ls = U.sun.xyz;
  const sunC = U.sunC.xyz;
  let col = d.vec3f();
  let extra = d.vec3f();
  let op = d.f32(1);
  if (mat > 0.5 && mat < 2.5) {
    // a hair or the beak: white, translucent (its light from the band's ends)
    let g = i.lt * U.sun.w * (0.7 + 0.6 * i.w.w);
    if (mat < 1.5) { g = i.lt * U.sun.w * 0.45; }
    col = sunC.mul(g).mul(d.vec3f(1, 0.95, 0.88)).add(U.sky.xyz.mul(0.5));
    op = 0.5;
    if (mat < 1.5) { op = 0.8; }
  } else {
    const V = std.normalize(U.camP.xyz.sub(i.wp));
    const vis = sunVis(i.wp);
    const T = i.tn;
    const fwd = std.max(-std.dot(V, Ls), 0);
    // a stalk, seen round: its normal across the band
    const u = std.clamp(s / std.max(tw * 0.5, 0.0001), -1, 1);
    const vp = std.normalize(V.sub(T.mul(std.dot(V, T))));
    let bp = i.bw.sub(T.mul(std.dot(i.bw, T)));
    bp = std.normalize(bp.sub(vp.mul(std.dot(bp, vp))));
    const N = bp.mul(u).add(vp.mul(std.sqrt(std.max(1 - u * u, 0))));
    const ndl = std.max(std.dot(N, Ls), 0) * vis;
    const amb = U.sky.xyz.mul(0.55 + 0.45 * N.y);
    const edge = std.pow(1 - std.abs(std.dot(N, V)), 3);
    if (mat < 0.5) {
      // the achene: dark olive brown, its fine spines bright at its edge against the sun
      const alb = d.vec3f(0.16, 0.13, 0.08);
      col = alb.mul(sunC.mul(ndl).add(amb.mul(1.6))).add(sunC.mul(edge * 0.12 * fwd * vis));
    } else if (mat < 3.5) {
      // the stem: hollow and pale green; light through its wall, longest where the wall is seen edge on
      const alb = d.vec3f(0.024, 0.048, 0.02);
      const wall = std.min(1 / std.sqrt(std.max(1 - u * u, 0.04)), 5);
      col = alb.mul(sunC.mul(ndl).add(amb)).add(sunC.mul(d.vec3f(0.0026, 0.0058, 0.0014)).mul(std.min(wall, 3) * fwd * fwd * vis));
      // its fine hairs, lit from behind: a fringe outside its edge (along its length only, so the joints don't add up)
      const out = std.max(std.abs(s) - tw * 0.5, 0);
      let fr = std.exp(-(out * out) / std.max(hpx * hpx * 0.3, 0.01)) * std.smoothstep(tw * 0.5 - 1, tw * 0.5 + 1, std.abs(s));
      if (along < 0 || along >= len) { fr = 0; }
      extra = sunC.mul(d.vec3f(0.045, 0.045, 0.03)).mul(fwd * fwd * vis * fr);
    } else if (mat < 4.5) {
      // a bract: a thin green blade, the sun through it
      const alb = d.vec3f(0.03, 0.045, 0.015);
      col = alb.mul(sunC.mul(ndl).add(amb)).add(sunC.mul(d.vec3f(0.004, 0.007, 0.001)).mul(fwd * fwd * vis));
      op = 0.96;
    } else {
      // the receptacle (a ball): pale, pitted where the seeds sat
      const rr = std.clamp(dist / std.max(tw * 0.5, 0.0001), 0, 1);
      const Nb = bp.mul(rr).add(vp.mul(std.sqrt(std.max(1 - rr * rr, 0))));
      const alb = d.vec3f(0.2, 0.17, 0.11);
      col = alb.mul(sunC.mul(std.max(std.dot(Nb, Ls), 0) * vis).add(U.sky.xyz)).add(sunC.mul(std.pow(rr, 6) * 0.2 * fwd));
    }
  }
  return d.vec4f(col.mul(cov).add(extra), cov * op).mul(i.fd);
});

/** one layer of out-of-focus glints (discs), cs across a cell, in the picture's height units */
const glints = tgpu.fn([d.vec2f, d.vec2f, d.f32, d.f32, d.f32, d.f32], d.vec3f)((p, sp, cs, seed, gain, bk) => {
  'use gpu';
  const g = std.floor(p.mul(1 / cs));
  let acc = d.vec3f();
  for (let y = -1; y <= 1; y++) {
    for (let x = -1; x <= 1; x++) {
      const cell = g.add(d.vec2f(d.f32(x), d.f32(y)));
      const h1 = hash12(cell.add(d.vec2f(seed, seed * 0.37)));
      const h2 = hash12(cell.add(d.vec2f(seed + 17.3, 4.1)));
      const h3 = hash12(cell.add(d.vec2f(2.9, seed + 41.9)));
      const c = cell.add(d.vec2f(0.15 + 0.7 * h2, 0.15 + 0.7 * h3)).mul(cs);
      const dsc = std.length(c.sub(sp));
      const band = std.exp(-((c.y - 0.16) * (c.y - 0.16)) / 0.02);
      const dens = 0.03 + 0.8 * std.exp(-dsc / 0.5) + 0.22 * band * std.smoothstep(-0.5, 0.3, c.x);
      if (h1 < dens) {
        const r = cs * (0.26 + 0.2 * h2);
        const q = p.sub(c);
        const dd = std.length(q) / r;
        // the lens's own rim clips the disc towards the corners: a cat's eye
        const lc = std.length(c) / bk;
        const cd = c.mul(1 / std.max(std.length(c), 0.001));
        const k = std.clamp((lc - 0.25) / 0.6, 0, 1);
        const d2 = std.length(q.add(cd.mul(r * 0.55 * k))) / (r * 1.12);
        const es = 0.05;
        const inside = std.smoothstep(1, 1 - es, dd) * std.smoothstep(1, 1 - es, d2);
        const rim = 1 + 0.45 * std.smoothstep(0.55, 0.98, std.max(dd, d2));
        const warm = std.exp(-dsc / 0.6);
        const tint = std.mix(d.vec3f(0.12, 0.42, 0.3), d.vec3f(1, 0.6, 0.22), std.sqrt(warm));
        const br = gain * (0.25 + 0.75 * h3) * (0.08 + 1.8 * warm * warm + 0.2 * band);
        acc = acc.add(tint.mul(inside * rim * br));
      }
    }
  }
  return acc;
});

/** the meadow beyond the head, far out of focus */
const bgFrag = tgpu.fragmentFn({ in: { uv: d.vec2f }, out: d.vec4f })((i) => {
  'use gpu';
  const U = L.$.U;
  const asp = U.camF.w;
  const bk = U.camP.w / TH0;
  const p = d.vec2f((i.uv.x - 0.5) * asp, i.uv.y - 0.5).mul(bk);
  const sp = d.vec2f((U.sunUv.x - 0.5) * asp, U.sunUv.y - 0.5).mul(bk);
  const ds = std.length(p.sub(sp));
  const n1 = vnoise(p.mul(1.4).add(d.vec2f(4.1, 2.3)));
  const n2 = vnoise(p.mul(3.1).add(d.vec2f(1.7, 8.2)));
  // the hedge and the shaded grass: dark warm green; the lit meadow, a band below the middle; warmer towards the sun
  const band = std.exp(-((p.y - 0.16) * (p.y - 0.16)) / 0.03);
  let k = 0.22 * band + 0.95 * std.exp(-ds / 0.55) + 0.14 * n1 + 0.06 * n2;
  k = std.clamp(k, 0, 1.3);
  const shade = d.vec3f(0.006, 0.02, 0.018);
  const lit = d.vec3f(0.07, 0.042, 0.01);
  let col = std.mix(shade, lit, k * k);
  // the grass in front, nearer and darker
  col = col.mul(1 - 0.55 * std.smoothstep(0.1, 0.5, p.y));
  col = col.add(U.sunC.xyz.mul(0.012 * std.exp(-ds / 0.3) + 0.0015 * std.exp(-ds / 1.1)));
  const gk = U.sunC.w;
  col = col.add(glints(p, sp, 0.21 * gk, 3.1, 0.05, bk));
  col = col.add(glints(p, sp, 0.12 * gk, 7.7, 0.08, bk));
  col = col.add(glints(p, sp, 0.065 * gk, 12.3, 0.1, bk));
  return d.vec4f(col, 1);
});

/** the meadow, drawn once (it does not move) and copied in each frame */
const bgL = tgpu.bindGroupLayout({ src: { texture: d.texture2d(d.f32) }, smp: { sampler: 'filtering' } });
const blitFrag = tgpu.fragmentFn({ in: { uv: d.vec2f }, out: d.vec4f })((i) => {
  'use gpu';
  return d.vec4f(std.textureSampleLevel(bgL.$.src, bgL.$.smp, i.uv, 0).xyz, 1);
});

/** damp air: a mist between the head and the meadow, lit by the low sun behind it (brightest round the sun) */
const hazeFrag = tgpu.fragmentFn({ in: { uv: d.vec2f }, out: d.vec4f })((i) => {
  'use gpu';
  const U = L.$.U;
  const asp = U.camF.w;
  const bk = U.camP.w / TH0;
  const p = d.vec2f((i.uv.x - 0.5) * asp, i.uv.y - 0.5).mul(bk);
  const sp = d.vec2f((U.sunUv.x - 0.5) * asp, U.sunUv.y - 0.5).mul(bk);
  const ds = std.length(p.sub(sp));
  const a = U.sunUv.w * 0.45;
  const hz = U.sunC.xyz.mul(0.004 + 0.012 * std.exp(-ds / 1.2) + 0.05 * std.exp(-ds / 0.35)).add(U.sky.xyz.mul(0.25));
  return d.vec4f(hz.mul(a), a);
});

/** the sun's glare in the lens, over everything */
const glareFrag = tgpu.fragmentFn({ in: { uv: d.vec2f }, out: d.vec4f })((i) => {
  'use gpu';
  const U = L.$.U;
  const asp = U.camF.w;
  const bk = U.camP.w / TH0;
  const p = d.vec2f((i.uv.x - 0.5) * asp, i.uv.y - 0.5).mul(bk);
  const sp = d.vec2f((U.sunUv.x - 0.5) * asp, U.sunUv.y - 0.5).mul(bk);
  const ds = std.length(p.sub(sp));
  const g = U.sunUv.z * (0.3 * std.exp(-ds / 0.07) + 0.035 * std.exp(-ds / 0.25) + 0.004 * std.exp(-ds / 0.8));
  return d.vec4f(U.sunC.xyz.mul(g), 0);
});


// ---------------------------------------------------------------------------------------------------------------- CPU
// Every frame touches a few hundred seeds; on the phone (Hermes, no JIT) small arrays made per seed per frame cost more
// than the arithmetic, so the per-frame paths work on plain numbers and reuse their buffers.

type V3 = [number, number, number];
const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a: V3) => Math.sqrt(a[0] * a[0] + a[1] * a[1] + a[2] * a[2]);
const norm = (a: V3): V3 => mul(a, 1 / Math.max(len(a), 1e-9));
// a small seeded random (mulberry32), and a normal one from it
const rng = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const gauss = (R: () => number) => Math.sqrt(-2 * Math.log(Math.max(R(), 1e-9))) * Math.cos(2 * Math.PI * R());
const D2R = Math.PI / 180;

const TS = 1 / 25;                 // the scene runs at 1/25 of real speed
const VT = 391;                    // mm/s: how fast a dry seed falls in still air, parachute open (Cummins et al. 2018)
const GRAV = 9810;                 // mm/s²
const OPEN = 70 * D2R;             // a dry parachute's hairs from its axis, in the air
const HOLD = 1100;                 // mm/s: the wind (weighted by its parachute's drag) that pulls an average seed free
const NHEAD = 180;                 // seeds on a full head
const UP0 = norm([0.1, 1, 0.16]);  // the head's axis, out of its stalk, at rest
const BASE: V3 = [-12, -250, 4];   // where the stalk stands (mm, below the picture)
const SIN_OPEN = Math.sin(OPEN);
/** how much drag a parachute has (to a dry, fully open one) at an angle of its hairs to the axis: its width */
const gain = (open: number) => Math.sin(open) / SIN_OPEN;

interface SeedS {
  st: number;                          // 0 on the head, 1 in the air, 2 on a head being replaced (fading away)
  a0x: number; a0y: number; a0z: number;   // on the head: its direction from the receptacle's centre, the head upright
  hold: number;                        // on the head: the drag-weighted wind (mm/s) that pulls it free
  strain: number;                      // on the head: how long (s) and how far past its hold it has been pulled (it gives at 6 ms)
  cd: number;                          // its parachute's own drag, to an average one's
  ax: number; ay: number; az: number;  // the axis now (achene to parachute)
  hx: number; hy: number; hz: number;  // the parachute's hub (mm)
  vx: number; vy: number; vz: number;  // in the air: velocity (mm/s)
  wx: number; wy: number; wz: number;  // in the air: the axis's turning (rad/s)
  roll: number; spin: number;
  open: number; open0: number;         // the hairs' angle to the axis now; dry, on the head (packed a little closer)
  size: number; rnd: number;
  fade: number; fadeTo: number;        // shown (0..1; below 0: not yet), and where it is going
}

const mkSeed = (st: number, a: V3, hub: V3, open: number, open0: number, size: number, rnd: number, roll: number,
  spin: number, hold: number, cd: number, fade: number): SeedS => ({
  st, a0x: a[0], a0y: a[1], a0z: a[2], hold, strain: 0, cd, ax: a[0], ay: a[1], az: a[2], hx: hub[0], hy: hub[1], hz: hub[2],
  vx: 0, vy: 0, vz: 0, wx: 0, wy: 0, wz: 0, roll, spin, open, open0, size, rnd, fade, fadeTo: 1,
});

// the seeds in the air at the start (mm from the head's centre; + x to the right, + y up, + z towards the eye): where
// the parachute's hub is, the axis (achene to parachute), how far open (deg). The first have only just let go.
const FLY: [number, number, number, number, number, number, number][] = [
  [22, 5, 3, 1, 0.4, 0.1, 62],
  [31, 12, -6, 0.7, 0.7, 0.1, 66],
  [40, 2, 10, 0.4, 0.9, -0.1, 68],
  [49, 15, -12, 0.2, 1, 0.05, 70],
  [58, 7, -35, 0.1, 1, 0, 70],
  [64, 19, -90, 0.06, 1, 0.1, 70],
  [52, 23, -160, 0, 1, 0, 70],
  [76, 13, -260, 0.08, 1, 0, 70],
  [40, -17, 150, 0.15, 0.55, 0.8, 68],
];

interface Wave { kx: number; ky: number; kz: number; ax: number; ay: number; az: number; w: number; ph: number }

export class Dandelion {
  private U; private seedBuf; private orderBuf; private xsBuf; private group; private smp;
  private segPipe; private bgPipe; private blitPipe; private hazePipe; private glarePipe;
  private fin: Finish; private bloom: Bloom;
  private hdr: any = null; private bg: any = null; private bgGroup: any = null; private hdrSize = [0, 0]; private bgDirty = true;
  private seeds: SeedS[] = [];
  private seedData = new Float32Array(MAXS * 12); private orderData = new Uint32Array(MAXS); private xsData = new Float32Array(MAXX * 12);
  private keys = new Float64Array(MAXS); private uData = new Float32Array(40);
  private nx = 0;
  // the head on its stalk: how far the wind has pushed it (mm), how fast it moves, the axis and angle it leans by
  private Dx = 0; private Dy = 0; private Dz = 0; private Dvx = 0; private Dvy = 0; private Dvz = 0;
  private tkx = 1; private tky = 0; private tkz = 0; private tth = 0;
  // the air: its even part now (mm/s); eddies (plane waves, each moving the air across its own direction, so the flow
  // neither gathers nor spreads) carried along with it, how strong they are; time at the scene's speed (s)
  private umx = 0; private umy = 0; private umz = 0; private waves: Wave[] = [];
  private Xx = 0; private Xy = 0; private Xz = 0; private turb = 40; private ts = 0;
  private ux = 0; private uy = 0; private uz = 0;          // windAt's answer
  // the puff (mm/s) and where it blows; a drag's, the demo's
  private breath = 0; private gDir: V3 = [1, 0, 0]; private hand = 0; private handDir: V3 = [1, 0, 0]; private handAt = -1e9;
  private last: [number, number, number] | null = null; private demoGust = 0; private demoDir: V3 = [1, 0, 0];
  private wet = 0; private wetTo = 0; private openAir = OPEN;
  private heads = 0; private demoOn = false; private fired = new Set<string>(); private warm = false;
  private cam = { eye: [0, 0, 300] as V3, F: [0, 0, -1] as V3, R: [1, 0, 0] as V3, U: [0, 1, 0] as V3, th: 0.1, asp: 1 };
  // tunables
  exposure = 0.95; glow = 0.7; glare = 1; sunK = 4; hairK = 0.15; scale = 1; dist = 300; focus = -12; ap = 3.24; gone = 16;
  fov = 11; hu = 0.316; hv = 0.465; su = 1.07; sv = -0.09;           // a wide picture (the Kit's posters)
  fovP = 26; huP = 0.42; hvP = 0.6; suP = 1.05; svP = -0.07; bokehP = 1.5;   // a tall one (a phone)
  breeze = 100; lift = 250;                                          // mm/s: the evening air, across and rising
  grainSeed = 0;

  constructor(private root: TgpuRoot, format: GPUTextureFormat) {
    this.U = root.createBuffer(Uni).$usage('uniform');
    this.seedBuf = root.createBuffer(d.arrayOf(Seed, MAXS)).$usage('storage');
    this.orderBuf = root.createBuffer(d.arrayOf(d.u32, MAXS)).$usage('storage');
    this.xsBuf = root.createBuffer(d.arrayOf(Seg, MAXX)).$usage('storage');
    this.group = root.createBindGroup(L, { U: this.U, seeds: this.seedBuf, order: this.orderBuf, xs: this.xsBuf });
    this.smp = root.createSampler({ magFilter: 'linear', minFilter: 'linear', addressModeU: 'clamp-to-edge', addressModeV: 'clamp-to-edge' });
    const over = { color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' }, alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' } } as const;
    const plus = { color: { srcFactor: 'one', dstFactor: 'one', operation: 'add' }, alpha: { srcFactor: 'zero', dstFactor: 'one', operation: 'add' } } as const;
    this.segPipe = root.createRenderPipeline({ vertex: segVert, fragment: segFrag, targets: { format: 'rgba16float', blend: over } });
    this.bgPipe = root.createRenderPipeline({ vertex: postVert, fragment: bgFrag, targets: { format: 'rgba16float' } });
    this.blitPipe = root.createRenderPipeline({ vertex: postVert, fragment: blitFrag, targets: { format: 'rgba16float' } });
    this.hazePipe = root.createRenderPipeline({ vertex: postVert, fragment: hazeFrag, targets: { format: 'rgba16float', blend: over } });
    this.glarePipe = root.createRenderPipeline({ vertex: postVert, fragment: glareFrag, targets: { format: 'rgba16float', blend: plus } });
    this.fin = new Finish(root, format);
    this.bloom = new Bloom(root);
    const R = rng(11);
    for (let i = 0; i < 4; i++) {
      const kd = norm([R() - 0.5, R() - 0.5, R() - 0.5]);
      const k = mul(kd, (2 * Math.PI) / (35 + 55 * R()));
      const a = norm(cross(kd, norm([R() - 0.5, R() - 0.5, R() - 0.5])));
      this.waves.push({ kx: k[0], ky: k[1], kz: k[2], ax: a[0], ay: a[1], az: a[2], w: 1.5 + 2.5 * R(), ph: R() * 6.283 });
    }
    this.reset(true);
  }

  /** a head: 180 seeds on a golden-angle spiral over the receptacle (all but the bottom, where the stalk is), each turned
   *  a little at random, each with its own hold; with `gone`, that many of the most downwind ones already away */
  private makeHead(R: () => number, R2: () => number, gone: number, fade: number): SeedS[] {
    const ex = norm(cross(UP0, [0, 0, 1])), ez = cross(ex, UP0);
    const cmax = Math.cos(150 * D2R), GA = Math.PI * (3 - Math.sqrt(5));
    const wind = norm([1, 0.3, 0.05]);
    const out: SeedS[] = [];
    let g = 0;
    const shut = 1 - 0.65 * this.wet;
    for (let k = 0; k < NHEAD; k++) {
      const ct = 1 - (1 - cmax) * ((k + 0.5) / NHEAD), st = Math.sqrt(1 - ct * ct), ph = k * GA;
      let a = add(add(mul(ex, st * Math.cos(ph)), mul(ez, st * Math.sin(ph))), mul(UP0, ct));
      a = norm(add(a, [(R() - 0.5) * 0.1, (R() - 0.5) * 0.1, (R() - 0.5) * 0.1]));
      const rnd = R();
      if (g < gone && dot(a, wind) + (R() - 0.5) * 0.3 > 0.62) { g++; continue; }
      const roll = R() * 6.283, open0 = (58 + R() * 10) * D2R, size = 0.94 + R() * 0.12;
      const hold = HOLD * Math.exp(0.35 * Math.max(-1.5, Math.min(2, gauss(R2)))), cd = 0.85 + 0.3 * R2();
      const spin = (R2() < 0.5 ? -1 : 1) * (0.6 + 0.2 * R2());
      out.push(mkSeed(0, a, [0, 0, 0], open0 * shut, open0, size, rnd, roll, spin, hold, cd, fade));
    }
    return out;
  }

  /** the start: a head and (with `layout`) the poster's seeds in the air, each already falling as fast as it will */
  private reset(layout: boolean) {
    const R = rng(7), R2 = rng(1007);
    this.Dx = this.Dy = this.Dz = this.Dvx = this.Dvy = this.Dvz = 0; this.tth = 0;
    this.breath = 0; this.wet = this.wetTo = 0; this.openAir = OPEN;
    this.umx = this.breeze; this.umy = this.lift; this.umz = -30; this.turb = 40;
    this.seeds = this.makeHead(R, R2, layout ? this.gone : 0, 1);
    if (!layout) return;
    for (const f of FLY) {
      const a = norm([f[3], f[4], f[5]]), open = f[6] * D2R;
      const roll = R() * 6.283, size = 0.94 + R() * 0.12, rnd = R();
      const s = mkSeed(1, a, [f[0], f[1], f[2]], open, open, size, rnd, roll, 0.7, 0, 1, 1);
      this.windAt(s.hx, s.hy, s.hz);
      s.vx = this.ux; s.vy = this.uy - VT / gain(open); s.vz = this.uz;
      this.seeds.push(s);
    }
  }

  /** a new head on the stalk: what is left of the old one fades away first, then the new one comes (never both at
   *  once: twice the hairs for a moment would be a frame too slow on the phone); those in the air fly on */
  newHead() {
    for (const s of this.seeds) if (s.st === 0) { s.st = 2; s.fadeTo = 0; }
    this.heads++;
    for (const s of this.makeHead(rng(100 + this.heads), rng(1100 + this.heads), 0, -0.45)) this.seeds.push(s);
  }

  /** the air (mm/s) at a point, into ux, uy, uz: its even part and the eddies, carried along with it */
  private windAt(px: number, py: number, pz: number) {
    let ux = this.umx, uy = this.umy, uz = this.umz;
    const A = this.turb * 0.7, qx = px - this.Xx, qy = py - this.Xy, qz = pz - this.Xz, ts = this.ts, W = this.waves;
    for (let i = 0; i < W.length; i++) {
      const e = W[i];
      const s = A * Math.sin(e.kx * qx + e.ky * qy + e.kz * qz + e.w * ts + e.ph);
      ux += e.ax * s; uy += e.ay * s; uz += e.az * s;
    }
    this.ux = ux; this.uy = uy; this.uz = uz;
  }

  /** h seconds of the scene's time: the head on its stalk, and the seeds in the air */
  private step(h: number) {
    this.Xx += this.umx * h; this.Xy += this.umy * h; this.Xz += this.umz * h; this.ts += h;
    const S = this.seeds;
    // the head: pushed by the wind on its seeds (the more of them, and the more open, the harder), held by its stalk (a
    // damped spring, 1.6 Hz); it leans as its stalk bends
    let gs = 0;
    for (let i = 0; i < S.length; i++) { const s = S[i]; if (s.st === 0) gs += gain(s.open) * s.cd; }
    this.windAt(this.Dx, this.Dy, this.Dz);
    const k = 0.006 * (gs / NHEAD) + 0.0008, w0 = 2 * Math.PI * 1.6, w2 = w0 * w0, c2 = 2 * 0.2 * w0;
    this.Dvx += (w2 * (this.ux * k - this.Dx) - c2 * this.Dvx) * h;
    this.Dvy += (w2 * (this.uy * k * 0.3 - this.Dy) - c2 * this.Dvy) * h;
    this.Dvz += (w2 * (this.uz * k - this.Dz) - c2 * this.Dvz) * h;
    this.Dx += this.Dvx * h; this.Dy += this.Dvy * h; this.Dz += this.Dvz * h;
    for (let i = 0; i < S.length; i++) {
      const s = S[i];
      if (s.st !== 1) continue;
      // drag towards the air's speed, less gravity's pull at the speed it falls: v relaxes to it in vt / g
      const vt = VT / Math.max(gain(s.open) * s.cd, 0.25), e = Math.exp(-h / (vt / GRAV));
      this.windAt(s.hx, s.hy, s.hz);
      const ux = this.ux, uy = this.uy, uz = this.uz, ey = uy - vt;
      s.vx = ux + (s.vx - ux) * e; s.vy = ey + (s.vy - ey) * e; s.vz = uz + (s.vz - uz) * e;
      s.hx += s.vx * h; s.hy += s.vy * h; s.hz += s.vz * h;
      // the parachute swings to trail downwind of the achene, harder the faster the air goes past
      const rx = ux - s.vx, ry = uy - s.vy, rz = uz - s.vz, rl = Math.sqrt(rx * rx + ry * ry + rz * rz);
      if (rl > 1) {
        const kr = (160 * rl) / VT, c = 0.8 * Math.sqrt(kr), tx = rx / rl, ty = ry / rl, tz = rz / rl;
        s.wx += ((s.ay * tz - s.az * ty) * kr - s.wx * c) * h;
        s.wy += ((s.az * tx - s.ax * tz) * kr - s.wy * c) * h;
        s.wz += ((s.ax * ty - s.ay * tx) * kr - s.wz * c) * h;
      }
      const wa = s.wx * s.ax + s.wy * s.ay + s.wz * s.az;
      s.wx -= s.ax * wa; s.wy -= s.ay * wa; s.wz -= s.az * wa;
      const ax = s.ax + (s.wy * s.az - s.wz * s.ay) * h, ay = s.ay + (s.wz * s.ax - s.wx * s.az) * h, az = s.az + (s.wx * s.ay - s.wy * s.ax) * h;
      const al = 1 / Math.sqrt(ax * ax + ay * ay + az * az);
      s.ax = ax * al; s.ay = ay * al; s.az = az * al;
      s.roll += s.spin * h;
    }
  }

  /** the seeds on the head: where they are as it leans, bent a little by the air across them; and which let go */
  private onHead(hs: number) {
    const Dx = this.Dx, Dy = this.Dy, Dz = this.Dz, dl = Math.sqrt(Dx * Dx + Dy * Dy + Dz * Dz);
    this.tth = 0.006 * dl;
    const kl = Math.sqrt(Dz * Dz + Dx * Dx);
    if (kl > 1e-9) { this.tkx = Dz / kl; this.tky = 0; this.tkz = -Dx / kl; }   // up × D: the head leans downwind
    const c = Math.cos(this.tth), sn = Math.sin(this.tth), kx = this.tkx, ky = this.tky, kz = this.tkz;
    const S = this.seeds;
    for (let i = 0; i < S.length; i++) {
      const s = S[i];
      if (s.st === 1) continue;
      // its direction at rest, turned with the head (Rodrigues)
      const kv = (kx * s.a0x + ky * s.a0y + kz * s.a0z) * (1 - c);
      const ax = s.a0x * c + (ky * s.a0z - kz * s.a0y) * sn + kx * kv;
      const ay = s.a0y * c + (kz * s.a0x - kx * s.a0z) * sn + ky * kv;
      const az = s.a0z * c + (kx * s.a0y - ky * s.a0x) * sn + kz * kv;
      const arm = (LA + LB) * s.size, fx = Dx + ax * RREC, fy = Dy + ay * RREC, fz = Dz + az * RREC;
      this.windAt(fx + ax * arm, fy + ay * arm, fz + az * arm);
      const rx = this.ux - this.Dvx, ry = this.uy - this.Dvy, rz = this.uz - this.Dvz;
      const along = rx * ax + ry * ay + rz * az, px = rx - ax * along, py = ry - ay * along, pz = rz - az * along;
      const g = gain(s.open) * s.cd;
      // pulled past its hold, a seed gives after a while: the sooner, the harder it is pulled
      const over = (g * (Math.max(along, 0) + 0.5 * Math.sqrt(px * px + py * py + pz * pz))) / s.hold - 1;
      s.strain = over > 0 ? s.strain + over * hs : s.strain * Math.exp(-hs / 0.02);
      if (s.st === 0 && s.strain > 0.006) {
        s.st = 1; s.ax = ax; s.ay = ay; s.az = az; s.hx = fx + ax * arm; s.hy = fy + ay * arm; s.hz = fz + az * arm;
        s.vx = this.Dvx + ax * 20; s.vy = this.Dvy + ay * 20; s.vz = this.Dvz + az * 20; s.wx = 0; s.wy = 0; s.wz = 0;
        continue;
      }
      const b = 0.00013 * g;
      const bx = ax + px * b, by = ay + py * b, bz = az + pz * b, bl = 1 / Math.sqrt(bx * bx + by * by + bz * bz);
      s.ax = bx * bl; s.ay = by * bl; s.az = bz * bl;
      s.hx = fx + s.ax * arm; s.hy = fy + s.ay * arm; s.hz = fz + s.az * arm;
    }
  }

  /** a frame's worth: the puff, the damp, the fades, then the physics at the scene's speed */
  private advance(td: number) {
    const now = performance.now();
    const hand = now - this.handAt < 120;
    const target = hand ? this.hand : this.demoGust;
    if (hand) this.gDir = this.handDir; else if (this.demoGust > 0) this.gDir = this.demoDir;
    this.breath += (target - this.breath) * (1 - Math.exp(-td / (target > this.breath ? 0.35 : 0.8)));
    this.wet += (this.wetTo - this.wet) * (1 - Math.exp(-td / 1.2));
    const shut = 1 - 0.65 * this.wet, kOpen = 1 - Math.exp(-td / 1.6), up = td / 0.85;
    this.openAir += (OPEN * shut - this.openAir) * kOpen;
    const S = this.seeds;
    for (let i = 0; i < S.length; i++) {
      const s = S[i];
      s.open += ((s.st === 1 ? OPEN : s.open0) * shut - s.open) * kOpen;
      if (s.fadeTo > s.fade) s.fade = Math.min(s.fadeTo, s.fade + up);
      else if (s.fadeTo < s.fade) s.fade = Math.max(s.fadeTo, s.fade - td / (s.st === 2 ? 0.35 : 0.5));
    }
    const b = this.breath, g = this.gDir;
    this.umx = this.breeze + g[0] * b; this.umy = this.lift + g[1] * b; this.umz = -30 + g[2] * b;
    this.turb = 40 + 0.12 * b;
    const hs = td * TS, n = Math.max(1, Math.ceil(hs / 0.004));
    for (let i = 0; i < n; i++) this.step(hs / n);
    this.onHead(hs);
  }

  readout() {
    let on = 0, fl = 0;
    for (const s of this.seeds) { if (s.st === 0) on++; else if (s.st === 1) fl++; }
    return [`${on} on the head · ${fl} flying`, `1/25 speed · falls ${(VT / Math.max(gain(this.openAir), 0.25) / 10).toFixed(0)} cm/s`];
  }

  /** whether the air is (going) damp */
  get foggy() { return this.wetTo > 0.5; }

  /** damp air: the parachutes close; again: dry */
  toggleFog() { this.wetTo = this.wetTo > 0.5 ? 0 : 1; }

  /** a drag blows: the way it goes, a little into the picture, as hard as it is fast */
  pointer(kind: 'down' | 'move' | 'up', x: number, y: number) {
    const now = performance.now();
    if (kind !== 'move' || !this.last) { this.last = kind === 'up' ? null : [x, y, now]; return; }
    const dt = Math.max(8, now - this.last[2]) / 1000, vx = (x - this.last[0]) / dt, vy = (y - this.last[1]) / dt;
    this.last = [x, y, now];
    const sp = Math.hypot(vx, vy);
    if (sp < 20) return;
    const c = this.cam;
    this.handDir = norm(add(add(mul(c.R, vx), mul(c.U, -vy)), mul(c.F, 0.12 * sp)));
    this.hand = this.handAt > now - 120 ? 0.7 * this.hand + 0.3 * Math.min(2400, sp * 4) : Math.min(2400, sp * 4);
    this.handAt = now;
  }

  /** the hands-free run, for recording (31 s): a full head; a puff at 2 s, a stronger one at 10; a new head at 16; damp air from
   *  17.5 (the parachutes close); the same strong puff at 22.5, that fewer seeds give way to; dry again at 27 */
  demo(t: number) {
    if (!this.demoOn) { this.demoOn = true; this.reset(false); this.fired.clear(); }
    const puff = (t0: number, hold: number, amp: number) => (t >= t0 && t < t0 + hold ? amp : 0);
    this.demoGust = Math.max(puff(2, 0.9, 1100), puff(10, 1.2, 2200), puff(22.5, 1.2, 2200));
    const once = (k: string, at: number, f: () => void) => { if (t >= at && !this.fired.has(k)) { this.fired.add(k); f(); } };
    once('N', 16, () => this.newHead());
    once('F1', 17.5, () => { this.wetTo = 1; });
    once('F0', 27, () => { this.wetTo = 0; });
  }

  /** the stalk (a hollow scape, a smooth curve down to where it stands) and the receptacle */
  private stalk() {
    const c = Math.cos(this.tth), sn = Math.sin(this.tth), kx = this.tkx, ky = this.tky, kz = this.tkz;
    const kv = (kx * UP0[0] + ky * UP0[1] + kz * UP0[2]) * (1 - c);
    const ux = UP0[0] * c + (ky * UP0[2] - kz * UP0[1]) * sn + kx * kv;
    const uy = UP0[1] * c + (kz * UP0[0] - kx * UP0[2]) * sn + ky * kv;
    const uz = UP0[2] * c + (kx * UP0[1] - ky * UP0[0]) * sn + kz * kv;
    const f = this.xsData;
    let n = 0;
    const seg = (x0: number, y0: number, z0: number, r0: number, x1: number, y1: number, z1: number, r1: number, mat: number, rnd: number, halo: number) => {
      const o = n * 12;
      f[o] = x0; f[o + 1] = y0; f[o + 2] = z0; f[o + 3] = r0; f[o + 4] = x1; f[o + 5] = y1; f[o + 6] = z1; f[o + 7] = r1;
      f[o + 8] = mat; f[o + 9] = rnd; f[o + 10] = halo; f[o + 11] = 0; n++;
    };
    // a cubic from under the receptacle (leaving along the head's axis) to where it stands (upright)
    const p0x = this.Dx - ux * RREC * 0.7, p0y = this.Dy - uy * RREC * 0.7, p0z = this.Dz - uz * RREC * 0.7;
    const p1x = p0x - ux * 60, p1y = p0y - uy * 60, p1z = p0z - uz * 60;
    const p3x = BASE[0], p3y = BASE[1], p3z = BASE[2], p2x = p3x, p2y = p3y + 110, p2z = p3z;
    let qx = p0x, qy = p0y, qz = p0z;
    for (let k = 1; k <= 14; k++) {
      const s = k / 14, m = 1 - s, b0 = m * m * m, b1 = 3 * m * m * s, b2 = 3 * m * s * s, b3 = s * s * s;
      const x = b0 * p0x + b1 * p1x + b2 * p2x + b3 * p3x, y = b0 * p0y + b1 * p1y + b2 * p2y + b3 * p3y, z = b0 * p0z + b1 * p1z + b2 * p2z + b3 * p3z;
      seg(qx, qy, qz, 1.55 - (0.1 * (k - 1)) / 14, x, y, z, 1.55 - (0.1 * k) / 14, 3, (k * 0.618) % 1, 0.3);
      qx = x; qy = y; qz = z;
    }
    seg(this.Dx, this.Dy, this.Dz, RREC + 0.3, this.Dx, this.Dy + 0.001, this.Dz, RREC + 0.3, 5, 0, 0);
    this.nx = n;
  }

  frame(target: GPUTexture, t: number, dt: number) {
    const root = this.root, dev = root.device;
    const w = Math.max(16, Math.round(target.width * this.scale)), h = Math.max(16, Math.round(target.height * this.scale));
    if (!this.hdr || this.hdrSize[0] !== w || this.hdrSize[1] !== h) {
      this.hdr?.destroy?.(); this.bg?.destroy?.();
      this.hdr = root.createTexture({ size: [w, h], format: 'rgba16float' }).$usage('sampled', 'render');
      this.bg = root.createTexture({ size: [w, h], format: 'rgba16float' }).$usage('sampled', 'render');
      this.bgGroup = root.createBindGroup(bgL, { src: this.bg, smp: this.smp });
      this.hdrSize = [w, h]; this.bgDirty = true;
    }
    // the camera: a long lens straight at the head (down -z); on a tall picture a wider one, the head lower, the puffs
    // upwards
    const asp = w / h, tall = asp < 1;
    const fov = tall ? this.fovP : this.fov, hu = tall ? this.huP : this.hu, hv = tall ? this.hvP : this.hv;
    const su = tall ? this.suP : this.su, sv = tall ? this.svP : this.sv;
    const th = Math.tan((fov / 2) * D2R), Hv = 2 * this.dist * th;
    const ex = -(hu - 0.5) * Hv * asp, ey = (hv - 0.5) * Hv, ez = this.dist;
    this.cam = { eye: [ex, ey, ez], F: [0, 0, -1], R: [1, 0, 0], U: [0, 1, 0], th, asp };
    this.demoDir = tall ? norm([0.42, 0.9, -0.1]) : norm([1, 0.3, -0.1]);
    const sun = norm([(su - 0.5) * 2 * th * asp, (0.5 - sv) * 2 * th, -1]);
    this.advance(Math.min(dt, 0.05));
    // seeds that have left the picture (or come too near the lens) go; a few hundred at most
    const S = this.seeds;
    let m = 0;
    for (let i = 0; i < S.length; i++) {
      const s = S[i];
      if (s.st === 2 && s.fade <= 0) continue;
      if (s.st === 1) {
        const z = ez - s.hz;
        if (z > 3000) continue;
        if (z < 120) s.fadeTo = 0;
        if (s.fadeTo === 0 && s.fade <= 0) continue;
        const zz = Math.max(z, 1), u = 0.5 + ((s.hx - ex) / (zz * th * asp)) * 0.5, v = 0.5 - ((s.hy - ey) / (zz * th)) * 0.5;
        if (u < -0.25 || u > 1.25 || v < -0.25 || v > 1.25) continue;
      }
      S[m++] = s;
    }
    S.length = m;
    while (S.length > MAXS) {
      const k = S.findIndex((s) => s.st === 2);
      S.splice(k >= 0 ? k : S.findIndex((s) => s.st === 1), 1);
    }
    // the seeds to the GPU (the achene's foot, its roll, the axis, how open; size, random, fade), those not yet shown
    // left out; then far to near by their hubs (one key a seed: depth and slot, sorted as numbers)
    const f = this.seedData, keys = this.keys;
    let n = 0, shell = 0;
    for (let i = 0; i < S.length; i++) {
      const s = S[i];
      if (s.st !== 1) shell += Math.max(s.fade, 0);
      if (s.fade <= 0.002) continue;
      const o = n * 12, arm = (LA + LB) * s.size;
      f[o] = s.hx - s.ax * arm; f[o + 1] = s.hy - s.ay * arm; f[o + 2] = s.hz - s.az * arm; f[o + 3] = s.roll;
      f[o + 4] = s.ax; f[o + 5] = s.ay; f[o + 6] = s.az; f[o + 7] = s.open;
      f[o + 8] = s.size; f[o + 9] = s.rnd; f[o + 10] = Math.min(s.fade, 1); f[o + 11] = 0;
      keys[n] = Math.round((4000 - (ez - s.hz)) * 100) * 1024 + n;
      n++;
    }
    const sorted = keys.subarray(0, n).sort();
    const kc = Math.round((4000 - (ez - this.Dz)) * 100) * 1024;
    let nFar = 0;
    for (let j = 0; j < n; j++) { this.orderData[j] = sorted[j] % 1024; if (sorted[j] < kc) nFar = j + 1; }
    dev.queue.writeBuffer(root.unwrap(this.seedBuf), 0, f, 0, Math.max(n, 1) * 12);
    dev.queue.writeBuffer(root.unwrap(this.orderBuf), 0, this.orderData, 0, Math.max(n, 1));
    this.stalk();
    dev.queue.writeBuffer(root.unwrap(this.xsBuf), 0, this.xsData, 0, this.nx * 12);
    const frac = Math.min(1, shell / NHEAD), zf = this.dist + this.focus, sk = this.sunK, u = this.uData;
    u.set([
      ex, ey, ez, th, 0, 0, -1, asp, 1, 0, 0, zf, 0, 1, 0, (this.ap * h) / (2 * zf * th),
      sun[0], sun[1], sun[2], this.hairK * (1 - 0.3 * this.wet), sk, 0.64 * sk, 0.29 * sk, tall ? this.bokehP : 1,
      0.028, 0.042, 0.07, frac, w, h, t, 3 + 2.6 * frac,
      this.Dx, this.Dy, this.Dz, RREC + LA + LB + LP * 0.5, su, sv, this.glare, this.wet,
    ]);
    dev.queue.writeBuffer(root.unwrap(this.U), 0, u);
    const enc = dev.createCommandEncoder();
    const view = (x: any) => (root.unwrap(x) as unknown as GPUTexture).createView();
    if (this.bgDirty) {
      const p0 = enc.beginRenderPass({ colorAttachments: [{ view: view(this.bg), loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 1] }] });
      this.bgPipe.with(this.group).with(p0).draw(3);
      p0.end();
      this.bgDirty = false;
    }
    const pass = enc.beginRenderPass({ colorAttachments: [{ view: view(this.hdr), loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 1] }] });
    this.blitPipe.with(this.bgGroup).with(pass).draw(3);
    // (drawn once at the start too, clear, so its pipeline is ready before the first fog: no stall then)
    if (this.wet > 0.002 || !this.warm) { this.hazePipe.with(this.group).with(pass).draw(3); this.warm = true; }
    if (nFar > 0) this.segPipe.with(this.group).with(pass).draw(6, nFar * K, 0, 0);
    this.segPipe.with(this.group).with(pass).draw(6, this.nx, 0, XBASE);
    if (n > nFar) this.segPipe.with(this.group).with(pass).draw(6, (n - nFar) * K, 0, nFar * K);
    this.glarePipe.with(this.group).with(pass).draw(3);
    pass.end();
    this.grainSeed = (this.grainSeed + 61.7) % 997;
    const glow = this.bloom.run(enc, this.hdr, w, h);
    this.fin.run(enc, this.hdr, target, { a: d.vec4f(this.exposure, 0.22, 0.012, this.grainSeed), b: d.vec4f(target.width / target.height, 0.3, 0.3, this.glow / 6) }, glow);
    dev.queue.submit([enc.finish()]);
  }

  destroy() { this.hdr?.destroy?.(); this.bg?.destroy?.(); this.bloom.destroy(); }
}
