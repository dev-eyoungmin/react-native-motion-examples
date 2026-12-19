// One frame of the sea at the top of the dive's page (390 x 430 points, scaled to the screen's width): the sky (a picture
// recorded once), the sea drawn from the simulation, then the marks over it (also recorded once) and the readout.
// Everything made for a frame (paths, paints) is disposed once it is drawn: the picture keeps its own copy, and leaving
// them to the garbage collector piles up native memory that is then freed all at once, in a pause.
import {
  BlendMode, BlurStyle, ClipOp, FilterMode, MipmapMode, Skia, TileMode, createPicture,
  type SkCanvas, type SkColorFilter, type SkImage, type SkMaskFilter, type SkPaint, type SkPath, type SkPicture, type SkShader,
} from 'react-native-skia';
import { F, P, W0, clamp, clock, hair, kit, lerp, num, paint, sstep, tw, txt, type Fonts, type K } from './kit';
import { DEPTH, L, MAXD, NS, PL, PX, PY, pathAt, xOfT, yOfD } from './profile';
import { BOAT, DXC, NC, SF, XL, surfY, swell, type World } from './sim';
import { NPTS, PTS, P_PELVIS, P_TOE, ROW_START, SRC, SWIM } from './diver-frames';

export type Images = { diver: SkImage; boat: SkImage };
export type Res = {
  bg: SkPicture; over: SkPicture; ghost: SkPath; water: SkShader; tint: SkColorFilter; blur: SkMaskFilter; soft: SkMaskFilter;
  /** the layer the spray is drawn into: blurred, then cut at an alpha level, so close droplets run together as water */
  liquid: SkPaint;
  I: Images; F: Fonts;
};

const TINT = '#2C79AE';
// the cut: alpha 11a - 4.3 (the edge at a = 0.39..0.48); colour by how much water is there, a pale blue rim where it
// is thin to near white where it is thick
const LIQUID = [
  0, 0, 0, 0.766, 0.203,
  0, 0, 0, 0.412, 0.576,
  0, 0, 0, 0.229, 0.771,
  0, 0, 0, 11, -4.3,
];

export function makeRes(Fo: Fonts, I: Images): Res {
  const ghost = Skia.PathBuilder.Make();
  ghost.moveTo(PX[0], PY[0]);
  for (let i = 1; i < NS; i++) ghost.lineTo(PX[i], PY[i]);
  const water = Skia.Shader.MakeLinearGradient(
    { x: 0, y: L.ys - 6 }, { x: 0, y: L.secBot },
    ['#93D5EE', '#66B9DF', '#4196C9', '#2B77AC', '#246394'].map((c) => Skia.Color(c)),
    [0, 0.12, 0.42, 0.78, 1], TileMode.Clamp,
  );
  const liquid = Skia.Paint();
  liquid.setImageFilter(Skia.ImageFilter.MakeColorFilter(
    Skia.ColorFilter.MakeMatrix(LIQUID),
    Skia.ImageFilter.MakeBlur(0.6, 0.6, TileMode.Decal, null),
    null,
  ));
  return {
    bg: makeBg(), over: makeOver(Fo), ghost: ghost.build(), water,
    tint: Skia.ColorFilter.MakeBlend(Skia.Color(TINT), BlendMode.SrcIn),
    blur: Skia.MaskFilter.MakeBlur(BlurStyle.Normal, 2.6, true),
    soft: Skia.MaskFilter.MakeBlur(BlurStyle.Normal, 0.45, true),
    liquid, I, F: Fo,
  };
}

// ---------- the sky, and the marks over the sea ----------
/** the height of the sea at the top of the page, and of the fade at its foot into the page's dark blue */
export const HH = 430;
const FADE = 84, PAGE = [9, 23, 34];
function makeBg(): SkPicture {
  return createPicture((c) => {
    // the sky over the water (the water itself is drawn every frame); it fills the whole section, so anything drawn
    // before it (the run-through in dive.tsx, the first frames' warm-up) stays out of sight
    const sky = Skia.Paint();
    sky.setShader(Skia.Shader.MakeLinearGradient({ x: 0, y: L.secTop }, { x: 0, y: L.ys }, [Skia.Color(P.sky0), Skia.Color(P.sky1)], null, TileMode.Clamp));
    c.drawRect(Skia.XYWHRect(0, L.secTop, W0, L.secBot - L.secTop), sky);
  });
}
/** over the sea: the fade into the page, the depth labels, the deepest point, the minutes */
function makeOver(Fo: Fonts): SkPicture {
  return createPicture((c) => {
    const k = kit(c, Fo);
    const f = Skia.Paint();
    const col = (a: number) => Float32Array.of(PAGE[0] / 255, PAGE[1] / 255, PAGE[2] / 255, a);
    f.setShader(Skia.Shader.MakeLinearGradient({ x: 0, y: HH - FADE }, { x: 0, y: HH }, [col(0), col(1)], null, TileMode.Clamp));
    c.drawRect(Skia.XYWHRect(0, HH - FADE, W0, FADE), f);
    for (let d = 10; d <= 30; d += 10) txt(k, `${d} m`, W0 - 14, yOfD(d) - 5, F(500, 11), [255, 255, 255, 0.74], 'right');
    const iMax = DEPTH.indexOf(MAXD);
    c.drawCircle(PX[iMax], PY[iMax], 3, paint(k, '#FFFFFF'));
    txt(k, `${MAXD.toFixed(1)} m`, PX[iMax], PY[iMax] + 18, F(600, 11), '#FFFFFF', 'center');
    const mc = [238, 244, 248, 0.5];
    for (let m = 0; m <= 40; m += 10) txt(k, String(m), xOfT(m * 60), 414.5, F(500, 11), mc, 'center');
    txt(k, 'min', 341, 414.5, F(500, 11), mc, 'center');
  });
}

// ---------- pieces of the sea ----------
function waterPath(W: World) {
  'worklet';
  const b = Skia.PathBuilder.Make();
  b.moveTo(XL, L.secBot + 2);
  for (let i = 0; i < NC; i++) { const x = XL + i * DXC; b.lineTo(x, L.ys + W.h[i] + swell(x, W.T)); }
  b.lineTo(XL + (NC - 1) * DXC, L.secBot + 2);
  b.close();
  const p = b.build();
  b.dispose();
  return p;
}
function surfaceLine(k: K, W: World) {
  'worklet';
  const b = Skia.PathBuilder.Make();
  for (let i = 0; i < NC; i++) {
    const x = XL + i * DXC, y = L.ys + W.h[i] + swell(x, W.T);
    if (i === 0) b.moveTo(x, y); else b.lineTo(x, y);
  }
  const p = b.build();
  k.c.drawPath(p, paint(k, '#FFFFFF', 0.9, 1.3));
  p.dispose();
  b.dispose();
}
function water(k: K, path: SkPath, R: Res) {
  'worklet';
  const p = Skia.Paint();
  p.setAntiAlias(true);
  p.setShader(R.water);
  k.c.drawPath(path, p);
  p.dispose();
}
/** frame f of the diver atlas, point k of it at x, y, turned deg degrees about that point */
function sprite(c: SkCanvas, img: SkImage, f: number, k: number, x: number, y: number, deg: number, p: SkPaint) {
  'worklet';
  const o = f * 4, a = f * NPTS + k;
  c.save();
  c.translate(x, y);
  if (Math.abs(deg) > 0.01) c.rotate(deg, 0, 0);
  c.drawImageRectOptions(
    img,
    { x: SRC[o] * 4, y: SRC[o + 1] * 4, width: SRC[o + 2] * 4, height: SRC[o + 3] * 4 },
    { x: -PTS[a] * SF, y: -PTS[a + 1] * SF, width: SRC[o + 2] * SF, height: SRC[o + 3] * SF },
    FilterMode.Linear, MipmapMode.None, p,
  );
  c.restore();
}
/** the boat on the water; the part below the waterline takes on the water's colour */
function boat(k: K, W: World, R: Res, wp: SkPath) {
  'worklet';
  const c = k.c;
  const draw = (p: SkPaint) => {
    c.save();
    c.translate(W.bx, W.by);
    c.rotate(W.bth, 0, 0);
    c.drawImageRectOptions(
      R.I.boat,
      { x: 0, y: 0, width: BOAT.w * 4, height: BOAT.h * 4 },
      { x: (-BOAT.w / 2) * SF, y: -BOAT.wl * SF, width: BOAT.w * SF, height: BOAT.h * SF },
      FilterMode.Linear, MipmapMode.None, p,
    );
    c.restore();
  };
  const p = Skia.Paint();
  draw(p);
  p.dispose();
  const t = Skia.Paint();
  t.setColorFilter(R.tint);
  t.setAlphaf(0.5);
  c.save();
  c.clipPath(wp, ClipOp.Intersect, true);
  draw(t);
  c.restore();
  t.dispose();
}
/** the diver, turned so the head points where it should */
function diver(k: K, W: World, R: Res, wp: SkPath) {
  'worklet';
  const c = k.c;
  const p = Skia.Paint();
  sprite(c, R.I.diver, W.fi, W.anc, W.x, W.y, W.rot, p);
  p.dispose();
  if (W.phase < 2) return;
  // under water the diver takes on the water's colour, more of it deeper down
  const t = Skia.Paint();
  t.setColorFilter(R.tint);
  t.setAlphaf(0.14 + 0.26 * clamp((W.y - L.ys) / 220));
  c.save();
  c.clipPath(wp, ClipOp.Intersect, true);
  sprite(c, R.I.diver, W.fi, W.anc, W.x, W.y, W.rot, t);
  c.restore();
  t.dispose();
}
/** the air pulled down behind the feet, from the hole in the surface, until it pinches off */
function cavity(k: K, W: World) {
  'worklet';
  if (!W.cav || W.pinched) return;
  const tau = W.T - W.tImp, x0 = W.holeX, ys = L.ys, fx = W.fx, fy = W.fy;
  if (fy < ys + 2) return;
  const wt = lerp(7, 2.5, sstep(0.1, 0.4, tau)), wn = lerp(4.5, 1.0, sstep(0.16, 0.42, tau));
  const ym = ys + 0.45 * (fy - ys), xm = lerp(x0, fx, 0.45);
  const b = Skia.PathBuilder.Make();
  b.moveTo(x0 - wt, ys - 1);
  b.quadTo(xm - wn - 1.5, ym - 4, xm - wn, ym);
  b.quadTo(fx - 6, fy - 4, fx - 4.5, fy + 3);
  b.lineTo(fx + 4.5, fy + 3);
  b.quadTo(fx + 6, fy - 4, xm + wn, ym);
  b.quadTo(xm + wn + 1.5, ym - 4, x0 + wt, ys - 1);
  b.close();
  const path = b.build();
  k.c.drawPath(path, paint(k, '#FFFFFF', 0.36));
  k.c.drawPath(path, paint(k, '#FFFFFF', 0.6, 0.7));
  path.dispose();
  b.dispose();
}
function bubbles(k: K, W: World) {
  'worklet';
  const b = W.bub;
  for (let i = 0; i < b.n; i++) {
    const dep = Math.max(0, (b.y[i] - L.ys) / L.pxm);
    const r = b.r[i] * Math.cbrt((10 + b.b[i]) / (10 + dep));
    const x = b.x[i] + Math.sin(b.a[i]) * b.vx[i], y = b.y[i];
    if (r < 1.15) { k.c.drawCircle(x, y, r, paint(k, '#FFFFFF', 0.72)); continue; }
    k.c.drawCircle(x, y, r, paint(k, '#FFFFFF', 0.13));
    k.c.drawCircle(x, y, r, paint(k, '#FFFFFF', 0.78, Math.max(0.65, r * 0.2)));
    k.c.drawCircle(x - r * 0.36, y - r * 0.36, r * 0.26, paint(k, '#FFFFFF', 0.9));
  }
}
function clouds(k: K, W: World, R: Res) {
  'worklet';
  const c = W.cloud;
  for (let i = 0; i < c.n; i++) {
    const q = c.a[i] / c.b[i], a = 0.24 * Math.pow(1 - q, 1.3) * sstep(0, 0.08, c.a[i]);
    const p = paint(k, '#FFFFFF', a);
    p.setMaskFilter(R.blur);
    k.c.drawCircle(c.x[i], c.y[i], c.r[i] * (1 + 0.5 * q), p);
  }
  k.p.setMaskFilter(null);
}
function foam(k: K, W: World, R: Res) {
  'worklet';
  const f = W.foam;
  for (let i = 0; i < f.n; i++) {
    const q = f.a[i] / f.b[i], r = f.r[i] * (1 + 0.3 * q), x = f.x[i];
    const y = surfY(W, x) + r * 0.15;
    const a = Math.pow(1 - q, 1.3) * sstep(0, 0.05, f.a[i]);
    const p = paint(k, '#FFFFFF', 0.95 * a);
    p.setMaskFilter(R.soft);
    k.c.drawCircle(x, y, r, p);
  }
  k.p.setMaskFilter(null);
}
/** the droplets: short strokes along their flight, batched by size, into the liquid layer, where the ones close
 *  together run into sheets and streams and the lone ones stay drops */
const BINS = [0.62, 0.9, 1.25, 1.7, 2.4];
function spray(k: K, W: World, R: Res) {
  'worklet';
  const d = W.drops, nb = BINS.length;
  if (d.n === 0) return;
  const pb = [];
  for (let j = 0; j < nb; j++) pb.push(Skia.PathBuilder.Make());
  const used = [0, 0, 0, 0, 0];
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  for (let i = 0; i < d.n; i++) {
    const r = d.r[i];
    let j = 0;
    while (j < nb - 1 && r > BINS[j]) j++;
    const x = d.x[i], y = d.y[i], tx = x - d.vx[i] / 80, ty = y - d.vy[i] / 80;
    pb[j].moveTo(tx, ty).lineTo(x, y);
    used[j] = 1;
    x0 = Math.min(x0, x, tx); x1 = Math.max(x1, x, tx); y0 = Math.min(y0, y, ty); y1 = Math.max(y1, y, ty);
  }
  k.c.saveLayer(R.liquid, { x: x0 - 8, y: y0 - 8, width: x1 - x0 + 16, height: y1 - y0 + 16 });
  for (let j = 0; j < nb; j++) {
    if (used[j]) {
      const w = 2.3 * (j === 0 ? 0.5 : (BINS[j - 1] + BINS[j]) / 2);
      const path = pb[j].build();
      k.c.drawPath(path, paint(k, '#FFFFFF', 1, w));
      path.dispose();
    }
    pb[j].dispose();
  }
  k.c.restore();
}
/** how much the readout (and the gas chart's 'now') shows: from the entry until just after the diver is back up */
export function roAlpha(W: World) {
  'worklet';
  if (W.tImp < 0) return 0;
  return sstep(0, 0.3, W.T - W.tImp) * (W.surfaced ? 1 - sstep(1.0, 1.6, W.T - W.tSurf) : 1);
}
/** the dive's clock and depth where the diver is, under the buttons on the right; vis fades it out as the page is
 *  scrolled up under the status bar */
function readout(k: K, W: World, vis: number) {
  'worklet';
  const a = roAlpha(W) * vis;
  if (a <= 0.003) return;
  const q = pathAt(W.u), y = 120.3;
  k.a = a;
  const dep = `${q[3].toFixed(1)} m`;
  num(k, dep, W0 - 18, y, F(600, 15), P.ink);
  const dw = tw(k, '00.0 m', F(600, 15));
  num(k, clock(q[2]), W0 - 18 - dw - 12, y, F(600, 15), '#4B5E70');
  k.a = 1;
}
/** the first frames draw every kind of thing once, under the page, so the GPU has them ready before they are needed */
function warmUp(k: K, R: Res) {
  'worklet';
  const c = k.c;
  c.drawCircle(60, 300, 5, paint(k, '#FFFFFF', 0.3));
  c.drawCircle(80, 300, 3, paint(k, '#FFFFFF', 0.5, 0.7));
  const p = paint(k, '#FFFFFF', 0.3);
  p.setMaskFilter(R.blur);
  c.drawCircle(60, 300, 6, p);
  k.p.setMaskFilter(null);
  const q = paint(k, '#FFFFFF', 0.5);
  q.setMaskFilter(R.soft);
  c.drawCircle(70, 300, 2, q);
  k.p.setMaskFilter(null);
  const b = Skia.PathBuilder.Make();
  b.moveTo(10, 300).lineTo(12, 304).moveTo(20, 300).lineTo(21, 302);
  const path = b.build();
  c.saveLayer(R.liquid, { x: 0, y: 290, width: 40, height: 24 });
  c.drawPath(path, paint(k, '#FFFFFF', 1, 2));
  c.restore();
  path.dispose();
  b.dispose();
  const sp = Skia.Paint();
  sprite(c, R.I.diver, 0, P_TOE, 100, 300, 0, sp);
  sprite(c, R.I.diver, ROW_START[SWIM], P_PELVIS, 100, 300, 70, sp);
  c.drawImageRectOptions(R.I.boat, { x: 0, y: 0, width: BOAT.w * 4, height: BOAT.h * 4 }, { x: 120, y: 300, width: BOAT.w * SF, height: BOAT.h * SF }, FilterMode.Linear, MipmapMode.None, sp);
  sp.dispose();
  const t = Skia.Paint();
  t.setColorFilter(R.tint);
  sprite(c, R.I.diver, ROW_START[SWIM] + 1, P_PELVIS, 120, 300, 0, t);
  t.dispose();
  num(k, '0123456789:. m', 300, 300, F(600, 15), P.ink);
}

export function drawScene(c: SkCanvas, W: World, R: Res, vis: number) {
  'worklet';
  const k = kit(c, R.F);
  if (W.warm < 3) { W.warm++; warmUp(k, R); }
  c.drawPicture(R.bg);
  c.save();
  c.clipRect({ x: 0, y: L.secTop, width: W0, height: L.secBot - L.secTop }, ClipOp.Intersect, true);
  const wp = waterPath(W);
  water(k, wp, R);
  // depth lines (their labels are over the fade, in R.over)
  for (let d = 10; d <= 30; d += 10) hair(k, 0, W0, yOfD(d), [255, 255, 255, 0.14], 0.7);
  // the whole dive, faint, and the part swum so far
  c.drawPath(R.ghost, paint(k, '#FFFFFF', 0.26, 1.1));
  if (W.u > 0) {
    const b = Skia.PathBuilder.Make();
    b.moveTo(PX[0], PY[0]);
    for (let i = 1; i < NS && PL[i] < W.u; i++) b.lineTo(PX[i], PY[i]);
    const q = pathAt(W.u);
    b.lineTo(q[0], q[1]);
    const trail = b.build();
    c.drawPath(trail, paint(k, '#FFFFFF', 0.95, 1.9));
    trail.dispose();
    b.dispose();
  }
  clouds(k, W, R);
  bubbles(k, W);
  cavity(k, W);
  boat(k, W, R, wp);
  diver(k, W, R, wp);
  surfaceLine(k, W);
  foam(k, W, R);
  spray(k, W, R);
  c.restore();
  c.drawPicture(R.over);
  readout(k, W, vis);
  wp.dispose();
  k.p.dispose();
}
