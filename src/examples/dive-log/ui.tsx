// The page's colours and its icons. The icons were SF Symbols; they are drawn here with Skia instead, in a 24-point box,
// so they need no native module and Android draws them too.
import { useMemo } from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';
import { Canvas, Group, Path, Skia, type SkPath } from 'react-native-skia';

export const C = {
  bg: '#091722', surface: '#0F2232', ink: '#EEF4F8', sec: '#8DA2B5', ter: '#5F7487',
  hair: 'rgba(141, 170, 196, 0.16)', track: 'rgba(141, 170, 196, 0.2)',
  acc: '#4CC9E6', yellow: '#F2B01E', green: '#2FB36B',
  /** the ink on the sky (buttons, status bar) */
  dark: '#0F1419',
  /** the top of the sky, shown above the page when it is pulled down */
  sky0: '#B9D5E6',
};

/** a seal: a circle with 12 soft points, as a closed polyline */
function seal() {
  let d = '';
  for (let i = 0; i <= 96; i++) {
    const a = (i / 96) * Math.PI * 2, r = 10.2 + 1.3 * Math.cos(a * 12);
    d += `${i ? 'L' : 'M'}${(12 + r * Math.sin(a)).toFixed(2)} ${(12 - r * Math.cos(a)).toFixed(2)} `;
  }
  return d + 'Z';
}
const CHECK = 'M7.4 12.4 L10.6 15.6 L16.6 9.2';

/** a part of an icon: its path, filled or stroked, in the first colour or the second (a palette's) */
type Part = { d: string; fill?: boolean; second?: boolean; w?: number };
const GLYPHS: Record<string, Part[]> = {
  'star.fill': [{ d: 'M12 2.8 L14.7 8.6 L21 9.3 L16.3 13.6 L17.6 19.9 L12 16.7 L6.4 19.9 L7.7 13.6 L3 9.3 L9.3 8.6 Z', fill: true }],
  'mappin.and.ellipse': [
    { d: 'M12 16.5 C12 16.5 6.3 11.2 6.3 7.6 A5.7 5.7 0 0 1 17.7 7.6 C17.7 11.2 12 16.5 12 16.5 Z M13.9 7.6 A1.9 1.9 0 1 1 10.1 7.6 A1.9 1.9 0 1 1 13.9 7.6 Z' },
    { d: 'M7.3 18.3 C5 18.8 3.5 19.6 3.5 20.4 C3.5 21.7 7.3 22.6 12 22.6 C16.7 22.6 20.5 21.7 20.5 20.4 C20.5 19.6 19 18.8 16.7 18.3' },
  ],
  calendar: [{ d: 'M4.5 5 H19.5 A2 2 0 0 1 21.5 7 V19 A2 2 0 0 1 19.5 21 H4.5 A2 2 0 0 1 2.5 19 V7 A2 2 0 0 1 4.5 5 Z M2.5 10 H21.5 M7.5 2.8 V6.5 M16.5 2.8 V6.5' }],
  'arrow.down.to.line': [{ d: 'M12 3 V16 M6.5 10.5 L12 16 L17.5 10.5 M4.5 21 H19.5' }],
  clock: [{ d: 'M21.5 12 A9.5 9.5 0 1 1 2.5 12 A9.5 9.5 0 1 1 21.5 12 Z M12 6.5 V12 L15.6 14.4' }],
  'water.waves.and.arrow.down': [{
    d: 'M2 4.5 Q4.5 2.4 7 4.5 Q9.5 6.6 12 4.5 Q14.5 2.4 17 4.5 Q19.5 6.6 22 4.5 '
      + 'M2 9.5 Q4.5 7.4 7 9.5 Q9.5 11.6 12 9.5 Q14.5 7.4 17 9.5 Q19.5 11.6 22 9.5 M12 13 V21.5 M8.5 18 L12 21.5 L15.5 18',
  }],
  'thermometer.and.liquid.waves': [
    { d: 'M10 14.2 V5 A2 2 0 0 1 14 5 V14.2 A3.8 3.8 0 1 1 10 14.2 Z M12 9 V17' },
    { d: 'M1.5 20.5 Q3.5 19 5.5 20.5 M18.5 20.5 Q20.5 19 22.5 20.5' },
  ],
  lungs: [{
    d: 'M12 2.5 V10.5 L9.8 12.6 M12 10.5 L14.2 12.6 '
      + 'M9.6 7.5 C6 7 3 11.8 3 17 C3 20 5 21.6 7.6 20.6 C9.6 19.8 10 18 10 15.5 V9 '
      + 'M14.4 7.5 C18 7 21 11.8 21 17 C21 20 19 21.6 16.4 20.6 C14.4 19.8 14 18 14 15.5 V9',
  }],
  'brain.head.profile': [
    { d: 'M15 21.5 V18.2 H17.4 A1.6 1.6 0 0 0 19 16.6 V14 L20.8 13.2 L19.2 10.2 C19.2 5.8 15.8 2.5 11.6 2.5 C7.1 2.5 3.8 5.9 3.8 10.2 C3.8 13 5 15 7 16.4 V21.5' },
    { d: 'M9 8.4 C9 6.9 11 6.2 12 7.2 C13 6.2 15 6.9 15 8.4 C16.2 8.9 16 10.9 14.8 11.1 C14.8 12.4 13 12.9 12 12.1 C11 12.9 9.2 12.4 9.2 11.1 C8 10.9 7.8 8.9 9 8.4 Z', w: 1.4 },
  ],
  'checkmark.circle.fill': [
    { d: 'M22 12 A10 10 0 1 1 2 12 A10 10 0 1 1 22 12 Z', fill: true },
    { d: CHECK, w: 2.4, second: true },
  ],
  'checkmark.seal.fill': [{ d: seal(), fill: true }, { d: CHECK, w: 2.4, second: true }],
  'chevron.backward': [{ d: 'M15.5 4 L7.5 12 L15.5 20' }],
  'square.and.arrow.up': [{
    d: 'M12 2.5 V14.5 M7.8 6.7 L12 2.5 L16.2 6.7 M8.5 9.5 H7 A2 2 0 0 0 5 11.5 V19.5 A2 2 0 0 0 7 21.5 H17 A2 2 0 0 0 19 19.5 V11.5 A2 2 0 0 0 17 9.5 H15.5',
  }],
  ellipsis: [{ d: 'M7 12 A2 2 0 1 1 3 12 A2 2 0 1 1 7 12 Z M14 12 A2 2 0 1 1 10 12 A2 2 0 1 1 14 12 Z M21 12 A2 2 0 1 1 17 12 A2 2 0 1 1 21 12 Z', fill: true }],
  'arrow.counterclockwise': [{ d: 'M12 6 A7 7 0 1 1 5.42 10.61 M14.6 3.3 L11.8 6 L14.6 8.7' }],
};
const paths = new Map<string, SkPath>();
const pathOf = (d: string) => {
  let p = paths.get(d);
  if (!p) { p = Skia.Path.MakeFromSVGString(d)!; paths.set(d, p); }
  return p;
};

/** an icon in a w x h box: its 24-point drawing scaled to the longer side and centred. `colors` is [second, first]
 *  (as a palette symbol's: the check, then what it sits on); `weight` is the line width */
export function Sym({ name, w, h, color, colors, weight = 'regular', style }: {
  name: string; w: number; h: number; color?: string; colors?: string[]; weight?: 'regular' | 'semibold'; style?: StyleProp<ViewStyle>;
}) {
  const parts = useMemo(() => (GLYPHS[name] ?? []).map((q) => ({ ...q, path: pathOf(q.d) })), [name]);
  const k = Math.max(w, h) / 24;
  const first = colors ? colors[1] : (color ?? C.ink), second = colors ? colors[0] : C.bg;
  const lw = weight === 'semibold' ? 2.2 : 1.8;
  return (
    <View style={[{ width: w, height: h }, style]} pointerEvents="none">
      <Canvas style={{ width: w, height: h }}>
        <Group transform={[{ translateX: (w - 24 * k) / 2 }, { translateY: (h - 24 * k) / 2 }, { scale: k }]}>
          {parts.map((q, i) => (
            <Path key={i} path={q.path} color={q.second ? second : first} style={q.fill ? 'fill' : 'stroke'}
              strokeWidth={q.w ?? lw} strokeCap="round" strokeJoin="round" />
          ))}
        </Group>
      </Canvas>
    </View>
  );
}
