// The gas chart: tank pressure through the dive on the same clock as the sea, the reserve, and where the diver is now
// (it follows the replay: nowT seconds into the dive, shown by nowA).
// Pressure is worked out from the logged depth: 200 -> 60 bar used in proportion to the ambient pressure (a steady SAC),
// so the line drops faster while deeper.
import { useMemo } from 'react';
import { useDerivedValue, type SharedValue } from 'react-native-reanimated';
import { Canvas, Circle, Group, Line, Picture, Skia, TileMode, Text, createPicture } from 'react-native-skia';
import { F, kit, makeFonts, paint, txt } from './kit';
import { DEPTH, DUR, NS, STEP } from './profile';

const ata = (d: number) => 1 + d / 10;
const cum = [0];
for (let i = 1; i < NS; i++) cum.push(cum[i - 1] + ata((DEPTH[i] + DEPTH[i - 1]) / 2) * STEP);
export const PRES = cum.map((c) => 200 - 140 * (c / cum[NS - 1]));
function presAt(t: number) {
  'worklet';
  const u = Math.min(NS - 1, Math.max(0, t / STEP)), i = Math.min(NS - 2, Math.floor(u));
  return PRES[i] + (PRES[i + 1] - PRES[i]) * (u - i);
}

/** the plot from y TOP (200 bar) to BOT (0), minute labels under it; PAD of room above for the 'now' label */
const TOP = 12, BOT = 80, H = 112, PAD = 12;

export default function Gas({ width, nowT, nowA }: { width: number; nowT: SharedValue<number>; nowA: SharedValue<number> }) {
  const W = width - 46; // the plot; the end's "60 bar" sits right of it
  const x = (t: number) => { 'worklet'; return (t / DUR) * W; };
  const y = (p: number) => { 'worklet'; return BOT - (p / 200) * (BOT - TOP); };
  const pic = useMemo(() => createPicture((c) => {
    const k = kit(c, makeFonts());
    const line = Skia.PathBuilder.Make();
    PRES.forEach((p, i) => (i ? line.lineTo(x(i * STEP), y(p)) : line.moveTo(x(0), y(p))));
    const path = line.build();
    k.c.drawRect({ x: 0, y: BOT, width: W, height: 1 }, paint(k, [141, 170, 196, 0.22]));
    k.c.drawRect({ x: 0, y: y(100) - 0.5, width: W, height: 1 }, paint(k, [141, 170, 196, 0.1]));
    // the area under the line, yellow fading down
    const area = Skia.PathBuilder.Make();
    PRES.forEach((p, i) => (i ? area.lineTo(x(i * STEP), y(p)) : area.moveTo(x(0), y(p))));
    area.lineTo(W, BOT).lineTo(0, BOT).close();
    const fill = Skia.Paint();
    const yl = (a: number) => Float32Array.of(242 / 255, 176 / 255, 30 / 255, a);
    fill.setShader(Skia.Shader.MakeLinearGradient({ x: 0, y: y(200) }, { x: 0, y: BOT }, [yl(0.15), yl(0)], null, TileMode.Clamp));
    c.drawPath(area.build(), fill);
    // the reserve
    const dash = paint(k, '#F2B01E', 0.5, 1);
    dash.setStrokeCap(0);
    dash.setPathEffect(Skia.PathEffect.MakeDash([3, 3], 0));
    c.drawLine(0, y(50), W, y(50), dash);
    dash.setPathEffect(null);
    txt(k, 'Reserve 50', 0, y(50) - 5, F(500, 11), '#5F7487');
    c.drawPath(path, paint(k, '#F2B01E', 1, 2));
    // the end
    c.drawCircle(W, y(60), 3.5, paint(k, '#F2B01E'));
    txt(k, '60', W + 8, y(60) + 4.5, F(600, 13), '#EEF4F8');
    txt(k, 'bar', W + 25, y(60) + 4.5, F(500, 11), '#8DA2B5');
    const mc = [238, 244, 248, 0.45];
    txt(k, '0', 0, 100, F(500, 11), mc);
    for (let m = 10; m <= 40; m += 10) txt(k, String(m), x(m * 60), 100, F(500, 11), mc, 'center');
    txt(k, 'min', W, 100, F(500, 11), mc, 'center');
  }), [W]);
  // now: a line, a ring on the pressure line, the pressure (left of the ring near the end, clear of the end's label)
  const f12 = useMemo(() => { const f = makeFonts()[2]; f.setSize(12); return f; }, []);
  const px = useDerivedValue(() => x(nowT.value));
  const pp = useDerivedValue(() => presAt(nowT.value));
  const py = useDerivedValue(() => y(pp.value));
  const p1 = useDerivedValue(() => ({ x: px.value, y: 2 }));
  const p2 = useDerivedValue(() => ({ x: px.value, y: BOT }));
  const lab = useDerivedValue(() => `${Math.round(pp.value)} bar`);
  const lx = useDerivedValue(() => (px.value > W - 60 ? px.value - 7 - 46 : px.value + 7));
  const ly = useDerivedValue(() => py.value - 7);
  return (
    <Canvas style={{ width, height: H + PAD, marginTop: -PAD }}>
      <Group transform={[{ translateY: PAD }]}>
        <Picture picture={pic} />
        <Group opacity={nowA}>
          <Line p1={p1} p2={p2} color="rgba(238, 244, 248, 0.3)" strokeWidth={1} />
          <Circle cx={px} cy={py} r={4} color="#091722" />
          <Circle cx={px} cy={py} r={4} color="#F2B01E" style="stroke" strokeWidth={2} />
          <Text x={lx} y={ly} text={lab} font={f12} color="#EEF4F8" />
        </Group>
      </Group>
    </Canvas>
  );
}
