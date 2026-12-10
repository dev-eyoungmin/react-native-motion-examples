// Package tracking with a replay, as a store's order page: the map runs to the top of the screen, and the order sits
// on a sheet over its lower edge. Tap Replay and the parcel runs its trip again on the map, Reno to San Francisco,
// with the clock running at one steady speed (19 hours in 3.4 s). Where it waited, the dot stands still and the
// hours count up beside the hub, so a long wait is seen, not worked out from timestamps.
//
// Everything that moves comes from one shared value, `r` (seconds since Replay was tapped), and is worked out on the
// UI thread: the camera, the trimmed route, the dot, the clock, the history rows. Tapping Replay is the only thing
// that runs on the JS thread; no React render happens while it plays.
import * as Haptics from 'expo-haptics';
import { memo, useMemo } from 'react';
import { Platform, Pressable, Settings, Share, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import Animated, {
  Easing, interpolateColor, useAnimatedReaction, useAnimatedScrollHandler, useAnimatedStyle, useDerivedValue,
  useReducedMotion, useSharedValue, withTiming, type SharedValue,
} from 'react-native-reanimated';
import { Canvas, Circle, DashPathEffect, Group, Path, Rect, Skia, Text as SkText, matchFont, type SkFont } from 'react-native-skia';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';
import { Icon, type IconName } from '../../shared/icons';
import { MAPC, SHOP, clamp01, easeInOut, easeOut } from './theme';
import { LABEL_AT, LEGS, MAP } from './mapData';
import { DEST, DWELL, HUB, LEG_LEN, LEG_START, M, NOW, ROUTE_LEN, ROUTE_SVG, ROW_AT, clockText, durText, where } from './model';

// Skia's own text: the system face ('System' matches nothing on Android)
const SANS = Platform.OS === 'ios' ? 'System' : 'sans-serif';
// -autoplay <ms> (iOS launch argument): replay on its own that long after the screen opens, for recordings
const AUTOPLAY = Platform.OS === 'ios' ? Number(Settings.get('autoplay') ?? 0) : 0;

// the replay, in seconds from the tap
const T_IN = 1.1;          // the camera flies back to Reno
const RP = 3.4;            // the trip itself: 16:05 Tue -> 11:05 Wed
const T_OUT = 1.0;         // the camera comes back to where the parcel is now
const HOLD = 0.9;          // the clock stays a moment, then goes
const TOTAL = T_IN + RP + T_OUT + HOLD;
const B_END = T_IN + RP;
const MIN_PER_S = (M.now - M.shipped) / RP;
const FADE_MIN = 0.14 * MIN_PER_S;       // a row or hub lights over 0.14 s of replay

// the screen: map buttons under the status bar, the map's open band, then the sheet's rounded top over the map
const BAR = 48;            // the row of round buttons (and the replay's clock between them)
const BAND = 0.7;          // the band the camera frames, as a share of the screen width
const SHEET_R = 16;
const SIDE = 20;

const clockAt = (r: number) => {
  'worklet';
  return r < T_IN ? M.shipped : Math.min(M.now, M.shipped + (r - T_IN) * MIN_PER_S);
};
/** how lit a row or hub is (0..1): what was already lit fades out right after the tap, then each lights as the
 *  clock passes its time */
const litAt = (r: number, clock: number, at: number) => {
  'worklet';
  const k = at <= M.shipped ? 1 : clamp01((clock - at) / FADE_MIN);
  return r < 0.25 ? Math.max(k, 1 - r / 0.25) : k;
};

type Cam = [number, number, number];
/** the camera (centre x, y in km, and points per km) that fits these points in a w x h band, pad points in */
function fit(pts: number[][], w: number, h: number, pad: number): Cam {
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  for (const [x, y] of pts) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  const s = Math.min((w - 2 * pad) / (x1 - x0), (h - 2 * pad) / (y1 - y0));
  return [(x0 + x1) / 2, (y0 + y1) / 2, s];
}

type Lab = { text: string; at: readonly number[]; kind: 'city' | 'town' | 'water'; dx: number; dy: number; align: 'l' | 'r' | 'c'; z0: number; z1: number };
// map labels (hub names are drawn with the hubs). z0..z1: the zoom (pt per km) they show at
const LABELS: Lab[] = [
  { text: 'San Francisco', at: [-122.6, 90.2], kind: 'city', dx: -4, dy: 4, align: 'r', z0: 0, z1: 7 },
  { text: 'San Francisco', at: [-121.2, 90.6], kind: 'city', dx: 0, dy: 4, align: 'c', z0: 7, z1: 99 },
  { text: 'Stockton', at: LABEL_AT.stockton, kind: 'town', dx: 0, dy: 4, align: 'c', z0: 0, z1: 3.2 },
  { text: 'Santa Rosa', at: LABEL_AT.santaRosa, kind: 'town', dx: 0, dy: 4, align: 'c', z0: 0, z1: 3.2 },
  { text: 'Davis', at: LABEL_AT.davis, kind: 'town', dx: 0, dy: -8, align: 'c', z0: 0, z1: 3.2 },
  { text: 'Truckee', at: LABEL_AT.truckee, kind: 'town', dx: 0, dy: -9, align: 'c', z0: 0, z1: 3.2 },
  { text: 'Carson City', at: LABEL_AT.carson, kind: 'town', dx: 5, dy: 4, align: 'l', z0: 0, z1: 3.2 },
  { text: 'Lake Tahoe', at: LABEL_AT.tahoe, kind: 'water', dx: 0, dy: 4, align: 'c', z0: 0, z1: 5 },
  { text: 'San Pablo Bay', at: LABEL_AT.sanPablo, kind: 'water', dx: 0, dy: 4, align: 'c', z0: 2.6, z1: 99 },
  { text: 'San Francisco Bay', at: [-106.6, 100.5], kind: 'water', dx: 0, dy: 4, align: 'c', z0: 4.4, z1: 99 },
  { text: 'Pacific Ocean', at: [-128.5, 100], kind: 'water', dx: 0, dy: 4, align: 'c', z0: 4, z1: 10 },
  { text: 'Berkeley', at: LABEL_AT.berkeley, kind: 'town', dx: 0, dy: 4, align: 'c', z0: 6, z1: 99 },
  { text: 'Daly City', at: [-120.3, 101.8], kind: 'town', dx: 0, dy: 4, align: 'c', z0: 6, z1: 99 },
];
// the hubs: label and where it goes; z0 hides the Bay Area hubs at the widest zoom, where they would crowd
const HUBS = [
  { name: 'Reno', dx: -11, dy: 4, align: 'r' as const, z0: 0 },
  { name: 'Sacramento', dx: 11, dy: 4, align: 'l' as const, z0: 0 },
  { name: 'Oakland', dx: 11, dy: 4, align: 'l' as const, z0: 1.9 },
  { name: 'South San Francisco', dx: 11, dy: 4, align: 'l' as const, z0: 1.9 },
];

export default function ParcelReplay({ onBack }: { onBack?: () => void }) {
  const { width: W } = useWindowDimensions();
  const ins = useSafeAreaInsets();
  const reduce = useReducedMotion();
  const top = ins.top + BAR;                  // where the camera's band starts
  const BH = Math.round(W * BAND);
  const MH = top + BH + SHEET_R;              // the map: from the top of the screen to under the sheet's edge

  const r = useSharedValue(TOTAL);        // idle = the end of a replay: the parcel where it is now
  const played = useSharedValue(0);       // the dwell times show once a replay has run: 0 never, 1 the first, 2 later ones
  const still = useSharedValue(0);        // reduce motion: the whole trip at once, with the waits written out

  const replay = () => {
    if (reduce) { still.value = still.value > 0 ? 0 : 1; played.value = 2; return; }
    if (r.value < TOTAL - 0.05) return;
    // a tick for the tap; it also wakes the haptics engine now, while the map is still, since its first use holds
    // the main thread for a few frames (measured: one 66 ms frame when the first tick came mid-replay)
    tick();
    played.value = played.value === 0 ? 1 : 2;
    r.value = 0;
    r.value = withTiming(TOTAL, { duration: TOTAL * 1000, easing: Easing.linear });
  };
  useMemo(() => {
    if (AUTOPLAY > 0) setTimeout(replay, AUTOPLAY);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // scrolled until the sheet's top reaches the buttons, a plain bar comes in behind them, so the order never runs
  // under the status bar (worked out on the UI thread as it scrolls)
  const sy = useSharedValue(0);
  const onScroll = useAnimatedScrollHandler((e) => { sy.value = e.contentOffset.y; });
  const barAt = MH - SHEET_R - top;
  const barSt = useAnimatedStyle(() => ({ opacity: clamp01((sy.value - barAt + 20) / 16) }));
  const share = () => {
    void Share.share({ message: 'My Lumen & Loam order is out for delivery and arrives today between 2 and 4 PM. Tracking number 4417 2093 8810.' });
  };

  return (
    <View style={styles.root}>
      <Animated.ScrollView onScroll={onScroll} scrollEventThrottle={16} contentContainerStyle={{ paddingBottom: ins.bottom + 28 }}
        showsVerticalScrollIndicator={false}>
        {/* pulled down past the top, the map's water goes on instead of a white gap */}
        <View style={styles.above} />
        <TripMap W={W} MH={MH} top={top} BH={BH} r={r} played={played} still={still} />
        <View style={[styles.sheet, { marginTop: -SHEET_R }]}>
          <View style={styles.status}>
            <View style={styles.storeRow}>
              <Text style={styles.storeMark}>LUMEN & LOAM</Text>
              <Text style={styles.orderNo}>Order #48213</Text>
            </View>
            <View style={styles.statusRow}>
              <Icon name="truck" size={18} color={SHOP.brand} weight={0.6} />
              <Text style={styles.statusText}>Out for delivery</Text>
            </View>
            <Text style={styles.title} accessibilityRole="header">Arriving today</Text>
            <Text style={styles.sub}>Between 2 and 4 PM</Text>
          </View>
          <Steps W={W} />
          <View style={styles.rule} />
          <View style={styles.histHead}>
            <Text style={styles.h2} accessibilityRole="header">Tracking history</Text>
            <Pressable onPress={replay} hitSlop={12} style={styles.replay} accessibilityRole="button" accessibilityLabel="Replay trip"
              accessibilityHint="Plays the package's trip on the map">
              <ReplayLabel r={r} />
            </Pressable>
          </View>
          <History r={r} />
          <View style={styles.rule} />
          <Details />
        </View>
      </Animated.ScrollView>
      <Animated.View pointerEvents="none" style={[styles.topBar, { height: top }, barSt]}
        accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <Text style={styles.topTitle} numberOfLines={1}>Arriving today</Text>
      </Animated.View>
      <View style={[styles.mapBar, { top: ins.top }]} pointerEvents="box-none">
        <RoundButton icon="back" label="Back" onPress={onBack} />
        <RoundButton icon="share" label="Share tracking" onPress={share} />
      </View>
    </View>
  );
}

function RoundButton({ icon, label, onPress }: { icon: IconName; label: string; onPress?: () => void }) {
  return (
    <Pressable onPress={onPress} hitSlop={6} accessibilityRole="button" accessibilityLabel={label}
      style={({ pressed }) => [styles.round, pressed && { backgroundColor: '#EEF0EE' }]}>
      <Icon name={icon} size={20} color={SHOP.ink} weight={2.2} />
    </Pressable>
  );
}

function ReplayLabel({ r }: { r: SharedValue<number> }) {
  const st = useAnimatedStyle(() => ({ opacity: r.value < TOTAL - 0.05 ? 0.35 : 1 }));
  return (
    <Animated.View style={[styles.replayIn, st]}>
      <Icon name="replay" size={17} color={SHOP.brand} weight={2.2} />
      <Text style={styles.replayText}>Replay trip</Text>
    </Animated.View>
  );
}

// ---------------------------------------------------------------- the order's steps

const STEPS = [
  { name: 'Ordered', when: 'Mon, Dec 7' },
  { name: 'Shipped', when: 'Tue, Dec 8' },
  { name: 'Out for delivery', when: 'Today, 9:12 AM' },
  { name: 'Delivered', when: 'By 4 PM' },
];
const AT_STEP = 2;

function Steps({ W }: { W: number }) {
  const L = W - 2 * SIDE;
  const xs = STEPS.map((_, i) => (L * i) / (STEPS.length - 1));
  return (
    <View style={[styles.steps, { width: L }]} accessible accessibilityLabel="Step 3 of 4, out for delivery. Next: delivered, by 4 PM.">
      <View style={[styles.track, { width: L }]} />
      <View style={[styles.track, styles.trackDone, { width: xs[AT_STEP] }]} />
      {xs.map((x, i) =>
        i === AT_STEP ? (
          <View key={i} style={[styles.stepNow, { left: x - 9 }]}><View style={styles.stepNowIn} /></View>
        ) : (
          <View key={i} style={[i < AT_STEP ? styles.stepDone : styles.stepTodo, { left: x - 5 }]} />
        ),
      )}
      {STEPS.map((s, i) => {
        const edge = i === 0 ? 'l' : i === STEPS.length - 1 ? 'r' : 'c';
        const pos = edge === 'l' ? { left: 0, alignItems: 'flex-start' as const }
          : edge === 'r' ? { right: 0, alignItems: 'flex-end' as const }
          : { left: xs[i] - 60, width: 120, alignItems: 'center' as const };
        return (
          <View key={s.name} style={[styles.stepText, pos]}>
            <Text style={[styles.stepName, i === AT_STEP && styles.stepNameNow, i > AT_STEP && { color: SHOP.muted }]}>{s.name}</Text>
            <Text style={styles.stepWhen}>{s.when}</Text>
          </View>
        );
      })}
    </View>
  );
}

// ---------------------------------------------------------------- shipment details

const DETAILS = [
  { k: 'Tracking number', v: '4417 2093 8810' },
  { k: 'Shipping', v: 'Ground' },
  { k: 'Delivering to', v: 'Home · San Francisco, CA 94110' },
  { k: 'Ships from', v: 'Reno, NV' },
  { k: 'Order', v: '#48213 · 2 items' },
];

function Details() {
  return (
    <View style={styles.details}>
      <Text style={[styles.h2, { marginBottom: 6 }]} accessibilityRole="header">Shipment details</Text>
      {DETAILS.map((d) => (
        <View key={d.k} style={styles.detail} accessible accessibilityLabel={`${d.k}: ${d.v}`}>
          <Text style={styles.detailK}>{d.k}</Text>
          <Text style={styles.detailV} selectable>{d.v}</Text>
        </View>
      ))}
    </View>
  );
}

// ---------------------------------------------------------------- the map

function TripMap({ W, MH, top, BH, r, played, still }: {
  W: number; MH: number; top: number; BH: number; r: SharedValue<number>; played: SharedValue<number>; still: SharedValue<number>;
}) {
  const P = useMemo(() => ({
    land: Skia.Path.MakeFromSVGString(MAP.land)!, urban: Skia.Path.MakeFromSVGString(MAP.urban)!,
    lakes: Skia.Path.MakeFromSVGString(MAP.lakes)!, rivers: Skia.Path.MakeFromSVGString(MAP.rivers)!,
    state: Skia.Path.MakeFromSVGString(MAP.state)!, major: Skia.Path.MakeFromSVGString(MAP.major)!,
    minor: Skia.Path.MakeFromSVGString(MAP.minor)!, route: Skia.Path.MakeFromSVGString(ROUTE_SVG)!,
    toDest: Skia.Path.MakeFromSVGString(`M${NOW[0]} ${NOW[1]} L${DEST[0]} ${DEST[1]}`)!,
  }), []);
  const F = useMemo(() => ({
    city: matchFont({ fontFamily: SANS, fontSize: 12.5, fontWeight: '600' }),
    town: matchFont({ fontFamily: SANS, fontSize: 11.5, fontWeight: '500' }),
    water: matchFont({ fontFamily: SANS, fontSize: 11.5, fontWeight: '500', fontStyle: 'italic' }),
    dwell: matchFont({ fontFamily: SANS, fontSize: 11.5, fontWeight: '600' }),
    clock: matchFont({ fontFamily: SANS, fontSize: 16, fontWeight: '700' }),
  }), []);
  const AY = top + BH / 2;                  // where the camera's centre is on screen: the middle of the band
  // the clock sits between the round buttons; it starts at one place, so it does not shift as its digits change
  const clockX = W / 2 - F.clock.measureText('Wed 12:00 PM').width / 2;

  // three camera frames: the whole trip, following the parcel, and the parcel now with the address
  const cams = useMemo(() => {
    const all = fit([...LEGS.flat(), DEST], W, BH, 34);
    const fin = fit([HUB[2], HUB[3], NOW, DEST], W, BH, 46);
    return { all, fin, follow: all[2] * 1.75, bay: all[2] * 1.75 * 2.4 };
  }, [W, BH]);

  const clock = useDerivedValue(() => clockAt(r.value));
  const pos = useDerivedValue(() => where(clock.value));
  const cam = useDerivedValue<Cam>(() => {
    const t = r.value;
    const { all, fin, follow, bay } = cams;
    // following the parcel: the closer the zoom, the closer to the parcel the camera keeps it
    const fc = (x: number, y: number, s: number): [number, number] => {
      const k = 0.3 * (follow / s) * (follow / s);
      return [x + (all[0] - x) * k, y + (all[1] - y) * k];
    };
    // the zoom while following: the long haul wide, the Bay Area close (it closes in from Sacramento to Oakland)
    const zoomAt = (m: number) => Math.exp(Math.log(follow) + Math.log(bay / follow) * easeInOut(clamp01((m - M.d1) / (M.d2 - M.d1))));
    if (still.value > 0) return all;
    if (t < T_IN) {
      // back to the start: out to the whole trip and in again, on one smooth curve
      const e = easeInOut(t / T_IN);
      const o = fc(HUB[0][0], HUB[0][1], follow);
      const lnA = Math.log(fin[2]), lnB = Math.log(follow);
      const hump = Math.max(0, (lnA + lnB) / 2 - Math.log(all[2] * 0.96));
      const s = Math.exp(lnA + (lnB - lnA) * e - hump * 4 * e * (1 - e));
      const mx = 2 * all[0] - 0.5 * (fin[0] + o[0]), my = 2 * all[1] - 0.5 * (fin[1] + o[1]);
      const u = 1 - e;
      return [u * u * fin[0] + 2 * u * e * mx + e * e * o[0], u * u * fin[1] + 2 * u * e * my + e * e * o[1], s];
    }
    if (t < B_END) {
      const s = zoomAt(clock.value);
      const c = fc(pos.value[0], pos.value[1], s);
      return [c[0], c[1], s];
    }
    // to the parcel now: a zoom about the one point that stays put on screen
    const e = easeInOut(Math.min(1, (t - B_END) / T_OUT));
    const a = fc(NOW[0], NOW[1], bay);
    const s = Math.exp(Math.log(bay) + (Math.log(fin[2]) - Math.log(bay)) * e);
    const fx = (bay * a[0] - fin[2] * fin[0]) / (bay - fin[2]), fy = (bay * a[1] - fin[2] * fin[1]) / (bay - fin[2]);
    return [fx - (bay / s) * (fx - a[0]), fy - (bay / s) * (fy - a[1]), s];
  });

  const world = useDerivedValue(() => {
    const [cx, cy, s] = cam.value;
    return [{ translateX: W / 2 - cx * s }, { translateY: AY - cy * s }, { scale: s }];
  });
  const px = (n: number) => useDerivedValue(() => n / cam.value[2]);   // a width in screen points, in km
  const wCasing = px(3.4), wRoad = px(2), wMinor = px(1), wRiver = px(1.2), wBorder = px(1), wRoute = px(4), wPlan = px(2.6);
  const dashBorder = useDerivedValue(() => [5 / cam.value[2], 3.5 / cam.value[2]]);
  const dashPlan = useDerivedValue(() => [0, 6.5 / cam.value[2]]);

  const trimNew = useDerivedValue(() => (still.value > 0 ? (LEG_START[3] + LEG_LEN[3]) / ROUTE_LEN : pos.value[2] / ROUTE_LEN));
  const oldA = useDerivedValue(() => (r.value < 0.25 ? 1 - easeOut(r.value / 0.25) : 0));
  const newA = useDerivedValue(() => (r.value < 0.25 ? 0 : 1));
  const nowA = useDerivedValue(() => {      // the "now" marks: the parcel, the dotted last bit, the label
    const t = r.value;
    if (still.value > 0) return 1;
    return t < 0.2 ? 1 - t / 0.2 : clamp01((t - (B_END + 0.45)) / 0.3);
  });

  // screen position of a point on the map
  const at = (x: number, y: number) => useDerivedValue(() => {
    const [cx, cy, s] = cam.value;
    return [{ translateX: (x - cx) * s + W / 2 }, { translateY: (y - cy) * s + AY }];
  });
  const zoomA = (z0: number, z1: number) => useDerivedValue(() => {
    const s = cam.value[2];
    return clamp01((s - z0) / (z0 * 0.18 + 0.01)) * clamp01((z1 - s) / (z1 * 0.18));
  });

  const dotAt = useDerivedValue(() => {
    const [cx, cy, s] = cam.value;
    const t = r.value;
    const p = t < 0.2 && still.value === 0 ? NOW : pos.value;
    return [{ translateX: (p[0] - cx) * s + W / 2 }, { translateY: (p[1] - cy) * s + AY }];
  });
  const dotA = useDerivedValue(() => {
    const t = r.value;
    if (still.value > 0) return 1;
    return t < 0.2 ? 1 - t / 0.2 : t < 0.55 ? 0 : clamp01((t - 0.55) / 0.3);
  });
  const clockStr = useDerivedValue(() => clockText(clock.value));
  const clockA = useDerivedValue(() => {
    const t = r.value;
    if (played.value === 0 || still.value > 0) return 0;
    return clamp01((t - 0.2) / 0.25) * (1 - clamp01((t - (TOTAL - 0.45)) / 0.4));
  });

  // a small haptic tick as the parcel reaches each hub
  useAnimatedReaction(
    () => (r.value > T_IN && r.value < B_END ? ROW_AT.filter((m) => clock.value >= m).length : -1),
    (n, prev) => { if (prev != null && prev >= 0 && n > prev) scheduleOnRN(tick); },
  );

  return (
    <Canvas style={{ width: W, height: MH }} accessible accessibilityRole="image"
      accessibilityLabel="Map of the trip from Reno, Nevada, to San Francisco, California. The package is out for delivery in San Francisco.">
      <Rect x={0} y={0} width={W} height={MH} color={MAPC.water} />
      <Group transform={world}>
        <Path path={P.land} color={MAPC.land} />
        <Path path={P.urban} color={MAPC.urban} />
        <Path path={P.lakes} color={MAPC.water} />
        <Path path={P.rivers} style="stroke" strokeWidth={wRiver} color={MAPC.water} strokeJoin="round" />
        <Path path={P.state} style="stroke" strokeWidth={wBorder} color={MAPC.border}><DashPathEffect intervals={dashBorder} /></Path>
        <Path path={P.minor} style="stroke" strokeWidth={wMinor} color={MAPC.minor} strokeJoin="round" strokeCap="round" />
        <Path path={P.major} style="stroke" strokeWidth={wCasing} color={MAPC.casing} strokeJoin="round" strokeCap="round" />
        <Path path={P.major} style="stroke" strokeWidth={wRoad} color={MAPC.road} strokeJoin="round" strokeCap="round" />
        <Path path={P.route} style="stroke" strokeWidth={wPlan} color={MAPC.planned} strokeCap="round" strokeJoin="round">
          <DashPathEffect intervals={dashPlan} />
        </Path>
        <Path path={P.toDest} style="stroke" strokeWidth={wPlan} color={MAPC.planned} strokeCap="round" opacity={nowA}>
          <DashPathEffect intervals={dashPlan} />
        </Path>
        <Path path={P.route} style="stroke" strokeWidth={wRoute} color={MAPC.route} strokeCap="round" strokeJoin="round"
          start={0} end={(LEG_START[3] + LEG_LEN[3]) / ROUTE_LEN} opacity={oldA} />
        <Path path={P.route} style="stroke" strokeWidth={wRoute} color={MAPC.route} strokeCap="round" strokeJoin="round"
          start={0} end={trimNew} opacity={newA} />
      </Group>

      {LABELS.map((l, i) => <MapLabel key={i} l={l} font={F[l.kind]} at={at(l.at[0], l.at[1])} a={zoomA(l.z0, l.z1)} />)}

      <Group transform={at(DEST[0], DEST[1])}>
        <Circle cx={0} cy={0} r={7.5} color={SHOP.ink} />
        <Circle cx={0} cy={0} r={2.8} color="#FFFFFF" />
        <Group opacity={zoomA(6.5, 99)}>
          <Halo text="Your address" x={-12 - F.city.measureText('Your address').width} y={4.5} font={F.city} color={SHOP.ink} />
        </Group>
      </Group>

      {HUBS.map((h, i) => (
        <HubMark key={i} i={i} h={h} F={F} at={at(HUB[i][0], HUB[i][1])} zA={zoomA(h.z0, 99)} r={r} clock={clock} played={played} still={still} />
      ))}

      <Group transform={dotAt} opacity={dotA}>
        <Circle cx={0} cy={0} r={9.5} color="#FFFFFF" />
        <Circle cx={0} cy={0} r={7} color={MAPC.route} />
      </Group>
      <Group transform={at(NOW[0], NOW[1])} opacity={nowA}>
        <Halo text="Now" x={13} y={4.5} font={F.city} color={MAPC.route} />
      </Group>

      <Group opacity={clockA}>
        <Halo text={clockStr} x={clockX} y={top - BAR / 2 + 6} font={F.clock} color={SHOP.ink} halo="#FFFFFF" w={4} />
      </Group>
    </Canvas>
  );
}

// (-haptics 0 turns the ticks off, to measure frames without them)
const HAPTICS = Platform.OS !== 'ios' || Settings.get('haptics') !== '0';
function tick() { if (HAPTICS) void Haptics.selectionAsync(); }

function Halo({ text, x, y, font, color, halo = MAPC.halo, w = 3.2 }: { text: string | SharedValue<string>; x: number; y: number; font: SkFont; color: string; halo?: string; w?: number }) {
  return (
    <>
      <SkText text={text} x={x} y={y} font={font} color={halo} style="stroke" strokeWidth={w} strokeJoin="round" />
      <SkText text={text} x={x} y={y} font={font} color={color} />
    </>
  );
}

function MapLabel({ l, font, at, a }: { l: Lab; font: SkFont; at: SharedValue<{ translateX: number }[] | any>; a: SharedValue<number> }) {
  const w = font.measureText(l.text).width;
  const x = l.align === 'c' ? -w / 2 + l.dx : l.align === 'r' ? l.dx - w : l.dx;
  const color = l.kind === 'city' ? MAPC.city : l.kind === 'water' ? MAPC.waterLabel : MAPC.town;
  return (
    <Group transform={at} opacity={a}>
      <Halo text={l.text} x={x} y={l.dy} font={font} color={color} halo={l.kind === 'water' ? MAPC.water : MAPC.halo} />
    </Group>
  );
}

function HubMark({ i, h, F, at, zA, r, clock, played, still }: {
  i: number; h: (typeof HUBS)[number]; F: Record<string, SkFont>; at: SharedValue<any>; zA: SharedValue<number>;
  r: SharedValue<number>; clock: SharedValue<number>; played: SharedValue<number>; still: SharedValue<number>;
}) {
  const lit = useDerivedValue(() => (still.value > 0 ? 1 : litAt(r.value, clock.value, [M.shipped, M.a1, M.a2, M.a3][i])));
  const wait = useDerivedValue(() => {
    const [a, d] = DWELL[i];
    const m = still.value > 0 || r.value < 0.25 ? M.now : clock.value;
    return durText(Math.min(m, d) - a);
  });
  const waitA = useDerivedValue(() => {
    if (i === 0 || played.value === 0) return 0;
    if (still.value > 0) return 1;
    const t = r.value;
    // at the start the waits on screen fade out; on the first replay there were none yet
    return t < 0.25 ? (played.value === 2 ? 1 - t / 0.25 : 0) : clock.value >= DWELL[i][0] ? 1 : 0;
  });
  const nw = F.city.measureText(h.name).width;
  const nx = h.align === 'r' ? h.dx - nw : h.dx;
  const waitX = h.align === 'r' ? useDerivedValue(() => h.dx - F.dwell.measureText(wait.value).width) : nx;
  return (
    <Group transform={at}>
      <Circle cx={0} cy={0} r={6} color="#FFFFFF" />
      <Circle cx={0} cy={0} r={6} color="#A9B0AC" style="stroke" strokeWidth={2} />
      <Circle cx={0} cy={0} r={6.5} color={MAPC.route} opacity={lit} />
      <Circle cx={0} cy={0} r={6.5} color="#FFFFFF" style="stroke" strokeWidth={2} opacity={lit} />
      <Group opacity={zA}>
        <Halo text={h.name} x={nx} y={h.dy} font={F.city} color={MAPC.city} />
        <Group opacity={waitA}>
          <Halo text={wait} x={waitX as number} y={h.dy + 15} font={F.dwell} color={MAPC.route} />
        </Group>
      </Group>
    </Group>
  );
}

// ---------------------------------------------------------------- the history list

const ROWS = [
  { day: 'Tuesday, December 8', title: 'Shipped', place: 'Reno, NV', time: '4:05 PM' },
  { title: 'Arrived at sort facility', place: 'Sacramento, CA', time: '6:25 PM' },
  { day: 'Wednesday, December 9', title: 'Arrived at regional hub', place: 'Oakland, CA', time: '12:05 AM' },
  { title: 'Arrived at delivery station', place: 'South San Francisco, CA', time: '2:15 AM' },
  { title: 'Out for delivery', place: 'San Francisco, CA', time: '9:12 AM' },
];
const ROW_H = 54, DAY_H = 30, RAIL_X = SIDE + 6;
const DOT_Y = 20;                       // the dot's centre, level with the row's title
const TEXT_X = RAIL_X + 22;

const History = memo(HistoryList);   // its props never change

function HistoryList({ r }: { r: SharedValue<number> }) {
  const ks = useDerivedValue(() => {
    const t = r.value, m = clockAt(t);
    return ROW_AT.map((at) => litAt(t, m, at));
  });
  // y of each row's dot, with the day headers in between
  const ys: number[] = [];
  let y = 0;
  const items: { kind: 'day' | 'row'; y: number; i: number }[] = [];
  for (let i = 0; i <= ROWS.length; i++) {
    const row = ROWS[i];
    if (row?.day) { items.push({ kind: 'day', y, i }); y += DAY_H; }
    items.push({ kind: 'row', y, i }); ys.push(y + DOT_Y); y += ROW_H;
  }
  return (
    <View style={{ height: y, marginTop: 2 }}>
      {ys.slice(0, -1).map((y0, i) => <RailPiece key={i} y0={y0} y1={ys[i + 1]} i={i} ks={ks} />)}
      {items.map((it) =>
        it.kind === 'day' ? (
          <Text key={'d' + it.i} style={[styles.day, { top: it.y + 8 }]} accessibilityRole="header">{ROWS[it.i].day!.toUpperCase()}</Text>
        ) : it.i < ROWS.length ? (
          <Row key={'r' + it.i} i={it.i} y={it.y} ks={ks} />
        ) : (
          <View key="pending" style={[styles.row, { top: it.y }]} accessible accessibilityLabel="Delivery, expected between 2 and 4 PM">
            <View style={[styles.dotBase, { top: DOT_Y - 6 }]} />
            <Text style={[styles.rowTitle, { color: SHOP.muted }]}>Delivery</Text>
            <Text style={[styles.rowSub, { color: SHOP.muted }]}>Expected between 2 and 4 PM</Text>
          </View>
        ),
      )}
    </View>
  );
}

function RailPiece({ y0, y1, i, ks }: { y0: number; y1: number; i: number; ks: SharedValue<number[]> }) {
  const fill = useAnimatedStyle(() => ({ transform: [{ scaleY: i + 1 < ks.value.length ? ks.value[i + 1] : 0 }] }));
  return (
    <View style={[styles.rail, { top: y0 + 8, height: y1 - y0 - 16 }]}>
      <Animated.View style={[styles.railFill, fill]} />
    </View>
  );
}

function Row({ i, y, ks }: { i: number; y: number; ks: SharedValue<number[]> }) {
  const row = ROWS[i];
  const cur = useDerivedValue(() => {
    const k = ks.value;
    return k[i] * (i + 1 < k.length ? 1 - k[i + 1] : 1);
  });
  const title = useAnimatedStyle(() => ({ color: interpolateColor(ks.value[i] + cur.value, [0, 1, 2], [SHOP.faint, SHOP.text2, SHOP.ink]) }));
  const sub = useAnimatedStyle(() => ({ color: interpolateColor(ks.value[i], [0, 1], ['#D3D8D5', SHOP.muted]) }));
  const dot = useAnimatedStyle(() => ({ opacity: ks.value[i], transform: [{ scale: 0.8 + 0.4 * cur.value }] }));
  return (
    <View style={[styles.row, { top: y }]} accessible accessibilityLabel={`${row.title}, ${row.place}, ${row.time}`}>
      <View style={[styles.dotBase, { top: DOT_Y - 6 }]} />
      <Animated.View style={[styles.dot, { top: DOT_Y - 6 }, dot]} />
      <View style={styles.rowLine}>
        <Animated.Text style={[styles.rowTitle, title]} numberOfLines={1}>{row.title}</Animated.Text>
        <Animated.Text style={[styles.rowTime, sub]}>{row.time}</Animated.Text>
      </View>
      <Animated.Text style={[styles.rowSub, sub]} numberOfLines={1}>{row.place}</Animated.Text>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#FFFFFF' },
  above: { position: 'absolute', left: 0, right: 0, top: -800, height: 800, backgroundColor: MAPC.water },
  topBar: {
    position: 'absolute', left: 0, right: 0, top: 0, backgroundColor: '#FFFFFF', justifyContent: 'flex-end', alignItems: 'center',
    borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: '#D5DAD6',
  },
  topTitle: { fontSize: 17, fontWeight: '600', color: SHOP.ink, height: BAR, lineHeight: BAR },
  mapBar: { position: 'absolute', left: 0, right: 0, height: BAR, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16 },
  round: {
    width: 40, height: 40, borderRadius: 20, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center',
    boxShadow: '0 1px 4px rgba(24, 32, 28, 0.18)',
  },
  sheet: { backgroundColor: '#FFFFFF', borderTopLeftRadius: SHEET_R, borderTopRightRadius: SHEET_R },
  status: { paddingHorizontal: SIDE, paddingTop: 18 },
  storeRow: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', marginBottom: 16 },
  orderNo: { fontSize: 13, color: SHOP.muted, fontVariant: ['tabular-nums'] },
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  statusText: { fontSize: 15, fontWeight: '600', color: SHOP.brand },
  title: { fontSize: 30, fontWeight: '700', color: SHOP.ink, marginTop: 6, letterSpacing: 0.2 },
  sub: { fontSize: 17, color: SHOP.text2, marginTop: 2 },
  steps: { marginHorizontal: SIDE, marginTop: 22, height: 62 },
  track: { position: 'absolute', left: 0, top: 7, height: 4, borderRadius: 2, backgroundColor: SHOP.track },
  trackDone: { backgroundColor: SHOP.brand },
  stepDone: { position: 'absolute', top: 4, width: 10, height: 10, borderRadius: 5, backgroundColor: SHOP.brand },
  stepTodo: { position: 'absolute', top: 4, width: 10, height: 10, borderRadius: 5, backgroundColor: '#FFFFFF', borderWidth: 2, borderColor: '#C9CFCB' },
  stepNow: { position: 'absolute', top: 0, width: 18, height: 18, borderRadius: 9, backgroundColor: SHOP.brandSoft, alignItems: 'center', justifyContent: 'center' },
  stepNowIn: { width: 10, height: 10, borderRadius: 5, backgroundColor: SHOP.brand },
  stepText: { position: 'absolute', top: 24 },
  stepName: { fontSize: 13, fontWeight: '500', color: SHOP.text2 },
  stepNameNow: { fontWeight: '700', color: SHOP.ink },
  stepWhen: { fontSize: 12, color: SHOP.muted, marginTop: 1, fontVariant: ['tabular-nums'] },
  rule: { height: StyleSheet.hairlineWidth, backgroundColor: '#D5DAD6', marginHorizontal: SIDE, marginTop: 22 },
  histHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: SIDE, paddingTop: 20, paddingBottom: 4 },
  h2: { fontSize: 20, fontWeight: '700', color: SHOP.ink },
  replay: { paddingVertical: 4 },
  replayIn: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  replayText: { fontSize: 16, fontWeight: '600', color: SHOP.brand },
  day: { position: 'absolute', left: TEXT_X, fontSize: 12, fontWeight: '600', color: SHOP.muted, letterSpacing: 0.7 },
  row: { position: 'absolute', left: 0, right: 0, height: ROW_H, paddingLeft: TEXT_X, paddingRight: SIDE, paddingTop: 9 },
  rowLine: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 12 },
  rowTitle: { fontSize: 16, fontWeight: '600', flexShrink: 1 },
  rowTime: { fontSize: 14, fontVariant: ['tabular-nums'] },
  rowSub: { fontSize: 14, marginTop: 2 },
  rail: { position: 'absolute', left: RAIL_X - 1, width: 2, backgroundColor: SHOP.track, borderRadius: 1, overflow: 'hidden' },
  railFill: { flex: 1, backgroundColor: MAPC.route, transformOrigin: 'top' },
  dotBase: { position: 'absolute', left: RAIL_X - 6, width: 12, height: 12, borderRadius: 6, borderWidth: 2, borderColor: '#C9CFCB', backgroundColor: '#FFFFFF' },
  dot: { position: 'absolute', left: RAIL_X - 6, width: 12, height: 12, borderRadius: 6, backgroundColor: MAPC.route },
  details: { paddingHorizontal: SIDE, paddingTop: 20 },
  storeMark: { fontFamily: Platform.OS === 'ios' ? 'Optima' : 'sans-serif', fontSize: 14, fontWeight: '700', color: SHOP.ink, letterSpacing: 2.4 },
  detail: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: 16, paddingVertical: 9 },
  detailK: { fontSize: 15, color: SHOP.muted },
  detailV: { fontSize: 15, color: SHOP.ink, flexShrink: 1, textAlign: 'right', fontVariant: ['tabular-nums'] },
});
