// Jelly Keys simulation (pure TS, frame units: 1080 wide). Each key press flings its letter as jelly; the letters of
// the word you are typing gather above the field and stick together (faster typing = thicker necks); space drops the
// word into the field where it hardens into ink; backspace spits the last letter out.
import { LAYOUT } from './layout.gen';

export type SimEvent = 'key' | 'land' | 'pop';
type State = 'fly' | 'hover' | 'drop' | 'ink' | 'fall';

const G = 5200;                       // gravity, units/s²
const JEM = LAYOUT.jellyEm;           // jelly letter size in the air
const TEM = LAYOUT.textEm;            // letter size in the field
const CELL = LAYOUT.glyph;
const CENTER_UP = (CELL.base - CELL.cell / 2) / CELL.em;   // visual centre above the baseline, in em
const GLYPHS = LAYOUT.glyphs as unknown as Record<string, { i: number; adv: number }>;
export const NHUE = 5;
export const SPLIT_Y = 1000;          // bg rows below this are the bottom block, anchored to the screen bottom
/** smallest design height (frame units) that keeps the top block clear of the bottom block (field + keyboard) */
export const MIN_H = SPLIT_Y + LAYOUT.H - LAYOUT.field[1];

export interface Letter {
  ch: string; gi: number; adv: number;
  x: number; y: number; vx: number; vy: number;
  a: number; va: number;                 // rotation
  sz: number; szv: number;               // size (1 = jelly em)
  s: number; sv: number; sa: number;     // stretch along angle sa (area preserving)
  st: State; t: number; T: number;       // state, time in state, flight time
  tx: number; ty: number;                // target (slot)
  ink: number; alpha: number; goo: number; hue: number; group: number; delay: number; seed: number;
}
interface Word { id: number; letters: Letter[]; hue: number }
type Entry = { kind: 'letter'; l: Letter } | { kind: 'space' };

export interface Frame {
  letters: Letter[];
  keys: { r: readonly number[]; i: number }[];
  caret: [number, number, number, number];
  hasText: boolean;
  bbox: [number, number, number, number];
}

export class JellySim {
  t = 0;
  events: SimEvent[] = [];
  letters: Letter[] = [];
  private word: Word | null = null;
  private wordId = 0;
  private hue = 0;
  private text: Entry[] = [];
  private caretX: number;
  private lastKey = -1;
  private shift = false;
  private presses: { r: readonly number[]; t: number }[] = [];
  private rnd = mulberry(7);
  private sorted: Letter[] = [];   // frame() scratch

  readonly keys: { k: string; r: readonly number[] }[];
  W: number; H: number;
  private ox: number; private oy: number;   // the 1080x2338 design: centred in x, bottom block anchored in y
  constructor(W: number, H: number) {
    this.W = W; this.H = H; this.ox = (W - LAYOUT.W) >> 1; this.oy = H - LAYOUT.H;
    this.keys = LAYOUT.keys.map((k) => ({ k: k.k, r: [k.r[0] + this.ox, k.r[1] + this.oy, k.r[2] + this.ox, k.r[3] + this.oy] }));
    this.caretX = LAYOUT.textX + this.ox;
  }

  /** frame → kind of key under the point (hit areas fill the gaps between keys) */
  keyAt(x: number, y: number): string | null {
    let best: string | null = null, bd = 1e9;
    for (const k of this.keys) {
      const [x0, y0, x1, y1] = k.r;
      const dx = Math.max(x0 - x, 0, x - x1), dy = Math.max(y0 - y, 0, y - y1);
      const dd = dx * dx + dy * dy;
      if (dd < bd) { bd = dd; best = k.k; }
    }
    return bd < 30 * 30 ? best : null;
  }

  press(kind: string) {
    const key = this.keys.find((k) => k.k === kind);
    if (key) this.presses.push({ r: key.r, t: this.t });
    if (kind === 'space') return this.space();
    if (kind === 'back') return this.backspace();
    if (kind === 'shift') { this.shift = !this.shift; return; }
    if (kind.length !== 1) return;
    const ch = this.shift ? kind.toUpperCase() : kind;
    this.shift = false;
    const g = GLYPHS[ch]; if (!g || !key) return;
    const dt = this.lastKey < 0 ? 1 : this.t - this.lastKey; this.lastKey = this.t;
    if (!this.word) this.word = { id: ++this.wordId, letters: [], hue: this.hue++ % NHUE };
    const [x0, y0, x1] = key.r;
    const l: Letter = {
      ch, gi: g.i, adv: g.adv, x: (x0 + x1) / 2, y: y0 + 34, vx: 0, vy: 0, a: 0, va: (this.rnd() - 0.5) * 9,
      sz: 0.42, szv: 0, s: 1, sv: 0, sa: -Math.PI / 2, st: 'fly', t: 0, T: 0.3, tx: 0, ty: 0,
      ink: 0, alpha: 1, goo: lerp(44, 16, clamp01((dt - 0.07) / 0.35)), hue: this.word.hue, group: this.word.id, delay: 0, seed: this.rnd(),
    };
    this.word.letters.push(l); this.letters.push(l);
    this.layoutWord();
    // ballistic launch that reaches its slot after T seconds
    l.vx = (l.tx - l.x) / l.T; l.vy = (l.ty - l.y) / l.T - 0.5 * G * l.T;
    this.events.push('key');
  }

  private wordWidth(w: Word, em: number) { return w.letters.reduce((s, l) => s + l.adv * em, 0); }

  /** hover slots: the word floats, centred over where it will land */
  private layoutWord() {
    const w = this.word; if (!w) return;
    const hoverW = this.wordWidth(w, JEM * 1.02), landW = this.wordWidth(w, TEM);
    let cx = this.caretX + landW / 2;
    cx = Math.min(Math.max(cx, this.ox + 40 + hoverW / 2), this.ox + LAYOUT.W - 40 - hoverW / 2);
    let x = cx - hoverW / 2;
    for (const l of w.letters) { l.tx = x + l.adv * JEM * 1.02 / 2; l.ty = LAYOUT.hoverY + this.oy; x += l.adv * JEM * 1.02; }
  }

  private space() {
    const w = this.word;
    if (w && w.letters.length) {
      let x = this.caretX;
      w.letters.forEach((l, i) => {
        l.st = 'drop'; l.t = 0; l.delay = i * 0.035; l.T = 0.26;
        l.tx = x + l.adv * TEM / 2; l.ty = LAYOUT.baseline + this.oy - CENTER_UP * TEM;
        x += l.adv * TEM;
        this.text.push({ kind: 'letter', l });
      });
      this.caretX = x;
      this.word = null;
    }
    this.text.push({ kind: 'space' });
    this.caretX += GLYPHS[' '].adv * TEM;
    this.lastKey = -1;
  }

  private backspace() {
    const w = this.word;
    let l: Letter | undefined;
    if (w && w.letters.length) {
      l = w.letters.pop();
      if (!w.letters.length) this.word = null; else this.layoutWord();
    } else {
      const e = this.text.pop();
      if (!e) return;
      if (e.kind === 'space') { this.caretX -= GLYPHS[' '].adv * TEM; return; }
      l = e.l; this.caretX -= l.adv * TEM;
    }
    if (!l) return;
    l.st = 'fall'; l.t = 0; l.group = -1000 - this.letters.indexOf(l);
    l.vx = (this.rnd() - 0.5) * 900; l.vy = -1500 - this.rnd() * 400; l.va = (this.rnd() - 0.5) * 16;
    l.sv = 6;
    this.events.push('pop');
  }

  step(dt: number) {
    const n = Math.max(1, Math.ceil(dt * 120));   // explicit springs: keep substeps <= 1/120 s
    for (let i = 0; i < n; i++) this.sub(dt / n);
    const ps = this.presses; let j = 0;   // drop the old ones in place
    for (let i = 0; i < ps.length; i++) if (this.t - ps[i].t < 0.5) ps[j++] = ps[i];
    ps.length = j;
  }

  private sub(dt: number) {
    this.t += dt;
    const ls = this.letters;
    let landed = false, kept = 0;   // letters that fell away are dropped in place
    for (let i = 0; i < ls.length; i++) {
      const l = ls[i];
      l.t += dt;
      // size, rotation and stretch springs (all states)
      const szT = l.st === 'ink' ? TEM / JEM : l.st === 'drop' ? lerp(1, TEM / JEM, clamp01((l.t - l.delay) / (l.T * 0.8))) : 1;
      l.szv += (520 * (szT - l.sz) - 24 * l.szv) * dt; l.sz += l.szv * dt;
      const sp = Math.hypot(l.vx, l.vy);
      const sT = l.st === 'ink' ? 1 : 1 + Math.min(0.42, sp / 7000);
      if (sp > 300 && l.st !== 'ink') l.sa = Math.atan2(l.vy, l.vx);
      l.sv += (340 * (sT - l.s) - 13 * l.sv) * dt; l.s += l.sv * dt;
      if (l.st === 'fly') {
        l.vy += G * dt; l.x += l.vx * dt; l.y += l.vy * dt; l.a += l.va * dt;
        if (l.t >= l.T * 0.92) { l.st = 'hover'; l.t = 0; l.sv -= 5; }
      } else if (l.st === 'hover') {
        const bob = 7 * Math.sin(this.t * 3.1 + l.seed * 6);
        const ax = 300 * (l.tx - l.x) - 15 * l.vx, ay = 300 * (l.ty + bob - l.y) - 15 * l.vy;
        l.vx += ax * dt; l.vy += ay * dt; l.x += l.vx * dt; l.y += l.vy * dt;
        l.va += (-220 * l.a - 11 * l.va) * dt; l.a += l.va * dt;
      } else if (l.st === 'drop') {
        if (l.t < l.delay) {
          const f = Math.pow(0.9, dt * 120); l.vx *= f; l.vy *= f;   // 0.9 per 1/120 s substep
        } else {
          if (l.t - dt < l.delay) {   // launch: a little hop up, then down into the field
            const T = l.T; l.vx = (l.tx - l.x) / T; l.vy = (l.ty - l.y) / T - 0.5 * G * T;
          }
          l.vy += G * dt; l.x += l.vx * dt; l.y += l.vy * dt;
          l.va += (-260 * l.a - 14 * l.va) * dt; l.a += l.va * dt;
          if (l.t - l.delay >= l.T) {
            l.x = l.tx; l.y = l.ty; l.vx = 0; l.vy = 0; l.st = 'ink'; l.t = 0;
            l.sa = Math.PI / 2; l.s = 0.62; l.sv = 0;            // splat on impact, then the jelly sets
            if (!landed) { landed = true; this.events.push('land'); }
          }
        }
      } else if (l.st === 'ink') {
        l.ink = clamp01((l.t - 0.05) / 0.22);
        l.va += (-300 * l.a - 18 * l.va) * dt; l.a += l.va * dt;
        if (l.ink >= 1) { l.a = 0; l.s = 1; l.sz = TEM / JEM; }
      } else if (l.st === 'fall') {
        l.ink = Math.max(0, l.ink - dt * 6);
        l.vy += G * dt; l.x += l.vx * dt; l.y += l.vy * dt; l.a += l.va * dt;
        l.alpha = clamp01(1 - (l.t - 0.35) / 0.35);
      }
      if (!(l.st === 'fall' && (l.alpha <= 0 || l.y > this.H + 300))) ls[kept++] = l;
    }
    ls.length = kept;
  }

  frame(): Frame {
    // jelly letters grouped by word (the shader necks letters of the same group), ink letters anywhere
    const ls = this.sorted; ls.length = 0;
    for (const l of this.letters) ls.push(l);
    ls.sort(byDraw);
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    for (const l of ls) {
      const r = JEM * l.sz * 0.9;
      x0 = Math.min(x0, l.x - r); y0 = Math.min(y0, l.y - r); x1 = Math.max(x1, l.x + r); y1 = Math.max(y1, l.y + r);
    }
    const blink = this.lastKey >= 0 && this.t - this.lastKey < 0.6 ? 1 : (Math.sin(this.t * 6.5) > -0.2 ? 1 : 0);
    const cx = this.word ? this.caretX : this.caretX;
    return {
      letters: ls,
      keys: this.presses.slice(-4).map((p) => ({ r: p.r, i: Math.exp(-(this.t - p.t) / 0.12) })),
      caret: [cx + 2, LAYOUT.baseline + this.oy - TEM * 0.78, LAYOUT.baseline + this.oy + TEM * 0.12, blink],
      hasText: this.text.length > 0 || !!this.word,
      bbox: [x0 - 60, y0 - 60, x1 + 60, y1 + 80],
    };
  }
}

const inked = (l: Letter) => (l.st === 'ink' && l.ink >= 1 ? 1 : 0);
const byDraw = (a: Letter, b: Letter) => inked(a) - inked(b) || a.group - b.group;
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
function mulberry(a: number) { return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
