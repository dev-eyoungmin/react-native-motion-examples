// Bubble Machine renderer — TypeGPU, one full-screen fragment, everything drawn in the shader: the machine (a body,
// the fan grille, the wand wheel dipping into its tray of soap), the bubbles and the drops of a burst one.
//
// A bubble is a sphere of soap film, clear in the middle. What makes it read as a bubble is what it mirrors: the room
// around it (a window up to the left, a lamp to the right, a bright ceiling and a dark floor), twice — once off its near
// side, the right way up, and once off the inside of its far side, upside down. Both mirror images are coloured by
// thin-film interference: the colour a film of that thickness reflects (lut.ts), seen through the film at an angle
// (the light's path through it is shorter at the rim). Towards the rim the film turns edge-on and mirrors much more.
// The film is thick at the foot and thin at the crown, drains as the bubble ages and swirls as it goes; old film at
// the crown thins to black, which mirrors nothing, and that is where it bursts.
// A burst opens a hole where it is touched; the hole runs round the sphere, its edge a bright rim of gathered liquid
// shedding drops (the drops are drawn here; where they fly is worked out on the JS side).
import { common, d, std, tgpu, type TgpuRoot } from 'typegpu';
import { LUT_NM } from './lut';

export const NB = 24;            // bubbles at most
export const ND = 160;           // drops at most
export const RINGS = 8;          // wands on the wheel

// the machine, in points from the middle of its body
export const BODY = { hw: 118, hh: 60, r: 30 };
export const WHEEL = { x: -36, y: 2, R: 38, ring: 10.5 };
export const RECESS = 54;
export const LEVEL = 20;         // the soap in the tray: this far below the wheel's middle
export const BUTTON = { x: 66, r: 21 };
// the same, as plain numbers for the shader
const BHW = BODY.hw, BHH = BODY.hh, BRAD = BODY.r, WCX = WHEEL.x, WCY = WHEEL.y, WR = WHEEL.R, WRING = WHEEL.ring;
const BTX = BUTTON.x, BTR = BUTTON.r;

const Params = d.struct({
  res: d.vec4f,                  // W, H (points), device pixels a point, time (s)
  mach: d.vec4f,                 // the machine's middle x, y; the wheel's turn (radians); the fan's turn
  mach2: d.vec4f,                // the button pressed in (0..1); the fan's speed (0..1); -; -
  rings: d.arrayOf(d.vec4f, RINGS), // x: how much film is held in that wand (0..1)
  counts: d.vec4f,               // bubbles, drops, -, -
  dbox: d.vec4f,                 // the drops' bounding box: x0, y0, x1, y1
  B: d.arrayOf(d.vec4f, NB * 3), // per bubble: x, y, radius, age (0..1) | stretch axis x, y, stretch, seed | burst: cos of the hole's reach (>1.5: whole), where x, y (on the near side, -1..1), -
  D: d.arrayOf(d.vec4f, ND * 2), // per drop: x, y, radius, opacity | velocity x, y, -, -
});
// float offsets of the members in the uniform (all vec4f, tightly packed; checked against the schema in the constructor)
export const O_RINGS = 12, O_COUNTS = O_RINGS + RINGS * 4, O_DBOX = O_COUNTS + 4, O_B = O_DBOX + 4, O_D = O_B + NB * 12;

const layout = tgpu.bindGroupLayout({
  P: { uniform: Params },
  lut: { storage: (n: number) => d.arrayOf(d.vec4f, n) },
});

const toSrgb = (c: number) => {
  'use gpu';
  const x = std.saturate(c);
  if (x <= 0.0031308) {
    return x * 12.92;
  }
  return 1.055 * std.pow(x, 1 / 2.4) - 0.055;
};

const sdRoundRect = (q: d.v2f, hs: d.v2f, r: number) => {
  'use gpu';
  const a = std.abs(q).sub(hs).add(d.vec2f(r, r));
  return std.length(std.max(a, d.vec2f(0, 0))) + std.min(std.max(a.x, a.y), 0) - r;
};

const sdSegment = (p: d.v2f, a: d.v2f, b: d.v2f) => {
  'use gpu';
  const pa = p.sub(a);
  const ba = b.sub(a);
  const h = std.saturate(std.dot(pa, ba) / std.max(std.dot(ba, ba), 0.0001));
  return std.length(pa.sub(ba.mul(h)));
};

/** the colour a film this thick reflects (nanometres) */
const film = (t: number) => {
  'use gpu';
  const tc = std.clamp(t, 0, LUT_NM - 1);
  const ti = d.i32(std.floor(tc));
  return std.mix(layout.$.lut[ti].xyz, layout.$.lut[ti + 1].xyz, tc - std.floor(tc));
};

// ---- the room the bubbles mirror (directions: x right, y down, z towards the eye)
const WX = -0.4599, WY = -0.5199, WZ = 0.7199;     // the window
const EXX = -0.8427, EXY = 0, EXZ = -0.5384;
const EYX = 0.2799, EYY = -0.8542, EYZ = -0.4381;
const LX = 0.6194, LY = -0.1998, LZ = 0.7592;      // the lamp

const room = (r: d.v3f) => {
  'use gpu';
  const up = -r.y;
  // a bright ceiling, the walls, a dark floor
  let c = d.vec3f(0.04, 0.04, 0.045).add(d.vec3f(0.55, 0.58, 0.64).mul(std.smoothstep(-0.2, 0.7, up)));
  // the window: four panes in a frame
  const facing = r.x * WX + r.y * WY + r.z * WZ;
  if (facing > 0.5) {
    const u = r.x * EXX + r.y * EXY + r.z * EXZ;
    const v = r.x * EYX + r.y * EYY + r.z * EYZ;
    const pane = (1 - std.smoothstep(0.2, 0.235, std.abs(u))) * (1 - std.smoothstep(0.26, 0.295, std.abs(v)));
    const bars = std.max(1 - std.smoothstep(0.008, 0.02, std.abs(u)), 1 - std.smoothstep(0.008, 0.02, std.abs(v - 0.03)));
    c = c.add(d.vec3f(2.6, 2.65, 2.8).mul(pane * (1 - bars)));
  }
  // a warm lamp
  const lamp = r.x * LX + r.y * LY + r.z * LZ;
  c = c.add(d.vec3f(1.5, 1.05, 0.6).mul(std.smoothstep(0.975, 0.993, lamp)));
  return c;
};

/** how thick the film is (nm) at a point s on the unit sphere: thick at the foot, thin at the crown, thinner with
 *  age, swirled; seed makes every bubble its own */
const thickness = (s: d.v3f, age: number, seed: number, time: number) => {
  'use gpu';
  const foot = (s.y + 1) * 0.5;
  const base = (180 + 720 * std.pow(foot, 0.8)) * (1 - 0.72 * std.pow(age, 1.3));
  const w = s.add(d.vec3f(std.sin(s.z * 3.1 + seed + time * 0.4), std.sin(s.x * 2.7 - seed * 1.3 + time * 0.33), std.sin(s.y * 3.4 + seed * 0.7 - time * 0.37)).mul(0.32));
  const n = std.sin((w.x * 2.3 + w.y * 1.7 - w.z * 1.1) * 2 + time * 0.6 + seed) * 0.5
    + std.sin((-w.x * 1.3 + w.y * 2.9 + w.z * 0.7) * 3.1 - time * 0.45) * 0.3
    + std.sin((w.x * 0.4 - w.y * 0.9 + w.z * 3.3) * 4.3 + seed * 2.1) * 0.2;
  return base * (1 + 0.3 * n);
};

// ---- the machine
const LIGHT = d.vec3f(-0.4767, -0.6674, 0.5721);

/** a rounded plastic shape: its colour lit from the window, given its distance field's value and slope */
const plastic = (base: d.v3f, sd: number, g: d.v2f, bevel: number) => {
  'use gpu';
  const e = std.saturate(-sd / bevel);
  const tilt = (1 - e) * (1 - e) * 1.6;
  const n = std.normalize(d.vec3f(g.x * tilt, g.y * tilt, 1));
  const diff = std.max(std.dot(n, LIGHT), 0);
  const h = std.normalize(LIGHT.add(d.vec3f(0, 0, 1)));
  const spec = std.pow(std.max(std.dot(n, h), 0), 40) * 0.25;
  return base.mul(0.28 + 0.8 * diff).add(d.vec3f(spec, spec, spec));
};

const bodySd = (q: d.v2f) => {
  'use gpu';
  return sdRoundRect(q, d.vec2f(BHW, BHH), BRAD);
};

const machine = (p: d.v2f, bg: d.v3f) => {
  'use gpu';
  const P = layout.$.P;
  const m = P.mach;
  const q = p.sub(m.xy);
  let col = bg.mul(1);
  // its shadow on the table
  const sh = sdRoundRect(q.sub(d.vec2f(6, BHH - 2)), d.vec2f(BHW - 6, 8), 8);
  col = col.mul(1 - 0.55 * (1 - std.smoothstep(-6, 16, sh)));
  // the button, on the top: a dome that sinks in when pressed
  const bc = d.vec2f(BTX, -BHH - 4 + P.mach2.x * 5);
  const bq = q.sub(bc);
  const bsd = std.length(bq) - BTR;
  if (bsd < 1 && q.y < -BHH + 6) {
    const bn = std.normalize(d.vec3f(bq.x / BTR, bq.y / BTR, std.sqrt(std.max(1 - std.dot(bq, bq) / (BTR * BTR), 0.02))));
    const diff = std.max(std.dot(bn, LIGHT), 0);
    const hv = std.normalize(LIGHT.add(d.vec3f(0, 0, 1)));
    const spec = std.pow(std.max(std.dot(bn, hv), 0), 60) * 0.5;
    const bcol = d.vec3f(0.78, 0.2, 0.14).mul(0.3 + 0.8 * diff).add(d.vec3f(spec, spec, spec));
    col = std.mix(col, bcol, std.saturate(0.5 - bsd * P.res.z));
  }
  // the body
  const sd = bodySd(q);
  if (sd < 1) {
    const ex = d.vec2f(0.75, 0);
    const ey = d.vec2f(0, 0.75);
    const g = std.normalize(d.vec2f(bodySd(q.add(ex)) - bodySd(q.sub(ex)), bodySd(q.add(ey)) - bodySd(q.sub(ey))).add(d.vec2f(0.00001, 0)));
    let bcol = plastic(d.vec3f(0.74, 0.72, 0.68), sd, g, 14);
    // vents on the right
    const vq = q.sub(d.vec2f(68, 22));
    for (let k = 0; k < 4; k++) {
      const vs = sdRoundRect(vq.sub(d.vec2f(0, d.f32(k) * 9 - 13)), d.vec2f(26, 1.6), 1.6);
      bcol = bcol.mul(1 - 0.55 * std.saturate(0.5 - vs * P.res.z));
    }
    // the round opening in front, with the fan behind its grille
    const wc = d.vec2f(WCX, WCY);
    const rq = q.sub(wc);
    const rr = std.length(rq);
    if (rr < RECESS + 2) {
      // the lip of the opening: lit on its lower right, shaded on its upper left
      const lip = std.smoothstep(RECESS - 4, RECESS, rr) * (1 - std.smoothstep(RECESS, RECESS + 1.5, rr));
      const side = std.dot(std.normalize(rq.add(d.vec2f(0.0001, 0))), d.vec2f(0.6, 0.8));
      let inner = d.vec3f(0.05, 0.052, 0.058);
      // the fan's blades, blurred as it spins
      const ang = std.atan2(rq.y, rq.x);
      const blades = std.smoothstep(0.2, 0.75, std.sin((ang - P.mach.w) * 3) * 0.5 + 0.5);
      const blur = P.mach2.y;
      inner = inner.add(d.vec3f(0.035, 0.036, 0.04).mul(std.mix(blades, 0.5, blur) * std.smoothstep(8, 12, rr) * (1 - std.smoothstep(RECESS - 10, RECESS - 6, rr))));
      // the grille: rings and four struts
      const ringG = 1 - std.smoothstep(0.5, 1.1, std.abs(std.fract(rr / 8) - 0.5) * 8);
      const strut = std.min(std.abs(rq.x), std.abs(rq.y));
      const grille = std.max(ringG, 1 - std.smoothstep(0.6, 1.3, strut)) * std.smoothstep(6, 9, rr);
      inner = std.mix(inner, d.vec3f(0.2, 0.2, 0.21), grille * 0.8);
      // the soap in the tray: below its level, a pale clear liquid with a bright line where it meets the air
      const below = std.smoothstep(LEVEL - 0.6, LEVEL + 0.6, rq.y);
      inner = std.mix(inner, d.vec3f(0.22, 0.26, 0.29), below * 0.75);
      inner = inner.add(d.vec3f(0.5, 0.55, 0.6).mul((1 - std.smoothstep(0, 1.4, std.abs(rq.y - LEVEL))) * 0.6));
      const opening = std.saturate(0.5 - (rr - RECESS) * P.res.z);
      bcol = std.mix(bcol, inner, opening);
      bcol = bcol.mul(1 + 0.35 * lip * side);
      // the wand wheel: a hub, spokes and rings, turning; the wands below the soap are seen through it
      let wheel = d.f32(100);
      for (let k = 0; k < RINGS; k++) {
        const a = P.mach.z + d.f32(k) * (6.2831853 / RINGS);
        const c = d.vec2f(std.cos(a), std.sin(a)).mul(WR);
        const ringSd = std.abs(std.length(rq.sub(c)) - WRING) - 1.1;
        const spoke = sdSegment(rq, d.vec2f(0, 0), c.mul(1 - WRING / WR)) - 1.2;
        wheel = std.min(wheel, std.min(ringSd, spoke));
        // the film a wand carries out of the soap
        const fq = rq.sub(c);
        const fr = std.length(fq) / (WRING - 1);
        const fa = P.rings[k].x;
        if (fr < 1 && fa > 0.01) {
          const s = d.vec3f(fq.x / WRING, fq.y / WRING, 1);
          const t = thickness(std.normalize(s), 0.2, d.f32(k) * 1.7, P.res.w) * 0.9;
          const fcol = film(t).mul(0.55);
          bcol = bcol.add(fcol.mul(fa * (1 - std.smoothstep(0.85, 1, fr))));
        }
      }
      wheel = std.min(wheel, std.length(rq) - 6.5);
      const wcol = d.vec3f(0.12, 0.3, 0.5).mul(0.6 + 0.4 * (1 - std.saturate(rq.y / RECESS)));
      const wcov = std.saturate(0.5 - wheel * P.res.z) * opening;
      bcol = std.mix(bcol, std.mix(wcol, d.vec3f(0.12, 0.2, 0.26), below * 0.6), wcov);
    }
    col = std.mix(col, bcol, std.saturate(0.5 - sd * P.res.z));
  }
  return col;
};

export const bubbleFrag = tgpu.fragmentFn({ in: { uv: d.vec2f }, out: d.vec4f })(({ uv }) => {
  'use gpu';
  const P = layout.$.P;
  const p = uv.mul(P.res.xy);
  const px = P.res.z;
  const time = P.res.w;
  // the backdrop: a dim room, lighter towards the window, and the table the machine stands on
  const table = P.mach.y + BHH;
  let col = std.mix(d.vec3f(0.012, 0.015, 0.026), d.vec3f(0.03, 0.033, 0.045), uv.y);
  col = col.add(d.vec3f(0.03, 0.032, 0.04).mul(1 - std.saturate(std.length(uv.sub(d.vec2f(0.1, 0.05))) * 1.2)));
  if (p.y > table) {
    col = std.mix(d.vec3f(0.05, 0.048, 0.05), d.vec3f(0.03, 0.03, 0.033), std.saturate((p.y - table) / 80));
  }
  if (std.abs(p.y - P.mach.y) < BHH + 40 && std.abs(p.x - P.mach.x) < BHW + 30) {
    col = machine(p, col);
  }
  // the bubbles, oldest first
  const nb = d.i32(P.counts.x);
  for (let i = 0; i < nb; i++) {
    const A = P.B[i * 3];
    const S = P.B[i * 3 + 1];
    const C = P.B[i * 3 + 2];
    const o = p.sub(A.xy);
    if (std.dot(o, o) < A.z * A.z * 1.4) {
      // squashed along its direction of travel (area kept)
      const al = (o.x * S.x + o.y * S.y) / (A.z * S.z);
      const ac = (-o.x * S.y + o.y * S.x) * S.z / A.z;
      const q = d.vec2f(S.x * al - S.y * ac, S.y * al + S.x * ac);
      const d2 = std.dot(q, q);
      const dist = std.sqrt(d2);
      const cover = std.saturate((1 - dist) * A.z * px + 0.5);
      if (cover > 0) {
        const nz = std.sqrt(std.max(1 - d2, 0));
        const nF = d.vec3f(q.x, q.y, nz);
        const nB = d.vec3f(q.x, q.y, -nz);
        // the room off the near side (upright) and off the inside of the far side (upside down)
        const rF = d.vec3f(2 * nz * q.x, 2 * nz * q.y, 2 * nz * nz - 1);
        const rB = d.vec3f(-2 * nz * q.x, -2 * nz * q.y, 2 * nz * nz - 1);
        const cosT = std.sqrt(std.max(1 - (1 - nz * nz) / 1.777, 0));
        const colF = film(thickness(nF, A.w, S.w, time) * cosT);
        const colB = film(thickness(nB, A.w, S.w + 0.9, time) * cosT);
        const fr = 0.34 + 2.4 * std.pow(1 - nz, 4);
        // the burst: the hole is where the film is nearer the touch than its reach; its edge is a bright rim
        let vF = d.f32(1);
        let vB = d.f32(1);
        let rim = d.f32(0);
        if (C.x < 1.5) {
          const pz = std.sqrt(std.max(1 - C.y * C.y - C.z * C.z, 0));
          const pn = d.vec3f(C.y, C.z, pz);
          const dF = std.dot(nF, pn);
          const dB = std.dot(nB, pn);
          vF = 1 - std.smoothstep(C.x - 0.02, C.x + 0.01, dF);
          vB = 1 - std.smoothstep(C.x - 0.02, C.x + 0.01, dB);
          const beads = 0.6 + 0.4 * std.sin(std.atan2(o.y - C.z * A.z, o.x - C.y * A.z) * 23 + S.w * 7);
          rim = std.max(1 - std.smoothstep(0, 0.045, std.abs(dF - C.x)), (1 - std.smoothstep(0, 0.045, std.abs(dB - C.x))) * 0.6) * beads;
        }
        const refl = room(rF).mul(colF).mul(fr * vF).add(room(rB).mul(colB).mul(fr * 0.65 * vB));
        const through = 1 - 0.06 * fr * (vF + vB);
        const edge = std.smoothstep(0.93, 0.995, dist) * (1 - std.smoothstep(0.995, 1.01, dist)) * 0.22 * (vF + vB) * 0.5;
        const bub = col.mul(through).add(refl).add(d.vec3f(0.85, 0.9, 1).mul(rim * 0.9 + edge));
        col = std.mix(col, bub, cover);
      }
    }
  }
  // the drops of a burst bubble, each a short streak along its flight
  const bb = P.dbox;
  if (p.x > bb.x && p.x < bb.z && p.y > bb.y && p.y < bb.w) {
    const nd = d.i32(P.counts.y);
    for (let j = 0; j < nd; j++) {
      const D0 = P.D[j * 2];
      const D1 = P.D[j * 2 + 1];
      const sdd = sdSegment(p, D0.xy, D0.xy.sub(D1.xy.mul(0.004))) - D0.z;
      const a = std.saturate(0.5 - sdd * px) * D0.w;
      col = std.mix(col, d.vec3f(0.62, 0.68, 0.74), a * 0.7);
    }
  }
  return d.vec4f(toSrgb(col.x), toSrgb(col.y), toSrgb(col.z), 1);
});

export class BubbleRenderer {
  private buf; private pipeline; private root;
  readonly f32 = new Float32Array(O_D + ND * 8);   // the uniform, filled in place each frame
  /** lut: the colour by thickness, baked from lut.ts (tools/bake-lut.mjs, assets/film.bin) */
  constructor(root: TgpuRoot, format: GPUTextureFormat, table: Uint8Array) {
    if (d.sizeOf(Params) !== this.f32.byteLength) throw new Error('Params layout mismatch');
    this.root = root;
    this.buf = root.createBuffer(Params).$usage('uniform');
    const lut = root.createBuffer(d.arrayOf(d.vec4f, LUT_NM + 1)).$usage('storage');
    root.device.queue.writeBuffer(root.unwrap(lut), 0, table as Uint8Array<ArrayBuffer>);
    const group = root.createBindGroup(layout, { P: this.buf, lut });
    this.pipeline = root.createRenderPipeline({ vertex: common.fullScreenTriangle, fragment: bubbleFrag, targets: { format } }).with(group);
  }
  draw(view: GPUTextureView) {
    this.root.device.queue.writeBuffer(this.root.unwrap(this.buf), 0, this.f32 as Float32Array<ArrayBuffer>);
    this.pipeline.withColorAttachment({ view, loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 1] }).draw(3);
  }
}
