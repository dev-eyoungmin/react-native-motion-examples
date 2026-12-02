// The living room, built once at launch (the same recipe as the approved mock-up, idea-mock/scripts/r40c.py).
// Units: the tree is 98 tall (about 2 cm a unit); y is up from the floor, z toward the camera. Screen: points, laid out
// for a 402 x 874 pt screen and scaled to fit others.
//  - a tall fir: whorls of branches with smaller ones between them, sprays of needles all round each twig (about
//    200,000 needles and pieces of wood), 600 bulbs on one string wound round it, 72 glass baubles, a star
//  - a pine garland with 27 bulbs across the head of the window
//  - four parcels in printed paper in front of the tree
// Everything the GPU needs once is packed here; what changes each frame is in show.ts.

export const DW = 402, DH = 874;                     // the design screen (pt)
export const TH = 98, TR = 31, ZW = 48, CEIL = 124;
export const WIN = [18, 44, 40, 112] as const;       // the window's glass on the back wall: x0, x1, y0, y1
export const BAR_X = 31, BAR_Y0 = 64, BAR_Y1 = 88, BAR = 0.45;
const ml = Math.hypot(-0.1, -0.45, 0.89);
export const MOON = [-0.1 / ml, -0.45 / ml, 0.89 / ml] as const;   // the way the moonlight travels
export const EL = (5 * Math.PI) / 180, cE = Math.cos(EL), sE = Math.sin(EL);
export const CAM = [0, 62, 330] as const;
export const F = 1612, XC = 190, YC = 540.7;
export const STAR = [0, TH + 7, 0] as const;
export const CORD = { x: 27, z: 10, bead: 62, top: 120.5 };
export const GIFTS: [number, number, number, number, number, number, number[], number[]][] = [  // x, z, w, d, h, turn, paper, ribbon
  [-17, 27, 12, 10, 8.5, 18, [0.3, 0.014, 0.018], [0.62, 0.42, 0.12]],
  [-3.5, 36, 9, 8, 5.5, -12, [0.52, 0.48, 0.4], [0.3, 0.014, 0.02]],
  [11, 29, 10.5, 10.5, 11.5, 28, [0.03, 0.09, 0.05], [0.62, 0.42, 0.12]],
  [25.5, 20, 8, 8, 6.5, -24, [0.5, 0.34, 0.1], [0.52, 0.48, 0.4]],
];
export const NC = 52;                                // light groups: 48 runs of the string, 3 swags, the star
export const GW = 201, GH = 437;                     // the room's light grid, every 2 pt
export const BW = 134, BH = 291;                     // the moonbeam, every 3 pt
export const KS = 8;                                  // bulbs that light each needle, at most

type V3 = [number, number, number];
const add = (p: V3, q: V3): V3 => [p[0] + q[0], p[1] + q[1], p[2] + q[2]];
const mul = (p: V3, k: number): V3 => [p[0] * k, p[1] * k, p[2] * k];
const len = (p: V3) => Math.hypot(p[0], p[1], p[2]);
const nrm = (p: V3): V3 => { const l = len(p) || 1; return [p[0] / l, p[1] / l, p[2] / l]; };
const cross = (p: V3, q: V3): V3 => [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]];
const dot = (p: V3, q: V3) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2];
const sm = (u: number) => { const v = Math.min(1, Math.max(0, u)); return v * v * (3 - 2 * v); };

export const rad = (h: number) => TR * Math.pow(Math.max(0, 1 - h), 1.05) + 0.6;

/** world -> screen (design pt) and the depth along the view */
export function proj(x: number, y: number, z: number): [number, number, number] {
  const dx = x - CAM[0], dy = y - CAM[1], dz = z - CAM[2];
  const depth = -dy * sE - dz * cE;
  return [XC + (F * dx) / depth, YC - (F * (dy * cE - dz * sE)) / depth, depth];
}
export const toCam = (w: V3): V3 => [w[0], w[1] * cE - w[2] * sE, w[1] * sE + w[2] * cE];

const insideTree = (x: number, y: number, z: number) => {
  const h = y / TH;
  return h > 0 && h < 1 && Math.hypot(x, z) < rad(h) * 0.85 ? 1 : 0;
};
function inGifts(x: number, y: number, z: number) {
  for (const [gx, gz, w, d, h, turn] of GIFTS) {
    const c = Math.cos((turn * Math.PI) / 180), s = Math.sin((turn * Math.PI) / 180);
    const dx = x - gx, dz = z - gz, lx = dx * c + dz * s, lz = -dx * s + dz * c;
    if (Math.abs(lx) < w / 2 && Math.abs(lz) < d / 2 && y > 0 && y < h) return 1;
  }
  return 0;
}
/** how much light gets from p to q through the tree (and the parcels) */
function through(p: V3, q: V3, n: number, kappa: number, gifts = false) {
  const L = Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]); let tau = 0;
  for (let i = 0; i < n; i++) {
    const s = (i + 0.5) / n, x = p[0] + (q[0] - p[0]) * s, y = p[1] + (q[1] - p[1]) * s, z = p[2] + (q[2] - p[2]) * s;
    tau += insideTree(x, y, z) * (L / n) * kappa;
    if (gifts) tau += inGifts(x, y, z) * (L / n) * 3;
  }
  return Math.exp(-tau);
}
const rectM = (x: number, y: number, x0: number, x1: number, y0: number, y1: number, fw: number) =>
  sm((x - x0) / fw + 0.5) * sm((x1 - x) / fw + 0.5) * sm((y - y0) / fw + 0.5) * sm((y1 - y) / fw + 0.5);
export function glassAt(x: number, y: number, fw: number) {
  let m = rectM(x, y, WIN[0], WIN[1], WIN[2], WIN[3], fw);
  m *= sm((Math.abs(x - BAR_X) - BAR) / fw + 0.5) * sm((Math.abs(y - BAR_Y0) - BAR) / fw + 0.5) * sm((Math.abs(y - BAR_Y1) - BAR) / fw + 0.5);
  return m;
}
function moonAt(p: V3, n: number, gifts: boolean) {
  const t = (p[2] + ZW) / MOON[2];
  const q: V3 = [p[0] - t * MOON[0], p[1] - t * MOON[1], p[2] - t * MOON[2]];
  return t > 0 ? glassAt(q[0], q[1], 0.6) * through(p, q, n, 0.12, gifts) : 0;
}

function mulberry32(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0; let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export type Face = {
  corners: V3[]; n: V3; sl: number; tl: number; kind: number; top: boolean; bands: [number, number][];
  paper: number[]; ribbon: number[]; G9: Float32Array; M9: Float32Array;
};
export type Bow = { gift: number; c: [number, number]; scale: number; ang: number; ribbon: number[]; G: Float32Array };

export type Scene = {
  N: number; segA: Float32Array; segB: Float32Array; segC: Float32Array; kIdx: Uint32Array; kW: Float32Array;
  NS: number; NBUL: number; src: Float32Array; srcAng: Float32Array; bw: Float32Array; bh: Float32Array;
  cen: Float32Array; clusterOf: Uint8Array; grank: Float32Array; runs: number[][]; front: Float32Array;
  NBA: number; baub: Float32Array; binfo: Float32Array; bout: Float32Array; bwin: Float32Array; bmoon: Float32Array;
  blIdx: Uint32Array; blDir: Float32Array; faces: Face[]; bows: Bow[]; gBead: Float32Array; gEnv: Float32Array[];
};

export function buildScene(seed = 11): Scene {
  const rnd = mulberry32(seed);
  const U = (a: number, b: number) => a + (b - a) * rnd();
  const gauss = () => Math.sqrt(-2 * Math.log(rnd() + 1e-12)) * Math.cos(2 * Math.PI * rnd());
  const A: number[] = [], B: number[] = [], C: number[] = [];   // per piece: one end + thickness, other end + ao, colour
  const NEED: V3[] = [[0.058, 0.1, 0.086], [0.027, 0.066, 0.04], [0.042, 0.092, 0.046]];
  const seg = (p: V3, q: V3, col: V3, ao: number, thick: number) => {
    A.push(p[0], p[1], p[2], thick); B.push(q[0], q[1], Math.max(q[2], -ZW + 0.3), ao); C.push(col[0], col[1], col[2], 0);
  };
  const needleCol = (gar: boolean): V3 => {
    const r = rnd(), base = gar ? [0.032, 0.078, 0.042] : NEED[r < 0.22 ? 0 : r < 0.62 ? 1 : 2];
    const j = 0.1 * gauss(), a = U(0.7, 1.3);
    return [base[0] * (1 + j) * a, base[1] * (1 + 0.6 * j) * a, base[2] * (1 + 0.8 * j) * a];
  };
  // a twig with needles round it: most spread sideways and a little up, few hang below (a fir's spray)
  const sprig = (base: V3, sd: V3, sl: number, ou: number, dens = 0.075, gar = false, nl0 = 0.85, nl1 = 1.4) => {
    let across = cross(sd, [0, 1, 0]);
    across = len(across) > 1e-6 ? nrm(across) : [1, 0, 0];
    const up = cross(across, sd);
    seg(base, add(base, mul(sd, sl)), [0.08, 0.062, 0.034], 0.15 + 0.45 * ou * 0.9, 0.11);
    const phi0 = U(0, 2 * Math.PI);
    const ao = gar ? 0.75 : 0.25 + 0.75 * Math.pow(ou, 1.6);
    for (let u = 0.05; u < 1.0; u += dens) {
      const qx = base[0] + sd[0] * sl * u, qy = base[1] + sd[1] * sl * u, qz = base[2] + sd[2] * sl * u;
      for (let kk = 0; kk < 4; kk++) {
        const phi = phi0 + u * 7 + (kk * Math.PI) / 2 + U(-0.35, 0.35);
        const c = Math.cos(phi); let s = Math.sin(phi); s = s > 0 ? s * 0.55 + 0.22 : s * 0.35;
        let nx = sd[0] * 0.45 + across[0] * c * 0.85 + up[0] * s * 0.85;
        let ny = sd[1] * 0.45 + across[1] * c * 0.85 + up[1] * s * 0.85;
        let nz = sd[2] * 0.45 + across[2] * c * 0.85 + up[2] * s * 0.85;
        const l = Math.hypot(nx, ny, nz), nl = U(nl0, nl1) * (1 - 0.3 * u);
        nx = (nx / l) * nl; ny = (ny / l) * nl; nz = (nz / l) * nl;
        seg([qx, qy, qz], [qx + nx, qy + ny, qz + nz], needleCol(gar), ao, 0.075);
      }
    }
  };
  const branch = (h: number, a: number, scale: number) => {
    const Lb = (rad(h) * U(0.86, 1.05) + 1.0) * scale, lift = 0.12 + 0.55 * h, droop = 0.32 - 0.12 * h;
    const ca = Math.cos(a), sa = Math.sin(a);
    const Bp = (t: number): V3 => { const r = Lb * t; return [r * ca, h * TH + Lb * (lift * t - droop * t * t), r * sa]; };
    for (let k = 0; k < 6; k++) seg(Bp(k / 6), Bp((k + 1) / 6), [0.05, 0.033, 0.022], 0.15 + 0.45 * ((k + 1) / 6), 0.3 * scale * (1 - 0.1 * k));
    const ns = Math.max(4, Math.floor(Lb / 0.8));
    for (let j = 0; j <= ns; j++) {
      const last = j === ns, t = last ? 1 : 0.1 + (0.9 * (j + U(0, 0.6))) / ns;
      const base = Bp(t), t0 = Bp(Math.max(0, t - 0.02)), t1 = Bp(Math.min(1, t + 0.02));
      const tang = nrm([t1[0] - t0[0], t1[1] - t0[1], t1[2] - t0[2]]);
      let sd = tang;
      if (!last) {   // sprays leave to either side, and above and below the branch too
        const ang = ((j % 2 === 0 ? 1 : -1) * U(35, 65) * Math.PI) / 180, c = Math.cos(ang), s = Math.sin(ang);
        const lean = Math.tan((U(-30, 40) * Math.PI) / 180) - 0.12;
        sd = nrm([tang[0] * c - tang[2] * s, tang[1] + lean, tang[0] * s + tang[2] * c]);
      }
      let sl = (2.2 + 3.9 * Math.sin(Math.PI * Math.min(1, t * 1.05))) * (0.7 + 0.5 * (1 - h)) * U(0.85, 1.15) * (0.6 + 0.4 * scale);
      if (last) sl *= 0.85;
      sprig(base, sd, sl, Math.min(1, Math.hypot(base[0], base[2]) / Math.max(rad(h), 1e-3)));
    }
  };
  for (let h0 = 0.02; h0 < 0.95; h0 += 0.05) {
    const h = h0 + U(-0.008, 0.008), a0 = U(0, 2 * Math.PI), nb = h < 0.6 ? 7 : h < 0.8 ? 6 : 5;
    for (let i = 0; i < nb; i++) branch(h, a0 + (2 * Math.PI * i) / nb + U(-0.3, 0.3), 1);
    for (let j = 0; j < (h < 0.7 ? 4 : 3); j++) branch(h + U(0.008, 0.045), U(0, 2 * Math.PI), U(0.55, 0.8));
  }
  for (let k = 0; k < 7; k++) sprig([0, TH * (0.88 + 0.017 * k), 0], nrm([U(-0.1, 0.1), 1, U(-0.1, 0.1)]), 2.8, 0.9, 0.06);
  for (let k = 0; k < 10; k++) seg([0, (TH * 0.92 * k) / 10, 0], [0, (TH * 0.92 * (k + 1)) / 10, 0], [0.05, 0.033, 0.022], 0.15, 1.2 - 0.1 * k);
  // the garland: three swags of pine across the window's head, nine bulbs each
  const gbul: V3[] = [];
  for (let k = 0; k < 3; k++) {
    const x0 = WIN[0] - 0.6 + ((WIN[1] - WIN[0] + 1.2) * k) / 3, x1 = WIN[0] - 0.6 + ((WIN[1] - WIN[0] + 1.2) * (k + 1)) / 3;
    const gy = WIN[3] + 1.8, gz = -ZW + 1.3;
    const Cs = (s: number): V3 => [x0 + (x1 - x0) * s, gy - 4.4 * 4 * s * (1 - s), gz + 0.9 * Math.sin(Math.PI * s)];
    for (let s = 0; s <= 1.0001; s += 0.03) {
      const b = Cs(s); const base: V3 = [b[0] + 0.22 * gauss(), b[1] + 0.22 * gauss(), Math.max(b[2] + 0.22 * gauss(), -ZW + 0.6)];
      sprig(base, nrm([gauss(), gauss() - 0.3, gauss() + 0.9]), U(1.3, 2.1), 0.85, 0.11, true, 0.7, 1.1);
    }
    for (let i = 0; i < 9; i++) { const c = Cs((i + 0.5) / 9); gbul.push([c[0], c[1] - 0.6, c[2] + 0.9]); }
  }
  const N = A.length / 4;
  // one string of lights wound round the tree from the bottom up, equally spaced along the wire
  const turns = 10.5, M = 8000, ux: number[] = [], arc: number[] = [0];
  let px = 0, py = 0, pz = 0;
  for (let i = 0; i < M; i++) {
    const u = i / (M - 1), hh = 0.03 + 0.91 * u, th = 2 * Math.PI * turns * u + 0.7, rr = rad(hh) * 0.95;
    const x = rr * Math.cos(th), y = hh * TH, z = rr * Math.sin(th);
    if (i > 0) arc.push(arc[i - 1] + Math.hypot(x - px, y - py, z - pz));
    ux.push(u); px = x; py = y; pz = z;
  }
  const NBUL = 600, NS = NBUL + gbul.length;
  const src = new Float32Array(NS * 4), srcAng = new Float32Array(NS), bw = new Float32Array(NBUL), bh = new Float32Array(NBUL);
  let ai = 0;
  for (let b = 0; b < NBUL; b++) {
    const target = arc[M - 1] * (0.003 + (0.994 * b) / (NBUL - 1));
    while (ai < M - 2 && arc[ai + 1] < target) ai++;
    const f = (target - arc[ai]) / Math.max(arc[ai + 1] - arc[ai], 1e-9), ub = ux[ai] + (ux[ai + 1] - ux[ai]) * f;
    const h = Math.min(0.95, Math.max(0.02, 0.03 + 0.91 * ub + 0.006 * gauss()));
    const a = 2 * Math.PI * turns * ub + 0.7 + 0.05 * gauss();
    const r = rad(h) * (rnd() < 0.25 ? U(0.62, 0.82) : U(0.86, 0.99));
    src.set([r * Math.cos(a), h * TH - 0.06 * r, r * Math.sin(a), h], b * 4);
    bw[b] = U(0.72, 1); bh[b] = h;
  }
  gbul.forEach((g, i) => src.set([g[0], g[1], g[2], -1], (NBUL + i) * 4));
  for (let i = 0; i < NS; i++) srcAng[i] = U(0, Math.PI);
  // baubles in the outer layer, more low down; red gloss, red velvet, gold glitter, champagne gloss
  const bp: [V3, number][] = [];
  for (let k = 0; k < 6000 && bp.length < 72; k++) {
    const h = 0.06 + 0.8 * (1 - Math.sqrt(rnd())), a = U(0, 2 * Math.PI), r = rad(h) * U(0.8, 0.93);
    const p: V3 = [r * Math.cos(a), h * TH - 0.1 * r, r * Math.sin(a)];
    if (bp.every(([q]) => len([p[0] - q[0], p[1] - q[1], p[2] - q[2]]) > 6.5)) bp.push([p, U(1.4, 2.2) * (1 - 0.25 * h)]);
  }
  const NBA = bp.length;
  const baub = new Float32Array(NBA * 4), binfo = new Float32Array(NBA * 4), bout = new Float32Array(NBA * 4), bwin = new Float32Array(NBA * 4), bmoon = new Float32Array(NBA);
  bp.forEach(([p, r], i) => {
    const q = rnd(), kind = q < 0.35 ? 0 : q < 0.5 ? 1 : q < 0.75 ? 2 : 3;
    baub.set([p[0], p[1], p[2], r], i * 4);
    const o = nrm([p[0], 0, p[2]]); bout.set([o[0], o[1], o[2], 0], i * 4);
    const w = nrm(toCam([31 - p[0], 76 - p[1], -ZW - p[2]])); bwin.set([w[0], w[1], w[2], 0], i * 4);
    bmoon[i] = moonAt(p, 12, false);
    binfo.set([kind, bmoon[i], 0, 0], i * 4);
  });
  // what lights each bauble: its eight nearest bulbs (directions in camera space)
  const blIdx = new Uint32Array(NBA * 8), blDir = new Float32Array(NBA * 8 * 4);
  bp.forEach(([p], i) => {
    const near: [number, number][] = [];
    for (let j = 0; j < NS; j++) near.push([(src[j * 4] - p[0]) ** 2 + (src[j * 4 + 1] - p[1]) ** 2 + (src[j * 4 + 2] - p[2]) ** 2, j]);
    near.sort((a, b) => a[0] - b[0]);
    for (let k = 0; k < 8; k++) {
      const [d2, j] = near[k]; blIdx[i * 8 + k] = j;
      const dc = nrm(toCam([src[j * 4] - p[0], src[j * 4 + 1] - p[1], src[j * 4 + 2] - p[2]]));
      blDir.set([dc[0], dc[1], dc[2], d2], (i * 8 + k) * 4);
    }
  });
  // light groups: runs of the string (48), the garland's swags (3), and the star
  const clusterOf = new Uint8Array(NS), cen = new Float32Array(NC * 4), cnt = new Float32Array(NC);
  for (let i = 0; i < NS; i++) {
    const c = i < NBUL ? Math.floor((i * 48) / NBUL) : 48 + Math.floor((i - NBUL) / 9);
    clusterOf[i] = c; cen[c * 4] += src[i * 4]; cen[c * 4 + 1] += src[i * 4 + 1]; cen[c * 4 + 2] += src[i * 4 + 2]; cnt[c]++;
  }
  for (let c = 0; c < NC - 1; c++) { cen[c * 4] /= cnt[c]; cen[c * 4 + 1] /= cnt[c]; cen[c * 4 + 2] /= cnt[c]; }
  cen.set([STAR[0], STAR[1], STAR[2], 0], (NC - 1) * 4);
  // the bulbs that light each needle: a short reach (the needles shade each other), the strongest KS kept
  const segA = new Float32Array(A), segB = new Float32Array(B), segC = new Float32Array(C);
  const kIdx = new Uint32Array(N * KS), kW = new Float32Array(N * KS), kN = new Uint8Array(N);
  const CELL = 6.4, gx0 = -40, gy0 = -10, gz0 = -50, gnx = 14, gny = 20, gnz = 16;
  const cellOf = (x: number, y: number, z: number) => {
    const ix = Math.min(gnx - 1, Math.max(0, Math.floor((x - gx0) / CELL))), iy = Math.min(gny - 1, Math.max(0, Math.floor((y - gy0) / CELL)));
    const iz = Math.min(gnz - 1, Math.max(0, Math.floor((z - gz0) / CELL)));
    return (iz * gny + iy) * gnx + ix;
  };
  const cellCount = new Uint32Array(gnx * gny * gnz + 1), mid = new Float32Array(N * 3), cellIdx = new Uint32Array(N);
  for (let i = 0; i < N; i++) {
    const x = (segA[i * 4] + segB[i * 4]) / 2, y = (segA[i * 4 + 1] + segB[i * 4 + 1]) / 2, z = (segA[i * 4 + 2] + segB[i * 4 + 2]) / 2;
    mid[i * 3] = x; mid[i * 3 + 1] = y; mid[i * 3 + 2] = z; cellIdx[i] = cellOf(x, y, z); cellCount[cellIdx[i] + 1]++;
  }
  for (let c = 1; c < cellCount.length; c++) cellCount[c] += cellCount[c - 1];
  const fillAt = cellCount.slice(), cellItems = new Uint32Array(N);
  for (let i = 0; i < N; i++) cellItems[fillAt[cellIdx[i]]++] = i;
  for (let j = 0; j < NS; j++) {
    const sx = src[j * 4], sy = src[j * 4 + 1], sz = src[j * 4 + 2], sig = j < NBUL ? 2 : 1.5, reach = 3.2 * sig;
    const ix0 = Math.floor((sx - reach - gx0) / CELL), ix1 = Math.floor((sx + reach - gx0) / CELL);
    const iy0 = Math.floor((sy - reach - gy0) / CELL), iy1 = Math.floor((sy + reach - gy0) / CELL);
    const iz0 = Math.floor((sz - reach - gz0) / CELL), iz1 = Math.floor((sz + reach - gz0) / CELL);
    for (let iz = Math.max(0, iz0); iz <= Math.min(gnz - 1, iz1); iz++)
      for (let iy = Math.max(0, iy0); iy <= Math.min(gny - 1, iy1); iy++)
        for (let ix = Math.max(0, ix0); ix <= Math.min(gnx - 1, ix1); ix++) {
          const c = (iz * gny + iy) * gnx + ix;
          for (let e = cellCount[c]; e < cellCount[c + 1]; e++) {
            const i = cellItems[e], dx = mid[i * 3] - sx, dy = mid[i * 3 + 1] - sy, dz = mid[i * 3 + 2] - sz, d2 = dx * dx + dy * dy + dz * dz;
            if (d2 > reach * reach) continue;
            const w = Math.exp(-d2 / (2 * sig * sig)), base = i * KS;
            if (kN[i] < KS) { kIdx[base + kN[i]] = j; kW[base + kN[i]] = w; kN[i]++; continue; }
            let mi = 0; for (let k = 1; k < KS; k++) if (kW[base + k] < kW[base + mi]) mi = k;
            if (w > kW[base + mi]) { kIdx[base + mi] = j; kW[base + mi] = w; }
          }
        }
  }
  // the string's runs of twenty (for the sputters), which way each bulb faces, the garland's order from the cord
  const runs: number[][] = [];
  for (let r = 0; r < NBUL / 20; r++) {
    const ids = Array.from({ length: 20 }, (_, k) => r * 20 + k);
    const mz = ids.reduce((s, i) => s + src[i * 4 + 2], 0) / 20, mh = ids.reduce((s, i) => s + bh[i], 0) / 20;
    if (mz > 0 && mh > 0.08 && mh < 0.85) runs.push(ids);
  }
  const front = new Float32Array(NBUL);
  for (let i = 0; i < NBUL; i++) front[i] = src[i * 4 + 2] / (Math.hypot(src[i * 4], src[i * 4 + 2]) + 1e-9);
  const gorder = gbul.map((g, i) => [g[0], i]).sort((a, b) => b[0] - a[0]);
  const grank = new Float32Array(gbul.length); gorder.forEach(([, i], r) => (grank[i] = r));
  // what each light group gives a point: with the tree's shadow (and a cosine when the point has a face)
  const lights: V3[] = Array.from({ length: NC }, (_, c) => [cen[c * 4], cen[c * 4 + 1], cen[c * 4 + 2]]);
  const irr = (p: V3, n: V3 | null) => {
    const g = new Float32Array(NC);
    lights.forEach((L, c) => {
      const v: V3 = [L[0] - p[0], L[1] - p[1], L[2] - p[2]], d = Math.max(len(v), 4);
      const cos = n ? Math.max(0, dot(v, n) / d) : 0.6;
      g[c] = (cos / (d * d)) * through(p, L, 10, 0.07);
    });
    return g;
  };
  // the parcels: each visible face (corners in order, s along the first edge, t along the last), the light on it at
  // nine points, the moon on it, where the ribbon crosses it; and a bow on top
  const faces: Face[] = [], bows: Bow[] = [];
  GIFTS.forEach(([gx, gz, w, d, h, turn, paper, ribbon], gi) => {
    const c = Math.cos((turn * Math.PI) / 180), s = Math.sin((turn * Math.PI) / 180);
    const Uv: V3 = [c, 0, s], Vv: V3 = [-s, 0, c];
    const Pt = (lx: number, ly: number, lz: number): V3 => [gx + Uv[0] * lx + Vv[0] * lz, ly, gz + Uv[2] * lx + Vv[2] * lz];
    const sides: [string, V3[], V3, number, number, [number, number][]][] = [
      ['top', [Pt(-w / 2, h, -d / 2), Pt(w / 2, h, -d / 2), Pt(w / 2, h, d / 2), Pt(-w / 2, h, d / 2)], [0, 1, 0], w, d, [[0, w / 2], [1, d / 2]]],
      ['pz', [Pt(-w / 2, 0, d / 2), Pt(w / 2, 0, d / 2), Pt(w / 2, h, d / 2), Pt(-w / 2, h, d / 2)], Vv, w, h, [[0, w / 2]]],
      ['nz', [Pt(w / 2, 0, -d / 2), Pt(-w / 2, 0, -d / 2), Pt(-w / 2, h, -d / 2), Pt(w / 2, h, -d / 2)], mul(Vv, -1), w, h, [[0, w / 2]]],
      ['px', [Pt(w / 2, 0, d / 2), Pt(w / 2, 0, -d / 2), Pt(w / 2, h, -d / 2), Pt(w / 2, h, d / 2)], Uv, d, h, [[0, d / 2]]],
      ['nx', [Pt(-w / 2, 0, -d / 2), Pt(-w / 2, 0, d / 2), Pt(-w / 2, h, d / 2), Pt(-w / 2, h, -d / 2)], mul(Uv, -1), d, h, [[0, d / 2]]],
    ];
    for (const [name, q, n, sl, tl, bands] of sides) {
      const cc = mul(add(add(q[0], q[1]), add(q[2], q[3])), 0.25);
      if (dot(n, [CAM[0] - cc[0], CAM[1] - cc[1], CAM[2] - cc[2]]) <= 0) continue;
      const G9 = new Float32Array(9 * NC), M9 = new Float32Array(9);
      let k = 0;
      for (const b of [1 / 6, 0.5, 5 / 6]) for (const a of [1 / 6, 0.5, 5 / 6]) {
        const pt = add(add(q[0], mul([q[1][0] - q[0][0], q[1][1] - q[0][1], q[1][2] - q[0][2]], a)), mul([q[3][0] - q[0][0], q[3][1] - q[0][1], q[3][2] - q[0][2]], b));
        G9.set(irr(add(pt, mul(n, 0.25)), n), k * NC);
        M9[k] = moonAt(add(pt, mul(n, 0.2)), 12, false) * Math.max(0, -dot(n, MOON as unknown as V3));
        k++;
      }
      faces.push({ corners: q, n, sl, tl, kind: gi, top: name === 'top', bands, paper, ribbon, G9, M9 });
    }
    const tc = Pt(0, h + 0.4, 0), [cx, cy, cd] = proj(tc[0], tc[1], tc[2]), p1 = Pt(1, h, 0), p0 = Pt(0, h, 0);
    const a1 = proj(p1[0], p1[1], p1[2]), a0 = proj(p0[0], p0[1], p0[2]);
    bows.push({ gift: gi, c: [cx, cy], scale: F / cd, ang: Math.atan2(a1[1] - a0[1], a1[0] - a0[0]), ribbon, G: irr(tc, [0, 1, 0]) });
  });
  const gBead = irr([CORD.x, CORD.bead, CORD.z], null);
  const gEnv = [irr([-15, 55, -ZW + 0.1], [0, 0, 1]), irr([0, 0.05, 45], [0, 1, 0]), irr([0, CEIL - 0.1, 0], [0, -1, 0]), irr([0, 50, 80], null)];
  return { N, segA, segB, segC, kIdx, kW, NS, NBUL, src, srcAng, bw, bh, cen, clusterOf, grank, runs, front,
    NBA, baub, binfo, bout, bwin, bmoon, blIdx, blDir, faces, bows, gBead, gEnv };
}
