// The lock screen's water, on the GPU (TypeGPU): a pale bowl of still water with light playing on its bottom,
// pepper floating on it, and the soap. Where soap touches the surface its tension drops; the cleaner surface around
// pulls away from it (Marangoni flow), so a clean disc opens and spreads, fast then slower (R ~ t^3/4). Everything on
// the surface is swept outward: what lay inside the disc is packed into a ring at its edge, the surface beyond moves
// out just enough to make room (it keeps its area). The ring of raised water at the front bends the light below it.
// A bead of soap gathers on a fingertip that is held down.
import { common, d, std, tgpu, type TgpuRoot } from 'typegpu';
import { LUT_NM, filmTable } from './lut';

export const PEPPER = 5200;

const WaterP = d.struct({
  res: d.vec4f,     // screen (pt), device pixels a point, time (s)
  soap: d.vec4f,    // where the soap touched, the front's radius (pt, < 0 before any), the packed ring's width
  bead: d.vec4f,    // the bead on a fingertip: x, y, radius (0 = none), how far it has gathered 0..1
  fade: d.vec4f,    // pepper's opacity (fades in when it is sprinkled again), -, -, -
});

const layout = tgpu.bindGroupLayout({
  W: { uniform: WaterP },
  lut: { storage: (n: number) => d.arrayOf(d.vec4f, n) },
});
const grainLayout = tgpu.vertexLayout((n: number) => d.arrayOf(d.vec4f, n), 'instance');
const CORNERS = tgpu.const(d.arrayOf(d.vec2f, 6), [d.vec2f(-1, -1), d.vec2f(1, -1), d.vec2f(1, 1), d.vec2f(-1, -1), d.vec2f(1, 1), d.vec2f(-1, 1)]);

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
const toSrgb = (c: d.v3f) => {
  'use gpu';
  return std.pow(std.saturate(c), d.vec3f(1 / 2.2, 1 / 2.2, 1 / 2.2));
};
const filmColor = (nm: number) => {
  'use gpu';
  const t = std.clamp(nm, 0, LUT_NM - 1);
  const i = d.i32(std.floor(t));
  return std.mix(layout.$.lut[i].xyz, layout.$.lut[i + 1].xyz, t - std.floor(t));
};

/** where the spreading soap has carried a point of the surface */
const sweep = (p: d.v2f) => {
  'use gpu';
  const S = layout.$.W.soap;
  if (S.z <= 0) {
    return d.vec2f(p);
  }
  const rel = p.sub(S.xy);
  const r0 = std.max(std.length(rel), 0.001);
  const R = S.z;
  const outer = (R + S.w) * (R + S.w) - R * R;
  let r1 = std.sqrt(r0 * r0 + outer);
  if (r0 < R) {
    r1 = std.sqrt(R * R + (r0 * r0) / (R * R) * outer);
  }
  return S.xy.add(rel.mul(r1 / r0));
};

// ---- the water
const waterFrag = tgpu.fragmentFn({ in: { uv: d.vec2f }, out: d.vec4f })(({ uv }) => {
  'use gpu';
  const W = layout.$.W;
  const p = uv.mul(W.res.xy);
  const t = W.res.w;
  let q = d.vec2f(p);
  let lit = d.f32(0);
  let shade = d.f32(0);
  let shimmer = d.vec3f(0, 0, 0);
  let shimA = d.f32(0);
  if (W.soap.z > 0) {
    const rel = p.sub(W.soap.xy);
    const r = std.length(rel);
    const u = rel.div(std.max(r, 0.001));
    const R = W.soap.z;
    const sw = 9 + 0.04 * R;
    const x = (r - R - 4) / sw;
    const ridge = std.exp(-x * x);
    q = p.add(u.mul(-x * ridge * 5));                                   // the raised ring bends the bottom's light
    const toLight = std.saturate(-(u.x * 0.6 + u.y * 0.8));
    const xl = (r - R + 1) / (sw * 0.3);
    lit = std.exp(-xl * xl) * (0.35 + 0.65 * toLight);
    const xs = (r - R - 9) / (sw * 0.6);
    shade = std.exp(-xs * xs);
    // soap itself, thinning as it spreads: a faint film colour near where it landed
    const rr = r / 46;
    shimA = std.saturate(1 - rr) * std.saturate(1 - R / 900) * 0.18;
    shimmer = toSrgb(filmColor(160 + 700 * rr * rr + 30 * std.sin(t * 2)));
  }
  let col = std.mix(d.vec3f(0.902, 0.925, 0.933), d.vec3f(0.824, 0.863, 0.878), uv.y);
  const s = q.mul(1 / 52).add(d.vec2f(t * 0.05, t * 0.035));
  const n1 = vnoise(s) + 0.5 * vnoise(s.mul(2.1).add(d.vec2f(3.1, 1.7)));
  const n2 = vnoise(s.add(d.vec2f(5.2, 9.1)).add(d.vec2f(-t * 0.04, t * 0.02))) + 0.5 * vnoise(s.mul(2.3).add(d.vec2f(7.7, 2.2)));
  const caus = std.pow(std.saturate(1 - std.abs(n1 - n2) * 2.6), 5);
  col = col.add(d.vec3f(0.035, 0.035, 0.035).mul(caus));
  col = col.add(d.vec3f(0.5, 0.5, 0.5).mul(lit));
  col = std.mix(col, d.vec3f(0.44, 0.54, 0.58), shade * 0.12);
  col = std.mix(col, shimmer, shimA);
  return d.vec4f(col, 1);
});

// ---- the pepper: one quad a grain; its shadow on the bottom first
const GRAIN_OUT = { pos: d.builtin.position, q: d.vec2f, g: d.interpolate('flat', d.vec4f) };
const grainQuad = (vi: number, a: d.v4f, shadow: number) => {
  'use gpu';
  const W = layout.$.W;
  const k = CORNERS.$[vi];
  const t = W.res.w;
  const seed = a.w;
  const drift = d.vec2f(std.sin(t * 0.3 + seed * 6.1), std.cos(t * 0.27 + seed * 4.3)).mul(1.2);
  let c = sweep(a.xy.add(drift));
  const pad = a.z * (1.6 + shadow * 1.2);
  c = c.add(d.vec2f(1.0, 3.6).mul(shadow));
  const p = c.add(k.mul(pad));
  const clip = d.vec2f(p.x / W.res.x * 2 - 1, 1 - p.y / W.res.y * 2);
  return { pos: d.vec4f(clip, 0, 1), q: k.mul(pad), g: d.vec4f(a.z, seed, shadow, 0) };
};
const grainVert = tgpu.vertexFn({ in: { vi: d.builtin.vertexIndex, a: d.vec4f }, out: GRAIN_OUT })((i) => {
  'use gpu';
  return grainQuad(i.vi, i.a, 0);
});
const shadowVert = tgpu.vertexFn({ in: { vi: d.builtin.vertexIndex, a: d.vec4f }, out: GRAIN_OUT })((i) => {
  'use gpu';
  return grainQuad(i.vi, i.a, 1);
});
/** a flake: irregular, a little longer one way, its outline wobbling with the angle */
const flake = (q: d.v2f, size: number, seed: number) => {
  'use gpu';
  const ang = 6.2831 * std.fract(seed * 7.13);
  const ca = std.cos(ang);
  const sa = std.sin(ang);
  const qr = d.vec2f(q.x * ca + q.y * sa, (-q.x * sa + q.y * ca) / (0.65 + 0.35 * std.fract(seed * 3.7)));
  const th = std.atan2(qr.y, qr.x);
  const rad = size * (1 + 0.16 * std.sin(th * 3 + seed * 11) + 0.1 * std.sin(th * 5 + seed * 23) + 0.06 * std.sin(th * 7 + seed * 5));
  return std.length(qr) - rad;
};
const grainFrag = tgpu.fragmentFn({ in: { q: d.vec2f, g: d.interpolate('flat', d.vec4f) }, out: d.vec4f })((i) => {
  'use gpu';
  const W = layout.$.W;
  const px = W.res.z;
  const sd = flake(i.q, i.g.x, i.g.y);
  if (i.g.z > 0.5) {
    const a = std.saturate(0.5 - sd / (0.6 + i.g.x * 0.5)) * 0.16 * W.fade.x;
    return d.vec4f(d.vec3f(0.27, 0.36, 0.4).mul(a), a);
  }
  const a = std.saturate(0.5 - sd * px) * W.fade.x;
  const tone = 0.07 + 0.09 * std.fract(i.g.y * 13.7);
  const col = d.vec3f(tone * 1.15, tone, tone * 0.82);
  return d.vec4f(col.mul(a), a);
});

// ---- a bead of soap on the fingertip
const beadFrag = tgpu.fragmentFn({ in: { uv: d.vec2f }, out: d.vec4f })(({ uv }) => {
  'use gpu';
  const W = layout.$.W;
  const p = uv.mul(W.res.xy);
  const rad = W.bead.z;
  const rel = p.sub(W.bead.xy);
  const rr = std.length(rel) / std.max(rad, 0.001);
  const px = W.res.z;
  const cover = std.saturate((rad - std.length(rel)) * px + 0.5);
  const sh = std.saturate(1 - std.length(p.sub(W.bead.xy.add(d.vec2f(1.5, 3.5)))) / (rad * 1.25)) * 0.18 * W.bead.w;
  const th = 330 + 520 * rr * rr * rr + 60 * std.sin(std.atan2(rel.y, rel.x) * 3);
  const film = toSrgb(filmColor(th).mul(1.4));
  const rim = std.smoothstep(0.55, 1, rr);
  const glint = std.saturate(1 - std.length(rel.add(d.vec2f(rad * 0.35, rad * 0.4))) / (rad * 0.2));
  const a = cover * (0.25 + 0.55 * rim) * W.bead.w;
  let col = std.mix(d.vec3f(0.95, 0.97, 0.98), film, rim);
  col = std.mix(col, d.vec3f(1, 1, 1), glint);
  const aa = std.max(a, glint * cover * W.bead.w);
  const outA = aa + sh * (1 - aa);
  const outC = col.mul(aa).add(d.vec3f(0.24, 0.33, 0.38).mul(sh * (1 - aa)));
  return d.vec4f(outC, outA);
});

const PREMUL = { color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' }, alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' } } as const;

export class WaterGPU {
  private U; private inst; private group; private water; private grains; private shadows; private bead; private device: GPUDevice;
  /** the frame's uniforms in WaterP order (4 vec4f: res, soap, bead, fade): the caller fills it, draw() uploads it */
  readonly u = new Float32Array(16); private ub: GPUBuffer;
  constructor(private root: TgpuRoot, format: GPUTextureFormat) {
    this.device = root.device;
    if (d.sizeOf(WaterP) !== this.u.byteLength) throw new Error(`WaterP is ${d.sizeOf(WaterP)} bytes, expected ${this.u.byteLength}`);
    this.U = root.createBuffer(WaterP).$usage('uniform'); this.ub = root.unwrap(this.U);
    const lut = root.createBuffer(d.arrayOf(d.vec4f, LUT_NM + 1)).$usage('storage');
    this.device.queue.writeBuffer(root.unwrap(lut), 0, filmTable(1.34, 0.5, 0.85) as Float32Array<ArrayBuffer>);
    this.inst = root.createBuffer(d.arrayOf(d.vec4f, PEPPER)).$usage('vertex');
    this.group = root.createBindGroup(layout, { W: this.U, lut });
    this.water = root.createRenderPipeline({ vertex: common.fullScreenTriangle, fragment: waterFrag, targets: { format } }).with(this.group);
    this.shadows = root.createRenderPipeline({ attribs: { a: grainLayout.attrib }, vertex: shadowVert, fragment: grainFrag, targets: { format, blend: PREMUL } }).with(this.group).with(grainLayout, this.inst);
    this.grains = root.createRenderPipeline({ attribs: { a: grainLayout.attrib }, vertex: grainVert, fragment: grainFrag, targets: { format, blend: PREMUL } }).with(this.group).with(grainLayout, this.inst);
    this.bead = root.createRenderPipeline({ vertex: common.fullScreenTriangle, fragment: beadFrag, targets: { format, blend: PREMUL } }).with(this.group);
  }
  /** sprinkle the pepper over the screen and a little beyond (some in clumps, as it falls) */
  sprinkle(w: number, h: number, seed: number) {
    let s = seed * 7919 + 13;
    const rnd = () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; };
    const gauss = () => Math.sqrt(-2 * Math.log(rnd() + 1e-9)) * Math.cos(6.2831853 * rnd());
    const centres: [number, number][] = [];
    for (let k = 0; k < 80; k++) centres.push([-40 + rnd() * (w + 80), -40 + rnd() * (h + 80)]);
    const a = new Float32Array(PEPPER * 4);
    for (let i = 0; i < PEPPER; i++) {
      let x: number, y: number;
      if (rnd() < 0.3) { const c = centres[Math.floor(rnd() * centres.length)]; x = c[0] + gauss() * 7; y = c[1] + gauss() * 7; }
      else { x = -60 + rnd() * (w + 120); y = -60 + rnd() * (h + 120); }
      const big = rnd() < 0.06 ? 1.6 : 1;
      a[i * 4] = x; a[i * 4 + 1] = y; a[i * 4 + 2] = (0.45 + 0.9 * rnd()) * big; a[i * 4 + 3] = rnd();
    }
    this.device.queue.writeBuffer(this.root.unwrap(this.inst), 0, a as Float32Array<ArrayBuffer>);
  }
  draw(view: GPUTextureView) {
    const u = this.u;
    this.device.queue.writeBuffer(this.ub, 0, u);
    const enc = this.device.createCommandEncoder();
    const pass = enc.beginRenderPass({ colorAttachments: [{ view, loadOp: 'clear', storeOp: 'store', clearValue: [0.9, 0.92, 0.93, 1] }] });
    this.water.with(pass).draw(3);
    if (u[12] > 0.001) {
      this.shadows.with(pass).draw(6, PEPPER);
      this.grains.with(pass).draw(6, PEPPER);
    }
    if (u[10] > 0.01) this.bead.with(pass).draw(3);
    pass.end();
    this.device.queue.submit([enc.finish()]);
  }
}
