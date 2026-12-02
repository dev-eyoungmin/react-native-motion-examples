// Tree Refresh: pull the inbox down and a fir comes out of the dark above it, unlit at first. Once most of it shows,
// its lights come on from the bottom up, deep amber when dim and warm white when full; when the whole tree is lit the
// star on top lights (a light tap). Let go and the tree turns slowly while the mail is fetched; then the list rises
// over it and the new mail comes in. The tree is drawn live with TypeGPU (about thirty thousand needles, 250 bulbs).
import { StatusBar } from 'expo-status-bar';
import * as Haptics from 'expo-haptics';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Platform, ScrollView, StyleSheet, Text, View, useWindowDimensions, type NativeScrollEvent, type NativeSyntheticEvent, type ScrollViewInstance } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, { Easing, FadeIn, LinearTransition } from 'react-native-reanimated';
import { Canvas, type CanvasRef, type RNCanvasContext } from 'react-native-webgpu';
import { d, tgpu } from 'typegpu';
import { watchActive } from '../../shared/active';
import { pixelScale } from '../../shared/screen';
import { buildTree, N_BULBS, STAR_Y } from './tree';
import { AMBER, EL, TreeGPU, WHITE, WIDE } from './gpu';

const THRESH = 142;            // pull (pt) at which the tree is fully out and the star can light
const FOOT = 10;               // the tree stands this far above the list
const ABOVE = THRESH + 14;     // the canvas reaches this far above the list's top
const BELOW = 140;             // and this far down over the rows, for the light that falls on them
const FETCH_MS = 2300;         // a pretend fetch
// An Android list does not pull past its top (no bounce, no contentInset). There it starts scrolled down by TOP, past a
// band of empty space the tree stands in, so pulling scrolls the band into view. A fling stops at the list's top
// (snapToOffsets), and the pull is judged where it comes to rest, the way letting go judges it on iOS.
const TOP = Platform.OS === 'android' ? ABOVE + 24 : 0;

const C = { bg: '#061009', ink: '#F3EBDC', ink2: '#E2D8C6', sub: '#8DA393', gold: '#D1B06C', time: '#BEA169', dot: '#C4423A',
  sep: '#18291F', field: '#0F2018', fieldTxt: '#7D9487', bar: '#08140D' };

type Mail = { id: string; who: string; when: string; subj: string; prev: string; unread?: boolean };
const MAIL: Mail[] = [
  { id: 'm1', who: 'Mum', when: '9:12', subj: 'Dinner on the 24th', prev: "We'll eat at six. Can you bring the crackers and pick up Gran on the way?", unread: true },
  { id: 'm2', who: 'Lena', when: '8:47', subj: 'Secret Santa', prev: "You've got Theo. Budget is twenty, and please, no more socks this year.", unread: true },
  { id: 'm3', who: 'City Post', when: 'Yesterday', subj: 'Your parcel is on its way', prev: 'Expected Thursday between nine and twelve. Track it with the code below.' },
  { id: 'm4', who: 'Bakery Ruth', when: 'Yesterday', subj: 'Your stollen is ready', prev: 'Pick it up any time before Saturday. We close at four on the 24th.' },
  { id: 'm5', who: 'Choir', when: 'Monday', subj: 'Carols at seven', prev: 'Warm-up in the hall at half six. Bring your folder and a thermos.' },
  { id: 'm6', who: 'Theo', when: 'Monday', subj: 'Lights on the square', prev: 'They switch on Friday at five. Meet by the fountain?' },
  { id: 'm7', who: 'Gran', when: 'Sunday', subj: 'The recipe', prev: "Here it is, the one with the orange peel. Don't tell your uncle." },
];
const INCOMING: Mail[] = [
  { id: 'n1', who: 'City Post', when: '9:41', subj: 'Delivered: your parcel', prev: 'Left with your neighbour at number 14. A photo is attached.', unread: true },
  { id: 'n2', who: 'Lena', when: '9:44', subj: 'Re: Secret Santa', prev: 'Fine, no socks. But a scarf is not socks, so that is still allowed.', unread: true },
];

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
function dateLine(now = new Date()) {
  const day = `${DAYS[now.getDay()]} ${now.getDate()} ${MONTHS[now.getMonth()]}`;
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  let xmas = new Date(now.getFullYear(), 11, 25);
  if (today > xmas) xmas = new Date(now.getFullYear() + 1, 11, 25);
  const n = Math.round((xmas.getTime() - today.getTime()) / 86400000);
  return n === 0 ? `${day}  ·  Christmas Day` : `${day}  ·  ${n} ${n === 1 ? 'day' : 'days'} to Christmas`;
}

const sm = (u: number) => { const x = Math.min(1, Math.max(0, u)); return x * x * (3 - 2 * x); };
const CH = ABOVE + BELOW;
const settle = (value: number, goal: number, dt: number, rise: number, fall: number) => {
  if (Math.abs(goal - value) < 0.0001) return goal;
  return value + (goal - value) * (1 - Math.exp(-dt / (goal > value ? rise : fall)));
};

export default function TreeRefresh() {
  const { width: W } = useWindowDimensions();
  const [vh, setVh] = useState(0);   // the list's height (Android: the band must be able to scroll out of view)
  const ins = useSafeAreaInsets();
  const canvas = useRef<CanvasRef>(null);
  const list = useRef<ScrollViewInstance>(null);
  const [mails, setMails] = useState<Mail[]>(MAIL);
  const [inset, setInset] = useState(0);
  const [label, setLabel] = useState('Updated 2 Minutes Ago');
  const [err, setErr] = useState('');
  const S = useRef({ pull: 0, refreshing: false, closing: false, at: 0, L: 0, SL: 0, phi: 0, buzzed: false, next: 0 }).current;
  const wake = useRef<() => void>(null);
  const pending = useRef({ hold: 0, fetch: undefined as ReturnType<typeof setTimeout> | undefined, close: undefined as ReturnType<typeof setTimeout> | undefined });

  useEffect(() => {
    let alive = true, raf = 0;
    let device: GPUDevice | undefined, context: RNCanvasContext | undefined, gpu: TreeGPU | undefined;
    const app = watchActive((active) => {
      if (active) wake.current?.();
      else { cancelAnimationFrame(raf); raf = 0; }
    });
    (async () => {
      try {
        let ctx = canvas.current?.getContext('webgpu');
        for (let i = 0; i < 40 && !ctx && alive; i++) { await new Promise((r) => setTimeout(r, 50)); ctx = canvas.current?.getContext('webgpu'); }
        if (!ctx || !alive) return;
        const pr = pixelScale();
        ctx.canvas.width = Math.round(W * pr);
        ctx.canvas.height = Math.round(CH * pr);
        const adapter = await navigator.gpu.requestAdapter();
        if (!alive) return;
        if (!adapter) throw new Error('no WebGPU adapter');
        device = await adapter.requestDevice();
        if (!alive) { device.destroy(); return; }
        device.addEventListener?.('uncapturederror', (ev: Event) => {
          if (alive) setErr((previous) => previous || String((ev as GPUUncapturedErrorEvent).error?.message ?? ev).slice(0, 300));
        });
        const format = navigator.gpu.getPreferredCanvasFormat();
        ctx.configure({ device, format, alphaMode: 'premultiplied' });
        context = ctx;
        const tree = buildTree();
        const renderer = gpu = new TreeGPU(tgpu.initFromDevice({ device }), format, tree);
        const glow = new Float32Array(N_BULBS * 4), quads = new Float32Array(4 * 12);
        const fx = W / 2, fy = ABOVE - FOOT, sy = fy - STAR_Y * Math.cos(EL) - 1;
        quads.set([fx, fy - 48, 120, 120, 0, 0, 0, 0, 1], 0);
        quads.set([fx, sy, 20, 20, 0, 0, 0, 0, 1], 12);
        quads.set([fx, sy, 7, 7, 0, 0, 0, 0, 1], 24);
        quads.set([fx, ABOVE + 4, 175, 62, 0, 0, 0, 0, 2], 36);
        let count = 0, last = performance.now();
        let lastL = -1, lastSL = -1, lastPhi = -1;
        const view = d.vec4f(W, CH, pr, ABOVE);
        const setRGB = (offset: number, r: number, g: number, b: number, weight: number) => {
          quads[offset] = r * weight;
          quads[offset + 1] = g * weight;
          quads[offset + 2] = b * weight;
        };
        const draw = () => {
          const { L, SL, phi } = S;
          if (L === lastL && SL === lastSL && phi === lastPhi) return;
          if (L !== lastL) {
            const dim = 0.3 + 0.7 * L ** 1.6;
            glow.fill(0);
            count = 0;
            for (let b = 0; b < N_BULBS; b++) {
              const o = b * 4;
              const a = Math.min(1, (L - 0.5 * tree.bulbs[o + 3]) / 0.5);
              if (a <= 0) break;
              const lev = a * a * (3 - 2 * a) * dim * tree.bulbW[o];
              const tint = lev ** 0.75, power = lev ** 1.3;
              glow[o] = (AMBER[0] * (1 - tint) + WHITE[0] * tint) * power;
              glow[o + 1] = (AMBER[1] * (1 - tint) + WHITE[1] * tint) * power;
              glow[o + 2] = (AMBER[2] * (1 - tint) + WHITE[2] * tint) * power;
              glow[o + 3] = lev;
              if (glow[o + 3] > 0.0005) count = b + 1;
            }
          }
          const k = SL ** 0.75;
          const r = (AMBER[0] * (1 - k) + WHITE[0] * k) * SL;
          const g = (AMBER[1] * (1 - k) + WHITE[1] * k) * SL;
          const b = (AMBER[2] * (1 - k) + WHITE[2] * k) * SL;
          setRGB(4, WIDE[0], WIDE[1], WIDE[2], 0.07 * L + 0.03 * SL);
          setRGB(16, r, g, b, 0.36);
          setRGB(28, r, g, b, 0.4);
          setRGB(40, WIDE[0], WIDE[1], WIDE[2], 0.2 * L);
          renderer.draw(ctx.getCurrentTexture(), {
            view, tree: d.vec4f(fx, fy, phi, 0),
            light: d.vec4f(L, SL, 1, count), star: d.vec4f(r, g, b, 0),
          }, glow, quads, 4);
          ctx.present();
          lastL = L; lastSL = SL; lastPhi = phi;
        };
        const loop = () => {
          raf = 0;
          if (!alive || !app.active) return;
          try {
            const now = performance.now(), dt = Math.min(1 / 20, (now - last) / 1000);
            last = now;
            const p = S.pull / THRESH;
            const target = S.closing ? 0 : S.refreshing ? 1 : sm((p - 0.62) / 0.38);
            S.L = settle(S.L, target, dt, 0.3, 0.18);
            const star = !S.closing && S.L >= 0.85 && (S.refreshing || p >= 0.98) ? 1 : 0;
            S.SL = settle(S.SL, star, dt, 0.32, 0.18);
            if (S.SL > 0.5 && !S.buzzed) { S.buzzed = true; void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); }
            if (S.refreshing || S.closing) {
              const tau = (now - S.at) / 1000;
              S.phi = 0.6 * (tau - 0.5 * (1 - Math.exp(-tau / 0.5)));
            } else if (S.pull < 1) {
              S.buzzed = false;
              S.phi = 0;
            }
            draw();
            if (S.refreshing || S.closing || S.L !== target || S.SL !== star) raf = requestAnimationFrame(loop);
          } catch (e) {
            wake.current = null;
            setErr(String((e as Error)?.message ?? e).slice(0, 400));
          }
        };
        wake.current = () => {
          if (!raf && app.active) {
            last = performance.now();
            raf = requestAnimationFrame(loop);
          }
        };
        wake.current();
      } catch (e) { if (alive) setErr(String((e as Error)?.stack ?? e).slice(0, 400)); }
    })();
    return () => {
      alive = false;
      wake.current = null;
      app.stop();
      cancelAnimationFrame(raf);
      context?.unconfigure();
      gpu?.destroy();
      device?.destroy();
    };
  }, [W, S]);

  useEffect(() => {
    const tasks = pending.current;
    return () => {
      cancelAnimationFrame(tasks.hold);
      clearTimeout(tasks.fetch);
      clearTimeout(tasks.close);
    };
  }, []);

  const onScroll = useCallback((e: NativeSyntheticEvent<NativeScrollEvent>) => {
    S.pull = Math.max(0, TOP - e.nativeEvent.contentOffset.y);
    wake.current?.();
  }, [S]);

  const finish = useCallback(() => {
    S.closing = true; S.refreshing = false;
    list.current?.scrollTo({ y: TOP, animated: true });        // the list rises over the tree, its lights going out
    pending.current.close = setTimeout(() => {
      const m = INCOMING[S.next % INCOMING.length]; S.next++;
      setMails((ms) => [{ ...m, id: `${m.id}-${S.next}` }, ...ms]);
      setInset(0); S.closing = false; setLabel('Updated Just Now');
      wake.current?.();
    }, 420);
  }, [S]);

  const refresh = useCallback(() => {
    S.refreshing = true; S.at = performance.now();
    setInset(THRESH); setLabel('Checking for Mail…');
    pending.current.hold = requestAnimationFrame(() => list.current?.scrollTo({ y: TOP - THRESH, animated: true }));   // hold the tree open
    pending.current.fetch = setTimeout(finish, FETCH_MS);
    wake.current?.();
  }, [S, finish]);

  const onEndDrag = useCallback((e: NativeSyntheticEvent<NativeScrollEvent>) => {
    if (TOP) return;   // Android: see onRest
    if (-e.nativeEvent.contentOffset.y >= THRESH - 1 && !S.refreshing && !S.closing) refresh();
  }, [S, refresh]);

  // Android: where a pull comes to rest, it refreshes, holds the tree open, or slides back under the list
  const onRest = useCallback((e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const y = e.nativeEvent.contentOffset.y;
    if (y >= TOP - 0.5 || S.closing) return;
    if (!S.refreshing && TOP - y >= THRESH - 1) { refresh(); return; }
    const goal = S.refreshing ? TOP - THRESH : TOP;
    if (Math.abs(y - goal) > 1) list.current?.scrollTo({ y: goal, animated: true });
  }, [S, refresh]);

  const android = TOP ? {
    contentOffset: { x: 0, y: TOP }, snapToOffsets: [TOP], snapToStart: false, snapToEnd: false,
    overScrollMode: 'never' as const, onMomentumScrollEnd: onRest, onLayout: (e: { nativeEvent: { layout: { height: number } } }) => setVh(e.nativeEvent.layout.height),
  } : null;

  return (
    <View style={styles.root}>
      <StatusBar style="light" />
      <View style={[styles.head, { paddingTop: ins.top }]}>
        <View style={styles.nav}><Text style={styles.link}>Edit</Text></View>
        <Text style={styles.title}>Inbox</Text>
        <Text style={styles.date}>{dateLine()}</Text>
        <View style={styles.search}>
          <View style={styles.lens}><View style={styles.lensRing} /><View style={styles.lensHandle} /></View>
          <Text style={styles.searchTxt}>Search</Text>
        </View>
      </View>
      <ScrollView ref={list} style={styles.list} contentInset={{ top: inset, left: 0, bottom: 0, right: 0 }}
        contentInsetAdjustmentBehavior="never" automaticallyAdjustContentInsets={false} indicatorStyle="white"
        scrollEventThrottle={16} onScroll={onScroll} onScrollEndDrag={onEndDrag} {...android}
        contentContainerStyle={{ paddingBottom: 96 + ins.bottom, minHeight: TOP ? vh + TOP : undefined }}>
        {TOP ? <View style={{ height: TOP }} /> : null}
        <View>
          {mails.map((m) => (
            <Animated.View key={m.id} entering={FadeIn.duration(360).easing(Easing.out(Easing.cubic))} layout={LinearTransition.duration(380).easing(Easing.out(Easing.cubic))}>
              <View style={styles.row}>
                {m.unread ? <View style={styles.dot} /> : null}
                <View style={styles.rowTop}>
                  <Text style={styles.who} numberOfLines={1}>{m.who}</Text>
                  <Text style={styles.when}>{m.when}  ›</Text>
                </View>
                <Text style={styles.subj} numberOfLines={1}>{m.subj}</Text>
                <Text style={styles.prev} numberOfLines={2}>{m.prev}</Text>
                <View style={styles.sep} />
              </View>
            </Animated.View>
          ))}
          <View pointerEvents="none" style={[styles.treeBox, { top: -ABOVE, height: CH }]}>
            <Canvas ref={canvas} style={StyleSheet.absoluteFill} />
          </View>
        </View>
      </ScrollView>
      <View style={[styles.bar, { paddingBottom: ins.bottom }]}>
        <Text style={styles.barTxt}>{label}</Text>
        <View style={styles.compose}><View style={styles.composeBox} /><View style={styles.composePen} /></View>
      </View>
      {err ? <Text style={styles.err}>{err}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.bg },
  head: { backgroundColor: C.bg, paddingBottom: 8, zIndex: 2 },
  nav: { height: 44, paddingHorizontal: 14, flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'center' },
  link: { color: C.gold, fontSize: 17 },
  title: { color: C.ink, fontFamily: Platform.OS === 'ios' ? 'ui-serif' : 'serif', fontSize: 36, fontWeight: '600', marginLeft: 16, marginTop: 2 },
  date: { color: C.sub, fontSize: 13, marginLeft: 17, marginTop: 2 },
  search: { height: 36, marginHorizontal: 16, marginTop: 10, borderRadius: 10, backgroundColor: C.field, flexDirection: 'row', alignItems: 'center' },
  lens: { width: 28, height: 20, marginLeft: 8 },
  lensRing: { position: 'absolute', left: 2, top: 3, width: 11, height: 11, borderRadius: 6, borderWidth: 1.8, borderColor: C.fieldTxt },
  lensHandle: { position: 'absolute', left: 11.5, top: 13, width: 6, height: 1.8, borderRadius: 1, backgroundColor: C.fieldTxt, transform: [{ rotate: '45deg' }] },
  searchTxt: { color: C.fieldTxt, fontSize: 17 },
  list: { flex: 1 },
  row: { height: 99, paddingLeft: 32, paddingRight: 16, paddingTop: 10 },
  dot: { position: 'absolute', left: 13, top: 15, width: 10, height: 10, borderRadius: 5, backgroundColor: C.dot },
  rowTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' },
  who: { color: C.ink, fontSize: 17, fontWeight: '600', flexShrink: 1 },
  when: { color: C.time, fontSize: 15, marginLeft: 8 },
  subj: { color: C.ink2, fontSize: 15, marginTop: 1 },
  prev: { color: C.sub, fontSize: 15, lineHeight: 19 },
  sep: { position: 'absolute', left: 32, right: 0, bottom: 0, height: StyleSheet.hairlineWidth, backgroundColor: C.sep },
  treeBox: { position: 'absolute', left: 0, right: 0 },
  bar: { position: 'absolute', left: 0, right: 0, bottom: 0, backgroundColor: C.bar, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: C.sep },
  barTxt: { color: C.sub, fontSize: 12, textAlign: 'center', marginTop: 24, marginBottom: 28 },
  compose: { position: 'absolute', right: 22, top: 15, width: 22, height: 22 },
  composeBox: { position: 'absolute', left: 0, top: 3, width: 19, height: 19, borderRadius: 4, borderWidth: 1.8, borderColor: C.gold },
  composePen: { position: 'absolute', left: 7, top: 8, width: 16, height: 1.8, backgroundColor: C.gold, transform: [{ rotate: '-45deg' }] },
  err: { position: 'absolute', left: 12, right: 12, top: 120, color: '#ff8080', fontSize: 11, zIndex: 9 },
});
