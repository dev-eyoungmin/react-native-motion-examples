// Flake Tree: a Christmas tree built of blocks that, seen from straight above, is a snowflake. It starts seen from
// above, in the dark: snow falls and draws the snowflake, from its middle outwards. When the snowflake is whole the
// tree's lights come on and it is turned to be seen from the side: the snowflake was a tree with snow on it. Tap it
// (or shake the phone) and the snow comes off; then it is seen from above again and the snowflake is drawn again.
// It is built of toy bricks: drag to turn it, pinch to look closer; lay the phone flat to look down on it. Skia paints
// the bricks' faces (tex.ts), the world is the tree and its snow (world.ts), TypeGPU draws the bricks (gpu.ts).
import { useEffect, useRef, useState } from 'react';
import { AppState, PixelRatio, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Canvas, type CanvasRef } from 'react-native-webgpu';
import { GestureDetector, usePanGesture, usePinchGesture, useSimultaneousGestures } from 'react-native-gesture-handler';
import { StatusBar } from 'expo-status-bar';
import { Accelerometer } from 'expo-sensors';
import { d, tgpu } from 'typegpu';
import { paintAtlas } from './tex';
import { MAXC, MAXG, MAXS, SSTRIDE, STRIDE, World } from './world';
import { Renderer } from './gpu';

const SIDE = 13;                                       // degrees above the horizon the tree is looked at from, from the side

const smooth = (a: number, b: number, v: number) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };

/** the camera looking at the tree from `pitch` degrees above the horizon (90: straight above), turned `yaw` degrees
 *  round it, `zoom` times closer than the whole tree fits: world -> clip (16 numbers, column by column), its right, up
 *  and where it is, and how far towards the view from above */
function camera(pitch: number, yaw: number, aspect: number, zoom: number) {
  const th = (pitch * Math.PI) / 180, ph = (yaw * Math.PI) / 180, top = smooth(38, 88, pitch);
  // from the side a wide angle, close; from above a narrow one from far off, so the plan has no perspective
  const fov = ((34 + (3 - 34) * top) * Math.PI) / 180, tall = (34.5 + (35.5 - 34.5) * top) / aspect, dist = tall / (2 * Math.tan(fov / 2)) / zoom;
  const f = [-Math.cos(th) * Math.sin(ph), -Math.sin(th), -Math.cos(th) * Math.cos(ph)], r = [Math.cos(ph), 0, -Math.sin(ph)];
  const u = [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]];
  const tgt = [0, 18.5, 0], e = [tgt[0] - f[0] * dist, tgt[1] - f[1] * dist, tgt[2] - f[2] * dist];
  const dot = (a: number[], b: number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const V = [r[0], r[1], r[2], -dot(r, e), u[0], u[1], u[2], -dot(u, e), -f[0], -f[1], -f[2], dot(f, e), 0, 0, 0, 1];   // rows
  const near = Math.max(1, dist - 80), far = dist + 80, g = 1 / Math.tan(fov / 2);
  const Pm = [g / aspect, 0, 0, 0, 0, g, 0, 0, 0, 0, far / (near - far), (near * far) / (near - far), 0, 0, -1, 0];
  const m: number[] = [];
  for (let c = 0; c < 4; c++) for (let rw = 0; rw < 4; rw++) { let s = 0; for (let k = 0; k < 4; k++) s += Pm[rw * 4 + k] * V[k * 4 + c]; m.push(s); }
  return { m, r, u, e, top };
}

type Live = { press: (x: number, y: number) => void; move: (x: number, y: number) => void; lift: () => void; pinch: (scale: number | null) => void };

export default function FlakeTree() {
  const { width: W, height: H } = useWindowDimensions();
  const canvas = useRef<CanvasRef>(null);
  const live = useRef<Live | null>(null);
  const [err, setErr] = useState('');

  useEffect(() => {
    let alive = true, raf = 0, device: GPUDevice | null = null;
    let accel: { remove: () => void } | null = null;
    // iOS does not let a backgrounded app use the GPU: draw only while active
    let active = AppState.currentState === 'active';
    const appSub = AppState.addEventListener('change', (st) => { active = st === 'active'; });
    (async () => {
      try {
        let ctx = canvas.current?.getContext('webgpu');
        for (let i = 0; i < 30 && !ctx && alive; i++) { await new Promise((r) => setTimeout(r, 50)); ctx = canvas.current?.getContext('webgpu'); }
        if (!ctx || !alive) return;
        const c = ctx.canvas as unknown as { width: number; height: number; clientWidth: number; clientHeight: number };
        const pxPerPt = PixelRatio.get();
        c.width = Math.round(c.clientWidth * pxPerPt); c.height = Math.round(c.clientHeight * pxPerPt);
        const cw = c.width || Math.round(W * pxPerPt), ch = c.height || Math.round(H * pxPerPt);
        const atlas = paintAtlas();
        const world = new World();
        const cubes = new Float32Array(MAXC * STRIDE), glows = new Float32Array(MAXG * 8), studs = new Float32Array(MAXS * SSTRIDE);

        const adapter = await navigator.gpu.requestAdapter();
        if (!adapter) throw new Error('no WebGPU adapter');
        device = await adapter.requestDevice();
        if (!alive) { device.destroy(); return; }
        device.addEventListener?.('uncapturederror', (ev: Event) => setErr(String((ev as GPUUncapturedErrorEvent).error?.message ?? ev)));
        const format = navigator.gpu.getPreferredCanvasFormat();
        ctx.configure({ device, format, alphaMode: 'opaque' });
        const r = new Renderer(tgpu.initFromDevice({ device }), format, cw, ch, atlas);
        const ctxR = ctx;

        // what is going on: the snowflake being drawn, seen from above with the lights off; or the tree, lit
        let phase: 'draw' | 'tree' = 'draw';
        let since = 0, whole = 0, back = -1;         // s in this phase; s the snowflake has been whole; s until it is seen from above again
        // where the tree is looked at from: as it is, and where it is going
        const view = { pitch: 90, yaw: 0, pitchT: 90, yawT: 0 };
        world.lit = 0; world.grow(0.7);
        /** the view carried somewhere over a time, eased at both ends; a hand on the screen takes over */
        let glide: { t: number; dur: number; p0: number; p1: number; y0: number; y1: number } | null = null;
        const glideTo = (pitch: number, yaw: number, dur: number) => { glide = { t: 0, dur, p0: view.pitchT, p1: pitch, y0: view.yawT, y1: yaw }; };
        const toTree = () => { phase = 'tree'; since = 0; whole = 0; world.drawing = false; };
        /** the snow comes off. Seen as a tree: once it has fallen, back above it, and the snowflake is drawn again */
        const tap = () => {
          world.shake();
          if (phase === 'tree') { back = 1.3; world.grow(1.3 + 1.6 + 0.5); } else world.grow(0.5);
        };
        let drag: { x: number; y: number; p0: number; y0: number; moved: boolean } | null = null, idle = 9;
        // pinch: how much closer (1: the whole tree), where it is going, and where it was when the pinch began. A tap is
        // held back a moment: a second finger landing makes it a pinch instead
        let zoom = 1, zoomT = 1, zoom0 = 1, pinchAt = -9, tapAt = -1;
        live.current = {
          press: (x, y) => { drag = { x, y, p0: view.pitchT, y0: view.yawT, moved: false }; },
          move: (x, y) => {
            if (!drag) return;
            if (!drag.moved && Math.hypot(x - drag.x, y - drag.y) > 6) { drag.moved = true; glide = null; back = -1; }
            if (drag.moved) { view.pitchT = Math.max(4, Math.min(90, drag.p0 + (y - drag.y) * 0.3)); view.yawT = drag.y0 - (x - drag.x) * 0.4; }
          },
          pinch: (scale) => {
            pinchAt = world.t; tapAt = -1;
            if (scale === null) { zoom0 = zoomT; return; }
            if (drag) { drag.moved = true; glide = null; }
            zoomT = Math.max(1, Math.min(4, zoom0 * scale));
          },
          lift: () => {
            if (!drag) return;
            if (!drag.moved && world.t - pinchAt > 0.3) tapAt = world.t;
            else if (view.pitchT > 70) { view.pitchT = 90; view.yawT = Math.round(view.yawT / 90) * 90; }   // near enough above: all the way, and square
            drag = null; idle = 0;
          },
        };
        // once it is a tree: the phone laid flat looks down on it; picked up again, from the side. A jolt shakes the snow off
        let az = 0, flat = false, lp: [number, number, number] | null = null, lastShake = 0;
        Accelerometer.setUpdateInterval(33);
        accel = Accelerometer.addListener(({ x, y, z }) => {
          az = z;
          if (!lp) lp = [x, y, z];
          const j = Math.hypot(x - lp[0], y - lp[1], z - lp[2]);
          for (let i = 0; i < 3; i++) lp[i] += ([x, y, z][i] - lp[i]) * 0.2;
          if (j > 1.2 && world.t - lastShake > 0.8 && back < 0) { lastShake = world.t; tap(); }
        });
        const tick = (dt: number) => {
          since += dt;
          if (tapAt >= 0 && world.t - tapAt > 0.12) { tapAt = -1; if (world.t - pinchAt > 0.3) tap(); }
          zoom += (zoomT - zoom) * (1 - Math.exp(-dt / 0.12));
          if (glide) {
            glide.t += dt;
            const v = Math.min(1, glide.t / glide.dur), e = v * v * (3 - 2 * v);
            view.pitchT = glide.p0 + (glide.p1 - glide.p0) * e; view.yawT = glide.y0 + (glide.y1 - glide.y0) * e;
            if (v >= 1) glide = null;
          }
          if (phase === 'draw') {
            if (drag?.moved) { if (view.pitchT < 70) toTree(); }           // turned by hand before the snowflake is whole
            else if (!glide) {
              // the snowflake whole (or as whole as it is going to be), and looked at for a moment: it is a tree
              whole = world.coverage > 0.995 || since > 16 ? whole + dt : 0;
              if (whole > 1.5) { toTree(); glideTo(SIDE, view.yawT + 25, 1.9); }
            }
          } else {
            if (back > 0 && (back -= dt) <= 0) { phase = 'draw'; since = 0; back = -1; zoomT = 1; glideTo(90, Math.round(view.yawT / 90) * 90, 1.6); }   // back above it, as far off as at first
            if (!drag && !glide && back < 0) {
              if (!flat && -az > 0.92) { flat = true; view.pitchT = 90; view.yawT = Math.round(view.yawT / 90) * 90; }
              else if (flat && -az < 0.75) { flat = false; view.pitchT = SIDE; }
            }
            // left alone, seen from the side, it turns slowly
            idle += dt;
            if (!drag && !glide && back < 0 && idle > 2.5 && view.pitchT < 70) view.yawT += 5 * dt * Math.min(1, idle - 2.5);
          }
          world.lit += ((phase === 'tree' ? 1 : 0) - world.lit) * (1 - Math.exp(-dt / 0.45));
          const k = 1 - Math.exp(-dt / 0.1);
          view.pitch += (view.pitchT - view.pitch) * k; view.yaw += (view.yawT - view.yaw) * k;
          world.step(dt);
        };
        const render = () => {
          const cam = camera(view.pitch, view.yaw, cw / ch, zoom);
          const [n, ng] = world.pack(cubes, glows, cam.top);
          const ns = world.packStuds(studs);
          const m = cam.m;
          r.draw(ctxR.getCurrentTexture().createView(), {
            vp: d.mat4x4f(m[0], m[1], m[2], m[3], m[4], m[5], m[6], m[7], m[8], m[9], m[10], m[11], m[12], m[13], m[14], m[15]),
            camR: d.vec4f(cam.r[0], cam.r[1], cam.r[2], 0), camU: d.vec4f(cam.u[0], cam.u[1], cam.u[2], 0),
            light: d.vec4f(0, 16, 0, 0.5 * world.lit), misc: d.vec4f(world.t, cam.top, world.lit, 0),
            eye: d.vec4f(cam.e[0], cam.e[1], cam.e[2], 0),
          }, cubes, n, glows, ng, studs, ns);
          (ctxR as { present?: () => void }).present?.();
        };
        render();
        let last = performance.now();
        const loop = () => {
          if (!alive) return;
          const now = performance.now();
          if (!active) { last = now; raf = requestAnimationFrame(loop); return; }
          const dt = Math.min(1 / 30, Math.max(0, now - last) / 1000); last = now;
          try { tick(dt); render(); } catch (e) { setErr('frame: ' + String((e as Error)?.message ?? e).slice(0, 300)); alive = false; return; }
          raf = requestAnimationFrame(loop);
        };
        raf = requestAnimationFrame(loop);
      } catch (e) { setErr(String((e as Error)?.message ?? e).slice(0, 400)); }
    })();
    return () => { alive = false; cancelAnimationFrame(raf); live.current = null; accel?.remove(); appSub.remove(); device?.destroy(); };
  }, [W, H]);

  const pan = usePanGesture({
    runOnJS: true, minDistance: 0, maxPointers: 1,
    onBegin: (e) => live.current?.press(e.x, e.y),
    onUpdate: (e) => live.current?.move(e.x, e.y),
    onFinalize: () => live.current?.lift(),
  });
  const pinch = usePinchGesture({
    runOnJS: true,
    onActivate: () => live.current?.pinch(null),
    onUpdate: (e) => live.current?.pinch(e.scale),
    onFinalize: () => live.current?.pinch(null),
  });
  const gesture = useSimultaneousGestures(pan, pinch);

  return (
    <View style={styles.root}>
      <StatusBar hidden />
      <GestureDetector gesture={gesture}>
        <Canvas ref={canvas} style={StyleSheet.absoluteFill} />
      </GestureDetector>
      {!!err && <Text style={styles.err}>{err}</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#03050A' },
  err: { position: 'absolute', left: 12, right: 12, bottom: 40, fontSize: 12, color: '#ffb4a8' },
});
