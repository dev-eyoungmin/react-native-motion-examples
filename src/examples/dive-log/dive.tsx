// The sea at the top of the dive's page. It replays the dive: the boat comes in, the diver dives off it, the water
// splashes, and the diver swims the logged depth profile to the surface. Tap the sea (or Replay) to play it again.
// Everything moving runs on the UI thread: a Reanimated frame callback steps the simulation (sim.ts) at 120 Hz
// and records the frame as a Skia picture (draw.ts). It also tells the page where in the dive the diver is
// (nowT, seconds into the dive, and nowA, how much to show it), for the gas chart's 'now'.
// The first time the GPU meets a kind of drawing (a tinted, clipped sprite; the blurred spray layer; ...) it builds it,
// and on the simulator that held the screen still for 0.15-0.2 s at a time during the first dive after launch (never in a
// replay). So once, before anything moves, the whole dive is played through fast and drawn out of sight under the sky.
import { useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { useAnimatedStyle, useFrameCallback, useSharedValue, type SharedValue } from 'react-native-reanimated';
import { Canvas, Picture, Skia, createPicture, type SkPicture } from 'react-native-skia';
import { HH, drawScene, makeRes, roAlpha, type Images } from './draw';
import { W0, type Fonts } from './kit';
import { pathAt } from './profile';
import { DT, makeWorld, step, type World } from './sim';
import { C, Sym } from './ui';

type Props = {
  s: number; F: Fonts; I: Images; delay: number; nowT: SharedValue<number>; nowA: SharedValue<number>;
  /** how far the page is scrolled: the buttons and the readout fade out before they reach the status bar */
  off: SharedValue<number>;
  onBack: () => void;
};

/** frames of the run-through before the dive: the first ones 0.1 s of the dive each (around the entry), then 0.5 s each */
const WARM = 48, WARM_FINE = 24;

export default function Dive({ s, F, I, delay, nowT, nowA, off, onBack }: Props) {
  const R = useMemo(() => makeRes(F, I), [F, I]);
  const world = useSharedValue<World | null>(null);
  const stamp = useSharedValue(0);
  const pic = useSharedValue<SkPicture>(createPicture(() => {}));
  const d0 = delay / 1000;
  const err = useSharedValue('');
  const ghost = useSharedValue<World | null>(null);
  const warmLeft = useSharedValue(WARM);

  useFrameCallback((fi) => {
    'worklet';
    if (err.value) return;
    try {
    let W = world.value;
    if (W === null || W.stamp !== stamp.value) {
      W = makeWorld(stamp.value, stamp.value === 0 ? d0 : 2.1);
      world.value = W;
    }
    const w: World = W;
    const now = fi.timestamp / 1000;
    let g: World | null = null;
    if (warmLeft.value > 0) {
      // the run-through; the real dive waits until it is done
      g = ghost.value;
      if (g === null) { g = makeWorld(-1, 0); ghost.value = g; }
      const n = WARM - warmLeft.value < WARM_FINE ? 12 : 60;
      for (let i = 0; i < n; i++) step(g, DT);
      warmLeft.value = warmLeft.value - 1;
      if (warmLeft.value === 0) ghost.value = null;
      w.last = now;
      step(w, 0); // no time passes, but the diver is put on the boat (still out of sight) rather than where it starts
    } else {
      if (w.last < 0) w.last = now;
      w.acc += Math.min(now - w.last, 0.05);
      w.last = now;
      while (w.acc >= DT) { step(w, DT); w.acc -= DT; }
    }
    // record the frame; the recorder is freed at once, and the picture two frames back (no longer on the canvas) too,
    // rather than leaving them for the garbage collector to free in a pile
    const rec = Skia.PictureRecorder();
    const c = rec.beginRecording({ x: 0, y: 0, width: W0 * s, height: HH * s });
    c.save();
    c.scale(s, s);
    if (g !== null) drawScene(c, g, R, 0); // under the sky: the real frame's sky covers it
    drawScene(c, w, R, 1 - Math.min(1, Math.max(0, (off.value - 40 * s) / (36 * s))));
    c.restore();
    const next = rec.finishRecordingAsPicture();
    rec.dispose();
    const old = w.pics.length > 1 ? w.pics[1] : null;
    w.pics = w.pics.length > 0 ? [next, w.pics[0]] : [next];
    pic.value = next;
    if (old) old.dispose();
    // where in the dive the diver is, for the gas chart
    const a = roAlpha(w);
    if (a !== nowA.value) nowA.value = a;
    if (a > 0) { const t = pathAt(w.u)[2]; if (t !== nowT.value) nowT.value = t; }
    } catch (e) {
      // a worklet error would close the app; show it instead
      const m = `${(e as Error)?.message ?? e}\n${(e as Error)?.stack ?? ''}`;
      err.value = m;
      pic.value = createPicture((c) => {
        const p = Skia.Paint();
        p.setColor(Skia.Color('#C00000'));
        const f = R.F[0];
        f.setSize(13);
        const lines = m.split('\n').flatMap((l) => (l.match(/.{1,44}/g) ?? ['']));
        lines.slice(0, 40).forEach((l, i) => c.drawText(l, 12, 120 + i * 17, p, f));
      });
    }
  });

  const replay = () => { stamp.value = stamp.value + 1; };
  const top = useAnimatedStyle(() => ({ opacity: 1 - Math.min(1, Math.max(0, (off.value - 4 * s) / (32 * s))) }));
  // the buttons over the sky are laid out in the 390-point frame like the sea, so they keep their place on it
  const z = (n: number) => n * s;
  const btn = { position: 'absolute' as const, top: z(58), width: z(36), height: z(36), borderRadius: z(18), backgroundColor: 'rgba(255, 255, 255, 0.58)', alignItems: 'center' as const, justifyContent: 'center' as const };
  return (
    <View style={{ width: W0 * s, height: HH * s, backgroundColor: C.sky0 }}>
      <Canvas style={StyleSheet.absoluteFill}>
        <Picture picture={pic} />
      </Canvas>
      <Pressable accessibilityLabel="Replay dive" style={StyleSheet.absoluteFill} onPress={replay} />
      <Animated.View style={[StyleSheet.absoluteFill, top]} pointerEvents="box-none">
      <Pressable onPress={onBack} hitSlop={z(6)} style={[btn, { left: z(16) }]} accessibilityRole="button" accessibilityLabel="Back">
        <Sym name="chevron.backward" w={z(13)} h={z(18)} color={C.dark} weight="semibold" style={{ marginLeft: z(-2) }} />
      </Pressable>
      <View style={[btn, { right: z(60) }]} accessibilityRole="button" accessibilityLabel="Share">
        <Sym name="square.and.arrow.up" w={z(20)} h={z(24)} color={C.dark} weight="semibold" style={{ marginTop: z(-3) }} />
      </View>
      <View style={[btn, { right: z(16) }]} accessibilityRole="button" accessibilityLabel="More">
        <Sym name="ellipsis" w={z(19)} h={z(7)} color={C.dark} weight="semibold" />
      </View>
      </Animated.View>
      <Pressable onPress={replay} hitSlop={z(10)} accessibilityLabel="Replay"
        style={{ position: 'absolute', left: z(16), top: z(400), height: z(16), flexDirection: 'row', alignItems: 'center', gap: z(5) }}>
        <Sym name="arrow.counterclockwise" w={z(14)} h={z(16)} color={C.acc} weight="semibold" />
        <Text style={{ color: C.acc, fontSize: z(13), fontWeight: '600', letterSpacing: z(-0.08) }}>Replay</Text>
      </Pressable>
    </View>
  );
}
