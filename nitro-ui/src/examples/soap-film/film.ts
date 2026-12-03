// A soap film in a frame, on the GPU (TypeGPU): its thickness h (nm) and the swirl of its in-plane flow w
// (vorticity), two cells a point. Each step:
//   advect   the film moves with its flow (velocity from the stream function psi, so it never leaves the frame
//            and never bunches up); thickness by a bicubic sample kept inside its neighbours' range
//   forces   thinner film is lighter and rises, thicker sinks (buoyancy along gravity, from the phone's tilt);
//            the film drains, the top fastest; below a critical thickness it drops to black film; the frame's
//            edges pull thin film out of the border in patches (marginal regeneration); a finger stirs
//   psi      the stream function from the swirl: a Poisson equation, one multigrid V-cycle a step (poisson.ts),
//            warm-started from the last step: the small plumes and the large slow turn of a tilt alike
// The picture: thickness -> the colour a film of that thickness reflects (a table worked out from the spectrum,
// lut.ts), over the toast's dark glass, with the border of liquid along the frame. When it bursts, a hole opens
// from the thinnest place with a bright rim that sheds drops.
import { common, d, std, tgpu, type TgpuRoot } from 'typegpu';
import { LUT_NM } from './lut';
import { Multigrid } from './poisson';

export const CELLS = 2;                     // grid cells a point

const SimP = d.struct({
  n: d.vec4u,       // nx, ny (the film), -, -
  g: d.vec4f,       // gravity in the film's plane (x right, y down), steps so far, phase of the border's patches
  stir: d.vec4f,    // finger: x, y (cells), the direction it moves (unit)
  stir2: d.vec4f,   // its reach (cells), its strength, 1 while it stirs, how fast the film drains (1 = alone)
  k: d.vec4f,       // drain everywhere, drain at the top, buoyancy, viscosity
  k2: d.vec4f,      // smoothing of the thickness, regeneration at the border, black film below (nm), finger speed (cells a step)
});
export type SimIn = d.Infer<typeof SimP>;

const arr = (n: number) => d.arrayOf(d.f32, n);
const advL = tgpu.bindGroupLayout({
  P: { uniform: SimP },
  psi: { storage: arr },
  hIn: { storage: arr },
  wIn: { storage: arr },
  hOut: { storage: arr, access: 'mutable' },
  wOut: { storage: arr, access: 'mutable' },
});
const forL = tgpu.bindGroupLayout({
  P: { uniform: SimP },
  hIn: { storage: arr },
  wIn: { storage: arr },
  mean: { storage: arr },
  hOut: { storage: arr, access: 'mutable' },
  wOut: { storage: arr, access: 'mutable' },
});
// ---- a fresh film
const InitP = d.struct({
  n: d.vec4u,                          // nx, ny, -, -
  waves: d.arrayOf(d.vec4f, 5),        // bumps: phase, across, down, how much
  swirls: d.arrayOf(d.vec4f, 4),       // swirls: centre x, y (cells), size (cells), how fast
});
const initL = tgpu.bindGroupLayout({
  I: { uniform: InitP },
  h: { storage: arr, access: 'mutable' },
  w: { storage: arr, access: 'mutable' },
  psi: { storage: arr, access: 'mutable' },
});
const meanL = tgpu.bindGroupLayout({
  P: { uniform: SimP },
  h: { storage: arr },
  mean: { storage: arr, access: 'mutable' },
});

// ---- advect
const hAt = tgpu.fn([d.i32, d.i32], d.f32)((x, y) => {
  'use gpu';
  const nx = d.i32(advL.$.P.n.x);
  const ny = d.i32(advL.$.P.n.y);
  const xc = std.clamp(x, 0, nx - 1);
  const yc = std.clamp(y, 0, ny - 1);
  return advL.$.hIn[yc * nx + xc];
});
const wAt = tgpu.fn([d.i32, d.i32], d.f32)((x, y) => {
  'use gpu';
  const nx = d.i32(advL.$.P.n.x);
  const ny = d.i32(advL.$.P.n.y);
  if (x < 0 || y < 0 || x >= nx || y >= ny) {
    return 0;
  }
  return advL.$.wIn[y * nx + x];
});
/** the stream function at a cell; beyond the frame minus the cell inside (zero on the frame: nothing crosses it) */
const psiAt = tgpu.fn([d.i32, d.i32], d.f32)((x, y) => {
  'use gpu';
  const nx = d.i32(advL.$.P.n.x);
  const ny = d.i32(advL.$.P.n.y);
  const v = advL.$.psi[std.clamp(y, 0, ny - 1) * nx + std.clamp(x, 0, nx - 1)];
  if (x < 0 || y < 0 || x >= nx || y >= ny) {
    return -v;
  }
  return v;
});
const cubicW = tgpu.fn([d.f32], d.vec4f)((t) => {
  'use gpu';
  const t2 = t * t;
  const t3 = t2 * t;
  return d.vec4f(-0.5 * t3 + t2 - 0.5 * t, 1.5 * t3 - 2.5 * t2 + 1, -1.5 * t3 + 2 * t2 + 0.5 * t, 0.5 * t3 - 0.5 * t2);
});
const hRow = tgpu.fn([d.i32, d.i32, d.vec4f], d.f32)((x0, y, wx) => {
  'use gpu';
  return std.dot(wx, d.vec4f(hAt(x0 - 1, y), hAt(x0, y), hAt(x0 + 1, y), hAt(x0 + 2, y)));
});
/** thickness at a point between cells: Catmull-Rom, kept within the four nearest (no overshoot to build up) */
const hCubic = tgpu.fn([d.f32, d.f32], d.f32)((sx, sy) => {
  'use gpu';
  const x0f = std.floor(sx);
  const y0f = std.floor(sy);
  const x0 = d.i32(x0f);
  const y0 = d.i32(y0f);
  const wx = cubicW(sx - x0f);
  const wy = cubicW(sy - y0f);
  const v = std.dot(wy, d.vec4f(hRow(x0, y0 - 1, wx), hRow(x0, y0, wx), hRow(x0, y0 + 1, wx), hRow(x0, y0 + 2, wx)));
  const a = hAt(x0, y0);
  const b = hAt(x0 + 1, y0);
  const c = hAt(x0, y0 + 1);
  const e = hAt(x0 + 1, y0 + 1);
  return std.clamp(v, std.min(std.min(a, b), std.min(c, e)), std.max(std.max(a, b), std.max(c, e)));
});
const wLinear = tgpu.fn([d.f32, d.f32], d.f32)((sx, sy) => {
  'use gpu';
  const x0f = std.floor(sx);
  const y0f = std.floor(sy);
  const x0 = d.i32(x0f);
  const y0 = d.i32(y0f);
  const tx = sx - x0f;
  const ty = sy - y0f;
  const a = std.mix(wAt(x0, y0), wAt(x0 + 1, y0), tx);
  const b = std.mix(wAt(x0, y0 + 1), wAt(x0 + 1, y0 + 1), tx);
  return std.mix(a, b, ty);
});

// ---- forces
const fh = tgpu.fn([d.i32, d.i32], d.f32)((x, y) => {
  'use gpu';
  const nx = d.i32(forL.$.P.n.x);
  const ny = d.i32(forL.$.P.n.y);
  return forL.$.hIn[std.clamp(y, 0, ny - 1) * nx + std.clamp(x, 0, nx - 1)];
});
const fw = tgpu.fn([d.i32, d.i32], d.f32)((x, y) => {
  'use gpu';
  const nx = d.i32(forL.$.P.n.x);
  const ny = d.i32(forL.$.P.n.y);
  if (x < 0 || y < 0 || x >= nx || y >= ny) {
    return 0;
  }
  return forL.$.wIn[y * nx + x];
});
/** how much lighter (negative) or heavier than the film as a whole */
const fq = tgpu.fn([d.i32, d.i32], d.f32)((x, y) => {
  'use gpu';
  const h = fh(x, y);
  return (h - forL.$.mean[0]) / std.max(h, 40);
});

// ---- the picture
const RenderP = d.struct({
  size: d.vec4f,    // the toast (pt), device pixels a point, corner radius
  grid: d.vec4f,    // nx, ny, how bright the light is, -
  pop: d.vec4f,     // the burst: centre x, y (pt), radius (pt, < 0 before it), seed
  look: d.vec4f,    // the toast's opacity, -, -, -
});
export type RenderIn = d.Infer<typeof RenderP>;
const renL = tgpu.bindGroupLayout({
  R: { uniform: RenderP },
  h: { storage: arr },
  lut: { storage: (n: number) => d.arrayOf(d.vec4f, n) },
});
const rh = tgpu.fn([d.i32, d.i32], d.f32)((x, y) => {
  'use gpu';
  const nx = d.i32(renL.$.R.grid.x);
  const ny = d.i32(renL.$.R.grid.y);
  return renL.$.h[std.clamp(y, 0, ny - 1) * nx + std.clamp(x, 0, nx - 1)];
});
const sdBox = tgpu.fn([d.vec2f, d.vec2f, d.f32], d.f32)((q, hs, rad) => {
  'use gpu';
  const dq = std.abs(q).sub(hs).add(d.vec2f(rad, rad));
  return std.length(std.max(dq, d.vec2f(0, 0))) + std.min(std.max(dq.x, dq.y), 0) - rad;
});
const hash = tgpu.fn([d.f32], d.f32)((s) => {
  'use gpu';
  return std.fract(std.sin(s * 127.1 + 311.7) * 43758.5453);
});
const toSrgb = tgpu.fn([d.f32], d.f32)((c) => {
  'use gpu';
  const x = std.saturate(c);
  if (x <= 0.0031308) {
    return x * 12.92;
  }
  return 1.055 * std.pow(x, 1 / 2.4) - 0.055;
});

const filmFrag = tgpu.fragmentFn({ in: { uv: d.vec2f }, out: d.vec4f })(({ uv }) => {
  'use gpu';
  const R = renL.$.R;
  const sz = R.size.xy;
  const p = uv.mul(sz);
  const px = R.size.z;
  // thickness here, bilinear between the grid's cells
  const gx = uv.x * R.grid.x - 0.5;
  const gy = uv.y * R.grid.y - 0.5;
  const x0f = std.floor(gx);
  const y0f = std.floor(gy);
  const x0 = d.i32(x0f);
  const y0 = d.i32(y0f);
  const tx = gx - x0f;
  const ty = gy - y0f;
  const hv = std.mix(std.mix(rh(x0, y0), rh(x0 + 1, y0), tx), std.mix(rh(x0, y0 + 1), rh(x0 + 1, y0 + 1), tx), ty);
  const t = std.clamp(hv, 0, LUT_NM - 1);
  const ti = d.i32(std.floor(t));
  const film = std.mix(renL.$.lut[ti].xyz, renL.$.lut[ti + 1].xyz, t - std.floor(t));
  const light = (1.06 - 0.16 * uv.y - 0.06 * uv.x) * R.grid.z;
  // the outline, and how far in from it (points)
  const sd = sdBox(p.sub(sz.mul(0.5)), sz.mul(0.5), R.size.w);
  const cover = std.saturate(-sd * px + 0.5);
  const e = std.max(-sd, 0);
  // a bubble is curved: towards its edge it turns away from the eye, reflects more and shows less of what is behind
  const u = std.saturate(1 - e / R.size.w);
  const nz = std.sqrt(std.max(1 - u * u, 0));
  const fres = std.pow(1 - nz, 2.2);
  // A bubble in a dark room is clear, not coloured: its colours are what it mirrors, so they show only where it
  // mirrors something bright. Here: a window, a large soft pane bent along the curve, upper right (clear of the
  // words); its small dim mirror image on the far side, low left; and the rim, which mirrors the whole room
  const wc = d.vec2f(sz.x * 0.63, sz.y * 0.3);
  const wq = d.vec2f(p.x, p.y - 0.0007 * (p.x - wc.x) * (p.x - wc.x));
  const wl = wq.sub(wc);
  let win = 1 - std.smoothstep(-10, 6, sdBox(wl, d.vec2f(sz.x * 0.16, sz.y * 0.19), 16));
  // the window's frame: a cross of mullions, which is what makes it read as a reflection and not a patch
  const mull = std.max(1 - std.smoothstep(1.2, 3.2, std.abs(wl.x)), 1 - std.smoothstep(1.2, 3.2, std.abs(wl.y + sz.y * 0.03)));
  win = win * (1 - 0.85 * mull);
  const win2 = (1 - std.smoothstep(-4, 4, sdBox(p.sub(d.vec2f(sz.x * 0.17, sz.y * 0.8)), d.vec2f(sz.x * 0.05, sz.y * 0.07), 9))) * 0.4;
  const env = 0.05 + 2.2 * fres + 1.5 * win + win2;
  const refl = film.mul(light * env);
  let rgb = d.vec3f(toSrgb(refl.x), toSrgb(refl.y), toSrgb(refl.z));
  // a small bright point where the light itself is mirrored, and a thin line round the rim
  const dot = std.saturate(0.5 - (std.length(p.sub(d.vec2f(sz.x * 0.5, sz.y * 0.17))) - 2.6) / 1.1) * 0.7;
  const rim = (1 - std.smoothstep(0.4, 2.2, e)) * 0.22;
  const glint = dot + rim;
  rgb = rgb.add(d.vec3f(glint, glint, glint));
  // what is behind shows only faintly: it is a toast, its words must read
  let glass = std.saturate(0.9 + 0.1 * fres + glint);
  let a = cover * R.look.x;
  // the burst: a round hole with a bright rim of gathered liquid, and drops it has shed behind it
  const pr = R.pop.z;
  if (pr >= 0) {
    const rel = p.sub(R.pop.xy);
    const dist = std.length(rel);
    const ang = std.atan2(rel.y, rel.x);
    const wob = 1 + 0.01 * (std.sin(ang * 3 + R.pop.w) + 0.8 * std.sin(ang * 5 + R.pop.w * 1.7) + 0.6 * std.sin(ang * 8 + R.pop.w * 2.3));
    const edge = dist - pr * wob;
    const inHole = std.saturate(-edge * px + 0.5);
    a = a * (1 - inHole);
    const lip = std.saturate(-edge * px + 0.5) * std.saturate((edge + 1.9) * px + 0.5) * cover;
    rgb = std.mix(rgb, d.vec3f(0.91, 0.94, 1), lip * 0.85);
    a = std.max(a, lip * 0.85 * R.look.x);
    glass = std.max(glass, lip);
    let drops = 0.0;
    for (let k = 0; k < 26; k++) {
      const s = d.f32(k) + R.pop.w * 13;
      const da = 6.2831 * hash(s);
      const back = 3.5 + 11.5 * hash(s + 7.3);
      const rd = 0.6 + 1.1 * hash(s + 3.1);
      const c = R.pop.xy.add(d.vec2f(std.cos(da), std.sin(da)).mul(std.max(pr - back, 0)));
      const dd = std.length(p.sub(c)) - rd;
      drops = std.max(drops, std.saturate(-dd * px + 0.5) * std.step(back, pr));
    }
    drops = drops * cover;
    rgb = std.mix(rgb, d.vec3f(0.86, 0.9, 0.96), drops);
    a = std.max(a, drops * 0.8 * R.look.x);
    glass = std.max(glass, drops);
  }
  // premultiplied: the reflection is added to what is behind, which shows through as much as the glass lets it
  return d.vec4f(rgb.mul(a), a * glass);
});

/** the film on the GPU: steps it and draws it into a canvas the size of the toast */
export class FilmGPU {
  readonly nx: number; readonly ny: number;
  private P; private R; private hA; private hB; private wA; private wB; private psi; private mean; private lut;
  private advect; private forces; private avg; private render; private mg: Multigrid;
  private gAdv; private gFor; private gMean; private gRen;
  private device: GPUDevice;
  private I; private init; private gInit;
  steps = 0;

  /** table: the colour by thickness, baked from lut.ts (tools/bake-lut.mjs, assets/film.bin) */
  constructor(private root: TgpuRoot, format: GPUTextureFormat, readonly wPt: number, readonly hPt: number, table: Uint8Array) {
    this.device = root.device;
    const nx = Math.max(32, Math.round((wPt * CELLS) / 32) * 32), ny = Math.max(32, Math.round((hPt * CELLS) / 32) * 32);   // halves cleanly, for the multigrid
    this.nx = nx; this.ny = ny;
    const buf = (n: number) => root.createBuffer(arr(n)).$usage('storage');
    this.hA = buf(nx * ny); this.hB = buf(nx * ny); this.wA = buf(nx * ny); this.wB = buf(nx * ny);
    this.psi = buf(nx * ny); this.mean = buf(4);
    this.lut = root.createBuffer(d.arrayOf(d.vec4f, LUT_NM + 1)).$usage('storage');
    this.device.queue.writeBuffer(root.unwrap(this.lut), 0, table as Uint8Array<ArrayBuffer>);
    this.P = root.createBuffer(SimP).$usage('uniform');
    this.R = root.createBuffer(RenderP).$usage('uniform');

    this.advect = root.createGuardedComputePipeline((xu, yu) => {
      'use gpu';
      const P = advL.$.P;
      const xi = d.i32(xu);
      const yi = d.i32(yu);
      let u = (psiAt(xi, yi + 1) - psiAt(xi, yi - 1)) * 0.5;
      let v = (psiAt(xi - 1, yi) - psiAt(xi + 1, yi)) * 0.5;
      // a moving finger drags the film along with it: the flow of a stream function U G(r) (d x r), which moves
      // at U under the finger and turns back round it (so the film is neither squeezed nor stretched)
      if (P.stir2.z > 0.5) {
        const rx = d.f32(xu) - P.stir.x;
        const ry = d.f32(yu) - P.stir.y;
        const s2 = P.stir2.x * P.stir2.x;
        const g = P.k2.w * std.exp(-(rx * rx + ry * ry) / (2 * s2));
        const q = P.stir.z * ry - P.stir.w * rx;
        u = u + g * (P.stir.z - ry * q / s2);
        v = v + g * (P.stir.w + rx * q / s2);
      }
      const sx = d.f32(xu) - u;
      const sy = d.f32(yu) - v;
      const i = yi * d.i32(P.n.x) + xi;
      advL.$.hOut[i] = std.max(hCubic(sx, sy), 6);
      advL.$.wOut[i] = wLinear(sx, sy);
    });
    this.forces = root.createGuardedComputePipeline((xu, yu) => {
      'use gpu';
      const P = forL.$.P;
      const x = d.i32(xu);
      const y = d.i32(yu);
      const nx = d.i32(P.n.x);
      const ny = d.i32(P.n.y);
      const fx = d.f32(xu);
      const fy = d.f32(yu);
      let h = fh(x, y);
      h = h + P.k2.x * (fh(x - 1, y) + fh(x + 1, y) + fh(x, y - 1) + fh(x, y + 1) - 4 * h);
      let w = fw(x, y);
      // buoyancy: a torque wherever lighter film lies beside heavier, across gravity
      const dqx = (fq(x + 2, y) - fq(x - 2, y)) * 0.25;
      const dqy = (fq(x, y + 2) - fq(x, y - 2)) * 0.25;
      w = w + P.k.z * 0.05 * (P.g.y * dqx - P.g.x * dqy);
      w = w + P.k.w * (fw(x - 1, y) + fw(x + 1, y) + fw(x, y - 1) + fw(x, y + 1) - 4 * w);
      w = w * 0.993;                                                       // the air drags on the film: no endless sloshing
      // and the air around it is never quite still: a faint, slow, wide stirring keeps the bands meandering, as on
      // a bubble, without washing out the draining
      const ta = P.g.z * 0.0035;
      w = w + 0.00005 * (std.sin(fx * 0.014 + ta) * std.sin(fy * 0.045 - ta * 0.7) + 0.6 * std.sin(fx * 0.031 - ta * 1.3 + 1.7) * std.sin(fy * 0.07 + ta * 0.4));
      // draining, the high side fastest (high = against gravity)
      const up = std.clamp(0.5 - ((fx - d.f32(nx) * 0.5) * P.g.x + (fy - d.f32(ny) * 0.5) * P.g.y) / d.f32(ny), 0, 1.6);
      h = h * std.exp(-(P.k.x + P.k.y * up * up) * P.stir2.w);
      // black film
      // (over a few nanometres, not at one: a hard threshold leaves a ragged edge)
      h = h + (9 - h) * 0.3 * std.smoothstep(P.k2.z + 20, P.k2.z - 15, h);
      // marginal regeneration: thin film pulled out of the border, in patches that come and go
      const ph = P.g.w + P.g.z * 0.04;
      if (x < 4 || x >= nx - 4) {
        let s = 1.0;
        if (x >= nx - 4) {
          s = 1.3;
        }
        const patt = 0.5 + 0.5 * std.sin(fy * 0.16 + ph * s + 3 * std.sin(fy * 0.031 + ph));
        h = h * (1 - P.k2.y * 0.05 * std.saturate((patt - 0.45) * 3));
      }
      // a finger stirring: the curl of a small push along its path
      if (P.stir2.z > 0.5) {
        const rx = fx - P.stir.x;
        const ry = fy - P.stir.y;
        const s2 = P.stir2.x * P.stir2.x;
        const gb = P.stir2.y * std.exp(-(rx * rx + ry * ry) / (2 * s2));
        w = w + gb / s2 * (P.stir.z * ry - P.stir.w * rx);
      }
      const i = y * nx + x;
      forL.$.hOut[i] = std.max(h, 6);
      forL.$.wOut[i] = w;
    });
    this.I = root.createBuffer(InitP).$usage('uniform');
    this.init = root.createGuardedComputePipeline((xu, yu) => {
      'use gpu';
      const I = initL.$.I;
      const x = d.f32(xu);
      const y = d.f32(yu);
      const sv = y / d.f32(I.n.y - 1);
      let n = d.f32(0);
      for (let k = 0; k < 5; k++) {
        const wv = I.waves[k];
        n = n + wv.w * std.sin(x * wv.y + y * wv.z + wv.x);
      }
      let v = d.f32(0);
      for (let k = 0; k < 4; k++) {
        const sw = I.swirls[k];
        const dx = x - sw.x;
        const dy = y - sw.y;
        v = v + sw.w * std.exp(-(dx * dx + dy * dy) / (2 * sw.z * sw.z));
      }
      const i = d.i32(yu * I.n.x + xu);
      initL.$.h[i] = (220 + 500 * std.pow(sv, 0.9)) * (1 + n);
      initL.$.w[i] = v;
      initL.$.psi[i] = 0;
    });
    this.avg = root.createGuardedComputePipeline(() => {
      'use gpu';
      const P = meanL.$.P;
      const nx = d.i32(P.n.x);
      const ny = d.i32(P.n.y);
      let s = 0.0;
      let c = 0.0;
      for (let y = 2; y < ny; y += 8) {
        for (let x = 2; x < nx; x += 8) {
          s = s + meanL.$.h[y * nx + x];
          c = c + 1;
        }
      }
      meanL.$.mean[0] = s / std.max(c, 1);
    });
    this.gAdv = root.createBindGroup(advL, { P: this.P, psi: this.psi, hIn: this.hA, wIn: this.wA, hOut: this.hB, wOut: this.wB });
    this.gFor = root.createBindGroup(forL, { P: this.P, hIn: this.hB, wIn: this.wB, mean: this.mean, hOut: this.hA, wOut: this.wA });
    this.gMean = root.createBindGroup(meanL, { P: this.P, h: this.hA, mean: this.mean });
    this.gInit = root.createBindGroup(initL, { I: this.I, h: this.hA, w: this.wA, psi: this.psi });
    this.gRen = root.createBindGroup(renL, { R: this.R, h: this.hA, lut: this.lut });
    this.mg = new Multigrid(root, nx, ny, this.psi, this.wA);
    this.render = root.createRenderPipeline({
      vertex: common.fullScreenTriangle, fragment: filmFrag,
      targets: { format, blend: { color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' }, alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' } } },
    }).with(this.gRen);
    this.advect.sizeUniform.write(d.vec3u(nx, ny, 1));
    this.forces.sizeUniform.write(d.vec3u(nx, ny, 1));
    this.avg.sizeUniform.write(d.vec3u(1, 1, 1));
    this.init.sizeUniform.write(d.vec3u(nx, ny, 1));
  }

  /** a fresh film: thick, thinner up top, a little uneven. Its few random shapes are chosen here; the GPU fills the
   *  grid with them (a JS loop over every cell took a moment the toast's first frames could not spare) */
  reset(seed: number) {
    const { nx, ny } = this;
    let s = seed * 9301 + 49297;
    const rnd = () => { s = (s * 9301 + 49297) % 233280; return s / 233280; };
    // thick enough at the foot for the vivid second and third orders (magenta, blue, green, gold), not so thick that
    // it washes out into the pale higher ones; a few broad bumps (sums of sines: cheap, smooth)
    const waves = Array.from({ length: 5 }, () => d.vec4f(rnd() * 6.28, 0.004 + 0.012 * rnd(), 0.004 + 0.02 * rnd(), 0.06));
    // and a few slow swirls, as a film just pulled out has: they marble the bands before the air stills them
    const swirls = Array.from({ length: 4 }, () => {
      const sg = 0.22 * ny * (0.8 + 0.5 * rnd());
      return d.vec4f(nx * (0.12 + 0.76 * rnd()), ny * (0.25 + 0.5 * rnd()), sg, (rnd() < 0.5 ? -1 : 1) * (1.1 + 0.7 * rnd()) / sg);
    });
    this.I.write({ n: d.vec4u(nx, ny, 0, 0), waves, swirls });
    this.P.writePartial({ n: d.vec4u(nx, ny, 0, 0) });                // the mean below reads the grid's size from here
    const enc = this.device.createCommandEncoder();
    const pass = enc.beginComputePass();
    this.init.pipeline.with(this.gInit).with(pass).dispatchWorkgroups(Math.ceil(nx / 16), Math.ceil(ny / 16));
    this.avg.pipeline.with(this.gMean).with(pass).dispatchWorkgroups(1, 1);
    pass.end();
    this.device.queue.submit([enc.finish()]);
    this.steps = 0;
  }

  /** n steps in one compute pass (the uniforms are the frame's: a queue write lands before the whole submit);
   *  p.g.z (steps so far) is filled in here */
  step(n: number, p: SimIn) {
    if (n <= 0) return;
    this.P.write({ ...p, g: d.vec4f(p.g.x, p.g.y, this.steps, p.g.w) });
    const enc = this.device.createCommandEncoder();
    const wgx = Math.ceil(this.nx / 16), wgy = Math.ceil(this.ny / 16);
    const pass = enc.beginComputePass();
    for (let k = 0; k < n; k++) {
      this.advect.pipeline.with(this.gAdv).with(pass).dispatchWorkgroups(wgx, wgy);
      this.forces.pipeline.with(this.gFor).with(pass).dispatchWorkgroups(wgx, wgy);
      this.mg.vcycle(pass);
      if (this.steps % 4 === 0) this.avg.pipeline.with(this.gMean).with(pass).dispatchWorkgroups(1, 1);
      this.steps++;
    }
    pass.end();
    this.device.queue.submit([enc.finish()]);
  }


  draw(view: GPUTextureView, r: RenderIn) {
    this.R.write(r);
    const enc = this.device.createCommandEncoder();
    const pass = enc.beginRenderPass({ colorAttachments: [{ view, loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 0] }] });
    this.render.with(pass).draw(3);
    pass.end();
    this.device.queue.submit([enc.finish()]);
  }
}
