// The sticky prints the jelly men leave where they peel off: a faint tinted smear with a darker greasy rim and a wet
// glint, fading over a few seconds. Each print is drawn once, by TypeGPU, when it is made, into a texture at half the
// design's size: its colour, and when it was made. The climber's shader (gpu.ts) lays them on the wall and fades them
// by their age, so nothing has to be painted again while they fade.
//
// A peel's prints are one smear (they merge, and only the outer edge is dark): where two of its bones overlap, the one
// the pixel is deeper inside wins (a depth test on how far inside). A newer peel's smear lies over an older one.
import { d, std, tgpu, type TgpuRoot } from 'typegpu';
import type { Print } from './sim';

export const PRINT_LIFE = 7;
const BATCH = 64, SCALE = 2.5;                         // prints drawn at once; the colour is kept 2.5x (it is faint) for 8 bits
const COLORS: [number, number, number][] = [[0.96, 0.16, 0.42], [0.42, 0.88, 0.22], [0.22, 0.52, 1.0], [1.0, 0.55, 0.1]];

const Pr = d.struct({ a: d.vec4f /* ends ax ay bx by */, b: d.vec4f /* its colour, the peel's place in the order */, c: d.vec4f /* radius, when */ });
const prLayout = tgpu.vertexLayout((n: number) => d.arrayOf(Pr, n), 'instance');
const Size = d.struct({ size: d.vec4f });               // the design's width and height
const layout = tgpu.bindGroupLayout({ S: { uniform: Size } });
const CORNER = tgpu.const(d.arrayOf(d.vec2f, 6), [d.vec2f(0, 0), d.vec2f(1, 0), d.vec2f(1, 1), d.vec2f(0, 0), d.vec2f(1, 1), d.vec2f(0, 1)]);

/** how much of a pixel at x from an edge a stroke blurred by s covers (a smooth step through the edge) */
const cover = (x: number, s: number) => {
  'use gpu';
  return 1 - std.smoothstep(-2 * s, 2 * s, x);
};
const segment = (p: d.v2f, a: d.v2f, b: d.v2f) => {
  'use gpu';
  const pa = p.sub(a);
  const ba = b.sub(a);
  return std.length(pa.sub(ba.mul(std.saturate(std.dot(pa, ba) / std.max(std.dot(ba, ba), 0.0001)))));
};

const printVert = tgpu.vertexFn({
  in: { vi: d.builtin.vertexIndex, a: d.vec4f, b: d.vec4f, c: d.vec4f },
  out: { pos: d.builtin.position, p: d.vec2f, a: d.vec4f, b: d.vec4f, c: d.vec4f },
})((i) => {
  'use gpu';
  const S = layout.$.S.size;
  const m = i.c.x + 12;                                // the rim and its blur, the glint above it
  const lo = std.min(i.a.xy, i.a.zw).sub(d.vec2f(m, m));
  const hi = std.max(i.a.xy, i.a.zw).add(d.vec2f(m, m));
  const p = std.mix(lo, hi, CORNER.$[i.vi]);
  return { pos: d.vec4f((p.x / S.x) * 2 - 1, 1 - (p.y / S.y) * 2, 0, 1), p, a: i.a, b: i.b, c: i.c };
});
const printFrag = tgpu.fragmentFn({
  in: { p: d.vec2f, a: d.vec4f, b: d.vec4f, c: d.vec4f },
  out: { color: d.vec4f, born: d.vec4f, depth: d.builtin.fragDepth },
})((i) => {
  'use gpu';
  const R = i.c.x;
  const sd = segment(i.p, i.a.xy, i.a.zw) - R;
  // the greasy rim (a little wider, blurred less), the smear inside it (blurred more, replacing the rim), the glint
  const rim = 0.16 * cover(sd - 1.5, 1.4);
  const fill = cover(sd + 1, 3);
  const w = R * 0.99;
  const off = d.vec2f(-0.45, -0.55).mul(w);
  const glint = 0.22 * cover(segment(i.p, i.a.xy.add(off), i.a.zw.add(off)) - std.max(1, w * 0.09), 2);
  const c = i.b.xyz;
  let col = c.mul(0.45 * rim * (1 - fill)).add(std.min(c.mul(0.7).add(0.25), d.vec3f(1, 1, 1)).mul(0.16 * fill));
  let alpha = rim * (1 - fill) + 0.16 * fill;
  col = col.mul(1 - glint).add(d.vec3f(glint, glint, glint));
  alpha = alpha * (1 - glint) + glint;
  if (alpha < 0.004) {
    std.discard();
  }
  // deeper inside wins within a peel; a later peel wins over an earlier one
  const inside = std.saturate(-sd / 64 + 0.5);
  return { color: d.vec4f(col.mul(SCALE), alpha * SCALE), born: d.vec4f(i.c.y, 0, 0, 0), depth: (i.b.w + inside * 0.9) / 4096 };
});

export class Prints {
  readonly color: GPUTexture; readonly born: GPUTexture;
  private depth: GPUTexture; private pipe; private buf: GPUBuffer; private data = new Float32Array(BATCH * 12);
  private seq = 0; private groups = new Map<number, number>(); private newest = -1e9; private clean = true;
  /** W, H: the design's size; the prints are kept at half of it */
  constructor(private root: TgpuRoot, W: number, H: number) {
    const dev = root.device, size = [Math.ceil(W / 2), Math.ceil(H / 2)];
    const usage = GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING;
    this.color = dev.createTexture({ size, format: 'rgba8unorm', usage });
    this.born = dev.createTexture({ size, format: 'r32float', usage });
    this.depth = dev.createTexture({ size, format: 'depth32float', usage: GPUTextureUsage.RENDER_ATTACHMENT });
    const sz = root.createBuffer(Size, { size: d.vec4f(W, H, 0, 0) }).$usage('uniform');
    const inst = root.createBuffer(d.arrayOf(Pr, BATCH)).$usage('vertex'); this.buf = root.unwrap(inst);
    this.pipe = root.createRenderPipeline({
      attribs: prLayout.attrib, vertex: printVert, fragment: printFrag,
      targets: { color: { format: 'rgba8unorm' }, born: { format: 'r32float' } },
      depthStencil: { format: 'depth32float', depthWriteEnabled: true, depthCompare: 'greater' },
    }).with(root.createBindGroup(layout, { S: sz })).with(prLayout, inst);
    this.wipe();
  }
  /** nothing on the wall: no colour, made long ago */
  private wipe() {
    const enc = this.root.device.createCommandEncoder();
    enc.beginRenderPass({
      colorAttachments: [{ view: this.color.createView(), loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 0] }, { view: this.born.createView(), loadOp: 'clear', storeOp: 'store', clearValue: [-1e9, 0, 0, 0] }],
      depthStencilAttachment: { view: this.depth.createView(), depthClearValue: 0, depthLoadOp: 'clear', depthStoreOp: 'store' },
    }).end();
    this.root.device.queue.submit([enc.finish()]);
    this.seq = 0; this.groups.clear(); this.clean = true;
  }
  /** the prints made since the last frame, drawn now; t is now */
  add(prints: Print[], t: number) {
    if (!this.clean && !prints.length && t - this.newest > PRINT_LIFE) this.wipe();   // all faded: start the order again
    if (!prints.length) return;
    if (this.seq > 4000) this.wipe();
    for (let k = 0; k < prints.length; k += BATCH) {
      const n = Math.min(BATCH, prints.length - k), f = this.data;
      for (let i = 0; i < n; i++) {
        const p = prints[k + i], o = i * 12;
        let s = this.groups.get(p.group);
        if (s === undefined) { s = ++this.seq; this.groups.set(p.group, s); }
        const c = COLORS[p.color % COLORS.length];
        f[o] = p.ax; f[o + 1] = p.ay; f[o + 2] = p.bx; f[o + 3] = p.by;
        f[o + 4] = c[0]; f[o + 5] = c[1]; f[o + 6] = c[2]; f[o + 7] = s;
        f[o + 8] = ((p.ra + p.rb) * 0.95 + 3) / 2; f[o + 9] = p.t; f[o + 10] = 0; f[o + 11] = 0;
        this.newest = Math.max(this.newest, p.t);
      }
      const dev = this.root.device;
      dev.queue.writeBuffer(this.buf, 0, f, 0, n * 12);
      const enc = dev.createCommandEncoder();
      const pass = enc.beginRenderPass({
        colorAttachments: [{ view: this.color.createView(), loadOp: 'load', storeOp: 'store' }, { view: this.born.createView(), loadOp: 'load', storeOp: 'store' }],
        depthStencilAttachment: { view: this.depth.createView(), depthLoadOp: 'load', depthStoreOp: 'store' },
      });
      this.pipe.with(pass).draw(6, n);
      pass.end();
      dev.queue.submit([enc.finish()]);
    }
    this.clean = false;
  }
  destroy() { this.color.destroy(); this.born.destroy(); this.depth.destroy(); }
}
