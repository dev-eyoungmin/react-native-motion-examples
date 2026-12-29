// The GPU side, on the device Skia shares (react-native-webgpu importDevice): textures Skia draws into, the inflation
// solve, the ink blur, and each frame's two draws (card + charm + glows, then the flakes added on top).
import { tgpu, type TgpuRoot } from 'typegpu';
import { CT_H, CT_W, OT_H, OT_W, PH_H, PH_W, PROF } from './consts';
import { blurL, finL, jacL, mainL, resolveAll, UNI_FLOATS } from './shaders';

const TU = { COPY_SRC: 0x01, COPY_DST: 0x02, TEXTURE_BINDING: 0x04, STORAGE_BINDING: 0x08, RENDER_ATTACHMENT: 0x10 };
const BU = { MAP_READ: 0x0001, COPY_SRC: 0x0004, COPY_DST: 0x0008, UNIFORM: 0x0040, VERTEX: 0x0020 };
export const FLAKE_FLOATS = 5;   // x, y (pt), size, brightness, seed
export const MAX_FLAKES = 400;

export class Gpu {
  root: TgpuRoot;
  dev: GPUDevice;
  foil: GPUTexture; obj: GPUTexture; low: GPUTexture; inkRaw: GPUTexture;
  team: GPUTexture;                // the gold team, drawn by Skia every frame it moves (screen px)
  private inkTmp: GPUTexture; private ink: GPUTexture;
  private phiA: GPUTexture; private phiB: GPUTexture; private h: GPUTexture;
  private uBuf: GPUBuffer; private fBuf: GPUBuffer;
  private mainP: GPURenderPipeline; private flakeP: GPURenderPipeline;
  private blurXP: GPURenderPipeline; private blurYP: GPURenderPipeline;
  private jacP: GPUComputePipeline; private finP: GPUComputePipeline;
  private mainBG: GPUBindGroup; private blurA: GPUBindGroup; private blurB: GPUBindGroup;
  private jacAB: GPUBindGroup; private jacBA: GPUBindGroup; private finBG: GPUBindGroup;
  maxSq = 1;

  constructor(dev: GPUDevice, format: GPUTextureFormat, screen: [number, number]) {
    this.dev = dev;
    const root = (this.root = tgpu.initFromDevice({ device: dev }));
    const tex = (w: number, h: number, format: GPUTextureFormat, usage: number) => dev.createTexture({ size: [w, h], format, usage });
    const SK = TU.TEXTURE_BINDING | TU.RENDER_ATTACHMENT | TU.COPY_SRC | TU.COPY_DST;   // Skia draws (it may copy for blending), WebGPU samples
    this.foil = tex(CT_W, CT_H, 'rgba8unorm', SK);
    this.obj = tex(OT_W, OT_H, 'rgba8unorm', SK);
    this.low = tex(PH_W, PH_H, 'rgba8unorm', SK);
    this.inkRaw = tex(CT_W, CT_H, 'rgba8unorm', SK);
    this.team = tex(screen[0], screen[1], 'rgba8unorm', SK);
    this.inkTmp = tex(CT_W, CT_H, 'r16float', TU.TEXTURE_BINDING | TU.RENDER_ATTACHMENT);
    this.ink = tex(CT_W, CT_H, 'r16float', TU.TEXTURE_BINDING | TU.RENDER_ATTACHMENT);
    this.phiA = tex(PH_W, PH_H, 'r32float', TU.STORAGE_BINDING | TU.TEXTURE_BINDING | TU.COPY_SRC);
    this.phiB = tex(PH_W, PH_H, 'r32float', TU.STORAGE_BINDING | TU.TEXTURE_BINDING);
    this.h = tex(PH_W, PH_H, 'rgba16float', TU.STORAGE_BINDING | TU.TEXTURE_BINDING);
    this.uBuf = dev.createBuffer({ size: UNI_FLOATS * 4, usage: BU.UNIFORM | BU.COPY_DST });
    this.fBuf = dev.createBuffer({ size: MAX_FLAKES * FLAKE_FLOATS * 4, usage: BU.VERTEX | BU.COPY_DST });
    const smp = dev.createSampler({ magFilter: 'linear', minFilter: 'linear', addressModeU: 'clamp-to-edge', addressModeV: 'clamp-to-edge' });

    const W = resolveAll({ P: PROF.P, D: PROF.D, satin: 0.22 });
    const mod = (code: string) => dev.createShaderModule({ code });
    const lay = (L: Parameters<TgpuRoot['unwrap']>[0]) => dev.createPipelineLayout({ bindGroupLayouts: [root.unwrap(L as never) as unknown as GPUBindGroupLayout] });
    const mMain = mod(W.main), mBlur = mod(W.blur);
    const plMain = lay(mainL as never), plBlur = lay(blurL as never);
    this.mainP = dev.createRenderPipeline({ layout: plMain, vertex: { module: mMain, entryPoint: 'vs' }, fragment: { module: mMain, entryPoint: 'fs', targets: [{ format }] }, primitive: { topology: 'triangle-list' } });
    this.flakeP = dev.createRenderPipeline({
      layout: plMain,
      vertex: { module: mMain, entryPoint: 'vsP', buffers: [{ arrayStride: FLAKE_FLOATS * 4, stepMode: 'instance', attributes: [
        { shaderLocation: 0, offset: 0, format: 'float32x2' }, { shaderLocation: 1, offset: 8, format: 'float32' },
        { shaderLocation: 2, offset: 12, format: 'float32' }, { shaderLocation: 3, offset: 16, format: 'float32' }] }] },
      fragment: { module: mMain, entryPoint: 'fsP', targets: [{ format, blend: { color: { srcFactor: 'one', dstFactor: 'one', operation: 'add' }, alpha: { srcFactor: 'zero', dstFactor: 'one', operation: 'add' } } }] },
      primitive: { topology: 'triangle-list' },
    });
    this.blurXP = dev.createRenderPipeline({ layout: plBlur, vertex: { module: mBlur, entryPoint: 'vs' }, fragment: { module: mBlur, entryPoint: 'blurX', targets: [{ format: 'r16float' }] } });
    this.blurYP = dev.createRenderPipeline({ layout: plBlur, vertex: { module: mBlur, entryPoint: 'vs' }, fragment: { module: mBlur, entryPoint: 'blurY', targets: [{ format: 'r16float' }] } });
    this.jacP = dev.createComputePipeline({ layout: lay(jacL as never), compute: { module: mod(W.jac), entryPoint: 'jac' } });
    this.finP = dev.createComputePipeline({ layout: lay(finL as never), compute: { module: mod(W.fin), entryPoint: 'fin' } });

    const bg = (L: unknown, e: Record<string, unknown>) => root.unwrap(root.createBindGroup(L as never, e as never)) as unknown as GPUBindGroup;
    const v = (t: GPUTexture) => t.createView();   // raw resources go in as they are: views, not textures
    this.mainBG = bg(mainL, { u: this.uBuf, smp, foilTex: v(this.foil), inkTex: v(this.ink), objTex: v(this.obj), hTex: v(this.h), mTex: v(this.low), teamTex: v(this.team) });
    this.blurA = bg(blurL, { bsrc: v(this.inkRaw) });
    this.blurB = bg(blurL, { bsrc: v(this.inkTmp) });
    this.jacAB = bg(jacL, { src: v(this.phiA), dst: v(this.phiB), msk: v(this.low) });
    this.jacBA = bg(jacL, { src: v(this.phiB), dst: v(this.phiA), msk: v(this.low) });
    this.finBG = bg(finL, { fsrc: v(this.phiA), fdst: v(this.h) });
  }

  /** the charm's height field from the silhouette (after Skia has drawn it into `low`) */
  async inflate(iters = 6000) {
    const enc = this.dev.createCommandEncoder();
    const cp = enc.beginComputePass();
    cp.setPipeline(this.jacP);
    const gx = Math.ceil(PH_W / 8), gy = Math.ceil(PH_H / 8);
    for (let i = 0; i < iters; i++) { cp.setBindGroup(0, i % 2 ? this.jacBA : this.jacAB); cp.dispatchWorkgroups(gx, gy); }
    cp.setPipeline(this.finP); cp.setBindGroup(0, this.finBG); cp.dispatchWorkgroups(gx, gy);
    cp.end();
    const buf = this.dev.createBuffer({ size: PH_W * PH_H * 4, usage: BU.COPY_DST | BU.MAP_READ });
    enc.copyTextureToBuffer({ texture: this.phiA }, { buffer: buf, bytesPerRow: PH_W * 4 }, [PH_W, PH_H]);
    this.dev.queue.submit([enc.finish()]);
    await buf.mapAsync(1);
    const f = new Float32Array(buf.getMappedRange());
    let m = 0; for (let i = 0; i < f.length; i++) if (f[i] > m) m = f[i];
    buf.unmap(); buf.destroy();
    this.maxSq = Math.sqrt(m);
    return this.maxSq;
  }

  /** after the pen stamped into inkRaw: blur it into the ink the card samples */
  blurInk() {
    const enc = this.dev.createCommandEncoder();
    for (const [p, g, t] of [[this.blurXP, this.blurA, this.inkTmp], [this.blurYP, this.blurB, this.ink]] as const) {
      const rp = enc.beginRenderPass({ colorAttachments: [{ view: t.createView(), loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 0] }] });
      rp.setPipeline(p); rp.setBindGroup(0, g); rp.draw(3); rp.end();
    }
    this.dev.queue.submit([enc.finish()]);
  }

  draw(screen: GPUTexture, U: Float32Array, flakes: Float32Array, nFlakes: number) {
    this.dev.queue.writeBuffer(this.uBuf, 0, U as Float32Array<ArrayBuffer>);
    const n = Math.min(nFlakes, MAX_FLAKES);
    if (n) this.dev.queue.writeBuffer(this.fBuf, 0, flakes as Float32Array<ArrayBuffer>, 0, n * FLAKE_FLOATS);
    const enc = this.dev.createCommandEncoder();
    const rp = enc.beginRenderPass({ colorAttachments: [{ view: screen.createView(), loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 0] }] });
    rp.setPipeline(this.mainP); rp.setBindGroup(0, this.mainBG); rp.draw(3);
    if (n) { rp.setPipeline(this.flakeP); rp.setVertexBuffer(0, this.fBuf); rp.draw(6, n); }
    rp.end();
    this.dev.queue.submit([enc.finish()]);
  }
}
