// The pen: follows the typed name at a steady writing speed, hands the nib stamps of each frame to Skia, and keeps the
// last stretch it drew (with the time it passed there) for the wet sheen, which dries behind it.
import { buildWriting, dotsDownAt, naturalWidth, penAt, prefixEnd, stampsBetween, strokeAt, X0, type Writing } from './strokes';
import { TRAIL_N } from './shaders';

export const SPEED = 90;          // mm/s
export const DRY = 0.16;          // s: the fresh ink's gloss fades with this time constant
const STEP = 1.0;                 // mm between trail samples
const MAX_X = 79.0;               // mm: the name stays left of this (the card is 85.6 wide)

type Sample = { x: number; y: number; t: number; ok: boolean };

export class Writer {
  text = '';
  w: Writing = buildWriting('', new Set());
  v = 0;                           // the pen's arc position (mm along the name's strokes)
  drawn = -1;                      // stamped up to here
  scale = 1;
  dots = new Set<number>();
  stamps: number[] = [];           // [x, y, r] mm, to draw this frame
  clear = false;                   // the ink must be wiped before this frame's stamps
  tip: [number, number] = [X0, 45.5];
  down = 0;                        // the pen on the card (0..1), for the glint at the nib
  private trail: Sample[] = [];
  private lastMove = -1e9;
  private lastSid = -2;

  get writing() { return this.v < this.w.L - 1e-6; }
  get finished() { return !this.writing; }

  setText(t: string) {
    if (t === this.text) return;
    const s = Math.min(1, (MAX_X - X0) / Math.max(naturalWidth(t), 1e-3));
    if (t.startsWith(this.text) && Math.abs(s - this.scale) < 1e-4) {
      dotsDownAt(this.w, this.v, this.dots);      // a dot already on the card stays where it is
      this.w = buildWriting(t, this.dots, s);
    } else {
      // not just more letters (or the letters had to get smaller): keep what still holds, redraw it at once
      let n = 0;
      while (n < t.length && n < this.text.length && t[n] === this.text[n]) n++;
      for (const ci of [...this.dots]) if (ci >= n) this.dots.delete(ci);
      const vOld = (this.v * s) / this.scale;
      this.scale = s;
      this.w = buildWriting(t, this.dots, s);
      this.v = Math.min(prefixEnd(this.w, n), vOld, this.w.L);
      this.clear = true; this.stamps.length = 0;
      stampsBetween(this.w, -1, this.v, this.stamps);
      this.drawn = this.v;
      this.trail.length = 0; this.lastSid = -2;
    }
    this.text = t;
  }

  /** advance the pen by dt; now = clock (s) */
  step(dt: number, now: number) {
    const L = this.w.L;
    if (this.v < L) {
      const v0 = this.v, v1 = Math.min(L, v0 + SPEED * dt);
      stampsBetween(this.w, this.drawn, v1, this.stamps);
      this.drawn = v1;
      for (let q = Math.floor(v0 / STEP + 1) * STEP; q <= v1; q += STEP) {
        const sid = strokeAt(this.w, q);
        const tq = now - (v1 - q) / SPEED;
        if (sid < 0) { this.push({ x: 0, y: 0, t: tq, ok: false }); this.lastSid = -1; continue; }
        if (sid !== this.lastSid && this.lastSid !== -2) this.push({ x: 0, y: 0, t: tq, ok: false });
        this.lastSid = sid;
        const p = penAt(this.w, q)!;
        this.push({ x: p[0], y: p[1], t: tq, ok: true });
      }
      this.v = v1;
      const p = penAt(this.w, v1);
      if (p) this.tip = p;
      this.lastMove = now;
    }
    const idle = now - this.lastMove;
    this.down = idle < 0.08 ? Math.min(1, this.down + dt / 0.06) : Math.max(0, this.down - dt / 0.25);
  }

  private push(s: Sample) { this.trail.push(s); if (this.trail.length > TRAIL_N) this.trail.shift(); }

  /** fills trail (TRAIL_N x vec4: x, y, age, valid), newest first; true while some of it is still wet */
  fillTrail(out: Float32Array, now: number) {
    out.fill(0);
    let wet = false;
    for (let k = 0; k < this.trail.length; k++) {
      const s = this.trail[this.trail.length - 1 - k];
      const age = now - s.t;
      if (!s.ok || age > DRY * 7) continue;
      out[k * 4] = s.x; out[k * 4 + 1] = s.y; out[k * 4 + 2] = Math.max(0, age); out[k * 4 + 3] = 1;
      wet = true;
    }
    return wet;
  }

  /** what this frame changes in the ink; resets it */
  take() { const r = { clear: this.clear, stamps: this.stamps }; this.clear = false; this.stamps = []; return r; }
}
