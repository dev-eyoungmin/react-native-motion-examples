// A row of the list, from the press that picks it up to the bin it is thrown into.
//   press    a finger is down on a row and has not moved: held a moment longer, the row is picked up
//   held     the row crumples into a ball just above the finger (and stays there, rolling a little as it is carried),
//            and the bin shows. Let go with a flick towards the bin, or over it, and it is thrown; let go any other
//            way and it is put back
//   back     put back: the paper smooths out again into its place in the list
//   fly      thrown: up, over the rim and down to the floor of the bin, turning and getting smaller (the bin is
//            farther away than the list); meanwhile the rows below close its place. It always lands: a delete is not
//            a game
//   in       it is in: it comes to rest, the bin stays a moment, then goes
// The bin is a wire basket: what is thrown in lies there, and is there the next time the bin shows. It holds three:
// a fourth lands where the first lay, and the first is gone.
// mesh() is the paper as triangles, each corner where that part of the paper is, for TypeGPU to draw.
import { BALLV, BIN, HOLDS, VSTRIDE } from './gpu';
import { BALL, NP, NT, SHEET, TRIS, UV, shape } from './paper';
import { ROW, TOP } from './ui';

export type Phase = 'idle' | 'press' | 'held' | 'back' | 'fly' | 'in';
const HOLD = 0.16;                   // a press this long picks the row up (s)
const CRUMPLE = 0.45, SMOOTH = 0.34; // flat to a ball, and back (s)
const FLICK = 380;                   // let go moving faster than this (points a second) towards the bin: a throw
const NEAR = 1.18;                   // held up off the list it is nearer the eye, and looks this much larger
const FAR = 0.5;                     // and in the bin, this much smaller
const ABOVE = 40;                    // the ball is held this far above the finger (points), not hidden under it
const ROLL = 0.3;                    // carried, it turns this much of what a ball rolled along under the finger would
const TURN = 4.2;                    // how far it turns on its way (radians)
const SETTLE = 0.22, STAY = 0.55;    // it comes to rest in the bin; the bin stays this long after it lands (s)
/** where a ball lies in the bin, the first, the second, the third: the bin's own points, from the middle of its mouth */
const SPOT = [[-6, 45.5], [7, 47.5], [0.5, 30]];
const smooth = (a: number, b: number, v: number) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };

type Quat = [number, number, number, number];
/** a turn of `angle` about (x, y, z), then q */
const turned = (q: Quat, x: number, y: number, z: number, angle: number): Quat => {
  const s = Math.sin(angle / 2), a = x * s, b = y * s, c = z * s, w = Math.cos(angle / 2);
  const r: Quat = [w * q[0] + a * q[3] + b * q[2] - c * q[1], w * q[1] - a * q[2] + b * q[3] + c * q[0], w * q[2] + a * q[1] - b * q[0] + c * q[3], w * q[3] - a * q[0] - b * q[1] - c * q[2]];
  const l = Math.hypot(r[0], r[1], r[2], r[3]) || 1;
  return [r[0] / l, r[1] / l, r[2] / l, r[3] / l];
};
const matrix = (q: Quat, m: Float32Array) => {
  const [x, y, z, w] = q;
  m[0] = 1 - 2 * (y * y + z * z); m[1] = 2 * (x * y - z * w); m[2] = 2 * (x * z + y * w);
  m[3] = 2 * (x * y + z * w); m[4] = 1 - 2 * (x * x + z * z); m[5] = 2 * (y * z - x * w);
  m[6] = 2 * (x * z - y * w); m[7] = 2 * (y * z + x * w); m[8] = 1 - 2 * (x * x + y * y);
};

export class Toss {
  phase: Phase = 'idle';
  /** the row that is picked up (-1: none) */
  row = -1;
  /** how far it is crumpled (0 flat .. 1 a ball); the bin, 0 hidden to 1 shown; the rows below closing the gap (0..1) */
  s = 0; bin = 0; shift = 0;
  /** the finger (points) */
  fx = 0; fy = 0;
  /** the ball is past the top of its throw, coming down into the bin: it goes behind the bin's near side */
  inside = false;
  /** the bin: the middle of its mouth (points), and its size (1: 50 points across the mouth) */
  readonly binX: number; readonly binY: number; readonly binK = 1.25;
  /** the paper's shadow on the list: middle x, y; half width, half height; corner radius; how soft; how dark */
  readonly shade = [0, 0, 0, 0, 0, 1, 0];
  /** how many balls lie in the bin (no more than it holds), and how many have been thrown in */
  lying = 0; private thrown = 0;
  /** the rows changed: which is out of the list (-1: none); a row is picked up (its picture goes in `slot`); one is
   *  gone for good; what lies in the bin changed; something to feel */
  onChange: (gone: number) => void = () => {};
  onPick: (row: number, slot: number) => void = () => {};
  onGone: (row: number) => void = () => {};
  onRest: () => void = () => {};
  onFeel: (what: 'pick' | 'in') => void = () => {};
  private touching = false; private fresh = false; private px = 0; private py = 0; private cand = -1; private down = 0;
  private lx = 0; private ly = 0;
  /** recent finger samples (x, y, ms), for the speed at release */
  private trail: [number, number, number][] = [];
  /** where the ball gathers: above the finger (where the finger was, once it is let go); how it has rolled */
  private ax = 0; private ay = 0; private roll: Quat = [0, 0, 0, 1];
  // the throw: its clock and how long it takes; where from; how far across; the rise and fall (y = y0 + A t + B t^2
  // over t 0..1); the top of it; the axis it turns about
  private t = 0; private T = 1; private x0 = 0; private y0 = 0; private dx = 0; private A = 0; private B = 0; private top = 0;
  private ux = 1; private uy = 0; private uz = 0;
  private wait = 0; private landed = false; private slot = 0; private since = 1e9;      // since: how long ago the last ball landed (s)
  private L = new Float32Array(NP * 3); private sky = new Float32Array(NP * 2); private Wd = new Float32Array(NP * 3); private M = new Float32Array(9);
  /** the balls in the bin, as they are drawn (they do not move again), and the slots their pictures are in */
  private rest = new Float32Array(BALLV * HOLDS * VSTRIDE); private slots: number[] = [];

  constructor(readonly w: number, readonly h: number) { this.binX = w - 68; this.binY = 96; }
  private rowAt(y: number) { const k = Math.floor((y - TOP) / ROW); return y >= TOP && TOP + k * ROW < this.h ? k : -1; }

  press(x: number, y: number) {
    this.fx = x; this.fy = y; this.px = x; this.py = y; this.lx = x; this.ly = y; this.touching = true; this.fresh = true;
    this.trail = [[x, y, performance.now()]]; this.cand = this.rowAt(y);
  }
  move(x: number, y: number) {
    this.fx = x; this.fy = y;
    this.trail.push([x, y, performance.now()]); if (this.trail.length > 12) this.trail.shift();
    if (this.phase === 'press' && Math.hypot(x - this.px, y - this.py) > 10) this.phase = 'idle';    // it was not a press
  }
  release() {
    if (!this.touching) return;
    this.touching = false; this.fresh = false;
    if (this.phase === 'press') this.phase = 'idle';
    else if (this.phase === 'held') {
      // velocity over the last ~80 ms, from the oldest sample in the window to where the finger is now
      const now = performance.now(), o = this.trail.find((p) => now - p[2] <= 80);
      const dtv = o ? Math.max(0.016, (now - o[2]) / 1000) : 1;
      const vx = o ? (this.fx - o[0]) / dtv : 0, vy = o ? (this.fy - o[1]) / dtv : 0;
      const bx = this.binX - this.fx, by = this.binY - this.fy, far = Math.hypot(bx, by), sp = Math.hypot(vx, vy);
      const towards = sp > 1 && far > 1 ? (vx * bx + vy * by) / (sp * far) : 0;
      // carried onto the bin and let go there: what counts is where the ball is (above the finger), anywhere over the
      // bin's mouth or its side, with a margin for the ball itself
      const ox = this.fx - this.binX, oy = this.fy - ABOVE - this.binY;
      const over = Math.abs(ox) < BIN.rx * this.binK + 26 && oy > -BIN.ry * this.binK - 40 && oy < BIN.h * this.binK + 20;
      if ((sp > FLICK && towards > 0.45) || far < 60 || over) this.throw(); else this.phase = 'back';
    }
  }
  private throw() {
    this.phase = 'fly'; this.t = 0; this.x0 = this.ax; this.y0 = this.ay;
    const spot = SPOT[this.thrown % HOLDS];
    const ye = this.binY + spot[1] * this.binK;                            // it ends on the floor of the bin, or on what lies there
    this.dx = this.binX + spot[0] * this.binK - this.x0;
    this.T = Math.max(0.4, Math.min(0.64, 0.34 + Math.hypot(this.dx, ye - this.y0) / 2200));
    // up over the rim and down: the top of the throw is above the mouth, higher the farther it has come
    const ya = Math.min(this.binY - Math.max(40, Math.min(52, 0.12 * (this.y0 - this.binY))), this.y0 - 14);
    const D = ye - this.y0, up = this.y0 - ya;
    this.A = -2 * up - Math.sqrt(Math.max(0, 4 * up * (up + D))); this.B = D - this.A;
    this.top = Math.max(0, Math.min(0.95, -this.A / (2 * this.B)));
    // it turns about an axis across its way, like something thrown forward
    const len = Math.hypot(this.dx, D, 0.35 * Math.hypot(this.dx, D)) || 1;
    this.ux = -D / len; this.uy = this.dx / len; this.uz = (0.35 * Math.hypot(this.dx, D)) / len;
  }

  step(dt: number) {
    const mx = this.fx - this.lx, my = this.fy - this.ly;
    if (this.touching) { this.lx = this.fx; this.ly = this.fy; }
    // a finger newly down: on a row, it may be about to pick it up. It need not wait for the bin to go: once the
    // last ball lies in it, that row is done with
    if (this.fresh && this.phase === 'in' && this.landed && this.shift >= 1) { this.onGone(this.row); this.end(); }
    if (this.fresh && this.phase === 'idle') {
      this.fresh = false;
      // the finger may have drifted while the last throw ended: the press is where it rests now
      if (Math.hypot(this.fx - this.px, this.fy - this.py) > 10) { this.px = this.fx; this.py = this.fy; this.cand = this.rowAt(this.fy); }
      if (this.cand >= 0) { this.phase = 'press'; this.down = 0; }
    }
    if (this.phase === 'press') {
      this.down += dt;
      if (this.down >= HOLD) {
        this.row = this.cand; this.phase = 'held'; this.s = 0; this.roll = [0, 0, 0, 1];
        this.slot = 0; while (this.slots.some((sl, k) => sl === this.slot && k !== this.thrown % HOLDS)) this.slot++;    // not the picture of a ball that will still be lying there
        this.onPick(this.row, this.slot); this.onChange(this.row); this.onFeel('pick');
      }
    }
    if (this.phase === 'held') {
      this.s = Math.min(1, this.s + dt / CRUMPLE); this.ax = this.fx; this.ay = this.fy - ABOVE;
      // a ball now, it rolls a little the way it is carried
      const far = Math.hypot(mx, my);
      if (this.s >= 1 && far > 1e-3) this.roll = turned(this.roll, -my / far, mx / far, 0, (ROLL * far) / (BALL.mean * NEAR));
    }
    else if (this.phase === 'back') { this.s = Math.max(0, this.s - dt / SMOOTH); if (this.s <= 0) this.end(); }
    else if (this.phase === 'fly' || this.phase === 'in') {
      this.s = Math.min(1, this.s + dt / CRUMPLE);
      this.t += dt;
      this.shift = smooth(0.08, 0.42, this.t);
      if (this.phase === 'fly') {
        const v = this.t / this.T;
        this.inside = v > this.top;
        if (v >= 1) { this.phase = 'in'; this.wait = 0; this.since = 0; this.landed = false; this.onFeel('in'); }
      } else {
        this.wait += dt;
        if (!this.landed && this.wait >= SETTLE) this.lie();
        if (this.wait > STAY && this.bin < 0.02 && this.shift >= 1) { this.onGone(this.row); this.end(); }
      }
    }
    // the bin stays a moment after a ball lands, and does not go and come back if the next row is already being picked up
    this.since += dt;
    const show = this.phase === 'held' || this.phase === 'fly' || this.since <= STAY || (this.phase === 'press' && this.bin > 0.3);
    this.bin += ((show ? 1 : 0) - this.bin) * (1 - Math.exp(-dt / 0.07));
  }
  private end() { this.row = -1; this.s = 0; this.shift = 0; this.inside = false; this.phase = 'idle'; this.onChange(-1); }
  /** the ball has come to rest: from now on it is one of those lying in the bin */
  private lie() {
    const spot = this.thrown % HOLDS;
    this.pose(); this.corners(this.rest, spot * BALLV, this.slot + 0.5, 1, 0.9 - 0.1 * spot);
    this.slots[spot] = this.slot; this.thrown++; this.lying = Math.min(HOLDS, this.thrown); this.landed = true;
    this.onRest();
  }
  /** the balls lying in the bin, into out after the paper in the hand (from corner BALLV on); returns how many corners */
  rested(out: Float32Array): number {
    out.set(this.rest.subarray(0, this.lying * BALLV * VSTRIDE), BALLV * VSTRIDE);
    return this.lying * BALLV;
  }

  /** where each point of the paper is now, into Wd; returns how far along its throw it is (0 not thrown .. 1) */
  private pose(): number {
    const { L, Wd, M } = this, e = 1 - (1 - this.s) ** 1.7;
    shape(e, L, this.sky);
    const thrown = this.phase === 'fly' || this.phase === 'in', v = thrown ? Math.min(1, this.t / this.T) : 0;
    // flat, it is in its place in the list; a ball, it is where it is held (or where it has been thrown to), turned
    // as it has rolled, larger the nearer the eye
    let bx = this.ax, by = this.ay, k = NEAR, q = this.roll;
    const g = Math.max(smooth(0.05, 0.9, e), thrown ? smooth(0, 0.12, this.t) : 0), w = smooth(0.5, 1, e);
    if (thrown) {
      bx = this.x0 + this.dx * (1 - (1 - v) ** 1.6); by = this.y0 + this.A * v + this.B * v * v; k = NEAR + (FAR - NEAR) * v ** 0.85;
      // it stops turning as it stops: no faster at the start of that than it came in
      const spin = (TURN * 0.9) / this.T, a = this.phase === 'fly' ? TURN * v ** 0.9 : TURN + spin * 0.06 * (1 - Math.exp(-this.wait / 0.06));
      q = turned(q, this.ux, this.uy, this.uz, a);
    } else if (w < 1) { const f = q[3] < 0 ? -w : w; q = turned([q[0] * f, q[1] * f, q[2] * f, 1 + (Math.abs(q[3]) - 1) * w], 1, 0, 0, 0); }   // put back, it turns the right way up again
    matrix(q, M);
    const cx = this.w / 2, cy = TOP + this.row * ROW + ROW / 2, sx = this.w / SHEET.w;
    for (let i = 0; i < NP; i++) {
      const lx = L[3 * i], ly = L[3 * i + 1], lz = L[3 * i + 2], qx = lx - BALL.x, qy = ly - BALL.y, qz = lz - BALL.z;
      const fx = cx + lx * sx, fy = cy + ly;
      Wd[3 * i] = fx + (bx + (M[0] * qx + M[1] * qy + M[2] * qz) * k - fx) * g;
      Wd[3 * i + 1] = fy + (by + (M[3] * qx + M[4] * qy + M[5] * qz) * k - fy) * g;
      Wd[3 * i + 2] = lz + (BALL.z + (M[6] * qx + M[7] * qy + M[8] * qz) * k - lz) * g;
    }
    return v;
  }
  /** the paper as it is in Wd, as triangles: VSTRIDE floats a corner into out from corner `at`. slot: where its
   *  picture is (and a half more if it is in the bin); dim: how much of its light is left; deep: how far from the eye */
  private corners(out: Float32Array, at: number, slot: number, dim: number, deep: number) {
    const { Wd, sky } = this;
    let n = at;
    for (let t = 0; t < NT; t++) {
      const ia = TRIS[3 * t], ib = TRIS[3 * t + 1], ic = TRIS[3 * t + 2];
      const ax = Wd[3 * ia], ay = Wd[3 * ia + 1], az = Wd[3 * ia + 2];
      const e1x = Wd[3 * ib] - ax, e1y = Wd[3 * ib + 1] - ay, e1z = Wd[3 * ib + 2] - az;
      const e2x = Wd[3 * ic] - ax, e2y = Wd[3 * ic + 1] - ay, e2z = Wd[3 * ic + 2] - az;
      let nx = e1y * e2z - e1z * e2y, ny = e1z * e2x - e1x * e2z, nz = e1x * e2y - e1y * e2x;
      const len = Math.hypot(nx, ny, nz) || 1, side = nz >= 0 ? 1 : -1, back = side > 0 ? 0 : 1;
      nx *= side / len; ny *= side / len; nz *= side / len;                // the face's normal, turned towards the eye
      for (let c = 0; c < 3; c++) {
        const i = c === 0 ? ia : c === 1 ? ib : ic, o = n++ * VSTRIDE;
        out[o] = Wd[3 * i]; out[o + 1] = Wd[3 * i + 1]; out[o + 2] = Math.max(0.01, Math.min(0.99, deep - Wd[3 * i + 2] / 900)); out[o + 3] = sky[2 * i + back];
        out[o + 4] = UV[2 * i]; out[o + 5] = UV[2 * i + 1]; out[o + 6] = side; out[o + 7] = slot;
        out[o + 8] = nx; out[o + 9] = ny; out[o + 10] = nz; out[o + 11] = dim;
      }
    }
  }

  /** the paper in the hand as triangles: VSTRIDE floats a corner into out; returns how many corners */
  mesh(out: Float32Array): number {
    const sh = this.shade;
    if (this.row < 0 || (this.phase === 'in' && this.landed)) { sh[6] = 0; return 0; }
    const v = this.pose(), { Wd } = this, e = 1 - (1 - this.s) ** 1.7;
    let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
    for (let i = 0; i < NP; i++) {
      const x = Wd[3 * i], y = Wd[3 * i + 1];
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
    }
    // going into the bin, it is as far from the eye as the place it will lie in: behind what lies nearer
    this.corners(out, 0, this.slot, 1, this.inside ? 0.95 - 0.1 * (this.thrown % HOLDS) : 0.5);
    // its shadow: under it and a little down and to the right; thrown, it is far above the list and the shadow goes
    const hx = (x1 - x0) / 2, hy = (y1 - y0) / 2, thrown = this.phase === 'fly' || this.phase === 'in', lift = thrown ? 1 : smooth(0, 0.45, e);
    sh[0] = (x0 + x1) / 2 + 5 * lift * (1 + 3 * v); sh[1] = (y0 + y1) / 2 + 10 * lift * (1 + 3.5 * v);
    sh[2] = hx * 0.94; sh[3] = hy * 0.9; sh[4] = Math.min(hx, hy) * smooth(0.25, 0.85, e);
    sh[5] = 3 + 10 * lift + 26 * v; sh[6] = 0.24 * lift * (1 - smooth(0.3, 0.8, v));
    return BALLV;
  }
}
