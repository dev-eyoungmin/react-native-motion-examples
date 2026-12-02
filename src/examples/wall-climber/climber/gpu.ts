// Wall Climber renderer (v2) — TypeGPU, one full-screen fragment.
// Wall: a texture Skia draws once (wall.ts: glazed tiles), with the sticky prints over it (prints.ts: drawn once each,
// faded here by their age), sampled straight and through the jelly. Each figure: round-cone capsules along the skeleton (+ sticky strands), merged with a smooth minimum
// that also carries the gradient, so the normals are analytic (one distance pass per pixel, no finite differences).
// Two layers: the part pressed on the wall and the part lifted off it — a capsule is pushed out of the layer it doesn't
// belong to by its lift z — so a half that folds over the other keeps its own edge, shadow and refraction instead of
// melting into one blob. Jelly: Beer–Lambert tinted transmission of what's behind + inner glow + Fresnel + wet highlights,
// glitter flakes fixed in the material (they ride along and wink as the limb turns), and a moulded face on the front side.
import { common, d, std, tgpu, type TgpuRoot } from 'typegpu';
import { BONES, STRANDS, type ClimberSim } from './sim';
import { PRINT_LIFE, type Prints } from './prints';

export const NB = BONES.length, NC = NB + STRANDS, MAXBODY = 4, NCAP = NC * MAXBODY;

const U = d.struct({
  res: d.vec2f, time: d.f32, nBody: d.f32,
  bbox: d.arrayOf(d.vec4f, MAXBODY),     // x0 y0 x1 y1 (figure + its shadow)
  info: d.arrayOf(d.vec4f, MAXBODY),     // colour r g b, facing (+1 face up, -1 back up)
  face: d.arrayOf(d.vec4f, MAXBODY),     // head centre xy, head "up" xy (its length = perspective scale)
  ab: d.arrayOf(d.vec4f, NCAP),          // capsule ends a.xy b.xy
  rz: d.arrayOf(d.vec4f, NCAP),          // radius at a, at b, lift z at a, at b
  ex: d.arrayOf(d.vec4f, NCAP),          // rest length, glitter seed, is-strand, 0
});
const layout = tgpu.bindGroupLayout({
  U: { uniform: U }, wall: { texture: d.texture2d(d.f32) }, smp: { sampler: 'filtering' },
  prints: { texture: d.texture2d(d.f32) }, born: { texture: d.texture2d(d.f32), sampleType: 'unfilterable-float' },
});

/** the wall at a design-space point: the tiles Skia drew (wall.ts), the prints on them (prints.ts) as faded as their age */
const tiles = (p: d.v2f) => {
  'use gpu';
  const uv = p.div(layout.$.U.res);
  const wall = std.textureSampleLevel(layout.$.wall, layout.$.smp, uv, 0).xyz;
  const pr = std.textureSampleLevel(layout.$.prints, layout.$.smp, uv, 0);
  const at = d.vec2i(std.min(uv.mul(d.vec2f(std.textureDimensions(layout.$.born))), d.vec2f(std.textureDimensions(layout.$.born)).sub(1)));
  const age = layout.$.U.time - std.textureLoad(layout.$.born, at, 0).x;
  const fade = std.pow(1 - std.saturate(age / PRINT_LIFE), 1.6) * 0.4;     // the colour was kept 2.5x
  return wall.mul(1 - pr.w * fade).add(pr.xyz.mul(fade));
};

const KM = 14;     // how far capsules melt into each other (px)
const ZS = 12;     // lift that separates "on the wall" from "lifted" (a capsule is pushed out of the other layer 3 px per px)
/** smooth min of two (distance, lift z, gradient xy), blending z and gradient with the same weights */
const sminG = (a: d.v4f, b: d.v4f) => {
  'use gpu';
  const hh = std.max(KM - std.abs(a.x - b.x), 0) / KM;
  const m = std.min(a.x, b.x) - hh * hh * KM * 0.25;
  const wa = std.select(hh * 0.5, 1 - hh * 0.5, a.x < b.x);
  const gg = a.zw.mul(wa).add(b.zw.mul(1 - wa));
  return d.vec4f(m, a.y * wa + b.y * (1 - wa), gg.x, gg.y);
};

const Ev = d.struct({ F: d.vec4f, L: d.vec4f, gF: d.vec4f, gL: d.vec4f });
/** both layers of one figure at p: F (on the wall) and L (lifted) = (distance, z, gradient); gF / gL = material coordinates
 *  of the nearest bone for glitter and the face: (along, across, bone angle, bone index or -1) */
const layers = (p: d.v2f, bi: number) => {
  'use gpu';
  let F = d.vec4f(1000, 0, 0, 0);
  let L = d.vec4f(1000, 0, 0, 0);
  let gF = d.vec4f(0, 0, 0, -1);
  let gL = d.vec4f(0, 0, 0, -1);
  let bF = d.f32(1000);
  let bL = d.f32(1000);
  for (let k = 0; k < NC; k++) {
    const i = bi * NC + k;
    const c = layout.$.U.ab[i];
    const r = layout.$.U.rz[i];
    const pa = p.sub(c.xy);
    const ba = c.zw.sub(c.xy);
    const bb = std.max(std.dot(ba, ba), 0.0001);
    const h = std.saturate(std.dot(pa, ba) / bb);
    const q = pa.sub(ba.mul(h));
    const ql = std.max(std.length(q), 0.0001);
    const dk = ql - std.mix(r.x, r.y, h);
    const g = q.div(ql);
    const zk = std.mix(r.z, r.w, h);
    const dF = dk + std.max(zk - ZS, 0) * 3;
    const dL = dk + std.max(ZS - zk, 0) * 3;
    F = sminG(F, d.vec4f(dF, zk, g.x, g.y));
    L = sminG(L, d.vec4f(dL, zk, g.x, g.y));
    if (layout.$.U.ex[i].z < 0.5) {
      if (dF < bF || dL < bL) {
        const ax = ba.div(std.sqrt(bb));
        const m = d.vec4f(h * layout.$.U.ex[i].x, q.x * ax.y - q.y * ax.x, std.atan2(ax.y, ax.x), d.f32(k));
        if (dF < bF) {
          bF = dF;
          gF = d.vec4f(m);
        }
        if (dL < bL) {
          bL = dL;
          gL = d.vec4f(m);
        }
      }
    }
  }
  return Ev({ F, L, gF, gL });
};
/** cheap version for shadows: (distance on the wall, z there, distance lifted, z there) */
const shadowLayers = (p: d.v2f, bi: number) => {
  'use gpu';
  let F = d.vec2f(1000, 0);
  let L = d.vec2f(1000, 0);
  for (let k = 0; k < NC; k++) {
    const i = bi * NC + k;
    const c = layout.$.U.ab[i];
    const r = layout.$.U.rz[i];
    const pa = p.sub(c.xy);
    const ba = c.zw.sub(c.xy);
    const h = std.saturate(std.dot(pa, ba) / std.max(std.dot(ba, ba), 0.0001));
    const dk = std.length(pa.sub(ba.mul(h))) - std.mix(r.x, r.y, h);
    const zk = std.mix(r.z, r.w, h);
    const dF = dk + std.max(zk - ZS, 0) * 3;
    const dL = dk + std.max(ZS - zk, 0) * 3;
    if (dF < F.x) {
      F = d.vec2f(dF, zk);
    }
    if (dL < L.x) {
      L = d.vec2f(dL, zk);
    }
  }
  return d.vec4f(F.x, F.y, L.x, L.y);
};

/** jelly thickness (px) and its gradient from the distance: rounded edge, flat middle */
const BAND = 16;
const HM = 16;
const thick = (dist: number, g: d.v2f) => {
  'use gpu';
  const e = 1 - std.saturate(-dist / BAND);
  const t = HM * (1 - e * e);
  const dt = std.select(0, -2 * HM * e / BAND, dist < 0);
  return d.vec3f(t, g.x * dt, g.y * dt);
};
/** moulded face (front side only): two raised eyes and a smile groove; returns (height, gradient) in px */
const faceBump = (p: d.v2f, bi: number) => {
  'use gpu';
  const f = layout.$.U.face[bi];
  const s = std.max(std.length(f.zw), 0.001);
  const up = f.zw.div(s);
  const rt = d.vec2f(-up.y, up.x);
  const rel = p.sub(f.xy);
  const lx = std.dot(rel, rt) / s;
  const ly = std.dot(rel, up) / s - 18;
  let hgt = d.f32(0);
  let gl = d.vec2f(0, 0);
  for (let side = 0; side < 2; side++) {
    const ex = lx - (d.f32(side) * 2 - 1) * 19;
    const ey = ly - 3;
    const r2 = (ex * ex + ey * ey) / 100;
    if (r2 < 1) {
      const w = 1 - r2;
      hgt = hgt + 7 * w * w;
      gl = gl.add(d.vec2f(ex, ey).mul(-4 * 7 * w / 100));
    }
  }
  const mx = lx;
  const my = ly + 4;
  const ml = std.max(std.sqrt(mx * mx + my * my), 0.001);
  const dr = ml - 17;
  const lower = 1 - std.smoothstep(-13, -7, my);
  if (std.abs(dr) < 3.4 && lower > 0) {
    const w = 1 - (dr * dr) / (3.4 * 3.4);
    hgt = hgt - 3.5 * w * w * lower;
    gl = gl.add(d.vec2f(mx, my).div(ml).mul((4 * 3.5 * w * dr) / (3.4 * 3.4) * lower));
  }
  const gs = rt.mul(gl.x).add(up.mul(gl.y)).div(s);
  return d.vec3f(hgt, gs.x, gs.y);
};
/** glitter flakes, fixed in the material: a few cells hold a flake that winks as the bone turns */
const glitter = (m: d.v4f, seed: number, time: number) => {
  'use gpu';
  const cell = 7;
  const cu = std.floor(m.x / cell);
  const cv = std.floor(m.y / cell);
  const sd = cu * 12.9898 + cv * 78.233 + m.w * 37.719 + seed;
  const r1 = std.fract(std.sin(sd) * 43758.5453);
  const r2 = std.fract(std.sin(sd + 1.7) * 24634.6345);
  const r3 = std.fract(std.sin(sd + 3.1) * 15731.743);
  const pt = d.vec2f((cu + 0.2 + 0.6 * r1) * cell, (cv + 0.2 + 0.6 * r2) * cell);
  const dd = std.length(d.vec2f(m.x, m.y).sub(pt));
  const on = std.step(0.7, r3);
  const tw = std.pow(std.saturate(std.sin(r3 * 90 + m.z * 5 + time * 1.4)), 14);
  return on * (1 - std.smoothstep(0.35, 1.5, dd)) * (0.22 + 2.4 * tw);
};

const LIGHT = d.vec3f(-0.42, -0.62, 0.66);
const jellyShade = (behind: d.v3f, N: d.v3f, t: number, jc: d.v3f, sparkle: number) => {
  'use gpu';
  const sigma = d.vec3f(1, 1, 1).sub(jc).mul(0.075).add(d.vec3f(0.004, 0.004, 0.004));
  const T = std.exp(sigma.mul(-t));
  const glowK = 1 - (T.x + T.y + T.z) / 3;
  const body = behind.mul(T).add(jc.mul(glowK * 0.36));
  const F = 0.04 + 0.96 * std.pow(1 - std.saturate(N.z), 5);
  const R = std.reflect(d.vec3f(0, 0, -1), N);
  const env = std.mix(d.vec3f(0.85, 0.85, 0.88), d.vec3f(1.2, 1.2, 1.22), std.saturate(-R.y * 0.8 + 0.45));
  const rl = std.max(std.dot(R, std.normalize(LIGHT)), 0);
  const spec = std.pow(rl, 70) * 2.2 + std.pow(rl, 10) * 0.25;
  const fl = std.mix(jc, d.vec3f(1, 1, 1), 0.65).mul(sparkle * std.saturate(t / 7));
  return std.mix(body, env, F).add(d.vec3f(1, 1, 1).mul(spec)).add(fl);
};

export const climberFrag = tgpu.fragmentFn({ in: { uv: d.vec2f }, out: d.vec4f })(({ uv }) => {
  'use gpu';
  const Uu = layout.$.U;
  const p = uv.mul(Uu.res);
  let col = tiles(p);
  let cov = d.f32(0);   // jelly already drawn here (earlier figures)
  const n = d.i32(Uu.nBody);
  for (let bi = 0; bi < MAXBODY; bi++) {
    if (bi >= n) {
      break;
    }
    const bb = Uu.bbox[bi];
    if (p.x > bb.x && p.x < bb.z && p.y > bb.y && p.y < bb.w) {
      const jc = Uu.info[bi].xyz;
      const seed = Uu.ex[bi * NC].y;
      // ---- shadows: a tight contact shadow around what's on the wall, and the lifted part's shadow, further and softer
      const s0 = shadowLayers(p.sub(d.vec2f(4, 7)), bi);
      const cont = (1 - std.smoothstep(-3, 9, s0.x)) * (1 - cov);
      const off = d.vec2f(6, 9).add(d.vec2f(0.5, 0.75).mul(s0.w));
      const s1 = shadowLayers(p.sub(off), bi);
      const soft = 5 + s1.w * 0.16;
      const lsh = (1 - std.smoothstep(-soft, soft, s1.z)) * std.smoothstep(4, 20, s1.w) * (0.62 - std.min(s1.w, 220) * 0.0016);
      const tint = std.mix(d.vec3f(1, 1, 1), jc.mul(0.5).add(d.vec3f(0.3, 0.3, 0.3)), 0.62);
      const shL = std.mix(d.vec3f(1, 1, 1), tint, lsh);
      const prev = d.vec3f(col);
      col = col.mul(shL).mul(1 - cont * 0.2);
      const e = layers(p, bi);
      const faceOn = std.smoothstep(0.35, 0.8, Uu.info[bi].w);
      // ---- on the wall
      const covF = 1 - std.smoothstep(-0.8, 0.8, e.F.x);
      if (covF > 0.001) {
        let th = thick(e.F.x, e.F.zw);
        if (faceOn > 0 && e.gF.w < 1.5) {
          th = th.add(faceBump(p, bi).mul(faceOn * std.saturate(-e.F.x / 10)));
        }
        const N = std.normalize(d.vec3f(-th.y * 1.25, -th.z * 1.25, 1));
        const refr = N.xy.mul(th.x * 1.4 + 2);
        const behind = std.mix(tiles(p.add(refr)), prev, cov).mul(std.mix(d.vec3f(1, 1, 1), shL, 0.35));
        let jelly = jellyShade(behind, N, th.x, jc, glitter(e.gF, seed, Uu.time));
        // a thin wet line where it seals against the wall
        jelly = jelly.add(d.vec3f(0.1, 0.1, 0.1).mul(std.smoothstep(-4, -1.5, e.F.x) * (1 - std.smoothstep(-1.5, 0.2, e.F.x))));
        col = std.mix(col, jelly.mul(shL), covF);
      }
      // ---- lifted off the wall (drawn over the rest, fading in as it leaves the wall)
      const covL = (1 - std.smoothstep(-0.8, 0.8, e.L.x)) * std.smoothstep(4, 16, e.L.y);
      if (covL > 0.001) {
        let th = thick(e.L.x, e.L.zw);
        if (faceOn > 0 && e.gL.w < 1.5) {
          th = th.add(faceBump(p, bi).mul(faceOn * std.saturate(-e.L.x / 10)));
        }
        const N = std.normalize(d.vec3f(-th.y * 1.25, -th.z * 1.25, 1));
        const refr = N.xy.mul(th.x * 1.4 + 3 + e.L.y * 0.25);
        // over another figure, or well above its own wall layer, the jelly below shows through; where the two layers meet
        // at the fold they are one piece, so look at the wall there (no doubled-up, darker seam)
        const under = std.max(cov, covF * std.smoothstep(30, 90, e.L.y - e.F.y));
        const behind = std.mix(tiles(p.add(refr)), col, under);
        const jelly = jellyShade(behind, N, th.x, jc.mul(1.04), glitter(e.gL, seed, Uu.time));
        col = std.mix(col, jelly, covL);
      }
      cov = std.max(cov, std.max(covF, covL));
    }
  }
  return d.vec4f(std.saturate(col), 1);
});

const COLORS: [number, number, number][] = [[0.96, 0.16, 0.42], [0.42, 0.88, 0.22], [0.22, 0.52, 1.0], [1.0, 0.55, 0.1]];

// float offsets in the uniform: res 0-1, time 2, nBody 3, then the vec4f arrays packed from 4
const OB = 4, OI = OB + MAXBODY * 4, OF = OI + MAXBODY * 4, OA = OF + MAXBODY * 4, OR = OA + NCAP * 4, OE = OR + NCAP * 4;

export class ClimberRenderer {
  private buf; private pipe;
  private f32 = new Float32Array(OE + NCAP * 4);   // the whole uniform, filled in place every frame
  constructor(private root: TgpuRoot, format: GPUTextureFormat, private res: [number, number], wall: GPUTexture, prints: Prints) {
    if (d.sizeOf(U) !== this.f32.byteLength) throw new Error('climber uniform layout mismatch');
    this.buf = root.createBuffer(U).$usage('uniform');
    const smp = root.createSampler({ magFilter: 'linear', minFilter: 'linear' });
    this.pipe = root.createRenderPipeline({ vertex: common.fullScreenTriangle, fragment: climberFrag, targets: { format } }).with(root.createBindGroup(layout, { U: this.buf, wall: wall.createView(), smp, prints: prints.color.createView(), born: prints.born.createView() }));
    this.f32[0] = res[0]; this.f32[1] = res[1];
  }
  draw(sim: ClimberSim, t: number, view: GPUTextureView) {
    const f = this.f32, bs = sim.bodies, nb = Math.min(bs.length, MAXBODY), first = bs.length - nb;
    for (let bi = 0; bi < nb; bi++) {
      const dr = sim.draw(bs[first + bi]), caps = dr.caps;
      let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
      for (let k = 0; k < NC; k++) {
        const o = k * 8, ia = OA + (bi * NC + k) * 4, ir = OR + (bi * NC + k) * 4, ie = OE + (bi * NC + k) * 4;
        f[ia] = caps[o]; f[ia + 1] = caps[o + 1]; f[ia + 2] = caps[o + 2]; f[ia + 3] = caps[o + 3];
        f[ir] = caps[o + 4]; f[ir + 1] = caps[o + 5]; f[ir + 2] = caps[o + 6]; f[ir + 3] = caps[o + 7];
        f[ie] = dr.ex[k * 4]; f[ie + 1] = dr.ex[k * 4 + 1]; f[ie + 2] = dr.ex[k * 4 + 2]; f[ie + 3] = 0;
        if (caps[o] < -5000) continue;
        for (let e = 0; e < 2; e++) {
          const x = caps[o + e * 2], y = caps[o + e * 2 + 1], r = caps[o + 4 + e], z = caps[o + 6 + e];
          // the figure, and where its shadow lands (pushed down-right by the lift)
          const sx = x + 6 + 0.5 * z, sy = y + 9 + 0.75 * z, sr = r + 8 + 0.16 * z;
          x0 = Math.min(x0, x - r - 4, sx - sr); y0 = Math.min(y0, y - r - 4, sy - sr);
          x1 = Math.max(x1, x + r + 4, sx + sr); y1 = Math.max(y1, y + r + 4, sy + sr);
        }
      }
      const c = COLORS[dr.color % COLORS.length], ib = OB + bi * 4;
      f[ib] = x0; f[ib + 1] = y0; f[ib + 2] = x1; f[ib + 3] = y1;
      f[OI + bi * 4] = c[0]; f[OI + bi * 4 + 1] = c[1]; f[OI + bi * 4 + 2] = c[2]; f[OI + bi * 4 + 3] = dr.facing;
      for (let q = 0; q < 4; q++) f[OF + bi * 4 + q] = dr.face[q];
    }
    f[2] = t; f[3] = nb;
    // unused figures: zeros, ex [0, 0, 1, 0]
    f.fill(0, OB + nb * 4, OB + MAXBODY * 4); f.fill(0, OI + nb * 4, OI + MAXBODY * 4); f.fill(0, OF + nb * 4, OF + MAXBODY * 4);
    f.fill(0, OA + nb * NC * 4, OR); f.fill(0, OR + nb * NC * 4, OE);
    for (let i = nb * NC; i < NCAP; i++) { const ie = OE + i * 4; f[ie] = f[ie + 1] = f[ie + 3] = 0; f[ie + 2] = 1; }
    this.root.device.queue.writeBuffer(this.root.unwrap(this.buf), 0, f);
    this.pipe.withColorAttachment({ view, loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 1] }).draw(3);
  }
}
