// A local paper's article with key points that show where they come from. Tap Key points: a highlighter runs over
// three phrases in the story, and those phrases lift out of the text, highlight and all, to become the key points'
// three lines while the story moves down to make room. Tap a line and a copy of it goes back to its place in the
// story, and that phrase's highlight deepens for a moment.
//
// The key points are the story's own words: one phrase from each paragraph, the fact that paragraph turns on, short
// enough for one line. Quoting, not rewording, is what lets every line go back to the exact place it was said.
//
// The story and the flying phrases are Skia paragraphs, laid out once; the phrases' places come from the layout
// itself (getRectsForRange + line metrics), so a line lands exactly on its source on any screen width. A phrase is
// kept on one line of the story (if it would wrap, its line breaks just before it, as ragged-right text allows), so
// each one flies as a single line. Every frame is worked out on the UI thread from a few shared values; no React
// render happens while it moves (a tap on Key points renders this screen once, for VoiceOver's sake; the canvas is
// memoized and is not rendered again).
import { memo, useMemo, useRef, useState } from 'react';
import { Platform, Pressable, ScrollView, Settings, Share, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import Animated, {
  Easing, useAnimatedStyle, useDerivedValue, useReducedMotion, useSharedValue, withDelay, withSequence, withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import {
  Canvas, Group, Paragraph, Rect, RoundedRect, Skia, Text as SkText, matchFont, useFont, type SkParagraph,
} from 'react-native-skia';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon } from '../../shared/icons';

// The Millbrook Ledger (a made-up local paper): black ink, one red, warm greys
const PAPER = '#FFFFFF', INK = '#121212', BODY = '#1C1C1E', MUTED = '#706C66', HAIR = '#DCD8D1', RED = '#B3261E';
const HL = '#FFDF6B';                       // highlighter
// the nameplate's blackletter: Manufacturing Consent (SIL Open Font License, the licence is next to the file)
const MAST_FONT = require('./assets/ManufacturingConsent-Regular.ttf');
const PAPER_NAME = 'The Millbrook Ledger';
const HEADLINE = 'Downtown parks will stay open until 10 p.m. starting in March';

const SERIF = ['Charter', 'Georgia', 'Times New Roman', 'Noto Serif', 'serif'];
const SERIF_RN = Platform.OS === 'ios' ? 'Charter' : 'serif';   // the same face for React Native's own text
// Skia's own text: the system face ('System' matches nothing on Android)
const SANS = Platform.OS === 'ios' ? 'System' : 'sans-serif';
// -autoplay <ms> (iOS launch argument): open the key points that long after the screen opens, then tap the third
const AUTOPLAY = Platform.OS === 'ios' ? Number(Settings.get('autoplay') ?? 0) : 0;
const PHRASES = ['12 downtown parks open until 10 p.m.', '1,400 new lights along park paths', 'Winter hours won’t change'];
const PARAS = [
  'Starting March 1, the city of Millbrook will keep {0} instead of closing them at 6 p.m., the parks department said Tuesday. Residents had long complained that the early closing shut out anyone with a day job.',
  'Many residents worried about dark, empty paths after sunset. In response, crews will add {1}, and the city will double its night patrols.',
  '{2}: from December through February, when few people use them, the parks will still close at 6 p.m. Officials plan to review the program after a year before deciding whether to add more parks.',
];

// the page's end: who wrote it, and more from the section (headlines only)
const AUTHOR_NOTE = 'Nora Whitfield covers City Hall for The Millbrook Ledger.';
const MORE = [
  { title: 'Council weighs a second farmers market on Front Street', when: '2 hr ago' },
  { title: 'What the new budget means for your water bill', when: '5 hr ago' },
  { title: 'Elm Avenue library branch to reopen in January', when: 'Yesterday' },
];

const STORY_TEXT = PARAS.map((t) => t.replace(/\{(\d)\}/g, (_, j) => PHRASES[+j])).join('\n\n');
const NOTE = 'Quoted from the story. Tap a line to find it.';

const FS = 18, LH = 1.5;                    // body size and line height
const PAD = 20, NUM_X = 20, ROW_X = 42;
const ROW0 = 4, ROW_H = 33;                 // the key points' lines, from the top of the story's canvas
const NOTE_Y = ROW0 + 3 * ROW_H + 15;       // the note under them (baseline)
const SH = NOTE_Y + 21;                     // how far the story moves down when they open
const BODY_Y0 = 18;                         // the story's top, under the rule that closes the key points

/** The story's layout (some tens of milliseconds of paragraph building) is made once per screen width and kept: the
 *  screen is built again, fresh, each time it is closed, and the new one reuses it. */
let kept: { W: number; L: Lay } | null = null;
function prepareSummary(W: number): Lay {
  if (!kept || kept.W !== W) kept = { W, L: layout(W) };
  return kept.L;
}

/** one line's worth of a phrase: where it sits in the story (x, baseline), its width, where it goes in the
 *  key point's line (off), and its own paragraph to fly with */
type Piece = { x: number; base: number; w: number; off: number; before: number; p: SkParagraph };
type Src = { pieces: Piece[]; w: number };

export default function KeyPoints({ onBack }: { onBack?: () => void }) {
  const { width: W } = useWindowDimensions();
  const ins = useSafeAreaInsets();
  const reduce = useReducedMotion();

  const L = useMemo(() => prepareSummary(W), [W]);

  const sweep = useSharedValue(0);    // highlighter over the three phrases
  const open = useSharedValue(0);     // the key points, and the story moving down
  const fly = useSharedValue(0);      // the phrases on their way up
  const backI = useSharedValue(-1);   // a key point on its way back to the story
  const back = useSharedValue(0);
  const focus = useSharedValue(0);
  const chev = useSharedValue(0);     // the chevron: down (0) or up (1)
  const want = useRef(false);         // what the last tap on Key points asked for
  const [expanded, setExpanded] = useState(false);   // for VoiceOver: the header's state, and the lines
  const [saved, setSaved] = useState(false);

  const toggle = () => {
    want.current = !want.current;
    setExpanded(want.current);
    chev.value = withTiming(want.current ? 1 : 0, { duration: reduce ? 0 : 260, easing: Easing.out(Easing.cubic) });
    if (!want.current) {                                      // close
      open.value = withTiming(0, { duration: reduce ? 0 : 320, easing: Easing.out(Easing.cubic) });
      sweep.value = withTiming(0, { duration: reduce ? 0 : 260, easing: Easing.out(Easing.cubic) });
      fly.value = withDelay(reduce ? 0 : 330, withTiming(0, { duration: 0 }));
      focus.value = 0; backI.value = -1;
      return;
    }
    if (reduce) { sweep.value = 1; open.value = 1; fly.value = 1; return; }
    fly.value = 0; sweep.value = 0;
    sweep.value = withTiming(1, { duration: 300, easing: Easing.out(Easing.cubic) });
    open.value = withDelay(300, withTiming(1, { duration: 420, easing: Easing.out(Easing.cubic) }));
    fly.value = withDelay(320, withTiming(1, { duration: 500, easing: Easing.out(Easing.cubic) }));
  };
  const showSource = (i: number) => {
    if (open.value < 0.99 || fly.value < 0.99) return;
    backI.value = i;
    back.value = 0;
    back.value = withTiming(1, { duration: reduce ? 0 : 420, easing: Easing.out(Easing.cubic) });
    focus.value = withSequence(withDelay(reduce ? 0 : 300, withTiming(1, { duration: 160 })), withDelay(1200, withTiming(0, { duration: 380 })));
  };
  useMemo(() => {
    focus.value = withSequence(withDelay(0, withTiming(0, { duration: 0 })), withDelay(0, withTiming(0, { duration: 0 })));
    if (AUTOPLAY > 0) {
      setTimeout(toggle, AUTOPLAY);
      setTimeout(() => showSource(2), AUTOPLAY + 2300);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const share = () => { void Share.share({ message: `${HEADLINE} (${PAPER_NAME})` }); };

  const chevSt = useAnimatedStyle(() => ({ transform: [{ rotate: `${180 * chev.value}deg` }] }));
  // the story's canvas keeps room for the key points below the story; the page's end sits up in that room while they
  // are closed, and moves down with the story as they open
  const endSt = useAnimatedStyle(() => ({ transform: [{ translateY: SH * open.value }] }));

  return (
    <View style={styles.root}>
      <View style={{ height: ins.top }} />
      <View style={styles.nav}>
        <Pressable onPress={onBack} hitSlop={8} style={styles.navBtn} accessibilityRole="button" accessibilityLabel="Back">
          <Icon name="back" size={24} color={INK} weight={2.2} />
        </Pressable>
        <View pointerEvents="none" style={styles.mastBox}>
          <Masthead w={W - 2 * 100} />
        </View>
        <View style={styles.navRight}>
          <Pressable onPress={() => setSaved((s) => !s)} hitSlop={6} style={styles.navBtn} accessibilityRole="button"
            accessibilityLabel={saved ? 'Saved' : 'Save'} accessibilityState={{ selected: saved }}>
            <Icon name={saved ? 'bookmarkFill' : 'bookmark'} size={22} color={INK} weight={1.7} />
          </Pressable>
          <Pressable onPress={share} hitSlop={6} style={styles.navBtn} accessibilityRole="button" accessibilityLabel="Share">
            <Icon name="share" size={22} color={INK} weight={1.7} />
          </Pressable>
        </View>
      </View>
      <View style={styles.navRule} />
      <ScrollView contentContainerStyle={{ paddingBottom: ins.bottom + 24 + SH }} showsVerticalScrollIndicator={false}>
        <View style={styles.head}>
          <Text style={styles.kicker}>CITY HALL</Text>
          <Text style={styles.headline} accessibilityRole="header">{HEADLINE}</Text>
          <View style={styles.byline}>
            <Text style={styles.by}>By Nora Whitfield</Text>
            <Text style={styles.date}>Dec. 9, 2026 · 4 min read</Text>
          </View>
        </View>
        <View style={styles.kp}>
          <View style={styles.kpRule} />
          <Pressable onPress={toggle} hitSlop={{ left: PAD, right: PAD }} style={styles.kpHead} accessibilityRole="button"
            accessibilityLabel="Key points" accessibilityState={{ expanded }}
            accessibilityHint={expanded ? undefined : 'Shows three lines quoted from the story'}>
            <Text style={styles.kpTitle}>KEY POINTS</Text>
            <Animated.View style={chevSt}>
              <Icon name="down" size={15} color={INK} weight={2.8} />
            </Animated.View>
          </Pressable>
        </View>
        <View style={{ width: W, height: L.height }}>
          <Story W={W} L={L} sweep={sweep} open={open} fly={fly} backI={backI} back={back} focus={focus} />
          {[0, 1, 2].map((i) => (
            <Pressable key={i} onPress={() => showSource(i)} style={[styles.rowHit, { top: ROW0 + i * ROW_H - 3, height: ROW_H }]}
              accessibilityRole="button" accessibilityLabel={PHRASES[i]} accessibilityHint="Shows where it comes from in the story"
              accessibilityElementsHidden={!expanded} importantForAccessibility={expanded ? 'yes' : 'no-hide-descendants'} />
          ))}
          {/* the story is drawn, so VoiceOver gets its words here */}
          <View pointerEvents="none" accessible accessibilityLabel={STORY_TEXT}
            style={{ position: 'absolute', left: PAD, right: PAD, top: BODY_Y0 + (expanded ? SH : 0), height: L.bodyH }} />
        </View>
        <Animated.View style={[styles.end, { marginTop: -SH }, endSt]}>
          <Text style={styles.authorNote}>{AUTHOR_NOTE}</Text>
          <View style={styles.kpRule} />
          <Text style={[styles.kpTitle, styles.moreTitle]} accessibilityRole="header">MORE IN CITY HALL</Text>
          {MORE.map((m, i) => (
            <View key={m.title} style={[styles.more, i > 0 && styles.moreSep]}>
              <Text style={styles.moreHead}>{m.title}</Text>
              <Text style={styles.moreWhen}>{m.when}</Text>
            </View>
          ))}
        </Animated.View>
      </ScrollView>
    </View>
  );
}

/** the paper's name, set in its blackletter (drawn, since the font comes with the app's files, not the system) */
function Masthead({ w }: { w: number }) {
  const font = useFont(MAST_FONT, 23);
  const tw = font ? font.measureText(PAPER_NAME).width : 0;
  return (
    <Canvas style={{ width: w, height: 44 }} accessible accessibilityRole="header" accessibilityLabel={PAPER_NAME}>
      {font && <SkText text={PAPER_NAME} x={(w - tw) / 2} y={30} font={font} color={INK} />}
    </Canvas>
  );
}

/** the story laid out for this width: paragraphs, where each phrase sits, and the pieces that fly */
function layout(W: number) {
  const width = W - 2 * PAD;
  const style = (color: string) => ({ color: Skia.Color(color), fontFamilies: SERIF, fontSize: FS, heightMultiplier: LH, halfLeading: true });
  const para = (text: string, color = BODY, w = width): SkParagraph => {
    const b = Skia.ParagraphBuilder.Make({});
    b.pushStyle(style(color));
    b.addText(text);
    const p = b.build();
    p.layout(w);
    return p;
  };
  const whole = PHRASES.map((t) => para(t, BODY, 4000));      // each phrase on one line, as in the key points
  const paras: SkParagraph[] = [], tops: number[] = [], src: Src[] = [];
  let y = 0;
  PARAS.forEach((t, k) => {
    let text = t;
    const at: [number, number][] = [];
    for (let j = 0; j < 3; j++) {
      const i = text.indexOf('{' + j + '}');
      if (i >= 0) { text = text.slice(0, i) + PHRASES[j] + text.slice(i + 3); at.push([j, i]); }
    }
    let p = para(text);
    for (let pass = 0; pass < 3; pass++) {
      const lm = p.getLineMetrics();
      const lineOf = (c: number) => lm.findIndex((ln) => c >= ln.startIndex && c < ln.endIndex);
      const wrapped = at.find(([j, i]) => i > 0 && text[i - 1] === ' ' && lineOf(i) !== lineOf(i + PHRASES[j].length - 1));
      if (!wrapped) break;
      text = text.slice(0, wrapped[1] - 1) + '\n' + text.slice(wrapped[1]);
      p = para(text);
    }
    const lines = p.getLineMetrics();
    for (const [j, i] of at) {
      const n = PHRASES[j].length, pieces: Piece[] = [];
      let before = 0;
      for (const ln of lines) {
        let ps = Math.max(i, ln.startIndex), pe = Math.min(i + n, ln.endExcludingWhitespaces);
        while (ps < pe && text[ps] === ' ') ps++;
        while (pe > ps && text[pe - 1] === ' ') pe--;
        if (pe <= ps) continue;
        const r = p.getRectsForRange(ps, pe);
        const x0 = Math.min(...r.map((q) => q.x)), x1 = Math.max(...r.map((q) => q.x + q.width));
        const off = whole[j].getRectsForRange(ps - i, pe - i)[0]?.x ?? 0;
        pieces.push({ x: PAD + x0, base: y + ln.baseline, w: x1 - x0, off, before, p: para(text.slice(ps, pe), BODY, 4000) });
        before += x1 - x0;
      }
      src[j] = { pieces, w: before };
    }
    paras.push(p); tops.push(y);
    y += p.getHeight() + 14;
  });
  const chipBase = whole[0].getLineMetrics()[0].baseline;
  return { paras, tops, src, chipBase, bodyH: y, height: BODY_Y0 + SH + y + 8 };
}

type Lay = ReturnType<typeof layout>;

const Story = memo(StoryCanvas);   // its props never change, so it renders once

function StoryCanvas({ W, L, sweep, open, fly, backI, back, focus }: {
  W: number; L: Lay; sweep: SharedValue<number>; open: SharedValue<number>; fly: SharedValue<number>;
  backI: SharedValue<number>; back: SharedValue<number>; focus: SharedValue<number>;
}) {
  const F = useMemo(() => ({
    num: matchFont({ fontFamily: SANS, fontSize: 13, fontWeight: '700' }),
    note: matchFont({ fontFamily: SANS, fontSize: 13, fontWeight: '400' }),
  }), []);
  const shift = useDerivedValue(() => [{ translateY: BODY_Y0 + SH * open.value }]);
  const clip = useDerivedValue(() => Skia.XYWHRect(0, 0, W, Math.max(0.001, SH * open.value)));
  const dim = useDerivedValue(() => {
    const f = fly.value, b = back.value;
    // a line going back crosses other lines of the story on its way, so the story fades further for it
    return Math.max(f > 0 && f < 1 ? 0.5 * Math.sin(Math.PI * f) : 0, b > 0 && b < 1 && backI.value >= 0 ? 0.68 * Math.sin(Math.PI * b) : 0);
  });
  const rowBase = (j: number) => ROW0 + j * ROW_H + L.chipBase;
  // the lines in flight are drawn over everything; once landed they belong to the key points and close with them
  const chipClip = useDerivedValue(() => Skia.XYWHRect(0, 0, W, fly.value < 1 ? L.height : Math.max(0.001, SH * open.value)));

  return (
    <Canvas style={{ position: 'absolute', left: 0, top: 0, width: W, height: L.height }}>
      {/* First use of a kind of draw costs the GPU a shader build, which held a frame for 63-122 ms on the first
          Summarize (simulator, recording). So the kinds the animation adds are drawn once here, in a 2-point corner
          of the page, in its own color or at 1% alpha: nothing shows, and the builds happen while the screen is still. */}
      <Group clip={WARM_CLIP}>
        <RoundedRect x={-3} y={-3} width={12} height={12} r={3} color={HL} opacity={0.01} />
        <Rect x={0} y={0} width={4} height={4} color={PAPER} opacity={0.01} />
        <Rect x={0} y={0} width={4} height={4} color={PAPER} />
        <Group opacity={0.01}>
          <SkText text="123" x={0} y={10} font={F.num} color={RED} />
          <SkText text={NOTE} x={0} y={10} font={F.note} color={MUTED} />
        </Group>
      </Group>
      {/* the story: the rule that closes the key points, highlights under the text, then the text, then a veil that
          dims it while lines are in flight */}
      <Group transform={shift}>
        <Rect x={PAD} y={-BODY_Y0} width={W - 2 * PAD} height={StyleSheet.hairlineWidth} color={HAIR} />
        {L.src.map((s, j) => s.pieces.map((pc, k) => (
          <Highlight key={j + '-' + k} j={j} pc={pc} total={s.w} sweep={sweep} focus={focus} backI={backI} />
        )))}
        {L.paras.map((p, k) => <Paragraph key={k} paragraph={p} x={PAD} y={L.tops[k]} width={W - 2 * PAD} />)}
        {L.src.map((s, j) => s.pieces.map((pc, k) => (
          <Slot key={'s' + j + '-' + k} j={j} pc={pc} back={back} backI={backI} focus={focus} />
        )))}
        <Rect x={0} y={-4} width={W} height={L.bodyH + 8} color={PAPER} opacity={dim} />
      </Group>

      {/* the key points' numbers and note, uncovered as the story moves down */}
      <Group clip={clip}>
        {[0, 1, 2].map((j) => <SkText key={j} text={String(j + 1)} x={NUM_X} y={rowBase(j)} font={F.num} color={RED} />)}
        <SkText text={NOTE} x={ROW_X} y={NOTE_Y} font={F.note} color={MUTED} />
      </Group>

      {/* the phrases: from the story up into the key points, where they stay as its lines */}
      <Group clip={chipClip}>
        {L.src.map((s, j) => s.pieces.map((pc, k) => (
          <Chip key={j + '-' + k} pc={pc} L={L} open={open} fly={fly} rowBase={rowBase(j)} />
        )))}
      </Group>
      {/* a key point going back to its place in the story */}
      {L.src.map((s, j) => s.pieces.map((pc, k) => (
        <BackChip key={'b' + j + '-' + k} j={j} pc={pc} L={L} back={back} backI={backI} rowBase={rowBase(j)} />
      )))}
    </Canvas>
  );
}

const WARM_CLIP = Skia.XYWHRect(0, 0, 2, 2);
const OFF = -100000;   // where a piece waits when it is not shown (a paragraph ignores opacity, so it is moved away)

function Highlight({ j, pc, total, sweep, focus, backI }: {
  j: number; pc: Piece; total: number; sweep: SharedValue<number>; focus: SharedValue<number>; backI: SharedValue<number>;
}) {
  // one stroke of the highlighter along the whole phrase, across the line break if there is one
  const w = useDerivedValue(() => (pc.w + 6) * Math.min(1, Math.max(0, (sweep.value * total - pc.before) / pc.w)));
  const a = useDerivedValue(() => hlAlpha(j, backI.value, focus.value));
  return <RoundedRect x={pc.x - 3} y={pc.base - FS * 0.86} width={w} height={FS * 1.2} r={3} color={HL} opacity={a} />;
}

/** a phrase's highlight: even, until a key point is tapped; then its own deepens and the others fade */
function hlAlpha(j: number, tapped: number, focus: number) {
  'worklet';
  const base = 0.55;
  if (tapped < 0) return base;
  return base + ((tapped === j ? 1 : 0.16) - base) * focus;
}

/** While a key point flies back, its phrase's words step out of the story and leave the highlight, a slot to land
 *  in. The line lands exactly on it and the two swap in one frame, so there is never a doubled line. (A fade would
 *  need a layer, and the first layer held a frame for 145-190 ms on the simulator.) */
function Slot({ j, pc, back, backI, focus }: {
  j: number; pc: Piece; back: SharedValue<number>; backI: SharedValue<number>; focus: SharedValue<number>;
}) {
  const on = useDerivedValue(() => (backI.value === j && back.value > 0 && back.value < 1 ? 1 : 0));
  const a = useDerivedValue(() => hlAlpha(j, backI.value, focus.value));
  return (
    <Group opacity={on}>
      <Rect x={pc.x - 1} y={pc.base - FS * 0.9} width={pc.w + 1.5} height={FS * 1.26} color={PAPER} />
      <RoundedRect x={pc.x - 3} y={pc.base - FS * 0.86} width={pc.w + 6} height={FS * 1.2} r={3} color={HL} opacity={a} />
    </Group>
  );
}

function Chip({ pc, L, open, fly, rowBase }: { pc: Piece; L: Lay; open: SharedValue<number>; fly: SharedValue<number>; rowBase: number }) {
  const pos = useDerivedValue(() => {
    const e = fly.value;
    if (e <= 0) return [{ translateX: OFF }, { translateY: 0 }];
    const sx = pc.x, sy = BODY_Y0 + SH * open.value + pc.base;      // its place in the story, which is moving down
    const tx = ROW_X + pc.off;
    const x = sx + (tx - sx) * e;
    const y = sy + (rowBase - sy) * e - Math.sin(Math.PI * e) * 14;
    return [{ translateX: x }, { translateY: y - L.chipBase }];
  });
  const hl = useDerivedValue(() => 0.9 * (1 - fly.value));
  return (
    <Group transform={pos}>
      <RoundedRect x={-3} y={L.chipBase - FS * 0.86} width={pc.w + 6} height={FS * 1.2} r={3} color={HL} opacity={hl} />
      <Paragraph paragraph={pc.p} x={0} y={0} width={4000} />
    </Group>
  );
}

function BackChip({ j, pc, L, back, backI, rowBase }: { j: number; pc: Piece; L: Lay; back: SharedValue<number>; backI: SharedValue<number>; rowBase: number }) {
  const pos = useDerivedValue(() => {
    const e = back.value;
    if (backI.value !== j || e <= 0 || e >= 1) return [{ translateX: OFF }, { translateY: 0 }];
    const sx = ROW_X + pc.off;
    const tx = pc.x, ty = BODY_Y0 + SH + pc.base;
    const x = sx + (tx - sx) * e;
    const y = rowBase + (ty - rowBase) * e - Math.sin(Math.PI * e) * 14;
    return [{ translateX: x }, { translateY: y - L.chipBase }];
  });
  return (
    <Group transform={pos}>
      <Paragraph paragraph={pc.p} x={0} y={0} width={4000} />
    </Group>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: PAPER },
  nav: { height: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 6 },
  navBtn: { width: 40, height: 44, alignItems: 'center', justifyContent: 'center' },
  navRight: { flexDirection: 'row', alignItems: 'center' },
  mastBox: { position: 'absolute', left: 100, right: 100, top: 0, bottom: 0 },
  navRule: { height: StyleSheet.hairlineWidth, backgroundColor: HAIR },
  head: { paddingHorizontal: PAD, paddingTop: 18, paddingBottom: 22 },
  kicker: { fontSize: 12.5, fontWeight: '700', color: RED, letterSpacing: 1.2 },
  headline: { fontFamily: SERIF_RN, fontWeight: '900', fontSize: 29, lineHeight: 34, color: INK, marginTop: 8, letterSpacing: -0.2 },
  byline: { marginTop: 14, gap: 2 },
  by: { fontSize: 14, fontWeight: '600', color: INK },
  date: { fontSize: 13.5, color: MUTED },
  kp: { paddingHorizontal: PAD },
  kpRule: { height: 1.5, backgroundColor: INK },
  kpHead: { height: 46, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  kpTitle: { fontSize: 13, fontWeight: '700', color: INK, letterSpacing: 1.2 },
  rowHit: { position: 'absolute', left: 0, right: 0 },
  end: { paddingHorizontal: PAD },
  authorNote: { fontFamily: SERIF_RN, fontStyle: 'italic', fontSize: 15, lineHeight: 21, color: MUTED, marginBottom: 30 },
  moreTitle: { marginTop: 14, marginBottom: 2 },
  more: { paddingVertical: 14 },
  moreSep: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: HAIR },
  moreHead: { fontFamily: SERIF_RN, fontWeight: '700', fontSize: 18, lineHeight: 23, color: INK },
  moreWhen: { fontSize: 13, color: MUTED, marginTop: 5 },
});
