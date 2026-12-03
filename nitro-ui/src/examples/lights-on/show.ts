// What the lights do over time. Before the cord is pulled the string never rests and never repeats itself: single bulbs
// glow and fade, a run of the string sputters, the star glints, now and then the whole string breathes. A pull clicks the
// switch: the string catches (two blinks), a beat of dark, then it comes on from the bottom up, deep amber to warm white;
// the garland follows from the cord's side, and the star last. Pull again and it all goes out, and the twinkle resumes.
import type { Scene } from './scene';

export const AMBER = [1.0, 0.4, 0.09], WHITE = [1.0, 0.88, 0.68];
const STUT: [number, number][] = [[0, 0.62], [0.05, 0.03], [0.13, 0.85], [0.18, 0.1], [0.27, 0], [0.3, 0]];
const sm = (u: number) => { const v = Math.min(1, Math.max(0, u)); return v * v * (3 - 2 * v); };
const U = (a: number, b: number) => a + (b - a) * Math.random();

type Mode = 'dark' | 'stutter' | 'surge' | 'off';
type Run = { t0: number; ids: number[]; pulses: [number, number, number][] };

export class Show {
  lev: Float32Array; glev: Float32Array; SL = 0; L = 0; t = 0;
  private mode: Mode = 'dark'; private tm = 0;
  private tw: { i: number; t0: number; d: number; p: number }[] = [];
  private twAcc = 0; private cum: Float32Array;
  private runs: Run[] = []; private nextRun = 0.45; private nextStar = 1.2; private nextBreath = 2.6;
  private starGlint: [number, number, number] | null = null; private breath: number | null = null;
  private twP: Float32Array; private twF: Float32Array; private twOn: Uint8Array;
  private bulbTarget: Float32Array; private garlandTarget: Float32Array;

  constructor(private S: Scene) {
    this.lev = new Float32Array(S.NBUL); this.glev = new Float32Array(S.NS - S.NBUL);
    this.bulbTarget = new Float32Array(S.NBUL); this.garlandTarget = new Float32Array(this.glev.length);
    this.cum = new Float32Array(S.NBUL); let acc = 0;
    for (let i = 0; i < S.NBUL; i++) { acc += Math.max(0.05, 0.25 + S.front[i]); this.cum[i] = acc; }
    this.twP = new Float32Array(S.NBUL).map(() => U(2, 4)); this.twF = new Float32Array(S.NBUL).map(() => U(0, 2 * Math.PI));
    this.twOn = new Uint8Array(S.NBUL).map(() => (Math.random() < 0.12 ? 1 : 0));
  }

  get lit() { return this.mode === 'stutter' || this.mode === 'surge'; }
  /** the switch clicked: on if it was off, off if it was on */
  click() {
    if (this.mode === 'dark' || this.mode === 'off') { this.mode = 'stutter'; this.tm = 0; this.L = 0; }
    else { this.mode = 'off'; this.tm = 0; }
  }

  private pick() {   // a bulb, more often one facing us
    const r = Math.random() * this.cum[this.cum.length - 1];
    let lo = 0, hi = this.cum.length - 1;
    while (lo < hi) { const m = (lo + hi) >> 1; if (this.cum[m] < r) lo = m + 1; else hi = m; }
    return lo;
  }

  step(dt: number) {
    for (let left = dt; left > 1e-6; left -= 1 / 240) this.sub(Math.min(left, 1 / 240));
  }

  private sub(dt: number) {
    const S = this.S, bw = S.bw, nb = S.NBUL;
    this.t += dt; this.tm += dt; const t = this.t;
    const tl = this.bulbTarget, gt = this.garlandTarget;
    tl.fill(0); gt.fill(0);
    let st = 0, tauS = 0.05;
    if (this.mode === 'dark' || (this.mode === 'off' && this.tm > 1.2)) {
      if (this.mode === 'off') this.mode = 'dark';
      // single bulbs, about 27 a second
      this.twAcc += 27 * dt;
      while (this.twAcc >= 1) { this.twAcc -= 1; this.tw.push({ i: this.pick(), t0: t, d: U(0.15, 0.45), p: U(0.15, 0.32) }); }
      this.tw = this.tw.filter((e) => t < e.t0 + e.d);
      for (const e of this.tw) { const u = (t - e.t0) / e.d, v = e.p * Math.sin(Math.PI * u) ** 2 * bw[e.i]; if (v > tl[e.i]) tl[e.i] = v; }
      // a run of the string sputters, every 1.6 to 2.8 s
      if (t >= this.nextRun && S.runs.length) {
        const pulses: [number, number, number][] = []; let o = 0;
        for (let k = 0, n = 3 + Math.floor(Math.random() * 3); k < n; k++) { const d = U(0.03, 0.09); pulses.push([o, d, U(0.1, 0.2)]); o += d + U(0.03, 0.11); }
        this.runs.push({ t0: t, ids: S.runs[Math.floor(Math.random() * S.runs.length)], pulses });
        this.nextRun = t + U(1.6, 2.8);
      }
      this.runs = this.runs.filter((r) => t < r.t0 + 1.0);
      for (const r of this.runs) for (const [s, d, lv] of r.pulses) if (t >= r.t0 + s && t < r.t0 + s + d) for (const i of r.ids) tl[i] = Math.max(tl[i], lv * bw[i]);
      // the star glints, the whole string breathes
      if (t >= this.nextStar) { this.starGlint = [t, 0.22, U(0.04, 0.07)]; this.nextStar = t + U(3.2, 4.6); }
      if (this.starGlint && t < this.starGlint[0] + this.starGlint[1]) st = this.starGlint[2];
      if (t >= this.nextBreath) { this.breath = t; this.nextBreath = t + U(4.5, 6); }
      if (this.breath !== null) {
        const u = t - this.breath, lv = u < 0.1 ? 0.03 : u > 0.16 && u < 0.22 ? 0.02 : 0;
        if (lv > 0) for (let i = 0; i < nb; i++) tl[i] = Math.max(tl[i], lv * bw[i]);
      }
      this.L = 0;
    } else if (this.mode === 'stutter') {
      let pulse = STUT.length - 1;
      while (STUT[pulse][0] > this.tm) pulse--;
      const pw = STUT[pulse][1];
      for (let i = 0; i < nb; i++) tl[i] = pw * 0.55 * bw[i];
      if (this.tm >= STUT[STUT.length - 1][0]) { this.mode = 'surge'; this.tm = 0; }
    } else if (this.mode === 'surge') {
      const Lt = sm((this.tm + 0.25) / 1.25);
      this.L += (Lt - this.L) * (1 - Math.exp(-dt / (Lt > this.L ? 0.22 : 0.18)));
      const L = this.L, dim = 0.3 + 0.7 * Math.pow(L, 1.6);
      for (let i = 0; i < nb; i++) {
        const a = Math.min(1, Math.max(0, (L - 0.5 * S.bh[i]) / 0.5));
        let v = a * a * (3 - 2 * a) * dim * bw[i];
        if (L > 0.95 && this.twOn[i]) v *= 1 + 0.14 * Math.sin((2 * Math.PI * t) / this.twP[i] + this.twF[i]);
        tl[i] = v;
      }
      for (let g = 0; g < gt.length; g++) gt[g] = sm((L - 0.55 - 0.012 * S.grank[g]) / 0.1);
      st = L >= 0.9 ? 1 : 0; tauS = 0.32;
    } else {   // off: everything cools
      this.L += (0 - this.L) * (1 - Math.exp(-dt / 0.18)); tauS = 0.18;
    }
    const kOn = 1 - Math.exp(-dt / 0.025), kOff = 1 - Math.exp(-dt / 0.05);   // a filament warms faster than it cools
    for (let i = 0; i < nb; i++) this.lev[i] += (tl[i] - this.lev[i]) * (tl[i] > this.lev[i] ? kOn : kOff);
    for (let g = 0; g < this.glev.length; g++) this.glev[g] += (gt[g] - this.glev[g]) * (gt[g] > this.glev[g] ? kOn : kOff);
    this.SL += (st - this.SL) * (1 - Math.exp(-dt / tauS));
  }
}

export function tint(level: number, out: number[] | Float32Array, o = 0) {
  const k = Math.pow(Math.min(1, Math.max(0, level)), 0.75);
  out[o] = AMBER[0] * (1 - k) + WHITE[0] * k; out[o + 1] = AMBER[1] * (1 - k) + WHITE[1] * k; out[o + 2] = AMBER[2] * (1 - k) + WHITE[2] * k;
}
