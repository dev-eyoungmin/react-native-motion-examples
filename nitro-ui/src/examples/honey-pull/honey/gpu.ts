// Honey Pull renderer — TypeGPU. One full-screen fragment: the inbox (cards from a text atlas) and, inside the honey's
// bounding box, an orthographic SDF ray march of the honey: lip + beads + thread (round cones) + hanging drop + splats.
// Honey shading: Fresnel reflection of a soft studio light, refraction of the inbox behind it with Beer–Lambert
// absorption by the thickness the refracted ray travels (thin = pale gold, thick = deep amber), forward scattering glow,
// and a coloured shadow + caustic on the cards.
import { common, d, std, tgpu, type TgpuRoot } from 'typegpu';
import type { HoneyFrame } from './sim';

export const NNODE = 16, NSPLAT = 8, NBEAD = 3;
export const ATLAS_W = 1008, ATLAS_ROW = 180, ATLAS_ROWS = 12, ATLAS_H = ATLAS_ROW * ATLAS_ROWS + 150;

const Params = d.struct({
  res: d.vec2f,
  time: d.f32,
  glow: d.f32,
  headerB: d.f32,
  listTop: d.f32,
  off: d.f32,
  shift: d.f32,
  base: d.f32,
  count: d.f32,
  pitch: d.f32,
  cardH: d.f32,
  nNodes: d.f32,
  pad0: d.f32,
  bbox: d.vec4f,
  hang: d.vec4f,
  nodes: d.arrayOf(d.vec4f, NNODE),
  splats: d.arrayOf(d.vec4f, NSPLAT),
  beads: d.arrayOf(d.vec4f, NBEAD),
});

const layout = tgpu.bindGroupLayout({
  P: { uniform: Params },
  atlas: { texture: d.texture2d(d.f32) },
  smp: { sampler: 'filtering' },
});

const smin = (a: number, b: number, k: number) => {
  'use gpu';
  const h = std.max(k - std.abs(a - b), 0) / k;
  return std.min(a, b) - h * h * k * 0.25;
};

const sdEllipsoid = (p: d.v3f, r: d.v3f) => {
  'use gpu';
  const k0 = std.length(p.div(r));
  const k1 = std.length(p.div(r.mul(r)));
  return (k0 * (k0 - 1)) / std.max(k1, 0.0001);
};

const sdRoundRect = (p: d.v2f, c: d.v2f, hs: d.v2f, r: number) => {
  'use gpu';
  const q = std.abs(p.sub(c)).sub(hs).add(d.vec2f(r, r));
  return std.length(std.max(q, d.vec2f(0, 0))) + std.min(std.max(q.x, q.y), 0) - r;
};

/** signed distance to all the honey, in px (z points at the viewer, the screen is z = 0) */
const honeyDist = (p: d.v3f) => {
  'use gpu';
  const P = layout.$.P;
  // the lip: honey along the header's bottom edge, slowly breathing
  const wav = 1.3 * std.sin(p.x * 0.013 + P.time * 0.4) + 0.8 * std.sin(p.x * 0.031 + 1.7);
  let dist = std.length(d.vec2f(p.y - (P.headerB + 2), p.z)) - (12 + wav * 1.8);
  for (let i = 0; i < 3; i++) {
    const b = P.beads[i];
    dist = smin(dist, sdEllipsoid(p.sub(d.vec3f(b.x, b.y, 0)), d.vec3f(b.z, b.z * 1.18, b.z)), 16);
  }
  // the thread: round cones between nodes (radius 0 marks a gap)
  let th = d.f32(100000);
  const n = d.i32(P.nNodes);
  for (let i = 0; i < 15; i++) {
    if (i + 1 >= n) {
      break;
    }
    const a = P.nodes[i];
    const b = P.nodes[i + 1];
    if (a.z > 0.01 && b.z > 0.01) {
      const pa = p.xy.sub(a.xy);
      const ba = b.xy.sub(a.xy);
      const h = std.saturate(std.dot(pa, ba) / std.max(std.dot(ba, ba), 0.0001));
      const q = pa.sub(ba.mul(h));
      th = std.min(th, std.length(d.vec3f(q.x, q.y, p.z)) - std.mix(a.z, b.z, h));   // neighbours share end radii: a plain min joins them without beads
    }
  }
  dist = smin(dist, th, 22);
  // the drop hanging from the lip (or falling)
  const hg = P.hang;
  if (hg.z > 0.5) {
    const sx = hg.z / std.sqrt(hg.w);
    dist = smin(dist, sdEllipsoid(p.sub(d.vec3f(hg.x, hg.y, 0)), d.vec3f(sx, hg.z * hg.w, sx)), 18);
  }
  // honey that landed on cards: flattened blobs that sag a little (the screen is vertical)
  for (let i = 0; i < 8; i++) {
    const s = P.splats[i];
    if (s.z > 0.5) {
      dist = smin(dist, sdEllipsoid(p.sub(d.vec3f(s.x, s.y + s.w * 0.45, -s.z * 0.05)), d.vec3f(s.z, s.z * 0.88 + s.w * 0.7, s.z * 0.19)), 6);
    }
  }
  return dist;
};

const honeyNormal = (p: d.v3f) => {
  'use gpu';
  const e = 0.4;
  const k1 = d.vec3f(1, -1, -1);
  const k2 = d.vec3f(-1, -1, 1);
  const k3 = d.vec3f(-1, 1, -1);
  const k4 = d.vec3f(1, 1, 1);
  return std.normalize(
    k1.mul(honeyDist(p.add(k1.mul(e)))).add(k2.mul(honeyDist(p.add(k2.mul(e))))).add(k3.mul(honeyDist(p.add(k3.mul(e))))).add(k4.mul(honeyDist(p.add(k4.mul(e))))),
  );
};

const atlasAt = (x: number, y: number) => {
  'use gpu';
  const uv = d.vec2f(x / ATLAS_W, y / ATLAS_H);
  return std.textureSampleLevel(layout.$.atlas, layout.$.smp, uv, 0).xy;
};

/** the inbox behind the honey (no honey shadow): page, cards, header */
const inbox = (p: d.v2f) => {
  'use gpu';
  const P = layout.$.P;
  let col = d.vec3f(0.984, 0.962, 0.918);
  const y0 = P.listTop + P.off + P.shift;
  const slot = std.floor((p.y - y0) / P.pitch);
  // this slot's card and the one above (its shadow spills into the gap)
  for (let k = 0; k < 2; k++) {
    const s = slot - d.f32(k);
    if (s >= 0 && s < P.count) {
      const top = y0 + s * P.pitch;
      const c = d.vec2f(540, top + P.cardH * 0.5);
      const hs = d.vec2f(504, P.cardH * 0.5);
      const sdS = sdRoundRect(p.sub(d.vec2f(0, 9)), c, hs, 30);
      col = col.mul(d.vec3f(1, 1, 1).sub(d.vec3f(0.9, 1, 1.1).mul(0.1 * std.exp(-std.max(sdS, 0) / 14))));
      const sd = sdRoundRect(p, c, hs, 30);
      if (sd < 0) {
        const edge = std.saturate(-sd);
        let card = d.vec3f(1, 0.997, 0.99);
        const rowF = P.base + s;
        const row = rowF - std.floor(rowF / ATLAS_ROWS) * ATLAS_ROWS;
        // avatar: a pastel circle per row, the initial in white
        const hue = row * 0.71;
        const av = d.vec3f(0.62 + 0.3 * std.sin(hue), 0.6 + 0.3 * std.sin(hue + 2.1), 0.62 + 0.3 * std.sin(hue + 4.2));
        const ad = std.length(p.sub(d.vec2f(36 + 86, top + P.cardH * 0.5))) - 46;
        card = std.mix(card, av, std.saturate(0.5 - ad));
        const tx = atlasAt(p.x - 36, row * ATLAS_ROW + (p.y - top));
        const ink = std.select(d.vec3f(0.13, 0.12, 0.11), d.vec3f(1, 1, 1), ad < 0);
        card = std.mix(card, ink, tx.x);
        card = std.mix(card, d.vec3f(0.52, 0.5, 0.47), tx.y);
        // unread dot (the newest rows)
        const dd = std.length(p.sub(d.vec2f(1006, top + 120))) - 9;
        if (row < 3.5) {
          card = std.mix(card, d.vec3f(1, 0.66, 0.14), std.saturate(0.5 - dd));
        }
        col = std.mix(col, card, edge);
      }
    }
  }
  // header with the title
  if (p.y < P.headerB) {
    let hc = d.vec3f(1, 0.993, 0.972);
    const ty = P.headerB - 168;
    if (p.y > ty && p.x > 36 && p.x < 36 + ATLAS_W) {
      const tx = atlasAt(p.x - 36, ATLAS_ROW * ATLAS_ROWS + (p.y - ty));
      hc = std.mix(hc, d.vec3f(0.12, 0.1, 0.08), tx.x);
      hc = std.mix(hc, d.vec3f(0.55, 0.5, 0.42), tx.y);
    }
    col = d.vec3f(hc);
  }
  return col;
};

const LIGHT = d.vec3f(-0.42, -0.62, 0.66);   // toward the light: up-left, in front of the screen
const HONEY = d.vec3f(1.0, 0.66, 0.16);

export const honeyFrag = tgpu.fragmentFn({ in: { uv: d.vec2f }, out: d.vec4f })(({ uv }) => {
  'use gpu';
  const P = layout.$.P;
  const p = uv.mul(P.res);
  let col = inbox(p);
  const bb = P.bbox;
  if (p.x >= bb.x && p.x <= bb.z && p.y >= bb.y && p.y <= bb.w) {
    // coloured shadow + caustic of the honey on whatever is behind it
    const sv = d.vec2f(12, 20);
    const sd = honeyDist(d.vec3f(p.x - sv.x, p.y - sv.y, 0));
    const sh = 1 - std.smoothstep(-3, 9, sd);
    col = col.mul(std.mix(d.vec3f(1, 1, 1), d.vec3f(0.8, 0.58, 0.34), sh * 0.6));
    const sc = honeyDist(d.vec3f(p.x - sv.x * 1.5, p.y - sv.y * 1.5, 0));
    col = col.add(HONEY.mul(std.saturate(-sc / 16) * 0.35));
    // ray march (orthographic, toward the screen)
    const ro = d.vec3f(p.x, p.y, 60);
    const rd = d.vec3f(0, 0, -1);
    let t = d.f32(0);
    let hit = false;
    for (let i = 0; i < 40; i++) {
      const dd = honeyDist(ro.add(rd.mul(t)));
      if (dd < 0.25) {
        hit = true;
        break;
      }
      t += dd;
      if (t > 120) {
        break;
      }
    }
    if (hit) {
      const hp = ro.add(rd.mul(t));
      const N = honeyNormal(hp);
      const cosi = std.saturate(N.z);
      const r0 = 0.0386;   // ((1.49 - 1) / (1.49 + 1))^2
      const F = r0 + (1 - r0) * std.pow(1 - cosi, 5);
      // through the honey: how far the refracted ray travels inside it
      const refr = std.refract(rd, N, 1 / 1.49);
      let q = hp.add(refr.mul(0.6));
      let thick = d.f32(0.6);
      for (let i = 0; i < 32; i++) {
        const dd = honeyDist(q);
        if (dd > 0) {
          // stepped past the back surface: pull back by how far outside we are (no banding)
          thick = std.max(thick - dd, 0);
          break;
        }
        const st = std.max(-dd, 0.6);
        q = q.add(refr.mul(st));
        thick += st;
      }
      const behind = inbox(q.xy.add(refr.xy.mul(70)));
      const T = std.exp(d.vec3f(0.0042, 0.015, 0.062).mul(-thick));
      const L = std.normalize(LIGHT);
      const fwd = std.max(0, std.dot(refr, L.mul(-1))) * 0.4 + 0.6;
      const glowK = 1 - (T.x + T.y + T.z) / 3;
      const refrCol = behind.mul(T).add(HONEY.mul(glowK * 0.16 * fwd)).add(HONEY.mul(P.glow * 0.1 * glowK));
      // reflection: a soft studio light from above, warm floor
      const R = std.reflect(rd, N);
      const env = std.mix(d.vec3f(0.9, 0.8, 0.62), d.vec3f(1.15, 1.13, 1.1), std.saturate(-R.y * 0.8 + 0.45));
      const spec = std.pow(std.max(std.dot(R, L), 0), 70) * 1.6 + std.pow(std.max(std.dot(R, L), 0), 10) * 0.22;
      col = std.mix(refrCol, env, F).add(d.vec3f(1, 0.98, 0.94).mul(spec));
    }
  }
  return d.vec4f(std.saturate(col), 1);
});

// float offsets in the uniform: 14 scalars (res, then 12 f32), then vec4f fields start on a 16-float boundary
const OBB = 16, OHANG = 20, ONODES = 24, OSPL = ONODES + NNODE * 4, OBEAD = OSPL + NSPLAT * 4;

export class HoneyRenderer {
  private buf; private pipeline; private group; private res: [number, number];
  private f32 = new Float32Array(OBEAD + NBEAD * 4);   // the whole uniform, filled in place every frame
  constructor(private root: TgpuRoot, format: GPUTextureFormat, atlasData: Uint8Array, res: [number, number], private headerB: number) {
    if (d.sizeOf(Params) !== this.f32.byteLength) throw new Error('honey uniform layout mismatch');
    this.res = res;
    const atlas = root.createTexture({ size: [ATLAS_W, ATLAS_H], format: 'rg8unorm' }).$usage('sampled');
    root.device.queue.writeTexture({ texture: root.unwrap(atlas) }, atlasData as Uint8Array<ArrayBuffer>, { bytesPerRow: ATLAS_W * 2 }, [ATLAS_W, ATLAS_H]);
    this.buf = root.createBuffer(Params).$usage('uniform');
    const smp = root.createSampler({ magFilter: 'linear', minFilter: 'linear' });
    this.group = root.createBindGroup(layout, { P: this.buf, atlas: atlas.createView(), smp });
    this.pipeline = root.createRenderPipeline({ vertex: common.fullScreenTriangle, fragment: honeyFrag, targets: { format } }).with(this.group);
  }
  draw(f: HoneyFrame, t: number, view: GPUTextureView) {
    const u = this.f32, nn = Math.min(NNODE, f.nodes.length), ns = Math.min(NSPLAT, f.splats.length), nb = Math.min(NBEAD, f.beads.length);
    u[0] = this.res[0]; u[1] = this.res[1]; u[2] = t; u[3] = f.glow; u[4] = this.headerB; u[5] = f.listTop; u[6] = f.off; u[7] = f.shift;
    u[8] = f.base; u[9] = f.count; u[10] = f.pitch; u[11] = f.cardH; u[12] = nn; u[13] = 0;
    for (let i = 0; i < 4; i++) { u[OBB + i] = f.bbox[i]; u[OHANG + i] = f.hang[i]; }
    for (let i = 0; i < NNODE; i++) { const n = f.nodes[i], o = ONODES + i * 4; if (i < nn) { u[o] = n[0]; u[o + 1] = n[1]; u[o + 2] = n[2]; } else u[o] = u[o + 1] = u[o + 2] = 0; u[o + 3] = 0; }
    for (let i = 0; i < NSPLAT; i++) { const sp = f.splats[i], o = OSPL + i * 4; if (i < ns) { u[o] = sp[0]; u[o + 1] = sp[1]; u[o + 2] = sp[2]; u[o + 3] = sp[3]; } else u[o] = u[o + 1] = u[o + 2] = u[o + 3] = 0; }
    for (let i = 0; i < NBEAD; i++) { const b = f.beads[i], o = OBEAD + i * 4; if (i < nb) { u[o] = b[0]; u[o + 1] = b[1]; u[o + 2] = b[2]; } else u[o] = u[o + 1] = u[o + 2] = 0; u[o + 3] = 0; }
    this.root.device.queue.writeBuffer(this.root.unwrap(this.buf), 0, u);
    this.pipeline.withColorAttachment({ view, loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 1] }).draw(3);
  }
}
