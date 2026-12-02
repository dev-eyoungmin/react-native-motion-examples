// The pull cord, drawn with Skia over the room: the switch on the ceiling, two cotton strands twisted round each other,
// and a turned brass acorn at the end. At night it is a silhouette against the moonlit window, with a cool rim on the
// brass; once the tree is lit, the warm light comes up on it (a second set of shapes, each faded in by how lit the tree
// is: paint alpha, not a layer). The canvas is only a strip round the cord. The pull's position comes from the JS loop
// through shared values; the paths are rebuilt on the UI thread.
import { Canvas, Oval, Path, RadialGradient, RoundedRect, Skia, vec } from 'react-native-skia';
import { useDerivedValue, type SharedValue } from 'react-native-reanimated';

export type CordGeo = { tx: number; ty: number; rx: number; ry: number; rw: number; rh: number; body: number; brx: number; bry: number };

export function Cord({ g, bx, by, lit, bottom }: { g: CordGeo; bx: SharedValue<number>; by: SharedValue<number>; lit: SharedValue<number>; bottom: number }) {
  const x0 = g.tx - 64, w = 128;                                  // the strip (screen pt)
  const L = { ...g, tx: g.tx - x0, rx: g.rx - x0 };
  const strandA = useDerivedValue(() => strand(L, bx.value - x0, by.value, 0));
  const strandB = useDerivedValue(() => strand(L, bx.value - x0, by.value, 1));
  const ox = useDerivedValue(() => bx.value - x0 - g.brx);
  const oy = useDerivedValue(() => by.value - g.bry);
  const capX = useDerivedValue(() => bx.value - x0 - g.brx * 1.1);
  const capY = useDerivedValue(() => by.value - g.bry * 1.08);
  const hot = useDerivedValue(() => vec(bx.value - x0 - g.brx * 0.45, by.value - g.bry * 0.3));
  const rimC = useDerivedValue(() => vec(bx.value - x0 - g.brx * 0.25, by.value + g.bry * 0.1));
  const sw = Math.max(0.6, g.brx * 0.11);
  return (
    <Canvas style={{ position: 'absolute', left: x0, top: 0, width: w, height: bottom }} pointerEvents="none">
      {/* night */}
      <Oval x={L.rx - g.rw / 2} y={g.ry - g.rh / 2} width={g.rw} height={g.rh} color="#0d0f15" />
      <RoundedRect x={L.tx - g.body / 2} y={g.ry} width={g.body} height={g.ty - g.ry} r={g.body * 0.2} color="#0f1218" />
      <Path path={strandA} style="stroke" strokeWidth={sw} color="#06080c" />
      <Path path={strandB} style="stroke" strokeWidth={sw} color="#050609" />
      <Oval x={ox} y={oy} width={g.brx * 2} height={g.bry * 2} color="#0a0b0f" />
      <Oval x={ox} y={oy} width={g.brx * 2} height={g.bry * 2}>
        <RadialGradient c={rimC} r={g.bry * 1.05} colors={['#00000000', '#00000000', '#3b4c6a99']} positions={[0, 0.72, 1]} />
      </Oval>
      <Oval x={capX} y={capY} width={g.brx * 2.2} height={g.bry * 0.84} color="#07080a" />
      {/* lit */}
      <Oval x={L.rx - g.rw / 2} y={g.ry - g.rh / 2} width={g.rw} height={g.rh} color="#6f675c" opacity={lit} />
      <RoundedRect x={L.tx - g.body / 2} y={g.ry} width={g.body} height={g.ty - g.ry} r={g.body * 0.2} color="#8a8174" opacity={lit} />
      <Path path={strandA} style="stroke" strokeWidth={sw} color="#a08a69" opacity={lit} />
      <Path path={strandB} style="stroke" strokeWidth={sw} color="#6b5a44" opacity={lit} />
      <Oval x={ox} y={oy} width={g.brx * 2} height={g.bry * 2} opacity={lit}>
        <RadialGradient c={hot} r={g.bry * 1.5} colors={['#ffe0a0', '#c8913f', '#5a3b14', '#24170a']} positions={[0, 0.18, 0.6, 1]} />
      </Oval>
      <Oval x={capX} y={capY} width={g.brx * 2.2} height={g.bry * 0.84} opacity={lit}>
        <RadialGradient c={hot} r={g.bry * 1.4} colors={['#a3763a', '#4a3015', '#1e1408']} positions={[0, 0.5, 1]} />
      </Oval>
    </Canvas>
  );
}

/** one strand of the cord, from the switch to the top of the acorn, twisting round the other */
function strand(g: CordGeo, bx: number, by: number, k: number) {
  'worklet';
  const p = Skia.PathBuilder.Make();
  const x0 = g.tx, y0 = g.ty, x1 = bx, y1 = by - g.bry * 1.05;
  const L = Math.max(1, Math.hypot(x1 - x0, y1 - y0)), n = Math.max(8, Math.floor(L / 0.6));
  const dx = (x1 - x0) / L, dy = (y1 - y0) / L, px = -dy, py = dx;
  for (let i = 0; i <= n; i++) {
    const s = i / n, off = 0.28 * Math.sin((2 * Math.PI * s * L) / 2.2 + k * Math.PI);
    const x = x0 + (x1 - x0) * s + px * off, y = y0 + (y1 - y0) * s + py * off;
    if (i === 0) p.moveTo(x, y); else p.lineTo(x, y);
  }
  return p.build();
}
