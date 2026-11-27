// The bricks' faces, painted by Skia: one small picture (TILE x TILE pixels, no anti-aliasing) per kind of face, side
// by side in one atlas. Toy bricks are one flat plastic colour each; the gifts have a ribbon round them.
import { AlphaType, ColorType, Skia } from 'react-native-skia';

export const TILE = 16, COLS = 8, ROWS = 2;
/** which tile is which */
export const T = { leaf: 0, under: 1, bark: 2, snow: 3, stone: 4, giftRed: 5, giftTop: 6, gold: 7, bulb: 8, giftGreen: 9, snowSide: 10 } as const;

/** the plastic colours, by tile (also the studs' colours) */
export const PLAIN: Record<number, string> = {
  [T.leaf]: '#2a8a4e', [T.under]: '#1e6a3a', [T.bark]: '#70391c', [T.snow]: '#f4f6f9', [T.snowSide]: '#e8edf3', [T.stone]: '#3b444f',
  [T.giftRed]: '#c42a20', [T.giftTop]: '#c42a20', [T.giftGreen]: '#2a8a4e', [T.gold]: '#e3ab32', [T.bulb]: '#ffffff',
};
export const plainRGB = (k: number): [number, number, number] => {
  const h = PLAIN[k] ?? '#ffffff';
  return [parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255];
};

export function paintAtlas(): { px: Uint8Array; w: number; h: number } {
  const w = TILE * COLS, h = TILE * ROWS;
  const s = Skia.Surface.MakeRaster(w, h);
  if (!s) throw new Error('Skia raster surface unavailable');
  const c = s.getCanvas();
  c.clear(Skia.Color('transparent'));
  const paint = (col: string) => { const p = Skia.Paint(); p.setAntiAlias(false); p.setColor(Skia.Color(col)); return p; };
  const rect = (k: number, x: number, y: number, rw: number, rh: number, col: string) =>
    c.drawRect(Skia.XYWHRect((k % COLS) * TILE + x, Math.floor(k / COLS) * TILE + y, rw, rh), paint(col));
  for (const k of Object.values(T)) rect(k, 0, 0, TILE, TILE, PLAIN[k]);
  // gifts: a ribbon round them
  rect(T.giftRed, 7, 0, 2, TILE, '#f2c94c');
  rect(T.giftGreen, 7, 0, 2, TILE, '#f4f1ea');
  rect(T.giftTop, 7, 0, 2, TILE, '#f2c94c'); rect(T.giftTop, 0, 7, TILE, 2, '#f2c94c');
  s.flush();
  const px = c.readPixels(0, 0, { width: w, height: h, colorType: ColorType.RGBA_8888, alphaType: AlphaType.Premul }) as Uint8Array | null;
  if (!px) throw new Error('Skia readPixels failed');
  return { px, w, h };
}
