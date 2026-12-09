// The finish: the scene's linear HDR picture (+ its bloom, if it has one) -> exposure, vignette, the film curve, sRGB,
// grain -> the canvas.
// The scene draws at a fraction of the screen's pixels; this pass scales it up (bilinear).
import { d, std, tgpu, type TgpuRoot } from 'typegpu';
import { aces, hash12, postVert, toSrgb } from './post';

const FinU = d.struct({
  a: d.vec4f,   // exposure, vignette strength, grain strength, grain seed
  b: d.vec4f,   // canvas aspect (w/h), how much darker under the text at the top, and at the bottom, how much bloom
});
export type FinIn = d.Infer<typeof FinU>;
const finL = tgpu.bindGroupLayout({ U: { uniform: FinU }, src: { texture: d.texture2d(d.f32) }, blm: { texture: d.texture2d(d.f32) }, smp: { sampler: 'filtering' } });

const finFrag = tgpu.fragmentFn({ in: { pos: d.builtin.position, uv: d.vec2f }, out: d.vec4f })((i) => {
  'use gpu';
  const U = finL.$.U;
  const c = std.textureSampleLevel(finL.$.src, finL.$.smp, i.uv, 0).xyz.add(std.textureSampleLevel(finL.$.blm, finL.$.smp, i.uv, 0).xyz.mul(U.b.w));
  const cx = (i.uv.x - 0.5) * U.b.x;
  const cy = i.uv.y - 0.5;
  const r2 = (cx * cx + cy * cy * 0.8) / (0.25 * U.b.x * U.b.x + 0.2);
  // a little darker where the text sits, so it stays legible on a bright picture
  const scrim = (1 - U.b.y * std.smoothstep(0.17, 0, i.uv.y)) * (1 - U.b.z * std.smoothstep(0.78, 1, i.uv.y));
  const m = aces(c.mul(U.a.x * (1 - U.a.y * r2) * scrim));
  const s = d.vec3f(toSrgb(m.x), toSrgb(m.y), toSrgb(m.z));
  // display-space grain, stronger in the darks (film, or the eye in a dark room)
  const n = hash12(i.pos.xy.add(d.vec2f(U.a.w, U.a.w * 0.37))) + hash12(i.pos.xy.add(d.vec2f(U.a.w * 1.7 + 5, U.a.w))) - 1;
  const g = n * U.a.z * (1.15 - (s.x + s.y + s.z) / 3);
  return d.vec4f(s.x + g, s.y + g, s.z + g, 1);
});

export class Finish {
  private pipe; private smp; private U; private groups = new Map<unknown, unknown>(); private black;
  constructor(private root: TgpuRoot, format: GPUTextureFormat) {
    this.pipe = root.createRenderPipeline({ vertex: postVert, fragment: finFrag, targets: { format } });
    this.smp = root.createSampler({ magFilter: 'linear', minFilter: 'linear', addressModeU: 'clamp-to-edge', addressModeV: 'clamp-to-edge' });
    this.U = root.createBuffer(FinU).$usage('uniform');
    this.black = root.createTexture({ size: [1, 1], format: 'rgba16float' }).$usage('sampled');
  }
  /** src: a TypeGPU texture made with $usage('sampled', 'render'); blm: its bloom (any size), weighted by u.b.w */
  run(enc: GPUCommandEncoder, src: any, target: GPUTexture, u: FinIn, blm?: any) {
    const bt = blm ?? this.black;
    let g = this.groups.get(src) as { bt: unknown; g: unknown } | undefined;
    if (!g || g.bt !== bt) { g = { bt, g: this.root.createBindGroup(finL, { U: this.U, src, blm: bt, smp: this.smp }) }; this.groups.clear(); this.groups.set(src, g); }
    this.U.write(u);
    const pass = enc.beginRenderPass({ colorAttachments: [{ view: target.createView(), loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 1] }] });
    this.pipe.with(g.g as any).with(pass).draw(3);
    pass.end();
  }
}

