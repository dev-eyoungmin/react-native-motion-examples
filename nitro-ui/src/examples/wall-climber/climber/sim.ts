// Wall Climber physics (v2) — the sticky jelly man that walks down a wall head over heels.
//
// The figure is a 3D mass-spring skeleton (18 nodes) in design space: x right, y down the wall, z out of the wall toward
// the viewer (the wall is z = 0). A stuck node is glued to its anchor on the wall (it only jiggles there, for the eye).
// Walking: after a pause the top of the figure peels off node by node, each one pulling a sticky strand off the wall that
// stretches and snaps; the peeled part curls out, swings over the part that still holds (the bottom 12%), slaps onto the
// wall below and sticks; then the other end peels. Like the real toy it lands face up, then back up, then face up again.
// A finger can grab any part: it comes off the wall, the pull peels its neighbours like a sticker, and on release the
// figure slaps back onto the wall where it is. Splay links + a landing fit keep the star shape, so limbs never fold into
// sticks.

export type ClimberEvent = { kind: 'splat' | 'slap' | 'peel' | 'pop' | 'grab'; x: number; y: number; s: number };
export type Phase = 'flying' | 'rest' | 'peel' | 'held' | 'loose' | 'fall';
/** a sticky print left on the wall where a bone was pressed when it peeled off (drawn by Skia, see wall.ts) */
export type Print = { ax: number; ay: number; bx: number; by: number; ra: number; rb: number; color: number; t: number; group: number };
type Node = {
  x: number; y: number; z: number; px: number; py: number; pz: number;
  stuck: boolean; ax: number; ay: number; lx: number; ly: number;   // anchor on the wall, and where it first landed
  r: number; grip: number; landT: number; peelT: number; cyc: number;   // cyc: the walking step it was last peeled in
  fx: number; fy: number;                                            // where it was stuck when this walking step began
  jx: number; jy: number; jvx: number; jvy: number;                 // jiggle of a stuck node around its anchor (drawn only)
};
type Link = { a: number; b: number; rest: number; k: number; bone: boolean };
type Strand = { i: number; x: number; y: number; age: number; broke: number };   // wall end; broke = s since it snapped (-1 = holding)

/** template pose (design px, y down, centred on the waist): big head, arms up in a V, legs apart, paddle hands and feet */
export const POSE: [number, number][] = [
  [0, -205], [0, -150], [0, -100], [0, -66], [0, -16], [0, 30],               // 0 head top, 1 head, 2 neck, 3 chest, 4 waist, 5 pelvis
  [-36, -72], [36, -72], [-78, -112], [78, -112], [-112, -150], [112, -150],  // 6/7 shoulders, 8/9 elbows, 10/11 hands
  [-22, 42], [22, 42], [-40, 100], [40, 100], [-56, 156], [56, 156],          // 12/13 hips, 14/15 knees, 16/17 feet
];
/** drawn capsules: node a, node b, radius at a, radius at b */
export const BONES: [number, number, number, number][] = [
  [0, 1, 44, 52], [1, 2, 52, 30],
  [2, 3, 32, 42], [3, 4, 42, 38], [4, 5, 38, 40],
  [3, 6, 30, 26], [3, 7, 30, 26], [6, 8, 26, 22], [7, 9, 26, 22], [8, 10, 22, 30], [9, 11, 22, 30],
  [5, 12, 34, 30], [5, 13, 34, 30], [12, 14, 30, 26], [13, 15, 30, 26], [14, 16, 26, 32], [15, 17, 26, 32],
];
const LINKS: [number, number, number][] = [
  // bones (same order as BONES): stiff core, stretchy limbs
  [0, 1, 0.95], [1, 2, 0.95], [2, 3, 0.95], [3, 4, 0.9], [4, 5, 0.9], [3, 6, 0.85], [3, 7, 0.85], [6, 8, 0.55], [7, 9, 0.55], [8, 10, 0.55], [9, 11, 0.55],
  [5, 12, 0.85], [5, 13, 0.85], [12, 14, 0.55], [13, 15, 0.55], [14, 16, 0.55], [15, 17, 0.55],
  // shape and bending
  [6, 7, 0.6], [12, 13, 0.6], [2, 6, 0.5], [2, 7, 0.5], [4, 6, 0.4], [4, 7, 0.4], [4, 12, 0.5], [4, 13, 0.5], [3, 12, 0.3], [3, 13, 0.3],
  [0, 2, 0.6], [1, 3, 0.6], [2, 4, 0.6], [3, 5, 0.6], [1, 5, 0.25],
  [6, 10, 0.35], [7, 11, 0.35], [12, 16, 0.4], [13, 17, 0.4], [1, 6, 0.3], [1, 7, 0.3], [4, 16, 0.2], [4, 17, 0.2],
  // splay: hands stay apart and away from the head, feet stay apart (v1 folded its limbs into sticks without these)
  [10, 11, 0.25], [8, 9, 0.3], [0, 10, 0.25], [0, 11, 0.25], [3, 8, 0.35], [3, 9, 0.35], [2, 10, 0.2], [2, 11, 0.2],
  [14, 15, 0.3], [16, 17, 0.25], [5, 14, 0.35], [5, 15, 0.35], [5, 16, 0.2], [5, 17, 0.2],
];
export const STRANDS = 6;
const PADS = [10, 11, 16, 17];
const G = 2000, KS = 55, PERSP = 2200, JW = 2 * Math.PI * 6, JZ = 0.16;
const NODE_R = POSE.map((_, i) => Math.max(0, ...BONES.map(([a, b, ra, rb]) => (a === i ? ra : b === i ? rb : 0))));
const BONE_LEN = BONES.map(([a, b]) => Math.hypot(POSE[a][0] - POSE[b][0], POSE[a][1] - POSE[b][1]));
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const strandMax = (n: Node) => 34 + n.r * 0.9;
const stuckAny = (ns: Node[]) => ns.some((n) => n.stuck);

export type Body = {
  id: number; color: number; nodes: Node[]; links: Link[]; strands: Strand[]; phase: Phase;
  flight?: { sx: number; sy: number; tx: number; ty: number; z: number; spin: number; angle: number };
  timer: number; keepY: number; gone: boolean; slapT: number; flips: number; looseT: number; lastAct: number;
  th: number; om: number; yh: number;   // walking step: fold angle (0 = flat above the hinge, π = flat below it), its speed, hinge line
  printed: boolean[];                    // per bone: already left its print since it last landed
  rp: Float64Array;                      // renderPos scratch: per node x, y, z, scale (reused every frame)
  dr: BodyDraw;                          // draw scratch (reused every frame)
};
type Held = { b: Body; i: number; sx: number; sy: number; ox: number; oy: number; tz: number; t0: number };
/** what the renderer needs per figure (reused arrays): caps 8 per capsule, ex 4 per capsule, face = head centre xy + head up xy */
export type BodyDraw = { caps: Float64Array; ex: Float64Array; color: number; facing: number; face: Float64Array };
const SUBH = 1 / 240, MAXSUB = 8;   // fixed physics substep; the per-substep damping constants below are tuned for it
const NCB = BONES.length + STRANDS;

export class ClimberSim {
  t = 0;
  bodies: Body[] = [];
  events: ClimberEvent[] = [];
  /** prints made since the app last took them */
  prints: Print[] = [];
  held: Held | null = null;
  W: number;
  H: number;
  private nextId = 1;
  constructor(W: number, H: number) { this.W = W; this.H = H; }

  throwAt(sx: number, sy: number, tx: number, ty: number) {
    const id = this.nextId++, angle = (Math.random() - 0.5) * 0.7;
    const nodes: Node[] = POSE.map((_, i) => ({
      x: 0, y: 0, z: 0, px: 0, py: 0, pz: 0, stuck: false, ax: 0, ay: 0, lx: 0, ly: 0,
      r: NODE_R[i], grip: PADS.includes(i) ? 2.3 : i <= 1 ? 2.0 : 1.8, landT: -9, peelT: -9, cyc: 0, fx: 0, fy: 0, jx: 0, jy: 0, jvx: 0, jvy: 0,
    }));
    const links = LINKS.map(([a, b, k], i) => ({ a, b, k, bone: i < BONES.length, rest: Math.hypot(POSE[a][0] - POSE[b][0], POSE[a][1] - POSE[b][1]) }));
    this.bodies.push({
      id, color: (id - 1) % 4, nodes, links, strands: [], phase: 'flying',
      flight: { sx, sy, tx, ty, z: 0, spin: (Math.random() < 0.5 ? -1 : 1) * (4 + Math.random() * 3), angle },
      timer: 0, keepY: 0, gone: false, slapT: -9, flips: 0, looseT: 0, lastAct: 0, th: 0, om: 0, yh: 0, printed: BONES.map(() => false),
      rp: new Float64Array(POSE.length * 4), dr: this.newDraw(id, 0),
    });
    // over 3 live figures: the oldest settled one lets go and falls away (removed once off-screen)
    for (let live = this.bodies.filter((b) => b.phase !== 'fall').length; live > 3; live--) {
      const o = this.bodies.find((b) => b.phase !== 'fall' && b.phase !== 'flying' && (!this.held || b !== this.held.b));
      if (!o) break;
      o.nodes.forEach((_, i) => this.unstick(o, i, 3));
      o.phase = 'fall';
    }
  }

  /** ex never changes per figure: bones (length, glitter seed), strands and unused slots [0, 0, 1, 0] */
  private newDraw(id: number, color: number): BodyDraw {
    const ex = new Float64Array(NCB * 4);
    for (let k = 0; k < NCB; k++) { if (k < BONES.length) { ex[k * 4] = BONE_LEN[k]; ex[k * 4 + 1] = (id * 7.31) % 50; } else ex[k * 4 + 2] = 1; }
    return { caps: new Float64Array(NCB * 8), ex, color, facing: 0, face: new Float64Array(4) };
  }

  /** flying figure: rigid template, spinning, big when close to us; into out: x, y, z, scale per node */
  flightPose(b: Body, out: Float64Array) {
    const f = b.flight!, z = f.z, e = 1 - (1 - z) * (1 - z);
    const cx = f.sx + (f.tx - f.sx) * e, cy = f.sy + (f.ty - f.sy) * e - Math.sin(Math.PI * z) * 190, s = 2.3 - 1.3 * z;
    const a = f.angle + f.spin * (1 - z) * (1 - z), ca = Math.cos(a), sa = Math.sin(a);
    for (let i = 0; i < POSE.length; i++) {
      const x = POSE[i][0], y = POSE[i][1];
      out[i * 4] = cx + (x * ca - y * sa) * s; out[i * 4 + 1] = cy + (x * sa + y * ca) * s; out[i * 4 + 2] = (1 - z) * 300; out[i * 4 + 3] = s;
    }
  }

  private acc = 0;
  /** fixed 1/240 s substeps off an accumulator (a sub-substep remainder carries over), at most 8 per frame, advanced in chunks of <= 4 */
  step(dt: number) {
    this.acc += dt;
    let n = Math.min(MAXSUB, Math.floor(this.acc / SUBH + 1e-6));
    this.acc = n === MAXSUB ? 0 : Math.max(0, this.acc - n * SUBH);
    while (n > 0) { const m = Math.min(n, 4); this.advance(m * SUBH, m); n -= m; }   // stiff springs: keep steps small
  }
  private advance(dt: number, sub: number) {
    this.t += dt;
    if (this.held && !this.bodies.includes(this.held.b)) this.held = null;
    for (const b of this.bodies) this.stepBody(b, dt, sub);
    const bs = this.bodies; let j = 0;   // drop the gone ones in place
    for (let i = 0; i < bs.length; i++) if (!bs[i].gone) bs[j++] = bs[i];
    bs.length = j;
  }

  // ---------------------------------------------------------------- finger
  /** the figure part under a screen point (front-most figure first) */
  pick(sx: number, sy: number) {
    for (let k = this.bodies.length - 1; k >= 0; k--) {
      const b = this.bodies[k];
      if (b.phase === 'flying' || b.phase === 'fall') continue;
      const P = this.renderPos(b);
      let best = -1, bd = 1e9;
      for (const [a, c, ra, rb] of BONES) {
        const ax = P[a * 4], ay = P[a * 4 + 1], bx = P[c * 4] - ax, by = P[c * 4 + 1] - ay;
        const h = clamp(((sx - ax) * bx + (sy - ay) * by) / Math.max(bx * bx + by * by, 1e-4), 0, 1);
        const dd = Math.hypot(sx - ax - bx * h, sy - ay - by * h) - (ra * P[a * 4 + 3] * (1 - h) + rb * P[c * 4 + 3] * h);
        if (dd < bd) { bd = dd; best = h < 0.5 ? a : c; }
      }
      if (bd < 30) return { b, i: best };
    }
    return null;
  }
  grab(sx: number, sy: number) {
    const hit = this.pick(sx, sy);
    if (!hit) return false;
    this.grabNode(hit.b, hit.i, sx, sy);
    return true;
  }
  grabNode(b: Body, i: number, sx?: number, sy?: number) {
    if (this.held) this.release();
    const P = this.renderPos(b), px = P[i * 4], py = P[i * 4 + 1];
    const fx = sx ?? px, fy = sy ?? py;
    this.held = { b, i, sx: fx, sy: fy, ox: px - fx, oy: py - fy, tz: 0, t0: this.t };
    b.phase = 'held';
    this.unstick(b, i, 1.5);
    this.events.push({ kind: 'grab', x: px, y: py, s: 1 });
  }
  drag(sx: number, sy: number) { if (this.held) { this.held.sx = sx; this.held.sy = sy; } }
  release() {
    const hd = this.held;
    if (!hd) return;
    this.held = null;
    const b = hd.b;
    if (!this.bodies.includes(b) || b.phase !== 'held') return;
    b.phase = 'loose'; b.looseT = this.t;
    for (const n of b.nodes) if (!n.stuck) n.pz = n.z + 2.6;   // let go: it springs back to the wall
  }

  // ---------------------------------------------------------------- the body
  private stepBody(b: Body, dt: number, sub: number) {
    if (b.phase === 'flying') {
      const f = b.flight!;
      f.z = Math.min(1, f.z + dt / 0.38);
      if (f.z < 1) return;
      // splat: every node lands flat and sticks; the jiggle springs get an outward kick (squash, then pull back in)
      const pose = b.rp; this.flightPose(b, pose);
      b.nodes.forEach((n, i) => {
        const x = pose[i * 4], y = pose[i * 4 + 1];
        n.x = n.px = n.ax = n.lx = x; n.y = n.py = n.ay = n.ly = y; n.z = n.pz = 0; n.stuck = true; n.landT = this.t;
        n.jx = n.jy = 0; n.jvx = (x - f.tx) * 5.5; n.jvy = (y - f.ty) * 5.5;
      });
      b.phase = 'rest'; b.timer = 1.0;
      this.events.push({ kind: 'splat', x: f.tx, y: f.ty, s: 1 });
      return;
    }
    const nodes = b.nodes;
    // jiggle springs (stuck nodes wobble around their anchors)
    for (const n of nodes) {
      n.jvx += (-JW * JW * n.jx - 2 * JZ * JW * n.jvx) * dt; n.jvy += (-JW * JW * n.jy - 2 * JZ * JW * n.jvy) * dt;
      n.jx = clamp(n.jx + n.jvx * dt, -34, 34); n.jy = clamp(n.jy + n.jvy * dt, -34, 34);
    }
    // landing spread: freshly landed anchors slide (a little) toward the template fitted to what is stuck
    if (nodes.some((n) => n.stuck && this.t - n.landT < 0.3)) {
      const tg = this.fit(b);
      if (tg) {
        const k = 1 - Math.exp(-14 * dt);
        nodes.forEach((n, i) => {
          if (!n.stuck || this.t - n.landT >= 0.3) return;
          let nx = n.ax + (tg[i][0] - n.ax) * k, ny = n.ay + (tg[i][1] - n.ay) * k;
          const dx = nx - n.lx, dy = ny - n.ly, dd = Math.hypot(dx, dy);
          if (dd > 45) { nx = n.lx + (dx / dd) * 45; ny = n.ly + (dy / dd) * 45; }
          n.ax = nx; n.ay = ny;
        });
      }
    }

    const h = SUBH, h2 = h * h;
    const held = this.held && this.held.b === b ? this.held : null, hi = held ? held.i : -1, links = b.links;
    // walking step: the peeled part folds over the hinge line like a page. The fold angle runs like a falling flap — a
    // slow sticky start (the peel), then gravity takes it (θ'' = 0.8 + 18 sin θ) — and every peeled node is pulled by a
    // spring toward where that fold puts it: core firmly, limbs loosely, so they lag, flop and stretch.
    if (b.phase === 'peel' && b.th < Math.PI) { b.om += (0.8 + 18 * Math.sin(b.th)) * dt; b.th = Math.min(Math.PI, b.th + b.om * dt); }
    const cth = Math.cos(b.th), sth = Math.sin(b.th);
    if (held) held.tz = Math.min(150, (this.t - held.t0) * 1100);
    for (let s = 0; s < sub; s++) {
      for (let ni = 0; ni < nodes.length; ni++) {
        const n = nodes[ni];
        if (n.stuck) { n.x = n.px = n.ax; n.y = n.py = n.ay; n.z = n.pz = 0; continue; }
        const vx = (n.x - n.px) * 0.995, vy = (n.y - n.py) * 0.995, vz = (n.z - n.pz) * 0.995;
        n.px = n.x; n.py = n.y; n.pz = n.z;
        let az = 0;
        // let go: back to the wall, harder and harder (a bit squeezed between stuck neighbours must still come down)
        if (b.phase === 'loose') az = -700 - 6000 * clamp((this.t - b.looseT - 0.3) / 0.6, 0, 1);
        // held: what hangs from the finger settles into a plane in front of the wall (it dangles, seen whole)
        else if (held) az = (held.tz * 0.8 - n.z) * 30 - vz * 6 / h;
        n.x += vx; n.y += vy + G * h2; n.z += vz + az * h2;
        if (b.phase === 'peel' && n.cyc === b.flips) {
          const D = b.yh - n.fy, k = (ni <= 5 ? 900 : 320) * h2;
          n.x += (n.fx - n.x) * k; n.y += (b.yh - D * cth - n.y) * k; n.z += (D * sth - n.z) * k;
          n.px += (n.x - n.px) * 0.012; n.py += (n.y - n.py) * 0.012; n.pz += (n.z - n.pz) * 0.012;   // a bit more damping while folding
        }
      }
      // sticky strands pull their node back toward the spot it came off
      for (let si = 0; si < b.strands.length; si++) {
        const st = b.strands[si], n = nodes[st.i];
        if (st.broke >= 0 || n.stuck) continue;
        const k = KS * h2;
        n.x += (st.x - n.x) * k; n.y += (st.y - n.y) * k; n.z -= n.z * k;
      }
      for (let it = 0; it < 8; it++) {
        for (let li = 0; li < links.length; li++) {
          const l = links[li], p = nodes[l.a], q = nodes[l.b], dx = q.x - p.x, dy = q.y - p.y, dz = q.z - p.z, L = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-3;
          const wp = p.stuck ? 0 : hi === l.a ? 0.1 : 1, wq = q.stuck ? 0 : hi === l.b ? 0.1 : 1, ws = wp + wq;
          if (!ws) continue;
          // across the peel line only the real bones hold: the body folds there like a hinge
          const k = !l.bone && p.stuck !== q.stuck ? l.k * 0.06 : l.k;
          const c = ((L - l.rest) / L) * k / ws;
          p.x += dx * c * wp; p.y += dy * c * wp; p.z += dz * c * wp; q.x -= dx * c * wq; q.y -= dy * c * wq; q.z -= dz * c * wq;
        }
        if (held) {
          // the finger: screen point back to the wall-space point at the held depth
          const n = nodes[held.i], cx = this.W / 2, cy = this.H * 0.45, sc = PERSP / (PERSP - held.tz);
          const tx = cx + (held.sx + held.ox - cx) / sc, ty = cy + (held.sy + held.oy - cy) / sc;
          n.x += (tx - n.x) * 0.5; n.y += (ty - n.y) * 0.5; n.z += (held.tz - n.z) * 0.5;
        }
        for (const n of nodes) if (!n.stuck && n.z < 0) { n.z = 0; n.px += (n.x - n.px) * 0.5; n.py += (n.y - n.py) * 0.5; }   // the wall, with a little friction
      }
      // stalled (nothing peeled or landed for a while): a crumpled stuck part is tenting the rest up off the wall —
      // press it flat; the links spread it out sideways instead
      if ((b.phase === 'loose' || b.phase === 'peel') && this.t - b.lastAct > (b.th >= Math.PI ? 0.3 : 1.2) && stuckAny(nodes)) {
        for (const n of nodes) if (!n.stuck && (b.phase === 'loose' || n.y > b.keepY)) n.z *= 0.8;   // (above the hinge it is still flipping)
      }
    }

    // strands: stretch, thin out, snap; the wall end shrinks into a droplet and is gone
    for (let si = 0; si < b.strands.length; si++) {
      const st = b.strands[si];
      st.age += dt;
      if (st.broke >= 0) { st.broke += dt; continue; }
      const n = nodes[st.i];
      if (n.stuck) { st.broke = 0.28; continue; }
      if (Math.sqrt((n.x - st.x) ** 2 + (n.y - st.y) ** 2 + n.z * n.z) > strandMax(n) || st.age > 0.6) {
        st.broke = 0;
        this.events.push({ kind: 'pop', x: st.x, y: st.y, s: n.r / 52 });
      }
    }
    const ss = b.strands; let sj = 0;
    for (let i = 0; i < ss.length; i++) if (ss[i].broke < 0.4) ss[sj++] = ss[i];
    ss.length = sj;

    const stuck = nodes.filter((n) => n.stuck);
    if (b.phase === 'fall') { if (nodes.every((n) => n.y > this.H + 300)) b.gone = true; return; }
    if (b.phase === 'held') {
      // the pull peels the neighbours like a sticker: a bone stretched past its grip lets its stuck end go
      for (let k = 0; k < BONES.length; k++) {
        const l = b.links[k], p = nodes[l.a], q = nodes[l.b];
        if (p.stuck === q.stuck) continue;
        const si = p.stuck ? l.a : l.b, f = p.stuck ? q : p;
        if (f.z > 4 && Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z) > l.rest * nodes[si].grip) this.unstick(b, si, 1.2);
      }
      return;
    }
    if (b.phase === 'rest') {
      b.timer -= dt;
      if (b.timer > 0) return;
      const sy = stuck.map((n) => n.y), lo = Math.max(...sy), hi = Math.min(...sy);
      if (hi > this.H - 520) {
        // reached the bottom: it lets go and drops away
        nodes.forEach((n, i) => this.unstick(b, i, 3));
        b.phase = 'fall';
        return;
      }
      b.keepY = lo - (lo - hi) * 0.12;   // only the very end (feet, or hands and head when upside down) holds
      b.phase = 'peel'; b.flips++; b.th = 0; b.om = 0; b.yh = b.keepY;
      for (const n of nodes) { n.fx = n.ax; n.fy = n.ay; }
      this.events.push({ kind: 'peel', x: (lo + hi) / 2, y: hi, s: 1 });
      return;
    }
    // 'peel' (walking) or 'loose' (just let go)
    if (b.phase === 'peel') {
      if (!stuck.length) { b.phase = 'loose'; b.looseT = this.t; }
      else {
        // the peel front runs from the far end toward the hinge: a node lets go once the fold would lift it 12 px
        for (const n of stuck) {   // (stuck is a copy, unstick doesn't touch it)
          if (n.y >= b.keepY || n.cyc === b.flips || ((b.yh - n.fy) * b.th < 12 && b.th < 2.5)) continue;
          this.unstick(b, nodes.indexOf(n), 1.2);
          n.cyc = b.flips;
        }
      }
    }
    const top = stuck.length ? Math.min(...stuck.map((n) => n.y)) : -1e9;
    let landed = 0, lx = 0, ly = 0;
    for (const n of nodes) {
      // (a node squeezed between stuck neighbours sits a few px out: after a let-go or a finished fold it sticks anyway)
      if (n.stuck || n.z > (b.phase === 'loose' || b.th > 3.05 ? 10 : 1.5) || this.t - n.peelT < 0.3) continue;
      const v = Math.hypot(n.x - n.px, n.y - n.py) / h;
      // walking: only what has swung below the holding end sticks; let go, or a stalled flip (pressed flat): anything touching
      const ok = b.phase === 'peel' && this.t - b.lastAct < 1.4 ? n.y > top + 20 && (v < 900 || b.th > 2.9) : v < 1800;
      if (ok) { this.land(b, n, h); landed++; lx += n.x; ly += n.y; }
    }
    if (landed && this.t - b.slapT > 0.25) {
      this.events.push({ kind: 'slap', x: lx / landed, y: ly / landed, s: Math.min(1, landed / 6) });
      b.slapT = this.t;
    }
    if (nodes.every((n) => n.stuck) && (b.phase === 'loose' || !nodes.some((n) => n.y < b.keepY && n.cyc !== b.flips))) { b.phase = 'rest'; b.timer = 0.55; }
    else if (b.phase === 'loose' && !nodes.some((n) => n.stuck) && nodes.every((n) => n.y > this.H + 300)) b.gone = true;
  }

  private unstick(b: Body, i: number, pop: number) {
    const n = b.nodes[i];
    if (!n.stuck) return;
    n.stuck = false; n.peelT = this.t; b.lastAct = this.t;
    // the bones that were pressed here leave their print (once per landing)
    BONES.forEach(([a, c, ra, rb], k) => {
      if ((a !== i && c !== i) || b.printed[k]) return;
      const o = b.nodes[a === i ? c : a];
      if (!o.stuck && this.t - o.peelT > 0.6) return;
      const pa = b.nodes[a], pc = b.nodes[c];
      this.prints.push({ ax: pa.ax, ay: pa.ay, bx: pc.ax, by: pc.ay, ra, rb, color: b.color, t: this.t, group: b.id * 1000 + b.flips });
      b.printed[k] = true;
    });
    n.x = n.px = n.ax + n.jx; n.y = n.py = n.ay + n.jy; n.z = 0; n.pz = -pop;
    n.jx = n.jy = n.jvx = n.jvy = 0;
    // a sticky strand from the spot it came off (a broken one's droplet gives up its slot)
    if (b.strands.length >= STRANDS) {
      const k = b.strands.findIndex((s) => s.broke >= 0);
      if (k >= 0) b.strands.splice(k, 1);
    }
    if (b.strands.length < STRANDS) b.strands.push({ i, x: n.x, y: n.y, age: 0, broke: -1 });
    // the stuck neighbours wobble toward the tug
    for (const m of b.nodes) {
      if (!m.stuck) continue;
      const dx = n.x - m.ax, dy = n.y - m.ay, dd = Math.hypot(dx, dy);
      if (dd < 170) { const k = (1 - dd / 170) * 1.6; m.jvx += dx * k; m.jvy += dy * k; }
    }
  }

  private land(b: Body, n: Node, h: number) {
    const vx = (n.x - n.px) / h, vy = (n.y - n.py) / h;
    n.stuck = true; n.landT = this.t; n.z = 0; b.lastAct = this.t;
    const ni = b.nodes.indexOf(n);
    BONES.forEach(([a, c], k) => { if (a === ni || c === ni) b.printed[k] = false; });
    n.ax = n.lx = n.x; n.ay = n.ly = n.y;
    n.jx = n.jy = 0; n.jvx = vx * 0.12; n.jvy = vy * 0.12;
    // the slap shakes everything already stuck nearby
    for (const m of b.nodes) {
      if (!m.stuck || m === n) continue;
      const dd = Math.hypot(m.ax - n.x, m.ay - n.y);
      if (dd < 200) { const k = (1 - dd / 200) * 0.06; m.jvx += vx * k; m.jvy += vy * k; }
    }
  }

  /** the template fitted (rotation, or rotation + mirror for back-up; no scale) to the stuck anchors; old anchors weigh more */
  private fit(b: Body): [number, number][] | null {
    const ws = b.nodes.map((n) => (n.stuck ? (this.t - n.landT < 0.3 ? 0.35 : 1) : 0));
    if (ws.filter((w) => w > 0).length < 4) return null;
    let W = 0, cx = 0, cy = 0, qx = 0, qy = 0;
    b.nodes.forEach((n, i) => { const w = ws[i]; W += w; cx += w * n.ax; cy += w * n.ay; qx += w * POSE[i][0]; qy += w * POSE[i][1]; });
    cx /= W; cy /= W; qx /= W; qy /= W;
    let best: [number, number][] | null = null, bestE = Infinity;
    for (const m of [1, -1]) {
      let sc = 0, ss = 0;
      b.nodes.forEach((n, i) => {
        const w = ws[i]; if (!w) return;
        const px = POSE[i][0] - qx, py = m * (POSE[i][1] - qy), ax = n.ax - cx, ay = n.ay - cy;
        sc += w * (px * ax + py * ay); ss += w * (px * ay - py * ax);
      });
      const th = Math.atan2(ss, sc), c = Math.cos(th), s = Math.sin(th);
      const tg = POSE.map(([x, y]) => { const px = x - qx, py = m * (y - qy); return [cx + px * c - py * s, cy + px * s + py * c] as [number, number]; });
      let e = 0;
      b.nodes.forEach((n, i) => { if (ws[i]) e += ws[i] * ((tg[i][0] - n.ax) ** 2 + (tg[i][1] - n.ay) ** 2); });
      if (e < bestE) { bestE = e; best = tg; }
    }
    return best;
  }

  // ---------------------------------------------------------------- for drawing
  /** per node (reused array): screen x, y (perspective: lifted parts come toward us and grow), lift z, scale */
  renderPos(b: Body): Float64Array {
    const P = b.rp;
    if (b.phase === 'flying') { this.flightPose(b, P); return P; }
    const cx = this.W / 2, cy = this.H * 0.45, nodes = b.nodes;
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i], x = n.stuck ? n.ax + n.jx : n.x, y = n.stuck ? n.ay + n.jy : n.y, z = n.stuck ? 0 : n.z, s = PERSP / (PERSP - Math.min(z, 900));
      P[i * 4] = cx + (x - cx) * s; P[i * 4 + 1] = cy + (y - cy) * s; P[i * 4 + 2] = z; P[i * 4 + 3] = s;
    }
    return P;
  }

  /** fills the figure's reused capsule arrays (ex is constant, set at creation) */
  draw(b: Body): BodyDraw {
    const P = this.renderPos(b), dr = b.dr, caps = dr.caps;
    dr.color = b.color;
    for (let k = 0; k < BONES.length; k++) {
      const [a, c, ra, rb] = BONES[k], o = k * 8;
      caps[o] = P[a * 4]; caps[o + 1] = P[a * 4 + 1]; caps[o + 2] = P[c * 4]; caps[o + 3] = P[c * 4 + 1];
      caps[o + 4] = ra * P[a * 4 + 3]; caps[o + 5] = rb * P[c * 4 + 3]; caps[o + 6] = P[a * 4 + 2]; caps[o + 7] = P[c * 4 + 2];
    }
    let j = BONES.length;
    for (let k = 0; k < b.strands.length; k++, j++) {
      const st = b.strands[k], n = b.nodes[st.i], o = j * 8;
      if (st.broke < 0) {
        const L = Math.hypot(n.x - st.x, n.y - st.y, n.z), th = Math.max(1.6, n.r * 0.2 * (1 - (0.85 * L) / strandMax(n)));
        caps[o] = st.x; caps[o + 1] = st.y; caps[o + 2] = P[st.i * 4]; caps[o + 3] = P[st.i * 4 + 1];
        caps[o + 4] = th * 1.3; caps[o + 5] = th; caps[o + 6] = 0; caps[o + 7] = P[st.i * 4 + 2];
      } else {
        const rr = n.r * 0.2 * Math.max(0, 1 - st.broke / 0.4);
        caps[o] = caps[o + 2] = st.x; caps[o + 1] = st.y; caps[o + 3] = st.y + 1;
        caps[o + 4] = rr; caps[o + 5] = rr * 0.8; caps[o + 6] = caps[o + 7] = 0;
      }
    }
    for (; j < NCB; j++) { const o = j * 8; caps[o] = caps[o + 1] = caps[o + 2] = caps[o + 3] = -9e3; caps[o + 4] = caps[o + 5] = caps[o + 6] = caps[o + 7] = 0; }
    // which side faces us: the 2D turn from the shoulder line to the spine (+1 = face up, -1 = back up)
    const rx = P[28] - P[24], ry = P[29] - P[25], ux = P[8] - P[20], uy = P[9] - P[21];
    dr.facing = -(rx * uy - ry * ux) / Math.max(Math.hypot(rx, ry) * Math.hypot(ux, uy), 1e-3);
    const hx = P[0] - P[4], hy = P[1] - P[5], hl = Math.max(Math.hypot(hx, hy), 1e-3), s = P[7];
    dr.face[0] = P[4]; dr.face[1] = P[5]; dr.face[2] = (hx / hl) * s; dr.face[3] = (hy / hl) * s;
    return dr;
  }
}
