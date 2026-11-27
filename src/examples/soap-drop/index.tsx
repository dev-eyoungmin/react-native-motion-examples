// Soap Drop: the lock screen is a bowl of water; the notifications float on it like pepper. Hold a finger down and a
// bead of soap gathers on it; let go and it drops: the surface tension falls where it lands, the clean water opens
// out from there and sweeps everything on the surface away, the notifications with it. Clear all.
import { StatusBar } from 'expo-status-bar';
import * as Haptics from 'expo-haptics';
import { useEffect, useRef, useState } from 'react';
import { AppState, PixelRatio, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, type SharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Canvas, type CanvasRef } from 'react-native-webgpu';
import { d, tgpu } from 'typegpu';
import { WaterGPU } from './water';

type Note = { kind: Kind; title: string; body: string; when: string };
type Kind = 'msg' | 'mail' | 'cal' | 'bank' | 'wx' | 'box' | 'fit';
const NOTES: Note[][] = [[
  { kind: 'msg', title: 'Mina', body: 'Running 10 min late, save me a seat', when: 'now' },
  { kind: 'mail', title: 'Weekly report', body: 'Your summary for Nov 17 to 23 is ready', when: '2m ago' },
  { kind: 'cal', title: 'Design review', body: 'Today at 3:00 PM, Room 4', when: '5m ago' },
  { kind: 'msg', title: 'Dad', body: 'Call me when you land', when: '18m ago' },
  { kind: 'bank', title: 'Card payment', body: '$12.40 at Corner Bakery', when: '26m ago' },
  { kind: 'wx', title: 'Rain tonight', body: 'Starting around 9 PM, take an umbrella', when: '40m ago' },
  { kind: 'box', title: 'Out for delivery', body: 'Your parcel arrives today by 6 PM', when: '1h ago' },
  { kind: 'fit', title: 'Close your rings', body: 'You are 12 minutes from your goal', when: '3h ago' },
  { kind: 'mail', title: 'Receipt', body: 'Thanks for your order, number 20418', when: '4h ago' },
], [
  { kind: 'msg', title: 'Leo', body: 'Are we still on for tonight?', when: 'now' },
  { kind: 'cal', title: 'Dentist', body: 'Tomorrow at 9:30 AM', when: '3m ago' },
  { kind: 'mail', title: 'Invoice 1142', body: 'Payment received, thank you', when: '9m ago' },
  { kind: 'wx', title: 'Clear skies', body: 'A calm, cold night ahead', when: '15m ago' },
  { kind: 'box', title: 'Delivered', body: 'Left at the front door', when: '32m ago' },
  { kind: 'msg', title: 'Ana', body: 'Sent you the photos from Sunday', when: '1h ago' },
  { kind: 'bank', title: 'Transfer in', body: '$240.00 from Mina Park', when: '2h ago' },
]];
const NH = 70, GAP = 9;
const HOLD = 0.45;                                      // seconds to gather a bead of soap

/** where the front has got to, t seconds after the soap landed: fast at first, then slower (Marangoni, ~t^3/4) */
const front = (t: number) => 420 * Math.pow(Math.max(t, 0), 0.75);
const pile = (R: number) => 7 + 0.07 * R;

type Card = { x: number; y: number; a: number; x0: number; y0: number; a0: number };

function Icon({ kind }: { kind: Kind }) {
  const bg = { msg: '#34C759', mail: '#0A84FF', cal: '#FFFFFF', bank: '#1C7C54', wx: '#408CE6', box: '#A2845E', fit: '#141416' }[kind];
  return (
    <View style={[styles.icon, { backgroundColor: bg }]}>
      {kind === 'msg' ? <View style={styles.bubble} /> : null}
      {kind === 'mail' ? <View style={styles.envelope} /> : null}
      {kind === 'cal' ? <><Text style={styles.calDay}>THU</Text><Text style={styles.calNum}>26</Text></> : null}
      {kind === 'bank' ? <Text style={styles.glyph}>$</Text> : null}
      {kind === 'wx' ? <View style={styles.cloud} /> : null}
      {kind === 'box' ? <View style={styles.parcel} /> : null}
      {kind === 'fit' ? <View style={styles.ring} /> : null}
    </View>
  );
}

function NoteCard({ n, i, pos, width, shown }: { n: Note; i: number; pos: SharedValue<number[]>; width: number; shown: SharedValue<number> }) {
  const st = useAnimatedStyle(() => {
    const p = pos.value;
    return { opacity: shown.value, transform: [{ translateX: p[i * 3] - width / 2 }, { translateY: p[i * 3 + 1] - NH / 2 }, { rotate: `${p[i * 3 + 2]}deg` }] };
  });
  return (
    <Animated.View pointerEvents="none" style={[styles.card, { width }, st]}>
      <Icon kind={n.kind} />
      <View style={{ flex: 1 }}>
        <View style={styles.cardTop}><Text style={styles.cTitle} numberOfLines={1}>{n.title}</Text><Text style={styles.cWhen}>{n.when}</Text></View>
        <Text style={styles.cBody} numberOfLines={1}>{n.body}</Text>
      </View>
    </Animated.View>
  );
}

/** the bead of soap gathering on a held fingertip: above everything, as the finger is */
function Bead({ b }: { b: SharedValue<number[]> }) {
  const st = useAnimatedStyle(() => {
    const v = b.value, k = v[2];
    return { opacity: Math.min(1, k * 2), transform: [{ translateX: v[0] - 13 }, { translateY: v[1] - 13 }, { scale: 0.4 + 0.85 * Math.sqrt(k) }] };
  });
  return <Animated.View pointerEvents="none" style={[styles.bead, st]} />;
}

export default function SoapDrop() {
  const { width: W, height: H } = useWindowDimensions();
  const ins = useSafeAreaInsets();
  const canvas = useRef<CanvasRef>(null);
  const [err, setErr] = useState('');
  const [set, setSet] = useState(0);
  const notes = NOTES[set % NOTES.length];
  const cw = W - 24;
  const top0 = ins.top + 176;
  const pos = useSharedValue<number[]>(new Array(30).fill(-999));
  const beadSV = useSharedValue<number[]>([0, 0, 0]);
  const shown = useSharedValue(1);
  const state = useRef({
    hold: -1, hx: 0, hy: 0,                                  // a finger held down: since when, where
    soapT: -1, sx: 0, sy: 0,                                 // the soap: seconds since it landed, where
    fade: 1, cards: [] as Card[], seed: 1, clearedAt: -1,
  }).current;

  // where each card floats when nothing has happened
  useEffect(() => {
    state.cards = notes.map((_, i) => {
      const r = Math.sin(i * 12.9898 + set * 78.233) * 43758.5453; const f = r - Math.floor(r);
      const y = top0 + i * (NH + GAP) + NH / 2 + (i >= 3 ? 4 : 0);
      return { x: W / 2 + (f - 0.5) * 4, y, a: (f - 0.5) * 1.6, x0: W / 2 + (f - 0.5) * 4, y0: y, a0: (f - 0.5) * 1.6 };
    });
  }, [notes, set, W, top0, state]);

  useEffect(() => {
    let alive = true, raf = 0, active = AppState.currentState !== 'background', device: GPUDevice | null = null;
    const appSub = AppState.addEventListener('change', (s) => { active = s !== 'background'; });
    (async () => {
      try {
        let ctx = canvas.current?.getContext('webgpu');
        for (let i = 0; i < 40 && !ctx && alive; i++) { await new Promise((r) => setTimeout(r, 50)); ctx = canvas.current?.getContext('webgpu'); }
        if (!ctx || !alive) return;
        const c = ctx.canvas as unknown as { width: number; height: number };
        const pr = PixelRatio.get();
        c.width = Math.round(W * pr); c.height = Math.round(H * pr);
        const adapter = await navigator.gpu.requestAdapter();
        if (!adapter) throw new Error('no WebGPU adapter');
        device = await adapter.requestDevice();
        if (!alive) { device.destroy(); return; }
        device.addEventListener?.('uncapturederror', (ev: Event) => { const m = String((ev as GPUUncapturedErrorEvent).error?.message ?? ev).slice(0, 300); setErr((p) => p || m); });
        const format = navigator.gpu.getPreferredCanvasFormat();
        ctx.configure({ device, format, alphaMode: 'premultiplied' });   // 'opaque' sets the layer's opaque flag off the main thread: iOS 27 raises
        const water = new WaterGPU(tgpu.initFromDevice({ device }), format);
        water.sprinkle(W, H, state.seed);
        const t0 = performance.now();
        let last = t0, swept = 0;
        const p = new Array<number>(30), lp = new Array<number>(30).fill(NaN);     // what the cards are at / what the UI thread has last got
        let bx = NaN, by = NaN, bk = NaN;                                          // ... and the bead
        let above: Card[] = [], below: Card[] = [], ordCs: Card[] | null = null, ordSy = NaN;     // cards above / below the drop, outward first (fixed once it has landed)
        const loop = () => {
          if (!alive) return;
          const now = performance.now();
          const dt = Math.min(1 / 30, Math.max(0, (now - last) / 1000)); last = now;
          raf = requestAnimationFrame(loop);
          if (!active) return;
          const time = (now - t0) / 1000;
          // the soap
          let R = -1;
          if (state.soapT >= 0) {
            state.soapT += dt; R = front(state.soapT);
            if (R > Math.hypot(W, H) * 1.05 && state.clearedAt < 0) state.clearedAt = time;
          }
          // all clear: after a while, a new batch arrives on fresh water
          if (state.clearedAt >= 0 && time - state.clearedAt > 1.4) {
            state.soapT = -1; R = -1; state.clearedAt = -1; state.seed += 1; state.fade = 0;
            water.sprinkle(W, H, state.seed);
            shown.value = 0;
            setSet((s) => s + 1);
          }
          if (state.fade < 1) { state.fade = Math.min(1, state.fade + dt / 0.6); if (state.soapT < 0) shown.value = state.fade; }
          // the cards: each pushed where the front reaches its nearest edge, then packed, outermost last
          const cs = state.cards;
          for (let i = 0; i < cs.length; i++) {
            const k = cs[i];
            k.x = k.x0 + Math.sin(time * 0.5 + i * 1.7) * 0.6; k.y = k.y0 + Math.sin(time * 0.42 + i * 2.3) * 0.8; k.a = k.a0 + Math.sin(time * 0.37 + i) * 0.25;
            if (R > 0) {
              const nx = Math.min(Math.max(state.sx, k.x - cw / 2), k.x + cw / 2), ny = Math.min(Math.max(state.sy, k.y - NH / 2), k.y + NH / 2);
              const dn = Math.hypot(nx - state.sx, ny - state.sy);
              if (R + 3 > dn) {
                let ux = (nx - state.sx) / Math.max(dn, 1e-3), uy = (ny - state.sy) / Math.max(dn, 1e-3);
                if (dn < 1e-3) { ux = 0; uy = k.y0 < state.sy ? -1 : 1; }
                const push = R + 3 - dn;
                k.x += ux * push; k.y += uy * push;
                k.a += Math.max(-3, Math.min(3, push * 0.02 * ((nx - k.x0) / (cw / 2)) * (uy > 0 ? 1 : -1)));
              }
            }
          }
          if (R > 0) {
            if (ordCs !== cs || ordSy !== state.sy) {
              ordCs = cs; ordSy = state.sy;
              above = cs.filter((k) => k.y0 < state.sy).sort((a, b) => b.y0 - a.y0);
              below = cs.filter((k) => k.y0 >= state.sy).sort((a, b) => a.y0 - b.y0);
            }
            for (let i = 1; i < above.length; i++) above[i].y = Math.min(above[i].y, above[i - 1].y - NH - 1.5);
            for (let i = 1; i < below.length; i++) below[i].y = Math.max(below[i].y, below[i - 1].y + NH + 1.5);
            let gone = 0;
            for (let i = 0; i < cs.length; i++) if (cs[i].y < -NH || cs[i].y > H + NH) gone++;
            if (gone > swept) { swept = gone; void Haptics.selectionAsync(); }
          } else swept = 0;
          let moved = false;
          for (let i = 0; i < 30; i++) {
            const v = i < cs.length * 3 ? (i % 3 === 0 ? cs[(i / 3) | 0].x : i % 3 === 1 ? cs[(i / 3) | 0].y : cs[(i / 3) | 0].a) : -999;
            p[i] = v; if (v !== lp[i]) moved = true;
          }
          if (moved) { pos.value = p.slice(); for (let i = 0; i < 30; i++) lp[i] = p[i]; }     // a new array each time it changes: that is what carries it to the UI thread
          // a bead gathering on a held finger
          let bead = 0;
          if (state.hold >= 0) { state.hold += dt; bead = Math.min(1, Math.max(0, (state.hold - 0.12) / (HOLD - 0.12))); }
          if (state.hx !== bx || state.hy !== by || bead !== bk) { bx = state.hx; by = state.hy; bk = bead; beadSV.value = [bx, by - 18, bk]; }
          const u = water.u;
          u[0] = W; u[1] = H; u[2] = pr; u[3] = time;
          u[4] = state.sx; u[5] = state.sy; u[6] = R; u[7] = pile(Math.max(R, 0));
          u[12] = state.fade;
          try { water.draw(ctx!.getCurrentTexture().createView()); } catch (e) { setErr(String((e as Error)?.message ?? e).slice(0, 400)); alive = false; return; }
          (ctx as { present?: () => void }).present?.();
        };
        raf = requestAnimationFrame(loop);
      } catch (e) { setErr(String((e as Error)?.stack ?? e).slice(0, 400)); }
    })();
    return () => { alive = false; cancelAnimationFrame(raf); appSub.remove(); device?.destroy(); };
  }, [W, H, cw, pos, shown, state, beadSV]);

  // hold to gather soap on the fingertip, let go to drop it
  const pan = usePanGesture({
    runOnJS: true, minDistance: 0, maxPointers: 1,
    onBegin: (e) => { if (state.soapT < 0) { state.hold = 0; state.hx = e.x; state.hy = e.y; } },
    onUpdate: (e) => { state.hx = e.x; state.hy = e.y; },
    onFinalize: () => {
      if (state.hold >= HOLD && state.soapT < 0) {
        state.soapT = 0; state.sx = state.hx; state.sy = state.hy - 18;
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Soft);
      }
      state.hold = -1;
    },
  });

  return (
    <View style={styles.root}>
      <StatusBar style="dark" />
      <GestureDetector gesture={pan}>
        <View style={StyleSheet.absoluteFill}>
          <Canvas ref={canvas} style={StyleSheet.absoluteFill} />
          <Text style={[styles.date, { top: ins.top + 24 }]}>Thursday, November 26</Text>
          <Text style={[styles.clock, { top: ins.top + 44 }]}>9:41</Text>
          {notes.map((n, i) => <NoteCard key={`${set}-${i}`} n={n} i={i} pos={pos} width={cw} shown={shown} />)}
          <Bead b={beadSV} />
          {err ? <Text style={styles.err}>{err}</Text> : null}
        </View>
      </GestureDetector>
    </View>
  );
}


const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#DCE4E7' },
  date: { position: 'absolute', left: 0, right: 0, textAlign: 'center', color: '#1A2730', opacity: 0.75, fontSize: 19, fontWeight: '600' },
  clock: { position: 'absolute', left: 0, right: 0, textAlign: 'center', color: '#1A2730', opacity: 0.86, fontSize: 92, fontWeight: '600', letterSpacing: -1 },
  card: { position: 'absolute', left: 0, top: 0, height: NH, borderRadius: 20, backgroundColor: 'rgba(247,249,250,0.92)', flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, gap: 12,
    shadowColor: '#3B5560', shadowOpacity: 0.22, shadowRadius: 8, shadowOffset: { width: 2, height: 8 }, borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(126,148,156,0.45)' },
  cardTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' },
  cTitle: { color: '#111316', fontSize: 15, fontWeight: '600', flex: 1, marginRight: 8 },
  cWhen: { color: '#6E6E73', fontSize: 13 },
  cBody: { color: '#26292D', fontSize: 15, marginTop: 1 },
  icon: { width: 38, height: 38, borderRadius: 9, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  bubble: { width: 24, height: 19, borderRadius: 10, backgroundColor: '#fff' },
  envelope: { width: 24, height: 16, borderRadius: 2, backgroundColor: '#fff' },
  calDay: { color: '#E63C32', fontSize: 7, fontWeight: '700', marginTop: -2 },
  calNum: { color: '#141414', fontSize: 16, fontWeight: '400', marginTop: -2 },
  glyph: { color: '#fff', fontSize: 21, fontWeight: '600' },
  cloud: { width: 24, height: 13, borderRadius: 7, backgroundColor: '#fff', marginTop: 4 },
  parcel: { width: 22, height: 19, borderRadius: 2, backgroundColor: '#F0E1C8' },
  ring: { width: 26, height: 26, borderRadius: 13, borderWidth: 3, borderColor: '#FA114F' },
  err: { position: 'absolute', left: 8, right: 8, top: 60, color: '#c00', fontSize: 11 },
  bead: { position: 'absolute', left: 0, top: 0, width: 26, height: 26, borderRadius: 13, borderWidth: 1.2, borderColor: 'rgba(255,255,255,0.95)',
    experimental_backgroundImage: 'radial-gradient(circle at 50% 50%, rgba(255,255,255,0.10) 0%, rgba(255,255,255,0.12) 52%, rgba(255,150,200,0.7) 66%, rgba(120,215,195,0.75) 79%, rgba(255,214,120,0.8) 91%, rgba(255,255,255,0.6) 100%)',
    shadowColor: '#3B5560', shadowOpacity: 0.3, shadowRadius: 3, shadowOffset: { width: 1, height: 3 } },
});
