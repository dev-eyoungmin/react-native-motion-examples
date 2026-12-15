// ③ Paint a routine. Pick a brush at the bottom (Run 45m, Read 30m, Deep work 2h) and brush across the days. The
// stroke is as tall as the routine is long and follows the finger; it won't stick to events in that time (the
// Wednesday flight pushes it off). Let go: each day the stroke crossed by at least half a column, and that is free
// then, gets the routine at the quarter hour nearest where the brush came down, repeating weekly.
import { useMemo } from 'react';
import { StyleSheet } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import { Easing, useDerivedValue, useSharedValue, withDelay, withTiming } from 'react-native-reanimated';
import { Canvas, Picture, createPicture } from 'react-native-skia';
import { BRUSHES, DAYNAMES, DAYS2, G2, WEEK2 } from './data';
import { inkRect, shader } from './ink';
import {
  BAR, CAL, CW, F, GR, GX, P, alphaDo, barBase, barSummary, circle, clamp, colX, eOut, ev, evW, fillRR, fillRect, grid,
  header, hm, hOf, inA, kit, lerp, mixHex, outA, seg, tw, txt, unit, yOf, type K,
} from './kit';
import { drawTouch, fingerDown, fingerMove, fingerUp, page, type Finger, type Stage } from './stage';

const NS = 48, SX0 = GX - 20, SX1 = GR + 20;       // the stroke's centre line, sampled across the week
const sxOf = (i: number) => { 'worklet'; return SX0 + (i / (NS - 1)) * (SX1 - SX0); };
type Plan = { days: number[]; skip: { d: number; why: string }[] };
/** everything a frame shows */
type View = {
  m: number; T: number; bi: number; selA: number; s0: number; PL: Plan | null; cy: number[]; xs: number; xe: number;
  blk: number[]; grow: number; rail: number; fx: number; fy: number; fa: number;
};

function evRect(e: { d: number; s: number; e: number }) { 'worklet'; return [colX(e.d) + 2, yOf(G2, e.s) + 1, CW - 4, (e.e - e.s) * G2.ph - 2]; }

export default function Brush({ st }: { st: Stage }) {
  const { s, ppl, F: fonts, ink, touches } = st;
  // the palette's chips: where each one is (measured once)
  const chips = useMemo(() => {
    const kk = kit(null as never, fonts);
    let x = 14;
    return BRUSHES.map((b) => {
      const w = tw(kk, b.n, F(600, 14.5)) + tw(kk, b.d, F(500, 13)) + 32;
      const r = [x, 771, w, 38];
      x += w + 4;
      return r;
    });
  }, [fonts]);
  const bg = useMemo(() => createPicture((c) => {
    const k = kit(c, fonts);
    page(k);
    header(k, 'January', '2027');
    // the week number goes where today would be (no today this week)
    txt(k, 'W1', GX / 2 + 2, 143, F(600, 10, 2), P.ter, 'center', 0.4);
    DAYS2.forEach(([d, n], i) => {
      const cx = colX(i) + CW / 2;
      txt(k, d, cx, 121, F(600, 10.5), P.sec, 'center', 0.9);
      txt(k, String(n), cx, 144, F(550, 17, 2), P.ink, 'center');
    });
    fillRect(k, 0, 162 - 0.335, 390, 0.67, P.hair);
    grid(k, G2);
    WEEK2.forEach((e) => evW(k, G2, e, { one: e.one }));
  }), [fonts]);

  const sel = useSharedValue(-1);                   // the brush picked
  const selA = useSharedValue(0);
  const mode = useSharedValue(0);                   // 0 waiting, 1 painting, 2 let go: drying, 3 let go: nothing to paint
  const start = useSharedValue(7);                  // the routine's start (hours), set where the brush came down
  const xs = useSharedValue(0), xe = useSharedValue(0), lastX = useSharedValue(0);
  const cy = useSharedValue<number[]>([]);
  const blk = useSharedValue<number[]>([]);         // the events in that time, which the paint won't stick to
  const grow = useSharedValue(0), rail = useSharedValue(0);
  const t = useSharedValue(0);                      // seconds since letting go
  const plan = useSharedValue<Plan | null>(null);
  const f: Finger = { x: useSharedValue(0), y: useSharedValue(0), a: useSharedValue(0) };

  const pan = usePanGesture({
    minDistance: 0,
    maxPointers: 1,
    onBegin: (e) => {
      'worklet';
      const x = e.x / s, y = e.y / s;
      fingerDown(f, x, y);
      if (y > BAR) return;
      if (sel.value < 0 || mode.value === 1 || y < yOf(G2, G2.h0) || x < GX) return;
      const b = BRUSHES[sel.value];
      const st0 = clamp(Math.round((hOf(G2, y) - b.h / 2) * 4) / 4, G2.h0, G2.h1 - b.h);
      start.value = st0;
      const bl: number[] = [];
      WEEK2.forEach((q) => { if (q.s < st0 + b.h && q.e > st0 && bl.length < 16) bl.push(...evRect(q)); });
      blk.value = bl;
      cy.value = new Array(NS).fill(y);
      xs.value = x; xe.value = x; lastX.value = x;
      plan.value = null;
      mode.value = 1;
      grow.value = 0;
      grow.value = withTiming(1, { duration: 270, easing: Easing.out(Easing.cubic) });
      rail.value = withTiming(1, { duration: 200, easing: Easing.out(Easing.cubic) });
    },
    onUpdate: (e) => {
      'worklet';
      const x = e.x / s, y = e.y / s;
      fingerMove(f, x, y);
      if (mode.value !== 1) return;
      // the centre line follows the finger: every sample the finger passed takes its height
      const xa = Math.min(lastX.value, x), xb = Math.max(lastX.value, x);
      cy.modify((a) => {
        'worklet';
        for (let i = 0; i < NS; i++) { const sx = sxOf(i); if (sx >= xa - 4 && sx <= xb + 4) a[i] = y; }
        return a;
      });
      lastX.value = x;
      xs.value = Math.min(xs.value, x);
      xe.value = Math.max(xe.value, x);
    },
    onFinalize: () => {
      'worklet';
      const x = f.x.value, y = f.y.value;
      fingerUp(f);
      if (mode.value !== 1) {
        // a tap on the palette picks a brush
        if (y > BAR) chips.forEach((r, i) => { if (x >= r[0] && x <= r[0] + r[2] && y >= r[1] - 6 && y <= r[1] + r[3] + 6) { sel.value = i; selA.value = 0; selA.value = withTiming(1, { duration: 160 }); } });
        return;
      }
      const b = BRUSHES[sel.value], s0 = start.value;
      const days: number[] = [], skip: { d: number; why: string }[] = [];
      for (let d = 0; d < 5; d++) {
        const cover = Math.min(xe.value + 12, colX(d) + CW) - Math.max(xs.value - 12, colX(d));
        if (cover < CW / 2) continue;
        const clash = WEEK2.find((q) => q.d === d && q.s < s0 + b.h && q.e > s0);
        if (clash) skip.push({ d, why: clash.c === CAL.travel ? 'for your flight' : `for ${clash.t}` });
        else days.push(d);
      }
      t.value = 0;
      t.value = withTiming(3, { duration: 3000, easing: Easing.linear });
      if (!days.length) { rail.value = withTiming(0, { duration: 250 }); mode.value = 3; return; }
      rail.value = withDelay(750, withTiming(0, { duration: 350 }));
      plan.value = { days, skip };
      mode.value = 2;
    },
  });

  // Later looks, drawn once under the page on the first frame (see the picture below): Run picked, a stroke across
  // the week at 7:00 with the flight in the way, the paint half way into blocks, the blocks and the summary.
  const warm = useMemo<View[]>(() => {
    const s0 = 7, b = BRUSHES[0], y = yOf(G2, s0 + b.h / 2);
    const blk0: number[] = [];
    WEEK2.forEach((q) => { if (q.s < s0 + b.h && q.e > s0) blk0.push(...evRect(q)); });
    const PL: Plan = { days: [0, 1, 3, 4], skip: [{ d: 2, why: 'for your flight' }] };
    const base = { bi: 0, selA: 1, s0, cy: new Array(NS).fill(y), xs: GX + 10, xe: GR - 10, blk: blk0, grow: 1, fx: 0, fy: 0, fa: 0 };
    return [
      { ...base, m: 1, T: 0, PL: null, rail: 1, fx: 200, fy: y, fa: 1 },
      { ...base, m: 2, T: 0.5, PL, rail: 1 },
      { ...base, m: 2, T: 1, PL, rail: 0.5 },
    ];
  }, []);

  const frame = (k: K, v: View) => {
    'worklet';
    k.c.drawPicture(bg);
    const { m, T, bi, s0, PL } = v, b = BRUSHES[bi < 0 ? 0 : bi];
    const tgt: number[] = [];
    if (PL) PL.days.forEach((d) => tgt.push(colX(d) + 2, yOf(G2, s0) + 1, CW - 4, b.h * G2.ph - 2));
    // the paint
    const e = m === 2 ? eOut(seg(T, 0.11, 0.85)) : 0;
    const fade = m === 3 ? 1 - seg(T, 0, 0.3) : 1;
    if ((m === 1 || m === 3 || (m === 2 && T < 0.87)) && fade > 0.003) {
      const g = v.grow, hh = (b.h * G2.ph) / 2 * g;
      alphaDo(k, fade, () => inkRect(k, shader(ink.brush, {
        cy: v.cy, x0: SX0, x1: SX1, xs: v.xs - 12 * g, xe: v.xe + 12 * g, hh, rad: Math.min(12, hh),
        blk: v.blk, nb: v.blk.length / 4, tgt, nt: tgt.length / 4, e, ppl,
        rose: unit(b.c), tint: unit(mixHex(b.c, P.bg, 0.84)),
      }), GX, yOf(G2, s0) - G2.ph * 0.9, GR - GX, (b.h + 1.8) * G2.ph));
    }
    // the routine, dried
    if (m === 2 && PL && T >= 0.85) PL.days.forEach((d) => ev(k, colX(d) + 2, yOf(G2, s0) + 1, CW - 4, b.h * G2.ph - 2, {
      c: b.c, title: b.n, time: hm(s0), icon: 'repeat', one: true, barA: seg(T, 0.85, 1.1), ta: seg(T, 0.9, 1.2),
    }));
    // the time being painted, on the hours rail
    alphaDo(k, v.rail, () => {
      const dc = mixHex(b.c, '#000000', 0.25), y0 = yOf(G2, s0), y1 = yOf(G2, s0 + b.h);
      fillRR(k, GX - 4.5, y0, 3, y1 - y0, 1.5, b.c);
      fillRect(k, 4, y0 - 7, GX - 12, 14, P.bg);
      fillRect(k, 4, y1 - 7, GX - 12, 14, P.bg);
      txt(k, hm(s0), GX - 9, y0 + 3.5, F(700, 9.5), dc, 'right');
      txt(k, hm(s0 + b.h), GX - 9, y1 + 3.5, F(700, 9.5), dc, 'right');
    });
    barBase(k);
    const sw = m === 2 ? seg(T, 0.75, 1.11) : 0;
    alphaDo(k, outA(sw), () => {
      chips.forEach((r, i) => {
        const q = BRUSHES[i];
        if (i === bi) alphaDo(k, v.selA, () => fillRR(k, r[0], r[1], r[2], r[3], 10, P.fill));
        circle(k, r[0] + 13, 790, 4, q.c);
        txt(k, q.n, r[0] + 23, 795, F(600, 14.5), P.ink);
        txt(k, q.d, r[0] + 27 + tw(k, q.n, F(600, 14.5)), 795, F(500, 13), P.ter);
      });
      txt(k, 'Done', 376, 795, F(600, 15.5), P.ink, 'right');
    });
    if (m === 2 && PL) {
      const names = PL.days.map((d) => DAYNAMES[d]).join(', ');
      const why = PL.skip.length ? `${PL.skip.map((q) => DAYNAMES[q.d]).join(', ')} skipped ${PL.skip[0].why}` : 'Repeats weekly';
      barSummary(k, inA(sw), `${b.n} · ${names}`, `${hm(s0)} – ${hm(s0 + b.h, true)} · ${why}`, 'Save', null);
    }
    drawTouch(k, v.fx, v.fy, v.fa, touches);
  };

  const pic = useDerivedValue(() => createPicture((c) => {
    const k = kit(c, fonts);
    c.save();
    c.scale(s, s);
    const v: View = {
      m: mode.value, T: t.value, bi: sel.value, selA: selA.value, s0: start.value, PL: plan.value, cy: cy.value,
      xs: xs.value, xe: xe.value, blk: blk.value, grow: grow.value, rail: rail.value, fx: f.x.value, fy: f.y.value, fa: f.a.value,
    };
    // Until the first touch, the later looks are drawn too, under the page where they can't be seen, so the GPU
    // builds their pipelines (the paint shader, the repeat icon) and glyphs at launch, not when each first shows.
    if (v.m === 0 && v.bi < 0 && v.fa === 0) warm.forEach((w) => frame(k, w));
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
