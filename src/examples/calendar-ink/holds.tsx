// ② Holds that set or dry. The times offered to Mina sit on the week as wet ink. When her pick comes in (a banner,
// here after -autoplay milliseconds) and Book is tapped, that hold sets into a real meeting while the other two dry
// from their edges, leaving a faint ring for a moment.
import { useEffect, useMemo } from 'react';
import { StyleSheet } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import { Easing, useDerivedValue, useSharedValue, withTiming } from 'react-native-reanimated';
import { Canvas, Picture, createPicture } from 'react-native-skia';
import { G1, HOLDS, type Hold } from './data';
import { inkRect, shader } from './ink';
import {
  CAL, CW, F, P, PEOPLE, alphaDo, avatar, barBase, barDefault, barSummary, colX, eIO, eOut, ev, fillRR, inA, kit, lerp,
  mixHex, outA, rgba, seg, shadowRR, sstep, txt, unit, yOf, type K,
} from './kit';
import { drawTouch, fingerDown, fingerMove, fingerUp, weekScreen1, type Finger, type Stage } from './stage';

function holdRect(hd: Hold) { 'worklet'; return [colX(hd.d) + 2, yOf(G1, hd.s) + 1, CW - 4, (hd.e - hd.s) * G1.ph - 2]; }
const BOOK = { x: 298, dy: 19, w: 68, h: 32 };   // the button, from the banner's top
/** everything a frame shows: seconds since Book (-1 before), the banner coming in, Book held down, the finger */
type View = { T: number; bin: number; pressed: number; fx: number; fy: number; fa: number };
// later looks, drawn once under the page on the first frame (see the picture below): the banner with Book held
// down, the holds setting and drying, the summary coming in
const WARM: View[] = [
  { T: -1, bin: 1, pressed: 1, fx: 332, fy: 87, fa: 1 },
  { T: 0.6, bin: 1, pressed: 0, fx: 0, fy: 0, fa: 0 },
  { T: 1.3, bin: 1, pressed: 0, fx: 0, fy: 0, fa: 0 },
];

function holdLabel(k: K, r: number[]) {
  'worklet';
  const dc = mixHex(CAL.work, '#000000', 0.42);
  txt(k, 'Hold', r[0] + 7, r[1] + 15, F(650, 11), dc);
  txt(k, 'Intro · Mina', r[0] + 7, r[1] + 28, F(500, 10), rgba(dc, 0.72));
}

export default function Holds({ st }: { st: Stage }) {
  const { s, ppl, F: fonts, ink, touches, autoplay } = st;
  const bg = useMemo(() => createPicture((c) => weekScreen1(kit(c, fonts))), [fonts]);
  const bin = useSharedValue(0);       // the banner coming in, 0..1 (eased)
  const t = useSharedValue(-1);        // seconds since Book, -1 before
  const pressed = useSharedValue(0);
  const f: Finger = { x: useSharedValue(0), y: useSharedValue(0), a: useSharedValue(0) };

  // a timer rather than withDelay: a delayed animation still sets the value every frame while it waits, which would
  // redraw the screen (and the warm-up below) 60 times a second for nothing
  useEffect(() => {
    const id = setTimeout(() => { bin.value = withTiming(1, { duration: 360, easing: Easing.out(Easing.cubic) }); }, autoplay);
    return () => clearTimeout(id);
  }, [autoplay, bin]);

  const pan = usePanGesture({
    minDistance: 0,
    maxPointers: 1,
    onBegin: (e) => {
      'worklet';
      const x = e.x / s, y = e.y / s;
      fingerDown(f, x, y);
      const by = lerp(-90, 52, bin.value);
      pressed.value = t.value < 0 && bin.value > 0.95 && x >= BOOK.x - 6 && x <= BOOK.x + BOOK.w + 6 && y >= by + BOOK.dy - 6 && y <= by + BOOK.dy + BOOK.h + 6 ? 1 : 0;
    },
    onUpdate: (e) => { 'worklet'; fingerMove(f, e.x / s, e.y / s); },
    onFinalize: () => {
      'worklet';
      fingerUp(f);
      if (!pressed.value) return;
      pressed.value = 0;
      t.value = 0;
      t.value = withTiming(3.5, { duration: 3500, easing: Easing.linear });
    },
  });

  const frame = (k: K, v: View) => {
    'worklet';
    k.c.drawPicture(bg);
    const T = v.T;
    const kDry = T < 0 ? 0 : sstep(0.29, 1.55, T), kSet = T < 0 ? 0 : eOut(seg(T, 0.29, 0.99));
    const IND = unit(CAL.work);
    HOLDS.forEach((hd) => {
      const r = holdRect(hd);
      const kk = hd.pick ? 0 : kDry, set = hd.pick ? kSet : 0;
      if (set < 1) inkRect(k, shader(ink.holds, { rc: r, k: kk, setA: set, seed: hd.d * 17.3, ppl, ind: IND }), r[0] - 6, r[1] - 6, r[2] + 12, r[3] + 12);
      if (hd.pick) {
        ev(k, r[0], r[1], r[2], r[3], { c: CAL.work, title: 'Intro with Mina', time: '2:30', icon: 'video', people: ['MP'], a: kSet, ta: inA(kSet) });
        alphaDo(k, outA(kSet), () => holdLabel(k, r));
      } else alphaDo(k, 1 - seg(kDry, 0, 0.3), () => holdLabel(k, r));
    });
    // Mina's pick
    const by = lerp(-90, 52, v.bin) + (T < 0 ? 0 : lerp(0, -142, eIO(seg(T, 0.15, 0.43))));
    if (by > -88) {
      shadowRR(k, 10, by, 370, 70, 18, [40, 30, 18, 0.16], 24, 8);
      fillRR(k, 10, by, 370, 70, 18, P.surf);
      avatar(k, 42, by + 35, 17, PEOPLE.MP, 'MP');
      txt(k, 'Mina Park picked a time', 70, by + 31, F(600, 14.5), P.ink);
      txt(k, 'Thu, Dec 17 · 2:30 – 3:30 PM', 70, by + 50, F(400, 13), P.sec);
      fillRR(k, BOOK.x, by + BOOK.dy, BOOK.w, BOOK.h, 9, v.pressed ? '#3F3F46' : P.ink);
      txt(k, 'Book', BOOK.x + BOOK.w / 2, by + 40, F(600, 14.5), '#FFFFFF', 'center');
    }
    barBase(k);
    const sw = T < 0 ? 0 : seg(T, 1.15, 1.51);
    barDefault(k, outA(sw));
    barSummary(k, inA(sw), 'Booked Thu, Dec 17 · 2:30 PM', 'Holds on Tue and Wed released', null, 'Undo');
    drawTouch(k, v.fx, v.fy, v.fa, touches);
  };

  const pic = useDerivedValue(() => createPicture((c) => {
    const k = kit(c, fonts);
    c.save();
    c.scale(s, s);
    const v: View = { T: t.value, bin: bin.value, pressed: pressed.value, fx: f.x.value, fy: f.y.value, fa: f.a.value };
    // Before anything happens, the later looks are drawn too, under the page where they can't be seen, so the GPU
    // builds their pipelines (the banner's shadow, the inks) and glyphs at launch rather than mid-animation.
    if (v.T < 0 && v.bin === 0 && v.fa === 0) WARM.forEach((w) => frame(k, w));
    frame(k, v);
    c.restore();
  }));

  return (
    <GestureDetector gesture={pan}>
      <Canvas style={StyleSheet.absoluteFill}>
        <Picture picture={pic} />
      </Canvas>
    </GestureDetector>
  );
}
