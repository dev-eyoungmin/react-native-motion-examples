// The landmarks the picture turns into, as clouds of points, built from their real proportions (metres, y up): the
// Eiffel Tower, the Leaning Tower of Pisa, the Elizabeth Tower (Big Ben). Each is a set of parts (girders, rings,
// arches, walls) and the points are spread over them by length or area, so thin members get thin lines of points
// and walls a light dusting. Every cloud has exactly as many points as the picture has pixels.

type V3 = [number, number, number];
type Part = { w: number; at: (u: number, j: () => number) => V3 };

class Cloud {
  private parts: Part[] = [];
  /** a straight member from a to b; thick: how far its points stray (m); dens: points a metre, relative */
  line(a: V3, b: V3, dens = 1, thick = 0.35) {
    const len = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    this.parts.push({ w: len * dens, at: (u, j) => [a[0] + (b[0] - a[0]) * u + j() * thick, a[1] + (b[1] - a[1]) * u + j() * thick, a[2] + (b[2] - a[2]) * u + j() * thick] });
  }
  /** a member along a list of points */
  path(ps: V3[], dens = 1, thick = 0.35) { for (let k = 1; k < ps.length; k++) this.line(ps[k - 1], ps[k], dens, thick); }
  /** a horizontal circle */
  ring(y: number, r: number, dens = 1, thick = 0.3, cx = 0, cz = 0) {
    this.parts.push({ w: 2 * Math.PI * r * dens, at: (u, j) => { const a = u * 2 * Math.PI; return [cx + Math.cos(a) * r + j() * thick, y + j() * thick, cz + Math.sin(a) * r + j() * thick]; } });
  }
  /** a wall: the side of a cylinder, points spread over its area */
  wall(r: number, y0: number, y1: number, dens = 0.1) {
    this.parts.push({ w: 2 * Math.PI * r * (y1 - y0) * dens, at: (u, j) => { const a = u * 2 * Math.PI * 37.0; return [Math.cos(a) * r, y0 + (y1 - y0) * ((u * 911.3) % 1) + j() * 0.1, Math.sin(a) * r]; } });
  }
  /** a flat face between four corners (a, b, c, d in order), points spread over it */
  face(a: V3, b: V3, c: V3, d: V3, dens = 0.1) {
    const area = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) * Math.hypot(d[0] - a[0], d[1] - a[1], d[2] - a[2]);
    this.parts.push({ w: area * dens, at: (u) => {
      const s = u, t = (u * 977.7) % 1;
      const p = (k: number) => (a[k] * (1 - s) + b[k] * s) * (1 - t) + (d[k] * (1 - s) + c[k] * s) * t;
      return [p(0), p(1), p(2)];
    } });
  }
  /** exactly n points, shared out by weight, evenly along each part */
  sample(n: number, seed = 1): Float32Array {
    let s = seed * 9301 + 49297;
    const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
    const j = () => (rnd() + rnd() - 1) * 0.5;
    const total = this.parts.reduce((a, p) => a + p.w, 0);
    const counts = this.parts.map((p) => Math.floor((p.w / total) * n));
    let left = n - counts.reduce((a, c) => a + c, 0);
    for (let k = 0; left > 0; k = (k + 1) % counts.length, left--) counts[k]++;
    const out = new Float32Array(n * 3);
    let o = 0;
    this.parts.forEach((p, k) => {
      for (let i = 0; i < counts[k]; i++) { const q = p.at((i + rnd()) / counts[k], j); out[o++] = q[0]; out[o++] = q[1]; out[o++] = q[2]; }
    });
    return out;
  }
}

const C = [[1, 1], [-1, 1], [-1, -1], [1, -1]] as const;   // the four corners, going round

/** the Eiffel Tower: four legs curving in and joining above the second platform, braced in X; arches between the
 *  legs at the foot; three platforms; the top cabin and the antenna. 330 m */
function eiffel(): Cloud {
  const c = new Cloud();
  const w = (y: number) => 62.5 * Math.exp(-0.0115 * y);            // half the width of the whole
  const lw = (y: number) => 15 * Math.exp(-0.0042 * y);             // the width of one leg
  const wi = (y: number) => Math.max(0, w(y) - lw(y));              // where a leg's inner side is (0: the legs have joined)
  const TOP = 276;
  const ys: number[] = [];
  for (let y = 0; y < 57; y += 6) ys.push(y);
  for (let y = 57; y < 115; y += 7) ys.push(y);
  for (let y = 115; y < TOP; y += 9) ys.push(y);
  ys.push(TOP);
  const curve = (f: (y: number) => V3) => ys.map(f);
  for (const [sx, sz] of C) {
    // the corner girders of each leg (the outer one runs all the way up)
    c.path(curve((y) => [sx * w(y), y, sz * w(y)]), 3.2, 0.45);
    const low = ys.filter((y) => wi(y) > 0.6);
    c.path(low.map((y) => [sx * wi(y), y, sz * w(y)]), 2.2, 0.4);
    c.path(low.map((y) => [sx * w(y), y, sz * wi(y)]), 2.2, 0.4);
    c.path(low.map((y) => [sx * wi(y), y, sz * wi(y)]), 2.2, 0.4);
  }
  // X bracing between levels: on the four sides of each leg while they stand apart, then on the one shaft
  for (let k = 1; k < ys.length; k++) {
    const y0 = ys[k - 1], y1 = ys[k];
    if (wi(y1) > 0.6) {
      for (const [sx, sz] of C) {
        const sides: [V3, V3, V3, V3][] = [
          [[sx * w(y0), y0, sz * wi(y0)], [sx * w(y0), y0, sz * w(y0)], [sx * w(y1), y1, sz * w(y1)], [sx * w(y1), y1, sz * wi(y1)]],
          [[sx * wi(y0), y0, sz * w(y0)], [sx * w(y0), y0, sz * w(y0)], [sx * w(y1), y1, sz * w(y1)], [sx * wi(y1), y1, sz * w(y1)]],
          [[sx * wi(y0), y0, sz * wi(y0)], [sx * wi(y0), y0, sz * w(y0)], [sx * wi(y1), y1, sz * w(y1)], [sx * wi(y1), y1, sz * wi(y1)]],
          [[sx * wi(y0), y0, sz * wi(y0)], [sx * w(y0), y0, sz * wi(y0)], [sx * w(y1), y1, sz * wi(y1)], [sx * wi(y1), y1, sz * wi(y1)]],
        ];
        for (const [a, b, cc, d] of sides) { c.line(a, cc, 0.9, 0.25); c.line(b, d, 0.9, 0.25); c.line(d, cc, 0.7, 0.25); }
      }
    } else {
      for (let s = 0; s < 4; s++) {
        const [ax, az] = C[s], [bx, bz] = C[(s + 1) % 4];
        const a0: V3 = [ax * w(y0), y0, az * w(y0)], b0: V3 = [bx * w(y0), y0, bz * w(y0)];
        const a1: V3 = [ax * w(y1), y1, az * w(y1)], b1: V3 = [bx * w(y1), y1, bz * w(y1)];
        c.line(a0, b1, 1.2, 0.2); c.line(b0, a1, 1.2, 0.2); c.line(a1, b1, 1, 0.2);
      }
    }
  }
  // the arches between the legs at the foot, two curves and their ribs
  for (let s = 0; s < 4; s++) {
    const [ax, az] = C[s], [bx, bz] = C[(s + 1) % 4];
    const along = ax === bx ? 'z' : 'x';
    for (const k of [1, 0.88]) {
      const pts: V3[] = [];
      for (let i = 0; i <= 24; i++) {
        const th = (i / 24) * Math.PI;
        const t = Math.cos(th) * 44 * k, y = 6 + 33 * Math.sin(th) * k;
        const out = w(y) * 0.98;
        pts.push(along === 'x' ? [t, y, az * out] : [ax * out, y, t]);
      }
      c.path(pts, 2.2, 0.35);
    }
  }
  // the platforms: square girders round the tower at the first and second levels, a floor, and the top cabin
  const band = (y: number, h: number, dens: number) => {
    const p = (k: number, yy: number): V3 => [C[k][0] * h, yy, C[k][1] * h];
    for (let s = 0; s < 4; s++) {
      for (const yy of [y - 4, y, y + 3]) c.line(p(s, yy), p((s + 1) % 4, yy), dens, 0.3);
      c.face(p(s, y), p((s + 1) % 4, y), [0, y, 0], [0, y, 0], 0.012);
    }
  };
  band(57, w(57) + 4, 2.4);
  band(115, w(115) + 3, 2.4);
  for (let s = 0; s < 4; s++) {
    const p = (k: number, yy: number, h: number): V3 => [C[k][0] * h, yy, C[k][1] * h];
    for (const [yy, h] of [[TOP, 8], [TOP + 9, 8], [TOP + 9, 4], [TOP + 22, 3]] as const) c.line(p(s, yy, h), p((s + 1) % 4, yy, h), 2, 0.25);
    c.line(p(s, TOP, 8), p(s, TOP + 9, 8), 2, 0.25);
    c.line(p(s, TOP + 9, 4), p(s, TOP + 22, 3), 2, 0.25);
  }
  c.line([0, TOP + 22, 0], [0, 330, 0], 3, 0.2);                     // the antenna
  return c;
}

/** the Leaning Tower of Pisa: a walled ground storey with blind arches, six open galleries of columns and arches
 *  round an inner wall, the belfry; leaning 4 degrees. 56 m */
function pisa(): Cloud {
  const c = new Cloud();
  const R = 7.7;
  const floors = [0, 11.5];
  for (let k = 0; k < 6; k++) floors.push(11.5 + 6.9 * (k + 1));
  // the ground storey: its wall and fifteen blind arches
  c.wall(R, 0, 11.5, 0.09);
  for (let i = 0; i < 15; i++) {
    const a0 = (i / 15) * Math.PI * 2, a1 = ((i + 1) / 15) * Math.PI * 2;
    const pts: V3[] = [];
    for (let s = 0; s <= 10; s++) { const a = a0 + (a1 - a0) * s / 10, y = 8 + 2.2 * Math.sin((s / 10) * Math.PI); pts.push([Math.cos(a) * (R + 0.05), y, Math.sin(a) * (R + 0.05)]); }
    c.path(pts, 2, 0.12);
    c.line([Math.cos(a0) * (R + 0.05), 0.5, Math.sin(a0) * (R + 0.05)], [Math.cos(a0) * (R + 0.05), 8, Math.sin(a0) * (R + 0.05)], 2, 0.15);
  }
  // the six galleries: thirty columns, arches over them, the inner wall behind
  c.wall(R - 1.1, 11.5, floors[floors.length - 1], 0.05);
  for (let f = 1; f < floors.length - 1; f++) {
    const y0 = floors[f], y1 = floors[f + 1];
    for (let i = 0; i < 30; i++) {
      const a0 = (i / 30) * Math.PI * 2, a1 = ((i + 1) / 30) * Math.PI * 2;
      c.line([Math.cos(a0) * R, y0 + 0.4, Math.sin(a0) * R], [Math.cos(a0) * R, y1 - 1.6, Math.sin(a0) * R], 2.4, 0.12);
      const pts: V3[] = [];
      for (let s = 0; s <= 6; s++) { const a = a0 + (a1 - a0) * s / 6, y = y1 - 1.6 + 0.8 * Math.sin((s / 6) * Math.PI); pts.push([Math.cos(a) * R, y, Math.sin(a) * R]); }
      c.path(pts, 2.4, 0.1);
    }
  }
  for (const y of floors) { c.ring(y, R + 0.25, 3, 0.15); c.ring(y + 0.5, R + 0.15, 2, 0.12); }
  // the belfry
  const b0 = floors[floors.length - 1], rb = 5.2;
  for (let i = 0; i < 16; i++) { const a = (i / 16) * Math.PI * 2; c.line([Math.cos(a) * rb, b0, Math.sin(a) * rb], [Math.cos(a) * rb, b0 + 4.2, Math.sin(a) * rb], 2.4, 0.1); }
  c.ring(b0 + 4.2, rb + 0.2, 3, 0.12); c.ring(b0 + 4.8, rb - 0.3, 3, 0.12);
  c.wall(rb - 0.6, b0, b0 + 4.2, 0.08);
  return c;
}

/** the Elizabeth Tower (Big Ben): a square shaft with tall panels, the clock stage with its four dials, the belfry
 *  and the spire with its pinnacles. 96 m */
function bigBen(): Cloud {
  const c = new Cloud();
  const sq = (h: number, y: number, dens: number, thick = 0.2) => {
    for (let s = 0; s < 4; s++) c.line([C[s][0] * h, y, C[s][1] * h], [C[(s + 1) % 4][0] * h, y, C[(s + 1) % 4][1] * h], dens, thick);
  };
  const H1 = 55, H2 = 70, H3 = 78, TOP = 96;
  // the shaft: corners, three panels a side, bands every six metres, the stone between
  for (const [sx, sz] of C) c.line([sx * 6, 0, sz * 6], [sx * 6, H1, sz * 6], 3, 0.25);
  for (let s = 0; s < 4; s++) {
    const [ax, az] = C[s], [bx, bz] = C[(s + 1) % 4];
    for (const t of [-0.5, 0, 0.5]) {
      const x = ((ax + bx) / 2) * 6 + ((bx - ax) / 2) * 6 * t, z = ((az + bz) / 2) * 6 + ((bz - az) / 2) * 6 * t;
      c.line([x, 3, z], [x, H1 - 1, z], 1.4, 0.12);
    }
    c.face([ax * 6, 0, az * 6], [bx * 6, 0, bz * 6], [bx * 6, H1, bz * 6], [ax * 6, H1, az * 6], 0.06);
  }
  for (let y = 0; y <= H1; y += 6) sq(6, y, y === 0 ? 2 : 1.2);
  // the clock stage, a little wider, a dial on each side: rim, hour marks, hands
  for (const [sx, sz] of C) c.line([sx * 6.9, H1, sz * 6.9], [sx * 6.9, H2, sz * 6.9], 3, 0.25);
  sq(6.9, H1, 2.4); sq(6.9, H2, 2.4);
  const dialY = 62.5, dr = 3.5;
  for (let s = 0; s < 4; s++) {
    const n = [[0, 1], [1, 0], [0, -1], [-1, 0]][s];
    const at = (dx: number, dy: number): V3 => (n[0] === 0 ? [dx, dialY + dy, n[1] * 6.95] : [n[0] * 6.95, dialY + dy, dx]);
    const rim: V3[] = [];
    for (let i = 0; i <= 48; i++) { const a = (i / 48) * Math.PI * 2; rim.push(at(Math.cos(a) * dr, Math.sin(a) * dr)); }
    c.path(rim, 4, 0.08);
    for (let h = 0; h < 12; h++) { const a = (h / 12) * Math.PI * 2; c.line(at(Math.cos(a) * dr * 0.8, Math.sin(a) * dr * 0.8), at(Math.cos(a) * dr * 0.95, Math.sin(a) * dr * 0.95), 4, 0.06); }
    c.line(at(0, 0), at(0, dr * 0.75), 4, 0.07);
    c.line(at(0, 0), at(dr * 0.45, -dr * 0.2), 4, 0.07);
    c.face(at(-6.9, -7.5), at(6.9, -7.5), at(6.9, 7.5), at(-6.9, 7.5), 0.03);
  }
  // the belfry: arches between corner posts
  for (const [sx, sz] of C) c.line([sx * 6, H2, sz * 6], [sx * 6, H3, sz * 6], 3, 0.2);
  sq(6, H3, 2.4);
  for (let s = 0; s < 4; s++) {
    const [ax, az] = C[s], [bx, bz] = C[(s + 1) % 4];
    for (let k = 0; k < 3; k++) {
      const pts: V3[] = [];
      for (let i = 0; i <= 10; i++) {
        const t = (k + i / 10) / 3, y = H3 - 2 + 1.2 * Math.sin((i / 10) * Math.PI);
        pts.push([(ax + (bx - ax) * t) * 6, y, (az + (bz - az) * t) * 6]);
      }
      c.path(pts, 2, 0.1);
    }
  }
  // the spire: four edges to the top, rings round it, a pinnacle at each corner
  for (const [sx, sz] of C) {
    c.line([sx * 6, H3, sz * 6], [0, TOP, 0], 3, 0.15);
    c.line([sx * 6.3, H3, sz * 6.3], [sx * 6.3, H3 + 5, sz * 6.3], 2.4, 0.1);
  }
  for (let y = H3 + 2; y < TOP - 1; y += 2.2) sq(6 * (1 - (y - H3) / (TOP - H3)), y, 1.4, 0.1);
  return c;
}

export const LANDMARKS = [
  { id: 'eiffel', name: 'Eiffel Tower', build: eiffel },
  { id: 'pisa', name: 'Pisa', build: pisa, lean: (4 * Math.PI) / 180 },
  { id: 'bigben', name: 'Big Ben', build: bigBen },
] as const;
export type LandmarkId = (typeof LANDMARKS)[number]['id'];

/** the landmark's n points, standing on its foot, fitted to `height` world units with its middle at `midY` */
export function landmark(id: LandmarkId, n: number, height: number, midY: number): Float32Array {
  const l = LANDMARKS.find((x) => x.id === id)!;
  const p = l.build().sample(n, 7);
  const lean = 'lean' in l ? l.lean : 0;
  let y0 = Infinity, y1 = -Infinity;
  for (let i = 0; i < n; i++) {
    if (lean) { const x = p[i * 3], y = p[i * 3 + 1]; p[i * 3] = x * Math.cos(lean) + y * Math.sin(lean); p[i * 3 + 1] = -x * Math.sin(lean) + y * Math.cos(lean); }
    y0 = Math.min(y0, p[i * 3 + 1]); y1 = Math.max(y1, p[i * 3 + 1]);
  }
  const k = height / (y1 - y0), mid = (y0 + y1) / 2;
  for (let i = 0; i < n * 3; i += 3) { p[i] *= k; p[i + 1] = (p[i + 1] - mid) * k + midY; p[i + 2] *= k; }
  return p;
}

/** which point of the landmark each pixel goes to: the picture's rows, top to bottom, take the landmark's points
 *  from the top down, each row left to right across it. Out: per pixel x, y, z and how high it lands (0 foot .. 1 top) */
export function matchByPlace(pts: Float32Array, cols: number, rows: number): Float32Array {
  const n = cols * rows, B = 262144;
  let y0 = Infinity, y1 = -Infinity;
  for (let i = 0; i < n; i++) { y0 = Math.min(y0, pts[i * 3 + 1]); y1 = Math.max(y1, pts[i * 3 + 1]); }
  const keys = new Float64Array(n);
  for (let i = 0; i < n; i++) keys[i] = Math.floor((y1 - pts[i * 3 + 1]) * 1e5) * B + i;
  keys.sort();
  const out = new Float32Array(n * 4);
  const row = new Float64Array(cols);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) { const i = keys[r * cols + c] % B; row[c] = Math.floor((pts[i * 3] + 0.3 * pts[i * 3 + 2] + 10) * 1e5) * B + i; }
    row.sort();
    for (let c = 0; c < cols; c++) {
      const i = row[c] % B, o = (r * cols + c) * 4;
      out[o] = pts[i * 3]; out[o + 1] = pts[i * 3 + 1]; out[o + 2] = pts[i * 3 + 2]; out[o + 3] = (pts[i * 3 + 1] - y0) / (y1 - y0);
    }
  }
  return out;
}
