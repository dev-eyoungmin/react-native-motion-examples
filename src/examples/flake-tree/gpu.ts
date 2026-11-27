// Flake Tree renderer (TypeGPU): toy bricks, with depth. One pass a frame:
//   night    behind everything: near black; with the tree's lights on, a little paler round the middle of the screen
//   cubes    every brick, plate of snow, bulb, flake and falling lump is one instance of a cube (its place, its half
//            sizes, which of Skia's tiles is on its top and which on its sides, a tint, how much it glows). Bricks
//            are plastic: lit by the night sky overhead (tops brightest: from straight above the snow is white and
//            the dark bricks hardly show, which is what draws the snowflake), the tree's own warm light from its
//            middle, a gloss. A dark seam runs between two bricks; a long brick (1x2, 1x4) has none inside it
//   studs    a short cylinder on every brick or plate of snow whose top is open, with a soft shadow round its foot
//   glows    round every bulb and the star, added to what is behind them
// The camera is given as one matrix; from the side it has a wide angle, from straight above a very narrow one from
// far off, so that the plan is seen without perspective.
import { common, d, std, tgpu, type TgpuRoot } from 'typegpu';
import { COLS, ROWS, TILE } from './tex';
import { MAXC, MAXG, MAXS, SSTRIDE, STRIDE } from './world';

const Params = d.struct({
  vp: d.mat4x4f,                   // world -> clip
  camR: d.vec4f, camU: d.vec4f,    // the camera's right and up, for the glows
  light: d.vec4f,                  // the tree's own light: where, how strong
  misc: d.vec4f,                   // time; how far towards the view from above (0..1); the tree's lights (0 off .. 1 on)
  eye: d.vec4f,                    // where the camera is
});
const layout = tgpu.bindGroupLayout({ P: { uniform: Params }, atlas: { texture: d.texture2d(d.f32) }, smp: { sampler: 'filtering' } });
const CubeV = d.struct({ a: d.vec4f, b: d.vec4f, c: d.vec4f });
const cubeLayout = tgpu.vertexLayout((n: number) => d.arrayOf(CubeV, n), 'instance');
const GlowV = d.struct({ a: d.vec4f, c: d.vec4f });
const glowLayout = tgpu.vertexLayout((n: number) => d.arrayOf(GlowV, n), 'instance');
const StudV = d.struct({ a: d.vec4f, c: d.vec4f });
const studLayout = tgpu.vertexLayout((n: number) => d.arrayOf(StudV, n), 'instance');

// a cube: six faces of two triangles; per corner where it is, which way its face looks, and the face's own axes
const FACES = [
  [[0, 1, 0], [1, 0, 0], [0, 0, 1]], [[0, -1, 0], [1, 0, 0], [0, 0, -1]],
  [[1, 0, 0], [0, 0, -1], [0, -1, 0]], [[-1, 0, 0], [0, 0, 1], [0, -1, 0]],
  [[0, 0, 1], [1, 0, 0], [0, -1, 0]], [[0, 0, -1], [-1, 0, 0], [0, -1, 0]],
];
const QUAD = [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]];
const cp: d.v3f[] = [], cn: d.v3f[] = [], cu: d.v3f[] = [], cv: d.v3f[] = [], ct: d.v2f[] = [];
for (const [n, u, v] of FACES) for (const [su, sv] of QUAD) {
  cp.push(d.vec3f(n[0] + su * u[0] + sv * v[0], n[1] + su * u[1] + sv * v[1], n[2] + su * u[2] + sv * v[2]));
  cn.push(d.vec3f(n[0], n[1], n[2])); cu.push(d.vec3f(Math.abs(u[0]), Math.abs(u[1]), Math.abs(u[2]))); cv.push(d.vec3f(Math.abs(v[0]), Math.abs(v[1]), Math.abs(v[2])));
  ct.push(d.vec2f(su * 0.5 + 0.5, sv * 0.5 + 0.5));
}
const CP = tgpu.const(d.arrayOf(d.vec3f, 36), cp), CN = tgpu.const(d.arrayOf(d.vec3f, 36), cn);
const CU = tgpu.const(d.arrayOf(d.vec3f, 36), cu), CV = tgpu.const(d.arrayOf(d.vec3f, 36), cv), CT = tgpu.const(d.arrayOf(d.vec2f, 36), ct);
const CORNERS = tgpu.const(d.arrayOf(d.vec2f, 6), QUAD.map(([x, y]) => d.vec2f(x, y)));
// a stud: a cylinder of radius 1 from y 0 to 1, SEG segments; per segment two triangles of its side, one of its top
const SEG = 20, sp: d.v3f[] = [], sn: d.v3f[] = [];
for (let k = 0; k < SEG; k++) {
  const a0 = (k / SEG) * Math.PI * 2, a1 = ((k + 1) / SEG) * Math.PI * 2;
  const p = (a: number, y: number) => d.vec3f(Math.cos(a), y, Math.sin(a)), n = (a: number) => d.vec3f(Math.cos(a), 0, Math.sin(a));
  sp.push(p(a0, 0), p(a1, 0), p(a1, 1), p(a0, 0), p(a1, 1), p(a0, 1)); sn.push(n(a0), n(a1), n(a1), n(a0), n(a1), n(a0));
  sp.push(d.vec3f(0, 1, 0), p(a1, 1), p(a0, 1)); sn.push(d.vec3f(0, 1, 0), d.vec3f(0, 1, 0), d.vec3f(0, 1, 0));
}
const SP = tgpu.const(d.arrayOf(d.vec3f, SEG * 9), sp), SN = tgpu.const(d.arrayOf(d.vec3f, SEG * 9), sn);
const DEPTH = 'depth24plus' as const;

const nightFrag = tgpu.fragmentFn({ in: { uv: d.vec2f }, out: d.vec4f })(({ uv }) => {
  'use gpu';
  const q = uv.sub(d.vec2f(0.5, 0.52));
  const v = std.exp(-(q.x * q.x * 5 + q.y * q.y * 2.2)) * layout.$.P.misc.z;
  return d.vec4f(std.mix(d.vec3f(0.012, 0.018, 0.04), d.vec3f(0.05, 0.075, 0.15), v), 1);
});

/** plastic: lit by the night sky overhead, a cool gloss from the moon, the tree's warm light and a little of its
 *  gloss, a faint sheen at grazing angles. Dark (lights off) bricks keep almost no gloss, so from above only the snow
 *  shows */
const plastic = tgpu.fn([d.vec3f, d.vec3f, d.vec3f], d.vec3f)((base, n, wp) => {
  'use gpu';
  const P = layout.$.P;
  let face = 0.62 + 0.14 * n.z - 0.05 * n.x;
  if (n.y > 0.5) { face = 1; }
  if (n.y < -0.5) { face = 0.35; }
  const lit = P.misc.z;
  const v = std.normalize(P.eye.xyz.sub(wp));
  let col = base.mul(d.vec3f(0.8, 0.88, 1)).mul(face * 0.86);
  const moon = std.normalize(d.vec3f(-0.45, 0.8, 0.4));
  const hm = std.normalize(moon.add(v));
  col = col.add(d.vec3f(0.72, 0.8, 1).mul(std.pow(std.max(std.dot(n, hm), 0), 40) * 0.5 * (0.12 + 0.88 * lit)));
  const to = P.light.xyz.sub(wp);
  const dist = std.max(std.length(to), 0.001);
  const lw = to.div(dist);
  const att = P.light.w / (1 + (dist * dist) / 60);
  col = col.add(base.mul(d.vec3f(1, 0.72, 0.42)).mul(att * (0.3 + 0.7 * std.saturate(std.dot(n, lw)))));
  // the warm gloss only from a little way off: right by the light (inside the tree) it would streak the trunk
  col = col.add(d.vec3f(1, 0.82, 0.58).mul(std.pow(std.max(std.dot(n, std.normalize(lw.add(v))), 0), 72) * att * 0.7 * std.smoothstep(3, 8, dist)));
  col = col.add(d.vec3f(0.3, 0.4, 0.62).mul(std.pow(1 - std.saturate(std.dot(n, v)), 5) * 0.22 * (0.2 + 0.8 * lit)));
  return col;
});

/** a cube's a.w is its top's tile + 16 x which sides it is joined on to the next block of the same brick
 *  (1 +x, 2 -x, 4 +z, 8 -z); there is no seam on a joined side */
const cubeVert = tgpu.vertexFn({
  in: { vi: d.builtin.vertexIndex, a: d.vec4f, b: d.vec4f, c: d.vec4f },
  out: { pos: d.builtin.position, uv: d.vec2f, n: d.vec3f, tile: d.f32, c: d.vec4f, wp: d.vec3f, lp: d.vec3f, hs: d.vec3f, jn: d.vec4f },
})((i) => {
  'use gpu';
  const n = CN.$[i.vi];
  const lp = CP.$[i.vi].mul(i.b.xyz);
  const wp = i.a.xyz.add(lp);
  // one tile to a block: a face smaller than a block shows that much of its tile
  const uv = CT.$[i.vi].mul(d.vec2f(std.dot(CU.$[i.vi], i.b.xyz), std.dot(CV.$[i.vi], i.b.xyz)).mul(2));
  const m = std.floor((i.a.w + 0.5) / 16);
  const m1 = std.floor(m / 2);
  const m2 = std.floor(m / 4);
  const jn = d.vec4f(m - m1 * 2, m1 - m2 * 2, m2 - std.floor(m / 8) * 2, std.floor(m / 8));
  const tile = std.select(i.b.w, i.a.w - m * 16, std.abs(n.y) > 0.5);
  return { pos: std.mul(layout.$.P.vp, d.vec4f(wp, 1)), uv, n, tile, c: i.c, wp, lp, hs: i.b.xyz, jn };
});
const cubeFrag = tgpu.fragmentFn({ in: { uv: d.vec2f, n: d.vec3f, tile: d.f32, c: d.vec4f, wp: d.vec3f, lp: d.vec3f, hs: d.vec3f, jn: d.vec4f }, out: d.vec4f })((i) => {
  'use gpu';
  const t = std.floor(i.tile + 0.5);
  const ty = std.floor(t / COLS);
  const f = std.clamp(std.fract(i.uv), d.vec2f(0.5 / TILE, 0.5 / TILE), d.vec2f(1 - 0.5 / TILE, 1 - 0.5 / TILE));
  const tex = std.textureSampleLevel(layout.$.atlas, layout.$.smp, d.vec2f((t - ty * COLS + f.x) / COLS, (ty + f.y) / ROWS), 0).xyz.mul(i.c.xyz);
  let col = plastic(tex, i.n, i.wp);
  // how far this point is from the edge of its brick, along the face: joined sides do not count
  const ex = std.min(i.hs.x - i.lp.x + i.jn.x * 9, i.hs.x + i.lp.x + i.jn.y * 9);
  const ez = std.min(i.hs.z - i.lp.z + i.jn.z * 9, i.hs.z + i.lp.z + i.jn.w * 9);
  const ey = std.min(i.hs.y - i.lp.y, i.hs.y + i.lp.y);
  let ew = std.min(ex, ez);
  if (std.abs(i.n.x) > 0.5) { ew = std.min(ey, ez); }
  if (std.abs(i.n.z) > 0.5) { ew = std.min(ex, ey); }
  // the seam, dark, and just inside it the edge rounded off, catching a little more light
  col = col.mul(0.42 + 0.58 * std.smoothstep(0.01, 0.03, ew)).mul(1 + 0.16 * (std.smoothstep(0.03, 0.045, ew) - std.smoothstep(0.06, 0.1, ew)));
  // the top of a whole brick or plate has a stud in the middle: a soft shadow round its foot
  const r = std.length(i.lp.xz);
  const studded = std.step(0.5, i.n.y) * std.step(0.49, i.hs.x);
  col = col.mul(1 - studded * 0.32 * std.smoothstep(0.28, 0.31, r) * (1 - std.smoothstep(0.31, 0.44, r)));
  // a bulb, the star: their own colour whatever the light
  col = std.mix(col, tex.mul(1.25), i.c.w);
  return d.vec4f(col, 1);
});

const studVert = tgpu.vertexFn({
  in: { vi: d.builtin.vertexIndex, a: d.vec4f, c: d.vec4f },
  out: { pos: d.builtin.position, n: d.vec3f, q: d.vec3f, c: d.vec3f, wp: d.vec3f },
})((i) => {
  'use gpu';
  const q = SP.$[i.vi];
  const wp = i.a.xyz.add(d.vec3f(q.x * i.a.w, q.y * i.c.w, q.z * i.a.w));
  return { pos: std.mul(layout.$.P.vp, d.vec4f(wp, 1)), n: SN.$[i.vi], q, c: i.c.xyz, wp };
});
const studFrag = tgpu.fragmentFn({ in: { n: d.vec3f, q: d.vec3f, c: d.vec3f, wp: d.vec3f }, out: d.vec4f })((i) => {
  'use gpu';
  // the top's rim is rounded: there its normal leans out, so one side of the ring catches the light, the other not
  const r = std.length(i.q.xz);
  const rim = std.smoothstep(0.7, 1, r) * std.step(0.5, i.n.y);
  const n = std.normalize(i.n.add(d.vec3f(i.q.x, 0, i.q.z).mul(rim * 2.4)));
  let col = plastic(i.c, n, i.wp);
  // a faint shadow round the foot of the stud on the brick
  col = col.mul(0.85 + 0.15 * std.smoothstep(0, 0.25, i.q.y + i.n.y));
  return d.vec4f(col, 1);
});

const glowVert = tgpu.vertexFn({ in: { vi: d.builtin.vertexIndex, a: d.vec4f, c: d.vec4f }, out: { pos: d.builtin.position, q: d.vec2f, c: d.vec4f } })((i) => {
  'use gpu';
  const P = layout.$.P;
  const k = CORNERS.$[i.vi];
  const wp = i.a.xyz.add(P.camR.xyz.mul(k.x * i.a.w)).add(P.camU.xyz.mul(k.y * i.a.w));
  return { pos: std.mul(P.vp, d.vec4f(wp, 1)), q: k, c: i.c };
});
const glowFrag = tgpu.fragmentFn({ in: { q: d.vec2f, c: d.vec4f }, out: d.vec4f })((i) => {
  'use gpu';
  const r = std.length(i.q);
  const f = std.exp(-r * r * 5) * (1 - std.smoothstep(0.75, 1, r));
  return d.vec4f(i.c.xyz.mul(f), 0);
});

export class Renderer {
  private device: GPUDevice;
  private buf; private nightPipe; private cubePipe; private glowPipe;
  private rawCubes: GPUBuffer; private rawGlows: GPUBuffer; private rawStuds: GPUBuffer; private depthView: GPUTextureView; private studPipe;
  constructor(root: TgpuRoot, format: GPUTextureFormat, cw: number, ch: number, atlas: { px: Uint8Array; w: number; h: number }) {
    this.device = root.device;
    const tex = root.createTexture({ size: [atlas.w, atlas.h], format: 'rgba8unorm' }).$usage('sampled');
    this.device.queue.writeTexture({ texture: root.unwrap(tex) }, atlas.px as Uint8Array<ArrayBuffer>, { bytesPerRow: atlas.w * 4 }, [atlas.w, atlas.h]);
    this.depthView = this.device.createTexture({ size: [cw, ch], format: DEPTH, usage: GPUTextureUsage.RENDER_ATTACHMENT }).createView();
    this.buf = root.createBuffer(Params).$usage('uniform');
    const cubes = root.createBuffer(d.arrayOf(CubeV, MAXC)).$usage('vertex');
    const glows = root.createBuffer(d.arrayOf(GlowV, MAXG)).$usage('vertex');
    const studs = root.createBuffer(d.arrayOf(StudV, MAXS)).$usage('vertex');
    this.rawCubes = root.unwrap(cubes); this.rawGlows = root.unwrap(glows); this.rawStuds = root.unwrap(studs);
    const smp = root.createSampler({ magFilter: 'nearest', minFilter: 'nearest' });
    const group = root.createBindGroup(layout, { P: this.buf, atlas: tex.createView(), smp });
    this.nightPipe = root.createRenderPipeline({ vertex: common.fullScreenTriangle, fragment: nightFrag, targets: { format }, depthStencil: { format: DEPTH, depthWriteEnabled: false, depthCompare: 'always' } }).with(group);
    this.cubePipe = root.createRenderPipeline({ attribs: cubeLayout.attrib, vertex: cubeVert, fragment: cubeFrag, targets: { format }, depthStencil: { format: DEPTH, depthWriteEnabled: true, depthCompare: 'less' } })
      .with(group).with(cubeLayout, cubes);
    this.studPipe = root.createRenderPipeline({ attribs: studLayout.attrib, vertex: studVert, fragment: studFrag, targets: { format }, depthStencil: { format: DEPTH, depthWriteEnabled: true, depthCompare: 'less' } })
      .with(group).with(studLayout, studs);
    this.glowPipe = root.createRenderPipeline({
      attribs: glowLayout.attrib, vertex: glowVert, fragment: glowFrag,
      targets: { format, blend: { color: { srcFactor: 'one', dstFactor: 'one', operation: 'add' }, alpha: { srcFactor: 'one', dstFactor: 'one', operation: 'add' } } },
      depthStencil: { format: DEPTH, depthWriteEnabled: false, depthCompare: 'less-equal' },
    }).with(group).with(glowLayout, glows);
  }
  draw(view: GPUTextureView, P: d.Infer<typeof Params>, cubes: Float32Array, n: number, glows: Float32Array, ng: number, studs: Float32Array, ns: number) {
    this.buf.write(P);
    if (n > 0) this.device.queue.writeBuffer(this.rawCubes, 0, cubes.subarray(0, n * STRIDE) as Float32Array<ArrayBuffer>);
    if (ng > 0) this.device.queue.writeBuffer(this.rawGlows, 0, glows.subarray(0, ng * 8) as Float32Array<ArrayBuffer>);
    if (ns > 0) this.device.queue.writeBuffer(this.rawStuds, 0, studs.subarray(0, ns * SSTRIDE) as Float32Array<ArrayBuffer>);
    const enc = this.device.createCommandEncoder();
    const pass = enc.beginRenderPass({
      colorAttachments: [{ view, loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 1] }],
      depthStencilAttachment: { view: this.depthView, depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: 'discard' },
    });
    this.nightPipe.with(pass).draw(3);
    if (n > 0) this.cubePipe.with(pass).draw(36, n);
    if (ns > 0) this.studPipe.with(pass).draw(SEG * 9, ns);
    if (ng > 0) this.glowPipe.with(pass).draw(6, ng);
    pass.end();
    this.device.queue.submit([enc.finish()]);
  }
}
