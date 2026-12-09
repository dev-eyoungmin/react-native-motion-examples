// Dandelion: a seed head against the low sun, at 1/25 speed. Drag to blow: the seeds the wind pulls hardest let go,
// downwind first, and drift away on their parachutes; in fog the parachutes close, fewer seeds fly and they fall fast.
// TypeGPU draws every pixel and gpu.ts moves the seeds and the air (the comment at its top says which parts are computed
// and which are drawn by eye); Gesture Handler takes the drag.
import { useEffect, useRef, useState } from 'react';
import { Platform, Pressable, Settings, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Canvas, type CanvasRef, type RNCanvasContext } from 'react-native-webgpu';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { tgpu } from 'typegpu';
import { watchActive } from '../../shared/active';
import { pixelScale } from '../../shared/screen';
import { Dandelion } from './gpu';

// -demo 1 (launch argument, iOS): the scripted breaths, fog and new head, 4 s after the first frame, for recording
const DEMO = Platform.OS === 'ios' && !!Settings.get('demo');
const DEMO_AT = 4;

export default function DandelionScreen() {
  const { width: W, height: H } = useWindowDimensions();
  const ins = useSafeAreaInsets();
  const canvas = useRef<CanvasRef>(null);
  const scene = useRef<Dandelion | null>(null);
  const [err, setErr] = useState('');
  const [readout, setReadout] = useState<string[]>([]);
  const [fog, setFog] = useState(false);

  useEffect(() => {
    let alive = true, raf = 0;
    let device: GPUDevice | undefined, context: RNCanvasContext | undefined;
    let wake: (() => void) | undefined;
    const app = watchActive((active) => {
      cancelAnimationFrame(raf);
      if (active) wake?.();
    });
    (async () => {
      try {
        let ctx = canvas.current?.getContext('webgpu');
        for (let i = 0; i < 40 && !ctx && alive; i++) { await new Promise((r) => setTimeout(r, 50)); ctx = canvas.current?.getContext('webgpu'); }
        if (!ctx || !alive) return;
        const pr = pixelScale();
        const cnv = ctx.canvas as unknown as { width: number; height: number };
        cnv.width = Math.round(W * pr); cnv.height = Math.round(H * pr);
        const adapter = await navigator.gpu.requestAdapter();
        if (!alive) return;
        if (!adapter) throw new Error('no WebGPU adapter');
        device = await adapter.requestDevice();
        if (!alive) { device.destroy(); return; }
        const seen: string[] = [];   // the first few distinct GPU errors, in order (later ones are usually knock-on)
        device.addEventListener?.('uncapturederror', (ev: Event) => {
          const m = String((ev as GPUUncapturedErrorEvent).error?.message ?? ev).slice(0, 500);
          if (alive && seen.length < 4 && !seen.includes(m)) { seen.push(m); setErr(seen.join('\n---\n')); }
        });
        const format = navigator.gpu.getPreferredCanvasFormat();
        ctx.configure({ device, format, alphaMode: 'premultiplied' });   // 'opaque' raises on iOS 27
        context = ctx;
        const s = scene.current = new Dandelion(tgpu.initFromDevice({ device }), format);
        let last = performance.now(), t0 = -1, uiAt = 0;
        // When every one of the screen's buffers is still queued for the display, getCurrentTexture waits. After one slow
        // frame the loop runs a frame ahead of the display and stays there, spending each frame's spare time waiting, so
        // any extra work (the text, a garbage collection) misses the display: a steady stutter. Skipping one tick brings
        // it back in step.
        let skip = false;
        const frame = () => {
          const now = performance.now(), dt = Math.min(1 / 20, (now - last) / 1000);
          last = now;
          if (t0 < 0) t0 = now;
          const t = Math.max(0, (now - t0) / 1000 - (DEMO ? DEMO_AT : 0));
          if (DEMO) s.demo(t);
          const g0 = performance.now();
          const tex = ctx!.getCurrentTexture();
          if (performance.now() - g0 > 4) skip = true;
          s.frame(tex, t, dt);
          (ctx as { present?: () => void }).present?.();
          if (now - uiAt > 120) { uiAt = now; setReadout(s.readout()); setFog(s.foggy); }
        };
        const loop = () => {
          if (!alive || !app.active) return;
          raf = requestAnimationFrame(loop);
          if (skip) { skip = false; return; }
          try { frame(); } catch (e) {
            cancelAnimationFrame(raf); wake = undefined;
            setErr(String((e as Error)?.message ?? e).slice(0, 600));
          }
        };
        wake = () => { last = performance.now(); raf = requestAnimationFrame(loop); };
        if (app.active) wake();
      } catch (e) { if (alive) setErr(String((e as Error)?.stack ?? e).slice(0, 800)); }
    })();
    return () => {
      alive = false;
      app.stop();
      cancelAnimationFrame(raf);
      scene.current?.destroy();
      scene.current = null;
      context?.unconfigure();
      device?.destroy();
    };
  }, [W, H]);

  const pan = usePanGesture({
    runOnJS: true, minDistance: 0, maxPointers: 1,
    onBegin: (e) => scene.current?.pointer('down', e.x, e.y),
    onUpdate: (e) => scene.current?.pointer('move', e.x, e.y),
    onFinalize: (e) => scene.current?.pointer('up', e.x, e.y),
  });
  return (
    <View style={styles.root}>
      <StatusBar hidden />
      <GestureDetector gesture={pan}>
        <View style={StyleSheet.absoluteFill}>
          <Canvas ref={canvas} style={StyleSheet.absoluteFill} />
        </View>
      </GestureDetector>
      <View pointerEvents="none" style={[styles.top, { top: Math.max(ins.top, 12) + 40 }]}>
        <Text style={styles.line}>Each seed hangs from a parachute of a hundred hairs, 16 µm thick, and every hair glows against the low sun.</Text>
      </View>
      <View pointerEvents="box-none" style={[styles.bottom, { bottom: Math.max(ins.bottom, 16) + 12 }]}>
        <View pointerEvents="none" style={{ flex: 1 }}>
          {readout.map((r, i) => <Text key={i} style={styles.readout}>{r}</Text>)}
          <Text style={styles.hint}>Drag to blow</Text>
        </View>
        <Pressable onPress={() => { scene.current?.toggleFog(); setFog((f) => !f); }} hitSlop={10}
          accessibilityRole="switch" accessibilityState={{ checked: fog }} style={[styles.key, fog && styles.keyOn]}>
          <Text style={[styles.keyText, fog && styles.keyTextOn]}>Fog</Text>
        </Pressable>
        <Pressable onPress={() => scene.current?.newHead()} hitSlop={10} accessibilityRole="button" style={styles.key}>
          <Text style={styles.keyText}>New head</Text>
        </Pressable>
      </View>
      {err ? <Text style={styles.err}>{err}</Text> : null}
    </View>
  );
}

const shadow = { textShadowColor: 'rgba(0,0,0,0.55)', textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 3 };
const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#050505' },
  top: { position: 'absolute', left: 20, right: 20 },
  line: { color: '#fff', opacity: 0.72, fontSize: 13, lineHeight: 18, maxWidth: 310, ...shadow },
  bottom: { position: 'absolute', left: 20, right: 20, flexDirection: 'row', alignItems: 'flex-end', gap: 10 },
  readout: { color: '#fff', opacity: 0.86, fontSize: 13, lineHeight: 18, fontVariant: ['tabular-nums'], ...shadow },
  hint: { color: '#fff', opacity: 0.55, fontSize: 12, marginTop: 8, ...shadow },
  key: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 14, borderWidth: 1, borderColor: 'rgba(255,255,255,0.5)' },
  keyOn: { backgroundColor: 'rgba(255,255,255,0.9)', borderColor: 'rgba(255,255,255,0.9)' },
  keyText: { color: '#fff', fontSize: 13, fontWeight: '600' },
  keyTextOn: { color: '#111' },
  err: { position: 'absolute', left: 12, right: 12, top: 100, color: '#ffffff', fontSize: 10, backgroundColor: '#000000c0' },
});
