// What the player is doing: which record is on, how far the list has been wound into it, how far the next record has
// come, the platter, the arm. The finger and the buttons change it here; gpu.ts and the screen only show it.
import { LISTS, NT, PARK, groove } from './music';

export type Feel = 'close' | 'open' | 'lift' | 'needle' | 'band' | 'change';
/** a turn of the record takes this long when it plays, 33 1/3 a minute: radians a second */
export const RPM = (100 / 3) * (Math.PI / 30), TURN = 1.8;
const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const inout = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
type Tween = { from: number; to: number; t: number; dur: number };
type Move = { lift?: number; r?: () => number; dur: number; end?: () => void; t?: number; l0?: number; r0?: number };

export class Player {
  pl = 0; tr = 0; time = 0; playing = false;
  /** which way the last track change went, for its title */
  dir = 1;
  /** 0 the list .. 1 the record */
  p = 0;
  /** 0 this record .. 1 the next one (-1 the one before) */
  n = 0;
  /** the platter: how far it has turned, how fast it turns (radians) */
  angle = 0; omega = 0;
  /** the arm: how far its needle is from the middle, how far it is lifted (0..1) */
  arm = PARK; lift = 1;
  /** the band that is playing: how bright, and the light that runs round it when the needle comes down */
  lit = 0; pulse = 0; sweep = 0;
  onFeel: (f: Feel) => void = () => {};
  private pt: Tween | null = null; private nt: Tween | null = null; private moves: Move[] = [];
  private held = false;                                    // the finger has the record

  get list() { return LISTS[this.pl]; }
  get track() { return this.list.tracks[this.tr]; }
  /** it plays at this speed (1: as it should) */
  get speed() { return this.p > 0.98 || this.held ? this.omega / RPM : this.playing && this.n === 0 ? 1 : 0; }
  /** the needle is in the groove (seen or, in the list, not) */
  get down() { return this.p > 0.98 ? this.lift < 0.3 && this.arm < PARK - 10 && Math.abs(this.n) < 0.02 : this.playing && Math.abs(this.n) < 0.02; }
  get still() { return !this.pt && !this.nt && this.moves.length === 0 && this.omega === 0 && this.pulse === 0 && !this.held && !(this.p > 0.98 && this.playing); }

  // ------------------------------------------------------------------------------------------- what is asked of it
  open(tr: number) {
    if (this.nt || Math.abs(this.n) > 0.01) return;
    if (tr !== this.tr || !this.playing) { this.tr = tr; this.time = 0; } this.playing = true; this.park(); this.goP(1, 1.5);
  }
  back() { this.goP(0, 1.3); }
  pick(tr: number) {
    if (tr === this.tr && this.arm < PARK - 20) return;
    const far = Math.abs(tr - this.tr);
    this.dir = tr > this.tr ? 1 : -1; this.tr = tr; this.time = 0; this.playing = true; this.lit = Math.max(this.lit, 0.4);
    this.needle(0.34 + 0.05 * far);
  }
  next() { if (this.tr < NT - 1) this.pick(this.tr + 1); else this.change(1); }
  prev() { if (this.time > 3 || this.tr === 0) { this.time = 0; this.needle(0.3); } else this.pick(this.tr - 1); }
  toggle() { this.playing = !this.playing; if (this.playing && this.p > 0.98 && !this.down && !this.moves.length && !this.nt) this.needle(0.5); }
  seek(f: number) { this.time = clamp(f) * (this.track.secs - 0.5); }
  /** the next record (1), or the one before (-1) */
  change(d: 1 | -1) { if (this.nt || this.pt || Math.abs(this.n) > 0.01) return; this.moves = []; this.goN(d, this.p > 0.5 ? 1.9 : 0.6); }

  // ------------------------------------------------------------------------------------------- the finger
  /** it drags the list up into a record, or the record down into the list */
  dragP(v: number) { this.pt = null; const was = this.p; this.p = clamp(v); this.crossed(was); }
  dropP(v: number, from: number) {
    const on = this.p + v * 0.18 > 0.5;
    if (on && from < 0.5) { this.playing = true; this.park(); }
    this.goP(on ? 1 : 0, 1.2);
  }
  /** it pulls the next record in, or the one before */
  dragN(v: number) { this.nt = null; this.moves = []; this.n = clamp(v, -1, 1); }
  dropN(v: number) { const f = this.n + v * 0.18, to = f > 0.34 ? 1 : f < -0.34 ? -1 : 0; this.goN(to, this.p > 0.5 ? 1.9 : 0.6); }
  grab() { this.held = true; }
  /** it has turned the record by da in dt seconds */
  turn(da: number, dt: number) {
    if (!this.held) return;
    this.angle += da; this.omega += (da / Math.max(dt, 0.004) - this.omega) * 0.45;
    this.time += (da / (2 * Math.PI)) * TURN;
    if (this.time < 0) { if (this.tr > 0) { this.tr--; this.dir = -1; this.time = this.track.secs - 0.2; this.onFeel('band'); } else this.time = 0; }
    else if (this.time > this.track.secs) { if (this.tr < NT - 1) { this.tr++; this.dir = 1; this.time = 0; this.onFeel('band'); } else this.time = this.track.secs - 0.2; }
  }
  /** the finger is on the record and does not move */
  rest(dt: number) { if (this.held) this.omega *= Math.exp(-dt * 30); }
  letGo() { this.held = false; }

  // ------------------------------------------------------------------------------------------- the motion
  private goP(to: number, dur: number) { this.pt = { from: this.p, to, t: 0, dur: Math.max(0.2, dur * Math.abs(to - this.p)) }; }
  private goN(to: number, dur: number) { this.nt = { from: this.n, to, t: 0, dur: Math.max(0.2, dur * Math.abs(to - this.n)) }; }
  private park() { this.arm = PARK; this.lift = 1; this.moves = []; }
  /** the arm goes to where the track is: up, across, down */
  private needle(dur: number) {
    this.onFeel('lift');
    this.moves = [{ lift: 1, dur: this.lift > 0.5 ? 0.04 : 0.15 }, { r: () => groove(this.tr, this.time / this.track.secs), dur }, { lift: 0, dur: 0.15, end: () => { this.pulse = 1; this.sweep = 0; this.onFeel('needle'); } }];
  }
  private crossed(was: number) { if (was < 0.74 && this.p >= 0.74) this.onFeel('close'); else if (was >= 0.74 && this.p < 0.74) this.onFeel('open'); }
  private changed(d: number) {
    this.pl = (this.pl + d + LISTS.length) % LISTS.length; this.n = 0; this.tr = 0; this.dir = 1; this.time = 0; this.lit = 0; this.park(); this.onFeel('change');
    // wound on over the top, it was closed at its top: half a turn from how the list closes
    if (this.p > 0.5) { this.angle = Math.PI; this.omega = 0; this.playing = true; this.needle(0.6); } else { this.angle = 0; this.omega = 0; this.playing = false; }
  }
  step(dt: number) {
    if (this.pt) {
      const q = this.pt, was = this.p; q.t += dt / q.dur; this.p = q.from + (q.to - q.from) * inout(clamp(q.t)); this.crossed(was);
      if (q.t >= 1) { this.p = q.to; this.pt = null; if (q.to === 1 && this.playing && this.arm > PARK - 20) this.needle(0.5); if (q.to === 0) { this.park(); this.angle = 0; this.omega = 0; } }
    }
    if (this.nt) {
      const q = this.nt; q.t += dt / q.dur; this.n = q.from + (q.to - q.from) * inout(clamp(q.t));
      if (q.t >= 1) { this.nt = null; this.n = 0; if (q.to !== 0) this.changed(q.to); else if (this.p > 0.98 && this.playing && !this.down) this.needle(0.4); }
    }
    const m = this.moves[0];
    if (m) {
      if (m.t === undefined) { m.t = 0; m.l0 = this.lift; m.r0 = this.arm; }
      m.t += dt / m.dur; const u = inout(clamp(m.t));
      if (m.lift !== undefined) this.lift = m.l0! + (m.lift - m.l0!) * u;
      if (m.r) this.arm = m.r0! + (m.r() - m.r0!) * u;
      if (m.t >= 1) { this.moves.shift(); m.end?.(); }
    }
    if (this.pulse > 0.01) { this.sweep += dt * 1.7; this.pulse *= Math.exp(-dt * 1.5); } else this.pulse = 0;
    const on = this.p > 0.9 && !this.nt && Math.abs(this.n) < 0.02, want = on && this.playing ? RPM : 0;
    if (!this.held) {
      this.omega += (want - this.omega) * (1 - Math.exp(-dt / (want > this.omega ? 0.32 : 0.42)));
      if (want === 0 && Math.abs(this.omega) < 0.01) this.omega = 0;
      if (on) this.angle += this.omega * dt;
    }
    // whole turns are dropped only where they cannot be seen: while the list closes or opens the rings turn by the angle itself
    if (this.p === 1 && this.n === 0) { if (this.angle > Math.PI) this.angle -= 2 * Math.PI; else if (this.angle < -Math.PI) this.angle += 2 * Math.PI; }
    const down = this.down;
    this.lit += ((down && this.playing ? 1 : this.time > 0 || this.tr > 0 ? 0.7 : this.lit) - this.lit) * (1 - Math.exp(-dt * 6));
    if (this.playing && down && !this.held && !this.moves.length) {
      this.time = Math.max(0, this.time + dt * this.speed);                 // let go while it turns back, it comes to the start of the track and no farther
      if (this.time >= this.track.secs) {
        if (this.tr < NT - 1) { this.tr++; this.dir = 1; this.time = 0; this.pulse = 1; this.sweep = 0; this.onFeel('band'); }
        else if (this.p > 0.98) {                          // the last one is over: the arm goes home, and the next record comes
          this.time = this.track.secs; this.playing = false; this.onFeel('lift');
          this.moves = [{ lift: 1, dur: 0.18 }, { r: () => PARK, dur: 0.7 }, { lift: 1, dur: 0.2, end: () => this.change(1) }];
        } else { this.tr = 0; this.time = 0; }
      }
    }
    if (this.p > 0.98 && down && !this.moves.length) this.arm += (groove(this.tr, clamp(this.time / this.track.secs)) - this.arm) * (1 - Math.exp(-dt * 10));
  }
}
