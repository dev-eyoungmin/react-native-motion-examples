// Jelly Press: the Send button is a slab of jelly that minds how fast it is pressed. Tap it quickly and it gives a
// little and springs back, ringing (nothing is sent); press and hold and the jelly slowly flows away from under the
// finger, which sinks to the bottom: that sends. Mistaken taps bounce off; a meant press goes through.
import { StatusBar } from 'expo-status-bar';
import * as Haptics from 'expo-haptics';
import { useEffect, useRef, useState } from 'react';
import { AppState, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Canvas, type CanvasRef } from 'react-native-webgpu';
import { tgpu } from 'typegpu';
import { pixelScale } from '../../shared/screen';
import { loadBytes } from '../../shared/assets';
import { JellyGPU } from './jelly';

const STEP_RATE = 120;
const BH = 96, BR = 26, MX = 16, MY = 16, MB = 24;   // the slab, and the canvas's margin round it (the shadow falls below)
const CREEP = 10;      // pt/s the jelly flows away under a held finger
const DEEP = 12;       // pt: the bottom
const RELAX = 1.0;     // s: a dent fills back in

export default function JellyPress() {
  const { width: W } = useWindowDimensions();
  const ins = useSafeAreaInsets();
  const canvas = useRef<CanvasRef>(null);
  const [err, setErr] = useState('');
  const BW = W - 40, CW = BW + 2 * MX, CH = BH + MY + MB;
  const s = useRef({ pressed: false, fx: 0, fy: 0, since: 0, depth: 0, sent: false, sentAt: 0, shown: 0, pending: false, mix: 0 }).current;

  useEffect(() => {
    let alive = true, raf = 0, active = AppState.currentState !== 'background', device: GPUDevice | null = null;
    const appSub = AppState.addEventListener('change', (st) => { active = st !== 'background'; });
    (async () => {
      try {
        let ctx = canvas.current?.getContext('webgpu');
        for (let i = 0; i < 40 && !ctx && alive; i++) { await new Promise((r) => setTimeout(r, 50)); ctx = canvas.current?.getContext('webgpu'); }
        if (!ctx || !alive) return;
        const c = ctx.canvas as unknown as { width: number; height: number };
        const pr = pixelScale();
        c.width = Math.round(CW * pr); c.height = Math.round(CH * pr);
        const labels = await Promise.all([loadBytes(require('./assets/label-send.bin')), loadBytes(require('./assets/label-sent.bin'))]);
        const adapter = await navigator.gpu.requestAdapter();
        if (!adapter) throw new Error('no WebGPU adapter');
        device = await adapter.requestDevice();
        if (!alive) { device.destroy(); return; }
        device.addEventListener?.('uncapturederror', (ev: Event) => { const m = String((ev as GPUUncapturedErrorEvent).error?.message ?? ev).slice(0, 300); setErr((p) => p || m); });
        const format = navigator.gpu.getPreferredCanvasFormat();
        ctx.configure({ device, format, alphaMode: 'premultiplied' });   // 'opaque' sets the layer's opaque flag off the main thread: iOS 27 raises
        const jelly = new JellyGPU(tgpu.initFromDevice({ device }), format, CW, CH, [labels[0], labels[1]]);
        // what never changes goes in once; the loop fills the rest
        const pu = jelly.pu, ru = jelly.ru;
        pu.set([jelly.nx, jelly.ny, 0, 0, MX, MY, BW, BH, BR, 15, 0, 0, 0, 0, 0, CREEP, 0.34, 0.05, 0.2, 3.5, 1 / STEP_RATE, RELAX, DEEP, 0]);
        ru.set([0, 0, 0, 0, MX, MY, BW, BH, BR, 15, 0, 0, 0, 0, 0, 0, jelly.nx, jelly.ny, 0, 0]);
        const t0 = performance.now();
        let last = t0, due = 0;
        const loop = () => {
          if (!alive) return;
          const now = performance.now();
          const dt = Math.min(1 / 30, Math.max(0, (now - last) / 1000)); last = now;
          raf = requestAnimationFrame(loop);
          if (!active) return;
          // the dent under the finger, followed here as the GPU has it (to know when it reaches the bottom)
          const down = s.pressed || s.pending;                 // a tap shorter than a frame still counts for one step
          if (down && !s.sent) {
            s.depth = Math.min(DEEP, s.depth + CREEP * dt);
            if (s.depth > DEEP - 1) { s.sent = true; s.sentAt = now; void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success); }
          } else s.depth *= Math.exp(-dt / RELAX);
          if (s.sent && !down && now - s.sentAt > 3200) s.sent = false;          // ready again (for the demo)
          due += dt * STEP_RATE;
          const n = Math.min(8, Math.floor(due)); due -= n;
          const pressing = down && !(s.sent && now - s.sentAt > 50);
          s.mix = Math.max(0, Math.min(1, s.mix + (s.sent ? dt : -dt) / 0.15));   // the label eases between Send and Sent
          try {
          pu[12] = s.fx; pu[13] = s.fy; pu[14] = pressing ? 1 : 0;
          jelly.step(n);
          if (n > 0) s.pending = false;
          ru[0] = CW; ru[1] = CH; ru[2] = pr; ru[3] = (now - t0) / 1000; ru[10] = s.mix;
          ru[12] = s.fx; ru[13] = s.fy; ru[14] = s.shown;
          jelly.render(ctx!.getCurrentTexture().createView());
          (ctx as { present?: () => void }).present?.();
          } catch (e) { setErr(String((e as Error)?.message ?? e).slice(0, 400)); alive = false; }
        };
        raf = requestAnimationFrame(loop);
      } catch (e) { setErr(String((e as Error)?.stack ?? e).slice(0, 400)); }
    })();
    return () => { alive = false; cancelAnimationFrame(raf); appSub.remove(); device?.destroy(); };
  }, [CW, CH, BW, s]);

  const pan = usePanGesture({
    runOnJS: true, minDistance: 0, maxPointers: 1,
    onBegin: (e) => { s.pressed = true; s.pending = true; s.fx = e.x; s.fy = e.y; s.since = performance.now(); },
    onUpdate: (e) => { s.fx = e.x; s.fy = e.y; },
    onFinalize: () => {
      const held = (performance.now() - s.since) / 1000;
      s.pressed = false;
      if (held < 0.3 && !s.sent) void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Rigid);   // bounced off: nothing sent
    },
  });

  return (
    <View style={[styles.root, { paddingTop: ins.top }]}>
      <StatusBar style="dark" />
      <View style={styles.nav}><Text style={[styles.link, { opacity: 0 }]}>‹ Back</Text><Text style={styles.navTitle}>Send</Text><Text style={[styles.link, { opacity: 0 }]}>‹ Back</Text></View>
      <View style={styles.avatar}><Text style={styles.avatarText}>MP</Text></View>
      <Text style={styles.name}>Mina Park</Text>
      <Text style={styles.sub}>Hana Bank  ··· 4821</Text>
      <Text style={styles.amount}>$1,280.00</Text>
      <Text style={styles.note}>Rent for December</Text>
      <View style={styles.card}>
        {[['From', 'Everyday  ··· 2210'], ['Arrives', 'Today, in about a minute'], ['Fee', 'None']].map(([k, v], i) => (
          <View key={k} style={[styles.line, i < 2 && styles.lineSep]}><Text style={styles.k}>{k}</Text><Text style={styles.v}>{v}</Text></View>
        ))}
      </View>
      <View style={[styles.bottom, { bottom: ins.bottom + 14 }]}>
        <GestureDetector gesture={pan}>
          <View style={{ width: CW, height: CH }}>
            <Canvas ref={canvas} style={StyleSheet.absoluteFill} />
            {err ? <Text style={styles.err}>{err}</Text> : null}
          </View>
        </GestureDetector>
        <Text style={styles.hint}>Press slowly to send.  Quick taps bounce off.</Text>
      </View>
    </View>
  );
}


const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#F2F2F7', alignItems: 'center' },
  nav: { flexDirection: 'row', justifyContent: 'space-between', alignSelf: 'stretch', paddingHorizontal: 16, height: 44, alignItems: 'center' },
  link: { color: '#007AFF', fontSize: 17 },
  navTitle: { color: '#000', fontSize: 17, fontWeight: '600' },
  avatar: { marginTop: 22, width: 72, height: 72, borderRadius: 36, backgroundColor: '#C9B8A6', alignItems: 'center', justifyContent: 'center' },
  avatarText: { color: '#fff', fontSize: 26, fontWeight: '600' },
  name: { marginTop: 12, color: '#000', fontSize: 20, fontWeight: '600' },
  sub: { marginTop: 4, color: '#8A8A8E', fontSize: 15 },
  amount: { marginTop: 40, color: '#000', fontSize: 54, fontWeight: '600', letterSpacing: -0.5 },
  note: { marginTop: 2, color: '#8A8A8E', fontSize: 16 },
  card: { marginTop: 34, alignSelf: 'stretch', marginHorizontal: 16, backgroundColor: '#fff', borderRadius: 14, paddingHorizontal: 18 },
  line: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 15 },
  lineSep: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: '#D8D8DC' },
  k: { color: '#8A8A8E', fontSize: 16 },
  v: { color: '#000', fontSize: 16 },
  bottom: { position: 'absolute', alignItems: 'center' },
  hint: { marginTop: 2, color: '#8A8A8E', fontSize: 13 },
  err: { position: 'absolute', left: 6, right: 6, top: 2, color: '#c00', fontSize: 10 },
});
