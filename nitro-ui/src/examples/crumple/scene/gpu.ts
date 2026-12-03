// What TypeGPU draws over (and with) the screen Skia painted. In order, every frame:
//   the screen   Skia's picture of the list. The rows under the empty place slide up into it here, with no
//                repainting, and the paper's shadow falls on it
//   the bin      a wire basket. Its far side first: the shadow it stands on, the far wires, its floor, the far rim
//   the paper    the row that was picked up, as a sheet of triangles (src/scene/toss.ts works out where each corner
//                is): flat it is the row exactly; crumpled, each face is lit by how it is turned and by how much of
//                the sky it sees, and the back of the paper is blank. And the balls already in the bin
//   the bin      its near side, in front of whatever is in it
// A ball still on its way is drawn after the bin's near side instead: it is nearer than the bin.
// All lengths are in points.
import { common, d, std, tgpu, type TgpuRoot } from 'typegpu';
import { NT } from './paper';
import type { Picture } from './ui';

export const VSTRIDE = 12;         // floats per corner: x y depth sky | u v side slot(+0.5: it is in the bin) | the face's normal, dim
/** the bin holds this many balls; the rows' pictures are kept for that many and the one in the hand */
export const HOLDS = 3, SLOTS = HOLDS + 1;
export const BALLV = NT * 3, MAXV = BALLV * SLOTS;
const SAMPLES = 4;

const Params = d.struct({
  res: d.vec4f,                    // the screen: w, h in points; pixels a point; time
  gap: d.vec4f,                    // the empty place: its top, its height (points); how far the rows below have come up (0..1); the list picture's height (points)
  finger: d.vec4f,                 // a ring where a scripted finger is: x, y, shown (0..1), -
  bin: d.vec4f,                    // the bin: the middle of its mouth x, y (points); its size (1: 50 points across the mouth); shown (0..1)
  shade: d.vec4f,                  // the paper's shadow on the list: its middle x, y; half its width and height (points)
  shade2: d.vec4f,                 // its corners' radius, how soft its edge is (points); how dark it is (0..1); -
  view: d.vec4f,                   // the camera: the point of the screen at the middle of the picture x, y (points); how much larger it shows it (1: as it is); a mark along the top edge for cutting a recording into shots (0: none)
});
const layout = tgpu.bindGroupLayout({
  P: { uniform: Params }, list: { texture: d.texture2d(d.f32) }, card: { texture: d.texture2d(d.f32) }, smp: { sampler: 'filtering' },
});
const PaperV = d.struct({ a: d.vec4f, b: d.vec4f, c: d.vec4f });
const paperLayout = tgpu.vertexLayout((n: number) => d.arrayOf(PaperV, n));

const screenFrag = tgpu.fragmentFn({ in: { uv: d.vec2f }, out: d.vec4f })(({ uv }) => {
  'use gpu';
  const P = layout.$.P;
  const s = uv.mul(P.res.xy);
  const p = s.sub(P.res.xy.mul(0.5)).div(P.view.z).add(P.view.xy);
  let q = d.vec2f(p.x, p.y);
  if (q.y > P.gap.x) { q = d.vec2f(q.x, q.y + P.gap.y * P.gap.z); }
  let t = std.textureSampleLevel(layout.$.list, layout.$.smp, d.vec2f(q.x / P.res.x, q.y / P.gap.w), 0).xyz;
  // the place the row was lifted out of (it is still in the picture): the desk shows there, and the row above
  // stands a little proud of it
  const lifted = std.step(P.gap.x, q.y) * std.step(q.y, P.gap.x + P.gap.y);
  const lip = std.saturate(1 - (p.y - P.gap.x) / 7);
  t = std.mix(t, std.mix(d.vec3f(0.9137, 0.9059, 0.8745), d.vec3f(0.157, 0.141, 0.094), 0.085 * lip * lip), lifted);
  // the paper is off the list: its shadow falls on what is under it
  const half = P.shade.zw;
  const rad = std.min(P.shade2.x, std.min(half.x, half.y));
  const e = std.abs(p.sub(P.shade.xy)).sub(half).add(d.vec2f(rad, rad));
  const sd = std.length(std.max(e, d.vec2f(0, 0))) + std.min(std.max(e.x, e.y), 0) - rad;
  const dark = P.shade2.z * (1 - std.smoothstep(-P.shade2.y, P.shade2.y, sd));
  // the mark: a line of grey along the very top, which a recording is cut by (and which is then cut off)
  const mark = std.step(s.y, 1.5) * std.step(0.5, P.view.w);
  return d.vec4f(std.mix(t.mul(1 - dark), d.vec3f(P.view.w / 8, P.view.w / 8, P.view.w / 8), mark), 1);
});

const paperVert = tgpu.vertexFn({ in: { a: d.vec4f, b: d.vec4f, c: d.vec4f }, out: { pos: d.builtin.position, uv: d.vec2f, n: d.vec3f, k: d.vec4f } })((i) => {
  'use gpu';
  const P = layout.$.P;
  const slot = std.floor(i.b.w);
  // a ball in the bin goes when the bin goes
  const shown = std.mix(1, P.bin.w, std.step(0.25, i.b.w - slot));
  const s = i.a.xy.sub(P.view.xy).mul(P.view.z).add(P.res.xy.mul(0.5));
  return { pos: d.vec4f((s.x / P.res.x) * 2 - 1, 1 - (s.y / P.res.y) * 2, i.a.z, 1), uv: d.vec2f(i.b.x, (slot + std.clamp(i.b.y, 0.004, 0.996)) / SLOTS), n: i.c.xyz, k: d.vec4f(i.a.w, i.b.z, i.c.w, shown) };
});
// the paper's light (scripts/bake-crumple.py has the same sum, to look at it there): a face lying flat in the open
// is exactly the row's own colour; turned from the light it is a little darker; deep in a fold, much
const LIT = 0.3, DEEP = 0.5, OPEN = 0.58;
const paperFrag = tgpu.fragmentFn({ in: { uv: d.vec2f, n: d.vec3f, k: d.vec4f }, out: d.vec4f })((i) => {
  'use gpu';
  const t = std.textureSampleLevel(layout.$.card, layout.$.smp, i.uv, 0).xyz;
  // the row is printed on one side only
  const paper = std.mix(d.vec3f(0.955, 0.95, 0.935), t, std.step(0, i.k.y));
  const ndl = std.dot(std.normalize(i.n), d.vec3f(-0.4194, -0.5792, 0.699));
  const lit = std.min(1 + LIT * (ndl - 0.699), 1.03);
  const sky = std.pow(std.saturate(i.k.x / OPEN), 1.25);
  const tone = lit * (DEEP + (1 - DEEP) * sky) * i.k.z;
  return d.vec4f(paper.mul(tone * i.k.w), i.k.w);
});

// the bin, in its own points (the middle of its mouth at 0, 0; y down): a wire basket a little narrower at the foot,
// seen from a little above. Round its mouth a rolled rim, round its foot a solid band, between them wires both ways
export const BIN = { rx: 25, ry: 7.5, h: 56, bx: 20 };
const RX = BIN.rx, RY = BIN.ry, HB = BIN.h, BX = BIN.bx, BY = (RY * BX) / RX, FLAT = RY / RX;
const BAND = 6.5, ROUND = 20, PITCH = 6.2, WIRE = 0.27, RIM = 1.25;
const WIRES = d.vec3f(0.2, 0.205, 0.225);
/** how far p is outside an ellipse of radii r round 0, 0 (negative inside); near enough */
const ellipse = (p: d.v2f, r: d.v2f) => {
  'use gpu';
  const q = p.add(d.vec2f(0.011, 0.013));
  const k1 = std.length(q.div(r));
  const k2 = std.length(q.div(r.mul(r)));
  return (k1 * (k1 - 1)) / k2;
};
/** half the bin's width at height h below its mouth */
const wide = (h: number) => {
  'use gpu';
  return std.mix(RX, BX, std.saturate(h / HB));
};
/** how far q is outside the bin's side and foot (not its mouth) */
const pot = (q: d.v2f) => {
  'use gpu';
  const body = std.max(std.abs(q.x) - wide(q.y), std.max(-q.y, q.y - HB));
  return std.min(body, ellipse(q.sub(d.vec2f(0, HB)), d.vec2f(BX, BY)));
};
/** the bin's wall behind q: x, how far below the mouth that part of the wall is; y, how far round it is (0 at the
 *  middle of the near side, in turns); z, 1 if there is wall there. near: 1 the near side, -1 the far side */
const wall = (q: d.v2f, near: number) => {
  'use gpu';
  let h = q.y;
  h = q.y - near * FLAT * std.sqrt(std.max(wide(h) * wide(h) - q.x * q.x, 0));
  h = q.y - near * FLAT * std.sqrt(std.max(wide(h) * wide(h) - q.x * q.x, 0));
  h = q.y - near * FLAT * std.sqrt(std.max(wide(h) * wide(h) - q.x * q.x, 0));
  const w = wide(h);
  const turn = std.asin(std.clamp(q.x / w, -1, 1)) / 6.2832;
  const on = std.step(std.abs(q.x), w) * std.step(0, h) * std.step(h, HB);
  return d.vec3f(h, std.mix(0.5 - turn, turn, std.step(0, near)), on);
};
/** how much of a pixel the wires cover, on the wall at w (from wall()); px: pixels to one of the bin's points */
const wires = (w: d.v3f, px: number) => {
  'use gpu';
  const one = w.y * ROUND + w.x / PITCH;
  const two = w.y * ROUND - w.x / PITCH;
  const d1 = std.abs(std.fract(one + 0.5) - 0.5) / std.max(std.fwidth(one), 0.0001);
  const d2 = std.abs(std.fract(two + 0.5) - 0.5) / std.max(std.fwidth(two), 0.0001);
  return std.saturate(WIRE * px + 0.5 - std.min(d1, d2)) * w.z;
};

const binBackFrag = tgpu.fragmentFn({ in: { uv: d.vec2f }, out: d.vec4f })(({ uv }) => {
  'use gpu';
  const P = layout.$.P;
  const q = uv.mul(P.res.xy).sub(P.res.xy.mul(0.5)).div(P.view.z).add(P.view.xy).sub(P.bin.xy).div(P.bin.z);
  const px = P.res.z * P.bin.z * P.view.z;
  const mouth = ellipse(q, d.vec2f(RX, RY));
  // the shadow it stands on
  const sh = std.length(q.sub(d.vec2f(7, HB + 2.5)).div(d.vec2f(BX + 16, BY + 6)));
  let col = d.vec3f(0, 0, 0);
  let a = 0.17 * (1 - std.smoothstep(0.3, 1, sh));
  // inside, less light: seen through its mouth or through its near side, what is in it is in its shade
  const w = wall(q, -1);
  const within = std.max(std.saturate(0.5 - pot(q) * px), std.saturate(0.5 - mouth * px));
  col = std.mix(col, d.vec3f(0.16, 0.165, 0.19), within);
  a = std.mix(a, 0.2, within);
  // its floor, and the inside of the band round its foot
  const plate = std.saturate(0.5 - ellipse(q.sub(d.vec2f(0, HB)), d.vec2f(BX, BY)) * px);
  col = std.mix(col, d.vec3f(0.3, 0.305, 0.33), plate);
  a = std.mix(a, 1, plate);
  const band = std.saturate((w.x - (HB - BAND)) * px + 0.5) * w.z;
  col = std.mix(col, d.vec3f(0.235, 0.24, 0.265), band);
  a = std.mix(a, 1, band);
  // the far wires: farther, fainter
  const far = wires(w, px) * 0.5 * (1 - band);
  col = std.mix(col, WIRES, far);
  a = std.mix(a, 1, far);
  // the far half of the rim
  const rim = std.saturate(0.5 - (std.abs(mouth) - RIM) * px) * std.saturate(0.5 - q.y * px);
  col = std.mix(col, d.vec3f(0.27, 0.275, 0.3), rim);
  a = std.mix(a, 1, rim);
  return d.vec4f(col.mul(a), a).mul(P.bin.w);
});
const binFrontFrag = tgpu.fragmentFn({ in: { uv: d.vec2f }, out: d.vec4f })(({ uv }) => {
  'use gpu';
  const P = layout.$.P;
  const q = uv.mul(P.res.xy).sub(P.res.xy.mul(0.5)).div(P.view.z).add(P.view.xy).sub(P.bin.xy).div(P.bin.z);
  const px = P.res.z * P.bin.z * P.view.z;
  const mouth = ellipse(q, d.vec2f(RX, RY));
  const w = wall(q, 1);
  // round: lit from the upper left
  const g = (q.x / wide(w.x) + 0.4) / 0.6;
  const lit = 0.8 + 0.5 * std.exp(-g * g);
  // the near wires, and the solid band round its foot
  const net = wires(w, px);
  const band = std.saturate(0.5 - pot(q) * px) * std.saturate((w.x - (HB - BAND)) * px + 0.5) * w.z;
  let col = WIRES.mul(lit);
  let a = std.max(net, band);
  // the near half of the rim
  const rim = std.saturate(0.5 - (std.abs(mouth) - RIM) * px) * std.saturate(0.5 + q.y * px);
  col = std.mix(col, d.vec3f(0.3, 0.31, 0.34).mul(lit), rim);
  a = std.max(a, rim) * P.bin.w;
  return d.vec4f(col.mul(a), a);
});
/** a scripted finger, for the captures: a ring */
const fingerFrag = tgpu.fragmentFn({ in: { uv: d.vec2f }, out: d.vec4f })(({ uv }) => {
  'use gpu';
  const P = layout.$.P;
  const px = P.res.z * P.view.z;
  const fr = std.length(uv.mul(P.res.xy).sub(P.res.xy.mul(0.5)).div(P.view.z).add(P.view.xy).sub(P.finger.xy));
  const ring = std.saturate(1.6 - std.abs(fr - 24) * px * 0.6) * 0.5 + std.saturate((24 - fr) * px + 1) * 0.08;
  const a = ring * P.finger.z;
  return d.vec4f(d.vec3f(0.09, 0.095, 0.11).mul(a), a);
});


export class Renderer {
  private device: GPUDevice;
  private buf; private screenPipe; private paperPipe; private backPipe; private frontPipe; private fingerPipe;
  private listTex: GPUTexture; private cardTex: GPUTexture; private rawVerts: GPUBuffer;
  private colour: GPUTexture | null = null; private depth: GPUTexture | null = null;
  private ch: number; private rest = 0;
  private cv: GPUTextureView | null = null; private dv: GPUTextureView | null = null;
  /** the frame's uniforms, in Params order (7 vec4f: res, gap, finger, bin, shade, shade2, view): the caller fills it, draw() uploads it */
  readonly P = new Float32Array(28); private ub: GPUBuffer;
  /** the list picture is lw x lh pixels, the row's cw x ch */
  constructor(root: TgpuRoot, private format: GPUTextureFormat, lw: number, lh: number, cw: number, ch: number) {
    this.device = root.device;
    const list = root.createTexture({ size: [lw, lh], format: 'rgba8unorm' }).$usage('sampled');
    const card = root.createTexture({ size: [cw, ch * SLOTS], format: 'rgba8unorm' }).$usage('sampled');     // the rows' pictures, one under another
    this.ch = ch;
    this.listTex = root.unwrap(list); this.cardTex = root.unwrap(card);
    if (d.sizeOf(Params) !== this.P.byteLength) throw new Error(`Params is ${d.sizeOf(Params)} bytes, expected ${this.P.byteLength}`);
    this.buf = root.createBuffer(Params).$usage('uniform'); this.ub = root.unwrap(this.buf);
    const verts = root.createBuffer(d.arrayOf(PaperV, MAXV)).$usage('vertex');
    this.rawVerts = root.unwrap(verts);
    const smp = root.createSampler({ magFilter: 'linear', minFilter: 'linear', addressModeU: 'clamp-to-edge', addressModeV: 'clamp-to-edge' });
    const group = root.createBindGroup(layout, { P: this.buf, list: list.createView(), card: card.createView(), smp });
    const over = { color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' }, alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' } } as const;
    // only the paper is solid: its faces hide each other by depth; everything else is painted in order
    const flat = { format: 'depth24plus', depthWriteEnabled: false, depthCompare: 'always' } as const;
    const solid = { format: 'depth24plus', depthWriteEnabled: true, depthCompare: 'less' } as const;
    const multisample = { count: SAMPLES };
    const full = (fragment: typeof screenFrag, blend?: typeof over) =>
      root.createRenderPipeline({ vertex: common.fullScreenTriangle, fragment, targets: blend ? { format, blend } : { format }, depthStencil: flat, multisample }).with(group);
    this.screenPipe = full(screenFrag);
    this.backPipe = full(binBackFrag, over);
    this.frontPipe = full(binFrontFrag, over);
    this.fingerPipe = full(fingerFrag, over);
    this.paperPipe = root.createRenderPipeline({ attribs: paperLayout.attrib, vertex: paperVert, fragment: paperFrag, targets: { format, blend: over }, depthStencil: solid, multisample })
      .with(group).with(paperLayout, verts);
  }
  private put(tex: GPUTexture, p: Picture, y = 0) {
    this.device.queue.writeTexture({ texture: tex, origin: [0, y] }, p.px as Uint8Array<ArrayBuffer>, { bytesPerRow: p.w * 4 }, [p.w, p.h]);
  }
  setList(p: Picture) { this.put(this.listTex, p); }
  /** the picture of a row that has been picked up, kept in `slot` */
  setCard(p: Picture, slot: number) { this.put(this.cardTex, p, slot * this.ch); }
  /** the balls lying in the bin: nv corners, in verts from BALLV on (after the paper in the hand) */
  setRest(verts: Float32Array, nv: number) {
    this.rest = nv;
    if (nv > 0) this.device.queue.writeBuffer(this.rawVerts, BALLV * VSTRIDE * 4, verts.subarray(BALLV * VSTRIDE, (BALLV + nv) * VSTRIDE) as Float32Array<ArrayBuffer>);
  }
  /** draws every pipeline once into a throwaway target so TypeGPU's shader build and the pipeline compile happen at setup, not on the first press */
  warm(w: number, h: number, verts: Float32Array) {
    const to = this.device.createTexture({ size: [w, h], format: this.format, usage: GPUTextureUsage.RENDER_ATTACHMENT });
    this.P[15] = 1; this.P[10] = 1;
    this.draw(to, verts, 3, false);
    this.P.fill(0); to.destroy();
  }
  idle() { return this.device.queue.onSubmittedWorkDone(); }
  /** the frame is drawn into many samples a pixel (the paper's edges are triangles' edges) and resolved into `to` */
  private targets(to: GPUTexture) {
    if (this.colour && this.colour.width === to.width && this.colour.height === to.height) return;
    this.colour?.destroy(); this.depth?.destroy();
    const size = [to.width, to.height], usage = GPUTextureUsage.RENDER_ATTACHMENT;
    this.colour = this.device.createTexture({ size, format: this.format, sampleCount: SAMPLES, usage });
    this.depth = this.device.createTexture({ size, format: 'depth24plus', sampleCount: SAMPLES, usage });
    this.cv = this.colour.createView(); this.dv = this.depth.createView();
  }
  /** nv corners of the paper in the hand, at the start of verts (VSTRIDE floats each); inside: it is in the bin, behind its near side */
  draw(to: GPUTexture, verts: Float32Array, nv: number, inside: boolean) {
    const P = this.P;
    this.targets(to);
    this.device.queue.writeBuffer(this.ub, 0, P);
    if (nv > 0) this.device.queue.writeBuffer(this.rawVerts, 0, verts.subarray(0, nv * VSTRIDE) as Float32Array<ArrayBuffer>);
    const enc = this.device.createCommandEncoder();
    const pass = enc.beginRenderPass({
      colorAttachments: [{ view: this.cv!, resolveTarget: to.createView(), loadOp: 'clear', storeOp: 'discard', clearValue: [0, 0, 0, 1] }],
      depthStencilAttachment: { view: this.dv!, depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: 'discard' },
    });
    this.screenPipe.with(pass).draw(3);
    const bin = P[15] > 0.003;
    if (bin) this.backPipe.with(pass).draw(3);
    if (bin && this.rest > 0) this.paperPipe.with(pass).draw(this.rest, 1, BALLV);
    if (nv > 0 && inside) this.paperPipe.with(pass).draw(nv);
    if (bin) this.frontPipe.with(pass).draw(3);
    if (nv > 0 && !inside) this.paperPipe.with(pass).draw(nv);
    if (P[10] > 0.003) this.fingerPipe.with(pass).draw(3);
    pass.end();
    this.device.queue.submit([enc.finish()]);
  }
}
