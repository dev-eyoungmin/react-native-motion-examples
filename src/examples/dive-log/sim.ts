// The water, the boat and the diver, stepped at a fixed 120 Hz on the UI thread (Reanimated frame callback).
//  - The surface is a row of columns, each a damped spring tied to its neighbours (the 1D wave equation with a
//    little restoring force): a push at one place runs outward as ripples. The ends soak waves up.
//  - The motorboat runs in from the left with the diver standing on the foredeck, bow up while it is fast, a wave
//    pushed up ahead of the bow and white water left behind the motor, and settles as it slows to a stop. It rides
//    the surface (heave and pitch as damped springs toward the water under its hull). The diver's weight dips the
//    bow; pushing off rocks the boat back and sends it drifting a little.
//  - The diver (scuba gear on) stands on the foredeck, arms down. The dive: crouches, springs forward off the bow
//    reaching out with both arms, and flies stretched out, turning over at a steady rate so the body lies along the
//    flight as the hands meet the water: hands first, then head, body and fins through the same hole. Under water they
//    glide in that line until the fins are in, then swim the logged profile, the body along the path. Near the top
//    they come upright and at the surface tread water, head and shoulders out.
//  - Every pose is a frame of an authored animation (the Quaternius mannequin, see diver-frames); the code only places
//    a frame (by the feet while they are on the deck, by the pelvis after) and turns it as a whole.
//  - The entry, from the moment the hands touch: the crown thrown up on both sides as a dense spray of droplets
//    (faster first, each with its own speed and angle, so it opens into a fan and comes apart by itself); air
//    dragged down behind the body (the cavity) that pinches off into bubbles; the jet that the closing cavity throws
//    up out of the middle; foam on the surface and a pale cloud of air under it.
//  - Droplets fly under gravity with a little air drag and make a small ripple where they fall back in.
//  - Bubbles rise toward their terminal speed, wobble, grow as the pressure drops (Boyle), and pop at the surface.
import { clamp, lerp, sstep } from './kit';
import { L, LEN, U_BOTTOM, pathAt } from './profile';
import { CROUCH, LAUNCH, NPTS, PTS, P_FIN, P_HAND, P_HEAD, P_MOUTH, P_PELVIS, P_TOE, ROW_N, ROW_START, STAND, SWIM, TREAD } from './diver-frames';

export const DT = 1 / 120;
/** points per second², for the dive and everything thrown into the air (about 22 points to a metre at the diver's size) */
export const G = 260;
// the diver: frames of the atlas in diver-frames, drawn at SF points per sprite pixel
export const SF = 0.72;
/** crouching down (seconds), then the launch frames on the deck and in the air (frames a second) */
const CROUCH_T = 0.5, FLY_FPS = 14;
const PUSH_FPS = 16;
/** the launch frames with the feet still on the deck; the one after is the first in the air */
const ON_DECK = 3;
/** the push frames turned back about the feet by up to this much (degrees), so the body unfolds upward and the jump
 *  goes up and out; it turns over in the air instead */
const PUSH_TILT = -15;
/** the frame held in the air (stretched out), and the swim frame the glide starts from */
const FLY_HELD = 7, GLIDE = 4;
/** the swim cycle: points swum per frame */
const SWIM_STEP = 4.2;
/** the pelvis this far under the surface while treading water (head and shoulders out) */
const SURF_DY = 6.5;

/** the angle (degrees, as drawn) of the line from the fin tips to point k of frame f */
function axis(f: number, k: number) {
  'worklet';
  const o = f * NPTS;
  return (Math.atan2(PTS[o + k + 1] - PTS[o + P_FIN + 1], PTS[o + k] - PTS[o + P_FIN]) * 180) / Math.PI;
}
function meanAxis(r: number) {
  let a = 0;
  for (let i = 0; i < ROW_N[r]; i++) a += axis(ROW_START[r] + i, P_HEAD);
  return a / ROW_N[r];
}
/** the body line of the swim frames on average: a swim frame is turned by the heading less this */
const SWIM_AX = meanAxis(SWIM);

/** the boat sprite (Kenney "Watercraft Kit" boat-speed-j, CC0, rendered from the side as pixels, see
 *  scripts/dive-log/boat-pixel.py): 110 x 37 pixels, its waterline row, and the pixel on the foredeck where the diver stands */
export const BOAT = { w: 110, h: 37, wl: 24, fx: 84, fy: 11 };
/** half the boat's length, in points */
const HL = (BOAT.w / 2) * SF;
const BOAT_X = 43; // the middle of the boat where it stops (the motor clear of the left edge)
/** it runs in from this far left, over ARRIVE_T seconds, coming to rest PAUSE seconds before the dive */
const ARRIVE = 90, ARRIVE_T = 1.5, PAUSE = 0.55;

// surface columns, every DXC points from XL, a little past both edges of the screen
export const NC = 214, DXC = 2, XL = -18;

export type Pool = { n: number; x: number[]; y: number[]; vx: number[]; vy: number[]; r: number[]; a: number[]; b: number[] };
export type World = {
  stamp: number; T: number; last: number; acc: number; seed: number; warm: number;
  /** 0 standing on the boat, 1 crouching and pushing off, 2 in the air (and going in), 3 in the water, 4 afloat */
  phase: number;
  /** the frame drawn (an index into the atlas), the point of it placed at x, y (the feet on the deck, the pelvis after),
   *  and how far it is turned (degrees) */
  fi: number; anc: number; rot: number;
  /** that point and its velocity (in the air) */
  x: number; y: number; vx: number; vy: number;
  /** the body line, degrees (0 right, 90 straight down, -90 up); in the air it turns from hd0 to he over te seconds */
  hd: number; hd0: number; he: number; te: number;
  tPrep: number; pvx: number;
  /** going in: the body's line crosses the surface at holeX; e is how far past it the pelvis is along that line, sp the
   *  speed along it; lhp and lpf the hands and the fin tips from the pelvis along the body; hdIn the line it ends up on */
  e: number; sp: number; inH: number; lhp: number; lpf: number; hdIn: number;
  /** distance along the profile and the speed along it; the offset left over from the dive, fading */
  u: number; v: number; ox: number; oy: number;
  /** distance swum and time afloat drive the swim and tread cycles */
  swim: number; idle: number;
  /** the leading point (the hands going in, the head after) and the trailing one (the fin tips) */
  lx: number; ly: number; fx: number; fy: number;
  tRel: number; tImp: number; tUnder: number; tFeet: number; tEnd: number; tSurf: number;
  impX: number; holeX: number; S: number; yEnd: number;
  /** how far the body has slid in since the head went in */
  ent: number;
  /** the boat: middle at the waterline, pitch (degrees, bow down +), their rates, drift, and the diver's weight on it */
  bx: number; by: number; bth: number; bvy: number; bw: number; bvx: number; load: number;
  h: number[]; hv: number[]; ha: number[];
  /** droplets: b is the shade (0 white .. 1 the palest blue) */
  drops: Pool; bub: Pool; foam: Pool; cloud: Pool;
  cav: number; pinched: number; pinchY: number; jetT: number;
  breath: number; surfaced: number; tread: number;
  /** the last two pictures of the screen (see dive.tsx) */
  pics: { dispose(): void }[];
};

function zeros(n: number) { 'worklet'; const a: number[] = []; for (let i = 0; i < n; i++) a.push(0); return a; }
function pool(cap: number): Pool {
  'worklet';
  return { n: 0, x: zeros(cap), y: zeros(cap), vx: zeros(cap), vy: zeros(cap), r: zeros(cap), a: zeros(cap), b: zeros(cap) };
}
function add(p: Pool, x: number, y: number, vx: number, vy: number, r: number, a: number, b: number) {
  'worklet';
  if (p.n >= p.x.length) return;
  const i = p.n++;
  p.x[i] = x; p.y[i] = y; p.vx[i] = vx; p.vy[i] = vy; p.r[i] = r; p.a[i] = a; p.b[i] = b;
}
function kill(p: Pool, i: number) {
  'worklet';
  const j = --p.n;
  p.x[i] = p.x[j]; p.y[i] = p.y[j]; p.vx[i] = p.vx[j]; p.vy[i] = p.vy[j]; p.r[i] = p.r[j]; p.a[i] = p.a[j]; p.b[i] = p.b[j];
}

export function makeWorld(stamp: number, delay: number): World {
  'worklet';
  return {
    stamp, T: -delay, last: -1, acc: 0, seed: 7 + stamp * 101, warm: 0,
    phase: 0, fi: ROW_START[STAND], anc: P_TOE, rot: 0, x: BOAT_X, y: L.ys - 10, vx: 0, vy: 0, hd: -90, hd0: 0, he: 0, te: 1, tPrep: -1, pvx: 0, e: 0, sp: 0, inH: 0, lhp: 12, lpf: 22, hdIn: 85,
    u: 0, v: 0, ox: 0, oy: 0, swim: 0, idle: 0,
    lx: 0, ly: 0, fx: 0, fy: 0,
    tRel: -1, tImp: -1, tUnder: -1, tFeet: -1, tEnd: -1, tSurf: -1,
    impX: L.x0, holeX: L.x0, S: 1, yEnd: 0, ent: 0,
    bx: BOAT_X - ARRIVE, by: L.ys + 0.7, bth: 1.6, bvy: 0, bw: 0, bvx: 0, load: 1,
    h: zeros(NC), hv: zeros(NC), ha: zeros(NC),
    drops: pool(900), bub: pool(240), foam: pool(360), cloud: pool(70),
    cav: 0, pinched: 0, pinchY: 0, jetT: -1,
    breath: 0.9, surfaced: 0, tread: 0,
    pics: [],
  };
}

/** a seeded random number in [0, 1), so every run splashes the same way */
export function rnd(W: World) {
  'worklet';
  let t = (W.seed = (W.seed + 0x6d2b79f5) | 0);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

// ---------- the surface ----------
/** a slow swell that is always there, a point or so */
export function swell(x: number, T: number) { 'worklet'; return 0.75 * Math.sin(0.041 * x - 1.15 * T) + 0.45 * Math.sin(0.093 * x + 0.75 * T + 1.3); }
/** the height of the surface at x (screen y, down is +) */
export function surfY(W: World, x: number) {
  'worklet';
  const f = (x - XL) / DXC;
  let i = Math.floor(f);
  if (i < 0) i = 0;
  if (i > NC - 2) i = NC - 2;
  const a = clamp(f - i);
  return L.ys + W.h[i] * (1 - a) + W.h[i + 1] * a + swell(x, W.T);
}
/** push the surface around x: dv points a second downward (negative: upward), spread as a bell of width sig */
export function kick(W: World, x: number, sig: number, dv: number) {
  'worklet';
  const i0 = Math.max(1, Math.floor((x - 3 * sig - XL) / DXC)), i1 = Math.min(NC - 2, Math.ceil((x + 3 * sig - XL) / DXC));
  for (let i = i0; i <= i1; i++) { const d = (XL + i * DXC - x) / sig; W.hv[i] += dv * Math.exp(-0.5 * d * d); }
}
function waves(W: World, dt: number) {
  'worklet';
  const h = W.h, v = W.hv, a = W.ha;
  const c2 = (62 * 62) / (DXC * DXC); // ripples run out at about 60 points a second
  for (let i = 1; i < NC - 1; i++) {
    const edge = i < 14 ? 14 - i : i > NC - 15 ? i - (NC - 15) : 0;
    a[i] = c2 * (h[i - 1] + h[i + 1] - 2 * h[i]) - 14 * h[i] - (1.7 + edge * 1.6) * v[i];
  }
  for (let i = 1; i < NC - 1; i++) { v[i] += a[i] * dt; h[i] += v[i] * dt; }
  h[0] = h[1]; h[NC - 1] = h[NC - 2];
}

// ---------- the boat ----------
/** a pixel of the boat sprite, where it is on the screen now */
export function boatPoint(W: World, px: number, py: number) {
  'worklet';
  const lx = (px - BOAT.w / 2) * SF, ly = (py - BOAT.wl) * SF;
  const r = (W.bth * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r);
  return [W.bx + lx * c - ly * s, W.by + lx * s + ly * c];
}
function boat(W: World, dt: number) {
  'worklet';
  // running in: where it is on the eased path, and how fast (the same curve, differentiated); 0 before it sets off
  const sr = (W.T + PAUSE + ARRIVE_T) / ARRIVE_T, s = clamp(sr);
  const v = sr > 0 && sr < 1 ? ((3 * ARRIVE) / ARRIVE_T) * (1 - s) * (1 - s) : 0;
  const half = HL - 6, ya = surfY(W, W.bx - half), yb = surfY(W, W.bx + half), ym = surfY(W, W.bx);
  const ty = (ya + yb + 2 * ym) / 4 + 0.7 * W.load;
  // a motorboat lifts its bow while it runs fast and settles as it slows (bow down is +)
  const tth = (Math.atan2(yb - ya, 2 * half) * 180) / Math.PI + 1.6 * W.load - 0.028 * v;
  W.bvy += (60 * (ty - W.by) - 9 * W.bvy) * dt;
  W.by += W.bvy * dt;
  W.bw += (45 * (tth - W.bth) - 7 * W.bw) * dt;
  W.bth += W.bw * dt;
  if (s < 1) {
    // slowing to a stop: the bow pushes the water up ahead of it, the stern drags a dip, and the propeller leaves
    // white water behind the motor that spreads back and thins away
    W.bx = BOAT_X - ARRIVE * Math.pow(1 - s, 3);
    if (v > 1) { kick(W, W.bx + HL - 3, 4, -0.012 * v); kick(W, W.bx - HL + 3, 5, 0.006 * v); }
    if (v > 12 && rnd(W) < v / 170) {
      add(W.foam, W.bx - HL + 2 - 5 * rnd(W), 0, -(0.15 + 0.35 * rnd(W)) * v, 0, 0.7 + 1.3 * rnd(W), 0, 0.8 + 1.0 * rnd(W));
    }
  } else {
    W.bvx *= Math.exp(-dt / 0.9);
    W.bx += W.bvx * dt;
  }
}

// ---------- the diver ----------
/** where point k of the frame drawn is on the screen */
export function bodyPt(W: World, k: number) {
  'worklet';
  const o = W.fi * NPTS;
  const dx = (PTS[o + k] - PTS[o + W.anc]) * SF, dy = (PTS[o + k + 1] - PTS[o + W.anc + 1]) * SF;
  const r = (W.rot * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r);
  return [W.x + dx * c - dy * s, W.y + dx * s + dy * c];
}
/** where the regulator is, for the bubbles the diver breathes out */
function mouth(W: World) {
  'worklet';
  return bodyPt(W, P_MOUTH);
}
function addBubble(W: World, x: number, y: number, r0: number, vy: number) {
  'worklet';
  // r: the radius where it was let go; b: the depth there (m); a: wobble phase; vx: wobble size
  add(W.bub, x, y, 0.6 + 1.6 * rnd(W) * Math.min(1, r0), vy, r0, rnd(W) * 6.28, Math.max(0, (y - L.ys) / L.pxm));
}
/** the leading point (the hands going in, the head after) and the trailing one (the fin tips) */
function ends(W: World) {
  'worklet';
  const a = bodyPt(W, W.phase <= 2 ? P_HAND : P_HEAD), b = bodyPt(W, P_FIN);
  W.lx = a[0]; W.ly = a[1]; W.fx = b[0]; W.fy = b[1];
}
/** the feet on the foredeck, upright, frame f */
function onDeck(W: World, f: number, rot: number) {
  'worklet';
  const d = boatPoint(W, BOAT.fx, BOAT.fy);
  W.fi = f; W.anc = P_TOE; W.rot = rot; W.x = d[0]; W.y = d[1];
}
/** launch frame k on the deck, turned back by its share of the tilt */
function pushRot(k: number) { 'worklet'; return (PUSH_TILT * k) / (ON_DECK - 1); }
/** the pelvis from the feet, launch frame k turned by its tilt, in points */
function pushPelvis(k: number) {
  'worklet';
  const o = (ROW_START[LAUNCH] + k) * NPTS;
  const dx = (PTS[o + P_PELVIS] - PTS[o + P_TOE]) * SF, dy = (PTS[o + P_PELVIS + 1] - PTS[o + P_TOE + 1]) * SF;
  const r = (pushRot(k) * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r);
  return [dx * c - dy * s, dx * s + dy * c];
}
// (a worklet captures the functions it calls when it is defined, so each one sits above its callers)
function release(W: World) {
  'worklet';
  // the feet leave the deck: from here the pelvis flies (with the speed the push gave it, from the last two frames on
  // the deck) and the body turns over at a steady rate, from the line it has now to the line of the flight where the
  // hands meet the water, so it goes in straight. Then the rest follows the hands in through the same hole.
  W.phase = 2; W.tRel = W.T;
  const a = pushPelvis(ON_DECK - 2), b = pushPelvis(ON_DECK - 1);
  const pvx = (b[0] - a[0]) * PUSH_FPS, vy = (b[1] - a[1]) * PUSH_FPS;
  const p = bodyPt(W, P_PELVIS);
  W.anc = P_PELVIS; W.x = p[0]; W.y = p[1]; W.vy = vy;
  W.fi = ROW_START[LAUNCH] + ON_DECK;
  W.hd0 = axis(W.fi, P_HAND) + PUSH_TILT; W.hd = W.hd0; W.rot = PUSH_TILT;
  // the hands of the held frame, from the pelvis, once it is turned to the line of the flight he
  const fh = ROW_START[LAUNCH] + FLY_HELD, oh = fh * NPTS, ah = axis(fh, P_HAND);
  const hx = (PTS[oh + P_HAND] - PTS[oh + P_PELVIS]) * SF, hy = (PTS[oh + P_HAND + 1] - PTS[oh + P_PELVIS + 1]) * SF;
  // the hands go in at the start of the profile: the forward speed that takes them there (close to what the push gave)
  let he = 60, te = 0.5, vx = pvx;
  for (let i = 0; i < 12; i++) {
    const r = ((he - ah) * Math.PI) / 180;
    const ox = hx * Math.cos(r) - hy * Math.sin(r), oy = hx * Math.sin(r) + hy * Math.cos(r);
    const dy = Math.max(0, L.ys - oy - W.y);
    te = (-vy + Math.sqrt(vy * vy + 2 * G * dy)) / G;
    vx = (L.x0 - ox - W.x) / te;
    he = (Math.atan2(vy + G * te, vx) * 180) / Math.PI;
  }
  W.vx = vx; W.he = he; W.te = te; W.pvx = pvx;
  // the body along its line in the air (the fin tips to the fingertips, stretched out): how far ahead of the pelvis the
  // hands are, how far behind it the fins
  const fx = PTS[oh + P_FIN], fy = PTS[oh + P_FIN + 1], cx = PTS[oh + P_HAND], cy = PTS[oh + P_HAND + 1];
  const al = Math.hypot(cx - fx, cy - fy), ux = (cx - fx) / al, uy = (cy - fy) / al;
  W.lhp = ((PTS[oh + P_HAND] - PTS[oh + P_PELVIS]) * ux + (PTS[oh + P_HAND + 1] - PTS[oh + P_PELVIS + 1]) * uy) * SF;
  W.lpf = ((PTS[oh + P_PELVIS] - fx) * ux + (PTS[oh + P_PELVIS + 1] - fy) * uy) * SF;
  // the line it goes down on: the start of the profile
  const p0 = pathAt(4), p1 = pathAt(30);
  W.hdIn = (Math.atan2(p1[1] - p0[1], p1[0] - p0[0]) * 180) / Math.PI;
  // the push rocks the boat back and down at the bow, then the weight is off it
  W.load = 0; W.bw += 24; W.bvy += 3; W.bvx -= 6;
  kick(W, W.bx + HL - 5, 5, 16);
}
function impact(W: World) {
  'worklet';
  W.tImp = W.T; W.impX = W.lx; W.holeX = W.lx;
  W.S = clamp(Math.hypot(W.vx, W.vy) / 130, 0.6, 1.15);
  const S = W.S, x0 = W.lx;
  // where the hands cut in: a little fast, low, fine spray
  for (let k = 0; k < 10; k++) {
    const dir = k % 2 ? 1 : -1;
    const ang = ((16 + 26 * rnd(W)) * Math.PI) / 180, sp = S * (100 + 90 * rnd(W));
    add(W.drops, x0 + dir * (2 + 3 * rnd(W)), L.ys - 1, dir * sp * Math.cos(ang), -sp * Math.sin(ang), 0.4 + 0.35 * rnd(W), 0, rnd(W));
  }
  kick(W, x0, 4, 45 * S);
}
function diver(W: World, dt: number) {
  'worklet';
  if (W.phase === 0) {
    // standing on the foredeck, breathing
    W.idle += dt;
    onDeck(W, ROW_START[STAND] + (Math.floor(W.idle * 4) % ROW_N[STAND]), 0);
  } else if (W.phase === 1) {
    // crouching down, then the push: the feet stay where they are on the deck while the body unfolds forward
    const tc = W.T - W.tPrep;
    if (tc < CROUCH_T) onDeck(W, ROW_START[CROUCH] + Math.min(ROW_N[CROUCH] - 1, Math.floor((tc / CROUCH_T) * ROW_N[CROUCH])), 0);
    else {
      const k = Math.min(ON_DECK - 1, Math.floor((tc - CROUCH_T) * PUSH_FPS));
      onDeck(W, ROW_START[LAUNCH] + k, pushRot(k));
    }
    if (tc >= CROUCH_T + ON_DECK / PUSH_FPS) release(W);
  } else if (W.phase === 2) {
    if (W.tImp < 0) {
      // in the air: falling, stretching out (the launch frames, then the last one held), turning over at a steady rate
      const tf = W.T - W.tRel;
      W.vy += G * dt;
      W.fi = ROW_START[LAUNCH] + Math.min(FLY_HELD, ON_DECK + Math.floor(tf * FLY_FPS));
      W.hd = lerp(W.hd0, W.he, clamp(tf / W.te));
      W.rot = W.hd - axis(W.fi, P_HAND);
      W.x += W.vx * dt; W.y += W.vy * dt;
    } else {
      // the hands are in: the body slides on through the hole they made (fingertips to fin tips along one line),
      // slowed by the water more and more as more of it is in, and keeps turning over as it goes (the legs come over
      // the top), so it is on the line of the profile by the time the fins are in. The hole stays where the hands
      // went in; e is how far past it the hands are.
      if (!W.inH) {
        W.inH = 1;
        const r0 = (W.hd * Math.PI) / 180;
        W.holeX = W.lx; W.e = Math.max(0, (W.ly - L.ys) / Math.max(0.2, Math.sin(r0)));
        W.sp = W.vx * Math.cos(r0) + W.vy * Math.sin(r0);
      }
      const full = W.lhp + W.lpf, q = clamp(W.e / full);
      W.sp += G * Math.sin((W.hd * Math.PI) / 180) * (1 - q) * dt;
      W.sp *= Math.exp((-dt * q) / 0.3);
      W.e += W.sp * dt;
      W.hd = lerp(W.he, W.hdIn, sstep(0, 1, clamp(W.e / full)));
      W.rot = W.hd - axis(W.fi, P_HAND);
      const r = (W.hd * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r);
      W.vx = W.sp * c; W.vy = W.sp * s;
      // the pelvis from the hands, the frame turned as drawn
      const o = W.fi * NPTS, rr = (W.rot * Math.PI) / 180, rc = Math.cos(rr), rs = Math.sin(rr);
      const dx = (PTS[o + P_HAND] - PTS[o + P_PELVIS]) * SF, dy = (PTS[o + P_HAND + 1] - PTS[o + P_PELVIS + 1]) * SF;
      W.x = W.holeX + W.e * c - (dx * rc - dy * rs);
      W.y = L.ys + W.e * s - (dx * rs + dy * rc);
    }
    if (W.tFeet >= 0) {
      // all of it is in: from here on it follows the profile, from the point of it nearest the pelvis; the heading is
      // now that of the body (the fins to the crown) the way the swim frames are turned, so nothing jumps
      W.phase = 3; W.tUnder = W.T;
      W.hd += axis(W.fi, P_HEAD) - axis(W.fi, P_HAND);
      let best = 0, bd = 1e9;
      for (let u = 0; u <= 80; u += 1) {
        const p = pathAt(u), d = (p[0] - W.x) * (p[0] - W.x) + (p[1] - W.y) * (p[1] - W.y);
        if (d < bd) { bd = d; best = u; }
      }
      W.u = best;
      const p0 = pathAt(best), p1 = pathAt(best + 8), a = Math.atan2(p1[1] - p0[1], p1[0] - p0[0]);
      W.v = Math.max(0, W.vx * Math.cos(a) + W.vy * Math.sin(a));
      W.ox = W.x - p0[0]; W.oy = W.y - p0[1];
    }
  } else if (W.phase === 3) {
    const since = W.T - W.tUnder;
    let vc = lerp(76, 102, sstep(U_BOTTOM - 30, U_BOTTOM + 40, W.u));
    vc = Math.min(vc, 24 + (LEN - W.u) * 1.9);
    const tau = since < 0.7 ? 0.3 : 0.5;
    W.v += (vc - W.v) * (1 - Math.exp(-dt / tau));
    W.u += W.v * dt;
    const k = Math.exp(-since / 0.3), p = pathAt(W.u);
    W.x = p[0] + W.ox * k; W.y = p[1] + W.oy * k;
    // head first along the path: the direction a little ahead, turned upright for the last metres up; just in, it
    // steers from the line of the dive onto the path gently
    const a = pathAt(W.u - 6), b = pathAt(W.u + 18);
    let target = (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI;
    target = lerp(target, -90, sstep(LEN - 42, LEN - 4, W.u));
    W.hd += (target - W.hd) * (1 - Math.exp(-dt / (since < 0.6 ? 0.3 : 0.2)));
    if (W.u > LEN - 30 && W.hd < -62) {
      // nearly up: upright, treading, arms down
      W.idle += dt;
      W.fi = ROW_START[TREAD] + (Math.floor(W.idle * 6) % ROW_N[TREAD]);
      W.rot = W.hd + 90;
    } else {
      // stretched out in the line of the dive until the fins are in and a moment after; then swimming, the cycle
      // running with the distance swum (from the glide frame)
      if (W.tFeet >= 0 && W.T - W.tFeet > 0.25) W.swim += Math.max(W.v, 30) * dt;
      W.fi = ROW_START[SWIM] + ((GLIDE + Math.floor(W.swim / SWIM_STEP)) % ROW_N[SWIM]);
      W.rot = W.hd - SWIM_AX;
    }
    if (W.u >= LEN) { W.u = LEN; W.phase = 4; W.tEnd = W.T; W.v = 0; W.yEnd = W.y; W.hd = -90; }
  } else {
    // afloat: upright, head and shoulders out, riding the waves, treading water
    W.y = lerp(W.yEnd, surfY(W, W.x) + SURF_DY, sstep(0, 0.9, W.T - W.tEnd));
    W.idle += dt;
    W.fi = ROW_START[TREAD] + (Math.floor(W.idle * 6) % ROW_N[TREAD]);
    W.rot = 0;
    W.tread -= dt;
    if (W.tread <= 0) { kick(W, W.x, 5, 9); W.tread = 0.9; }
  }
  ends(W);
  if (W.phase === 2 && W.tImp < 0 && W.ly >= surfY(W, W.lx)) impact(W);
  if (W.tImp >= 0 && W.tFeet < 0 && W.fy > surfY(W, W.fx) + 1) W.tFeet = W.T;
  // breathing out, every couple of seconds, once under
  if (W.phase === 3 && W.y - L.ys > 28) {
    W.breath -= dt;
    if (W.breath <= 0) {
      const m = mouth(W), n = 3 + Math.floor(rnd(W) * 3);
      for (let k = 0; k < n; k++) addBubble(W, m[0] + (rnd(W) - 0.5) * 3, m[1] - k * 2.2, 0.7 + 1.5 * rnd(W), -18 - 10 * rnd(W));
      W.breath = 1.5 + 0.6 * rnd(W);
    }
  }
  // coming up: the head breaks the surface
  if (W.phase >= 3 && !W.surfaced && W.u > LEN - 90 && W.ly < surfY(W, W.lx)) {
    W.surfaced = 1; W.tSurf = W.T;
    const sy = surfY(W, W.lx);
    kick(W, W.lx, 6, -55);
    for (let k = 0; k < 10; k++) add(W.drops, W.lx + (rnd(W) - 0.5) * 12, sy - 1, (rnd(W) - 0.5) * 46, -45 - 45 * rnd(W), 0.45 + 0.6 * rnd(W), 0, rnd(W));
    for (let k = 0; k < 16; k++) add(W.foam, W.lx + (rnd(W) - 0.5) * 18, 0, (rnd(W) - 0.5) * 26, 0, 0.8 + 1.3 * rnd(W), 0, 1.0 + 0.9 * rnd(W));
  }
}

// ---------- the entry ----------
function pinch(W: World) {
  'worklet';
  W.pinched = 1;
  const x0 = W.holeX, fy = W.fy;
  const yP = L.ys + 0.45 * (fy - L.ys);
  W.pinchY = yP;
  // the lower part of the cavity breaks into bubbles
  for (let k = 0; k < 26; k++) {
    const yy = Math.max(lerp(yP, fy, rnd(W)), surfY(W, x0) + 4);
    const xx = lerp(x0, W.fx, (yy - L.ys) / Math.max(1, fy - L.ys)) + (rnd(W) - 0.5) * 9;
    addBubble(W, xx, yy, 0.6 + 2.4 * Math.pow(rnd(W), 1.7), -6 - 22 * rnd(W));
  }
  // the upper part closes from below and throws a jet up out of the middle (see splash)
  W.jetT = W.T;
  kick(W, x0, 5, -60 * W.S);
}
function splash(W: World, dt: number) {
  'worklet';
  const tau = W.T - W.tImp, S = W.S;
  if (tau > 4) return;
  // the hole moves with the body while it goes in: where the body crosses the surface

  const x0 = W.holeX;
  // the body pushes in: down in the middle, up at the rim
  if (tau < 0.2) {
    kick(W, x0, 4.5, 640 * S * dt);
    kick(W, x0 - 13, 4, -300 * S * dt);
    kick(W, x0 + 13, 4, -330 * S * dt);
  }
  // the crown: thrown up on both sides as the body goes in, faster and flatter first, slower and steeper after,
  // a little more of it ahead (the way the body is moving); every droplet with its own speed and angle, so the
  // curtain opens into a fan and comes apart on its own
  if (tau < 0.2) {
    const q = tau / 0.2;
    for (let s = 0; s < 2; s++) {
      const dir = s ? 1 : -1, more = s ? 1.08 : 0.92, tilt = s ? -3 : 3;
      for (let k = 0; k < 5; k++) {
        const x = x0 + dir * (5 + 6 * q + (rnd(W) - 0.5) * 3);
        const sp = S * more * lerp(150, 52, Math.pow(q, 0.85)) * (0.8 + 0.36 * rnd(W));
        const ang = ((lerp(62, 81, q) + tilt + (rnd(W) - 0.5) * 14) * Math.PI) / 180;
        add(W.drops, x, surfY(W, x) - 0.5, dir * sp * Math.cos(ang), -sp * Math.sin(ang), 0.42 + 1.4 * Math.pow(rnd(W), 2.2), 0, rnd(W));
      }
    }
  }
  // the jet: a column of water out of the middle where the cavity closed, first part fastest
  if (W.jetT >= 0 && W.T - W.jetT < 0.1) {
    const q = (W.T - W.jetT) / 0.1;
    for (let k = 0; k < 4; k++) {
      const sp = S * lerp(128, 56, q) * (0.95 + 0.1 * rnd(W));
      add(W.drops, x0 + (rnd(W) - 0.5) * 3, surfY(W, x0) - 0.5, (rnd(W) - 0.5) * 12, -sp, 0.9 + 1.2 * rnd(W), 0, rnd(W));
    }
  }
  // foam, more of it near the middle, small pieces that drift out and thin away
  if (tau > 0.02 && tau < 0.6) {
    for (let k = 0; k < 2; k++) {
      const o = (rnd(W) - 0.5) * 2, x = x0 + o * Math.abs(o) * 22;
      add(W.foam, x, 0, (x - x0) * (0.5 + 0.9 * rnd(W)), 0, 0.7 + 1.5 * rnd(W), 0, 1.0 + 1.4 * rnd(W));
    }
  }
  // air dragged down with the body: a pale cloud under the entry
  if (tau < 0.5 && W.y > L.ys && rnd(W) < 0.5) {
    const yb = Math.min(W.y + 4, L.ys + 50);
    add(W.cloud, x0 + (rnd(W) - 0.5) * 16, L.ys + 5 + rnd(W) * Math.max(0, yb - L.ys - 5), (rnd(W) - 0.5) * 10, -5 * rnd(W), 4 + 6 * rnd(W), 0, 0.9 + 0.9 * rnd(W));
  }
  // the cavity behind the feet, until it pinches off
  if (!W.pinched && W.tFeet >= 0) {
    W.cav = 1;
    if (W.T - W.tFeet >= 0.24) pinch(W);
  }
}

// ---------- particles ----------
function particles(W: World, dt: number) {
  'worklet';
  const d = W.drops;
  for (let i = d.n - 1; i >= 0; i--) {
    // air slows the small ones more
    const drag = Math.exp(-(0.35 + 0.55 / d.r[i]) * dt);
    d.vy[i] = d.vy[i] * drag + G * dt;
    d.vx[i] *= drag;
    d.x[i] += d.vx[i] * dt;
    d.y[i] += d.vy[i] * dt;
    if (d.vy[i] > 0 && d.y[i] >= surfY(W, d.x[i])) {
      const r = d.r[i];
      kick(W, d.x[i], 2.5, 1.6 * r * r);
      if (r > 1.1 && rnd(W) < 0.2) add(W.foam, d.x[i], 0, 0, 0, 0.5 + r * 0.45, 0, 0.35 + 0.35 * rnd(W));
      kill(d, i);
      continue;
    }
    if (d.x[i] < -30 || d.x[i] > 420 || d.y[i] > L.secBot + 30) kill(d, i);
  }
  const b = W.bub;
  for (let i = b.n - 1; i >= 0; i--) {
    const dep = Math.max(0, (b.y[i] - L.ys) / L.pxm);
    const rr = b.r[i] * Math.cbrt((10 + b.b[i]) / (10 + dep));
    const vt = -(26 + 15 * rr);
    b.vy[i] += (vt - b.vy[i]) * (1 - Math.exp(-dt / 0.3));
    b.y[i] += b.vy[i] * dt;
    b.a[i] += dt * (4.5 + 2 / rr);
    const xd = b.x[i] + Math.sin(b.a[i]) * b.vx[i];
    if (b.y[i] - rr * 0.6 <= surfY(W, xd)) {
      kick(W, xd, 2.5, -7 * rr);
      if (rr > 1.3) add(W.foam, xd, 0, 0, 0, rr * 0.85, 0, 0.45 + 0.3 * rnd(W));
      kill(b, i);
    }
  }
  const f = W.foam;
  for (let i = f.n - 1; i >= 0; i--) {
    f.x[i] += f.vx[i] * dt;
    f.vx[i] *= Math.exp(-1.6 * dt);
    f.a[i] += dt;
    if (f.a[i] >= f.b[i]) kill(f, i);
  }
  const c = W.cloud;
  for (let i = c.n - 1; i >= 0; i--) {
    c.x[i] += c.vx[i] * dt;
    c.y[i] += c.vy[i] * dt;
    c.vy[i] -= 7 * dt;
    c.vx[i] *= Math.exp(-1.2 * dt);
    c.a[i] += dt;
    if (c.a[i] >= c.b[i]) kill(c, i);
  }
}

export function step(W: World, dt: number) {
  'worklet';
  W.T += dt;
  if (W.T >= 0 && W.phase === 0) { W.phase = 1; W.tPrep = W.T; }
  boat(W, dt);
  diver(W, dt);
  if (W.tImp >= 0) splash(W, dt);
  waves(W, dt);
  particles(W, dt);
}
