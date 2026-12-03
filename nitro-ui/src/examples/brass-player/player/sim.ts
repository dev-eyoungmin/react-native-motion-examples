// Brass Player sim. One state drives everything: the angle of the cylinder. Play latches a push button; the cylinder
// spins up like a flywheel; a pin that reaches a key lifts it and lets it go; the key rings (a swing you can follow
// plus, on steel, a blur) and the same event plays the note. Dragging the cylinder turns it by hand, in both
// directions. Pressing a button wears its paint where the finger lands (themes that wear). The theme decides how
// many keys there are and what they play.
import { LAYOUT } from './layout.gen';
import { DTH } from './song';
import type { Theme } from './themes';

const C = LAYOUT.cyl, CB = LAYOUT.comb;
export const MAXN = 12;
const LATCH = 0.62;                                   // how deep a latched button sits (1 = bottomed out)
const START = 84;                                     // the demo opens 1:24 into the song
const ROT0 = -1.6 * DTH;                              // ... with the first pin of the loop just short of its key

export type Ev = { t: number; k: 'press' | 'latch' | 'unlatch' | 'tap' | 'pluck'; i: number; v: number };
type Tooth = { a0: number; t0: number; lift: number; f: number; tau: number };
type Btn = { k: string; x: number; y: number; r: number; latch: boolean; depth: number; vel: number; held: boolean; latched: boolean; use: number };
type Note = { x: number; y: number; vx: number; vy: number; a: number; va: number; age: number; life: number; i: number; u: number; sc: number };
export type Frame = {
  rot: number; tilt: [number, number]; progress: number; awake: number;
  teeth: [number, number, number][];                  // tip lift (px, + up), blur amplitude, ringing energy 0..1
  btns: [number, number, number, number, number][];   // x, y, r, depth, use
  notes: [number, number, number, number, number, number, number][];   // x, y, angle, scale, key index, position on the comb 0..1, alpha
  tap: [number, number, number];
};

const back = (x: number) => 1 + 2.2 * (x - 1) ** 3 + 1.2 * (x - 1) ** 2;      // overshoot on the way in

export class PlayerSim {
  t = 0; rot = ROT0; omega = 0; playing = false; awake = 0;
  wearRate = 1 / 12000;                               // paint lost per press (the demo can exaggerate it)
  showNotes = true;
  tilt: [number, number] = [0, 0]; tiltTo: [number, number] = [0, 0];
  events: Ev[] = [];
  readonly nt: number; readonly pitch: number; readonly omega0: number;      // keys, key pitch (px), playing speed (rad/s)
  teeth: Tooth[];
  btns: Btn[];
  notes: Note[] = [];
  tap = { x: 0, y: 0, a: 0, down: false };
  private drag: { y: number; d: number; acc: number; idle: number } | null = null;
  private seed = 7;
  private rnd() { this.seed = (this.seed * 16807) % 2147483647; return this.seed / 2147483647; }

  constructor(readonly theme: Theme) {
    const nt = (this.nt = theme.tune.teeth.length);
    this.omega0 = DTH / theme.tune.step;
    this.pitch = (CB.x1 - CB.x0 - 2 * (CB.tx0 - CB.x0)) / nt;
    const u = (i: number) => (nt > 1 ? i / (nt - 1) : 0);
    this.teeth = Array.from({ length: nt }, (_, i) => ({ a0: 0, t0: -99, lift: 0, f: theme.f[0] + (theme.f[1] - theme.f[0]) * u(i), tau: theme.tau[0] + (theme.tau[1] - theme.tau[0]) * u(i) }));
    this.btns = LAYOUT.btns.map((b) => ({ k: b.k, x: b.x, y: b.y, r: b.r, latch: b.latch, depth: 0, vel: 0, held: false, latched: false, use: theme.wear ? b.use * LAYOUT.age : 0 }));
  }
  private pinsAt(step: number) { const ns = this.theme.tune.ns; return this.theme.tune.at[((step % ns) + ns) % ns]; }

  /** true if (x, y) is on the album plaque (the app switches looks there) */
  onPlaque(x: number, y: number) { const q = LAYOUT.plaque; return x > q.x0 && x < q.x1 && y > q.y0 && y < q.y1; }

  down(x: number, y: number) {
    this.tap = { x, y, a: 1, down: true };
    for (let i = 0; i < this.btns.length; i++) {
      const b = this.btns[i];
      if (Math.hypot(x - b.x, y - b.y) < b.r + 12) { b.held = true; this.events.push({ t: this.t, k: 'press', i, v: 1 }); return; }
    }
    if (x > C.x0 - 20 && x < C.x1 + 20 && Math.abs(y - C.cy) < C.R + 30) this.drag = { y, d: 0, acc: 0, idle: 0 };
  }
  move(x: number, y: number) {
    this.tap.x = x; this.tap.y = y;
    if (this.drag && y !== this.drag.y) { this.drag.d -= (y - this.drag.y) / C.R; this.drag.y = y; }   // the front of the cylinder follows the finger
  }
  up() {
    this.tap.down = false; this.drag = null;
    for (let i = 0; i < this.btns.length; i++) {
      const b = this.btns[i];
      if (!b.held) continue;
      b.held = false; if (this.theme.wear) b.use += this.wearRate;
      if (b.latch) { b.latched = !b.latched; this.playing = b.latched; this.events.push({ t: this.t, k: b.latched ? 'latch' : 'unlatch', i, v: 1 }); }
      else this.events.push({ t: this.t, k: 'tap', i, v: 1 });
    }
  }

  private pluck(i: number, dir: number, t: number) {
    const th = this.teeth[i];
    const v = Math.min(1.4, Math.max(0.35, Math.abs(this.omega) / this.omega0));
    th.a0 = dir > 0 ? Math.max(th.lift, C.lift * 0.9) : -C.lift * 0.8;
    th.t0 = t; th.lift = 0;
    this.events.push({ t, k: 'pluck', i, v });
    if (!this.showNotes) return;
    const u = this.nt > 1 ? i / (this.nt - 1) : 0;
    this.notes.push({
      x: CB.tx0 + (i + 0.5) * this.pitch, y: CB.top - 4, vx: (this.rnd() - 0.5) * 120 + (u - 0.5) * 120, vy: -(225 + this.rnd() * 85),
      a: (this.rnd() - 0.5) * 0.5, va: (this.rnd() - 0.5) * 2.4, age: 0, life: 0.62 + this.rnd() * 0.16, i, u, sc: 0.78 + this.rnd() * 0.22,
    });
    if (this.notes.length > MAXN) this.notes.shift();
  }

  step(dt: number) {
    const t0 = this.t; this.t += dt;
    for (const b of this.btns) {                                       // a sprung cap: stiff under the finger, a small bounce on the latch
      const to = b.held ? 1 : b.latched ? LATCH : 0;
      const k = b.held ? 2600 : 900, c = b.held ? 78 : 30;
      const n = 4;
      for (let s = 0; s < n; s++) { b.vel += (k * (to - b.depth) - c * b.vel) * (dt / n); b.depth += b.vel * (dt / n); }
      if (b.depth > 1) { b.depth = 1; b.vel = -b.vel * 0.15; }
    }
    const prev = this.rot;
    if (this.drag) {
      const g = this.drag; g.acc += dt; this.rot += g.d;
      if (g.d !== 0) {                                                 // a pointer delta: speed over the time since the last one
        this.omega += (g.d / Math.max(g.acc, 1e-4) - this.omega) * (1 - Math.exp(-g.acc / 0.05)); g.d = 0; g.acc = 0; g.idle = 0;
      } else if ((g.idle += dt) > 0.06) { this.omega *= Math.exp(-dt / 0.05); g.acc = dt; }   // no event for a while: the finger is held still
    } else {
      const to = this.playing ? this.omega0 : 0, tau = this.playing ? 0.16 : 0.26;
      this.omega += (to - this.omega) * (1 - Math.exp(-dt / tau));
      this.rot += this.omega * dt;
    }
    const a = prev / DTH, b = this.rot / DTH;
    if (b > a) for (let s = Math.floor(a) + 1; s <= Math.floor(b); s++) for (const i of this.pinsAt(s)) this.pluck(i, 1, t0 + (dt * (s - a)) / (b - a));
    else if (b < a) for (let s = Math.ceil(a) - 1; s >= Math.ceil(b); s--) for (const i of this.pinsAt(s)) this.pluck(i, -1, t0 + (dt * (a - s)) / (a - b));
    for (const th of this.teeth) th.lift = 0;
    for (let s = Math.floor(b) + 1; s <= Math.floor(b) + 3; s++) {     // pins that are lifting a key right now
      const top = C.cy + (C.R + C.hp) * Math.sin(-C.phiTip + (s * DTH - this.rot));
      const lift = Math.min(CB.tip0 - top, C.lift);
      if (lift > 0) for (const i of this.pinsAt(s)) this.teeth[i].lift = Math.max(this.teeth[i].lift, lift);
    }
    for (const n of this.notes) {
      n.age += dt; n.x += n.vx * dt; n.y += n.vy * dt; n.a += n.va * dt;
      const k = Math.exp(-3.4 * dt); n.vx *= k; n.vy *= k; n.va *= k;
    }
    this.notes = this.notes.filter((n) => n.age < n.life);
    if (!this.tap.down) this.tap.a = Math.max(0, this.tap.a - dt * 5);
    const kt = 1 - Math.exp(-dt / 0.08);
    this.tilt[0] += (this.tiltTo[0] - this.tilt[0]) * kt; this.tilt[1] += (this.tiltTo[1] - this.tilt[1]) * kt;
    this.awake = Math.min(1, Math.max(0, this.awake + (this.playing ? dt / 0.45 : -dt / 0.9)));     // the keys wake up when it plays
  }

  private fr: Frame | null = null;
  /** the frame's arrays are reused (the renderer reads them before the next call) */
  frame(): Frame {
    const { swing, blur } = this.theme;
    const fr = this.fr ??= { rot: 0, tilt: [0, 0], progress: 0, awake: 0, teeth: this.teeth.map(() => [0, 0, 0]), btns: this.btns.map(() => [0, 0, 0, 0, 0]), notes: [], tap: [0, 0, 0] };
    for (let i = 0; i < this.teeth.length; i++) {
      const th = this.teeth[i], o = fr.teeth[i];
      const dtp = this.t - th.t0, env = Math.exp(-dtp / th.tau);
      const free = th.a0 * env * swing * Math.cos(2 * Math.PI * th.f * dtp), bl = Math.abs(th.a0) * env * blur;
      const e = (env * Math.abs(th.a0)) / C.lift;
      if (th.lift > 0) { o[0] = th.lift + free * 0.25; o[1] = bl * 0.25; o[2] = e * 0.4; } else { o[0] = free; o[1] = bl; o[2] = e; }
    }
    const secs = LAYOUT.ruler.secs;
    const pos = (((START + (this.rot - ROT0) / this.omega0) % secs) + secs) % secs;
    for (let i = 0; i < this.btns.length; i++) { const b = this.btns[i], o = fr.btns[i]; o[0] = b.x; o[1] = b.y; o[2] = b.r; o[3] = b.depth; o[4] = b.use; }
    fr.notes.length = this.notes.length;
    for (let i = 0; i < this.notes.length; i++) {
      const n = this.notes[i], o = fr.notes[i] ??= [0, 0, 0, 0, 0, 0, 0];
      o[0] = n.x; o[1] = n.y; o[2] = n.a; o[3] = n.sc * back(Math.min(1, n.age / 0.14)); o[4] = n.i; o[5] = n.u; o[6] = 1 - Math.min(1, Math.max(0, (n.age / n.life - 0.55) / 0.45)) ** 2;
    }
    fr.rot = this.rot; fr.tilt[0] = this.tilt[0]; fr.tilt[1] = this.tilt[1]; fr.progress = pos / secs; fr.awake = this.awake;
    fr.tap[0] = this.tap.x; fr.tap[1] = this.tap.y; fr.tap[2] = this.tap.a;
    return fr;
  }
}
