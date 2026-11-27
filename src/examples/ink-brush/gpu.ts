// Ink Brush engine — TypeGPU. The paper is a grid of cells, each holding water, wet ink and dried ink.
//   stamp  the brush's dabs this frame: water and ink go into the cells under it. A loaded brush lays an even dab; as
//          it runs dry its bristles part and leave streaks (dry brush, 飛白)
//   flow   water spreads along the paper's fibres (which make the edges feathered, not round); wet ink spreads with
//          it and is carried towards where the water is thinning, so a drying stroke darkens at its edges; water
//          evaporates; where the paper has dried the ink is fixed for good
//   paper  the dried and wet ink over a warm paper with a visible grain; wet paper is a little darker
import { common, d, std, tgpu, type TgpuRoot } from 'typegpu';

export const MAXDABS = 96;

const SimP = d.struct({
  n: d.vec4u,       // grid width, height, dabs, -
  box: d.vec4f,     // the dabs' bounding box (cells): x0, y0, x1, y1
  k: d.vec4f,       // spread of water, spread of ink, evaporation, edge darkening
});
export type SimP = d.Infer<typeof SimP>;
const RenP = d.struct({
  g: d.vec4f,       // grid width, height, -, -
  seal: d.vec4f,    // the seal: x, y (0..1 of the screen), size (0..1 of the width), shown (0..1)
});
export type RenP = d.Infer<typeof RenP>;

const f32s = (n: number) => d.arrayOf(d.f32, n);
const stampL = tgpu.bindGroupLayout({
  P: { uniform: SimP },
  dabs: { storage: (n: number) => d.arrayOf(d.vec4f, n) },   // per dab: x, y (cells), radius (cells), ink | water, direction x, y, seed
  water: { storage: f32s, access: 'mutable' },
  ink: { storage: f32s, access: 'mutable' },
});
const flowL = tgpu.bindGroupLayout({
  P: { uniform: SimP },
  wIn: { storage: f32s },
  iIn: { storage: f32s },
  wOut: { storage: f32s, access: 'mutable' },
  iOut: { storage: f32s, access: 'mutable' },
  fixed: { storage: f32s, access: 'mutable' },
});
const renL = tgpu.bindGroupLayout({
  R: { uniform: RenP },
  water: { storage: f32s },
  ink: { storage: f32s },
  fixed: { storage: f32s },
});

const hash = (x: number, y: number) => {
  'use gpu';
  return std.fract(std.sin(x * 127.1 + y * 311.7) * 43758.5453);
};
/** how readily the paper takes water here: long fibres, mostly along one way */
const fibre = (x: number, y: number) => {
  'use gpu';
  const a = std.sin(x * 0.9 + std.sin(y * 0.21) * 3) * std.sin(y * 0.37 + x * 0.05);
  const b = hash(std.floor(x * 0.5), std.floor(y * 0.25));
  return 0.55 + 0.25 * a + 0.25 * b;
};

export class InkEngine {
  private stamp; private flow; private paper;
  private P; private R; private dabs; private wA; private wB; private iA; private iB; private fixed;
  private gStamp; private gAB; private gBA; private gRen;
  private device: GPUDevice;
  constructor(private root: TgpuRoot, format: GPUTextureFormat, readonly gx: number, readonly gy: number) {
    this.device = root.device;
    const n = gx * gy;
    const buf = () => root.createBuffer(f32s(n)).$usage('storage');
    this.wA = buf(); this.wB = buf(); this.iA = buf(); this.iB = buf(); this.fixed = buf();
    this.P = root.createBuffer(SimP).$usage('uniform');
    this.R = root.createBuffer(RenP).$usage('uniform');
    this.dabs = root.createBuffer(d.arrayOf(d.vec4f, MAXDABS * 2)).$usage('storage');
    this.gStamp = root.createBindGroup(stampL, { P: this.P, dabs: this.dabs, water: this.wA, ink: this.iA });
    this.gAB = root.createBindGroup(flowL, { P: this.P, wIn: this.wA, iIn: this.iA, wOut: this.wB, iOut: this.iB, fixed: this.fixed });
    this.gBA = root.createBindGroup(flowL, { P: this.P, wIn: this.wB, iIn: this.iB, wOut: this.wA, iOut: this.iA, fixed: this.fixed });
    this.gRen = root.createBindGroup(renL, { R: this.R, water: this.wA, ink: this.iA, fixed: this.fixed });

    this.stamp = root.createGuardedComputePipeline((xu, yu) => {
      'use gpu';
      const P = stampL.$.P;
      const x = d.f32(xu) + 0.5;
      const y = d.f32(yu) + 0.5;
      if (x < P.box.x || y < P.box.y || x > P.box.z || y > P.box.w) {
        return;
      }
      const i = yu * P.n.x + xu;
      let w = stampL.$.water[i];
      let k = stampL.$.ink[i];
      const nd = d.i32(P.n.z);
      for (let j = 0; j < nd; j++) {
        const A = stampL.$.dabs[j * 2];
        const B = stampL.$.dabs[j * 2 + 1];
        const rel = d.vec2f(x - A.x, y - A.y);
        const dist = std.length(rel);
        if (dist < A.z + 1) {
          const fall = std.smoothstep(A.z + 0.8, A.z * 0.55, dist);
          // across the stroke: which bristle this is; a dry brush leaves gaps between them
          const across = (rel.x * -B.z + rel.y * B.y) / std.max(A.z, 0.5);
          const bristle = hash(std.floor((across + 1) * 9), B.w);
          // a brush is dry when it holds little ink and little water: a wet pale brush lays a wash, not streaks
          const full = std.max(A.w, B.x);
          const gaps = std.smoothstep(1.05 - full * 1.4, 1.2 - full * 1.4, bristle);
          w = w + B.x * fall * std.mix(0.08, 1, gaps);
          k = k + A.w * fall * 0.9 * gaps;
        }
      }
      stampL.$.water[i] = std.min(w, 1.6);
      stampL.$.ink[i] = std.min(k, 2.2);
    });

    this.flow = root.createGuardedComputePipeline((xu, yu) => {
      'use gpu';
      const P = flowL.$.P;
      const nx = d.i32(P.n.x);
      const ny = d.i32(P.n.y);
      const x = d.i32(xu);
      const y = d.i32(yu);
      const i = y * nx + x;
      const w = flowL.$.wIn[i];
      const k = flowL.$.iIn[i];
      const perm = fibre(d.f32(x), d.f32(y));
      let nw = w;
      let nk = k;
      // the four neighbours
      for (let s = 0; s < 4; s++) {
        let dx = d.i32(0);
        let dy = d.i32(0);
        if (s === 0) {
          dx = 1;
        }
        if (s === 1) {
          dx = -1;
        }
        if (s === 2) {
          dy = 1;
        }
        if (s === 3) {
          dy = -1;
        }
        const xx = std.clamp(x + dx, 0, nx - 1);
        const yy = std.clamp(y + dy, 0, ny - 1);
        const j = yy * nx + xx;
        const wn = flowL.$.wIn[j];
        const kn = flowL.$.iIn[j];
        const pn = fibre(d.f32(xx), d.f32(yy));
        const q = P.k.x * std.min(perm, pn);
        // water runs from the wetter cell to the drier, if there is enough to run
        nw = nw + q * (std.max(wn - 0.04, 0) - std.max(w - 0.04, 0));
        // wet ink spreads where both are wet, and is carried along with the water towards the drier side
        const wet = std.min(w, wn);
        nk = nk + P.k.y * wet * (kn - k);
        nk = nk + P.k.w * (kn * std.max(wn - w, 0) - k * std.max(w - wn, 0));
      }
      // the water dries; where the paper is (nearly) dry the ink stays for good
      nw = std.max(nw - P.k.z * (0.6 + 0.4 * perm), 0);
      const fix = nk * std.smoothstep(0.12, 0.0, nw) * 0.35;
      nk = std.max(nk - fix, 0);
      flowL.$.wOut[i] = nw;
      flowL.$.iOut[i] = nk;
      flowL.$.fixed[i] = flowL.$.fixed[i] + fix;
    });

    const paperFrag = tgpu.fragmentFn({ in: { uv: d.vec2f }, out: d.vec4f })(({ uv }) => {
      'use gpu';
      const R = renL.$.R;
      const gx2 = uv.x * R.g.x - 0.5;
      const gy2 = uv.y * R.g.y - 0.5;
      const x0 = std.clamp(d.i32(std.floor(gx2)), 0, d.i32(R.g.x) - 2);
      const y0 = std.clamp(d.i32(std.floor(gy2)), 0, d.i32(R.g.y) - 2);
      const tx = std.saturate(gx2 - d.f32(x0));
      const ty = std.saturate(gy2 - d.f32(y0));
      const nx = d.i32(R.g.x);
      const i00 = y0 * nx + x0;
      const dens0 = renL.$.fixed[i00] + renL.$.ink[i00] * 0.8;
      const dens1 = renL.$.fixed[i00 + 1] + renL.$.ink[i00 + 1] * 0.8;
      const dens2 = renL.$.fixed[i00 + nx] + renL.$.ink[i00 + nx] * 0.8;
      const dens3 = renL.$.fixed[i00 + nx + 1] + renL.$.ink[i00 + nx + 1] * 0.8;
      const dens = std.mix(std.mix(dens0, dens1, tx), std.mix(dens2, dens3, tx), ty);
      const wet = std.mix(std.mix(renL.$.water[i00], renL.$.water[i00 + 1], tx), std.mix(renL.$.water[i00 + nx], renL.$.water[i00 + nx + 1], tx), ty);
      // the paper: warm, with grain and fibres, a soft vignette
      const px = uv.x * 900;
      const py = uv.y * 1600;
      const grain = hash(std.floor(px), std.floor(py)) * 0.03 + hash(std.floor(px * 0.25), std.floor(py * 0.06)) * 0.02;
      const vig = 1 - 0.12 * std.length(uv.sub(d.vec2f(0.5, 0.45)));
      let paper = d.vec3f(0.93, 0.895, 0.82).mul(vig - grain);
      paper = paper.mul(1 - 0.07 * std.saturate(wet * 3));
      // ink: a warm black, its thin washes a little blue-grey; the grain shows through thin ink
      const a = 1 - std.exp(-dens * (3.2 + grain * 10));
      const inkCol = std.mix(d.vec3f(0.32, 0.33, 0.36), d.vec3f(0.05, 0.045, 0.04), std.saturate(dens * 0.9));
      let col = std.mix(paper, inkCol, a);
      // the seal: a red square stamped at the end, its marks left in the paper's colour
      if (R.seal.w > 0) {
        const sq = uv.sub(R.seal.xy).div(d.vec2f(R.seal.z, R.seal.z * R.g.x / R.g.y));
        if (std.abs(sq.x) < 0.5 && std.abs(sq.y) < 0.5) {
          const m = std.abs(sq);
          const border = std.step(0.42, std.max(m.x, m.y));
          const glyph = std.max(std.step(std.abs(sq.x), 0.05) * std.step(m.y, 0.3), std.step(std.abs(sq.y + 0.1), 0.045) * std.step(m.x, 0.28));
          const glyph2 = std.step(std.abs(sq.y - 0.18), 0.04) * std.step(m.x, 0.22) + std.step(std.abs(std.abs(sq.x) - 0.2), 0.04) * std.step(std.abs(sq.y - 0.05), 0.2);
          const blot = 0.75 + 0.25 * hash(std.floor(sq.x * 40), std.floor(sq.y * 40));
          const red = std.saturate(border + (1 - std.saturate(glyph + glyph2))) * blot;
          col = std.mix(col, d.vec3f(0.72, 0.12, 0.08), red * R.seal.w * 0.9);
        }
      }
      return d.vec4f(col, 1);
    });
    this.paper = root.createRenderPipeline({ vertex: common.fullScreenTriangle, fragment: paperFrag, targets: { format } }).with(this.gRen);
    this.stamp.sizeUniform.write(d.vec3u(gx, gy, 1));
    this.flow.sizeUniform.write(d.vec3u(gx, gy, 1));
  }

  clear() {
    const z = new Float32Array(this.gx * this.gy) as Float32Array<ArrayBuffer>;
    for (const b of [this.wA, this.wB, this.iA, this.iB, this.fixed]) this.device.queue.writeBuffer(this.root.unwrap(b), 0, z);
  }

  /** dabs: MAXDABS at most, 8 floats each (see stampL); steps of the flow (an even number keeps A current) */
  step(dabs: Float32Array, nd: number, box: [number, number, number, number], steps: number, k: [number, number, number, number]) {
    this.P.write({ n: d.vec4u(this.gx, this.gy, nd, 0), box: d.vec4f(...box), k: d.vec4f(...k) });
    if (nd > 0) this.device.queue.writeBuffer(this.root.unwrap(this.dabs), 0, dabs as Float32Array<ArrayBuffer>, 0, nd * 8);
    const enc = this.device.createCommandEncoder();
    const pass = enc.beginComputePass();
    const wx = Math.ceil(this.gx / 16), wy = Math.ceil(this.gy / 16);
    if (nd > 0) this.stamp.pipeline.with(this.gStamp).with(pass).dispatchWorkgroups(wx, wy);
    for (let s = 0; s < steps; s++) this.flow.pipeline.with(s % 2 === 0 ? this.gAB : this.gBA).with(pass).dispatchWorkgroups(wx, wy);
    pass.end();
    this.device.queue.submit([enc.finish()]);
  }

  draw(view: GPUTextureView, r: RenP) {
    this.R.write(r);
    const enc = this.device.createCommandEncoder();
    const pass = enc.beginRenderPass({ colorAttachments: [{ view, loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 1] }] });
    this.paper.with(pass).draw(3);
    pass.end();
    this.device.queue.submit([enc.finish()]);
  }
}
