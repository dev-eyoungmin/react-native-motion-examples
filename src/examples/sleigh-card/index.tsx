// Sleigh Card: type your name and press done: it is lettered in gold ink on a black metal card, and as the pen writes,
// gold fills in the reindeer and the sleigh pressed into the card. Then the team comes alive one piece at a time, the
// lead pulls the others off the card at a gallop (Muybridge's elk, 1887), they fly off past the moon, come back, land
// and settle into the card again, the lead with a red nose it did not have before.
// Skia draws the page, the card's foil artwork, every nib stamp of the pen and the team (src/teamArt.ts) straight into
// WebGPU textures on the device both share; TypeGPU/WebGPU render the card, the ink and lay the team over the screen;
// Reanimated runs the field's focus animation.
// The screen is laid out for the 440 x 956 pt iPhone 18 Pro Max (consts.ts); on other phones the whole of it is
// scaled to fit, and the GPU canvas is drawn at the phone's own pixels.
import { useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import { AppState, Keyboard, PixelRatio, Platform, Pressable, Settings, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native';
import { Canvas as GpuCanvas, importDevice, type CanvasRef } from 'react-native-webgpu';
import { Canvas, Picture, Skia, createPicture } from 'react-native-skia';
import Animated, { Easing, interpolateColor, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { StatusBar } from 'expo-status-bar';
import * as Haptics from 'expo-haptics';
import { BACKDROP_SKSL, Pen, drawFoil, drawInto } from './art';
import { BG, CAMZ, CARD, GOLD_UI, HOME, INK_UI, MM, NOSE_R, OBJ_H, OBJ_W } from './consts';
import { GLYPHS } from './glyphs';
import { FLAKE_FLOATS, Gpu, MAX_FLAKES } from './gpu';
import { TRAIL_N, UNI_FLOATS } from './shaders';
import { buildWriting, stampsBetween } from './strokes';
import { makeTeam, teamAt, type TeamState } from './team';
import { TeamPainter, teamLayout } from './teamArt';
import { DRY, Writer } from './writer';

const ios = Platform.OS === 'ios';
const arg = (k: string) => (ios ? Settings.get(k) : undefined);
const SHOW_HUD = !!arg('hud');                 // -hud 1: frame times and the keyboard's top on screen
const AUTO = !!arg('auto');                    // -auto 1: the app types the name and presses done by itself
const DEMO = Number(arg('demo') || 0);         // -demo N: one 1/60 s step every N screen frames (busy Mac: no stutter)
const NAME = String(arg('name') || 'Mina Kim');
const PLATE = !!arg('plate');                  // -plate 1: the card without the team (a still to draw new artwork over)
const MAXLEN = 20;

// the design's screen (pt); the stage is scaled by S to fit the phone
const DW = 440, DH = 956;

export default function SleighCard(_: { onBack: () => void }) {
  const win = useWindowDimensions();
  const S = Math.min(win.width / DW, win.height / DH);
  return (
    <View style={styles.root}>
      <StatusBar style="light" />
      <View style={[styles.stage, { left: (win.width - DW) / 2, top: (win.height - DH) / 2, transform: [{ scale: S }] }]}>
        <CardScreen S={S} />
      </View>
    </View>
  );
}

// the page under everything: backdrop, step 2 of 3
function Backdrop({ W, H }: { W: number; H: number }) {
  const pic = useMemo(() => createPicture((c) => {
    const eff = Skia.RuntimeEffect.Make(BACKDROP_SKSL);
    const bg = Skia.Paint();
    if (eff) bg.setShader(eff.makeShader([CARD.x, CARD.y, CARD.w, CARD.h, W, H])); else bg.setColor(Skia.Color(BG));
    c.drawRect(Skia.XYWHRect(0, 0, W, H), bg);
    for (let i = 0; i < 3; i++) {
      const f = Skia.Paint(); f.setAntiAlias(true); f.setColor(Skia.Color(i < 2 ? 'rgba(255,255,255,0.9)' : 'rgba(255,255,255,0.2)'));
      c.drawRRect(Skia.RRectXY(Skia.XYWHRect(164 + i * 39, 77, 34, 3), 1.5, 1.5), f);
    }
  }, { width: W, height: H }), [W, H]);
  return <Canvas style={StyleSheet.absoluteFill}><Picture picture={pic} /></Canvas>;
}

// RN text sits by its top; the design gives baselines. SF Pro's ascender is 0.952 em.
const top = (baseline: number, size: number) => baseline - 0.952 * size;

type IO = { done(t: string): void };   // the name is written on the card only once it is confirmed (the keyboard's done key)

function CardScreen({ S }: { S: number }) {
  const W = DW, H = DH;
  const gpuView = useRef<CanvasRef>(null);
  const input = useRef<ComponentRef<typeof TextInput>>(null);
  const io = useRef<IO | null>(null);
  const [name, setName] = useState('');
  const [err, setErr] = useState('');
  const [hud, setHud] = useState('');
  const kbTop = useRef(0);
  const focus = useSharedValue(0);

  useEffect(() => {
    const s = Keyboard.addListener('keyboardDidShow', (e) => { kbTop.current = e.endCoordinates.screenY; });
    return () => s.remove();
  }, []);

  useEffect(() => {
    let alive = true, raf = 0, active = AppState.currentState === 'active';
    const sub = AppState.addEventListener('change', (s) => { active = s === 'active'; });
    (async () => {
      try {
        let ctx = gpuView.current?.getContext('webgpu');
        for (let i = 0; i < 40 && !ctx && alive; i++) { await new Promise((r) => setTimeout(r, 50)); ctx = gpuView.current?.getContext('webgpu'); }
        if (!ctx || !alive) return;
        const pr = PixelRatio.get() * S;   // device pixels per design point
        const cnv = ctx.canvas as unknown as { width: number; height: number };
        cnv.width = Math.round(W * pr); cnv.height = Math.round(H * pr);
        // one device for Skia and WebGPU: what Skia draws into a texture, the shaders read without a copy
        const device = importDevice(Skia.getNativeDevice());
        device.addEventListener?.('uncapturederror', (ev: Event) => {
          const m = (ev as unknown as { error?: { message?: string } }).error?.message ?? String(ev);
          setErr((e) => (e ? e : m.slice(0, 600)));
        });
        const format = navigator.gpu.getPreferredCanvasFormat();
        ctx.configure({ device, format, alphaMode: 'premultiplied' });
        const gpu = new Gpu(device, format, [cnv.width, cnv.height]);
        drawInto(gpu.foil, drawFoil);
        const pen = new Pen(gpu.inkRaw);
        { // warm-up: the first letter must not wait while the GPU sets up the pen's drawing (it did, ~0.3 s)
          const w0 = buildWriting('Mina', new Set()), st: number[] = [];
          stampsBetween(w0, -1, w0.L, st); pen.stamp(st); pen.clear();
        }
        gpu.blurInk();
        // the gold team: Skia draws it into gpu.team whenever it changes, the card shader lays it over the screen
        const layout = teamLayout(W, H);
        const team = makeTeam(layout);
        const painter = new TeamPainter(team, layout);
        const teamSurf = Skia.Surface.MakeFromGPUTexture(gpu.team as never);
        const paintTeam = (st: TeamState) => {
          const c = teamSurf.getCanvas();
          c.clear(Skia.Color('transparent'));
          if (!PLATE) { c.save(); c.scale(pr, pr); painter.draw(c, st); c.restore(); }
          teamSurf.flush();
        };
        // warm-up: every kind of drawing the run needs (shadows blurred at each height, gradients, the nose light), so
        // the GPU pipelines are made now and not while the team is in the air
        for (let t = 0; t < team.end; t += 0.2) paintTeam(teamAt(team, t));
        paintTeam(teamAt(team, -1, 0.5));
        let drawnT = NaN, drawnGild = NaN;

        const U = new Float32Array(UNI_FLOATS);
        const trail = new Float32Array(TRAIL_N * 4);
        const fl = new Float32Array(MAX_FLAKES * FLAKE_FLOATS);
        const writer = new Writer();
        let flight0 = -1, doneReq = false, hadRun = false, prevFt = -1;
        io.current = { done: (t) => { if (t.trim()) { writer.setText(t); doneReq = true; } } };

        // -auto: the name typed at a person's pace, then done
        const script: [number, string][] = [];
        if (AUTO) { let t = 1.2; const gaps = [0, 0.26, 0.21, 0.24, 0.3, 0.27, 0.22, 0.2, 0.25, 0.23]; for (let i = 1; i <= NAME.length; i++) { t += gaps[i - 1] ?? 0.24; script.push([t, NAME.slice(0, i)]); } script.push([t + 0.75, '\n']); }
        let si = 0;

        let last = performance.now(), clock = 0, lastStep = -1e9, frames = 0;
        const F_ = { n: 0, dt: 0, worst: 0, at: last, drawn: 0 };
        const frame = () => {
          const now = performance.now();
          const raw = now - last; last = now;
          let dt = Math.min(0.05, raw / 1000);
          if (DEMO) { if (now - lastStep < (DEMO * 1000) / 60 - 4) return; lastStep = now; dt = 1 / 60; }
          clock += dt;
          while (si < script.length && clock >= script[si][0]) {
            const s = script[si++][1];
            if (s === '\n') { input.current?.blur(); writer.setText(NAME); doneReq = true; } else { setName(s); }
          }
          // the pen; what it drew this frame goes into the ink texture (Skia), then gets its little blur (WebGPU)
          writer.step(dt, clock);
          const ink = writer.take();
          if (ink.clear) pen.clear();
          if (ink.stamps.length) pen.stamp(ink.stamps);
          const inkChanged = ink.clear || ink.stamps.length > 0;
          if (inkChanged) gpu.blurInk();
          // the team sets off once the pen has finished the name (the gold has gone on with it)
          if (doneReq && flight0 < 0 && writer.finished && writer.text.trim().length > 0 && !PLATE) { doneReq = false; flight0 = clock + 0.1; }
          const ft = flight0 < 0 ? -1 : clock - flight0;
          if (prevFt < 0.5 && ft >= 0.5) void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);                  // the lead comes alive
          if (prevFt < team.tStop && ft >= team.tStop) void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Soft);   // home again
          prevFt = ft;
          if (flight0 >= 0 && ft > team.end) { flight0 = -1; hadRun = true; }
          // before the first run the gold follows the pen; after it the team stays gold, red nose and all
          const tt = flight0 >= 0 ? ft : hadRun ? team.end : -1;
          const gild = flight0 >= 0 || hadRun ? 1 : writer.w.L > 0 ? Math.min(1, writer.v / writer.w.L) : 0;
          const teamChanged = tt !== drawnT || gild !== drawnGild;
          const wet = writer.fillTrail(trail, clock);

          if (SHOW_HUD) {
            F_.n++; F_.dt += raw; F_.worst = Math.max(F_.worst, raw);
            if (now - F_.at > 500) {
              setHud(`${(1000 / (F_.dt / F_.n)).toFixed(0)} fps · worst ${F_.worst.toFixed(0)} ms · drawn ${F_.drawn}/${F_.n} · kb ${kbTop.current.toFixed(0)} · ft ${ft.toFixed(2)} · gild ${gild.toFixed(2)}`);
              F_.n = 0; F_.dt = 0; F_.worst = 0; F_.drawn = 0; F_.at = now;
            }
          }
          // nothing moves: keep the last frame
          const busy = ft >= 0 || inkChanged || wet || writer.down > 0 || writer.writing || frames < 3 || teamChanged;
          if (!busy) return;
          frames++; F_.drawn++;
          if (teamChanged) { paintTeam(teamAt(team, tt, gild)); drawnT = tt; drawnGild = gild; }
          // the card's own one-piece sleigh (foil, impression, nose, charm) stays off: the team draws its own
          U.set([W, H, pr, clock], 0);
          U.set([CARD.x, CARD.y, CARD.w, CARD.h], 4);
          U.set([CAMZ, 0, 0, 0], 8);
          U.set([HOME.x, HOME.y, 0, 1], 12);
          U.set([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0], 16);
          U.set([OBJ_W, OBJ_H, 0, 0], 28);
          U.set([HOME.x, HOME.y, HOME.rot, 0], 32);
          U.set([0.97, 0.33, DRY, 0], 36);
          U.set([0, 0, 0, 0], 40);
          U.set([CARD.x + writer.tip[0] * MM, CARD.y + writer.tip[1] * MM, writer.down, 0], 44);
          U.set([0, 0, NOSE_R * OBJ_W, 0], 48);
          U.set([0, 0, wet ? 1 : 0, 0], 52);
          U.set(trail, 56);
          gpu.draw(ctx!.getCurrentTexture(), U, fl, 0);
          (ctx as { present?: () => void }).present?.();
        };
        const loop = () => {
          if (!alive) return;
          raf = requestAnimationFrame(loop);
          if (!active) { last = performance.now(); return; }
          try { frame(); } catch (e) { setErr(String((e as Error)?.stack ?? e).slice(0, 800)); alive = false; }
        };
        raf = requestAnimationFrame(loop);
      } catch (e) { setErr(String((e as Error)?.stack ?? e).slice(0, 800)); }
    })();
    return () => { alive = false; cancelAnimationFrame(raf); sub.remove(); io.current = null; };
  }, [W, H, S]);

  const onChange = (t: string) => {
    const f = [...t].filter((ch) => ch === ' ' || GLYPHS[ch]).join('').replace(/^ +/, '').replace(/ {2,}/g, ' ').slice(0, MAXLEN);
    setName(f);
  };
  const fieldStyle = useAnimatedStyle(() => ({ borderColor: interpolateColor(focus.value, [0, 1], ['rgba(211,180,122,0)', 'rgba(211,180,122,0.75)']) }));
  const helperStyle = useAnimatedStyle(() => ({ opacity: 1 - focus.value }));   // under the keyboard while typing
  const ease = { duration: 180, easing: Easing.out(Easing.cubic) };

  return (
    <View style={StyleSheet.absoluteFill}>
      <Backdrop W={W} H={H} />
      <Text style={styles.title}>Add your name</Text>
      <Text style={styles.sub}>We’ll letter it in gold ink.</Text>
      <Animated.View style={[styles.field, fieldStyle]}>
        <Text style={styles.label}>Lettering</Text>
        <TextInput
          ref={input}
          style={styles.value}
          value={name}
          onChangeText={onChange}
          onFocus={() => { focus.value = withTiming(1, ease); }}
          onBlur={() => { focus.value = withTiming(0, ease); }}
          onSubmitEditing={() => io.current?.done(name)}
          autoFocus
          autoCapitalize="words"
          autoCorrect={false}
          spellCheck={false}
          autoComplete="off"
          textContentType="none"
          keyboardAppearance="dark"
          keyboardType="ascii-capable"
          returnKeyType="done"
          enablesReturnKeyAutomatically
          maxLength={MAXLEN}
          selectionColor={GOLD_UI}
          cursorColor={GOLD_UI}
        />
        <Text style={styles.count}>{`${name.length}/${MAXLEN}`}</Text>
      </Animated.View>
      <Animated.Text style={[styles.helper, helperStyle]}>Your legal name stays on the back of the card.</Animated.Text>
      <Pressable style={({ pressed }) => [styles.cta, pressed && { opacity: 0.85 }]} onPress={() => void Haptics.selectionAsync()}>
        <Text style={styles.ctaText}>Continue</Text>
      </Pressable>
      <View style={StyleSheet.absoluteFill} pointerEvents="none">
        <GpuCanvas ref={gpuView} style={StyleSheet.absoluteFill} />
      </View>
      {err ? <Text style={styles.err}>{err}</Text> : null}
      {hud ? <Text style={styles.hud}>{hud}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: BG, overflow: 'hidden' },
  stage: { position: 'absolute', width: DW, height: DH },
  title: { position: 'absolute', left: 23, top: top(180, 34), fontSize: 34, fontWeight: '700', letterSpacing: 0.37, color: INK_UI },
  sub: { position: 'absolute', left: 24, top: top(208, 16), fontSize: 16, color: 'rgba(235,235,240,0.6)' },
  field: { position: 'absolute', left: 24, top: 558, width: 392, height: 56, borderRadius: 14, borderWidth: 1, backgroundColor: 'rgba(255,255,255,0.07)' },
  label: { position: 'absolute', left: 15, top: top(577, 12) - 559, fontSize: 12, fontWeight: '500', color: 'rgba(235,235,245,0.5)' },
  value: { position: 'absolute', left: 15, right: 64, top: top(601, 18) - 559, height: 22, padding: 0, fontSize: 18, fontWeight: '500', color: '#FFFFFF' },
  count: { position: 'absolute', right: 15, top: top(601, 13) - 559, fontSize: 13, color: 'rgba(235,235,245,0.38)', fontVariant: ['tabular-nums'] },
  helper: { position: 'absolute', left: 24, top: top(641, 13), fontSize: 13, color: 'rgba(235,235,245,0.42)' },
  cta: { position: 'absolute', left: 24, top: 860, width: 392, height: 56, borderRadius: 16, backgroundColor: INK_UI, alignItems: 'center', justifyContent: 'center' },
  ctaText: { fontSize: 17, fontWeight: '600', color: BG },
  hud: { position: 'absolute', left: 12, top: 100, color: '#9fffa0', fontSize: 11, backgroundColor: '#000000b0' },
  err: { position: 'absolute', left: 12, right: 12, top: 120, color: '#ffffff', fontSize: 10, backgroundColor: '#000000c0' },
});
