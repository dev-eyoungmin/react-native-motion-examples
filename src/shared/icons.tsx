// A few line icons drawn with Skia, in a 24-point box, so they look the same on iOS and Android (the screens they
// come from used SF Symbols, which Android does not have).
import { useMemo } from 'react';
import { Canvas, Group, Path, Skia } from 'react-native-skia';

const ICONS = {
  back: { d: 'M15 4.5 L7.5 12 L15 19.5' },
  down: { d: 'M5.5 9 L12 15.5 L18.5 9' },
  share: {
    d: 'M12 3 V14.5 M7.8 7.2 L12 3 L16.2 7.2 M8.5 10 H7 A2 2 0 0 0 5 12 V19 A2 2 0 0 0 7 21 H17 A2 2 0 0 0 19 19 V12 A2 2 0 0 0 17 10 H15.5',
  },
  bookmark: { d: 'M6.5 4.5 A1.5 1.5 0 0 1 8 3 H16 A1.5 1.5 0 0 1 17.5 4.5 V21 L12 16.8 L6.5 21 Z' },
  bookmarkFill: { d: 'M6.5 4.5 A1.5 1.5 0 0 1 8 3 H16 A1.5 1.5 0 0 1 17.5 4.5 V21 L12 16.8 L6.5 21 Z', fill: true },
  // a circle open at the top left, its arrow pointing back (counterclockwise)
  replay: { d: 'M12 6 A7 7 0 1 1 5.42 10.61 M14.6 3.3 L11.8 6 L14.6 8.7' },
  truck: {
    d: 'M1.5 6.5 A1.5 1.5 0 0 1 3 5 H13 A1.5 1.5 0 0 1 14.5 6.5 V15 H1.5 Z M15.5 8.5 H18.6 L22 12.6 V15 H15.5 Z '
      + 'M4.4 17.6 A2.1 2.1 0 1 0 8.6 17.6 A2.1 2.1 0 1 0 4.4 17.6 Z M15.4 17.6 A2.1 2.1 0 1 0 19.6 17.6 A2.1 2.1 0 1 0 15.4 17.6 Z',
    fill: true,
  },
} as const;

export type IconName = keyof typeof ICONS;

/** `size`: the box in points; `weight`: the line width in the 24-point box */
export function Icon({ name, size, color, weight = 2 }: { name: IconName; size: number; color: string; weight?: number }) {
  const icon: { d: string; fill?: boolean } = ICONS[name];
  const path = useMemo(() => Skia.Path.MakeFromSVGString(icon.d)!, [icon]);
  return (
    <Canvas style={{ width: size, height: size }} pointerEvents="none">
      <Group transform={[{ scale: size / 24 }]}>
        {icon.fill && <Path path={path} color={color} />}
        <Path path={path} color={color} style="stroke" strokeWidth={weight} strokeCap="round" strokeJoin="round" />
      </Group>
    </Canvas>
  );
}
