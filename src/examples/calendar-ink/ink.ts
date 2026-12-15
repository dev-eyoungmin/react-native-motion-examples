// The ink: three Skia runtime shaders. Each ink shape is a signed distance field (negative inside), so a hand-drawn
// loop can turn into the free slots inside it, a hold can dry from its edges, and a brush stroke can slide off the
// flight and settle into the days' boxes: all of these are a blend between two distance fields.
// Coordinates are the 390-point design frame; `ppl` is how many screen pixels one of its points covers, for the
// anti-aliased edge. A field that is a blend is not a true distance, so the edge divides by the field's slope; that
// slope takes two more evaluations of the field, so it is only worked out near an edge (well inside or outside a
// shape, the edge terms are 0 or 1 whatever the slope).
import { Skia, type SkRuntimeEffect, type SkShader } from 'react-native-skia';
import type { K } from './kit';

const PRELUDE = `
float hash12(float2 p) {
  float3 p3 = fract(float3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float vnoise(float2 x) {
  float2 i = floor(x);
  float2 f = fract(x);
  float2 u = f * f * (3.0 - 2.0 * f);
  float a = hash12(i), b = hash12(i + float2(1.0, 0.0)), c = hash12(i + float2(0.0, 1.0)), d = hash12(i + float2(1.0, 1.0));
  return a + (b - a) * u.x + (c - a) * u.y + (a - b - c + d) * u.x * u.y;
}
float sdBox(float2 p, float4 r, float rad) {
  float2 q = abs(p - r.xy - r.zw * 0.5) - r.zw * 0.5 + rad;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - rad;
}
float smin(float a, float b, float k) { float h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0); return mix(b, a, h) - k * h * (1.0 - h); }
float smax(float a, float b, float k) { return -smin(-a, -b, k); }
float seg(float t, float a, float b) { return clamp((t - a) / (b - a), 0.0, 1.0); }
float cov(float dn) { return clamp(0.5 - dn * ppl, 0.0, 1.0); }
`;

// ① the loop a finger drew (a closed polyline, its first point repeated at the end) and the free slots inside it
const LASSO = `
uniform float2 pts[97];
uniform float n;
uniform float4 slots[10];
uniform float ns;
uniform float e;
uniform float fa;
uniform float lw;
uniform float fillA;
uniform float ppl;
uniform float4 acc;
${PRELUDE}
float loopSD(float2 p) {
  float dm = 1e9;
  bool inside = false;
  for (int i = 0; i < 96; i++) {
    if (float(i) >= n) break;
    float2 a = pts[i];
    float2 b = pts[i + 1];
    float2 v = b - a;
    float2 w = p - a;
    float t = clamp(dot(w, v) / max(dot(v, v), 1e-6), 0.0, 1.0);
    dm = min(dm, length(w - v * t));
    if ((a.y > p.y) != (b.y > p.y)) {
      if (p.x < (b.x - a.x) * (p.y - a.y) / (b.y - a.y) + a.x) inside = !inside;
    }
  }
  return inside ? -dm : dm;
}
float slotSD(float2 p) {
  float d = 1e9;
  for (int i = 0; i < 10; i++) { if (float(i) >= ns) break; d = min(d, sdBox(p, slots[i], 7.0)); }
  return d;
}
float field(float2 p) {
  if (e <= 0.0) return loopSD(p);
  if (e >= 1.0) return slotSD(p);
  return mix(loopSD(p), slotSD(p), e);
}
half4 main(float2 p) {
  float d = field(p);
  if (d > 8.0) return half4(0.0);
  float dn = d;
  if (d > -8.0) {
    float hp = 1.0 / ppl;
    float gx = (field(p + float2(hp, 0.0)) - d) / hp;
    float gy = (field(p + float2(0.0, hp)) - d) / hp;
    dn = d / max(0.3, length(float2(gx, gy)));
  }
  float inside = cov(dn);
  float band = inside - cov(dn + lw);
  float a = (band + (inside - band) * fillA) * fa;
  return half4(half3(acc.rgb * a), half(a));
}`;

// ② a hold: wet ink in a box. Set: the wobble goes and it becomes the event's fill. Dry: it shrinks from the edges,
// unevenly, and leaves the tide line of its old edge for a moment.
const HOLDS = `
uniform float4 rc;
uniform float k;
uniform float setA;
uniform float seed;
uniform float ppl;
uniform float4 ind;
${PRELUDE}
float wet(float2 p) { return sdBox(p, rc, 6.0) + (vnoise(float2(p.x * 0.2 + seed, p.y * 0.2)) - 0.5) * 1.7 * (1.0 - setA); }
float field(float2 p) {
  float d0 = wet(p);
  if (setA > 0.0) return d0;
  float hh = min(rc.z, rc.w) * 0.5;
  return d0 + k * (hh + 7.0) + (vnoise(float2(p.x * 0.15 + seed, p.y * 0.15 + 4.0)) - 0.5) * 15.0 * min(1.0, k * 2.5);
}
half4 main(float2 p) {
  float d = field(p);
  float dn = d;
  if (d > -6.0 && d < 8.0) {
    float hp = 1.0 / ppl;
    float gx = (field(p + float2(hp, 0.0)) - d) / hp;
    float gy = (field(p + float2(0.0, hp)) - d) / hp;
    dn = d / max(0.3, length(float2(gx, gy)));
  }
  float c = cov(dn);
  float pig = (0.17 + 0.08 * (vnoise(float2(p.x * 0.09 + seed, p.y * 0.09)) - 0.5)) * (1.0 - 0.35 * k);
  float rim = (0.36 + 0.12 * k) * (1.0 - smoothstep(0.0, 3.0 - k, -dn));
  float a = c * (pig + rim);
  if (k > 0.0) {
    float d0 = wet(p);
    float ring = cov(d0) - cov(d0 + 1.3);
    a = max(a, ring * 0.6 * seg(k, 0.02, 0.12) * (1.0 - seg(k, 0.62, 1.0)) * (1.0 - c));
  }
  a *= 1.0 - setA;
  return half4(half3(ind.rgb * a), half(a));
}`;

// ③ a brush stroke along the finger's path (its height is the routine's length), pushed off the events it would
// cover; drying, it settles into one box per day
const BRUSH = `
uniform float cy[48];
uniform float x0;
uniform float x1;
uniform float xs;
uniform float xe;
uniform float hh;
uniform float rad;
uniform float4 blk[4];
uniform float nb;
uniform float4 tgt[5];
uniform float nt;
uniform float e;
uniform float ppl;
uniform float4 rose;
uniform float4 tint;
${PRELUDE}
float cyAt(float x) {
  float u = clamp((x - x0) / (x1 - x0), 0.0, 1.0) * 47.0;
  float y = cy[0];
  for (int i = 0; i < 47; i++) {
    float fi = float(i);
    if (u >= fi && u <= fi + 1.0) y = mix(cy[i], cy[i + 1], u - fi);
  }
  return y;
}
float paintSD(float2 p) {
  float cyv = cyAt(clamp(p.x, xs, xe));
  float qx = max(xs - p.x, p.x - xe) + rad;
  float qy = abs(p.y - cyv) - hh + rad;
  float d = length(max(float2(qx, qy), 0.0)) + min(max(qx, qy), 0.0) - rad;
  d += (vnoise(p * 0.3) - 0.5) * 2.4;
  for (int i = 0; i < 4; i++) {
    if (float(i) >= nb) break;
    float db = sdBox(p, blk[i], 6.0) - 2.5 + (vnoise(float2(p.x * 0.32 + 9.1, p.y * 0.32)) - 0.5) * 2.8;
    d = smax(d, -db, 4.5);
  }
  return d;
}
float targetSD(float2 p) {
  float d = 1e9;
  for (int i = 0; i < 5; i++) { if (float(i) >= nt) break; d = min(d, sdBox(p, tgt[i], 6.0)); }
  return d;
}
float field(float2 p) { return e > 0.0 ? mix(paintSD(p), targetSD(p), e) : paintSD(p); }
half4 main(float2 p) {
  float d = field(p);
  if (d > 6.0) return half4(0.0);
  float dn = d;
  if (d > -6.0) {
    float hp = 1.0 / ppl;
    float gx = (field(p + float2(hp, 0.0)) - d) / hp;
    float gy = (field(p + float2(0.0, hp)) - d) / hp;
    dn = d / max(0.3, length(float2(gx, gy)));
  }
  float c = cov(dn);
  if (c <= 0.0) return half4(0.0);
  float streak = 0.9 + 0.2 * vnoise(float2(p.x * 0.03 + 3.0, p.y * 0.55));
  float rim = (1.0 - smoothstep(0.0, 2.6, -dn)) * 0.2;
  float f = mix(streak * (1.0 - rim), 1.0, e);
  float3 col = min(mix(rose.rgb * f, tint.rgb, e), float3(1.0));
  float a = c * mix(0.9, 1.0, e);
  return half4(half3(col * a), half(a));
}`;

export type Fx = { eff: SkRuntimeEffect; m: Record<string, number>; n: number };
export type Ink = { lasso: Fx; holds: Fx; brush: Fx };

function make(name: string, src: string): Fx {
  const eff = Skia.RuntimeEffect.Make(src);
  if (!eff) throw new Error(`ink shader "${name}" did not compile`);
  const m: Record<string, number> = {};
  for (let i = 0; i < eff.getUniformCount(); i++) m[eff.getUniformName(i)] = eff.getUniform(i).slot;
  return { eff, m, n: eff.getUniformFloatCount() };
}
export function makeInk(): Ink {
  return { lasso: make('lasso', LASSO), holds: make('holds', HOLDS), brush: make('brush', BRUSH) };
}

/** a shader from named uniform values (arrays are laid out from the uniform's slot; anything left out is 0) */
export function shader(fx: Fx, vals: Record<string, number | number[]>): SkShader {
  'worklet';
  const u: number[] = new Array(fx.n).fill(0);
  for (const key in vals) {
    const v = vals[key], o = fx.m[key];
    if (o === undefined) continue;
    if (typeof v === 'number') u[o] = v;
    else for (let i = 0; i < v.length; i++) u[o + i] = v[i];
  }
  return fx.eff.makeShader(u);
}
export function inkRect(k: K, sh: SkShader, x: number, y: number, w: number, h: number) {
  'worklet';
  const p = Skia.Paint();
  p.setShader(sh);
  p.setAlphaf(k.a);
  k.c.drawRect(Skia.XYWHRect(x, y, w, h), p);
}
