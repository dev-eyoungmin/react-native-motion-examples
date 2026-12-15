// Calendar Ink: four ideas for a week calendar, each its own screen. React Native Skia draws the calendar and its ink
// (ink.ts: three runtime shaders, each a distance field), Reanimated runs the touches and the timing on the UI thread.
//   Lasso  draw a loop over the days: it shrinks into the free times inside it
//   Holds  the times offered to someone sit as wet ink; their pick sets into a meeting, the others dry off
//   Brush  paint a routine across the week: it settles into a block on every free day and repeats weekly
//   Lens   drag an event and hold still: the time under the finger stretches threefold, to 5-minute steps
// Every screen is drawn in a 390 x 844 point frame (kit.ts) scaled to the screen's width. All people and events are
// made up. Launch arguments (iOS simulator): -touches 1 draws the finger, for recordings; -autoplay <ms> is when the
// pick comes in on Holds (1500 by default).
import { useMemo, type ComponentType } from 'react';
import { PixelRatio, Platform, Pressable, Settings, StyleSheet, View, useWindowDimensions } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import Brush from './brush';
import Holds from './holds';
import Lasso from './lasso';
import Lens from './lens';
import { makeInk } from './ink';
import { BACK, P, W0, makeFonts } from './kit';
import type { Stage } from './stage';

const arg = (k: string) => (Platform.OS === 'ios' ? String(Settings.get(k) ?? '') : '');

function screen(Scene: ComponentType<{ st: Stage }>) {
  return function CalendarScreen({ onBack }: { onBack: () => void }) {
    const { width } = useWindowDimensions();
    const fonts = useMemo(() => makeFonts().F, []);
    const ink = useMemo(() => makeInk(), []);
    const st: Stage = useMemo(() => {
      const s = width / W0;
      return { s, ppl: s * PixelRatio.get(), F: fonts, ink, touches: arg('touches') === '1', autoplay: Number(arg('autoplay') || 1500) };
    }, [width, fonts, ink]);
    const s = st.s;
    return (
      <View style={styles.root}>
        <StatusBar style="dark" />
        <Scene st={st} />
        {/* the chevron is drawn in the header (kit.ts); this is where it is pressed */}
        <Pressable onPress={onBack} accessibilityRole="button" accessibilityLabel="Back"
          style={{ position: 'absolute', left: BACK.x * s, top: BACK.y * s, width: BACK.w * s, height: BACK.h * s }} />
      </View>
    );
  };
}

export const CalendarLasso = screen(Lasso);
export const CalendarHolds = screen(Holds);
export const CalendarBrush = screen(Brush);
export const CalendarLens = screen(Lens);

const styles = StyleSheet.create({ root: { flex: 1, backgroundColor: P.bg } });
