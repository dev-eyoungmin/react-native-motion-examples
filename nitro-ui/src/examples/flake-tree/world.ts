// A Christmas tree built of toy bricks, so that seen from straight above it is a snowflake.
//   the tree   boughs in tiers up the trunk, by turns four along the grid's axes and four along its diagonals,
//              shorter the higher; twigs fork off them at 45 degrees; needles hang under each bough, deepest at the
//              trunk; a bulb at the end of every bough and twig, a star on top, gifts at the foot. Every bough of a
//              tier above lies over part of one below, so from above only the plan shows: eight arms with their
//              barbs, the star in the middle
//   the snow   every flake is a small block falling; where it meets the top of the tree it stays, a layer deeper
//              on that block (MAXL at most); the rest falls past. So the plan turns white a block at a time
//   drawing    grow(): while the snowflake is being drawn every bare block of the plan has a flake of its own on the
//              way, due sooner the higher the block; the top of the tree is the middle of the plan, so the snowflake
//              grows from its middle outwards. The other flakes leave no snow meanwhile
//   the lights lit: off, the tree is as dark as the night and only its snow shows; on, it is a Christmas tree
//   a shake    the tree sways and all its snow comes off, each layer a lump that falls
//   bricks     blocks side by side in a layer, of one kind, are joined into 1x2 and 1x4 bricks: along x in one
//              layer and along z in the next where they can be, each layer's joints offset from the last, as bricks
//              are laid. Every brick has a stud on each block whose top is open; a layer of snow is a white plate
//              with a stud of its own
// pack() writes it all as cubes for the GPU, and the bulbs' glows.
import { T, plainRGB } from './tex';

export const G = 33;                  // the plan is G x G cells, the trunk in the middle one
export const HEIGHT = 38;             // blocks from the foot to the star
export const STRIDE = 12;             // floats per cube: x y z, tile of its top | half sizes, tile of its sides | tint, glow
export const MAXC = 6000, MAXG = 160, MAXS = 1600;
export const SSTRIDE = 8;             // floats per stud: x y z (its foot), radius | r g b, height
const C = (G - 1) / 2;
const LAYER = 0.22, MAXL = 4;         // a layer of snow in blocks; the most layers a block holds
const SPAN = 40;                      // flakes fall within this many cells of the trunk, each way
const NB = 1100;                      // flakes that fall anywhere
const REACH = 12;                     // a flake on its way to a block comes into view this far above it
const GROW = 6.5;                     // seconds from the snowflake's middle to the ends of its arms
const FAR = 0.9;                      // seen from above, a flake with all its way to fall is drawn this much larger
const TIERS = [                       // level of the boughs; how long those along the axes and those along the diagonals are; their twigs [how far out, how long]
  { y: 4, orth: 15, diag: 8, ob: [[9, 3], [12, 2]], db: [[5, 2]] },
  { y: 9, orth: 13, diag: 7, ob: [], db: [] },
  { y: 14, orth: 11, diag: 6, ob: [[6, 2]], db: [] },
  { y: 19, orth: 9, diag: 5, ob: [], db: [[3, 1]] },
  { y: 24, orth: 7, diag: 4, ob: [], db: [] },
  { y: 29, orth: 5, diag: 3, ob: [], db: [] },
  { y: 34, orth: 3, diag: 1, ob: [], db: [] },
];
const HUB = [3, 3, 3, 2, 2, 1, 1];    // needles round the trunk at each tier: how far out (a diamond)
const BULBS: [number, number, number][] = [[1, 0.8, 0.5], [1, 0.86, 0.6], [1, 0.36, 0.3], [1, 0.8, 0.5], [1, 0.7, 0.32]];

type Cube = { x: number; y: number; z: number; hx: number; hy: number; hz: number; top: number; side: number; r: number; g: number; b: number; em: number; join?: number };

export class World {
  t = 0;
  /** of the blocks that can hold snow, how many do */
  coverage = 0;
  /** flakes in the air, of those that fall anywhere */
  flakes = NB;
  /** the tree's lights: 0 off (a dark tree at night, only its snow shows) to 1 on */
  lit = 1;
  /** the snowflake is being drawn: only a block's own flake leaves snow on it */
  drawing = false;
  private blocks: Cube[] = []; private bulbs: Cube[] = [];
  /** per cell of the plan: the top of the tree there (blocks up from the foot; -1: no tree), layers of snow on it, and as drawn */
  private topY = new Float32Array(G * G).fill(-1); private layers = new Uint8Array(G * G); private shown = new Float32Array(G * G);
  private cells = 0; private high = 0; private low = 1e9;
  /** per cell of the plan with tree in it: the flake that is its own (-1: no tree) */
  private own = new Int16Array(G * G).fill(-1);
  private fx: Float32Array; private fy: Float32Array; private fz: Float32Array; private fv: Float32Array; private fp: Float32Array;
  private px = new Float32Array(1200); private py = new Float32Array(1200); private pz = new Float32Array(1200);
  private pvx = new Float32Array(1200); private pvy = new Float32Array(1200); private pvz = new Float32Array(1200); private pa = new Float32Array(1200); private pn = 0;
  private sway = 0; private swayV = 0;
  /** toy bricks: a stud on every whole block whose top is open; `cell` is the plan cell it tops (-1: it is not the top) */
  private studs: { x: number; y: number; z: number; rgb: [number, number, number]; cell: number }[] = [];
  private seed = 9;

  constructor() {
    const put = (dx: number, y: number, dz: number, top: number, side: number) => {
      this.blocks.push({ x: dx, y: y + 0.5, z: dz, hx: 0.5, hy: 0.5, hz: 0.5, top, side, r: 1, g: 1, b: 1, em: 0 });
      const q = (dz + C) * G + dx + C;
      if (y + 1 > this.topY[q]) this.topY[q] = y + 1;
    };
    let nb = 0;
    const bulb = (x: number, y: number, z: number) => {
      const c = BULBS[nb++ % BULBS.length];
      this.bulbs.push({ x, y, z, hx: 0.2, hy: 0.2, hz: 0.2, top: T.bulb, side: T.bulb, r: c[0], g: c[1], b: c[2], em: 1 });
    };
    for (let y = 0; y < 36; y++) put(0, y, 0, T.leaf, T.bark);
    TIERS.forEach((tr, k) => {
      for (const orth of [true, false]) {
        const len = orth ? tr.orth : tr.diag, barbs = orth ? tr.ob : tr.db;
        for (const [sx, sz] of orth ? [[1, 0], [-1, 0], [0, 1], [0, -1]] : [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
          for (let n = 1; n <= len; n++) {
            put(n * sx, tr.y, n * sz, T.leaf, T.leaf);
            // needles hanging under it, deepest at the trunk
            const deep = n < len ? 1 + Math.round(2.6 * (1 - n / len)) : 0;
            for (let q = 1; q <= deep; q++) put(n * sx, tr.y - q, n * sz, T.under, T.under);
          }
          bulb(len * sx + (sx / (orth ? 1 : 1.414)) * 0.7, tr.y + 0.3, len * sz + (sz / (orth ? 1 : 1.414)) * 0.7);
          for (const [out, long] of barbs) {
            // a twig either side: along the diagonals off a bough on an axis, along the axes off a diagonal one
            const ends = orth ? [[sx + (sz ? 1 : 0), sz + (sx ? 1 : 0)], [sx - (sz ? 1 : 0), sz - (sx ? 1 : 0)]] : [[sx, 0], [0, sz]];
            for (const [ex, ez] of ends) {
              for (let q = 1; q <= long; q++) { put(out * sx + q * ex, tr.y, out * sz + q * ez, T.leaf, T.leaf); if (q < long) put(out * sx + q * ex, tr.y - 1, out * sz + q * ez, T.under, T.under); }
              const l = Math.hypot(ex, ez);
              bulb(out * sx + long * ex + (ex / l) * 0.7, tr.y + 0.3, out * sz + long * ez + (ez / l) * 0.7);
            }
          }
        }
      }
      // needles round the trunk
      for (let dx = -HUB[k]; dx <= HUB[k]; dx++) for (let dz = -HUB[k]; dz <= HUB[k]; dz++) {
        if (Math.abs(dx) + Math.abs(dz) > HUB[k] || (!dx && !dz)) continue;
        for (let q = 0; q < 3; q++) if (Math.abs(dx) + Math.abs(dz) <= HUB[k] - (q > 1 ? 1 : 0)) put(dx, tr.y - q, dz, q ? T.under : T.leaf, q ? T.under : T.leaf);
      }
    });
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) put(dx, 35, dz, T.leaf, T.leaf);
    put(0, 36, 0, T.leaf, T.leaf);
    for (let q = 0; q < G * G; q++) if (this.topY[q] >= 0) { this.own[q] = NB + this.cells++; this.high = Math.max(this.high, this.topY[q]); this.low = Math.min(this.low, this.topY[q]); }
    // what does not hold snow: the star, the foot it stands on, the gifts
    this.bulbs.push({ x: 0, y: 37.9, z: 0, hx: 0.5, hy: 0.5, hz: 0.5, top: T.gold, side: T.gold, r: 1, g: 0.95, b: 0.8, em: 0.85 });
    for (const [dx, dy, dz] of [[0.8, 0, 0], [-0.8, 0, 0], [0, 0, 0.8], [0, 0, -0.8], [0, 0.8, 0]]) this.blocks.push({ x: dx, y: 37.9 + dy, z: dz, hx: 0.3, hy: 0.3, hz: 0.3, top: T.gold, side: T.gold, r: 1, g: 0.95, b: 0.8, em: 0.85 });
    for (let dx = -3; dx <= 3; dx++) for (let dz = -3; dz <= 3; dz++) if (Math.abs(dx) + Math.abs(dz) <= 3) this.blocks.push({ x: dx, y: -0.5, z: dz, hx: 0.5, hy: 0.5, hz: 0.5, top: T.stone, side: T.stone, r: 1, g: 1, b: 1, em: 0 });
    for (const [dx, dz, s, side] of [[1, 1, 0.47, T.giftRed], [-1, 1, 0.42, T.giftGreen], [1, -1, 0.38, T.giftGreen], [-1, -1, 0.45, T.giftRed]]) {
      this.blocks.push({ x: dx, y: s, z: dz, hx: s, hy: s, hz: s, top: side === T.giftRed ? T.giftTop : T.giftGreen, side, r: 1, g: 1, b: 1, em: 0 });
    }
    this.layBricks();
    // studs: on whole blocks with nothing on them
    const at = new Set(this.blocks.filter((b) => b.hx === 0.5).map((b) => `${b.x},${b.y},${b.z}`));
    for (const b of this.blocks) {
      if (b.hx !== 0.5 || at.has(`${b.x},${b.y + 1},${b.z}`)) continue;
      const q = (b.z + C) * G + b.x + C, onTop = b.y >= 0 && this.topY[q] === b.y + 0.5;
      this.studs.push({ x: b.x, y: b.y + 0.5, z: b.z, rgb: plainRGB(b.top), cell: onTop ? q : -1 });
    }
    const N = NB + this.cells;
    this.fx = new Float32Array(N); this.fy = new Float32Array(N).fill(-999); this.fz = new Float32Array(N); this.fv = new Float32Array(N); this.fp = new Float32Array(N);
    for (let q = 0; q < NB; q++) this.spawn(q, true);
  }

  /** join blocks into bricks (see the top): sets each block's `join` (1 +x, 2 -x, 4 +z, 8 -z: joined that way) */
  private layBricks() {
    const unit = this.blocks.filter((b) => b.hx === 0.5);
    const at = new Map(unit.map((b) => [`${b.x},${b.y},${b.z}`, b]));
    const used = new Set<Cube>();
    const ys = [...new Set(unit.map((b) => b.y))].sort((a, b) => a - b);
    ys.forEach((y, li) => {
      for (const ax of li % 2 ? ['z', 'x'] : ['x', 'z']) {
        const [dx, dz] = ax === 'x' ? [1, 0] : [0, 1];
        const [jp, jm] = ax === 'x' ? [1, 2] : [4, 8];
        for (const b of unit) {
          if (b.y !== y || used.has(b)) continue;
          const prev = at.get(`${b.x - dx},${y},${b.z - dz}`);
          if (prev && !used.has(prev) && prev.top === b.top && prev.side === b.side) continue;   // not the start of a run
          const run: Cube[] = [b];
          for (let n = at.get(`${b.x + dx},${y},${b.z + dz}`); n && !used.has(n) && n.top === b.top && n.side === b.side; n = at.get(`${n.x + dx},${y},${n.z + dz}`)) run.push(n);
          if (run.length < 2) continue;                                   // left for the other way, or a 1x1
          // cut into 4s (2s where it does not come out even), the first piece shorter every other layer
          let k = 0, first = li % 2 ? 2 : 4;
          while (k < run.length) {
            const left = run.length - k;
            let len = Math.min(first, left);
            if (left - len === 1) len = len === 4 ? 3 : len;              // never leave a single block over: 3 + ... is a 1x3
            first = 4;
            for (let q = 0; q < len; q++) {
              const c = run[k + q];
              c.join = (c.join ?? 0) | (q > 0 ? jm : 0) | (q < len - 1 ? jp : 0);
              if (len > 1) used.add(c);
            }
            k += len;
          }
        }
      }
    });
  }

  private rnd() { this.seed = (this.seed * 16807) % 2147483647; return this.seed / 2147483647; }
  private spawn(q: number, anywhere = false) {
    this.fx[q] = (this.rnd() - 0.5) * 2 * SPAN; this.fz[q] = (this.rnd() - 0.5) * 2 * SPAN;
    this.fy[q] = anywhere ? -8 + this.rnd() * 58 : 50 + this.rnd() * 4;
    this.fv[q] = 2.6 + 1.8 * this.rnd(); this.fp[q] = this.rnd() * 6.28;
  }

  /** snow already lying when it starts: of the blocks that can hold it, this part have a layer or more */
  settle(part: number) {
    for (let q = 0; q < G * G; q++) if (this.topY[q] >= 0 && this.rnd() < part) { this.layers[q] = 1 + Math.floor(this.rnd() * 2.2); this.shown[q] = this.layers[q]; }
  }
  /** the snowflake is drawn, starting in `delay` s: every bare block of the plan gets a flake of its own, due sooner
   *  the higher the block; the flakes that fall anywhere leave no snow from now on (until drawing is unset) */
  grow(delay = 0) {
    this.drawing = true;
    for (let c = 0; c < G * G; c++) {
      const q = this.own[c];
      if (q < 0 || this.layers[c] || this.fy[q] > -900) continue;          // no tree; snow on it; its flake is on the way
      const h = this.topY[c], due = delay + ((this.high - h) / (this.high - this.low)) * GROW + this.rnd() * 1.1;
      this.fx[q] = (c % G) - C + (this.rnd() - 0.5) * 0.3; this.fz[q] = Math.floor(c / G) - C + (this.rnd() - 0.5) * 0.3;
      this.fv[q] = 3.6 + 0.8 * this.rnd(); this.fy[q] = h + this.fv[q] * due; this.fp[q] = this.rnd() * 6.28;
    }
  }
  /** the tree is shaken: it sways, and its snow comes off */
  shake(s = 1) {
    this.swayV += (this.rnd() < 0.5 ? -1 : 1) * 9 * s;
    for (let q = 0; q < G * G; q++) {
      const n = this.layers[q]; if (!n) continue;
      const dx = (q % G) - C, dz = Math.floor(q / G) - C, l = Math.hypot(dx, dz) || 1;
      for (let k = 0; k < n && this.pn < this.px.length; k++) {
        const m = this.pn++;
        this.px[m] = dx + (this.rnd() - 0.5) * 0.5; this.py[m] = this.topY[q] + (k + 0.5) * LAYER; this.pz[m] = dz + (this.rnd() - 0.5) * 0.5;
        this.pvx[m] = (dx / l) * (0.6 + 2.6 * this.rnd()) + (this.rnd() - 0.5) * 2; this.pvz[m] = (dz / l) * (0.6 + 2.6 * this.rnd()) + (this.rnd() - 0.5) * 2;
        this.pvy[m] = 0.5 - 2.5 * this.rnd() - 0.12 * l * this.rnd();           // the ends of the boughs let go first
        this.pa[m] = 0;
      }
      this.layers[q] = 0;
    }
  }

  step(dt: number) {
    this.t += dt;
    // the sway of the trunk: a spring, well damped
    const w = 2 * Math.PI * 1.7;
    this.swayV += (-w * w * this.sway - 2 * 0.22 * w * this.swayV) * dt; this.sway += this.swayV * dt;
    // flakes
    const n = Math.min(NB, Math.round(this.flakes));
    for (let q = 0; q < this.fx.length; q++) {
      if (q < NB ? q >= n && this.fy[q] > 48 : this.fy[q] < -900) continue;   // more than are wanted: those in the air fall out, none start; a block's own flake, not on its way
      this.fy[q] -= this.fv[q] * dt;
      const a = q < NB ? 0.35 : 0.12;
      const x = this.fx[q] + a * Math.sin(this.fp[q] + this.t * 0.9), z = this.fz[q] + a * Math.cos(this.fp[q] * 1.7 + this.t * 0.7);
      const i = Math.round(x + C), j = Math.round(z + C);
      if (i >= 0 && i < G && j >= 0 && j < G) {
        const c = j * G + i, top = this.topY[c];
        if (top >= 0 && this.fy[q] <= top + this.shown[c] * LAYER + 0.08 && this.fy[q] > top - 0.6) {
          if (this.layers[c] < MAXL && (q >= NB || !this.drawing)) this.layers[c]++;
          if (q < NB) this.spawn(q); else this.fy[q] = -999;
          continue;
        }
      }
      if (this.fy[q] < -9) { if (q < NB) this.spawn(q); else this.fy[q] = -999; }
    }
    // the snow as drawn: a new layer rises into place, snow shaken off is gone at once
    let have = 0;
    const k = 1 - Math.exp(-dt / 0.18);
    for (let c = 0; c < G * G; c++) {
      if (this.topY[c] < 0) continue;
      const l = this.layers[c];
      if (l) have++;
      this.shown[c] = l < this.shown[c] ? Math.max(l, this.shown[c] - dt * 30) : this.shown[c] + (l - this.shown[c]) * k;
    }
    this.coverage = have / this.cells;
    // what came off
    for (let m = 0; m < this.pn;) {
      this.pvy[m] -= 26 * dt;
      const d = Math.exp(-0.9 * dt); this.pvx[m] *= d; this.pvz[m] *= d;
      this.px[m] += this.pvx[m] * dt; this.py[m] += this.pvy[m] * dt; this.pz[m] += this.pvz[m] * dt; this.pa[m] += dt;
      // it breaks up as it falls: smaller and smaller, then gone
      if (this.pa[m] > 1.6 || this.py[m] < -14) { const e = --this.pn; this.px[m] = this.px[e]; this.py[m] = this.py[e]; this.pz[m] = this.pz[e]; this.pvx[m] = this.pvx[e]; this.pvy[m] = this.pvy[e]; this.pvz[m] = this.pvz[e]; this.pa[m] = this.pa[e]; }
      else m++;
    }
  }

  /** the studs of the toy bricks into out (SSTRIDE floats each); not where snow lies on them. Returns how many */
  packStuds(out: Float32Array): number {
    let n = 0;
    const dim = 0.08 + 0.92 * this.lit;
    for (const s of this.studs) {
      if (n >= MAXS || (s.cell >= 0 && this.shown[s.cell] > 0.35)) continue;
      const o = n++ * SSTRIDE;
      out[o] = s.x + this.sway * Math.pow(Math.max(0, s.y) / HEIGHT, 1.5); out[o + 1] = s.y; out[o + 2] = s.z; out[o + 3] = 0.3;
      out[o + 4] = s.rgb[0] * dim; out[o + 5] = s.rgb[1] * dim; out[o + 6] = s.rgb[2] * dim; out[o + 7] = 0.2;
    }
    // a plate of snow, once it has spread over its block, has a stud of its own
    for (let c = 0; c < G * G && n < MAXS; c++) {
      const sh = this.shown[c];
      if (sh < 0.9 || this.topY[c] < 0) continue;
      const y = this.topY[c] + sh * LAYER, o = n++ * SSTRIDE;
      out[o] = (c % G) - C + this.sway * Math.pow(Math.max(0, y) / HEIGHT, 1.5); out[o + 1] = y; out[o + 2] = Math.floor(c / G) - C; out[o + 3] = 0.3 * Math.min(1, (sh - 0.9) / 0.1 + 0.6);
      out[o + 4] = 0.96; out[o + 5] = 0.97; out[o + 6] = 0.99; out[o + 7] = 0.2;
    }
    return n;
  }

  /** all of it as cubes into out (STRIDE floats each), the bulbs' glows into glow (8 each: x y z radius, r g b -);
   *  returns how many of each. top: how far towards the view from straight above (0..1); there nothing is seen
   *  to fall, so a flake is drawn larger the further it has yet to fall */
  pack(out: Float32Array, glow: Float32Array, top = 0): [number, number] {
    let n = 0, ng = 0;
    const lean = (y: number) => this.sway * Math.pow(Math.max(0, y) / HEIGHT, 1.5);
    const cube = (x: number, y: number, z: number, hx: number, hy: number, hz: number, top: number, side: number, r: number, g: number, b: number, em: number) => {
      if (n >= MAXC) return;
      const o = n++ * STRIDE;
      out[o] = x + lean(y); out[o + 1] = y; out[o + 2] = z; out[o + 3] = top; out[o + 4] = hx; out[o + 5] = hy; out[o + 6] = hz; out[o + 7] = side;
      out[o + 8] = r; out[o + 9] = g; out[o + 10] = b; out[o + 11] = em;
    };
    // lights off: what is lit is dark, what lights is out
    const lit = this.lit, dim = 0.08 + 0.92 * lit;
    for (const c of this.blocks) { const k = c.em > 0 ? lit : dim; cube(c.x, c.y, c.z, c.hx, c.hy, c.hz, c.top + 16 * (c.join ?? 0), c.side, c.r * k, c.g * k, c.b * k, c.em * lit); }
    for (let c = 0; c < G * G; c++) {
      const sh = this.shown[c], h = sh * LAYER;
      if (h < 0.01) continue;
      // the first layer spreads over its block as it comes
      const v = Math.min(1, sh), w = 0.5 * (0.3 + 0.7 * v * v * (3 - 2 * v));
      cube((c % G) - C, this.topY[c] + h / 2, Math.floor(c / G) - C, w, h / 2, w, T.snow, T.snowSide, 1, 1, 1, 0);
    }
    this.bulbs.forEach((c, k) => {
      const tw = 0.86 + 0.14 * Math.sin(this.t * (1.2 + 0.31 * (k % 5)) + k * 2.1);
      cube(c.x, c.y, c.z, c.hx, c.hy, c.hz, c.top, c.side, c.r * lit, c.g * lit, c.b * lit, c.em * lit);
      if (ng < MAXG && lit > 0.01) {
        const o = ng++ * 8, star = c.hx > 0.4;
        glow[o] = c.x + lean(c.y); glow[o + 1] = c.y; glow[o + 2] = c.z; glow[o + 3] = star ? 6 : 1.7;
        const g = (star ? 0.5 : 0.42) * tw * lit;
        glow[o + 4] = c.r * g; glow[o + 5] = c.g * g; glow[o + 6] = c.b * g;
      }
    });
    const nf = Math.min(NB, Math.round(this.flakes));
    for (let q = 0; q < NB; q++) {
      if (q >= nf && this.fy[q] > 48) continue;
      // ... and fainter the further below it is
      const up = Math.max(0, Math.min(1, this.fy[q] / 54)), s = (0.07 + 0.045 * ((q * 7) % 5) / 4) * (1 + top * FAR * up), b = 1 - top * 0.62 * (1 - up);
      cube(this.fx[q] + 0.35 * Math.sin(this.fp[q] + this.t * 0.9) - lean(this.fy[q]), this.fy[q], this.fz[q] + 0.35 * Math.cos(this.fp[q] * 1.7 + this.t * 0.7), s, s, s, T.snow, T.snow, b, b, b, 0.35);
    }
    // the blocks' own flakes: in view for the last of their way
    for (let c = 0; c < G * G; c++) {
      const q = this.own[c];
      if (q < 0 || this.fy[q] < -900) continue;
      const up = this.fy[q] - this.topY[c];
      if (up > REACH) continue;
      const s = (0.085 + 0.04 * ((q * 7) % 5) / 4) * Math.min(1, (REACH - up) / 2) * (1 + top * FAR * Math.max(0, up / REACH));
      cube(this.fx[q] + 0.12 * Math.sin(this.fp[q] + this.t * 0.9) - lean(this.fy[q]), this.fy[q], this.fz[q] + 0.12 * Math.cos(this.fp[q] * 1.7 + this.t * 0.7), s, s, s, T.snow, T.snow, 1, 1, 1, 0.35);
    }
    for (let m = 0; m < this.pn; m++) { const s = (0.15 + 0.08 * ((m * 5) % 4) / 3) * Math.min(1, (1.6 - this.pa[m]) / 0.9); cube(this.px[m] - lean(this.py[m]), this.py[m], this.pz[m], s, s * 0.7, s, T.snow, T.snowSide, 1, 1, 1, 0.2); }
    return [n, ng];
  }
}
