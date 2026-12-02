// Lights On: a dark living room at night. A tall fir waits unlit by the window; its lights twinkle now and then, as if
// they want to be switched on. Pull the cord that hangs from the ceiling: click, the string catches, and the tree comes
// on from the bottom up, then the garland, then the star. Pull again to switch it off.
// TypeGPU draws the room and everything in it (src/gpu.ts), Skia the cord (src/Cord.tsx), Gesture Handler takes the pull.
import { useEffect, useRef, useState } from 'react';
import { Platform, Settings, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Canvas, type CanvasRef, type RNCanvasContext } from 'react-native-webgpu';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import { useSharedValue } from 'react-native-reanimated';
import { StatusBar } from 'expo-status-bar';
import * as Haptics from 'expo-haptics';
import { d, tgpu } from 'typegpu';
import { watchActive } from '../../shared/active';
import { pixelScale } from '../../shared/screen';
import { buildScene, CORD, DH, DW, F, NC, proj } from './scene';
import { LOOK, Renderer, type FrameIn } from './gpu';
import { Show, tint } from './show';
import { Cord, type CordGeo } from './Cord';

const PULL_MAX = 52, CLICK_AT = 36;
// -demo pull (launch argument): the cord is pulled by itself 7 s after launch, for recording on a phone without touching it
const DEMO = Platform.OS === 'ios' ? String(Settings.get('demo') ?? '') : '';
const DEMO_AT = 7;
// the scene is drawn at this fraction of the screen's pixels (-scale to try others), then scaled up in the finish
const HUD = Platform.OS === 'ios' && !!Settings.get('hud');   // -hud 1: frame times on screen
const SKIP = new Set(Platform.OS === 'ios' ? String(Settings.get('skip') ?? '').split(',') : []);   // -skip halo,refl,skia,...
const scale = Platform.OS === 'ios' ? Number(Settings.get('scale')) : NaN;
const RS = scale >= 0.25 && scale <= 1 ? scale : 0.62;

export default function LightsOn() {
  const { width: W, height: H } = useWindowDimensions();
  const s = H / DH, ox = (W - DW * s) / 2;
  const canvas = useRef<CanvasRef>(null);
  const [err, setErr] = useState('');
  const [hud, setHud] = useState('');
  // the cord on screen (pt): the switch on the ceiling, and the pull at rest
  const top = proj(CORD.x, CORD.top, CORD.z), rose = proj(CORD.x, 124, CORD.z), bead = proj(CORD.x, CORD.bead, CORD.z);
  const rsc = (F / rose[2]) * s, bsc = (F / bead[2]) * s;
  const geo: CordGeo = { tx: ox + top[0] * s, ty: top[1] * s, rx: ox + rose[0] * s, ry: rose[1] * s, rw: 5.2 * rsc, rh: 1.1 * rsc, body: 2.8 * rsc, brx: 1.3 * bsc, bry: 1.75 * bsc };
  const restX = ox + bead[0] * s, restY = bead[1] * s;
  const bx = useSharedValue(restX), by = useSharedValue(restY), lit = useSharedValue(0);
  const live = useRef<{ press(x: number, y: number): void; move(x: number, y: number): void; release(): void } | null>(null);

  useEffect(() => {
    let alive = true, raf = 0;
    let device: GPUDevice | undefined, context: RNCanvasContext | undefined, renderer: Renderer | undefined;
    let wake: (() => void) | undefined;
    const app = watchActive((active) => {
      cancelAnimationFrame(raf);
      if (active) wake?.();
      else live.current?.release();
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
        const lim = adapter.limits;
        device = await adapter.requestDevice({
          requiredLimits: {
            maxStorageBuffersPerShaderStage: Math.min(lim.maxStorageBuffersPerShaderStage, 10),
            maxStorageBufferBindingSize: lim.maxStorageBufferBindingSize, maxBufferSize: lim.maxBufferSize,
          },
        });
        if (!alive) { device.destroy(); return; }
        const seen: string[] = [];   // the first few distinct GPU errors, in order (later ones are usually knock-on)
        device.addEventListener?.('uncapturederror', (ev: Event) => {
          const m = String((ev as GPUUncapturedErrorEvent).error?.message ?? ev).slice(0, 500);
          if (alive && seen.length < 4 && !seen.includes(m)) { seen.push(m); setErr(seen.join('\n---\n')); }
        });
        const format = navigator.gpu.getPreferredCanvasFormat();
        ctx.configure({ device, format, alphaMode: 'premultiplied' });   // 'opaque' raises on iOS 27 (layer flag off the main thread)
        context = ctx;
        const S = buildScene();
        const R = renderer = new Renderer(tgpu.initFromDevice({ device }), format, S, RS);
        R.skip = SKIP;
        await R.ready;
        if (!alive) return;
        const show = new Show(S);
        const srcL = new Float32Array(S.NS * 4), cl = new Float32Array(NC * 4);
        const faceL = new Float32Array(S.faces.length * 9 * 4), bowL = new Float32Array(S.bows.length * 12);
        const tc = [0, 0, 0], Ee = new Float32Array(12);
        const star = [0, 0, 0], bo = [0, 0, 0];
        const starCluster = (NC - 1) * 4;
        S.bows.forEach((bw, k) => bowL.set([bw.c[0], bw.c[1], bw.scale, bw.ang, ...bw.ribbon], k * 12));
        const C = { grab: false, x0: 0, y0: 0, pull: 0, lat: 0, vlat: 0, clicked: false, starBuzz: false, demoDone: false };
        const clickCheck = () => {
          if (!C.clicked && C.pull >= CLICK_AT) {                              // click
            C.clicked = true; show.click();
            void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
          }
        };
        live.current = {
          press(x, y) {
            const nearPull = Math.hypot(x - bx.value, y - by.value) < 34;
            const nearCord = Math.abs(x - geo.tx) < 18 && y > geo.ty && y < by.value;
            if (nearPull || nearCord) { C.grab = true; C.x0 = x; C.y0 = y; C.clicked = false; C.vlat = 0; }
          },
          move(x, y) {
            if (!C.grab) return;
            const raw = Math.max(0, y - C.y0);
            C.pull = PULL_MAX * Math.tanh(raw / PULL_MAX);                    // it pulls out against a spring
            C.lat = Math.max(-14, Math.min(14, (x - C.x0) * 0.35));
            clickCheck();
          },
          release() { C.grab = false; },
        };
        const { GR, BOUNCE, STAR_E, AMB_R, MOON_R } = LOOK;
        let last = performance.now(), t = 0;
        const H_ = { n: 0, dt: 0, js: 0, worst: 0, at: last };
        const frame = () => {
          const now = performance.now(), rawDt = now - last, dt = Math.min(1 / 20, rawDt / 1000);
          last = now;
          t += rawDt / 1000;
          show.step(dt);
          // each bulb's light (rgb) and level; the light groups; the light the room throws back
          let s0 = 0, s1 = 0, s2 = 0, levSum = 0;
          cl.fill(0);
          for (let i = 0; i < S.NS; i++) {
            const g = i >= S.NBUL, lv = g ? show.glev[i - S.NBUL] : show.lev[i];
            tint(lv, tc); const k = Math.pow(lv, 1.3) * (g ? 1 : S.bw[i]);
            srcL[i * 4] = tc[0] * k; srcL[i * 4 + 1] = tc[1] * k; srcL[i * 4 + 2] = tc[2] * k; srcL[i * 4 + 3] = lv;
            const c = S.clusterOf[i] * 4;
            cl[c] += srcL[i * 4]; cl[c + 1] += srcL[i * 4 + 1]; cl[c + 2] += srcL[i * 4 + 2];
            s0 += tc[0] * k; s1 += tc[1] * k; s2 += tc[2] * k; if (!g) levSum += lv;
          }
          tint(show.SL, tc);
          for (let c = 0; c < 3; c++) {
            star[c] = tc[c] * show.SL;
            cl[starCluster + c] = star[c] * STAR_E;
          }
          bo[0] = s0 * BOUNCE; bo[1] = s1 * BOUNCE; bo[2] = s2 * BOUNCE;
          // the parcels: the light at nine points of each face; the bows
          S.faces.forEach((fc, f) => {
            for (let k = 0; k < 9; k++) {
              let r = 0, g = 0, b = 0;
              for (let c = 0; c < NC; c++) { const w = fc.G9[k * NC + c]; r += w * cl[c * 4]; g += w * cl[c * 4 + 1]; b += w * cl[c * 4 + 2]; }
              const o = (f * 9 + k) * 4, m = fc.M9[k];
              faceL[o] = r * GR + m * MOON_R[0] + AMB_R[0] + bo[0] * 1.4;
              faceL[o + 1] = g * GR + m * MOON_R[1] + AMB_R[1] + bo[1] * 1.4;
              faceL[o + 2] = b * GR + m * MOON_R[2] + AMB_R[2] + bo[2] * 1.4;
            }
          });
          S.bows.forEach((bw, k) => {
            let r = 0, g = 0, b = 0;
            for (let c = 0; c < NC; c++) { r += bw.G[c] * cl[c * 4]; g += bw.G[c] * cl[c * 4 + 1]; b += bw.G[c] * cl[c * 4 + 2]; }
            const o = k * 12 + 8;
            bowL[o] = r * GR + bo[0] * 1.4 + AMB_R[0];
            bowL[o + 1] = g * GR + bo[1] * 1.4 + AMB_R[1];
            bowL[o + 2] = b * GR + bo[2] * 1.4 + AMB_R[2];
          });
          // what a mirror sees round the room: the wall by the tree, the floor in front, the ceiling, the room behind us
          for (let e = 0; e < 4; e++) {
            let r = 0, g = 0, b = 0;
            for (let c = 0; c < NC; c++) { const w = S.gEnv[e][c]; r += w * cl[c * 4]; g += w * cl[c * 4 + 1]; b += w * cl[c * 4 + 2]; }
            Ee[e * 3] = r * GR + AMB_R[0] + bo[0]; Ee[e * 3 + 1] = g * GR + AMB_R[1] + bo[1]; Ee[e * 3 + 2] = b * GR + AMB_R[2] + bo[2];
          }
          if (DEMO === 'pull' && !C.demoDone && t >= DEMO_AT) {                // the scripted pull: down 46 pt in 0.45 s, a beat, let go
            const u = t - DEMO_AT, e = Math.min(1, u / 0.45), k = e * e * (3 - 2 * e);
            if (u < 0.55) { C.grab = true; C.pull = 46 * k; C.lat = 4 * k; clickCheck(); }
            else { C.grab = false; C.clicked = false; C.demoDone = true; }
          }
          // the cord: held, or springing back and swinging (a pendulum about 0.6 m long), with a slight draught
          if (!C.grab) {
            C.pull += (0 - C.pull) * (1 - Math.exp(-dt / 0.075));
            const w = (2 * Math.PI) / 1.55, acc = -w * w * C.lat - 2 * 0.12 * w * C.vlat;
            C.vlat += acc * dt; C.lat += C.vlat * dt;
          }
          const sway = 1.4 * Math.sin((2 * Math.PI * t) / 3.4);
          bx.value = restX + (C.lat + sway) * s; by.value = restY + C.pull * s;
          lit.value = Math.min(1, Math.max(show.L, (levSum / S.NBUL) * 1.6));
          if (show.SL > 0.5 && !C.starBuzz) { C.starBuzz = true; void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); }
          if (show.SL < 0.2) C.starBuzz = false;
          const fr: FrameIn = {
            view: d.vec4f(W, H, pr * RS, t), fit: d.vec4f(s, ox, 0, 0),
            star: d.vec4f(star[0], star[1], star[2], show.SL), bounce: d.vec4f(bo[0], bo[1], bo[2], show.L),
            wall: d.vec4f(0.25 * Ee[0], 0.215 * Ee[1], 0.18 * Ee[2], 0), floor: d.vec4f(0.15 * Ee[3], 0.088 * Ee[4], 0.05 * Ee[5], 0),
            ceil: d.vec4f(0.22 * Ee[6], 0.21 * Ee[7], 0.195 * Ee[8], 0), front: d.vec4f(0.18 * Ee[9], 0.18 * Ee[10], 0.18 * Ee[11], 0),
            misc: d.vec4f(1, (t * 61.7) % 997, S.NS, 0),
          };
          R.draw(ctx!.getCurrentTexture(), fr, srcL, cl, faceL, bowL);
          (ctx as { present?: () => void }).present?.();
          if (HUD) {
            H_.n++; H_.dt += rawDt; H_.worst = Math.max(H_.worst, rawDt); H_.js += performance.now() - now;
            if (now - H_.at > 500) {
              setHud(`${(1000 / (H_.dt / H_.n)).toFixed(0)} fps · worst ${H_.worst.toFixed(0)} ms · js ${(H_.js / H_.n).toFixed(1)} ms · L ${show.L.toFixed(2)}`);
              H_.n = 0; H_.dt = 0; H_.js = 0; H_.worst = 0; H_.at = now;
            }
          }
        };
        const loop = () => {
          if (!alive || !app.active) return;
          try {
            frame();
            raf = requestAnimationFrame(loop);
          } catch (e) {
            wake = undefined;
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
      live.current = null;
      context?.unconfigure();
      renderer?.destroy();
      device?.destroy();
    };
  }, [W, H]);

  const pan = usePanGesture({
    runOnJS: true, minDistance: 0, maxPointers: 1,
    onBegin: (e) => live.current?.press(e.x, e.y),
    onUpdate: (e) => live.current?.move(e.x, e.y),
    onFinalize: () => live.current?.release(),
  });
  return (
    <GestureDetector gesture={pan}>
      <View style={styles.root}>
        <StatusBar hidden />
        <Canvas ref={canvas} style={StyleSheet.absoluteFill} />
        {SKIP.has('skia') ? null : <Cord g={geo} bx={bx} by={by} lit={lit} bottom={restY + 52 * s + 40} />}
        {err ? <Text style={styles.err}>{err}</Text> : null}
        {hud ? <Text style={styles.hud}>{hud}</Text> : null}
      </View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#03060C' },
  hud: { position: 'absolute', left: 12, top: 52, color: '#9fffa0', fontSize: 12, backgroundColor: '#000000b0' },
  err: { position: 'absolute', left: 12, right: 12, top: 60, color: '#ffffff', fontSize: 10, backgroundColor: '#000000c0' },
});
