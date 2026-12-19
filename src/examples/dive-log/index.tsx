// Dive Log: one dive's detail page. The sea at the top replays the dive: a small pixel scuba diver (the Quaternius
// Universal Animation Library mannequin, CC0, in scuba gear; frames in diver-frames.ts) dives off a motorboat (Kenney
// "Watercraft Kit", CC0), splashes in, and swims the logged profile. Under it, the dive's page; the gas chart's 'now'
// follows the diver. Tap the sea or Replay to watch it again.
// Launch argument (simulator): -autoplay <ms>  how long after opening the dive starts (default 2100; the boat comes in
// over the 2 s before)
import { StatusBar } from 'expo-status-bar';
import { useMemo, useState } from 'react';
import { Platform, Settings, StyleSheet, View, useWindowDimensions } from 'react-native';
import Animated, { useAnimatedReaction, useAnimatedRef, useAnimatedStyle, useScrollOffset, useSharedValue } from 'react-native-reanimated';
import { Canvas, LinearGradient, Rect, useImage } from 'react-native-skia';
import { scheduleOnRN } from 'react-native-worklets';
import Dive from './dive';
import { HH } from './draw';
import { W0, makeFonts } from './kit';
import Page from './page';
import { C } from './ui';

const arg = (k: string) => (Platform.OS === 'ios' ? String(Settings.get(k) ?? '') : '');

export default function DiveLog({ onBack }: { onBack: () => void }) {
  const { width } = useWindowDimensions();
  const s = width / W0;
  const fonts = useMemo(() => makeFonts(), []);
  const diver = useImage(require('./assets/diver/diver-atlas-x4.png'));
  const boat = useImage(require('./assets/boat/speedboat-x4.png'));
  const I = useMemo(() => (diver && boat ? { diver, boat } : null), [diver, boat]);
  const nowT = useSharedValue(0), nowA = useSharedValue(0);
  // the status bar is dark over the sky and shallow water and light once deep water is under it; past the sea a band of the
  // page's colour sits behind it, so the page does not run under the clock (it comes in with the scroll, not on a timer)
  const ref = useAnimatedRef<Animated.ScrollView>();
  const off = useScrollOffset(ref);
  const [onSky, setOnSky] = useState(true);
  // the sea gets darker than the black/white contrast parity (relative luminance 0.18) below y 346 of the 390 frame
  // (measured on a sim frame, about 26 m); 32 pt is the middle of the status bar's text
  const dark = 346 * s - 32;
  useAnimatedReaction(() => off.value < dark, (sky, was) => { if (sky !== was) scheduleOnRN(setOnSky, sky); }, [dark]);
  const band = useAnimatedStyle(() => ({ opacity: Math.min(1, Math.max(0, (off.value - (HH - 70) * s) / (40 * s))) }));
  return (
    <View style={styles.root}>
      <StatusBar style={onSky ? 'dark' : 'light'} animated />
      <Animated.ScrollView ref={ref} scrollEventThrottle={16} showsVerticalScrollIndicator={false}>
        {/* above the page: the sky's colour, seen when the page is pulled down */}
        <View style={styles.above} />
        {I ? <Dive s={s} F={fonts} I={I} delay={Number(arg('autoplay') || 2100)} nowT={nowT} nowA={nowA} off={off} onBack={onBack} />
          : <View style={{ height: HH * s, backgroundColor: C.sky0 }} />}
        <Page width={width} nowT={nowT} nowA={nowA} />
      </Animated.ScrollView>
      <Animated.View pointerEvents="none" style={[styles.band, band]}>
        <Canvas style={StyleSheet.absoluteFill}>
          <Rect x={0} y={0} width={width} height={BAND}>
            <LinearGradient start={{ x: 0, y: 0 }} end={{ x: 0, y: BAND }} colors={[C.bg, C.bg, 'rgba(9, 23, 34, 0)']} positions={[0, 56 / BAND, 1]} />
          </Rect>
        </Canvas>
      </Animated.View>
    </View>
  );
}

/** the band behind the status bar: solid over it, fading out below */
const BAND = 76;
const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.bg },
  band: { position: 'absolute', left: 0, right: 0, top: 0, height: BAND },
  above: { position: 'absolute', left: 0, right: 0, top: -1000, height: 1000, backgroundColor: C.sky0 },
});
