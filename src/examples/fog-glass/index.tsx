// Fog Glass — a fogged-up bus window on a rainy night. Drag to squeegee it: the blade clears a band, the water it
// gathers builds up in a bead along its edge and spills or runs down in drops when it is full; shake it off (or
// shake the phone). The fog slowly breathes back; Fog up mists the whole window again.
// TypeGPU: the fog field runs in compute shaders (engine/shaders.ts), drops and the squeegee on the JS thread
// (engine/engine.ts). The photo is Steven Pisano's, CC BY 2.0 (assets/photo/SOURCES.md).
import { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Canvas, type CanvasRef } from 'react-native-webgpu';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import * as Haptics from 'expo-haptics';
import { pixelScale } from '../../shared/screen';
import { watchActive } from '../../shared/active';
import { onTilt } from '../../shared/tilt';
import { Engine, makeLayout } from './engine/engine';
import { loadPhoto } from './engine/assets';

export default function FogGlass() {
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const L = useMemo(() => makeLayout(width, height, insets.top, insets.bottom), [width, height, insets.top, insets.bottom]);
  const k = L.W / width;                       // design units per point
  const canvas = useRef<CanvasRef>(null);
  const engine = useRef<Engine | null>(null);
  const [fill, setFill] = useState(0);
  const [err, setErr] = useState('');

  useEffect(() => {
    const app = watchActive();
    let alive = true, raf = 0, device: GPUDevice | null = null;
    (async () => {
      try {
        const photo = await loadPhoto();
        const adapter = await navigator.gpu.requestAdapter();
        if (!adapter) throw new Error('no WebGPU adapter');
        device = await adapter.requestDevice();
        if (!alive) { device.destroy(); return; }
        device.addEventListener?.('uncapturederror', (ev: Event) => { const msg = String((ev as GPUUncapturedErrorEvent).error?.message ?? ev); setErr((p) => p || msg); });
        let ctx = canvas.current?.getContext('webgpu');
        for (let i = 0; !ctx && i < 30 && alive; i++) { await new Promise((r) => setTimeout(r, 50)); ctx = canvas.current?.getContext('webgpu'); }
        if (!ctx || !alive) return;
        const c = ctx.canvas as unknown as { width: number; height: number; clientWidth: number; clientHeight: number };
        const pr = pixelScale();
        c.width = Math.round(c.clientWidth * pr); c.height = Math.round(c.clientHeight * pr);
        const e = new Engine(device, ctx, navigator.gpu.getPreferredCanvasFormat(), L, photo, [c.width, c.height], 0.8);
        engine.current = e;
        let last = performance.now(), lastUi = 0, tick = 0, scrapeT = 0;
        const loop = (now: number) => {
          if (!alive) return;
          if (!app.active) { last = now; raf = requestAnimationFrame(loop); return; }
          const dt = Math.max(0, now - last) / 1000; last = now;
          e.frame(dt);
          // haptics: a soft grain while scraping fog, quick ticks (the squeak) on clean glass
          if (e.squeak > 0.15 && now - tick > 45 - 20 * e.squeak) { tick = now; void Haptics.selectionAsync(); }
          else if (e.scrape > 25 && now - scrapeT > 90) { scrapeT = now; void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Soft); }
          if (now - lastUi > 100) { lastUi = now; setFill(Math.min(1, e.fill)); }
          raf = requestAnimationFrame(loop);
        };
        raf = requestAnimationFrame(loop);
      } catch (er) { setErr(String((er as Error)?.message ?? er)); }
    })();
    return () => { alive = false; app.stop(); cancelAnimationFrame(raf); engine.current = null; device?.destroy(); };
  }, [L]);

  // shake the phone = shake the blade dry
  useEffect(() => {
    let lastShake = 0;
    const sub = onTilt(50, (x, y, z) => {
      const g = Math.hypot(x, y, z), now = Date.now();
      if (g > 2.4 && now - lastShake > 900) { lastShake = now; shake(); }
    });
    return () => sub.remove();
  }, []);

  const shake = () => {
    engine.current?.shake();
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    setTimeout(() => void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light), 140);
  };

  const pan = usePanGesture({
    runOnJS: true, minDistance: 0, maxPointers: 1,
    onBegin: (ev) => engine.current?.pointerDown(ev.x * k, ev.y * k),
    onUpdate: (ev) => engine.current?.pointerMove(ev.x * k, ev.y * k),
    onFinalize: () => engine.current?.pointerUp(),
  });

  const pt = (v: number) => v / k;             // design units -> points
  return (
    <View style={styles.root}>
      <StatusBar hidden />
      <GestureDetector gesture={pan}>
        <Canvas ref={canvas} style={StyleSheet.absoluteFill} />
      </GestureDetector>
      <View pointerEvents="box-none" style={[styles.bottom, { top: pt(L.GY1) + 14 }]}>
        <View style={styles.meterBox}>
          <View style={styles.meterTrack}><View style={[styles.meterFill, { width: `${Math.max(6, fill * 100)}%`, backgroundColor: fill > 0.8 ? 'rgba(255,140,130,0.85)' : 'rgba(150,200,255,0.8)' }]} /></View>
          <Text style={styles.sub}>Water on the blade</Text>
        </View>
        <View style={styles.actions}>
          <Pressable onPress={() => engine.current?.reset()} hitSlop={8}>
            <Text style={styles.quiet}>Fog up</Text>
          </Pressable>
          <Pressable onPress={shake} hitSlop={8}>
            <Text style={styles.action}>Shake off</Text>
          </Pressable>
        </View>
      </View>
      <Text pointerEvents="none" style={[styles.credit, { bottom: Math.max(6, insets.bottom - 14) }]}>Photo: Steven Pisano · CC BY 2.0</Text>
      {!!err && <Text style={styles.err}>{err}</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#050506' },
  bottom: { position: 'absolute', left: 24, right: 24, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  meterBox: { width: 120 },
  meterTrack: { height: 6, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.1)', overflow: 'hidden' },
  meterFill: { height: 6, borderRadius: 3 },
  sub: { color: 'rgba(200,206,222,0.6)', fontSize: 12, marginTop: 5 },
  action: { color: 'rgba(240,244,255,0.9)', fontSize: 16, fontWeight: '600' },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 24 },
  quiet: { color: 'rgba(200,206,222,0.6)', fontSize: 16, fontWeight: '500' },
  credit: { position: 'absolute', right: 14, color: 'rgba(200,206,222,0.45)', fontSize: 9, fontWeight: '500' },
  err: { position: 'absolute', left: 12, right: 12, bottom: 60, color: '#ff8080', fontSize: 11 },
});
