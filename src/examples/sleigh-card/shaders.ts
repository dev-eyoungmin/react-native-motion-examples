// WGSL for the card, the gold charm the foil turns into, the gold flakes, the inflation (Poisson) and the ink blur.
// The resources are TypeGPU bind group layouts; tgpu.resolve() writes their declarations into the WGSL templates.
import { d, tgpu } from 'typegpu';

export const TRAIL_N = 24;
// one frame's uniforms: all vec4f, then the wet trail behind the pen
export const Uni = d.struct({
  a: d.vec4f,      // screen w, h (pt), dpr, time
  card: d.vec4f,   // x, y, w, h (pt)
  b: d.vec4f,      // camZ, deboss, foil, nose (0..1)
  objP: d.vec4f,   // charm centre (pt, z toward the camera), scale
  ex: d.vec4f, ey: d.vec4f, ez: d.vec4f,
  objD: d.vec4f,   // W, H (pt), hK (pt per sqrt-phi unit), hMax
  home: d.vec4f,   // x, y, rotation of the foil sleigh on the card; charm shown (0/1)
  ink: d.vec4f,    // nose u, v (silhouette), drying time of fresh ink (s), charm opacity
  bbox: d.vec4f,   // the charm's screen box (pt)
  tip: d.vec4f,    // pen tip x, y (pt), pen down (0..1), enamel nose left on the foil (0..1)
  nose: d.vec4f,   // nose screen x, y, world radius, screen radius
  misc: d.vec4f,   // sheen band position (mm), sheen strength, wet trail in use (0/1), debug
  trail: d.arrayOf(d.vec4f, TRAIL_N),   // the last pen positions: x, y (card mm), age (s), valid
});
export const UNI_FLOATS = (14 + TRAIL_N) * 4;

export const mainL = tgpu.bindGroupLayout({
  u: { uniform: Uni },
  smp: { sampler: 'filtering' },
  foilTex: { texture: d.texture2d(d.f32) },
  inkTex: { texture: d.texture2d(d.f32) },
  objTex: { texture: d.texture2d(d.f32) },
  hTex: { texture: d.texture2d(d.f32) },
  mTex: { texture: d.texture2d(d.f32) },
  teamTex: { texture: d.texture2d(d.f32) },   // the gold team (Skia, teamArt.ts), screen-sized, premultiplied
}).$idx(0);

export const jacL = tgpu.bindGroupLayout({
  src: { texture: d.texture2d(d.f32), sampleType: 'unfilterable-float', visibility: ['compute'] },
  dst: { storageTexture: d.textureStorage2d('r32float', 'write-only'), visibility: ['compute'] },
  msk: { texture: d.texture2d(d.f32), visibility: ['compute'] },
}).$idx(0);
export const finL = tgpu.bindGroupLayout({
  fsrc: { texture: d.texture2d(d.f32), sampleType: 'unfilterable-float', visibility: ['compute'] },
  fdst: { storageTexture: d.textureStorage2d('rgba16float', 'write-only'), visibility: ['compute'] },
}).$idx(0);
export const blurL = tgpu.bindGroupLayout({
  bsrc: { texture: d.texture2d(d.f32), visibility: ['fragment'] },
}).$idx(0);

const FULL = /* wgsl */`
struct VO { @builtin(position) pos: vec4f };
@vertex fn vs(@builtin(vertex_index) i: u32) -> VO {
  var p = array<vec2f, 3>(vec2f(-1.0, -3.0), vec2f(-1.0, 1.0), vec2f(3.0, 1.0));
  var o: VO; o.pos = vec4f(p[i], 0.0, 1.0); return o;
}`;

// ---------- inflation: lap(phi) = -2 inside the silhouette, phi = 0 outside; height = profile(sqrt(phi)) ----------
const JAC = /* wgsl */`
@compute @workgroup_size(8, 8) fn jac(@builtin(global_invocation_id) id: vec3u) {
  let d = vec2i(textureDimensions(src)); let p = vec2i(id.xy);
  if (p.x >= d.x || p.y >= d.y) { return; }
  if (textureLoad(msk, p, 0).r < 0.5) { textureStore(dst, p, vec4f(0.0)); return; }
  let a = textureLoad(src, min(p + vec2i(1, 0), d - 1), 0).r; let b = textureLoad(src, max(p - vec2i(1, 0), vec2i(0)), 0).r;
  let c = textureLoad(src, min(p + vec2i(0, 1), d - 1), 0).r; let e = textureLoad(src, max(p - vec2i(0, 1), vec2i(0)), 0).r;
  textureStore(dst, p, vec4f((a + b + c + e + 2.0) * 0.25, 0.0, 0.0, 0.0));
}`;
const FIN = (P: number, D: number) => /* wgsl */`
@compute @workgroup_size(8, 8) fn fin(@builtin(global_invocation_id) id: vec3u) {
  let d = vec2i(textureDimensions(fsrc)); let p = vec2i(id.xy);
  if (p.x >= d.x || p.y >= d.y) { return; }
  let s = sqrt(max(textureLoad(fsrc, p, 0).r, 0.0));
  textureStore(fdst, p, vec4f(${P.toFixed(3)} * (1.0 - exp(-s / ${P.toFixed(3)})) + ${D.toFixed(3)} * s, 0.0, 0.0, 1.0));
}`;

// ---------- ink: the nib stamps Skia drew, blurred a little (5-tap binomial each way) ----------
const BLUR = FULL + /* wgsl */`
fn tap(p: vec2i) -> f32 { let d = vec2i(textureDimensions(bsrc)); return textureLoad(bsrc, clamp(p, vec2i(0), d - 1), 0).r; }
@fragment fn blurX(@builtin(position) fc: vec4f) -> @location(0) vec4f {
  let p = vec2i(fc.xy);
  let v = (tap(p - vec2i(2, 0)) + 4.0 * tap(p - vec2i(1, 0)) + 6.0 * tap(p) + 4.0 * tap(p + vec2i(1, 0)) + tap(p + vec2i(2, 0))) / 16.0;
  return vec4f(v, 0.0, 0.0, 1.0);
}
@fragment fn blurY(@builtin(position) fc: vec4f) -> @location(0) vec4f {
  let p = vec2i(fc.xy);
  let v = (tap(p - vec2i(0, 2)) + 4.0 * tap(p - vec2i(0, 1)) + 6.0 * tap(p) + 4.0 * tap(p + vec2i(0, 1)) + tap(p + vec2i(0, 2))) / 16.0;
  return vec4f(v, 0.0, 0.0, 1.0);
}`;

// ---------- the screen: card, charm, glows (premultiplied over the page below) + flakes ----------
const MAIN = (SATIN: number) => FULL + /* wgsl */`
const CRAD: f32 = 14.3;
const LKEY = vec3f(-0.42, -0.62, 0.66);
const GOLD = vec3f(1.0, 0.66, 0.23);

fn hash21(p: vec2f) -> f32 { var q = fract(p * vec2f(123.34, 456.21)); q += dot(q, q + 45.32); return fract(q.x * q.y); }
fn vnoise(p: vec2f) -> f32 { let i = floor(p); let f = fract(p); let s = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2f(1.0, 0.0)), s.x), mix(hash21(i + vec2f(0.0, 1.0)), hash21(i + vec2f(1.0, 1.0)), s.x), s.y); }
fn fbm(p: vec2f) -> f32 { var v = 0.0; var a = 0.5; var q = p; for (var i = 0; i < 4; i++) { v += a * vnoise(q); q = q * 2.03 + vec2f(17.1, 9.2); a *= 0.5; } return v; }
fn sdRR(p: vec2f, c: vec2f, hs: vec2f, r: f32) -> f32 { let q = abs(p - c) - hs + r; return length(max(q, vec2f(0.0))) + min(max(q.x, q.y), 0.0) - r; }

fn tmap(x: vec3f) -> vec3f { let k = 0.62; return select(x, k + (1.0 - k) * (1.0 - exp(-(x - k) / (1.0 - k))), x > vec3f(k)); }
fn disp(x: vec3f) -> vec3f { return pow(clamp(tmap(max(x, vec3f(0.0))), vec3f(0.0), vec3f(1.0)), vec3f(1.0 / 2.2)); }

fn softRect(r: vec3f, c0: vec3f, sz: vec2f, soft: f32) -> f32 {
  let c = normalize(c0);
  let rt = normalize(cross(vec3f(0.0, -1.0, 0.0), c));
  let up = cross(c, rt);
  let cd = dot(r, c);
  if (cd <= 0.05) { return 0.0; }
  let q = vec2f(dot(r, rt), dot(r, up)) / cd;
  let e = abs(q) - sz;
  return (1.0 - smoothstep(-soft, soft, e.x)) * (1.0 - smoothstep(-soft, soft, e.y));
}
// studio: key softbox upper-left, broad front bounce, right & left strips, dim floor
fn env(r: vec3f, rough: f32) -> vec3f {
  let s = 0.03 + rough * 0.6;
  var c = vec3f(0.006, 0.006, 0.008);
  c += vec3f(0.04, 0.037, 0.034) * smoothstep(0.3, -0.9, r.y);
  c += vec3f(0.025, 0.02, 0.014) * smoothstep(-0.2, 0.9, r.y);
  c += vec3f(3.4, 3.2, 3.0) * softRect(r, LKEY, vec2f(0.42, 0.24), s);
  c += vec3f(0.44, 0.40, 0.35) * softRect(r, vec3f(-0.10, -0.16, 1.0), vec2f(0.30, 0.20), s + 0.16);
  c += vec3f(1.9, 1.8, 1.65) * softRect(r, vec3f(-0.12, -0.40, 0.91), vec2f(0.26, 0.07), s + 0.02);
  c += vec3f(1.15, 1.05, 0.92) * softRect(r, vec3f(-0.16, -0.05, 1.0), vec2f(0.20, 0.07), 0.16);
  c += vec3f(1.5, 1.6, 1.8) * softRect(r, vec3f(0.92, -0.12, 0.38), vec2f(0.07, 0.55), s);
  c += vec3f(0.8, 0.75, 0.7) * softRect(r, vec3f(-0.95, 0.05, 0.30), vec2f(0.06, 0.5), s);
  return c;
}
fn fres(f0: vec3f, c: f32) -> vec3f { return f0 + (1.0 - f0) * pow(1.0 - clamp(c, 0.0, 1.0), 5.0); }

// ---------- the charm: the inflated silhouette, a symmetric slab |z| <= h ----------
fn toLocal(p: vec3f) -> vec3f { let q = (p - u.objP.xyz) / u.objP.w; return vec3f(dot(u.ex.xyz, q), dot(u.ey.xyz, q), dot(u.ez.xyz, q)); }
fn dirLocal(dd: vec3f) -> vec3f { let q = dd / u.objP.w; return vec3f(dot(u.ex.xyz, q), dot(u.ey.xyz, q), dot(u.ez.xyz, q)); }
fn objUV(x: vec2f) -> vec2f { return vec2f(x.x / u.objD.x + 0.5, x.y / u.objD.y + 0.5); }
fn msk(uv: vec2f) -> f32 { return textureSampleLevel(objTex, smp, uv, 0.0).r; }
fn hgt(uv: vec2f) -> f32 {
  if (any(uv < vec2f(0.0)) || any(uv > vec2f(1.0))) { return 0.0; }
  return textureSampleLevel(hTex, smp, uv, 0.0).r * u.objD.z * smoothstep(0.3, 0.62, msk(uv));
}
struct Hit { ok: bool, t: f32, lp: vec3f };
fn marchObj(ro: vec3f, rd: vec3f) -> Hit {
  var h: Hit; h.ok = false; h.t = 1e9; h.lp = vec3f(0.0);
  let o = toLocal(ro); let dl = dirLocal(rd);
  let hw = vec3f(u.objD.x * 0.5, u.objD.y * 0.5, u.objD.w + 0.02);
  let inv = 1.0 / dl;
  let t0 = (-hw - o) * inv; let t1 = (hw - o) * inv;
  let tn = max(max(min(t0.x, t1.x), min(t0.y, t1.y)), min(t0.z, t1.z));
  let tf = min(min(max(t0.x, t1.x), max(t0.y, t1.y)), max(t0.z, t1.z));
  if (tf <= max(tn, 0.0)) { return h; }
  let N = 112;
  let dt = (tf - tn) / f32(N);
  var tp = tn; var pPrev = o + dl * tn;
  for (var i = 1; i <= N; i++) {
    let t = tn + dt * f32(i);
    let p = o + dl * t;
    let inside = abs(p.z) <= hgt(objUV(p.xy));
    if (!inside && (p.z > 0.0) != (pPrev.z > 0.0)) {
      let tc = tp + (t - tp) * (pPrev.z / (pPrev.z - p.z));
      let pc = o + dl * tc;
      if (msk(objUV(pc.xy)) > 0.5) { h.ok = true; h.t = tc; h.lp = pc; return h; }
    }
    if (inside) {
      var a = tp; var b = t;
      for (var k = 0; k < 7; k++) { let m = 0.5 * (a + b); let pm = o + dl * m; if (abs(pm.z) <= hgt(objUV(pm.xy))) { b = m; } else { a = m; } }
      h.ok = true; h.t = b; h.lp = o + dl * b; return h;
    }
    tp = t; pPrev = p;
  }
  return h;
}
fn noseWorld() -> vec3f { let nl = vec2f((u.ink.x - 0.5) * u.objD.x, (u.ink.y - 0.5) * u.objD.y); return u.objP.xyz + u.objP.w * (u.ex.xyz * nl.x + u.ey.xyz * nl.y); }
fn objNormal(lp: vec3f) -> vec3f {
  let uv = objUV(lp.xy);
  let e = vec2f(1.3 / 1024.0, 1.3 / 279.0);
  let hx = (hgt(uv + vec2f(e.x, 0.0)) - hgt(uv - vec2f(e.x, 0.0))) / (2.0 * e.x * u.objD.x);
  let hy = (hgt(uv + vec2f(0.0, e.y)) - hgt(uv - vec2f(0.0, e.y))) / (2.0 * e.y * u.objD.y);
  let sz = select(-1.0, 1.0, lp.z >= 0.0);
  return normalize(vec3f(-hx, -hy, sz));
}
fn shadeObj(lp: vec3f, rd: vec3f) -> vec3f {
  let nl = objNormal(lp);
  let n = normalize(u.ex.xyz * nl.x + u.ey.xyz * nl.y + u.ez.xyz * nl.z);
  let v = -rd;
  let r = reflect(rd, n);
  let F = fres(vec3f(1.0, 0.74, 0.31), dot(n, v));
  // jewelry-photo surround: broad warm fill so the faces read as bright gold, dark accents only toward the floor/back
  let fill = vec3f(0.55, 0.50, 0.42) * smoothstep(0.65, -0.5, r.y) * (0.55 + 0.45 * smoothstep(-0.6, 0.6, r.z));
  let rough = mix(${SATIN.toFixed(3)}, 0.03, smoothstep(0.12, 0.45, length(nl.xy)));   // satin faces, polished bevel
  var col = F * (env(r, rough) * 1.35 + fill * 1.25);
  // gold in its own shade turns deeper (light bouncing gold-to-gold), never khaki
  let lum = dot(col, vec3f(0.3, 0.55, 0.15));
  col = mix(col * mix(vec3f(1.0), F, 0.75) * 1.15, col, smoothstep(0.05, 0.45, lum));
  let uv = objUV(lp.xy);
  var avg = 0.0;
  for (var i = 0; i < 8; i++) { let a = f32(i) * 0.785398; avg += hgt(uv + vec2f(cos(a) * 0.011, sin(a) * 0.040)); }
  avg *= 0.125;
  let ao = clamp(1.0 - max(avg - abs(lp.z), 0.0) / (u.objD.w * 0.7 + 0.001), 0.5, 1.0);
  col *= ao;
  // red nose light on nearby gold
  let wp = u.objP.xyz + u.objP.w * (u.ex.xyz * lp.x + u.ey.xyz * lp.y + u.ez.xyz * lp.z);
  let tn = noseWorld() - wp; let d2 = dot(tn, tn); let rN = u.nose.z;
  col += F * vec3f(1.0, 0.07, 0.03) * u.b.w * 9.0 * (rN * rN) / (d2 + rN * rN * 0.5) * max(dot(n, tn / sqrt(d2 + 1e-4)), 0.0);
  return col;
}
struct OHit { ok: bool, col: vec3f };
fn traceObj(ro: vec3f, rd: vec3f) -> OHit {
  var o: OHit; o.ok = false; o.col = vec3f(0.0);
  let h = marchObj(ro, rd);
  var tN = 1e9;
  let nw = noseWorld(); let rN = u.nose.z;
  if (u.b.w > 0.001) { let oc = ro - nw; let b = dot(oc, rd); let c = dot(oc, oc) - rN * rN; let disc = b * b - c; if (disc > 0.0) { tN = -b - sqrt(disc); } }
  if (tN < h.t && tN > 0.0) {
    let p = ro + rd * tN; let n = normalize(p - nw); let v = -rd;
    let core = vec3f(3.2, 0.16, 0.07) * (0.45 + 0.55 * pow(max(dot(n, v), 0.0), 1.5));
    o.ok = true; o.col = mix(GOLD * 0.4, core, u.b.w) + fres(vec3f(0.04), dot(n, v)) * env(reflect(rd, n), 0.02);
    return o;
  }
  if (h.ok) { o.ok = true; o.col = shadeObj(h.lp, rd); }
  return o;
}

// ---------- card ----------
fn homeUV(p: vec2f) -> vec2f {
  let q = p - u.home.xy; let c = cos(u.home.z); let s = sin(u.home.z);
  return vec2f((q.x * c + q.y * s) / u.objD.x + 0.5, (-q.x * s + q.y * c) / u.objD.y + 0.5);
}
fn noseHome() -> vec2f { let q = vec2f((u.ink.x - 0.5) * u.objD.x, (u.ink.y - 0.5) * u.objD.y); let c = cos(u.home.z); let s = sin(u.home.z); return u.home.xy + vec2f(q.x * c - q.y * s, q.x * s + q.y * c); }
fn mskHome(p: vec2f) -> f32 { let uv = homeUV(p); if (any(uv < vec2f(0.0)) || any(uv > vec2f(1.0))) { return 0.0; } return msk(uv); }
// soft shadow (key light) and soft gold reflection of the hovering charm on the satin card
fn projMask(pw: vec3f, dir: vec3f, spread: f32) -> f32 {
  let ez = u.ez.xyz;
  let den = dot(dir, ez);
  if (abs(den) < 0.04) { return 0.0; }
  let s = dot(u.objP.xyz - pw, ez) / den;
  if (s <= 0.0) { return 0.0; }
  let lp = toLocal(pw + dir * s);
  let uv = objUV(lp.xy);
  let blur = 1.5 + s * spread;
  let bu = vec2f(blur / (u.objD.x * u.objP.w), blur / (u.objD.y * u.objP.w));
  var acc = 0.0;
  for (var i = 0; i < 12; i++) {
    let a = f32(i) * 2.39996; let rr = sqrt((f32(i) + 0.5) / 12.0);
    let q = uv + vec2f(cos(a), sin(a)) * rr * bu;
    if (all(q > vec2f(0.0)) && all(q < vec2f(1.0))) { acc += textureSampleLevel(mTex, smp, q, 0.0).r; }
  }
  return acc / 12.0 * exp(-s / 240.0);
}
fn inkH(uv: vec2f) -> f32 { return textureSampleLevel(inkTex, smp, uv, 0.0).r; }
fn shadeCard(p: vec2f, rd: vec3f) -> vec4f {
  let cc = u.card.xy + u.card.zw * 0.5; let hs = u.card.zw * 0.5;
  let sd = sdRR(p, cc, hs, CRAD);
  let cov = 1.0 - smoothstep(-0.25, 0.25, sd);
  if (cov <= 0.0) { return vec4f(0.0); }
  let cuv = (p - u.card.xy) / u.card.zw;
  let mm = cuv * vec2f(85.6, 54.0);
  let v = -rd;
  let e = 0.5;
  let gx = sdRR(p + vec2f(e, 0.0), cc, hs, CRAD) - sdRR(p - vec2f(e, 0.0), cc, hs, CRAD);
  let gy = sdRR(p + vec2f(0.0, e), cc, hs, CRAD) - sdRR(p - vec2f(0.0, e), cc, hs, CRAD);
  let bev = smoothstep(-2.0, 0.0, sd);
  let brush = vnoise(vec2f(mm.x * 0.25, mm.y * 9.0)) - 0.5;
  let brush2 = vnoise(vec2f(mm.x * 0.06, mm.y * 2.2)) - 0.5;
  var n = normalize(vec3f(normalize(vec2f(gx, gy) + vec2f(1e-5)) * bev * 1.1, 1.0) + vec3f(0.0, brush * 0.045 + brush2 * 0.03, 0.0));
  // impression left by the lifted foil (pressed 0.12 mm): its walls catch the light
  let sm = mskHome(p);
  if (u.b.y > 0.0) {
    let o = 0.8;
    let dmx = mskHome(p + vec2f(o, 0.0)) - mskHome(p - vec2f(o, 0.0));
    let dmy = mskHome(p + vec2f(0.0, o)) - mskHome(p - vec2f(0.0, o));
    n = normalize(n + vec3f(dmx, dmy, 0.0) * 0.55 * u.b.y);
  }
  let r = reflect(rd, n);
  var ea = vec3f(0.0);
  for (var i = -2; i <= 2; i++) { ea += env(normalize(r + vec3f(0.0, f32(i) * 0.05, 0.0)), 0.3); }
  ea *= 0.2;
  let f0 = vec3f(0.013, 0.0135, 0.0155);
  var col = fres(f0, dot(n, v)) * ea + vec3f(0.0016, 0.0017, 0.0021) * (1.0 + brush * 0.5);
  let rimB = smoothstep(-1.4, -0.4, sd) * (1.0 - smoothstep(-0.4, 0.05, sd));
  let facing = clamp(dot(normalize(vec2f(gx, gy) + vec2f(1e-5)), normalize(vec2f(-0.42, -0.62))), 0.0, 1.0);
  col += vec3f(0.12, 0.115, 0.105) * rimB * facing * facing;   // a lit chamfer on the edges facing the key light
  let dg = dot(cuv - vec2f(0.28, 0.18), normalize(vec2f(1.0, 0.62)));
  col += vec3f(0.0042, 0.0041, 0.0039) * exp(-dg * dg / 0.06) * (1.0 + brush * 0.6);   // broad softbox sheen on the steel
  if (u.b.y > 0.0) {   // floor of the impression: pressed smoother, a touch lighter, faint foil residue on the walls
    let fl = smoothstep(0.55, 0.95, sm) * u.b.y;
    col = mix(col, col * 1.1, fl);
    let o2 = 1.6;
    let gxa = mskHome(p + vec2f(o2, 0.0)) - mskHome(p - vec2f(o2, 0.0));
    let gya = mskHome(p + vec2f(0.0, o2)) - mskHome(p - vec2f(0.0, o2));
    let away = clamp(dot(vec2f(gxa, gya), vec2f(0.55, 0.83)), 0.0, 1.0);
    col *= 1.0 - 0.35 * away * sm * u.b.y;
    let toward = clamp(dot(vec2f(gxa, gya), vec2f(-0.55, -0.83)), 0.0, 1.0);
    col += vec3f(0.034, 0.032, 0.029) * toward * sm * u.b.y;
    let wall = sm * (1.0 - sm) * 4.0;
    col += GOLD * 0.010 * wall * u.b.y;
  }
  // gold foil: moon, stars, wordmark, and the sleigh while it is on the card
  let ft = textureSampleLevel(foilTex, smp, cuv, 0.0).r;
  let fm = max(ft, sm * u.b.z);
  if (fm > 0.002) {
    let cr = vec2f(fbm(mm * 0.9) - 0.5, fbm(mm * 0.9 + vec2f(5.2, 1.3)) - 0.5);
    let cr2 = vec2f(vnoise(mm * 3.2) - 0.5, vnoise(mm * 3.2 + vec2f(3.0, 7.0)) - 0.5);
    let nf = normalize(vec3f(cr * 0.09 + cr2 * 0.02, 1.0));
    let rf = reflect(rd, nf);
    var fc = fres(vec3f(1.0, 0.74, 0.31), dot(nf, v)) * env(rf, 0.10);
    if (u.misc.y > 0.0) { let tb = (mm.x + 0.45 * mm.y - u.misc.x) / 5.5; let sw = exp(-tb * tb) * u.misc.y; fc = fc * (1.0 + 2.6 * sw) + vec3f(0.14, 0.11, 0.07) * sw; }
    col = mix(col, fc, fm);
  }
  if (u.tip.w > 0.0) {   // red enamel nose left on the foil
    let dn = p - noseHome(); let rr = 2.0; let dl = length(dn);
    if (dl < rr + 0.6) {
      let z = sqrt(max(rr * rr - dl * dl, 0.0));
      let nn = normalize(vec3f(dn, z * 1.4 + 0.01));
      let base = vec3f(0.50, 0.018, 0.010) * (0.35 + 0.65 * max(dot(nn, normalize(LKEY)), 0.0));
      let enamel = base + fres(vec3f(0.045), dot(nn, v)) * env(reflect(rd, nn), 0.03) * 1.3;
      col = mix(col, enamel, (1.0 - smoothstep(rr - 0.25, rr + 0.25, dl)) * u.tip.w);
    }
  }
  // chip
  let chipC = vec2f(14.0, 23.0);
  let csd = sdRR(mm, chipC, vec2f(5.6, 4.4), 1.2);
  if (csd < 0.06) {
    let q = mm - chipC;
    var gr = 1.0 - smoothstep(0.045, 0.09, abs(abs(q.x) - 1.9));
    gr = max(gr, (1.0 - smoothstep(0.045, 0.09, abs(abs(q.y) - 1.45))) * step(1.9, abs(q.x)));
    gr = max(gr, (1.0 - smoothstep(0.045, 0.09, abs(q.y))) * step(abs(q.x), 1.9));
    gr = max(gr, 1.0 - smoothstep(0.03, 0.08, abs(csd + 0.05)));
    let nc = normalize(vec3f(0.0, (vnoise(vec2f(mm.x * 0.5, mm.y * 30.0)) - 0.5) * 0.08, 1.0));
    var chip = fres(vec3f(1.0, 0.74, 0.31), dot(nc, v)) * env(reflect(rd, nc), 0.32) * 0.85;
    chip *= 1.0 - 0.75 * gr;
    col = mix(col, chip, 1.0 - smoothstep(-0.03, 0.03, csd));
  }
  // ink: gold paint pen, a raised bead, a wet clear sheen right behind the pen
  let ih = inkH(cuv);
  if (ih > 0.004) {
    let tx = vec2f(1.0 / 2048.0, 1.0 / 1292.0) * 1.8;
    let hx = inkH(cuv + vec2f(tx.x, 0.0)) - inkH(cuv - vec2f(tx.x, 0.0));
    let hy = inkH(cuv + vec2f(0.0, tx.y)) - inkH(cuv - vec2f(0.0, tx.y));
    let ni = normalize(vec3f(-hx * 2.0, -hy * 2.0, 1.0));
    var wet = 0.0;
    if (u.misc.z > 0.0) {
      for (var k = 0; k < ${TRAIL_N - 1}; k++) {
        let a = u.trail[k]; let b = u.trail[k + 1];
        if (a.w < 0.5 || b.w < 0.5) { continue; }
        let ab = b.xy - a.xy; let t = clamp(dot(mm - a.xy, ab) / max(dot(ab, ab), 1e-6), 0.0, 1.0);
        let dq = length(mm - (a.xy + ab * t));
        wet = max(wet, exp(-mix(a.z, b.z, t) / u.ink.z) * (1.0 - smoothstep(0.35, 0.9, dq)));
      }
    }
    let ri = reflect(rd, ni);
    let fl = pow(hash21(floor(mm * 46.0)), 30.0) * 1.2;
    var ic = fres(vec3f(1.0, 0.69, 0.27), dot(ni, v)) * env(ri, 0.20 - 0.15 * wet) * (1.0 + fl * (1.0 - wet));
    ic += wet * fres(vec3f(0.04), dot(ni, v)) * env(ri, 0.015) * 1.6;
    col = mix(col, ic, smoothstep(0.03, 0.2, ih));
  }
  // the hovering charm: soft shadow + soft gold reflection on the satin black
  if (u.home.w > 0.5) {
    let pw = vec3f(p, 0.0);
    let sh = projMask(pw, normalize(LKEY), 0.22);
    col *= 1.0 - 0.55 * sh * u.ink.w;
    let rm = projMask(pw, r, 0.22);
    col += GOLD * 0.05 * rm * u.ink.w;
    let tn = noseWorld() - pw; let d2 = dot(tn, tn);
    col += vec3f(1.0, 0.07, 0.03) * u.b.w * 0.15 * (u.nose.z * u.nose.z * 30.0) / (d2 + 30.0);
  }
  return vec4f(col, cov);
}

fn glow(p: vec2f) -> vec3f {
  var gl = vec3f(0.0);
  if (u.b.w > 0.001 && u.home.w > 0.5) {
    let d = length(p - u.nose.xy); let rs = u.nose.w;
    gl += vec3f(1.0, 0.09, 0.035) * u.b.w * u.ink.w * (0.9 * exp(-d * d / (rs * rs * 5.0)) + 0.07 * (rs * rs * 9.0) / (d * d + rs * rs * 9.0));
  }
  if (u.tip.w > 0.0) { let d = length(p - noseHome()); gl += vec3f(1.0, 0.09, 0.035) * u.tip.w * 0.3 * exp(-d * d / 18.0); }
  if (u.tip.z > 0.0) {
    let d = length(p - u.tip.xy);
    gl += vec3f(1.0, 0.86, 0.58) * u.tip.z * (0.7 * exp(-d * d / 1.4) + 0.05 * 16.0 / (d * d + 16.0));
  }
  return gl;
}

@fragment fn fs(@builtin(position) fc: vec4f) -> @location(0) vec4f {
  let dpr = u.a.z;
  let scr = u.a.xy;
  let pc = fc.xy / dpr;
  let sdc = sdRR(pc, u.card.xy + u.card.zw * 0.5, u.card.zw * 0.5, CRAD);
  let onCard = sdc < 1.0;
  let inObj = u.home.w > 0.5 && pc.x >= u.bbox.x && pc.x <= u.bbox.z && pc.y >= u.bbox.y && pc.y <= u.bbox.w;
  var under = vec4f(0.0);
  var oc = vec3f(0.0); var on = 0.0;
  if (onCard || inObj) {
    var offs = array<vec2f, 4>(vec2f(-0.125, -0.375), vec2f(0.375, -0.125), vec2f(-0.375, 0.125), vec2f(0.125, 0.375));
    let ro = vec3f(scr * 0.5, u.b.x);
    for (var i = 0; i < 4; i++) {
      let p = (fc.xy + offs[i]) / dpr;
      let rd = normalize(vec3f(p - scr * 0.5, -u.b.x));
      if (onCard) { let cd = shadeCard(p, rd); under += vec4f(disp(cd.rgb) * cd.a, cd.a); }
      if (inObj) { let h = traceObj(ro, rd); if (h.ok) { oc += disp(h.col); on += 1.0; } }
    }
    under *= 0.25;
  }
  var outc = under;
  if (on > 0.0) { let a = on * 0.25 * u.ink.w; outc = vec4f(oc / on * a, a) + outc * (1.0 - a); }
  let gl = disp(glow(pc));
  let base = vec4f(outc.rgb + gl * (1.0 - min(outc.rgb, vec3f(1.0))), outc.a);
  // the team over everything (its nose light has alpha 0: added to what is under it)
  let tm = textureSampleLevel(teamTex, smp, fc.xy / vec2f(textureDimensions(teamTex)), 0.0);
  return tm + base * (1.0 - tm.a);
}

// ---------- gold flakes (instanced, added as light) ----------
struct PO { @builtin(position) pos: vec4f, @location(0) q: vec2f, @location(1) b: f32, @location(2) s: f32, @location(3) ab: vec2f };
@vertex fn vsP(@builtin(vertex_index) vi: u32, @location(0) pos: vec2f, @location(1) size: f32, @location(2) bright: f32, @location(3) seed: f32) -> PO {
  var cs = array<vec2f, 6>(vec2f(-1.0, -1.0), vec2f(1.0, -1.0), vec2f(-1.0, 1.0), vec2f(-1.0, 1.0), vec2f(1.0, -1.0), vec2f(1.0, 1.0));
  let c = cs[vi]; let ext = size * 5.0 + 0.8; let sp = pos + c * ext;
  let h = fract(sin(seed * 12.9898 + 4.1) * 43758.5453);
  var o: PO; o.pos = vec4f(sp.x / u.a.x * 2.0 - 1.0, 1.0 - sp.y / u.a.y * 2.0, 0.0, 1.0); o.q = c * ext; o.b = bright; o.s = size;
  o.ab = vec2f(h * 6.2831 + u.a.w * (1.5 + 2.0 * fract(h * 37.1)), 0.3 + 0.7 * abs(sin(u.a.w * (2.0 + 3.0 * fract(h * 53.3)) + h * 9.0)));
  return o;
}
@fragment fn fsP(i: PO) -> @location(0) vec4f {
  let ca = cos(i.ab.x); let sa = sin(i.ab.x);
  let q = vec2f(ca * i.q.x + sa * i.q.y, -sa * i.q.x + ca * i.q.y);
  let hs = vec2f(i.s * 0.75, i.s * 0.75 * i.ab.y);
  let dq = abs(q) - hs;
  let sd = length(max(dq, vec2f(0.0))) + min(max(dq.x, dq.y), 0.0) - i.s * 0.12;
  let a = 1.0 - smoothstep(-0.18, 0.18, sd);
  let tilt = 0.7 + 0.3 * clamp(q.x / max(hs.x, 0.01), -1.0, 1.0);
  var c = vec3f(1.0, 0.76, 0.38) * min(i.b, 1.0) * a * tilt;
  if (i.b > 1.15) {   // the rare flake that faces the light
    let d2 = dot(i.q, i.q);
    c += vec3f(1.0, 0.88, 0.62) * (i.b - 1.0) * (exp(-d2 / (i.s * i.s * 0.5)) + 0.22 * (exp(-abs(i.q.y) / (i.s * 0.22)) * exp(-abs(i.q.x) / (i.s * 1.8)) + exp(-abs(i.q.x) / (i.s * 0.22)) * exp(-abs(i.q.y) / (i.s * 1.8))));
  }
  return vec4f(c, 0.0);
}
`;

// The templates name the resources plainly (u, smp, foilTex...); TypeGPU wants them as layout.$.name.
function bound(template: string, names: string[]) {
  return template.replace(new RegExp(`\\b(${names.join('|')})\\b`, 'g'), 'L.$$.$1');
}
export function resolveAll(opts: { P: number; D: number; satin: number }) {
  const r = (template: string, L: object, names: string[]) => tgpu.resolve({ template: bound(template, names), externals: { L } });
  return {
    main: r(MAIN(opts.satin), mainL, ['u', 'smp', 'foilTex', 'inkTex', 'objTex', 'hTex', 'mTex', 'teamTex']),
    jac: r(JAC, jacL, ['src', 'dst', 'msk']),
    fin: r(FIN(opts.P, opts.D), finL, ['fsrc', 'fdst']),
    blur: r(BLUR, blurL, ['bsrc']),
  };
}
