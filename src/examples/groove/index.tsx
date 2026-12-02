// Groove: a record's tracks are the bands of its groove, so the list of them becomes the record. Tap a track (or push the
// list up) and its rows bend, close into rings and are the record; the arm comes down on the one that was tapped. Next
// moves the arm a band in; a band can be tapped, the record turned by hand; while it stands still the names can be read
// on it. The next playlist's rows are wound on as this one's are wound off. player.ts is what it does, music.ts what it
// plays, faces.ts what Skia writes on the vinyl, gpu.ts how TypeGPU draws it; Reanimated moves what is printed on the sleeve.
import { memo, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { AppState, StyleSheet, Text, View, useWindowDimensions, type StyleProp, type TextStyle } from 'react-native';
import { Canvas, type CanvasRef } from 'react-native-webgpu';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, { FadeInDown, FadeInUp, FadeOutDown, FadeOutUp, LayoutAnimationConfig, interpolate, useAnimatedStyle, useSharedValue, type SharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { Asset } from 'expo-asset';
import * as Haptics from 'expo-haptics';
import { Skia } from 'react-native-skia';
import { tgpu } from 'typegpu';
import { pixelScale } from '../../shared/screen';
import { Faces, LABEL, MIPS, ROW } from './faces';
import { Renderer } from './gpu';
import { LISTS, NT, PARK, armAngle, layout, mmss, type Layout } from './music';
import { Player, RPM, type Feel } from './player';
import { Sound } from './sound';

const N = LISTS.length;
const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x)), mix = (a: number, b: number, t: number) => a + (b - a) * t;
const ss = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const inout = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const wrapPi = (a: number) => { const r = a % (2 * Math.PI); return r > Math.PI ? r - 2 * Math.PI : r < -Math.PI ? r + 2 * Math.PI : r; };
const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
const COLOURS = LISTS.map((l) => ({ bg: rgb(l.bg), glow: rgb(l.glow) }));
/** how far the next sleeve has come over, n of the way to the next record */
const slid = (n: number) => inout(clamp((Math.abs(n) - 0.16) / 0.5));

async function loadFace() {
  const a = Asset.fromModule(require('./assets/fonts/Inter.ttf')); await a.downloadAsync();
  const face = Skia.Typeface.MakeFromData(await Skia.Data.fromURI(a.localUri ?? a.uri));
  if (!face) throw new Error('the typeface did not load');
  return face;
}

/** what the player is doing, into the frame's uniforms (gpu.ts, Params) */
function show(P: Float32Array, S: Player, L: Layout) {
  const dir = S.n < 0 ? -1 : 1, n = Math.abs(S.n), nl = (S.pl + dir + N) % N, e = n > 0 ? slid(n) : 0, p = S.p;
  P[3] = dir; P[15] = dir > 0 ? L.W * (1 - e) : L.W * e;
  P.set(COLOURS[S.pl].bg, 16); P[19] = n > 0 ? ss(0, 0.1, e) * (1 - ss(0.9, 1, e)) : 0;
  P.set(COLOURS[nl].bg, 20);
  if (n === 0) P[15] = 1e5 * dir;                                          // there is no next sleeve
  P.fill(0, 24, 32); P.fill(0, 40, 96);
  const prog = clamp(S.time / S.track.secs), blur = 0.16 * ss(0.04, 0.85, Math.abs(S.omega) / RPM);
  const disc = (k: number, o: { p?: number; spin?: number; mode?: number; w?: number; dx?: number; fan?: number; blur?: number; mirror?: boolean; list: number; me?: boolean }) => {
    const i = 40 + k * 20;
    P[i] = o.p ?? 1; P[i + 1] = o.spin ?? 0; P[i + 2] = o.mode ?? 0; P[i + 3] = o.w ?? 0; P[i + 4] = o.dx ?? 0; P[i + 5] = o.fan ?? 0; P[i + 6] = o.blur ?? 0; P[i + 7] = o.me ? S.lit : 0;
    P[i + 8] = o.me ? S.tr : -9; P[i + 9] = prog; P[i + 10] = o.me ? S.pulse : 0; P[i + 11] = S.sweep; P.set(COLOURS[o.list].glow, i + 12); P[i + 15] = o.list; P[i + 16] = o.mirror ? 1 : 0; P[i + 17] = 1;
  };
  const label = (k: number, x: number, y: number, r: number, rot: number, list: number) => { const i = 80 + k * 8; P[i] = x; P[i + 1] = y; P[i + 2] = r; P[i + 3] = rot; P[i + 4] = list; P[i + 5] = 1; };
  const shadow = (k: number, dx: number, dark: number, base: number) => { const i = 24 + k * 4; P[i] = dx; P[i + 1] = dark; P[i + 2] = base; };
  const r1 = L.r1 - 3 * L.k;
  if (p < 0.999 || n === 0) {
    // the list, the record, or between them; another list comes beside it
    const off = n > 0 ? -L.W * e * dir : 0, inn = L.W * (1 - e) * dir;
    shadow(0, off, ss(0.45, 0.8, p), n === 0 ? ss(0.66, 0.76, p) : 0);
    disc(0, { p, spin: S.angle, blur: blur * ss(0.9, 1, p) + 0.1 * ss(0.62, 0.8, p) * (1 - ss(0.9, 1, p)), dx: off, list: S.pl, me: true });
    const u = ss(0.12, 0.72, p), lx = mix(L.W - 68, L.cx, u), ly = mix(L.y(128), L.cy, u) - Math.sin(u * Math.PI) * 34 * L.s, r = mix(42 * L.s, r1, u);
    label(0, lx + off, ly, r, u * 2 * Math.PI + S.angle * ss(0.86, 1, p), S.pl);
    if (n > 0) { disc(1, { p, dx: inn, list: nl }); shadow(1, inn, ss(0.45, 0.8, p), 0); label(1, lx + inn, ly, r, u * 2 * Math.PI, nl); }
  } else {
    // this record is wound off, the next one wound on; the one before comes the same way from the other side
    const go = inout(clamp((n - 0.3) / 0.34)), away = 1.08 * L.W, ox = -away * go, ix = away * (1 - go), mirror = dir < 0;
    const still = Math.PI + wrapPi(S.angle - Math.PI) * (1 - ss(0, 0.12, n));      // first it comes to rest with its ends at the top
    if (n < 0.13) { shadow(0, 0, 1, 1); disc(0, { spin: still, blur: blur * (1 - ss(0, 0.1, n)), list: S.pl, me: true }); label(0, L.cx, L.cy, r1, still, S.pl); }
    else {
      const w = clamp((n - 0.13) / 0.42);
      shadow(0, ox * dir, 1 - ss(0.13, 0.26, n), 0); disc(0, { mode: 1, w, dx: ox, fan: 1, mirror, list: S.pl });
      label(0, L.cx + ox * dir, L.cy, r1, Math.PI + (-w * 7 + ox / 60) * dir, S.pl);
    }
    if (n > 0.28) {
      const w = clamp((n - 0.46) / 0.52);
      shadow(1, ix * dir, ss(0.86, 1, n), ss(0.97, 1, n)); disc(1, { mode: 2, w, dx: ix, fan: 1, mirror, list: nl });
      label(1, L.cx + ix * dir, L.cy, r1, Math.PI + ((1 - w) * 7 + ix / 60) * dir, nl);
    }
  }
  P[34] = armAngle(mix(PARK, S.arm, ss(0.74, 1, p) * (1 - ss(0, 0.1, n)))); P[35] = Math.max(S.lift, n > 0 ? ss(0, 0.05, n) : 0, 1 - ss(0.9, 1, p));
  P[36] = ss(0.62, 0.98, p);
}

// ------------------------------------------------------------------------------------------------- what the sleeves say
type Ui = { pl: number; tr: number; dir: number; playing: boolean };
/** what the loop tells React, and only when it changes */
class Store {
  ui: Ui = { pl: 0, tr: 0, dir: 1, playing: false };
  secs = 0;
  private subs = new Set<() => void>();
  set(v: Ui, secs: number) { const a = this.ui; if (a.pl === v.pl && a.tr === v.tr && a.dir === v.dir && a.playing === v.playing && this.secs === secs) return; if (a.pl !== v.pl || a.tr !== v.tr || a.dir !== v.dir || a.playing !== v.playing) this.ui = v; this.secs = secs; this.subs.forEach((f) => f()); }
  sub = (f: () => void) => { this.subs.add(f); return () => { this.subs.delete(f); }; };
  /** for sleeve k: one that is not on the player does not change */
  of = (k: number) => () => (this.ui.pl === k ? this.ui : IDLE);
}
const IDLE: Ui = { pl: -1, tr: 0, dir: 1, playing: true };
type Shared = { p: SharedValue<number>; at: SharedValue<number>; prog: SharedValue<number>; press: SharedValue<number> };

function Clock({ k, store, style }: { k: number; store: Store; style: StyleProp<TextStyle> }) {
  const secs = useSyncExternalStore(store.sub, () => (store.ui.pl === k ? store.secs : 0));
  return <Text style={style}>{mmss(secs)}</Text>;
}
/** a title that rolls over when it changes */
function Roll({ text, dir, size, color }: { text: string; dir: number; size: number; color: string }) {
  return (
    <LayoutAnimationConfig skipEntering>
      <View style={{ height: size * 1.3, overflow: 'hidden' }}>
        <Animated.Text key={text} numberOfLines={1} entering={(dir > 0 ? FadeInDown : FadeInUp).duration(360)} exiting={(dir > 0 ? FadeOutUp : FadeOutDown).duration(260)} style={{ position: 'absolute', left: 0, right: 0, fontSize: size, lineHeight: size * 1.3, fontWeight: '800', letterSpacing: -0.6, color }}>{text}</Animated.Text>
      </View>
    </LayoutAnimationConfig>
  );
}
const Triangle = ({ size, color, left }: { size: number; color: string; left?: boolean }) => (
  <View style={{ width: 0, height: 0, borderTopWidth: size * 0.64, borderBottomWidth: size * 0.64, borderTopColor: 'transparent', borderBottomColor: 'transparent', ...(left ? { borderRightWidth: size, borderRightColor: color } : { borderLeftWidth: size, borderLeftColor: color }) }} />
);

const Sleeve = memo(function Sleeve({ k, L, store, sh, head }: { k: number; L: Layout; store: Store; sh: Shared; head: number }) {
  const ui = useSyncExternalStore(store.sub, useMemo(() => store.of(k), [store, k])), l = LISTS[k], on = ui.pl === k, next = LISTS[(k + 1) % N], { W, s } = L, { tr, playing } = ui;
  const page = useAnimatedStyle(() => { const f = ((((k - sh.at.value + N / 2) % N) + N) % N) - N / 2; return { transform: [{ translateX: f * W }], opacity: Math.abs(f) < 1 ? 1 : 0 }; });
  const list = useAnimatedStyle(() => ({ opacity: interpolate(sh.p.value, [0.3, 0.6], [1, 0], 'clamp') }));
  const record = useAnimatedStyle(() => ({ opacity: interpolate(sh.p.value, [0.52, 0.86], [0, 1], 'clamp') }));
  const bar = useAnimatedStyle(() => ({ width: L.barW * (on ? sh.prog.value : 0) }));
  const knob = useAnimatedStyle(() => ({ transform: [{ translateX: L.barW * (on ? sh.prog.value : 0) }, { scale: sh.press.value === 4 ? 1.5 : 1 }] }));
  const press = (id: number) => useAnimatedStyle(() => ({ opacity: sh.press.value === id ? 0.45 : 1 }));
  const b1 = press(1), b2 = press(2), b3 = press(3), b5 = press(5);
  const mins = useMemo(() => Math.round(l.tracks.reduce((a, t) => a + t.secs, 0) / 60), [l]), at = (y: number) => L.y(y), btn = 27 * Math.min(1, s + 0.06);
  const ink = { color: l.ink };
  return (
    <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, page]}>
      <Animated.View style={[StyleSheet.absoluteFill, list]}>
        <Text style={[ink, { position: 'absolute', left: 26, top: at(98), fontSize: 60 * s, lineHeight: 62 * s, fontWeight: '800', letterSpacing: -1.6 }]}>{l.name.join('\n')}</Text>
        <Text style={[ink, { position: 'absolute', left: 28, top: at(229), fontSize: 18 * s, fontWeight: '600' }]}>{l.by}</Text>
        <Text style={[ink, { position: 'absolute', left: 28, top: at(254), fontSize: 16 * s, fontWeight: '500', opacity: 0.75 }]}>{`Side A, ${mins} minutes`}</Text>
      </Animated.View>
      <Animated.View style={[StyleSheet.absoluteFill, record]}>
        <Animated.Text style={[ink, styles.tracks, { top: head + 6 }, b5]}>Tracks  ⌄</Animated.Text>
        <View style={{ position: 'absolute', left: 28, right: 28, top: at(536) }}>
          <Roll text={l.tracks[tr].name} dir={ui.dir} size={34 * s} color={l.ink} />
          <Text style={[ink, { fontSize: 17 * s, fontWeight: '600', opacity: 0.8, marginTop: 1 }]}>{l.by}</Text>
        </View>
        <View style={{ position: 'absolute', left: L.barX, top: L.barY - 1.5, width: L.barW, height: 3, borderRadius: 1.5, backgroundColor: l.ink, opacity: 0.28 }} />
        <Animated.View style={[{ position: 'absolute', left: L.barX, top: L.barY - 1.5, height: 3, borderRadius: 1.5, backgroundColor: l.ink }, bar]} />
        <Animated.View style={[{ position: 'absolute', left: L.barX - 7, top: L.barY - 7, width: 14, height: 14, borderRadius: 7, backgroundColor: l.ink }, knob]} />
        <Clock k={k} store={store} style={[ink, styles.time, { left: L.barX, top: L.barY + 12 * s }]} />
        <Text style={[ink, styles.time, { alignSelf: 'center', top: L.barY + 12 * s, fontWeight: '500' }]}>{`${tr + 1} / ${NT}`}</Text>
        <Text style={[ink, styles.time, { right: L.barX, top: L.barY + 12 * s }]}>{mmss(l.tracks[tr].secs)}</Text>
        <Animated.View style={[styles.centre, { left: L.cx - 34 * s, top: L.playY - 34 * s, width: 68 * s, height: 68 * s, borderRadius: 34 * s, backgroundColor: l.ink }, b2]}>
          {playing ? <View style={{ flexDirection: 'row', gap: 9 }}><View style={[styles.pause, { backgroundColor: l.bg }]} /><View style={[styles.pause, { backgroundColor: l.bg }]} /></View> : <View style={{ marginLeft: 6 }}><Triangle size={25} color={l.bg} /></View>}
        </Animated.View>
        <Animated.View style={[styles.centre, { left: L.cx - L.step - 30, top: L.playY - 30, width: 60, height: 60, flexDirection: 'row' }, b1]}><View style={{ width: 4, height: btn * 1.06, backgroundColor: l.ink }} /><Triangle size={btn * 0.84} color={l.ink} left /></Animated.View>
        <Animated.View style={[styles.centre, { left: L.cx + L.step - 30, top: L.playY - 30, width: 60, height: 60, flexDirection: 'row' }, b3]}><Triangle size={btn * 0.84} color={l.ink} /><View style={{ width: 4, height: btn * 1.06, backgroundColor: l.ink }} /></Animated.View>
      </Animated.View>
      <View style={{ position: 'absolute', left: 26, right: 26, top: L.next - 26 * s, height: 52 * s, borderRadius: 26 * s, backgroundColor: next.bg, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 11 * s }}>
        <View style={[styles.centre2, { width: 34 * s, height: 34 * s, borderRadius: 17 * s, backgroundColor: next.label }]}><View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: next.bg }} /></View>
        <Text style={{ flex: 1, marginLeft: 13, fontSize: 18 * s, fontWeight: '700', color: next.ink }}>{next.name.join(' ')}</Text>
        <Text style={{ fontSize: 26 * s, lineHeight: 30 * s, fontWeight: '600', color: next.ink, marginRight: 8 }}>»</Text>
      </View>
    </Animated.View>
  );
});

export default function Groove() {
  const { width: W, height: H } = useWindowDimensions();
  const ins = useSafeAreaInsets();
  const canvas = useRef<CanvasRef>(null);
  const live = useRef<{ S: Player; wake: () => void } | null>(null);
  const [err, setErr] = useState('');
  const store = useRef(new Store()).current;
  const sh: Shared = { p: useSharedValue(0), at: useSharedValue(0), prog: useSharedValue(0), press: useSharedValue(0) };
  const cover = useSharedValue(1);
  const head = Math.max(ins.top, 12), foot = Math.max(ins.bottom, 14);
  const L = useMemo(() => layout(W, H, head, foot), [W, H, head, foot]);

  useEffect(() => {
    let alive = true, raf = 0, device: GPUDevice | null = null;
    // iOS does not let a backgrounded app use the GPU (a frame submitted then loses the device): draw only while active
    let active = AppState.currentState === 'active';
    const sound = new Sound();
    const appSub = AppState.addEventListener('change', (st) => { active = st === 'active'; if (!active) sound.hush(); });
    (async () => {
      try {
        let ctx = canvas.current?.getContext('webgpu');
        for (let i = 0; i < 30 && !ctx && alive; i++) { await new Promise((r) => setTimeout(r, 50)); ctx = canvas.current?.getContext('webgpu'); }
        if (!ctx || !alive) return;
        const c = ctx.canvas as unknown as { width: number; height: number; clientWidth: number; clientHeight: number };
        const pr = pixelScale();
        c.width = Math.round(c.clientWidth * pr); c.height = Math.round(c.clientHeight * pr);
        const faces = new Faces(await loadFace(), L.listW, L.rowH);
        if (!alive) return;
        const S = new Player();
        const format = navigator.gpu.getPreferredCanvasFormat();
        let r: Renderer, gpuOk = false, losses = 0, stale = 4;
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
          r = new Renderer(tgpu.initFromDevice({ device }), format, faces.width, ROW * NT, LABEL);
          r.place(L);
          for (let k = 0; k < N; k++) for (let m = 0; m < MIPS; m++) { r.setNames(k, m, faces.names(LISTS[k], m)); r.setLabel(k, m, faces.label(LISTS[k], m)); }
          await r.warm(c.width, c.height);
          if (!alive) return;
          gpuOk = true; stale = 4;
        };
        await gpuUp();
        if (!alive) return;
        S.onFeel = (f: Feel) => {
          if (f === 'needle') { sound.play('needle'); void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); }
          else if (f === 'close') { sound.play('close'); void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium); }
          else if (f === 'change') { sound.play('close'); void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium); }
          else if (f === 'open') void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
          else void Haptics.selectionAsync();
        };
        live.current = { S, wake: () => { stale = 3; } };
        const render = () => { if (!gpuOk) return; show(r.P, S, L); r.draw(ctx!.getCurrentTexture()); (ctx as { present?: () => void }).present?.(); };
        const tell = () => {
          const dir = S.n < 0 ? -1 : 1, at = S.pl + (S.n !== 0 ? dir * slid(S.n) : 0), prog = clamp(S.time / S.track.secs);
          if (pTold !== S.p) { pTold = S.p; sh.p.value = S.p; }
          if (atWas !== at) { atWas = at; sh.at.value = at; }
          if (Math.abs(progWas - prog) > 0.0004 || (prog === 0 && progWas !== 0)) { progWas = prog; sh.prog.value = prog; }
          store.set({ pl: S.pl, tr: S.tr, dir: S.dir, playing: S.playing }, Math.floor(S.time));
        };
        let atWas = -1, progWas = -1, pTold = -1, pWas = -1, litWas = -1, secWas = -1, armWas = -1;
        render();
        cover.value = 0;
        sound.load();
        let last = performance.now(), frames = 0;
        const loop = () => {
          if (!alive) return;
          const now = performance.now();
          if (!active) { last = now; stale = 2; raf = requestAnimationFrame(loop); return; }
          const dt = Math.min(1 / 30, Math.max(0, (now - last) / 1000)); last = now;
          try {
            if (g.zone === 'disc' && now - g.at > 60) S.rest(dt);
            const was = !S.still; S.step(dt);
            // drawn while anything moves; at rest only for what changes slowly: the light, how far the track has got in the list
            const sec = Math.floor(S.time * 2);
            if (was || !S.still || Math.abs(S.lit - litWas) > 0.004 || Math.abs(S.arm - armWas) > 0.01 || sec !== secWas || S.p !== pWas || S.n !== 0) stale = Math.max(stale, 2);
            if (stale > 0) { stale--; litWas = S.lit; armWas = S.arm; secWas = sec; pWas = S.p; render(); }
            tell();
            sound.follow(S.pl, S.speed, S.down && (S.playing || Math.abs(S.omega) > 0.05), now);
          } catch (e) { if (frames % 600 === 0) setErr('frame: ' + String((e as Error)?.stack ?? e).slice(0, 300)); }
          frames++;
          raf = requestAnimationFrame(loop);
        };
        raf = requestAnimationFrame(loop);
      } catch (e) { setErr(String((e as Error)?.stack ?? e).slice(0, 400)); }
    })();
    return () => { alive = false; cancelAnimationFrame(raf); live.current = null; appSub.remove(); sound.release(); device?.destroy(); };
  }, [L]);                                                                  // eslint-disable-line react-hooks/exhaustive-deps

  // on the record the finger turns it; beside it, up and down winds and unwinds the list, sideways brings the next record
  const g = useRef({ x: 0, y: 0, t: 0, moved: 0, zone: '' as '' | 'disc' | 'bar' | 'page', mode: '' as '' | 'p' | 'n', p0: 0, ang: 0, at: 0, v: 0 }).current;
  const pan = usePanGesture({
    runOnJS: true, minDistance: 0, maxPointers: 1,
    onBegin: (e) => {
      const l = live.current; if (!l) return;
      l.wake();                                                            // the first frame after a rest takes longer: better now than when it moves
      const S = l.S, rec = S.p > 0.98 && Math.abs(S.n) < 0.01, dx = e.x - L.cx, dy = e.y - L.cy;
      Object.assign(g, { x: e.x, y: e.y, t: performance.now(), moved: 0, mode: '', p0: S.p, at: performance.now(), v: 0, ang: Math.atan2(dy, dx) });
      g.zone = rec && Math.hypot(dx, dy) < L.r0 + 4 ? 'disc' : rec && Math.abs(e.y - L.barY) < 16 ? 'bar' : 'page';
      if (rec && Math.abs(e.y - L.playY) < 38) sh.press.value = Math.abs(e.x - L.cx) < 42 ? 2 : Math.abs(e.x - L.cx - L.step) < 44 ? 3 : Math.abs(e.x - L.cx + L.step) < 44 ? 1 : 0;
      else if (rec && e.y < head + 36 && Math.abs(e.x - L.cx) < 70) sh.press.value = 5;
      if (g.zone === 'bar') { sh.press.value = 4; S.seek((e.x - L.barX) / L.barW); }
    },
    onUpdate: (e) => {
      const l = live.current; if (!l) return;
      const S = l.S, dx = e.x - g.x, dy = e.y - g.y, now = performance.now(), dt = Math.max(0.004, (now - g.at) / 1000);
      g.moved = Math.max(g.moved, Math.hypot(dx, dy));
      if (g.zone === 'bar') { S.seek((e.x - L.barX) / L.barW); l.wake(); return; }
      if (g.moved < 8) return;
      if (g.zone === 'disc') {
        const an = Math.atan2(e.y - L.cy, e.x - L.cx), da = wrapPi(an - g.ang);
        S.grab(); S.turn(da, dt); g.ang = an; g.at = now; l.wake(); return;
      }
      if (!g.mode) {
        const side = Math.abs(dx) > Math.abs(dy);
        if (side ? S.p > 0.02 && S.p < 0.98 : Math.abs(S.n) > 0.01) return;    // one at a time
        g.mode = side ? 'n' : 'p'; g.p0 = S.p + (side ? 0 : dy / (380 * L.s)); sh.press.value = 0;
      }
      g.at = now;
      if (g.mode === 'p') { S.dragP(g.p0 - dy / (380 * L.s)); g.v = -e.velocityY / (380 * L.s); } else { S.dragN(-dx / (W * 0.85)); g.v = -e.velocityX / (W * 0.85); }
      l.wake();
    },
    onFinalize: () => {
      const l = live.current; sh.press.value = 0; if (!l) return;
      const S = l.S, zone = g.zone; g.zone = ''; l.wake();
      S.letGo();
      if (zone === 'bar') return;
      if (g.moved >= 8) { if (g.mode === 'p') S.dropP(g.v, g.p0); else if (g.mode === 'n') S.dropN(g.v); return; }
      if (performance.now() - g.t > 600) return;
      const { x, y } = g;
      if (Math.abs(y - L.next) < 28 * L.s) { S.change(1); return; }
      if (S.p < 0.02) { const i = Math.floor((y - L.rowY) / L.rowP + 0.5); if (i >= 0 && i < NT && x > L.listX && x < L.listX + L.listW) S.open(i); return; }
      if (S.p < 0.98 || Math.abs(S.n) > 0.01) return;
      if (y < head + 36 && Math.abs(x - L.cx) < 70) { S.back(); return; }
      if (zone === 'disc') { const r = Math.hypot(x - L.cx, y - L.cy); if (r > L.r1) S.pick(clamp(Math.floor((L.r0 - r) / L.wd), 0, NT - 1)); else S.toggle(); return; }
      if (Math.abs(y - L.playY) < 38) { if (Math.abs(x - L.cx) < 42) { S.toggle(); void Haptics.selectionAsync(); } else if (Math.abs(x - L.cx - L.step) < 44) S.next(); else if (Math.abs(x - L.cx + L.step) < 44) S.prev(); }
    },
  });

  const coverStyle = useAnimatedStyle(() => ({ opacity: cover.value }));
  return (
    <View style={styles.root}>
      <StatusBar style="dark" />
      <GestureDetector gesture={pan}>
        <Canvas ref={canvas} style={StyleSheet.absoluteFill} />
      </GestureDetector>
      <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.root, coverStyle]} />
      {LISTS.map((l, k) => <Sleeve key={l.name[0]} k={k} L={L} store={store} sh={sh} head={head} />)}
      {!!err && <Text style={styles.err}>{err}</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: LISTS[0].bg },
  tracks: { position: 'absolute', alignSelf: 'center', fontSize: 17, fontWeight: '600' },
  time: { position: 'absolute', fontSize: 15, fontWeight: '600', fontVariant: ['tabular-nums'] },
  centre: { position: 'absolute', alignItems: 'center', justifyContent: 'center' },
  centre2: { alignItems: 'center', justifyContent: 'center' },
  pause: { width: 8, height: 27, borderRadius: 3 },
  err: { position: 'absolute', left: 12, right: 12, bottom: 40, fontSize: 12, color: '#b3261e' },
});
