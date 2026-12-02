// Particle Morph — a painting breaks into 230,400 particles, one a pixel, that scatter on a swirling wind and gather,
// in the painting's own colours, into a landmark standing in 3D: the Eiffel Tower, the Leaning Tower of Pisa or Big
// Ben. Tap to change it, tap again to put the painting back; drag to turn the landmark.
// TypeGPU moves and draws the particles (gpu.ts); shapes.ts builds the landmarks from their proportions and decides
// which pixel goes where (the painting's top row to the landmark's top), ahead of time: tools/bake-landmarks.mjs keeps
// the answer in assets/<landmark>.bin, so that choosing a landmark costs the phone nothing.
import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Canvas, type CanvasRef } from 'react-native-webgpu';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import * as Haptics from 'expo-haptics';
import { d, tgpu } from 'typegpu';
import { pixelScale } from '../../shared/screen';
import { watchActive } from '../../shared/active';
import { loadBytes } from '../../shared/assets';
import { COLS, Engine, N, ROWS } from './gpu';
import { LANDMARKS, type LandmarkId } from './shapes';

const GOALS: Record<LandmarkId, number> = { eiffel: require('./assets/eiffel.bin'), pisa: require('./assets/pisa.bin'), bigben: require('./assets/bigben.bin') };
const PICTURES = [
  { id: 'pearl', name: 'Vermeer', file: require('./assets/pearl.bin') },
  { id: 'starry', name: 'Van Gogh', file: require('./assets/starry.bin') },
] as const;
type PictureId = (typeof PICTURES)[number]['id'];

const MID_Y = 0.12;            // the picture's and the landmark's middle, a little above the screen's (world units)
const HEIGHT = 1.42;           // the landmark's height
const STEP = 1 / 120;
const TUNE = { swirl: 0.55, ribbons: 0.9, drag: 1.4, pull: 26, kick: 0.5, lift: 0.22, spin: 0.32 };

type State = {
  mode: 0 | 1; since: number; spin: number; rate: number; dragging: boolean; kick: number; tapX: number; tapY: number;
  radius: number; amount: number;
};

export default function ParticleMorph() {
  const { width: W, height: H } = useWindowDimensions();
  const ins = useSafeAreaInsets();
  const canvas = useRef<CanvasRef>(null);
  const engine = useRef<Engine | null>(null);
  const st = useRef<State>({ mode: 0, since: 100, spin: 0, rate: 0, dragging: false, kick: 0, tapX: 0, tapY: 0, radius: 0.3, amount: 0 }).current;
  const [place, setPlace] = useState<LandmarkId>('eiffel');
  const [picture, setPicture] = useState<PictureId>('pearl');
  const [mode, setMode] = useState<0 | 1>(0);
  const [ready, setReady] = useState(false);
  const [err, setErr] = useState('');
  const aspect = W / H;

  // the GPU, the loop
  useEffect(() => {
    const app = watchActive();
    let alive = true, raf = 0, device: GPUDevice | null = null;
    (async () => {
      try {
        const adapter = await navigator.gpu.requestAdapter();
        if (!adapter) throw new Error('no WebGPU adapter');
        device = await adapter.requestDevice();
        if (!alive) { device.destroy(); return; }
        device.addEventListener?.('uncapturederror', (ev: Event) => { const msg = String((ev as GPUUncapturedErrorEvent).error?.message ?? ev); setErr((p) => p || msg); });
        const root = tgpu.initFromDevice({ device });
        let ctx = canvas.current?.getContext('webgpu');
        for (let i = 0; !ctx && i < 30 && alive; i++) { await new Promise((r) => setTimeout(r, 50)); ctx = canvas.current?.getContext('webgpu'); }
        if (!ctx || !alive) return;
        const pr = pixelScale();
        const c = ctx.canvas as unknown as { width: number; height: number };
        c.width = Math.round(W * pr); c.height = Math.round(H * pr);
        const format = navigator.gpu.getPreferredCanvasFormat();
        ctx.configure({ device, format, alphaMode: 'premultiplied' });
        const e = new Engine(root, format);
        engine.current = e;
        setReady(true);
        const cell = (2 * aspect) / COLS;
        const ctxR = ctx;
        const sp = { a: d.vec4f(), b: d.vec4f(), c: d.vec4f(TUNE.swirl, TUNE.ribbons, TUNE.drag, TUNE.pull), e: d.vec4f(cell, MID_Y, 0, 0) };
        const rp = { cam: d.vec4f(), look: d.vec4f() };
        let last = performance.now(), time = 0;
        const loop = () => {
          if (!alive) return;
          const now = performance.now();
          if (!app.active) { last = now; raf = requestAnimationFrame(loop); return; }
          const dt = Math.min(1 / 30, Math.max(0, now - last) / 1000); last = now;
          time += dt; st.since += dt;
          // the turn eases in (after the morph, and again after a drag) rather than starting at full speed
          const turn = st.mode === 1 && !st.dragging ? Math.min(1, Math.max(0, st.since - 2.2)) : 0;
          st.rate += (turn - st.rate) * (1 - Math.exp(-dt / 0.4));
          if (!st.dragging) st.spin += TUNE.spin * dt * st.rate;
          st.amount += ((st.mode === 1 ? 1 : 0) - st.amount) * (1 - Math.exp(-dt / 0.6));
          // as many steps of about STEP as fit this frame, splitting it evenly: steady at 60 and at 120 Hz
          const n = dt > 0 ? Math.min(4, Math.max(1, Math.round(dt / STEP))) : 0;
          sp.a.x = n ? dt / n : STEP; sp.a.y = time; sp.a.z = st.mode; sp.a.w = st.since;
          sp.b.x = st.spin; sp.b.y = st.kick / Math.max(1, n); sp.b.z = st.tapX; sp.b.w = st.tapY;
          e.step(n, sp);
          if (n > 0) st.kick = 0;
          try {
            rp.cam.x = aspect; rp.cam.z = cell * 0.53; rp.cam.w = st.amount;
            rp.look.x = st.radius; rp.look.y = TUNE.lift;
            e.draw(ctxR.getCurrentTexture(), rp);
            (ctxR as { present?: () => void }).present?.();
          } catch (er) { setErr(String((er as Error)?.message ?? er)); alive = false; return; }
          raf = requestAnimationFrame(loop);
        };
        raf = requestAnimationFrame(loop);
      } catch (er) { setErr(String((er as Error)?.message ?? er)); }
    })();
    return () => { alive = false; app.stop(); cancelAnimationFrame(raf); engine.current?.destroy(); engine.current = null; device?.destroy(); };
  }, [W, H, aspect, st]);

  // the painting's colours
  useEffect(() => {
    if (!ready) return;
    let on = true;
    const p = PICTURES.find((x) => x.id === picture)!;
    loadBytes(p.file).then((b) => { if (on) engine.current?.setPicture(b); }).catch((er) => setErr(String(er)));
    return () => { on = false; };
  }, [picture, ready]);

  // where each particle goes on the landmark: baked (tools/bake-landmarks.mjs), read when a landmark is first chosen
  // and kept: coming back to a landmark only uploads it
  const goals = useRef(new Map<LandmarkId, Promise<{ goal: Float32Array; radius: number }>>()).current;
  const work = (id: LandmarkId) => {
    let g = goals.get(id);
    if (!g) {
      g = loadBytes(GOALS[id]).then((b) => {
        const q = new Int16Array(b.buffer.slice(b.byteOffset, b.byteOffset + N * 6)), goal = new Float32Array(N * 4);
        let y0 = Infinity, y1 = -Infinity, r = 0;
        for (let i = 0; i < N; i++) { const y = q[i * 3 + 1]; if (y < y0) y0 = y; if (y > y1) y1 = y; }
        const k = 1 / 16384, span = 1 / (y1 - y0);
        for (let i = 0; i < N; i++) {
          const x = q[i * 3] * k, y = q[i * 3 + 1], z = q[i * 3 + 2] * k;
          goal[i * 4] = x; goal[i * 4 + 1] = y * k; goal[i * 4 + 2] = z; goal[i * 4 + 3] = (y - y0) * span;
          r = Math.max(r, Math.hypot(x, z));
        }
        return { goal, radius: r };
      });
      goals.set(id, g);
    }
    return g;
  };
  useEffect(() => { if (ready) for (const l of LANDMARKS) void work(l.id).catch(() => {}); }, [ready]);   // all three, before they are asked for
  useEffect(() => {
    if (!ready) return;
    let on = true;
    work(place).then((g) => { if (!on) return; st.radius = g.radius; engine.current?.setGoal(g.goal); }).catch((er) => setErr(String(er)));
    return () => { on = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [place, ready, st]);

  const go = (to: 0 | 1, x = W / 2, y = H * 0.45) => {
    if (to === 1 && st.mode === 0) { st.spin = 0; st.rate = 0; }   // switching landmarks keeps the turn
    st.mode = to; st.since = 0; st.kick = TUNE.kick;
    st.tapX = ((x / W) * 2 - 1) * aspect; st.tapY = 1 - (y / H) * 2;
    setMode(to);
    void Haptics.impactAsync(to === 1 ? Haptics.ImpactFeedbackStyle.Medium : Haptics.ImpactFeedbackStyle.Light);
  };

  const start = useRef({ x: 0, y: 0, spin: 0, moved: false });
  const pan = usePanGesture({
    runOnJS: true, minDistance: 0, maxPointers: 1,
    onBegin: (e) => { start.current = { x: e.x, y: e.y, spin: st.spin, moved: false }; },
    onUpdate: (e) => {
      const s = start.current;
      if (!s.moved && Math.hypot(e.x - s.x, e.y - s.y) > 10) { s.moved = true; s.x = e.x; s.spin = st.spin; }   // turn from here: no jump
      if (s.moved && st.mode === 1) { st.dragging = true; st.spin = s.spin + (e.x - s.x) * 0.012; }
    },
    onFinalize: (e) => {
      st.dragging = false;
      if (!start.current.moved) go(st.mode === 1 ? 0 : 1, e.x, e.y);
    },
  });

  return (
    <View style={styles.root}>
      <StatusBar hidden />
      <GestureDetector gesture={pan}>
        <Canvas ref={canvas} style={StyleSheet.absoluteFill} />
      </GestureDetector>
      <View style={[styles.bar, { paddingBottom: ins.bottom + 10 }]}>
        <Text style={styles.hint}>{mode === 1 ? 'Tap to put the painting back · drag to turn' : 'Tap the painting'}</Text>
        <View style={styles.row}>
          {LANDMARKS.map((l) => (
            <Pressable key={l.id} hitSlop={8} onPress={() => { setPlace(l.id); if (st.mode === 1) go(1); }}>
              <Text style={[styles.item, place === l.id && styles.on]}>{l.name}</Text>
            </Pressable>
          ))}
        </View>
        <View style={styles.row}>
          {PICTURES.map((p) => (
            <Pressable key={p.id} hitSlop={8} onPress={() => { setPicture(p.id); if (st.mode === 1) go(0); }}>
              <Text style={[styles.item, styles.small, picture === p.id && styles.on]}>{p.name}</Text>
            </Pressable>
          ))}
        </View>
      </View>
      {!!err && <Text style={styles.err}>{err}</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#08080A' },
  bar: { position: 'absolute', left: 0, right: 0, bottom: 0, alignItems: 'center' },
  hint: { color: 'rgba(255,255,255,0.45)', fontSize: 13, marginBottom: 10 },
  row: { flexDirection: 'row', gap: 26, marginTop: 6 },
  item: { color: 'rgba(255,255,255,0.4)', fontSize: 16, fontWeight: '500' },
  small: { fontSize: 14 },
  on: { color: '#fff' },
  err: { position: 'absolute', left: 12, right: 12, top: 100, color: '#ff6b6b', fontSize: 11 },
});
