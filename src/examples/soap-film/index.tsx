// Soap Film: an undo toast that is a soap film. It drains while you watch (colour bands run down, the top turns to
// black film) and bursts when it is too thin: the time left to undo is the film left. Tilt the phone and the film
// runs to the low side; stir it with a finger and thicker film is mixed up from below, so it lasts a little longer.
// Swipe a mail to the left to delete it; tap Undo on the toast to bring it back.
import { StatusBar } from 'expo-status-bar';
import * as Haptics from 'expo-haptics';
import { Accelerometer } from 'expo-sensors';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';
import { Canvas, type CanvasRef } from 'react-native-webgpu';
import { d, tgpu } from 'typegpu';
import { pixelScale } from '../../shared/screen';
import { loadBytes } from '../../shared/assets';
import { onTilt } from '../../shared/tilt';
import { FilmGPU } from './film';

const STEP_RATE = 144;            // film steps a second
const LIFE = 4.7;                 // seconds a film lasts untouched
const TH = 100, TR = 50;          // the toast (pt): a pill, round at both ends like a stretched bubble
const ROW = 99;
const EASE = Easing.out(Easing.cubic);

type Mail = { id: number; who: string; when: string; subj: string; prev: string; unread?: boolean };
const MAILS: Mail[] = [
  { id: 1, who: 'Dana Kim', when: '9:38 AM', subj: 'Re: Friday plan', prev: "Sounds good, I'll book the table for seven and send the address after lunch.", unread: true },
  { id: 2, who: 'Studio Booking', when: '9:12 AM', subj: 'Your session is confirmed', prev: 'Room B, Saturday 10:00 to 12:00. Bring your own headphones if you can.', unread: true },
  { id: 3, who: 'Leo Martin', when: '8:47 AM', subj: 'Photos from the trip', prev: 'Here are the ones from the ferry. The light was unreal on the way back.' },
  { id: 4, who: 'Bank Notice', when: 'Yesterday', subj: 'Your statement is ready', prev: 'Your November statement is now available to view in the app.' },
  { id: 5, who: 'Ana Ruiz', when: 'Yesterday', subj: 'Draft for review', prev: 'Attached is the second pass. I trimmed the intro and moved the charts.' },
  { id: 6, who: 'Running Club', when: 'Tuesday', subj: 'Sunday route', prev: 'We start at the bridge at eight. Easy pace, coffee after.' },
  { id: 7, who: 'Noah Park', when: 'Tuesday', subj: 'Keys', prev: 'Left them with the neighbour on the second floor, she is in all day.' },
  { id: 8, who: 'Mia Chen', when: 'Monday', subj: 'Lunch?', prev: 'There is a new noodle place by the station. Thursday works for me.' },
];

// ---------------------------------------------------------------------------------------------------- the toast's film
type Phase = 'off' | 'on' | 'burst';
/** everything the film needs each frame, kept outside React */
class Toast {
  phase: Phase = 'off';
  life = 0;                 // seconds of draining so far
  dueSteps = 0;
  burstR = -1; burstAt = { x: 0, y: 0 }; seed = 1;
  appear = 0;               // 0..1, fades in
  slow = 1;                 // drain rate, eased between 0.3 (stirred) and 1
  next: number | null = null;   // seed of a film to start once the burst in progress is over
  grav = { x: 0, y: 1 };    // in the toast's plane, x right, y down
  tiltTo = { x: 0, y: 1 };
  stir = { on: false, x: 0, y: 0, dx: 0, dy: 0, speed: 0, t: 0 };
  onGone: () => void = () => {};
  onBurst: () => void = () => {};
  constructor(public w: number) {}
  start(seed: number) { this.phase = 'on'; this.life = 0; this.dueSteps = 0; this.burstR = -1; this.seed = seed; this.appear = 0; }
  /** pop now, from the thinnest place: the top, as gravity has it */
  burst() {
    if (this.phase !== 'on') return;
    this.phase = 'burst'; this.burstR = 0;
    const g = this.grav, gl = Math.hypot(g.x, g.y) || 1;
    this.burstAt = { x: this.w / 2 - (g.x / gl) * TH * 0.5 + (this.seed % 7 - 3) * 14, y: TH / 2 - (g.y / gl) * TH * 0.36 };
    this.onBurst();
  }
}

function FilmToast({ toast, width, bottom, onUndo }: { toast: Toast; width: number; bottom: number; onUndo: () => void }) {
  const canvas = useRef<CanvasRef>(null);
  const [err, setErr] = useState('');
  const shown = useSharedValue(0);
  const textA = useSharedValue(0);
  const style = useAnimatedStyle(() => ({ opacity: shown.value, transform: [{ translateY: (1 - shown.value) * 10 }] }));
  const textStyle = useAnimatedStyle(() => ({ opacity: textA.value }));

  useEffect(() => {
    toast.onBurst = () => { textA.value = withTiming(0, { duration: 70 }); void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Soft); };
    toast.onGone = () => { shown.value = 0; };
  }, [toast, shown, textA]);

  useEffect(() => {
    let alive = true, raf = 0, active = AppState.currentState !== 'background', device: GPUDevice | null = null;
    const appSub = AppState.addEventListener('change', (st) => { active = st !== 'background'; });
    let accel: { remove: () => void } | null = null;
    (async () => {
      try {
        let ctx = canvas.current?.getContext('webgpu');
        for (let i = 0; i < 40 && !ctx && alive; i++) { await new Promise((r) => setTimeout(r, 50)); ctx = canvas.current?.getContext('webgpu'); }
        if (!ctx || !alive) return;
        const c = ctx.canvas as unknown as { width: number; height: number; clientWidth: number; clientHeight: number };
        const pr = pixelScale();
        c.width = Math.round(width * pr); c.height = Math.round(TH * pr);
        const adapter = await navigator.gpu.requestAdapter();
        if (!adapter) throw new Error('no WebGPU adapter');
        device = await adapter.requestDevice();
        if (!alive) { device.destroy(); return; }
        device.addEventListener?.('uncapturederror', (ev: Event) => { const m = String((ev as GPUUncapturedErrorEvent).error?.message ?? ev).slice(0, 300); setErr((p) => p || m); });
        const format = navigator.gpu.getPreferredCanvasFormat();
        ctx.configure({ device, format, alphaMode: 'premultiplied' });
        const film = new FilmGPU(tgpu.initFromDevice({ device }), format, width, TH, await loadBytes(require('./assets/film.bin')));
        if (!alive) return;
        if (await Accelerometer.isAvailableAsync().catch(() => false) && alive) {      // unmounted meanwhile: no listener to leak
          // gravity across the screen (device x right, y up); a phone lying flat still drains downwards a little
          accel = onTilt(33, (x, y) => { toast.tiltTo = { x: x, y: -y + 0.35 }; });
        }
        // warm up: TypeGPU builds its shaders and pipelines on first use, which takes a second; do it now, unseen
        film.reset(1);
        const still = { n: d.vec4u(film.nx, film.ny, 0, 0), g: d.vec4f(0, 1, 0, 0), stir: d.vec4f(0, 0, 1, 0), stir2: d.vec4f(16, 0, 0, 1), k: d.vec4f(0.0008, 0.0042, 1, 0.07), k2: d.vec4f(0.03, 0.2, 85, 0) };
        film.step(1, still);
        film.draw(ctx.getCurrentTexture().createView(), { size: d.vec4f(width, TH, pr, TR), grid: d.vec4f(film.nx, film.ny, 1, 0), pop: d.vec4f(0, 0, -1, 0), look: d.vec4f(0, 0, 0, 0) });
        (ctx as { present?: () => void }).present?.();
        let was: Phase = 'off', last = performance.now();
        const loop = () => {
          if (!alive) return;
          const now = performance.now();
          const dt = Math.min(1 / 30, Math.max(0, (now - last) / 1000)); last = now;
          raf = requestAnimationFrame(loop);
          if (!active) return;
          if (toast.phase !== was) {
            if (toast.phase === 'on') { film.reset(toast.seed); shown.value = withTiming(1, { duration: 220, easing: EASE }); textA.value = withTiming(1, { duration: 220 }); }
            was = toast.phase;
          }
          if (toast.phase === 'off') return;
          // gravity follows the tilt, a little smoothed
          const k = 1 - Math.exp(-dt / 0.12);
          toast.grav.x += (toast.tiltTo.x - toast.grav.x) * k; toast.grav.y += (toast.tiltTo.y - toast.grav.y) * k;
          const gl = Math.hypot(toast.grav.x, toast.grav.y) || 1;
          const st = toast.stir;
          const stirring = st.on && now - st.t < 120 && st.speed > 40;
          toast.slow += ((stirring ? 0.3 : 1) - toast.slow) * (1 - Math.exp(-dt / 0.15));   // stirred film drains slower: thick film mixed up
          const slow = toast.slow;
          if (toast.phase === 'on') {
            toast.life += dt * slow;
            toast.appear = Math.min(1, toast.appear + dt / 0.22);
            if (toast.life > LIFE) toast.burst();
          }
          try {
          if (toast.phase === 'on' || toast.phase === 'burst') {
            toast.dueSteps += dt * STEP_RATE;
            const n = Math.min(6, Math.floor(toast.dueSteps)); toast.dueSteps -= n;
            film.step(n, {
              n: d.vec4u(film.nx, film.ny, 0, 0),
              g: d.vec4f(toast.grav.x / gl, toast.grav.y / gl, 0, toast.seed * 1.7),
              stir: d.vec4f(st.x * film.nx / width, st.y * film.ny / TH, st.dx, st.dy),
              stir2: d.vec4f(16, 1.6 * Math.min(1.5, st.speed / 300), stirring ? 1 : 0, slow),
              k: d.vec4f(0.0008, 0.0042, 1.0, 0.07),
              k2: d.vec4f(0.03, 0.2, 85, stirring ? Math.min(6, (st.speed * film.nx / width) / STEP_RATE) : 0),
            });
          }
          if (toast.phase === 'burst') {
            toast.burstR += dt * 900;                                            // the rim runs at a few metres a second
            if (toast.burstR > width * 1.2) { toast.phase = 'off'; toast.burstR = -1; toast.onGone(); if (toast.next !== null) { toast.start(toast.next); toast.next = null; } }
          }
          film.draw(ctx!.getCurrentTexture().createView(), {
            size: d.vec4f(width, TH, pr, TR),
            grid: d.vec4f(film.nx, film.ny, 1, 0),
            pop: d.vec4f(toast.burstAt.x, toast.burstAt.y, toast.phase === 'burst' ? toast.burstR : -1, toast.seed),
            look: d.vec4f(1, 0, 0, 0),
          });
          (ctx as { present?: () => void }).present?.();
          } catch (e) { setErr(String((e as Error)?.message ?? e).slice(0, 400)); alive = false; }
        };
        raf = requestAnimationFrame(loop);
      } catch (e) { setErr(String((e as Error)?.stack ?? e).slice(0, 400)); }
    })();
    return () => { alive = false; cancelAnimationFrame(raf); appSub.remove(); accel?.remove(); device?.destroy(); };
  }, [toast, width, shown, textA]);

  // one gesture: a drag stirs the film; a short tap on the right is Undo
  const t0 = useRef({ x: 0, y: 0, t: 0, moved: 0 });
  const pan = usePanGesture({
    runOnJS: true, minDistance: 0, maxPointers: 1,
    onBegin: (e) => { t0.current = { x: e.x, y: e.y, t: performance.now(), moved: 0 }; toast.stir = { ...toast.stir, on: true, x: e.x, y: e.y, speed: 0, t: performance.now() }; },
    onUpdate: (e) => {
      const st = toast.stir, now = performance.now();
      const dx = e.x - st.x, dy = e.y - st.y, dl = Math.hypot(dx, dy), dtm = Math.max(1, now - st.t);
      if (dl > 0.5) toast.stir = { on: true, x: e.x, y: e.y, dx: dx / dl, dy: dy / dl, speed: st.speed * 0.6 + (dl / dtm) * 1000 * 0.4, t: now };
      t0.current.moved = Math.max(t0.current.moved, Math.hypot(e.x - t0.current.x, e.y - t0.current.y));
    },
    onFinalize: (e) => {
      toast.stir = { ...toast.stir, on: false, speed: 0 };
      const tap = t0.current.moved < 8 && performance.now() - t0.current.t < 350;
      if (tap && e.x > width - 96 && toast.phase === 'on') onUndo();
    },
  });

  return (
    <Animated.View pointerEvents="box-none" style={[styles.toast, { width, bottom }, style]}>
      <GestureDetector gesture={pan}>
        <View style={{ width, height: TH }}>
          <Canvas ref={canvas} style={StyleSheet.absoluteFill} />
          <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, textStyle]}>
            <Text style={[styles.tTitle, styles.shadow]}>Moved to Trash</Text>
            <Text style={[styles.tSub, styles.shadow]}>1 conversation, tap to undo</Text>
            <Text style={[styles.tUndo, styles.shadow]}>Undo</Text>
          </Animated.View>
          {err ? <Text style={styles.err}>{err}</Text> : null}
        </View>
      </GestureDetector>
    </Animated.View>
  );
}

// ---------------------------------------------------------------------------------------------------- the inbox
function Row({ m, width, onDelete, entering }: { m: Mail; width: number; onDelete: (m: Mail) => void; entering: boolean }) {
  const tx = useSharedValue(entering ? -width : 0);
  const h = useSharedValue(entering ? 0 : ROW);
  useEffect(() => {
    if (entering) { h.value = withTiming(ROW, { duration: 240, easing: EASE }); tx.value = withTiming(0, { duration: 300, easing: EASE }); }
  }, [entering, h, tx]);
  const gone = useCallback(() => onDelete(m), [onDelete, m]);
  const vx = useSharedValue(0);
  const pan = usePanGesture({
    activeOffsetX: [-14, 14], failOffsetY: [-10, 10],
    onUpdate: (e) => { 'worklet'; tx.value = Math.min(0, e.translationX); vx.value = e.velocityX; },
    onFinalize: () => {
      'worklet';
      if (tx.value < -90 || vx.value < -800) {
        tx.value = withTiming(-width, { duration: 200, easing: EASE });
        h.value = withTiming(0, { duration: 220, easing: EASE }, (fin) => { if (fin) scheduleOnRN(gone); });
      } else tx.value = withTiming(0, { duration: 180, easing: EASE });
    },
  });
  const outer = useAnimatedStyle(() => ({ height: h.value }));
  const inner = useAnimatedStyle(() => ({ transform: [{ translateX: tx.value }] }));
  return (
    <Animated.View style={[styles.rowWrap, outer]}>
      <View style={styles.trash}><Text style={styles.trashText}>Trash</Text></View>
      <GestureDetector gesture={pan}>
        <Animated.View style={[styles.row, inner]}>
          {m.unread ? <View style={styles.dot} /> : null}
          <View style={styles.rowTop}>
            <Text style={styles.who} numberOfLines={1}>{m.who}</Text>
            <Text style={styles.when}>{m.when}  ›</Text>
          </View>
          <Text style={styles.subj} numberOfLines={1}>{m.subj}</Text>
          <Text style={styles.prev} numberOfLines={2}>{m.prev}</Text>
        </Animated.View>
      </GestureDetector>
    </Animated.View>
  );
}

export default function SoapFilm() {
  const { width } = useWindowDimensions();
  const ins = useSafeAreaInsets();
  const [mails, setMails] = useState(MAILS);
  const [entering, setEntering] = useState(-1);
  const toast = useRef(new Toast(width - 28)).current;
  const lastDel = useRef<{ m: Mail; at: number } | null>(null);
  const seed = useRef(1);

  const onDelete = useCallback((m: Mail) => {
    setMails((list) => {
      const at = list.findIndex((x) => x.id === m.id);
      if (at < 0) return list;
      lastDel.current = { m, at };
      return list.filter((x) => x.id !== m.id);
    });
    setEntering(-1);
    seed.current += 1;
    toast.burst();                                  // no-op unless a film is on
    if (toast.phase === 'burst') {                  // the new film waits for the ring to finish opening
      const sd = seed.current; toast.next = sd;
      setTimeout(() => { if (toast.next === sd) { toast.next = null; toast.start(sd); } }, 1500);   // fallback if the loop is not running
    } else toast.start(seed.current);
    void Haptics.selectionAsync();
  }, [toast]);
  const onUndo = useCallback(() => {
    const del = lastDel.current; if (!del) return;
    lastDel.current = null;
    toast.burst();
    setMails((list) => { const l = [...list]; l.splice(Math.min(del.at, l.length), 0, del.m); return l; });
    setEntering(del.m.id);
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
  }, [toast]);

  return (
    <View style={styles.root}>
      <StatusBar style="light" />
      <ScrollView contentContainerStyle={{ paddingTop: ins.top + 4, paddingBottom: 200 }}>
        <View style={styles.nav}><View /><Text style={styles.link}>Edit</Text></View>
        <Text style={styles.big}>Inbox</Text>
        <View style={styles.search}><Text style={styles.searchText}>⌕  Search</Text></View>
        {mails.map((m) => <Row key={m.id} m={m} width={width} onDelete={onDelete} entering={m.id === entering} />)}
      </ScrollView>
      <View style={[styles.bar, { height: 50 + ins.bottom }]}>
        <Text style={styles.barText}>Updated Just Now</Text>
      </View>
      <FilmToast toast={toast} width={width - 28} bottom={50 + ins.bottom + 10} onUndo={onUndo} />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#000' },
  nav: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 16, height: 44, alignItems: 'center' },
  link: { color: '#0A84FF', fontSize: 17 },
  big: { color: '#fff', fontSize: 34, fontWeight: '700', paddingHorizontal: 16, marginTop: 2 },
  search: { marginHorizontal: 16, marginTop: 10, marginBottom: 8, height: 36, borderRadius: 10, backgroundColor: '#1C1C1E', justifyContent: 'center', paddingHorizontal: 10 },
  searchText: { color: '#8D8D93', fontSize: 17 },
  rowWrap: { overflow: 'hidden', backgroundColor: '#E5484D' },
  trash: { position: 'absolute', right: 0, top: 0, bottom: 0, width: 120, alignItems: 'flex-end', justifyContent: 'center', paddingRight: 24 },
  trashText: { color: '#fff', fontSize: 15, fontWeight: '600' },
  row: { height: ROW, backgroundColor: '#000', paddingLeft: 32, paddingRight: 16, paddingTop: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: '#38383A' },
  dot: { position: 'absolute', left: 13, top: 17, width: 10, height: 10, borderRadius: 5, backgroundColor: '#0A84FF' },
  rowTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' },
  who: { color: '#fff', fontSize: 17, fontWeight: '600', flex: 1, marginRight: 8 },
  when: { color: '#8D8D93', fontSize: 15 },
  subj: { color: '#fff', fontSize: 15, marginTop: 1 },
  prev: { color: '#8D8D93', fontSize: 15, lineHeight: 19, marginTop: 1 },
  bar: { position: 'absolute', left: 0, right: 0, bottom: 0, backgroundColor: '#121214', borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: '#38383A', alignItems: 'center', paddingTop: 16 },
  barText: { color: '#8D8D93', fontSize: 12 },
  toast: { position: 'absolute', left: 14, height: TH, borderRadius: TR },
  shadow: { textShadowColor: 'rgba(0,0,0,0.6)', textShadowRadius: 5, textShadowOffset: { width: 0, height: 0 } },
  tTitle: { position: 'absolute', left: 32, top: 26, color: '#fff', fontSize: 17, fontWeight: '600' },
  tSub: { position: 'absolute', left: 32, top: 52, color: '#E6E6EA', fontSize: 14.5 },
  tUndo: { position: 'absolute', right: 32, top: 38, color: '#fff', fontSize: 17, fontWeight: '600' },
  err: { position: 'absolute', left: 6, right: 6, top: 4, color: '#ff6b6b', fontSize: 10 },
});
