// Crumple and toss: the rows of the inbox are strips of paper. Press on one and it crumples into a ball at the
// finger while a wire bin shows at the top of the screen; flick it towards the bin and it flies in and lies there,
// the rows below closing its place. Let go without a flick and the paper smooths out again where it was. Skia paints
// the screen (scene/ui.ts), TypeGPU crumples the row and draws the ball, its shadow and the bin (scene/gpu.ts);
// scene/toss.ts is what the row does, scene/paper.ts how paper crumples.
import { useEffect, useRef, useState } from 'react';
import { AppState, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Canvas, type CanvasRef } from 'react-native-webgpu';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import { StatusBar } from 'expo-status-bar';
import { Asset } from 'expo-asset';
import * as Haptics from 'expo-haptics';
import { Skia } from 'react-native-skia';
import { tgpu } from 'typegpu';
import { pixelScale } from '../../shared/screen';
import { DESK, MAILS, ROW, TOP, Ui, type Mail } from './scene/ui';
import { MAXV, Renderer, VSTRIDE } from './scene/gpu';
import { Toss } from './scene/toss';

/** the typeface the screen is set in */
async function loadFace() {
  const a = Asset.fromModule(require('./assets/fonts/Inter.ttf')); await a.downloadAsync();
  const face = Skia.Typeface.MakeFromData(await Skia.Data.fromURI(a.localUri ?? a.uri));
  if (!face) throw new Error('the typeface did not load');
  return face;
}

export default function Crumple() {
  const { width: W, height: H } = useWindowDimensions();
  const canvas = useRef<CanvasRef>(null);
  const live = useRef<Toss | null>(null);
  const [err, setErr] = useState('');

  useEffect(() => {
    let alive = true, raf = 0, device: GPUDevice | null = null;
    // iOS does not let a backgrounded app use the GPU (a frame submitted then loses the device): draw only while active
    let active = AppState.currentState === 'active';
    const appSub = AppState.addEventListener('change', (st) => { active = st === 'active'; });
    (async () => {
      try {
        let ctx = canvas.current?.getContext('webgpu');
        for (let i = 0; i < 30 && !ctx && alive; i++) { await new Promise((r) => setTimeout(r, 50)); ctx = canvas.current?.getContext('webgpu'); }
        if (!ctx || !alive) return;
        const c = ctx.canvas as unknown as { width: number; height: number; clientWidth: number; clientHeight: number };
        const pr = pixelScale();
        c.width = Math.round(c.clientWidth * pr); c.height = Math.round(c.clientHeight * pr);
        const ui = new Ui(await loadFace());
        const mails = [...MAILS];
        const toss = new Toss(W, H);
        const verts = new Float32Array(MAXV * VSTRIDE);
        const cards = new Map<number, Mail>();                            // the rows whose pictures the paper wears: in the hand, and in the bin

        const format = navigator.gpu.getPreferredCanvasFormat();
        let r: Renderer, gpuOk = false, losses = 0;
        const gpuUp = async () => {
          const adapter = await navigator.gpu.requestAdapter();
          if (!adapter) throw new Error('no WebGPU adapter');
          device = await adapter.requestDevice();
          if (!alive) { device.destroy(); return; }
          device.addEventListener?.('uncapturederror', (ev: Event) => { const m = String((ev as GPUUncapturedErrorEvent).error?.message ?? ev); setErr((p) => p || m); });
          void device.lost.then(() => {
            gpuOk = false; losses++;
            const again = async () => {
              if (!alive || losses > 5) return;
              if (!active) { setTimeout(again, 300); return; }
              try { await gpuUp(); } catch (e) { setErr('gpu rebuild: ' + String((e as Error)?.message ?? e)); }
            };
            setTimeout(again, 100);
          });
          ctx!.configure({ device, format, alphaMode: 'opaque' });
          r = new Renderer(tgpu.initFromDevice({ device }), format, Math.round(W * pr), Math.round((H + ROW) * pr), Math.round(W * pr), Math.round(ROW * pr));
          r.warm(c.width, c.height, verts);
          r.setList(ui.list(mails, -1, W, H, pr));
          for (const [slot, m] of cards) r.setCard(ui.strip(m, W, pr), slot);
          r.setRest(verts, toss.rested(verts));
          gpuOk = true;
        };
        await gpuUp();
        // Skia paints a row alone when it is picked up, and the list again only once a row is gone for good (the shader
        // leaves the picked row out of the list meanwhile): nothing large is painted while anything moves
        let stale = false;
        toss.onPick = (k, slot) => { cards.set(slot, mails[k]); if (gpuOk) r.setCard(ui.strip(mails[k], W, pr), slot); };
        toss.onRest = () => { if (gpuOk) r.setRest(verts, toss.rested(verts)); };
        toss.onChange = (gone) => { if (gone < 0 && stale && gpuOk) { r.setList(ui.list(mails, -1, W, H, pr)); stale = false; } };
        toss.onGone = (k) => { mails.push(...mails.splice(k, 1)); stale = true; };       // it comes round again at the bottom: the inbox never runs out
        toss.onFeel = (what) => { void Haptics.impactAsync(what === 'pick' ? Haptics.ImpactFeedbackStyle.Light : Haptics.ImpactFeedbackStyle.Medium); };
        live.current = toss;

        const finger = { shown: 0 };
        let time = 0;
        const render = () => {
          if (!gpuOk) return;
          const nv = toss.mesh(verts), sh = toss.shade;
          const P = r.P;
          P[0] = W; P[1] = H; P[2] = pr; P[3] = time;
          P[4] = toss.row >= 0 ? TOP + toss.row * ROW : 1e6; P[5] = ROW; P[6] = toss.shift; P[7] = H + ROW;
          P[8] = toss.fx; P[9] = toss.fy; P[10] = finger.shown; P[11] = 0;
          P[12] = toss.binX; P[13] = toss.binY + (1 - toss.bin) * 8; P[14] = toss.binK; P[15] = toss.bin;     // it comes up a little as it shows
          for (let i = 0; i < 7; i++) P[16 + i] = sh[i];                  // shade, shade2 (its last is unused: 0)
          P[23] = 0; P[24] = W / 2; P[25] = H / 2; P[26] = 1; P[27] = 0;  // the camera: the whole screen, as it is
          r.draw(ctx!.getCurrentTexture(), verts, nv, toss.inside);
          (ctx as { present?: () => void }).present?.();
        };
        render();
        let last = performance.now(), frames = 0;
        const loop = () => {
          if (!alive) return;
          const now = performance.now();
          if (!active) { last = now; raf = requestAnimationFrame(loop); return; }
          const dt = Math.min(1 / 30, Math.max(0, (now - last) / 1000)); last = now;
          try { time += dt; toss.step(dt); render(); } catch (e) { if (frames % 600 === 0) setErr('frame: ' + String((e as Error)?.stack ?? e).slice(0, 300)); }
          frames++;
          raf = requestAnimationFrame(loop);
        };
        raf = requestAnimationFrame(loop);
      } catch (e) { setErr(String((e as Error)?.stack ?? e).slice(0, 400)); }
    })();
    return () => { alive = false; cancelAnimationFrame(raf); live.current = null; appSub.remove(); device?.destroy(); };
  }, [W, H]);

  const pan = usePanGesture({
    runOnJS: true, minDistance: 0, maxPointers: 1,
    onBegin: (e) => live.current?.press(e.x, e.y),
    onUpdate: (e) => live.current?.move(e.x, e.y),
    onFinalize: () => live.current?.release(),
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
  root: { flex: 1, backgroundColor: DESK },
  err: { position: 'absolute', left: 12, right: 12, bottom: 40, fontSize: 12, color: '#b3261e' },
});
