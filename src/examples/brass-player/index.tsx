// Brass Player — a music player whose parts are a mechanism. Play is a push button that latches; the timeline is a
// pinned cylinder that turns; the visualiser is a steel comb the pins pluck; the paint wears where it is pressed.
// TypeGPU draws every moving part in one fragment shader (react-native-webgpu canvas); Gesture Handler presses the
// buttons and turns the cylinder by hand; the accelerometer turns the room the metal reflects; expo-audio plays the
// keys and expo-haptics ticks with them. Skia paints the album cover of the toy look (a star for every note).
// Three looks (toy, brass, night): tap the album cover to change.
import { useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Canvas, type CanvasRef } from 'react-native-webgpu';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import { StatusBar } from 'expo-status-bar';
import * as Haptics from 'expo-haptics';
import { tgpu } from 'typegpu';
import { pixelScale } from '../../shared/screen';
import { onTilt } from '../../shared/tilt';
import { watchActive } from '../../shared/active';
import { loadBytes } from '../../shared/assets';
import { PlayerSim, type Ev } from './player/sim';
import { BrassRenderer } from './player/gpu';
import { Cover } from './player/cover';
import { Box } from './player/audio';
import { ORDER, THEMES, type ThemeKey } from './player/themes';
import { LAYOUT } from './player/layout.gen';

const BG: Record<ThemeKey, number> = { toy: require('./assets/bg-toy.bin'), brass: require('./assets/bg-brass.bin'), night: require('./assets/bg-night.bin') };
const clamp = (v: number, a: number) => Math.max(-a, Math.min(a, v));

export default function BrassPlayer() {
  const { width, height } = useWindowDimensions();
  // the design is 1080 x 2338 frame units (390 x 844 pt); it is scaled to fit and centred on any other screen
  const fit = useMemo(() => {
    const k = Math.max(LAYOUT.W / width, LAYOUT.H / height);
    const res: [number, number] = [width * k, height * k];
    return { k, res, org: [(res[0] - LAYOUT.W) / 2, (res[1] - LAYOUT.H) / 2] as [number, number] };
  }, [width, height]);
  const [look, setLook] = useState<ThemeKey>('toy');
  const theme = THEMES[look];
  const onCover = useRef<[number, number] | null>(null);
  const canvas = useRef<CanvasRef>(null);
  const sim = useRef<PlayerSim | null>(null);
  const box = useRef(new Box());
  const [err, setErr] = useState('');

  useEffect(() => () => box.current.release(), []);

  useEffect(() => {
    const app = watchActive();
    let alive = true, raf = 0, device: GPUDevice | null = null, cover: Cover | null = null;
    // the phone's own tilt (a hand holds it about 35 degrees back)
    const accel = onTilt(33, (x, y) => { const s = sim.current; if (s) s.tiltTo = [clamp(x * 0.45, 0.22), clamp((-y - 0.6) * 0.45, 0.22)]; });
    (async () => {
      try {
        const [bg, mat] = await Promise.all([loadBytes(BG[look]), loadBytes(require('./assets/mat.bin'))]);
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
        const s = new PlayerSim(theme);
        const r = new BrassRenderer(root, format, theme, bg, mat, fit.res, fit.org);
        box.current.use(theme.voice, theme.tune.freq, theme.wav);
        // Skia paints the toy's album cover; if it cannot, the cover baked into the background stays
        if (theme.toy) { try { cover = new Cover(); } catch { cover = null; } }
        const paint = (evs: Ev[]) => {
          if (!cover) return;
          try {
            for (const e of evs) if (e.k === 'pluck') cover.star(e.t, theme.keys[e.i % theme.keys.length]);
            const px = cover.update(s.t); if (px) r.setCover(px);
          } catch { cover?.dispose(); cover = null; }
        };
        sim.current = s;
        const ctxR = ctx;
        const render = () => { r.draw(s.frame(), s.t, ctxR.getCurrentTexture().createView()); (ctxR as { present?: () => void }).present?.(); };
        paint([]);
        render();
        box.current.load();
        let last = performance.now(), lastTick = 0;
        const loop = (now: number) => {
          if (!alive) return;
          if (!app.active) { last = now; raf = requestAnimationFrame(loop); return; }
          const dt = Math.min(1 / 30, Math.max(0, (now - last) / 1000)); last = now;
          s.step(dt);
          for (const e of s.events) {
            if (e.k === 'pluck') {
              box.current.pluck(e.i, e.v);
              if (now - lastTick > 55) { lastTick = now; void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); }   // a pin letting go
            } else {
              box.current.click(e.k !== 'press');
              if (e.k === 'press') void Haptics.selectionAsync(); else void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
            }
          }
          paint(s.events);
          s.events.length = 0;
          render();
          raf = requestAnimationFrame(loop);
        };
        raf = requestAnimationFrame(loop);
      } catch (e) { setErr(String((e as Error)?.message ?? e)); }
    })();
    return () => { alive = false; app.stop(); cancelAnimationFrame(raf); sim.current = null; accel.remove(); cover?.dispose(); cover = null; device?.destroy(); };
  }, [fit, look]);

  const at = (e: { x: number; y: number }): [number, number] => [e.x * fit.k - fit.org[0], e.y * fit.k - fit.org[1]];
  const pan = usePanGesture({
    runOnJS: true, minDistance: 0, maxPointers: 1,
    onBegin: (e) => { const q = at(e); onCover.current = sim.current?.onPlaque(...q) ? q : null; sim.current?.down(...q); },
    onUpdate: (e) => sim.current?.move(...at(e)),
    onFinalize: (e) => {
      sim.current?.up();
      const q = at(e), c = onCover.current; onCover.current = null;
      if (c && Math.hypot(q[0] - c[0], q[1] - c[1]) < 40) {      // a tap on the album cover: the next look
        void Haptics.selectionAsync();
        setLook(ORDER[(ORDER.indexOf(look) + 1) % ORDER.length]);
      }
    },
  });

  return (
    <View style={[styles.root, { backgroundColor: theme.bg }]}>
      <StatusBar hidden />
      <GestureDetector gesture={pan}>
        <Canvas ref={canvas} style={StyleSheet.absoluteFill} />
      </GestureDetector>
      {!!err && <Text style={styles.err}>{err}</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#E6DECC' },
  err: { position: 'absolute', left: 12, right: 12, bottom: 40, color: '#c03030', fontSize: 11 },
});
