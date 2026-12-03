// Lights On (NitroUI): a dark living room at night. A tall fir waits unlit by the window; its lights twinkle now and then,
// as if they want to be switched on. Pull the cord that hangs from the ceiling: click, the string catches, and the tree
// comes on from the bottom up, then the garland, then the star. Pull again to switch it off.
// TypeGPU draws the room and everything in it (gpu.ts); Skia draws the cord (Cord.ts) into a small transparent WebGPU
// canvas over it; the main canvas's touches take the pull.
import { useEffect, useRef, useState } from 'react'
import { Text, View } from 'nitro-ui-renderer'
import { Canvas, Haptics, importDevice, type CanvasRef } from 'app-webgpu'
import { Skia } from 'app-skia'
import { d, tgpu } from 'typegpu'
import { frameLog } from '../../shared/frames'
import { watchActive } from '../../shared/active'
import { pixelScale } from '../../shared/screen'
import { buildScene, CORD, DH, DW, F, NC, proj } from './scene'
import { LOOK, Renderer, type FrameIn } from './gpu'
import { Show, tint } from './show'
import { CordPainter, STRIP_LEFT, STRIP_W, type CordGeo } from './Cord'
import type { ExampleProps } from '../index'

const haptics = new Haptics()

/** Skia's own GPU device, when it has one to share */
function skiaDevice(): GPUDevice | null {
  try { return importDevice(Skia.getNativeDevice()) } catch { return null }
}

const PULL_MAX = 52, CLICK_AT = 36;
// the scene is drawn at this fraction of the screen's pixels, then scaled up in the finish
const RS = 0.62

export default function LightsOn({ width: W, height: H }: ExampleProps) {
  const s = H / DH, ox = (W - DW * s) / 2;
  const canvas = useRef<CanvasRef>(null), cordCanvas = useRef<CanvasRef>(null);
  const [err, setErr] = useState('');
  // the cord on screen (pt): the switch on the ceiling, and the pull at rest
  const top = proj(CORD.x, CORD.top, CORD.z), rose = proj(CORD.x, 124, CORD.z), bead = proj(CORD.x, CORD.bead, CORD.z);
  const rsc = (F / rose[2]) * s, bsc = (F / bead[2]) * s;
  const geo: CordGeo = { tx: ox + top[0] * s, ty: top[1] * s, rx: ox + rose[0] * s, ry: rose[1] * s, rw: 5.2 * rsc, rh: 1.1 * rsc, body: 2.8 * rsc, brx: 1.3 * bsc, bry: 1.75 * bsc };
  const restX = ox + bead[0] * s, restY = bead[1] * s;
  const x0 = geo.tx - STRIP_LEFT, stripH = restY + 52 * s + 40;   // the cord's strip (screen pt)
  const live = useRef<{ press(x: number, y: number): void; move(x: number, y: number): void; release(): void } | null>(null);

  useEffect(() => {
    let alive = true, raf = 0;
    let device: GPUDevice | undefined, context: RNCanvasContext | undefined, renderer: Renderer | undefined, cordPainter: CordPainter | undefined;
    let wake: (() => void) | undefined;
    const app = watchActive((active) => {
      cancelAnimationFrame(raf);
      if (active) wake?.();
      else live.current?.release();
    });
    (async () => {
      try {
        const ctx = canvas.current?.getContext('webgpu');
        if (!ctx || !alive) return;
        const pr = pixelScale(canvas.current!.pixelRatio(), W, H);
        const cnv = ctx.canvas;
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
        await R.ready;
        if (!alive) return;
        // the cord: a transparent canvas over the strip round it, drawn by Skia on its own device when it shares it
        const cctx = cordCanvas.current?.getContext('webgpu');
        if (!cctx) throw new Error('no cord canvas');
        const cpr = cordCanvas.current!.pixelRatio();
        cctx.canvas.width = Math.round(STRIP_W * cpr); cctx.canvas.height = Math.round(stripH * cpr);
        const sd = skiaDevice(), cdev = sd ?? device;
        cctx.configure({ device: cdev, format, alphaMode: 'premultiplied', usage: GPUTextureUsage.RENDER_ATTACHMENT | (sd ? 0 : GPUTextureUsage.COPY_DST) });
        cordPainter = new CordPainter(cctx, cdev, !!sd, geo, x0, stripH, cpr, format);
        const pos = { x: restX, y: restY };                                   // where the acorn is (screen pt)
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
            haptics.impact(1);
          }
        };
        live.current = {
          press(x, y) {
            const nearPull = Math.hypot(x - pos.x, y - pos.y) < 34;
            const nearCord = Math.abs(x - geo.tx) < 18 && y > geo.ty && y < pos.y;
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
        const meter = frameLog('lights-on');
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
          // the cord: held, or springing back and swinging (a pendulum about 0.6 m long), with a slight draught
          if (!C.grab) {
            C.pull += (0 - C.pull) * (1 - Math.exp(-dt / 0.075));
            const w = (2 * Math.PI) / 1.55, acc = -w * w * C.lat - 2 * 0.12 * w * C.vlat;
            C.vlat += acc * dt; C.lat += C.vlat * dt;
          }
          const sway = 1.4 * Math.sin((2 * Math.PI * t) / 3.4);
          pos.x = restX + (C.lat + sway) * s; pos.y = restY + C.pull * s;
          const lit = Math.min(1, Math.max(show.L, (levSum / S.NBUL) * 1.6));
          if (show.SL > 0.5 && !C.starBuzz) { C.starBuzz = true; haptics.impact(0); }
          if (show.SL < 0.2) C.starBuzz = false;
          const fr: FrameIn = {
            view: d.vec4f(W, H, pr * RS, t), fit: d.vec4f(s, ox, 0, 0),
            star: d.vec4f(star[0], star[1], star[2], show.SL), bounce: d.vec4f(bo[0], bo[1], bo[2], show.L),
            wall: d.vec4f(0.25 * Ee[0], 0.215 * Ee[1], 0.18 * Ee[2], 0), floor: d.vec4f(0.15 * Ee[3], 0.088 * Ee[4], 0.05 * Ee[5], 0),
            ceil: d.vec4f(0.22 * Ee[6], 0.21 * Ee[7], 0.195 * Ee[8], 0), front: d.vec4f(0.18 * Ee[9], 0.18 * Ee[10], 0.18 * Ee[11], 0),
            misc: d.vec4f(1, (t * 61.7) % 997, S.NS, 0),
          };
          R.draw(ctx.getCurrentTexture(), fr, srcL, cl, faceL, bowL);
          ctx.present();
          cordPainter?.draw(pos.x, pos.y, lit);
        };
        const loop = () => {
          if (!alive || !app.active) return;
          try {
            frame();
            meter.frame(last, performance.now());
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
      cordPainter?.dispose();
      renderer?.destroy();
      device?.destroy();
    };
  }, [W, H]);

  // Gesture Handler's begin / update / finalize, from the canvas's raw touches
  const onTouch = (phase: number, x: number, y: number) => {
    if (phase === 0) live.current?.press(x, y)
    else if (phase === 1) live.current?.move(x, y)
    else live.current?.release()
  }
  return (
    <View layout={{ flex: 1 }} style={{ background: '#03060C' }}>
      <Canvas ref={canvas} layout={{ position: 'absolute', left: 0, top: 0, width: W, height: H }} onTouch={onTouch} />
      <Canvas ref={cordCanvas} backing="overlay" isUserInteractionEnabled={false} layout={{ position: 'absolute', left: x0, top: 0, width: STRIP_W, height: stripH }} />
      {err ? (
        <View layout={{ position: 'absolute', left: 12, right: 12, top: 60 }} style={{ background: 'rgba(0,0,0,0.75)' }}>
          <Text fontSize={10} color="#FFFFFF">{err}</Text>
        </View>
      ) : null}
    </View>
  )
}
