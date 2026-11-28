// Honey Pull physics, in design space (1080 wide, y down).
// A honey bridge joins the header's lip to the first card. Pulling the list stretches it — the volume is kept, so it
// thins in the middle and stays thick where it clings to each surface. Past the threshold it snaps: the top half springs
// back into a drop hanging from the lip (that is the loading indicator), the bottom half slumps onto the card. When
// loading ends a new card slides in and the hanging drop falls onto it.

export type HoneyEvent = 'threshold' | 'snap' | 'plop';
export type Vec3 = [number, number, number];
export type Vec4 = [number, number, number, number];
export type HoneyFrame = {
  off: number; shift: number; base: number; count: number; listTop: number; pitch: number; cardH: number;
  nodes: Vec3[];          // thread polyline: x, y, radius (radius 0 = gap between two pieces)
  hang: Vec4;             // drop hanging from the lip / falling: x, y, R, vertical stretch (R = 0: none)
  beads: Vec3[];          // small beads resting on the lip
  splats: Vec4[];         // honey on cards: x, y (screen), radius, sag
  bbox: Vec4;             // where the honey (and its shadow) can be: x0, y0, x1, y1
  glow: number;
};

export const NROWS = 12;
const START_BASE = 4, START_COUNT = 8;
const TH = 250, MAXS = 620, LOAD_OFF = 170, LOAD_T = 1.3, NN = 12, VOL = 45000, DIM = 1100;
const MAXSPLAT = 4, SPLAT_FADE = 0.5;
const smoothstep = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
/** critically damped (z=1) or bouncy spring step */
function spring(x: number, v: number, target: number, w: number, z: number, dt: number): [number, number] {
  const a = -w * w * (x - target) - 2 * z * w * v;
  v += a * dt; x += v * dt;
  return [x, v];
}
type Node = { x: number; y: number; px: number; py: number };
type Splat = { row: number; x: number; ly: number; r: number; rT: number; sag: number; fade?: number };   // fade: 1 -> 0 while dying

export class HoneySim {
  readonly listTop: number; readonly pitch = 200; readonly cardH = 180;
  t = 0; private pdt = 0;
  off = 0; private offV = 0; shift = 0; private shiftV = 0; base = START_BASE; count = START_COUNT;
  private down = false; private fx = 540; private fy = 0; private startY = 0;
  phase: 'idle' | 'drag' | 'back' | 'loading' | 'drop' = 'idle';
  private thresholdHit = false; private snapped = false; private loadT = 0;
  private ax = 540; private bx = 540; private nodes: Node[] = [];
  private hang: { x: number; y: number; vx: number; vy: number; R: number; st: number; stV: number; falling: boolean } | null = null;
  private lower: { x: number; y: number; vy: number; R: number; row: number } | null = null;
  private splats: Splat[] = [];
  events: HoneyEvent[] = [];

  constructor(readonly W: number, readonly H: number, readonly headerB: number) { this.listTop = headerB + 30; }

  private rubber(dy: number) { dy = Math.max(0, dy); return DIM * (1 - 1 / (1 + (0.55 * dy) / DIM)); }
  private unrubber(off: number) { return (DIM / 0.55) * (1 / (1 - Math.min(off, DIM * 0.98) / DIM) - 1); }
  private cardTop(slot: number) { return this.listTop + this.off + this.shift + slot * this.pitch; }

  pointerDown(x: number, y: number) {
    this.fx = x; this.fy = y; this.down = true;
    if (this.phase === 'loading') this.startY = y - this.unrubber(this.off);   // re-anchor so the list doesn't jump
    if (this.phase !== 'idle' && this.phase !== 'back') return;
    if (this.phase === 'idle') { this.ax = clamp(x, 140, this.W - 140); this.bx = this.ax; this.nodes = []; }
    this.phase = 'drag'; this.startY = y - this.unrubber(this.off); this.thresholdHit = this.off >= TH; this.snapped = false;
  }
  pointerMove(x: number, y: number) { this.fx = x; this.fy = y; }
  pointerUp() {
    this.down = false;
    if (this.phase !== 'drag') return;
    if (this.off >= TH) { this.snap(); this.phase = 'loading'; } else this.phase = 'back';
  }

  private snap() {
    if (this.snapped) return;
    this.snapped = true; this.loadT = 0; this.events.push('snap');
    const km = Math.floor(NN * 0.5), n = this.nodes[km] ?? { x: this.ax, y: this.headerB + 40 };
    const rUp = Math.cbrt((VOL * 0.55 * 3) / (4 * Math.PI));
    this.hang = { x: n.x, y: n.y, vx: 0, vy: -260, R: rUp, st: 1.5, stV: 0, falling: false };
    this.lower = { x: n.x, y: n.y, vy: 0, R: rUp * 0.9, row: this.base };
    this.nodes = [];
  }

  step(dt: number) {
    this.t += dt; const t = this.t, W = this.W, hb = this.headerB;
    // ---- the list
    if (this.phase === 'drag' || (this.phase === 'loading' && this.down)) { this.off = this.rubber(this.fy - this.startY); this.offV = 0; }
    else { const target = this.phase === 'loading' ? LOAD_OFF : 0; [this.off, this.offV] = spring(this.off, this.offV, target, this.phase === 'loading' ? 13 : 15, 1, dt); }
    [this.shift, this.shiftV] = spring(this.shift, this.shiftV, 0, 11, 0.85, dt);
    if (this.phase === 'drag' && !this.thresholdHit && this.off >= TH) { this.thresholdHit = true; this.events.push('threshold'); }
    if (this.phase === 'drag' && this.off >= MAXS) { this.snap(); this.phase = 'loading'; }
    // ---- the bridge (drag / settling back)
    if (this.phase === 'drag' || this.phase === 'back') {
      this.ax += (clamp(this.fx, 140, W - 140) - this.ax) * (1 - Math.exp(-dt * 1.0));
      this.bx += (clamp(this.fx, 100, W - 100) - this.bx) * (1 - Math.exp(-dt * 6));
      const tx = this.ax, ty = hb + 6, bxx = this.bx, by = this.listTop + this.off + 14;
      if (this.nodes.length !== NN) this.nodes = Array.from({ length: NN }, (_, i) => { const s = i / (NN - 1), x = tx + (bxx - tx) * s, y = ty + (by - ty) * s; return { x, y, px: x, py: y }; });
      const L = Math.hypot(bxx - tx, by - ty), rest = L / (NN - 1);
      const g = 600 * dt * dt, damp = Math.pow(0.86, dt * 60), tc = this.pdt > 0 ? dt / this.pdt : 1;   // tc: variable-dt Verlet correction
      if (dt > 0) for (let i = 1; i < NN - 1; i++) { const n = this.nodes[i], vx = (n.x - n.px) * damp * tc, vy = (n.y - n.py) * damp * tc; n.px = n.x; n.py = n.y; n.x += vx; n.y += vy + g; }
      const a = this.nodes[0], b = this.nodes[NN - 1]; a.x = a.px = tx; a.y = a.py = ty; b.x = b.px = bxx; b.y = b.py = by;
      for (let it = 0; it < 6; it++) for (let i = 0; i < NN - 1; i++) {
        const p = this.nodes[i], q = this.nodes[i + 1], dx = q.x - p.x, dy = q.y - p.y, l = Math.hypot(dx, dy) || 1e-3, c = (l - rest) / l;
        const wp = i === 0 ? 0 : 0.5, wq = i + 1 === NN - 1 ? 0 : 0.5, ws = wp + wq; if (!ws) continue;
        p.x += dx * c * (wp / ws); p.y += dy * c * (wp / ws); q.x -= dx * c * (wq / ws); q.y -= dy * c * (wq / ws);
      }
      if (this.phase === 'back' && this.off < 3) { this.phase = 'idle'; this.nodes = []; }
    }
    if (dt > 0) this.pdt = dt;   // a zero-length frame keeps the last step (and the rope its momentum)
    // ---- after the snap: top half springs back into a hanging drop, bottom half slumps onto the card
    const hg = this.hang;
    if (hg && !hg.falling) {
      hg.R += (30 - hg.R) * (1 - Math.exp(-dt * 1.1));                         // honey keeps flowing from the lip
      const tx = this.ax + 6 * Math.sin(t * 4.2), ty = hb + 14 + hg.R * 1.15;
      [hg.x, hg.vx] = spring(hg.x, hg.vx, tx, 9, 0.35, dt); [hg.y, hg.vy] = spring(hg.y, hg.vy, ty, 12, 0.32, dt);
      [hg.st, hg.stV] = spring(hg.st, hg.stV, 1.08 + 0.05 * Math.sin(t * 6), 16, 0.25, dt);
      if (this.phase === 'loading' && !this.down) this.loadT += dt;
      if (this.phase === 'loading' && this.loadT >= LOAD_T) {
        // done: a new card slides in under the header, the drop lets go of the lip
        this.base = (this.base - 1 + NROWS) % NROWS; this.count = Math.min(NROWS, this.count + 1);
        this.shift -= this.pitch; hg.falling = true; hg.vy = 60; this.phase = 'drop';
      }
    }
    if (hg && hg.falling) {
      hg.vy += 2400 * dt; hg.y += hg.vy * dt; hg.x += (this.ax - hg.x) * (1 - Math.pow(0.9, dt * 60));
      hg.st = 1 + Math.min(hg.vy / 1600, 0.55);
      const land = this.cardTop(0) + 70;
      if (hg.y + hg.R >= land) {
        this.addSplat({ row: this.base, x: hg.x, ly: 70 - hg.R * 0.3, r: hg.R * 1.2, rT: hg.R * 2.5, sag: 0 });
        this.hang = null; this.events.push('plop');
      }
    }
    const lw = this.lower;
    if (lw) {
      const slot = (lw.row - this.base + NROWS) % NROWS, ty = this.cardTop(slot) + 30;
      lw.vy += 2600 * dt; lw.y += lw.vy * dt; lw.x += (this.bx - lw.x) * (1 - Math.exp(-dt * 10));
      if (lw.y >= ty) { this.addSplat({ row: lw.row, x: lw.x, ly: 30, r: lw.R * 1.25, rT: lw.R * 2.5, sag: 0 }); this.lower = null; }
    }
    if (this.phase === 'drop' && !this.hang && Math.abs(this.shift) < 2 && this.off < 2) this.phase = 'idle';
    for (const s of this.splats) if (s.fade !== undefined) s.fade -= dt / SPLAT_FADE;
    this.splats = this.splats.filter((s) => s.fade === undefined || s.fade > 0);
    for (const s of this.splats) { s.r += (s.rT - s.r) * (1 - Math.exp(-dt * 3.5)); s.sag = Math.min(46, s.sag + dt * 5); }
  }
  private addSplat(s: Splat) {
    this.splats.push(s);
    const live = this.splats.filter((q) => q.fade === undefined);
    for (let i = 0; i < live.length - MAXSPLAT; i++) live[i].fade = 1;   // oldest fade out instead of popping
  }

  frame(): HoneyFrame {
    const hb = this.headerB, W = this.W, t = this.t;
    const nodes: Vec3[] = [];
    const prof = (s: number, rMid: number) => Math.min(30, rMid * (1 + 1.2 * Math.exp(-s * 5) + 1.5 * Math.exp(-(1 - s) * 4)));
    if (this.nodes.length === NN) {
      const L = Math.hypot(this.nodes[NN - 1].x - this.nodes[0].x, this.nodes[NN - 1].y - this.nodes[0].y);
      const rMid = clamp(Math.sqrt(VOL / (Math.PI * Math.max(L, 8))), 2.2, 18);
      const th = smoothstep(0, 40, this.off);   // thin the tube to nothing as the list meets the lip
      this.nodes.forEach((n, i) => nodes.push([n.x, n.y, prof(i / (NN - 1), rMid) * th]));
    }
    const hg = this.hang;
    if (hg && !hg.falling) {   // the thin neck from the lip down to the hanging drop
      const top: Vec3 = [this.ax, hb + 6, 12], end: Vec3 = [hg.x, hg.y - hg.R * 0.7, Math.max(2.5, hg.R * 0.3)];
      if (nodes.length) nodes.push([0, 0, 0]);
      for (let i = 0; i < 4; i++) { const s = i / 3; nodes.push([top[0] + (end[0] - top[0]) * s, top[1] + (end[1] - top[1]) * s, top[2] + (end[2] - top[2]) * s * (1 - 0.35 * Math.sin(Math.PI * s))]); }
    }
    const lw = this.lower;
    if (lw) {                  // the bottom half on its way down to the card
      if (nodes.length) nodes.push([0, 0, 0]);
      nodes.push([lw.x, lw.y - lw.R * 1.6, 2.5], [lw.x, lw.y, lw.R]);
    }
    const beads: Vec3[] = [230, 600, 880].map((x, i) => { const r = 13 + 4 * Math.sin(t * 0.45 + i * 2.1); return [x, hb + 6 + r * 0.95, r]; });
    const splats: Vec4[] = [];
    for (const s of this.splats) {
      const slot = (s.row - this.base + NROWS) % NROWS; if (slot >= this.count) continue;
      const f = s.fade === undefined ? 1 : s.fade * s.fade * (3 - 2 * s.fade);
      splats.push([s.x, this.cardTop(slot) + s.ly, s.r * f, s.sag * f]);
    }
    // bbox: lip band + everything honey, padded for the shadow
    let x0 = 0, y0 = hb - 30, x1 = W, y1 = hb + 60;
    const grow = (x: number, y: number, r: number) => { x0 = Math.min(x0, x - r); y0 = Math.min(y0, y - r); x1 = Math.max(x1, x + r); y1 = Math.max(y1, y + r); };
    for (const n of nodes) if (n[2] > 0) grow(n[0], n[1], n[2] + 40);
    if (hg) grow(hg.x, hg.y, hg.R * 1.8 + 44);
    for (const s of splats) grow(s[0], s[1] + s[3], s[2] * 1.5 + s[3] + 44);
    return {
      off: this.off, shift: this.shift, base: this.base, count: this.count, listTop: this.listTop, pitch: this.pitch, cardH: this.cardH,
      nodes, hang: hg ? [hg.x, hg.y, hg.R, hg.st] : [0, 0, 0, 1], beads, splats, bbox: [x0, y0, x1 + 40, y1 + 40],
      glow: this.phase === 'loading' ? 0.5 + 0.5 * Math.sin(t * 5) : 0,
    };
  }
}
