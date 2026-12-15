// ④ A time lens. Drag "Pick up Noa": it snaps to quarter hours. Hold the finger still for a moment mid-drag and the
// time under it stretches threefold, with 5-minute marks and labels, and the drag snaps to 5 minutes. Move fast
// again and the lens closes; let go and it closes, leaving the event where it was dropped.
import { useMemo } from 'react';
import { StyleSheet } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import { Easing, useDerivedValue, useFrameCallback, useSharedValue, withDelay, withTiming } from 'react-native-reanimated';
import { Canvas, Picture, Skia, TileMode, createPicture } from 'react-native-skia';
import { DAYL, DAYS7, G3, LX, PICKUP } from './data';
import {
  CAL, F, GR, P, alphaDo, barBase, barDefault, barSummary, clamp, ev, fillRect, grid, hair, header, hm, hOf, inA, kit,
  outA, rrect, seg, strip7, txt, yOf, type K,
} from './kit';
import { drawTouch, fingerDown, fingerMove, fingerUp, page, type Finger, type Stage } from './stage';

const K2 = 2, SIG = 52;                 // at its centre the lens stretches time 1 + K2 = 3 times
function warp(y: number, S: number, YC: number) { 'worklet'; const v = (y - YC) / SIG; return y + S * K2 * (y - YC) * Math.exp(-v * v); }
function unwarp(Y: number, S: number, YC: number) {
  'worklet';
  let y = Y;
  for (let i = 0; i < 24; i++) {
    const v = (y - YC) / SIG, ex = Math.exp(-v * v);
    const f = y + S * K2 * (y - YC) * ex - Y, df = 1 + S * K2 * ex * (1 - 2 * v * v);
    y -= f / Math.max(df, 0.05);
  }
  return y;
}
const OUT = { duration: 400, easing: Easing.out(Easing.cubic) };
const STILL_MS = 170, FAST = 300;       // still this long: the lens opens; faster than this (points a second): it closes
/** everything a frame shows: the lens (0..1) and its centre, the time snapped to and drawn at, picked up from, held
 *  (0..1), seconds since letting go (-1 before), whether it moved, the finger */
type View = {
  S: number; YC: number; sn: number; tau: number; orig: number; H: number; T: number; moved: number; fx: number; fy: number; fa: number;
};
// later looks, drawn once under the page on the first frame (see the picture below): held with the lens open at 3:15,
// the lens half closed (the outline where it was), and let go at 3:20 with the summary coming in
const WARM: View[] = [
  { S: 1, YC: yOf(G3, 15.25), sn: 15.25, tau: 15.25, orig: 15, H: 1, T: -1, moved: 0, fx: 250, fy: yOf(G3, 15.25) + 22, fa: 1 },
  { S: 0.3, YC: yOf(G3, 15.25), sn: 15 + 1 / 3, tau: 15.3, orig: 15, H: 1, T: -1, moved: 0, fx: 0, fy: 0, fa: 0 },
  { S: 0, YC: yOf(G3, 15.25), sn: 15 + 1 / 3, tau: 15 + 1 / 3, orig: 15, H: 0.5, T: 0.45, moved: 1, fx: 0, fy: 0, fa: 0 },
];

export default function Lens({ st }: { st: Stage }) {
  const { s, F: fonts, touches } = st;
  const bg = useMemo(() => createPicture((c) => {
    const k = kit(c, fonts);
    page(k);
    header(k, 'December', '2026');
    strip7(k, DAYS7, 1, 4);
    txt(k, 'Thursday, December 17', 18, 182, F(600, 12.5), P.sec);
  }), [fonts]);

  const drag = useSharedValue(0), grab = useSharedValue(0), startY = useSharedValue(0), travel = useSharedValue(0);
  const anchorY = useSharedValue(0), lastMove = useSharedValue(0);
  const lens = useSharedValue(0), lensOn = useSharedValue(0), yc = useSharedValue(yOf(G3, PICKUP.s));
  const snap = useSharedValue(PICKUP.s), tau = useSharedValue(PICKUP.s), orig = useSharedValue(PICKUP.s);
  const held = useSharedValue(0), t = useSharedValue(-1), moved = useSharedValue(0);
  const f: Finger = { x: useSharedValue(0), y: useSharedValue(0), a: useSharedValue(0) };

  const retime = (y: number) => {
    'worklet';
    const h = hOf(G3, unwarp(y - grab.value, lens.value, yc.value));
    const q = lensOn.value ? 12 : 4;
    const sn = clamp(Math.round(h * q) / q, G3.h0, G3.h1 - PICKUP.len);
    if (Math.abs(sn - snap.value) > 1e-6) { snap.value = sn; tau.value = withTiming(sn, { duration: 100 }); }
  };

  const pan = usePanGesture({
    minDistance: 0,
    maxPointers: 1,
    onBegin: (e) => {
      'worklet';
      const x = e.x / s, y = e.y / s;
      fingerDown(f, x, y);
      const top = yOf(G3, tau.value);
      if (drag.value || x < LX || y < top || y > top + PICKUP.len * G3.ph) return;
      drag.value = 1;
      grab.value = y - top;
      startY.value = y; anchorY.value = y; travel.value = 0; lastMove.value = Date.now();
      orig.value = snap.value;
      held.value = withDelay(100, withTiming(1, { duration: 170, easing: Easing.out(Easing.cubic) }));
      t.value = -1;
    },
    onUpdate: (e) => {
      'worklet';
      const x = e.x / s, y = e.y / s;
      fingerMove(f, x, y);
      if (!drag.value) return;
      if (Math.abs(y - anchorY.value) > 1.5) { anchorY.value = y; lastMove.value = Date.now(); }
      travel.value = Math.max(travel.value, Math.abs(y - startY.value));
      if (lensOn.value && Math.abs(e.velocityY) / s > FAST) { lensOn.value = 0; lens.value = withTiming(0, { duration: 300, easing: Easing.out(Easing.cubic) }); }
      retime(y);
    },
    onFinalize: () => {
      'worklet';
      fingerUp(f);
      if (!drag.value) return;
      drag.value = 0;
      held.value = withTiming(0, { duration: 250 });
      lensOn.value = 0;
      lens.value = withTiming(0, OUT);
      moved.value = Math.abs(snap.value - orig.value) > 1e-6 ? 1 : 0;
      t.value = 0;
      t.value = withTiming(2, { duration: 2000, easing: Easing.linear });
    },
  });

  // the lens opens once the finger, having moved, has been still for a moment
  useFrameCallback(() => {
    'worklet';
    if (!drag.value || lensOn.value || travel.value < 8 || lens.value > 0.05) return;
    if (Date.now() - lastMove.value < STILL_MS) return;
    lensOn.value = 1;
    yc.value = yOf(G3, snap.value);
    lens.value = withTiming(1, OUT);
  });

  const frame = (k: K, v: View) => {
    'worklet';
    const c = k.c;
    c.drawPicture(bg);
    const { S, YC, sn, H, T } = v;
    const Fw = (y: number) => warp(y, S, YC);
    // a band on the hours rail where time is stretched
    if (S > 0.01) {
      const band = Skia.Paint();
      const c0 = Float32Array.of(236 / 255, 231 / 255, 223 / 255, 0), c1 = Float32Array.of(236 / 255, 231 / 255, 223 / 255, 1);
      band.setShader(Skia.Shader.MakeLinearGradient(Skia.Point(0, YC - 84), Skia.Point(0, YC + 84), [c0, c1, c1, c0], [0, 0.28, 0.72, 1], TileMode.Clamp));
      band.setAlphaf(S);
      c.drawRect(Skia.XYWHRect(8, YC - 84, LX - 10, 168), band);
    }
    grid(k, G3, { x0: LX, cols: 1, warp: Fw, labelA: (_h, y) => 1 - S * (1 - clamp((Math.abs(y - YC) - 60) / 40)) });
    // inside the lens: 5-minute lines and labels, minute ticks, and minute lines where there is room
    if (S > 0.01) {
      const hc = hOf(G3, YC);
      const m0 = Math.max(G3.h0 * 60, Math.round((hc - 1) * 60)), m1 = Math.min(G3.h1 * 60, Math.round((hc + 1) * 60));
      for (let m = m0; m <= m1; m++) {
        const y = Fw(yOf(G3, m / 60)), sp = Fw(yOf(G3, (m + 1) / 60)) - y;
        if (m % 5 === 0) {
          if (m % 30) alphaDo(k, S * clamp((sp * 5 - 10) / 8), () => hair(k, LX, GR, y, P.hair, 0.5));
          alphaDo(k, S * clamp((sp * 5 - 10) / 8), () => fillRect(k, LX - 9, y - 0.45, 8, 0.9, P.sec));
          const cur = Math.abs(m / 60 - sn) < 1e-3 && H > 0.01;
          if (!cur && m % 30) alphaDo(k, S * clamp((sp * 5 - 18) / 8), () => txt(k, hm(m / 60), LX - 12, y + 3.5, F(500, 9.5), P.ter, 'right'));
        } else {
          alphaDo(k, S * clamp((sp - 2.2) / 1.6), () => fillRect(k, LX - 5, y - 0.33, 4, 0.67, P.ter));
          alphaDo(k, S * 0.5 * clamp((sp - 3) / 2), () => hair(k, LX, GR, y, P.hair2, 0.4));
        }
      }
    }
    DAYL.forEach((e) => {
      const y0 = Fw(yOf(G3, e.s)) + 1, y1 = Fw(yOf(G3, e.e)) - 1;
      ev(k, LX + 2, y0, GR - LX - 4, y1 - y0, { c: e.c, title: e.t, sub: e.sub, icon: e.icon, people: e.people });
    });
    // where it was picked up from
    alphaDo(k, H * 0.7 * (1 - S), () => {
      const y0 = Fw(yOf(G3, v.orig)) + 1, y1 = Fw(yOf(G3, v.orig + PICKUP.len)) - 1;
      const dp = Skia.Paint();
      dp.setAntiAlias(true);
      dp.setStyle(1);
      dp.setStrokeWidth(1.2);
      dp.setColor(Float32Array.of(0x5a / 255, 0x9b / 255, 0x3b / 255, 0.8 * k.a));
      dp.setPathEffect(Skia.PathEffect.MakeDash([4, 3], 0));
      c.drawRRect(rrect(LX + 2.6, y0 + 0.6, GR - LX - 5.2, y1 - y0 - 1.2, 6), dp);
    });
    // the event being dragged keeps its size; its top edge sits on the (stretched) time it will get
    const top = Fw(yOf(G3, v.tau)) + 1;
    ev(k, LX + 2, top, GR - LX - 4, PICKUP.len * G3.ph - 2, {
      c: CAL.family, title: 'Pick up Noa', sub: `${hm(sn)} – ${hm(sn + PICKUP.len, true)} · Larkin Elementary`, icon: 'pin', lift: H,
    });
    alphaDo(k, H, () => {
      fillRect(k, 4, top - 8, LX - 14, 15, P.bg);
      txt(k, hm(sn), LX - 12, top + 3.5, F(700, 10), P.acc, 'right');
      fillRect(k, LX - 9, top - 0.6, 8, 1.2, P.acc);
    });
    barBase(k);
    const sw = T >= 0 && v.moved ? seg(T, 0.25, 0.61) : 0;
    barDefault(k, outA(sw), 0);
    barSummary(k, inA(sw), `Moved to ${hm(sn)} – ${hm(sn + PICKUP.len, true)}`, 'Pick up Noa · Larkin Elementary', null, 'Undo');
    drawTouch(k, v.fx, v.fy, v.fa, touches);
  };

  const pic = useDerivedValue(() => createPicture((c) => {
    const k = kit(c, fonts);
    c.save();
    c.scale(s, s);
    const v: View = {
      S: lens.value, YC: yc.value, sn: snap.value, tau: tau.value, orig: orig.value, H: held.value, T: t.value, moved: moved.value,
      fx: f.x.value, fy: f.y.value, fa: f.a.value,
    };
    // Until the first touch, the later looks are drawn too, under the page where they can't be seen, so the GPU
    // builds their pipelines (the lifted shadow, the band, the dashed outline) and glyphs at launch, not mid-drag.
    if (!drag.value && v.T < 0 && v.H === 0 && v.fa === 0) WARM.forEach((w) => frame(k, w));
    frame(k, v);
    c.restore();
  }));

  return (
    <GestureDetector gesture={pan}>
      <Canvas style={StyleSheet.absoluteFill}>
        <Picture picture={pic} />
      </Canvas>
    </GestureDetector>
  );
}
