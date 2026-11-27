// Particle Morph engine — TypeGPU. One particle a pixel of the picture (360 x 640 = 230,400). A compute pass moves
// them all; a render pass draws each as a small square, seen through a perspective camera (the picture's plane,
// z = 0, lands exactly on its pixels), with a depth buffer so the far side of a landmark is hidden behind its near side.
//
// What a particle does, by the time since the last change: it is kicked away from the touch, then rides a swirling
// flow (the curl of a sum of waves, so it neither bunches up nor thins out, plus a little of a second field's slope,
// which gathers the particles into ribbons). From its own moment on (the landmark's foot first, then up; the
// picture's top row first, then down) a spring pulls it to its place, the flow lets go of it, and in the end it is
// set exactly there. On the landmark its place turns with the landmark.
import { d, std, tgpu, type TgpuRoot } from 'typegpu';

export const COLS = 360, ROWS = 640, N = COLS * ROWS;
export const CAM_D = 5;                     // the eye is this far in front of the picture (world units; the screen is 2 high)

const SimP = d.struct({
  a: d.vec4f,   // dt, time, mode (0 the picture, 1 the landmark), seconds since the mode changed
  b: d.vec4f,   // the landmark's turn, the kick (this step), where the touch was x, y (world)
  c: d.vec4f,   // swirl, ribbons, drag, pull
  e: d.vec4f,   // the picture: a pixel's size, its middle's height, -, -
});
export type SimIn = d.Infer<typeof SimP>;
const RenP = d.struct({
  cam: d.vec4f, // width / height of the screen, -, half a particle's size, how much it is the landmark now (0..1)
  look: d.vec4f, // the landmark's radius (for its far side's shade), lift of dark colours, -, -
});
export type RenIn = d.Infer<typeof RenP>;

const arr4 = (n: number) => d.arrayOf(d.vec4f, n);
const simL = tgpu.bindGroupLayout({
  P: { uniform: SimP },
  pos: { storage: arr4, access: 'mutable' },
  vel: { storage: arr4, access: 'mutable' },
  goal: { storage: arr4 },
});
const renL = tgpu.bindGroupLayout({
  R: { uniform: RenP },
  pos: { storage: arr4 },
  col: { storage: arr4 },
});

const hash = (x: number) => {
  'use gpu';
  return std.fract(std.sin(x * 12.9898 + 4.1414) * 43758.5453);
};

const vert = tgpu.vertexFn({ in: { vid: d.builtin.vertexIndex, iid: d.builtin.instanceIndex }, out: { pos: d.builtin.position, col: d.vec4f } })((i) => {
  'use gpu';
  const R = renL.$.R;
  const p = renL.$.pos[i.iid];
  const k = d.i32(i.vid) % 6;
  let cx = d.f32(-1);
  let cy = d.f32(-1);
  if (k === 1 || k === 4 || k === 5) {
    cx = 1;
  }
  if (k === 2 || k === 3 || k === 5) {
    cy = 1;
  }
  const persp = CAM_D / (CAM_D - p.z);
  const x = (p.x + cx * R.cam.z) * persp / R.cam.x;
  const y = (p.y + cy * R.cam.z) * persp;
  const depth = std.clamp((CAM_D - p.z - 2) / 8, 0, 1);
  // on the landmark: dark colours lifted a little (a dark picture would vanish against the night), the far side shaded
  const c0 = renL.$.col[i.iid].xyz;
  const lam = R.cam.w;
  const lifted = c0.add(d.vec3f(1, 1, 1).sub(c0).mul(R.look.y * lam));
  const shade = std.mix(1, 0.55 + 0.6 * std.saturate(p.z / R.look.x * 0.5 + 0.5), lam);
  return { pos: d.vec4f(x, y, depth, 1), col: d.vec4f(lifted.mul(shade), 1) };
});

const frag = tgpu.fragmentFn({ in: { col: d.vec4f }, out: d.vec4f })((i) => {
  'use gpu';
  return d.vec4f(i.col.xyz, 1);
});

export class Engine {
  private sim; private pipe; private gSim; private gRen;
  private P; private R; private pos; private vel; private goal; private col;
  private depth: GPUTexture | null = null;
  private colF = new Float32Array(N * 4);   // reused by setPicture
  private device: GPUDevice;
  constructor(private root: TgpuRoot, format: GPUTextureFormat) {
    this.device = root.device;
    this.P = root.createBuffer(SimP).$usage('uniform');
    this.R = root.createBuffer(RenP).$usage('uniform');
    const big = () => root.createBuffer(arr4(N)).$usage('storage');
    this.pos = big(); this.vel = big(); this.goal = big(); this.col = big();
    this.gSim = root.createBindGroup(simL, { P: this.P, pos: this.pos, vel: this.vel, goal: this.goal });
    this.gRen = root.createBindGroup(renL, { R: this.R, pos: this.pos, col: this.col });
    this.sim = root.createGuardedComputePipeline((xu, yu) => {
      'use gpu';
      const P = simL.$.P;
      const i = yu * COLS + xu;
      const fi = d.f32(i);
      const dt = P.a.x;
      const T = P.a.y;
      const t = P.a.w;
      const p0 = simL.$.pos[i].xyz;
      const v0 = simL.$.vel[i].xyz;
      // where it belongs: its pixel of the picture, or its point of the landmark, turned with it
      const cell = P.e.x;
      const home = d.vec3f((d.f32(xu) + 0.5 - COLS * 0.5) * cell, P.e.y + (ROWS * 0.5 - d.f32(yu) - 0.5) * cell, 0);
      const g = simL.$.goal[i];
      const cs = std.cos(P.b.x);
      const sn = std.sin(P.b.x);
      const onLandmark = P.a.z > 0.5;
      let target = home.mul(1);
      let rel = 0.3 + 1.1 * (d.f32(yu) / ROWS) + 0.4 * hash(fi);
      if (onLandmark) {
        target = d.vec3f(g.x * cs + g.z * sn, g.y, -g.x * sn + g.z * cs);
        rel = 0.45 + 1.7 * g.w + 0.45 * hash(fi);
      }
      let v = v0.mul(1);
      // the kick: away from the touch, nearer ones harder, with some scatter and depth
      if (P.b.y > 0) {
        const away = p0.xy.sub(P.b.zw);
        const dl = std.max(std.length(away), 0.02);
        const dir = away.div(dl);
        const r2 = hash(fi + 1.7);
        const r3 = hash(fi + 3.1);
        const r4 = hash(fi + 5.3);
        const push = P.b.y * (0.35 + 0.65 * r2) / (0.35 + dl);
        v = v.add(d.vec3f(dir.x + (r3 - 0.5) * 0.8, dir.y + (r4 - 0.5) * 0.8, (hash(fi + 7.9) - 0.5) * 1.6).mul(push));
      }
      // the flow: a swirl (curl of a sum of waves) and a little of a second field's slope (ribbons), a breath of wind
      const x = p0.x;
      const y = p0.y;
      const a1 = 2.1 * x + 0.6 * T + 1.3;
      const b1 = 1.7 * y - 0.4 * T;
      const a2 = 3.3 * y + 1.9 * x - 0.7 * T + 0.4;
      const a3 = 5.1 * x - 4.3 * y + 1.1 * T;
      const dpx = 2.1 * std.cos(a1) * std.cos(b1) + 0.6 * 1.9 * std.cos(a2) + 0.35 * 5.1 * std.cos(a3);
      const dpy = -1.7 * std.sin(a1) * std.sin(b1) + 0.6 * 3.3 * std.cos(a2) - 0.35 * 4.3 * std.cos(a3);
      const swirl = d.vec3f(dpy, -dpx, 0.9 * std.sin(2.7 * x + 1.9 * y + 0.5 * T + p0.z * 2));
      const c1 = 4.3 * x + 0.3 * T;
      const c2 = 3.7 * y - 0.2 * T + 0.7;
      const ribbons = d.vec3f(4.3 * std.cos(c1) * std.sin(c2), 3.7 * std.sin(c1) * std.cos(c2), -p0.z * 2);
      const s = std.smoothstep(rel, rel + 0.9, t);
      const flow = swirl.mul(P.c.x).add(ribbons.mul(P.c.y * 0.25)).add(d.vec3f(0.05, 0.1, 0));
      const pull = target.sub(p0).mul(P.c.w * s);
      v = v.add(flow.mul((1 - s) * dt)).add(pull.mul(dt));
      v = v.mul(std.exp(-dt * (P.c.z * (1 - s) + 9 * s)));
      let p = p0.add(v.mul(dt));
      // and in the end it is set exactly in its place
      const lock = std.smoothstep(rel + 0.7, rel + 1.5, t);
      p = std.mix(p, target, lock);
      if (lock > 0.999) {
        v = d.vec3f(0, 0, 0);
      }
      simL.$.pos[i] = d.vec4f(p, 1);
      simL.$.vel[i] = d.vec4f(v, 0);
    });
    this.sim.sizeUniform.write(d.vec3u(COLS, ROWS, 1));
    this.pipe = root.createRenderPipeline({
      vertex: vert, fragment: frag, targets: { format },
      depthStencil: { format: 'depth24plus', depthWriteEnabled: true, depthCompare: 'less' },
    }).with(this.gRen);
  }

  /** the picture's colours (RGBA bytes, one a particle) */
  setPicture(rgba: Uint8Array) {
    const f = this.colF;
    for (let i = 0; i < N * 4; i++) f[i] = rgba[i] / 255;
    this.device.queue.writeBuffer(this.root.unwrap(this.col), 0, f as Float32Array<ArrayBuffer>);
  }
  /** each particle's place on the landmark: x, y, z, how high (0..1) */
  setGoal(goal: Float32Array) { this.device.queue.writeBuffer(this.root.unwrap(this.goal), 0, goal as Float32Array<ArrayBuffer>); }

  step(n: number, p: SimIn) {
    if (n <= 0) return;
    this.P.write(p);
    const enc = this.device.createCommandEncoder();
    const pass = enc.beginComputePass();
    const sim = this.sim.pipeline.with(this.gSim);
    for (let k = 0; k < n; k++) sim.with(pass).dispatchWorkgroups(Math.ceil(COLS / 16), Math.ceil(ROWS / 16));
    pass.end();
    this.device.queue.submit([enc.finish()]);
  }

  draw(to: GPUTexture, r: RenIn) {
    if (!this.depth || this.depth.width !== to.width || this.depth.height !== to.height) {
      this.depth?.destroy();
      this.depth = this.device.createTexture({ size: [to.width, to.height], format: 'depth24plus', usage: GPUTextureUsage.RENDER_ATTACHMENT });
    }
    this.R.write(r);
    const enc = this.device.createCommandEncoder();
    const pass = enc.beginRenderPass({
      colorAttachments: [{ view: to.createView(), loadOp: 'clear', storeOp: 'store', clearValue: [0.03, 0.032, 0.04, 1] }],
      depthStencilAttachment: { view: this.depth.createView(), depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: 'discard' },
    });
    this.pipe.with(pass).draw(6, N);
    pass.end();
    this.device.queue.submit([enc.finish()]);
  }

  destroy() { this.depth?.destroy(); }
}
