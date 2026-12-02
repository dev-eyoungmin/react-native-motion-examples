// The tree, drawn live with TypeGPU into a transparent canvas that sits over the top of the mail list.
//
//  compute  each needle's colour: the light of every bulb near it (a short reach, because needles shade each other,
//           and a faint long tail), the star's light at the top, and the dim room light on the side facing it
//  draw     the haze behind the tree, the needles (thin quads, one per needle, depth-tested, 4x multisampled),
//           the bulbs, their halos, the star, the star's glow and the warm pool on the rows
//
// Light is added on screen: glows are written with alpha 0, so the system composites them as light added over the
// page and the rows beneath. Only the needles, the bulbs and the star are opaque. Above the list's top edge the tree
// is drawn; below it only light.
import { d, std, tgpu, type TgpuRoot } from 'typegpu';
import { N_BULBS, STAR_Y, type Tree } from './tree';

export const EL = (9 * Math.PI) / 180;           // the camera looks down a little
const COS_EL = Math.cos(EL), SIN_EL = Math.sin(EL);
export const AMBER = [1.0, 0.4, 0.09];           // a bulb just coming on (dim incandescent is deep amber)
export const WHITE = [1.0, 0.93, 0.8];           // fully on: warm white
export const WIDE = [1.0, 0.62, 0.3];            // the colour of the light thrown round the tree
const SAMPLES = 4;
const LIGHT_GROUP_SIZE = 64;

const Params = d.struct({
  view: d.vec4f,    // canvas width, height (pt), pixels per pt, the list's top (pt from the canvas top)
  tree: d.vec4f,    // the tree's foot x, y (pt), its turn (rad), -
  light: d.vec4f,   // how far the lights have come on, the star, the dim room light, lit bulb prefix length
  star: d.vec4f,    // the star's light (rgb, already times its level), -
});
export type ParamsIn = d.Infer<typeof Params>;

const arr4 = (n: number) => d.arrayOf(d.vec4f, n);
const litL = tgpu.bindGroupLayout({
  P: { uniform: Params },
  a: { storage: arr4 }, b: { storage: arr4 }, bulb: { storage: arr4 }, glow: { storage: arr4 },
  col: { storage: arr4, access: 'mutable' },
});
const drawL = tgpu.bindGroupLayout({
  P: { uniform: Params },
  a: { storage: arr4 }, b: { storage: arr4 }, bulb: { storage: arr4 }, glow: { storage: arr4 }, col: { storage: arr4 },
  quads: { storage: arr4 },   // per glow quad: centre x, y, radius x, y | colour rgb, - | where: 1 above the list, 2 below
});

const GREEN = d.vec3f(0.14, 0.24, 0.11);         // needles
const COOL = d.vec3f(0.16, 0.23, 0.26);          // the dim room light that shows the tree before its lights are on
const LDIR = std.normalize(d.vec3f(-0.55, 0.45, 0.7));
const GLASS = d.vec3f(0.115, 0.11, 0.1);
const BRASS = d.vec3f(0.416, 0.322, 0.188);
const AMBER_V = d.vec3f(1.0, 0.4, 0.09);
const WHITE_V = d.vec3f(1.0, 0.93, 0.8);

/** a point of the tree on the canvas: x, y (pt) and how near the camera it is */
const project = (p: d.v3f, turn: number, fx: number, fy: number) => {
  'use gpu';
  const c = std.cos(turn);
  const s = std.sin(turn);
  const x = p.x * c + p.z * s;
  const z = -p.x * s + p.z * c;
  return d.vec3f(fx + x, fy - p.y * COS_EL + z * SIN_EL, z * COS_EL + p.y * SIN_EL);
};

const clipXY = (x: number, y: number, w: number, h: number) => {
  'use gpu';
  return d.vec2f((x / w) * 2 - 1, 1 - (y / h) * 2);
};

// ---- needles --------------------------------------------------------------------------------------------------------
const needleVert = tgpu.vertexFn({ in: { vid: d.builtin.vertexIndex, iid: d.builtin.instanceIndex }, out: { pos: d.builtin.position, col: d.vec4f } })((i) => {
  'use gpu';
  const P = drawL.$.P;
  const A = project(drawL.$.a[i.iid].xyz, P.tree.z, P.tree.x, P.tree.y);
  const B = project(drawL.$.b[i.iid].xyz, P.tree.z, P.tree.x, P.tree.y);
  const dir = d.vec2f(B.x - A.x, B.y - A.y);
  const len = std.max(std.length(dir), 0.0001);
  const half = 0.26;
  const nx = (-dir.y / len) * half;
  const ny = (dir.x / len) * half;
  const k = d.i32(i.vid) % 6;
  let useB = d.f32(0);
  let side = d.f32(-1);
  if (k === 1 || k === 4 || k === 5) {
    useB = 1;
  }
  if (k === 2 || k === 3 || k === 5) {
    side = 1;
  }
  const at = std.mix(A, B, useB);
  const q = clipXY(at.x + nx * side, at.y + ny * side, P.view.x, P.view.y);
  return { pos: d.vec4f(q.x, q.y, 0.5 - at.z / 400, 1), col: drawL.$.col[i.iid] };
});

const opaqueFrag = tgpu.fragmentFn({ in: { pos: d.builtin.position, col: d.vec4f }, out: d.vec4f })((i) => {
  'use gpu';
  if (i.pos.y / drawL.$.P.view.z > drawL.$.P.view.w) {
    std.discard();
  }
  return d.vec4f(i.col.xyz, 1);
});

// ---- bulbs and their light ------------------------------------------------------------------------------------------
const corner = (vid: number) => {
  'use gpu';
  const k = d.i32(vid) % 6;
  let cx = d.f32(-1);
  let cy = d.f32(-1);
  if (k === 1 || k === 4 || k === 5) {
    cx = 1;
  }
  if (k === 2 || k === 3 || k === 5) {
    cy = 1;
  }
  return d.vec2f(cx, cy);
};

const bulbVert = tgpu.vertexFn({ in: { vid: d.builtin.vertexIndex, iid: d.builtin.instanceIndex }, out: { pos: d.builtin.position, uv: d.vec2f, col: d.vec4f } })((i) => {
  'use gpu';
  const P = drawL.$.P;
  const c0 = project(drawL.$.bulb[i.iid].xyz, P.tree.z, P.tree.x, P.tree.y);
  const g = drawL.$.glow[i.iid];
  const uv = corner(i.vid);
  const q = clipXY(c0.x + uv.x * 0.85, c0.y + uv.y * 0.85, P.view.x, P.view.y);
  const lev = g.w;
  const on = std.smoothstep(0, 1, std.clamp(lev * 1.6, 0, 1));
  const tint = std.mix(AMBER_V, WHITE_V, std.pow(lev, 0.75));
  const col = std.mix(GLASS, tint.mul(0.3 + 0.7 * lev), on);
  return { pos: d.vec4f(q.x, q.y, 0.5 - c0.z / 400 - 0.0004, 1), uv, col: d.vec4f(col, 1) };
});

const bulbFrag = tgpu.fragmentFn({ in: { pos: d.builtin.position, uv: d.vec2f, col: d.vec4f }, out: d.vec4f })((i) => {
  'use gpu';
  if (std.dot(i.uv, i.uv) > 1 || i.pos.y / drawL.$.P.view.z > drawL.$.P.view.w) {
    std.discard();
  }
  return d.vec4f(i.col.xyz, 1);
});

// a halo round each lit bulb: radius and strength from the instance's half (first N_BULBS: tight, hidden behind needles
// in front of the bulb; next N_BULBS: wide and faint, the light that comes through the needles)
const haloVert = tgpu.vertexFn({ in: { vid: d.builtin.vertexIndex, iid: d.builtin.instanceIndex }, out: { pos: d.builtin.position, uv: d.vec2f, col: d.vec4f } })((i) => {
  'use gpu';
  const P = drawL.$.P;
  const wide = i.iid >= N_BULBS;
  let b = d.i32(i.iid);
  let r = d.f32(3.2);
  let gain = d.f32(0.55);
  if (wide) {
    b = d.i32(i.iid) - N_BULBS;
    r = 9;
    gain = 0.1;
  }
  const c0 = project(drawL.$.bulb[b].xyz, P.tree.z, P.tree.x, P.tree.y);
  const g = drawL.$.glow[b];
  const uv = corner(i.vid);
  const q = clipXY(c0.x + uv.x * r, c0.y + uv.y * r, P.view.x, P.view.y);
  return { pos: d.vec4f(q.x, q.y, 0.5 - c0.z / 400 - 0.001, 1), uv, col: d.vec4f(g.xyz.mul(gain), 0) };
});

const glowFrag = tgpu.fragmentFn({ in: { pos: d.builtin.position, uv: d.vec2f, col: d.vec4f }, out: d.vec4f })((i) => {
  'use gpu';
  const r2 = std.dot(i.uv, i.uv);
  const w = std.max(std.exp(-r2 * 4.5) - 0.0111, 0);   // reaches nothing at the quad's edge (no square shows)
  return d.vec4f(i.col.xyz.mul(w), 0);
});

// ---- the star -------------------------------------------------------------------------------------------------------
// ten facets (two a point), each a triangle: centre, tip, inner corner; the two facets of a point catch the light
// differently; brass when off, lit from inside when on
const starVert = tgpu.vertexFn({ in: { vid: d.builtin.vertexIndex }, out: { pos: d.builtin.position, col: d.vec4f } })((i) => {
  'use gpu';
  const P = drawL.$.P;
  const c0 = project(d.vec3f(0, STAR_Y, 0), P.tree.z, P.tree.x, P.tree.y);
  const vf = d.f32(i.vid);
  const facet = std.floor(vf / 3);
  const cn = vf - facet * 3;
  const tip = std.floor(facet / 2);
  const side = facet - tip * 2;
  const a = -1.5707963 + tip * 1.2566371;
  let da = d.f32(-0.6283185);
  if (side > 0.5) {
    da = 0.6283185;
  }
  let px = d.f32(c0.x);
  let py = d.f32(c0.y - 1);
  if (cn > 0.5 && cn < 1.5) {
    px = c0.x + std.cos(a) * 12;
    py = c0.y - 1 + std.sin(a) * 12;
  }
  if (cn > 1.5) {
    px = c0.x + std.cos(a + da) * 5;
    py = c0.y - 1 + std.sin(a + da) * 5;
  }
  const mid = a + da * 0.3;
  const lam = 0.5 + 0.5 * std.cos(mid + 2.2689);
  let shade = 0.62 + 0.38 * lam;
  if (side > 0.5) {
    shade = 0.3 + 0.42 * lam;
  }
  const off = BRASS.mul(0.45 + 0.75 * shade);
  const lit = d.vec3f(1, 0.8, 0.42).mul(1 - shade).add(d.vec3f(1, 0.97, 0.84).mul(shade));
  const col = std.mix(off, lit, P.light.y);
  const q = clipXY(px, py, P.view.x, P.view.y);
  return { pos: d.vec4f(q.x, q.y, 0.01, 1), col: d.vec4f(col, 1) };
});

// ---- soft glows: the haze behind the tree, the star's glow, the warm pool on the rows --------------------------------
const quadVert = tgpu.vertexFn({ in: { vid: d.builtin.vertexIndex, iid: d.builtin.instanceIndex }, out: { pos: d.builtin.position, uv: d.vec2f, col: d.vec4f } })((i) => {
  'use gpu';
  const P = drawL.$.P;
  const g = drawL.$.quads[i.iid * 3];
  const c = drawL.$.quads[i.iid * 3 + 1];
  const m = drawL.$.quads[i.iid * 3 + 2];
  const uv = corner(i.vid);
  const q = clipXY(g.x + uv.x * g.z, g.y + uv.y * g.w, P.view.x, P.view.y);
  return { pos: d.vec4f(q.x, q.y, 0.02, 1), uv, col: d.vec4f(c.xyz, m.x) };
});

const quadFrag = tgpu.fragmentFn({ in: { pos: d.builtin.position, uv: d.vec2f, col: d.vec4f }, out: d.vec4f })((i) => {
  'use gpu';
  const y = i.pos.y / drawL.$.P.view.z;
  const top = drawL.$.P.view.w;
  if ((i.col.w > 0.5 && i.col.w < 1.5 && y > top) || (i.col.w > 1.5 && y < top)) {
    std.discard();
  }
  const r2 = std.dot(i.uv, i.uv);
  let w = std.max(std.exp(-r2 * 3) - 0.0498, 0) / 0.9502;   // reaches nothing at the quad's edge (no square shows)
  if (i.col.w > 1.5) {
    w = w * std.smoothstep(0, 12, y - top);                  // the pool on the rows starts softly at the list's edge
  }
  return d.vec4f(i.col.xyz.mul(w), 0);
});

export class TreeGPU {
  readonly count: number;
  private device: GPUDevice;
  private P; private glowBuf; private quadBuf;
  private gLit; private gDraw; private lit;
  private needles; private bulbs; private halos; private star; private quads;
  private msaa: GPUTexture | null = null; private depth: GPUTexture | null = null;

  constructor(private root: TgpuRoot, private format: GPUTextureFormat, tree: Tree) {
    this.device = root.device; this.count = tree.count;
    const N = tree.count;
    this.P = root.createBuffer(Params).$usage('uniform');
    const fill = (n: number, data: Float32Array) => {
      const buf = root.createBuffer(arr4(n)).$usage('storage');
      this.device.queue.writeBuffer(root.unwrap(buf), 0, data as Float32Array<ArrayBuffer>);
      return buf;
    };
    const aBuf = fill(N, tree.a), bBuf = fill(N, tree.b), bulbBuf = fill(N_BULBS, tree.bulbs);
    this.glowBuf = root.createBuffer(arr4(N_BULBS)).$usage('storage');
    this.quadBuf = root.createBuffer(arr4(12)).$usage('storage');
    const colBuf = root.createBuffer(arr4(N)).$usage('storage');
    this.gLit = root.createBindGroup(litL, { P: this.P, a: aBuf, b: bBuf, bulb: bulbBuf, glow: this.glowBuf, col: colBuf });
    this.gDraw = root.createBindGroup(drawL, { P: this.P, a: aBuf, b: bBuf, bulb: bulbBuf, glow: this.glowBuf, col: colBuf, quads: this.quadBuf });

    const lighting = tgpu.computeFn({ in: { gid: d.builtin.globalInvocationId }, workgroupSize: [LIGHT_GROUP_SIZE] })(({ gid }) => {
      'use gpu';
      const i = gid.x;
      if (i >= d.u32(N)) return;
      const P = litL.$.P;
      const pa = litL.$.a[i];
      const pb = litL.$.b[i];
      const mid = d.vec3f((pa.x + pb.x) * 0.5, (pa.y + pb.y) * 0.5, (pa.z + pb.z) * 0.5);
      let I = d.vec3f(0, 0, 0);
      for (let k = 0; k < d.i32(P.light.w); k++) {
        const g = litL.$.glow[k];
        if (g.w > 0.0005) {
          const bp = litL.$.bulb[k];
          const dx = mid.x - bp.x;
          const dy = mid.y - bp.y;
          const dz = mid.z - bp.z;
          const d2 = dx * dx + dy * dy + dz * dz;
          const f = std.exp(-d2 * 0.125) + 0.006 / (1 + d2 / 36);
          I = I.add(g.xyz.mul(f));
        }
      }
      const sy = mid.y - STAR_Y;
      const s2 = mid.x * mid.x + sy * sy + mid.z * mid.z;
      const fs = std.exp(-s2 / 40.5) + 0.05 / (1 + s2 / 81);
      I = I.add(P.star.xyz.mul(2.6 * fs));
      const ao = 0.3 + 0.7 * std.pow(pb.w, 1.6);
      const c = std.cos(P.tree.z);
      const s = std.sin(P.tree.z);
      const n = std.normalize(d.vec3f(mid.x * c + mid.z * s, 4, -mid.x * s + mid.z * c));
      const face = std.clamp(std.dot(n, LDIR), 0, 1) * 0.65 + 0.35;
      const lit = d.vec3f(GREEN.x * I.x, GREEN.y * I.y, GREEN.z * I.z).mul(1.9);
      const amb = COOL.mul(face * P.light.z);
      const mx = std.max(I.x, std.max(I.y, I.z));
      const glint = std.max(mx - 0.75, 0) * 0.45 * ao;
      const col = lit.add(amb).mul(pa.w * ao).add(d.vec3f(1, 0.86, 0.55).mul(glint));
      litL.$.col[i] = d.vec4f(std.clamp(col, d.vec3f(0, 0, 0), d.vec3f(1, 1, 1)), 1);
    });
    this.lit = root.createComputePipeline({ compute: lighting }).with(this.gLit);

    const ms = { count: SAMPLES };
    const depthWrite = { format: 'depth24plus' as const, depthWriteEnabled: true, depthCompare: 'less' as const };
    const depthTest = { format: 'depth24plus' as const, depthWriteEnabled: false, depthCompare: 'less' as const };
    const depthNone = { format: 'depth24plus' as const, depthWriteEnabled: false, depthCompare: 'always' as const };
    const add: GPUBlendState = { color: { srcFactor: 'one', dstFactor: 'one', operation: 'add' }, alpha: { srcFactor: 'zero', dstFactor: 'one', operation: 'add' } };
    this.needles = root.createRenderPipeline({ vertex: needleVert, fragment: opaqueFrag, targets: { format }, depthStencil: depthWrite, multisample: ms }).with(this.gDraw);
    this.bulbs = root.createRenderPipeline({ vertex: bulbVert, fragment: bulbFrag, targets: { format }, depthStencil: depthWrite, multisample: ms }).with(this.gDraw);
    this.halos = root.createRenderPipeline({ vertex: haloVert, fragment: glowFrag, targets: { format, blend: add }, depthStencil: depthTest, multisample: ms }).with(this.gDraw);
    this.star = root.createRenderPipeline({ vertex: starVert, fragment: opaqueFrag, targets: { format }, depthStencil: depthNone, multisample: ms }).with(this.gDraw);
    this.quads = root.createRenderPipeline({ vertex: quadVert, fragment: quadFrag, targets: { format, blend: add }, depthStencil: depthNone, multisample: ms }).with(this.gDraw);
  }

  /** p: the uniforms; glow: per bulb its light (rgb) and level; quads: haze, then the rest (3 vec4 each) */
  draw(target: GPUTexture, p: ParamsIn, glow: Float32Array, quads: Float32Array, nQuads: number) {
    const dev = this.device;
    if (!this.msaa || this.msaa.width !== target.width || this.msaa.height !== target.height) {
      this.msaa?.destroy(); this.depth?.destroy();
      const size = [target.width, target.height];
      this.msaa = dev.createTexture({ size, format: this.format, sampleCount: SAMPLES, usage: GPUTextureUsage.RENDER_ATTACHMENT });
      this.depth = dev.createTexture({ size, format: 'depth24plus', sampleCount: SAMPLES, usage: GPUTextureUsage.RENDER_ATTACHMENT });
    }
    this.P.write(p);
    dev.queue.writeBuffer(this.root.unwrap(this.glowBuf), 0, glow as Float32Array<ArrayBuffer>);
    dev.queue.writeBuffer(this.root.unwrap(this.quadBuf), 0, quads as Float32Array<ArrayBuffer>);
    const enc = dev.createCommandEncoder();
    this.lit.with(enc).dispatchWorkgroups(Math.ceil(this.count / LIGHT_GROUP_SIZE));
    const pass = enc.beginRenderPass({
      colorAttachments: [{ view: this.msaa.createView(), resolveTarget: target.createView(), loadOp: 'clear', storeOp: 'discard', clearValue: [0, 0, 0, 0] }],
      depthStencilAttachment: { view: this.depth!.createView(), depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: 'discard' },
    });
    this.quads.with(pass).draw(6, 1, 0, 0);                       // the haze, behind everything
    this.needles.with(pass).draw(6, this.count);
    this.bulbs.with(pass).draw(6, N_BULBS);
    this.halos.with(pass).draw(6, 2 * N_BULBS);
    this.star.with(pass).draw(30);
    if (nQuads > 1) this.quads.with(pass).draw(6, nQuads - 1, 0, 1);  // the star's glow, the pool on the rows
    pass.end();
    dev.queue.submit([enc.finish()]);
  }

  destroy() { this.msaa?.destroy(); this.depth?.destroy(); }
}
