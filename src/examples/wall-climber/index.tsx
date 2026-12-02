// Wall Climber — throw a sticky jelly man at the wall: it splats flat, then peels and tumbles head over heels down the
// wall. Grab any part to peel it off like a sticker; let go and it slaps back.
// Skia draws the wall and the sticky prints the jelly leaves on it (climber/wall.ts); TypeGPU renders the jelly,
// refracting that wall (climber/gpu.ts). Both run on Skia's Dawn device when Skia hands it over (Graphite), so the
// wall texture never leaves the GPU; otherwise the wall is painted on the CPU and uploaded.
// Gesture Handler throws and grabs, expo-haptics slaps.
import { useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Canvas, importDevice, type CanvasRef } from 'react-native-webgpu';
import { Skia } from 'react-native-skia';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import * as Haptics from 'expo-haptics';
import { tgpu } from 'typegpu';
import { pixelScale } from '../../shared/screen';
import { watchActive } from '../../shared/active';
import { ClimberSim } from './climber/sim';
import { ClimberRenderer } from './climber/gpu';
import { Wall } from './climber/wall';
import { Prints } from './climber/prints';

/** Skia's own GPU device, when it has one to share */
function skiaDevice(): GPUDevice | null {
  try { return importDevice(Skia.getNativeDevice()); } catch { return null; }
}

export default function WallClimber() {
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const k = 1080 / width;
  const dims = useMemo(() => ({ W: 1080, H: Math.round(height * k) }), [width, height]);
  const canvas = useRef<CanvasRef>(null);
  const sim = useRef<ClimberSim | null>(null);
  const start = useRef({ x: 0, y: 0 });
  const [err, setErr] = useState('');

  useEffect(() => {
    const app = watchActive();
    let alive = true, raf = 0;
    let off = () => {};
    const cleanup = () => { const f = off; off = () => {}; f(); };   // runs once, whoever calls it first
    (async () => {
      try {
        // one GPU device for Skia and WebGPU when Skia shares its own; else a device of our own
        let device = skiaDevice();
        const shared = !!device;
        if (!device) {
          const adapter = await navigator.gpu.requestAdapter();
          if (!adapter) throw new Error('no WebGPU adapter');
          device = await adapter.requestDevice();
        }
        const dev = device;
        device.addEventListener?.('uncapturederror', (ev: Event) => { const m = String((ev as GPUUncapturedErrorEvent).error?.message ?? ev); setErr((p) => p || m); });
        const root = tgpu.initFromDevice({ device });
        off = () => { root.destroy(); if (!shared) dev.destroy(); };
        let ctx = canvas.current?.getContext('webgpu');
        for (let i = 0; !ctx && i < 30 && alive; i++) { await new Promise((r) => setTimeout(r, 50)); ctx = canvas.current?.getContext('webgpu'); }
        if (!ctx || !alive) { cleanup(); return; }
        const c = ctx.canvas as unknown as { width: number; height: number; clientWidth: number; clientHeight: number };
        const pr = pixelScale();
        c.width = Math.round(c.clientWidth * pr); c.height = Math.round(c.clientHeight * pr);
        const format = navigator.gpu.getPreferredCanvasFormat();
        ctx.configure({ device, format, alphaMode: 'opaque' });
        const s = new ClimberSim(dims.W, dims.H);
        const wall = new Wall(device, dims.W, dims.H, c.width, c.height, shared);
        const prints = new Prints(root, dims.W, dims.H);
        const r = new ClimberRenderer(root, format, [dims.W, dims.H], wall.texture, prints);
        off = () => { wall.texture.destroy(); prints.destroy(); root.destroy(); if (!shared) dev.destroy(); };
        sim.current = s;
        const ctxR = ctx;
        const render = () => {
          prints.add(s.prints, s.t); s.prints.length = 0;   // each print is drawn once, when it is made
          r.draw(s, s.t, ctxR.getCurrentTexture().createView());
          (ctxR as { present?: () => void }).present?.();
        };
        let last = performance.now(), lastPop = 0;
        const loop = (now: number) => {
          if (!alive) return;
          if (!app.active) { last = now; raf = requestAnimationFrame(loop); return; }
          const dt = Math.max(0, Math.min(1 / 30, (now - last) / 1000)); last = now;
          s.step(dt);
          for (const e of s.events) {
            if (e.kind === 'splat') void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
            else if (e.kind === 'slap') void Haptics.impactAsync(e.s > 0.5 ? Haptics.ImpactFeedbackStyle.Medium : Haptics.ImpactFeedbackStyle.Light);
            else if (e.kind === 'grab') void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Rigid);
            else if (e.kind === 'peel') void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Soft);
            else if (e.s > 0.55 && s.t - lastPop > 0.07) { lastPop = s.t; void Haptics.selectionAsync(); }   // strands of the big pads snapping
          }
          s.events.length = 0;
          render();
          raf = requestAnimationFrame(loop);
        };
        raf = requestAnimationFrame(loop);
      } catch (e) { setErr(String((e as Error)?.message ?? e)); }
    })();
    return () => { alive = false; app.stop(); cancelAnimationFrame(raf); sim.current = null; cleanup(); };
  }, [dims]);

  const grabbing = useRef(false);
  const pan = usePanGesture({
    runOnJS: true, minDistance: 0, maxPointers: 1,
    onBegin: (e) => { start.current = { x: e.x * k, y: e.y * k }; grabbing.current = !!sim.current?.grab(e.x * k, e.y * k); },
    onUpdate: (e) => { if (grabbing.current) sim.current?.drag(e.x * k, e.y * k); },
    onFinalize: (e) => {
      const s = sim.current; if (!s) return;
      if (grabbing.current) { grabbing.current = false; s.release(); return; }
      const ex = e.x * k, ey = e.y * k, st = start.current, dx = ex - st.x, dy = ey - st.y;
      const tx = Math.hypot(dx, dy) < 30 ? ex : ex + dx * 0.6, ty = Math.hypot(dx, dy) < 30 ? ey : ey + dy * 0.6;
      s.throwAt(Math.hypot(dx, dy) < 30 ? ex : st.x, dims.H + 200, Math.min(dims.W - 170, Math.max(170, tx)), Math.min(dims.H - 640, Math.max(300, ty)));
    },
  });

  return (
    <View style={styles.root}>
      <StatusBar style="dark" hidden={false} />
      <GestureDetector gesture={pan}><Canvas ref={canvas} style={StyleSheet.absoluteFill} /></GestureDetector>
      <Text pointerEvents="none" style={[styles.hint, { bottom: insets.bottom + 14 }]}>Tap to throw · grab to peel</Text>
      {!!err && <Text style={styles.err}>{err}</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#EEECE6' },
  hint: { position: 'absolute', alignSelf: 'center', color: 'rgba(70,60,45,0.55)', fontSize: 13, fontWeight: '600' },
  err: { position: 'absolute', left: 12, right: 12, bottom: 40, color: '#c03030', fontSize: 11 },
});
