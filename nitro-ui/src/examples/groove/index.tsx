// Groove (NitroUI): a record's tracks are the bands of its groove, so the list of them becomes the record. Tap a track (or
// push the list up) and its rows bend, close into rings and are the record; the arm comes down on the one that was
// tapped. Next moves the arm a band in; a band can be tapped, the record turned by hand; while it stands still the names
// can be read on it. The next playlist's rows are wound on as this one's are wound off. player.ts is what it does,
// music.ts what it plays, faces.ts what Skia writes on the vinyl, gpu.ts how TypeGPU draws it. What is printed on the
// sleeve is NitroUI views whose opacity, translation and scale the frame loop sets (Reanimated did in the React Native
// example); the title rolls over with view.animate.
import { memo, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { AnimationCurve, Text, View, useSafeAreaInsets, type ViewRef } from 'nitro-ui-renderer';
import { Canvas, Haptics, type CanvasRef } from 'app-webgpu';
import { Skia } from 'app-skia';
import { tgpu } from 'typegpu';
import { bytesOf } from '../../shared/base64';
import { frameLog } from '../../shared/frames';
import { pixelScale } from '../../shared/screen';
import { watchActive } from '../../shared/active';
import { Faces, LABEL, MIPS, ROW } from './faces';
import { Renderer } from './gpu';
import { LISTS, NT, PARK, armAngle, layout, mmss, type Layout } from './music';
import { Player, RPM, type Feel } from './player';
import { Sound } from './sound';
import inter from './assets/fonts/Inter.ttf';
import type { ExampleProps } from '../index';

const haptics = new Haptics();

const N = LISTS.length;
const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x)), mix = (a: number, b: number, t: number) => a + (b - a) * t;
const ss = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const inout = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const wrapPi = (a: number) => { const r = a % (2 * Math.PI); return r > Math.PI ? r - 2 * Math.PI : r < -Math.PI ? r + 2 * Math.PI : r; };
const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
const COLOURS = LISTS.map((l) => ({ bg: rgb(l.bg), glow: rgb(l.glow) }));
/** how far the next sleeve has come over, n of the way to the next record */
const slid = (n: number) => inout(clamp((Math.abs(n) - 0.16) / 0.5));

function loadFace() {
  const face = Skia.Typeface.MakeFromData(Skia.Data.fromBytes(bytesOf(inter)));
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
const IDLE: Ui = { pl: -1, tr: 0, dir: 1, playing: true };/** what the frame loop sets on the sleeves: the sleeves subscribe, the loop tells them (the NitroUI views take it directly) */
type Shared = { p: number; at: number; prog: number; press: number; subs: Set<() => void> };
const flush = (sh: Shared) => sh.subs.forEach((f) => f());

function Clock({ k, store, ...rest }: { k: number; store: Store; left?: number; right?: number; top: number; color: string }) {
  const secs = useSyncExternalStore(store.sub, () => (store.ui.pl === k ? store.secs : 0));
  return <Text fontSize={15} fontWeight="semibold" color={rest.color} layout={{ position: 'absolute', top: rest.top, left: rest.left, right: rest.right }}>{mmss(secs)}</Text>;
}
/** a title that rolls over when it changes: the new one comes in from above (or below), the old one leaves the other way */
function Roll({ text, dir, size, color }: { text: string; dir: number; size: number; color: string }) {
  const h = size * 1.3, d = h * 0.6;
  const [st, setSt] = useState({ cur: text, prev: '', n: 0 });
  if (st.cur !== text) setSt({ cur: text, prev: st.cur, n: st.n + 1 });
  const cur = useRef<ViewRef>(null), prev = useRef<ViewRef>(null);
  useEffect(() => {
    const a = cur.current, b = prev.current;
    if (st.n === 0 || !a || !b) return;
    const from = dir > 0 ? -d : d;
    b.setTranslation(0, 0, 0); b.opacity = 1;
    a.setTranslation(0, from, 0); a.opacity = 0;
    a.animate(0.36, AnimationCurve.EaseOut, () => { a.setTranslation(0, 0, 0); a.opacity = 1; }).startAnimation();
    b.animate(0.26, AnimationCurve.EaseIn, () => { b.setTranslation(0, -from, 0); b.opacity = 0; }).startAnimation();
    const n = st.n, t = setTimeout(() => setSt((s) => (s.n === n ? { ...s, prev: '' } : s)), 300);
    return () => clearTimeout(t);
  }, [st.n]);                                                               // eslint-disable-line react-hooks/exhaustive-deps
  const row = { position: 'absolute', left: 0, right: 0, top: 0, height: h } as const;
  return (
    <View layout={{ height: h, overflow: 'hidden' }}>
      <View ref={cur} isUserInteractionEnabled={false} layout={row}><Text fontSize={size} lineHeight={h} fontWeight="bold" numberOfLines={1} color={color}>{st.cur}</Text></View>
      <View ref={prev} isUserInteractionEnabled={false} layout={row} style={{ opacity: 0 }}><Text fontSize={size} lineHeight={h} fontWeight="bold" numberOfLines={1} color={color}>{st.prev}</Text></View>
    </View>
  );
}
/** a play triangle: NitroUI has no shapes, so it is a glyph (text presentation, not the emoji one) */
const Triangle = ({ size, color, left }: { size: number; color: string; left?: boolean }) => (
  <View layout={{ width: size, height: size * 1.28, alignItems: 'center', justifyContent: 'center' }}>
    <Text fontSize={size * 1.4} lineHeight={size * 1.4} color={color} layout={{ width: size * 1.6 }} textAlign="center">{left ? '◀︎' : '▶︎'}</Text>
  </View>
);

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const FILL = { position: 'absolute', left: 0, top: 0, right: 0, bottom: 0 } as const;

const Sleeve = memo(function Sleeve({ k, L, store, sh, head }: { k: number; L: Layout; store: Store; sh: Shared; head: number }) {
  const ui = useSyncExternalStore(store.sub, useMemo(() => store.of(k), [store, k])), l = LISTS[k], on = ui.pl === k, next = LISTS[(k + 1) % N], { W, s } = L, { tr, playing } = ui;
  const page = useRef<ViewRef>(null), list = useRef<ViewRef>(null), record = useRef<ViewRef>(null), bar = useRef<ViewRef>(null), knob = useRef<ViewRef>(null);
  const b1 = useRef<ViewRef>(null), b2 = useRef<ViewRef>(null), b3 = useRef<ViewRef>(null), b5 = useRef<ViewRef>(null);
  const cache = useRef<Record<string, number>>({}).current, cur = useRef({ on, L, W });
  cur.current = { on, L, W };
  // what Reanimated's animated styles did: set from the shared values, and only what changed
  const apply = useRef(() => {
    const { on, L, W } = cur.current;
    const put = (key: string, v: number, f: () => void) => { if (cache[key] !== v) { cache[key] = v; f(); } };
    const f = ((((k - sh.at + N / 2) % N) + N) % N) - N / 2, p = sh.p, prog = on ? sh.prog : 0;
    const pg = page.current, ls = list.current, rc = record.current, br = bar.current, kn = knob.current;
    if (pg) { put('pgx', Math.round(f * W * 10), () => pg.setTranslation(f * W, 0, 0)); put('pgo', Math.abs(f) < 1 ? 1 : 0, () => { pg.opacity = Math.abs(f) < 1 ? 1 : 0; }); }
    if (ls) { const o = 1 - clamp01((p - 0.3) / 0.3); put('ls', Math.round(o * 500), () => { ls.opacity = o; }); }
    if (rc) { const o = clamp01((p - 0.52) / 0.34); put('rc', Math.round(o * 500), () => { rc.opacity = o; }); }
    // the progress bar is full width, scaled about its middle and shifted so that its left end stays put
    if (br) put('br', Math.round(prog * L.barW * 4), () => { br.setScale(Math.max(prog, 0.0001), 1, 1); br.setTranslation(-L.barW * (1 - prog) / 2, 0, 0); });
    if (kn) { const sc = sh.press === 4 ? 1.5 : 1; put('kn', Math.round(prog * L.barW * 4) * 10 + sc, () => { kn.setTranslation(L.barW * prog, 0, 0); kn.setScale(sc, sc, sc); }); }
    ([[1, b1], [2, b2], [3, b3], [5, b5]] as const).forEach(([id, r]) => { const v = r.current; if (v) put('b' + id, sh.press === id ? 1 : 0, () => { v.opacity = sh.press === id ? 0.45 : 1; }); });
  }).current;
  useEffect(() => { sh.subs.add(apply); return () => { sh.subs.delete(apply); }; }, [sh, apply]);
  useEffect(() => { apply(); });                                           // after every render (and on mount): what this render changed
  const mins = useMemo(() => Math.round(l.tracks.reduce((a, t) => a + t.secs, 0) / 60), [l]), at = (y: number) => L.y(y), btn = 27 * Math.min(1, s + 0.06);
  const ink = l.ink, ctr = { alignItems: 'center', justifyContent: 'center' } as const;
  const yTime = L.barY + 12 * s;
  return (
    <View ref={page} isUserInteractionEnabled={false} layout={FILL} style={{ opacity: k === 0 ? 1 : 0 }}>
      <View ref={list} isUserInteractionEnabled={false} layout={FILL}>
        <Text fontSize={60 * s} lineHeight={62 * s} fontWeight="bold" color={ink} layout={{ position: 'absolute', left: 26, top: at(98) }}>{l.name.join('\n')}</Text>
        <Text fontSize={18 * s} fontWeight="semibold" color={ink} layout={{ position: 'absolute', left: 28, top: at(229) }}>{l.by}</Text>
        <Text fontSize={16 * s} fontWeight="medium" color={ink} style={{ opacity: 0.75 }} layout={{ position: 'absolute', left: 28, top: at(254) }}>{`Side A, ${mins} minutes`}</Text>
      </View>
      <View ref={record} isUserInteractionEnabled={false} layout={FILL} style={{ opacity: 0 }}>
        <View ref={b5} layout={{ position: 'absolute', left: 0, right: 0, top: head + 6, alignItems: 'center' }}>
          <Text fontSize={17} fontWeight="semibold" color={ink}>Tracks  ⌄</Text>
        </View>
        <View layout={{ position: 'absolute', left: 28, right: 28, top: at(536) }}>
          <Roll text={l.tracks[tr].name} dir={ui.dir} size={34 * s} color={ink} />
          <Text fontSize={17 * s} fontWeight="semibold" color={ink} style={{ opacity: 0.8 }} layout={{ marginTop: 1 }}>{l.by}</Text>
        </View>
        <View layout={{ position: 'absolute', left: L.barX, top: L.barY - 1.5, width: L.barW, height: 3 }} style={{ background: ink, cornerRadius: 1.5, opacity: 0.28 }} />
        <View ref={bar} layout={{ position: 'absolute', left: L.barX, top: L.barY - 1.5, width: L.barW, height: 3 }} style={{ background: ink, cornerRadius: 1.5, scaleX: 0.0001 }} />
        <View ref={knob} layout={{ position: 'absolute', left: L.barX - 7, top: L.barY - 7, width: 14, height: 14 }} style={{ background: ink, cornerRadius: 7 }} />
        <Clock k={k} store={store} color={ink} left={L.barX} top={yTime} />
        <View layout={{ position: 'absolute', left: 0, right: 0, top: yTime, alignItems: 'center' }}>
          <Text fontSize={15} fontWeight="medium" color={ink}>{`${tr + 1} / ${NT}`}</Text>
        </View>
        <Text fontSize={15} fontWeight="semibold" color={ink} layout={{ position: 'absolute', right: L.barX, top: yTime }}>{mmss(l.tracks[tr].secs)}</Text>
        <View ref={b2} layout={{ position: 'absolute', left: L.cx - 34 * s, top: L.playY - 34 * s, width: 68 * s, height: 68 * s, ...ctr }} style={{ background: ink, cornerRadius: 34 * s }}>
          {playing
            ? <View layout={{ flexDirection: 'row', gap: 9 }}><View layout={{ width: 8, height: 27 }} style={{ background: l.bg, cornerRadius: 3 }} /><View layout={{ width: 8, height: 27 }} style={{ background: l.bg, cornerRadius: 3 }} /></View>
            : <View layout={{ marginLeft: 6 }}><Triangle size={25} color={l.bg} /></View>}
        </View>
        <View ref={b1} layout={{ position: 'absolute', left: L.cx - L.step - 30, top: L.playY - 30, width: 60, height: 60, flexDirection: 'row', ...ctr }}><View layout={{ width: 4, height: btn * 1.06 }} style={{ background: ink }} /><Triangle size={btn * 0.84} color={ink} left /></View>
        <View ref={b3} layout={{ position: 'absolute', left: L.cx + L.step - 30, top: L.playY - 30, width: 60, height: 60, flexDirection: 'row', ...ctr }}><Triangle size={btn * 0.84} color={ink} /><View layout={{ width: 4, height: btn * 1.06 }} style={{ background: ink }} /></View>
      </View>
      <View layout={{ position: 'absolute', left: 26, right: 26, top: L.next - 26 * s, height: 52 * s, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 11 * s }} style={{ background: next.bg, cornerRadius: 26 * s }}>
        <View layout={{ width: 34 * s, height: 34 * s, ...ctr }} style={{ background: next.label, cornerRadius: 17 * s }}><View layout={{ width: 6, height: 6 }} style={{ background: next.bg, cornerRadius: 3 }} /></View>
        <Text fontSize={18 * s} fontWeight="bold" color={next.ink} numberOfLines={1} layout={{ flex: 1, marginLeft: 13 }}>{next.name.join(' ')}</Text>
        <Text fontSize={26 * s} lineHeight={30 * s} fontWeight="semibold" color={next.ink} layout={{ marginRight: 8 }}>»</Text>
      </View>
    </View>
  );
});

export default function Groove({ width: W, height: H }: ExampleProps) {
  const ins = useSafeAreaInsets();
  const canvas = useRef<CanvasRef>(null);
  const cover = useRef<ViewRef>(null);
  const live = useRef<{ S: Player; wake: () => void } | null>(null);
  const [err, setErr] = useState('');
  const store = useRef(new Store()).current;
  const sh = useRef<Shared>({ p: 0, at: 0, prog: 0, press: 0, subs: new Set() }).current;
  const setPress = (v: number) => { if (sh.press !== v) { sh.press = v; flush(sh); } };
  const head = Math.max(ins.top, 12), foot = Math.max(ins.bottom, 14);
  const L = useMemo(() => layout(W, H, head, foot), [W, H, head, foot]);

  useEffect(() => {
    let alive = true, raf = 0, device: GPUDevice | null = null;
    const sound = new Sound();
    // iOS does not let a backgrounded app use the GPU (a frame submitted then loses the device): draw only while active
    const app = watchActive((a) => { if (!a) sound.hush(); });
    (async () => {
      try {
        const ctx = canvas.current?.getContext('webgpu');
        if (!ctx || !alive) return;
        const c = ctx.canvas;
        const pr = pixelScale(canvas.current!.pixelRatio(), W, H);
        c.width = Math.round(W * pr); c.height = Math.round(H * pr);
        const faces = new Faces(loadFace(), L.listW, L.rowH);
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
              if (!app.active) { setTimeout(again, 300); return; }
              try { await gpuUp(); } catch (e) { setErr('gpu rebuild: ' + String((e as Error)?.message ?? e)); }
            };
            setTimeout(again, 100);
          });
          ctx.configure({ device, format, alphaMode: 'opaque' });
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
          if (f === 'needle') { sound.play('needle'); haptics.impact(0); }
          else if (f === 'close') { sound.play('close'); haptics.impact(1); }
          else if (f === 'change') { sound.play('close'); haptics.impact(1); }
          else if (f === 'open') haptics.impact(0);
          else haptics.selection();
        };
        live.current = { S, wake: () => { stale = 3; } };
        const render = () => { if (!gpuOk) return; show(r.P, S, L); r.draw(ctx.getCurrentTexture()); ctx.present(); };
        const tell = () => {
          const dir = S.n < 0 ? -1 : 1, at = S.pl + (S.n !== 0 ? dir * slid(S.n) : 0), prog = clamp(S.time / S.track.secs);
          let moved = false;
          if (pTold !== S.p) { pTold = S.p; sh.p = S.p; moved = true; }
          if (atWas !== at) { atWas = at; sh.at = at; moved = true; }
          if (Math.abs(progWas - prog) > 0.0004 || (prog === 0 && progWas !== 0)) { progWas = prog; sh.prog = prog; moved = true; }
          if (moved) flush(sh);
          store.set({ pl: S.pl, tr: S.tr, dir: S.dir, playing: S.playing }, Math.floor(S.time));
        };
        let atWas = -1, progWas = -1, pTold = -1, pWas = -1, litWas = -1, secWas = -1, armWas = -1;
        render();
        if (cover.current) cover.current.opacity = 0;
        sound.load();
        let last = performance.now(), frames = 0;
        const meter = frameLog('groove');
        const loop = () => {
          if (!alive) return;
          const now = performance.now();
          if (!app.active) { last = now; stale = 2; raf = requestAnimationFrame(loop); return; }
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
          meter.frame(now, performance.now());
        };
        raf = requestAnimationFrame(loop);
      } catch (e) { setErr(String((e as Error)?.stack ?? e).slice(0, 400)); }
    })();
    return () => { alive = false; cancelAnimationFrame(raf); live.current = null; app.stop(); sound.release(); device?.destroy(); };
  }, [L, W, H]);                                                            // eslint-disable-line react-hooks/exhaustive-deps

  // on the record the finger turns it; beside it, up and down winds and unwinds the list, sideways brings the next record
  const g = useRef({ x: 0, y: 0, t: 0, moved: 0, zone: '' as '' | 'disc' | 'bar' | 'page', mode: '' as '' | 'p' | 'n', p0: 0, ang: 0, at: 0, v: 0 }).current;
  // the finger's last ~50 ms: its velocity (Gesture Handler gave it with each update)
  const trail = useRef<{ t: number; x: number; y: number }[]>([]).current;
  const velocity = (now: number, x: number, y: number): [number, number] => {
    trail.push({ t: now, x, y });
    while (trail.length > 2 && now - trail[0].t > 50) trail.shift();
    const a = trail[0], dt = (now - a.t) / 1000;
    return dt > 0.004 ? [(x - a.x) / dt, (y - a.y) / dt] : [0, 0];
  };
  const begin = (x: number, y: number) => {
    const l = live.current; if (!l) return;
    l.wake();                                                              // the first frame after a rest takes longer: better now than when it moves
    const S = l.S, rec = S.p > 0.98 && Math.abs(S.n) < 0.01, dx = x - L.cx, dy = y - L.cy;
    trail.length = 0; trail.push({ t: performance.now(), x, y });
    Object.assign(g, { x, y, t: performance.now(), moved: 0, mode: '', p0: S.p, at: performance.now(), v: 0, ang: Math.atan2(dy, dx) });
    g.zone = rec && Math.hypot(dx, dy) < L.r0 + 4 ? 'disc' : rec && Math.abs(y - L.barY) < 16 ? 'bar' : 'page';
    if (rec && Math.abs(y - L.playY) < 38) setPress(Math.abs(x - L.cx) < 42 ? 2 : Math.abs(x - L.cx - L.step) < 44 ? 3 : Math.abs(x - L.cx + L.step) < 44 ? 1 : 0);
    else if (rec && y < head + 36 && Math.abs(x - L.cx) < 70) setPress(5);
    if (g.zone === 'bar') { setPress(4); S.seek((x - L.barX) / L.barW); }
  };
  const update = (x: number, y: number) => {
    const l = live.current; if (!l) return;
    const S = l.S, dx = x - g.x, dy = y - g.y, now = performance.now(), dt = Math.max(0.004, (now - g.at) / 1000);
    const [vx, vy] = velocity(now, x, y);
    g.moved = Math.max(g.moved, Math.hypot(dx, dy));
    if (g.zone === 'bar') { S.seek((x - L.barX) / L.barW); l.wake(); return; }
    if (g.moved < 8) return;
    if (g.zone === 'disc') {
      const an = Math.atan2(y - L.cy, x - L.cx), da = wrapPi(an - g.ang);
      S.grab(); S.turn(da, dt); g.ang = an; g.at = now; l.wake(); return;
    }
    if (!g.mode) {
      const side = Math.abs(dx) > Math.abs(dy);
      if (side ? S.p > 0.02 && S.p < 0.98 : Math.abs(S.n) > 0.01) return;    // one at a time
      g.mode = side ? 'n' : 'p'; g.p0 = S.p + (side ? 0 : dy / (380 * L.s)); setPress(0);
    }
    g.at = now;
    if (g.mode === 'p') { S.dragP(g.p0 - dy / (380 * L.s)); g.v = -vy / (380 * L.s); } else { S.dragN(-dx / (W * 0.85)); g.v = -vx / (W * 0.85); }
    l.wake();
  };
  const finalize = (cancelled: boolean) => {
    const l = live.current; setPress(0); if (!l) return;
    const S = l.S, zone = g.zone; g.zone = ''; l.wake();
    S.letGo();
    if (zone === 'bar') return;
    if (g.moved >= 8) { if (g.mode === 'p') S.dropP(g.v, g.p0); else if (g.mode === 'n') S.dropN(g.v); return; }
    if (cancelled || performance.now() - g.t > 600) return;
    const { x, y } = g;
    if (Math.abs(y - L.next) < 28 * L.s) { S.change(1); return; }
    if (S.p < 0.02) { const i = Math.floor((y - L.rowY) / L.rowP + 0.5); if (i >= 0 && i < NT && x > L.listX && x < L.listX + L.listW) S.open(i); return; }
    if (S.p < 0.98 || Math.abs(S.n) > 0.01) return;
    if (y < head + 36 && Math.abs(x - L.cx) < 70) { S.back(); return; }
    if (zone === 'disc') { const r = Math.hypot(x - L.cx, y - L.cy); if (r > L.r1) S.pick(clamp(Math.floor((L.r0 - r) / L.wd), 0, NT - 1)); else S.toggle(); return; }
    if (Math.abs(y - L.playY) < 38) { if (Math.abs(x - L.cx) < 42) { S.toggle(); haptics.selection(); } else if (Math.abs(x - L.cx - L.step) < 44) S.next(); else if (Math.abs(x - L.cx + L.step) < 44) S.prev(); }
  };
  const onTouch = (phase: number, x: number, y: number) => {
    if (phase === 0) begin(x, y); else if (phase === 1) update(x, y); else finalize(phase === 3);
  };

  return (
    <View layout={{ flex: 1 }} style={{ background: LISTS[0].bg }}>
      <Canvas ref={canvas} layout={{ position: 'absolute', left: 0, top: 0, width: W, height: H }} onTouch={onTouch} />
      <View ref={cover} isUserInteractionEnabled={false} layout={FILL} style={{ background: LISTS[0].bg }} />
      {LISTS.map((l, k) => <Sleeve key={l.name[0]} k={k} L={L} store={store} sh={sh} head={head} />)}
      {err ? <Text fontSize={12} color="#B3261E" layout={{ position: 'absolute', left: 12, right: 12, bottom: 40 }}>{err}</Text> : null}
    </View>
  );
}
