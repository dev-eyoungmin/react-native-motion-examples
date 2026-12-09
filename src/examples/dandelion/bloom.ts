// Bloom: the lens's glow round bright things. The scene's HDR picture is halved again and again (each level a 13-tap
// box-and-tent average, as in Jimenez's 2014 talk), then added back up level by level with a tent filter; the result,
// at half the picture's size, is mixed into it by the finish (a few per cent, like the haze of real glass).
import { d, std, tgpu, type TgpuRoot } from 'typegpu';
import { postVert } from './post';

const BlU = d.struct({ texel: d.vec4f });   // the source's texel size (1/w, 1/h), -, -
const blL = tgpu.bindGroupLayout({ U: { uniform: BlU }, src: { texture: d.texture2d(d.f32) }, smp: { sampler: 'filtering' } });

const tap = tgpu.fn([d.vec2f, d.f32, d.f32], d.vec3f)((uv, dx, dy) => {
  'use gpu';
  const t = blL.$.U.texel.xy;
  return std.textureSampleLevel(blL.$.src, blL.$.smp, uv.add(d.vec2f(dx * t.x, dy * t.y)), 0).xyz;
});

/** down a level: 13 taps, a box of boxes (the middle one counts most), which keeps small bright points from flickering */
const downFrag = tgpu.fragmentFn({ in: { uv: d.vec2f }, out: d.vec4f })((i) => {
  'use gpu';
  const a = tap(i.uv, -2, -2); const b = tap(i.uv, 0, -2); const c = tap(i.uv, 2, -2);
  const e = tap(i.uv, -2, 0); const f = tap(i.uv, 0, 0); const g = tap(i.uv, 2, 0);
  const h = tap(i.uv, -2, 2); const k = tap(i.uv, 0, 2); const l = tap(i.uv, 2, 2);
  const m = tap(i.uv, -1, -1); const n = tap(i.uv, 1, -1); const o = tap(i.uv, -1, 1); const p = tap(i.uv, 1, 1);
  let s = m.add(n).add(o).add(p).mul(0.125);
  s = s.add(a.add(c).add(h).add(l).mul(0.03125));
  s = s.add(b.add(e).add(g).add(k).mul(0.0625));
  s = s.add(f.mul(0.125));
  return d.vec4f(s, 1);
});

/** up a level: a 3 × 3 tent from the smaller level, added onto this one */
const upFrag = tgpu.fragmentFn({ in: { uv: d.vec2f }, out: d.vec4f })((i) => {
  'use gpu';
  let s = tap(i.uv, 0, 0).mul(4);
  s = s.add(tap(i.uv, -1, 0).add(tap(i.uv, 1, 0)).add(tap(i.uv, 0, -1)).add(tap(i.uv, 0, 1)).mul(2));
  s = s.add(tap(i.uv, -1, -1).add(tap(i.uv, 1, -1)).add(tap(i.uv, -1, 1)).add(tap(i.uv, 1, 1)));
  return d.vec4f(s.mul(1 / 16), 1);
});

export class Bloom {
  private down; private up; private smp; private levels: any[] = []; private size = [0, 0];
  private U: any[] = []; private groups = new Map<unknown, unknown>();
  constructor(private root: TgpuRoot, private count = 6) {
    this.down = root.createRenderPipeline({ vertex: postVert, fragment: downFrag, targets: { format: 'rgba16float' } });
    this.up = root.createRenderPipeline({
      vertex: postVert, fragment: upFrag,
      targets: { format: 'rgba16float', blend: { color: { srcFactor: 'one', dstFactor: 'one', operation: 'add' }, alpha: { srcFactor: 'one', dstFactor: 'one', operation: 'add' } } },
    });
    this.smp = root.createSampler({ magFilter: 'linear', minFilter: 'linear', addressModeU: 'clamp-to-edge', addressModeV: 'clamp-to-edge' });
    for (let k = 0; k < count * 2; k++) this.U.push(root.createBuffer(BlU).$usage('uniform'));
  }
  private group(k: number, src: any) {
    const key = `${k}`;
    let g = this.groups.get(key) as { src: any; g: any } | undefined;
    if (!g || g.src !== src) { g = { src, g: this.root.createBindGroup(blL, { U: this.U[k], src, smp: this.smp }) }; this.groups.set(key, g); }
    return g.g;
  }
  /** the glow of src (a TypeGPU texture made with $usage('sampled', 'render')), w × h: returns a texture of half that */
  run(enc: GPUCommandEncoder, src: any, w: number, h: number) {
    if (this.size[0] !== w || this.size[1] !== h) {
      for (const t of this.levels) t.destroy?.();
      this.levels = []; this.groups.clear();
      let lw = w, lh = h;
      for (let k = 0; k < this.count; k++) {
        lw = Math.max(1, Math.ceil(lw / 2)); lh = Math.max(1, Math.ceil(lh / 2));
        this.levels.push(this.root.createTexture({ size: [lw, lh], format: 'rgba16float' }).$usage('sampled', 'render'));
      }
      this.size = [w, h];
    }
    const view = (t: any) => (this.root.unwrap(t) as unknown as GPUTexture).createView();
    let sw = w, sh = h, prev = src;
    for (let k = 0; k < this.count; k++) {
      this.U[k].write({ texel: d.vec4f(1 / sw, 1 / sh, 0, 0) });
      const pass = enc.beginRenderPass({ colorAttachments: [{ view: view(this.levels[k]), loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 1] }] });
      this.down.with(this.group(k, prev) as any).with(pass).draw(3);
      pass.end();
      sw = Math.max(1, Math.ceil(sw / 2)); sh = Math.max(1, Math.ceil(sh / 2)); prev = this.levels[k];
    }
    for (let k = this.count - 1; k > 0; k--) {
      const small = this.levels[k], big = this.levels[k - 1];
      const tw = Math.max(1, Math.ceil(w / 2 ** (k + 1))), th = Math.max(1, Math.ceil(h / 2 ** (k + 1)));
      this.U[this.count + k].write({ texel: d.vec4f(1 / tw, 1 / th, 0, 0) });
      const pass = enc.beginRenderPass({ colorAttachments: [{ view: view(big), loadOp: 'load', storeOp: 'store' }] });
      this.up.with(this.group(this.count + k, small) as any).with(pass).draw(3);
      pass.end();
    }
    return this.levels[0];
  }
  destroy() { for (const t of this.levels) t.destroy?.(); }
}

