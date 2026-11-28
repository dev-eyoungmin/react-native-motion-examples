// What the bubble machine and its bubbles do (points, seconds; y down). The shader draws whatever this says.
//   machine  the button runs it while it is held and a moment after; the wand wheel turns and the fan spins up.
//            A wand coming up out of the soap carries a film; at the top of the wheel the fan blows that film into a
//            bubble (only if the fan is going)
//   bubble   it swells from the wand's size to its own as it leaves, wobbles, and drifts up on a slow, wandering
//            breeze; bubbles bump off each other and the sides. It ages: the film drains, its crown thins to black,
//            and in the end it bursts by itself
//   burst    a touch opens a hole where it lands; the hole runs right round the bubble in a moment, its rim gathering
//            the film into drops that fly off and fall
import { BODY, BUTTON, LEVEL, NB, ND, RINGS, WHEEL } from './gpu';

export type Bubble = {
  x: number; y: number; vx: number; vy: number; r: number; r0: number; R: number;
  born: number; life: number; seed: number; wob: number; wobT: number;
  pop: number; px: number; py: number; popDur: number;   // pop: seconds since the burst began (-1: whole)
};
export type Drop = { x: number; y: number; vx: number; vy: number; r: number; t: number; life: number; delay: number };
export type Event = 'press' | 'release' | 'burst';

const TURN = 2.4;                 // the wheel at full speed (radians a second)
const AFTER = 1.4;                // it keeps going this long after the button is let go (s)
const TOP = (3 * Math.PI) / 2;    // the top of the wheel (y down)

export class Machine {
  t = 0;
  mx = 0; my = 0;
  turn = 0.25; spin = 0; speed = 0; fan = 0; pressed = 0;
  films = Array.from({ length: RINGS }, (_, k) => (k > 2 && k < 6 ? 1 : 0));
  bubbles: Bubble[] = [];
  drops: Drop[] = [];
  events: Event[] = [];
  private holding = false; private runUntil = -1;
  private rnd: () => number;

  constructor(public W: number, public H: number, bottom: number) {
    this.place(W, H, bottom);
    let s = 1234567;
    this.rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  }
  place(W: number, H: number, bottom: number) { this.W = W; this.H = H; this.mx = W / 2; this.my = H - bottom - 26 - BODY.hh; }

  /** the button, in screen points */
  get button() { return { x: this.mx + BUTTON.x, y: this.my - BODY.hh - 4, r: BUTTON.r }; }
  onButton(x: number, y: number) { const b = this.button; return Math.hypot(x - b.x, y - b.y) < b.r + 14 && y < this.my - BODY.hh + 10; }
  press() { if (!this.holding) { this.holding = true; this.events.push('press'); } }
  release() { if (this.holding) { this.holding = false; this.runUntil = this.t + AFTER; this.events.push('release'); } }

  /** the bubble under a point, newest first (the one drawn on top) */
  at(x: number, y: number): Bubble | null {
    for (let i = this.bubbles.length - 1; i >= 0; i--) {
      const b = this.bubbles[i];
      if (b.pop < 0 && Math.hypot(x - b.x, y - b.y) < b.r * 1.02) return b;
    }
    return null;
  }
  /** burst every bubble the finger crossed between two touch events, where it crossed it (fast swipes skip none) */
  sweep(x0: number, y0: number, x1: number, y1: number) {
    const dx = x1 - x0, dy = y1 - y0, l2 = dx * dx + dy * dy || 1;
    for (const b of this.bubbles) {
      if (b.pop >= 0) continue;
      const t = Math.min(1, Math.max(0, ((b.x - x0) * dx + (b.y - y0) * dy) / l2)), px = x0 + dx * t, py = y0 + dy * t;
      if (Math.hypot(px - b.x, py - b.y) < b.r * 1.02) this.burst(b, px, py);
    }
  }
  /** burst a bubble where it is touched (or at its crown, when it gives out by itself) */
  burst(b: Bubble, x: number, y: number) {
    if (b.pop >= 0) return;
    let qx = (x - b.x) / b.r, qy = (y - b.y) / b.r;
    const l = Math.hypot(qx, qy);
    if (l > 0.96) { qx *= 0.96 / l; qy *= 0.96 / l; }
    b.pop = 0; b.px = qx; b.py = qy;
    b.popDur = 0.085 + b.r * 0.0013;
    const pz = Math.sqrt(Math.max(1 - qx * qx - qy * qy, 0));
    // drops: most from the outline (where the rim is seen edge-on), some from the near side; each appears when the
    // rim gets to it and flies on away from where the hole began
    const n = Math.min(ND, Math.round(12 + b.r * 0.5));
    for (let k = 0; k < n && this.drops.length < ND; k++) {
      const onEdge = this.rnd() < 0.72;
      let sx: number, sy: number, sz: number;
      if (onEdge) { const a = this.rnd() * Math.PI * 2; sx = Math.cos(a); sy = Math.sin(a); sz = 0; }
      else { const a = this.rnd() * Math.PI * 2, rr = Math.sqrt(this.rnd()) * 0.95; sx = Math.cos(a) * rr; sy = Math.sin(a) * rr; sz = Math.sqrt(1 - rr * rr); }
      const reach = Math.acos(Math.max(-1, Math.min(1, sx * qx + sy * qy + sz * pz))) / Math.PI;
      // away from the start of the hole, across the sphere, seen on the screen
      let dx = sx - qx * (sx * qx + sy * qy + sz * pz), dy = sy - qy * (sx * qx + sy * qy + sz * pz);
      const dl = Math.hypot(dx, dy) || 1; dx /= dl; dy /= dl;
      const sp = (onEdge ? 70 : 40) + this.rnd() * 170;
      const ox = onEdge ? sx * 0.6 : 0, oy = onEdge ? sy * 0.6 : 0;
      this.drops.push({
        x: b.x + sx * b.r, y: b.y + sy * b.r,
        vx: b.vx + (dx + ox) * sp + (this.rnd() - 0.5) * 40, vy: b.vy + (dy + oy) * sp + (this.rnd() - 0.5) * 40,
        r: 0.45 + this.rnd() * 0.7, t: 0, life: 0.35 + this.rnd() * 0.45, delay: reach * b.popDur,
      });
    }
    this.events.push('burst');
  }

  step(dt: number) {
    this.t += dt;
    const running = this.holding || this.t < this.runUntil;
    this.pressed += ((this.holding ? 1 : 0) - this.pressed) * (1 - Math.exp(-dt / 0.035));
    this.speed += ((running ? 1 : 0) - this.speed) * (1 - Math.exp(-dt / (running ? 0.25 : 0.5)));
    this.fan += ((running ? 1 : 0) - this.fan) * (1 - Math.exp(-dt / 0.3));
    this.spin += this.fan * 32 * dt;
    // the wheel: wands take up film in the soap, and give it to the fan at the top
    const prev = this.turn;
    this.turn += this.speed * TURN * dt;
    const wcx = this.mx + WHEEL.x, wcy = this.my + WHEEL.y;
    for (let k = 0; k < RINGS; k++) {
      const off = (k * 2 * Math.PI) / RINGS;
      const a0 = (((prev + off) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
      const a1 = a0 + (this.turn - prev);
      if (Math.sin(a1) * WHEEL.R > LEVEL + 4) this.films[k] = 1;                // in the soap
      if (a0 < TOP && a1 >= TOP && this.films[k] > 0.5 && this.fan > 0.55) {
        this.films[k] = 0;
        this.spawn(wcx + Math.cos(a1) * WHEEL.R, wcy + Math.sin(a1) * WHEEL.R);
      }
    }
    // the bubbles
    const bs = this.bubbles;
    for (const b of bs) {
      if (b.pop >= 0) { b.pop += dt; continue; }
      const age = this.t - b.born;
      b.r = b.R + (b.r0 - b.R) * Math.exp(-age / 0.12);                      // swells as the fan fills it
      const breeze = 16 * Math.sin(this.t * 0.31 + b.y * 0.011 + b.seed) + 9 * Math.sin(this.t * 0.73 + b.seed * 2.1);
      const rise = -(38 + 22 * Math.sin(b.seed * 3.7));
      const k = 1 - Math.exp(-dt * (age < 0.6 ? 0.9 : 1.3));
      b.vx += (breeze - b.vx) * k; b.vy += (rise - b.vy) * k;
      b.x += b.vx * dt; b.y += b.vy * dt;
      if (b.x < b.r) { b.x = b.r; b.vx = Math.abs(b.vx) * 0.5; this.bump(b); }
      if (b.x > this.W - b.r) { b.x = this.W - b.r; b.vx = -Math.abs(b.vx) * 0.5; this.bump(b); }
      if (age > b.life) this.burst(b, b.x + (this.rnd() - 0.5) * b.r * 0.3, b.y - b.r * 0.8);   // it gives out at its thin crown
    }
    // they bump off one another
    for (let i = 0; i < bs.length; i++) for (let j = i + 1; j < bs.length; j++) {
      const a = bs[i], c = bs[j];
      if (a.pop >= 0 || c.pop >= 0) continue;
      const dx = c.x - a.x, dy = c.y - a.y, dist = Math.hypot(dx, dy), min = a.r + c.r;
      if (dist < min && dist > 0.01) {
        const nx = dx / dist, ny = dy / dist, push = (min - dist) * 0.5;
        a.x -= nx * push; a.y -= ny * push; c.x += nx * push; c.y += ny * push;
        const rel = (c.vx - a.vx) * nx + (c.vy - a.vy) * ny;
        if (rel < 0) { a.vx += nx * rel * 0.6; a.vy += ny * rel * 0.6; c.vx -= nx * rel * 0.6; c.vy -= ny * rel * 0.6; this.bump(a); this.bump(c); }
      }
    }
    let nb = 0;
    for (let i = 0; i < bs.length; i++) { const b = bs[i]; if (!(b.pop >= 0 && b.pop > b.popDur) && b.y > -b.r * 1.5) bs[nb++] = b; }
    bs.length = nb;
    // the drops fall
    for (const d of this.drops) {
      if (d.delay > 0) { d.delay -= dt; continue; }
      d.t += dt; d.vy += 1300 * dt; d.vx *= Math.exp(-dt * 1.5);
      d.x += d.vx * dt; d.y += d.vy * dt;
    }
    const ds = this.drops;
    let nd = 0;
    for (let i = 0; i < ds.length; i++) { const d = ds[i]; if (d.t < d.life && d.y < this.H + 20) ds[nd++] = d; }
    ds.length = nd;
  }

  private bump(b: Bubble) { if (this.t - b.wobT > 0.25) { b.wobT = this.t; b.wob = 0.05; } }

  private spawn(x: number, y: number) {
    if (this.bubbles.filter((b) => b.pop < 0).length >= NB - 2) {
      const old = this.bubbles.find((b) => b.pop < 0);
      if (old) this.burst(old, old.x, old.y - old.r * 0.8);
    }
    if (this.bubbles.length >= NB) return;
    const R = 13 + 31 * Math.pow(this.rnd(), 1.5);
    this.bubbles.push({
      x, y: y - WHEEL.ring * 0.4, vx: (this.rnd() - 0.5) * 90, vy: -150 - this.rnd() * 110,
      r: WHEEL.ring, r0: WHEEL.ring, R,
      born: this.t, life: 9 + this.rnd() * 8, seed: this.rnd() * 50, wob: 0.12, wobT: this.t,
      pop: -1, px: 0, py: 0, popDur: 0.1,
    });
  }

  /** a bubble's squash: along its travel (and wobbling after it is born or bumped) */
  shape(b: Bubble, o: number[]) {
    const sp = Math.hypot(b.vx, b.vy);
    const ux = sp > 1 ? b.vx / sp : 0, uy = sp > 1 ? b.vy / sp : -1;
    const since = this.t - b.wobT;
    const st = 1 + Math.min(0.06, sp * 0.00025) + b.wob * Math.exp(-since * 3.5) * Math.sin(since * 17);
    o[0] = ux; o[1] = uy; o[2] = st;
  }
}
