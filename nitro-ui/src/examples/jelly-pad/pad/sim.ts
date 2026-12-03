// Jelly Pad simulation (pure TS, frame units: 1080 wide). Each key of the in-app number pad flings its digit as jelly;
// the digits stick together into one amount (the row re-centres and shrinks to fit), a thousands comma is a droplet
// that necks into both neighbours, a heavier amount wobbles slower. Backspace spits the last digit out; an amount over
// the balance turns coral and shakes; Send sets the jelly into ink.
import { LAYOUT } from './layout.gen';

export type SimEvent = 'key' | 'land' | 'pop' | 'send' | 'deny';
type State = 'fly' | 'row' | 'fall';

const G = 5200;                       // gravity, units/s²
const JEM = LAYOUT.jellyEm;           // digit size when the amount is short
const GLYPHS = LAYOUT.glyphs as unknown as Record<string, { i: number; adv: number }>;
const LS = 0.03;                      // extra spacing between digits, em
const COMMA_W = 0.32;                 // width of a comma slot, em
const DOLLAR = 0.54, DOLLAR_GAP = 0.07;
const GOO_DIGIT = 48, GOO_COMMA = 70, GOO_PULSE = 40;   // smooth-min range (frame units): how far a neck reaches
const MAX_INT = 7;
const SET = 0.24;                     // seconds for a digit to set into ink
const STAGGER = 0.035;                // delay between digits setting
const HOLD = 1.2, FADE = 0.35;        // after Send: the set amount stays, then fades out and the pad resets
/** smallest design height (frame units) that keeps the top block clear of the bottom-anchored keys */
export const MIN_H = LAYOUT.splitY + LAYOUT.H - Math.min(...LAYOUT.keys.map((k) => k.r[1]));

export interface Letter {
  ch: string; gi: number; adv: number;
  x: number; y: number; vx: number; vy: number;
  a: number; va: number;                              // rotation
  sz: number; szv: number; szT: number;               // size (1 = jelly em) and its target
  s: number; sv: number; sa: number;                  // stretch along angle sa (area preserving)
  st: State; t: number; T: number;                    // state, time in state, flight time
  tx: number; ty: number;                             // slot
  ink: number; alpha: number; goo: number; hue: number; group: number; seed: number;
  comma: boolean; dying: boolean;
}

export interface Frame {
  letters: Letter[];
  keys: { r: readonly number[]; i: number }[];
  bbox: [number, number, number, number];
  inkA: number;
}

export class PadSim {
  t = 0;
  events: SimEvent[] = [];
  value = '';
  private digits: Letter[] = [];                 // one per character of value
  private commas = new Map<number, Letter>();    // keyed by the number of integer digits to their right (3, 6)
  private loose: Letter[] = [];                  // popped digits falling away
  private dollar: Letter;
  private zero: Letter;                          // the "$0" placeholder: always exists, shrinks away while there is a value
  private presses: { r: readonly number[]; t: number }[] = [];
  private rnd = mulberry(11);
  private uid = 100;
  private sending = -1;
  private inkA = 0.28;
  private off: number;
  private ox: number;
  W: number; H: number;

  constructor(W: number, H: number) {
    this.W = W; this.H = H; this.off = H - LAYOUT.H;   // the pad is anchored to the bottom of the screen
    this.ox = (W - LAYOUT.W) >> 1;   // the 1080 design is centred in a wider frame
    this.dollar = this.make('$', 0, 0); this.dollar.ink = 1;
    this.zero = this.make('0', 0, 0); this.zero.ink = 1;
    this.layout(true);
  }

  private make(ch: string, x: number, y: number): Letter {
    const g = GLYPHS[ch];
    return {
      ch, gi: g.i, adv: g.adv, x, y, vx: 0, vy: 0, a: 0, va: 0, sz: 1, szv: 0, szT: 1, s: 1, sv: 0, sa: -Math.PI / 2,
      st: 'row', t: 0, T: 0.3, tx: x, ty: y, ink: 0, alpha: 1, goo: GOO_DIGIT, hue: 0, group: 1, seed: this.rnd(),
      comma: false, dying: false,
    };
  }

  private rect(r: readonly number[]) { return [r[0] + this.ox, r[1] + this.off, r[2] + this.ox, r[3] + this.off] as const; }

  /** frame → kind of key under the point */
  keyAt(x: number, y: number): string | null {
    let best: string | null = null, bd = 1e9;
    for (const k of LAYOUT.keys) {
      const [x0, y0, x1, y1] = this.rect(k.r);
      const dx = Math.max(x0 - x, 0, x - x1), dy = Math.max(y0 - y, 0, y - y1);
      const dd = dx * dx + dy * dy;
      if (dd < bd) { bd = dd; best = k.k; }
    }
    return bd < 30 * 30 ? best : null;
  }

  private get over() { return parseFloat(this.value || '0') > LAYOUT.balance; }
  private row() { return [...this.digits, ...this.commas.values()]; }
  private scratch: Letter[] = [];
  /** everything drawn, in order (digits, commas, popped digits, "$", the placeholder zero), into one reused array */
  private all() {
    const a = this.scratch; a.length = 0;
    for (const l of this.digits) a.push(l);
    for (const c of this.commas.values()) a.push(c);
    for (const l of this.loose) a.push(l);
    a.push(this.dollar);
    if (this.zero.sz > 0.03 || !this.value) a.push(this.zero);
    return a;
  }

  press(kind: string) {
    const key = LAYOUT.keys.find((k) => k.k === kind);
    if (!key) return;
    const r = this.rect(key.r);
    this.presses.push({ r, t: this.t });
    if (this.sending >= 0) return;
    if (kind === 'back') return this.backspace();
    if (kind === 'send') return this.send();
    const dot = this.value.indexOf('.');
    if (kind === '.') {
      if (dot >= 0) return this.deny();
      if (!this.value) this.add('0', r, 0);
      return this.add('.', r, 0.04);
    }
    if (!this.value && kind === '0') return;
    if (dot < 0 ? this.value.length >= MAX_INT : this.value.length - dot > 2) return this.deny();
    this.add(kind, r, 0);
  }

  private add(ch: string, r: readonly number[], extraT: number) {
    this.value += ch;
    const l = this.make(ch, (r[0] + r[2]) / 2, r[1] + (r[3] - r[1]) * 0.4);
    l.sz = 0.3; l.st = 'fly'; l.va = (this.rnd() - 0.5) * 8; l.goo = GOO_DIGIT + GOO_PULSE;
    this.digits.push(l);
    this.layout();
    // ballistic launch that reaches its slot after T seconds
    l.T = 0.26 + Math.hypot(l.tx - l.x, l.ty - l.y) / 9500 + extraT;
    l.vx = (l.tx - l.x) / l.T; l.vy = (l.ty - l.y) / l.T - 0.5 * G * l.T;
    this.tint();
    this.events.push('key');
    if (this.over) this.deny();
  }

  /** the placeholder regrows in its slot (its size spring does the easing) */
  private showZero() { const z = this.zero; z.x = z.tx; z.y = z.ty; z.vx = z.vy = 0; }

  private tint() { const h = this.over ? 1 : 0; for (const l of this.row()) l.hue = h; }

  private deny() {
    for (const l of this.row()) if (l.st === 'row') l.vx += 900;
    this.events.push('deny');
  }

  private backspace(): void {
    if (!this.value) return;
    const l = this.digits.pop()!;
    this.value = this.value.slice(0, -1);
    l.st = 'fall'; l.t = 0; l.group = ++this.uid;
    l.vx = (this.rnd() - 0.5) * 900; l.vy = -1300 - this.rnd() * 400; l.va = (this.rnd() - 0.5) * 16; l.sv = 6;
    this.loose.push(l);
    if (this.value === '0') return this.backspace();      // "0." minus the point: drop the lone zero too
    this.layout();
    if (!this.value) this.showZero();
    this.tint();
    this.events.push('pop');
  }

  /** back to the initial "$0" once the sent amount has faded */
  private reset() {
    this.sending = -1; this.value = ''; this.digits.length = 0; this.commas.clear();
    this.layout(); this.showZero(); this.tint();
  }

  private send() {
    if (!this.value || this.over) return this.deny();
    this.sending = this.t;
    for (const l of this.row()) l.sv -= 4;
    this.events.push('send');
  }

  /** slots: "$" then the digits with a comma droplet before every third integer digit, centred, shrunk to fit */
  private layout(snap = false) {
    const dot = this.value.indexOf('.'), intLen = dot < 0 ? this.value.length : dot;
    const row: { l: Letter; w: number; fresh: boolean }[] = [];
    const need = new Set<number>();
    const empty = !this.value;
    for (const [i, l] of (empty ? [this.zero] : this.digits).entries()) {
      row.push({ l, w: l.adv + LS, fresh: false });
      const right = intLen - 1 - i;
      if (!empty && right > 0 && right % 3 === 0) {
        need.add(right);
        let c = this.commas.get(right), fresh = false;
        if (!c) { c = this.make(',', 0, 0); c.comma = true; c.sz = 0.05; c.goo = GOO_COMMA; c.hue = l.hue; this.commas.set(right, c); fresh = true; }
        c.dying = false;
        row.push({ l: c, w: COMMA_W, fresh });
      }
    }
    for (const [k, c] of this.commas) if (!need.has(k)) { c.dying = true; c.szT = 0; }
    const wEm = row.reduce((s, r) => s + r.w, 0) + DOLLAR * this.dollar.adv + DOLLAR_GAP;
    const sc = Math.min(1, LAYOUT.maxW / (wEm * JEM)), em = JEM * sc;
    if (!empty) this.zero.szT = 0;
    let x = this.ox + LAYOUT.W / 2 - (wEm * em) / 2;
    const y = LAYOUT.amountY;
    this.dollar.tx = x + (DOLLAR * this.dollar.adv * em) / 2; this.dollar.ty = y - 0.13 * em; this.dollar.szT = sc * DOLLAR;
    x += (DOLLAR * this.dollar.adv + DOLLAR_GAP) * em;
    for (const { l, w, fresh } of row) {
      l.tx = x + (w * em) / 2; l.ty = y; l.szT = sc; x += w * em;
      if (fresh) { l.x = l.tx; l.y = l.ty + 0.12 * em; }
    }
    if (snap) for (const l of [this.dollar, ...row.map((r) => r.l)]) { l.x = l.tx; l.y = l.ty; l.sz = l.szT; }
  }

  step(dt: number) {
    const n = Math.max(1, Math.ceil(dt * 120));   // explicit springs: keep substeps <= 1/120 s
    for (let i = 0; i < n; i++) this.sub(dt / n);
    const ps = this.presses; let j = 0;   // drop the old ones in place
    for (let i = 0; i < ps.length; i++) if (this.t - ps[i].t < 0.6) ps[j++] = ps[i];
    ps.length = j;
  }

  private land(l: Letter) {
    l.st = 'row'; l.t = 0; l.sv -= 5;
    for (const o of this.row()) {
      if (o === l || o.st !== 'row') continue;
      const w = Math.exp(-Math.abs(o.x - l.x) / 320);   // the body it joins takes part of the hit
      o.vx += l.vx * 0.22 * w; o.vy += l.vy * 0.3 * w; o.va += (this.rnd() - 0.5) * 3 * w; o.goo += 16 * w;
    }
    l.vx *= 0.45; l.vy *= 0.45;
    this.events.push('land');
  }

  private sub(dt: number) {
    this.t += dt;
    const kRow = Math.max(170, 320 - 20 * this.digits.length), cRow = 2 * 0.42 * Math.sqrt(kRow);   // heavier = slower
    this.inkA += ((this.value ? 1 : 0.28) - this.inkA) * Math.min(1, dt * 14);
    const all = this.all();
    for (let i = 0; i < all.length; i++) {
      const l = all[i];
      l.t += dt;
      l.szv += (520 * (l.szT - l.sz) - 26 * l.szv) * dt; l.sz += l.szv * dt;
      const sp = Math.hypot(l.vx, l.vy);
      const sT = l.ink >= 1 ? 1 : 1 + Math.min(l.st === 'fly' ? 0.42 : 0.16, sp / 7000);
      if (sp > 300 && l.ink < 1) l.sa = Math.atan2(l.vy, l.vx);
      l.sv += (340 * (sT - l.s) - 13 * l.sv) * dt; l.s += l.sv * dt;
      l.goo += ((l.comma ? GOO_COMMA : GOO_DIGIT) - l.goo) * Math.min(1, dt * 5);
      if (l.st === 'fly') {
        l.vy += G * dt; l.x += l.vx * dt; l.y += l.vy * dt; l.a += l.va * dt;
        if (l.t >= l.T * 0.94) this.land(l);
      } else if (l.st === 'row') {
        const bob = l.ink > 0 ? 0 : 5 * Math.sin(this.t * 2.6 + l.seed * 6);
        l.vx += (kRow * (l.tx - l.x) - cRow * l.vx) * dt; l.vy += (kRow * (l.ty + bob - l.y) - cRow * l.vy) * dt;
        l.x += l.vx * dt; l.y += l.vy * dt;
        l.va += (-240 * l.a - 12 * l.va) * dt; l.a += l.va * dt;
      } else {
        l.vy += G * dt; l.x += l.vx * dt; l.y += l.vy * dt; l.a += l.va * dt;
        l.alpha = clamp01(1 - (l.t - 0.35) / 0.35);
      }
    }
    this.zero.alpha = clamp01(this.zero.sz / 0.5);
    if (this.sending >= 0) {
      const out = clamp01((this.t - this.sending - SET - STAGGER * this.digits.length - HOLD) / FADE);
      this.digits.forEach((l, i) => { l.ink = clamp01((this.t - this.sending - i * STAGGER) / SET); l.alpha = 1 - out; if (l.ink >= 1) { l.a = 0; l.s = 1; } });
      for (const c of this.commas.values()) { c.ink = clamp01((this.t - this.sending) / SET); c.alpha = 1 - out; }
      if (out >= 1) this.reset();
    }
    for (const [k, c] of this.commas) if (c.dying && c.sz < 0.08) this.commas.delete(k);
    const lo = this.loose; let j = 0;
    for (let i = 0; i < lo.length; i++) if (lo[i].alpha > 0 && lo[i].y < this.H + 300) lo[j++] = lo[i];
    lo.length = j;
  }

  frame(): Frame {
    // one jelly group: digits first, commas after them (a comma then necks into both neighbours); popped digits; ink last
    const letters = this.all();
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    for (const l of letters) {
      const r = JEM * Math.max(l.sz, 0.3) * 0.95;
      x0 = Math.min(x0, l.x - r); y0 = Math.min(y0, l.y - r); x1 = Math.max(x1, l.x + r); y1 = Math.max(y1, l.y + r);
    }
    return {
      letters,
      keys: this.presses.slice(-4).map((p) => ({ r: p.r, i: Math.exp(-(this.t - p.t) / 0.12) })),
      bbox: [x0 - 80, y0 - 80, x1 + 80, y1 + 100],
      inkA: this.inkA,
    };
  }
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
function mulberry(a: number) { return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
