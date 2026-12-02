// Jelly Pad — the amount screen of a send-money flow. Each key of the in-app number pad flings its digit as jelly; the
// digits stick together into one amount, commas are droplets, a heavier amount wobbles slower, Send sets it into ink.
// TypeGPU draws everything in one fragment shader (react-native-webgpu canvas); Gesture Handler reads the keys;
// expo-haptics ticks on every key and thuds when a digit lands.
import { useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Canvas, type CanvasRef } from 'react-native-webgpu';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import { StatusBar } from 'expo-status-bar';
import * as Haptics from 'expo-haptics';
import { tgpu } from 'typegpu';
import { pixelScale } from '../../shared/screen';
import { watchActive } from '../../shared/active';
import { loadBytes } from '../../shared/assets';
import { PadSim, MIN_H } from './pad/sim';
import { JellyRenderer } from './pad/gpu';

export default function JellyPad() {
  const { width, height } = useWindowDimensions();
  const k = Math.max(1080 / width, MIN_H / height);   // short screens get extra width: the 1080 design is centred in it
  const dims = useMemo(() => ({ W: Math.round(width * k), H: Math.round(height * k) }), [width, height, k]);
  const canvas = useRef<CanvasRef>(null);
  const sim = useRef<PadSim | null>(null);
  const [err, setErr] = useState('');

  useEffect(() => {
    const app = watchActive();
    let alive = true, raf = 0, device: GPUDevice | null = null;
    (async () => {
      try {
        const [glyphs, bg] = await Promise.all([loadBytes(require('./assets/glyphs.bin')), loadBytes(require('./assets/bg.bin'))]);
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
        const s = new PadSim(dims.W, dims.H);
        const r = new JellyRenderer(root, format, glyphs, bg, [dims.W, dims.H]);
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
            if (e === 'key') void Haptics.selectionAsync();
            else if (e === 'land') void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Soft);
            else if (e === 'pop') void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
            else if (e === 'send') void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
            else void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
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
    onBegin: (e) => { const s = sim.current; if (!s) return; const key = s.keyAt(e.x * k, e.y * k); if (key) s.press(key); },
  });

  return (
    <View style={styles.root}>
      <StatusBar hidden />
      <GestureDetector gesture={pan}>
        <Canvas ref={canvas} style={StyleSheet.absoluteFill} />
      </GestureDetector>
      {!!err && <Text style={styles.err}>{err}</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#FAFAF8' },
  err: { position: 'absolute', left: 12, right: 12, bottom: 40, color: '#c03030', fontSize: 11 },
});
