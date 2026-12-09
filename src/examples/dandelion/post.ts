// Small GPU helpers: a full-screen triangle, hashes and value noise, the film curve, sRGB.
import { d, std, tgpu } from 'typegpu';

export const fullTri = (vid: number) => {
  'use gpu';
  let x = d.f32(-1);
  let y = d.f32(-1);
  if (vid === 1) { x = 3; }
  if (vid === 2) { y = 3; }
  return d.vec4f(x, y, 0, 1);
};

/** a triangle over the whole target, with uv from the top left */
export const postVert = tgpu.vertexFn({ in: { vid: d.builtin.vertexIndex }, out: { pos: d.builtin.position, uv: d.vec2f } })((i) => {
  'use gpu';
  const p = fullTri(i.vid);
  return { pos: p, uv: d.vec2f(p.x * 0.5 + 0.5, 0.5 - p.y * 0.5) };
});

// a hash without sine, so large inputs stay even
export const hash12 = (p: d.v2f) => {
  'use gpu';
  let q = std.fract(d.vec3f(p.x, p.y, p.x).mul(0.1031));
  q = q.add(std.dot(q, d.vec3f(q.y, q.z, q.x).add(33.33)));
  return std.fract((q.x + q.y) * q.z);
};

/** value noise, roughly -1..1 (standard deviation about 0.4), features about one unit across */
export const vnoise = (p: d.v2f) => {
  'use gpu';
  const i = std.floor(p);
  const f = std.fract(p);
  const u = f.mul(f).mul(d.vec2f(3, 3).sub(f.mul(2)));
  const a = hash12(i);
  const b = hash12(i.add(d.vec2f(1, 0)));
  const c = hash12(i.add(d.vec2f(0, 1)));
  const e = hash12(i.add(d.vec2f(1, 1)));
  return (std.mix(std.mix(a, b, u.x), std.mix(c, e, u.x), u.y) - 0.5) * 2.4;
};

/** the ACES film curve (Narkowicz's fit) */
export const aces = (c: d.v3f) => {
  'use gpu';
  const x = std.max(c, d.vec3f(0, 0, 0));
  const a = x.mul(x.mul(2.51).add(0.03));
  const b = x.mul(x.mul(2.43).add(0.59)).add(0.14);
  return std.clamp(d.vec3f(a.x / b.x, a.y / b.y, a.z / b.z), d.vec3f(0, 0, 0), d.vec3f(1, 1, 1));
};

export const toSrgb = (c: number) => {
  'use gpu';
  let v = d.f32(c * 12.92);
  if (c > 0.0031308) {
    v = 1.055 * std.pow(c, 1 / 2.4) - 0.055;
  }
  return v;
};
