// A slab of blue jelly as a button, on the GPU (TypeGPU). The jelly minds how fast it is pressed, as silly putty does
// (a Maxwell material: a spring and a damper in series):
//   u   elastic give: the surface under a finger springs down at once and, let go, springs back; what it does in
//       between travels across the slab as ripples (a damped wave equation, one cell a point)
//   c   creep: under a held finger the jelly flows away slowly, so the finger sinks; jelly pushed aside heaps up round
//       it. Let go, and the dent fills back in, slowly, without springing.
// A quick tap is only the spring: the finger is pushed back out and the slab rings. A slow press is mostly the flow:
// the finger sinks to the bottom, and that is what sends.
// The picture: the slab's height (rounded shoulders + u + c) bends the page and the label seen through it, colours
// them by the depth of jelly the light crosses, and catches a soft box and a lamp above.
import { common, d, std, tgpu, type TgpuRoot } from 'typegpu';

const JelP = d.struct({
  grid: d.vec4f,     // cells across, down, steps so far, -
  slab: d.vec4f,     // the slab in the canvas (pt): x, y, w, h
  slab2: d.vec4f,    // corner radius, shoulder (pt), -, -
  finger: d.vec4f,   // x, y (pt, canvas), pressing 0/1, how fast the jelly creeps away under it (pt/s)
  k: d.vec4f,        // wave speed^2 * dt^2, damping, spring of the finger's give, depth of the give (pt)
  k2: d.vec4f,       // dt, creep relax time (s), deepest dent (pt), -
});

const RenP = d.struct({
  size: d.vec4f,     // canvas (pt), device pixels a point, time
  slab: d.vec4f,
  slab2: d.vec4f,    // corner radius, shoulder, which label (0 send, 1 sent), -
  finger: d.vec4f,   // x, y, shown 0..1 (a touch marker for recordings), -
  grid: d.vec4f,     // cells across, down, -, -
});

const arr = (n: number) => d.arrayOf(d.f32, n);
const simL = tgpu.bindGroupLayout({
  P: { uniform: JelP },
  u: { storage: arr },
  uPrev: { storage: arr },
  c: { storage: arr },
  uOut: { storage: arr, access: 'mutable' },
  cOut: { storage: arr, access: 'mutable' },
});
const renL = tgpu.bindGroupLayout({
  R: { uniform: RenP },
  u: { storage: arr },
  c: { storage: arr },
  send: { storage: arr },
  sent: { storage: arr },
});

const sdBox = (q: d.v2f, hs: d.v2f, rad: number) => {
  'use gpu';
  const dq = std.abs(q).sub(hs).add(d.vec2f(rad, rad));
  return std.length(std.max(dq, d.vec2f(0, 0))) + std.min(std.max(dq.x, dq.y), 0) - rad;
};

// ---- the step
const cell = tgpu.fn([d.i32, d.i32], d.f32)((x, y) => {
  'use gpu';
  const nx = d.i32(simL.$.P.grid.x);
  const ny = d.i32(simL.$.P.grid.y);
  if (x < 0 || y < 0 || x >= nx || y >= ny) {
    return 0;
  }
  return simL.$.u[y * nx + x];
});
const step = (xu: number, yu: number) => {
  'use gpu';
  const P = simL.$.P;
  const nx = d.i32(P.grid.x);
  const x = d.i32(xu);
  const y = d.i32(yu);
  const i = y * nx + x;
  const p = d.vec2f(d.f32(xu) + 0.5, d.f32(yu) + 0.5);
  const sd = sdBox(p.sub(P.slab.xy).sub(P.slab.zw.mul(0.5)), P.slab.zw.mul(0.5), P.slab2.x);
  if (sd > -1) {
    simL.$.uOut[i] = 0;
    simL.$.cOut[i] = 0;
    return;
  }
  const u = simL.$.u[i];
  const up = simL.$.uPrev[i];
  const lap = cell(x - 1, y) + cell(x + 1, y) + cell(x, y - 1) + cell(x, y + 1) - 4 * u;
  let force = d.f32(0);
  let c = simL.$.c[i];
  const r = std.length(p.sub(P.finger.xy));
  const g = std.exp(-(r * r) / (2 * 15 * 15));
  if (P.finger.z > 0.5) {
    force = -P.k.z * (u + P.k.w * g) * g;                                   // the finger's give pulls the surface down
    const ring = std.exp(-((r - 30) * (r - 30)) / (2 * 11 * 11));
    c = c - P.finger.w * P.k2.x * (g - 0.42 * ring);                         // creep: away from under it, heaped round it
    c = std.clamp(c, -P.k2.z, 4);
  } else {
    c = c * std.exp(-P.k2.x / P.k2.y);                                        // and back, slowly
  }
  const un = 2 * u - up + P.k.x * lap - P.k.y * (u - up) + force;
  simL.$.uOut[i] = std.clamp(un, -8, 8);
  simL.$.cOut[i] = c;
};

// ---- the picture
const field = tgpu.fn([d.vec2f], d.f32)((p) => {
  'use gpu';
  const R = renL.$.R;
  const nx = d.i32(R.grid.x);
  const ny = d.i32(R.grid.y);
  const g = p.sub(d.vec2f(0.5, 0.5));
  const x0f = std.floor(g.x);
  const y0f = std.floor(g.y);
  const tx = g.x - x0f;
  const ty = g.y - y0f;
  const x0 = std.clamp(d.i32(x0f), 0, nx - 2);
  const y0 = std.clamp(d.i32(y0f), 0, ny - 2);
  const i = y0 * nx + x0;
  const a = renL.$.u[i] + renL.$.c[i];
  const b = renL.$.u[i + 1] + renL.$.c[i + 1];
  const e = renL.$.u[i + nx] + renL.$.c[i + nx];
  const f = renL.$.u[i + nx + 1] + renL.$.c[i + nx + 1];
  return std.mix(std.mix(a, b, tx), std.mix(e, f, tx), ty);
});
/** how deep the dent under the finger is (pt): the slab's outline swells out by part of it */
const swell = tgpu.fn([d.vec2f], d.vec2f)((p) => {
  'use gpu';
  const R = renL.$.R;
  const fp = R.finger.xy;
  const depth = -std.min(field(fp), 0);
  const rel = p.sub(fp);
  const r = std.max(std.length(rel), 0.001);
  return rel.mul(-0.42 * depth * std.exp(-(r / 85) * (r / 85)) / r);
});
/** the slab's height at a point (pt), and how far inside its outline the point is */
const height = tgpu.fn([d.vec2f], d.vec2f)((p) => {
  'use gpu';
  const R = renL.$.R;
  const q = p.add(swell(p));
  const sd = sdBox(q.sub(R.slab.xy).sub(R.slab.zw.mul(0.5)), R.slab.zw.mul(0.5), R.slab2.x);
  const E = R.slab2.y;
  const din = std.min(-sd, E);
  const hb = std.sqrt(std.max(E * E - (E - din) * (E - din), 0));
  let h = hb + field(p) * (hb / E);
  h = std.max(h, 0.15);
  if (sd > 0) {
    h = 0;
  }
  return d.vec2f(h, -sd);
});
const labelAt = tgpu.fn([d.vec2f], d.f32)((p) => {
  'use gpu';
  const R = renL.$.R;
  // the label bitmaps are 362 x 96 pt at 3 px a point (tools/labels.py), centred on the slab whatever its width
  const l = p.sub(R.slab.xy).sub(d.vec2f((R.slab.z - 362) * 0.5, (R.slab.w - 96) * 0.5)).mul(3);
  const lx = d.i32(std.floor(l.x));
  const ly = d.i32(std.floor(l.y));
  const w = d.i32(1086);
  const hh = d.i32(288);
  if (lx < 0 || ly < 0 || lx >= w || ly >= hh) {
    return 0;
  }
  const i = ly * w + lx;
  if (R.slab2.z > 0.5) {
    return renL.$.sent[i];
  }
  return renL.$.send[i];
});
const PAGE = d.vec3f(0.949, 0.949, 0.969);

const jellyFrag = tgpu.fragmentFn({ in: { uv: d.vec2f }, out: d.vec4f })(({ uv }) => {
  'use gpu';
  const R = renL.$.R;
  const p = uv.mul(R.size.xy);
  const hs = height(p);
  const H = hs.x;
  const inside = std.saturate(hs.y * R.size.z + 0.5);
  // the page: the jelly's shadow on it, blue, with the light it gathers along its foot
  const below = height(p.sub(d.vec2f(0, 6)));
  const shadowIn = std.saturate(below.y / 9 + 0.5);
  let page = std.mix(PAGE, d.vec3f(0.17, 0.37, 0.72), shadowIn * 0.22);
  const foot = height(p.sub(d.vec2f(0, 2.5)));
  const caus = std.saturate(1 - std.abs(foot.y) / 3) * std.saturate(-hs.y / 2);
  page = page.add(d.vec3f(0.5, 0.7, 1).mul(caus * 0.35));
  if (inside <= 0) {
    return d.vec4f(page, 1);
  }
  // the surface
  const hx = height(p.add(d.vec2f(1, 0))).x - height(p.sub(d.vec2f(1, 0))).x;
  const hy = height(p.add(d.vec2f(0, 1))).x - height(p.sub(d.vec2f(0, 1))).x;
  const gx = hx * 0.5;
  const gy = hy * 0.5;
  const slope2 = gx * gx + gy * gy;
  const nz = 1 / std.sqrt(1 + slope2);
  const nx = -gx * nz;
  const ny = -gy * nz;
  // what is seen through it, bent: the page, and the label inside the jelly
  const bend = d.vec2f(gx, gy).mul(9);
  const lab = labelAt(p.sub(bend.mul(0.45)));
  const path = (H + 3.5) * (1 + 0.9 * slope2);
  const absorb = d.vec3f(std.exp(-path * 0.075), std.exp(-path * 0.04), std.exp(-path * 0.01));
  let col = PAGE.mul(absorb);
  col = std.mix(col, d.vec3f(0.957, 0.973, 1), lab * 0.92);
  const yrel = std.saturate((p.y - R.slab.y) / R.slab.w);
  col = col.add(d.vec3f(0.25, 0.55, 1).mul(0.16 * (1.1 - 0.8 * yrel)));
  // a soft box above and a lamp near by, seen in the surface
  const rx = 2 * nz * nx;
  const ry = 2 * nz * ny;
  const up = -ry;
  const panel = std.smoothstep(0.08, 0.22, up) * (1 - std.smoothstep(1.1, 1.4, up)) * (1 - std.smoothstep(0.55, 0.8, std.abs(rx)));
  const bwx = rx + (p.x - (R.slab.x + R.slab.z * 0.5)) / 150;
  const bwy = ry + (p.y - (R.slab.y + R.slab.w * 0.3)) / 150;
  const bar = (1 - std.smoothstep(0.5, 0.62, std.abs(bwx))) * (1 - std.smoothstep(0.04, 0.1, std.abs(bwy)));
  const fres = 0.06 + 0.94 * std.pow(1 - nz, 3);
  const spec = (0.75 * panel + 0.5 * bar) * (0.35 + 0.65 * std.saturate(fres * 4));
  col = col.add(d.vec3f(spec, spec, spec).mul(0.85));
  // light leaving through the bottom rim
  const exitl = std.saturate(1 - hs.y / 3.5) * std.smoothstep(0.55, 0.95, yrel);
  col = col.add(d.vec3f(0.61, 0.78, 1).mul(exitl * 0.35));
  // a touch marker for recordings
  const fr = std.length(p.sub(R.finger.xy));
  const ring = std.saturate(1 - std.abs(fr - 19) / 1.2) * 0.18 + std.saturate((19 - fr) * R.size.z) * 0.07;
  col = std.mix(col, d.vec3f(0, 0, 0), ring * R.finger.z);
  return d.vec4f(std.mix(page, col, inside), 1);
});

export class JellyGPU {
  readonly nx: number; readonly ny: number;
  private P; private R; private u0; private u1; private u2; private c0; private c1; private send; private sent;
  private sim; private groups: ReturnType<JellyGPU['mkGroups']>; private draw; private device: GPUDevice;
  private k = 0; steps = 0;
  /** the uniforms in JelP / RenP order (6 and 5 vec4f): the caller fills them, step() and render() upload them */
  readonly pu = new Float32Array(24); readonly ru = new Float32Array(20); private pb: GPUBuffer; private rb: GPUBuffer;
  constructor(private root: TgpuRoot, format: GPUTextureFormat, wPt: number, hPt: number, labels: [Uint8Array, Uint8Array]) {
    this.device = root.device;
    const nx = Math.round(wPt), ny = Math.round(hPt);
    this.nx = nx; this.ny = ny;
    const buf = (n: number) => root.createBuffer(arr(n)).$usage('storage');
    this.u0 = buf(nx * ny); this.u1 = buf(nx * ny); this.u2 = buf(nx * ny); this.c0 = buf(nx * ny); this.c1 = buf(nx * ny);
    const lab = (b: Uint8Array) => {
      const f = new Float32Array(b.length); for (let i = 0; i < b.length; i++) f[i] = b[i] / 255;
      const g = buf(b.length); this.device.queue.writeBuffer(root.unwrap(g), 0, f as Float32Array<ArrayBuffer>); return g;
    };
    this.send = lab(labels[0]); this.sent = lab(labels[1]);
    this.P = root.createBuffer(JelP).$usage('uniform');
    this.R = root.createBuffer(RenP).$usage('uniform');
    if (d.sizeOf(JelP) !== this.pu.byteLength || d.sizeOf(RenP) !== this.ru.byteLength) throw new Error('uniform layout differs from the arrays');
    this.pb = root.unwrap(this.P); this.rb = root.unwrap(this.R);
    this.sim = root.createGuardedComputePipeline((x, y) => { 'use gpu'; step(x, y); });
    this.sim.sizeUniform.write(d.vec3u(nx, ny, 1));
    this.groups = this.mkGroups();
    this.draw = root.createRenderPipeline({ vertex: common.fullScreenTriangle, fragment: jellyFrag, targets: { format } });
  }
  private mkGroups() {
    const r = this.root;
    // three elastic buffers turn round (prev, now, next); the creep field ping-pongs
    const sim = [
      r.createBindGroup(simL, { P: this.P, u: this.u1, uPrev: this.u0, c: this.c0, uOut: this.u2, cOut: this.c1 }),
      r.createBindGroup(simL, { P: this.P, u: this.u2, uPrev: this.u1, c: this.c1, uOut: this.u0, cOut: this.c0 }),
      r.createBindGroup(simL, { P: this.P, u: this.u0, uPrev: this.u2, c: this.c0, uOut: this.u1, cOut: this.c1 }),
      r.createBindGroup(simL, { P: this.P, u: this.u1, uPrev: this.u0, c: this.c1, uOut: this.u2, cOut: this.c0 }),
      r.createBindGroup(simL, { P: this.P, u: this.u2, uPrev: this.u1, c: this.c0, uOut: this.u0, cOut: this.c1 }),
      r.createBindGroup(simL, { P: this.P, u: this.u0, uPrev: this.u2, c: this.c1, uOut: this.u1, cOut: this.c0 }),
    ];
    // after step k the newest elastic field is the k-th's uOut, and the creep field its cOut
    const out = [[this.u2, this.c1], [this.u0, this.c0], [this.u1, this.c1], [this.u2, this.c0], [this.u0, this.c1], [this.u1, this.c0]] as const;
    const ren = out.map(([u, c]) => r.createBindGroup(renL, { R: this.R, u, c, send: this.send, sent: this.sent }));
    return { sim, ren };
  }
  step(n: number) {
    if (n <= 0) return;
    this.device.queue.writeBuffer(this.pb, 0, this.pu);
    const enc = this.device.createCommandEncoder();
    const pass = enc.beginComputePass();
    const wgx = Math.ceil(this.nx / 16), wgy = Math.ceil(this.ny / 16);
    for (let s = 0; s < n; s++) {
      this.sim.pipeline.with(this.groups.sim[this.k]).with(pass).dispatchWorkgroups(wgx, wgy);
      this.k = (this.k + 1) % 6; this.steps++;
    }
    pass.end();
    this.device.queue.submit([enc.finish()]);
  }
  render(view: GPUTextureView) {
    this.device.queue.writeBuffer(this.rb, 0, this.ru);
    const last = (this.k + 5) % 6;
    const enc = this.device.createCommandEncoder();
    const pass = enc.beginRenderPass({ colorAttachments: [{ view, loadOp: 'clear', storeOp: 'store', clearValue: [0.949, 0.949, 0.969, 1] }] });
    this.draw.with(this.groups.ren[last]).with(pass).draw(3);
    pass.end();
    this.device.queue.submit([enc.finish()]);
  }
}
