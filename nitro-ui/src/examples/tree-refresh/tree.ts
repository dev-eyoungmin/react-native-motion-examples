// The fir, built once in 3D: whorls of branches up the trunk, sprigs along each branch, needles along each sprig
// (about thirty thousand), and 250 small bulbs in the outer layer, more of them low down where the tree is wider.
// Units are points; y is up from the foot of the tree. Same recipe as the approved mock-up (idea-mock/scripts/r39c.py).

export const TREE_H = 98;          // height
export const TREE_R = 31;          // radius at the bottom: a real fir is about 0.6 as wide as it is tall
export const STAR_Y = TREE_H + 8.5;
export const N_BULBS = 250;

export type Tree = {
  a: Float32Array;     // per needle: one end x, y, z, and its colour's strength
  b: Float32Array;     // per needle: other end x, y, z, and how far out it is (0 at the trunk, 1 at the branch tips)
  bulbs: Float32Array; // per bulb: x, y, z, height (0..1)
  bulbW: Float32Array; // per bulb: brightness (0.7..1)
  count: number;
};

function mulberry32(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type V = [number, number, number];
const add = (p: V, q: V): V => [p[0] + q[0], p[1] + q[1], p[2] + q[2]];
const mul = (p: V, k: number): V => [p[0] * k, p[1] * k, p[2] * k];
const norm = (p: V): V => { const l = Math.hypot(p[0], p[1], p[2]) || 1; return [p[0] / l, p[1] / l, p[2] / l]; };
const cross = (p: V, q: V): V => [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]];

export const radiusAt = (h: number) => TREE_R * Math.pow(Math.max(0, 1 - h), 1.05) + 0.6;

export function buildTree(seed = 11): Tree {
  const rnd = mulberry32(seed);
  const U = (a: number, b: number) => a + (b - a) * rnd();
  const A: number[] = [], B: number[] = [];

  const sprig = (base: V, sd: V, sl: number, outer: number, dens = 0.13) => {
    let across = cross(sd, [0, 1, 0]);
    across = Math.hypot(...across) > 1e-6 ? norm(across) : [1, 0, 0];
    const up = cross(across, sd);
    for (let u = 0.08; u < 1.0; u += dens) {
      const q = add(base, mul(sd, sl * u));
      for (const sg of [1, -1]) {
        const nd = norm(add(add(mul(sd, 0.55), mul(across, sg * 0.78)), mul(up, U(-0.3, 0.35))));
        const nl = U(1.0, 1.75) * (1 - 0.3 * u);
        const e = add(q, mul(nd, nl));
        A.push(q[0], q[1], q[2], U(0.7, 1.3)); B.push(e[0], e[1], e[2], outer);
      }
    }
  };

  for (let h0 = 0.03; h0 < 0.955; h0 += 0.046) {
    const h = h0 + U(-0.008, 0.008);
    const nb = h < 0.55 ? 8 : h < 0.8 ? 7 : 5;
    const a0 = U(0, 2 * Math.PI);
    for (let i = 0; i < nb; i++) {
      const a = a0 + (2 * Math.PI * i) / nb + U(-0.3, 0.3);
      const Lb = radiusAt(h) * U(0.86, 1.08) + 1.0, lift = 0.05 + 0.45 * h;
      const ca = Math.cos(a), sa = Math.sin(a);
      // the branch rises from the trunk, then droops towards its tip
      const Bp = (t: number): V => { const r = Lb * t; return [r * ca, h * TREE_H + Lb * (lift * t - 0.3 * t * t), r * sa]; };
      const ns = Math.max(4, Math.floor(Lb / 1.45));
      for (let j = 0; j <= ns; j++) {
        const last = j === ns;
        const t = last ? 1 : 0.16 + (0.84 * (j + U(0, 0.5))) / ns;
        const base = Bp(t);
        const t0 = Bp(Math.max(0, t - 0.02)), t1 = Bp(Math.min(1, t + 0.02));
        const tang = norm([t1[0] - t0[0], t1[1] - t0[1], t1[2] - t0[2]]);
        let sd: V = tang;
        if (!last) {   // sprigs leave the branch to either side, about fifty degrees out, drooping a little
          const ang = (j % 2 === 0 ? 1 : -1) * U(40, 62) * (Math.PI / 180), c = Math.cos(ang), s = Math.sin(ang);
          sd = norm([tang[0] * c - tang[2] * s, tang[1] - 0.22, tang[0] * s + tang[2] * c]);
        }
        let sl = (2.2 + 3.9 * Math.sin(Math.PI * Math.min(1, t * 1.05))) * (0.7 + 0.5 * (1 - h)) * U(0.85, 1.15);
        if (last) sl *= 0.85;
        const outer = Math.min(1, Math.hypot(base[0], base[2]) / Math.max(radiusAt(h), 1e-3));
        sprig(base, sd, sl, outer);
      }
    }
  }
  for (let k = 0; k < 5; k++) {   // the leader: the top shoot, where the star sits
    sprig([0, TREE_H * (0.9 + 0.02 * k), 0], norm([U(-0.1, 0.1), 1, U(-0.1, 0.1)]), 2.6, 0.9, 0.1);
  }

  const bulbs = new Float32Array(N_BULBS * 4), bulbW = new Float32Array(N_BULBS * 4);
  for (let i = 0; i < N_BULBS; i++) {
    const hb = Math.min(0.95, Math.max(0.02, 1 - Math.sqrt(U(0, 0.97))));
    const ab = U(0, 2 * Math.PI), rb = radiusAt(hb) * U(0.78, 0.98);
    bulbs.set([rb * Math.cos(ab), hb * TREE_H - 0.06 * rb, rb * Math.sin(ab), hb], i * 4);
    bulbW[i * 4] = U(0.7, 1.0);
  }
  // Lights come on from the bottom, so the lighting pass can stop before the unlit bulbs.
  const order = Array.from({ length: N_BULBS }, (_, i) => i).sort((a, b) => bulbs[a * 4 + 3] - bulbs[b * 4 + 3]);
  const sortedBulbs = new Float32Array(bulbs.length), sortedWeights = new Float32Array(bulbW.length);
  order.forEach((i, j) => {
    sortedBulbs.set(bulbs.subarray(i * 4, i * 4 + 4), j * 4);
    sortedWeights[j * 4] = bulbW[i * 4];
  });
  return { a: new Float32Array(A), b: new Float32Array(B), bulbs: sortedBulbs, bulbW: sortedWeights, count: A.length / 4 };
}
