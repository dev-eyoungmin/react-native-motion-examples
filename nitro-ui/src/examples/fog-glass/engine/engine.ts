// Fog Glass engine. The fog field (fog, smear, water film, last-wiped time) lives on the GPU and is updated by compute
// shaders; drops, the squeegee and its water bead run on the JS thread. TypeGPU (shaders.ts) on the screen's device.
import { d, tgpu, type TgpuRoot } from 'typegpu';
import { airFrag, airL, airVert, blitFrag, blitL, blitVert, dropFrag, dropL, dropVert, fieldFns, fieldL, mainFrag, mainL, mainVert, schema, toolFns, toolL } from './shaders';

export type Layout = { W: number; H: number; GX0: number; GY0: number; GX1: number; GY1: number; GR: number };
export type Tex = { w: number; h: number; data: Uint8Array };
export type Photo = { street: Tex; b1: Tex; b2: Tex; glow: Tex; gb1: Tex; gb2: Tex };
type Drop = { x: number; y: number; r: number; rt: number; gr: number; vx: number; vy: number; slide: boolean; pin: boolean; dist: number; hold: number; seed: number };
type Stamp = [number, number, number, number, number, number, number, number];   // x0 y0 x1 y1 radius value type slot

const P = { regrow: 0.008, edge: 1.8, delay: 4.0, wpc: 2.4, rslide: 7.0, winAt: 0.99, dry: 0.1, blade: 190 };
const CELL = 3, MAXD = 2000, MAXBEAD = 96, MAXPOSE = 160, MAXSTAMP = 768, MAXSLIDE = 192, MAXAIR = 96, PHOTO_H = 2400;
const BH = P.blade / 2, BEADVOL = 9000, FILLCAP = 45000, T = 5;

const mulberry = (a: number) => () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
const sst = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const ih = (x: number, y: number) => { let h = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
const vn2 = (x: number, y: number) => { const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi, u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  return (ih(xi, yi) * (1 - u) + ih(xi + 1, yi) * u) * (1 - v) + (ih(xi, yi + 1) * (1 - u) + ih(xi + 1, yi + 1) * u) * v; };
const vn1 = (x: number) => vn2(x, 17.3);
const wrapPi = (a: number) => a - Math.PI * Math.round(a / Math.PI);   // a blade is a line: angles are equal mod pi
const smoothDamp = (cur: number, target: number, vel: number, st: number, dt: number) => {
  const om = 2 / st, x = om * dt, e = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x), ch = cur - target, tmp = (vel + om * ch) * dt;
  return [target + (ch + tmp) * e, (vel - om * tmp) * e];
};

/** Design space is 1080 wide; the height follows the screen (a multiple of 12 so the field and score grids divide it). */
export function makeLayout(screenW: number, screenH: number, insetTop: number, insetBottom: number): Layout {
  const W = 1080, k = W / screenW, H = Math.round((W * screenH) / screenW / 12) * 12;
  return { W, H, GX0: 40, GY0: Math.round((insetTop + 74) * k), GX1: W - 40, GY1: Math.round(H - (insetBottom + 92) * k), GR: 56 };
}

export class Engine {
  readonly L: Layout; readonly FW: number; readonly FH: number; readonly SW: number; readonly SH: number;
  // public state for the HUD / haptics
  t = 0; pct = 0; clean = 0; won = false; winT = 0; firstWipe = -1; fill = 0; scrape = 0; squeak = 0;
  private device: GPUDevice; private ctx: GPUCanvasContext & { present?: () => void };
  private R = mulberry(7 * 9973 + 1);
  private drops: Drop[] = [];
  private air: { x: number; y: number; vx: number; vy: number; r: number }[] = [];
  private tool = { x: 0, y: 0, vx: 0, vy: 0, tx: 0, ty: 0, ang: 0, lx: 0, ly: 1, hx: 0, hy: 60, lift: 1, down: false, wasDown: false, bx: 0, by: 0, runT: 0, moving: 0 };
  private shakeT = -1; private shakeS = 0;
  private input: { down: boolean; pts: [number, number][]; x: number; y: number } = { down: false, pts: [], x: 0, y: 0 };
  private poses: number[] = []; private stamps: Stamp[] = []; private slides: Drop[] = [];
  private dirty: Uint32Array | null = null; private frameNo = 0; private lastScore = -99;
  // GPU
  private root: TgpuRoot;
  private g!: ReturnType<typeof createGpu> & { ring: { buf: GPUBuffer; busy: boolean; slides: Drop[] }[]; dirtyRead: GPUBuffer; dirtyBusy: boolean };
  private dropData = new Float32Array((MAXD + MAXBEAD) * 8);
  private airData = new Float32Array(MAXAIR * 4);
  private poseData = new Float32Array(MAXPOSE * 4);
  private stampData = new Float32Array(MAXSTAMP * 8);
  private zeros = new Uint32Array(1 + MAXSLIDE);
  private cuData = new Float32Array(20); private uniData = new Float32Array(24); private bb = [0, 0, 0, 0];
  private head = new Int32Array(0); private nxt = new Int32Array(0); private scoreM = new Uint32Array(0);   // reused each frame
  private still: [number, number][] = [[0, 0]];

  constructor(device: GPUDevice, ctx: GPUCanvasContext & { present?: () => void }, fmt: GPUTextureFormat, L: Layout, photo: Photo, canvasPx: [number, number], renderScale = 0.8) {
    this.device = device; this.ctx = ctx; this.L = L; this.root = tgpu.initFromDevice({ device });
    this.FW = L.W / CELL; this.FH = L.H / CELL; this.SW = this.FW / 4; this.SH = this.FH / 4;
    ctx.configure({ device, format: fmt, alphaMode: 'opaque' });
    this.buildGpu(fmt, photo, canvasPx, renderScale);
    this.reset();
  }

  // ---------------------------------------------------------------- input (design-space coordinates)
  pointerDown(x: number, y: number) { this.input.down = true; this.input.x = x; this.input.y = y; this.input.pts = [[x, y]]; }
  pointerMove(x: number, y: number) { if (this.input.down) this.input.pts.push([x, y]); }
  pointerUp() { this.input.down = false; }
  shake() { this.fill = 0; if (this.shakeT < 0) this.shakeT = 0; }

  reset() {
    const L = this.L, R = (this.R = mulberry(7 * 9973 + 1));
    this.t = 0; this.pct = 0; this.clean = 0; this.won = false; this.winT = 0; this.firstWipe = -1; this.fill = 0; this.dirty = null; this.lastScore = -99;
    this.drops = []; this.air = []; this.shakeT = -1; this.shakeS = 0;
    Object.assign(this.tool, { x: L.W * 0.7, y: L.GY1 - 260, tx: L.W * 0.7, ty: L.GY1 - 260, vx: 0, vy: 0, ang: 0, lx: 0, ly: 1, hx: 0, hy: 60, lift: 1, down: false, wasDown: false, runT: 0, moving: 0 });
    this.input = { down: false, pts: [], x: 0, y: 0 };
    // old condensation trails + beads, then the fresh fog
    const stamps: Stamp[] = [];
    for (let k = 0; k < 6; k++) {
      let x = L.GX0 + 70 + R() * (L.GX1 - L.GX0 - 140); const r = 8 + R() * 4; let y = L.GY0 + 120 + R() * (L.GY1 - L.GY0) * 0.55;
      const level = 0.62 + 0.18 * R(), sd0 = R() * 100; let px = x, py = y, n = 0;
      for (; y < L.GY1 - 12; y += 3) {
        x += (vn1(y * 0.02 + sd0) - 0.5) * 1.6;
        if (R() < 0.015) this.newDrop(x + (R() - 0.5) * 4, y, 1.2 + R() * 1.8, true);
        if (++n % 8 === 0) { stamps.push([px, py, x, y, r * (0.8 + 0.25 * vn1(y * 0.03 + sd0)), level, 2, 0]); px = x; py = y; }
      }
      this.newDrop(x, L.GY1 - 10, 6 + R() * 2.5, true);
    }
    for (let k = 0; k < 90; k++) this.newDrop(L.GX0 + 30 + R() * (L.GX1 - L.GX0 - 60), L.GY1 - 10 - R() * 130, 1.4 + 3.6 * R() * R(), true);
    for (let k = 0; k < 160; k++) this.newDrop(L.GX0 + 20 + R() * (L.GX1 - L.GX0 - 40), L.GY0 + 20 + R() * (L.GY1 - L.GY0 - 40), 1.0 + 1.4 * R(), true);
    this.writeCU(0, 1 / 60, 0, Math.min(stamps.length, MAXSTAMP), [0, 0, 0, 0]);
    this.uploadStamps(stamps);
    const enc = this.device.createCommandEncoder(), cp = enc.beginComputePass(), g = this.g;
    g.pInit.with(cp).dispatchWorkgroups(Math.ceil(this.FW / 16), Math.ceil(this.FH / 16));
    g.pWipe.with(cp).dispatchWorkgroups(Math.ceil(this.FW / 16), Math.ceil(this.FH / 16));
    cp.end(); this.device.queue.submit([enc.finish()]);
  }

  // ---------------------------------------------------------------- one frame
  frame(dtIn: number) {
    const dt = Math.min(1 / 30, Math.max(1 / 240, dtIn)), L = this.L;
    this.t += dt; const t = this.t; this.frameNo++;
    this.poses.length = 0; this.stamps.length = 0; this.slides.length = 0;
    const tool = this.tool;
    // input -> blade sweeps
    const inp = this.input;
    if (inp.pts.length) {
      const pts = inp.pts; pts.unshift([inp.x, inp.y]);
      this.strokeTo(pts, t, dt); if (this.firstWipe < 0) this.firstWipe = t;
      const e = pts[pts.length - 1]; inp.x = e[0]; inp.y = e[1]; pts.length = 0;
    } else if (inp.down) { this.still[0][0] = inp.x; this.still[0][1] = inp.y; this.strokeTo(this.still, t, dt); }
    tool.down = inp.down; if (inp.down) { tool.tx = inp.x; tool.ty = inp.y; }
    if (tool.wasDown && !tool.down) this.depositBead(0.6);
    if (!tool.wasDown && tool.down) { tool.bx = tool.tx; tool.by = tool.ty; }
    tool.wasDown = tool.down;
    if (this.won && !tool.down && t - this.winT > 0.3) { tool.tx = L.W + 320; tool.ty = L.H * 0.86; }
    if (tool.down && this.shakeT >= 0 && this.shakeT < 0.5) this.shakeT = 1 - this.shakeT;
    this.stepTool(dt, t);
    this.stepDrops(dt, t);
    // squeak = blade moving fast over glass that is already clean
    this.squeak = tool.down && tool.moving > 300 && this.scrape < 3 ? clamp((tool.moving - 300) / 900, 0, 1) : 0;
    this.encode(t, dt);
  }

  // ---------------------------------------------------------------- squeegee
  private bladeSide() { const tl = this.tool; return Math.sign(tl.lx * -Math.sin(tl.ang) + tl.ly * Math.cos(tl.ang)) || 1; }
  private bladeN(): [number, number, number, number] { const ca = Math.cos(this.tool.ang), sa = Math.sin(this.tool.ang), sd = this.bladeSide(); return [ca, sa, -sa * sd, ca * sd]; }
  private newDrop(x: number, y: number, r: number, pin = false, rt = r, gr = 0) {
    if (this.drops.length < MAXD && rt > 0.6) this.drops.push({ x, y, r, rt: Math.max(r, rt), gr, vx: 0, vy: 0, slide: false, pin, dist: 0, hold: 0, seed: this.R() * 100 });
  }
  private rrectSd(x: number, y: number) {
    const L = this.L, cx = (L.GX0 + L.GX1) / 2, cy = (L.GY0 + L.GY1) / 2, hx = (L.GX1 - L.GX0) / 2 - L.GR, hy = (L.GY1 - L.GY0) / 2 - L.GR;
    const qx = Math.abs(x - cx) - hx, qy = Math.abs(y - cy) - hy;
    return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - L.GR;
  }
  /** the bead stays on the glass when the blade lifts or turns back */
  private depositBead(frac: number) {
    const tool = this.tool, R = this.R, [ca, sa, nx, ny] = this.bladeN(), v0 = this.fill * frac; this.fill -= v0;
    if (v0 < 0.005) return;
    if (tool.by + Math.abs(sa) * BH > this.L.GY1 - 34 && Math.abs(sa) < 0.6) return;   // pulled down to the bottom seal: it drains away
    if (v0 < 0.12) {   // a thin bead just leaves a wet line that dries
      this.stamps.push([tool.bx - ca * (BH - 4) + nx * 7, tool.by - sa * (BH - 4) + ny * 7, tool.bx + ca * (BH - 4) + nx * 7, tool.by + sa * (BH - 4) + ny * 7, 3, 0.3 + v0 * 3, 0, 0]);
      return;
    }
    let vol = v0 * BEADVOL, guard = 0;
    while (vol > 8 && guard++ < 40) {
      const r = Math.min(Math.cbrt(vol), 2.5 + 5.5 * R() * R() + 3 * v0), s = (R() * 2 - 1) * (BH - 8), off = 6 + r * 0.7;
      const x = tool.bx + ca * s + nx * off, y = tool.by + sa * s + ny * off;
      if (this.rrectSd(x, y) < -r - 2) this.newDrop(x, y, r * 0.6, false, r, 30);
      vol -= r * r * r;
    }
  }
  private aimBlade(dx: number, dy: number, dt: number) {
    const tool = this.tool, L = Math.hypot(dx, dy); if (L < dt * 90) return;
    const mx = dx / L, my = dy / L;
    if (mx * tool.lx + my * tool.ly < -0.3) { this.depositBead(0.6); tool.lx = mx; tool.ly = my; }   // turned back: the bead stays behind
    else { const k = 1 - Math.exp(-dt * 12); tool.lx += (mx - tool.lx) * k; tool.ly += (my - tool.ly) * k; const l = Math.hypot(tool.lx, tool.ly) || 1; tool.lx /= l; tool.ly /= l; }
    tool.ang += wrapPi(Math.atan2(my, mx) + Math.PI / 2 - tool.ang) * (1 - Math.exp(-dt * 16));
  }
  /** one frame of finger path -> blade sub-steps (sent to the GPU), drops scooped, squeegee artifacts */
  private strokeTo(pts: [number, number][], now: number, dt: number) {
    const tool = this.tool, R = this.R, [fx, fy] = pts[0], [ex, ey] = pts[pts.length - 1], a0 = tool.ang;
    this.aimBlade(ex - fx, ey - fy, dt);
    const a1 = tool.ang; let total = 0;
    for (let k = 1; k < pts.length; k++) total += Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]);
    const moving = total > 0.5 ? 1 : 0, step = Math.max(3, total / (MAXPOSE - 2));
    const push = (x: number, y: number, a: number) => { if (this.poses.length < MAXPOSE * 4) this.poses.push(x, y, a, moving); };
    if (total < 0.5) push(ex, ey, a1);
    else {
      let acc = 0; push(fx, fy, a0);
      for (let k = 1; k < pts.length; k++) {
        const [x0, y0] = pts[k - 1], [x1, y1] = pts[k], L = Math.hypot(x1 - x0, y1 - y0); if (L < 0.01) continue;
        const n = Math.max(1, Math.ceil(L / step));
        for (let s = 1; s <= n; s++) { const u = s / n, w = (acc + L * u) / total; push(x0 + (x1 - x0) * u, y0 + (y1 - y0) * u, a0 + wrapPi(a1 - a0) * w); }
        acc += L;
      }
    }
    // drops in the way are scooped into the bead
    const ps = this.poses, np = ps.length / 4;
    const bx0 = Math.min(fx, ex) - BH - 40, bx1 = Math.max(fx, ex) + BH + 40, by0 = Math.min(fy, ey) - BH - 40, by1 = Math.max(fy, ey) + BH + 40;
    for (const d of this.drops) {
      if (d.r <= 0 || d.x < bx0 || d.x > bx1 || d.y < by0 || d.y > by1) continue;
      for (let k = 0; k < np; k += 2) {
        const ca = Math.cos(ps[k * 4 + 2]), sa = Math.sin(ps[k * 4 + 2]), dx = d.x - ps[k * 4], dy = d.y - ps[k * 4 + 1];
        if (Math.abs(-dx * sa + dy * ca) < T + 3 + d.r * 0.6 && Math.abs(dx * ca + dy * sa) < BH - 2) { this.fill += d.r ** 3 / BEADVOL; d.r = 0; d.rt = 0; break; }
      }
    }
    if (total > 0.5) {
      const ca = Math.cos(a1), sa = Math.sin(a1), [, , nx, ny] = this.bladeN();
      // tiny drops along the end lines (visual only: below the 'dirty drop' size)
      if (R() < total * 0.01) { const s = (R() < 0.5 ? -1 : 1) * (BH + (R() - 0.5) * 4), q = (R() - 0.5) * 8, r = 0.8 + 0.7 * R(), x = ex + ca * s - sa * q, y = ey + sa * s + ca * q; if (this.rrectSd(x, y) < -r - 2) this.newDrop(x, y, r, true); }
      // a full bead leaks: drops left behind the blade
      const f = this.fill;
      if (f > 0.6 && R() < total * 0.012 * (f - 0.55)) { const s = (R() * 2 - 1) * (BH - 10), r = 1.8 + 1.8 * R(), x = ex + ca * s - nx * (10 + r), y = ey + sa * s - ny * (10 + r); if (this.rrectSd(x, y) < -r - 2) { this.newDrop(x, y, r, true); this.fill -= r ** 3 / BEADVOL; } }
    }
    tool.bx = ex; tool.by = ey; tool.moving = total / dt; void now;
  }
  private stepTool(dt: number, t: number) {
    const tool = this.tool, R = this.R, L = this.L;
    if (tool.down) { const k = 1 - Math.exp(-dt / 0.012), nx = tool.x + (tool.tx - tool.x) * k, ny = tool.y + (tool.ty - tool.y) * k; tool.vx = (nx - tool.x) / dt; tool.vy = (ny - tool.y) / dt; tool.x = nx; tool.y = ny; }
    else { [tool.x, tool.vx] = smoothDamp(tool.x, tool.tx, tool.vx, 0.07, dt); [tool.y, tool.vy] = smoothDamp(tool.y, tool.ty, tool.vy, 0.07, dt); tool.moving = 0; }
    if (this.shakeT >= 0) { this.shakeT += dt / 0.7; if (this.shakeT >= 1) this.shakeT = -1; }
    this.shakeS = this.shakeT >= 0 ? Math.sin(Math.PI * Math.min(1, this.shakeT)) : 0;
    const pressed = tool.down && this.shakeT < 0;
    tool.lift += ((pressed ? 0 : 1) - tool.lift) * (1 - Math.exp(-dt * (pressed ? 22 : 9)));
    // the handle trails the stroke and leans down toward the hand holding it
    let hx = -tool.lx * 0.75, hy = -tool.ly * 0.75 + 0.55; const hm = Math.hypot(hx, hy);
    if (hm < 1e-3) { hx = 0; hy = 0.45; } else if (hm < 0.45) { hx *= 0.45 / hm; hy *= 0.45 / hm; }
    const kh = 1 - Math.exp(-dt * 9); tool.hx += (hx * 95 - tool.hx) * kh; tool.hy += (hy * 95 - tool.hy) * kh;
    // water running off the blade: along a steep blade it runs to the lower end; a full bead overflows
    tool.runT -= dt;
    const [ca, sa, nx, ny] = this.bladeN(), steep = Math.abs(sa);
    if (tool.down && tool.runT <= 0 && (this.fill > 1 || (steep > 0.5 && tool.moving > 150 && this.fill > 0.18))) {
      const rt = 7.6 + 2.6 * R(), sEnd = (sa >= 0 ? 1 : -1) * (steep > 0.3 ? 1 : R() < 0.5 ? 1 : -1) * (BH - 3);
      const x = tool.bx + ca * sEnd + nx * 6, y = tool.by + sa * sEnd + ny * 6 + 3;
      if (this.rrectSd(x, y) < -rt - 4) { this.newDrop(x, y, rt * 0.55, false, rt, 22); this.fill = Math.max(0, this.fill - rt ** 3 / BEADVOL); }
      tool.runT = 0.16 + 0.22 * R();
    }
    // shaking the blade flings the water off
    if (this.shakeT >= 0 && this.shakeT < 0.7) for (let k = 0; k < 4; k++) if (R() < dt * 50 && this.air.length < MAXAIR) {
      const s = (R() * 2 - 1) * BH * 0.9, sg = R() < 0.5 ? -1 : 1, sp = 250 + 450 * R();
      this.air.push({ x: tool.x + ca * s, y: tool.y + sa * s, vx: nx * sg * sp + (R() - 0.5) * 120, vy: ny * sg * sp - 120 - 200 * R(), r: 2 + 2.5 * R() });
    }
    for (const d of this.air) { d.vy += 2600 * dt; d.x += d.vx * dt; d.y += d.vy * dt; }
    const air = this.air; let na = 0;
    for (let i = 0; i < air.length; i++) { const d = air[i]; if (d.y < L.H + 60 && d.x > -60 && d.x < L.W + 60) air[na++] = d; }
    air.length = na;
    void t;
  }

  // ---------------------------------------------------------------- drops (growth from the fog they eat arrives from the GPU a frame or two later)
  private stepDrops(dt: number, now: number) {
    const R = this.R, L = this.L;
    for (const d of this.drops) {
      if (d.r <= 0) continue;
      if (d.r < d.rt) d.r = Math.min(d.rt, d.r + d.gr * dt);                         // swelling
      if (!d.slide && d.r > P.rslide * (d.pin ? 1.25 : 1)) { d.slide = true; d.hold = 0.05 + 0.12 * R(); }
      if (!d.slide) { d.vx = 0; d.vy = 0; continue; }
      // stick-slip: the contact line snags on tiny defects, waits, then lets go
      if (d.hold > 0) { d.hold -= dt; d.vy *= Math.exp(-dt * 20); }
      else {
        if (R() < dt * 1.4 * clamp(1.6 - (d.r - P.rslide) / 3.5, 0.15, 1)) d.hold = 0.1 + 0.55 * R() * R();
        const vt = Math.min(760, (d.r - P.rslide * 0.8) * 80), mod = 0.45 + 0.9 * vn1(d.y * 0.013 + d.seed * 7.7);
        d.vy += (vt * mod - d.vy) * Math.min(1, dt * 5);
      }
      d.vx = (vn1(d.y * 0.017 + d.seed * 3.1) - 0.5) * 1.1 * d.vy;                   // meander
      const ox = d.x, oy = d.y; d.x += d.vx * dt; d.y += d.vy * dt;
      if (this.slides.length < MAXSLIDE && this.stamps.length < MAXSTAMP) { this.stamps.push([ox, oy, d.x, d.y, d.r * 0.78, 0, 1, this.slides.length]); this.slides.push(d); }
      d.dist += Math.hypot(d.x - ox, d.y - oy);
      // it leaves a dotted line of tiny droplets behind, and now and then a real bead
      const sp = Math.hypot(d.vx, d.vy) || 1, bx = -d.vx / sp, by = -d.vy / sp;
      while (d.dist > d.r * 0.9 && d.r > 2) {
        d.dist -= d.r * 0.9;
        const big = R() < 0.07; if (!big && R() > 0.5) continue;
        const rr = big ? d.r * (0.26 + 0.14 * R()) : 0.7 + 0.8 * R(), back = d.r * 1.25 + rr + 1.5, side = (R() - 0.5) * 1.3 * d.r;
        this.newDrop(d.x + bx * back - by * side, d.y + by * back + bx * side, rr, true);
        d.r = Math.cbrt(Math.max(0, d.r ** 3 - rr ** 3)); d.rt = d.r;
      }
      if (d.r < P.rslide * 0.72) { d.slide = false; d.pin = true; d.vy = 0; d.vx = 0; }
      if (d.y > L.GY1 - d.r - 2 || this.rrectSd(d.x, d.y) > -d.r - 2) { d.y = Math.min(d.y, L.GY1 - d.r - 2); d.slide = false; d.pin = true; d.vy = 0; d.vx = 0; }
    }
    // merge overlapping drops (hash grid)
    const HS = 24, HCX = Math.ceil(L.W / HS), HCY = Math.ceil(L.H / HS), n = this.drops.length;
    if (this.head.length !== HCX * HCY) this.head = new Int32Array(HCX * HCY);
    if (this.nxt.length < n) this.nxt = new Int32Array(n * 2);
    const head = this.head.fill(-1), nxt = this.nxt;
    for (let i = 0; i < n; i++) { const d = this.drops[i]; if (d.r <= 0) continue; const k = clamp(Math.floor(d.y / HS), 0, HCY - 1) * HCX + clamp(Math.floor(d.x / HS), 0, HCX - 1); nxt[i] = head[k]; head[k] = i; }
    for (let i = 0; i < n; i++) {
      const a = this.drops[i]; if (a.r <= 0) continue;
      const gx = Math.floor(a.x / HS), gy = Math.floor(a.y / HS);
      for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) {
        const X = gx + ox, Y = gy + oy; if (X < 0 || Y < 0 || X >= HCX || Y >= HCY) continue;
        for (let j = head[Y * HCX + X]; j !== -1; j = nxt[j]) {
          if (j <= i) continue; const b = this.drops[j]; if (b.r <= 0) continue;
          if (Math.hypot(a.x - b.x, a.y - b.y) > (a.r + b.r) * 0.82) continue;
          const ma = a.r ** 3, mb = b.r ** 3, m = ma + mb, ta = Math.max(a.rt, a.r) ** 3, tb = Math.max(b.rt, b.r) ** 3;
          a.x = (a.x * ma + b.x * mb) / m; a.y = (a.y * ma + b.y * mb) / m; a.r = Math.cbrt(m); a.rt = Math.cbrt(ta + tb); a.gr = Math.max(a.gr, b.gr);
          a.slide = a.slide || b.slide; a.vy = Math.max(a.vy, b.vy); a.hold = Math.min(a.hold, b.hold); a.pin = a.pin && b.pin && !a.slide; b.r = 0; b.rt = 0;
        }
      }
    }
    const ds = this.drops; let nk = 0;
    for (let i = 0; i < n; i++) { const d = ds[i]; if (d.r > 0 && Math.max(d.r, d.rt) > 0.6) ds[nk++] = d; }
    ds.length = nk;
    void now;
  }

  // ---------------------------------------------------------------- GPU
  private buildGpu(fmt: GPUTextureFormat, photo: Photo, canvasPx: [number, number], renderScale: number) {
    const dev = this.device, BU = GPUBufferUsage;
    const buf = (size: number, usage: number) => dev.createBuffer({ size: Math.ceil(size / 16) * 16, usage });
    // readback: what the GPU measured comes back through these (a frame or two late)
    const ring = [0, 1, 2, 3].map(() => ({ buf: buf((1 + MAXSLIDE) * 4, BU.MAP_READ | BU.COPY_DST), busy: false, slides: [] as Drop[] }));
    const dirtyRead = buf(this.SW * this.SH * 4, BU.MAP_READ | BU.COPY_DST);
    this.g = { ...createGpu(this.root, fmt, this.L, this.FW, this.FH, this.SW, this.SH, photo, canvasPx, renderScale), ring, dirtyRead, dirtyBusy: false };
  }
  private writeCU(now: number, dt: number, nPose: number, nStamp: number, bb: number[]) {
    const L = this.L, f = this.cuData;
    f[0] = now; f[1] = dt; f[2] = nPose; f[3] = nStamp; f[4] = bb[0]; f[5] = bb[1]; f[6] = bb[2]; f[7] = bb[3];
    f[8] = L.GX0; f[9] = L.GY0; f[10] = L.GX1; f[11] = L.GY1; f[12] = L.GR; f[13] = P.delay; f[14] = P.regrow; f[15] = P.edge; f[16] = P.dry; f[17] = L.H; f[18] = 0; f[19] = 0;
    this.device.queue.writeBuffer(this.g.cu, 0, f);
  }
  private uploadStamps(list: Stamp[]) {
    const n = Math.min(list.length, MAXSTAMP), a = this.stampData;
    for (let k = 0; k < n; k++) a.set(list[k], k * 8);
    if (n) this.device.queue.writeBuffer(this.g.stamps, 0, a, 0, n * 8);
    return n;
  }
  private encode(t: number, dt: number) {
    const g = this.g, dev = this.device, L = this.L, tool = this.tool;
    // ---- compute inputs
    const np = Math.min(MAXPOSE, this.poses.length / 4), bb = this.bb;
    bb[0] = 1e9; bb[1] = 1e9; bb[2] = -1e9; bb[3] = -1e9;
    for (let k = 0; k < np; k++) {
      const x = this.poses[k * 4], y = this.poses[k * 4 + 1]; const pd = this.poseData; pd[k * 4] = x; pd[k * 4 + 1] = y; pd[k * 4 + 2] = this.poses[k * 4 + 2]; pd[k * 4 + 3] = this.poses[k * 4 + 3];
      bb[0] = Math.min(bb[0], x - BH - 8); bb[1] = Math.min(bb[1], y - BH - 8); bb[2] = Math.max(bb[2], x + BH + 8); bb[3] = Math.max(bb[3], y + BH + 8);
    }
    if (np) dev.queue.writeBuffer(g.poses, 0, this.poseData, 0, np * 4);
    const ns = this.uploadStamps(this.stamps);
    this.writeCU(t, dt, np, ns, bb);
    dev.queue.writeBuffer(g.cnt, 0, this.zeros);
    // ---- render inputs: drops + the bead on the blade's leading edge (render only)
    const nd = Math.min(this.drops.length, MAXD), dd = this.dropData;
    for (let k = 0; k < nd; k++) { const d = this.drops[k], o = k * 8; dd[o] = d.x; dd[o + 1] = d.y; dd[o + 2] = d.r; dd[o + 3] = 0; dd[o + 4] = d.vx; dd[o + 5] = d.vy; }
    let nb = 0;
    if (tool.down && this.shakeT < 0 && this.fill > 0.015) {
      const [ca, sa, nx, ny] = this.bladeN(), rb0 = 2.6 + 5.0 * Math.sqrt(Math.min(1.25, this.fill));
      for (let s = -BH + 5; s <= BH - 5 && nb < MAXBEAD; s += 2.5) {
        const low = Math.max(0, (sa * s) / BH) * Math.abs(sa);
        const rb = rb0 * (0.8 + 0.4 * vn1(s * 0.045 + t * 0.6)) * (1 + 0.8 * low) * (1 - 0.55 * sst(BH - 26, BH - 5, Math.abs(s))), off = 5 + rb * 0.7, o = (nd + nb) * 8;
        dd[o] = tool.x + ca * s + nx * off; dd[o + 1] = tool.y + sa * s + ny * off; dd[o + 2] = rb; dd[o + 3] = 0; dd[o + 4] = 0; dd[o + 5] = 0; nb++;
      }
    }
    const ndr = nd + nb; if (ndr) dev.queue.writeBuffer(g.drops, 0, dd, 0, ndr * 8);
    const na = Math.min(this.air.length, MAXAIR); for (let k = 0; k < na; k++) { const d = this.air[k]; const ad = this.airData; ad[k * 4] = d.x; ad[k * 4 + 1] = d.y; ad[k * 4 + 2] = d.r; ad[k * 4 + 3] = d.vy; }
    if (na) dev.queue.writeBuffer(g.air, 0, this.airData, 0, na * 4);
    const glow = this.won ? sst(0, 1.4, t - this.winT) : 0;
    const angR = tool.ang + this.shakeS * 0.55 * Math.sin(Math.max(0, this.shakeT) * Math.PI * 7);
    const u = this.uniData;
    u[0] = L.W; u[1] = L.H; u[2] = t; u[3] = glow; u[4] = this.winT; u[5] = this.won ? 1 : 0; u[6] = L.GR; u[7] = 0; u[8] = L.GX0; u[9] = L.GY0; u[10] = L.GX1; u[11] = L.GY1;
    u[12] = tool.lift; u[13] = this.fill; u[14] = this.shakeS; u[15] = this.bladeSide(); u[16] = tool.x; u[17] = tool.y; u[18] = angR; u[19] = 0; u[20] = tool.hx; u[21] = tool.hy; u[22] = (PHOTO_H - L.H) / 2; u[23] = PHOTO_H;
    dev.queue.writeBuffer(g.uni, 0, u);
    // ---- encode
    const enc = dev.createCommandEncoder(), wg = [Math.ceil(this.FW / 16), Math.ceil(this.FH / 16)] as const;
    const cp = enc.beginComputePass();
    g.pWipe.with(cp).dispatchWorkgroups(wg[0], wg[1]);
    g.pRegrow.with(cp).dispatchWorkgroups(wg[0], wg[1]);
    const doScore = !g.dirtyBusy && this.frameNo - this.lastScore >= 6;
    if (doScore) g.pScore.with(cp).dispatchWorkgroups(Math.ceil(this.SW / 8), Math.ceil(this.SH / 8));
    cp.end();
    const slot = g.ring.find((s) => !s.busy);
    if (slot) { enc.copyBufferToBuffer(g.cnt, 0, slot.buf, 0, (1 + MAXSLIDE) * 4); slot.slides.length = 0; for (const d of this.slides) slot.slides.push(d); }
    if (doScore) enc.copyBufferToBuffer(g.dirty, 0, g.dirtyRead, 0, this.SW * this.SH * 4);
    const dp = enc.beginRenderPass({ colorAttachments: [{ view: g.tDrop.createView(), loadOp: 'clear', clearValue: { r: 0, g: 0, b: 0, a: 0 }, storeOp: 'store' }] });
    if (ndr) g.pDrop.with(dp).draw(6, ndr); dp.end();
    const mp = enc.beginRenderPass({ colorAttachments: [{ view: g.tOut.createView(), loadOp: 'clear', clearValue: { r: 0, g: 0, b: 0, a: 1 }, storeOp: 'store' }] });
    g.pMain.with(mp).draw(3);
    g.pTool.with(mp).draw(6);
    if (na) g.pAir.with(mp).draw(6, na);
    mp.end();
    const bp = enc.beginRenderPass({ colorAttachments: [{ view: this.ctx.getCurrentTexture().createView(), loadOp: 'clear', clearValue: { r: 0, g: 0, b: 0, a: 1 }, storeOp: 'store' }] });
    g.pBlit.with(bp).draw(3); bp.end();
    dev.queue.submit([enc.finish()]);
    this.ctx.present?.();
    // ---- read back what the GPU measured (a frame or two late)
    if (slot) {
      slot.busy = true;
      slot.buf.mapAsync(GPUMapMode.READ).then(() => {
        const a = new Uint32Array(slot.buf.getMappedRange().slice(0)); slot.buf.unmap(); slot.busy = false;
        const removed = a[0] / 1000; this.fill += removed / FILLCAP; this.scrape = this.scrape * 0.7 + 0.3 * removed;
        slot.slides.forEach((d, k) => { const got = a[1 + k] / 1000; if (d.r > 0 && got > 0) { d.r = Math.cbrt(d.r ** 3 + got * P.wpc * 0.55); d.rt = Math.max(d.rt, d.r); } });
      }).catch(() => { slot.busy = false; });
    }
    if (doScore) {
      g.dirtyBusy = true; this.lastScore = this.frameNo;
      g.dirtyRead.mapAsync(GPUMapMode.READ).then(() => {
        this.dirty = new Uint32Array(g.dirtyRead.getMappedRange().slice(0)); g.dirtyRead.unmap(); g.dirtyBusy = false;
        this.updateScore();
      }).catch(() => { g.dirtyBusy = false; });
    }
  }
  private updateScore() {
    const dm = this.dirty; if (!dm) return;
    if (this.scoreM.length !== dm.length) this.scoreM = new Uint32Array(dm.length);
    const m = this.scoreM; m.set(dm); const SW = this.SW, SH = this.SH;
    for (const d of this.drops) if (d.r > 1.6) { const x = Math.floor(d.x / 12), y = Math.floor(d.y / 12); if (x >= 0 && y >= 0 && x < SW && y < SH && m[y * SW + x] === 0) m[y * SW + x] = 1; }
    let inside = 0, clean = 0; for (let k = 0; k < m.length; k++) { if (m[k] === 2) continue; inside++; if (m[k] === 0) clean++; }
    this.clean = inside ? clean / inside : 0; this.pct = Math.floor(this.clean * 100);
    if (!this.won && this.clean >= P.winAt && this.firstWipe >= 0) { this.won = true; this.winT = this.t; }
  }
}

/** buffers, textures and pipelines on one TypeGPU root; the buffers JS writes to are handed back as plain GPUBuffers */
function createGpu(root: TgpuRoot, fmt: GPUTextureFormat, L: Layout, FW: number, FH: number, SW: number, SH: number, photo: Photo, canvasPx: [number, number], renderScale: number) {
  const dev = root.device;
  const tex = (t: Tex) => { const g = root.createTexture({ size: [t.w, t.h], format: 'rgba8unorm' }).$usage('sampled'); dev.queue.writeTexture({ texture: root.unwrap(g) }, t.data as Uint8Array<ArrayBuffer>, { bytesPerRow: t.w * 4 }, [t.w, t.h]); return g; };
  const tBgS = tex(photo.street), tBgB1 = tex(photo.b1), tBgB2 = tex(photo.b2), tSgS = tex(photo.glow), tSgB1 = tex(photo.gb1), tSgB2 = tex(photo.gb2);
  const tFog = root.createTexture({ size: [FW, FH], format: 'rgba8unorm' }).$usage('sampled', 'storage');
  const tDrop = root.createTexture({ size: [L.W, L.H], format: 'rg16float' }).$usage('sampled', 'render');
  const outW = Math.max(16, Math.round(canvasPx[0] * renderScale)), outH = Math.max(16, Math.round(canvasPx[1] * renderScale));
  const tOut = root.createTexture({ size: [outW, outH], format: 'rgba8unorm' }).$usage('sampled', 'render');
  const smp = root.createSampler({ magFilter: 'linear', minFilter: 'linear', addressModeU: 'clamp-to-edge', addressModeV: 'clamp-to-edge' });
  const n = FW * FH;
  const uni = root.createBuffer(schema.U).$usage('uniform'), cu = root.createBuffer(schema.CU).$usage('uniform');
  const state = root.createBuffer(d.arrayOf(d.vec4f, n)).$usage('storage'), stat = root.createBuffer(d.arrayOf(d.vec2f, n)).$usage('storage');
  const poses = root.createBuffer(d.arrayOf(d.vec4f, MAXPOSE)).$usage('storage'), stamps = root.createBuffer(d.arrayOf(d.vec4f, MAXSTAMP * 2)).$usage('storage');
  const cnt = root.createBuffer(d.arrayOf(d.atomic(d.u32), 1 + MAXSLIDE)).$usage('storage'), dirty = root.createBuffer(d.arrayOf(d.u32, SW * SH)).$usage('storage');
  const drops = root.createBuffer(d.arrayOf(schema.Drop, MAXD + MAXBEAD)).$usage('storage'), air = root.createBuffer(d.arrayOf(d.vec4f, MAXAIR)).$usage('storage');
  // compute: the fog field
  const F = fieldFns(FW, FH, CELL, BH);
  const bgField = root.createBindGroup(fieldL, { cu, state, stat, poses, stamps, cnt, fogTex: tFog, dirty });
  const pInit = root.createComputePipeline({ compute: F.init }).with(bgField), pWipe = root.createComputePipeline({ compute: F.wipe }).with(bgField);
  const pRegrow = root.createComputePipeline({ compute: F.regrow }).with(bgField), pScore = root.createComputePipeline({ compute: F.score }).with(bgField);
  // render: drops -> drop target; window, tool, flung drops -> tOut; tOut -> screen
  const MAXB: GPUBlendState = { color: { operation: 'max', srcFactor: 'one', dstFactor: 'one' }, alpha: { operation: 'max', srcFactor: 'one', dstFactor: 'one' } };
  const PREMUL: GPUBlendState = { color: { operation: 'add', srcFactor: 'one', dstFactor: 'one-minus-src-alpha' }, alpha: { operation: 'add', srcFactor: 'one', dstFactor: 'one-minus-src-alpha' } };
  const tool = toolFns(BH);
  const pDrop = root.createRenderPipeline({ vertex: dropVert, fragment: dropFrag, targets: { format: 'rg16float', blend: MAXB } }).with(root.createBindGroup(dropL, { drops, u: uni }));
  const pMain = root.createRenderPipeline({ vertex: mainVert, fragment: mainFrag, targets: { format: 'rgba8unorm' } })
    .with(root.createBindGroup(mainL, { u: uni, smp, bgS: tBgS, bgB1: tBgB1, bgB2: tBgB2, sgS: tSgS, sgB1: tSgB1, sgB2: tSgB2, fogT: tFog, dropT: tDrop }));
  const pTool = root.createRenderPipeline({ vertex: tool.vert, fragment: tool.frag, targets: { format: 'rgba8unorm', blend: PREMUL } }).with(root.createBindGroup(toolL, { u: uni, smp, fogT: tFog, envT: tBgB1 }));
  const pAir = root.createRenderPipeline({ vertex: airVert, fragment: airFrag, targets: { format: 'rgba8unorm', blend: PREMUL } }).with(root.createBindGroup(airL, { u: uni, dr: air }));
  const pBlit = root.createRenderPipeline({ vertex: blitVert, fragment: blitFrag, targets: { format: fmt } }).with(root.createBindGroup(blitL, { s: smp, t: tOut }));
  // build the shaders now (as plain pipeline creation would), not on the first frame
  for (const p of [pInit, pWipe, pRegrow, pScore, pDrop, pMain, pTool, pAir, pBlit]) p.initSync();
  return {
    uni: root.unwrap(uni), cu: root.unwrap(cu), poses: root.unwrap(poses), stamps: root.unwrap(stamps), cnt: root.unwrap(cnt), dirty: root.unwrap(dirty), drops: root.unwrap(drops), air: root.unwrap(air),
    tDrop: root.unwrap(tDrop), tOut: root.unwrap(tOut), outW, outH, pInit, pWipe, pRegrow, pScore, pDrop, pMain, pTool, pAir, pBlit,
  };
}
