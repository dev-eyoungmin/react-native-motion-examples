// The paintings, as brush strokes, and the brush that paints them (and the finger's).
// Positions are in widths of the screen (x 0..1, y 0..H/W, y down). A stroke is a path, how wide the brush is and how
// much ink it still holds along it (0..1), how wet it is, and how fast it moves.
type Stroke = { pts: [number, number][]; width: (t: number) => number; load: (t: number) => number; water: number; speed: number; pause: number; wash?: boolean };

const bez = (p0: [number, number], p1: [number, number], p2: [number, number], p3: [number, number], n = 40): [number, number][] =>
  Array.from({ length: n + 1 }, (_, i) => {
    const t = i / n, u = 1 - t;
    return [u * u * u * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t * t * t * p3[0], u * u * u * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t * t * t * p3[1]];
  });
const line = (a: [number, number], b: [number, number], n = 12): [number, number][] => Array.from({ length: n + 1 }, (_, i) => [a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n]);
const leafW = (w: number) => (t: number) => w * Math.sin(Math.PI * Math.pow(t, 0.42)) * (1 - 0.15 * t);

function enso(h: number): Stroke[] {
  const c: [number, number] = [0.5, h * 0.4], R = 0.3, a0 = 2.3;
  const pts: [number, number][] = [];
  for (let i = 0; i <= 90; i++) { const a = a0 + (i / 90) * 5.75, r = R * (1 + 0.025 * Math.sin(i * 0.21)); pts.push([c[0] + Math.cos(a) * r, c[1] + Math.sin(a) * r]); }
  return [{ pts, width: (t) => (0.016 + 0.028 * Math.min(1, t / 0.06)) * (1 - 0.35 * t), load: (t) => 1 - 0.96 * Math.pow(t, 1.6), water: 0.75, speed: 0.7, pause: 0 }];
}

function bamboo(h: number): Stroke[] {
  const s: Stroke[] = [];
  const stalk = (x: number, y0: number, y1: number, w: number, ink: number, segs: number) => {
    const L = (y0 - y1) / segs;
    for (let k = 0; k < segs; k++) {
      const a = y0 - k * L, b = a - L + 0.02, lean = (k * 0.006);
      s.push({ pts: line([x + lean, a], [x + lean + 0.004, b], 10), width: (t) => w * (1.12 - 0.15 * Math.sin(Math.PI * t)), load: () => ink, water: 0.55, speed: 1.6, pause: 0.05 });
      s.push({ pts: bez([x + lean - w * 1.4, b - 0.008], [x + lean - w * 0.5, b - 0.014], [x + lean + w * 0.5, b - 0.012], [x + lean + w * 1.5, b - 0.004], 10), width: () => w * 0.3, load: () => Math.min(1, ink + 0.3), water: 0.25, speed: 1.2, pause: 0.04 });
    }
  };
  stalk(0.64, h * 0.86, h * 0.18, 0.014, 0.3, 5);
  stalk(0.4, h * 0.86, h * 0.1, 0.02, 0.85, 6);
  const leaf = (x: number, y: number, ang: number, len: number, w: number, ink: number) => {
    const dx = Math.cos(ang), dy = Math.sin(ang), bend = 0.1;
    s.push({ pts: bez([x, y], [x + dx * len * 0.35, y + dy * len * 0.35 - bend * len * 0.2], [x + dx * len * 0.7 + dy * bend * len * 0.3, y + dy * len * 0.7], [x + dx * len, y + dy * len], 24), width: leafW(w), load: (t) => ink * (1 - 0.3 * t), water: 0.45, speed: 2.4, pause: 0.08 });
  };
  // leaves in the wind: mostly blowing to the left, a few to the right, each its own length and angle
  const L: [number, number, number, number, number, number][] = [
    [0.41, 0.3, 2.45, 0.3, 0.022, 0.95], [0.41, 0.305, 2.75, 0.27, 0.02, 0.95], [0.41, 0.31, 3.05, 0.22, 0.018, 0.9],
    [0.41, 0.5, 2.6, 0.28, 0.021, 0.9], [0.41, 0.505, 2.9, 0.24, 0.019, 0.85], [0.41, 0.5, 0.6, 0.2, 0.017, 0.8],
    [0.64, 0.4, 2.5, 0.22, 0.016, 0.4], [0.64, 0.405, 2.85, 0.19, 0.015, 0.38], [0.64, 0.4, 0.4, 0.17, 0.014, 0.35],
  ];
  for (const [x, y, a, l, w, ink] of L) leaf(x, h * y, a, l, w, ink);
  return s;
}

function orchid(h: number): Stroke[] {
  const s: Stroke[] = [];
  const base: [number, number] = [0.42, h * 0.88];
  const lf = (p1: [number, number], p2: [number, number], p3: [number, number], w: number) =>
    s.push({ pts: bez(base, p1, p2, p3, 50), width: (t) => 0.003 + w * Math.sin(Math.PI * t) * (0.6 + 0.4 * Math.sin(t * 9)), load: (t) => 1 - 0.25 * t, water: 0.35, speed: 1.0, pause: 0.12 });
  lf([0.3, h * 0.65], [0.1, h * 0.45], [0.18, h * 0.3], 0.011);
  lf([0.5, h * 0.6], [0.8, h * 0.45], [0.92, h * 0.5], 0.01);
  lf([0.38, h * 0.7], [0.42, h * 0.45], [0.6, h * 0.32], 0.009);
  lf([0.35, h * 0.78], [0.15, h * 0.72], [0.05, h * 0.78], 0.008);
  lf([0.48, h * 0.75], [0.62, h * 0.7], [0.74, h * 0.62], 0.008);
  const flower = (cx: number, cy: number) => {
    s.push({ pts: bez([0.44, h * 0.84], [0.5, h * 0.7], [cx - 0.05, cy + 0.12], [cx, cy], 20), width: () => 0.0035, load: () => 0.7, water: 0.3, speed: 1.3, pause: 0.05 });
    for (let k = 0; k < 5; k++) {
      const a = -Math.PI / 2 + (k - 2) * 0.75, len = 0.055 + 0.01 * (k % 2);
      s.push({ pts: bez([cx, cy], [cx + Math.cos(a) * len * 0.4, cy + Math.sin(a) * len * 0.4], [cx + Math.cos(a + 0.2) * len * 0.8, cy + Math.sin(a + 0.2) * len * 0.8], [cx + Math.cos(a) * len, cy + Math.sin(a) * len], 12), width: leafW(0.012), load: () => 0.4, water: 0.6, speed: 1.6, pause: 0.03 });
    }
    s.push({ pts: line([cx - 0.006, cy + 0.006], [cx + 0.004, cy + 0.01], 3), width: () => 0.004, load: () => 1, water: 0.2, speed: 1, pause: 0.05 });
  };
  flower(0.66, h * 0.52); flower(0.56, h * 0.42);
  return s;
}

function landscape(h: number): Stroke[] {
  const s: Stroke[] = [];
  // a mountain: its ridge, then the mass below it washed in with quick, very wet, pale strokes that thin out into mist
  const mountain = (y: number, amp: number, freq: number, ph: number, ink: number, depth: number, ridgeInk: number) => {
    const ridge = (x: number) => y - amp * Math.pow(Math.abs(Math.sin(x * freq + ph)), 1.4) * (0.65 + 0.35 * Math.sin(x * 2.3 + ph));
    for (let x = -0.02; x < 1.02; x += 0.022) {
      const r = ridge(x);
      s.push({ pts: line([x, r + 0.004], [x + 0.008, r + depth * (0.7 + 0.3 * Math.sin(x * 9 + ph))], 10), width: () => 0.024, load: (t) => ink * (1 - t) * (1 - t), water: 1.0, speed: 3.5, pause: 0, wash: true });
    }
    const pts: [number, number][] = [];
    for (let i = 0; i <= 70; i++) { const x = -0.02 + i / 70 * 1.04; pts.push([x, ridge(x)]); }
    s.push({ pts, width: () => 0.003, load: (t) => ridgeInk * (0.7 + 0.3 * Math.sin(t * 17)), water: 0.15, speed: 1.2, pause: 0.25 });
  };
  mountain(h * 0.34, 0.12, 4.2, 0.5, 0.035, 0.2, 0.22);
  mountain(h * 0.46, 0.13, 3.1, 1.7, 0.075, 0.16, 0.42);
  // the near shore: a rock and a leaning pine
  s.push({ pts: bez([0.0, h * 0.8], [0.06, h * 0.7], [0.2, h * 0.67], [0.34, h * 0.79], 30), width: (t) => 0.007 + 0.004 * Math.sin(t * 6), load: (t) => 0.95 - 0.6 * t, water: 0.3, speed: 0.8, pause: 0.05 });
  for (let k = 0; k < 9; k++) s.push({ pts: line([0.04 + k * 0.03, h * (0.74 + 0.006 * (k % 3))], [0.06 + k * 0.03, h * (0.78 + 0.004 * (k % 2))], 4), width: () => 0.006, load: () => 0.6, water: 0.5, speed: 2, pause: 0 });
  s.push({ pts: bez([0.18, h * 0.72], [0.16, h * 0.62], [0.24, h * 0.55], [0.2, h * 0.44], 24), width: (t) => 0.007 * (1 - 0.45 * t), load: () => 0.95, water: 0.25, speed: 0.9, pause: 0.1 });
  s.push({ pts: bez([0.2, h * 0.55], [0.26, h * 0.53], [0.3, h * 0.53], [0.34, h * 0.5], 12), width: (t) => 0.004 * (1 - 0.5 * t), load: () => 0.9, water: 0.2, speed: 0.9, pause: 0.05 });
  // the needles: little bursts of short strokes, fanned upwards
  for (const [cx, cy, n] of [[0.2, 0.44, 9], [0.12, 0.49, 7], [0.27, 0.5, 8], [0.34, 0.49, 7], [0.15, 0.56, 6]] as const) {
    for (let i = 0; i < n; i++) {
      const a = Math.PI + (i / (n - 1)) * Math.PI, l = 0.035 + 0.01 * ((i * 7) % 3);
      s.push({ pts: line([cx, h * cy], [cx + Math.cos(a) * l, h * cy + Math.sin(a) * l * 0.55], 4), width: (t) => 0.003 * (1 - 0.6 * t), load: () => 0.95, water: 0.15, speed: 2.5, pause: 0 });
    }
  }
  // water lines and a boat
  for (const [x0, y, l] of [[0.45, 0.72, 0.2], [0.55, 0.76, 0.3], [0.5, 0.8, 0.16]] as const) s.push({ pts: line([x0, h * y], [x0 + l, h * y], 8), width: (t) => 0.0025 * (1 - t * 0.6), load: () => 0.35, water: 0.15, speed: 1.4, pause: 0.05 });
  s.push({ pts: bez([0.6, h * 0.7], [0.64, h * 0.715], [0.7, h * 0.715], [0.74, h * 0.7], 12), width: (t) => 0.005 * Math.sin(Math.PI * t) + 0.0015, load: () => 1, water: 0.15, speed: 0.8, pause: 0.05 });
  s.push({ pts: line([0.675, h * 0.712], [0.675, h * 0.69], 4), width: () => 0.0025, load: () => 1, water: 0.1, speed: 0.8, pause: 0.1 });
  // birds
  for (const [x, y] of [[0.68, 0.22], [0.74, 0.2], [0.62, 0.19]] as const) s.push({ pts: [[x - 0.013, h * y - 0.004], [x, h * y + 0.002], [x + 0.013, h * y - 0.005]], width: () => 0.0018, load: () => 0.9, water: 0.1, speed: 0.5, pause: 0.05 });
  return s;
}

export const SCENES = [
  { id: 'enso', name: 'Ensō', build: enso, seal: [0.82, 0.62] },
  { id: 'bamboo', name: 'Bamboo', build: bamboo, seal: [0.85, 0.8] },
  { id: 'orchid', name: 'Orchid', build: orchid, seal: [0.85, 0.3] },
  { id: 'landscape', name: 'Landscape', build: landscape, seal: [0.86, 0.12] },
] as const;
export type SceneId = (typeof SCENES)[number]['id'];

export type Dab = { x: number; y: number; r: number; ink: number; water: number; dx: number; dy: number; seed: number };

/** paints a list of strokes in order, at their own speed; out come the dabs each frame */
export class Painter {
  private strokes: { s: Stroke; cum: number[]; len: number; seed: number }[] = [];
  private k = 0; private at = 0; private wait = 0; private carry = 0;
  constructor(strokes: Stroke[]) {
    this.strokes = strokes.map((s, i) => {
      const cum = [0];
      for (let j = 1; j < s.pts.length; j++) cum.push(cum[j - 1] + Math.hypot(s.pts[j][0] - s.pts[j - 1][0], s.pts[j][1] - s.pts[j - 1][1]));
      return { s, cum, len: cum[cum.length - 1], seed: i * 7.31 + 1 };
    });
  }
  get done() { return this.k >= this.strokes.length; }
  /** the brush's tip now (for a hint of where it is), or null between strokes */
  step(dt: number, out: Dab[], cell: number) {
    if (this.done) return;
    if (this.wait > 0) { this.wait -= dt; return; }
    const st = this.strokes[this.k];
    const from = this.at, to = Math.min(st.len, this.at + st.s.speed * dt);
    let pos = from + this.carry;   // the dab spacing runs on across frames
    while (pos < to || (pos <= to && to >= st.len)) {
      const t = st.len > 0 ? pos / st.len : 1;
      let j = 1; while (j < st.cum.length - 1 && st.cum[j] < pos) j++;
      const a = st.s.pts[j - 1], b = st.s.pts[j], seg = st.cum[j] - st.cum[j - 1] || 1, f = (pos - st.cum[j - 1]) / seg;
      const w = Math.max(st.s.width(t), 0.0015), ld = st.s.load(t);
      out.push({ x: a[0] + (b[0] - a[0]) * f, y: a[1] + (b[1] - a[1]) * f, r: w, ink: ld, water: st.s.wash ? st.s.water * (1 - 0.5 * t) : st.s.water * Math.pow(ld, 1.5), dx: (b[0] - a[0]) / seg, dy: (b[1] - a[1]) / seg, seed: st.seed });
      pos += Math.max(cell * 0.7, w * 0.3);
    }
    this.at = to; this.carry = pos - to;
    if (to >= st.len) { this.k++; this.at = 0; this.carry = 0; this.wait = st.s.pause; }
  }
}
