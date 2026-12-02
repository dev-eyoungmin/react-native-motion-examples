// Ink Brush — a brush paints an ink painting on wet paper, stroke by stroke: an ensō, bamboo, an orchid, a landscape.
// The ink spreads along the paper's fibres and darkens at its edges as it dries; a brush running dry leaves streaks.
// Paint with your finger too: slow is wide and wet, fast is thin, and the brush runs dry the longer you paint.
// The paper and the ink are worked out and drawn by TypeGPU (gpu.ts); brush.ts holds the paintings as strokes.
import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Canvas, type CanvasRef } from 'react-native-webgpu';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { d, tgpu } from 'typegpu';
import { pixelScale } from '../../shared/screen';
import { watchActive } from '../../shared/active';
import { InkEngine, MAXDABS } from './gpu';
import { Painter, SCENES, type Dab, type SceneId } from './brush';

const GX = 300;                          // cells across
const K: [number, number, number, number] = [0.1, 0.035, 0.0016, 0.045];

export default function InkBrush() {
  const { width: W, height: H } = useWindowDimensions();
  const ins = useSafeAreaInsets();
  const canvas = useRef<CanvasRef>(null);
  const engine = useRef<InkEngine | null>(null);
  const st = useRef({ painter: null as Painter | null, scene: 'enso' as SceneId, seal: 0, sealAt: [0.8, 0.6] as readonly number[], finger: [] as Dab[], fx: -1, fy: -1, ft: 0, sp: -1, used: 0, seed: 1 }).current;
  const [scene, setScene] = useState<SceneId>('enso');
  const [err, setErr] = useState('');
  const h = H / W, GY = Math.round(GX * h);

  const start = (id: SceneId) => {
    const sc = SCENES.find((s) => s.id === id)!;
    engine.current?.clear();
    st.painter = new Painter(sc.build(h)); st.scene = id; st.seal = 0; st.sealAt = sc.seal;
    setScene(id);
  };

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
        const e = new InkEngine(root, format, GX, GY);
        engine.current = e;
        e.clear();
        start(st.scene);
        const buf = new Float32Array(MAXDABS * 8);
        const ctxR = ctx;
        const dabs: Dab[] = [], box: [number, number, number, number] = [0, 0, 0, 0], rp = { g: d.vec4f(GX, GY, 0, 0), seal: d.vec4f(0, 0, 0.07, 0) };
        let last = performance.now(), due = 0;
        const loop = () => {
          if (!alive) return;
          const now = performance.now();
          if (!app.active) { last = now; raf = requestAnimationFrame(loop); return; }
          const dt = Math.min(1 / 30, Math.max(0, now - last) / 1000); last = now;
          dabs.length = 0;
          st.painter?.step(dt, dabs, 1 / GX);
          if (st.painter?.done) st.seal = Math.min(1, st.seal + dt / 0.5);
          const np = dabs.length;
          for (const q of st.finger) dabs.push(q);
          const nd = Math.min(MAXDABS, dabs.length);
          st.finger.splice(0, Math.max(0, nd - np));   // what does not fit waits for the next frame
          let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
          for (let i = 0; i < nd; i++) {
            const q = dabs[i], x = q.x * GX, y = q.y * GX, r = q.r * GX;
            const o = i * 8; buf[o] = x; buf[o + 1] = y; buf[o + 2] = r; buf[o + 3] = q.ink; buf[o + 4] = q.water; buf[o + 5] = q.dx; buf[o + 6] = q.dy; buf[o + 7] = q.seed;
            x0 = Math.min(x0, x - r - 2); y0 = Math.min(y0, y - r - 2); x1 = Math.max(x1, x + r + 2); y1 = Math.max(y1, y + r + 2);
          }
          box[0] = x0; box[1] = y0; box[2] = x1; box[3] = y1;
          // the flow runs in pairs of steps (keeps A current), 120 pairs a second whatever the frame rate
          due = Math.min(due + dt * 120, 4); const pairs = Math.floor(due); due -= pairs;
          e.step(buf, nd, box, pairs * 2, K);
          try {
            rp.seal.x = st.sealAt[0]; rp.seal.y = st.sealAt[1]; rp.seal.w = st.seal;
            e.draw(ctxR.getCurrentTexture().createView(), rp);
            (ctxR as { present?: () => void }).present?.();
          } catch (er) { setErr(String((er as Error)?.message ?? er)); alive = false; return; }
          raf = requestAnimationFrame(loop);
        };
        raf = requestAnimationFrame(loop);
      } catch (er) { setErr(String((er as Error)?.message ?? er)); }
    })();
    return () => { alive = false; app.stop(); cancelAnimationFrame(raf); engine.current = null; device?.destroy(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [W, H]);

  // the finger is a brush: slow is wide and wet, fast is thin; it runs dry as it goes
  const pan = usePanGesture({
    runOnJS: true, minDistance: 0, maxPointers: 1,
    onBegin: (e) => { st.fx = e.x / W; st.fy = e.y / W; st.ft = performance.now(); st.used = 0; st.seed += 1; st.sp = -1; },
    onUpdate: (e) => {
      const x = e.x / W, y = e.y / W, now = performance.now();
      const dl = Math.hypot(x - st.fx, y - st.fy), sp = dl / Math.max(0.004, (now - st.ft) / 1000);
      if (dl < 0.002) return;
      st.sp = st.sp < 0 ? sp : st.sp + (sp - st.sp) * 0.3;   // smoothed: event timing is noisy
      const r = Math.max(0.004, 0.022 - st.sp * 0.006), n = Math.ceil(dl / Math.max(0.6 / GX, r * 0.3));
      for (let i = 1; i <= n; i++) {
        const t = i / n, load = Math.max(0.05, 1 - st.used * 0.9);
        st.finger.push({ x: st.fx + (x - st.fx) * t, y: st.fy + (y - st.fy) * t, r, ink: load, water: 0.3 + 0.6 * load, dx: (x - st.fx) / dl, dy: (y - st.fy) / dl, seed: st.seed });
      }
      st.used += dl; st.fx = x; st.fy = y; st.ft = now;
    },
  });

  return (
    <View style={styles.root}>
      <StatusBar hidden />
      <GestureDetector gesture={pan}>
        <Canvas ref={canvas} style={StyleSheet.absoluteFill} />
      </GestureDetector>
      <View style={[styles.bar, { paddingBottom: ins.bottom + 12 }]}>
        <Text style={styles.hint}>Paint with your finger</Text>
        <View style={styles.row}>
          {SCENES.map((s) => (
            <Pressable key={s.id} hitSlop={8} onPress={() => start(s.id)}>
              <Text style={[styles.item, scene === s.id && styles.on]}>{s.name}</Text>
            </Pressable>
          ))}
        </View>
      </View>
      {!!err && <Text style={styles.err}>{err}</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#EDE5D4' },
  bar: { position: 'absolute', left: 0, right: 0, bottom: 0, alignItems: 'center' },
  hint: { color: 'rgba(40,32,24,0.4)', fontSize: 13, marginBottom: 8 },
  row: { flexDirection: 'row', gap: 24 },
  item: { color: 'rgba(40,32,24,0.42)', fontSize: 15, fontWeight: '500' },
  on: { color: '#231c15' },
  err: { position: 'absolute', left: 12, right: 12, top: 100, color: '#b00', fontSize: 11 },
});
