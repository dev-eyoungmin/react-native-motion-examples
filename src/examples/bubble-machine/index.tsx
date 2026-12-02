// Bubble Machine — a toy bubble machine at the foot of the screen. Press its button: the wand wheel turns, each wand
// lifts a film out of the soap, the fan blows it into a bubble and the bubbles drift up. Touch one and it bursts:
// the hole runs round it in a moment and the film flies off as drops. Swipe through them to burst a row.
// Everything on screen is drawn by TypeGPU (gpu.ts); sim.ts is what the machine and the bubbles do.
import { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Canvas, type CanvasRef } from 'react-native-webgpu';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import * as Haptics from 'expo-haptics';
import { tgpu } from 'typegpu';
import { pixelScale } from '../../shared/screen';
import { loadBytes } from '../../shared/assets';
import { watchActive } from '../../shared/active';
import { BubbleRenderer, ND, NB, RINGS, O_RINGS, O_COUNTS, O_DBOX, O_B, O_D } from './gpu';
import { Machine } from './sim';

export default function BubbleMachine() {
  const { width: W, height: H } = useWindowDimensions();
  const ins = useSafeAreaInsets();
  const canvas = useRef<CanvasRef>(null);
  const sim = useRef<Machine | null>(null);
  const onButton = useRef(false);
  const lastPt = useRef({ x: 0, y: 0 });
  const [err, setErr] = useState('');

  useEffect(() => {
    const app = watchActive();
    let alive = true, raf = 0, device: GPUDevice | null = null;
    const m = new Machine(W, H, ins.bottom);
    sim.current = m;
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
        const r = new BubbleRenderer(root, format, await loadBytes(require('./assets/film.bin')));
        const ctxR = ctx;
        const sh = [0, 0, 0];
        let last = performance.now(), lastFeel = 0;
        const loop = () => {
          if (!alive) return;
          const now = performance.now();
          if (!app.active) { last = now; raf = requestAnimationFrame(loop); return; }
          const dt = Math.min(1 / 30, Math.max(0, now - last) / 1000); last = now;
          m.step(dt);
          for (const e of m.events) {
            if (e === 'press') void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
            else if (e === 'release') void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
            else if (now - lastFeel > 45) { lastFeel = now; void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Soft); }
          }
          m.events.length = 0;
          // what the shader needs this frame, written straight into the uniform
          const f = r.f32, nb = Math.min(NB, m.bubbles.length);
          for (let i = 0; i < nb; i++) {
            const b = m.bubbles[i], o = O_B + i * 12;
            m.shape(b, sh);
            f[o] = b.x; f[o + 1] = b.y; f[o + 2] = b.r; f[o + 3] = Math.min(1, Math.max(0, (m.t - b.born) / b.life));
            f[o + 4] = sh[0]; f[o + 5] = sh[1]; f[o + 6] = sh[2]; f[o + 7] = b.seed;
            f[o + 8] = b.pop >= 0 ? Math.cos(Math.PI * Math.pow(Math.min(1, b.pop / b.popDur), 0.85)) : 2; f[o + 9] = b.px; f[o + 10] = b.py; f[o + 11] = 0;
          }
          f.fill(0, O_B + nb * 12, O_D);
          let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9, nd = 0;
          for (const q of m.drops) {
            if (q.delay > 0 || nd >= ND) continue;
            const o = O_D + nd * 8;
            f[o] = q.x; f[o + 1] = q.y; f[o + 2] = q.r; f[o + 3] = Math.min(1, (1 - q.t / q.life) * 1.6);
            f[o + 4] = q.vx; f[o + 5] = q.vy; f[o + 6] = 0; f[o + 7] = 0;
            x0 = Math.min(x0, q.x - 8); y0 = Math.min(y0, q.y - 8); x1 = Math.max(x1, q.x + 8); y1 = Math.max(y1, q.y + 8);
            nd++;
          }
          f.fill(0, O_D + nd * 8);
          f[0] = W; f[1] = H; f[2] = pr; f[3] = m.t;
          f[4] = m.mx; f[5] = m.my; f[6] = m.turn; f[7] = m.spin;
          f[8] = m.pressed; f[9] = m.fan; f[10] = 0; f[11] = 0;
          for (let k = 0; k < RINGS; k++) { const o = O_RINGS + k * 4; f[o] = m.films[k]; f[o + 1] = 0; f[o + 2] = 0; f[o + 3] = 0; }
          f[O_COUNTS] = nb; f[O_COUNTS + 1] = nd; f[O_COUNTS + 2] = 0; f[O_COUNTS + 3] = 0;
          f[O_DBOX] = x0; f[O_DBOX + 1] = y0; f[O_DBOX + 2] = x1; f[O_DBOX + 3] = y1;
          try {
            r.draw(ctxR.getCurrentTexture().createView());
            (ctxR as { present?: () => void }).present?.();
          } catch (e) { setErr(String((e as Error)?.message ?? e)); alive = false; return; }
          raf = requestAnimationFrame(loop);
        };
        raf = requestAnimationFrame(loop);
      } catch (e) { setErr(String((e as Error)?.message ?? e)); }
    })();
    return () => { alive = false; app.stop(); cancelAnimationFrame(raf); sim.current = null; device?.destroy(); };
  }, [W, H, ins.bottom]);

  // the button runs the machine while it is held; anywhere else a touch bursts the bubble under it, and a swipe
  // bursts every bubble it crosses
  const pan = usePanGesture({
    runOnJS: true, minDistance: 0, maxPointers: 1,
    onBegin: (e) => {
      const m = sim.current; if (!m) return;
      onButton.current = m.onButton(e.x, e.y);
      if (onButton.current) { m.press(); return; }
      lastPt.current = { x: e.x, y: e.y };
      const b = m.at(e.x, e.y); if (b) m.burst(b, e.x, e.y);
    },
    onUpdate: (e) => {
      const m = sim.current; if (!m || onButton.current) return;
      const p = lastPt.current; m.sweep(p.x, p.y, e.x, e.y); p.x = e.x; p.y = e.y;
    },
    onFinalize: () => { if (onButton.current) sim.current?.release(); onButton.current = false; },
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
  root: { flex: 1, backgroundColor: '#05060A' },
  err: { position: 'absolute', left: 12, right: 12, bottom: 40, color: '#ff6b6b', fontSize: 11 },
});
