// The dive's page under the sea: title, the dive computer's numbers, gas, safety against the limits,
// conditions, marine life, who dived, gear, notes. Depth, time, gas and the safety figures are worked out from the
// logged profile (EAN32, 11.1 L, 200 -> 60 bar); the place, conditions, marine life, people and notes are sample values.
import type { ReactNode } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';
import type { SharedValue } from 'react-native-reanimated';
import Gas from './gas';
import { C, Sym } from './ui';

type Props = { width: number; nowT: SharedValue<number>; nowA: SharedValue<number> };

const T = (p: { style?: object | object[]; children: ReactNode; lines?: number }) => (
  <Text style={[S.t, p.style as object]} numberOfLines={p.lines}>{p.children}</Text>
);
/** a figure and its unit, on one baseline */
const Fig = ({ v, u, vs, us }: { v: string; u?: string; vs: object; us: object }) => (
  <View style={S.fig}><T style={vs}>{v}</T>{u ? <T style={us}>{u}</T> : null}</View>
);
const Head = ({ title, right }: { title: string; right?: ReactNode }) => (
  <View style={S.mh}><T style={S.sh}>{title.toUpperCase()}</T>{right}</View>
);

const PANEL: [string, number, number, string, string, string][] = [
  ['arrow.down.to.line', 13, 16, 'Max depth', '28.6', 'm'],
  ['clock', 15, 15, 'Dive time', '47', 'min'],
  ['water.waves.and.arrow.down', 17, 14, 'Avg depth', '16.0', 'm'],
  ['thermometer.and.liquid.waves', 17, 18, 'Water', '28', '°C'],
  ['lungs', 21, 15, 'SAC', '12.7', 'L/min'],
  ['brain.head.profile', 16, 18, 'CNS O₂', '11', '%'],
];
/** label, fill %, limit tick % and its label, figure, unit */
const GAUGES: [string, number, number | null, string, string, string][] = [
  ['Fastest ascent', 22.5, 75, '9', '2.7', 'm/min'],
  ['Safety stop', 97.2, 50, '3 min', '5:50', ''],
  ['Max ppO₂', 77.5, 87.5, '1.4', '1.24', ''],
  ['CNS O₂', 11.2, null, '', '11', '%'],
];
const FACTS = [['Visibility', '25 m'], ['Current', 'Strong, incoming'], ['Weather', 'Sunny · air 31 °C'], ['Surface water', '29 °C'], ['Entry', 'Boat, back roll'], ['Water', 'Salt']];
const LIFE = [
  ['Grey reef shark', 'Carcharhinus amblyrhynchos', '12'], ['Great barracuda', 'Sphyraena barracuda', 'School'],
  ['Humphead wrasse', 'Cheilinus undulatus', '1'], ['Hawksbill turtle', 'Eretmochelys imbricata', '1'],
];
const GEAR = [['Suit', '3 mm wetsuit'], ['Weight', '2 kg'], ['Tank', '11.1 L aluminum']];

export default function Page({ width, nowT, nowA }: Props) {
  return (
    <View style={S.page}>
      <View style={S.head}>
        <View style={S.r1}>
          <T style={S.eyebrow}>DIVE 127 · BOAT DIVE</T>
          <View style={S.stars}>{[0, 1, 2, 3, 4].map((i) => <Sym key={i} name="star.fill" w={15} h={14} color={C.yellow} />)}</View>
        </View>
        <T style={S.title}>Blue Corner</T>
        <View style={S.meta}><View style={S.mic}><Sym name="mappin.and.ellipse" w={15} h={17} color={C.sec} /></View><T style={S.metaT}>Ngemelis, Palau · Wall, drift</T></View>
        <View style={[S.meta, { marginTop: 3 }]}><View style={S.mic}><Sym name="calendar" w={16} h={14} color={C.sec} /></View><T style={S.metaT}>Sat, Dec 12, 2026 · 09:41 – 10:28</T></View>
      </View>

      <View style={S.panel}>
        {[0, 1].map((r) => (
          <View key={r} style={S.prow}>
            {PANEL.slice(r * 3, r * 3 + 3).map(([ic, w, h, k, v, u], i) => (
              <View key={k} style={[S.cell, r === 0 && S.cellB, i > 0 && S.cellL]}>
                <View style={S.k}><View style={S.kic}><Sym name={ic} w={w} h={h} color={C.acc} /></View><T style={S.kT}>{k.toUpperCase()}</T></View>
                <Fig v={v} u={u} vs={S.v} us={S.vs} />
              </View>
            ))}
          </View>
        ))}
      </View>

      <Head title="Gas" right={<View style={S.rt}><T style={[S.rtT, { color: C.yellow }]}>EAN32</T><T style={S.rtS}>O₂ 32.1% analyzed</T></View>} />
      <View style={S.chart}><Gas width={width - 32} nowT={nowT} nowA={nowA} /></View>
      <View style={S.nums}>
        {[['Start', '200', 'bar'], ['End', '60', 'bar'], ['Used', '1,554', 'L']].map(([k, v, u], i) => (
          <View key={k} style={[S.n, i > 0 && S.nL]}><T style={S.nk}>{k}</T><Fig v={v} u={u} vs={S.nv} us={S.vs} /></View>
        ))}
      </View>
      <T style={S.fn}>11.1 L aluminum · MOD 33 m at ppO₂ 1.4</T>

      <Head title="Safety" right={
        <View style={S.rt}><Sym name="checkmark.circle.fill" w={15} h={15} colors={['#091722', C.green]} weight="semibold" /><T style={[S.rtT, { color: C.green }]}>No-stop dive</T></View>
      } />
      <View style={S.gauges}>
        {GAUGES.map(([l, f, tk, tl, v, u]) => (
          <View key={l} style={S.g}>
            <T style={S.gl}>{l}</T>
            <View style={S.bar}>
              <View style={[S.fill, { width: `${f}%` }]} />
              {tk !== null ? <View style={[S.tick, { left: `${tk}%` }]} /> : null}
              {tk !== null ? <View style={[S.tickL, { left: `${tk}%` }]}><T style={S.tickT}>{tl}</T></View> : null}
            </View>
            <View style={S.gvBox}><Fig v={v} u={u} vs={S.gv} us={S.gvs} /></View>
          </View>
        ))}
      </View>
      <T style={[S.fn, { marginTop: 18 }]}>Surface interval before this dive 1 h 52 min</T>

      <Head title="Conditions" />
      <View style={S.facts}>
        {[0, 2, 4].map((i) => (
          <View key={i} style={S.frow}>
            {FACTS.slice(i, i + 2).map(([k, v]) => (
              <View key={k} style={[S.f, i === 4 && S.fLast]}><T style={S.fk}>{k}</T><T style={S.fv}>{v}</T></View>
            ))}
          </View>
        ))}
      </View>

      <Head title="Marine life" right={<T style={S.rtS}>4 species</T>} />
      <View style={S.rows}>
        {LIFE.map(([n, la, ct], i) => (
          <View key={n} style={[S.sp, i === LIFE.length - 1 && S.last]}>
            <View><T style={S.nm}>{n}</T><T style={S.la}>{la}</T></View>
            <T style={S.ct}>{ct}</T>
          </View>
        ))}
      </View>

      <Head title="Dived with" />
      <View style={S.rows}>
        <View style={S.who}>
          <View style={S.av}><T style={S.avT}>MS</T></View>
          <View><T style={S.nm}>Mina Seo</T><T style={S.ro2}>Buddy</T></View>
        </View>
        <View style={[S.who, S.last]}>
          <View style={S.av}><T style={S.avT}>KT</T></View>
          <View><T style={S.nm}>Kenji Tanaka</T><T style={S.ro2}>Guide</T></View>
          <View style={S.sig}><Sym name="checkmark.seal.fill" w={20} h={21} color={C.acc} style={{ transform: [{ scale: 0.8 }] }} /><T style={S.sigT}>Signed</T></View>
        </View>
      </View>
      <View style={S.sign}>
        <Text style={S.signS}>Kenji Tanaka</Text>
        <View style={S.signLine} />
        <T style={S.cap}>Guide signature · Dec 12, 2026, 10:52</T>
      </View>

      <Head title="Gear" />
      <View style={S.rows}>
        {GEAR.map(([l, v], i) => (
          <View key={l} style={[S.row, i === GEAR.length - 1 && S.last]}><T style={{ color: C.sec }}>{l}</T><T>{v}</T></View>
        ))}
      </View>

      <Head title="Notes" />
      <T style={S.note}>Hooked in at the corner for 15 minutes in a strong incoming current. Grey reef sharks along the drop-off, a school of barracuda on the way back along the wall.</T>

      <T style={S.foot}>Logged from dive computer · synced Dec 12, 10:41</T>
    </View>
  );
}

const S = StyleSheet.create({
  page: { backgroundColor: C.bg },
  t: { color: C.ink, fontSize: 15, letterSpacing: -0.24, fontVariant: ['tabular-nums'] },
  fig: { flexDirection: 'row', alignItems: 'baseline' },
  // title
  head: { paddingTop: 8, paddingHorizontal: 16 },
  r1: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', height: 18 },
  eyebrow: { fontSize: 12, fontWeight: '600', letterSpacing: 1.2, color: C.acc },
  stars: { flexDirection: 'row', gap: 2 },
  title: { fontFamily: Platform.OS === 'ios' ? 'ui-serif' : 'serif', fontSize: 32, fontWeight: '600', lineHeight: 40, letterSpacing: 0.1, marginTop: 4 },
  meta: { flexDirection: 'row', alignItems: 'center', gap: 7, marginTop: 6 },
  mic: { width: 18, alignItems: 'center' },
  metaT: { color: C.sec, fontSize: 14, lineHeight: 20 },
  // the dive computer's numbers
  panel: { marginTop: 18, marginHorizontal: 16, backgroundColor: C.surface, borderRadius: 18, overflow: 'hidden' },
  prow: { flexDirection: 'row' },
  cell: { flex: 1, paddingVertical: 14, paddingLeft: 14 },
  cellB: { borderBottomWidth: 1, borderBottomColor: C.hair },
  cellL: { borderLeftWidth: 1, borderLeftColor: C.hair },
  k: { flexDirection: 'row', alignItems: 'center', gap: 5, height: 18 },
  kic: { width: 17, alignItems: 'center' },
  kT: { fontSize: 11, fontWeight: '600', letterSpacing: 0.6, color: C.sec },
  v: { fontSize: 24, fontWeight: '600', letterSpacing: 0.2, lineHeight: 30, marginTop: 6 },
  vs: { fontSize: 13, fontWeight: '500', color: C.sec, marginLeft: 3, letterSpacing: -0.1 },
  // modules: a heading line, then the thing itself
  mh: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', paddingHorizontal: 16, marginTop: 36, marginBottom: 12 },
  sh: { fontSize: 12, fontWeight: '600', letterSpacing: 1, color: C.sec },
  rt: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  rtT: { fontSize: 15, fontWeight: '600', letterSpacing: -0.2 },
  rtS: { fontSize: 13, color: C.sec, letterSpacing: -0.08 },
  chart: { marginHorizontal: 16 },
  nums: { marginTop: 6, marginHorizontal: 16, flexDirection: 'row' },
  n: { flex: 1 },
  nL: { paddingLeft: 12, borderLeftWidth: 1, borderLeftColor: C.hair },
  nk: { fontSize: 12, color: C.sec, lineHeight: 16 },
  nv: { fontSize: 20, fontWeight: '600', letterSpacing: 0.1, lineHeight: 26, marginTop: 2 },
  fn: { marginTop: 12, marginHorizontal: 16, fontSize: 13, lineHeight: 18, color: C.sec, letterSpacing: -0.08 },
  // limits: a bar per figure, a tick where the limit is
  gauges: { marginHorizontal: 16, gap: 20 },
  g: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  gl: { width: 112, fontSize: 14, color: C.sec },
  bar: { flex: 1, height: 4, borderRadius: 2, backgroundColor: C.track },
  fill: { position: 'absolute', left: 0, top: 0, bottom: 0, borderRadius: 2, backgroundColor: C.acc },
  tick: { position: 'absolute', top: -5, width: 1.5, height: 14, marginLeft: -0.75, backgroundColor: C.ink, opacity: 0.7 },
  tickL: { position: 'absolute', top: 11, width: 60, marginLeft: -30, alignItems: 'center' },
  tickT: { fontSize: 10.5, color: C.ter, letterSpacing: 0 },
  gvBox: { width: 70, alignItems: 'flex-end' },
  gv: { fontSize: 15, fontWeight: '600' },
  gvs: { fontSize: 12, fontWeight: '500', color: C.sec, marginLeft: 2 },
  // conditions: two columns of label over value
  facts: { marginHorizontal: 16 },
  frow: { flexDirection: 'row', gap: 16 },
  f: { flex: 1, borderTopWidth: 1, borderTopColor: C.hair, paddingTop: 10, paddingBottom: 11 },
  fLast: { borderBottomWidth: 1, borderBottomColor: C.hair },
  fk: { fontSize: 12, color: C.sec, lineHeight: 16 },
  fv: { fontSize: 16, lineHeight: 21, marginTop: 2 },
  // lists
  rows: { marginHorizontal: 16 },
  last: { borderBottomWidth: 1, borderBottomColor: C.hair },
  sp: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', minHeight: 56, borderTopWidth: 1, borderTopColor: C.hair, gap: 12 },
  nm: { fontSize: 16, lineHeight: 21 },
  la: { fontSize: 13, lineHeight: 17, color: C.ter, fontStyle: 'italic', letterSpacing: -0.05 },
  ct: { fontSize: 16, color: C.sec },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', minHeight: 44, borderTopWidth: 1, borderTopColor: C.hair, gap: 12 },
  who: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 60, borderTopWidth: 1, borderTopColor: C.hair },
  av: { width: 36, height: 36, borderRadius: 18, backgroundColor: '#173149', alignItems: 'center', justifyContent: 'center' },
  avT: { color: C.acc, fontSize: 14, fontWeight: '600', letterSpacing: 0 },
  ro2: { fontSize: 13, color: C.sec, lineHeight: 18 },
  sig: { marginLeft: 'auto', flexDirection: 'row', alignItems: 'center', gap: 5 },
  sigT: { fontSize: 13, color: C.acc, fontWeight: '500' },
  sign: { marginTop: 18, marginHorizontal: 16 },
  signS: { fontFamily: Platform.OS === 'ios' ? 'Snell Roundhand' : 'cursive', fontSize: 30, color: 'rgba(238, 244, 248, 0.88)', lineHeight: 38, paddingLeft: 6 },
  signLine: { height: 1, backgroundColor: 'rgba(141, 170, 196, 0.35)', marginTop: 2 },
  cap: { fontSize: 12, color: C.ter, marginTop: 6, letterSpacing: -0.05 },
  note: { paddingHorizontal: 16, fontSize: 16, lineHeight: 24, letterSpacing: -0.3, color: 'rgba(238, 244, 248, 0.92)' },
  foot: { marginTop: 30, paddingHorizontal: 16, paddingBottom: 44, fontSize: 12, color: C.ter },
});
