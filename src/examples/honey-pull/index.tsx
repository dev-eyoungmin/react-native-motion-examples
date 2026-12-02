// Honey Pull — pull-to-refresh where a honey bridge stretches, snaps and drips. TypeGPU draws everything in one
// fragment shader (react-native-webgpu canvas); Gesture Handler feeds the finger; expo-haptics marks the threshold, the
// snap and the plop.
import { useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Canvas, type CanvasRef } from 'react-native-webgpu';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import * as Haptics from 'expo-haptics';
import { tgpu } from 'typegpu';
import { pixelScale } from '../../shared/screen';
import { watchActive } from '../../shared/active';
import { loadBytes } from '../../shared/assets';
import { HoneySim } from './honey/sim';
import { HoneyRenderer } from './honey/gpu';

export default function HoneyPull() {
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const k = 1080 / width;
  const dims = useMemo(() => ({ W: 1080, H: Math.round(height * k), headerB: Math.round((insets.top + 112) * k) }), [width, height, insets.top]);
  const canvas = useRef<CanvasRef>(null);
  const sim = useRef<HoneySim | null>(null);
  const [err, setErr] = useState('');

  useEffect(() => {
    const app = watchActive();
    let alive = true, raf = 0, device: GPUDevice | null = null;
    (async () => {
      try {
        const atlas = await loadBytes(require('./assets/atlas.bin'));
        const adapter = await navigator.gpu.requestAdapter();
        if (!adapter) throw new Error('no WebGPU adapter');
        device = await adapter.requestDevice();
        if (!alive) { device.destroy(); return; }
        device.addEventListener?.('uncapturederror', (ev: Event) => { const m = String((ev as GPUUncapturedErrorEvent).error?.message ?? ev); setErr((p) => p || m); });
        const root = tgpu.initFromDevice({ device });
        let ctx = canvas.current?.getContext('webgpu');
        for (let i = 0; !ctx && i < 30 && alive; i++) { await new Promise((r) => setTimeout(r, 50)); ctx = canvas.current?.getContext('webgpu'); }
        if (!ctx || !alive) return;
        const c = ctx.canvas as unknown as { width: number; height: number; clientWidth: number; clientHeight: number };
        const pr = pixelScale();
        c.width = Math.round(c.clientWidth * pr); c.height = Math.round(c.clientHeight * pr);
        const format = navigator.gpu.getPreferredCanvasFormat();
        ctx.configure({ device, format, alphaMode: 'opaque' });
        const s = new HoneySim(dims.W, dims.H, dims.headerB);
        const r = new HoneyRenderer(root, format, atlas, [dims.W, dims.H], dims.headerB);
        sim.current = s;
        const ctxR = ctx;
        const render = () => { r.draw(s.frame(), s.t, ctxR.getCurrentTexture().createView()); (ctxR as { present?: () => void }).present?.(); };
        let last = performance.now();
        const loop = (now: number) => {
          if (!alive) return;
          if (!app.active) { last = now; raf = requestAnimationFrame(loop); return; }
          const dt = Math.max(0, Math.min(1 / 30, (now - last) / 1000)); last = now;
          s.step(dt);
          for (const e of s.events) {
            if (e === 'threshold') void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
            else if (e === 'snap') void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Rigid);
            else void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
          }
          s.events.length = 0;
          render();
          raf = requestAnimationFrame(loop);
        };
        raf = requestAnimationFrame(loop);
      } catch (e) { setErr(String((e as Error)?.message ?? e)); }
    })();
    return () => { alive = false; app.stop(); cancelAnimationFrame(raf); sim.current = null; device?.destroy(); };
  }, [dims]);

  const pan = usePanGesture({
    runOnJS: true, minDistance: 0, maxPointers: 1,
    onBegin: (e) => sim.current?.pointerDown(e.x * k, e.y * k),
    onUpdate: (e) => sim.current?.pointerMove(e.x * k, e.y * k),
    onFinalize: () => sim.current?.pointerUp(),
  });

  return (
    <View style={styles.root}>
      <StatusBar style="dark" hidden={false} />
      <GestureDetector gesture={pan}>
        <Canvas ref={canvas} style={StyleSheet.absoluteFill} />
      </GestureDetector>
      {!!err && <Text style={styles.err}>{err}</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#FBF6EC' },
  err: { position: 'absolute', left: 12, right: 12, bottom: 40, color: '#c03030', fontSize: 11 },
});
