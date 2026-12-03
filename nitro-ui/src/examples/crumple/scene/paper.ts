// The paper of a row and how it crumples. The crumpling was worked out once (scripts/bake-crumple.py: a sheet of
// triangles that does not stretch, squeezed into a ball by a closing hand) and is played back here: shape(0) is the
// strip flat, shape(1) the ball, and going back down smooths it out again. With it comes how much of the sky each
// point of the paper sees, from either side: deep in a fold, little.
import { CRUMPLE } from './crumple.data';

export const NP = CRUMPLE.points, NT = CRUMPLE.triangles;
const FRAMES = CRUMPLE.frames;
/** the strip as it was baked (points), and the ball it ends as: its middle, how far the paper reaches from it at
 *  most, and on average */
export const SHEET = { w: CRUMPLE.w, h: CRUMPLE.h };
export const BALL = { x: CRUMPLE.centre[0], y: CRUMPLE.centre[1], z: CRUMPLE.centre[2], r: CRUMPLE.radius, mean: CRUMPLE.mean };

const bytes = (s: string) => {
  const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/', at = new Uint8Array(128);
  for (let i = 0; i < 64; i++) at[A.charCodeAt(i)] = i;
  const n = Math.floor((s.length * 3) / 4) - (s.endsWith('==') ? 2 : s.endsWith('=') ? 1 : 0), out = new Uint8Array(n);
  for (let i = 0, o = 0; i < s.length; i += 4) {
    const v = (at[s.charCodeAt(i)] << 18) | (at[s.charCodeAt(i + 1)] << 12) | (at[s.charCodeAt(i + 2)] << 6) | at[s.charCodeAt(i + 3)];
    if (o < n) out[o++] = v >> 16;
    if (o < n) out[o++] = (v >> 8) & 255;
    if (o < n) out[o++] = v & 255;
  }
  return out;
};
const words = (b: Uint8Array) => { const out = new Uint16Array(b.length >> 1); for (let i = 0; i < out.length; i++) out[i] = b[2 * i] | (b[2 * i + 1] << 8); return out; };

const raw = (() => {
  const u = words(bytes(CRUMPLE.data)), out = new Int16Array(u.length);
  for (let i = 0; i < u.length; i++) out[i] = u[i] > 32767 ? u[i] - 65536 : u[i];
  if (out.length !== FRAMES * NP * 3) throw new Error('the crumple data is the wrong size');
  return out;
})();
const UNIT = CRUMPLE.range / 32767;
const SKY = bytes(CRUMPLE.sky);                                           // frames x points x (the printed side, the back)

/** the paper's triangles, three points each: flat, every one faces the eye */
export const TRIS = words(bytes(CRUMPLE.tris));
/** where each point is on the flat strip, 0..1 across and down: where it reads the row's picture */
export const UV = (() => { const u = words(bytes(CRUMPLE.uv)), out = new Float32Array(u.length); for (let i = 0; i < u.length; i++) out[i] = u[i] / 65535; return out; })();

/** the paper at s (0 flat .. 1 a ball). pos: each point's x, y, z, in points from the middle of the flat strip (y
 *  down, z towards the eye). sky: how much of the sky each point sees (0..1), from its printed side and from its back */
export function shape(s: number, pos: Float32Array, sky: Float32Array) {
  const f = Math.max(0, Math.min(1, s)) * (FRAMES - 1), a = Math.min(FRAMES - 2, Math.floor(f)), t = f - a;
  const o = a * NP * 3, n = NP * 3;
  for (let i = 0; i < n; i++) { const v = raw[o + i]; pos[i] = (v + (raw[o + n + i] - v) * t) * UNIT; }
  const q = a * NP * 2, m = NP * 2;
  for (let i = 0; i < m; i++) { const v = SKY[q + i]; sky[i] = (v + (SKY[q + m + i] - v) * t) / 255; }
}
