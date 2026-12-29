// The team as separate pieces: three galloping reindeer (Muybridge's elk, 1887) and the sleigh.
// After done, each piece comes alive in turn (front first): its foil swells into gold relief. The lead starts to run;
// the rein to the next one goes taut and pulls it along, and so on down to the sleigh, so the team peels off the card
// one piece at a time. Every piece lifts off where the lead did and climbs out past the moon. The team comes back from
// the upper left, touches down behind its spot, trots home, stops in its own impression and flattens into foil again.
// Pure functions of the time since done (s), shared by the app and the motion preview it was checked in (not included).

export type V2 = [number, number];
export type TeamLayout = {
  W: number; H: number;        // screen (pt)
  home: V2;                    // lead reindeer's pivot on the card (pt)
  rot: number;                 // the card art's tilt (rad, screen; negative = rising to the right)
  gaps: number[];              // track distance from the lead's pivot to each piece's pivot (pt): [0, mid, rear, sleigh]
  cardPhase: number[];         // gallop phase (0..1) each reindeer shows on the card
  reach: number[];             // pt from each piece's pivot to its farthest part, in flight (off-screen tests)
  camZ: number;                // pt from the eye to the card: z toward the viewer grows a piece by camZ / (camZ - z)
};
export type PieceState = {
  x: number; y: number; z: number;   // pivot (pt; z toward the viewer, 0 = the card)
  sx: number; sy: number; f: number;  // where the pivot shows on screen, and the perspective size factor
  angle: number;                      // rad, screen plane
  scale: number;                      // a little larger in the air (on top of the perspective)
  k: number;                          // relief: 0 flat foil .. 1 gold charm
  phase: number;                      // gallop phase (reindeer), cycles 0..1 per stride
  frame: number;                      // gallop drawing 0..7 (-1 for the sleigh)
  deboss: number;                     // how much of its impression shows on the card
  on: number;                         // 1 when any of it can be on screen
  slack: number;                      // 0..1: how loose the rein in front of it is (1 at rest)
};
export type TeamState = {
  t: number; pieces: PieceState[]; nose: number; enamel: number; sheen: number; done: boolean;
  gild: number;    // 0..1: how much of the team's impression has its gold (it goes on with the name, sleigh first)
  blind: number;   // 1 while the team is still in the card: its whole impression shows wherever the gold is not yet
};

export const GALLOP_FRAMES = 8;
const STRIDES = 2.0;              // strides per second at full gallop (8 photographs per stride)
const VMAX = 125;                 // flying speed, pt/s
const ZRUN = 2.5;                 // running on the card: just off the surface
const BEAT = 0.25;                // a still moment once the gold is on, before anything moves
const AWAKE = [0.15, 0.45, 0.75, 1.05].map((a) => a + BEAT);  // each piece starts to come alive (lead, middle, rear, sleigh)
const SWELL = 0.6;                // s for the foil to swell into relief
const RUN0 = 0.8 + BEAT, TACC = 2.2;   // the lead starts to run, and takes this long to reach full speed
const SLACK = 7, SOFT = 3;        // pt of loose rein between two pieces at rest, and how softly it takes up
const RUNWAY = 22;                // pt of run past the lead's spot before a piece lifts off
const GAP = 0.08;                 // s between the last piece leaving and the first coming back
const TDEC = 1.9;                 // s of slowing down to a stop at home
const RUN_HOME = 6;               // pt of card behind the sleigh's spot where the team touches down
const D2R = Math.PI / 180;

const ss = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
const frac = (x: number) => x - Math.floor(x);
const softPos = (u: number) => (u <= -SOFT ? 0 : u >= SOFT ? u : ((u + SOFT) * (u + SOFT)) / (4 * SOFT));   // smooth max(0, u)

/** a path sampled every pt of its length: position and heading */
type Track = { s0: number; xs: Float64Array; ys: Float64Array; hs: Float64Array };
function buildTrack(origin: V2, s0: number, s1: number, heading: (s: number) => number): Track {
  const n = Math.ceil(s1 - s0) + 1, i0 = Math.round(-s0);
  const xs = new Float64Array(n), ys = new Float64Array(n), hs = new Float64Array(n);
  xs[i0] = origin[0]; ys[i0] = origin[1]; hs[i0] = heading(0);
  for (let i = i0 + 1; i < n; i++) { const h = heading(s0 + i - 0.5); xs[i] = xs[i - 1] + Math.cos(h); ys[i] = ys[i - 1] + Math.sin(h); hs[i] = heading(s0 + i); }
  for (let i = i0 - 1; i >= 0; i--) { const h = heading(s0 + i + 0.5); xs[i] = xs[i + 1] - Math.cos(h); ys[i] = ys[i + 1] - Math.sin(h); hs[i] = heading(s0 + i); }
  return { s0, xs, ys, hs };
}
function at(tr: Track, s: number): [number, number, number] {
  const f = clamp(s - tr.s0, 0, tr.xs.length - 1.0001), i = Math.floor(f), u = f - i;
  return [tr.xs[i] + (tr.xs[i + 1] - tr.xs[i]) * u, tr.ys[i] + (tr.ys[i + 1] - tr.ys[i]) * u, tr.hs[i] + (tr.hs[i + 1] - tr.hs[i]) * u];
}

/** screen position of a point z above the card, and its size factor */
export function project(L: TeamLayout, x: number, y: number, z: number): [number, number, number] {
  const f = L.camZ / (L.camZ - z);
  return [L.W / 2 + (x - L.W / 2) * f, L.H / 2 + (y - L.H / 2) * f, f];
}

export type Team = ReturnType<typeof makeTeam>;
export function makeTeam(L: TeamLayout) {
  const th0 = L.rot, g = L.gaps, nP = g.length, gS = g[nP - 1];
  // out: along the card line, a steep turn up past the moon, then a climb that levels a little as it leaves
  const out = buildTrack(L.home, -gS - 60, 1400, (s) => {
    const up = th0 + (-56 * D2R - th0) * ss(RUNWAY, RUNWAY + 95, s);
    return up + 18 * D2R * ss(RUNWAY + 110, RUNWAY + 260, s);
  });
  const zOut = (s: number) => ZRUN + 160 * ss(RUNWAY, RUNWAY + 280, s);
  // back: in from the left above the card (clear of the chip), a bend into a steep drop that flares onto the card
  // just behind the sleigh's spot, then along the card line home
  const sTD = -gS - RUN_HOME;
  const back = buildTrack(L.home, -1400, 60, (s) => {
    if (s >= sTD) return th0;
    const flare = th0 + (56 * D2R - th0) * ss(sTD, sTD - 30, s);
    return flare + (10 * D2R - 56 * D2R) * ss(sTD - 75, sTD - 215, s);
  });
  const zBack = (s: number) => ZRUN + 120 * ss(sTD, sTD - 230, s);

  const off = (x: number, y: number, z: number, r: number) => {
    const q = project(L, x, y, z), rr = r * q[2];
    return q[0] < -rr || q[0] > L.W + rr || q[1] < -rr || q[1] > L.H + rr;
  };
  // the lead's distance along `out`
  const Slead = (t: number) => {
    if (t <= RUN0) return 0;
    const x = (t - RUN0) / TACC;
    return x <= 1 ? VMAX * TACC * (x * x * x - (x * x * x * x) / 2) : VMAX * TACC * 0.5 + VMAX * (t - RUN0 - TACC);
  };
  // each piece is pulled along by the one in front once the rein between them is taut
  const Sout = (i: number, t: number) => { let s = Slead(t); for (let j = 1; j <= i; j++) s = softPos(s - SLACK); return s - g[i]; };
  let tExit = RUN0;
  while (tExit < 30) { const s = Sout(nP - 1, tExit), p = at(out, s); if (off(p[0], p[1], zOut(s), L.reach[nP - 1]) && s > RUNWAY + 100) break; tExit += 1 / 240; }
  // coming back: the lead starts just off screen at the upper left, glides at VMAX, then slows to a stop at home;
  // the others close up the loose rein as they slow down
  let sIn = sTD - 50;
  while (sIn > -1390) { const p = at(back, sIn); if (off(p[0], p[1], zBack(sIn), L.reach[0])) break; sIn -= 1; }
  const tBack = tExit + GAP;
  const dDec = (VMAX * TDEC) / 2;
  const tCruise = Math.max(0, (-sIn - dDec) / VMAX);
  const tStop = tBack + tCruise + TDEC;
  const Slead2 = (t: number) => {
    const tau = t - tBack;
    if (tau <= tCruise) return sIn + VMAX * tau;
    const u = clamp((tau - tCruise) / TDEC, 0, 1);
    return sIn + VMAX * tCruise + VMAX * TDEC * (u - u * u * u + (u * u * u * u) / 2);
  };
  const Sback = (i: number, t: number) => Slead2(t) - g[i] - i * SLACK * (1 - ss(tStop - TDEC, tStop - 0.1, t));
  const goingOut = (t: number) => t < tExit + GAP / 2;
  const sAt = (i: number, t: number) => (goingOut(t) ? Sout(i, t) : Sback(i, t));

  // gallop phases, integrated once from each piece's own speed, then nudged so each reindeer stops on the drawing
  // it has on the card
  const DT = 1 / 240, N = Math.ceil((tStop + 3) / DT) + 2;
  const phase = L.cardPhase.map(() => new Float64Array(N));
  L.cardPhase.forEach((p0, i) => {
    let p = p0;
    for (let n = 0; n < N; n++) {
      const t = n * DT;
      phase[i][n] = p;
      const s = sAt(i, t), v = Math.abs(sAt(i, t + DT) - s) / DT;
      let r = 0;
      if (goingOut(t)) r = s > RUNWAY ? STRIDES : STRIDES * ss(0, 5, v) * clamp(0.5 + v / (0.6 * VMAX), 0, 1);
      else if (t < tStop) r = s < sTD ? STRIDES : STRIDES * clamp(0.3 + v / (0.75 * VMAX), 0.3, 1);
      p += r * DT;
    }
    const nStop = Math.round(tStop / DT);
    const d = frac(L.cardPhase[i] - phase[i][nStop] + 0.5) - 0.5;
    for (let n = 0; n < N; n++) phase[i][n] += d * ss(tStop - 1.5, tStop, n * DT);
  });
  const phaseAt = (i: number, t: number) => { const f = clamp(t / DT, 0, N - 1.001), n = Math.floor(f); return phase[i][n] + (phase[i][n + 1] - phase[i][n]) * (f - n); };

  const homes = g.map((gi) => at(out, -gi));
  const end = tStop + 1.6;
  return { L, out, back, homes, tExit, tBack, tStop, end, sAt, goingOut, zOut, zBack, sTD, phaseAt };
}

/** t: s since done (negative while the name is being written); gild: how far the name is (0..1), used while t < 0 */
export function teamAt(T: Team, t: number, gild = 1): TeamState {
  const { L } = T, g = L.gaps, nP = g.length, th0 = L.rot;
  const out = T.goingOut(t);
  const pieces: PieceState[] = [];
  for (let i = 0; i < nP; i++) {
    const elk = i < nP - 1;
    const s = T.sAt(i, t);
    let x: number, y: number, z: number, h: number, k: number;
    if (out) {
      [x, y, h] = at(T.out, s);
      k = ss(AWAKE[i], AWAKE[i] + SWELL, t);
      z = s <= 0 ? ZRUN * k : T.zOut(s);
    } else {
      [x, y, h] = at(T.back, s);
      k = 1 - ss(T.tStop + 0.05, T.tStop + 0.6, t);
      z = t < T.tStop ? T.zBack(s) : ZRUN * k;
    }
    const turn = clamp(h - th0, -60 * D2R, 60 * D2R);
    const angle = th0 + clamp((elk ? 0.55 : 0.7) * turn, -28 * D2R, 20 * D2R);
    const hm = T.homes[i];
    const away = Math.hypot(x - hm[0], y - hm[1]);
    let deboss = ss(6, 40, away);
    if (!out && t > T.tStop - 0.3) deboss *= 1 - ss(T.tStop - 0.3, T.tStop + 0.2, t);
    const ph = elk ? T.phaseAt(i, t) : 0;
    const frame = elk ? Math.floor(frac(ph) * GALLOP_FRAMES) % GALLOP_FRAMES : -1;
    const [sx, sy, f] = project(L, x, y, z);
    const r = L.reach[i] * f * 1.15, on = sx < -r || sx > L.W + r || sy < -r || sy > L.H + r ? 0 : 1;
    // the rein in front of this piece: loose at rest, taut once the one in front pulls
    const taut = i === 0 ? 1 : clamp((T.sAt(i - 1, t) - s - (g[i] - g[i - 1])) / SLACK, 0, 1);
    pieces.push({ x, y, z, sx, sy, f, angle, scale: 1 + 0.12 * ss(0, 120, z), k, phase: ph, frame, deboss, on, slack: 1 - taut });
  }
  const nose = out ? ss(AWAKE[0] + 0.2, AWAKE[0] + 0.7, t) : 1 - ss(T.tStop, T.tStop + 0.6, t);
  const enamel = out ? 0 : ss(T.tStop + 0.15, T.tStop + 0.6, t);
  const sheen = t > T.tStop + 0.55 && t < T.tStop + 1.6 ? (t - T.tStop - 0.55) / 1.05 : -1;
  return { t, pieces, nose, enamel, sheen, done: t >= T.end, gild: t < 0 ? clamp(gild, 0, 1) : 1, blind: t < 0 ? 1 : 0 };
}
